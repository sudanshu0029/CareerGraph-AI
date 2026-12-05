import assert from "node:assert/strict";
import test from "node:test";
import { MockInterviewController, requestBackend } from "../../src/lib/interview/mockInterview.js";

function harness({ pendingStart = false } = {}) {
  const requests = [], spoken = [], questions = [], errors = [], states = [];
  let options, ended = 0, complete = 0, resolveStart;
  const voice = {
    prepareAudio() { this.prepared = true; return Promise.resolve(); },
    async connect() { this.connected = true; }, async startMicrophone() { this.mic = true; },
    speakQuestion(text) { assert.ok(this.connected && this.mic); spoken.push(text); },
    async stop() { ended += 1; },
  };
  const controller = new MockInterviewController({
    onQuestion: (value) => questions.push(value), onError: (value) => errors.push(value),
    onState: (value) => states.push(value), onComplete: () => { complete += 1; },
  }, {
    createVoice(callbacks) { options = callbacks; return voice; },
    async request(path, config) {
      requests.push({ path, body: JSON.parse(config.body), signal: config.signal });
      if (path.endsWith("start")) {
        if (pendingStart) return new Promise((resolve) => { resolveStart = resolve; });
        return { session_id: "v8-session", question: { question: "Question 1?" } };
      }
      const number = requests.length;
      return { status: number === 6 ? "completed" : "active", next_question: { question: `Question ${number}?` }, evaluation: { overall_score: 9.9, feedback: "Private evaluation" } };
    },
  });
  return { controller, requests, spoken, questions, voice, errors, states, get options() { return options; }, get ended() { return ended; }, get complete() { return complete; }, finishStart() { resolveStart({ session_id: "late", question: { question: "Late?" } }); } };
}
const settings = { target_role: "AI Engineer", interview_type: "technical", question_count: 5 };

test("five backend questions complete using only V8 next questions and one session ID", async () => {
  const h = harness();
  const start = h.controller.start(settings);
  assert.equal(h.voice.prepared, true); // Audio unlocked before the first await.
  await start;
  for (let index = 1; index <= 5; index += 1) await h.options.onCandidateAnswer(`Answer ${index}`);
  assert.deepEqual(h.requests[0].body, settings);
  assert.equal(h.requests.length, 6);
  assert.ok(h.requests.slice(1).every((request) => request.body.session_id === "v8-session"));
  assert.deepEqual(h.spoken, ["Question 1?", "Question 2?", "Question 3?", "Question 4?", "Question 5?"]);
  assert.deepEqual(h.questions.map((question) => question.number), [1, 2, 3, 4, 5]);
  assert.ok(h.questions.every((question) => !("evaluation" in question)));
  assert.equal(h.ended, 1); assert.equal(h.complete, 1);
});

test("HR selection reaches V8 without changing the voice protocol", async () => {
  const h = harness(); await h.controller.start({ ...settings, interview_type: "hr" });
  assert.equal(h.requests[0].body.interview_type, "hr");
  assert.equal(h.spoken.length, 1); await h.controller.stop();
});

test("End while V8 is creating a question prevents late connection and playback", async () => {
  const h = harness({ pendingStart: true });
  const pending = h.controller.start(settings);
  await new Promise((resolve) => setImmediate(resolve));
  await h.controller.stop(); h.finishStart(); await pending;
  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.voice.connected, undefined);
  assert.deepEqual(h.spoken, []); assert.equal(h.ended, 1);
});

test("an in-flight answer cannot be submitted twice or advance after End", async () => {
  const h = harness(); await h.controller.start(settings);
  let resolveRequest;
  h.controller.request = () => new Promise((resolve) => { resolveRequest = resolve; });
  const pending = h.options.onCandidateAnswer("One answer");
  await h.options.onCandidateAnswer("Duplicate");
  await h.controller.stop(); resolveRequest({ status: "active", next_question: { question: "Never speak this" } });
  await pending;
  assert.equal(h.spoken.length, 1);
});

test("API errors preserve backend quota guidance; validation and network errors stay readable", async () => {
  await assert.rejects(requestBackend("/interview/answer", { fetchImpl: async () => ({ ok: false, json: async () => ({ detail: "Gemini quota or rate limit reached." }) }) }), /quota/);
  await assert.rejects(requestBackend("/interview/start", { fetchImpl: async () => ({ ok: false, json: async () => ({ detail: [{ msg: "Invalid input" }] }) }) }), /settings/);
  await assert.rejects(requestBackend("/interview/start", { fetchImpl: async () => { throw new TypeError("secret network internals"); } }), /backend is running/);
});
