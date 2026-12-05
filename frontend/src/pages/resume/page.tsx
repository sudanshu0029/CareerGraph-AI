import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FileSearch } from "lucide-react";
import ApiErrorNotice from "@/components/api-error-notice.tsx";
import { analyzeResume } from "@/lib/api/index.ts";
import { ApiError } from "@/lib/api/client.ts";
import { useCareerStore } from "@/lib/store.ts";
import AnalyzeForm from "./_components/analyze-form.tsx";
import AnalysisProgress from "./_components/analysis-progress.tsx";
import AnalysisResults from "./_components/analysis-results.tsx";

type Phase = { kind: "form" } | { kind: "loading" } | { kind: "error"; error: unknown };

export default function ResumePage() {
  const analysis = useCareerStore((s) => s.resumeAnalysis);
  const targetRole = useCareerStore((s) => s.targetRole);
  const setResumeAnalysis = useCareerStore((s) => s.setResumeAnalysis);
  const setTargetRole = useCareerStore((s) => s.setTargetRole);
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [showForm, setShowForm] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const run = async (file: File, role: string) => {
    if (request.current && !request.current.signal.aborted) return;
    const controller = new AbortController();
    request.current = controller;
    setPhase({ kind: "loading" });
    setTargetRole(role);
    try {
      const result = await analyzeResume(file, role, controller.signal);
      if (controller.signal.aborted) return;
      // Keep the role the user chose if the backend doesn't echo it back.
      setResumeAnalysis({ ...result, target_role: result.target_role ?? role });
      setShowForm(false);
      setPhase({ kind: "form" });
      toast.success("Resume analyzed");
    } catch (error) {
      if (controller.signal.aborted) return;
      setPhase({ kind: "error", error });
      if (!(error instanceof ApiError)) toast.error("Analysis failed");
    } finally {
      if (request.current === controller) request.current = null;
    }
  };

  const showResults = analysis && !showForm && phase.kind === "form";

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 md:px-8 md:py-10">
      <header className="space-y-2">
        <p className="flex items-center gap-2 text-xs tracking-[0.16em] text-primary uppercase">
          <FileSearch className="size-3.5" /> Resume analysis
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-balance md:text-4xl">
          {showResults ? "Your role-match analysis" : "Map your resume to a target role"}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground md:text-base">
          CareerGraph reads your resume, detects your skills and compares them semantically with the role you're aiming for.
        </p>
      </header>

      {showResults ? (
        <AnalysisResults analysis={analysis} onReset={() => setShowForm(true)} />
      ) : phase.kind === "loading" ? (
        <AnalysisProgress />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-4">
            {phase.kind === "error" && <ApiErrorNotice error={phase.error} />}
            <AnalyzeForm initialRole={targetRole} submitting={false} onSubmit={run} />
            {analysis && (
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="cursor-pointer text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Back to your last analysis
              </button>
            )}
          </div>
          <HowItWorks />
        </div>
      )}
    </div>
  );
}

const STEPS = [
  { title: "Upload", body: "A PDF or DOCX resume, processed by your backend and its configured AI services." },
  { title: "Match", body: "Skills are compared semantically and weighted for the target role." },
  { title: "Plan", body: "Missing skills become a prioritized, step-by-step learning roadmap." },
];

function HowItWorks() {
  return (
    <aside className="relative overflow-hidden rounded-2xl border border-border bg-[radial-gradient(ellipse_at_top_right,oklch(0.8_0.115_220/0.10),transparent_60%)] p-6 md:p-7">
      <p className="mb-6 text-xs tracking-[0.16em] text-muted-foreground uppercase">How it works</p>
      <ol className="space-y-6">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4">
            <span className="font-mono text-xs text-primary">{String(i + 1).padStart(2, "0")}</span>
            <div className="space-y-1">
              <p className="font-display font-medium">{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
        Role Match Score measures alignment with the target role.
      </p>
    </aside>
  );
}
