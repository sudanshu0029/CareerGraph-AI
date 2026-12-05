import * as THREE from "three";

export const PALETTE = {
  cyan: "#7cc8f0",
  ice: "#d9ecff",
  blue: "#5b7cff",
  violet: "#9b87ff",
  teal: "#5fe0c8",
  navy: "#0c1530",
} as const;

/** Rim-light shader: glows at grazing angles, giving the orb a glassy atmosphere. */
export function createFresnelMaterial(color: THREE.ColorRepresentation, power = 2.4, intensity = 1.1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uPower: { value: power },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(1.0 - clamp(dot(vN, vV), 0.0, 1.0), uPower);
        gl_FragColor = vec4(uColor * f * uIntensity, f * uIntensity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

export function createGlowPointsMaterial(
  map: THREE.Texture,
  color: THREE.ColorRepresentation,
  size: number,
  opacity = 1,
) {
  return new THREE.PointsMaterial({
    map,
    color,
    size,
    opacity,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
}

export function createLineMaterial(color: THREE.ColorRepresentation, opacity: number) {
  return new THREE.LineBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
