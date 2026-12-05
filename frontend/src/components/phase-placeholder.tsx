import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { NAV_ITEMS } from "@/components/layout/nav-items.ts";

export default function PhasePlaceholder({ path }: { path: string }) {
  const item = NAV_ITEMS.find((i) => i.path === path);
  const Icon = item?.icon ?? Hourglass;

  return (
    <div className="mx-auto flex min-h-full max-w-5xl items-center px-4 py-16 md:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="w-full rounded-2xl border border-border bg-card/40 bg-[radial-gradient(ellipse_at_top,oklch(0.8_0.115_220/0.08),transparent_60%)]"
      >
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon" className="bg-primary/10 text-primary">
              <Icon />
            </EmptyMedia>
            <EmptyTitle className="font-display">{item?.label ?? "Coming soon"}</EmptyTitle>
            <EmptyDescription>
              Coming soon. Start with resume analysis to explore your skills and learning roadmap.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild size="sm" variant="secondary">
              <Link to="/app/resume">Analyze your resume</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </motion.div>
    </div>
  );
}
