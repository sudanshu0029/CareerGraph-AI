"""Static repository signals. Remote code is parsed as text and never executed."""

import ast
import json
from pathlib import PurePosixPath
import re
import tomllib

import yaml


MAX_FILE_BYTES = 64 * 1024
MAX_NOTEBOOK_BYTES = 399999
MAX_TREE_ENTRIES = 10000
MAX_SELECTED_FILES = 20
FILE_LIMITS = {"manifest": 20, "python": 8, "docker": 20, "compose": 20, "notebook": 2, "sql": 2}
IMPORTANT_FILES = {
    "requirements.txt", "pyproject.toml", "pipfile", "environment.yml",
    "environment.yaml", "setup.py", "package.json", "dockerfile",
    "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml",
}
COMPOSE_FILES = {"docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"}
SOURCE_WEIGHTS = {"dependency": 45, "import": 40, "notebook": 35, "repository_file": 25}
IGNORED_DIRECTORIES = {
    ".git", ".venv", "venv", "env", "node_modules", "site-packages",
    "vendor", "dist", "build", ".next", "__pycache__",
}
SOURCE_LANGUAGES = {
    ".py": "python", ".js": "javascript", ".jsx": "javascript",
    ".ts": "typescript", ".tsx": "typescript", ".sql": "sql",
    ".cpp": "c++", ".cc": "c++", ".cxx": "c++", ".c": "c",
    ".java": "java", ".go": "go", ".rs": "rust", ".rb": "ruby",
    ".html": "html", ".css": "css",
}
PACKAGE_SKILLS = {
    "torch": {"pytorch", "deep learning", "machine learning"},
    "torchvision": {"pytorch", "deep learning"},
    "torchaudio": {"pytorch", "deep learning"},
    "tensorflow": {"tensorflow", "deep learning", "machine learning"},
    "tensorflow-cpu": {"tensorflow", "deep learning", "machine learning"},
    "tensorflow-gpu": {"tensorflow", "deep learning", "machine learning"},
    "keras": {"tensorflow", "deep learning"},
    "scikit-learn": {"machine learning"}, "sklearn": {"machine learning"},
    "xgboost": {"machine learning"}, "lightgbm": {"machine learning"},
    "pytorch": {"pytorch", "deep learning", "machine learning"},
    "transformers": {"transformers", "hugging face"},
    "huggingface-hub": {"hugging face"},
    "datasets": {"hugging face"},
    "spacy": {"nlp"}, "nltk": {"nlp"}, "sentence-transformers": {"nlp"},
    "fastapi": {"fastapi"},
    "uvicorn": {"fastapi"},
    "react": {"react"}, "react-dom": {"react"},
    "boto3": {"aws"}, "botocore": {"aws"},
    "sqlalchemy": {"sql"}, "sqlite3": {"sql"},
    "psycopg": {"sql"}, "psycopg2": {"sql"}, "psycopg2-binary": {"sql"},
    "pymysql": {"sql"}, "mysql-connector-python": {"sql"},
}
JAVASCRIPT_PACKAGE_SKILLS = {"react": {"react"}, "react-dom": {"react"}, "typescript": {"typescript"}}


def normalize_name(value):
    return re.sub(r"[-_.\s]+", "-", value.strip().casefold())


def eligible_path(path):
    return not any(part.casefold() in IGNORED_DIRECTORIES for part in PurePosixPath(path).parts[:-1])


def file_kind(path):
    name = PurePosixPath(path).name.casefold()
    if name in COMPOSE_FILES:
        return "compose"
    if (name in IMPORTANT_FILES - {"dockerfile"}
            or re.fullmatch(r"requirements[-_.].*\.txt", name)
            or ("requirements" in PurePosixPath(path).parts[:-1] and name.endswith(".txt"))):
        return "manifest"
    if name == "dockerfile" or name.startswith("dockerfile.") or name.endswith(".dockerfile"):
        return "docker"
    if name.endswith(".py"):
        return "python"
    if name.endswith(".sql"):
        return "sql"
    if name.endswith(".ipynb"):
        return "notebook"
    return None


def file_byte_limit(path):
    return MAX_NOTEBOOK_BYTES if file_kind(path) == "notebook" else MAX_FILE_BYTES


def select_files(entries):
    """Select small files deterministically, preferring shallow project files."""
    candidates = sorted(
        (entry for entry in entries if eligible_path(entry["path"]) and file_kind(entry["path"])),
        key=lambda entry: (file_kind(entry["path"]) not in {"manifest", "docker", "compose"},
                           entry["path"].count("/"), entry["path"].casefold()),
    )
    selected, counts = [], dict.fromkeys(FILE_LIMITS, 0)
    for entry in candidates:
        kind = file_kind(entry["path"])
        if (len(selected) < MAX_SELECTED_FILES and entry["size"] <= file_byte_limit(entry["path"])
                and counts[kind] < FILE_LIMITS[kind]):
            selected.append(entry)
            counts[kind] += 1
    return selected, len(candidates) - len(selected)


def filename_signals(entries):
    signals = []
    for entry in entries:
        path = entry["path"]
        if not eligible_path(path):
            continue
        name = PurePosixPath(path).name.casefold()
        skill = SOURCE_LANGUAGES.get(PurePosixPath(path).suffix.casefold())
        if skill:
            signals.append({"skill": skill, "source": "filename", "path": path,
                            "detail": "Source file extension", "score": 30 if skill in {"python", "sql"} else 15})
        if file_kind(path) == "docker" or name in COMPOSE_FILES:
            signals.append({"skill": "docker", "source": "configuration", "path": path,
                            "detail": "Dockerfile found" if file_kind(path) == "docker" else "Docker Compose configuration found",
                            "score": 45 if file_kind(path) == "docker" else 40})
    return signals


def _requirement_name(value):
    if not isinstance(value, str):
        return None
    match = re.fullmatch(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(?:[<=>!~;@].*)?", value.split("#", 1)[0].strip())
    return normalize_name(match[1]) if match else None


def _mapping(value):
    if not isinstance(value, dict):
        raise ValueError("Expected an object")
    return value


def _requirements(value):
    if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
        raise ValueError("Expected dependency strings")
    return value


def _dependency_names(path, text):
    name = PurePosixPath(path).name.casefold()
    if name == "pipfile":
        data = tomllib.loads(text)
        return {normalize_name(package) for section in ("packages", "dev-packages")
                for package in _mapping(data.get(section, {}))}
    if name in {"environment.yml", "environment.yaml"}:
        data = _mapping(yaml.safe_load(text))
        dependencies = data.get("dependencies", [])
        if not isinstance(dependencies, list):
            raise ValueError("Expected dependency list")
        names = set()
        for item in dependencies:
            if isinstance(item, str):
                package = _requirement_name(item.rsplit("::", 1)[-1])
                if package:
                    names.add(package)
            else:
                for value in _requirements(_mapping(item).get("pip", [])):
                    if package := _requirement_name(value):
                        names.add(package)
        return names
    if name == "setup.py":
        tree = ast.parse(text)
        # Resolve literal assignments only. Never import or execute setup.py.
        literals = {}
        for node in tree.body:
            if isinstance(node, ast.Assign):
                try:
                    value = ast.literal_eval(node.value)
                except (ValueError, TypeError):
                    continue
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        literals[target.id] = value
        requirements = []
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            function = node.func.id if isinstance(node.func, ast.Name) else node.func.attr if isinstance(node.func, ast.Attribute) else ""
            if function != "setup":
                continue
            for keyword in node.keywords:
                if keyword.arg not in {"install_requires", "extras_require", "tests_require"}:
                    continue
                value = literals[keyword.value.id] if isinstance(keyword.value, ast.Name) else ast.literal_eval(keyword.value)
                groups = _mapping(value).values() if keyword.arg == "extras_require" else [value]
                for group in groups:
                    requirements.extend(_requirements(group))
        return {name for value in requirements if (name := _requirement_name(value))}
    if name == "package.json":
        data = _mapping(json.loads(text))
        names = set()
        for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
            dependencies = _mapping(data.get(section, {}))
            names.update(normalize_name(package) for package in dependencies)
        return names
    if name == "pyproject.toml":
        data = tomllib.loads(text)
        project = _mapping(data.get("project", {}))
        requirements = list(_requirements(project.get("dependencies", [])))
        for group in _mapping(project.get("optional-dependencies", {})).values():
            requirements.extend(_requirements(group))
        names = {name for value in requirements if (name := _requirement_name(value))}
        poetry = _mapping(_mapping(data.get("tool", {})).get("poetry", {}))
        names.update(normalize_name(package) for package in _mapping(poetry.get("dependencies", {})) if package != "python")
        for group in _mapping(poetry.get("group", {})).values():
            names.update(normalize_name(package) for package in _mapping(_mapping(group).get("dependencies", {})))
        return names
    return {name for line in text.splitlines() if (name := _requirement_name(line))}


def _imports(tree):
    packages = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            packages.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            packages.add(node.module.split(".")[0])
    return {normalize_name(package) for package in packages}


def _package_signals(path, packages, source):
    mappings = JAVASCRIPT_PACKAGE_SKILLS if PurePosixPath(path).name.casefold() == "package.json" else PACKAGE_SKILLS
    return [
        {"skill": skill, "source": source, "path": path, "detail": package, "score": SOURCE_WEIGHTS[source]}
        for package in sorted(packages)
        for skill in sorted(mappings.get(package, set()) | {package})
    ]


def _notebook_signals(path, text):
    data = _mapping(json.loads(text))
    cells = data.get("cells")
    if not isinstance(cells, list):
        raise ValueError("Expected notebook cells")
    metadata = _mapping(data.get("metadata", {}))
    language = _mapping(metadata.get("language_info", {})).get("name") or _mapping(metadata.get("kernelspec", {})).get("language")
    if language and (not isinstance(language, str) or not language.casefold().startswith("python")):
        return [], None
    signals, skipped = [], False
    for cell in cells:
        if not isinstance(cell, dict):
            raise ValueError("Expected notebook cell")
        if cell.get("cell_type") != "code":
            continue
        source = cell.get("source", "")
        if isinstance(source, list):
            source = "".join(_requirements(source))
        if not isinstance(source, str):
            raise ValueError("Expected notebook source")
        lines = source.splitlines()
        first = next((line.strip() for line in lines if line.strip()), "")
        if first.startswith("%%") and first.split()[0] not in {"%%time", "%%timeit", "%%capture"}:
            skipped = True
            continue
        source = "\n".join(line for line in lines if not line.lstrip().startswith(("%", "!", "?")))
        if not source.strip():
            continue
        try:
            tree = ast.parse(source)
        except SyntaxError:
            skipped = True
            continue
        signals.extend(_package_signals(path, _imports(tree), "notebook"))
        signals.append({"skill": "python", "source": "notebook", "path": path,
                        "detail": "Python notebook code cell", "score": 35})
    return signals, "Some notebook code cells could not be inspected." if skipped else None


def inspect_file(path, text):
    """Return exact dependency/import matches, or a parse warning for bad files."""
    kind = file_kind(path)
    try:
        if kind == "docker":
            return filename_signals([{"path": path}]), None
        if kind == "compose":
            _mapping(yaml.safe_load(text))
            return filename_signals([{"path": path}]), None
        if kind == "notebook":
            return _notebook_signals(path, text)
        if kind == "sql":
            searchable = re.sub(r"--[^\n]*|/\*.*?\*/|'(?:''|[^'])*'", " ", text, flags=re.DOTALL)
            return ([{"skill": "sql", "source": "repository_file", "path": path, "detail": "SQL statement",
                      "score": 25}] if re.search(r"\b(?:SELECT\s+\S+|CREATE\s+TABLE|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b", searchable, flags=re.IGNORECASE) else []), None
        if kind == "python":
            packages = _imports(ast.parse(text))
            source = "import"
        else:
            packages = _dependency_names(path, text)
            source = "dependency"
    except (ValueError, SyntaxError, TypeError, AttributeError, RecursionError, KeyError, yaml.YAMLError):
        return [], "File could not be parsed; its contents did not contribute evidence."
    return _package_signals(path, packages, source), None
