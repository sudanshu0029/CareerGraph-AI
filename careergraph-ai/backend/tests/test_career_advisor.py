from copy import deepcopy
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from google.genai import errors
from dotenv import dotenv_values
import httpx

from services.career_advisor import (
    CareerAdvisorError,
    ENV_FILE,
    WORKSPACE_ENV_FILE,
    generate_career_advice,
    get_gemini_configuration,
)


class CareerAdvisorTests(unittest.TestCase):
    def setUp(self):
        environment = patch.dict(os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": ""})
        environment.start()
        self.addCleanup(environment.stop)
        loader = patch("services.career_advisor.dotenv_values", return_value={})
        self.settings_loader = loader.start()
        self.addCleanup(loader.stop)
        client_patch = patch("services.career_advisor.genai.Client")
        self.client_factory = client_patch.start()
        self.addCleanup(client_patch.stop)
        self.client = self.client_factory.return_value.__enter__.return_value
        self.client.models.generate_content.return_value = SimpleNamespace(text="  Focus on NLP next.  ")
        self.analysis = {
            "target_role": "AI Engineer",
            "match_score": 56.18,
            "matched_skills": [{"skill": "python", "evidence": "private-contact@example.com"}],
            "missing_skills": [{"skill": "nlp", "priority": "high", "weight": 8, "evidence": "private evidence"}],
            "roadmap": [{"step": 1, "skill": "nlp", "title": "Natural Language Processing", "prerequisites": []}],
        }

    def test_generates_advice_from_summary_without_private_evidence(self):
        original = deepcopy(self.analysis)
        self.assertEqual(generate_career_advice(**self.analysis), "Focus on NLP next.")
        call = self.client.models.generate_content.call_args.kwargs
        summary = json.loads(call["contents"])
        self.assertEqual(summary["match_score"], 56.18)
        self.assertEqual(summary["matched_skills"], ["python"])
        self.assertEqual(summary["missing_skills"], [{"skill": "nlp", "priority": "high", "weight": 8}])
        self.assertEqual(summary["learning_roadmap"], self.analysis["roadmap"])
        self.assertNotIn("private", call["contents"])
        self.assertEqual(self.analysis, original)
        self.client_factory.return_value.__exit__.assert_called_once()

    def test_missing_and_placeholder_keys_do_not_call_gemini(self):
        for key in ["", "  ", "your_api_key_here", "your_gemini_api_key_here", "PASTE_YOUR_REAL_KEY_HERE", "paste_your_actual_key_here", "YOUR_REAL_KEY", "YOUR_REAL_GEMINI_API_KEY"]:
            with self.subTest(key=key), patch.dict(os.environ, {"GEMINI_API_KEY": key}):
                with self.assertRaises(CareerAdvisorError) as caught:
                    generate_career_advice(**self.analysis)
                self.assertEqual(caught.exception.status, "not_configured")
        self.client_factory.assert_not_called()

    def test_model_can_be_configured(self):
        with patch.dict(os.environ, {"GEMINI_MODEL": "configured-test-model"}):
            generate_career_advice(**self.analysis)
        self.assertEqual(self.client.models.generate_content.call_args.kwargs["model"], "configured-test-model")

    def test_key_added_to_env_file_is_used_without_restarting(self):
        with TemporaryDirectory() as folder:
            env_file = Path(folder) / ".env"
            env_file.write_text("GEMINI_API_KEY=\n", encoding="utf-8")
            with (
                patch.dict(os.environ, {"GEMINI_API_KEY": ""}),
                patch("services.career_advisor.ENV_FILE", env_file),
                patch("services.career_advisor.WORKSPACE_ENV_FILE", Path(folder) / "workspace.env"),
                patch("services.career_advisor.dotenv_values", wraps=dotenv_values),
            ):
                with self.assertRaises(CareerAdvisorError):
                    generate_career_advice(**self.analysis)
                env_file.write_text("GEMINI_API_KEY=local-test-key\n", encoding="utf-8")
                self.assertEqual(generate_career_advice(**self.analysis), "Focus on NLP next.")
                self.assertEqual(self.client_factory.call_args.kwargs["api_key"], "local-test-key")

    def test_backend_file_overrides_stale_shell_key(self):
        self.settings_loader.side_effect = lambda path, **kwargs: (
            {"GEMINI_API_KEY": "fresh-local-key", "GEMINI_MODEL": "local-model"}
            if path == ENV_FILE else {}
        )
        self.assertEqual(get_gemini_configuration(), ("fresh-local-key", "local-model"))

    def test_workspace_file_is_used_when_backend_key_is_empty(self):
        self.settings_loader.side_effect = lambda path, **kwargs: (
            {"GEMINI_API_KEY": "workspace-key"} if path == WORKSPACE_ENV_FILE
            else {"GEMINI_API_KEY": ""}
        )
        key, _ = get_gemini_configuration()
        self.assertEqual(key, "workspace-key")

    def test_placeholder_in_backend_does_not_hide_workspace_key(self):
        self.settings_loader.side_effect = lambda path, **kwargs: (
            {"GEMINI_API_KEY": "workspace-key"} if path == WORKSPACE_ENV_FILE
            else {"GEMINI_API_KEY": "YOUR_REAL_KEY"}
        )
        key, _ = get_gemini_configuration()
        self.assertEqual(key, "workspace-key")

    def test_windows_utf8_bom_file_is_read_outside_backend_directory(self):
        with TemporaryDirectory() as folder:
            env_file = Path(folder) / ".env"
            env_file.write_text("GEMINI_API_KEY=notepad-test-key\n", encoding="utf-8-sig")
            with (
                patch("services.career_advisor.ENV_FILE", env_file),
                patch("services.career_advisor.WORKSPACE_ENV_FILE", Path(folder) / "workspace.env"),
                patch("services.career_advisor.dotenv_values", wraps=dotenv_values),
            ):
                self.assertEqual(get_gemini_configuration()[0], "notepad-test-key")

    def test_quota_failure_has_clear_message_without_provider_details(self):
        self.client.models.generate_content.side_effect = errors.ClientError(
            429, {"error": {"code": 429, "message": "secret-request-details", "status": "RESOURCE_EXHAUSTED"}}
        )
        with self.assertRaises(CareerAdvisorError) as caught:
            generate_career_advice(**self.analysis)
        self.assertEqual(caught.exception.status, "unavailable")
        self.assertIn("quota", str(caught.exception))
        self.assertNotIn("secret-request-details", str(caught.exception))

    def test_timeout_returns_controlled_error(self):
        self.client.models.generate_content.side_effect = httpx.ReadTimeout("secret-request-details")
        with self.assertRaises(CareerAdvisorError) as caught:
            generate_career_advice(**self.analysis)
        self.assertEqual(caught.exception.status, "unavailable")
        self.assertNotIn("secret-request-details", str(caught.exception))

    def test_blocked_or_empty_response_is_not_reported_as_success(self):
        for text in [None, "", "  "]:
            with self.subTest(text=text):
                self.client.models.generate_content.return_value = SimpleNamespace(text=text)
                with self.assertRaises(CareerAdvisorError) as caught:
                    generate_career_advice(**self.analysis)
                self.assertEqual(caught.exception.status, "unavailable")


if __name__ == "__main__":
    unittest.main()
