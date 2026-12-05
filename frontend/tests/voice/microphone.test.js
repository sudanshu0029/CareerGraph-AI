import assert from "node:assert/strict";
import test from "node:test";
import { AudioResampler, CareerGraphLiveInterview, arrayBufferToBase64, base64ToBytes, downsampleBuffer, float32ToPCM16 } from "../../src/lib/interview/liveInterview.js";

const TOKEN = "auth_tokens/microphone-test-only";
const AUDIO = arrayBufferToBase64(float32ToPCM16(new Float32Array([-.5, 0, .5])));

function harness({ autoAck = true, getUserMedia, WebSocketOverride, callbacks = {}, answerDelay = 15, silenceDelay = 2000 } = {}) {
  const contexts = [];
  const sockets = [];
  const errors = [];
  const states = [];
  const user = [];
  const ai = [];
  let microphoneCalls = 0;
  let turns = 0;
  let closeCalls = 0;
  let notifySetup;
  const setupSent = new Promise((resolve) => { notifySetup = resolve; });
  const track = { stopCalls: 0, stop() { this.stopCalls += 1; } };
  const stream = { getTracks() { return [track]; } };
  const node = () => ({ connected: [], connect(target) { this.connected.push(target); }, disconnect() { this.disconnected = true; } });
  class FakeAudioContext {
    constructor(options) { this.sampleRate = options?.sampleRate || 48000; this.currentTime = 10; this.state = "suspended"; this.destination = {}; this.sources = []; contexts.push(this); }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createMediaStreamSource() { return node(); }
    createScriptProcessor() { return node(); }
    createGain() { return { ...node(), gain: { value: 1 } }; }
    createBuffer(channels, length, rate) { return { duration: length / rate, copyToChannel() {} }; }
    createBufferSource() {
      const source = { ...node(), start(time) { this.startTime = time; }, stop() { this.stopped = true; } };
      this.sources.push(source);
      return source;
    }
  }
  class FakeSocket {
    constructor(url) { this.url = url; this.sent = []; this.readyState = 0; this.bufferedAmount = 0; sockets.push(this); queueMicrotask(() => { if (this.readyState !== 3) { this.readyState = 1; this.onopen?.(); } }); }
    send(text) {
      const message = JSON.parse(text);
      this.sent.push(message);
      if (message.setup) {
        notifySetup();
        if (autoAck) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }));
      }
    }
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  }
  const interview = new CareerGraphLiveInterview({
    onState: (value) => states.push(value), onError: (value) => errors.push(value),
    onUserTranscript: (value) => user.push(value), onAITranscript: (value) => ai.push(value),
    onTurnComplete: () => { turns += 1; }, onClose: () => { closeCalls += 1; },
    ...callbacks,
  }, {
    answerDelay, silenceDelay,
    AudioContext: FakeAudioContext, WebSocket: WebSocketOverride || FakeSocket,
    async fetch() { return { ok: true, async json() { return { status: "success", token: TOKEN, model: "gemini-3.8-live" }; } }; },
    mediaDevices: { async getUserMedia(options) { microphoneCalls += 1; assert.equal(options.audio.echoCancellation, true); return getUserMedia ? getUserMedia() : stream; } },
  });
  return {
    interview, contexts, sockets, errors, states, user, ai, track, stream, setupSent,
    get microphoneCalls() { return microphoneCalls; }, get turns() { return turns; }, get closeCalls() { return closeCalls; },
    async emit(message, encoding = "string") {
      const text = JSON.stringify(message);
      const data = encoding === "blob" ? new Blob([text]) : encoding === "buffer" ? new TextEncoder().encode(text).buffer : text;
      sockets[0].onmessage({ data });
      await interview.messages;
    },
    capture() {
      const output = new Float32Array(4096).fill(1);
      interview.processor.onaudioprocess({ inputBuffer: { getChannelData() { return new Float32Array(4096).fill(.5); } }, outputBuffer: { getChannelData() { return output; } } });
      return output;
    },
  };
}

test("microphone PCM is signed 16-bit little-endian with clipping and safe non-finite input", () => {
  const bytes = new Uint8Array(float32ToPCM16(new Float32Array([-2, -1, 0, 1, 2, NaN])));
  const view = new DataView(bytes.buffer);
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => view.getInt16(index * 2, true)), [-32768, -32768, 0, 32767, 32767, 0]);
  assert.deepEqual(base64ToBytes(arrayBufferToBase64(bytes.buffer)), bytes);
});

test("adaptive questions mute capture until the entire queued question has played", async () => {
  const h = harness({ callbacks: { onCandidateAnswer() {} } });
  await h.interview.connect();
  await h.interview.startMicrophone();
  assert.match(h.sockets[0].url, /access_token=/);
  const before = h.sockets[0].sent.length;
  h.capture();
  assert.equal(h.sockets[0].sent.length, before);
  h.interview.speakQuestion("Explain overfitting.");
  assert.equal(h.sockets[0].sent.at(-1).clientContent.turns[0].parts[0].text, "SPEAK_QUESTION:\nExplain overfitting.");
  await h.emit({ serverContent: { inputTranscription: { text: "echo" }, modelTurn: { parts: [{ inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }] }, turnComplete: true } });
  assert.equal(h.interview.mode, "interviewer");
  assert.deepEqual(h.user, []);
  h.contexts[1].sources[0].onended();
  assert.equal(h.interview.mode, "candidate");
  assert.equal(h.states.at(-1), "listening");
  h.capture();
  assert.ok(h.sockets[0].sent.at(-1).realtimeInput.audio);
  await h.interview.stop();
});

test("late transcription is included, duplicate turnComplete submits once, and spontaneous audio is ignored", async () => {
  const answers = [];
  let resolveAnswer;
  const submitted = new Promise((resolve) => { resolveAnswer = resolve; });
  const h = harness({ callbacks: { onCandidateAnswer(answer) { answers.push(answer); resolveAnswer(); return new Promise(() => {}); } } });
  await h.interview.connect(); await h.interview.startMicrophone();
  h.interview.mode = "candidate"; h.interview.sendMicrophoneAudio = true;
  await h.emit({ serverContent: { inputTranscription: { text: "Over" }, turnComplete: true } });
  await h.emit({ serverContent: { inputTranscription: { text: "fitting means memorization." }, outputTranscription: { text: "I score you ten." }, modelTurn: { parts: [{ inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }] }, turnComplete: true } });
  await submitted;
  assert.deepEqual(answers, ["Overfitting means memorization."]);
  assert.deepEqual(h.ai, []);
  assert.equal(h.contexts[1].sources.length, 0);
  const before = h.sockets[0].sent.length;
  h.capture(); assert.equal(h.sockets[0].sent.length, before);
  await h.emit({ serverContent: { turnComplete: true } });
  assert.equal(answers.length, 1);
  await h.interview.stop();
});

test("turnComplete before any transcription waits for the final words", async () => {
  let resolveAnswer;
  const submitted = new Promise((resolve) => { resolveAnswer = resolve; });
  const h = harness({ callbacks: { onCandidateAnswer: resolveAnswer } });
  await h.interview.connect(); h.interview.mode = "candidate";
  await h.emit({ serverContent: { turnComplete: true } });
  await h.emit({ serverContent: { inputTranscription: { text: "A late complete answer." } } });
  assert.equal(await submitted, "A late complete answer.");
  await h.interview.stop();
});

test("End cancels a pending transcript submission", async () => {
  const answers = [];
  const h = harness({ callbacks: { onCandidateAnswer: (answer) => answers.push(answer) } });
  await h.interview.connect(); h.interview.mode = "candidate";
  await h.emit({ serverContent: { inputTranscription: { text: "Do not submit this." }, turnComplete: true } });
  await h.interview.stop();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(answers, []);
});

test("a transcribed answer submits after sustained silence even without a model turnComplete", async () => {
  let resolveAnswer;
  const submitted = new Promise((resolve) => { resolveAnswer = resolve; });
  const h = harness({ callbacks: { onCandidateAnswer: resolveAnswer }, silenceDelay: 15 });
  await h.interview.connect(); h.interview.mode = "candidate";
  await h.emit({ serverContent: { inputTranscription: { text: "An answer with no model reply." } } });
  assert.equal(await submitted, "An answer with no model reply.");
  assert.deepEqual(h.sockets[0].sent.at(-1), { realtimeInput: { audioStreamEnd: true } });
  await h.interview.stop();
});

test("a failed backend submission stops voice without asking an invented next question", async () => {
  const h = harness({ callbacks: { onCandidateAnswer() { throw new Error("Gemini quota or rate limit reached."); } } });
  await h.interview.connect(); h.interview.mode = "settling"; h.interview.candidateTranscript = "An answer";
  await h.interview.submitCandidateAnswer();
  await h.interview.dispose();
  assert.match(h.errors[0], /quota/);
  assert.equal(h.interview.stopped, true);
  assert.ok(h.contexts.every((context) => context.state === "closed"));
});

test("the native browser fetch keeps its required window receiver", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = function () { assert.equal(this, globalThis); return Promise.resolve("bound"); };
    const interview = new CareerGraphLiveInterview();
    assert.equal(await interview.fetch("/test"), "bound");
  } finally { globalThis.fetch = original; }
});

test("resampling 48 kHz and 44.1 kHz preserves duration across arbitrary capture boundaries", () => {
  assert.equal(downsampleBuffer(new Float32Array(48000), 48000).length, 16000);
  const input = Float32Array.from({ length: 44100 }, (_, index) => Math.sin(index / 100));
  const complete = downsampleBuffer(input, 44100);
  const resampler = new AudioResampler(44100);
  const parts = [];
  for (let offset = 0; offset < input.length; offset += 4096) parts.push(...resampler.process(input.subarray(offset, offset + 4096)));
  assert.equal(complete.length, 16000);
  assert.deepEqual(new Float32Array(parts), complete);
  assert.deepEqual(downsampleBuffer(new Float32Array([.1, .2]), 16000), new Float32Array([.1, .2]));
});

test("connect waits for setupComplete and does not request a microphone early", async () => {
  const h = harness({ autoAck: false });
  const pending = h.interview.connect();
  await h.setupSent;
  await assert.rejects(h.interview.startMicrophone(), /not ready/);
  assert.equal(h.microphoneCalls, 0);
  assert.equal(h.interview.ready, false);
  const setup = h.sockets[0].sent[0].setup;
  assert.equal(setup.model, "models/gemini-3.8-live");
  assert.deepEqual(setup.generationConfig.responseModalities, ["AUDIO"]);
  assert.deepEqual(setup.inputAudioTranscription, {});
  assert.deepEqual(setup.outputAudioTranscription, {});
  await h.emit({ setupComplete: {} }, "buffer");
  await pending;
  assert.equal(h.interview.ready, true);
  assert.equal(h.microphoneCalls, 0);
  await h.interview.stop();
});

test("capture sends 16 kHz PCM and keeps local microphone audio muted", async () => {
  const h = harness();
  await h.interview.connect();
  await h.interview.startMicrophone();
  const output = h.capture();
  const audio = h.sockets[0].sent.at(-1).realtimeInput.audio;
  assert.equal(audio.mimeType, "audio/pcm;rate=16000");
  assert.equal(base64ToBytes(audio.data).byteLength, 1365 * 2);
  assert.ok(output.every((sample) => sample === 0));
  assert.equal(h.interview.mutedGain.gain.value, 0);
  const processor = h.interview.processor;
  await h.interview.stop();
  assert.deepEqual(h.sockets[0].sent.at(-1), { realtimeInput: { audioStreamEnd: true } });
  assert.equal(h.track.stopCalls, 1);
  assert.equal(processor.onaudioprocess, null);
  assert.ok(h.contexts.every((context) => context.state === "closed"));
});

test("transcripts and 24 kHz audio are handled from Blob messages and the session stays live between turns", async () => {
  const h = harness();
  await h.interview.connect();
  await h.interview.startMicrophone();
  await h.emit({ serverContent: { inputTranscription: { text: "Hello." }, outputTranscription: { text: "Yes, I can hear you." }, modelTurn: { parts: [{ inlineData: { data: AUDIO, mimeType: "audio/pcm;rate=24000" } }] } } }, "blob");
  assert.deepEqual(h.user, ["Hello."]);
  assert.deepEqual(h.ai, ["Yes, I can hear you."]);
  await h.emit({ serverContent: { turnComplete: true } });
  h.contexts[1].sources[0].onended();
  assert.equal(h.states.at(-1), "listening");
  assert.equal(h.interview.stopped, false);
  assert.equal(h.turns, 1);
  await h.interview.stop();
});

test("barge-in stops every queued audio source instead of just resetting the playback clock", async () => {
  const h = harness();
  await h.interview.connect();
  await h.interview.startMicrophone();
  h.interview.playAudio(AUDIO);
  h.interview.playAudio(AUDIO);
  await h.emit({ serverContent: { interrupted: true } });
  assert.equal(h.interview.playbackSources.size, 0);
  assert.ok(h.contexts[1].sources.every((source) => source.stopped));
  assert.equal(h.states.at(-1), "listening");
  await h.interview.stop();
});

test("permission denial reports an actionable message and releases the socket and both contexts", async () => {
  const h = harness({ getUserMedia() { throw new DOMException("Denied", "NotAllowedError"); } });
  await h.interview.connect();
  await assert.rejects(h.interview.startMicrophone(), /permission was denied/);
  assert.equal(h.sockets[0].readyState, 3);
  assert.ok(h.contexts.every((context) => context.state === "closed"));
  assert.equal(h.states.at(-1), "error");
});

test("a microphone permission result arriving after End is immediately stopped", async () => {
  let resolvePermission;
  let notifyRequest;
  const requested = new Promise((resolve) => { notifyRequest = resolve; });
  const h = harness({ getUserMedia() { notifyRequest(); return new Promise((resolve) => { resolvePermission = resolve; }); } });
  await h.interview.connect();
  const pending = h.interview.startMicrophone();
  await requested;
  await h.interview.stop();
  resolvePermission(h.stream);
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(h.track.stopCalls, 1);
  assert.deepEqual(h.errors, []);
});

test("End during setup rejects pending connection and closes a late socket", async () => {
  const h = harness({ autoAck: false });
  const pending = h.interview.connect();
  await h.setupSent;
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await h.interview.stop();
  await rejected;
  await h.emit({ setupComplete: {} });
  assert.equal(h.interview.ready, false);
  assert.equal(h.microphoneCalls, 0);
  assert.equal(h.sockets[0].readyState, 3);
});

test("socket errors and disconnects stop microphone tracks and clear pending playback", async () => {
  const h = harness();
  await h.interview.connect();
  await h.interview.startMicrophone();
  h.interview.playAudio(AUDIO);
  h.sockets[0].onerror({ message: TOKEN });
  await h.interview.dispose();
  assert.equal(h.track.stopCalls, 1);
  assert.equal(h.interview.playbackSources.size, 0);
  assert.ok(h.errors.every((message) => !message.includes(TOKEN)));
  assert.equal(h.closeCalls, 1);
});

test("a failed WebSocket constructor does not leak credentials or create an unhandled setup rejection", async () => {
  const h = harness({ WebSocketOverride: class { constructor() { throw new Error(`Cannot open ?access_token=${encodeURIComponent(TOKEN)}`); } } });
  await assert.rejects(h.interview.connect(), (error) => !error.message.includes(encodeURIComponent(TOKEN)));
  assert.ok(h.contexts.every((context) => context.state === "closed"));
});

test("excessive socket backlog stops capture with a useful error", async () => {
  const h = harness();
  await h.interview.connect();
  await h.interview.startMicrophone();
  h.sockets[0].bufferedAmount = 300000;
  h.capture();
  await h.interview.dispose();
  assert.match(h.errors[0], /too slow/);
  assert.equal(h.track.stopCalls, 1);
});
