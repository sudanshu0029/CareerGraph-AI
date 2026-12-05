import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, ChevronDown, Compass } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";

const EASE = [0.22, 1, 0.36, 1] as const;

const reveal = (delay: number) => ({
  initial: { opacity: 0, y: 24, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 1, delay, ease: EASE },
});

export default function HeroSection({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <section ref={register} id="top" className="relative flex h-dvh items-end pb-24 md:items-center md:pb-0">
      <div className="mx-auto w-full max-w-7xl px-5 md:px-10">
        <div className="max-w-2xl">
          <motion.div
            {...reveal(0.1)}
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-muted-foreground backdrop-blur-md"
          >
            <span className="size-1.5 rounded-full bg-primary shadow-[0_0_8px_oklch(0.8_0.115_220)]" />
            CareerGraph AI
          </motion.div>
          <motion.h1
            {...reveal(0.25)}
            className="font-display mt-6 text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.03em] text-balance md:text-7xl"
          >
            From Skills to{" "}
            <span className="font-serif font-normal tracking-normal text-primary italic">Evidence.</span>
            <br />
            From Gaps to{" "}
            <span className="font-serif font-normal tracking-normal text-[oklch(0.78_0.12_285)] italic">Growth.</span>
          </motion.h1>
          <motion.p
            {...reveal(0.45)}
            className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground md:text-lg"
          >
            AI-powered career intelligence that analyzes your resume, verifies real project evidence, and
            prepares you through adaptive interviews.
          </motion.p>
          <motion.div {...reveal(0.6)} className="mt-9 flex flex-wrap items-center gap-3">
            <Button
              asChild
              size="lg"
              className="h-12 rounded-full px-6 text-[15px] shadow-[0_0_40px_-8px_oklch(0.8_0.115_220/0.8)]"
            >
              <Link to="/app/resume">
                Analyze My Resume
                <ArrowRight />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="ghost"
              className="h-12 rounded-full border border-white/10 bg-white/[0.03] px-6 text-[15px] backdrop-blur-md hover:bg-white/[0.07]"
            >
              <Link to="/app">
                <Compass />
                Explore Platform
              </Link>
            </Button>
          </motion.div>
        </div>
      </div>
      <motion.a
        href="#resume"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.2, duration: 1 }}
        className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 cursor-pointer flex-col items-center gap-2 text-[11px] tracking-[0.25em] text-muted-foreground uppercase md:flex"
      >
        Scroll
        <motion.span
          animate={{ y: [0, 6, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
        >
          <ChevronDown className="size-4" />
        </motion.span>
      </motion.a>
    </section>
  );
}
