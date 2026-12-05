import json
import unittest

from services import github_evidence as evidence
from services.github_verifier import find_skill_evidence


def repo_with_files(files, **updates):
    signals, warnings = [], []
    entries = [{"path": path} for path in files]
    signals.extend(evidence.filename_signals(entries))
    for path, text in files.items():
        found, warning = evidence.inspect_file(path, text)
        signals.extend(found)
        if warning:
            warnings.append(warning)
    return {"name": "project", "url": "https://github.com/example/project", "default_branch": "main",
            "description": "", "languages": {}, "topics": [], "readme": "", "file_signals": signals,
            **updates}, warnings


class GitHubEvidenceTests(unittest.TestCase):
    def test_imports_and_dependencies_work_without_readme_mentions(self):
        repo, warnings = repo_with_files({
            "backend/requirements.txt": "torch>=2\nfastapi[standard]==0.1\nscikit-learn; python_version > '3.10'\n",
            "backend/main.py": "import torch\nfrom fastapi import FastAPI\nfrom sklearn.model_selection import train_test_split\n",
        })
        self.assertEqual(warnings, [])
        for skill in ("pytorch", "fastapi", "machine learning"):
            with self.subTest(skill=skill):
                item = find_skill_evidence(skill, [repo])
                self.assertEqual(item["evidence_score"], 45)
                self.assertEqual(item["confidence"], "moderate")
                self.assertEqual([source["source"] for source in item["repositories"][0]["sources"]], ["deep"])
                self.assertEqual({file["source"] for file in item["repositories"][0]["sources"][0]["files"]}, {"dependency", "import"})
                self.assertTrue(item["repositories"][0]["sources"][0]["files"][0]["url"].endswith("/blob/main/backend/requirements.txt"))

    def test_python_comments_strings_relative_imports_and_similar_names_are_not_imports(self):
        repo, _ = repo_with_files({"main.py": '''# import torch
text = "from fastapi import FastAPI"
from .torch import local
import torchish
import fastapi_utils
'''} )
        for skill in ("pytorch", "fastapi"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 0)

    def test_requirements_are_names_not_comments_urls_or_substrings(self):
        repo, _ = repo_with_files({"requirements.txt": "# torch\ntorchvision-extra>=1\n-r other.txt\nhttps://example.com/torch.whl\nnotfastapi==1\n"})
        for skill in ("pytorch", "fastapi"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 0)

    def test_pyproject_standard_optional_and_poetry_dependencies(self):
        repo, warnings = repo_with_files({"pyproject.toml": '''[project]
name = "not-evidence"
description = "torch fastapi docker"
dependencies = ["tensorflow>=2", "boto3"]
[project.optional-dependencies]
nlp = ["transformers", "spacy"]
[tool.poetry.dependencies]
python = "^3.12"
psycopg2-binary = "*"
[tool.poetry.group.dev.dependencies]
fastapi = "*"
'''})
        self.assertEqual(warnings, [])
        for skill in ("tensorflow", "aws", "transformers", "hugging face", "nlp", "sql", "fastapi"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 45, skill)
        for skill in ("pytorch", "docker", "python"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 0, skill)

    def test_package_json_scans_only_dependency_sections(self):
        repo, _ = repo_with_files({"frontend/package.json": '''{
            "description": "fastapi torch", "scripts": {"docker": "docker run"},
            "dependencies": {"react": "*", "react-dom": "*", "torch": "*"},
            "devDependencies": {"typescript": "*"}, "peerDependencies": {"next": "*"}
        }'''})
        self.assertEqual(find_skill_evidence("react", [repo])["evidence_score"], 45)
        for skill in ("fastapi", "pytorch", "docker"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 0)

    def test_docker_filename_supports_configuration_presence(self):
        for text, expected in (("# FROM python:3.12\n", 45), ("FROM python:3.12\nRUN echo ok\n", 45)):
            repo, _ = repo_with_files({"infra/Dockerfile": text})
            self.assertEqual(find_skill_evidence("docker", [repo])["evidence_score"], expected)

    def test_repeated_files_and_packages_do_not_multiply_source_points(self):
        repo, _ = repo_with_files({"requirements.txt": "torch\ntorch\ntorchvision\n", "a.py": "import torch\nimport torchvision", "b.py": "import torch"})
        item = find_skill_evidence("pytorch", [repo])
        self.assertEqual(item["evidence_score"], 45)
        self.assertEqual(len(item["repositories"][0]["sources"][0]["files"]), 3)
        self.assertEqual(find_skill_evidence("pytorch", [repo, repo])["evidence_score"], 90)
        self.assertEqual(find_skill_evidence("pytorch", [repo, repo, repo])["evidence_score"], 100)

    def test_filename_language_evidence_is_not_arbitrary_skill_keywords(self):
        repo, _ = repo_with_files({"torch.py": "# no imports", "schema.sql": "SELECT 1;"})
        self.assertEqual(find_skill_evidence("python", [repo])["evidence_score"], 30)
        self.assertEqual(find_skill_evidence("sql", [repo])["evidence_score"], 30)
        self.assertEqual(find_skill_evidence("pytorch", [repo])["evidence_score"], 0)
        repo["languages"] = {"Python": 20}
        self.assertEqual(find_skill_evidence("python", [repo])["evidence_score"], 75)

    def test_git_readme_and_github_mentions_do_not_receive_points(self):
        repo, _ = repo_with_files({}, readme="git clone https://github.com/a/b\nWe use Git.", description="Hosted on GitHub")
        self.assertEqual(find_skill_evidence("git", [repo])["evidence_score"], 0)
        self.assertEqual(find_skill_evidence("git", [repo])["confidence"], "not_evaluated")

    def test_malformed_source_and_manifests_report_parse_warning(self):
        for path, text in (("a.py", "import (torch"), ("package.json", "not json"),
                           ("package.json", '{"dependencies": ["torch"]}'),
                           ("pyproject.toml", "[bad"),
                           ("pyproject.toml", '[project]\ndependencies = "torch"')):
            with self.subTest(path=path, text=text):
                signals, warning = evidence.inspect_file(path, text)
                self.assertEqual(signals, [])
                self.assertIsNotNone(warning)

    def test_file_selection_is_bounded_and_ignores_vendored_code(self):
        entries = [{"path": f"src/module{index}.py", "size": 100} for index in range(20)]
        entries += [{"path": f"{directory}/torch.py", "size": 100} for directory in ("node_modules", ".venv", "vendor")]
        entries += [{"path": "requirements.txt", "size": evidence.MAX_FILE_BYTES + 1}, {"path": "nested/requirements.txt", "size": 100}]
        selected, skipped = evidence.select_files(entries)
        self.assertEqual(len(selected), 9)
        self.assertEqual(skipped, 13)
        self.assertIn("nested/requirements.txt", [item["path"] for item in selected])
        self.assertFalse(any(item["path"].startswith((".venv/", "node_modules/", "vendor/")) for item in selected))
        self.assertFalse(evidence.filename_signals([{"path": ".venv/lib/torch.py"}]))


    def test_pipfile_and_conda_read_dependency_sections_only(self):
        for path, text in (
            ("Pipfile", '''[packages]
torch = "*"
[dev-packages]
fastapi = {version = "*", extras = ["standard"]}
[metadata]
description = "tensorflow docker"
'''),
            ("environment.yml", '''name: tensorflow-docker
dependencies:
  - pytorch::pytorch=2.5
  - pip:
      - fastapi[standard]>=0.1
'''),
            ("environment.yaml", '''dependencies: [torch, {pip: [fastapi]}]'''),
        ):
            with self.subTest(path=path):
                repo, warnings = repo_with_files({path: text})
                self.assertEqual(warnings, [])
                for skill in ("pytorch", "fastapi"):
                    self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 45)
                for skill in ("tensorflow", "docker"):
                    self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 0)

    def test_setup_py_extracts_literal_dependencies_without_execution(self):
        repo, warnings = repo_with_files({"setup.py": '''from setuptools import setup
raise AssertionError("must never execute remote code")
requirements = ["torch>=2", "xgboost", "datasets"]
setup(install_requires=requirements, extras_require={"api": ["fastapi"]})
'''})
        self.assertEqual(warnings, [])
        for skill in ("pytorch", "machine learning", "hugging face", "fastapi"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 45)
        signals, warning = evidence.inspect_file("setup.py", "setup(install_requires=load_requirements())")
        self.assertEqual(signals, [])
        self.assertIsNotNone(warning)

    def test_notebooks_use_only_python_code_cells_not_outputs_or_markdown(self):
        notebook = {"metadata": {"kernelspec": {"language": "python"}}, "cells": [
            {"cell_type": "markdown", "source": "import tensorflow"},
            {"cell_type": "code", "source": ["%matplotlib inline\n", "import torch\n", "from transformers import AutoTokenizer\n"],
             "outputs": [{"text": "import tensorflow"}]},
            {"cell_type": "code", "source": "%%bash\necho 'import tensorflow'"},
        ]}
        repo, warnings = repo_with_files({"training.ipynb": json.dumps(notebook)})
        self.assertTrue(warnings)  # The shell cell is explicitly disclosed as skipped.
        for skill in ("pytorch", "transformers", "hugging face", "python"):
            self.assertEqual(find_skill_evidence(skill, [repo])["evidence_score"], 35, skill)
        self.assertEqual(find_skill_evidence("tensorflow", [repo])["evidence_score"], 0)
        notebook["metadata"]["kernelspec"]["language"] = "R"
        repo, _ = repo_with_files({"training.ipynb": json.dumps(notebook)})
        self.assertEqual(find_skill_evidence("pytorch", [repo])["evidence_score"], 0)

    def test_bad_notebooks_and_yaml_are_disclosed_as_parse_failures(self):
        for path, text in (("train.ipynb", "not json"), ("train.ipynb", '{"cells": "torch"}'),
                           ("environment.yml", "dependencies: ["),
                           ("environment.yaml", '!!python/object/apply:os.system ["echo do not execute"]'),
                           ("Pipfile", "[packages"), ("compose.yml", "services: [")):
            with self.subTest(path=path):
                signals, warning = evidence.inspect_file(path, text)
                self.assertEqual(signals, [])
                self.assertIsNotNone(warning)

    def test_compose_variants_and_sql_sources(self):
        for name in ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"):
            repo, warnings = repo_with_files({name: "services:\n  api:\n    image: python:3.14\n"})
            self.assertEqual(warnings, [])
            self.assertEqual(find_skill_evidence("docker", [repo])["evidence_score"], 40)
            self.assertEqual(find_skill_evidence("python", [repo])["evidence_score"], 0)
        signals, warning = evidence.inspect_file("schema.sql", "-- torch and tensorflow\nCREATE TABLE users (id INT);")
        self.assertIsNone(warning)
        self.assertEqual(signals[0]["skill"], "sql")
        repo, _ = repo_with_files({"schema.sql": "CREATE TABLE users (id INT);"})
        self.assertEqual(find_skill_evidence("sql", [repo])["evidence_score"], 30)

    def test_sampling_all_file_types_global_cap_and_notebook_size(self):
        entries = [{"path": f"src/{index}.py", "size": 10} for index in range(15)]
        entries += [{"path": f"sql/{index}.sql", "size": 10} for index in range(10)]
        entries += [{"path": f"notebooks/{index}.ipynb", "size": 200000} for index in range(5)]
        entries += [{"path": "notebooks/oversized.ipynb", "size": 400000}]
        selected, skipped = evidence.select_files(entries)
        self.assertEqual(len(selected), 12)
        self.assertEqual(skipped, 19)
        self.assertEqual(sum(entry["path"].endswith(".py") for entry in selected), 8)
        self.assertEqual(sum(entry["path"].endswith(".sql") for entry in selected), 2)
        self.assertEqual(sum(entry["path"].endswith(".ipynb") for entry in selected), 2)
        entries += [{"path": f"project{index}/requirements.txt", "size": 10} for index in range(25)]
        selected, _ = evidence.select_files(entries)
        self.assertEqual(len(selected), 20)
        self.assertTrue(all(entry["path"].endswith("requirements.txt") for entry in selected))

    def test_deep_evidence_dictionary_uses_only_strongest_match(self):
        repo, _ = repo_with_files({})
        repo["deep_evidence"] = {"pytorch": [
            {"file": "requirements.txt", "reason": "Declared dependency", "score": 45},
            {"file": "model.py", "reason": "Python import", "score": 40},
        ]}
        item = find_skill_evidence("pytorch", [repo])
        self.assertEqual(item["evidence_score"], 45)
        self.assertIn("requirements.txt, model.py", item["repositories"][0]["reasons"][0])
        repo["topics"] = ["pytorch"]
        repo["readme"] = "Uses PyTorch"
        self.assertEqual(find_skill_evidence("pytorch", [repo])["evidence_score"], 85)


if __name__ == "__main__":
    unittest.main()
