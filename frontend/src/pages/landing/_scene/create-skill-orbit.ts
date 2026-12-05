import * as THREE from "three";
import { PALETTE, createLineMaterial } from "./materials.ts";
import { createRng, getGlowTexture } from "./textures.ts";
import { SKILL_COUNT, plateau, skillWorld } from "./scene-state.ts";

// Illustrative evidence strengths for the story only; real values come from the backend later.
const STRENGTHS = [0.96, 0.9, 0.84, 0.78, 0.72, 0.66, 0.58, 0.52, 0.46, 0.4, 0.35, 0.3];

type OrbitNode = {
  strength: number;
  radius: number;
  speed: number;
  phase: number;
  quat: THREE.Quaternion;
  size: number;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
};

/** Skills orbit the Career Core: strong evidence sits closer and larger, limited evidence farther and smaller. */
export function createSkillOrbit() {
  const rng = createRng(29);
  const glow = getGlowTexture();
  const group = new THREE.Group();
  const strong = new THREE.Color(PALETTE.ice);
  const weak = new THREE.Color(PALETTE.violet);

  const nodes: OrbitNode[] = Array.from({ length: SKILL_COUNT }, (_, i) => {
    const strength = STRENGTHS[i];
    const mat = new THREE.SpriteMaterial({
      map: glow,
      color: weak.clone().lerp(strong, strength),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    group.add(sprite);
    return {
      strength,
      radius: 1.6 + (1 - strength) * 1.75,
      speed: (0.1 + rng() * 0.12) * (1.15 - strength * 0.4),
      phase: (i / SKILL_COUNT) * Math.PI * 2 + rng() * 0.4,
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 1.0, 0, (rng() - 0.5) * 0.7)),
      size: 0.16 + strength * 0.32,
      sprite,
      mat,
    };
  });

  const strongNodes = nodes.filter((n) => n.strength >= 0.6);
  const weakNodes = nodes.filter((n) => n.strength < 0.6);

  const strongGeo = new THREE.BufferGeometry();
  strongGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(strongNodes.length * 6), 3));
  const strongMat = createLineMaterial(PALETTE.cyan, 0.3);
  const strongLines = new THREE.LineSegments(strongGeo, strongMat);

  const weakGeo = new THREE.BufferGeometry();
  weakGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(weakNodes.length * 6), 3));
  const weakMat = new THREE.LineDashedMaterial({
    color: PALETTE.violet,
    dashSize: 0.07,
    gapSize: 0.09,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const weakLines = new THREE.LineSegments(weakGeo, weakMat);
  group.add(strongLines, weakLines);

  const tmp = new THREE.Vector3();

  function writeLines(geo: THREE.BufferGeometry, list: OrbitNode[]) {
    const attr = geo.getAttribute("position") as THREE.BufferAttribute;
    list.forEach((n, i) => {
      const p = n.sprite.position;
      // Start just outside the glass shell so lines read as connections, not spokes
      tmp.copy(p).setLength(1.08);
      attr.setXYZ(i * 2, tmp.x, tmp.y, tmp.z);
      attr.setXYZ(i * 2 + 1, p.x, p.y, p.z);
    });
    attr.needsUpdate = true;
    geo.computeBoundingSphere();
  }

  function update(time: number, t: number, reduced: boolean) {
    const vis = Math.max(plateau(t, 3, 0.35, 0.95), 0.6 * plateau(t, 4, 0.3, 0.85));
    group.visible = vis > 0.01;
    const speedScale = reduced ? 0.1 : 1;
    nodes.forEach((n, i) => {
      const a = n.phase + time * n.speed * speedScale;
      // Nodes drift outward from the core as the galaxy chapter opens
      const r = 1.05 + (n.radius - 1.05) * vis;
      n.sprite.position.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(n.quat);
      n.sprite.scale.setScalar(n.size * (0.35 + 0.65 * vis));
      n.mat.opacity = vis * (0.3 + 0.7 * n.strength);
      n.sprite.getWorldPosition(skillWorld[i]);
    });
    if (!group.visible) return;
    writeLines(strongGeo, strongNodes);
    writeLines(weakGeo, weakNodes);
    weakLines.computeLineDistances();
    strongMat.opacity = 0.32 * vis;
    weakMat.opacity = 0.42 * vis;
  }

  function dispose() {
    nodes.forEach((n) => n.mat.dispose());
    strongGeo.dispose();
    weakGeo.dispose();
    strongMat.dispose();
    weakMat.dispose();
  }

  return { group, update, dispose };
}
