from copy import deepcopy
import importlib
import io
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType
import unittest
from unittest.mock import Mock, patch

from docx import Document
from fastapi.testclient import TestClient

from services import evidence_fusion as fusion
from services.github_store import get_github_verification, save_github_verification
from services.github_verifier import GitHubVerificationError
from services.interview_store import clear_sessions, get_session, save_session
from services.profile_store import get_profile, get_profile_snapshot, save_profile


def github_result(**scores):
    return {"github_username": "test-candidate", "skill_verification": [
        {"skill": skill, "evidence_score": score, "confidence": "no_evidence_found" if score == 0 else "moderate", "repositories": []}
        for skill, score in scores.items()
    ]}


def history(question="Explain Python.", topic="Python", concepts=None, score=8, **updates):
    return {"question": question, "topic": topic, "expected_concepts": concepts or [],
            "answer": "private synthetic answer", "evaluation": {"overall_score": score}, **updates}


class FusionFixtures:
    def setUp(self):
        save_profile(None)
        save_github_verification(None)
        clear_sessions()
        self.addCleanup(save_profile, None)
        self.addCleanup(save_github_verification, None)
        self.addCleanup(clear_sessions)
        self.profile = {"target_role": "AI Engineer", "match_score": 56.18, "matched_skills": ["python", "git"],
                        "missing_skills": ["docker"], "resume_text": "private synthetic resume"}

    def session(self, entries=None, interview_type="technical", **updates):
        profile, revision = get_profile_snapshot()
        session = {"session_id": "fusion-test", "target_role": "AI Engineer", "interview_type": interview_type,
                   "profile": profile, "profile_revision": revision, "history": entries or [], "status": "active", **updates}
        save_session(session)
        return session


class EvidenceFusionTests(FusionFixtures, unittest.TestCase):
    def test_formula_uses_full_budget_and_preserves_tested_zero(self):
        no = {"available": False, "score": None}
        for resume, github, interview, expected in (
            (100, no, no, (20, 20)),
            (0, no, no, (0, 20)),
            (100, {"available": True, "score": 80}, no, (48, 55)),
            (100, no, {"available": True, "score": 80}, (56, 65)),
            (100, {"available": True, "score": 0}, no, (20, 55)),
            (100, {"available": True, "score": 0}, {"available": True, "score": 80}, (56, 100)),
            (100, no, {"available": True, "score": 0}, (20, 65)),
            (0, {"available": True, "score": 100}, {"available": True, "score": 100}, (80, 100)),
            (100, {"available": True, "score": 100}, {"available": True, "score": 100}, (100, 100)),
        ):
            with self.subTest(expected=expected):
                self.assertEqual(fusion.calculate_fused_score(resume, github, interview), expected)

    def test_aliases_use_token_boundaries_and_support_punctuation(self):
        for text, skill in (("HTML", "machine learning"), ("JavaScript", "java"), ("digital", "git"), ("Draws diagrams", "aws")):
            self.assertFalse(fusion.text_contains_skill(text, skill), (text, skill))
        for text, skill in (("ML concepts", "machine learning"), ("machine-learning", "machine learning"),
                            ("TORCH tensors", "pytorch"), ("natural_language_processing", "nlp"),
                            ("Explain C++ memory", "c++"), ("PostgreSQL queries", "sql"), ("GitHub branches", "git")):
            self.assertTrue(fusion.text_contains_skill(text, skill), (text, skill))

    def test_interview_uses_question_topic_and_expected_concepts_only(self):
        session = {"interview_type": "technical", "history": [
            history(question="Explain a neural network.", topic="Models", concepts=["PyTorch"], score=8),
            history(question="How do torch tensors work?", topic="Models", score=6),
            history(question="Explain web routing.", topic="FastAPI", score=9),
            history(question="Explain algorithms.", topic="Algorithms", score=10, answer="PyTorch Docker",
                    evaluation={"overall_score": 10, "feedback": "PyTorch Docker"}),
        ]}
        result = fusion.get_interview_evidence("pytorch", session)
        self.assertEqual((result["score"], result["questions_used"]), (70, 2))
        self.assertEqual(fusion.get_interview_evidence("fastapi", session)["score"], 90)
        self.assertEqual(fusion.get_interview_evidence("docker", session), {"available": False, "score": None, "questions_used": 0})
        self.assertNotIn("private synthetic answer", str(result))

    def test_hr_empty_unasked_invalid_scores_are_unavailable_but_zero_is_available(self):
        self.assertFalse(fusion.get_interview_evidence("python", None)["available"])
        self.assertFalse(fusion.get_interview_evidence("python", {"interview_type": "technical", "history": []})["available"])
        hr = fusion.get_interview_evidence("python", {"interview_type": "hr", "history": [history()]})
        self.assertFalse(hr["available"])
        self.assertIn("HR", hr["reason"])
        for invalid in (None, True, "8", -1, 11, float("nan"), float("inf")):
            self.assertFalse(fusion.get_interview_evidence("python", {"interview_type": "technical", "history": [history(score=invalid)]})["available"])
        zero = fusion.get_interview_evidence("python", {"interview_type": "technical", "history": [history(score=0)]})
        self.assertTrue(zero["available"])
        self.assertEqual(zero["score"], 0)

    def test_all_relevant_questions_count_but_only_five_are_returned(self):
        result = fusion.get_interview_evidence("python", {"interview_type": "technical", "history": [history(score=value) for value in range(8)]})
        self.assertEqual(result["questions_used"], 8)
        self.assertEqual(result["score"], 35)
        self.assertEqual(len(result["questions"]), 5)

    def test_github_zero_missing_not_evaluated_and_invalid_scores_are_distinct(self):
        self.assertFalse(fusion.get_github_evidence("python", None)["available"])
        result = github_result(python=0, git=0)
        result["skill_verification"][1]["confidence"] = "not_evaluated"
        self.assertTrue(fusion.get_github_evidence("PYTHON", result)["available"])
        self.assertEqual(fusion.get_github_evidence("git", result), {"available": False, "score": None, "confidence": "not_evaluated"})
        self.assertFalse(fusion.get_github_evidence("docker", result)["available"])
        for invalid in (None, True, "80", -1, 101, float("nan")):
            self.assertFalse(fusion.get_github_evidence("python", github_result(python=invalid))["available"])

    def test_confidence_thresholds_and_unknown_skill_fallback(self):
        for score, expected in ((0, "low"), (24.99, "low"), (25, "limited"), (49.99, "limited"),
                                (50, "moderate"), (74.99, "moderate"), (75, "strong"), (100, "strong")):
            self.assertEqual(fusion.confidence_label(score), expected)
        result = fusion.build_skill_evidence("pandas", {"matched_skills": ["Pandas"]}, None, None)
        self.assertTrue(result["resume"]["claimed"])
        self.assertEqual(result["confidence_score"], 20)
        self.assertEqual(result["confidence_level"], "low")
        self.assertEqual(result["evidence_coverage"], 20)

    def test_github_store_copies_and_hides_results_after_any_new_analysis(self):
        save_profile(self.profile)
        result = github_result(python=80)
        save_github_verification(result)
        result["skill_verification"].clear()
        returned = get_github_verification()
        returned["skill_verification"].clear()
        self.assertEqual(len(get_github_verification()["skill_verification"]), 1)
        _, revision = get_profile_snapshot()
        save_profile(deepcopy(self.profile))
        self.assertIsNone(get_github_verification())
        self.assertFalse(save_github_verification(result, profile_revision=revision))

    def test_profile_readiness_uses_actual_nested_role_weights(self):
        save_profile({"target_role": "AI Engineer", "match_score": 66.67, "matched_skills": ["python"], "missing_skills": ["docker"]})
        result = fusion.build_evidence_profile()
        self.assertEqual(result["evidence_backed_readiness"], 13.33)  # confidence 20 and 0, weights 10 and 5
        self.assertEqual(result["average_evidence_coverage"], 20)
        self.assertEqual(result["strong_evidence_skills"], [])
        self.assertEqual(result["low_evidence_skills"], ["python", "docker"])
        self.assertEqual(fusion.get_role_weights("AI Engineer")["python"], 10)
        self.assertEqual(fusion.get_role_weights("Software Engineer")["python"], 1)

    def test_empty_duplicate_skills_and_zero_role_weights_are_safe(self):
        save_profile({"target_role": "Unknown", "matched_skills": [], "missing_skills": []})
        empty = fusion.build_evidence_profile()
        self.assertEqual((empty["evidence_backed_readiness"], empty["average_evidence_coverage"]), (0, 0))
        save_profile({"target_role": "Unknown", "matched_skills": ["Python", "python"], "missing_skills": ["PYTHON", "docker"]})
        with patch.object(fusion, "get_role_weights", return_value={"python": 0, "docker": 0}):
            result = fusion.build_evidence_profile()
        self.assertEqual(len(result["skills"]), 2)
        self.assertEqual(result["evidence_backed_readiness"], 0)

    def test_unknown_or_different_profile_session_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Analyze a resume"):
            fusion.build_evidence_profile()
        save_profile(self.profile)
        with self.assertRaisesRegex(ValueError, "not found"):
            fusion.build_evidence_profile("missing")
        self.session()
        save_profile(deepcopy(self.profile))
        with self.assertRaisesRegex(ValueError, "different resume"):
            fusion.build_evidence_profile("fusion-test")

    def test_matching_legacy_interviews_and_partial_interviews_work_without_mutation(self):
        save_profile(self.profile)
        session = self.session([history()])
        session.pop("profile_revision")
        save_session(session)
        save_github_verification(github_result(python=0))
        profile_before, github_before, session_before = get_profile(), get_github_verification(), get_session("fusion-test")
        result = fusion.build_evidence_profile("fusion-test")
        python = result["skills"][0]
        self.assertEqual((python["confidence_score"], python["evidence_coverage"]), (56, 100))
        self.assertEqual(result["sources"], {"resume": True, "github": True, "technical_interview": True})
        self.assertEqual(get_profile(), profile_before)
        self.assertEqual(get_github_verification(), github_before)
        self.assertEqual(get_session("fusion-test"), session_before)
        self.assertNotIn("private synthetic resume", str(result))
        self.assertNotIn("private synthetic answer", str(result))


class EvidenceFusionEndpointTests(FusionFixtures, unittest.TestCase):
    # Keep endpoint setup independent while reusing the session fixture.
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def test_http_validation_and_optional_session(self):
        with TestClient(self.backend.app) as client:
            self.assertEqual(client.get("/candidate/evidence-profile").status_code, 400)
            save_profile(self.profile)
            self.assertEqual(client.get("/candidate/evidence-profile").status_code, 200)
            self.assertEqual(client.get("/candidate/evidence-profile", params={"session_id": "missing"}).status_code, 400)
            for value in ("", " ", " x ", "x" * 101):
                self.assertEqual(client.get("/candidate/evidence-profile", params={"session_id": value}).status_code, 422)

    def test_http_github_success_is_saved_and_failure_preserves_last_success(self):
        save_profile(self.profile)
        verified = github_result(python=0)
        with TestClient(self.backend.app) as client:
            with patch.object(self.backend, "verify_github_profile", return_value=verified):
                self.assertEqual(client.post("/github/verify", json={"github_username": "octocat"}).status_code, 200)
            self.assertEqual(get_github_verification(), verified)
            with patch.object(self.backend, "verify_github_profile", side_effect=GitHubVerificationError("GitHub unavailable")):
                self.assertEqual(client.post("/github/verify", json={"github_username": "octocat"}).status_code, 503)
            result = client.get("/candidate/evidence-profile").json()
        self.assertEqual(get_github_verification(), verified)
        self.assertTrue(result["sources"]["github"])
        self.assertEqual(result["skills"][0]["confidence_score"], 20)

    def test_http_rejects_github_verification_if_resume_changes_mid_request(self):
        save_profile(self.profile)
        def changed(username):
            save_profile({**self.profile, "matched_skills": []})
            return github_result(python=80)
        with patch.object(self.backend, "verify_github_profile", side_effect=changed), TestClient(self.backend.app) as client:
            self.assertEqual(client.post("/github/verify", json={"github_username": "octocat"}).status_code, 409)
        self.assertIsNone(get_github_verification())

    def test_empty_technical_report_and_fusion_agree_on_no_answered_questions(self):
        save_profile(self.profile)
        self.session(question_count=3)
        with TestClient(self.backend.app) as client:
            report = client.get("/interview/report/fusion-test")
            result = client.get("/candidate/evidence-profile", params={"session_id": "fusion-test"})
        self.assertEqual(report.status_code, 200)
        self.assertEqual(report.json()["questions_answered"], 0)
        self.assertEqual(report.json()["status"], "active")
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json()["sources"]["technical_interview"])
        self.assertTrue(all(not item["interview"]["available"] for item in result.json()["skills"]))
        self.assertTrue(all(item["interview"]["score"] is None for item in result.json()["skills"]))
        self.assertEqual(result.json()["skills"][0]["confidence_score"], 20)

    def test_full_analysis_github_three_question_interview_to_fusion(self):
        document = Document()
        document.add_paragraph("Synthetic resume claims Python.")
        stream = io.BytesIO()
        document.save(stream)
        questions = [
            {"question": "Explain Python iterators.", "topic": "Python", "difficulty": "medium", "expected_concepts": ["iteration"]},
            {"question": "How do you build an API?", "topic": "Web APIs", "difficulty": "hard", "expected_concepts": ["FastAPI"]},
            {"question": "Explain Docker image layers.", "topic": "Docker", "difficulty": "medium", "expected_concepts": ["layers"]},
        ]
        evaluations = [dict(content_quality=score, clarity=score, depth=score, structure=score, overall_score=score,
                            strengths=[], improvements=[], feedback="Synthetic test evaluation.") for score in (8, 0, 6)]
        from services import interview_service
        with TemporaryDirectory() as folder, TestClient(self.backend.app) as client:
            with patch.object(self.backend, "UPLOAD_DIR", Path(folder)), \
                 patch.object(self.backend, "semantic_skill_match", return_value=([{"skill": "python", "similarity": 1}], [{"skill": "docker", "similarity": 0}, {"skill": "fastapi", "similarity": 0}])), \
                 patch.object(self.backend, "generate_career_advice", return_value="Synthetic advice."):
                analyzed = client.post("/semantic-analyze", data={"target_role": "AI Engineer"}, files={"file": ("resume.docx", stream.getvalue())})
            self.assertEqual(analyzed.status_code, 200)
            with patch.object(self.backend, "verify_github_profile", return_value=github_result(python=0, fastapi=0, docker=0)):
                self.assertEqual(client.post("/github/verify", json={"github_username": "octocat"}).status_code, 200)
            with patch.object(interview_service, "generate_question", side_effect=deepcopy(questions)), \
                 patch.object(interview_service, "evaluate_answer", side_effect=evaluations):
                start = client.post("/interview/start", json={"target_role": "AI Engineer", "interview_type": "technical", "question_count": 3})
                self.assertEqual(start.status_code, 200)
                session_id = start.json()["session_id"]
                for index in range(3):
                    answer = client.post("/interview/answer", json={"session_id": session_id, "answer": f"Synthetic answer {index + 1}."})
                    self.assertEqual(answer.status_code, 200)
                self.assertEqual(answer.json()["status"], "completed")
            report_response = client.get(f"/interview/report/{session_id}")
            self.assertEqual(report_response.status_code, 200)
            report = report_response.json()
            self.assertEqual(report["session_id"], session_id)
            self.assertEqual(report["status"], "completed")
            self.assertEqual(report["questions_answered"], 3)
            self.assertEqual(len(report["history"]), 3)
            with patch("services.career_advisor.genai.Client") as sdk, patch("requests.get") as network:
                response = client.get("/candidate/evidence-profile", params={"session_id": session_id})
                sdk.assert_not_called()
                network.assert_not_called()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["version"], "V12")
        self.assertEqual(data["evidence_backed_readiness"], 34.75)
        skills = {item["skill"]: item for item in data["skills"]}
        self.assertEqual(skills["python"]["confidence_score"], 56)
        self.assertEqual(skills["fastapi"]["interview"]["score"], 0)
        self.assertTrue(skills["fastapi"]["interview"]["available"])
        self.assertEqual(skills["docker"]["interview"]["score"], 60)
        self.assertEqual(skills["docker"]["evidence_coverage"], 100)
        self.assertEqual(get_session(session_id)["history"][1]["expected_concepts"], ["FastAPI"])
        self.assertNotIn("Synthetic answer", response.text)


if __name__ == "__main__":
    unittest.main()
