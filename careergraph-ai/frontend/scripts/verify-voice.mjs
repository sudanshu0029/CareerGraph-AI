// Opt-in live check: creates one ephemeral credential and one Gemini Live session.
// Prints only safe counters/statuses; never writes tokens, network traces or audio.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1050 } });
  await page.addInitScript(() => {
    const check = window.__voiceCheck = { contexts: 0, resumes: 0, closes: 0, scheduledSources: 0, sampleFrames: 0, sampleRates: [], microphoneCalls: 0, sockets: 0, socketCloseCodes: [], providerErrorCodes: [] };
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(options) { super(options); check.contexts += 1; }
      resume() { check.resumes += 1; return super.resume(); }
      close() { check.closes += 1; return super.close(); }
      createBuffer(channels, length, rate) {
        check.sampleFrames += length;
        check.sampleRates.push(rate);
        return super.createBuffer(channels, length, rate);
      }
      createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => { check.scheduledSources += 1; return start(...args); };
        return source;
      }
    };
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => { check.microphoneCalls += 1; throw new Error("Microphone must remain off in this checkpoint."); };
    }
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        check.sockets += 1;
        this.addEventListener("close", (event) => check.socketCloseCodes.push(event.code));
        this.addEventListener("message", (event) => {
          if (typeof event.data === "string") {
            try { const data = JSON.parse(event.data); if (data.error?.code) check.providerErrorCodes.push(data.error.code); } catch { /* No payload logging. */ }
          }
        });
      }
    };
  });
  const pageErrors = [];
  const tokenStatuses = [];
  page.on("pageerror", (error) => pageErrors.push(error.name));
  page.on("response", (response) => { if (response.url().endsWith("/interview/live-token")) tokenStatuses.push(response.status()); });
  await page.goto("http://127.0.0.1:5173/speaker-test", { waitUntil: "networkidle" });
  await mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/voice-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Start Voice Test", exact: true }).click();
  await page.waitForFunction(() => /Voice test complete|Voice test interrupted/.test(document.querySelector('[role="status"]')?.textContent || ""), null, { timeout: 65000 });
  const summary = await page.evaluate(() => ({
    status: document.querySelector('[role="status"]')?.textContent,
    error: document.querySelector('[role="alert"]')?.textContent || null,
    ...window.__voiceCheck,
  }));
  console.log(JSON.stringify({ liveCheck: summary, tokenStatuses, pageErrors }));
  assert.equal(summary.status, "Voice test complete");
  assert.ok(summary.scheduledSources > 0 && summary.sampleFrames > 0);
  assert.ok(summary.sampleRates.every((rate) => rate === 24000));
  assert.equal(summary.microphoneCalls, 0);
  assert.equal(summary.contexts, summary.closes);
  assert.deepEqual(pageErrors, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/voice-mobile.png", fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  // Check cancellation without consuming another real token.
  await page.route("**/interview/live-token", () => {});
  await page.getByRole("button", { name: "Play test again", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === "Voice test stopped");
  await page.unroute("**/interview/live-token");
  await page.route("**/interview/live-token", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Gemini Live quota reached. Please try again later." }) }));
  await page.getByRole("button", { name: "Start Voice Test", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.match(await page.getByRole("alert").innerText(), /quota reached/);
  const cleanup = await page.evaluate(() => window.__voiceCheck);
  assert.equal(cleanup.contexts, cleanup.closes);
  assert.equal(cleanup.microphoneCalls, 0);
  console.log(JSON.stringify({ browserChecks: "passed", mobileOverflow: false, microphoneCalls: 0, audioContextsClosed: true }));
} finally {
  await browser.close();
}
