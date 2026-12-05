import * as THREE from "three";

/**
 * Mutable scroll state shared between GSAP ScrollTrigger (writer) and the
 * Three.js render loop (reader). Kept outside React to avoid re-renders per frame.
 */
export const SECTION = {
  hero: 0,
  resume: 1,
  role: 2,
  galaxy: 3,
  github: 4,
  interview: 5,
  fusion: 6,
  cta: 7,
} as const;

export const SECTION_COUNT = 8;

export const story = {
  /** Continuous chapter position from 0 (hero) to 7 (final CTA). */
  section: 0,
  enter: new Array<number>(SECTION_COUNT).fill(0),
  /** Progress through each section's sticky "dwell" range, 0..1. */
  local: new Array<number>(SECTION_COUNT).fill(0),
  interviewStage: 0,
  reducedMotion: false,
};

/** Smoothed values written once per frame by the camera rig, read by all scene parts. */
export const display = {
  t: 0,
  px: 0,
  py: 0,
  stage: 0,
  local: new Array<number>(8).fill(0),
};

/** Raw pointer position in normalized device coords (-1..1). */
export const pointer = { x: 0, y: 0 };

/** World position of the Career Core, updated every frame. */
export const coreWorld = new THREE.Vector3();

export function resetStory() {
  story.section = 0;
  story.enter.fill(0);
  story.local.fill(0);
  story.interviewStage = 0;
}

/** Live world positions of orbiting skill nodes, used by GitHub evidence links. */
export const SKILL_COUNT = 12;
export const skillWorld: THREE.Vector3[] = Array.from(
  { length: SKILL_COUNT },
  () => new THREE.Vector3(),
);

export type CoreKeyframe = { x: number; y: number; z: number; scale: number };

const DESKTOP_KEYFRAMES: CoreKeyframe[] = [
  { x: 2.3, y: -0.05, z: 0, scale: 1 },
  { x: 2.2, y: 0, z: 0, scale: 0.82 },
  { x: 0, y: -0.1, z: -2.2, scale: 0.4 },
  { x: 1.4, y: 0, z: 0, scale: 0.7 },
  { x: -2.4, y: 0, z: 0, scale: 0.62 },
  { x: 2.1, y: 0, z: 0.3, scale: 0.95 },
  { x: 0, y: -0.15, z: 0, scale: 0.55 },
  { x: 0, y: 0.15, z: -1.8, scale: 1.25 },
];

const MOBILE_KEYFRAMES: CoreKeyframe[] = [
  { x: 0, y: 1.25, z: 0, scale: 0.52 },
  { x: 0, y: 1.5, z: 0, scale: 0.42 },
  { x: 0, y: 0.3, z: -1.5, scale: 0.3 },
  { x: 0, y: 1.3, z: 0, scale: 0.34 },
  { x: 0, y: 1.6, z: 0, scale: 0.36 },
  { x: 0, y: 1.35, z: 0, scale: 0.5 },
  { x: 0, y: 0.55, z: 0, scale: 0.34 },
  { x: 0, y: 0.5, z: -1.8, scale: 0.8 },
];

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => v * v * (3 - 2 * v);

export function sampleCore(t: number, mobile: boolean): CoreKeyframe {
  const frames = mobile ? MOBILE_KEYFRAMES : DESKTOP_KEYFRAMES;
  const i = Math.min(frames.length - 2, Math.max(0, Math.floor(t)));
  const f = smooth(clamp01(t - i));
  const a = frames[i];
  const b = frames[i + 1];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    scale: a.scale + (b.scale - a.scale) * f,
  };
}

/** 1 near `center`, smoothly fading to 0 between `inner` and `outer` distance. */
export function plateau(t: number, center: number, inner = 0.3, outer = 0.9) {
  const d = Math.abs(t - center);
  if (d <= inner) return 1;
  if (d >= outer) return 0;
  return 1 - smooth((d - inner) / (outer - inner));
}
