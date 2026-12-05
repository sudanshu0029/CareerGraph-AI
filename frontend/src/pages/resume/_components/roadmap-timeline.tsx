import { motion } from "motion/react";
import { Route } from "lucide-react";
import SectionCard from "@/components/section-card.tsx";
import type { NormalizedRoadmapStep } from "../_lib/normalize.ts";

export default function RoadmapTimeline({ steps }: { steps: NormalizedRoadmapStep[] }) {
  return (
    <SectionCard title="Learning roadmap" icon={<Route />}>
      {steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">The backend did not return a learning roadmap.</p>
      ) : (
        <ol className="relative space-y-6">
          <span aria-hidden className="absolute top-2 bottom-2 left-[15px] w-px bg-gradient-to-b from-primary/50 via-border to-transparent" />
          {steps.map((step, i) => (
            <motion.li
              key={`${step.title}-${i}`}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: Math.min(i * 0.06, 0.6), duration: 0.35, ease: "easeOut" }}
              className="relative flex gap-4"
            >
              <span className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-card font-mono text-xs text-primary">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0 flex-1 space-y-1.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{step.title}</p>
                  {step.skill && (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                      {step.skill}
                    </span>
                  )}
                  {step.priority && (
                    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {step.priority} priority
                    </span>
                  )}
                </div>
                {step.description && (
                  <p className="text-sm leading-relaxed text-muted-foreground">{step.description}</p>
                )}
                {step.extras.map((extra) => (
                  <p key={extra.label} className="text-xs text-muted-foreground">
                    <span className="text-foreground/80">{extra.label}:</span> {extra.value}
                  </p>
                ))}
                {step.resources.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5 pt-1">
                    {step.resources.map((r) => (
                      <li key={r} className="max-w-full truncate rounded-md border border-border bg-background/40 px-2 py-0.5 text-xs text-muted-foreground">
                        {r}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </motion.li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
