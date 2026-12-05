import { http, toApiError } from "./client.ts";
import type {
  AnswerInterviewResponse,
  CopilotResponse,
  EvidenceProfile,
  GitHubVerifyResponse,
  InterviewReport,
  InterviewProfile,
  LiveTokenResponse,
  ResumeAnalysis,
  StartInterviewRequest,
  StartInterviewResponse,
} from "./types.ts";

async function call<T>(request: () => Promise<{ data: T }>, context?: string): Promise<T> {
  try {
    const { data } = await request();
    return data;
  } catch (error) {
    throw toApiError(error, context);
  }
}

export function getInterviewProfile(signal?: AbortSignal) {
  return call<InterviewProfile>(() => http.get("/interview/profile", { signal }));
}

export function analyzeResume(file: File, targetRole: string, signal?: AbortSignal) {
  const form = new FormData();
  form.append("file", file);
  form.append("target_role", targetRole);
  return call<ResumeAnalysis>(() => http.post("/semantic-analyze", form, { signal }), "resume");
}

export function askCareerCopilot(question: string) {
  return call<CopilotResponse>(() => http.post("/career-copilot", { question }), "copilot");
}

export function verifyGitHub(githubUsername: string) {
  return call<GitHubVerifyResponse>(
    () => http.post("/github/verify", { github_username: githubUsername }),
    "github",
  );
}

export function startInterview(body: StartInterviewRequest, signal?: AbortSignal) {
  return call<StartInterviewResponse>(() => http.post("/interview/start", body, { signal, timeout: 150_000 }), "interview");
}

export function submitInterviewAnswer(sessionId: string, answer: string, signal?: AbortSignal) {
  return call<AnswerInterviewResponse>(
    () => http.post("/interview/answer", { session_id: sessionId, answer }, { signal, timeout: 150_000 }),
    "interview",
  );
}

export function getInterviewReport(sessionId: string, signal?: AbortSignal) {
  return call<InterviewReport>(
    () => http.get(`/interview/report/${encodeURIComponent(sessionId)}`, { signal }),
    "interview",
  );
}

export function getEvidenceProfile(sessionId?: string) {
  return call<EvidenceProfile>(
    () => http.get("/candidate/evidence-profile", { params: sessionId ? { session_id: sessionId } : undefined }),
    "evidence",
  );
}

/** Ephemeral Gemini Live token. Callers must keep it in memory only. */
export function getLiveToken(mode: "test" | "interview" = "interview") {
  return call<LiveTokenResponse>(() => http.post("/interview/live-token", undefined, { params: { mode } }), "live");
}
