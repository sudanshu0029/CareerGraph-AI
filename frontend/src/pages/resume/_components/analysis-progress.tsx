import { motion } from "motion/react";
import { Spinner } from "@/components/ui/spinner.tsx";

export default function AnalysisProgress() {
  return (
    <div role="status" aria-live="polite" className="relative overflow-hidden rounded-2xl border border-border bg-card/50 p-8 md:p-10">
      <motion.div aria-hidden className="absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
        animate={{ opacity: [0.4, 0.8, 0.4] }} transition={{ duration: 3, repeat: Infinity }} />
      <div className="relative mx-auto flex max-w-sm flex-col items-center gap-6 text-center">
        <div className="flex size-16 items-center justify-center rounded-full border border-primary/30 bg-primary/5">
          <Spinner className="size-6 text-primary" />
        </div>
        <h2 className="font-display text-lg font-medium">Analyzing your resume…</h2>
        <p className="text-sm text-muted-foreground">Comparing skills with your target role and preparing your learning roadmap.</p>
        <p className="text-xs text-muted-foreground">Waiting for your results. This can take up to a minute.</p>
      </div>
    </div>
  );
}
