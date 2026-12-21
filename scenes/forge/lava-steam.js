import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { U } from '../../engine/material.js';
import { Rng, smoothstep } from '../../engine/noise.js';

// Steam for the lava module: the quench pools steaming hard, the clouds of steam where the falls meet the cloud sea
// or the gully's pool, and the thin hiss of vapour where lava meets rock. Copied from the Monastery's water-steam.js
// (scenes/monastery/water-steam.js, read only) and changed: warm ash greys instead of snow whites, two tints (the pools'
// teal, the lava's ember glow under a puff), and big puffs (a fall's steam cloud) keep showing zoomed out.
// Per puff the colour attribute carries (tone + seed, coverage, tint: 0..1 teal, 2..3 ember, 4..5 a soft puff with
// the teal tint). Sizes are metres. A soft puff (look round 2, R2-L1: the geysers' and the vents' steam) is a dithered
// veil, never a flat shape: 0.6 coverage at most, thinner at its rim and its lower half, its light and shade dithered
// into each other, and it keeps rising as it thins.

// sRGB by light: day, low sun, night (overcast greys and darkens them per frame)
const PAL = {
  day: { light: [0.76, 0.72, 0.7], body: [0.62, 0.58, 0.58], shade: [0.4, 0.43, 0.5], tint: [0.46, 0.62, 0.6], ember: [0.7, 0.56, 0.52] },
  gold: { light: [0.82, 0.68, 0.6], body: [0.66, 0.56, 0.55], shade: [0.44, 0.41, 0.48], tint: [0.5, 0.6, 0.58], ember: [0.8, 0.52, 0.42] },
  night: { light: [0.33, 0.28, 0.31], body: [0.27, 0.23, 0.27], shade: [0.2, 0.17, 0.21], tint: [0.18, 0.34, 0.35], ember: [0.62, 0.24, 0.1] },
};
const CAP = [0.84, 0.8, 0.78];

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
out vec3 vData;
out float vN;
uniform float uScale;
uniform float uMaxPx;
void main() {
  vData = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  vN = clamp(floor(aSize * uScale + 0.5), 1.0, uMaxPx);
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
uniform vec3 uBody;
uniform vec3 uShade;
uniform vec3 uTint;
uniform vec3 uTint2;
uniform vec2 uPixOrigin;
uniform float uPass;
uniform float uFar;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float n = vN;
  vec2 px = floor(gl_PointCoord * n);
  float tf = floor(vData.x + 0.001);
  float seed = (vData.x - tf) / 0.49;
  vec2 q = (px + 0.5) / n - 0.5;
  q.y *= 1.25;
  float a = atan(q.y, q.x);
  float lump = 0.36 + 0.14 * sin(a * 3.0 + seed * 31.0) + 0.07 * sin(a * 5.0 + seed * 17.0);
  float rr = length(q);
  if (n > 3.5 && rr > lump) discard;
  if (n > 2.5 && n < 3.5 && abs(px.x - 1.0) > 0.5 && abs(px.y - 1.0) > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (uFar > 0.3) pix += ivec2(int(seed * 4.0), int(fract(seed * 7.0) * 4.0));
  float tk = vData.z;
  bool soft = tk > 3.5;
  // (a puff at full coverage, a fall's heap at its height, is a solid billow to its rim; the rest thin at the rim)
  float cov = vData.y * (n > 5.5 && vData.y < 0.99 ? mix(1.0, 0.5, step(lump * 0.72, rr)) : 1.0);
  // (a soft puff thins towards its rim and over its lower half: it reads as vapour lifting off, never a cut-out)
  if (soft) cov = min(vData.y, 0.6) * (1.0 - 0.5 * smoothstep(lump * 0.45, lump, rr)) * (1.0 - 0.55 * smoothstep(-0.05, 0.4, q.y / max(lump, 0.2)));
  if (bayer4(pix) >= cov) discard;
  float dl = dot(q, vec2(-0.6, -0.8)) / max(lump, 0.2);
  float zone = 1.0;
  if (soft) {
    float dz = (bayer4(pix + ivec2(2, 1)) - 0.5) * 0.5;
    zone = dl + dz > 0.32 ? 0.0 : dl + dz < -0.15 ? 2.0 : 1.0;
  }
  else if (n > 3.5) zone = dl > 0.38 && rr > lump * 0.5 ? 0.0 : dl < -0.1 ? 2.0 : 1.0;
  else if (n > 2.5) zone = dl < 0.0 ? 2.0 : 1.0;
  if (tf > 0.5) zone = max(zone, 1.0) + step(dl, 0.2) * step(zone, 1.5);
  zone = min(zone, 2.0);
  vec3 c = zone < 0.5 ? uLight : zone < 1.5 ? uBody : uShade;
  // the tint: the pools' teal (0..1), or the lava's ember glow (2..3), strongest on the puff's under side
  bool ember = tk > 1.5 && !soft;
  float ta = soft ? tk - 4.0 : ember ? tk - 2.0 : tk;
  c = mix(c, ember ? uTint2 : uTint, ta * (ember ? 0.55 + 0.25 * zone : 1.0 - 0.3 * zone));
  oColor = vec4(c, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

const frac = (v) => v - Math.floor(v);
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

/**
 * sources: [{ kind: 'pool' | 'line' | 'point', x, y, z, r (pool), pts (line: [[x, y, z], ...]), spread (point), rate
 * (puffs a second), size, life, tint (0..1), ember (true: the tint is the lava's glow), cov, big (keep zoomed out) }]
 */
export class Steam {
  constructor(scene, sources, seed = 7501, capacity = 900) {
    this.ps = new Particles({ capacity, lit: 0, name: 'lava:steam' });
    this.uni = {
      uScale: { value: 12 },
      uMaxPx: { value: 64 },
      uFar: { value: 0 },
      uLight: { value: new THREE.Vector3(0.6, 0.6, 0.6) },
      uBody: { value: new THREE.Vector3(0.55, 0.55, 0.55) },
      uShade: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      uTint: { value: new THREE.Vector3(0.4, 0.5, 0.5) },
      uTint2: { value: new THREE.Vector3(0.6, 0.3, 0.1) },
      uPixOrigin: U.uPixOrigin,
      uPass: U.uPass,
    };
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uni });
    mat.name = 'lava:steam';
    this.ps.material.dispose();
    this.ps.material = mat;
    this.ps.points.material = mat;
    this.ps.points.name = 'lava:steam';
    scene.add(this.ps.points);
    this.sources = sources;
    this.acc = sources.map(() => 0);
    this.rng = new Rng(seed);
    this.t = 0;
    this.wx = 0;
    this.wz = 0;
    this.wind = 0.3;
    this.strength = 1;
    this.spec = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 4, size: 0.25, color: [0, 1, 1], shape: 0, drag: 0, data: 0, glow: 0 };
    this._c = Array.from({ length: 5 }, () => new THREE.Vector3());
    this._g = new THREE.Vector3();
    this._cap = new THREE.Vector3(CAP[0], CAP[1], CAP[2]);
    this.step = this._step.bind(this);
    this.on = true;
    this.keepVeil = 1;
    this.keepPlume = 1;
    this.far = 0;
  }

  add(src) {
    this.sources.push(src);
    this.acc.push(0);
    return src;
  }

  remove(src) {
    const i = this.sources.indexOf(src);
    if (i < 0) return false;
    this.sources.splice(i, 1);
    this.acc.splice(i, 1);
    return true;
  }

  warm(env, wind, seconds = 6) {
    for (let i = 0; i < seconds * 20; i++) this.update(1 / 20, env, wind);
  }

  _tint(env) {
    const night = env?.night ?? U.uNight.value;
    const sun = U.uSunTint.value;
    const gold = smoothstep(0.16, 0.32, (sun.x - sun.z) / Math.max(0.3, sun.y)) * (1 - night);
    const grey = U.uWeatherGrey.value;
    const dark = U.uWeatherDark.value;
    const keys = ['light', 'shade', 'tint', 'body', 'ember'];
    const names = ['uLight', 'uShade', 'uTint', 'uBody', 'uTint2'];
    for (let k = 0; k < 5; k++) {
      const a = PAL.day[keys[k]], b = PAL.gold[keys[k]], c = PAL.night[keys[k]];
      const o = this._c[k];
      for (let j = 0; j < 3; j++) {
        let v = a[j] + (b[j] - a[j]) * gold;
        v += (c[j] - v) * night;
        o.setComponent(j, v);
      }
      if (k !== 4) {
        const l = (o.x + o.y + o.z) / 3;
        o.lerp(this._g.set(l, l, l), Math.min(1, grey * (k === 2 ? 0.6 : 0.85))).multiplyScalar(0.6 + 0.4 * dark);
        o.min(this._cap);
      }
      this.uni[names[k]].value.set(toLin(o.x), toLin(o.y), toLin(o.z));
    }
  }

  /** wind: { x, z, strength } */
  update(dt, env, wind) {
    this.t += dt;
    const ppu = U.uPPU.value;
    this.uni.uScale.value = ppu;
    const k = smoothstep(4, 13, ppu);
    this.keepVeil = 0.05 + 0.95 * k * k;
    this.keepPlume = 0.25 + 0.75 * k * k * k;
    this.far = 1 - k;
    this.uni.uFar.value = this.far;
    // (zoomed out only the big puffs, a fall's heap, reach the cap: it stays big enough to read from the whole island)
    this.uni.uMaxPx.value = Math.round(40 + 40 * k);
    this._tint(env);
    const w = wind?.strength ?? env?.windStrength ?? 0.3;
    this.wind = w;
    const drift = 0.15 + w * 1.5;
    this.wx = (wind?.x ?? env?.wind?.x ?? 0.8) * drift;
    this.wz = (wind?.z ?? env?.wind?.y ?? 0.5) * drift;
    const r = this.rng;
    const k0 = this.on ? this.strength : 0;
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      if (s.on === false) continue;
      this.acc[i] += dt * s.rate * k0 * (s.k ?? 1);
      while (this.acc[i] >= 1) {
        this.acc[i] -= 1;
        const o = this.spec;
        if (s.kind === 'pool') {
          const a = r.float(0, Math.PI * 2), d = Math.sqrt(r.next()) * s.r * 0.88;
          o.x = s.x + Math.cos(a) * d; o.y = s.y + 0.05; o.z = s.z + Math.sin(a) * d;
        } else if (s.kind === 'line') {
          const p = s.pts[r.int(0, s.pts.length - 1)];
          o.x = p[0] + r.float(-0.2, 0.2); o.y = p[1] + 0.04; o.z = p[2] + r.float(-0.2, 0.2);
        } else {
          const sp = s.spread ?? 0.15;
          o.x = s.x + r.float(-sp, sp); o.y = s.y + r.float(0, 0.15); o.z = s.z + r.float(-sp, sp);
        }
        const up = s.up ?? 1;
        o.vx = r.float(-0.04, 0.04); o.vy = r.float(0.42, 0.62) * up * (1 - Math.min(0.5, w * 0.3)); o.vz = r.float(-0.04, 0.04);
        o.life = r.float(3.4, 5.6) * (s.life ?? 1) * (1 - Math.min(0.55, w * 0.32));
        // data: phase (0..6.28) + tint * 10 (0..100) + coverage * 1000 + 10000 when the tint is the ember's + 20000 soft
        o.data = r.next() * 6.28 + Math.round((s.tint ?? 1) * 9) * 10 + Math.round((s.cov ?? 1) * 8) * 1000 + (s.ember ? 10000 : 0) + (s.soft ? 20000 : 0);
        o.size = (s.size ?? 0.26) * (0.85 + 0.3 * frac(o.data * 7.13));
        o.glow = o.size; // (the shader ignores glow: it keeps the puff's start size)
        this.ps.emit(o);
      }
    }
    this.ps.update(dt, this.step);
  }

  _step(p, i, dt2) {
    const f = p.age / p.life;
    const soft = p.data >= 20000;
    const d = soft ? p.data - 20000 : p.data;
    const ember = d >= 10000;
    const dd = ember ? d - 10000 : d;
    const ph = dd % 10;
    const tint = (Math.floor(dd / 10) % 100) / 9;
    const cov = Math.floor(dd / 1000) / 8;
    const t = this.t;
    const k = Math.min(1, f * 2.6);
    p.vx += (this.wx * k - p.vx) * dt2 * 1.1 + Math.sin(t * 1.3 + ph) * 0.06 * dt2;
    p.vz += (this.wz * k - p.vz) * dt2 * 1.1 + Math.cos(t * 1.1 + ph) * 0.06 * dt2;
    p.vy *= 1 - dt2 * (soft ? 0.08 : 0.18);
    p.vx += (this.rng.next() - 0.5) * dt2 * 0.5 * f;
    p.vz += (this.rng.next() - 0.5) * dt2 * 0.5 * f;
    p.size = p.glow * (1 + 2.2 * Math.min(1, f * 1.25));
    const ps = this.ps;
    ps.r[i] = (f > 0.5 + 0.25 * frac(ph * 3.71) ? 1 : 0) + frac(ph * 5.17) * 0.49;
    // (a big puff, a fall's heap, stays a solid billow most of its life; the small ones thin out from their middle age)
    let g = soft
      ? Math.min(0.6, (f < 0.1 ? 0.55 : f < 0.45 ? 1 : f < 0.68 ? 0.72 : f < 0.85 ? 0.45 : 0.22) * cov)
      : p.glow > 0.9
        ? Math.min(1, (f < 0.06 ? 0.6 : f < 0.72 ? 1 : f < 0.86 ? 0.6 : 0.3) * cov)
        : Math.min(1, (f < 0.08 ? 0.5 : f < 0.5 ? 1 : f < 0.7 ? 0.75 : f < 0.86 ? 0.5 : 0.25) * cov);
    // zoomed out: a share of the small puffs only (by each puff's own seed), the big ones (a fall's cloud) all; a soft
    // puff never thickens when zoomed out
    const keep = soft ? (p.glow > 0.4 ? this.keepPlume : this.keepVeil) : p.glow > 0.9 ? 1 : p.glow > 0.4 ? this.keepPlume : this.keepVeil;
    if (this.far > 0) g = frac(ph * 5.17) > keep ? 0 : soft ? g : Math.min(1, g + 0.4 * smoothstep(0.5, 1, this.far));
    ps.g[i] = g;
    // (a fall's big heap keeps the lava's glow in its belly longer than a wisp does)
    const ta = Math.max(0, 1 - f * (ember ? (p.glow > 0.9 ? 0.75 : 1.1) : 1.5)) * tint * 0.85;
    ps.b[i] = soft ? 4 + ta : ember ? 2 + ta : ta;
    return true;
  }
}

/** the lava module's steam: the hiss along the waterline (thin wisps), and room for the pools' and the falls' own */
export function buildSteam({ plan, scene, world, env, ctx }) {
  const steam = new Steam(scene, [], 7501, 1400);
  // the hiss: thin wisps where lava meets rock, a point every few metres of waterline
  const pts = [];
  for (let s = 0; s < plan.nSeg; s += 14) pts.push([plan.segs[s * 4], plan.ys[s * 2] + 0.05, plan.segs[s * 4 + 1]]);
  const hiss = steam.add({ kind: 'line', pts, rate: pts.length * 0.09, size: 0.16, life: 0.55, tint: 0.8, ember: true, cov: 0.75 });
  const windNow = { x: 0.8, z: 0.5, strength: 0.3 };
  const _w = new THREE.Vector3();
  const readWind = (x, y, z, out) => {
    const W = world.wind || ctx.modules?.sky?.wind;
    if (W?.at) {
      W.at(x, y, z, _w);
      const s = Math.hypot(_w.x, _w.z);
      out.strength = s;
      out.x = s > 1e-4 ? _w.x / s : env.wind.x;
      out.z = s > 1e-4 ? _w.z / s : env.wind.y;
    } else {
      out.x = env.wind.x;
      out.z = env.wind.y;
      out.strength = env.windStrength;
    }
    return out;
  };
  let warmed = false;
  return {
    steam,
    hiss,
    add: (src) => steam.add(src),
    remove: (src) => steam.remove(src),
    update(dt, t, k) {
      // more vapour in the Steam weather and the rain of embers, at night, when hot
      const w = env.weights;
      steam.strength = 0.75 + 0.35 * (k?.night ?? 0) + 0.6 * (w?.fog ?? 0) + 0.3 * (w?.rain ?? 0);
      hiss.rate = pts.length * (0.06 + 0.08 * (k?.heat ?? 0.5) + 0.12 * (w?.fog ?? 0) + 0.2 * (w?.rain ?? 0));
      readWind(plan.lake.x, plan.lake.y + 2, plan.lake.z, windNow);
      if (!warmed) {
        warmed = true;
        steam.warm(env, windNow, 6);
      }
      steam.update(dt, env, windNow);
    },
  };
}
