import * as THREE from 'three';
import { HEAT_GLSL } from '../../engine/material.js';
import { SKY_GLSL, shared } from '../homestead/sky-glsl.js';
import './sky-ramps.js';

// The vent's glowing throat (look round 1, S5): the lava in the pit's mouth, not a flat yellow disc. Stepped rings in
// the throat ramp from a hot heart (#ffb347) out to dark walls (#6e1a0c), each step a flat tone with a narrow dithered
// seam, the rings wobbling; plates of dark crust riding on it towards the walls (cellular, drifting slowly round),
// their seams glowing; it breathes with the lava heat and flares in a burst. By day its glow is a third of the
// night's. Self-lit, writes heat (the shimmer reads it), never drawn in the shadow pass.

const VERT = /* glsl */ `
out vec2 vD;
void main() {
  vD = position.xz;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform float uTime;
uniform vec2 uPixOrigin;
uniform sampler2D uPalette;
uniform float uSeason;
uniform float uR;
uniform vec4 uK; // x the lava heat, y a burst's flare, z glow (day a third of night), w how bright by day
uniform vec3 uRing[5];
uniform vec3 uCrust[3];
in vec2 vD;
${SKY_GLSL}
${HEAT_GLSL}
// cellular: distance to the nearest and second nearest cell point (cells drift slowly round the throat)
vec2 cells(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(skHash(i + g), skHash(i + g + 17.3));
    o = 0.5 + 0.38 * sin(uTime * 0.18 + 6.2831 * o);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
void main() {
  if (uPass > 0.5) discard;
  ivec2 q = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  vec2 d = vD / uR;
  float r = length(d);
  float a = atan(d.y, d.x);
  // the heat: hot in the heart, the rings wobbling round, breathing with the lava heat
  float wob = (skFbm(vec2(a * 1.3, uTime * 0.15)) - 0.5) * 0.22 + (skFbm(d * 2.6 + uTime * 0.05) - 0.5) * 0.16;
  float h = clamp(1.0 - r * (1.15 - 0.25 * uK.x) + wob + 0.25 * uK.y, 0.0, 1.0);
  float t = h * 4.0;
  float b = floor(t);
  float tone = min(4.0, b + step(skBayer(q), smoothstep(0.38, 0.62, t - b)));
  vec3 col = uRing[int(tone)];
  // crust plates: on the cooler outer two thirds, slowly turning round the throat, gaps (seams) glowing
  float rot = uTime * 0.03;
  vec2 pr = vec2(d.x * cos(rot) - d.y * sin(rot), d.x * sin(rot) + d.y * cos(rot));
  vec2 c = cells(pr * 2.6 + 3.0);
  float seam = c.y - c.x;
  float plateK = smoothstep(0.3, 0.62, r + (skHash(floor(pr * 2.6 + 3.0)) - 0.5) * 0.3) * (1.0 - 0.6 * uK.y);
  float plate = step(0.09 + 0.05 * (1.0 - r), seam) * step(skBayer(q + ivec2(2, 1)), plateK * 1.6);
  if (plate > 0.5) {
    // a lit edge towards the upper left, the rest dark crust
    float lit = step(0.5, fract(c.x * 3.0)) * step(seam, 0.2);
    col = uCrust[int(lit + step(0.6, skHash(floor(pr * 2.6 + 3.0) + 5.1)))];
  }
  float glow = plate > 0.5 ? 0.0 : (0.35 + 0.9 * h * h) * uK.z;
  col *= plate > 0.5 ? 1.0 : uK.w;
  oColor = vec4(col, glow);
  // (an upward face in view space at the 30 degree tilt; outline weight 0, and the heat of open lava)
  oNormal = vec4(vec3(0.0, 0.866, 0.5) * 0.5 + 0.5, isleHeatA(0.0, plate > 0.5 ? 0.5 : 1.0));
}
`;

export class VentThroat {
  constructor({ scene, at, r }) {
    const ring = ['#6e1a0c', '#a52a0e', '#d8481a', '#f7862a', '#ffb347'].map((h) => new THREE.Vector3(...hexLin(h)));
    const crust = ['#1e1416', '#3a2626', '#4a3c44'].map((h) => new THREE.Vector3(...hexLin(h)));
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...shared('uPass', 'uTime', 'uPixOrigin', 'uPalette', 'uSeason', 'uHeatOn'),
        uR: { value: r },
        uK: { value: new THREE.Vector4(0.5, 0, 1, 1) },
        uRing: { value: ring },
        uCrust: { value: crust },
      },
    });
    const g = new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.position.copy(at);
    this.mesh.name = 'sky:throat';
    scene.add(this.mesh);
  }
  /** heat 0..1 (the lava heat), flare 0..1 (a burst), night 0..1 */
  set(heat, flare, night) {
    const k = this.material.uniforms.uK.value;
    k.set(heat, flare, (1 / 3 + (2 / 3) * night) * (1 + 0.8 * flare), 0.82 + 0.18 * night + 0.2 * flare);
  }
}

function hexLin(h) {
  const n = parseInt(h.slice(1), 16);
  const f = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
}

