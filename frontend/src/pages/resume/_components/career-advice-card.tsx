import { Sparkles } from "lucide-react";

type Props = { advice?: string | null; status?: string };

export default function CareerAdviceCard({ advice, status }: Props) {
  const hasAdvice = typeof advice === "string" && advice.trim().length > 0;
  const degraded = status && !["success", "ok", "generated", "completed"].includes(status.toLowerCase());

  return (
    <section className="relative overflow-hidden rounded-2xl border border-chart-2/25 bg-[linear-gradient(135deg,oklch(0.68_0.16_285/0.10),transparent_55%),var(--card)] p-5 md:p-6">
      <div className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-chart-2/15 blur-3xl" />
      <header className="relative mb-4 flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-chart-2/15 text-chart-2">
          <Sparkles className="size-4" />
        </span>
        <h3 className="font-display text-base font-semibold tracking-tight">AI career advice</h3>
        {status && (
          <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
            {status.replace(/_/g, " ")}
          </span>
        )}
      </header>
      {hasAdvice ? (
        <p className="relative text-sm leading-relaxed whitespace-pre-line text-foreground/90">{advice}</p>
      ) : (
        <p className="relative text-sm text-muted-foreground">
          {degraded
            ? "AI career advice is unavailable right now. Your match results above are still valid."
            : "No career advice was returned for this analysis."}
        </p>
      )}
    </section>
  );
}
