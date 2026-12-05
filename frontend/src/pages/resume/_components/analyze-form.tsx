import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import ApiErrorNotice from "@/components/api-error-notice.tsx";
import { getInterviewProfile } from "@/lib/api/index.ts";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import ResumeDropzone from "./resume-dropzone.tsx";

type Props = {
  initialRole: string;
  submitting: boolean;
  onSubmit: (file: File, role: string) => void;
};

export default function AnalyzeForm({ initialRole, submitting, onSubmit }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [role, setRole] = useState(initialRole);
  const profileQuery = useQuery({
    queryKey: ["interview-profile"],
    queryFn: ({ signal }) => getInterviewProfile(signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const roles = profileQuery.data?.available_roles ?? [];
  const trimmedRole = roles.includes(role) ? role : "";
  const canSubmit = !!file && !fileError && trimmedRole.length >= 2 && !submitting;

  return (
    <form
      className="space-y-6 rounded-2xl border border-border bg-card/50 p-5 md:p-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (file && canSubmit) onSubmit(file, trimmedRole);
      }}
    >
      <div className="space-y-2.5">
        <Label className="text-sm">Resume</Label>
        <ResumeDropzone
          file={file}
          disabled={submitting}
          onFile={(f, err) => {
            setFile(err ? null : f);
            setFileError(err);
          }}
        />
        {fileError && <p className="text-xs text-destructive">{fileError}</p>}
      </div>

      <div className="space-y-2.5">
        <Label htmlFor="target-role" className="text-sm">
          Target role
        </Label>
        <select
          id="target-role"
          value={trimmedRole}
          required
          disabled={submitting || profileQuery.isFetching || !roles.length}
          onChange={(e) => setRole(e.target.value)}
          className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <option value="">{profileQuery.isFetching ? "Loading supported roles…" : "Choose a target role"}</option>
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {profileQuery.isError && <ApiErrorNotice error={profileQuery.error} onRetry={() => void profileQuery.refetch()} />}
        <div className="flex flex-wrap gap-1.5">
          {roles.map((r) => (
            <button
              key={r}
              type="button"
              disabled={submitting}
              onClick={() => setRole(r)}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                trimmedRole.toLowerCase() === r.toLowerCase()
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-primary/30 hover:text-foreground",
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <Button type="submit" size="lg" disabled={!canSubmit} className="w-full">
        Analyze resume <ArrowRight />
      </Button>
    </form>
  );
}
