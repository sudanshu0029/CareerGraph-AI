import importlib.util
from pathlib import Path
import sys
from types import ModuleType
import unittest
from unittest.mock import Mock, patch


class SemanticMatcherInputTests(unittest.TestCase):
    def setUp(self):
        # Load the real matcher with a fake embedding dependency; no model download.
        embedding = ModuleType("sentence_transformers")
        self.model = Mock()
        embedding.SentenceTransformer = Mock(return_value=self.model)
        embedding.util = Mock()
        path = Path(__file__).resolve().parents[1] / "services" / "semantic_matcher.py"
        spec = importlib.util.spec_from_file_location("semantic_matcher_input_tests", path)
        self.matcher = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"sentence_transformers": embedding}):
            spec.loader.exec_module(self.matcher)

    def test_empty_resume_keeps_all_required_skills_missing(self):
        matched, missing = self.matcher.semantic_skill_match(" \n ", ["python", "sql"])
        self.assertEqual(matched, [])
        self.assertEqual([item["skill"] for item in missing], ["python", "sql"])
        self.model.encode.assert_not_called()

    def test_short_exact_skill_is_not_discarded_with_short_chunks(self):
        for text, skill in (("SQL", "sql"), ("Git", "git"), ("AWS", "aws")):
            with self.subTest(text=text):
                matched, missing = self.matcher.semantic_skill_match(text, [skill, "docker"])
                self.assertEqual([item["skill"] for item in matched], [skill])
                self.assertEqual([item["skill"] for item in missing], ["docker"])
        self.model.encode.assert_not_called()


if __name__ == "__main__":
    unittest.main()
