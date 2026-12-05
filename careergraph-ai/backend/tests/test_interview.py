import importlib
import json
import os
import sys
from copy import deepcopy
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from google.genai import errors
import httpx

from services import interview_service as service
from services.interview_store import INTERVIEW_SESSIONS, clear_sessions, get_session, get_session_lock
from services.profile_store import save_profile


def question(number=1, difficulty="medium", topic="Machine Learning"):
    return {"question": f"Explain machine learning concept {number}.", "topic": topic,
            "difficulty": difficulty, "expected_concepts": ["generalization", "validation"]}


def evaluation(score=7):
    return {"content_quality": score, "clarity": score, "depth": score, "structure": score,
            "overall_score": score, "strengths": ["Clear definition"],
            "improvements": ["Give a concrete example"], "feedback": "Explain the tradeoff with an example."}


def response(data):
    return SimpleNamespace(text=json.dumps(data))


class InterviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        clear_sessions()
        self.addCleanup(clear_sessions)
        save_profile(None)
        self.addCleanup(save_profile, None)
        self.profile = {
            "target_role": "AI Engineer", "match_score": 56.18,
            "matched_skills": ["python", "machine learning", "pytorch"],
            "missing_skills": ["nlp", "transformers"],
            "learning_roadmap": ["Natural Language Processing", "Transformers"],
            "resume_text": "CareerGraph project: built a career guidance API. " + "x" * 9000,
        }
        save_profile(self.profile)
        for context in (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": "test-model"}),
            patch("services.career_advisor.dotenv_values", return_value={}),
        ):
            context.start()
            self.addCleanup(context.stop)
        sdk_patch = patch("services.career_advisor.genai.Client")
        self.sdk = sdk_patch.start()
        self.addCleanup(sdk_patch.stop)
        self.generate = self.sdk.return_value.__enter__.return_value.models.generate_content
        self.generate.return_value = response(question())

    def start(self, interview_type="technical"):
        return service.start_interview("AI Engineer", interview_type, 3)

    def test_structured_interviews_use_a_longer_provider_deadline(self):
        self.start()
        options = self.sdk.call_args.kwargs["http_options"]
        self.assertEqual(options.timeout, 60_000)
        self.assertEqual(options.retry_options.attempts, 1)

    def test_complete_interview_adapts_and_report_uses_recorded_scores(self):
        self.generate.side_effect = [
            response(question(1)), response(evaluation(9)), response(question(2, "hard")),
            response(evaluation(2)), response(question(3, "easy", "NLP")), response(evaluation(6)),
        ]
        session = self.start()
        session_id = session["session_id"]
        self.assertEqual(session["difficulty"], "medium")
        self.assertEqual(service.generate_report(session_id)["questions_answered"], 0)
        first = service.submit_answer(session_id, "My first answer.")
        self.assertEqual(first["next_question"]["difficulty"], "hard")
        self.assertEqual(service.generate_report(session_id)["questions_answered"], 1)
        second = service.submit_answer(session_id, "My second answer.")
        self.assertEqual(second["next_question"]["difficulty"], "easy")
        last = service.submit_answer(session_id, "My third answer.")
        self.assertEqual(last["status"], "completed")
        self.assertNotIn("next_question", last)
        report = service.generate_report(session_id)
        self.assertEqual(report["status"], "completed")
        self.assertEqual(report["questions_answered"], 3)
        self.assertEqual(report["overall_score"], 5.67)
        self.assertEqual(report["percentage"], 56.7)
        self.assertEqual(report["topic_scores"], {"Machine Learning": 5.5, "NLP": 6.0})
        self.assertIsNone(get_session(session_id)["current_question"])
        self.assertEqual(self.generate.call_count, 6)
        with self.assertRaises(service.InterviewError) as caught:
            service.submit_answer(session_id, "Extra answer")
        self.assertEqual(caught.exception.status_code, 409)
        self.assertEqual(self.generate.call_count, 6)

    def test_difficulty_boundaries(self):
        for score, expected in ((0, "easy"), (4.99, "easy"), (5, "medium"), (7.99, "medium"), (8, "hard"), (10, "hard")):
            with self.subTest(score=score):
                self.assertEqual(service.update_difficulty(score), expected)

    def test_question_prompt_uses_snapshot_resume_and_previous_answers(self):
        self.generate.side_effect = [response(question(1)), response(evaluation(9)), response(question(2, "hard"))]
        session = self.start()
        save_profile({**self.profile, "target_role": "Different Role", "matched_skills": []})
        service.submit_answer(session["session_id"], "Use cross-validation.")
        call = self.generate.call_args.kwargs
        payload = json.loads(call["contents"])
        self.assertEqual(payload["candidate_profile"]["target_role"], "AI Engineer")
        self.assertEqual(payload["candidate_profile"]["match_score"], 56.18)
        self.assertEqual(len(payload["candidate_profile"]["resume_text"]), 8000)
        self.assertEqual(payload["history"][0]["answer"], "Use cross-validation.")
        self.assertEqual(payload["history"][0]["evaluation"]["overall_score"], 9)
        self.assertEqual(payload["difficulty"], "hard")
        self.assertEqual(call["model"], "test-model")
        self.assertEqual(call["config"].response_mime_type, "application/json")
        self.assertEqual(call["config"].response_schema, service.InterviewQuestion)

    def test_hr_has_behavioral_question_and_evaluation_rubric(self):
        self.generate.side_effect = [response(question(1)), response(evaluation()), response(question(2))]
        session = self.start("hr")
        first_call = self.generate.call_args.kwargs
        self.assertIn("HR / behavioral", first_call["config"].system_instruction)
        self.assertIn("teamwork", first_call["config"].system_instruction)
        service.submit_answer(session["session_id"], "I coordinated our project and resolved a disagreement.")
        evaluation_call = self.generate.call_args_list[1].kwargs
        self.assertIn("professionalism", evaluation_call["config"].system_instruction)
        self.assertIn("situation, task, action and result", evaluation_call["config"].system_instruction)
        self.assertEqual(evaluation_call["config"].response_schema, service.AnswerEvaluation)
        self.assertNotIn("resume_text", evaluation_call["contents"])

    def test_technical_rubric_tests_correctness(self):
        self.generate.side_effect = [response(question(1)), response(evaluation()), response(question(2))]
        session = self.start()
        service.submit_answer(session["session_id"], "Generalize to unseen data.")
        self.assertIn("technical correctness", self.generate.call_args_list[1].kwargs["config"].system_instruction)

    def test_no_profile_or_key_does_not_create_session(self):
        save_profile(None)
        with self.assertRaises(service.InterviewError) as caught:
            self.start()
        self.assertIn("Analyze a resume", str(caught.exception))
        self.sdk.assert_not_called()
        save_profile(self.profile)
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with self.assertRaises(service.InterviewError) as caught:
                self.start()
        self.assertEqual(caught.exception.status, "not_configured")
        self.assertFalse(INTERVIEW_SESSIONS)

    def test_invalid_provider_question_does_not_create_session(self):
        for text in (None, "", "not JSON", json.dumps({**question(), "question": "  "}), json.dumps({**question(), "difficulty": "extreme"})):
            with self.subTest(text=text):
                self.generate.return_value = SimpleNamespace(text=text)
                with self.assertRaises(service.InterviewError) as caught:
                    self.start()
                self.assertEqual(caught.exception.status_code, 502)
                self.assertFalse(INTERVIEW_SESSIONS)

    def test_invalid_evaluation_preserves_current_question(self):
        session = self.start()
        original = get_session(session["session_id"])
        for score in (11, -1, float("nan")):
            with self.subTest(score=score):
                self.generate.return_value = response(evaluation(score))
                with self.assertRaises(service.InterviewError) as caught:
                    service.submit_answer(session["session_id"], "An answer.")
                self.assertEqual(caught.exception.status_code, 502)
                self.assertEqual(get_session(session["session_id"]), original)

    def test_next_question_failure_rolls_back_and_answer_can_be_retried(self):
        session = self.start()
        original = get_session(session["session_id"])
        failure = errors.ServerError(503, {"error": {"code": 503, "message": "secret-provider-details"}})
        self.generate.side_effect = [response(evaluation(9)), failure]
        with self.assertRaises(service.InterviewError) as caught:
            service.submit_answer(session["session_id"], "An answer.")
        self.assertNotIn("secret-provider-details", str(caught.exception))
        self.assertEqual(get_session(session["session_id"]), original)
        self.generate.side_effect = [response(evaluation(9)), response(question(2, "hard"))]
        service.submit_answer(session["session_id"], "An answer.")
        self.assertEqual(len(get_session(session["session_id"])["history"]), 1)

    def test_provider_failure_does_not_mutate_history_or_leak_details(self):
        session = self.start()
        original = get_session(session["session_id"])
        failures = [
            errors.ClientError(429, {"error": {"code": 429, "message": "secret-provider-details"}}),
            errors.ClientError(401, {"error": {"code": 401, "message": "secret-provider-details"}}),
            errors.ClientError(404, {"error": {"code": 404, "message": "secret-provider-details"}}),
            httpx.ReadTimeout("secret-provider-details"),
        ]
        for failure in failures:
            with self.subTest(failure=type(failure).__name__):
                self.generate.side_effect = failure
                with self.assertRaises(service.InterviewError) as caught:
                    service.submit_answer(session["session_id"], "An answer.")
                self.assertEqual(caught.exception.status_code, 503)
                self.assertNotIn("secret-provider-details", str(caught.exception))
                self.assertEqual(get_session(session["session_id"]), original)

    def test_repeated_question_is_rejected_without_committing(self):
        session = self.start()
        original = get_session(session["session_id"])
        self.generate.side_effect = [response(evaluation()), response(question())]
        with self.assertRaises(service.InterviewError) as caught:
            service.submit_answer(session["session_id"], "An answer.")
        self.assertEqual(caught.exception.status_code, 502)
        self.assertEqual(get_session(session["session_id"]), original)

    def test_sessions_and_returned_snapshots_are_independent(self):
        self.generate.side_effect = [response(question(1)), response(question(2))]
        first, second = self.start(), self.start("hr")
        self.assertNotEqual(first["session_id"], second["session_id"])
        original = deepcopy(get_session(first["session_id"]))
        first["profile"]["matched_skills"].append("invented")
        returned = get_session(first["session_id"])
        returned["history"].append({"answer": "uncommitted"})
        self.assertEqual(get_session(first["session_id"]), original)
        self.assertEqual(get_session(second["session_id"])["history"], [])

    def test_overlapping_answer_is_rejected(self):
        session = self.start()
        lock = get_session_lock(session["session_id"])
        with lock:
            with self.assertRaises(service.InterviewError) as caught:
                service.submit_answer(session["session_id"], "An answer.")
        self.assertEqual(caught.exception.status_code, 409)
        self.assertEqual(self.generate.call_count, 1)

    def test_api_validates_requests_and_returns_controlled_errors(self):
        with TestClient(self.backend.app) as client:
            for changes in ({"target_role": " "}, {"interview_type": "voice"}, {"question_count": 2}, {"question_count": 16}, {"question_count": True}):
                body = {"target_role": "AI Engineer", "interview_type": "technical", "question_count": 3, **changes}
                self.assertEqual(client.post("/interview/start", json=body).status_code, 422)
            for answer in ("", " \n ", "x" * 12001):
                self.assertEqual(client.post("/interview/answer", json={"session_id": "unknown", "answer": answer}).status_code, 422)
            self.assertEqual(client.get("/interview/report/unknown").status_code, 404)
            self.assertEqual(client.post("/interview/answer", json={"session_id": "unknown", "answer": "Answer"}).status_code, 404)
            save_profile(None)
            self.assertEqual(client.post("/interview/start", json={"target_role": "AI Engineer", "interview_type": "hr"}).status_code, 400)
        self.sdk.assert_not_called()

    def test_api_start_answer_report_contract_and_default_question_count(self):
        self.generate.side_effect = [response(question(1)), response(evaluation()), response(question(2))]
        with TestClient(self.backend.app) as client:
            started = client.post("/interview/start", json={"target_role": "AI Engineer", "interview_type": "technical"})
            self.assertEqual(started.status_code, 200)
            data = started.json()
            self.assertEqual(set(data), {"session_id", "target_role", "interview_type", "question"})
            self.assertNotIn("resume_text", started.text)
            self.assertEqual(get_session(data["session_id"])["question_count"], 8)
            answered = client.post("/interview/answer", json={"session_id": data["session_id"], "answer": "An answer."})
            self.assertEqual(answered.status_code, 200)
            self.assertEqual(answered.json()["status"], "active")
            report = client.get(f'/interview/report/{data["session_id"]}')
            self.assertEqual(report.status_code, 200)
            self.assertEqual(report.json()["questions_answered"], 1)
            self.assertNotIn("resume_text", report.text)


if __name__ == "__main__":
    unittest.main()
