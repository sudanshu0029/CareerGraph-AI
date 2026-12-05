"""Evidence confidence uses the full weight budget; coverage tracks assessments."""

from copy import deepcopy
import math
import re

from services.github_store import get_github_verification
from services.interview_store import get_session
from services.profile_store import get_profile_snapshot
from services.role_matcher import get_skill_weights, load_roles


SOURCE_WEIGHTS = {"resume": 20, "github": 35, "interview": 45}
SKILL_ALIASES = {
    "python": ["python"],
    "machine learning": ["machine learning", "ml", "scikit-learn", "sklearn"],
    "deep learning": ["deep learning", "neural network", "neural networks"],
    "pytorch": ["pytorch", "torch"],
    "tensorflow": ["tensorflow", "keras"],
    "nlp": ["nlp", "natural language processing", "nltk", "spacy"],
    "transformers": ["transformers", "transformer", "bert", "roberta"],
    "hugging face": ["hugging face", "huggingface"],
    "fastapi": ["fastapi"],
    "docker": ["docker", "dockerfile", "containerization"],
    "aws": ["aws", "amazon web services", "ec2", "s3", "lambda"],
    "sql": ["sql", "mysql", "postgresql", "postgres"],
    "git": ["git", "github"],
}


def _skill_key(skill):
    return re.sub(r"[\s_-]+", " ", skill.strip().casefold())


def _valid_score(value, maximum):
    return type(value) in {int, float} and math.isfinite(value) and 0 <= value <= maximum


def text_contains_skill(text, skill):
    aliases = SKILL_ALIASES.get(_skill_key(skill), [skill.strip()])
    return any(re.search(
        r"(?<![\w])" + r"[\s_-]+".join(re.escape(part) for part in re.split(r"[\s_-]+", alias)) + r"(?![\w])",
        text or "", flags=re.IGNORECASE,
    ) for alias in aliases)


def get_interview_evidence(skill, session):
    unavailable = {"available": False, "score": None, "questions_used": 0}
    if not session:
        return unavailable
    if session.get("interview_type") != "technical":
        return {**unavailable, "reason": "HR interview is not used for technical skill evidence."}
    relevant = []
    for item in session.get("history", []):
        # Candidate answers and evaluator feedback do not determine relevance.
        fields = [item.get("question", ""), item.get("topic", ""), *item.get("expected_concepts", [])]
        if not any(text_contains_skill(text, skill) for text in fields):
            continue
        score = item.get("evaluation", {}).get("overall_score")
        if _valid_score(score, 10):
            relevant.append({"question": item.get("question"), "score": score})
    if not relevant:
        return unavailable
    return {
        "available": True,
        "score": round(sum(item["score"] for item in relevant) / len(relevant) * 10, 2),
        "questions_used": len(relevant), "questions": relevant[:5],
    }


def get_github_evidence(skill, github_result):
    unavailable = {"available": False, "score": None}
    if not github_result:
        return unavailable
    for item in github_result.get("skill_verification", []):
        if _skill_key(item.get("skill", "")) != _skill_key(skill):
            continue
        if item.get("confidence") == "not_evaluated":
            return {**unavailable, "confidence": "not_evaluated"}
        score = item.get("evidence_score")
        if not _valid_score(score, 100):
            return unavailable
        return {"available": True, "score": score, "confidence": item.get("confidence"),
                "repositories": deepcopy(item.get("repositories", [])[:5])}
    return unavailable


def calculate_fused_score(resume_score, github_evidence, interview_evidence):
    if not _valid_score(resume_score, 100):
        raise ValueError("Resume evidence score must be between 0 and 100.")
    total = resume_score * SOURCE_WEIGHTS["resume"]
    available_weight = SOURCE_WEIGHTS["resume"]
    for source, evidence in (("github", github_evidence), ("interview", interview_evidence)):
        if evidence.get("available") and _valid_score(evidence.get("score"), 100):
            total += evidence["score"] * SOURCE_WEIGHTS[source]
            available_weight += SOURCE_WEIGHTS[source]
    # Missing sources remain unavailable, but their unused weight cannot inflate
    # confidence from a resume claim or another source with limited coverage.
    total_weight = sum(SOURCE_WEIGHTS.values())
    return round(total / total_weight, 2), round(available_weight / total_weight * 100, 2)


def confidence_label(score):
    return "strong" if score >= 75 else "moderate" if score >= 50 else "limited" if score >= 25 else "low"


def build_skill_evidence(skill, profile, github_result, interview_session):
    claimed = _skill_key(skill) in {_skill_key(name) for name in profile.get("matched_skills", [])}
    resume_score = 100 if claimed else 0
    github = get_github_evidence(skill, github_result)
    interview = get_interview_evidence(skill, interview_session)
    score, coverage = calculate_fused_score(resume_score, github, interview)
    return {
        "skill": skill, "resume": {"claimed": claimed, "score": resume_score},
        "github": github, "interview": interview, "confidence_score": score,
        "confidence_level": confidence_label(score), "evidence_coverage": coverage,
    }


def get_role_weights(role):
    # Reuse the actual required_skills schema, including legacy equal-weight lists.
    role_data = load_roles().get(role, {})
    required = role_data.get("required_skills", role_data) if isinstance(role_data, dict) else role_data
    return get_skill_weights(required)


def build_evidence_profile(session_id=None):
    profile, revision = get_profile_snapshot()
    if not profile:
        raise ValueError("Analyze a resume first.")
    github = get_github_verification(profile_revision=revision)
    session = get_session(session_id) if session_id else None
    if session_id and not session:
        raise ValueError("Interview session not found.")
    if session:
        same_profile = session.get("profile_revision") == revision if "profile_revision" in session else session.get("profile") == profile
        if not same_profile:
            raise ValueError("Interview belongs to a different resume analysis. Use a matching interview session.")
    names, seen = [], set()
    for skill in profile.get("matched_skills", []) + profile.get("missing_skills", []):
        if _skill_key(skill) not in seen:
            names.append(skill)
            seen.add(_skill_key(skill))
    skills = [build_skill_evidence(skill, profile, github, session) for skill in names]
    role = profile.get("target_role")
    weights = {_skill_key(skill): weight for skill, weight in get_role_weights(role).items()}
    total_weight = sum(weights.get(_skill_key(item["skill"]), 1) for item in skills)
    readiness = sum(item["confidence_score"] * weights.get(_skill_key(item["skill"]), 1) for item in skills) / total_weight if total_weight else 0
    return {
        "version": "V12", "target_role": role, "semantic_role_match_score": profile.get("match_score"),
        "evidence_backed_readiness": round(readiness, 2),
        "average_evidence_coverage": round(sum(item["evidence_coverage"] for item in skills) / len(skills), 2) if skills else 0,
        "sources": {"resume": True, "github": github is not None,
                    "technical_interview": session is not None and session.get("interview_type") == "technical"},
        "source_weights": dict(SOURCE_WEIGHTS),
        "strong_evidence_skills": [item["skill"] for item in skills if item["confidence_score"] >= 75],
        "low_evidence_skills": [item["skill"] for item in skills if item["confidence_score"] < 40],
        "skills": skills,
        "note": "Scores represent evidence confidence from available CareerGraph sources, not certified skill proficiency. Source weights are product-design choices. Interpret scores alongside evidence coverage; resume-only claims are not independent verification.",
    }
