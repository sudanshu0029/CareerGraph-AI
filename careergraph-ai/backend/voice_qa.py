"""Opt-in isolated real-provider QA server: python -m voice_qa (port 8001)."""

import os

# Reuse the cached embedding model; generation still reaches Gemini normally.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

import uvicorn
from main import app
from services.profile_store import save_profile


if __name__ == "__main__":
    save_profile({
        "target_role": "AI Engineer",
        "matched_skills": ["python", "machine learning", "pytorch"],
        "missing_skills": ["transformers", "docker"],
        "learning_roadmap": ["NLP", "Transformers"],
        "resume_text": (
            "Synthetic QA candidate. Built a Python classification project using "
            "PyTorch and train validation splits. Learning deployment."
        ),
    })
    uvicorn.run(app, host="127.0.0.1", port=8001)
