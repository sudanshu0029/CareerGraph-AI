import { useEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SECTION, resetStory, story } from "../_scene/scene-state.ts";

gsap.registerPlugin(ScrollTrigger);

const STAGE_COUNT = 6;

/**
 * Converts page scroll into the shared story state using ScrollTrigger.
 * - enter: section top travelling from viewport bottom to top (transition into the chapter)
 * - local: progress through the section's sticky dwell range
 */
export function useStoryScroll(
  sectionRefs: RefObject<(HTMLElement | null)[]>,
  onStage: (stage: number) => void,
  reducedMotion: boolean,
) {
  useEffect(() => {
    story.reducedMotion = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    resetStory();
    const ctx = gsap.context(() => {
      const sections = sectionRefs.current ?? [];
      const recompute = () => {
        story.section = story.enter.reduce((sum, v, i) => (i === 0 ? sum : sum + v), 0);
      };
      sections.forEach((el, i) => {
        if (!el) return;
        if (i > 0) {
          ScrollTrigger.create({
            trigger: el,
            start: "top bottom",
            end: "top top",
            onUpdate: (self) => {
              story.enter[i] = self.progress;
              recompute();
            },
            onRefresh: (self) => {
              story.enter[i] = self.progress;
              recompute();
            },
          });
        }
        ScrollTrigger.create({
          trigger: el,
          start: "top top",
          end: "bottom bottom",
          onUpdate: (self) => {
            story.local[i] = self.progress;
            if (i === SECTION.interview) {
              const stage = Math.min(STAGE_COUNT - 1, Math.floor(self.progress * STAGE_COUNT));
              if (stage !== story.interviewStage) {
                story.interviewStage = stage;
                onStage(stage);
              }
            }
          },
        });
      });
    });
    return () => ctx.revert();
  }, [sectionRefs, onStage]);
}
