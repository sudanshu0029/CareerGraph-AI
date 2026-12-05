import unittest

from services.profile_store import get_profile, save_profile


class ProfileStoreTests(unittest.TestCase):
    def setUp(self):
        save_profile(None)
        self.addCleanup(save_profile, None)

    def test_profile_is_empty_before_analysis(self):
        self.assertIsNone(get_profile())

    def test_caller_cannot_change_saved_profile_through_shared_lists(self):
        profile = {"target_role": "AI Engineer", "matched_skills": ["python"]}
        save_profile(profile)
        profile["matched_skills"].append("docker")
        returned = get_profile()
        returned["matched_skills"].append("nlp")
        self.assertEqual(get_profile(), {"target_role": "AI Engineer", "matched_skills": ["python"]})

    def test_latest_profile_replaces_previous_profile_and_can_be_cleared(self):
        save_profile({"target_role": "AI Engineer"})
        save_profile({"target_role": "Data Scientist"})
        self.assertEqual(get_profile(), {"target_role": "Data Scientist"})
        save_profile(None)
        self.assertIsNone(get_profile())


if __name__ == "__main__":
    unittest.main()
