import unittest

from services.skill_extractor import extract_skills


class SkillExtractorTests(unittest.TestCase):
    def test_javascript_and_digital_do_not_imply_java_or_git(self):
        self.assertEqual(extract_skills("JavaScript developer in digital marketing."), ["javascript"])

    def test_similar_words_do_not_count_as_skills(self):
        self.assertEqual(extract_skills("Draws diagrams, reacts thoughtfully, uses a pythonic style."), [])

    def test_real_skills_match_case_insensitively_with_punctuation(self):
        self.assertEqual(set(extract_skills("JAVA, JavaScript; Git/GitHub. (Python)")),
                         {"java", "javascript", "git", "github", "python"})

    def test_multiword_skills_allow_line_breaks_and_extra_spaces(self):
        self.assertEqual(set(extract_skills("Machine\nLearning; DATA   VISUALIZATION; scikit-learn")),
                         {"machine learning", "data visualization", "scikit-learn"})

    def test_repeated_skills_are_returned_once(self):
        self.assertEqual(extract_skills("Python python PYTHON"), ["python"])


if __name__ == "__main__":
    unittest.main()
