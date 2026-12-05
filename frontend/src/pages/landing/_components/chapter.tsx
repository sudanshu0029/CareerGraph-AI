import { useRef, type ReactNode } from "react";
import { motion, useScroll, type MotionValue } from "motion/react";
import { cn } from "@/lib/utils.ts";

type ChapterProps = {
  id: string;
  register: (el: HTMLElement | null) => void;
  /** Total scroll length of the chapter; content stays pinned while it scrolls. */
  heightClass: string;
  align?: "left" | "right" | "center" | "top";
  children: (progress: MotionValue<number>) => ReactNode;
};

/** A pinned story chapter. Its scroll range drives both the 3D scene and DOM reveals. */
export function Chapter({ id, register, heightClass, align = "left", children }: ChapterProps) {
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });

  return (
    <section
      id={id}
      ref={(el) => {
        ref.current = el;
        register(el);
      }}
      className={cn("relative", heightClass)}
    >
      <div
        className={cn(
          "sticky top-0 flex h-dvh overflow-hidden",
          align === "top" ? "items-end pb-14 md:items-start md:pt-28 md:pb-0" : "items-end pb-14 md:items-center md:pb-0",
          align === "center" && "items-center",
        )}
      >
        <div
          className={cn(
            "mx-auto flex w-full max-w-7xl px-5 md:px-10",
            align === "right" && "md:justify-end",
            (align === "center" || align === "top") && "justify-center",
          )}
        >
          {children(scrollYProgress)}
        </div>
      </div>
    </section>
  );
}

type ChapterCopyProps = {
  index: string;
  eyebrow: string;
  title: ReactNode;
  body: ReactNode;
  className?: string;
  children?: ReactNode;
};

export function ChapterCopy({ index, eyebrow, title, body, className, children }: ChapterCopyProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ amount: 0.4 }}
      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] as const }}
      className={cn("w-full max-w-md", className)}
    >
      <div className="flex items-center gap-3 font-mono text-[11px] tracking-[0.2em] text-primary/90 uppercase">
        <span className="text-muted-foreground">{index}</span>
        <span className="h-px w-8 bg-primary/40" />
        {eyebrow}
      </div>
      <h2 className="font-display mt-5 text-3xl leading-[1.08] font-semibold tracking-tight text-balance md:text-5xl">
        {title}
      </h2>
      <p className="mt-5 text-[15px] leading-relaxed text-muted-foreground md:text-base">{body}</p>
      {children}
    </motion.div>
  );
}

/** Frosted surface used behind copy on small screens so text stays readable over 3D. */
export function GlassPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-white/[0.06] bg-background/55 p-5 backdrop-blur-xl md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none",
        className,
      )}
    >
      {children}
    </div>
  );
}
