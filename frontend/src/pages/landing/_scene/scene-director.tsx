import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { display, plateau, pointer, story } from "./scene-state.ts";

const damp = THREE.MathUtils.damp;

/** Smooths raw scroll/pointer input once per frame and drives the camera. */
export default function SceneDirector() {
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const reduced = story.reducedMotion;
    const lambda = reduced ? 14 : 4.2;
    display.t = damp(display.t, story.section, lambda, dt);
    for (let i = 0; i < display.local.length; i++) {
      display.local[i] = damp(display.local[i], story.local[i], lambda + 1, dt);
    }
    display.stage = damp(display.stage, story.interviewStage, 10, dt);
    display.px = damp(display.px, reduced ? 0 : pointer.x, 2.4, dt);
    display.py = damp(display.py, reduced ? 0 : pointer.y, 2.4, dt);

    const cam = state.camera;
    cam.position.set(
      display.px * 0.3,
      display.py * 0.18,
      7 - 0.4 * plateau(display.t, 5, 0.3, 0.8),
    );
    cam.lookAt(0, 0, 0);
  });

  return null;
}
