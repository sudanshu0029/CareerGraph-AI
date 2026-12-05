import { beforeEach, describe, expect, it } from "vitest";
import { useCareerStore } from "./store.ts";

describe("resume profile lifecycle", () => {
  beforeEach(() => { localStorage.clear(); useCareerStore.getState().reset(); });

  it("invalidates old GitHub and interview evidence after a new resume", () => {
    const store = useCareerStore.getState();
    store.setGithubResult({ github_username: "previous-profile" });
    store.beginInterview("previous-session", "technical", 5);
    store.setInterviewReport({ session_id: "previous-session" });
    store.setEvidenceProfile({ confidence: 90 });
    store.setResumeAnalysis({ target_role: "AI Engineer", match_score: 50 });
    expect(useCareerStore.getState()).toMatchObject({
      githubResult: null, interviewSessionId: null, interviewReport: null,
      evidenceProfile: null, targetRole: "AI Engineer",
      interviewProgress: { status: "idle" },
    });
  });

  it("persists only the role preference, without candidate or session data", () => {
    const store = useCareerStore.getState();
    store.setResumeAnalysis({ target_role: "Data Scientist", match_score: 80 });
    store.setCandidateProfile({ resume_text: "private fixture" });
    store.beginInterview("private-session", "technical", 5);
    expect(JSON.parse(localStorage.getItem("careergraph-state")!).state).toEqual({ targetRole: "Data Scientist" });
  });

  it("discards results from the older persisted export state", async () => {
    localStorage.setItem("careergraph-state", JSON.stringify({
      version: 1,
      state: { targetRole: "AI Engineer", resumeAnalysis: { match_score: 90 }, interviewSessionId: "stale" },
    }));
    await useCareerStore.persist.rehydrate();
    expect(useCareerStore.getState()).toMatchObject({ targetRole: "AI Engineer", resumeAnalysis: null, interviewSessionId: null });
  });
});
