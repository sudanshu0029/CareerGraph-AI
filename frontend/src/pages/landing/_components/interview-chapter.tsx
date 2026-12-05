import { motion, AnimatePresence } from "motion/react";
import { AudioLines, CheckCircle2, Cpu, Ear, Gauge, Moon } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { Chapter, ChapterCopy, GlassPanel } from "./chapter.tsx";

const INTERVIEW_STAGES = [
  { label: "Idle", icon: Moon, line: "The interviewer is ready when you are." },
  { label: "Speaking", icon: AudioLines, line: "Asking an adaptive question based on your profile." },
  { label: "Listening", icon: Ear, line: "Capturing your answer in real time." },
  { label: "Processing", icon: Cpu, line: "Understanding what you said." },
  { label: "Evaluating", icon: Gauge, line: "Scoring depth, clarity and structure on the backend." },
  { label: "Complete", icon: CheckCircle2, line: "A detailed interview report is ready." },
];

export default function InterviewChapter({
  register,
  stage,
}: {
  register: (el: HTMLElement | null) => void;
  stage: number;
}) {
  const active = INTERVIEW_STAGES[stage];
  return (
    <Chapter id="interview" register={register} heightClass="h-[320vh]">
      {() => (
        <GlassPanel>
          <ChapterCopy
            index="05"
            eyebrow="AI Interview"
            title="Your Career Core becomes the interviewer."
            body="Technical and HR interviews adapt to your answers in real time, by text or by voice. Every answer becomes interview evidence."
          >
            <div className="mt-8 grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-3">
              {INTERVIEW_STAGES.map((s, i) => (
                <div
                  key={s.label}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-[11px] transition-all duration-500",
                    i === stage
                      ? "border-primary/40 bg-primary/10 text-foreground shadow-[0_0_24px_-8px_oklch(0.8_0.115_220/0.8)]"
                      : i < stage
                        ? "border-white/[0.06] bg-white/[0.02] text-muted-foreground"
                        : "border-white/[0.04] text-muted-foreground/50",
                  )}
                >
                  <s.icon className={cn("size-4", i === stage && "text-primary")} />
                  {s.label}
                </div>
              ))}
            </div>
            <div className="mt-5 h-6 text-sm text-muted-foreground">
              <AnimatePresence mode="wait">
                <motion.p
                  key={active.label}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                >
                  {active.line}
                </motion.p>
              </AnimatePresence>
            </div>
          </ChapterCopy>
        </GlassPanel>
      )}
    </Chapter>
  );
}
