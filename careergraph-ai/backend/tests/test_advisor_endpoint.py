import importlib
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from docx import Document
from fastapi.testclient import TestClient
from google.genai import errors

from services.profile_store import get_profile, save_profile


class AdvisorEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Endpoint tests use fixed matching results without loading an embedding model.
        semantic_module = ModuleType("services.semantic_matcher")
        semantic_module.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic_module}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        save_profile(None)
        self.addCleanup(save_profile, None)
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patches = [
            patch.object(self.backend, "UPLOAD_DIR", Path(folder.name)),
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": ""}),
            patch("services.career_advisor.dotenv_values", return_value={}),
        ]
        for context in patches:
            context.start()
            self.addCleanup(context.stop)

        self.matched_names = ["python", "machine learning", "deep learning", "pytorch", "aws", "sql", "git"]
        missing_names = ["nlp", "transformers", "tensorflow", "hugging face", "fastapi", "docker"]
        matcher = patch.object(self.backend, "semantic_skill_match", return_value=(
            [{"skill": skill, "match_type": "exact", "similarity": 1.0} for skill in self.matched_names],
            [{"skill": skill, "similarity": 0.2} for skill in missing_names],
        ))
        matcher.start()
        self.addCleanup(matcher.stop)
        sdk_patch = patch("services.career_advisor.genai.Client")
        self.sdk = sdk_patch.start()
        self.addCleanup(sdk_patch.stop)
        self.generate = self.sdk.return_value.__enter__.return_value.models.generate_content
        self.generate.return_value = SimpleNamespace(text="Your match score is 56.18%. Learn NLP, then Transformers.")

        document = Document()
        document.add_paragraph("Skills: " + ", ".join(self.matched_names))
        stream = io.BytesIO()
        document.save(stream)
        self.resume = stream.getvalue()

    def analyze(self):
        with TestClient(self.backend.app) as client:
            response = client.post(
                "/semantic-analyze",
                data={"target_role": "AI Engineer"},
                files={"file": ("resume.docx", self.resume, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["version"], "HYBRID-V8")
        self.assertEqual((result["match_score"], result["matched_weight"], result["total_weight"]), (56.18, 50, 89))
        self.assertEqual([item["skill"] for item in result["learning_roadmap"]], ["nlp", "transformers", "tensorflow", "hugging face", "fastapi", "docker"])
        self.assertEqual(get_profile(), {
            "target_role": "AI Engineer",
            "match_score": result["match_score"],
            "matched_skills": self.matched_names,
            "missing_skills": [item["skill"] for item in result["missing_skills"]],
            "learning_roadmap": [item["title"] for item in result["learning_roadmap"]],
            "resume_text": self.backend.extract_docx_text(str(next(Path(self.backend.UPLOAD_DIR).glob("*.docx"))))[:8000],
        })
        return result

    def test_success_adds_advice_and_preserves_calculated_analysis(self):
        result = self.analyze()
        self.assertEqual(result["career_advice_status"], "success")
        self.assertIn("56.18%", result["career_advice"])
        self.assertNotIn("career_advice_error", result)

    def test_missing_key_preserves_analysis_and_explains_setup(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            result = self.analyze()
        self.assertEqual(result["career_advice_status"], "not_configured")
        self.assertIsNone(result["career_advice"])
        self.assertIn("GEMINI_API_KEY", result["career_advice_error"])
        self.sdk.assert_not_called()

    def test_provider_failure_preserves_analysis_and_roadmap(self):
        self.generate.side_effect = errors.ServerError(
            503, {"error": {"code": 503, "message": "Service unavailable", "status": "UNAVAILABLE"}}
        )
        result = self.analyze()
        self.assertEqual(result["career_advice_status"], "unavailable")
        self.assertIsNone(result["career_advice"])
        self.assertIn("temporarily unavailable", result["career_advice_error"])

    def test_debug_endpoint_reports_key_presence_without_exposing_secrets(self):
        with TestClient(self.backend.app) as client:
            response = client.get("/debug-env")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"gemini_key_found": True})
        self.assertNotIn("test-key", response.text)
        self.sdk.assert_not_called()

    def test_debug_endpoint_matches_missing_key_analysis(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with TestClient(self.backend.app) as client:
                response = client.get("/debug-env")
            result = self.analyze()
        self.assertEqual(response.json(), {"gemini_key_found": False})
        self.assertEqual(result["career_advice_status"], "not_configured")

    def test_analyzed_profile_is_reused_by_copilot_without_resume_text(self):
        self.analyze()
        profile = get_profile()
        profile.pop("resume_text")
        contexts = [{"topic": "nlp", "text": "NLP includes tokenization.", "score": 0.5}]
        with patch("services.rag_service.retrieve_context", return_value=contexts):
            with TestClient(self.backend.app) as client:
                response = client.post("/career-copilot", json={"question": "What should I learn next?"})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertTrue(result["personalized"])
        self.assertEqual(result["profile"], profile)
        self.assertEqual(result["status"], "success")
        prompt = json.loads(self.generate.call_args.kwargs["contents"])
        self.assertEqual(prompt["candidate_profile"], profile)
        self.assertNotIn("filename", prompt["candidate_profile"])
        self.assertNotIn("resume_text", prompt["candidate_profile"])
        self.assertEqual(profile["match_score"], 56.18)

    def test_interview_resume_excerpt_is_limited_to_8000_characters(self):
        document = Document()
        text = "Project: CareerGraph. " * 500
        document.add_paragraph(text)
        stream = io.BytesIO()
        document.save(stream)
        self.resume = stream.getvalue()
        self.analyze()
        self.assertEqual(get_profile()["resume_text"], text[:8000])

    def test_invalid_analysis_keeps_previous_profile(self):
        self.analyze()
        previous = get_profile()
        with TestClient(self.backend.app) as client:
            response = client.post(
                "/semantic-analyze",
                data={"target_role": "Unknown Role"},
                files={"file": ("resume.docx", self.resume)},
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(get_profile(), previous)


if __name__ == "__main__":
    unittest.main()
