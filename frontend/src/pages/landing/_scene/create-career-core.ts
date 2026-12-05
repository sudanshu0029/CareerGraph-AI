import * as THREE from "three";
import { PALETTE, createFresnelMaterial, createGlowPointsMaterial, createLineMaterial } from "./materials.ts";
import { createRng, getGlowTexture } from "./textures.ts";
import { clamp01, plateau } from "./scene-state.ts";

export type CoreFrame = {
  time: number;
  dt: number;
  t: number;
  /** Continuous interview stage 0..6 (Idle..Complete). */
  stage: number;
  /** Smoothed dwell progress of the resume chapter. */
  resumeLocal: number;
  /** Smoothed dwell progress of the fusion chapter. */
  fusionLocal: number;
  reduced: boolean;
};

const STAGE_COLORS = [PALETTE.cyan, PALETTE.ice, PALETTE.teal, PALETTE.blue, PALETTE.violet, PALETTE.teal];

function buildNetwork(count: number, rng: () => number) {
  const nodes: THREE.Vector3[] = [];
  while (nodes.length < count) {
    const v = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    const len = v.length();
    if (len > 1 || len < 0.3) continue;
    nodes.push(v.multiplyScalar(0.78));
  }
  const segments: number[] = [];
  const degree = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      if (degree[i] >= 3 || degree[j] >= 3) continue;
      if (nodes[i].distanceTo(nodes[j]) < 0.46) {
        segments.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
        degree[i]++;
        degree[j]++;
      }
    }
  }
  const pointGeo = new THREE.BufferGeometry().setFromPoints(nodes);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
  return { pointGeo, lineGeo };
}

function buildRing(radius: number) {
  const pts: THREE.Vector3[] = [];
  const steps = 180;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function buildDust(count: number, rng: () => number) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 1.35 + rng() * 1.1;
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(rng() * 2 - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi) * 0.7;
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  return geo;
}

/**
 * The Career Core: layered glass icosahedron, internal skill network, nucleus,
 * outer faceted cage and orbit rings. The same object morphs into the AI Interview Orb.
 */
export function createCareerCore(mobile: boolean) {
  const rng = createRng(11);
  const glow = getGlowTexture();
  const group = new THREE.Group();
  const body = new THREE.Group();
  const ringsGroup = new THREE.Group();
  group.add(body, ringsGroup);

  // Glass shell with flat-shaded facets for crisp reflections
  const shellGeo = new THREE.IcosahedronGeometry(1, 1);
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: "#0f1d42",
    metalness: 0.2,
    roughness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    iridescence: 0.35,
    iridescenceIOR: 1.3,
    envMapIntensity: 2.4,
    flatShading: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shell = new THREE.Mesh(shellGeo, shellMat);
  const edgeMat = createLineMaterial(PALETTE.cyan, 0.3);
  const shellEdges = new THREE.LineSegments(new THREE.EdgesGeometry(shellGeo), edgeMat);

  const rimMat = createFresnelMaterial(PALETTE.cyan, 2.6, 1);
  const rim = new THREE.Mesh(new THREE.SphereGeometry(1.03, 40, 40), rimMat);

  const cageMat = createLineMaterial(PALETTE.violet, 0.14);
  const cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.34, 0)), cageMat);

  const innerMat = createLineMaterial(PALETTE.ice, 0.2);
  const inner = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.5, 0)), innerMat);

  // Internal network of skill nodes
  const network = new THREE.Group();
  const { pointGeo, lineGeo } = buildNetwork(mobile ? 26 : 42, rng);
  const netPointMat = createGlowPointsMaterial(glow, PALETTE.ice, 0.075, 0.95);
  const netLineMat = createLineMaterial(PALETTE.cyan, 0.3);
  network.add(new THREE.LineSegments(lineGeo, netLineMat), new THREE.Points(pointGeo, netPointMat));

  // Nucleus and halos
  const nucleusMat = new THREE.MeshBasicMaterial({ color: PALETTE.ice, transparent: true });
  const nucleus = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 2), nucleusMat);
  const haloMat = new THREE.SpriteMaterial({
    map: glow,
    color: PALETTE.cyan,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(1.25);
  const auraMat = haloMat.clone();
  auraMat.opacity = 0.1;
  auraMat.color = new THREE.Color(PALETTE.blue);
  const aura = new THREE.Sprite(auraMat);
  aura.scale.setScalar(5.2);

  const dustMat = createGlowPointsMaterial(glow, PALETTE.cyan, 0.045, 0.55);
  const dust = new THREE.Points(buildDust(mobile ? 50 : 120, rng), dustMat);

  body.add(shell, shellEdges, rim, inner, network, nucleus, halo, cage, dust);
  group.add(aura);

  // Orbit rings live outside the spinning body so they can face the camera in interview mode
  const ringDefs = [
    { radius: 1.58, tiltX: 1.2, tiltY: 0.3, speed: 0.12 },
    { radius: 1.76, tiltX: 1.45, tiltY: -0.55, speed: -0.08 },
    { radius: 1.98, tiltX: 0.95, tiltY: 0.85, speed: 0.05 },
  ];
  const rings = ringDefs.map((def, i) => {
    const mat = createLineMaterial(i === 1 ? PALETTE.violet : PALETTE.cyan, 0.2);
    const line = new THREE.LineLoop(buildRing(def.radius), mat);
    const pivot = new THREE.Group();
    pivot.add(line);
    ringsGroup.add(pivot);
    return { def, line, pivot, mat };
  });

  const baseAccent = new THREE.Color(PALETTE.cyan);
  const accent = new THREE.Color();
  const stageColor = new THREE.Color();

  function update(f: CoreFrame) {
    const interview = plateau(f.t, 5, 0.3, 0.75);
    const fusion = plateau(f.t, 6, 0.3, 0.7);
    const dim = 1 - 0.55 * plateau(f.t, 2, 0.25, 0.75) - 0.5 * plateau(f.t, 7, 0.2, 0.6);
    const stageIndex = Math.min(5, Math.floor(f.stage));
    const resumeFocus = plateau(f.t, 1, 0.3, 0.7);
    const absorbed = clamp01((f.resumeLocal - 0.72) / 0.22) * resumeFocus;
    const fused = clamp01((f.fusionLocal - 0.45) / 0.3) * fusion;

    // Stage-specific motion for the AI Interview Orb
    let amp = 0.012 * Math.sin(f.time * 1.3);
    let spinBoost = 0;
    if (stageIndex === 1) amp = 0.07 * Math.abs(Math.sin(f.time * 8)) * (0.6 + 0.4 * Math.sin(f.time * 2.1));
    if (stageIndex === 2) amp = 0.025 * Math.sin(f.time * 3);
    if (stageIndex === 3) spinBoost = 1.6;
    if (stageIndex === 4) spinBoost = 0.5;
    if (stageIndex === 5) amp = 0.006 * Math.sin(f.time);
    const motion = f.reduced ? 0.15 : 1;

    const spin = (0.13 + spinBoost * interview) * motion;
    body.rotation.y += f.dt * spin;
    body.rotation.x = Math.sin(f.time * 0.2) * 0.14 * motion;
    cage.rotation.y -= f.dt * spin * 0.7;
    cage.rotation.z += f.dt * 0.04 * motion;
    network.rotation.y += f.dt * spin * 0.9;
    inner.rotation.x += f.dt * 0.2 * motion;

    const breath = 1 + (f.reduced ? 0 : amp * interview + 0.01 * Math.sin(f.time * 1.1));
    body.scale.setScalar(breath);
    network.scale.setScalar(1 - 0.18 * interview * (stageIndex === 3 ? 1 : 0.4));

    // Color shift toward the active interview stage
    stageColor.set(STAGE_COLORS[stageIndex]);
    accent.copy(baseAccent).lerp(stageColor, interview);
    edgeMat.color.copy(accent);
    rimMat.uniforms.uColor.value.copy(accent);
    haloMat.color.copy(accent);

    edgeMat.opacity = 0.3 * dim + 0.15 * interview;
    shellMat.opacity = 0.34 * dim;
    rimMat.uniforms.uIntensity.value = (0.9 + 0.4 * fused + 0.3 * interview) * dim;
    cageMat.opacity = (0.14 + 0.12 * (stageIndex === 4 ? interview : 0)) * dim;
    netLineMat.opacity = (0.28 + 0.25 * absorbed + 0.25 * fused) * dim;
    netPointMat.size = 0.075 * (1 + 0.6 * absorbed + 0.4 * fused);
    dustMat.opacity = 0.5 * dim;
    nucleusMat.opacity = dim * dim;
    haloMat.opacity = (0.45 + 0.35 * absorbed + 0.4 * fused + (stageIndex === 1 ? amp * 3 * interview : 0)) * dim;
    halo.scale.setScalar(1.25 + 0.6 * fused + 0.4 * absorbed);
    auraMat.opacity = (0.1 + 0.08 * fused + 0.05 * interview) * dim;

    rings.forEach(({ def, line, pivot, mat }, i) => {
      // Rings tilt into camera-facing "audio rings" during the interview chapter
      pivot.rotation.x = def.tiltX * (1 - interview);
      pivot.rotation.y = def.tiltY * (1 - interview);
      line.rotation.z += f.dt * def.speed * motion * (1 + spinBoost * interview);
      let s = 1;
      if (stageIndex === 1) s = 1 + Math.max(0, Math.sin(f.time * 6 - i * 0.9)) * 0.08;
      if (stageIndex === 2) s = 1 - 0.05 * (i + 1) + 0.02 * Math.sin(f.time * 2.5 + i);
      if (stageIndex === 5) s = 1 + 0.02 * i;
      line.scale.setScalar(f.reduced ? 1 : 1 + (s - 1) * interview);
      mat.color.copy(i === 1 ? stageColor.clone().lerp(new THREE.Color(PALETTE.violet), 1 - interview) : accent);
      mat.opacity = ((0.2 - i * 0.04) + 0.3 * interview + 0.1 * fused) * dim;
    });
  }

  function dispose() {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points || obj instanceof THREE.LineLoop) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
    haloMat.dispose();
    auraMat.dispose();
  }

  return { group, update, dispose };
}
