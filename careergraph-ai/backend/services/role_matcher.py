import json
import os


BASE_DIR = os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))
)

ROLES_FILE = os.path.join(
    BASE_DIR,
    "data",
    "roles.json"
)


def load_roles():
    with open(ROLES_FILE, "r", encoding="utf-8") as file:
        return json.load(file)


def get_skill_weights(required_skills):
    """Use configured weights, or equal weights for existing list-based roles."""
    if isinstance(required_skills, dict):
        return required_skills

    return {skill: 1 for skill in required_skills}


def calculate_weighted_score(matched_skills, skill_weights):
    total_weight = sum(skill_weights.values())
    matched_weight = sum(
        skill_weights[skill]
        for skill in set(matched_skills)
    )
    score = matched_weight / total_weight * 100 if total_weight else 0

    return {
        "match_score": round(score, 2),
        "matched_weight": matched_weight,
        "total_weight": total_weight
    }


def calculate_match(user_skills, target_role):

    roles = load_roles()

    if target_role not in roles:
        return {
            "error": "Target role not found"
        }

    skill_weights = get_skill_weights(roles[target_role]["required_skills"])
    required_skills = list(skill_weights)

    user_skills = [
        skill.lower()
        for skill in user_skills
    ]

    matched_skills = []
    missing_skills = []

    for skill in required_skills:

        if skill.lower() in user_skills:
            matched_skills.append(skill)

        else:
            missing_skills.append(skill)

    return {
        "target_role": target_role,
        **calculate_weighted_score(matched_skills, skill_weights),
        "matched_skills": matched_skills,
        "missing_skills": missing_skills,
        "total_required_skills": len(required_skills),
        "total_matched_skills": len(matched_skills)
    }
