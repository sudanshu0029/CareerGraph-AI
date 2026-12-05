import { AlertTriangle, ChevronDown, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { ApiError } from "@/lib/api/client.ts";
import { cn } from "@/lib/utils.ts";

type Props = {
  error: unknown;
  onRetry?: () => void;
  className?: string;
};

/** Friendly error card. Raw server detail is tucked behind a toggle, never a stack trace. */
export default function ApiErrorNotice({ error, onRetry, className }: Props) {
  const apiError = error instanceof ApiError ? error : null;
  const message = apiError?.message ?? "Something unexpected happened. Please try again.";

  return (
    <div
      role="alert"
      className={cn(
        "rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium text-foreground">{message}</p>
          {apiError?.detail && (
            <Collapsible>
              <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                Details
                <ChevronDown className="size-3 transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <p className="mt-2 rounded-md bg-background/60 p-2 font-mono text-xs break-words text-muted-foreground">
                  {apiError.status ? `${apiError.status} · ` : ""}
                  {apiError.detail}
                </p>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
        {onRetry && (
          <Button size="sm" variant="ghost" onClick={onRetry} className="shrink-0">
            <RotateCw /> Retry
          </Button>
        )}
      </div>
    </div>
  );
}
