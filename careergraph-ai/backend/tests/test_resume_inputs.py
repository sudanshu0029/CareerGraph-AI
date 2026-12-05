import importlib
import io
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

from docx import Document
from fastapi.testclient import TestClient
import pymupdf

from services.github_store import get_github_verification, save_github_verification
from services.profile_store import get_profile_snapshot, save_profile


def docx_bytes(document):
    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def pdf_bytes(text=""):
    with pymupdf.open() as document:
        page = document.new_page()
        if text:
            page.insert_text((72, 72), text)
        return document.tobytes()


class ResumeInputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        semantic = ModuleType("services.semantic_matcher")
        semantic.semantic_skill_match = Mock()
        with patch.dict(sys.modules, {"services.semantic_matcher": semantic}):
            cls.backend = importlib.import_module("main")

    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        context = patch.object(self.backend, "UPLOAD_DIR", self.folder)
        context.start()
        self.addCleanup(context.stop)
        save_profile({"target_role": "AI Engineer", "matched_skills": ["python"], "missing_skills": []})
        save_github_verification({"github_username": "existing-candidate"})
        self.addCleanup(save_profile, None)
        self.addCleanup(save_github_verification, None)
        self.previous_profile = get_profile_snapshot()
        self.previous_github = get_github_verification()
        self.client = self.enterContext(TestClient(self.backend.app, raise_server_exceptions=False))
        self.matcher = self.enterContext(patch.object(self.backend, "semantic_skill_match"))
        self.advisor = self.enterContext(patch.object(self.backend, "generate_career_advice", return_value="Test advice."))

    def post(self, endpoint, filename, content):
        return self.client.post(endpoint, data={"target_role": "AI Engineer"}, files={"file": (filename, content)})

    def assert_rejected_everywhere(self, filename, content, message):
        for endpoint in ("/upload-resume", "/analyze-resume", "/semantic-analyze"):
            with self.subTest(endpoint=endpoint, filename=filename):
                response = self.post(endpoint, filename, content)
                self.assertEqual(response.status_code, 400, response.text)
                self.assertIn(message, response.json()["detail"])
                self.assertEqual(get_profile_snapshot(), self.previous_profile)
                self.assertEqual(get_github_verification(), self.previous_github)
                self.assertEqual(list(self.folder.iterdir()), [])
        self.matcher.assert_not_called()
        self.advisor.assert_not_called()

    def test_corrupt_pdf_has_validation_error_on_all_upload_endpoints(self):
        self.assert_rejected_everywhere("broken.pdf", b"not a PDF", "read")

    def test_corrupt_docx_has_validation_error_on_all_upload_endpoints(self):
        self.assert_rejected_everywhere("broken.docx", b"not a DOCX", "read")

    def test_docx_missing_package_parts_has_validation_error(self):
        stream = io.BytesIO()
        with ZipFile(stream, "w") as archive:
            archive.writestr("unrelated.txt", "Not a Word document")
        self.assert_rejected_everywhere("broken.docx", stream.getvalue(), "read")

    def test_zero_byte_uploads_are_rejected(self):
        for extension in ("pdf", "docx"):
            self.assert_rejected_everywhere(f"empty.{extension}", b"", "empty")

    def test_blank_docx_does_not_replace_existing_profile_or_evidence(self):
        document = Document()
        document.add_paragraph(" \t\n ")
        self.assert_rejected_everywhere("blank.docx", docx_bytes(document), "readable text")

    def test_blank_pdf_is_rejected_with_text_or_ocr_guidance(self):
        self.assert_rejected_everywhere("blank.pdf", pdf_bytes(), "readable text")

    def test_invalid_resume_does_not_create_first_profile(self):
        save_profile(None)
        response = self.post("/semantic-analyze", "blank.docx", docx_bytes(Document()))
        self.assertEqual(response.status_code, 400)
        self.assertIsNone(get_profile_snapshot()[0])
        self.assertFalse(self.client.get("/interview/profile").json()["profile_available"])

    def test_docx_tables_and_paragraphs_keep_document_order(self):
        document = Document()
        document.add_paragraph("Experience")
        table = document.add_table(rows=1, cols=2)
        table.cell(0, 0).text = "Python"
        table.cell(0, 1).text = "FastAPI"
        document.add_paragraph("Education")
        path = self.folder / "layout.docx"
        document.save(path)
        text = self.backend.extract_docx_text(str(path))
        self.assertEqual(text.splitlines(), ["Experience", "Python", "FastAPI", "Education"])

    def test_nested_tables_and_merged_cells_are_extracted_once(self):
        document = Document()
        table = document.add_table(rows=1, cols=2)
        cell = table.cell(0, 0).merge(table.cell(0, 1))
        cell.text = "Python"
        cell.add_table(rows=1, cols=1).cell(0, 0).text = "Docker"
        path = self.folder / "nested.docx"
        document.save(path)
        text = self.backend.extract_docx_text(str(path))
        self.assertEqual(text.count("Python"), 1)
        self.assertEqual(text.count("Docker"), 1)

    def test_table_only_resume_upload_and_basic_analysis_detect_skills(self):
        document = Document()
        document.add_table(rows=1, cols=1).cell(0, 0).text = "Python FastAPI Docker"
        content = docx_bytes(document)
        for endpoint in ("/upload-resume", "/analyze-resume"):
            response = self.post(endpoint, "table.docx", content)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(set(response.json()["detected_skills"]), {"python", "fastapi", "docker"})

    def test_table_text_reaches_semantic_analysis_and_saved_profile(self):
        document = Document()
        document.add_table(rows=1, cols=1).cell(0, 0).text = "Python projects"
        self.matcher.return_value = ([{"skill": "python", "match_type": "exact", "similarity": 1}], [])
        response = self.post("/semantic-analyze", "table.docx", docx_bytes(document))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("Python projects", self.matcher.call_args.args[0])
        self.assertIn("Python projects", get_profile_snapshot()[0]["resume_text"])

    def test_valid_pdf_remains_supported(self):
        response = self.post("/upload-resume", "valid.PDF", pdf_bytes("Python FastAPI"))
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(set(response.json()["detected_skills"]), {"python", "fastapi"})


if __name__ == "__main__":
    unittest.main()
