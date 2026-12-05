import base64
from copy import deepcopy
import importlib
import json
import os
import sys
from types import ModuleType
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
import requests

from services import github_verifier as service
from services.profile_store import get_profile, save_profile


def response(data=None, code=200, headers=None):
    result = requests.Response()
    result.status_code = code
    result._content = json.dumps(data).encode()
    result.headers.update(headers or {})
    result._content_consumed = True
    return result


def raw_repo(name="python-api", **updates):
    return {"name": name, "owner": {"login": "octocat"}, "description": "Python project with FastAPI",
            "fork": False, "private": False, "html_url": f"https://github.com/octocat/{name}", **updates}


def analyzed_repo(name="project", **updates):
    return {"name": name, "description": "", "languages": {}, "topics": [], "readme": "",
            "url": f"https://github.com/octocat/{name}", **updates}


class GitHubVerifierTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        save_profile(None)
        self.addCleanup(save_profile, None)
        env = patch.dict(os.environ, {"GITHUB_TOKEN": ""})
        env.start(); self.addCleanup(env.stop)
        dotenv = patch.object(service, "dotenv_values", return_value={})
        dotenv.start(); self.addCleanup(dotenv.stop)
        transport = patch.object(service.requests, "get")
        self.get = transport.start(); self.addCleanup(transport.stop)
        self.profile = {"target_role": "AI Engineer", "matched_skills": ["python", "fastapi"],
                        "missing_skills": ["docker", "python"], "resume_text": "Private synthetic resume text"}

    def fake_github(self, url, **options):
        if url.endswith("/repos"):
            return response([raw_repo(), raw_repo("fork", fork=True)])
        if "/git/trees/" in url:
            return response({"tree": [], "truncated": False})
        if url.endswith("/languages"):
            return response({"Python": 1500, "HTML": 20})
        if url.endswith("/topics"):
            return response({"names": ["python", "fastapi"]})
        if url.endswith("/readme"):
            return response({"encoding": "base64", "content": base64.b64encode(b"Uses Python and FastAPI.").decode()})
        raise AssertionError("Unexpected GitHub endpoint")

    def test_score_weights_are_independent_per_skill_and_reason(self):
        repo = analyzed_repo("python-api", description="A Python project", languages={"Python": 10}, topics=["python"], readme="Python Python Python")
        result = service.find_skill_evidence("python", [repo])
        self.assertEqual(result["evidence_score"], 100)
        self.assertEqual(result["confidence"], "strong")
        self.assertEqual(len(result["repositories"][0]["reasons"]), 4)
        repo = analyzed_repo(languages={"Python": 10}, readme="Uses PyTorch")
        self.assertEqual(service.find_skill_evidence("python", [repo])["evidence_score"], 45)
        torch = service.find_skill_evidence("pytorch", [repo])
        self.assertEqual(torch["evidence_score"], 15)
        self.assertEqual(torch["repositories"][0]["reasons"], ["Mentioned in README"])

    def test_confidence_levels_multiple_repositories_and_cap(self):
        for repos, score, confidence in (
            ([], 0, "no_evidence_found"),
            ([analyzed_repo(readme="Python")], 15, "limited"),
            ([analyzed_repo(languages={"Python": 1})], 45, "moderate"),
            ([analyzed_repo(languages={"Python": 1}, topics=["python"])], 70, "strong"),
            ([analyzed_repo(str(index), readme="python") for index in range(10)], 100, "strong"),
        ):
            with self.subTest(score=score):
                result = service.find_skill_evidence("python", repos)
                self.assertEqual(result["evidence_score"], score)
                self.assertEqual(result["confidence"], confidence)
                self.assertLessEqual(len(result["repositories"]), 5)

    def test_alias_boundaries_prevent_substring_false_positives(self):
        repo = analyzed_repo("html-json-digital-reactive", description="Draws a diagram with alphabetical text",
                             languages={"JavaScript": 100}, topics=["html", "json"], readme="A collection of containers.")
        for skill in ("machine learning", "javascript typo", "git", "react", "aws", "java"):
            with self.subTest(skill=skill):
                self.assertEqual(service.find_skill_evidence(skill, [repo])["evidence_score"], 0)
        self.assertEqual(service.find_skill_evidence("docker", [repo])["evidence_score"], 15)
        self.assertEqual(service.find_skill_evidence("javascript", [repo])["evidence_score"], 45)

    def test_alias_phrases_case_and_unknown_skills(self):
        repo = analyzed_repo("machine_learning-demo", topics=["natural-language-processing", "huggingface"], readme="Built with TORCH, sklearn and Pandas.")
        for skill, expected in (("machine learning", 30), ("nlp", 25), ("hugging face", 25), ("pytorch", 15), ("pandas", 15)):
            with self.subTest(skill=skill):
                self.assertEqual(service.find_skill_evidence(skill, [repo])["evidence_score"], expected)

    def test_token_is_optional_and_reads_latest_local_configuration(self):
        self.assertNotIn("Authorization", service.github_headers())
        with patch.dict(os.environ, {"GITHUB_TOKEN": "shell-test-token"}):
            self.assertEqual(service.github_headers()["Authorization"], "Bearer shell-test-token")
            with patch.object(service, "dotenv_values", return_value={"GITHUB_TOKEN": "local-test-token"}):
                self.assertEqual(service.github_headers()["Authorization"], "Bearer local-test-token")
        with patch.object(service, "dotenv_values", return_value={"GITHUB_TOKEN": "your_token_here"}):
            self.assertNotIn("Authorization", service.github_headers())
        headers = service.github_headers()
        self.assertEqual(headers["X-GitHub-Api-Version"], "2026-03-10")
        self.assertEqual(headers["Accept"], "application/vnd.github+json")

    def test_usernames_are_validated_before_network_access(self):
        for username in ("", " ", "https://github.com/octocat", "../admin", "octo/cat", "-octocat", "octocat-", "octo--cat", "a" * 40, None):
            with self.subTest(username=username):
                with self.assertRaises(service.GitHubVerificationError) as caught:
                    service.verify_github_profile(username)
                self.assertEqual(caught.exception.status_code, 422)
        self.get.assert_not_called()
        self.assertEqual(service.validate_username(" Octo-Cat "), "Octo-Cat")
        self.assertEqual(service.validate_username("a" * 39), "a" * 39)

    def test_requires_profile_before_network_access(self):
        with self.assertRaises(service.GitHubVerificationError) as caught:
            service.verify_github_profile("octocat")
        self.assertEqual(caught.exception.status_code, 400)
        self.assertEqual(caught.exception.status, "profile_required")
        self.get.assert_not_called()

    def test_filters_forks_private_repositories_other_owners_and_duplicates(self):
        self.get.return_value = response([
            raw_repo(), raw_repo("fork", fork=True), raw_repo("private", private=True),
            raw_repo("other", owner={"login": "someone-else"}), raw_repo(),
        ])
        result = service.get_public_repositories("octocat")
        self.assertEqual([repo["name"] for repo in result], ["python-api"])
        call = self.get.call_args.kwargs
        self.assertEqual(call["params"], {"type": "owner", "sort": "pushed", "direction": "desc", "per_page": 15})
        self.assertEqual(call["timeout"], 15)
        self.assertFalse(call["allow_redirects"])

    def test_readme_base64_line_breaks_unicode_truncation_and_missing_readme(self):
        text = "Python — résumé\n" + "x" * 14000
        encoded = base64.b64encode(text.encode()).decode()
        encoded = "\n".join(encoded[index:index + 76] for index in range(0, len(encoded), 76))
        self.get.return_value = response({"encoding": "base64", "content": encoded})
        self.assertEqual(service.get_repository_readme("octocat", "demo"), text[:12000])
        self.get.return_value = response({"message": "Not Found"}, 404)
        self.assertEqual(service.get_repository_readme("octocat", "demo"), "")

    def test_malformed_json_and_source_shapes_are_not_reported_as_no_evidence(self):
        for function, data in (
            (service.get_public_repositories, {}),
            (service.get_public_repositories, [raw_repo("../escape")]),
            (service.get_public_repositories, [raw_repo(owner=None)]),
            (service.get_repository_languages, {"Python": "not a byte count"}),
            (service.get_repository_topics, {"names": "python"}),
            (service.get_repository_readme, {"encoding": "base64", "content": "!!!"}),
            (service.get_repository_readme, {"encoding": "other", "content": "Python"}),
        ):
            with self.subTest(function=function.__name__, data=data):
                self.get.return_value = response(data)
                args = ("octocat",) if function is service.get_public_repositories else ("octocat", "demo")
                with self.assertRaises(service.GitHubVerificationError) as caught:
                    function(*args)
                self.assertEqual(caught.exception.status_code, 502)
        malformed = response()
        malformed._content = b"not json"
        self.get.return_value = malformed
        with self.assertRaises(service.GitHubVerificationError):
            service.get_public_repositories("octocat")

    def test_zero_language_bytes_do_not_count_as_evidence(self):
        self.get.return_value = response({"Python": 0, "JavaScript": 10})
        self.assertEqual(service.get_repository_languages("octocat", "demo"), {"JavaScript": 10})

    def test_http_success_uses_snapshot_skills_and_omits_readme_raw_resume_and_tokens(self):
        save_profile(self.profile)
        original = deepcopy(get_profile())
        self.get.side_effect = self.fake_github
        with TestClient(self.backend.app) as client:
            result = client.post("/github/verify", json={"github_username": " octocat "})
        self.assertEqual(result.status_code, 200)
        data = result.json()
        self.assertEqual(data["repositories_analyzed"], 1)
        self.assertEqual(data["resume_skills_checked"], 2)
        self.assertEqual(data["skills_checked"], 3)
        self.assertEqual(data["resume_claimed_skills"], 2)
        self.assertEqual(data["resume_skills_with_evidence"], 2)
        self.assertEqual(data["resume_evidence_score"], 77.5)
        self.assertEqual(data["role_gap_skills_checked"], 1)
        self.assertEqual(data["role_gap_evidence_score"], 0)
        self.assertEqual(data["skills_with_github_evidence"], 2)
        self.assertEqual(data["average_evidence_score"], 77.5)
        self.assertEqual([item["evidence_score"] for item in data["skill_verification"]], [100, 55, 0])
        self.assertEqual([item["skill_origin"] for item in data["skill_verification"]], ["resume_matched", "resume_matched", "role_gap"])
        self.assertNotIn("readme", data["repositories"][0])
        self.assertNotIn("Private synthetic resume text", result.text)
        self.assertIn("does not mean", data["evidence_note"])
        self.assertEqual(get_profile(), original)
        self.assertEqual(self.get.call_count, 5)

    def test_sampling_is_bounded_to_ten_repositories_and_five_evidence_links(self):
        save_profile(self.profile)
        def many(url, **options):
            return response([raw_repo(f"python-{index}") for index in range(15)]) if url.endswith("/repos") else self.fake_github(url, **options)
        self.get.side_effect = many
        result = service.verify_github_profile("octocat")
        self.assertEqual(result["repositories_analyzed"], 10)
        self.assertEqual(self.get.call_count, 41)
        self.assertEqual(len(result["skill_verification"][0]["repositories"]), 5)

    def test_no_repositories_and_empty_skill_list_have_zero_averages(self):
        save_profile(self.profile)
        self.get.return_value = response([])
        result = service.verify_github_profile("octocat")
        self.assertEqual(result["repositories_analyzed"], 0)
        self.assertEqual(result["average_evidence_score"], 0)
        self.assertTrue(all(item["confidence"] == "no_evidence_found" for item in result["skill_verification"]))
        save_profile({"matched_skills": [], "missing_skills": []})
        self.assertEqual(service.verify_github_profile("octocat")["resume_skills_checked"], 0)

    def test_errors_and_rate_limits_are_safe_and_actionable(self):
        save_profile(self.profile)
        cases = [
            (404, {}, "not_found", 404),
            (401, {}, "authentication_failed", 503),
            (403, {}, "access_denied", 503),
            (403, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "2000000000"}, "rate_limited", 503),
            (429, {"Retry-After": "60"}, "rate_limited", 503),
            (500, {}, "unavailable", 503),
            (302, {"Location": "https://example.com/credential-trap"}, "unavailable", 503),
        ]
        with TestClient(self.backend.app) as client:
            for code, headers, status, expected_code in cases:
                with self.subTest(code=code, status=status):
                    self.get.return_value = response({"message": "private-test-token"}, code, headers)
                    result = client.post("/github/verify", json={"github_username": "octocat"})
                    self.assertEqual(result.status_code, expected_code)
                    self.assertEqual(result.json()["status"], status)
                    self.assertNotIn("private-test-token", result.text)
                    if "Retry-After" in headers:
                        self.assertEqual(result.headers["Retry-After"], "60")
            self.get.side_effect = requests.Timeout("Authorization: Bearer private-test-token")
            result = client.post("/github/verify", json={"github_username": "octocat"})
            self.assertEqual(result.status_code, 503)
            self.assertNotIn("private-test-token", result.text)

    def test_secondary_limit_and_source_failure_are_never_zero_evidence_success(self):
        save_profile(self.profile)
        self.get.return_value = response({"message": "You have exceeded a secondary rate limit."}, 403)
        with self.assertRaises(service.GitHubVerificationError) as caught:
            service.verify_github_profile("octocat")
        self.assertEqual(caught.exception.status, "rate_limited")
        for source in ("languages", "topics", "readme"):
            with self.subTest(source=source):
                self.get.side_effect = lambda url, **options: response({"message": "upstream error"}, 500) if url.endswith("/" + source) else self.fake_github(url, **options)
                with self.assertRaises(service.GitHubVerificationError):
                    service.verify_github_profile("octocat")

    def test_http_validation_and_missing_profile_need_no_github_calls(self):
        with TestClient(self.backend.app) as client:
            for value in ("", "https://github.com/octocat", "octo--cat", 123, None):
                self.assertEqual(client.post("/github/verify", json={"github_username": value}).status_code, 422)
            self.assertEqual(client.post("/github/verify", json={"github_username": "octocat"}).status_code, 400)
        self.get.assert_not_called()


    def test_claimed_average_excludes_gaps_even_when_gaps_have_evidence(self):
        save_profile({"matched_skills": ["python"], "missing_skills": ["fastapi", "docker", "python"]})
        self.get.side_effect = self.fake_github
        result = service.verify_github_profile("octocat")
        self.assertEqual(result["resume_evidence_score"], 100)
        self.assertEqual(result["average_evidence_score"], 100)
        self.assertEqual(result["role_gap_evidence_score"], 27.5)
        self.assertEqual(result["resume_claimed_skills"], 1)
        self.assertEqual(result["role_gap_skills_checked"], 2)
        save_profile({"matched_skills": [], "missing_skills": ["fastapi"]})
        result = service.verify_github_profile("octocat")
        self.assertEqual(result["resume_evidence_score"], 0)
        self.assertEqual(result["resume_skills_with_evidence"], 0)
        self.assertEqual(result["role_gap_evidence_score"], 55)

    def test_deep_http_evidence_has_file_links_and_keeps_raw_source_private(self):
        save_profile({"matched_skills": ["pytorch", "fastapi"], "missing_skills": ["docker"]})
        files = {"requirements.txt": "torch>=2\nfastapi\n", "src/main.py": "import torch\nfrom fastapi import FastAPI\n# synthetic private source marker\n",
                 "Dockerfile": "FROM python:3.14\n"}
        entries = [{"path": path, "type": "blob", "mode": "100644", "size": len(text.encode()), "sha": f"{index:040x}"}
                   for index, (path, text) in enumerate(files.items(), 1)]
        def deep(url, **options):
            if url.endswith("/repos"):
                return response([raw_repo("project", description="", default_branch="main")])
            if "/git/trees/" in url:
                self.assertEqual(options["params"], {"recursive": "1"})
                return response({"tree": entries, "truncated": False})
            if "/git/blobs/" in url:
                entry = next(entry for entry in entries if url.endswith(entry["sha"]))
                text = files[entry["path"]]
                return response({"encoding": "base64", "content": base64.b64encode(text.encode()).decode(), "size": len(text.encode())})
            if url.endswith("/languages"):
                return response({})
            if url.endswith("/topics"):
                return response({"names": []})
            return response({}, 404)
        self.get.side_effect = deep
        with TestClient(self.backend.app) as client:
            result = client.post("/github/verify", json={"github_username": "octocat"})
        self.assertEqual(result.status_code, 200)
        data = result.json()
        self.assertEqual(data["version"], "V11.1")
        self.assertEqual(data["resume_evidence_score"], 45)
        self.assertEqual(data["role_gap_evidence_score"], 45)
        coverage = data["repositories"][0]["analysis_coverage"]
        self.assertEqual(coverage["files_inspected"], 3)
        self.assertFalse(coverage["partial"])
        sources = data["skill_verification"][0]["repositories"][0]["sources"]
        self.assertEqual(sources[0]["files"][0]["url"], "https://github.com/octocat/project/blob/main/requirements.txt")
        self.assertNotIn("synthetic private source marker", result.text)

    def test_tree_validation_truncation_symlinks_and_empty_repositories(self):
        entry = {"path": "main.py", "type": "blob", "mode": "100644", "size": 10, "sha": "a" * 40}
        self.get.return_value = response({"tree": [entry, {**entry, "mode": "120000", "path": "link.py"}], "truncated": True})
        files, truncated = service.get_repository_tree("octocat", "demo", "feature/test")
        self.assertEqual(files, [entry])
        self.assertTrue(truncated)
        self.assertTrue(self.get.call_args.args[0].endswith("/git/trees/feature%2Ftest"))
        self.get.return_value = response({"message": "Git Repository is empty."}, 409)
        self.assertEqual(service.get_repository_tree("octocat", "demo", "main"), ([], False))
        for payload in ({"tree": [], "truncated": "false"}, {"tree": [{**entry, "path": "../escape"}], "truncated": False},
                        {"tree": [{**entry, "sha": "bad"}], "truncated": False}):
            self.get.return_value = response(payload)
            with self.assertRaises(service.GitHubVerificationError):
                service.get_repository_tree("octocat", "demo", "main")
        with patch.object(service, "MAX_TREE_ENTRIES", 1):
            self.get.return_value = response({"tree": [entry, entry], "truncated": False})
            self.assertTrue(service.get_repository_tree("octocat", "demo", "main")[1])

    def test_blob_decoding_and_partial_coverage_for_unparseable_files(self):
        content = b"import (torch"
        entry = {"path": "main.py", "type": "blob", "mode": "100644", "size": len(content), "sha": "a" * 40}
        with patch.object(service, "get_repository_tree", return_value=([entry], False)):
            self.get.return_value = response({"encoding": "base64", "content": base64.b64encode(content).decode(), "size": len(content)})
            signals, coverage = service.analyze_repository_files("octocat", "demo", "main")
        self.assertTrue(coverage["partial"])
        self.assertEqual(coverage["files_skipped"], 1)
        self.assertEqual(coverage["warnings"][0]["path"], "main.py")
        self.assertFalse(any(item["skill"] == "pytorch" for item in signals))
        self.get.return_value = response({"encoding": "base64", "content": "/w==", "size": 1})
        self.assertIsNone(service.get_repository_file("octocat", "demo", "a" * 40))
        for payload in ({"encoding": "base64", "content": "!!!", "size": 1},
                        {"encoding": "base64", "content": "YQ==", "size": 2},
                        {"encoding": "base64", "content": "", "size": service.MAX_FILE_BYTES + 1}):
            self.get.return_value = response(payload)
            with self.assertRaises(service.GitHubVerificationError):
                service.get_repository_file("octocat", "demo", "a" * 40)

    def test_tree_and_blob_api_failures_do_not_turn_into_zero_evidence(self):
        save_profile(self.profile)
        self.get.side_effect = lambda url, **options: response({"message": "rate limit"}, 429, {"Retry-After": "60"}) if "/git/trees/" in url else self.fake_github(url, **options)
        with TestClient(self.backend.app) as client:
            result = client.post("/github/verify", json={"github_username": "octocat"})
        self.assertEqual(result.status_code, 503)
        self.assertEqual(result.json()["status"], "rate_limited")
        self.assertEqual(result.headers["Retry-After"], "60")
        entry = {"path": "main.py", "size": 10, "sha": "a" * 40}
        with patch.object(service, "get_repository_tree", return_value=([entry], False)):
            self.get.side_effect = None
            self.get.return_value = response({}, 500)
            with self.assertRaises(service.GitHubVerificationError):
                service.analyze_repository_files("octocat", "demo", "main")


    def test_git_is_not_evaluated_and_does_not_lower_group_averages(self):
        save_profile({"matched_skills": ["python", "git"], "missing_skills": ["fastapi"]})
        self.get.side_effect = self.fake_github
        with TestClient(self.backend.app) as client:
            result = client.post("/github/verify", json={"github_username": "octocat"})
        self.assertEqual(result.status_code, 200)
        data = result.json()
        self.assertEqual(data["resume_claimed_skills"], 2)
        self.assertEqual(data["resume_skills_evaluated"], 1)
        self.assertEqual(data["resume_evidence_score"], 100)
        self.assertEqual(data["role_gap_evidence_score"], 55)
        git = data["skill_verification"][1]
        self.assertEqual(git["confidence"], "not_evaluated")
        self.assertEqual(git["repositories"], [])
        self.assertIn("commit/activity", git["note"])
        repo = analyzed_repo("git", description="git", topics=["git"], languages={"Git": 5}, readme="git")
        self.assertEqual(service.find_skill_evidence("GIT", [repo])["confidence"], "not_evaluated")
        save_profile({"matched_skills": ["git"], "missing_skills": []})
        self.assertEqual(service.verify_github_profile("octocat")["resume_evidence_score"], 0)

    def test_large_notebook_blob_is_inspected_without_returning_its_outputs(self):
        content = json.dumps({"metadata": {"language_info": {"name": "python"}}, "cells": [
            {"cell_type": "code", "source": "import torch", "outputs": [{"text": "x" * 100000}]}
        ]}).encode()
        entry = {"path": "train.ipynb", "size": len(content), "sha": "a" * 40}
        self.get.return_value = response({"encoding": "base64", "content": base64.b64encode(content).decode(), "size": len(content)})
        with patch.object(service, "get_repository_tree", return_value=([entry], False)):
            signals, coverage = service.analyze_repository_files("octocat", "demo", "main")
        self.assertFalse(coverage["partial"])
        self.assertEqual(coverage["files_inspected"], 1)
        repo = analyzed_repo(file_signals=signals)
        result = service.find_skill_evidence("pytorch", [repo])
        self.assertEqual(result["evidence_score"], 35)
        self.assertNotIn("x" * 100, json.dumps(result))


if __name__ == "__main__":
    unittest.main()
