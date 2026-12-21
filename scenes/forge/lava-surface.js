import * as THREE from 'three';
import { U, HEAT_GLSL, lightCapNow, MAX_LIGHTS } from '../../engine/material.js';
import { ramp } from '../../engine/palette.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { vnoise, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import './lava-ramps.js';

// The Lava Lake and the three lava rivers (docs/forge/lava.md):
//
//   planLava(L, H)       where the lava is: the lake, the rivers as stations (level, half width, speed, the flow
//                        coordinate), the waterline (a marching-squares contour of ground against lava level, with the
//                        outward normal at every point) and edgeAt(x, z) (metres to the waterline)
//   buildSurface(plan)   one mesh, one material: the lake (a grid) and the rivers (ribbons), the crust shader
//   buildBanks(plan)     the hot lip of the banks: a ribbon draped on the ground along the whole waterline, glowing
//
// The surface is never a floating sheet: the lake's grid and the rivers' ribbons reach a little under the banks, so
// the shore is always where the ground rises out of the lava. Plates of dark crust drift with the flow (the lake turns
// slowly and drifts towards its outlet, the rivers carry them downstream, stretched where they run fast), part and
// rejoin along their seams, crack now and then; molten orange shows in the seams and in a ragged band along the banks,
// warm yellow only in the hottest seams. Bubbles and splashes come from the CPU (lava.js) as a list of events.

const TAU = Math.PI * 2;
export const MAX_BUB = 48;
/** the plates' speed at the reference flow (m/s): the rivers' flow coordinate is in metres at this speed */
export const VREF = 0.2;

// ---------------------------------------------------------------------------------------------
// shared GLSL (the lava, its banks, the falls, the pools)

export function glslUniforms(nl) {
  return /* glsl */ `
uniform float uTime;
uniform float uPass;
uniform sampler2D uPalette;
uniform float uSeason;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform float uSkyAmt;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
uniform float uShadowSoft;
uniform float uShadowSoftPx;
uniform vec4 uLightPos[${nl}];
uniform vec4 uLightCol[${nl}];
uniform vec4 uLightBoxMin[${nl}];
uniform vec4 uLightBoxMax[${nl}];
uniform int uLightCount;
uniform float uLamps;
uniform float uWeatherDark;
uniform float uWeatherGrey;
uniform float uPPU;
uniform vec2 uPixOrigin;
uniform float uCloudShadow;
uniform vec2 uCloudOffset;
uniform float uCloudScale;
uniform vec3 uCamDir;
uniform float uLavaHeat;
uniform float uLavaPulse;
`;
}

export function glslCommon(nl) {
  return /* glsl */ `
float iHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 iHash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float iHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float iNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(iHash3(i), iHash3(i + vec3(1, 0, 0)), f.x), mix(iHash3(i + vec3(0, 1, 0)), iHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(iHash3(i + vec3(0, 0, 1)), iHash3(i + vec3(1, 0, 1)), f.x), mix(iHash3(i + vec3(0, 1, 1)), iHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float iNoise2(vec2 p) { return iNoise(vec3(p, 0.5)); }
float iFbm(vec2 p) { return iNoise2(p) * 0.55 + iNoise2(p * 2.07 + 3.1) * 0.3 + iNoise2(p * 4.3 + 7.7) * 0.15; }
// how hard the lava laps against the bank here (0..1): long stretches where it rolls up the rock, others where the
// crust touches it, changing slowly (the lava's edge and the banks' lip read it alike)
float lapK(vec2 P, float t) {
  float n = iNoise2(P * 0.9 + vec2(t * 0.03, -t * 0.02));
  return smoothstep(0.3, 0.7, n) * (0.65 + 0.35 * sin(t * 0.7 + (P.x + P.y) * 1.3));
}
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
vec3 pal(float r, float tone) {
  int s = int(floor(mod(uSeason + 0.001, 4.0)));
  return texelFetch(uPalette, ivec2(int(clamp(tone, 0.0, 7.0)), int(r) * 4 + s), 0).rgb;
}
// a tone value (0..n) to a whole tone with an ordered dither between neighbours
float ditherTone(float tv, float bay, float n) {
  tv = clamp(tv, 0.0, n);
  return min(floor(tv) + step(bay, fract(tv) - 0.001), n);
}
const vec2 POISSON[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));
float shadowAt(vec3 wp, vec3 n, vec3 ng) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + n * 0.06, 1.0);
  vec3 s = sc.xyz / sc.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  vec3 r0 = vec3(uShadowMatrix[0][0], uShadowMatrix[1][0], uShadowMatrix[2][0]);
  vec3 r1 = vec3(uShadowMatrix[0][1], uShadowMatrix[1][1], uShadowMatrix[2][1]);
  vec3 r2 = vec3(uShadowMatrix[0][2], uShadowMatrix[1][2], uShadowMatrix[2][2]);
  float ia = inversesqrt(dot(r0, r0));
  float b = length(r2);
  float rad = max(uShadowSoftPx / (uPPU * ia), uShadowTexel.x * uShadowSoft);
  float ndl = max(-dot(ng, r2) / b, 0.08);
  vec2 gm = vec2(dot(ng, r0), dot(ng, r1)) * ia / ndl;
  gm *= min(1.0, 12.0 / max(length(gm), 1e-4));
  vec2 g = gm * b * ia;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = POISSON[i] * rad;
    sum += step(s.z + dot(g, o) - 0.0009, texture(uShadowMap, s.xy + o).r);
  }
  return sum / 12.0;
}
// the scene's lights over the light cap, with their boxes (the land's rule, a softer falloff): the banded amount, and
// the light's colour in lampC
float lampsAt(vec3 wp, vec3 N, ivec2 pix, out vec3 lampC) {
  vec3 lampCol = vec3(0.0);
  float lampI = 0.0;
  for (int i = 0; i < ${nl}; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - wp;
    float r = uLightPos[i].w;
    float dd = dot(L, L);
    if (r > 0.0 && dd < r * r) {
      float d = sqrt(dd);
      float att = 1.0 - d / r;
      att *= att;
      vec4 bx = uLightBoxMax[i];
      if (bx.w > 0.5) {
        vec4 bn = uLightBoxMin[i];
        vec3 o3 = max(bn.xyz - wp, wp - bx.xyz);
        att *= clamp(1.0 - max(max(o3.x, o3.y), o3.z) / max(bn.w, 1e-3), 0.0, 1.0);
      }
      float nl = clamp(dot(N, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
  lampC = lampI > 1e-4 ? lampCol / lampI : vec3(0.0);
  return floor(clamp(lampI, 0.0, 1.5) * 4.0 + bayer4(pix + 2)) / 4.0;
}
`;
}

/** the light cap the custom shaders size their light arrays to (the scene's, or the island's 24) */
export const lightN = () => Math.max(MAX_LIGHTS, lightCapNow() || 0);

// ---------------------------------------------------------------------------------------------
// the plan

/** stations along a polyline [[x, z, ...rest]] every `step` m: [{ x, z, s, dx, dz, seg, t }] */
export function stations(pts, step) {
  const out = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-4) continue;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const n = Math.max(1, Math.ceil(len / step));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, s: acc + len * t, dx, dz, seg: i, t });
    }
    acc += len;
  }
  const l = pts[pts.length - 1], p = out[out.length - 1];
  out.push({ x: l[0], z: l[1], s: acc, dx: p.dx, dz: p.dz, seg: pts.length - 2, t: 1 });
  return out;
}

/**
 * Where the lava is. H(x, z): the drawn ground's height. Returns
 * { lake, rivers: [{ name, i, st: [{ x, z, s, y, hw, speed, along, dx, dz }], len, toLake, fromLake }], level(x, z),
 *   segs (Float32Array x0 z0 x1 z1 per waterline segment), norms (nx0 nz0 nx1 nz1, towards the dry ground), ys,
 *   edgeAt(x, z) (metres to the waterline, + in the lava, - on dry ground, capped at 3), share(x, z, ri) }
 */
export function planLava(L, H) {
  const LK = L.LAVA.lake;
  const lake = { x: LK.x, z: LK.z, y: LK.y, r: LK.r };
  // (Lowlands) the Lava Harbour's lagoon: a second basin, under the main fall
  const LG = L.LAVA.lagoon;
  const lagoon = LG && L.lagoonDist ? { x: LG.x, z: LG.z, y: LG.y, r: LG.r } : null;
  const lagD = (x, z) => (lagoon ? L.lagoonDist(x, z) : 99);
  const basinD = (x, z) => Math.min(L.lakeDist(x, z), lagD(x, z));
  const rivers = L.LAVA.rivers.map((rv, i) => {
    const S = [0];
    for (let k = 1; k < rv.pts.length; k++) S.push(S[k - 1] + Math.hypot(rv.pts[k][0] - rv.pts[k - 1][0], rv.pts[k][1] - rv.pts[k - 1][1]));
    const first = rv.pts[0], last = rv.pts[rv.pts.length - 1];
    return { name: rv.name, i, src: rv, S, len: S[S.length - 1], fromLake: basinD(first[0], first[1]) < 1.15, toLake: basinD(last[0], last[1]) < 1.15 };
  });

  // ---- the level of the lava near (x, z): a bucket grid of the rivers' points ----
  const B = 2;
  const buckets = new Map();
  const bkey = (i, j) => i * 4096 + j;
  rivers.forEach((rv) => rv.src.pts.forEach((p, k) => {
    const key = bkey(Math.floor(p[0] / B) + 2048, Math.floor(p[1] / B) + 2048);
    let a = buckets.get(key);
    if (!a) buckets.set(key, (a = []));
    a.push(rv.i, k);
  }));
  const wobAt = (s) => 1 + (vnoise(s * 0.3 + 5, 1, 771) - 0.5) * 0.22;
  const riverNear = (x, z, reach) => {
    const bi = Math.floor(x / B) + 2048, bj = Math.floor(z / B) + 2048;
    let best = -1, bk = -1, bd = Infinity;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      const a = buckets.get(bkey(bi + di, bj + dj));
      if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const p = rivers[a[q]].src.pts[a[q + 1]];
        const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
        if (d < bd) { bd = d; best = a[q]; bk = a[q + 1]; }
      }
    }
    if (best < 0) return null;
    const rv = rivers[best];
    const P = rv.src.pts;
    // refine on the two segments round the nearest point
    let out = null;
    for (const k0 of [bk - 1, bk]) {
      if (k0 < 0 || k0 >= P.length - 1) continue;
      const a = P[k0], b = P[k0 + 1];
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const ll = ex * ex + ez * ez || 1;
      const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / ll);
      const px = a[0] + ex * t, pz = a[1] + ez * t;
      const d = Math.hypot(x - px, z - pz);
      if (!out || d < out.d) {
        const s = lerp(rv.S[k0], rv.S[k0 + 1], t);
        out = { ri: best, d, s, y: lerp(a[2], b[2], t), hw: lerp(a[3], b[3], t) * wobAt(s), dx: ex / Math.sqrt(ll), dz: ez / Math.sqrt(ll), side: (x - px) * -ez + (z - pz) * ex >= 0 ? 1 : -1 };
      }
    }
    return out && out.d < out.hw + reach ? out : null;
  };
  /** the lava level near (x, z): { y, kind (0 lake, 1 river), river? } or null */
  const level = (x, z) => {
    const ld = L.lakeDist(x, z);
    if (ld < 1.0) return { y: lake.y, kind: 0, ld };
    const gd = lagD(x, z);
    if (gd < 1.0) return { y: lagoon.y, kind: 2, ld: gd };
    const r = riverNear(x, z, 2.6);
    if (r) return { y: r.y, kind: 1, river: r, ld };
    if (ld < 1.4) return { y: lake.y, kind: 0, ld };
    if (gd < 1.4) return { y: lagoon.y, kind: 2, ld: gd };
    return null;
  };

  // ---- the waterline: marching squares on f = ground - lava level, near the lava only ----
  const g = 0.2;
  const CB = 2; // coarse cell (m) = 10 fine cells
  const bx0 = L.BOUNDS.x0, bz0 = L.BOUNDS.z0;
  const fv = new Map();
  const fAt = (i, j) => {
    const key = i * 100003 + j;
    let v = fv.get(key);
    if (v !== undefined) return v;
    const x = bx0 + i * g, z = bz0 + j * g;
    if (L.edgeDist(x, z) < 0.2) v = NaN;
    else {
      const lv = level(x, z);
      v = lv ? H(x, z) - lv.y : 1;
    }
    fv.set(key, v);
    return v;
  };
  const fXZ = (x, z) => {
    const lv = level(x, z);
    return lv ? H(x, z) - lv.y : 1;
  };
  const segs = [], norms = [], ys = [];
  const nCache = new Map();
  const normalAt = (x, z) => {
    const key = `${Math.round(x * 500)},${Math.round(z * 500)}`;
    let n = nCache.get(key);
    if (n) return n;
    const e = 0.18;
    let gx = fXZ(x + e, z) - fXZ(x - e, z), gz = fXZ(x, z + e) - fXZ(x, z - e);
    const l = Math.hypot(gx, gz);
    if (l < 1e-5) { gx = 1; gz = 0; } else { gx /= l; gz /= l; }
    n = [gx, gz];
    nCache.set(key, n);
    return n;
  };
  const NI = Math.ceil((L.BOUNDS.x1 - bx0) / CB), NJ = Math.ceil((L.BOUNDS.z1 - bz0) / CB);
  const K = CB / g;
  for (let ci = 0; ci < NI; ci++) for (let cj = 0; cj < NJ; cj++) {
    const cx = bx0 + (ci + 0.5) * CB, cz = bz0 + (cj + 0.5) * CB;
    if (L.lavaDist(cx, cz) > 2.4) continue;
    for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
      const i = ci * K + a, j = cj * K + b;
      const v0 = fAt(i, j), v1 = fAt(i + 1, j), v2 = fAt(i + 1, j + 1), v3 = fAt(i, j + 1);
      if (!(Number.isFinite(v0) && Number.isFinite(v1) && Number.isFinite(v2) && Number.isFinite(v3))) continue;
      let code = (v0 < 0 ? 1 : 0) | (v1 < 0 ? 2 : 0) | (v2 < 0 ? 4 : 0) | (v3 < 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const x0 = bx0 + i * g, z0 = bz0 + j * g;
      // edge points: 0 bottom (v0-v1), 1 right (v1-v2), 2 top (v3-v2), 3 left (v0-v3)
      const E = (k) => {
        if (k === 0) { const t = v0 / (v0 - v1); return [x0 + t * g, z0]; }
        if (k === 1) { const t = v1 / (v1 - v2); return [x0 + g, z0 + t * g]; }
        if (k === 2) { const t = v3 / (v3 - v2); return [x0 + t * g, z0 + g]; }
        const t = v0 / (v0 - v3); return [x0, z0 + t * g];
      };
      const pairs = [];
      switch (code) {
        case 1: case 14: pairs.push([3, 0]); break;
        case 2: case 13: pairs.push([0, 1]); break;
        case 3: case 12: pairs.push([3, 1]); break;
        case 4: case 11: pairs.push([1, 2]); break;
        case 6: case 9: pairs.push([0, 2]); break;
        case 7: case 8: pairs.push([3, 2]); break;
        case 5: case 10: {
          const c = (v0 + v1 + v2 + v3) / 4;
          if ((c < 0) === (code === 5)) pairs.push([3, 2], [0, 1]);
          else pairs.push([3, 0], [1, 2]);
          break;
        }
      }
      for (const [ka, kb] of pairs) {
        const A = E(ka), Bp = E(kb);
        if (Math.hypot(Bp[0] - A[0], Bp[1] - A[1]) < 1e-4) continue;
        const nA = normalAt(A[0], A[1]), nB = normalAt(Bp[0], Bp[1]);
        segs.push(A[0], A[1], Bp[0], Bp[1]);
        norms.push(nA[0], nA[1], nB[0], nB[1]);
        const la = level(A[0], A[1]), lb = level(Bp[0], Bp[1]);
        ys.push(la ? la.y : lake.y, lb ? lb.y : lake.y);
      }
    }
  }
  const nSeg = segs.length / 4;

  // ---- edgeAt: metres to the waterline (a bucket grid of the segments) ----
  const EB = 1.5;
  const eb = new Map();
  for (let s = 0; s < nSeg; s++) {
    const mx = (segs[s * 4] + segs[s * 4 + 2]) / 2, mz = (segs[s * 4 + 1] + segs[s * 4 + 3]) / 2;
    const key = bkey(Math.floor(mx / EB) + 2048, Math.floor(mz / EB) + 2048);
    let a = eb.get(key);
    if (!a) eb.set(key, (a = []));
    a.push(s);
  }
  const edgeAt = (x, z, wet) => {
    const bi = Math.floor(x / EB) + 2048, bj = Math.floor(z / EB) + 2048;
    let bd = 9;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      const a = eb.get(bkey(bi + di, bj + dj));
      if (!a) continue;
      for (const s of a) {
        const ax = segs[s * 4], az = segs[s * 4 + 1], ex = segs[s * 4 + 2] - ax, ez = segs[s * 4 + 3] - az;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1));
        const d = (x - ax - ex * t) ** 2 + (z - az - ez * t) ** 2;
        if (d < bd) bd = d;
      }
    }
    const d = Math.min(3, Math.sqrt(bd));
    const w = wet === undefined ? fXZ(x, z) < 0 : wet;
    return w ? d : -d;
  };

  // ---- the rivers as stations: level, half width, speed, the flow coordinate ----
  for (const rv of rivers) {
    const P = rv.src.pts;
    // carried on into the lake at an end that meets it (so the lake can hand over in a dither)
    const pts = P.map((p) => [p[0], p[1], p[2], p[3]]);
    if (rv.fromLake) {
      const a = P[0], b = P[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      pts.unshift([a[0] - ((b[0] - a[0]) / l) * 2.6, a[1] - ((b[1] - a[1]) / l) * 2.6, a[2], a[3]]);
    }
    if (rv.toLake) {
      const a = P[P.length - 2], b = P[P.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      pts.push([b[0] + ((b[0] - a[0]) / l) * 2.6, b[1] + ((b[1] - a[1]) / l) * 2.6, b[2], b[3]]);
    }
    let st = stations(pts, 0.3);
    const lead = rv.fromLake ? 2.6 : 0;
    // a river that runs off the island ends at the rim (its fall takes over there): the lip
    if (!rv.toLake) {
      const k = st.findIndex((q, i) => i > 4 && L.edgeDist(q.x, q.z) < 0.35);
      if (k > 0) st = st.slice(0, k + 1);
    }
    for (const q of st) {
      const a = pts[q.seg], b = pts[q.seg + 1];
      q.y = lerp(a[2], b[2], q.t);
      q.s0 = q.s - lead; // the plan's s (negative in the lead-in)
      q.hw = lerp(a[3], b[3], q.t) * wobAt(Math.max(0, q.s0));
    }
    // speed from the slope (over about 3 m), faster over the last metres before a fall's lip
    const n = st.length;
    for (let k = 0; k < n; k++) {
      const a = st[Math.max(0, k - 5)], b = st[Math.min(n - 1, k + 5)];
      const slope = Math.max(0, (a.y - b.y) / Math.max(0.3, b.s - a.s));
      let v = clamp(0.14 + slope * 2.3, 0.12, 2.6);
      if (!rv.toLake) v *= 1 + 1.6 * smoothstep(st[n - 1].s - 4, st[n - 1].s, st[k].s);
      st[k].speed = v;
    }
    // the flow coordinate: metres at the reference speed (plates stretch where it runs fast)
    let along = 0;
    st[0].along = 0;
    for (let k = 1; k < n; k++) {
      const ds = st[k].s - st[k - 1].s;
      along += (ds * VREF * 2) / (st[k].speed + st[k - 1].speed);
      st[k].along = along;
    }
    rv.st = st;
    rv.lead = lead;
    if (!rv.toLake) {
      const e = st[n - 1];
      rv.lip = { x: e.x, z: e.z, y: e.y, dx: e.dx, dz: e.dz, hw: e.hw, speed: e.speed };
    }
  }

  /** the share of (x, z) the river ri draws where it meets the lake (0 the lake's, 1 the river's), dithered between */
  const share = (x, z) => {
    const ld = basinD(x, z);
    return smoothstep(0.8, 1.0, ld);
  };

  return { lake, lagoon, lagD, rivers, level, riverNear, segs: new Float32Array(segs), norms: new Float32Array(norms), ys: new Float32Array(ys), nSeg, edgeAt, share, fXZ };
}

// ---------------------------------------------------------------------------------------------
// the surface mesh: the lake (kind 0, a grid) and the rivers (kind 1, ribbons)

export function buildSurface(plan, L, H) {
  const pos = [], aF = [], aE = [], idx = [];
  const vert = (x, y, z, along, across, speed, kind, edge, share, ri) => {
    pos.push(x, y, z);
    aF.push(along, across, speed, kind);
    aE.push(edge, share, ri, 0);
    return pos.length / 3 - 1;
  };
  // ---- the lake (and the lagoon): a 0.3 m grid out to just under its banks ----
  let lakeTris = 0;
  const basin = (lk, distFn, ri) => {
    const G = 0.3, R = lk.r * 1.32;
    const nx = Math.ceil((2 * R) / G) + 1;
    const ids = new Int32Array(nx * nx).fill(-1);
    for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
      const x = lk.x - R + i * G, z = lk.z - R + j * G;
      if (distFn(x, z) > 1.1) continue;
      const wet = H(x, z) < lk.y + 0.02;
      const e = plan.edgeAt(x, z, wet);
      // (where a river leaves or joins, the river draws: the basin hands over in a dither)
      const r = plan.riverNear(x, z, 0.8);
      const sh = r ? plan.share(x, z) : 0;
      ids[j * nx + i] = vert(x, lk.y, z, 0, 0, 0, 0, e, sh, ri);
    }
    for (let j = 0; j < nx - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = ids[j * nx + i], b = ids[j * nx + i + 1], c = ids[(j + 1) * nx + i], d = ids[(j + 1) * nx + i + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      // only where some lava shows (or nearly)
      if (Math.max(aE[a * 4], aE[b * 4], aE[c * 4], aE[d * 4]) < -0.35) continue;
      idx.push(a, c, b, b, c, d);
      lakeTris += 2;
    }
  };
  basin(plan.lake, (x, z) => L.lakeDist(x, z), -1);
  if (plan.lagoon) basin(plan.lagoon, plan.lagD, -2);
  // ---- the rivers: ribbons across the bed, their edges tucked under the banks ----
  let riverTris = 0;
  for (const rv of plan.rivers) {
    let prev = null;
    for (const q of rv.st) {
      const nx2 = -q.dz, nz2 = q.dx;
      const W = q.hw + 0.4;
      const row = [];
      for (const f of [-1, -0.74, -0.48, -0.24, 0, 0.24, 0.48, 0.74, 1]) {
        const o = f * W;
        const x = q.x + nx2 * o, z = q.z + nz2 * o;
        const wet = H(x, z) < q.y + 0.02;
        const e = plan.edgeAt(x, z, wet);
        const inLake = rv.fromLake && q.s0 < 1.5 ? 1 : rv.toLake && q.s > rv.st[rv.st.length - 1].s - rv.lead - 4.1 ? 1 : 0;
        const sh = inLake ? plan.share(x, z) : 1;
        row.push(vert(x, q.y, z, q.along, o, q.speed, 1, e, sh, rv.i));
      }
      if (prev) for (let k = 0; k < row.length - 1; k++) {
        // (wound to face up)
        idx.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
        riverTris += 2;
      }
      prev = row;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(aF, 4));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(aE, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return { geometry: g, tris: idx.length / 3, lakeTris, riverTris };
}

// ---------------------------------------------------------------------------------------------
// the surface shader

const VERT = /* glsl */ `
in vec4 aFlow;
in vec4 aEdge;
out vec3 vWorld;
out vec4 vFlow;
out vec4 vEdge;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vFlow = aFlow;
  vEdge = aEdge;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = (nl) => /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${glslUniforms(nl)}
${HEAT_GLSL}
uniform float uRampCrust;
uniform float uRampMolten;
uniform float uRampEmber;
uniform float uRampSkin;
uniform float uT;          // simulation time
uniform float uFlowT;      // the flow's phase (seconds at the reference flow; runs faster in a surge)
uniform vec4 uLake;        // xy the lake's centre (x, z), z the drift heading (rad), w its turn (rad/s)
uniform vec4 uLagoon;      // the same for the Lava Harbour's lagoon
uniform vec4 uFoot;        // xy where the main fall lands in the lagoon, z the churn's radius (0: none)
uniform vec4 uK;           // x heat (0..1, the module's), y night (0..1), z surge (0..1), w the pulse
uniform vec4 uBub[${MAX_BUB}];   // x, z, start time, size (m)
uniform vec4 uBubK[${MAX_BUB}];  // life (s), kind (0 bubble, 1 splash), seed, -
uniform int uBubN;
in vec3 vWorld;
in vec4 vFlow;
in vec4 vEdge;
${glslCommon(nl)}

// Voronoi with the distance to the nearest border (two passes): the plates of crust
// out: x distance to the border (cell units), yz the nearest cell's id, w the seam's own hash (the same seen from
// either plate, so a seam has one nature along its length); rel the pixel from the cell's point, bn the border's
// normal (towards it, cell space)
vec4 plates(vec2 q, out vec2 rel, out vec2 bn) {
  vec2 ip = floor(q), fp = fract(q);
  vec2 mg = vec2(0.0), mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 gg = vec2(float(i), float(j));
    vec2 o = 0.15 + 0.7 * iHash22(ip + gg);
    vec2 r = gg + o - fp;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = gg; }
  }
  float bd = 8.0;
  float nh = 0.0;
  bn = vec2(1.0, 0.0);
  vec2 me = ip + mg;
  // (3 x 3 round the nearest cell is enough with the points kept off the cells' edges)
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 gg = mg + vec2(float(i), float(j));
    vec2 o = 0.15 + 0.7 * iHash22(ip + gg);
    vec2 r = gg + o - fp;
    vec2 dr = r - mr;
    if (dot(dr, dr) > 1e-5) {
      vec2 nn = normalize(dr);
      float d = dot(0.5 * (mr + r), nn);
      if (d < bd) {
        bd = d;
        bn = nn;
        vec2 him = ip + gg;
        nh = iHash((me + him) * 0.731 + abs(me - him) * 1.37 + 0.5);
      }
    }
  }
  rel = -mr;
  return vec4(bd, me, nh);
}

void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  // where a river meets the lake the two hand over in a dither (each draws its own share)
  float share = vEdge.y;
  bool isRiver = vFlow.w > 0.5;
  if (isRiver ? bay > share + 0.03 : bay < share - 0.03) discard;

  vec2 P = vWorld.xz;
  float t = uT;
  float ft = uFlowT;
  float apx = 1.0 / max(uPPU, 1.0);
  float heat = uK.x, night = uK.y, surge = uK.z, pulse = uK.w;
  float edge = vEdge.x;      // metres to the bank (+ in the lava)
  float speed = vFlow.z;

  // ---- the flow: where the plates are now ----
  vec2 q;
  float scale;
  if (isRiver) {
    // along the river at the reference speed (stretched where it runs fast), across in metres
    q = vec2(vFlow.x - ${VREF.toFixed(3)} * ft, vFlow.y);
    scale = 0.8;
    // a little wander across, so the plates don't run on rails
    q.y += 0.18 * sin(q.x * 0.9 + vFlow.y * 0.7);
  } else {
    // the lake (and the lagoon) turns slowly round its middle and drifts towards its outlet
    vec4 B = vEdge.z < -1.5 ? uLagoon : uLake;
    vec2 c = B.xy;
    float a = -B.w * ft;
    vec2 d = P - c;
    d = vec2(cos(a) * d.x - sin(a) * d.y, sin(a) * d.x + cos(a) * d.y);
    vec2 dir = vec2(cos(B.z), sin(B.z));
    q = c + d - dir * 0.06 * ft;
    // a slow warp, so the plates change shape as they go
    q += (vec2(iNoise2(P * 0.16 + 3.0), iNoise2(P * 0.16 + 11.0)) - 0.5) * 1.4;
    scale = 0.78;
  }
  // q per screen pixel: the plates' borders and the shore are measured in art pixels, whatever the zoom and the tilt
  vec2 qdx = dFdx(q), qdy = dFdy(q);
  float edgeG = max(length(vec2(dFdx(edge), dFdy(edge))), 1e-5);
  float zoomK = smoothstep(5.0, 12.0, uPPU);
  // ---- the plates: rafts, plates and floes ----
  // big rafts in the lake's slow middle; towards the banks, the outlets and where it runs fast a raft breaks into
  // plates and a plate into floes, so the sizes vary 3 to 1 and more inside a view. Here and there a rift where the
  // crust has broken into small floes on open molten lava.
  float big = iNoise2(q * 0.12 + 5.0);
  float shore = 1.0 - smoothstep(0.1, (isRiver ? 0.35 : 0.6) + 0.3 * iNoise2(P * 1.3), edge);
  float nearB = 1.0 - smoothstep(isRiver ? 0.15 : 0.4, isRiver ? 0.8 : 3.4, edge);
  // where the main fall lands in the lagoon the crust is broken up and churned molten
  float footK = uFoot.z > 0.0 ? 1.0 - smoothstep(uFoot.z * 0.5, uFoot.z * 1.6, length(P - uFoot.xy)) : 0.0;
  nearB = max(nearB, footK);
  float fastK = smoothstep(0.35, 1.3, speed);
  // (a rift is a ragged band a metre or two wide that meanders through the crust, wider in a surge)
  float rift = 1.0 - smoothstep(0.016 + 0.03 * surge, 0.04 + 0.03 * surge, abs(iNoise2(q * 0.11 + 9.0) - 0.5) + 0.03 * (iNoise2(q * 0.9) - 0.5));
  bool inRift = rift > bayer4(pix + ivec2(2, 1)) * 0.98 + 0.01;
  vec2 rel, bn;
  float bd, seamH, lvl;
  vec2 cid;
  if (inRift) {
    vec4 R = plates(q * 2.1 + 13.0, rel, bn);
    bd = R.x / 2.1; cid = R.yz + 101.0; seamH = R.w; lvl = 3.0;
  } else {
    float sA = isRiver ? 0.55 : 0.4;
    vec4 A = plates(q * sA, rel, bn);
    bd = A.x / sA; cid = A.yz; seamH = A.w; lvl = 0.0;
    float pB = isRiver ? 0.3 + 0.25 * nearB + 0.45 * fastK : 0.16 + 0.62 * nearB + 0.25 * (1.0 - big);
    if (iHash(A.yz + 0.37) < pB) {
      vec2 rB, nB;
      vec4 B = plates(q * 0.95 + 31.7, rB, nB);
      float bdB = B.x / 0.95;
      cid = B.yz + 57.0; rel = rB; lvl = 1.0;
      if (bdB < bd) { bd = bdB; bn = nB; seamH = B.w; }
      if (iHash(B.yz + 3.3) < (isRiver ? 0.25 : 0.5) * nearB * nearB + 0.3 * fastK) {
        vec2 rC, nC;
        vec4 C = plates(q * 1.9 + 77.1, rC, nC);
        float bdC = C.x / 1.9;
        cid = C.yz + 211.0; rel = rC; lvl = 2.0;
        // (the floes jam together: their own seams are mostly closed)
        if (bdC < bd) { bd = bdC; bn = nC; seamH = 0.25 + 0.75 * C.w; }
      }
    }
  }
  float ch = iHash(cid);
  // art pixels to the border, and which side of the plate it is on (> 0: its far, top edge on the screen)
  vec2 gs = vec2(dot(qdx, bn), dot(qdy, bn));
  float gl = max(length(gs), 1e-5);
  float bpx = bd / gl;
  float up = gs.y / gl;
  // each seam has its own nature: about 60% closed (a dark red hairline), 25% a thin orange seam, 15% open (3 to 6
  // px, a yellow-orange core only in the widest); the open ones part and rejoin slowly. Near the banks and in fast
  // lava more of them part; a rift is all open lava.
  float sk = seamH - 0.06 * shore - 0.06 * fastK;
  float cls = inRift ? 2.0 : sk > 0.4 ? 0.0 : sk > 0.15 ? 1.0 : 2.0;
  float breathe = 0.5 + 0.5 * sin(t * (0.12 + 0.25 * fract(seamH * 7.0)) + seamH * 41.0);
  // (look round 4, R4-L7: by day the seams open about a third wider, or the sunlit roofs out-shine the lava)
  float wide = (0.85 + 0.3 * heat) * (1.0 + 0.5 * surge + 0.35 * pulse + 0.35 * shore + 0.25 * fastK) * (1.0 + 0.35 * (1.0 - night));
  float half_ = 0.5;
  // in a rift each floe is its own size (some melted away), rounded off by the open lava round it
  float melt = 0.0;
  if (inRift) {
    half_ = max(1.0, (0.08 + 0.12 * fract(ch * 7.31)) * wide / gl);
    if (fract(ch * 3.17) < 0.3) melt = 1.0;
  }
  else if (cls > 1.5) half_ = max(0.75, mix(1.5, 3.0, fract(seamH * 17.3)) * (0.7 + 0.3 * breathe) * wide * mix(0.5, 1.0, zoomK));
  else if (cls > 0.5) half_ = clamp((0.75 + 0.35 * breathe) * wide * mix(0.6, 1.0, zoomK), 0.5, 1.05);
  // (look round 2, R2-L4: by night the closed hairlines are dull and broken along their length, a third of each
  // gone into the crust, so the lake never reads as an even crazy paving; the thin seams stay a clean 2 px)
  float hairGone = night * step(iNoise2(P * 1.4 + seamH * 17.0), 0.36);
  bool closedSeam = cls < 0.5 && bpx < half_ && hairGone < 0.5;
  float seamLine = closedSeam ? 1.0 : 0.0;
  // a crack across a plate now and then: a thin line that opens for a while and heals
  float crackOn = step(0.8, fract(ch * 13.7 + floor(t / 11.0 + ch * 3.0) * 0.618));
  float crack = 0.0;
  if (crackOn > 0.5 && lvl < 1.5) {
    vec2 rel2, bn2;
    vec4 c2 = plates(q * 1.3 + ch * 17.0, rel2, bn2);
    float cpx = (c2.x / 1.3) / max(length(vec2(dot(qdx, bn2), dot(qdy, bn2))), 1e-5);
    crack = step(cpx, 0.5) * step(half_ + 2.0, bpx) * step(0.15, fract(t / 11.0 + ch * 3.0));
  }

  // ---- molten amount (0 crust .. 1 the hottest middle of an open seam) ----
  float mol = -1.0;
  if (bpx < half_ && !(cls < 0.5 && hairGone > 0.5)) mol = cls < 0.5 ? 0.1 + 0.06 * heat : (1.0 - bpx / half_) * (cls < 1.5 ? 0.6 : inRift ? 0.72 : 1.0);
  if (melt > 0.5) mol = max(mol, 0.4 + 0.25 * iNoise2(P * 4.0 + t * 0.2));
  // the ragged molten edge along the banks: the lava rolls against the rock, lapping in and out, 0 to 4 px, with
  // stretches where the crust touches the rock with only a dark red line
  float ePx = edge / edgeG + (bay - 0.5) * 1.2;
  float lk = lapK(P, t);
  float lapPx = 0.7 + 3.3 * lk * (0.6 + 0.7 * iNoise2(P * 3.0 - t * 0.1));
  bool lapping = ePx < lapPx;
  if (lapping) mol = max(mol, ePx < 0.9 && lk < 0.25 ? 0.1 : 0.3 + 0.45 * (1.0 - ePx / lapPx) * (0.7 + 0.4 * lk));
  mol = max(mol, crack * 0.18);
  if (footK > 0.01) {
    float ch2 = iNoise(vec3(P * 2.2, t * 1.6)) * 0.6 + iNoise(vec3(P * 5.0, t * 3.1)) * 0.4;
    float fm = footK * (0.55 + 0.6 * ch2) - 0.25;
    if (fm > bayer4(pix + ivec2(1, 3)) * 0.25) mol = max(mol, clamp(fm + 0.2, 0.0, 0.95));
  }
  // fast lava (the gully's cascade, the chute, the lip of a fall) is mostly molten, its crust in streaks
  float fast = smoothstep(0.6, 2.2, speed);
  if (isRiver && fast > 0.01) {
    // long streaks down the cascade: molten ribbons between dark skins of crust torn into stripes
    float streak = iNoise2(vec2(q.x * 0.55, vFlow.y * 3.4)) * 0.7 + iNoise2(vec2(q.x * 1.7, vFlow.y * 7.0)) * 0.3;
    mol = max(mol, fast * smoothstep(0.42, 0.66, streak) * (0.35 + 0.35 * smoothstep(0.6, 0.85, streak)));
    if (streak < 0.36 && fast > bayer4(pix + 3) * 0.9) mol = min(mol, seamLine > 0.5 ? 0.15 : -1.0);
  }

  // ---- bubbles and splashes (lava.js hands them in) ----
  float bubMol = -1.0;   // a bubble's skin
  float bubRim = 0.0;    // a dark pixel round the dome's shaded side
  float hiPix = 0.0;     // the dome's highlight
  float calm = 0.0;      // round a shape's bubbles the crust closes up and darkens, so the shape glows out of it
  float inDome = 0.0;    // inside some dome (a shape's domes overlap: no dark ring drawn over a neighbour)
  for (int i = 0; i < ${MAX_BUB}; i++) {
    if (i >= uBubN) break;
    vec4 b = uBub[i];
    vec4 bk = uBubK[i];
    float age = t - b.z;
    if (age < -1.2 || age > bk.x + 0.6) continue;
    vec2 dv = P - b.xy;
    float d = length(dv);
    float sz = b.w;
    bool held = bk.y > 1.5;
    if (held) calm = max(calm, (1.0 - smoothstep(0.55, 1.15, d)) * smoothstep(-1.2, 0.0, age) * (1.0 - smoothstep(bk.x - 0.4, bk.x + 0.6, age)));
    if (age < 0.0 || age > bk.x) continue;
    if (d > sz * 2.6 + 0.2) continue;
    float p = age / bk.x;
    if (bk.y < 0.5 || held) {
      // a bubble: swells (its skin glowing, then crusting a little), then pops (a bright flash ring); a held one (a
      // shape: the tortoise's dream) swells quickly, holds and breathes, then pops with the others
      if (p < 0.82) {
        float r = sz * (0.2 + 0.8 * smoothstep(0.0, held ? 0.22 : 0.82, p)) * (held ? 1.0 + 0.08 * sin(age * 5.0 + bk.z) : 1.0);
        if (d < r) {
          inDome = 1.0;
          float nz = sqrt(max(0.0, 1.0 - (d * d) / (r * r)));
          vec2 n2 = dv / max(r, 1e-3);
          float lit = dot(vec3(n2.x, nz, n2.y), normalize(vec3(-0.55, 0.75, -0.35)));
          float skin = held ? 0.82 + 0.15 * (1.0 - nz) : 0.75 - 0.35 * smoothstep(0.3, 0.8, p) + 0.25 * (1.0 - nz);
          bubMol = max(bubMol, skin + 0.12 * lit);
          if (lit > 0.92 && r > 2.5 * apx) hiPix = 1.0;
        } else if (d < r + 1.1 * apx) {
          // the dark ring where the dome meets the lava (on its shaded side)
          if (dot(dv, vec2(0.55, 0.35)) > 0.0) bubRim = 1.0;
          else bubMol = max(bubMol, 0.55);
        }
      } else {
        float pp = (p - 0.82) / 0.18;
        float rr = sz * (0.8 + 1.4 * pp);
        float ring = step(abs(d - rr), 0.8 * apx + 0.02) * step(bay, 1.0 - pp);
        float core = (1.0 - smoothstep(0.0, sz * (1.0 - pp) * 0.9, d));
        bubMol = max(bubMol, max(ring * 0.95, core * (1.0 - pp * 0.6)));
      }
    } else {
      // a splash: a bright ring running out and a churned molten heart crusting over
      float rr = sz * (0.3 + 1.9 * sqrt(p));
      float ring = step(abs(d - rr), 0.9 * apx + 0.03 * (1.0 - p)) * step(bay, 1.0 - p * 0.9);
      float heart = (1.0 - smoothstep(0.0, sz * (0.9 - 0.6 * p), d)) * step(0.35 * p, iNoise(vec3(P * 6.0, t * 2.0)));
      bubMol = max(bubMol, max(ring * (1.0 - 0.4 * p), heart * (1.0 - 0.5 * p)));
    }
  }
  if (inDome > 0.5) bubRim = 0.0;
  // (the crust closes over round a shape: its seams go dark, the floes freeze)
  if (calm > 0.01 && calm > bayer4(pix + ivec2(1, 2)) * 0.9 + 0.05) mol = min(mol, seamLine > 0.5 ? 0.12 : -1.0);
  if (bubMol > -0.5) mol = max(mol, bubMol);

  // ---- light on the crust ----
  vec3 N = vec3(0.0, 1.0, 0.0);
  // each plate tilts a little its own way (so the plates read by day)
  vec3 pn = normalize(vec3((iHash(cid + 1.7) - 0.5) * 0.7, 1.0, (iHash(cid + 4.1) - 0.5) * 0.7));
  float sh = shadowAt(vWorld, N, N);
  float cm = smoothstep(0.52, 0.62, iFbm(P * uCloudScale + uCloudOffset)) * step(0.3, uCloudShadow);
  float lit = smoothstep(0.1, 0.9, sh) * (1.0 - cm);
  float sun = max(dot(pn, uSunDir), 0.0) * lit * uSunAmt;
  vec3 lampC;
  float lampQ = lampsAt(vWorld, N, pix, lampC);

  vec3 col;
  float glowA = 0.0;
  float hot = 0.0;
  vec3 tint = mix(uShadeTint, uSunTint, step(0.2, lit));
  if (mol > 0.0 && closedSeam && bubMol < 0.0 && !lapping && crack < 0.5) {
    // a closed seam: a dark red hairline by day; by night it keeps a dull glow (the seams carry the night)
    col = mix(pal(uRampEmber, 6.0) * (tint * 0.3 + 0.8), pal(uRampEmber, ditherTone(2.4 + 1.4 * heat + 0.6 * pulse + 0.8 * (iNoise2(P * 3.0 + seamH * 9.0) - 0.5), bay, 7.0)), night);
    hot = 0.3;
  } else if (mol > 0.0) {
    // molten: deep red at a seam's edge, orange, a warm yellow only in the middle of the widest open seams
    float m = clamp(mol, 0.0, 1.0);
    // (R4-L7: one tone hotter by day, and the yellow core in narrower open seams)
    float tv = 1.0 + 5.6 * pow(m, 0.85) + (heat - 0.5) * 1.8 + surge * 0.6 + pulse * 0.7 + 0.3 * shore + 0.9 * (1.0 - night);
    if (bubMol > 0.3) tv = max(tv, min(1.5 + 5.0 * bubMol + (heat - 0.5), 6.3));
    float tone = ditherTone(tv, bay, 7.0);
    // (the warm yellow only in the middle of the widest open seams and on a dome's highlight)
    if (tone >= 7.0 && !(cls > 1.5 && !inRift && half_ >= mix(1.6, 2.2, night) && m > mix(0.55, 0.7, night) && !lapping)) tone = 6.0;
    if (hiPix > 0.5) tone = 7.0;
    col = pal(uRampMolten, tone);
    hot = m;
    glowA = smoothstep(3.5, 6.5, tone) * (0.42 + 0.28 * night) * (0.7 + 0.6 * heat);
  } else {
    // crust: near black plates lit by the sun (each tilted its own way), wrinkled in ropes across the flow; each
    // plate tilts, so its far (top) edge catches the light and its near (lower) edge drops into shade; the big rafts
    // carry a cooled grey-violet skin; the near edge over a hot seam is lit from below
    float edgeR = bpx - half_;
    bool rim1 = edgeR < 1.0 && zoomK > 0.25;
    float rope = isRiver ? smoothstep(0.82, 0.95, sin(q.x * 14.0 + iNoise2(q * 3.0) * 4.0)) : smoothstep(0.85, 0.97, sin(dot(rel, vec2(0.7, 0.7)) * 9.0 + ch * 9.0));
    float mott = iFbm(q * 2.2 + ch * 5.0) - 0.5;
    float tilt = iHash(cid + 9.1) - 0.5;
    float cv = 1.25 + sun * 1.7 + uSkyAmt * 0.35 + mott * 1.0 + tilt * 0.9 + rope * 0.5 * (0.4 + sun) - shore * 0.5;
    if (rim1 && up > 0.35) cv += 0.6 + 1.6 * sun;
    else if (rim1 && up < -0.35) cv -= 1.1;
    float rmp = uRampCrust;
    // (the skin in soft patches, dithered at their edges and speckled through)
    float skin = lvl < 0.5 ? smoothstep(0.5, 0.64, iFbm(q * 0.9 + ch * 7.0)) * step(0.12, iHash(floor(P * uPPU * 0.5) + ch)) : 0.0;
    if (skin > bayer4(pix + ivec2(3, 1)) * 0.9 + 0.05) { rmp = uRampSkin; cv += 0.3; }
    col = pal(rmp, ditherTone(cv, bay, 7.0));
    col *= tint + lampC * lampQ * 0.9;
    float emb = 0.0;
    if (cls > 0.5 && up < 0.3) emb = cls > 1.5 ? (edgeR < 1.0 ? 1.0 : edgeR < 2.0 ? 0.5 * night : 0.0) : (edgeR < 1.0 ? 0.5 * (1.0 - 0.6 * night) : 0.0);
    emb = max(emb * (0.7 + 0.5 * heat), crack);
    if (emb > 0.05) {
      vec3 ec = pal(uRampEmber, ditherTone(3.0 + 3.5 * emb + (heat - 0.5) * 1.5, bayer4(pix + 1), 7.0));
      col = mix(col, ec, step(0.35, emb) * mix(0.8, 1.0, night));
    }
    // by night the crust is a near black with a maroon underglow (dark, but never a hole)
    if (night > 0.01) {
      float nv = 0.45 + 1.6 * emb + 0.8 * shore + mott * 0.9 + lampQ * 0.7 + (heat - 0.5) * 1.2 + (rim1 && up > 0.35 ? 0.6 : 0.0);
      vec3 nc = pal(uRampEmber, ditherTone(nv, bayer4(pix + 3), 7.0));
      col = mix(col, nc, night);
    }
    col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), uWeatherGrey * 0.4);
    hot = 0.0;
    if (bubRim > 0.5) col *= 0.55;
  }
  if (bubRim > 0.5 && mol > 0.0) col = pal(uRampMolten, 1.0);

  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, glowA);
  float hk = clamp(0.3 + 1.4 * uLavaHeat, 0.0, 1.5);
  oNormal = vec4(vn * 0.5 + 0.5, 0.0);
  oNormal.a = isleHeatA(0.0, clamp((0.75 + 0.25 * hot) * hk, 0.0, 1.0));
}
`;

export function makeSurfaceMaterial() {
  const nl = lightN();
  const own = {
    uRampCrust: { value: ramp('flava.crust') },
    uRampMolten: { value: ramp('flava.molten') },
    uRampEmber: { value: ramp('flava.ember') },
    uRampSkin: { value: ramp('flava.skin') },
    uT: { value: 0 },
    uFlowT: { value: 0 },
    uLake: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLagoon: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFoot: { value: new THREE.Vector4(0, 0, 0, 0) },
    uK: { value: new THREE.Vector4(0.5, 0, 0, 0) },
    uBub: { value: Array.from({ length: MAX_BUB }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uBubK: { value: Array.from({ length: MAX_BUB }, () => new THREE.Vector4(1, 0, 0, 0)) },
    uBubN: { value: 0 },
  };
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG(nl),
    uniforms: { ...U, ...own },
  });
  m.name = 'lava:surface';
  return m;
}

// ---------------------------------------------------------------------------------------------
// the banks: the hot lip along the whole waterline, draped on the ground

const BANK_ROWS = [0, 0.07, 0.18, 0.34, 0.55, 0.85];

export function buildBanks(plan, H) {
  const pos = [], aB = [], idx = [];
  const { segs, norms, ys, nSeg } = plan;
  for (let s = 0; s < nSeg; s++) {
    const base = pos.length / 3;
    for (let e = 0; e < 2; e++) {
      const x = segs[s * 4 + e * 2], z = segs[s * 4 + e * 2 + 1];
      const nx = norms[s * 4 + e * 2], nz = norms[s * 4 + e * 2 + 1];
      const ly = ys[s * 2 + e];
      for (const d of BANK_ROWS) {
        const px = x + nx * d, pz = z + nz * d;
        // on the ground, a hair over it (never under the lava's own surface at the waterline)
        const y = Math.max(H(px, pz) + 0.03, ly + 0.012);
        pos.push(px, y, pz);
        aB.push(d, x * 0.37 + z * 0.61, ly, 0);
      }
    }
    const R = BANK_ROWS.length;
    for (let r = 0; r < R - 1; r++) {
      const a0 = base + r, a1 = base + r + 1, b0 = base + R + r, b1 = base + R + r + 1;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBank', new THREE.Float32BufferAttribute(aB, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the normals face up (the ribbon is wound either way round)
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  g.computeBoundingSphere();
  const mat = makeBankMaterial();
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'lava:banks';
  return { mesh, material: mat, tris: idx.length / 3 };
}

const BANK_VERT = /* glsl */ `
in vec4 aBank;
out vec3 vWorld;
out vec3 vN;
out vec4 vB;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vB = aBank;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BANK_FRAG = (nl) => /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${glslUniforms(nl)}
${HEAT_GLSL}
uniform float uRampBank;
uniform float uRampMolten;
uniform float uT;
uniform vec4 uK;   // heat, night, surge, pulse
in vec3 vWorld;
in vec3 vN;
in vec4 vB;
${glslCommon(nl)}

void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  float d = vB.x;
  vec2 P = vWorld.xz;
  float t = uT;
  float heat = uK.x, night = uK.y, surge = uK.z, pulse = uK.w;
  float apx = 1.0 / max(uPPU, 1.0);
  // how far the glow reaches up the bank: a ragged reach, wider by night, with the heat, in a surge, and where the lava
  // laps hard against the rock (lapK, the same as the lava's own edge)
  float n1 = iNoise2(P * 1.7 + 4.0), n2 = iNoise2(P * 5.3 - 2.0);
  float lk = lapK(P, t);
  float reach = (0.08 + 0.36 * night + 0.16 * heat + 0.18 * surge + 0.12 * pulse) * (0.55 + 0.9 * n1) * (0.35 + 0.9 * lk);
  // the lip right at the waterline, in art pixels: 2 to 3 where the lava rolls up the rock, under one where the crust
  // touches it, ragged pixel by pixel
  float dpx = d / max(length(vec2(dFdx(d), dFdy(d))), 1e-5) + (bay - 0.5) * 1.1;
  float lipPx = 0.3 + 2.6 * lk * (0.6 + 0.8 * n2);
  float lip = step(dpx, lipPx);
  float g = 1.0 - smoothstep(0.0, reach, d - (n2 - 0.5) * 0.06);
  // a few glowing pebbles and cracks in the hot rock (they breathe slowly)
  float speck = step(0.83, iNoise2(P * 9.0)) * (0.6 + 0.4 * sin(t * 0.9 + n1 * 12.0)) * (1.0 - smoothstep(reach * 0.6, reach * 1.8 + 0.1, d));
  g = max(g * (0.7 + 0.3 * n2), speck * 0.75);
  g = max(g, lip * (0.6 + 0.35 * lk));
  float tv = g * (5.2 + 1.6 * heat + 0.8 * surge) + (bay - 0.5) * 0.9 - 0.4;
  if (tv < 0.75) discard;
  float tone = min(floor(tv), 7.0);
  vec3 col = pal(uRampBank, tone);
  // the lip itself is the lava's molten edge when the lava runs hot
  if (lip > 0.5 && lk > 0.45 && heat + surge > 0.75) col = pal(uRampMolten, 4.0 + step(0.5, bay));
  // by day the sun washes the faint glow out: the outer tones lean on the rock's own light
  vec3 lampC;
  vec3 N = normalize(vN);
  float lampQ = lampsAt(vWorld, N, pix, lampC);
  float lit = max(dot(N, uSunDir), 0.0) * uSunAmt;
  vec3 tint = mix(uShadeTint, uSunTint, step(0.2, lit));
  vec3 lightK = mix(vec3(1.0), tint + lampC * lampQ * 0.6, (1.0 - night) * (1.0 - smoothstep(3.0, 6.0, tone)) * 0.55);
  col *= lightK;
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, smoothstep(4.0, 7.0, tone) * (0.25 + 0.3 * night));
  oNormal = vec4(vn * 0.5 + 0.5, 0.0);
  oNormal.a = isleHeatA(0.0, clamp(g * 0.6, 0.0, 0.6));
}
`;

function makeBankMaterial() {
  const nl = lightN();
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BANK_VERT,
    fragmentShader: BANK_FRAG(nl),
    uniforms: {
      ...U,
      uRampBank: { value: ramp('flava.bank') },
      uRampMolten: { value: ramp('flava.molten') },
      uT: { value: 0 },
      uK: { value: new THREE.Vector4(0.5, 0, 0, 0) },
    },
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.name = 'lava:banks';
  return m;
}

export { hash2, TAU };
