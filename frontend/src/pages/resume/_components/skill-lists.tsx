import { motion } from "motion/react";
import { CircleCheck, CircleDashed } from "lucide-react";
import SectionCard from "@/components/section-card.tsx";
import { cn } from "@/lib/utils.ts";
import type { NormalizedSkill, Priority } from "../_lib/normalize.ts";

const PRIORITY_STYLES: Record<Priority, string> = {
  High: "border-destructive/30 bg-destructive/10 text-destructive",
  Medium: "border-chart-4/30 bg-chart-4/10 text-chart-4",
  Low: "border-border bg-secondary text-muted-foreground",
};
const PRIORITY_ORDER: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };

export function MatchedSkills({ skills }: { skills: NormalizedSkill[] }) {
  return (
    <SectionCard
      title="Matched skills"
      icon={<CircleCheck />}
      aside={<span className="font-mono text-xs text-muted-foreground">{skills.length}</span>}
    >
      {skills.length === 0 ? (
        <p className="text-sm text-muted-foreground">No matched skills were detected for this role.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {skills.map((s, i) => (
            <motion.span
              key={s.name}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: Math.min(i * 0.03, 0.6), duration: 0.3, ease: "easeOut" }}
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/[0.08] px-3 py-1 text-sm text-foreground"
            >
              <span className="size-1.5 rounded-full bg-primary" />
              {s.name}
            </motion.span>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function MissingSkills({ skills }: { skills: NormalizedSkill[] }) {
  const sorted = [...skills].sort(
    (a, b) =>
      (a.priority ? PRIORITY_ORDER[a.priority] : 3) - (b.priority ? PRIORITY_ORDER[b.priority] : 3) ||
      (b.weight ?? 0) - (a.weight ?? 0),
  );
  const derived = sorted.some((s) => s.prioritySource === "weight");

  return (
    <SectionCard
      title="Missing skills"
      icon={<CircleDashed />}
      aside={<span className="font-mono text-xs text-muted-foreground">{skills.length}</span>}
    >
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">No missing skills were reported for this role.</p>
      ) : (
        <ul className="divide-y divide-border">
          {sorted.map((s) => (
            <li key={s.name} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="size-2 shrink-0 rounded-full border border-dashed border-muted-foreground/60" />
              <span className="min-w-0 flex-1 truncate text-sm">{s.name}</span>
              {typeof s.weight === "number" && (
                <span className="font-mono text-xs text-muted-foreground tabular-nums">w {s.weight}</span>
              )}
              {s.priority && (
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                    PRIORITY_STYLES[s.priority],
                  )}
                >
                  {s.priority}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {derived && (
        <p className="mt-4 text-xs text-muted-foreground">
          Priority is based on each skill's weight for the target role.
        </p>
      )}
    </SectionCard>
  );
}
