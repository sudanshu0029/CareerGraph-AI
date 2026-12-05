import { beforeEach, describe, expect, it, vi } from "vitest";
import { startInterview, submitInterviewAnswer } from "../api/index.ts";
import { ApiError } from "../api/client.ts";
import { TextInterviewController } from "./text-interview.ts";

vi.mock("../api/index.ts", () => ({ startInterview: vi.fn(), submitInterviewAnswer: vi.fn() }));
const settings = { target_role: "AI Engineer", interview_type: "hr" as const, question_count: 3 };
function harness() {
  const callbacks = { onState: vi.fn(), onSession: vi.fn(), onQuestion: vi.fn(), onComplete: vi.fn(), onError: vi.fn(), onStopped: vi.fn() };
  return { callbacks, runner: new TextInterviewController(callbacks) };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(startInterview).mockResolvedValue({ session_id: "session-1", question: { question: "First backend question", topic: "Communication" } });
});

describe("typed interview lifecycle", () => {
  it("follows backend next questions and completion without exposing evaluations", async () => {
    const { runner, callbacks } = harness();
    await runner.start(settings);
    expect(startInterview).toHaveBeenCalledWith(settings, expect.any(AbortSignal));
    expect(callbacks.onQuestion).toHaveBeenLastCalledWith({ text: "First backend question", number: 1, topic: "Communication" });
    vi.mocked(submitInterviewAnswer).mockResolvedValueOnce({ status: "active", next_question: { question: "Adaptive backend question" }, evaluation: { overall_score: 9, feedback: "Report only" } });
    await runner.submit("  Candidate answer  ");
    expect(submitInterviewAnswer).toHaveBeenCalledWith("session-1", "Candidate answer", expect.any(AbortSignal));
    expect(callbacks.onQuestion).toHaveBeenLastCalledWith({ text: "Adaptive backend question", number: 2, topic: undefined });
    expect(JSON.stringify(callbacks.onQuestion.mock.calls)).not.toContain("Report only");
    vi.mocked(submitInterviewAnswer).mockResolvedValueOnce({ status: "completed" });
    await runner.submit("Final answer");
    expect(callbacks.onComplete).toHaveBeenCalledExactlyOnceWith("session-1");
    await runner.submit("Duplicate final answer");
    expect(submitInterviewAnswer).toHaveBeenCalledTimes(2);
  });

  it("prevents double submissions and ignores a late response after End", async () => {
    const { runner, callbacks } = harness();
    await runner.start(settings);
    let resolve!: (value: { status: string }) => void;
    vi.mocked(submitInterviewAnswer).mockImplementation(() => new Promise(done => { resolve = done; }));
    const pending = runner.submit("My answer");
    await runner.submit("Double click");
    expect(submitInterviewAnswer).toHaveBeenCalledTimes(1);
    const signal = vi.mocked(submitInterviewAnswer).mock.calls[0][2];
    await runner.stop();
    expect(signal?.aborted).toBe(true);
    resolve({ status: "completed" });
    await pending;
    expect(callbacks.onComplete).not.toHaveBeenCalled();
    expect(callbacks.onStopped).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending start without showing a late question", async () => {
    const { runner, callbacks } = harness();
    let resolve!: (value: { session_id: string; question: string }) => void;
    vi.mocked(startInterview).mockImplementation(() => new Promise(done => { resolve = done; }));
    const pending = runner.start(settings);
    await runner.stop();
    resolve({ session_id: "late", question: "Too late" });
    await pending;
    expect(callbacks.onSession).not.toHaveBeenCalled();
    expect(callbacks.onQuestion).not.toHaveBeenCalled();
  });

  it("preserves backend failures and stops uncertain submissions without retrying", async () => {
    const { runner, callbacks } = harness();
    await runner.start(settings);
    const failure = new ApiError("quota", "Quota reached. Try again later.");
    vi.mocked(submitInterviewAnswer).mockRejectedValue(failure);
    await runner.submit("My answer");
    expect(callbacks.onError).toHaveBeenCalledExactlyOnceWith(failure);
    await runner.submit("Do not resend");
    expect(submitInterviewAnswer).toHaveBeenCalledTimes(1);
    expect(callbacks.onQuestion).toHaveBeenCalledTimes(1);
  });
});
