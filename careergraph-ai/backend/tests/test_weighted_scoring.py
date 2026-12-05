import unittest

from services.role_matcher import (
    calculate_match,
    calculate_weighted_score,
    get_skill_weights,
    load_roles,
)
from services.skill_extractor import extract_skills


class WeightedScoringTests(unittest.TestCase):
    def test_requested_ai_engineer_example(self):
        result = calculate_match(
            ["Python", "machine learning", "deep learning", "pytorch", "aws", "sql", "git"],
            "AI Engineer",
        )
        self.assertEqual(result["matched_weight"], 50)
        self.assertEqual(result["total_weight"], 89)
        self.assertEqual(result["match_score"], 56.18)
        self.assertEqual(result["total_matched_skills"], 7)

    def test_python_contributes_more_than_git(self):
        python = calculate_match(["python"], "AI Engineer")
        git = calculate_match(["git"], "AI Engineer")
        self.assertEqual(python["match_score"], 11.24)
        self.assertEqual(git["match_score"], 3.37)

    def test_every_weighted_role_has_zero_and_full_score(self):
        for role, details in load_roles().items():
            with self.subTest(role=role):
                empty = calculate_match([], role)
                full = calculate_match(list(details["required_skills"]), role)
                self.assertEqual(empty["match_score"], 0)
                self.assertEqual(empty["matched_weight"], 0)
                self.assertEqual(full["match_score"], 100)
                self.assertEqual(full["matched_weight"], full["total_weight"])
                self.assertEqual(full["missing_skills"], [])

    def test_duplicate_matches_do_not_inflate_score(self):
        result = calculate_weighted_score(["python", "python"], {"python": 10, "git": 3})
        self.assertEqual(result["matched_weight"], 10)
        self.assertEqual(result["match_score"], 76.92)

    def test_empty_or_zero_weights_do_not_divide_by_zero(self):
        self.assertEqual(calculate_weighted_score([], {})["match_score"], 0)
        self.assertEqual(calculate_weighted_score(["python"], {"python": 0})["match_score"], 0)

    def test_existing_software_engineer_role_remains_supported(self):
        result = calculate_match(["python"], "Software Engineer")
        self.assertEqual(result["match_score"], 11.11)
        self.assertEqual(result["total_required_skills"], 9)
        self.assertEqual(get_skill_weights(["python", "git"]), {"python": 1, "git": 1})

    def test_data_science_skills_are_detectable_by_basic_analysis(self):
        skills = extract_skills("Statistics; Matplotlib; Data Visualization; Feature Engineering")
        self.assertEqual(set(skills), {"statistics", "matplotlib", "data visualization", "feature engineering"})


if __name__ == "__main__":
    unittest.main()
