import { useEffect, useRef, useState } from "react";
import { connectLiveInterview, TEST_GREETING } from "./services/liveInterview.js";

const steps = ["Secure connection", "Live session", "Voice playback"];
const phases = { idle: 0, token: 0, connecting: 1, connected: 1, playing: 2, complete: 3, error: -1 };

export default function VoiceInterviewTest() {
  const [status, setStatus] = useState("Ready when you are");
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState(null);
  const [receivedAudio, setReceivedAudio] = useState(false);
  const active = useRef(null);
  const mounted = useRef(false);
  const busy = ["token", "connecting", "connected", "playing"].includes(phase);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort(); };
  }, []);

  async function handleStart() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError(null);
    setReceivedAudio(false);
    setPhase("token");
    try {
      await connectLiveInterview({
        signal: controller.signal,
        onStatus: (value) => { if (mounted.current && active.current === controller) setStatus(value); },
        onState: (value) => { if (mounted.current && active.current === controller) setPhase(value); },
        onError: (value) => { if (mounted.current && active.current === controller) setError(value); },
        onAudio: () => { if (mounted.current && active.current === controller) setReceivedAudio(true); },
        onClose: () => { if (active.current === controller) active.current = null; },
      });
    } catch {
      if (active.current === controller) active.current = null;
    }
  }

  function handleStop() { active.current?.abort(); }

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="CareerGraph home"><span className="brand-icon">C<span>·</span></span>CareerGraph<span className="brand-ai">AI</span></a>
        <span className="checkpoint">VOICE LAB <span>02 / SPEAKER TEST</span></span>
      </header>
      <main>
        <div className="eyebrow"><span /> YOUR NEXT CHAPTER, OUT LOUD</div>
        <h1>Let’s hear<br /><span>CareerGraph.</span></h1>
        <p className="intro">A quick sound check before your interview.<br className="desktop-break" /> Turn on your speakers and let your AI interviewer say hello.</p>
        <section className="test-card" aria-labelledby="test-title">
          <div className="test-content">
            <div className="section-label">CONNECTION CHECK</div>
            <h2 id="test-title">Meet your interviewer</h2>
            <p className="card-description">Start the test to hear this greeting through your speakers.</p>
            <blockquote>“{TEST_GREETING}”</blockquote>
            <div className={`status-line ${phase === "error" ? "has-error" : ""}`} role="status" aria-live="polite"><span className={`status-dot ${busy ? "pulse" : ""}`} />{status}</div>
            {error && <p className="error-message" role="alert">{error}</p>}
            <div className="actions">
              <button className="start-button" onClick={handleStart} disabled={busy}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Zm4 3a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" /></svg>
                {busy ? "Voice test in progress" : phase === "complete" ? "Play test again" : "Start Voice Test"}
              </button>
              <button className="stop-button" onClick={handleStop} disabled={!busy}>Stop</button>
            </div>
            <p className="privacy-note"><span aria-hidden="true">◌</span> Your microphone stays off for this test.</p>
          </div>
          <div className={`voice-panel ${phase === "playing" ? "is-speaking" : ""}`}>
            <span className="panel-label">CAREERGRAPH VOICE</span>
            <div className="orb-wrap" aria-hidden="true"><div className="orb-ring ring-one" /><div className="orb-ring ring-two" /><div className="orb"><div className="waveform">{[18, 34, 53, 70, 43, 61, 34, 18].map((height, index) => <i key={index} style={{ "--bar-height": `${height}px`, "--delay": `${index * 0.11}s` }} />)}</div></div></div>
            <p className="voice-caption">{phase === "playing" ? "A little hello. A big next step." : phase === "complete" ? "You’re ready for the next step." : "Your voice interview starts here."}</p>
            <div className="audio-indicator"><span className={receivedAudio ? "received" : ""} />{receivedAudio ? "AI audio received" : "Waiting for your sound check"}</div>
          </div>
        </section>
        <ol className="progress-steps" aria-label="Voice test progress">{steps.map((label, index) => <li key={label} className={phases[phase] > index ? "done" : phases[phase] === index && busy ? "current" : ""}><span>{phases[phase] > index ? "✓" : `0${index + 1}`}</span>{label}</li>)}</ol>
        <p className="next-step"><span>UP NEXT</span> Microphone streaming, then a real conversation.</p>
      </main>
      <footer><span>CareerGraph AI</span><span>Practice with purpose. Grow with confidence.</span></footer>
    </div>
  );
}
