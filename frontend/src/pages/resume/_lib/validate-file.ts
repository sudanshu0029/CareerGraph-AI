const ACCEPTED_EXTENSIONS = [".pdf", ".docx"];
const MAX_BYTES = 10 * 1024 * 1024;

/** Client-side guard before upload; the backend still does the real parsing. */
export function validateResumeFile(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "This file type isn't supported. Please upload a PDF or DOCX resume.";
  }
  if (file.size === 0) return "This file is empty. Please choose another resume.";
  if (file.size > MAX_BYTES) return "This file is larger than 10 MB. Please upload a smaller resume.";
  return null;
}
