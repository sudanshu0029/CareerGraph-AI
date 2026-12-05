const BACKEND_URL = (import.meta.env?.VITE_API_BASE_URL?.trim() || "http://127.0.0.1:8000").replace(/\/+$/, "");
export const TEST_GREETING = "Hello. CareerGraph AI voice interview is connected successfully.";
const LIVE_WS_URL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

export function float32ToPCM16(samples) {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  samples.forEach((sample, index) => {
    const value = Number.isFinite(sample) ? Math.max(-1, Math.min(1, sample)) : 0;
    view.setInt16(index * 2, value < 0 ? value * 32768 : value * 32767, true);
  });
  return buffer;
}

// Preserve fractional sample positions across capture callbacks (including 44.1 kHz).
export class AudioResampler {
  constructor(inputRate, outputRate = 16000) {
    if (!Number.isFinite(inputRate) || inputRate <= 0 || !Number.isFinite(outputRate) || outputRate <= 0) throw new Error("Unsupported microphone sample rate.");
    this.ratio = inputRate / outputRate;
    this.weight = 0;
    this.total = 0;
  }
  process(input) {
    const output = [];
    for (const sample of input) {
      let remaining = 1;
      while (remaining > 1e-9) {
        const weight = Math.min(remaining, this.ratio - this.weight);
        this.total += (Number.isFinite(sample) ? sample : 0) * weight;
        this.weight += weight;
        remaining -= weight;
        if (this.weight >= this.ratio - 1e-9) {
          output.push(this.total / this.ratio);
          this.weight = 0;
          this.total = 0;
        }
      }
    }
    return new Float32Array(output);
  }
}

export function downsampleBuffer(input, inputRate, outputRate = 16000) {
  return new AudioResampler(inputRate, outputRate).process(input);
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function pcm16ToFloat32(bytes) {
  if (!bytes.byteLength || bytes.byteLength % 2 !== 0) {
    throw new Error("Received an incomplete audio sample. Please try again.");
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = data.getInt16(index * 2, true) / 32768;
  }
  return samples;
}

function waitFor(promise, signal, milliseconds, timeoutMessage) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
      callback(value);
    };
    const aborted = () => finish(reject, new DOMException("Stopped", "AbortError"));
    timer = setTimeout(() => finish(reject, new Error(timeoutMessage)), milliseconds);
    signal.addEventListener("abort", aborted, { once: true });
    Promise.resolve(promise).then((value) => finish(resolve, value), (error) => finish(reject, error));
    if (signal.aborted) aborted();
  });
}

// Dependencies can be supplied by tests; production always uses the browser SDK.
export async function connectLiveInterview({ onStatus, onMessage, onError, onState, onAudio, onClose, signal } = {}, dependencies = {}) {
  const fetchImpl = dependencies.fetch || globalThis.fetch;
  const AudioContextClass = dependencies.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext;
  const createClient = dependencies.createClient || (async (options) => {
    const { GoogleGenAI } = await import("@google/genai");
    return new GoogleGenAI(options);
  });
  const controller = new AbortController();
  const sources = new Set();
  let audioContext;
  let session;
  let token;
  let nextAudioTime = 0;
  let stopped = false;
  let completed = false;
  let turnComplete = false;
  let chunks = 0;
  let audioTimeout;

  const status = (state, message) => {
    onState?.(state);
    onStatus?.(message);
  };
  const safeMessage = (message) => {
    let text = String(message || "The voice connection failed. Please try again.");
    if (token) text = text.split(token).join("[temporary token]").split(encodeURIComponent(token)).join("[temporary token]");
    return text.replace(/auth_tokens\/[^\s"'<>]+/g, "[temporary token]")
      .replace(/([?&](?:key|access_token|api_key)=)[^&\s]+/gi, "$1[redacted]");
  };
  const clearAudio = () => {
    for (const source of sources) {
      source.onended = null;
      try { source.stop(); } catch { /* A source may already have ended. */ }
      source.disconnect();
    }
    sources.clear();
    nextAudioTime = audioContext?.currentTime || 0;
  };
  const dispose = async () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(audioTimeout);
    controller.abort();
    signal?.removeEventListener("abort", abort);
    clearAudio();
    try { session?.close(); } catch { /* The socket may already be closed. */ }
    if (audioContext && audioContext.state !== "closed") {
      try { await audioContext.close(); } catch { /* Browser teardown can race closure. */ }
    }
    onClose?.();
  };
  const abort = () => {
    if (!stopped) status("idle", "Voice test stopped");
    void dispose();
  };
  const fail = (message) => {
    if (stopped) return;
    status("error", "Voice test interrupted");
    onError?.(safeMessage(message));
    void dispose();
  };
  const finish = () => {
    if (!stopped && turnComplete && chunks > 0 && sources.size === 0) {
      completed = true;
      status("complete", "Voice test complete");
      void dispose();
    }
  };
  const playAudioChunk = (data, mimeType) => {
    const rateMatch = /(?:^|;)\s*rate=(\d+)/i.exec(mimeType);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    if (sampleRate < 8000 || sampleRate > 96000) throw new Error("The received audio format is unsupported.");
    const samples = pcm16ToFloat32(base64ToBytes(data));
    const buffer = audioContext.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    sources.add(source);
    source.onended = () => {
      source.disconnect();
      sources.delete(source);
      finish();
    };
    const startTime = Math.max(nextAudioTime, audioContext.currentTime + 0.025);
    source.start(startTime);
    nextAudioTime = startTime + buffer.duration;
    chunks += 1;
    clearTimeout(audioTimeout);
    status("playing", "Playing the AI greeting…");
    onAudio?.({ chunks, sampleRate });
  };

  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
    if (!AudioContextClass) throw new Error("This browser does not support audio playback. Try a current version of Chrome or Edge.");
    // Resume inside the original click gesture, before any network request.
    audioContext = new AudioContextClass({ sampleRate: 24000 });
    await waitFor(audioContext.resume(), controller.signal, 10000, "Allow audio playback in your browser, then try again.");
    if (stopped) throw new DOMException("Stopped", "AbortError");
    status("token", "Getting a secure interview token…");
    const response = await waitFor(fetchImpl(`${BACKEND_URL}/interview/live-token`, {
      method: "POST", cache: "no-store", signal: controller.signal,
    }), controller.signal, 20000, "The backend did not respond. Check that CareerGraph is running on port 8000.");
    const tokenData = await response.json();
    if (!response.ok) throw new Error(tokenData.detail || "Could not create a Live API token.");
    if (tokenData.status !== "success" || typeof tokenData.token !== "string" || !tokenData.token.startsWith("auth_tokens/") || !tokenData.model) {
      throw new Error("The backend did not return a usable voice token. Please try again.");
    }
    token = tokenData.token;
    if (stopped) throw new DOMException("Stopped", "AbortError");
    const ai = await createClient({ apiKey: token, httpOptions: { apiVersion: "v1beta" } });
    if (stopped) throw new DOMException("Stopped", "AbortError");
    status("connecting", "Connecting to the AI interviewer…");
    const connecting = ai.live.connect({
      model: tokenData.model,
      config: { responseModalities: ["AUDIO"], sessionResumption: {} },
      callbacks: {
        onopen: () => { if (!stopped) onStatus?.("Opening the secure voice connection…"); },
        onmessage: (message) => {
          if (stopped) return;
          try {
            onMessage?.(message);
            const content = message?.serverContent;
            if (content?.interrupted) clearAudio();
            for (const part of content?.modelTurn?.parts || []) {
              const audio = part.inlineData;
              if (audio?.data && audio.mimeType?.startsWith("audio/pcm")) playAudioChunk(audio.data, audio.mimeType);
            }
            if (content?.turnComplete) {
              turnComplete = true;
              if (!chunks) fail("The AI finished without audio. Start a new voice test.");
              else finish();
            }
          } catch (error) { fail(error.message); }
        },
        onerror: () => fail("The Gemini Live connection failed. Check your connection and Live API quota, then try again."),
        onclose: () => {
          // Let already-received speech finish even if the remote socket closes.
          if (!stopped && !completed && !turnComplete) fail("The voice connection closed before the greeting finished. Start a new test.");
        },
      },
    });
    // A late connection after Stop must be closed rather than leaked.
    Promise.resolve(connecting).then((connected) => { if (stopped) connected.close(); }, () => {});
    session = await waitFor(connecting, controller.signal, 30000, "Gemini Live did not connect in time. Please try again.");
    if (stopped) {
      session.close();
      throw new DOMException("Stopped", "AbortError");
    }
    status("connected", "Connected — waiting for the AI greeting…");
    audioTimeout = setTimeout(() => fail("Connected, but no audio arrived. Check your Live API quota and try again."), 30000);
    session.sendRealtimeInput({
      text: `You are CareerGraph AI's professional mock interviewer. This is only a connection test. Say exactly: "${TEST_GREETING}" Do not ask an interview question yet.`,
    });
    return { session, audioContext, disconnect: abort };
  } catch (error) {
    if (error.name !== "AbortError" && !stopped) fail(error.message);
    await dispose();
    // Never propagate a raw SDK exception containing a WebSocket credential.
    const safeError = new Error(safeMessage(error.message));
    safeError.name = error.name === "AbortError" ? "AbortError" : "Error";
    throw safeError;
  }
}

export class CareerGraphLiveInterview {
  constructor(callbacks = {}, dependencies = {}) {
    this.callbacks = callbacks;
    this.fetch = dependencies.fetch || globalThis.fetch.bind(globalThis);
    this.WebSocket = dependencies.WebSocket || globalThis.WebSocket;
    this.AudioContext = dependencies.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext;
    this.mediaDevices = dependencies.mediaDevices || globalThis.navigator?.mediaDevices;
    this.controller = new AbortController();
    this.websocket = null;
    this.microphoneStream = null;
    this.inputAudioContext = null;
    this.outputAudioContext = null;
    this.source = null;
    this.processor = null;
    this.mutedGain = null;
    this.playbackSources = new Set();
    this.nextAudioTime = 0;
    this.ready = false;
    this.stopped = false;
    this.microphoneActive = false;
    this.turnComplete = false;
    this.chunks = 0;
    this.messages = Promise.resolve();
    this.adaptive = typeof callbacks.onCandidateAnswer === "function";
    this.mode = "idle";
    this.candidateTranscript = "";
    this.answerSubmitting = false;
    this.sendMicrophoneAudio = !this.adaptive;
    this.answerDelay = dependencies.answerDelay ?? 350;
    this.silenceDelay = dependencies.silenceDelay ?? 2000;
  }

  setStatus(state, message) {
    this.callbacks.onState?.(state);
    this.callbacks.onStatus?.(message);
  }

  safeMessage(message) {
    let text = String(message || "The voice connection failed. Please try again.");
    if (this.token) text = text.split(this.token).join("[temporary token]").split(encodeURIComponent(this.token)).join("[temporary token]");
    return text.replace(/auth_tokens(?:\/|%2F)[^\s"'<>]+/gi, "[temporary token]")
      .replace(/([?&](?:key|access_token|api_key)=)[^&\s]+/gi, "$1[redacted]");
  }

  fail(message) {
    if (this.stopped) return;
    this.setStatus("error", "Voice connection interrupted");
    this.callbacks.onError?.(this.safeMessage(message));
    void this.dispose();
  }

  prepareAudio() {
    if (this.audioPreparation) return this.audioPreparation;
    if (this.stopped) throw new DOMException("Stopped", "AbortError");
    if (!this.AudioContext || !this.WebSocket) throw new Error("This browser does not support live audio. Try Chrome or Edge.");
    // Called directly from Start, before waiting for V8 to generate a question.
    this.inputAudioContext = new this.AudioContext();
    this.outputAudioContext = new this.AudioContext({ sampleRate: 24000 });
    this.audioPreparation = waitFor(Promise.all([this.inputAudioContext.resume(), this.outputAudioContext.resume()]), this.controller.signal, 10000, "Allow browser audio playback and try again.");
    this.audioPreparation.catch(() => {});
    return this.audioPreparation;
  }

  async connect() {
    if (this.stopped || this.connectionStarted) throw new Error("Start a new voice session to reconnect.");
    this.connectionStarted = true;
    try {
      await this.prepareAudio();
      if (this.stopped) throw new DOMException("Stopped", "AbortError");
      this.setStatus("token", "Getting a secure token…");
      const response = await waitFor(this.fetch(`${BACKEND_URL}/interview/live-token${this.adaptive ? "?mode=interview" : ""}`, {
        method: "POST", cache: "no-store", signal: this.controller.signal,
      }), this.controller.signal, 20000, "The backend did not respond. Check that CareerGraph is running on port 8000.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not get a Live API token.");
      if (data.status !== "success" || typeof data.token !== "string" || !data.token.startsWith("auth_tokens/") || typeof data.model !== "string") throw new Error("The backend returned no usable Live API token.");
      if (this.stopped) throw new DOMException("Stopped", "AbortError");
      this.token = data.token;
      this.setStatus("connecting", "Connecting to Gemini Live…");
      const setup = new Promise((resolve, reject) => { this.resolveSetup = resolve; this.rejectSetup = reject; });
      setup.catch(() => {}); // A constructor failure can happen before the setup waiter is attached.
      this.websocket = new this.WebSocket(`${LIVE_WS_URL}?access_token=${encodeURIComponent(data.token)}`);
      this.websocket.binaryType = "arraybuffer";
      this.websocket.onopen = () => {
        if (this.stopped) { this.websocket.close(); return; }
        try {
          // Instructions and transcription settings are locked into the backend token.
          this.websocket.send(JSON.stringify({ setup: {
            model: data.model.startsWith("models/") ? data.model : `models/${data.model}`,
            generationConfig: { responseModalities: ["AUDIO"] },
            sessionResumption: {}, inputAudioTranscription: {}, outputAudioTranscription: {},
          } }));
        } catch { this.fail("Could not configure the live voice connection. Please try again."); }
      };
      this.websocket.onmessage = (event) => {
        this.messages = this.messages.then(() => this.handleMessage(event.data)).catch(() => this.fail("Received an unreadable voice response. Please try again."));
      };
      this.websocket.onerror = () => this.fail("The Live API connection failed. Check your connection and Gemini Live quota.");
      this.websocket.onclose = () => {
        if (!this.stopped) this.fail("The voice connection closed. Start a new session to continue.");
      };
      await waitFor(setup, this.controller.signal, 30000, "Gemini did not finish setting up the live connection. Please try again.");
      return this;
    } catch (error) {
      const message = this.safeMessage(error.message);
      if (error.name !== "AbortError" && !this.stopped) this.fail(message);
      await this.dispose();
      const safeError = new Error(message);
      safeError.name = error.name === "AbortError" ? "AbortError" : "Error";
      throw safeError;
    }
  }

  async handleMessage(data) {
    if (this.stopped) return;
    const text = typeof data === "string" ? data : data instanceof ArrayBuffer ? new TextDecoder().decode(data) : await data.text();
    if (this.stopped) return;
    const response = JSON.parse(text);
    if (response.error) { this.fail("Gemini could not process the voice session. Check Live API access and quota."); return; }
    if (response.setupComplete) {
      this.ready = true;
      this.setStatus("connected", "Connected to the AI interviewer");
      this.resolveSetup?.();
    }
    if (response.goAway) this.callbacks.onNotice?.("This voice session will end soon. Start a new session if it disconnects.");
    const content = response.serverContent;
    if (!content) return;
    if (this.adaptive) { this.handleInterviewContent(content); return; }
    if (content.inputTranscription?.text) this.callbacks.onUserTranscript?.(content.inputTranscription.text);
    if (content.outputTranscription?.text) this.callbacks.onAITranscript?.(content.outputTranscription.text);
    if (content.interrupted) {
      this.clearPlayback();
      this.turnComplete = true;
      if (this.microphoneActive) this.setStatus("listening", "Listening…");
    } else {
      for (const part of content.modelTurn?.parts || []) {
        const audio = part.inlineData;
        if (audio?.data && audio.mimeType?.startsWith("audio/pcm")) this.playAudio(audio.data, audio.mimeType);
      }
    }
    if (content.turnComplete) {
      this.turnComplete = true;
      this.callbacks.onTurnComplete?.();
      if (!this.playbackSources.size && this.microphoneActive) this.setStatus("listening", "Listening…");
    }
  }

  speakQuestion(question) {
    if (this.stopped || !this.ready || this.websocket?.readyState !== 1) throw new Error("Voice connection not ready.");
    if (typeof question !== "string" || !question.trim()) throw new Error("The backend returned an empty question.");
    clearTimeout(this.answerTimer);
    clearTimeout(this.silenceTimer);
    clearTimeout(this.questionTimer);
    this.clearPlayback();
    this.mode = "interviewer";
    this.sendMicrophoneAudio = false;
    this.candidateTranscript = "";
    this.turnComplete = false;
    this.questionChunks = 0;
    this.callbacks.onInputLevel?.(0);
    this.setStatus("speaking", "AI interviewer speaking…");
    this.websocket.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: `SPEAK_QUESTION:\n${question.trim()}` }] }], turnComplete: true } }));
    this.questionTimer = setTimeout(() => this.fail("The question audio did not finish. End this session and try again."), 90000);
  }

  handleInterviewContent(content) {
    const input = content.inputTranscription?.text;
    if (input && ["candidate", "settling"].includes(this.mode)) {
      // Fragments can split words; preserve their original whitespace exactly.
      this.candidateTranscript += input;
      this.callbacks.onUserTranscript?.(input);
      if (this.mode === "settling") this.scheduleAnswer();
      else this.scheduleSilenceCheck();
    }
    if (this.mode === "interviewer") {
      if (content.outputTranscription?.text) this.callbacks.onAITranscript?.(content.outputTranscription.text);
      if (content.interrupted) {
        this.fail("Question playback was interrupted. Start a new interview to continue.");
        return;
      }
      for (const part of content.modelTurn?.parts || []) {
        const audio = part.inlineData;
        if (audio?.data && audio.mimeType?.startsWith("audio/pcm")) {
          this.questionChunks += 1;
          this.playAudio(audio.data, audio.mimeType);
        }
      }
      if (content.turnComplete) {
        this.turnComplete = true;
        this.finishQuestionPlayback();
      }
      return;
    }
    // Spontaneous Live answers and evaluations are neither played nor displayed.
    if (content.turnComplete && this.mode === "candidate" && !this.answerSubmitting) {
      this.finishCandidateTurn();
    }
  }

  scheduleSilenceCheck() {
    clearTimeout(this.silenceTimer);
    if (this.stopped || this.mode !== "candidate") return;
    // A silent Live response may never produce a model turnComplete. Finish the
    // audio stream after sustained silence, then collect final transcript pieces.
    this.silenceTimer = setTimeout(() => {
      if (this.mode === "candidate" && this.candidateTranscript.trim()) this.finishCandidateTurn();
    }, this.silenceDelay);
  }

  finishCandidateTurn() {
    if (this.stopped || this.mode !== "candidate" || this.answerSubmitting) return;
    clearTimeout(this.silenceTimer);
    this.mode = "settling";
    this.sendMicrophoneAudio = false;
    if (this.websocket?.readyState === 1) this.websocket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    this.callbacks.onInputLevel?.(0);
    this.setStatus("submitting", "Finishing your transcript…");
    this.scheduleAnswer();
  }

  finishQuestionPlayback() {
    if (this.stopped || this.mode !== "interviewer" || !this.turnComplete || this.playbackSources.size) return;
    clearTimeout(this.questionTimer);
    if (!this.questionChunks) { this.fail("No question audio arrived. Start a new interview to try again."); return; }
    this.mode = "candidate";
    this.candidateTranscript = "";
    this.resampler = new AudioResampler(this.inputAudioContext.sampleRate, 16000);
    this.sendMicrophoneAudio = true;
    this.setStatus("listening", "Listening to your answer…");
  }

  scheduleAnswer() {
    clearTimeout(this.answerTimer);
    this.answerTimer = setTimeout(() => void this.submitCandidateAnswer(), this.answerDelay);
  }

  async submitCandidateAnswer() {
    if (this.stopped || this.mode !== "settling" || this.answerSubmitting) return;
    // Read AFTER the quiet window, including any final transcription fragments.
    const answer = this.candidateTranscript.trim();
    if (!answer) {
      this.mode = "candidate";
      this.sendMicrophoneAudio = true;
      this.setStatus("listening", "I didn’t hear an answer. Please try again.");
      return;
    }
    if (answer.length > 12000) { this.fail("Your answer is too long. Keep each answer under 12,000 characters."); return; }
    this.mode = "submitting";
    this.answerSubmitting = true;
    this.setStatus("submitting", "Analyzing your answer…");
    try {
      await this.callbacks.onCandidateAnswer(answer);
    } catch (error) {
      if (!this.stopped) this.fail(error.message || "Could not submit your answer. Start a new interview to continue.");
    } finally { this.answerSubmitting = false; }
  }

  async startMicrophone() {
    if (this.stopped || !this.ready || this.websocket?.readyState !== 1) throw new Error("Live connection is not ready.");
    if (this.microphoneActive || this.requestingMicrophone) return;
    this.requestingMicrophone = true;
    try {
      if (!this.mediaDevices?.getUserMedia) throw new Error("Microphone access needs localhost or HTTPS and a browser that supports recording.");
      this.setStatus("permission", "Allow microphone access to continue…");
      const stream = await this.mediaDevices.getUserMedia({ audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      } });
      if (this.stopped) {
        stream.getTracks().forEach((track) => track.stop());
        throw new DOMException("Stopped", "AbortError");
      }
      this.microphoneStream = stream;
      this.resampler = new AudioResampler(this.inputAudioContext.sampleRate, 16000);
      this.source = this.inputAudioContext.createMediaStreamSource(stream);
      this.processor = this.inputAudioContext.createScriptProcessor(4096, 1, 1);
      this.mutedGain = this.inputAudioContext.createGain();
      this.mutedGain.gain.value = 0;
      this.processor.onaudioprocess = (event) => {
        // Keep the capture graph running without feeding local microphone audio to speakers.
        event.outputBuffer?.getChannelData(0).fill(0);
        if (this.stopped || !this.microphoneActive || this.websocket?.readyState !== 1 || !this.sendMicrophoneAudio) return;
        if (this.websocket.bufferedAmount > 256 * 1024) { this.fail("The network is too slow to stream microphone audio. Please reconnect."); return; }
        try {
          const input = event.inputBuffer.getChannelData(0);
          const samples = this.resampler.process(input);
          if (!samples.length) return;
          this.websocket.send(JSON.stringify({ realtimeInput: { audio: {
            data: arrayBufferToBase64(float32ToPCM16(samples)), mimeType: "audio/pcm;rate=16000",
          } } }));
          const level = Math.sqrt(input.reduce((sum, value) => sum + value * value, 0) / input.length);
          this.callbacks.onInputLevel?.(Math.min(1, level * 4));
          if (this.adaptive && this.mode === "candidate" && level > 0.015) this.scheduleSilenceCheck();
        } catch { this.fail("Microphone audio could not be sent. Start a new session."); }
      };
      this.source.connect(this.processor);
      this.processor.connect(this.mutedGain);
      this.mutedGain.connect(this.inputAudioContext.destination);
      this.microphoneActive = true;
      stream.getTracks().forEach((track) => { track.onended = () => { if (!this.stopped) this.fail("The microphone was disconnected. Check your device and reconnect."); }; });
      if (!this.adaptive) this.setStatus("listening", "Listening…");
    } catch (error) {
      let message = error.message;
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") message = "Microphone permission was denied. Allow microphone access in your browser's site settings and try again.";
      else if (error.name === "NotFoundError") message = "No microphone was found. Connect a microphone and try again.";
      else if (error.name === "NotReadableError") message = "The microphone is unavailable. Check whether another application is using it.";
      if (error.name !== "AbortError" && !this.stopped) this.fail(message);
      await this.dispose();
      const safeError = new Error(this.safeMessage(message));
      safeError.name = error.name === "AbortError" ? "AbortError" : "Error";
      throw safeError;
    } finally { this.requestingMicrophone = false; }
  }

  playAudio(data, mimeType = "audio/pcm;rate=24000") {
    if (this.stopped) return;
    const rate = Number(/(?:^|;)\s*rate=(\d+)/i.exec(mimeType)?.[1] || 24000);
    if (rate < 8000 || rate > 96000) throw new Error("Unsupported audio sample rate.");
    const samples = pcm16ToFloat32(base64ToBytes(data));
    const buffer = this.outputAudioContext.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const source = this.outputAudioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputAudioContext.destination);
    this.playbackSources.add(source);
    this.turnComplete = false;
    source.onended = () => {
      source.disconnect();
      this.playbackSources.delete(source);
      if (this.adaptive) this.finishQuestionPlayback();
      else if (!this.stopped && this.turnComplete && !this.playbackSources.size && this.microphoneActive) this.setStatus("listening", "Listening…");
    };
    const start = Math.max(this.nextAudioTime, this.outputAudioContext.currentTime + 0.025);
    source.start(start);
    this.nextAudioTime = start + buffer.duration;
    this.chunks += 1;
    this.setStatus("speaking", "AI interviewer speaking…");
    this.callbacks.onAudio?.({ chunks: this.chunks, sampleRate: rate });
  }

  clearPlayback() {
    for (const source of this.playbackSources) {
      source.onended = null;
      try { source.stop(); } catch { /* It may already have ended. */ }
      source.disconnect();
    }
    this.playbackSources.clear();
    this.nextAudioTime = this.outputAudioContext?.currentTime || 0;
  }

  stop() {
    if (!this.stopped) this.setStatus("idle", "Interview stopped");
    return this.dispose();
  }

  dispose() {
    if (this.stopped) return this.disposal || Promise.resolve();
    this.stopped = true;
    this.mode = "idle";
    this.sendMicrophoneAudio = false;
    clearTimeout(this.answerTimer);
    clearTimeout(this.questionTimer);
    clearTimeout(this.silenceTimer);
    this.ready = false;
    if (this.microphoneActive && this.websocket?.readyState === 1) {
      try { this.websocket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); } catch { /* Connection already ended. */ }
    }
    this.microphoneActive = false;
    this.controller.abort();
    this.rejectSetup?.(new DOMException("Stopped", "AbortError"));
    if (this.processor) this.processor.onaudioprocess = null;
    for (const node of [this.processor, this.source, this.mutedGain]) {
      try { node?.disconnect(); } catch { /* Node teardown can race a disconnect. */ }
    }
    this.microphoneStream?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.clearPlayback();
    try { this.websocket?.close(); } catch { /* A connecting socket may close asynchronously. */ }
    this.token = null;
    this.callbacks.onInputLevel?.(0);
    this.disposal = Promise.all([this.inputAudioContext, this.outputAudioContext].map(async (context) => {
      if (context && context.state !== "closed") { try { await context.close(); } catch { /* Context already released. */ } }
    })).then(() => this.callbacks.onClose?.());
    return this.disposal;
  }
}
