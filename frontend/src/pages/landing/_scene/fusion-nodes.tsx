import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, createGlowPointsMaterial, createLineMaterial } from "./materials.ts";
import { getGlowTexture } from "./textures.ts";
import { clamp01, coreWorld, display, plateau, smooth } from "./scene-state.ts";

const SOURCES = [
  { label: "Resume", color: PALETTE.cyan, desktop: [-2.7, 1.0], mobile: [-0.75, 1.55] },
  { label: "GitHub", color: PALETTE.teal, desktop: [2.7, 1.0], mobile: [0.75, 1.55] },
  { label: "Interview", color: PALETTE.violet, desktop: [0, -1.85], mobile: [0, -0.5] },
] as const;

const FLOW_PER_LINE = 14;

// Keep decorative labels inside Three's lifecycle. Separate DOM roots created
// by Html can race the canvas teardown when React Router leaves the landing page.
function createLabelTexture(label: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 100;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "rgba(12, 15, 24, 0.85)";
  context.strokeStyle = "rgba(255, 255, 255, 0.18)";
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(2, 2, 380, 96, 48);
  context.fill();
  context.stroke();
  context.font = "500 36px Manrope, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#e4e9f5";
  context.fillText(label, 192, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFusion(positions: THREE.Vector3[]) {
  const glow = getGlowTexture();
  const group = new THREE.Group();
  const shellGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.2, 0));
  const nodes = SOURCES.map((s, i) => {
    const edgeMat = createLineMaterial(s.color, 0);
    const shell = new THREE.LineSegments(shellGeo, edgeMat);
    const glowMat = new THREE.SpriteMaterial({
      map: glow,
      color: s.color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(glowMat);
    sprite.scale.setScalar(0.9);
    shell.position.copy(positions[i]);
    sprite.position.copy(positions[i]);
    group.add(shell, sprite);
    return { shell, edgeMat, glowMat };
  });
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SOURCES.length * 6), 3));
  const lineMat = createLineMaterial(PALETTE.ice, 0);
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SOURCES.length * FLOW_PER_LINE * 3), 3));
  const flowMat = createGlowPointsMaterial(glow, PALETTE.ice, 0.09, 0);
  group.add(new THREE.LineSegments(lineGeo, lineMat), new THREE.Points(flowGeo, flowMat));
  const tmp = new THREE.Vector3();

  /** Returns current visibility so DOM labels can follow. */
  function update(time: number, delta: number): number {
    const vis = plateau(display.t, 6, 0.3, 0.7);
    group.visible = vis > 0.01;
    if (!group.visible) return vis;
    const local = display.local[6];
    const connect = smooth(clamp01(local / 0.45));
    const flow = clamp01((local - 0.25) / 0.3);
    const lineAttr = lineGeo.getAttribute("position") as THREE.BufferAttribute;
    const flowAttr = flowGeo.getAttribute("position") as THREE.BufferAttribute;

    nodes.forEach((n, i) => {
      const p = positions[i];
      n.shell.rotation.y += Math.min(delta, 0.05) * 0.5;
      n.edgeMat.opacity = 0.9 * vis;
      n.glowMat.opacity = 0.55 * vis;
      tmp.lerpVectors(p, coreWorld, connect);
      lineAttr.setXYZ(i * 2, p.x, p.y, p.z);
      lineAttr.setXYZ(i * 2 + 1, tmp.x, tmp.y, tmp.z);
      for (let k = 0; k < FLOW_PER_LINE; k++) {
        const f = (time * 0.35 + k / FLOW_PER_LINE) % 1;
        tmp.lerpVectors(p, coreWorld, f * connect);
        flowAttr.setXYZ(i * FLOW_PER_LINE + k, tmp.x, tmp.y, tmp.z);
      }
    });
    lineAttr.needsUpdate = true;
    flowAttr.needsUpdate = true;
    lineGeo.computeBoundingSphere();
    flowGeo.computeBoundingSphere();
    lineMat.opacity = 0.35 * vis;
    flowMat.opacity = 0.9 * vis * flow;
    return vis;
  }

  function dispose() {
    nodes.forEach((n) => {
      n.edgeMat.dispose();
      n.glowMat.dispose();
    });
    shellGeo.dispose();
    lineGeo.dispose();
    lineMat.dispose();
    flowGeo.dispose();
    flowMat.dispose();
  }

  return { group, update, dispose };
}

/** Three evidence sources streaming into the Career Core during Evidence Fusion. */
export default function FusionNodes({ mobile }: { mobile: boolean }) {
  const labelRefs = useRef<(THREE.Sprite | null)[]>([]);
  const labelTextures = useMemo(() => SOURCES.map(source => createLabelTexture(source.label)), []);
  useEffect(() => () => labelTextures.forEach(texture => texture.dispose()), [labelTextures]);
  const positions = useMemo(
    () =>
      SOURCES.map((s) => {
        const [x, y] = mobile ? s.mobile : s.desktop;
        return new THREE.Vector3(x, y, 0);
      }),
    [mobile],
  );
  const fusion = useMemo(() => createFusion(positions), [positions]);
  useEffect(() => () => fusion.dispose(), [fusion]);

  useFrame((state, delta) => {
    const vis = fusion.update(state.clock.elapsedTime, delta);
    labelRefs.current.forEach((sprite) => {
      if (sprite) sprite.material.opacity = vis;
    });
  });

  return (
    <group>
      <primitive object={fusion.group} />
      {SOURCES.map((s, i) => (
        <sprite
          key={s.label}
          ref={(sprite) => { labelRefs.current[i] = sprite; }}
          position={[positions[i].x, positions[i].y + (i === 2 ? -0.45 : 0.45), 0]}
          scale={[mobile ? 0.72 : 1.05, mobile ? 0.19 : 0.27, 1]}
          renderOrder={10}
        >
          <spriteMaterial map={labelTextures[i]} transparent opacity={0} depthWrite={false} depthTest={false} />
        </sprite>
      ))}
    </group>
  );
}
