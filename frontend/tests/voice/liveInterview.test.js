import assert from "node:assert/strict";
import test from "node:test";
import { base64ToBytes, connectLiveInterview, pcm16ToFloat32 } from "../../src/lib/interview/liveInterview.js";

const TOKEN = "auth_tokens/unit-test-only";
const AUDIO = Buffer.from([0, 128, 0, 0, 255, 127]).toString("base64");

function harness(overrides = {}) {
  const contexts = [];
  const order = [];
  const statuses = [];
  const states = [];
  const errors = [];
  const audioEvents = [];
  let connectOptions;
  let clientOptions;
  let fetches = 0;
  let closes = 0;
  const sent = [];
  class FakeAudioContext {
    constructor(options) { this.options = options; this.currentTime = 10; this.state = "suspended"; this.sources = []; this.destination = {}; contexts.push(this); }
    async resume() { order.push("resume"); this.state = "running"; }
    async close() { this.state = "closed"; }
    createBuffer(channels, length, rate) { return { duration: length / rate, copyToChannel(samples) { this.samples = samples; } }; }
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(time) { this.startTime = time; } };
      this.sources.push(source);
      return source;
    }
  }
  const session = { sendRealtimeInput(input) { sent.push(input); }, close() { closes += 1; connectOptions.callbacks.onclose({}); } };
  const dependencies = {
    AudioContext: FakeAudioContext,
    async fetch() {
      fetches += 1;
      order.push("fetch");
      return { ok: true, async json() { return { status: "success", token: TOKEN, model: "gemini-3.8-live" }; } };
    },
    createClient(options) {
      clientOptions = options;
      return { live: { async connect(options) { connectOptions = options; options.callbacks.onopen(); return session; } } };
    },
    ...overrides,
  };
  const options = { onStatus: (value) => statuses.push(value), onState: (value) => states.push(value), onError: (value) => errors.push(value), onAudio: (value) => audioEvents.push(value) };
  return {
    dependencies, options, contexts, order, statuses, states, errors, audioEvents, sent, session,
    get connectOptions() { return connectOptions; }, get clientOptions() { return clientOptions; },
    get fetches() { return fetches; }, get closes() { return closes; },
    emit(content) { connectOptions.callbacks.onmessage({ serverContent: content }); },
  };
}

test("PCM conversion decodes signed little-endian samples and respects byte offsets", () => {
  const bytes = new Uint8Array([99, 99, 0, 128, 0, 0, 255, 127, 99, 99]);
  assert.deepEqual([...pcm16ToFloat32(bytes.subarray(2, 8))], [-1, 0, 32767 / 32768]);
  assert.deepEqual([...base64ToBytes(AUDIO)], [0, 128, 0, 0, 255, 127]);
  assert.throws(() => pcm16ToFloat32(new Uint8Array([1])), /incomplete/);
});

test("audio is unlocked before requesting a fresh token and Live matches its constraints", async () => {
  const h = harness();
  const result = await connectLiveInterview(h.options, h.dependencies);
  assert.deepEqual(h.order.slice(0, 2), ["resume", "fetch"]);
  assert.equal(h.clientOptions.apiKey, TOKEN);
  assert.equal(h.clientOptions.httpOptions.apiVersion, "v1beta");
  assert.equal(h.connectOptions.model, "gemini-3.8-live");
  assert.deepEqual(h.connectOptions.config.responseModalities, ["AUDIO"]);
  assert.deepEqual(h.connectOptions.config.sessionResumption, {});
  assert.match(h.sent[0].text, /connected successfully/);
  result.disconnect();
  assert.equal(h.contexts[0].state, "closed");
});

test("consecutive PCM chunks are scheduled without overlap and completion releases resources", async () => {
  const h = harness();
  await connectLiveInterview(h.options, h.dependencies);
  h.emit({ modelTurn: { parts: [{ inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }, { inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }] } });
  const sources = h.contexts[0].sources;
  assert.equal(sources.length, 2);
  assert.ok(sources[1].startTime >= sources[0].startTime + sources[0].buffer.duration);
  assert.equal(h.audioEvents.at(-1).chunks, 2);
  h.emit({ turnComplete: true });
  assert.notEqual(h.states.at(-1), "complete");
  sources[0].onended();
  sources[1].onended();
  await Promise.resolve();
  assert.equal(h.states.at(-1), "complete");
  assert.equal(h.contexts[0].state, "closed");
  assert.equal(h.closes, 1);
});

test("Stop cancels queued speech and repeat starts fetch a new token", async () => {
  const h = harness();
  const first = await connectLiveInterview(h.options, h.dependencies);
  h.emit({ modelTurn: { parts: [{ inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }] } });
  first.disconnect();
  assert.equal(h.contexts[0].sources[0].stopped, true);
  const second = await connectLiveInterview(h.options, h.dependencies);
  assert.equal(h.fetches, 2);
  assert.equal(h.contexts.length, 2);
  second.disconnect();
});

test("backend failures explain the error and close the audio context", async () => {
  const h = harness({ async fetch() { return { ok: false, async json() { return { detail: "Gemini Live quota reached." }; } }; } });
  await assert.rejects(connectLiveInterview(h.options, h.dependencies), /quota reached/);
  assert.equal(h.contexts[0].state, "closed");
  assert.equal(h.states.at(-1), "error");
});

test("SDK failures redact credentials from callbacks and thrown errors", async () => {
  const h = harness({ createClient() { return { live: { async connect() { throw new Error(`Connection failed: ${TOKEN} ?access_token=${encodeURIComponent(TOKEN)}`); } } }; } });
  await assert.rejects(connectLiveInterview(h.options, h.dependencies), (error) => !error.message.includes(TOKEN) && !error.message.includes(encodeURIComponent(TOKEN)));
  assert.ok(h.errors.every((error) => !error.includes(TOKEN)));
  assert.equal(h.contexts[0].state, "closed");
});

test("aborting a pending token request cleans up without reporting an error", async () => {
  let ready;
  const requested = new Promise((resolve) => { ready = resolve; });
  const h = harness({ fetch(url, { signal }) { ready(); return new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true })); } });
  const controller = new AbortController();
  const pending = connectLiveInterview({ ...h.options, signal: controller.signal }, h.dependencies);
  await requested;
  const rejected = assert.rejects(pending, { name: "AbortError" });
  controller.abort();
  await rejected;
  assert.equal(h.contexts[0].state, "closed");
  assert.deepEqual(h.errors, []);
});

test("a WebSocket that connects after cancellation is closed", async () => {
  let resolveConnection;
  let started;
  let closed = 0;
  const connecting = new Promise((resolve) => { started = resolve; });
  const h = harness({ createClient() { return { live: { connect() { started(); return new Promise((resolve) => { resolveConnection = resolve; }); } } }; } });
  const controller = new AbortController();
  const pending = connectLiveInterview({ ...h.options, signal: controller.signal }, h.dependencies);
  await connecting;
  const rejected = assert.rejects(pending, { name: "AbortError" });
  controller.abort();
  await rejected;
  resolveConnection({ close() { closed += 1; } });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(closed, 1);
});

test("a remote close before speech completes displays an error", async () => {
  const h = harness();
  await connectLiveInterview(h.options, h.dependencies);
  h.connectOptions.callbacks.onclose({});
  assert.equal(h.states.at(-1), "error");
  assert.equal(h.contexts[0].state, "closed");
});
