import { startInterview, submitInterviewAnswer } from "../api/index.ts";
import { ApiError } from "../api/client.ts";
import type { InterviewQuestion, StartInterviewRequest } from "../api/types.ts";
import type { VisibleQuestion } from "./mockInterview.js";

type Callbacks = {
  onState: (state: string) => void;
  onSession: (id: string) => void;
  onQuestion: (question: VisibleQuestion) => void;
  onComplete: (id: string) => void;
  onError: (error: unknown) => void;
  onStopped: () => void;
};

/** Only the backend chooses questions, evaluates answers, and ends a session. */
export class TextInterviewController {
  private abort = new AbortController();
  private started = false;
  private stopped = false;
  private submitting = false;
  private completed = false;
  private sessionId = "";
  private questionNumber = 0;

  constructor(private callbacks: Callbacks) {}

  async start(settings: StartInterviewRequest) {
    if (this.started || this.stopped) return;
    this.started = true;
    this.callbacks.onState("creating");
    try {
      const data = await startInterview(settings, this.abort.signal);
      if (this.stopped) return;
      if (!data.session_id) throw new ApiError("server", "The backend returned no interview session.");
      this.sessionId = data.session_id;
      this.callbacks.onSession(this.sessionId);
      this.ask(data.question);
    } catch (error) { if (!this.stopped) this.fail(error); }
  }

  private ask(question?: InterviewQuestion) {
    const text = typeof question === "string" ? question : question?.question;
    if (!text?.trim()) throw new ApiError("server", "The backend returned no interview question. Check your report before starting again.");
    this.questionNumber += 1;
    this.callbacks.onQuestion({ text, number: this.questionNumber, topic: typeof question === "object" ? question.topic : undefined });
    this.callbacks.onState("answering");
  }

  async submit(answer: string) {
    if (!this.sessionId || this.stopped || this.submitting || this.completed || !answer.trim()) return;
    this.submitting = true;
    this.callbacks.onState("evaluating");
    try {
      const data = await submitInterviewAnswer(this.sessionId, answer.trim(), this.abort.signal);
      if (this.stopped) return;
      if (data.status === "completed") {
        this.completed = true;
        this.callbacks.onState("complete");
        this.callbacks.onComplete(this.sessionId);
      } else if (data.status === "active") {
        this.ask(data.next_question);
      } else throw new ApiError("server", "The backend returned no next question or completion status. Check your report before retrying.");
    } catch (error) { if (!this.stopped) this.fail(error); }
    finally { this.submitting = false; }
  }

  private fail(error: unknown) {
    this.stopped = true;
    this.abort.abort();
    this.callbacks.onError(error);
    this.callbacks.onState("error");
  }

  async stop() {
    if (this.stopped || this.completed) return;
    this.stopped = true;
    this.abort.abort();
    this.callbacks.onStopped();
  }
}
