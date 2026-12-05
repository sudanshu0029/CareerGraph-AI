import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import SceneDirector from "./scene-director.tsx";
import CareerCoreRig from "./career-core-rig.tsx";
import Starfield from "./starfield.tsx";
import ResumeDoc from "./resume-doc.tsx";
import RepoNodes from "./repo-nodes.tsx";
import FusionNodes from "./fusion-nodes.tsx";

/** The single persistent landing-page canvas. Lazy-loaded so Three.js stays out of the main bundle. */
export default function LandingScene({ mobile }: { mobile: boolean }) {
  return (
    <Canvas
      dpr={[1, mobile ? 1.5 : 1.75]}
      camera={{ position: [0, 0, 7], fov: 40, near: 0.1, far: 60 }}
      gl={{ antialias: !mobile, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.setClearColor(0x000000, 0);
      }}
    >
      <SceneDirector />
      <ambientLight intensity={0.25} />
      <directionalLight position={[4, 5, 3]} intensity={1.4} color="#cfe6ff" />
      <pointLight position={[-4, -2, 2]} intensity={6} color="#7b6cff" distance={14} />
      {/* Local light formers give the glass premium reflections without downloading an HDR */}
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#bfe3ff" position={[0, 3, -4]} scale={[8, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#8f7dff" position={[-5, 0, 2]} rotation-y={Math.PI / 2} scale={[6, 3, 1]} />
        <Lightformer form="ring" intensity={1.6} color="#7cc8f0" position={[4, 1, 3]} scale={2} />
      </Environment>
      <Starfield count={mobile ? 260 : 650} />
      <CareerCoreRig mobile={mobile} />
      <ResumeDoc mobile={mobile} />
      <RepoNodes mobile={mobile} />
      <FusionNodes mobile={mobile} />
    </Canvas>
  );
}
