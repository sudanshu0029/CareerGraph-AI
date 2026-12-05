import type { ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

type Props = {
  title: string;
  icon?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** Glass card used for dashboard result sections. */
export default function SectionCard({ title, icon, aside, className, children }: Props) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card/50 p-5 md:p-6", className)}>
      <header className="mb-5 flex items-center gap-3">
        {icon && (
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4">
            {icon}
          </span>
        )}
        <h3 className="font-display text-base font-semibold tracking-tight">{title}</h3>
        {aside && <div className="ml-auto">{aside}</div>}
      </header>
      {children}
    </section>
  );
}
