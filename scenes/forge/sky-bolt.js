import * as THREE from 'three';
import { rampLinear } from '../../engine/palette.js';
import { Rng } from '../../engine/noise.js';
import { shared } from '../homestead/sky-glsl.js';
import './sky-ramps.js';

// Volcanic lightning (DESIGN section 6, the Fire blizzard): violet-white forks in the ash cloud over the vent. Each
// strike is a jagged main channel from high in the ash cloud down towards the cone, with two or three forks, drawn as
// one-pixel lines in the art-resolution frame (a line is one art pixel wide: a clean pixel-art bolt at any zoom), its
// core near white, the forks violet, flickering two or three times over about a third of a second, with a glow the
// bloom rings. One draw call; the sky module strikes it on its seeded schedule and lights the clouds and the rim.

// (drawn uBias metres nearer the camera than it is: a bolt inside the plume shows over the smoke round it, while the
// crater's rim between the camera and the vent still hides it)
const VERT = /* glsl */ `
in float aK;
out float vK;
uniform float uBias;
void main() {
  vK = aK;
  vec4 vp = viewMatrix * vec4(position, 1.0);
  vp.z += uBias;
  gl_Position = projectionMatrix * vp;
}
`;
const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform float uOn;
uniform vec3 uCore;
uniform vec3 uFork;
in float vK;
void main() {
  if (uPass > 0.5 || uOn < 0.01) discard;
  // vK: 1 the main channel .. 0 the forks' tips (the forks fade out along their length)
  if (vK < 0.25 && uOn < 0.6) discard;
  vec3 c = mix(uFork, uCore, step(0.75, vK));
  oColor = vec4(c * (0.6 + 0.4 * uOn), 0.45 * uOn * (0.3 + 0.7 * vK));
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

const MAX_SEG = 220;

export class VolcanicBolt {
  constructor({ scene, seed = 17 }) {
    this.rng = new Rng(seed);
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 2 * 3);
    this.k = new Float32Array(MAX_SEG * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aK', new THREE.BufferAttribute(this.k, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const c = (t) => new THREE.Vector3(...rampLinear('fg.sky.bolt', t, 1));
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...shared('uPass'), uBias: { value: 24 }, uOn: { value: 0 }, uCore: { value: c(3).multiplyScalar(1.15) }, uFork: { value: c(1).multiplyScalar(1.1) } },
    });
    this.lines = new THREE.LineSegments(g, this.material);
    this.lines.frustumCulled = false;
    this.lines.name = 'sky:bolt';
    scene.add(this.lines);
    this.n = 0;
    this.age = 9;
    this.dur = 0.36;
    this.flick = [];
    /** where the last strike hit (its lower end), for the light on the rim */
    this.hit = new THREE.Vector3();
    this.top = new THREE.Vector3();
  }

  _seg(ax, ay, az, bx, by, bz, k) {
    if (this.n >= MAX_SEG) return;
    const o = this.n * 6;
    this.pos[o] = ax; this.pos[o + 1] = ay; this.pos[o + 2] = az;
    this.pos[o + 3] = bx; this.pos[o + 4] = by; this.pos[o + 5] = bz;
    this.k[this.n * 2] = k;
    this.k[this.n * 2 + 1] = k;
    this.n++;
  }

  /** a jagged channel from a to b in steps of about `step` m; k its brightness share; forks: how many may branch */
  _channel(ax, ay, az, bx, by, bz, k, forks, depth = 0) {
    const r = this.rng;
    const L = Math.hypot(bx - ax, by - ay, bz - az);
    const n = Math.max(3, Math.round(L / 1.6));
    let px = ax, py = ay, pz = az;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const j = i === n ? 0 : (1 - Math.abs(2 * t - 1) * 0.5) * L * 0.07;
      const x = ax + (bx - ax) * t + r.float(-j, j);
      const y = ay + (by - ay) * t + r.float(-j, j) * 0.4;
      const z = az + (bz - az) * t + r.float(-j, j);
      this._seg(px, py, pz, x, y, z, depth === 0 ? k : k * (1 - t * 0.8));
      // (the main channel two art pixels wide: a copy one pixel to the side on screen)
      if (depth === 0 && this.side) this._seg(px + this.side.x, py + this.side.y, pz + this.side.z, x + this.side.x, y + this.side.y, z + this.side.z, k * 0.9);
      if (forks > 0 && depth < 2 && i > 1 && i < n - 1 && r.chance(0.16)) {
        forks--;
        const fl = L * r.float(0.2, 0.45) * (1 - t * 0.5);
        const fa = r.float(0, Math.PI * 2);
        this._channel(x, y, z, x + Math.cos(fa) * fl * 0.8, y - fl * r.float(0.3, 0.8), z + Math.sin(fa) * fl * 0.8, 0.5, 1, depth + 1);
      }
      px = x; py = y; pz = z;
    }
  }

  /** strike: from high in the ash cloud over (vx, vy, vz) down towards the cone (or across inside the cloud); top:
   *  where in the cloud it starts (the plume's high puffs), else over the vent leaning downwind */
  strike(vx, vy, vz, wind, top = null, side = null, bottom = null) {
    const r = this.rng;
    this.n = 0;
    this.side = side;
    const lean = r.float(4, 12);
    const tx = top ? top.x : vx + wind.x * lean + r.float(-9, 9), tz = top ? top.z : vz + wind.z * lean + r.float(-9, 9);
    const ty = top ? top.y : vy + r.float(22, 38);
    // most strike down into the cone or the plume's foot; one in four stays in the cloud (a sideways fork)
    // (look round 1: a given bottom, the far view's strike down onto the cone's flank, is never in the cloud)
    const inCloud = !bottom && r.chance(0.25);
    const bx = bottom ? bottom.x : inCloud ? tx + r.float(-14, 14) : vx + r.float(-4, 4);
    const bz = bottom ? bottom.z : inCloud ? tz + r.float(-14, 14) : vz + r.float(-4, 4);
    const by = bottom ? bottom.y : inCloud ? ty - r.float(6, 14) : vy + r.float(0, 3);
    this._channel(tx, ty, tz, bx, by, bz, 1, r.int(3, 5));
    this.top.set(tx, ty, tz);
    this.hit.set(bx, by, bz);
    this.age = 0;
    this.dur = r.float(0.28, 0.45);
    // two or three flickers: on, a gap, on again
    this.flick = [0, r.float(0.05, 0.09), r.float(0.12, 0.17), r.float(0.2, this.dur)];
    const g = this.lines.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aK.needsUpdate = true;
    g.setDrawRange(0, this.n * 2);
    return this;
  }

  /** the strike's brightness now (0..1) */
  get on() {
    const a = this.age;
    if (a >= this.dur) return 0;
    const f = this.flick;
    if (a < f[1]) return 1;
    if (a < f[2]) return 0.15;
    if (a < f[3]) return 0.85;
    return 0.5 * (1 - (a - f[3]) / Math.max(0.01, this.dur - f[3]));
  }

  update(dt) {
    this.age += dt;
    const on = this.on;
    this.material.uniforms.uOn.value = on;
    this.lines.visible = on > 0.01;
  }
}
