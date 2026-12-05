import { Link } from "react-router-dom";
import { motion, useTransform, type MotionValue } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Chapter } from "./chapter.tsx";

export function FusionChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <Chapter id="fusion" register={register} heightClass="h-[240vh]" align="top">
      {(progress) => <FusionCopy progress={progress} />}
    </Chapter>
  );
}

function FusionCopy({ progress }: { progress: MotionValue<number> }) {
  const revealOpacity = useTransform(progress, [0.55, 0.75], [0, 1]);
  const revealY = useTransform(progress, [0.55, 0.75], [20, 0]);
  return (
    <div className="flex w-full flex-col items-center text-center">
      <div className="max-w-lg">
        <div className="font-mono text-[11px] tracking-[0.2em] text-primary/90 uppercase">
          <span className="text-muted-foreground">06</span> &nbsp;Evidence Fusion
        </div>
        <p className="mt-3 text-sm text-muted-foreground md:text-base">
          Resume, GitHub and interview evidence converge into one profile.
        </p>
      </div>
      <motion.div style={{ opacity: revealOpacity, y: revealY }} className="mt-4 max-w-2xl">
        <h2 className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
          Evidence-Based{" "}
          <span className="font-serif font-normal tracking-normal text-primary italic">Career Intelligence</span>
        </h2>
      </motion.div>
    </div>
  );
}

export function CtaChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <section ref={register} id="cta" className="relative flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 text-center">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ amount: 0.5 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] as const }}
        >
          <h2 className="font-display text-4xl leading-[1.05] font-semibold tracking-[-0.03em] text-balance md:text-7xl">
            Build Evidence. Close Your Gaps.{" "}
            <span className="font-serif font-normal tracking-normal text-primary italic">Get Interview Ready.</span>
          </h2>
          <Button
            asChild
            size="lg"
            className="mt-10 h-13 rounded-full px-7 text-base shadow-[0_0_50px_-8px_oklch(0.8_0.115_220/0.9)]"
          >
            <Link to="/app/resume">
              Analyze My Career Profile
              <ArrowRight />
            </Link>
          </Button>
        </motion.div>
      </div>
      <footer className="border-t border-white/[0.06] bg-background/40 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-muted-foreground md:flex-row md:px-10">
          <span>&copy; {new Date().getFullYear()} CareerGraph AI. Evidence-based career intelligence.</span>
          <span>Resume &middot; GitHub &middot; Interviews</span>
        </div>
      </footer>
    </section>
  );
}
