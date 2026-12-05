"""Public GitHub evidence for profile skills; scores do not measure proficiency."""

import base64
import binascii
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import time
from urllib.parse import quote

from dotenv import dotenv_values
import requests

from services.profile_store import get_profile
from services.github_evidence import (
    MAX_FILE_BYTES, MAX_NOTEBOOK_BYTES, MAX_TREE_ENTRIES, SOURCE_WEIGHTS,
    file_byte_limit, filename_signals, inspect_file, normalize_name, select_files,
)


GITHUB_API = "https://api.github.com"
API_VERSION = "2026-03-10"
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
WORKSPACE_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
USERNAME_PATTERN = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?"
MAX_REPOSITORIES = 10
README_LIMIT = 12000

SKILL_ALIASES = {
    "python": ["python"],
    "machine learning": ["machine learning", "machine-learning", "ml", "scikit-learn", "sklearn"],
    "deep learning": ["deep learning", "deep-learning", "neural network", "neural networks"],
    "pytorch": ["pytorch", "torch"],
    "tensorflow": ["tensorflow", "keras"],
    "nlp": ["nlp", "natural language processing", "natural-language-processing", "spacy", "nltk"],
    "transformers": ["transformers", "transformer", "bert", "roberta"],
    "hugging face": ["hugging face", "huggingface"],
    "fastapi": ["fastapi"],
    "docker": ["docker", "dockerfile", "container", "containers"],
    "aws": ["aws", "amazon web services", "s3", "ec2", "lambda"],
    "sql": ["sql", "mysql", "postgresql", "postgres"],
    "git": ["git"],
    "react": ["react", "reactjs", "react.js"],
    "javascript": ["javascript", "js"],
}


class GitHubVerificationError(Exception):
    def __init__(self, message, status_code=503, status="unavailable", retry_after=None):
        super().__init__(message)
        self.status_code = status_code
        self.status = status
        self.retry_after = retry_after


def validate_username(username):
    if not isinstance(username, str):
        raise GitHubVerificationError("Enter a GitHub username, not a profile URL.", 422, "invalid_request")
    username = username.strip()
    if not re.fullmatch(USERNAME_PATTERN, username) or "--" in username:
        raise GitHubVerificationError("Enter a valid GitHub username (1–39 letters, digits or single hyphens), not a URL.", 422, "invalid_request")
    return username


def github_headers():
    """Read optional credentials per verification; never expose them in results."""
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": API_VERSION, "User-Agent": "CareerGraphAI"}
    values = [dotenv_values(path, encoding="utf-8-sig").get("GITHUB_TOKEN") for path in (ENV_FILE, WORKSPACE_ENV_FILE)]
    values.append(os.getenv("GITHUB_TOKEN"))
    for value in values:
        token = (value or "").strip()
        if token and token.lower() not in {"your_token_here", "your_github_token_here", "paste_your_token_here"}:
            headers["Authorization"] = f"Bearer {token}"
            break
    return headers


def _invalid_response():
    return GitHubVerificationError("GitHub returned invalid repository data. Please retry.", 502, "invalid_response")


def _request_json(path, *, headers=None, params=None, timeout=10, missing_readme=False, user_lookup=False, empty_tree=False):
    try:
        # Paths are built locally; do not follow provider URLs or redirects with credentials.
        with requests.get(f"{GITHUB_API}{path}", headers=headers if headers is not None else github_headers(),
                          params=params, timeout=timeout, allow_redirects=False) as response:
            code = response.status_code
            if code == 409 and empty_tree:
                try:
                    payload = response.json()
                except ValueError:
                    raise _invalid_response() from None
                if isinstance(payload, dict) and str(payload.get("message", "")).casefold().rstrip(".") == "git repository is empty":
                    return {"tree": [], "truncated": False}
            if code == 404:
                if missing_readme:
                    return None
                if user_lookup:
                    raise GitHubVerificationError("GitHub user not found.", 404, "not_found")
                raise GitHubVerificationError("A repository became unavailable during analysis. Please retry.")
            if code in {403, 429}:
                remaining = response.headers.get("X-RateLimit-Remaining")
                retry = response.headers.get("Retry-After")
                # Secondary limits may be reported in the message without remaining=0.
                try:
                    payload = response.json()
                    message = payload.get("message", "") if isinstance(payload, dict) else ""
                except ValueError:
                    message = ""
                if code == 429 or remaining == "0" or retry or "rate limit" in str(message).lower():
                    retry_after = int(retry) if retry and retry.isdigit() else None
                    reset = response.headers.get("X-RateLimit-Reset", "")
                    if retry_after is None and remaining == "0" and reset.isdigit():
                        retry_after = max(1, int(reset) - int(time.time()))
                    raise GitHubVerificationError("GitHub API rate limit reached. Wait before retrying; an optional GITHUB_TOKEN can increase capacity.",
                                                  503, "rate_limited", retry_after)
                raise GitHubVerificationError("GitHub denied repository access. Check GITHUB_TOKEN and its public-repository permissions.", 503, "access_denied")
            if code == 401:
                raise GitHubVerificationError("GitHub authentication failed. Check GITHUB_TOKEN in the backend .env file.", 503, "authentication_failed")
            if code != 200:
                raise GitHubVerificationError("GitHub API is currently unavailable. Please retry later.")
            try:
                return response.json()
            except ValueError:
                raise _invalid_response() from None
    except requests.RequestException:
        # Never return request objects, Authorization headers or raw provider errors.
        raise GitHubVerificationError("GitHub API could not be reached. Check your connection and try again.") from None


def get_public_repositories(username, limit=15, *, headers=None):
    username = validate_username(username)
    if type(limit) is not int or not 1 <= limit <= 100:
        raise GitHubVerificationError("Repository limit must be between 1 and 100.", 422, "invalid_request")
    data = _request_json(f"/users/{username}/repos", headers=headers, timeout=15, user_lookup=True,
                         params={"type": "owner", "sort": "pushed", "direction": "desc", "per_page": limit})
    if not isinstance(data, list) or any(not isinstance(repo, dict) for repo in data):
        raise _invalid_response()
    result, seen = [], set()
    for repo in data[:limit]:
        if repo.get("fork") or repo.get("private"):
            continue
        name = repo.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", name) or name in {".", ".."}:
            raise _invalid_response()
        owner_data = repo.get("owner", {})
        if not isinstance(owner_data, dict) or (repo.get("description") is not None and not isinstance(repo["description"], str)):
            raise _invalid_response()
        owner = owner_data.get("login", username)
        if not isinstance(owner, str) or owner.casefold() != username.casefold():
            continue
        if name.casefold() not in seen:
            result.append(repo)
            seen.add(name.casefold())
    return result


def _repository_path(username, repo_name):
    username = validate_username(username)
    if not isinstance(repo_name, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", repo_name) or repo_name in {".", ".."}:
        raise _invalid_response()
    return f"/repos/{username}/{quote(repo_name, safe='')}"


def get_repository_languages(username, repo_name, *, headers=None):
    data = _request_json(f"{_repository_path(username, repo_name)}/languages", headers=headers)
    if not isinstance(data, dict) or any(not isinstance(name, str) or type(size) is not int or size < 0 for name, size in data.items()):
        raise _invalid_response()
    return {name: size for name, size in data.items() if size > 0}


def get_repository_topics(username, repo_name, *, headers=None):
    data = _request_json(f"{_repository_path(username, repo_name)}/topics", headers=headers)
    if not isinstance(data, dict) or not isinstance(data.get("names"), list) or any(not isinstance(topic, str) for topic in data["names"]):
        raise _invalid_response()
    return data["names"]


def get_repository_readme(username, repo_name, *, headers=None):
    data = _request_json(f"{_repository_path(username, repo_name)}/readme", headers=headers, missing_readme=True)
    if data is None:
        return ""
    if not isinstance(data, dict) or data.get("encoding") != "base64" or not isinstance(data.get("content"), str):
        raise _invalid_response()
    try:
        # Strip GitHub's Base64 line breaks and decode only the bounded prefix.
        encoded = "".join(data["content"].split())
        decoded = base64.b64decode(encoded[:((README_LIMIT * 4 + 2) // 3) * 4], validate=True)
        return decoded.decode("utf-8", errors="ignore")[:README_LIMIT]
    except (binascii.Error, ValueError):
        raise _invalid_response() from None


def get_repository_tree(username, repo_name, branch, *, headers=None):
    if not isinstance(branch, str) or not branch.strip() or len(branch) > 255:
        raise _invalid_response()
    data = _request_json(f"{_repository_path(username, repo_name)}/git/trees/{quote(branch, safe='')}",
                         headers=headers, params={"recursive": "1"}, empty_tree=True)
    if (not isinstance(data, dict) or not isinstance(data.get("tree"), list)
            or type(data.get("truncated")) is not bool):
        raise _invalid_response()
    entries = []
    for entry in data["tree"][:MAX_TREE_ENTRIES]:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise _invalid_response()
        path = entry["path"]
        if not path or path.startswith("/") or any(part in {"", ".", ".."} for part in path.split("/")):
            raise _invalid_response()
        # Symlinks and submodules do not establish source-file evidence.
        if entry.get("type") != "blob" or entry.get("mode") not in {"100644", "100755"}:
            continue
        if (type(entry.get("size")) is not int or entry["size"] < 0
                or not isinstance(entry.get("sha"), str) or not re.fullmatch(r"[0-9a-fA-F]{40}", entry["sha"])):
            raise _invalid_response()
        entries.append(entry)
    return entries, data["truncated"] or len(data["tree"]) > MAX_TREE_ENTRIES


def get_repository_file(username, repo_name, sha, *, headers=None, max_bytes=MAX_FILE_BYTES):
    if max_bytes not in {MAX_FILE_BYTES, MAX_NOTEBOOK_BYTES}:
        raise ValueError("Unsupported evidence file size limit")
    if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", sha):
        raise _invalid_response()
    # Blob SHAs pin each file to the tree we inspected, even if the branch moves.
    data = _request_json(f"{_repository_path(username, repo_name)}/git/blobs/{sha}", headers=headers)
    if (not isinstance(data, dict) or data.get("encoding") != "base64"
            or not isinstance(data.get("content"), str) or type(data.get("size")) is not int or data["size"] < 0):
        raise _invalid_response()
    if data["size"] > max_bytes or len(data["content"]) > max_bytes * 2:
        raise _invalid_response()
    try:
        decoded = base64.b64decode("".join(data["content"].split()), validate=True)
        if len(decoded) != data["size"] or len(decoded) > max_bytes:
            raise _invalid_response()
        return decoded.decode("utf-8-sig")
    except UnicodeDecodeError:
        return None  # Non-UTF-8 text is skipped and disclosed in coverage.
    except (binascii.Error, ValueError):
        raise _invalid_response() from None


def analyze_repository_files(username, name, branch, *, headers=None):
    entries, truncated = get_repository_tree(username, name, branch, headers=headers)
    signals = filename_signals(entries)
    selected, skipped = select_files(entries)
    warnings = []
    for entry in selected:
        text = get_repository_file(username, name, entry["sha"], headers=headers, max_bytes=file_byte_limit(entry["path"]))
        if text is None:
            warnings.append({"path": entry["path"], "reason": "Non-UTF-8 file was skipped."})
            continue
        found, warning = inspect_file(entry["path"], text)
        signals.extend(found)
        if warning:
            warnings.append({"path": entry["path"], "reason": warning})
    return signals, {
        "tree_truncated": truncated, "tree_files_seen": len(entries),
        "files_inspected": len(selected) - len(warnings),
        "files_skipped": skipped + len(warnings), "warnings": warnings,
        "partial": truncated or skipped > 0 or bool(warnings),
    }


def analyze_repository(username, repo, *, headers=None):
    name = repo["name"]
    signals, coverage = analyze_repository_files(username, name, repo.get("default_branch", "HEAD"), headers=headers)
    deep_evidence = {}
    for item in signals:
        deep_evidence.setdefault(item["skill"], []).append({
            "file": item["path"], "reason": item["detail"], "score": item["score"], "source": item["source"],
        })
    return {
        "name": name, "url": f"https://github.com/{username}/{quote(name, safe='')}",
        "description": repo.get("description") or "",
        "languages": get_repository_languages(username, name, headers=headers),
        "topics": get_repository_topics(username, name, headers=headers),
        "readme": get_repository_readme(username, name, headers=headers),
        "stars": repo.get("stargazers_count", 0), "updated_at": repo.get("updated_at"),
        "file_signals": signals, "analysis_coverage": coverage,
        "deep_evidence": deep_evidence,
        "default_branch": repo.get("default_branch", "HEAD"),
    }


def _mentions(text, aliases):
    # Match whole tokens/phrases, including common separators in project names.
    return any(re.search(r"(?<![a-z0-9])" + r"[\s_-]+".join(re.escape(part) for part in re.split(r"[\s_-]+", alias.casefold()))
                         + r"(?![a-z0-9])", text.casefold()) for alias in aliases)


def find_skill_evidence(skill, repositories):
    if skill.strip().casefold() == "git":
        return {"skill": skill, "evidence_score": 0, "confidence": "not_evaluated", "repositories": [],
                "note": "Git proficiency requires commit/activity analysis."}
    aliases = SKILL_ALIASES.get(skill.casefold(), [skill.casefold()])
    evidence, total = [], 0
    for repo in repositories:
        reasons, score = [], 0
        signals = (
            (any(alias.casefold() in {language.casefold() for language in repo["languages"]} for alias in aliases), 45, "Detected as repository language"),
            (any(_mentions(topic, aliases) for topic in repo["topics"]), 25, "Found in GitHub topics"),
            (_mentions(repo["name"] + " " + repo["description"], aliases), 15, "Mentioned in repository metadata"),
            (skill.casefold() != "git" and _mentions(repo["readme"], aliases), 15, "Mentioned in README"),
        )
        for found, weight, reason in signals:
            if found:
                score += weight
                reasons.append(reason)
        sources = []
        matches = [item for item in repo.get("file_signals", []) if normalize_name(item["skill"]) == normalize_name(skill)]
        if not matches:
            matches = [{"path": item["file"], "detail": item["reason"], "score": item["score"], "source": item.get("source", "repository_file")}
                       for name, items in repo.get("deep_evidence", {}).items() if normalize_name(name) == normalize_name(skill)
                       for item in items]
        if matches:
            # One contribution per repository: corroborating files remain visible
            # but do not stack dependency, import and filename points.
            def match_score(item):
                return item.get("score", SOURCE_WEIGHTS.get(item["source"], 15))
            strongest = max(match_score(item) for item in matches)
            score += strongest
            files, seen = [], set()
            for item in sorted(matches, key=match_score, reverse=True):
                if item["path"] not in seen:
                    files.append({"path": item["path"], "url": f"{repo['url']}/blob/{quote(repo.get('default_branch', 'HEAD'), safe='')}/{quote(item['path'], safe='/')}",
                                  "detail": item["detail"], "source": item["source"], "weight": match_score(item)})
                    seen.add(item["path"])
                if len(files) == 5:
                    break
            reasons.append("Deep repository evidence: " + ", ".join(item["path"] for item in files[:3]))
            sources.append({"source": "deep", "points": strongest, "files": files})
        if score:
            evidence.append({"repository": repo["name"], "url": repo["url"], "score": min(score, 100), "reasons": reasons, "sources": sources})
            total += min(score, 100)
    final = min(total, 100)
    confidence = "strong" if final >= 70 else "moderate" if final >= 35 else "limited" if final else "no_evidence_found"
    return {"skill": skill, "evidence_score": final, "confidence": confidence, "repositories": evidence[:5]}


def verify_github_profile(username):
    username = validate_username(username)
    profile = get_profile()
    if not profile:
        raise GitHubVerificationError("Analyze a resume first using /semantic-analyze.", 400, "profile_required")
    headers = github_headers()
    raw = get_public_repositories(username, headers=headers)[:MAX_REPOSITORIES]
    # Independent repositories use a bounded pool and bounded file sampling.
    with ThreadPoolExecutor(max_workers=4) as pool:
        repositories = list(pool.map(lambda repo: analyze_repository(username, repo, headers=headers), raw))
    skills = list(dict.fromkeys(profile.get("matched_skills", []) + profile.get("missing_skills", [])))
    verified = [
        {**find_skill_evidence(skill, repositories),
         "skill_origin": "resume_matched" if skill in profile.get("matched_skills", []) else "role_gap"}
        for skill in skills
    ]
    claimed = [item for item in verified if item["skill_origin"] == "resume_matched"]
    gaps = [item for item in verified if item["skill_origin"] == "role_gap"]
    def average(items):
        evaluated = [item for item in items if item["confidence"] != "not_evaluated"]
        return round(sum(item["evidence_score"] for item in evaluated) / len(evaluated), 2) if evaluated else 0
    claimed_average = average(claimed)
    return {
        "version": "V11.1",
        "github_username": username, "repositories_analyzed": len(repositories),
        "skills_checked": len(verified), "resume_skills_checked": len(claimed),
        "resume_claimed_skills": len(claimed),
        "resume_skills_evaluated": sum(item["confidence"] != "not_evaluated" for item in claimed),
        "resume_skills_with_evidence": sum(item["evidence_score"] > 0 for item in claimed),
        "resume_evidence_score": claimed_average,
        "role_gap_skills_checked": len(gaps), "role_gap_evidence_score": average(gaps),
        "role_gap_skills_evaluated": sum(item["confidence"] != "not_evaluated" for item in gaps),
        "skills_with_github_evidence": sum(item["evidence_score"] > 0 for item in verified),
        "average_evidence_score": claimed_average,
        "skill_verification": verified,
        "repositories": [{"name": repo["name"], "url": repo["url"], "languages": list(repo["languages"]), "topics": repo["topics"],
                          "analysis_coverage": repo["analysis_coverage"]} for repo in repositories],
        "evidence_note": "Evidence confidence reflects only sampled public GitHub files, not proficiency. Resume scores exclude role gaps; averages exclude skills marked not_evaluated. Dependencies and imports do not prove implementation quality. No evidence found does not mean the candidate lacks the skill.",
    }
