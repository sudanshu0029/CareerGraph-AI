from copy import deepcopy
import unittest
from unittest.mock import patch

from services.roadmap_generator import SKILL_DETAILS, generate_roadmap


class RoadmapTests(unittest.TestCase):
    def test_existing_resume_gaps_produce_requested_roadmap(self):
        missing = [
            {"skill": "docker", "priority": "medium", "weight": 5},
            {"skill": "hugging face", "priority": "medium", "weight": 6},
            {"skill": "transformers", "priority": "high", "weight": 8},
            {"skill": "tensorflow", "priority": "medium", "weight": 7},
            {"skill": "nlp", "priority": "high", "weight": 8},
            {"skill": "fastapi", "priority": "medium", "weight": 5},
        ]
        roadmap = generate_roadmap(missing)
        self.assertEqual(
            [item["skill"] for item in roadmap],
            ["nlp", "transformers", "tensorflow", "hugging face", "docker", "fastapi"],
        )
        self.assertEqual([item["step"] for item in roadmap], [1, 2, 3, 4, 5, 6])
        self.assertEqual(roadmap[0]["title"], "Natural Language Processing")
        self.assertIn("Tokenization", roadmap[0]["topics"])
        self.assertTrue(roadmap[0]["why_learn"])
        self.assertEqual(roadmap[1]["prerequisites"], ["nlp"])

    def test_lower_priority_prerequisites_precede_dependents(self):
        roadmap = generate_roadmap([
            {"skill": "hugging face", "priority": "high", "weight": 10},
            {"skill": "transformers", "priority": "medium", "weight": 6},
            {"skill": "nlp", "priority": "low", "weight": 3},
        ])
        self.assertEqual([item["skill"] for item in roadmap], ["nlp", "transformers", "hugging face"])

    def test_ready_skills_follow_priority_then_weight(self):
        roadmap = generate_roadmap([
            {"skill": "git", "priority": "low", "weight": 3},
            {"skill": "docker", "priority": "medium", "weight": 5},
            {"skill": "tensorflow", "priority": "medium", "weight": 7},
            {"skill": "nlp", "priority": "high", "weight": 8},
        ])
        self.assertEqual([item["skill"] for item in roadmap], ["nlp", "tensorflow", "docker", "git"])

    def test_existing_prerequisites_are_not_added_as_extra_steps(self):
        roadmap = generate_roadmap([
            {"skill": "fastapi", "priority": "medium", "weight": 5},
        ])
        self.assertEqual(len(roadmap), 1)
        self.assertEqual(roadmap[0]["skill"], "fastapi")
        self.assertEqual(roadmap[0]["prerequisites"], ["python"])

    def test_unknown_skill_uses_fallback_details(self):
        roadmap = generate_roadmap([
            {"skill": "statistics", "priority": "high", "weight": 10},
        ])
        self.assertEqual(roadmap[0]["title"], "Statistics")
        self.assertEqual(roadmap[0]["why_learn"], "Useful for the selected role.")
        self.assertEqual(roadmap[0]["topics"], [])
        self.assertEqual(roadmap[0]["prerequisites"], [])

    def test_no_missing_skills_returns_empty_roadmap(self):
        self.assertEqual(generate_roadmap([]), [])

    def test_input_and_knowledge_base_are_not_modified(self):
        missing = [{"skill": "nlp", "priority": "high", "weight": 8}]
        original = deepcopy(missing)
        roadmap = generate_roadmap(missing)
        roadmap[0]["topics"].append("extra")
        roadmap[0]["prerequisites"].append("extra")
        self.assertEqual(missing, original)
        self.assertNotIn("extra", SKILL_DETAILS["nlp"]["topics"])
        self.assertNotIn("extra", SKILL_DETAILS["nlp"]["prerequisites"])

    def test_circular_prerequisites_fail_clearly(self):
        with patch.dict(SKILL_DETAILS, {
            "nlp": {**SKILL_DETAILS["nlp"], "prerequisites": ["transformers"]},
        }):
            with self.assertRaisesRegex(ValueError, "Circular prerequisites"):
                generate_roadmap([
                    {"skill": "nlp", "priority": "high", "weight": 8},
                    {"skill": "transformers", "priority": "high", "weight": 8},
                ])


if __name__ == "__main__":
    unittest.main()
