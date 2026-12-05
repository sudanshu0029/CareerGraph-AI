// Opt-in live check using Chrome's synthetic capture device, never the real mic.
// Consumes one token/Live session. Only safe counters and booleans are printed.
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const fixture = resolve("test-results/microphone-speech.wav");
await access(fixture);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${fixture}%noloop`,
] });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1180 }, permissions: ["microphone"] });
  await page.addInitScript(() => {
    const check = { contexts: 0, closedContexts: 0, microphoneCalls: 0, stoppedTracks: 0, sentChunks: 0, sentBytes: 0, inputMimeTypes: [], playedChunks: 0, outputRates: [], streamEnds: 0, setupMessages: 0, providerErrorCodes: [], socketCloseCodes: [] };
    const tracks = [];
    const sockets = [];
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(options) { super(options); check.contexts += 1; }
      close() { check.closedContexts += 1; return super.close(); }
      createBuffer(channels, length, rate) { check.outputRates.push(rate); return super.createBuffer(channels, length, rate); }
      createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => { check.playedChunks += 1; return start(...args); };
        return source;
      }
    };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      check.microphoneCalls += 1;
      const stream = await capture(options);
      for (const track of stream.getTracks()) {
        tracks.push(track);
        const stop = track.stop.bind(track);
        track.stop = () => { check.stoppedTracks += 1; stop(); };
      }
      return stream;
    };
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        this.isVoice = String(args[0]).includes("BidiGenerateContent");
        if (this.isVoice) {
          sockets.push(this);
          this.addEventListener("close", (event) => check.socketCloseCodes.push(event.code));
        }
      }
      send(text) {
        if (this.isVoice) {
          try {
            const message = JSON.parse(text);
            if (message.setup) check.setupMessages += 1;
            const audio = message.realtimeInput?.audio;
            if (audio) {
              check.sentChunks += 1;
              check.sentBytes += atob(audio.data).length;
              if (!check.inputMimeTypes.includes(audio.mimeType)) check.inputMimeTypes.push(audio.mimeType);
            }
            if (message.realtimeInput?.audioStreamEnd) check.streamEnds += 1;
          } catch { /* Never log request bodies or socket URLs. */ }
        }
        return super.send(text);
      }
    };
    window.__microphoneSnapshot = () => ({ ...check, activeTracks: tracks.filter((track) => track.readyState === "live").length, openSockets: sockets.filter((socket) => socket.readyState < 2).length });
  });
  const pageErrors = [];
  const scoringRequests = [];
  const tokenStatuses = [];
  page.on("pageerror", (error) => pageErrors.push(error.name));
  page.on("request", (request) => { if (/\/interview\/(?:start|answer)(?:$|\?)/.test(request.url())) scoringRequests.push(request.method()); });
  page.on("response", (response) => { if (response.url().endsWith("/interview/live-token")) tokenStatuses.push(response.status()); });
  await page.goto("http://127.0.0.1:5173/microphone-test", { waitUntil: "networkidle" });
  await page.screenshot({ path: "test-results/microphone-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Start Interview", exact: true }).click();
  await page.waitForFunction(() => {
    const input = document.querySelector('[aria-label="Your transcript"]')?.textContent || "";
    const output = document.querySelector('[aria-label="AI interviewer transcript"]')?.textContent || "";
    return document.querySelector('[role="alert"]') || (/hello|hear/i.test(input) && !output.includes("will appear here") && output.trim().length > 0 && window.__microphoneSnapshot().playedChunks > 0);
  }, null, { timeout: 65000 });
  // Let the complete reply and its scheduled audio finish before pressing End.
  if (!await page.getByRole("alert").count()) {
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === "Listening…" && window.__microphoneSnapshot().playedChunks > 0, null, { timeout: 30000 });
  }
  const live = await page.evaluate(() => ({
    ...window.__microphoneSnapshot(),
    error: document.querySelector('[role="alert"]')?.textContent || null,
    inputTranscribed: /hello|hear/i.test(document.querySelector('[aria-label="Your transcript"]')?.textContent || ""),
    outputTranscribed: !(document.querySelector('[aria-label="AI interviewer transcript"]')?.textContent || "").includes("will appear here"),
  }));
  console.log(JSON.stringify({ liveMicrophoneCheck: live, tokenStatuses, pageErrors, scoringRequests }));
  assert.equal(live.error, null);
  assert.equal(live.microphoneCalls, 1);
  assert.ok(live.inputTranscribed && live.outputTranscribed && live.playedChunks > 0);
  assert.ok(live.sentBytes > 10000);
  assert.deepEqual(live.inputMimeTypes, ["audio/pcm;rate=16000"]);
  assert.ok(live.outputRates.every((rate) => rate === 24000));
  assert.deepEqual(scoringRequests, []);
  await page.getByRole("button", { name: "End Interview", exact: true }).click();
  await page.waitForFunction(() => { const check = window.__microphoneSnapshot(); return check.activeTracks === 0 && check.contexts === check.closedContexts && check.openSockets === 0; });
  const stopped = await page.evaluate(() => window.__microphoneSnapshot());
  assert.equal(stopped.streamEnds, 1);
  assert.equal(stopped.stoppedTracks, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/microphone-mobile.png", fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(pageErrors, []);

  // Exercise denied-permission UI without another real token or voice request.
  await page.route("**/interview/live-token", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "success", token: "auth_tokens/browser-test-only", model: "gemini-3.8-live" }) }));
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class extends EventTarget {
      constructor(url) { super(); if (!String(url).includes("BidiGenerateContent")) return new Native(url); this.readyState = 0; queueMicrotask(() => { this.readyState = 1; this.onopen?.(); }); }
      send(text) { if (JSON.parse(text).setup) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) })); }
      close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
    };
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Interview", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.match(await page.getByRole("alert").innerText(), /permission was denied/);
  console.log(JSON.stringify({ browserChecks: "passed", syntheticMicrophoneOnly: true, stoppedTracks: stopped.stoppedTracks, audioContextsClosed: true, permissionDenialHandled: true, mobileOverflow: false, scoringRequests: 0 }));
} finally { await browser.close(); }
