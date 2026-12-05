import { CareerGraphLiveInterview } from "./liveInterview.js";

export const API = (import.meta.env?.VITE_API_BASE_URL?.trim() || "http://127.0.0.1:8000").replace(/\/+$/, "");

export async function requestBackend(path, { fetchImpl = globalThis.fetch.bind(globalThis), signal, timeout = 150000, ...options } = {}) {
  let response;
  try {
    response = await fetchImpl(`${API}${path}`, { ...options, signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeout)]) });
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
    throw new Error(error.name === "TimeoutError" ? "The backend took too long to respond. Check the interview report before starting again; your last answer may have been saved." : "Could not reach CareerGraph. Check that the backend is running on port 8000.");
  }
  let data;
  try { data = await response.json(); } catch { throw new Error("CareerGraph returned an unreadable response."); }
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "The interview request failed. Check your settings and try again.";
    throw new Error(detail);
  }
  return data;
}

// V8 is the sole authority. The controller never reads or displays evaluations.
export class MockInterviewController {
  constructor(callbacks = {}, dependencies = {}) {
    this.callbacks = callbacks;
    this.createVoice = dependencies.createVoice || ((options) => new CareerGraphLiveInterview(options));
    this.request = dependencies.request || requestBackend;
    this.abort = new AbortController();
    this.stopped = false;
    this.completed = false;
    this.questionNumber = 0;
  }

  emit(name, ...args) {
    if (!this.stopped && !this.completed) this.callbacks[name]?.(...args);
  }

  async start(settings) {
    if (this.started || this.stopped) return;
    this.started = true;
    this.settings = settings;
    this.emit("onState", "creating");
    this.emit("onStatus", "Creating your personalized interview…");
    try {
      this.voice = this.createVoice({
        onState: (state) => this.emit("onState", state),
        onStatus: (status) => this.emit("onStatus", status),
        onError: (error) => this.fail(error),
        onNotice: (notice) => this.emit("onNotice", notice),
        onInputLevel: (level) => this.emit("onInputLevel", level),
        onUserTranscript: (text) => this.emit("onUserTranscript", text),
        onAITranscript: (text) => this.emit("onAITranscript", text),
        onCandidateAnswer: (answer) => this.submit(answer),
      });
      // Unlock audio in the click gesture, even when question generation takes time.
      await this.voice.prepareAudio();
      const data = await this.request("/interview/start", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings), signal: this.abort.signal,
      });
      if (this.stopped) return;
      if (!data.session_id || !data.question?.question) throw new Error("The backend returned no interview question.");
      this.sessionId = data.session_id;
      this.emit("onSession", this.sessionId);
      await this.voice.connect(); // Resolves only after setupComplete.
      if (this.stopped) return;
      await this.voice.startMicrophone();
      if (!this.stopped) this.ask(data.question);
    } catch (error) {
      if (!this.stopped && error.name !== "AbortError") this.fail(error.message);
    }
  }

  ask(question) {
    if (!question?.question) throw new Error("The backend returned no next question.");
    this.questionNumber += 1;
    this.emit("onQuestion", { text: question.question, number: this.questionNumber, topic: question.topic });
    this.voice.speakQuestion(question.question);
  }

  async submit(answer) {
    if (this.stopped || this.completed || this.submitting) return;
    this.submitting = true;
    try {
      const data = await this.request("/interview/answer", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: this.sessionId, answer }), signal: this.abort.signal,
      });
      if (this.stopped) return;
      if (data.status === "completed") {
        this.completed = true;
        await this.voice.stop();
        if (!this.stopped) this.callbacks.onComplete?.(this.sessionId);
      } else if (data.status === "active" && data.next_question?.question) {
        this.ask(data.next_question);
      } else throw new Error("CareerGraph returned no next question or completion status.");
    } finally { this.submitting = false; }
  }

  fail(message) {
    if (this.stopped || this.completed) return;
    this.emit("onError", message || "The interview was interrupted. Start again when you’re ready.");
    this.emit("onState", "error");
    this.emit("onStatus", "Interview interrupted");
    this.stopped = true;
    this.abort.abort();
    void this.voice?.stop();
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.abort.abort();
    await this.voice?.stop();
    if (!this.completed) this.callbacks.onStopped?.();
  }
}
