import type { StartInterviewRequest } from "../api/types.ts";

export type VisibleQuestion = { text: string; number: number; topic?: string };
export type InterviewCallbacks = {
  onState?: (state: string) => void;
  onStatus?: (status: string) => void;
  onError?: (message: string) => void;
  onNotice?: (notice: string) => void;
  onInputLevel?: (level: number) => void;
  onSession?: (id: string) => void;
  onQuestion?: (question: VisibleQuestion) => void;
  onUserTranscript?: (text: string) => void;
  onComplete?: (id: string) => void;
  onStopped?: () => void;
};

export class MockInterviewController {
  constructor(callbacks?: InterviewCallbacks);
  start(settings: StartInterviewRequest): Promise<void>;
  submit(answer: string): Promise<void>;
  stop(): Promise<void>;
}
