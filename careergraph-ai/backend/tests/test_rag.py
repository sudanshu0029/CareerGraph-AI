"""Exercise real local Qdrant with deterministic embeddings; no model download."""

import importlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
import sys
import unittest
from unittest.mock import Mock, patch

import numpy as np
from fastapi.testclient import TestClient
from google.genai import errors
import httpx

from services import rag_service
from services.profile_store import get_profile, save_profile


class RagTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic_module = ModuleType("services.semantic_matcher")
        semantic_module.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic_module}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        save_profile(None)
        self.addCleanup(save_profile, None)
        rag_service.close_knowledge_base()
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path_patch = patch.object(rag_service, "QDRANT_PATH", Path(folder.name) / "qdrant")
        path_patch.start()
        self.addCleanup(path_patch.stop)
        self.model = Mock()
        self.model.get_sentence_embedding_dimension.return_value = 3
        self.model.encode.side_effect = self.encode
        model_patch = patch.object(rag_service, "get_embedding_model", return_value=self.model)
        model_patch.start()
        self.addCleanup(model_patch.stop)
        self.addCleanup(rag_service.close_knowledge_base)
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
        self.generate.return_value = SimpleNamespace(text="  Learn NLP, embeddings and attention first.  ")

    @staticmethod
    def encode(text):
        if isinstance(text, list):
            return np.array([RagTests.encode(item) for item in text])
        text = text.lower()
        if "transformer" in text:
            return np.array([1.0, 0.0, 0.0])
        if "docker" in text:
            return np.array([0.0, 1.0, 0.0])
        return np.array([0.0, 0.0, 1.0])

    def test_initialization_is_repeatable_and_derives_vector_dimensions(self):
        with TestClient(self.backend.app) as client:
            for _ in range(2):
                response = client.get("/rag/init")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"status": "success", "documents_indexed": 12})
            database = rag_service._get_client()
            self.assertEqual(database.count(rag_service.COLLECTION_NAME).count, 12)
            vectors = database.get_collection(rag_service.COLLECTION_NAME).config.params.vectors
            self.assertEqual(vectors.size, 3)
            self.assertEqual(vectors.distance.value, "Cosine")

    def test_search_returns_ranked_payloads_and_persists_after_reopening(self):
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
        self.assertIsNone(rag_service._client)
        with TestClient(self.backend.app) as client:
            response = client.get("/rag/search", params={"question": "  Docker containers?  "})
            self.assertEqual(response.status_code, 200)
            result = response.json()
            self.assertEqual(result["question"], "Docker containers?")
            contexts = result["retrieved_context"]
            self.assertEqual(len(contexts), 3)
            self.assertEqual(contexts[0]["topic"], "docker")
            self.assertIn("containers", contexts[0]["text"])
            self.assertEqual(contexts[0]["score"], 1.0)
            self.assertEqual([item["score"] for item in contexts], sorted(
                [item["score"] for item in contexts], reverse=True,
            ))

    def test_search_before_initialization_explains_next_step(self):
        with TestClient(self.backend.app) as client:
            response = client.get("/rag/search", params={"question": "Transformers?"})
        self.assertEqual(response.status_code, 409)
        self.assertIn("/rag/init", response.json()["detail"])
        self.model.encode.assert_not_called()

    def test_question_validation_rejects_missing_blank_and_oversized_input(self):
        with TestClient(self.backend.app) as client:
            for params in ({}, {"question": ""}, {"question": " \n "}, {"question": "x" * 4001}):
                with self.subTest(params_length=len(params.get("question", ""))):
                    self.assertEqual(client.get("/rag/search", params=params).status_code, 422)
        self.model.encode.assert_not_called()

    def test_database_lock_error_is_actionable(self):
        with patch.object(rag_service, "QdrantClient", side_effect=RuntimeError("locked")):
            with TestClient(self.backend.app) as client:
                response = client.get("/rag/search", params={"question": "Transformers?"})
        self.assertEqual(response.status_code, 503)
        self.assertIn("one backend worker", response.json()["detail"])

    def test_invalid_knowledge_does_not_create_a_collection(self):
        invalid_file = Path(rag_service.QDRANT_PATH).parent / "invalid.json"
        invalid_file.write_text(json.dumps([
            {"id": 1, "topic": "a", "text": "a"},
            {"id": 1, "topic": "duplicate", "text": "b"},
        ]), encoding="utf-8")
        with patch.object(rag_service, "KNOWLEDGE_FILE", invalid_file):
            with TestClient(self.backend.app) as client:
                response = client.get("/rag/init")
        self.assertEqual(response.status_code, 503)
        self.assertIn("career_knowledge.json", response.json()["detail"])
        self.model.encode.assert_not_called()
        self.assertFalse(rag_service.QDRANT_PATH.exists())

    def test_copilot_generates_from_retrieved_context_and_returns_sources(self):
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
            response = client.post("/career-copilot", json={"question": "  What before Transformers?  "})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["status"], "success")
        self.assertFalse(result["personalized"])
        self.assertIsNone(result["profile"])
        self.assertEqual(result["answer"], "Learn NLP, embeddings and attention first.")
        self.assertEqual(len(result["sources"]), 3)
        call = self.generate.call_args.kwargs
        prompt = json.loads(call["contents"])
        self.assertEqual(prompt["question"], "What before Transformers?")
        self.assertEqual(prompt["careergraph_knowledge"], result["sources"])
        self.assertIsNone(prompt["candidate_profile"])
        self.assertEqual(call["model"], "test-model")
        self.assertIn("ONLY the supplied CareerGraph knowledge", call["config"].system_instruction)
        self.assertIn("does not currently have enough information", call["config"].system_instruction)
        self.assertIn("analyze a resume first", call["config"].system_instruction)
        self.assertEqual(self.sdk.call_args.kwargs["http_options"].timeout, 30_000)
        self.sdk.return_value.__exit__.assert_called_once()

    def test_copilot_missing_key_returns_sources_without_calling_provider(self):
        save_profile(self.sample_profile())
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
            with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
                response = client.post("/career-copilot", json={"question": "Transformers?"})
        result = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(result["status"], "not_configured")
        self.assertTrue(result["personalized"])
        self.assertEqual(result["profile"], self.sample_profile())
        self.assertIsNone(result["answer"])
        self.assertEqual(len(result["sources"]), 3)
        self.assertIn("GEMINI_API_KEY", result["error"])
        self.sdk.assert_not_called()

    def test_copilot_provider_failure_preserves_sources_and_hides_provider_details(self):
        save_profile(self.sample_profile())
        failures = [
            errors.ClientError(429, {"error": {"code": 429, "message": "secret-provider-details"}}),
            errors.ClientError(401, {"error": {"code": 401, "message": "secret-provider-details"}}),
            errors.ClientError(404, {"error": {"code": 404, "message": "secret-provider-details"}}),
            errors.ServerError(503, {"error": {"code": 503, "message": "secret-provider-details"}}),
            httpx.ReadTimeout("secret-provider-details"),
        ]
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
            for failure in failures:
                with self.subTest(failure=type(failure).__name__):
                    self.generate.side_effect = failure
                    response = client.post("/career-copilot", json={"question": "Transformers?"})
                    self.assertEqual(response.status_code, 200)
                    result = response.json()
                    self.assertEqual(result["status"], "unavailable")
                    self.assertTrue(result["personalized"])
                    self.assertEqual(result["profile"], self.sample_profile())
                    self.assertIsNone(result["answer"])
                    self.assertEqual(len(result["sources"]), 3)
                    self.assertNotIn("secret-provider-details", response.text)
                    self.assertNotIn("test-key", response.text)

    def test_copilot_empty_response_is_not_success(self):
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
            for text in (None, "", "  "):
                with self.subTest(text=text):
                    self.generate.return_value = SimpleNamespace(text=text)
                    response = client.post("/career-copilot", json={"question": "Transformers?"})
                    result = response.json()
                    self.assertEqual(result["status"], "unavailable")
                    self.assertIsNone(result["answer"])
                    self.assertEqual(len(result["sources"]), 3)

    def test_copilot_requires_valid_question(self):
        with TestClient(self.backend.app) as client:
            for body in ({}, {"question": " \n "}, {"question": "x" * 4001}, {"question": None}):
                self.assertEqual(client.post("/career-copilot", json=body).status_code, 422)
        self.sdk.assert_not_called()
        self.model.encode.assert_not_called()

    def test_copilot_requires_initialized_knowledge(self):
        with TestClient(self.backend.app) as client:
            response = client.post("/career-copilot", json={"question": "Transformers?"})
        self.assertEqual(response.status_code, 409)
        self.assertIn("/rag/init", response.json()["detail"])
        self.sdk.assert_not_called()

    def test_copilot_no_context_does_not_ask_gemini_to_invent_an_answer(self):
        with patch.object(rag_service, "retrieve_context", return_value=[]):
            result = rag_service.answer_with_rag("Uncovered topic?")
        self.assertEqual(result["status"], "insufficient_context")
        self.assertIn("does not currently have enough information", result["answer"])
        self.assertIn("Analyze a resume first", result["answer"])
        self.assertEqual(result["sources"], [])
        self.sdk.assert_not_called()

    @staticmethod
    def sample_profile():
        return {
            "target_role": "AI Engineer",
            "match_score": 56.18,
            "matched_skills": ["python", "machine learning", "deep learning", "pytorch", "aws", "sql", "git"],
            "missing_skills": ["nlp", "transformers", "tensorflow", "hugging face", "fastapi", "docker"],
            "learning_roadmap": ["Natural Language Processing", "Transformers", "TensorFlow", "Hugging Face", "FastAPI", "Docker"],
        }

    def test_personalized_prompt_preserves_profile_score_skills_and_roadmap(self):
        profile = self.sample_profile()
        save_profile({**profile, "resume_text": "Private resume contact: private@example.com"})
        with TestClient(self.backend.app) as client:
            client.get("/rag/init")
            response = client.post("/career-copilot", json={"question": "Do I need Python before Transformers?"})
        result = response.json()
        self.assertEqual(result["status"], "success")
        self.assertTrue(result["personalized"])
        self.assertEqual(result["profile"], profile)
        call = self.generate.call_args.kwargs
        self.assertEqual(json.loads(call["contents"])["candidate_profile"], profile)
        instruction = call["config"].system_instruction
        self.assertIn("Preserve the supplied match_score", instruction)
        self.assertIn("learning_roadmap order", instruction)
        self.assertIn("Do not invent skills", instruction)
        self.assertNotIn("private@example.com", call["contents"])
        self.assertNotIn("resume_text", result["profile"])
        self.assertIn("resume_text", get_profile())


if __name__ == "__main__":
    unittest.main()
