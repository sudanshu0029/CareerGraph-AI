import re


SKILLS = [
    "python",
    "java",
    "javascript",
    "react",
    "fastapi",
    "flask",
    "django",
    "machine learning",
    "deep learning",
    "pytorch",
    "tensorflow",
    "scikit-learn",
    "numpy",
    "pandas",
    "statistics",
    "matplotlib",
    "data visualization",
    "feature engineering",
    "nlp",
    "natural language processing",
    "transformers",
    "hugging face",
    "sql",
    "mysql",
    "postgresql",
    "mongodb",
    "aws",
    "azure",
    "docker",
    "git",
    "github",
    "opencv"
]


def extract_skills(text: str):

    text = text.lower()

    detected_skills = []

    for skill in SKILLS:
        pattern = r"(?<!\w)" + r"\s+".join(re.escape(word) for word in skill.split()) + r"(?!\w)"
        if re.search(pattern, text):
            detected_skills.append(skill)

    return detected_skills
