import { useRef, useState, type DragEvent } from "react";
import { FileText, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import { validateResumeFile } from "../_lib/validate-file.ts";

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type Props = {
  file: File | null;
  disabled?: boolean;
  onFile: (file: File | null, error: string | null) => void;
};

export default function ResumeDropzone({ file, disabled, onFile }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    onFile(picked, validateResumeFile(picked));
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) pick(event.dataTransfer.files[0]);
  };

  if (file) {
    return (
      <div className="flex items-center gap-4 rounded-xl border border-border bg-background/40 p-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileText className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          disabled={disabled}
          onClick={() => onFile(null, null)}
          aria-label="Remove file"
        >
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !disabled) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "group relative flex cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-dashed border-border bg-background/30 px-6 py-12 text-center transition-colors outline-none hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:ring-2 focus-visible:ring-ring",
        dragging && "border-primary/60 bg-primary/[0.06]",
      )}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,oklch(0.8_0.115_220/0.08),transparent_65%)] opacity-0 transition-opacity group-hover:opacity-100" />
      <div className="relative flex size-12 items-center justify-center rounded-full border border-border bg-card text-primary">
        <UploadCloud className="size-5" />
      </div>
      <div className="relative space-y-1">
        <p className="text-sm font-medium">
          Drop your resume here, or <span className="text-primary">browse</span>
        </p>
        <p className="text-xs text-muted-foreground">PDF or DOCX, up to 10 MB</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        aria-label="Resume file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
