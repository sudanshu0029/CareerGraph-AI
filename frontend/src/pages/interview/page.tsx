import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Keyboard, Mic, RefreshCw, Square } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import ApiErrorNotice from "@/components/api-error-notice.tsx";
import SectionCard from "@/components/section-card.tsx";
import { getInterviewProfile } from "@/lib/api/index.ts";
import { ApiError, toApiError } from "@/lib/api/client.ts";
import { useCareerStore } from "@/lib/store.ts";
import { MockInterviewController, type VisibleQuestion } from "@/lib/interview/mockInterview.js";
import { TextInterviewController } from "@/lib/interview/text-interview.ts";
import type { InterviewType } from "@/lib/api/types.ts";
import { cn } from "@/lib/utils.ts";

const TEXT_STATUS: Record<string, string> = {
  creating: "Preparing your first question…",
  answering: "Your turn. Take your time.",
  evaluating: "Reviewing your answer and preparing the next question…",
  complete: "Interview completed",
  error: "Interview interrupted",
};

export default function InterviewPage() {
  const store = useCareerStore();
  const profile = useQuery({
    queryKey: ["interview-profile"],
    queryFn: ({ signal }) => getInterviewProfile(signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [role, setRole] = useState("");
  const [type, setType] = useState<InterviewType>("technical");
  const [count, setCount] = useState<number | "">(5);
  const [mode, setMode] = useState<"text" | "voice">("text");
  const [phase, setPhase] = useState("idle");
  const [status, setStatus] = useState("Ready when you are");
  const [question, setQuestion] = useState<VisibleQuestion | null>(null);
  const [answer, setAnswer] = useState("");
  const [transcript, setTranscript] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [level, setLevel] = useState(0);
  const active = useRef<MockInterviewController | TextInterviewController | null>(null);
  const mounted = useRef(false);
  const roles = profile.data?.available_roles ?? [];
  const selectedRole = [role, store.targetRole, profile.data?.target_role, roles[0]].find(value => value && roles.includes(value)) ?? "";
  const running = !["idle", "error", "complete", "ended"].includes(phase);
  const ready = profile.data?.profile_available && selectedRole && Number.isInteger(count) && Number(count) >= 3 && Number(count) <= 15;
  const textCanSubmit = mode === "text" && phase === "answering" && !!answer.trim();

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void active.current?.stop(); };
  }, []);

  function start() {
    if (running || !ready || count === "") return;
    setError(null); setNotice(""); setQuestion(null); setAnswer(""); setTranscript("");
    setSessionId(""); setLevel(0); setPhase("creating"); setStatus("Preparing your first question…");
    const settings = { target_role: selectedRole, interview_type: type, question_count: count };
    store.setTargetRole(selectedRole);
    const current = <T extends unknown[]>(callback: (...args: T) => void) => (...args: T) => {
      if (mounted.current && active.current === runner) callback(...args);
    };
    const onSession = current((id: string) => {
      setSessionId(id); store.beginInterview(id, type, count);
    });
    const onQuestion = current((next: VisibleQuestion) => {
      setQuestion(next); setAnswer(""); setTranscript("");
      store.setInterviewProgress({ answered: next.number - 1 });
    });
    const onComplete = current((id: string) => {
      setSessionId(id); setPhase("complete"); setStatus("Interview completed"); setLevel(0);
      store.setInterviewProgress({ answered: count, status: "completed" });
    });
    const onStopped = current(() => {
      setPhase("ended"); setLevel(0); setStatus("Interview ended. Your submitted answers are saved.");
      store.setInterviewProgress({ status: "idle" });
    });
    const runner = mode === "voice" ? new MockInterviewController({
      onSession, onQuestion, onComplete, onStopped,
      onState: current(setPhase), onStatus: current(setStatus),
      onError: current((message: string) => { setError(new ApiError("ai_unavailable", message)); setLevel(0); }),
      onNotice: current(setNotice), onInputLevel: current(setLevel),
      onUserTranscript: current((text: string) => setTranscript(previous => previous + text)),
    }) : new TextInterviewController({
      onSession, onQuestion, onComplete, onStopped,
      onState: current((state: string) => { setPhase(state); setStatus(TEXT_STATUS[state] ?? state); }),
      onError: current((err: unknown) => setError(toApiError(err))),
    });
    active.current = runner;
    void runner.start(settings);
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 md:px-8 md:py-10">
      <header className="space-y-2">
        <p className="flex items-center gap-2 text-xs tracking-[0.16em] text-primary uppercase"><Mic className="size-3.5" /> Mock interview</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight md:text-4xl">Practice with purpose.</h1>
        <p className="max-w-2xl text-sm text-muted-foreground md:text-base">Questions shaped by your resume. Answer at your own pace and review your feedback when you finish.</p>
      </header>

      {profile.isError && <ApiErrorNotice error={profile.error} onRetry={() => void profile.refetch()} />}
      {profile.isPending && <p role="status" className="text-sm text-muted-foreground">Checking your resume profile…</p>}
      {profile.data && !profile.data.profile_available && (
        <SectionCard title="Start with your experience"><p className="mb-5 text-sm text-muted-foreground">Analyze a resume first so your interviewer can tailor the questions to your skills.</p><Button asChild><Link to="/app/resume">Analyze your resume <ArrowRight /></Link></Button></SectionCard>
      )}

      {!running && phase !== "complete" && (
        <SectionCard title="Your interview setup">
          <form className="space-y-5" onSubmit={event => { event.preventDefault(); start(); }}>
            <div className="grid gap-5 md:grid-cols-3">
              <div className="space-y-2"><Label htmlFor="interview-role">Target role</Label><select id="interview-role" required value={selectedRole} onChange={event => setRole(event.target.value)} disabled={!profile.data?.profile_available} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50">{!selectedRole && <option value="">Choose a role</option>}{roles.map(item => <option key={item}>{item}</option>)}</select></div>
              <div className="space-y-2"><Label htmlFor="interview-type">Interview focus</Label><select id="interview-type" value={type} onChange={event => setType(event.target.value as InterviewType)} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="technical">Technical</option><option value="hr">HR / Behavioral</option></select></div>
              <div className="space-y-2"><Label htmlFor="question-count">Number of questions</Label><Input id="question-count" type="number" min={3} max={15} step={1} required value={count} onChange={event => setCount(event.target.value === "" ? "" : Number(event.target.value))} className="h-11" /></div>
            </div>
            <fieldset><legend className="mb-3 text-sm font-medium">How would you like to answer?</legend><div className="grid gap-3 sm:grid-cols-2">{([
              ["text", Keyboard, "Type your answers", "A focused interview without microphone access."],
              ["voice", Mic, "Speak your answers", "Hear each question and answer aloud using Gemini Live."],
            ] as const).map(([value, Icon, title, description]) => <label key={value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors", mode === value ? "border-primary/40 bg-primary/5" : "border-border bg-background/30")}><input type="radio" name="answer-mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 accent-cyan-400" /><Icon className="mt-0.5 size-4 shrink-0 text-primary" /><span><span className="block text-sm font-medium">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{description}</span></span></label>)}</div></fieldset>
            {mode === "voice" && <p className="text-xs text-muted-foreground">Use headphones. Starting asks for microphone access; ending or leaving stops the microphone. Voice requires Gemini Live access on your backend.</p>}
            <Button type="submit" size="lg" disabled={!ready}>{mode === "voice" ? <Mic /> : <Keyboard />}{phase === "idle" ? "Start interview" : "Start a new interview"}</Button>
          </form>
        </SectionCard>
      )}

      {error !== null && <div className="space-y-3"><ApiErrorNotice error={error} />{sessionId && <p className="text-sm text-muted-foreground">Check the saved report before starting again. Your last answer may already have been received.</p>}</div>}
      {notice && <p className="rounded-xl border border-border bg-card/50 p-4 text-sm text-muted-foreground">{notice}</p>}

      {running && <SectionCard title={question ? "Question " + question.number + " of " + count : "Preparing your interview"} aside={<span className="text-xs text-primary">{mode === "voice" ? "VOICE" : "TEXT"}</span>}>
        <p role="status" aria-live="polite" className="mb-4 text-sm text-muted-foreground">{status}</p>
        {question && <><p className="mb-3 text-xs tracking-wide text-primary uppercase">{question.topic}</p><h2 className="font-display mb-6 text-xl leading-relaxed font-medium md:text-2xl">{question.text}</h2>
          {mode === "text" ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (textCanSubmit) void active.current?.submit(answer); }}>
            <Label htmlFor="interview-answer">Your answer</Label><Textarea id="interview-answer" value={answer} onChange={event => setAnswer(event.target.value)} maxLength={12000} rows={7} disabled={phase !== "answering"} placeholder="Explain your approach and use examples from your experience…" className="resize-y bg-background/40" />
            <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{answer.length.toLocaleString()} / 12,000 characters</span><Button disabled={!textCanSubmit} type="submit">{phase === "evaluating" ? "Reviewing answer…" : "Submit answer"}<ArrowRight /></Button></div>
          </form> : <div className="space-y-4"><div className="flex items-center gap-3 text-sm"><Mic className="size-4 text-primary" /><span>{phase === "listening" ? "Microphone listening" : "Listening is paused while your interviewer speaks or reviews your answer."}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: phase === "listening" ? Math.max(2, Math.min(100, level * 100)) + "%" : "0%" }} /></div><div className="min-h-28 rounded-xl border border-border bg-background/40 p-4 text-sm leading-relaxed whitespace-pre-wrap" role="log" aria-label="Your live answer" aria-live="polite">{transcript || "Your transcript will appear here as you speak."}</div></div>}
        </>}
        <div className="mt-6 border-t border-border pt-5"><Button variant="outline" onClick={() => void active.current?.stop()}><Square />End interview</Button></div>
      </SectionCard>}

      {phase === "complete" && <SectionCard title="Interview complete" icon={<Check />}><p className="mb-5 text-sm text-muted-foreground">Your answers are saved. Review your strengths, improvement areas, and next steps in your report.</p><div className="flex flex-wrap gap-3"><Button asChild><Link to={"/app/reports/" + encodeURIComponent(sessionId)}>View interview report <ArrowRight /></Link></Button><Button variant="outline" onClick={() => setPhase("idle")}><RefreshCw />Set up another interview</Button></div></SectionCard>}
      {phase === "ended" && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
      {sessionId && <div className="rounded-xl border border-border bg-card/30 p-4"><p className="mb-1 text-xs text-muted-foreground">Session ID · save this to reopen your report while the backend is running.</p><code className="break-all text-xs">{sessionId}</code>{!running && phase !== "complete" && <Link className="mt-3 block text-sm text-primary hover:underline" to={"/app/reports/" + encodeURIComponent(sessionId)}>View saved interview report →</Link>}</div>}
      <p className="text-xs text-muted-foreground">Your backend evaluates submitted answers. Scores and feedback stay in the report, so you can focus on the conversation.</p>
    </div>
  );
}
