import importlib
import sys
from types import ModuleType
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from services import interview_service as service
from services.interview_store import clear_sessions, get_session, save_session
from services.profile_store import save_profile


def answer(topic, score, **dimensions):
    return {
        "question": f"Explain {topic}.", "topic": topic, "difficulty": "medium",
        "answer": f"My answer about {topic}.",
        "evaluation": {
            "overall_score": score, "content_quality": score, "clarity": score,
            "depth": score, "structure": score, "strengths": ["Clear explanation"],
            "improvements": ["Add an example"], "feedback": "Explain a concrete tradeoff.",
            **dimensions,
        },
    }


class InterviewReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        clear_sessions()
        self.addCleanup(clear_sessions)
        self.addCleanup(save_profile, None)
        self.session = {
            "session_id": "report-test", "target_role": "AI Engineer",
            "interview_type": "technical", "status": "completed", "question_count": 5,
            "profile": {
                "target_role": "AI Engineer", "match_score": 56.18,
                "missing_skills": ["nlp", "transformers", "docker", "aws"],
                "resume_text": "Private resume text excluded from the report",
            },
            "history": [], "current_question": None, "difficulty": "medium",
        }
        # Any new Gemini call during reporting is a regression, even without a key.
        self.gemini = patch.object(service, "get_gemini_client", side_effect=AssertionError("Reports must not call Gemini"))
        self.gemini.start()
        self.addCleanup(self.gemini.stop)

    def report(self, history, **updates):
        save_session({**self.session, "history": history, **updates})
        return service.generate_report(self.session["session_id"])

    def test_technical_aggregation_uses_answers_not_topic_average_or_resume_score(self):
        history = [
            answer("Python", 9, content_quality=8, clarity=9, depth=7, structure=8),
            answer("Python", 7, content_quality=6, clarity=7, depth=5, structure=6),
            answer("Docker", 4, content_quality=3, clarity=5, depth=2, structure=4),
        ]
        report = self.report(history)
        self.assertEqual(report["overall_score"], 6.67)
        self.assertEqual(report["percentage"], 66.7)
        self.assertEqual(report["readiness_level"], "Moderate - More Practice Needed")
        self.assertEqual(report["dimension_scores"], {"content_quality": 5.67, "clarity": 7, "depth": 4.67, "structure": 6})
        self.assertEqual(report["topic_scores"], {"Python": 8, "Docker": 4})
        self.assertEqual(report["strong_topics"], [{"topic": "Python", "score": 8}])
        self.assertEqual(report["moderate_topics"], [])
        self.assertEqual(report["weak_topics"], [{"topic": "Docker", "score": 4}])
        self.assertEqual(report["recommendations"], [
            "Review Docker before the next interview.",
            "Strengthen nlp for the AI Engineer role.",
            "Strengthen transformers for the AI Engineer role.",
            "Strengthen docker for the AI Engineer role.",
        ])
        self.assertEqual(report["resume_match_score"], 56.18)
        self.assertEqual(report["questions_answered"], 3)
        self.assertEqual(report["question_count"], 5)
        self.assertEqual(report["history"], history)

    def test_readiness_boundaries_and_zero_scores(self):
        for score, percentage, readiness in (
            (0, 0, "Needs Significant Preparation"),
            (4.99, 49.9, "Needs Significant Preparation"),
            (5, 50, "Moderate - More Practice Needed"),
            (6.99, 69.9, "Moderate - More Practice Needed"),
            (7, 70, "Good - Minor Improvement Needed"),
            (8.49, 84.9, "Good - Minor Improvement Needed"),
            (8.5, 85, "Interview Ready"),
            (10, 100, "Interview Ready"),
        ):
            with self.subTest(score=score):
                report = self.report([answer("Python", score)])
                self.assertEqual(report["percentage"], percentage)
                self.assertEqual(report["readiness_level"], readiness)

    def test_topic_boundaries_include_moderate_topics(self):
        report = self.report([answer(str(score), score) for score in (0, 4.99, 5, 7.99, 8, 10)])
        self.assertEqual([item["score"] for item in report["strong_topics"]], [8, 10])
        self.assertEqual([item["score"] for item in report["moderate_topics"]], [5, 7.99])
        self.assertEqual([item["score"] for item in report["weak_topics"]], [0, 4.99])

    def test_hr_recommends_star_and_clarity_without_technical_skill_recommendations(self):
        report = self.report([
            answer("Teamwork", 7, clarity=6, structure=5),
            answer("Ownership", 4, clarity=7, structure=6),
        ], interview_type="hr")
        self.assertEqual(report["dimension_scores"]["clarity"], 6.5)
        self.assertEqual(report["recommendations"], [
            "Review Ownership before the next interview.",
            "Practice structured answers using the STAR method.",
            "Practice shorter and clearer spoken answers.",
        ])

    def test_hr_recommendation_dimension_threshold_is_seven(self):
        for clarity, structure, expected in ((7, 7, []), (6.99, 7, ["Practice shorter and clearer spoken answers."]), (7, 6.99, ["Practice structured answers using the STAR method."])):
            with self.subTest(clarity=clarity, structure=structure):
                report = self.report([answer("Motivation", 8, clarity=clarity, structure=structure)], interview_type="hr")
                self.assertEqual(report["recommendations"], expected)

    def test_feedback_is_deduplicated_in_order_before_applying_limits(self):
        history = [answer("Topic", 7, strengths=["Repeated"] * 3, improvements=["Repeated improvement"] * 3)]
        history.extend(answer("Topic", 7, strengths=[f"Strength {index}"], improvements=[f"Improvement {index}"]) for index in range(10))
        report = self.report(history)
        self.assertEqual(report["strengths"], ["Repeated"] + [f"Strength {index}" for index in range(7)])
        self.assertEqual(report["areas_for_improvement"], ["Repeated improvement"] + [f"Improvement {index}" for index in range(7)])
        report = self.report([answer(f"Weak {index}", 2) for index in range(10)])
        self.assertEqual(len(report["recommendations"]), 8)
        self.assertEqual(len(report["weak_topics"]), 10)

    def test_repeated_missing_skills_do_not_repeat_recommendations(self):
        profile = {"missing_skills": ["python", "python", "docker"]}
        report = self.report([answer("ML", 8)], profile=profile)
        self.assertEqual(report["recommendations"], ["Strengthen python for the AI Engineer role.", "Strengthen docker for the AI Engineer role."])
        self.assertIsNone(report["resume_match_score"])

    def test_profile_snapshot_is_used_and_reporting_never_mutates_saved_data(self):
        self.report([answer("Python", 8)])
        original = get_session("report-test")
        save_profile({"match_score": 99, "missing_skills": ["other skill"]})
        first = service.generate_report("report-test")
        self.assertEqual(first["resume_match_score"], 56.18)
        self.assertNotIn("other skill", str(first))
        self.assertEqual(service.generate_report("report-test"), first)
        first["history"][0]["answer"] = "Mutated client copy"
        self.assertEqual(get_session("report-test"), original)

    def test_empty_and_partial_interviews_preserve_metadata(self):
        empty = self.report([], status="active")
        self.assertEqual(empty["questions_answered"], 0)
        self.assertEqual(empty["status"], "active")
        self.assertEqual(empty["message"], "No interview answers yet.")
        self.assertNotIn("readiness_level", empty)
        self.assertNotIn("overall_score", empty)
        partial = self.report([answer("Python", 6)], status="active")
        self.assertEqual(partial["status"], "active")
        self.assertEqual(partial["questions_answered"], 1)
        self.assertEqual(partial["percentage"], 60)

    def test_http_report_is_complete_excludes_raw_profile_and_keeps_not_found_404(self):
        self.report([answer("Python", 8)])
        with TestClient(self.backend.app) as client:
            response = client.get("/interview/report/report-test")
            self.assertEqual(response.status_code, 200)
            self.assertIn("dimension_scores", response.json())
            self.assertIn("recommendations", response.json())
            self.assertNotIn(self.session["profile"]["resume_text"], response.text)
            self.assertNotIn("resume_text", response.text)
            missing = client.get("/interview/report/unknown-session")
            self.assertEqual(missing.status_code, 404)
            self.assertEqual(missing.json()["status"], "not_found")


if __name__ == "__main__":
    unittest.main()
