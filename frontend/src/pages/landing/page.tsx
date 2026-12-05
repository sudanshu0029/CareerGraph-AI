import { Suspense, lazy, useCallback, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { SECTION } from "./_scene/scene-state.ts";
import { useStoryScroll } from "./_hooks/use-story-scroll.ts";
import { hasWebGL } from "./_lib/webgl.ts";
import CoreFallback from "./_components/core-fallback.tsx";
import LandingNav from "./_components/landing-nav.tsx";
import HeroSection from "./_components/hero-section.tsx";
import ResumeChapter from "./_components/resume-chapter.tsx";
import RoleChapter from "./_components/role-chapter.tsx";
import { GalaxyChapter, GitHubChapter } from "./_components/evidence-chapters.tsx";
import InterviewChapter from "./_components/interview-chapter.tsx";
import { CtaChapter, FusionChapter } from "./_components/fusion-cta.tsx";

const LandingScene = lazy(() => import("./_scene/landing-scene.tsx"));

export default function LandingPage() {
  const mobile = useIsMobile();
  const reducedMotion = useReducedMotion() ?? false;
  const [webgl] = useState(hasWebGL);
  const [stage, setStage] = useState(0);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);

  const register = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      sectionRefs.current[index] = el;
    },
    [],
  );

  useStoryScroll(sectionRefs, setStage, reducedMotion);

  return (
    <div className="relative bg-background text-foreground">
      {/* Atmosphere: layered gradients behind the persistent canvas */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_60%_at_70%_40%,oklch(0.28_0.08_262/0.55),transparent_70%),radial-gradient(ellipse_60%_50%_at_10%_90%,oklch(0.25_0.09_290/0.35),transparent_70%)]" />
      <div className="pointer-events-none fixed inset-0 opacity-[0.035] [background-image:linear-gradient(oklch(1_0_0)_1px,transparent_1px),linear-gradient(90deg,oklch(1_0_0)_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />

      <div className="pointer-events-none fixed inset-0">
        {webgl ? (
          <Suspense fallback={<CoreFallback />}>
            <LandingScene mobile={mobile} />
          </Suspense>
        ) : (
          <CoreFallback />
        )}
      </div>

      {/* Vignette keeps copy legible over the scene */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,oklch(0.11_0.012_265/0.8))]" />

      <LandingNav />

      <main className="relative z-10">
        <HeroSection register={register(SECTION.hero)} />
        <ResumeChapter register={register(SECTION.resume)} />
        <RoleChapter register={register(SECTION.role)} />
        <GalaxyChapter register={register(SECTION.galaxy)} />
        <GitHubChapter register={register(SECTION.github)} />
        <InterviewChapter register={register(SECTION.interview)} stage={stage} />
        <FusionChapter register={register(SECTION.fusion)} />
        <CtaChapter register={register(SECTION.cta)} />
      </main>
    </div>
  );
}
