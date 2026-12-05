import axios, { AxiosError } from "axios";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export type ApiErrorKind =
  | "backend_unreachable"
  | "timeout"
  | "not_found"
  | "bad_request"
  | "quota"
  | "ai_unavailable"
  | "github_not_found"
  | "github_unavailable"
  | "unsupported_file"
  | "resume_parse"
  | "session_missing"
  | "server"
  | "unknown";

/** Friendly, user-safe error. `detail` holds the raw server message for an optional "details" toggle. */
export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;
  detail?: string;

  constructor(kind: ApiErrorKind, message: string, status?: number, detail?: string) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.detail = detail;
  }
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 90_000,
});

function extractDetail(data: unknown): string | undefined {
  if (typeof data === "string") return data.slice(0, 500);
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    const detail = record.detail ?? record.message ?? record.error;
    if (typeof detail === "string") return detail;
    if (detail !== undefined) return JSON.stringify(detail).slice(0, 500);
  }
  return undefined;
}

// Maps raw failures into friendly categories so pages never show stack traces.
export function toApiError(error: unknown, context?: string): ApiError {
  if (error instanceof ApiError) return error;
  if (!(error instanceof AxiosError)) {
    return new ApiError("unknown", "Something unexpected happened. Please try again.");
  }
  if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
    return new ApiError("timeout", context === "interview"
      ? "The request took too long. Check your interview report before retrying; your answer may have been saved."
      : "The request took too long. Please try again.");
  }
  if (!error.response) {
    return new ApiError(
      "backend_unreachable",
      "Can't reach the CareerGraph backend. Make sure the server is running and try again.",
    );
  }

  const status = error.response.status;
  const detail = extractDetail(error.response.data);
  const lower = (detail ?? "").toLowerCase();

  if (status === 429 || lower.includes("quota") || lower.includes("rate limit")) {
    return new ApiError("quota", "The AI service has reached its usage limit. Please try again later.", status, detail);
  }
  if (lower.includes("gemini") && status >= 500) {
    return new ApiError("ai_unavailable", "The AI service is temporarily unavailable. Please try again shortly.", status, detail);
  }
  if (context === "github" && status === 404) {
    return new ApiError("github_not_found", "We couldn't find that GitHub user. Check the username and try again.", status, detail);
  }
  if (context === "github" && status >= 500) {
    return new ApiError("github_unavailable", "GitHub is unavailable right now. Please try again later.", status, detail);
  }
  if (context === "resume" && (status === 415 || lower.includes("unsupported"))) {
    return new ApiError("unsupported_file", "This file type isn't supported. Please upload a PDF or DOCX resume.", status, detail);
  }
  if (context === "resume" && lower.includes("target role")) {
    return new ApiError("bad_request", "Choose a supported target role from the list.", status, detail);
  }
  if (context === "resume" && (status === 400 || status === 422)) {
    return new ApiError("resume_parse", "We couldn't read this resume. Try a different PDF or DOCX file.", status, detail);
  }
  if (context === "interview" && (status === 404 || lower.includes("session"))) {
    return new ApiError("session_missing", "This interview session could not be found. Please start a new interview.", status, detail);
  }
  if (status === 404) return new ApiError("not_found", "The requested data was not found.", status, detail);
  if (status >= 400 && status < 500) {
    return new ApiError("bad_request", "The request couldn't be processed. Please check your input.", status, detail);
  }
  return new ApiError("server", "The server ran into a problem. Please try again.", status, detail);
}
