import { motion } from "motion/react";
import { toPercent } from "../_lib/normalize.ts";

type Props = {
  score: unknown;
  matchedWeight?: number;
  totalWeight?: number;
  targetRole?: string;
};

const SIZE = 220;
const STROKE = 10;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function readinessLabel(pct: number) {
  if (pct >= 75) return "Strong alignment";
  if (pct >= 50) return "Partial alignment";
  return "Early alignment";
}

export default function MatchScore({ score, matchedWeight, totalWeight, targetRole }: Props) {
  const pct = toPercent(score);

  return (
    <div className="relative flex flex-col items-center gap-6 overflow-hidden rounded-2xl border border-border bg-card/50 p-6 md:flex-row md:items-center md:gap-10 md:p-8">
      <div className="pointer-events-none absolute -left-20 top-1/2 size-80 -translate-y-1/2 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} className="-rotate-90">
          <defs>
            <linearGradient id="match-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" />
              <stop offset="100%" stopColor="var(--chart-2)" />
            </linearGradient>
          </defs>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--border)" strokeWidth={STROKE} />
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS - 18}
            fill="none"
            stroke="var(--border)"
            strokeWidth={1}
            strokeDasharray="2 6"
          />
          {pct !== null && (
            <motion.circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke="url(#match-gradient)"
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              initial={{ strokeDashoffset: CIRCUMFERENCE }}
              animate={{ strokeDashoffset: CIRCUMFERENCE * (1 - pct / 100) }}
              transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] as const }}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-5xl font-semibold tracking-tight tabular-nums">
            {pct === null ? "--" : Math.round(pct)}
            {pct !== null && <span className="text-2xl text-muted-foreground">%</span>}
          </span>
          <span className="mt-1 text-[11px] tracking-[0.16em] text-muted-foreground uppercase">Role match</span>
        </div>
      </div>

      <div className="relative min-w-0 flex-1 space-y-4 text-center md:text-left">
        <div className="space-y-1">
          <p className="text-xs tracking-[0.16em] text-primary uppercase">Target role</p>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            {targetRole || "Not specified"}
          </h2>
        </div>
        {pct !== null ? (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{readinessLabel(pct)}.</span> Role Match Score
            measures alignment with the target role.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">The backend did not return a match score.</p>
        )}
        {typeof matchedWeight === "number" && typeof totalWeight === "number" && totalWeight > 0 && (
          <div className="inline-flex items-center gap-3 rounded-lg border border-border bg-background/40 px-3 py-2 text-xs">
            <span className="text-muted-foreground">Weighted skill coverage</span>
            <span className="font-mono text-foreground tabular-nums">
              {matchedWeight} / {totalWeight}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
