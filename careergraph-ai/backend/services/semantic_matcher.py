print("NEW HYBRID SEMANTIC MATCHER LOADED", flush=True)

import re

try:
    from sentence_transformers import SentenceTransformer, util

    model = SentenceTransformer("all-MiniLM-L6-v2", local_files_only=True)
except Exception as error:
    # The API must still start when the Hugging Face model is not cached or
    # network access is unavailable. Exact/alias matching remains available.
    print(f"Semantic model unavailable; using exact skill matching only: {error}", flush=True)
    model = None


SKILL_ALIASES = {
    "machine learning": [
        "machine learning",
        "ml"
    ],

    "deep learning": [
        "deep learning",
        "neural network",
        "neural networks"
    ],

    "pytorch": [
        "pytorch",
        "torch"
    ],

    "tensorflow": [
        "tensorflow",
        "keras"
    ],

    "nlp": [
        "nlp",
        "natural language processing"
    ],

    "transformers": [
        "transformer",
        "transformers",
        "bert",
        "roberta",
        "deberta"
    ],

    "hugging face": [
        "hugging face",
        "huggingface"
    ],

    "aws": [
        "aws",
        "amazon web services"
    ],

    "sql": [
        "sql",
        "mysql",
        "postgresql"
    ],

    "git": [
        "git",
        "github"
    ],

    "python": [
        "python"
    ],

    "docker": [
        "docker"
    ],

    "fastapi": [
        "fastapi"
    ]
}


def normalize_text(text: str):
    text = text.lower()
    text = re.sub(r"\s+", " ", text)

    return text.strip()


def split_resume_text(text: str):

    chunks = re.split(
        r"[.\n;•|]+",
        text
    )

    cleaned_chunks = []

    for chunk in chunks:

        chunk = chunk.strip()

        if len(chunk) > 3:
            cleaned_chunks.append(chunk)

    return cleaned_chunks


def has_exact_skill(resume_text, skill):

    aliases = SKILL_ALIASES.get(
        skill,
        [skill]
    )

    for alias in aliases:

        pattern = r"(?<!\w)" + re.escape(alias.lower()) + r"(?!\w)"

        if re.search(
            pattern,
            resume_text
        ):
            return True

    return False


def semantic_skill_match(
    resume_text: str,
    required_skills: list,
    threshold: float = 0.50
):

    normalized_resume = normalize_text(
        resume_text
    )

    chunks = split_resume_text(
        resume_text
    )

    chunk_embeddings = model.encode(
        chunks,
        convert_to_tensor=True
    ) if chunks and model is not None else None

    matched_skills = []
    missing_skills = []

    for skill in required_skills:

        # --------------------------------
        # Method 1: Exact / Alias Matching
        # --------------------------------

        if has_exact_skill(
            normalized_resume,
            skill
        ):

            matched_skills.append({
                "skill": skill,
                "match_type": "exact",
                "similarity": 1.0
            })

            continue

        # --------------------------------
        # Method 2: Semantic AI Matching
        # --------------------------------

        if not chunks or model is None:
            missing_skills.append({"skill": skill, "similarity": 0.0})
            continue

        skill_embedding = model.encode(
            skill,
            convert_to_tensor=True
        )

        similarities = util.cos_sim(
            skill_embedding,
            chunk_embeddings
        )[0]

        best_index = int(
            similarities.argmax()
        )

        best_score = float(
            similarities[best_index]
        )

        best_evidence = chunks[
            best_index
        ]

        if best_score >= threshold:

            matched_skills.append({
                "skill": skill,
                "match_type": "semantic",
                "similarity": round(
                    best_score,
                    2
                ),
                "evidence": best_evidence
            })

        else:

            missing_skills.append({
                "skill": skill,
                "similarity": round(
                    best_score,
                    2
                )
            })

    return matched_skills, missing_skills
