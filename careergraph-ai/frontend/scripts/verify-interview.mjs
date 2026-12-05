// Browser regression: five questions, real audio scheduling, synthetic microphone.
// --live uses an isolated backend on 8001 and real Gemini; no physical mic or credentials logged.
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const live = process.argv.includes("--live");
const speech = live ? (await readFile("test-results/microphone-speech.wav")).toString("base64") : null;
await mkdir("test-results", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1180 } });
  if (live) {
    const timer = setInterval(() => {
      if (!page.isClosed()) void page.evaluate(() => ({
        status: document.querySelector('[role="status"]')?.textContent,
        ...window.__interviewCheck,
        transcriptLength: document.querySelector('[aria-label="Your live answer"]')?.textContent.length,
      })).then((snapshot) => console.log(JSON.stringify({ progress: snapshot }))).catch(() => {});
    }, 20000);
    timer.unref();
  }
  const errors = [], calls = [];
  let sessionId;
  page.on("pageerror", (error) => errors.push(error.name));
  if (live) {
    await page.route("http://127.0.0.1:8000/**", async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(":8000", ":8001"), timeout: 90000 });
      if (route.request().url().endsWith("/interview/start") && response.ok()) sessionId = (await response.json()).session_id;
      calls.push({ path: new URL(route.request().url()).pathname, status: response.status() });
      await route.fulfill({ response });
    });
  } else {
    let answered = 0;
    await page.route("http://127.0.0.1:8000/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      calls.push({ path });
      let body;
      if (path === "/interview/profile") body = { profile_available: true, target_role: "AI Engineer", available_roles: ["AI Engineer", "Machine Learning Engineer"] };
      else if (path === "/interview/start") { answered = 0; body = { session_id: "browser-v8-test", question: { question: "Backend question 1?" } }; }
      else if (path === "/interview/live-token") {
        assert.ok(route.request().url().endsWith("?mode=interview"));
        body = { status: "success", token: "auth_tokens/browser-test-only", model: "gemini-3.8-live" };
      } else if (path === "/interview/answer") {
        assert.equal(route.request().postDataJSON().answer, "A complete candidate answer.");
        answered += 1;
        body = { status: answered === 5 ? "completed" : "active", next_question: { question: `Backend question ${answered + 1}?` }, evaluation: { overall_score: 9.9, feedback: "PRIVATE SCORE FEEDBACK" } };
      } else throw new Error(`Unexpected endpoint: ${path}`);
      await route.fulfill({ json: body });
    });
  }
  await page.addInitScript(({ live, speech }) => {
    const check = { captureChunks: 0, questions: 0, played: 0, microphoneCalls: 0, stoppedTracks: 0, inputCharacters: 0, turns: 0, waiting: 0, voicedChunks: 0 };
    window.__interviewCheck = check;
    const NativeAudio = window.AudioContext;
    const appContexts = [];
    window.AudioContext = class extends NativeAudio {
      constructor(options) { super(options); appContexts.push(this); }
      createBufferSource() { const source = super.createBufferSource(); const start = source.start.bind(source); source.start = (...args) => { check.played += 1; return start(...args); }; return source; }
    };
    window.__contextsClosed = () => appContexts.every((context) => context.state === "closed");
    // A generated MediaStream replaces getUserMedia entirely; hardware is never opened.
    navigator.mediaDevices.getUserMedia = async () => {
      check.microphoneCalls += 1;
      const context = new NativeAudio({ sampleRate: 48000 });
      await context.resume();
      const destination = context.createMediaStreamDestination();
      let buffer;
      if (speech) buffer = await context.decodeAudioData(Uint8Array.from(atob(speech), (character) => character.charCodeAt(0)).buffer);
      window.__speakSyntheticAnswer = () => { const source = context.createBufferSource(); source.buffer = buffer; source.connect(destination); source.start(); };
      for (const track of destination.stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => { check.stoppedTracks += 1; stop(); void context.close(); };
      }
      return destination.stream;
    };
    const NativeSocket = window.WebSocket;
    if (live) {
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          if (String(args[0]).includes("BidiGenerateContent")) this.addEventListener("message", async (event) => {
            const text = typeof event.data === "string" ? event.data : event.data instanceof ArrayBuffer ? new TextDecoder().decode(event.data) : await event.data.text();
            const content = JSON.parse(text).serverContent;
            if (content?.inputTranscription?.text) check.inputCharacters += content.inputTranscription.text.length;
            if (content?.turnComplete) check.turns += 1;
            if (content?.waitingForInput) check.waiting += 1;
          });
        }
        send(text) {
          if (String(this.url).includes("BidiGenerateContent")) {
            const message = JSON.parse(text);
            if (message.realtimeInput?.audio) {
              check.captureChunks += 1;
              const bytes = atob(message.realtimeInput.audio.data);
              if (Array.from(bytes).some((character) => character.charCodeAt(0) > 10)) check.voicedChunks += 1;
            }
            if (message.clientContent) check.questions += 1;
          }
          return super.send(text);
        }
      };
    } else {
      window.WebSocket = class {
        constructor(url) {
          if (!String(url).includes("BidiGenerateContent")) return new NativeSocket(url);
          this.readyState = 0; this.bufferedAmount = 0;
          window.__voiceSocket = this;
          queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
        }
        emit(serverContent) { this.onmessage?.({ data: JSON.stringify({ serverContent }) }); }
        send(text) {
          const message = JSON.parse(text);
          if (message.setup) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }));
          if (message.realtimeInput?.audio) check.captureChunks += 1;
          if (message.clientContent) {
            const question = message.clientContent.turns[0].parts[0].text;
            if (!question.startsWith("SPEAK_QUESTION:\nBackend question")) throw new Error("Non-backend question");
            check.questions += 1;
            queueMicrotask(() => this.emit({ outputTranscription: { text: question.slice(16) }, modelTurn: { parts: [{ inlineData: { data: btoa("\0".repeat(4800)), mimeType: "audio/pcm;rate=24000" } }] }, turnComplete: true }));
          }
        }
        close() { this.readyState = 3; this.onclose?.(); }
      };
    }
  }, { live, speech });
  await page.goto("http://127.0.0.1:5173", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Voice Interview", exact: true }).waitFor();
  await page.screenshot({ path: "test-results/interview-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Start Voice Interview", exact: true }).click();
  for (let number = 1; number <= 5; number += 1) {
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === "Listening to your answer…" || document.querySelector('[role="alert"]'), null, { timeout: 100000 });
    const error = await page.getByRole("alert").count() ? await page.getByRole("alert").textContent() : null;
    assert.equal(error, null);
    if (live) await page.evaluate(() => window.__speakSyntheticAnswer());
    else await page.evaluate(() => {
      window.__voiceSocket.emit({ inputTranscription: { text: "A complete " }, turnComplete: true });
      // A final fragment arrives after turnComplete, before submission.
      setTimeout(() => window.__voiceSocket.emit({ inputTranscription: { text: "candidate answer." }, turnComplete: true, outputTranscription: { text: "PRIVATE SCORE FEEDBACK" }, modelTurn: { parts: [{ inlineData: { data: btoa("\0".repeat(4800)), mimeType: "audio/pcm;rate=24000" } }] } }), 30);
    });
    await page.waitForFunction((number) => window.__interviewCheck.questions > number || document.querySelector('[role="status"]')?.textContent === "Interview completed" || document.querySelector('[role="alert"]'), number, { timeout: 100000 });
    assert.equal(await page.getByText("PRIVATE SCORE FEEDBACK", { exact: false }).count(), 0);
    console.log(JSON.stringify({ question: number, processed: true, live }));
  }
  await page.getByRole("heading", { name: "Interview complete ✓" }).waitFor();
  await page.waitForFunction(() => window.__contextsClosed());
  const check = await page.evaluate(() => window.__interviewCheck);
  assert.equal(check.questions, 5); assert.equal(check.stoppedTracks, 1);
  assert.ok(check.played >= 5); assert.deepEqual(errors, []);
  assert.equal(calls.filter((call) => call.path === "/interview/start").length, 1);
  assert.equal(calls.filter((call) => call.path === "/interview/answer").length, 5);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/interview-mobile.png", fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (live) {
    const response = await page.request.get(`http://127.0.0.1:8001/interview/report/${sessionId}`);
    const report = await response.json();
    assert.equal(report.status, "completed"); assert.equal(report.questions_answered, 5);
    assert.ok(report.history.every((item) => item.answer && item.evaluation));
  } else {
    await page.route("**/interview/start", (route) => route.fulfill({ status: 503, json: { status: "unavailable", detail: "Gemini quota or rate limit reached. Check your quota and try again later." } }));
    await page.getByRole("button", { name: "Start another interview" }).click();
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /quota or rate limit/);
    await page.waitForFunction(() => window.__contextsClosed());
    await page.route("**/interview/profile", (route) => route.fulfill({ json: { profile_available: false, available_roles: ["AI Engineer"], target_role: null } }));
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.getByRole("button", { name: "Start Voice Interview", exact: true }).isDisabled(), true);
    await page.route("**/semantic-analyze", (route) => route.fulfill({ json: { version: "HYBRID-V8" } }));
    await page.getByLabel("Your resume", { exact: true }).setInputFiles({ name: "synthetic-resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("Synthetic browser upload fixture") });
    await page.getByRole("button", { name: "Analyze resume", exact: true }).click();
    await page.waitForFunction(() => !Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Start Voice Interview")?.disabled);
  }
  console.log(JSON.stringify({ adaptiveInterviewBrowser: "passed", live, ...check, requests: calls.length, pageErrors: errors, mobileOverflow: false }));
} finally { await browser.close(); }
