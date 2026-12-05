import { Chapter, ChapterCopy, GlassPanel } from "./chapter.tsx";

const LEGEND = [
  { label: "Strong evidence", detail: "closer orbit, larger node", dot: "size-3 bg-[oklch(0.93_0.03_230)] shadow-[0_0_10px_oklch(0.9_0.05_220)]" },
  { label: "Limited evidence", detail: "farther orbit, smaller node", dot: "size-2 bg-[oklch(0.68_0.16_285)]" },
];

export function GalaxyChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <Chapter id="galaxy" register={register} heightClass="h-[200vh]">
      {() => (
        <GlassPanel>
          <ChapterCopy
            index="03"
            eyebrow="Skill Galaxy"
            title="Every skill finds its orbit."
            body="Skills orbit your Career Core by how much evidence supports them. Proven skills pull in close. Unverified ones drift at the edge until you back them up."
          >
            <div className="mt-8 space-y-3">
              {LEGEND.map((l) => (
                <div key={l.label} className="flex items-center gap-3 text-sm">
                  <span className="flex size-4 items-center justify-center">
                    <span className={`rounded-full ${l.dot}`} />
                  </span>
                  <span className="text-foreground">{l.label}</span>
                  <span className="text-muted-foreground">{l.detail}</span>
                </div>
              ))}
            </div>
          </ChapterCopy>
        </GlassPanel>
      )}
    </Chapter>
  );
}

export function GitHubChapter({ register }: { register: (el: HTMLElement | null) => void }) {
  return (
    <Chapter id="github" register={register} heightClass="h-[200vh]" align="right">
      {() => (
        <GlassPanel>
          <ChapterCopy
            index="04"
            eyebrow="GitHub Evidence"
            title="Real code, verified as evidence."
            body="CareerGraph analyzes your public repositories and links real project work back to the skills it demonstrates."
          >
            <p className="mt-6 border-l border-[oklch(0.78_0.12_175/0.5)] pl-4 text-sm leading-relaxed text-muted-foreground">
              Missing GitHub evidence never means you lack a skill. It only means no supporting evidence
              was found in the analyzed public repositories.
            </p>
          </ChapterCopy>
        </GlassPanel>
      )}
    </Chapter>
  );
}
