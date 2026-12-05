import { useEffect, useRef, useState } from "react";
import { CareerGraphLiveInterview } from "./services/liveInterview.js";

const progress = { idle: 0, token: 0, connecting: 0, connected: 1, permission: 1, listening: 2, speaking: 2, error: -1 };

export default function VoiceInterview() {
  const [phase, setPhase] = useState("idle");
  const [status, setStatus] = useState("Ready when you are");
  const [userText, setUserText] = useState("");
  const [aiText, setAiText] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [inputLevel, setInputLevel] = useState(0);
  const [receivedAudio, setReceivedAudio] = useState(false);
  const active = useRef(null);
  const mounted = useRef(false);
  const busy = !["idle", "error"].includes(phase);
  const micOn = phase === "listening" || phase === "speaking";

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void active.current?.stop(); };
  }, []);

  async function startInterview() {
    if (active.current) return;
    setError(null);
    setNotice(null);
    setUserText("");
    setAiText("");
    setReceivedAudio(false);
    setPhase("token");
    setStatus("Preparing live audio…");
    const current = (callback) => (...args) => { if (mounted.current && active.current === session) callback(...args); };
    const session = new CareerGraphLiveInterview({
      onStatus: current(setStatus), onState: current(setPhase), onError: current(setError), onNotice: current(setNotice),
      onUserTranscript: current((text) => setUserText((previous) => previous + text)),
      onAITranscript: current((text) => setAiText((previous) => previous + text)),
      onInputLevel: current(setInputLevel), onAudio: current(() => setReceivedAudio(true)),
      onTurnComplete: current(() => {
        setUserText((previous) => previous ? previous.trimEnd() + "\n\n" : previous);
        setAiText((previous) => previous ? previous.trimEnd() + "\n\n" : previous);
      }),
      onClose: () => { if (active.current === session) active.current = null; },
    });
    active.current = session;
    try {
      await session.connect();
      if (active.current === session && !session.stopped) await session.startMicrophone();
    } catch {
      // The service reports a safe, actionable message and releases its resources.
      if (active.current === session) active.current = null;
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="CareerGraph home"><span className="brand-icon">C<span>·</span></span>CareerGraph<span className="brand-ai">AI</span></a>
        <div className="header-actions"><span className="checkpoint">VOICE LAB <span>03 / MICROPHONE TEST</span></span><a className="speaker-link" href="/speaker-test">Speaker test ↗</a></div>
      </header>
      <main>
        <div className="eyebrow"><span /> A CONVERSATION STARTS WITH HELLO</div>
        <h1>Let’s talk,<br /><span>CareerGraph.</span></h1>
        <p className="intro">Your voice, a real-time reply.<br className="desktop-break" /> Check your microphone and speakers before your first interview.</p>
        <section className="test-card" aria-labelledby="mic-test-title">
          <div className="test-content">
            <div className="section-label">MICROPHONE CHECK</div>
            <h2 id="mic-test-title">Say hello to your interviewer</h2>
            <p className="card-description">Start the test, allow microphone access, then say:</p>
            <blockquote>“Hello. Can you hear me?”</blockquote>
            <div className={`status-line ${error ? "has-error" : ""}`} role="status" aria-live="polite"><span className={`status-dot ${busy ? "pulse" : ""}`} />{status}</div>
            {error && <p className="error-message" role="alert">{error}</p>}
            {notice && <p className="session-notice">{notice}</p>}
            <div className="actions">
              <button className="start-button" onClick={startInterview} disabled={busy}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg>
                {busy ? micOn ? "Interview in progress" : "Connecting…" : "Start Interview"}
              </button>
              <button className="stop-button" onClick={() => void active.current?.stop()} disabled={!busy}>End Interview</button>
            </div>
            <p className="privacy-note">{micOn ? "Microphone is on. End Interview stops listening." : "Your microphone starts only after you allow access."}</p>
            <div className="mic-meter-row"><span>{micOn ? "MICROPHONE ON" : "MICROPHONE OFF"}</span><div className="mic-meter" aria-hidden="true"><i style={{ width: micOn ? `${Math.max(3, inputLevel * 100)}%` : "0%" }} /></div></div>
          </div>
          <div className={`voice-panel ${phase === "speaking" ? "is-speaking" : ""}`}>
            <span className="panel-label">CAREERGRAPH VOICE</span>
            <div className="orb-wrap" aria-hidden="true"><div className="orb-ring ring-one" /><div className="orb-ring ring-two" /><div className="orb"><div className="waveform">{[18, 34, 53, 70, 43, 61, 34, 18].map((height, index) => <i key={index} style={{ "--bar-height": `${height}px`, "--delay": `${index * 0.11}s` }} />)}</div></div></div>
            <p className="voice-caption">{phase === "speaking" ? "A reply, in real time." : micOn ? "Your turn. Say hello." : "Your next conversation starts here."}</p>
            <div className="audio-indicator"><span className={receivedAudio ? "received" : ""} />{receivedAudio ? "AI audio received" : "Ready to listen and respond"}</div>
          </div>
        </section>
        <ol className="progress-steps" aria-label="Voice test progress">{["Secure connection", "Microphone access", "Live conversation"].map((label, index) => <li key={label} className={progress[phase] > index ? "done" : progress[phase] === index && busy ? "current" : ""}><span>{progress[phase] > index ? "✓" : `0${index + 1}`}</span>{label}</li>)}</ol>
        <section className="conversation" aria-labelledby="conversation-title">
          <div className="conversation-heading"><h2 id="conversation-title">The conversation</h2><span>LIVE TRANSCRIPTS</span></div>
          <div className="transcript-grid">
            <div className="transcript-card"><h3><span className={`transcript-dot ${micOn ? "active" : ""}`} />You</h3><div className="transcript-text" role="log" aria-label="Your transcript" aria-live="polite">{userText || <span className="transcript-placeholder">What you say will appear here.</span>}</div></div>
            <div className="transcript-card"><h3><span className={`transcript-dot ${phase === "speaking" ? "active" : ""}`} />AI Interviewer</h3><div className="transcript-text" role="log" aria-label="AI interviewer transcript" aria-live="polite">{aiText || <span className="transcript-placeholder">Your interviewer’s reply will appear here.</span>}</div></div>
          </div>
          <p className="conversation-note">Use headphones for the clearest conversation. This checkpoint checks audio and transcription; answers are not scored.</p>
        </section>
      </main>
      <footer><span>CareerGraph AI</span><span>Practice with purpose. Grow with confidence.</span></footer>
    </div>
  );
}
