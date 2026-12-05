from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StringConstraints
from starlette.concurrency import run_in_threadpool
from services.career_advisor import (
    CareerAdvisorError,
    generate_career_advice,
    get_gemini_configuration,
)
from services.skill_extractor import extract_skills
from services.role_matcher import (
    calculate_match,
    calculate_weighted_score,
    get_skill_weights,
    load_roles,
)
from services.semantic_matcher import semantic_skill_match
from services.roadmap_generator import generate_roadmap
from services.profile_store import save_profile, get_profile, get_profile_snapshot
from services.github_store import save_github_verification
from services.evidence_fusion import build_evidence_profile
from services.interview_service import InterviewError, start_interview, submit_answer, generate_report
from services.live_interview_service import create_live_interview_token
from services.github_verifier import GitHubVerificationError, verify_github_profile, USERNAME_PATTERN
from services.rag_service import (
    RagServiceError,
    answer_with_rag,
    close_knowledge_base,
    initialize_knowledge_base,
    retrieve_context,
)

import pymupdf
import re
from docx import Document
from docx.opc.exceptions import PackageNotFoundError
from docx.table import Table
from lxml.etree import XMLSyntaxError
from pathlib import Path
from uuid import uuid4
from zipfile import BadZipFile


@asynccontextmanager
async def lifespan(app):
    try:
        yield
    finally:
        await run_in_threadpool(close_knowledge_base)


app = FastAPI(
    title="CareerGraph AI",
    description="AI-powered career intelligence and skill-gap analysis API",
    version="1.0.0",
    lifespan=lifespan,
)


# Allows our Hercules frontend to communicate with this backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


QuestionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class CareerQuestion(BaseModel):
    question: QuestionText


class GitHubVerificationRequest(BaseModel):
    github_username: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=39, pattern=rf"^{USERNAME_PATTERN}$")]


@app.exception_handler(GitHubVerificationError)
async def github_error_handler(request, error):
    headers = {"Retry-After": str(error.retry_after)} if error.retry_after is not None else None
    return JSONResponse(status_code=error.status_code, content={"status": error.status, "detail": str(error)}, headers=headers)


@app.post("/github/verify")
def verify_github(request: GitHubVerificationRequest):
    _, revision = get_profile_snapshot()
    result = verify_github_profile(request.github_username)
    if not save_github_verification(result, profile_revision=revision):
        raise HTTPException(status_code=409, detail="Resume analysis changed during GitHub verification. Run verification again.")
    return result


@app.get("/candidate/evidence-profile")
def candidate_evidence_profile(
    session_id: Annotated[str | None, Query(min_length=1, max_length=100, pattern=r"^\S(?:.*\S)?$")] = None,
):
    try:
        return build_evidence_profile(session_id=session_id)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


class InterviewStartRequest(BaseModel):
    target_role: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    interview_type: Literal["technical", "hr"]
    question_count: int = Field(default=8, ge=3, le=15, strict=True)


class InterviewAnswerRequest(BaseModel):
    session_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12000)]


@app.exception_handler(InterviewError)
async def interview_error_handler(request, error):
    return JSONResponse(status_code=error.status_code, content={"status": error.status, "detail": str(error)})


@app.post("/interview/start")
def start_mock_interview(request: InterviewStartRequest):
    session = start_interview(request.target_role, request.interview_type, request.question_count)
    return {
        "session_id": session["session_id"],
        "target_role": session["target_role"],
        "interview_type": session["interview_type"],
        "question": session["current_question"],
    }


@app.post("/interview/live-token")
def live_interview_token(mode: Literal["test", "interview"] = "test"):
    return JSONResponse(
        content=create_live_interview_token(mode=mode),
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


@app.get("/interview/profile")
def interview_profile():
    profile = get_profile()
    return {
        "profile_available": profile is not None,
        "target_role": profile.get("target_role") if profile else None,
        "available_roles": list(load_roles()),
    }


@app.post("/interview/answer")
def answer_interview_question(request: InterviewAnswerRequest):
    return submit_answer(request.session_id, request.answer)


@app.get("/interview/report/{session_id}")
def interview_report(session_id: str):
    return generate_report(session_id)


@app.exception_handler(RagServiceError)
async def rag_error_handler(request, error):
    return JSONResponse(status_code=error.status_code, content={"detail": str(error)})


@app.get("/rag/init")
def initialize_rag():
    return {"status": "success", "documents_indexed": initialize_knowledge_base()}


@app.get("/rag/search")
def rag_search(question: Annotated[QuestionText, Query()]):
    return {"question": question, "retrieved_context": retrieve_context(question)}


@app.post("/career-copilot")
def career_copilot(request: CareerQuestion):
    return answer_with_rag(request.question)


@app.get("/")
def home():
    return {
        "status": "success",
        "message": "CareerGraph AI backend is running"
    }


@app.get("/debug-env")
def debug_env():
    api_key, _ = get_gemini_configuration()
    return {"gemini_key_found": bool(api_key)}


def clean_text(text: str):
    text = text.replace("\n", " ")
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def extract_pdf_text(file_path: str):
    text_parts = []

    # Parse in memory so corrupt PDFs cannot leave an uploaded file locked on Windows.
    with pymupdf.open(stream=Path(file_path).read_bytes(), filetype="pdf") as pdf:
        if pdf.needs_pass:
            raise HTTPException(status_code=400, detail="Remove the PDF password before uploading your resume.")
        for page in pdf:
            blocks = page.get_text("blocks")
            blocks = sorted(
                blocks,
                key=lambda block: (block[1], block[0])
            )
            for block in blocks:
                text_parts.append(block[4])

    text = " ".join(text_parts)
    return clean_text(text)


def extract_docx_text(file_path: str):
    with Path(file_path).open("rb") as source:
        document = Document(source)
    return "\n".join(iter_docx_text(document))


def iter_docx_text(container):
    """Read paragraphs and nested tables in order, without duplicating merged cells."""
    for block in container.iter_inner_content():
        if isinstance(block, Table):
            seen_cells = set()
            for row in block.rows:
                for cell in row.cells:
                    if cell._tc not in seen_cells:
                        seen_cells.add(cell._tc)
                        yield from iter_docx_text(cell)
        else:
            yield block.text


async def read_resume(file: UploadFile):
    """Validate every resume upload before analysis or profile updates."""
    filename = file.filename
    if not filename:
        raise HTTPException(status_code=400, detail="Invalid file")
    extension = filename.lower().split(".")[-1]
    if extension not in {"pdf", "docx"}:
        raise HTTPException(status_code=400, detail="Only PDF and DOCX resumes are supported")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded resume is empty. Choose a PDF or DOCX with readable text.")

    file_path = UPLOAD_DIR / f"{uuid4().hex}_{Path(filename).name}"
    file_path.write_bytes(content)
    try:
        parser = extract_pdf_text if extension == "pdf" else extract_docx_text
        try:
            text = await run_in_threadpool(parser, str(file_path))
        except (RuntimeError, BadZipFile, PackageNotFoundError, XMLSyntaxError, KeyError, ValueError):
            raise HTTPException(
                status_code=400,
                detail="Could not read this resume. The file may be corrupt or not a valid PDF/DOCX. Export it again and retry.",
            ) from None
        if not text.strip():
            raise HTTPException(
                status_code=400,
                detail="No readable text was found in this resume. Upload a text-based PDF or DOCX; use OCR first for scanned documents.",
            )
    except HTTPException:
        file_path.unlink(missing_ok=True)
        raise
    return filename, text


@app.post("/upload-resume")
async def upload_resume(file: UploadFile = File(...)):
    filename, text = await read_resume(file)

    detected_skills = extract_skills(text)

    return {
        "filename": filename,
        "characters_extracted": len(text),
        "resume_text": text,
        "detected_skills": detected_skills
    }


@app.post("/analyze-resume")
async def analyze_resume(
    target_role: str = Form(...),
    file: UploadFile = File(...)
):
    filename, text = await read_resume(file)

    detected_skills = extract_skills(text)
    match_result = calculate_match(detected_skills, target_role)

    return {
        "filename": filename,
        "detected_skills": detected_skills,
        **match_result
    }

@app.post("/semantic-analyze")
async def semantic_analyze(
    target_role: str = Form(...),
    file: UploadFile = File(...)
):

    filename, text = await read_resume(file)

    roles = load_roles()

    if target_role not in roles:
        raise HTTPException(
            status_code=400,
            detail="Invalid target role"
        )

    skill_weights = get_skill_weights(roles[target_role]["required_skills"])
    required_skills = list(skill_weights)

    matched, missing = semantic_skill_match(
        text,
        required_skills
    )

    score_result = calculate_weighted_score(
        [item["skill"] for item in matched],
        skill_weights
    )

    priority_missing = []
    for item in missing:
        weight = skill_weights[item["skill"]]
        if weight >= 8:
            priority = "high"
        elif weight >= 5:
            priority = "medium"
        else:
            priority = "low"

        priority_missing.append({
            **item,
            "weight": weight,
            "priority": priority
        })

    priority_missing.sort(key=lambda item: item["weight"], reverse=True)
    roadmap = generate_roadmap(priority_missing)

    try:
        career_advice = await run_in_threadpool(
            generate_career_advice,
            target_role=target_role,
            match_score=score_result["match_score"],
            matched_skills=matched,
            missing_skills=priority_missing,
            roadmap=roadmap,
        )
        advice_result = {
            "career_advice": career_advice,
            "career_advice_status": "success",
        }
    except CareerAdvisorError as error:
        advice_result = {
            "career_advice": None,
            "career_advice_status": error.status,
            "career_advice_error": str(error),
        }

    save_profile({
        "target_role": target_role,
        "match_score": round(score_result["match_score"], 2),
        "matched_skills": [item["skill"] for item in matched],
        "missing_skills": [item["skill"] for item in priority_missing],
        "learning_roadmap": [item["title"] for item in roadmap],
        "resume_text": text[:8000],
    })

    return {
        "version": "HYBRID-V8",
        "filename": filename,
        "target_role": target_role,
        **score_result,
        "matched_skills": matched,
        "missing_skills": priority_missing,
        "learning_roadmap": roadmap,
        **advice_result,
    }
