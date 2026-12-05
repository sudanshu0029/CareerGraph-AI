import { QueryClientProvider } from "./query-client.tsx";
import { Toaster } from "../ui/sonner.tsx";
import { TooltipProvider } from "../ui/tooltip.tsx";
import { MotionConfig } from "motion/react";

// CareerGraph ships a single dark appearance, so no theme provider is mounted.
export function DefaultProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider>
      <MotionConfig reducedMotion="user">
        <TooltipProvider>
            <Toaster theme="dark" />
            {children}
        </TooltipProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
