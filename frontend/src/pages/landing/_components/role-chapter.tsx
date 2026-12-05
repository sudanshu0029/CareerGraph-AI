import { motion, useTransform, type MotionValue } from "motion/react";
import { cn } from "@/lib/utils.ts";
import { Chapter } from "./chapter.tsx";

// Illustrative example for the story only. Real matches come from /semantic-analyze.
const SKILLS = [
  { label: "Python", matched: true, y: 60 },
  { label: "Machine Learning", matched: true, y: 130 },
  { label: "PyTorch", matched: true, y: 200 },
  { label: "MLOps", matched: false, y: 270 },
  { label: "Docker", matched: false, y: 340 },
];
const CANDIDATE = { x: 110, y: 200 };
const SKILL_X = 400;
const ROLE = { x: 690, y: 200 };

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
};

function Link({ d, matched, progress, delay }: { d: string; matched: boolean; progress: MotionValue<number>; delay: number }) {
  const length = useTransform(progress, [0.15 + delay, 0.45 + delay], [0, 1]);
  const opacity = useTransform(progress, [0.15 + delay, 0.3 + delay], [0, 1]);
  if (matched) {
    return (
      <motion.path
        d={d}
        fill="none"
        stroke="oklch(0.8 0.115 220)"
        strokeWidth={1.6}
        vectorEffect="non-scaling-stroke"
        style={{ pathLength: length, opacity }}
      />
    );
  }
  return (
    <motion.path
      d={d}
      fill="none"
      stroke="oklch(0.68 0.16 285)"
      strokeWidth={1.4}
      strokeDasharray="5 7"
      vectorEffect="non-scaling-stroke"
      style={{ opacity }}
    />
  );
}

const pct = (v: number, total: number) => `${(v / total) * 100}%`;

function Node({ x, y, className, children }: { x: number; y: number; className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn("absolute -translate-x-1/2 -translate-y-1/2", className)}
      style={{ left: pct(x, 800), top: pct(y, 400) }}
    >
      {children}
    </div>
  );
}

export default function RoleChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <Chapter id="role" register={register} heightClass="h-[220vh]" align="center">
      {(progress) => (
        <div className="flex w-full flex-col items-center md:-translate-y-6">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ amount: 0.4 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] as const }}
            className="max-w-xl text-center"
          >
            <div className="font-mono text-[11px] tracking-[0.2em] text-primary/90 uppercase">
              <span className="text-muted-foreground">02</span> &nbsp;Role Matching
            </div>
            <h2 className="font-display mt-4 text-3xl leading-tight font-semibold tracking-tight text-balance md:text-5xl">
              See exactly where you meet the role, and where you don&apos;t.
            </h2>
          </motion.div>

          <div className="relative mt-8 aspect-[2/1] w-full max-w-3xl md:mt-12">
            <svg viewBox="0 0 800 400" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {SKILLS.map((s, i) => (
                <g key={s.label}>
                  {s.matched && (
                    <Link d={curve(CANDIDATE.x + 50, CANDIDATE.y, SKILL_X - 70, s.y)} matched progress={progress} delay={i * 0.04} />
                  )}
                  <Link d={curve(SKILL_X + 70, s.y, ROLE.x - 55, ROLE.y)} matched={s.matched} progress={progress} delay={0.12 + i * 0.04} />
                </g>
              ))}
            </svg>
            <Node x={CANDIDATE.x} y={CANDIDATE.y}>
              <div className="rounded-xl border border-white/10 bg-card/80 px-3 py-2 text-center backdrop-blur-md md:px-5 md:py-3">
                <div className="text-[9px] tracking-[0.18em] text-muted-foreground uppercase md:text-[10px]">You</div>
                <div className="font-display text-xs font-semibold md:text-base">Candidate</div>
              </div>
            </Node>
            {SKILLS.map((s) => (
              <Node key={s.label} x={SKILL_X} y={s.y}>
                <div
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] whitespace-nowrap backdrop-blur-md md:px-3.5 md:py-1.5 md:text-sm",
                    s.matched
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-dashed border-[oklch(0.68_0.16_285/0.6)] bg-background/60 text-muted-foreground",
                  )}
                >
                  {s.label}
                </div>
              </Node>
            ))}
            <Node x={ROLE.x} y={ROLE.y}>
              <div className="rounded-xl border border-primary/30 bg-card/80 px-3 py-2 text-center shadow-[0_0_40px_-10px_oklch(0.8_0.115_220/0.6)] backdrop-blur-md md:px-5 md:py-3">
                <div className="text-[9px] tracking-[0.18em] text-muted-foreground uppercase md:text-[10px]">Target role</div>
                <div className="font-display text-xs font-semibold md:text-base">AI Engineer</div>
              </div>
            </Node>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <span className="h-px w-6 bg-primary" /> Matched skill
            </span>
            <span className="flex items-center gap-2">
              <span className="w-6 border-t border-dashed border-[oklch(0.68_0.16_285)]" /> Skill gap
            </span>
            <span className="opacity-60">Illustrative example</span>
          </div>
        </div>
      )}
    </Chapter>
  );
}
