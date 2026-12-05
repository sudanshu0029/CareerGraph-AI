SKILL_DETAILS = {
    "nlp": {
        "title": "Natural Language Processing",
        "why": "Needed to understand and process human language.",
        "topics": [
            "Text preprocessing",
            "Tokenization",
            "Stopwords",
            "Stemming and lemmatization",
            "Text classification",
        ],
        "prerequisites": [],
    },
    "transformers": {
        "title": "Transformers",
        "why": "Modern NLP models such as BERT and GPT are based on Transformers.",
        "topics": [
            "Attention mechanism",
            "Self-attention",
            "Transformer architecture",
            "BERT basics",
            "Transformer embeddings",
        ],
        "prerequisites": ["nlp"],
    },
    "hugging face": {
        "title": "Hugging Face",
        "why": "Used to work with pretrained Transformer models.",
        "topics": [
            "Transformers library",
            "Tokenizers",
            "Pipelines",
            "Loading pretrained models",
            "Model inference",
        ],
        "prerequisites": ["transformers"],
    },
    "tensorflow": {
        "title": "TensorFlow",
        "why": "Useful deep-learning framework for building and training neural networks.",
        "topics": [
            "Tensors",
            "Neural networks",
            "Keras",
            "Training models",
            "Model evaluation",
        ],
        "prerequisites": ["deep learning"],
    },
    "fastapi": {
        "title": "FastAPI",
        "why": "Used to expose AI models through REST APIs.",
        "topics": [
            "REST APIs",
            "GET and POST",
            "Request validation",
            "API responses",
            "Model serving",
        ],
        "prerequisites": ["python"],
    },
    "docker": {
        "title": "Docker",
        "why": "Used to package applications so they run consistently anywhere.",
        "topics": [
            "Containers",
            "Docker images",
            "Dockerfile",
            "Ports",
            "Container deployment",
        ],
        "prerequisites": [],
    },
}

PRIORITY_ORDER = {"high": 1, "medium": 2, "low": 3}


def generate_roadmap(missing_skills):
    """Prioritize ready skills, learning missing prerequisites before dependents."""
    remaining = sorted(
        missing_skills,
        key=lambda item: (
            PRIORITY_ORDER.get(item["priority"], 99),
            -item["weight"],
        ),
    )
    remaining_skills = {item["skill"] for item in remaining}
    roadmap = []

    while remaining:
        for index, item in enumerate(remaining):
            skill = item["skill"]
            details = SKILL_DETAILS.get(skill, {
                "title": skill.title(),
                "why": "Useful for the selected role.",
                "topics": [],
                "prerequisites": [],
            })

            # Prerequisites absent from the missing list need no extra roadmap step.
            if any(prerequisite in remaining_skills for prerequisite in details["prerequisites"]):
                continue

            roadmap.append({
                "step": len(roadmap) + 1,
                "skill": skill,
                "title": details["title"],
                "priority": item["priority"],
                "weight": item["weight"],
                "why_learn": details["why"],
                "topics": list(details["topics"]),
                "prerequisites": list(details["prerequisites"]),
            })
            remaining.pop(index)
            remaining_skills.remove(skill)
            break
        else:
            raise ValueError("Circular prerequisites in learning roadmap")

    return roadmap
