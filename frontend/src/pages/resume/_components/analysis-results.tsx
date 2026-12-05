import { useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { MessagesSquare, Mic, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import type { ResumeAnalysis } from "@/lib/api/types.ts";
import { normalizeRoadmap, normalizeSkills } from "../_lib/normalize.ts";
import MatchScore from "./match-score.tsx";
import { MatchedSkills, MissingSkills } from "./skill-lists.tsx";
import RoadmapTimeline from "./roadmap-timeline.tsx";
import CareerAdviceCard from "./career-advice-card.tsx";

type Props = { analysis: ResumeAnalysis; onReset: () => void };

export default function AnalysisResults({ analysis, onReset }: Props) {
  const matched = useMemo(() => normalizeSkills(analysis.matched_skills), [analysis.matched_skills]);
  const missing = useMemo(() => normalizeSkills(analysis.missing_skills), [analysis.missing_skills]);
  const roadmap = useMemo(() => normalizeRoadmap(analysis.learning_roadmap), [analysis.learning_roadmap]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="space-y-5"
    >
      <MatchScore
        score={analysis.match_score}
        matchedWeight={analysis.matched_weight}
        totalWeight={analysis.total_weight}
        targetRole={analysis.target_role}
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <MatchedSkills skills={matched} />
        <MissingSkills skills={missing} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <RoadmapTimeline steps={roadmap} />
        <div className="space-y-5">
          <CareerAdviceCard advice={analysis.career_advice} status={analysis.career_advice_status} />
          <div className="rounded-2xl border border-border bg-card/50 p-5">
            <p className="mb-3 text-sm font-medium">Next steps</p>
            <div className="grid gap-2">
              <Button asChild variant="secondary" className="justify-start">
                <Link to="/app/copilot">
                  <MessagesSquare /> Ask Career Copilot
                </Link>
              </Button>
              <Button asChild variant="secondary" className="justify-start">
                <Link to="/app/interview">
                  <Mic /> Practice an interview
                </Link>
              </Button>
              <Button variant="ghost" className="justify-start text-muted-foreground" onClick={onReset}>
                <RotateCcw /> Analyze another resume
              </Button>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
