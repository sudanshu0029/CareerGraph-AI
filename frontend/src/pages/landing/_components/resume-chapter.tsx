import { motion, useTransform, type MotionValue } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Chapter, ChapterCopy, GlassPanel } from "./chapter.tsx";

const STEPS = ["Resume", "CareerGraph", "Skill Profile"];

function FlowStep({ label, index, progress }: { label: string; index: number; progress: MotionValue<number> }) {
  const start = 0.2 + index * 0.22;
  const opacity = useTransform(progress, [start, start + 0.12], [0.3, 1]);
  const glow = useTransform(progress, [start, start + 0.12], [0, 1]);
  return (
    <motion.div style={{ opacity }} className="relative">
      <motion.div
        style={{ opacity: glow }}
        className="absolute inset-0 rounded-full bg-primary/15 blur-md"
      />
      <div className="relative rounded-full border border-white/10 bg-card/70 px-3.5 py-1.5 font-mono text-xs text-foreground backdrop-blur-md">
        {label}
      </div>
    </motion.div>
  );
}

export default function ResumeChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <Chapter id="resume" register={register} heightClass="h-[220vh]">
      {(progress) => (
        <GlassPanel>
          <ChapterCopy
            index="01"
            eyebrow="Resume"
            title="Your resume becomes a living skill graph."
            body="CareerGraph reads your resume semantically, not by keyword. Every skill, project and tool is mapped into your Career Core."
          >
            <div className="mt-8 flex flex-wrap items-center gap-2">
              {STEPS.map((s, i) => (
                <div key={s} className="flex items-center gap-2">
                  <FlowStep label={s} index={i} progress={progress} />
                  {i < STEPS.length - 1 && <ArrowRight className="size-3.5 text-muted-foreground" />}
                </div>
              ))}
            </div>
          </ChapterCopy>
        </GlassPanel>
      )}
    </Chapter>
  );
}
