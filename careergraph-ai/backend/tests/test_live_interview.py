import datetime
import importlib
import os
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from google.genai import errors, types
import httpx

from services import live_interview_service as service
from services.interview_service import InterviewError


class LiveInterviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        for context in (
            patch.dict(os.environ, {"GEMINI_API_KEY": "private-test-key", "GEMINI_MODEL": "gemini-flash-lite-latest"}),
            patch("services.career_advisor.dotenv_values", return_value={}),
        ):
            context.start()
            self.addCleanup(context.stop)
        sdk_patch = patch("services.career_advisor.genai.Client")
        self.sdk = sdk_patch.start()
        self.addCleanup(sdk_patch.stop)
        self.create = self.sdk.return_value.__enter__.return_value.auth_tokens.create
        self.create.return_value = SimpleNamespace(name="auth_tokens/unit-test-only")

    def test_token_is_single_use_with_utc_expiries_and_audio_constraints(self):
        before = datetime.datetime.now(tz=datetime.timezone.utc)
        result = service.create_live_interview_token()
        after = datetime.datetime.now(tz=datetime.timezone.utc)
        self.assertEqual(result, {
            "status": "success", "token": "auth_tokens/unit-test-only", "model": "gemini-3.8-live",
            "session_start_window_seconds": 60, "session_duration_minutes": 30,
        })
        config = self.create.call_args.kwargs["config"]
        self.assertEqual(config.uses, 1)
        self.assertEqual(config.http_options.api_version, "v1beta")
        self.assertEqual(config.live_connect_constraints.model, "gemini-3.8-live")
        self.assertEqual(config.live_connect_constraints.config.response_modalities, [types.Modality.AUDIO])
        self.assertIsNotNone(config.live_connect_constraints.config.session_resumption)
        self.assertIsNotNone(config.live_connect_constraints.config.input_audio_transcription)
        self.assertIsNotNone(config.live_connect_constraints.config.output_audio_transcription)
        self.assertIn("Do not start a full interview", config.live_connect_constraints.config.system_instruction)
        self.assertIsNone(config.lock_additional_fields)
        self.assertLessEqual(before + datetime.timedelta(minutes=30), config.expire_time)
        self.assertLessEqual(config.expire_time, after + datetime.timedelta(minutes=30))
        self.assertEqual(config.expire_time - config.new_session_expire_time, datetime.timedelta(minutes=29))
        self.assertEqual(config.expire_time.utcoffset(), datetime.timedelta(0))
        self.sdk.return_value.__exit__.assert_called_once()

    def test_missing_key_returns_actionable_error_without_provider_call(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with TestClient(self.backend.app) as client:
                response = client.post("/interview/live-token")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["status"], "not_configured")
        self.assertIn("GEMINI_API_KEY", response.json()["detail"])
        self.sdk.assert_not_called()

    def test_interview_token_locks_backend_authority_and_preserves_test_mode(self):
        with TestClient(self.backend.app) as client:
            response = client.post("/interview/live-token?mode=interview")
            self.assertEqual(response.status_code, 200)
            instruction = self.create.call_args.kwargs["config"].live_connect_constraints.config.system_instruction
            self.assertIn("SPEAK_QUESTION", instruction)
            self.assertIn("backend exclusively controls", instruction)
            self.assertIn("wait silently", instruction)
            self.assertEqual(client.post("/interview/live-token?mode=invalid").status_code, 422)

    def test_profile_endpoint_exposes_readiness_and_roles_without_resume_or_scores(self):
        with TestClient(self.backend.app) as client:
            with patch.object(self.backend, "get_profile", return_value=None):
                self.assertFalse(client.get("/interview/profile").json()["profile_available"])
            with patch.object(self.backend, "get_profile", return_value={"target_role": "AI Engineer", "resume_text": "private resume", "match_score": 88}):
                response = client.get("/interview/profile")
                self.assertTrue(response.json()["profile_available"])
                self.assertIn("AI Engineer", response.json()["available_roles"])
                self.assertNotIn("private resume", response.text)
                self.assertNotIn("match_score", response.text)

    def test_provider_errors_never_expose_keys_or_token_details(self):
        failures = [
            errors.ClientError(code, {"error": {"code": code, "message": "private-test-key auth_tokens/private-provider-detail"}})
            for code in (400, 401, 403, 404, 429)
        ] + [
            errors.ServerError(503, {"error": {"code": 503, "message": "private-test-key auth_tokens/private-provider-detail"}}),
            httpx.ReadTimeout("private-test-key auth_tokens/private-provider-detail"),
            ValueError("private-test-key auth_tokens/private-provider-detail"),
        ]
        with TestClient(self.backend.app) as client:
            for failure in failures:
                with self.subTest(error=type(failure).__name__, code=getattr(failure, "code", None)):
                    self.create.side_effect = failure
                    response = client.post("/interview/live-token")
                    self.assertEqual(response.status_code, 503)
                    self.assertEqual(response.json()["status"], "unavailable")
                    self.assertNotIn("private-test-key", response.text)
                    self.assertNotIn("auth_tokens/", response.text)

    def test_invalid_token_is_not_returned_as_success(self):
        for name in (None, "", "unusable-token"):
            with self.subTest(name=name):
                self.create.return_value = SimpleNamespace(name=name)
                with self.assertRaises(InterviewError) as caught:
                    service.create_live_interview_token()
                self.assertEqual(caught.exception.status_code, 502)

    def test_endpoint_returns_browser_token_with_no_store_headers(self):
        with TestClient(self.backend.app) as client:
            response = client.post("/interview/live-token")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["token"], "auth_tokens/unit-test-only")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.headers["pragma"], "no-cache")
        self.assertNotIn("private-test-key", response.text)


if __name__ == "__main__":
    unittest.main()
