// Types mirror the existing FastAPI responses. Every field is optional because
// the backend may omit any of them; the UI must never invent missing values.

export type ConfidenceLevel =
  | "strong"
  | "moderate"
  | "limited"
  | "no_evidence_found"
  | "not_evaluated";

export type RoadmapItem =
  | string
  | {
      skill?: string;
      priority?: string;
      title?: string;
      description?: string;
      resources?: string[];
      [key: string]: unknown;
    };

export type SkillItem =
  | string
  | { skill?: string; name?: string; weight?: number; priority?: string; [key: string]: unknown };

export type ResumeAnalysis = {
  target_role?: string;
  match_score?: number;
  matched_weight?: number;
  total_weight?: number;
  matched_skills?: SkillItem[];
  missing_skills?: SkillItem[];
  learning_roadmap?: RoadmapItem[];
  career_advice?: string | null;
  career_advice_status?: string;
  [key: string]: unknown;
};

export type CopilotSource =
  | string
  | { title?: string; source?: string; content?: string; [key: string]: unknown };

export type CopilotResponse = {
  answer?: string;
  status?: string;
  personalized?: boolean;
  profile?: Record<string, unknown>;
  sources?: CopilotSource[];
};

export type GitHubVerifyResponse = {
  status?: string;
  github_username?: string;
  repositories_analyzed?: number | unknown[];
  skills_checked?: number | string[];
  evidence_scores?: Record<string, unknown>;
  skill_verification?: Record<string, unknown> | unknown[];
  repository_evidence?: unknown[] | Record<string, unknown>;
  analysis_coverage?: unknown;
  [key: string]: unknown;
};

export type InterviewType = "technical" | "hr";

export type InterviewProfile = {
  profile_available: boolean;
  target_role: string | null;
  available_roles: string[];
};

export type StartInterviewRequest = {
  target_role: string;
  interview_type: InterviewType;
  question_count: number;
};

export type InterviewQuestion =
  | string
  | { question?: string; topic?: string; difficulty?: string; [key: string]: unknown };

export type StartInterviewResponse = {
  session_id?: string;
  status?: string;
  question?: InterviewQuestion;
  first_question?: InterviewQuestion;
  question_number?: number;
  total_questions?: number;
  [key: string]: unknown;
};

export type AnswerInterviewResponse = {
  status?: string;
  evaluation?: Record<string, unknown>;
  next_question?: InterviewQuestion;
  question_number?: number;
  total_questions?: number;
  [key: string]: unknown;
};

export type InterviewReport = {
  session_id?: string;
  target_role?: string;
  interview_type?: InterviewType;
  status?: string;
  question_count?: number;
  questions_answered?: number;
  message?: string;
  overall_score?: number;
  percentage?: number;
  readiness_level?: string;
  dimension_scores?: Record<string, number>;
  topic_scores?: Record<string, number>;
  strengths?: string[];
  areas_for_improvement?: string[];
  recommendations?: string[];
  resume_match_score?: number;
  history?: {
    question: string;
    answer: string;
    topic?: string;
    difficulty?: string;
    evaluation?: {
      overall_score?: number;
      feedback?: string;
      strengths?: string[];
      improvements?: string[];
    };
  }[];
};

export type EvidenceProfile = Record<string, unknown>;

export type LiveTokenResponse = {
  status?: string;
  token?: string;
  model?: string;
  session_start_window_seconds?: number;
  session_duration_minutes?: number;
};
