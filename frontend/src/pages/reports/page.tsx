import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChartNoAxesCombined, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import ApiErrorNotice from "@/components/api-error-notice.tsx";
import SectionCard from "@/components/section-card.tsx";
import { getInterviewReport } from "@/lib/api/index.ts";
import { useCareerStore } from "@/lib/store.ts";

export default function ReportsPage() {
  const { sessionId: routeId } = useParams();
  const savedId = useCareerStore(state => state.interviewSessionId);
  const sessionId = routeId || savedId || "";
  const [input, setInput] = useState(sessionId);
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["interview-report", sessionId],
    queryFn: ({ signal }) => getInterviewReport(sessionId, signal),
    enabled: !!sessionId,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const report = query.data;

  return <div className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 md:px-8 md:py-10">
    <header className="space-y-2"><p className="flex items-center gap-2 text-xs tracking-[0.16em] text-primary uppercase"><ChartNoAxesCombined className="size-3.5" /> Interview reports</p><h1 className="font-display text-3xl font-semibold tracking-tight md:text-4xl">Turn practice into progress.</h1><p className="text-sm text-muted-foreground">Review feedback saved by your interviewer. A partial report includes only submitted answers.</p></header>
    <SectionCard title="Find your report"><form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); navigate("/app/reports/" + encodeURIComponent(input.trim())); if (input.trim() === sessionId) void query.refetch(); }}><div className="min-w-0 flex-1 space-y-2"><Label htmlFor="report-session">Interview session ID</Label><Input id="report-session" required maxLength={100} value={input} onChange={event => setInput(event.target.value)} placeholder="Paste a session ID" /></div><Button disabled={!input.trim() || query.isFetching}>Load report <ArrowRight /></Button></form><p className="mt-3 text-xs text-muted-foreground">Reports remain available while the same backend process is running.</p></SectionCard>
    {query.isFetching && <p role="status" className="text-sm text-muted-foreground">Loading your interview report…</p>}
    {query.isError && <ApiErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
    {!sessionId && <SectionCard title="Your first report starts with practice"><p className="mb-4 text-sm text-muted-foreground">Complete an interview or enter a saved session ID above.</p><Button asChild><Link to="/app/interview">Practice an interview <ArrowRight /></Link></Button></SectionCard>}
    {report && <>
      <SectionCard title={report.status === "completed" ? "Your interview results" : "Partial interview report"} aside={<Button variant="ghost" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw />Refresh</Button>}>
        <div className="flex flex-wrap items-center justify-between gap-6"><div><p className="mb-2 text-xs tracking-wide text-primary uppercase">{report.interview_type === "hr" ? "HR / Behavioral" : "Technical"}</p><h2 className="font-display text-2xl font-semibold">{report.target_role}</h2><p className="mt-2 text-sm text-muted-foreground">{report.questions_answered ?? 0} of {report.question_count ?? "—"} questions answered</p>{report.readiness_level && <p className="mt-3 text-sm">{report.readiness_level}</p>}</div>{typeof report.percentage === "number" && <div className="font-display text-5xl font-semibold text-primary">{report.percentage}<span className="text-2xl text-muted-foreground">%</span></div>}</div>
        {report.message && <p className="mt-4 text-sm text-muted-foreground">{report.message}</p>}
        <p className="mt-5 break-all font-mono text-xs text-muted-foreground">Session: {report.session_id}</p>
      </SectionCard>
      {report.dimension_scores && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries(report.dimension_scores).map(([dimension, score]) => <div key={dimension} className="rounded-xl border border-border bg-card/50 p-4"><strong className="text-2xl font-semibold text-primary">{score}<span className="text-xs text-muted-foreground"> / 10</span></strong><p className="mt-2 text-xs text-muted-foreground capitalize">{dimension.replaceAll("_", " ")}</p></div>)}</div>}
      {!!report.questions_answered && <div className="grid gap-5 lg:grid-cols-3">{([
        ["Strengths", report.strengths], ["Areas for improvement", report.areas_for_improvement], ["Recommended next steps", report.recommendations],
      ] as const).map(([title, items]) => <SectionCard key={title} title={title}>{items?.length ? <ul className="space-y-3 text-sm leading-relaxed text-muted-foreground">{items.map((item, index) => <li key={index}>• {item}</li>)}</ul> : <p className="text-sm text-muted-foreground">No feedback returned yet.</p>}</SectionCard>)}</div>}
      {!!report.history?.length && <SectionCard title="Question-by-question feedback"><div className="space-y-4">{report.history.map((item, index) => <details key={index} className="rounded-xl border border-border bg-background/30 p-4"><summary className="cursor-pointer text-sm font-medium leading-relaxed">{index + 1}. {item.question}</summary><div className="mt-4 space-y-4 text-sm leading-relaxed"><div><h3 className="mb-2 text-xs text-primary uppercase">Your answer</h3><p className="whitespace-pre-wrap text-muted-foreground">{item.answer}</p></div>{item.evaluation?.feedback && <div><h3 className="mb-2 text-xs text-primary uppercase">Feedback</h3><p className="text-muted-foreground">{item.evaluation.feedback}</p></div>}{typeof item.evaluation?.overall_score === "number" && <p>Score: {item.evaluation.overall_score} / 10</p>}</div></details>)}</div></SectionCard>}
      <Button asChild variant="outline"><Link to="/app/interview">Practice another interview <ArrowRight /></Link></Button>
    </>}
  </div>;
}
