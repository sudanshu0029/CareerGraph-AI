import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, createLineMaterial } from "./materials.ts";
import { getGlowTexture } from "./textures.ts";
import { clamp01, display, plateau, skillWorld, smooth } from "./scene-state.ts";

// Abstract, unlabeled repository nodes for the story. Real repositories only appear with backend data.
const DESKTOP_REPOS: [number, number][] = [
  [0.05, 1.35],
  [-0.35, 0.55],
  [0.15, -0.2],
  [-0.3, -0.95],
  [0.1, -1.65],
];
const MOBILE_REPOS: [number, number][] = [
  [-1.25, 0.3],
  [-0.45, 0.05],
  [0.4, 0.15],
  [1.2, 0.35],
];
const LINKS = [
  [0, 1],
  [2, 4],
  [3, 5],
  [1, 6],
  [7, 2],
];

function createRepoNodes(repos: [number, number][]) {
  const glow = getGlowTexture();
  const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.26, 0.26, 0.26));
  const group = new THREE.Group();
  const items = repos.map(([x, y]) => {
    const edgeMat = createLineMaterial(PALETTE.teal, 0);
    const box = new THREE.LineSegments(boxGeo, edgeMat);
    const glowMat = new THREE.SpriteMaterial({
      map: glow,
      color: PALETTE.teal,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(glowMat);
    sprite.scale.setScalar(0.55);
    const node = new THREE.Group();
    node.position.set(x, y, 0.4);
    node.add(box, sprite);
    group.add(node);
    return { node, box, edgeMat, glowMat };
  });
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(items.length * 2 * 6), 3));
  const lineMat = createLineMaterial(PALETTE.teal, 0);
  group.add(new THREE.LineSegments(lineGeo, lineMat));
  const tmp = new THREE.Vector3();

  function update(delta: number) {
    const vis = plateau(display.t, 4, 0.3, 0.75);
    group.visible = vis > 0.01;
    if (!group.visible) return;
    const local = display.local[4];
    const dt = Math.min(delta, 0.05);
    const attr = lineGeo.getAttribute("position") as THREE.BufferAttribute;
    let seg = 0;
    items.forEach((item, i) => {
      const appear = smooth(clamp01((local - i * 0.1) / 0.25)) * vis;
      item.edgeMat.opacity = 0.85 * appear;
      item.glowMat.opacity = 0.45 * appear;
      item.box.rotation.x += dt * 0.4;
      item.box.rotation.y += dt * 0.3;
      const grow = smooth(clamp01((local - i * 0.1 - 0.15) / 0.3));
      LINKS[i].forEach((skillIndex) => {
        const from = item.node.position;
        tmp.lerpVectors(from, skillWorld[skillIndex], grow);
        attr.setXYZ(seg * 2, from.x, from.y, from.z);
        attr.setXYZ(seg * 2 + 1, tmp.x, tmp.y, tmp.z);
        seg++;
      });
    });
    attr.needsUpdate = true;
    lineGeo.computeBoundingSphere();
    lineMat.opacity = 0.45 * vis;
  }

  function dispose() {
    items.forEach((i) => {
      i.edgeMat.dispose();
      i.glowMat.dispose();
    });
    boxGeo.dispose();
    lineGeo.dispose();
    lineMat.dispose();
  }

  return { group, update, dispose };
}

/** Repository nodes connecting to orbiting skills during the GitHub Evidence chapter. */
export default function RepoNodes({ mobile }: { mobile: boolean }) {
  const repos = useMemo(() => createRepoNodes(mobile ? MOBILE_REPOS : DESKTOP_REPOS), [mobile]);
  useEffect(() => () => repos.dispose(), [repos]);
  useFrame((_, delta) => repos.update(delta));
  return <primitive object={repos.group} />;
}
