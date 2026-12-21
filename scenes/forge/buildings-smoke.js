import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { U } from '../../engine/material.js';
import { Rng } from '../../engine/noise.js';

// Chimney smoke for the forge town: Homestead's Smoke (scenes/homestead/buildings-fx.js), copied and changed.
//
// - Every source has its own weight (0 off .. about 2): buildings.js sets it from the town's warmth (a cold town
//   smokes thin; a house near a lit forge smokes thick) and from the source's kind (a stone stack puffs bigger than an
//   iron stovepipe).
// - Coal smoke: a sooty warm grey by day (it must read on the pale ash ground and on the black basalt alike), a
//   rust-brown at dusk, at night a dark violet-grey a step above the night with a warm underside near the chimney
//   (the ember in the pot and the lava's light).
// - A second palette for steam (the bath hut's vent and doorway): pale, quick and soft.
//
// The puffs use the engine's Particles for the simulation and buffers, with their own point material (GLSL3, two
// outputs, the shadow pass skipped, linear colours, a world-locked Bayer dither for the thinning).

// palettes in sRGB: day, low sun (the blood-orange dusk), night
const SMOKE = {
  day: { light: [0.44, 0.41, 0.43], shade: [0.34, 0.31, 0.345], warm: [0.58, 0.45, 0.38] },
  gold: { light: [0.5, 0.39, 0.37], shade: [0.34, 0.26, 0.3], warm: [0.66, 0.4, 0.27] },
  night: { light: [0.3, 0.225, 0.245], shade: [0.22, 0.17, 0.195], warm: [0.52, 0.26, 0.13] },
  cap: [0.56, 0.53, 0.55],
};
const STEAM = {
  day: { light: [0.8, 0.79, 0.78], shade: [0.66, 0.65, 0.67], warm: [0.82, 0.76, 0.7] },
  gold: { light: [0.8, 0.66, 0.6], shade: [0.6, 0.5, 0.52], warm: [0.84, 0.64, 0.5] },
  night: { light: [0.36, 0.31, 0.33], shade: [0.29, 0.25, 0.28], warm: [0.5, 0.33, 0.24] },
  cap: [0.84, 0.83, 0.82],
};

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
out vec3 vData;
out float vN;
uniform float uScale;
void main() {
  vData = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  vN = max(1.0, floor(aSize * uScale + 0.5));
  gl_PointSize = vN;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
in vec3 vData;
in float vN;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uWarm;
uniform vec2 uPixOrigin;
uniform float uPass;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float n = vN;
  vec2 px = floor(gl_PointCoord * n);
  if (n > 3.5 && length((px + 0.5) / n - 0.5) > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (bayer4(pix) >= vData.y) discard;
  float shadeSide = n > 2.5 ? step(n - 0.5, px.x + px.y) : 0.0;
  float t = max(step(0.5, vData.x), shadeSide);
  vec3 c = mix(uLight, uShade, t);
  c = mix(c, uWarm, vData.z * (1.0 - 0.5 * t));
  oColor = vec4(c, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

const frac = (v) => v - Math.floor(v);
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Smoke {
  /**
   * sources: [{ x, y, z, w (weight), size (puff size scale, default 1), spread (0.06) }]; opts: { steam, capacity,
   * name, rate (puffs a second per source at weight 1), rise, life }
   */
  constructor(scene, sources, { steam = false, capacity = 1400, name = 'buildings:smoke', rate = 2.0, rise = [0.5, 0.72], life = [4.4, 6.2], seed = 77 } = {}) {
    this.pal = steam ? STEAM : SMOKE;
    this.ps = new Particles({ capacity, lit: 0, name });
    this.uni = {
      uScale: { value: 12 },
      uLight: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      uShade: { value: new THREE.Vector3(0.4, 0.4, 0.4) },
      uWarm: { value: new THREE.Vector3(0.5, 0.45, 0.4) },
      uPixOrigin: U.uPixOrigin,
      uPass: U.uPass,
    };
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uni });
    this.ps.material.dispose();
    this.ps.material = mat;
    this.ps.points.material = mat;
    scene.add(this.ps.points);
    this.sources = sources;
    this.acc = sources.map((s, i) => frac(i * 0.618));
    this.rng = new Rng(seed);
    this.rate = rate;
    this.rise = rise;
    this.life = life;
    this.steam = steam;
    this.t = 0;
    this.wx = 0;
    this.wz = 0;
    this.spec = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, size: 0.2, color: [0, 1, 1], shape: 0, drag: 0, data: 0, glow: 0 };
    this._c = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._g = new THREE.Vector3();
    this._cap = new THREE.Vector3(...this.pal.cap);
    this.step = this._step.bind(this);
  }

  /** pre-run the simulation so the columns are already there on load */
  warm(env, seconds = 8) {
    for (let i = 0; i < seconds * 30; i++) this.update(1 / 30, env);
  }

  _tint(env) {
    const night = env ? env.night ?? U.uNight.value : U.uNight.value;
    const sun = U.uSunTint.value;
    const gold = smooth(0.14, 0.32, (sun.x - sun.z) / Math.max(0.3, sun.y)) * (1 - night);
    const grey = U.uWeatherGrey.value;
    const dark = U.uWeatherDark.value;
    const keys = ['light', 'shade', 'warm'];
    const P = this.pal;
    for (let k = 0; k < 3; k++) {
      const a = P.day[keys[k]], b = P.gold[keys[k]], c = P.night[keys[k]];
      const o = this._c[k];
      for (let j = 0; j < 3; j++) {
        let v = a[j] + (b[j] - a[j]) * gold;
        v += (c[j] - v) * night;
        o.setComponent(j, v);
      }
      const l = (o.x + o.y + o.z) / 3;
      o.lerp(this._g.set(l, l * 0.98, l * 0.97), Math.min(1, grey * 0.7)).multiplyScalar(0.6 + 0.4 * dark);
      if (k < 2) o.min(this._cap);
      this.uni[k === 0 ? 'uLight' : k === 1 ? 'uShade' : 'uWarm'].value.set(toLin(o.x), toLin(o.y), toLin(o.z));
    }
  }

  update(dt, env) {
    this.t += dt;
    this.uni.uScale.value = U.uPPU.value;
    this._tint(env);
    const night = U.uLamps.value;
    const wind = env ? env.windStrength : 0.3;
    const drift = 0.25 + wind * 1.7;
    this.wx = (env ? env.wind.x : 0.8) * drift;
    this.wz = (env ? env.wind.y : 0.5) * drift;
    const rate = this.rate * (1 + night * 0.4);
    const r = this.rng;
    const [r0, r1] = this.rise, [l0, l1] = this.life;
    for (let k = 0; k < this.sources.length; k++) {
      const s = this.sources[k];
      if (!(s.w > 0)) continue;
      this.acc[k] += dt * rate * s.w;
      while (this.acc[k] >= 1) {
        this.acc[k] -= 1;
        const o = this.spec;
        const sp = s.spread ?? 0.06;
        o.x = s.x + r.float(-sp, sp); o.y = s.y + r.float(0, 0.05); o.z = s.z + r.float(-sp, sp);
        o.vx = r.float(-0.05, 0.05) + (s.vx || 0); o.vy = r.float(r0, r1) * (s.rise || 1); o.vz = r.float(-0.05, 0.05) + (s.vz || 0);
        o.life = r.float(l0, l1) * (1 - wind * 0.3) * (s.life || 1);
        o.data = r.next() * 6.28; // the puff's own phase
        o.glow = s.size || 1; // (the puff's size scale rides in the glow slot: this shader draws no glow)
        o.size = (0.17 + 0.07 * frac(o.data * 7.13)) * o.glow;
        this.ps.emit(o);
      }
    }
    this.ps.update(dt, this.step);
  }

  _step(p, i, dt2) {
    const f = p.age / p.life;
    const ph = p.data;
    const sz = this.ps.glow[i];
    const t = this.t;
    p.vx += (this.wx * Math.min(1, f * 2.2) - p.vx) * dt2 * 0.9 + Math.sin(t * 1.1 + ph) * 0.05 * dt2;
    p.vz += (this.wz * Math.min(1, f * 2.2) - p.vz) * dt2 * 0.9 + Math.cos(t * 0.9 + ph) * 0.05 * dt2;
    p.vy *= 1 - dt2 * (this.steam ? 0.35 : 0.1);
    p.vx += (this.rng.next() - 0.5) * dt2 * 0.7 * f;
    p.vz += (this.rng.next() - 0.5) * dt2 * 0.7 * f;
    p.size = (0.17 + 0.07 * frac(ph * 7.13)) * (1 + (this.steam ? 2.0 : 1.5) * Math.min(1, f * 1.4)) * sz;
    const ps = this.ps;
    ps.r[i] = f > 0.32 + 0.28 * frac(ph * 3.71) ? 1 : 0;
    ps.g[i] = this.steam ? (f < 0.3 ? 1 : f < 0.6 ? 0.5 : 0.25) : f < 0.5 ? 1 : f < 0.72 ? 0.5 : 0.25;
    ps.b[i] = Math.max(0, 1 - f * 4.5);
    return true;
  }
}
