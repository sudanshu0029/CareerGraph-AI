import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  EvidenceProfile,
  GitHubVerifyResponse,
  InterviewReport,
  InterviewType,
  ResumeAnalysis,
} from "@/lib/api/types.ts";

export type InterviewProgress = {
  answered: number;
  total: number;
  status: "idle" | "in_progress" | "completed";
};

type CareerState = {
  targetRole: string;
  resumeAnalysis: ResumeAnalysis | null;
  candidateProfile: Record<string, unknown> | null;
  githubResult: GitHubVerifyResponse | null;
  interviewSessionId: string | null;
  interviewType: InterviewType | null;
  interviewProgress: InterviewProgress;
  interviewReport: InterviewReport | null;
  evidenceProfile: EvidenceProfile | null;

  setTargetRole: (role: string) => void;
  setResumeAnalysis: (analysis: ResumeAnalysis | null) => void;
  setCandidateProfile: (profile: Record<string, unknown> | null) => void;
  setGithubResult: (result: GitHubVerifyResponse | null) => void;
  beginInterview: (sessionId: string, type: InterviewType, total: number) => void;
  setInterviewProgress: (progress: Partial<InterviewProgress>) => void;
  setInterviewReport: (report: InterviewReport | null) => void;
  setEvidenceProfile: (profile: EvidenceProfile | null) => void;
  reset: () => void;
};

const IDLE_PROGRESS: InterviewProgress = { answered: 0, total: 0, status: "idle" };

const initialData = {
  targetRole: "",
  resumeAnalysis: null,
  candidateProfile: null,
  githubResult: null,
  interviewSessionId: null,
  interviewType: null,
  interviewProgress: IDLE_PROGRESS,
  interviewReport: null,
  evidenceProfile: null,
};

// Match the backend's in-memory profile lifecycle. Only the role preference is persisted.
export const useCareerStore = create<CareerState>()(
  persist(
    (set) => ({
      ...initialData,
      setTargetRole: (targetRole) => set({ targetRole }),
      setResumeAnalysis: (resumeAnalysis) =>
        set((s) => ({
          ...initialData,
          resumeAnalysis,
          targetRole: resumeAnalysis?.target_role ?? s.targetRole,
        })),
      setCandidateProfile: (candidateProfile) => set({ candidateProfile }),
      setGithubResult: (githubResult) => set({ githubResult }),
      beginInterview: (interviewSessionId, interviewType, total) =>
        set({
          interviewSessionId,
          interviewType,
          interviewReport: null,
          interviewProgress: { answered: 0, total, status: "in_progress" },
        }),
      setInterviewProgress: (progress) =>
        set((s) => ({ interviewProgress: { ...s.interviewProgress, ...progress } })),
      setInterviewReport: (interviewReport) => set({ interviewReport }),
      setEvidenceProfile: (evidenceProfile) => set({ evidenceProfile }),
      reset: () => set(initialData),
    }),
    {
      name: "careergraph-state",
      storage: createJSONStorage(() => localStorage),
      version: 2,
      partialize: (state) => ({ targetRole: state.targetRole }),
      migrate: (persisted) => {
        const role = (persisted as { targetRole?: unknown } | null)?.targetRole;
        return { ...initialData, targetRole: typeof role === "string" ? role : "" };
      },
    },
  ),
);
