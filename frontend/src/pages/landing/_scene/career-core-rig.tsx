import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { createCareerCore } from "./create-career-core.ts";
import { createSkillOrbit } from "./create-skill-orbit.ts";
import { coreWorld, display, sampleCore, story } from "./scene-state.ts";

/** Positions the Career Core (and its skill orbit) along the scroll story. */
export default function CareerCoreRig({ mobile }: { mobile: boolean }) {
  const rig = useRef<THREE.Group>(null);
  const core = useMemo(() => createCareerCore(mobile), [mobile]);
  const orbit = useMemo(() => createSkillOrbit(), []);

  useEffect(() => () => core.dispose(), [core]);
  useEffect(() => () => orbit.dispose(), [orbit]);

  useFrame((state, delta) => {
    const g = rig.current;
    if (!g) return;
    const time = state.clock.elapsedTime;
    const k = sampleCore(display.t, mobile);
    const float = story.reducedMotion ? 0 : Math.sin(time * 0.6) * 0.06;
    g.position.set(k.x + display.px * 0.12, k.y + display.py * 0.08 + float, k.z);
    g.scale.setScalar(k.scale);
    g.rotation.set(-display.py * 0.18, display.px * 0.28, 0);
    g.getWorldPosition(coreWorld);

    core.update({
      time,
      dt: Math.min(delta, 0.05),
      t: display.t,
      stage: display.stage,
      resumeLocal: display.local[1],
      fusionLocal: display.local[6],
      reduced: story.reducedMotion,
    });
    orbit.update(time, display.t, story.reducedMotion);
  });

  return (
    <group ref={rig}>
      <primitive object={core.group} />
      <primitive object={orbit.group} />
    </group>
  );
}
