import { cn } from "@/lib/utils.ts";

/** CareerGraph mark: a faceted core with an orbit, rendered with lucide-free primitives. */
export default function Logo({ className, showText = true }: { className?: string; showText?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="relative size-8 shrink-0">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_30%,oklch(0.88_0.09_215),oklch(0.55_0.16_275)_70%)] shadow-[0_0_20px_-4px_oklch(0.75_0.13_225/0.7)]" />
        <div className="absolute inset-[-3px] rotate-[-25deg] rounded-full border border-primary/40 [transform:rotateX(65deg)]" />
        <div className="absolute inset-[9px] rounded-full bg-background/60 ring-1 ring-white/30" />
      </div>
      {showText && (
        <span className="font-display text-[15px] font-semibold tracking-tight text-foreground">
          CareerGraph<span className="text-primary"> AI</span>
        </span>
      )}
    </div>
  );
}
