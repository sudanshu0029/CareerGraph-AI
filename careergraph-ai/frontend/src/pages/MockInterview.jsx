import { useEffect, useRef, useState } from "react";
import { MockInterviewController, requestBackend } from "../services/mockInterview.js";

export default function MockInterview() {
  const [phase, setPhase] = useState("idle");
  const [status, setStatus] = useState("Ready when you are");
  const [role, setRole] = useState("AI Engineer");
  const [roles, setRoles] = useState(["AI Engineer"]);
  const [type, setType] = useState("technical");
  const [count, setCount] = useState(5);
  const [profile, setProfile] = useState(null);
  const [file, setFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [question, setQuestion] = useState(null);
  const [candidateText, setCandidateText] = useState("");
  const [aiText, setAiText] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [level, setLevel] = useState(0);
  const active = useRef(null);
  const mounted = useRef(false);
  const upload = useRef(null);
  const busy = !["idle", "error", "complete"].includes(phase);
  const listening = phase === "listening";

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    requestBackend("/interview/profile", { signal: controller.signal }).then((data) => {
      if (!mounted.current) return;
      setProfile(data.profile_available);
      setRoles(data.available_roles);
      if (data.target_role && data.available_roles.includes(data.target_role)) setRole(data.target_role);
    }).catch((err) => { if (!controller.signal.aborted && mounted.current) { setProfile(false); setError(err.message); } });
    return () => { mounted.current = false; controller.abort(); upload.current?.abort(); void active.current?.stop(); };
  }, []);

  async function analyzeResume() {
    if (!file || analyzing) return;
    setError(null);
    setAnalyzing(true);
    const controller = new AbortController();
    upload.current = controller;
    const form = new FormData();
    form.append("target_role", role);
    form.append("file", file);
    try {
      await requestBackend("/semantic-analyze", { method: "POST", body: form, signal: controller.signal });
      if (mounted.current) { setProfile(true); setNotice("Resume analyzed. Your interview will use your current skills and experience."); }
    } catch (err) { if (!controller.signal.aborted && mounted.current) setError(err.message); }
    finally { if (mounted.current) setAnalyzing(false); }
  }

  function startInterview() {
    if (busy || analyzing || !profile) return;
    setError(null); setNotice(null); setQuestion(null); setCandidateText(""); setAiText(""); setLevel(0);
    const current = (callback) => (...args) => { if (mounted.current && active.current === session) callback(...args); };
    const session = new MockInterviewController({
      onState: current(setPhase), onStatus: current(setStatus), onError: current(setError), onNotice: current(setNotice),
      onInputLevel: current(setLevel),
      onQuestion: current((next) => { setQuestion(next); setCandidateText(""); setAiText(""); }),
      onUserTranscript: current((text) => setCandidateText((value) => value + text)),
      onAITranscript: current((text) => setAiText((value) => value + text)),
      onComplete: current(() => { setPhase("complete"); setStatus("Interview completed"); setLevel(0); }),
      onStopped: current(() => { setPhase("idle"); setStatus("Interview ended. Your submitted answers are saved for this backend session."); setLevel(0); }),
    });
    active.current = session;
    void session.start({ target_role: role, interview_type: type, question_count: count });
  }

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="CareerGraph home"><span className="brand-icon">C<span>·</span></span>CareerGraph<span className="brand-ai">AI</span></a>
        <div className="header-actions"><span className="checkpoint">VOICE INTERVIEW <span>04 / ADAPTIVE PRACTICE</span></span><a className="speaker-link" href="/microphone-test">Check audio ↗</a></div>
      </header>
      <main>
        <div className="eyebrow"><span /> YOUR EXPERIENCE. YOUR NEXT CHALLENGE.</div>
        <h1>Practice out loud.<br /><span>Grow with confidence.</span></h1>
        <p className="intro">A personalized mock interview that adapts as you answer.<br className="desktop-break" /> Speak naturally. Your feedback waits until the end.</p>
        <section className="interview-setup" aria-label="Interview settings">
          <div className="setup-fields">
            <label>Target role<select value={role} disabled={busy || analyzing} onChange={(event) => setRole(event.target.value)}>{roles.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Interview type<select value={type} disabled={busy || analyzing} onChange={(event) => setType(event.target.value)}><option value="technical">Technical</option><option value="hr">HR / Behavioral</option></select></label>
            <label>Questions<select value={count} disabled={busy || analyzing} onChange={(event) => setCount(Number(event.target.value))}>{[3, 5, 8, 10, 15].map((item) => <option key={item} value={item}>{item} questions</option>)}</select></label>
          </div>
          <div className="profile-state">{profile === null ? "Checking your profile…" : profile ? "✓ Your analyzed resume is ready for a personalized interview." : "Analyze your resume before starting your first interview."}</div>
          {!busy && <div className="resume-upload"><label htmlFor="resume">{profile ? "Update resume (optional)" : "Your resume"}<input id="resume" type="file" accept=".pdf,.docx" disabled={analyzing} onChange={(event) => setFile(event.target.files[0] || null)} /></label><button className="stop-button" onClick={analyzeResume} disabled={!file || analyzing}>{analyzing ? "Analyzing resume…" : "Analyze resume"}</button></div>}
        </section>
        <section className="test-card" aria-labelledby="interview-title">
          <div className="test-content">
            <div className="section-label">{phase === "complete" ? "PRACTICE COMPLETE" : question ? `QUESTION ${question.number} OF ${count}` : "YOUR INTERVIEW"}</div>
            <h2 id="interview-title">{phase === "complete" ? "Interview complete ✓" : type === "technical" ? "Technical interview" : "HR / Behavioral interview"}</h2>
            {phase === "complete" ? <p className="completion-message">All {count} answers have been evaluated and saved. Well done on completing your practice.</p> : question ? <blockquote className="interview-question" aria-label="Current interview question">{question.text}</blockquote> : <p className="card-description">Your interviewer will ask one question at a time. Allow microphone access, listen to the question, then give your answer.</p>}
            <div className={`status-line ${error ? "has-error" : ""}`} role="status" aria-live="polite"><span className={`status-dot ${busy ? "pulse" : ""}`} />{status}</div>
            {error && <p className="error-message" role="alert">{error}</p>}
            {notice && <p className="session-notice">{notice}</p>}
            <div className="actions"><button className="start-button" onClick={startInterview} disabled={busy || analyzing || !profile}>{busy ? "Interview in progress" : phase === "complete" ? "Start another interview" : "Start Voice Interview"}</button><button className="stop-button" onClick={() => void active.current?.stop()} disabled={!busy}>End Interview</button></div>
            <p className="privacy-note">{busy ? "Microphone access stays on until you end the interview. Audio is sent only during your answer." : "Start when you’re ready. Use headphones for the clearest audio."}</p>
            <div className="mic-meter-row"><span>{listening ? "LISTENING TO YOU" : "MICROPHONE PAUSED"}</span><div className="mic-meter" aria-hidden="true"><i style={{ width: listening ? `${Math.max(3, level * 100)}%` : "0%" }} /></div></div>
          </div>
          <div className={`voice-panel ${phase === "speaking" ? "is-speaking" : ""}`}><span className="panel-label">CAREERGRAPH INTERVIEWER</span><div className="orb-wrap" aria-hidden="true"><div className="orb-ring ring-one" /><div className="orb-ring ring-two" /><div className="orb"><div className="waveform">{[18, 34, 53, 70, 43, 61, 34, 18].map((height, index) => <i key={index} style={{ "--bar-height": `${height}px`, "--delay": `${index * .11}s` }} />)}</div></div></div><p className="voice-caption">{phase === "complete" ? "One step closer to your next role." : listening ? "Your turn. Take your time." : phase === "submitting" ? "Preparing your next challenge." : phase === "speaking" ? "Listen to your question." : "A conversation built around you."}</p><div className="audio-indicator"><span className={busy ? "received" : ""} />{question && busy ? `${question.number} / ${count} questions` : "Personalized · Adaptive · Voice"}</div></div>
        </section>
        {question && phase !== "complete" && <section className="conversation" aria-labelledby="answer-title"><div className="conversation-heading"><h2 id="answer-title">Your live answer</h2><span>QUESTION {question.number} / {count}</span></div><div className="transcript-grid"><div className="transcript-card"><h3><span className={`transcript-dot ${listening ? "active" : ""}`} />You</h3><div className="transcript-text" role="log" aria-label="Your live answer" aria-live="polite">{candidateText || <span className="transcript-placeholder">Your answer appears here when it’s your turn.</span>}</div></div><div className="transcript-card"><h3>AI Interviewer</h3><div className="transcript-text" role="log" aria-label="Spoken question transcript">{aiText || <span className="transcript-placeholder">Your question’s spoken transcript appears here.</span>}</div></div></div><p className="conversation-note">Pause when you’ve finished your answer. Your next question follows automatically. Scores and feedback stay hidden during the interview.</p></section>}
      </main>
      <footer><span>CareerGraph AI</span><span>Practice with purpose. Grow with confidence.</span></footer>
    </div>
  );
}
