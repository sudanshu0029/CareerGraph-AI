import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, createGlowPointsMaterial } from "./materials.ts";
import { createRng, getGlowTexture } from "./textures.ts";
import { display, story } from "./scene-state.ts";

/** Deep-space particle field that drifts with scroll to give camera depth. */
export default function Starfield({ count }: { count: number }) {
  const ref = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const rng = createRng(7);
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rng() - 0.5) * 20;
      pos[i * 3 + 1] = (rng() - 0.5) * 16 + 1.5;
      pos[i * 3 + 2] = -9 + rng() * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return geo;
  }, [count]);
  const material = useMemo(() => createGlowPointsMaterial(getGlowTexture(), PALETTE.ice, 0.05, 0.55), []);

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, delta) => {
    const p = ref.current;
    if (!p) return;
    if (!story.reducedMotion) p.rotation.y += Math.min(delta, 0.05) * 0.008;
    p.position.y = display.t * 0.32;
  });

  return <points ref={ref} geometry={geometry} material={material} />;
}
