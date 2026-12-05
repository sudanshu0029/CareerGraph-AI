import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, createLineMaterial } from "./materials.ts";
import { clamp01, coreWorld, display, plateau, smooth } from "./scene-state.ts";

const ROWS = [0.82, 0.62, 0.46, 0.3, 0.14, -0.06, -0.22, -0.38, -0.58, -0.74];

/** A glass resume card that flies into the Career Core during the Resume chapter. */
export default function ResumeDoc({ mobile }: { mobile: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const start = useMemo(
    () => (mobile ? new THREE.Vector3(0, 0.35, 0.6) : new THREE.Vector3(-0.1, 0.05, 1.2)),
    [mobile],
  );

  const parts = useMemo(() => {
    const cardMat = new THREE.MeshPhysicalMaterial({
      color: "#1a2a55",
      roughness: 0.15,
      metalness: 0.1,
      clearcoat: 1,
      transparent: true,
      opacity: 0.55,
      envMapIntensity: 1.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.7), cardMat);
    const edgeMat = createLineMaterial(PALETTE.cyan, 0.55);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.25, 1.7)), edgeMat);

    const rowMat = new THREE.MeshBasicMaterial({
      color: PALETTE.ice,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const accentMat = rowMat.clone();
    accentMat.color = new THREE.Color(PALETTE.cyan);
    accentMat.opacity = 0.85;
    const rowGeo = new THREE.PlaneGeometry(1, 0.035);
    const rows = ROWS.map((y, i) => {
      const isHeading = i === 0 || i === 3 || i === 7;
      const mesh = new THREE.Mesh(rowGeo, isHeading ? accentMat : rowMat);
      const width = isHeading ? 0.45 : 0.85 - ((i * 37) % 30) / 100;
      mesh.scale.set(width, isHeading ? 1.6 : 1, 1);
      mesh.position.set(-0.47 + width / 2, y, 0.002);
      return mesh;
    });
    const group = new THREE.Group();
    group.add(card, edge, ...rows);
    return { group, mats: [cardMat, edgeMat, rowMat, accentMat], base: [0.55, 0.55, 0.4, 0.85], geos: [card.geometry, edge.geometry, rowGeo] };
  }, []);

  useEffect(
    () => () => {
      parts.mats.forEach((m) => m.dispose());
      parts.geos.forEach((g) => g.dispose());
    },
    [parts],
  );

  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const vis = plateau(display.t, 1, 0.3, 0.75);
    g.visible = vis > 0.01;
    if (!g.visible) return;
    const p = smooth(clamp01(display.local[1] / 0.85));
    g.position.lerpVectors(start, coreWorld, p);
    g.position.y += Math.sin(state.clock.elapsedTime * 0.8) * 0.03 * (1 - p);
    g.rotation.set(-0.12 * (1 - p), 0.45 * (1 - p), -0.06 + 0.8 * p);
    g.scale.setScalar((mobile ? 0.55 : 0.95) * (1 - 0.92 * p));
    const fade = vis * (1 - smooth(clamp01((p - 0.75) / 0.25)));
    parts.mats.forEach((m, i) => (m.opacity = parts.base[i] * fade));
  });

  return (
    <group ref={ref}>
      <primitive object={parts.group} />
    </group>
  );
}
