import * as THREE from 'three';
import { U, HEAT_GLSL, makeMaterial } from '../../engine/material.js';
import { ramp } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { Rng, hash2, smoothstep, clamp } from '../../engine/noise.js';
import { glslUniforms, glslCommon, lightN } from './lava-surface.js';
import './lava-ramps.js';

// The Obsidian Flats' geysers and steam vents (DESIGN 12; docs/forge/lava.md). Each geyser is a low mound of pale
// sinter with a little pool of hot water on top. On a seeded rhythm it erupts: a lead-in (the pool bubbles, then a
// hiss), a jet of water and steam (the big one 6 to 8 m, the small ones 2 to 3.5 m) that sputters, falls back in a
// spray, and leaves a steam cloud drifting off on the wind. The steam vents breathe a thin wisp all the time.
//
//   geyser(i) -> { i, x, y, z, big, erupt(), at(t) -> { phase, local, h, k }, next, last }
//     phase: 'rest' | 'lead' | 'burst' | 'fall' | 'cloud'; h the jet's height now (m), k 0..1 how hard it blows
//   the rhythm is a pure function of t (plus any erupt() calls), so captures repeat; erupt() starts one now (one
//   lead-in: a scheduled start inside a called one's run is skipped; called while one already runs, it joins it)
//   world.emit('geyser', { i, phase: 'gurgle' | 'hiss' | 'burst' | 'end', x, y, z, big }) at each step (sound, eggs)
//
// One mesh for the mounds (the engine's material), one for the jets and the pools (one shader, the geysers' state in
// uniforms), one particle system for the spray; the steam goes through the lava module's Steam.

const MAX_G = 8;
// timelines (s): lead-in, rise, full, fall back, then the cloud drifting off
const TL = {
  big: { lead: 3.6, rise: 0.7, full: 4.6, fall: 1.6, cloud: 6, h: [6.2, 8.0], per: [40, 60], w: 0.46 },
  small: { lead: 1.6, rise: 0.4, full: 2.0, fall: 0.9, cloud: 3, h: [2.0, 3.4], per: [14, 26], w: 0.24 },
};
const HORIZON = 7200; // seconds of rhythm laid out ahead (two hours of play; it wraps after)

export function buildGeysers({ L, H, T: TM, scene, world, steam, engine }) {
  const S = L.SITES || {};
  const list = (S.geysers || []).slice(0, MAX_G);
  if (!list.length) return null;
  const big = S.geyserBig || { x: list[0][0], z: list[0][1] };
  const G = list.map(([x, z], i) => {
    const isBig = Math.hypot(x - big.x, z - big.z) < 0.5;
    const T = isBig ? TL.big : TL.small;
    // the ground: the mound sits on the lowest point round it, so it never floats
    let y = Infinity;
    for (let k = 0; k < 8; k++) y = Math.min(y, H(x + Math.cos(k * 0.785) * 1.2, z + Math.sin(k * 0.785) * 1.2));
    y = Math.min(y, H(x, z));
    const r = isBig ? 1.5 : 0.95;
    // the rhythm: seeded periods, laid out ahead
    const starts = [];
    let s = hash2(i, 3, 8101) * T.per[0] * 0.8 + 2;
    let k = 0;
    while (s < HORIZON) {
      starts.push(s);
      s += T.per[0] + (T.per[1] - T.per[0]) * hash2(i, k++, 8103);
    }
    // (terrain cuts each mouth as a pit with a lip of sinter stones: the jet and its pool sit in it)
    const m = (TM?.mouths || []).find((q) => q.kind === 'geyser' && Math.hypot(q.x - x, q.z - z) < 1);
    return { i, x, z, y, r, big: isBig, T, starts, forced: [], mouth: m || null, top: m ? m.floor + 0.14 : y + (isBig ? 0.42 : 0.3), poolR: m ? m.r * 0.98 : r * (isBig ? 0.46 : 0.4), hMax: T.h[0] + (T.h[1] - T.h[0]) * hash2(i, 7, 8105), last: null };
  });
  const bigI = G.findIndex((g) => g.big);

  // (a called eruption owns its run: a scheduled start inside it is skipped, so there is only ever one lead-in)
  const runOf = (T) => T.lead + T.rise + T.full + T.fall + T.cloud * 0.5;
  /** the latest scheduled start at or before t, or null */
  const schedBefore = (g, t) => {
    const tt = ((t % HORIZON) + HORIZON) % HORIZON;
    const a = g.starts;
    let lo = 0, hi = a.length - 1, best = null;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (a[m] <= tt) { best = a[m] + (t - tt); lo = m + 1; } else hi = m - 1;
    }
    return best;
  };
  /** the latest eruption start at or before t (scheduled or called), or null */
  const startBefore = (g, t) => {
    let F = null;
    for (const f of g.forced) if (f <= t && (F === null || f > F)) F = f;
    const s = schedBefore(g, t);
    if (F === null) return s;
    if (s === null || s <= F) return F;
    // a scheduled start inside the called one's run is skipped (look round 2: erupt() ran its lead-in twice)
    if (s < F + runOf(g.T)) return F;
    return s;
  };
  /** the geyser's state at time t */
  const stateAt = (g, t) => {
    const T = g.T;
    const s0 = startBefore(g, t);
    const out = { phase: 'rest', local: 0, h: 0, k: 0, lead: 0, cloud: 0, start: s0 };
    if (s0 === null) return out;
    const u = t - s0;
    out.local = u;
    const e1 = T.lead, e2 = e1 + T.rise, e3 = e2 + T.full, e4 = e3 + T.fall, e5 = e4 + T.cloud;
    if (u > e5) return out;
    // the jet sputters: a few pulses over its full height
    const sp = 0.82 + 0.1 * Math.sin(u * 7.3 + g.i) + 0.08 * Math.sin(u * 13.1 + g.i * 2);
    if (u < e1) {
      out.phase = 'lead';
      out.lead = smoothstep(0, e1, u);
      // a cough or two before it goes
      out.h = g.hMax * 0.12 * Math.max(0, Math.sin(((u - e1 * 0.55) / (e1 * 0.45)) * Math.PI * 2)) * smoothstep(e1 * 0.55, e1 * 0.7, u);
    } else if (u < e3) {
      out.phase = 'burst';
      out.k = u < e2 ? smoothstep(e1, e2, u) : 1;
      out.h = g.hMax * out.k * sp;
      out.lead = 1;
    } else if (u < e4) {
      out.phase = 'fall';
      out.k = 1 - smoothstep(e3, e4, u);
      out.h = g.hMax * out.k * out.k * sp;
    } else {
      out.phase = 'cloud';
      out.cloud = 1 - smoothstep(e4, e5, u);
    }
    return out;
  };

  // ---- the mounds: low tiers of pale sinter, merged ----
  const parts = [];
  for (const g of G) {
    if (g.mouth) continue;
    const tiers = g.big ? [[g.r, g.r * 0.82, 0.22], [g.r * 0.7, g.r * 0.52, 0.2]] : [[g.r, g.r * 0.74, 0.18], [g.r * 0.6, g.r * 0.46, 0.12]];
    let y0 = g.y - 0.12;
    tiers.forEach(([rb, rt, h], k) => {
      const geo = new THREE.CylinderGeometry(rt, rb, h + (k === 0 ? 0.12 : 0), 18, 1, false);
      geo.translate(g.x, y0 + (h + (k === 0 ? 0.12 : 0)) / 2, g.z);
      parts.push(geo.toNonIndexed());
      y0 += h + (k === 0 ? 0.12 : 0) - 0.02;
    });
    g.top = y0 + 0.02;
  }
  // (only where the terrain left no mouth: a mound of our own)
  let moundMesh = null, moundTris = 0;
  if (parts.length) {
    const mound = mergeGeos(parts);
    const moundMat = makeMaterial({ ramp: 'flava.sinter', grain: 0.6, mottle: 0.7, mottleScale: 2.4, speckle: 1, outline: 0.8, sunK: 0.6, skyK: 0.3, lift: 0.02, snow: 0.6, heat: 0.15 });
    moundMesh = new THREE.Mesh(mound, moundMat);
    moundMesh.name = 'lava:geyserMounds';
    scene.add(moundMesh);
    moundTris = mound.attributes.position.count / 3;
  }

  // ---- the jets and the pools: one mesh, one shader ----
  const pos = [], aJ = [];
  const NA = 14, NV = 16;
  for (const g of G) {
    // the jet: a tapered tube from the pool up; aJ = (cos, sin, v 0..1 up, index); position at its full height (bounds)
    const base = pos.length / 3;
    for (let iv = 0; iv <= NV; iv++) for (let ia = 0; ia <= NA; ia++) {
      const a = (ia / NA) * Math.PI * 2, v = iv / NV;
      pos.push(g.x + Math.cos(a) * g.T.w * 3, g.top + v * g.hMax * 1.2, g.z + Math.sin(a) * g.T.w * 3);
      aJ.push(Math.cos(a), Math.sin(a), v, g.i);
    }
    g.jetBase = base;
    // the pool on the mound's top: a disc (aJ.w = -1 - index)
    const cb = pos.length / 3;
    pos.push(g.x, g.top, g.z);
    aJ.push(0, 0, 0, -1 - g.i);
    for (let ia = 0; ia <= 16; ia++) {
      const a = (ia / 16) * Math.PI * 2;
      const rr = g.poolR;
      pos.push(g.x + Math.cos(a) * rr, g.top, g.z + Math.sin(a) * rr);
      aJ.push(Math.cos(a), Math.sin(a), 1, -1 - g.i);
    }
    g.poolBase = cb;
  }
  const idx = [];
  for (const g of G) {
    for (let iv = 0; iv < NV; iv++) for (let ia = 0; ia < NA; ia++) {
      const a = g.jetBase + iv * (NA + 1) + ia, b = a + NA + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    for (let ia = 0; ia < 16; ia++) idx.push(g.poolBase, g.poolBase + 2 + ia, g.poolBase + 1 + ia);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aJ', new THREE.Float32BufferAttribute(aJ, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG(lightN()),
    uniforms: {
      ...U,
      uRampJet: { value: ramp('flava.jet') },
      uRampJetNight: { value: ramp('flava.jetNight') },
      uRampJetWarm: { value: ramp('flava.jetWarm') },
      uRampWater: { value: ramp('flava.water') },
      uRampNight: { value: ramp('flava.waterNight') },
      uT: { value: 0 },
      uNightK: { value: 0 },
      uGP: { value: Array.from({ length: MAX_G }, () => new THREE.Vector4()) },   // x, top y, z, width
      uGS: { value: Array.from({ length: MAX_G }, () => new THREE.Vector4()) },   // h, k, lead, seed
    },
    side: THREE.DoubleSide,
  });
  mat.name = 'lava:geysers';
  G.forEach((g) => mat.uniforms.uGP.value[g.i].set(g.x, g.top, g.z, g.T.w));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'lava:geysers';
  scene.add(mesh);

  // ---- the spray: drops thrown off the jet's crown and falling back round it ----
  const ps = new Particles({ capacity: 700, lit: 0, name: 'lava:geyserSpray' });
  ps.points.name = 'lava:geyserSpray';
  scene.add(ps.points);
  const rng = new Rng(8111);
  const EM = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 9.8, drag: 0.15, life: 1, size: 1, color: '#dce9e2', shape: 0, glow: 0, data: 0 };
  // (cream water drops, never cyan; by night moonlit greys)
  const DAY = ['#f2ecde', '#dcd4c4', '#a39a8c'], NIGHT = ['#8c90a8', '#6c6d82', '#575668'];

  // ---- steam (look round 2, R2-L1): billowing off the jet's sides while it blows (out to 1.5 times its width), a
  // cloud from its crown as it falls back that rises, drifts and thins from below (soft: dithered, 0.6 at most, never
  // a flat shape on the ground), and a wisp off the pool at rest ----
  for (const g of G) {
    g.col = steam?.add({ kind: 'point', x: g.x, y: g.top, z: g.z, spread: g.T.w * 1.5, rate: 0, size: g.big ? 0.8 : 0.45, life: 1.0, tint: 0, cov: 0.6, up: 1.5, soft: true });
    g.cloud = steam?.add({ kind: 'point', x: g.x, y: g.top + 4, z: g.z, spread: g.big ? 1.1 : 0.55, rate: 0, size: g.big ? 1.25 : 0.7, life: 1.5, tint: 0, cov: 0.6, up: 1.7, soft: true });
    g.wisp = steam?.add({ kind: 'point', x: g.x, y: g.top + 0.05, z: g.z, spread: g.r * 0.3, rate: g.big ? 1.2 : 0.7, size: 0.3, life: 0.9, tint: 0, cov: 0.5, up: 1.4, soft: true });
  }
  // ---- the steam vents: cracks in the glass breathing thin wisps (the Flats' ember vents and a few more) ----
  const vents = [];
  for (const [x, z] of S.emberVents || []) if (!L.lobeAt || L.lobeAt(x, z) === 'flats') vents.push([x, z]);
  {
    const vr = new Rng(8121);
    const F = S.flats || { x: 18, z: 76, r: 26 };
    let n = 0, tries = 0;
    while (n < 8 && tries++ < 400) {
      const a = vr.float(0, Math.PI * 2), d = Math.sqrt(vr.next()) * F.r * 0.9;
      const x = F.x + Math.cos(a) * d, z = F.z + Math.sin(a) * d;
      if (L.lobeAt && L.lobeAt(x, z) !== 'flats') continue;
      if (G.some((g) => Math.hypot(g.x - x, g.z - z) < 4) || vents.some(([vx, vz]) => Math.hypot(vx - x, vz - z) < 4)) continue;
      if (L.pathDist && L.pathDist(x, z) < 1.5) continue;
      vents.push([x, z]);
      n++;
    }
  }
  for (const [x, z] of vents) steam?.add({ kind: 'point', x, y: H(x, z) + 0.05, z, spread: 0.25, rate: 0.9, size: 0.36, life: 1.1, tint: 0, cov: 0.5, up: 1.5, soft: true });

  // ---- the API ----
  let now = 0;
  const api = G.map((g) => ({
    i: g.i,
    x: g.x,
    y: g.top,
    z: g.z,
    big: g.big,
    hMax: g.hMax,
    /**
     * start an eruption now (its lead-in first) and return its start. Called during a lead-in it joins that one;
     * during a burst or its fall it queues one right after (never a second lead-in over a running jet)
     */
    erupt() {
      const st = stateAt(g, now);
      const T = g.T;
      let s0 = now;
      if (st.phase === 'lead') return st.start;
      if (st.phase === 'burst' || st.phase === 'fall') s0 = st.start + T.lead + T.rise + T.full + T.fall;
      if (!g.forced.includes(s0)) g.forced.push(s0);
      if (g.forced.length > 8) g.forced.shift();
      return s0;
    },
    /** the state at time t: { phase, local, h, k, lead, cloud, start } */
    at: (t) => stateAt(g, t),
    /** the next scheduled start after now (s, simulation time) */
    get next() {
      // a called one still to come (queued) first, then the schedule (skipping starts inside a called run)
      let best = Infinity;
      for (const f of g.forced) if (f > now && f < best) best = f;
      const tt = ((now % HORIZON) + HORIZON) % HORIZON;
      const n = g.starts.length;
      for (let k = 0; k < n * 2; k++) {
        const raw = g.starts[k % n] + (k >= n ? HORIZON : 0);
        if (raw <= tt) continue;
        const s = raw + (now - tt);
        if (s >= best) break;
        if (Math.abs(startBefore(g, s + 1e-4) - s) < 1e-3) return s;
      }
      return best;
    },
    /** when the jet blows next (the lead-in's end): the running lead-in's, or next + the lead-in */
    get nextBurst() {
      const st = stateAt(g, now);
      return st.phase === 'lead' ? st.start + g.T.lead : this.next + g.T.lead;
    },
    get state() {
      return stateAt(g, now);
    },
    timeline: { ...g.T },
  }));

  const emit = (type, g, phase) => world?.emit?.(type, { i: g.i, phase, x: g.x, y: g.top, z: g.z, big: g.big });

  return {
    geysers: api,
    bigIndex: bigI,
    vents,
    meshes: [moundMesh, mesh, ps.points].filter(Boolean),
    tris: idx.length / 3 + moundTris,
    update(dt, t, k) {
      now = t;
      const U2 = mat.uniforms;
      U2.uT.value = t;
      U2.uNightK.value = k.night;
      for (const g of G) {
        const st = stateAt(g, t);
        const prev = g.last;
        g.last = st;
        U2.uGS.value[g.i].set(st.h, st.k, st.lead, g.i * 1.37);
        // the steps, for sound and the eggs (only while time runs on normally)
        if (!k.jump && prev) {
          if (st.phase === 'lead' && prev.phase !== 'lead') emit('geyser', g, 'gurgle');
          if (st.phase === 'lead' && st.local >= g.T.lead * 0.6 && prev.local < g.T.lead * 0.6) emit('geyser', g, 'hiss');
          if (st.phase === 'burst' && prev.phase !== 'burst') emit('geyser', g, 'burst');
          if (st.phase === 'cloud' && prev.phase !== 'cloud') emit('geyser', g, 'end');
        }
        // steam: billowing off the jet's sides while it blows, the cloud from the crown as it falls back (rising from
        // where the crown was, never from the ground), the wisp at rest (stronger in the lead-in)
        if (g.col) {
          g.col.rate = st.h > 0.3 ? (g.big ? 16 : 8) * Math.min(1, st.h / g.hMax + 0.25) : 0;
          g.col.y = g.top + rng.float(0.15, 0.95) * Math.max(st.h, 0.1);
          g.col.spread = g.T.w * (1.1 + 0.9 * Math.max(0, (g.col.y - g.top) / Math.max(st.h, 0.5)));
        }
        if (g.cloud) {
          const crownY = g.top + g.hMax * (st.phase === 'cloud' ? 0.85 + 0.25 * (1 - st.cloud) : Math.max(0.6, st.h / g.hMax));
          g.cloud.rate = (st.phase === 'fall' ? 7 : st.phase === 'burst' && st.local > g.T.lead + g.T.rise + g.T.full * 0.6 ? 3 : st.cloud * 4) * (g.big ? 1 : 0.6);
          g.cloud.y = crownY - rng.float(0, g.hMax * 0.25);
        }
        if (g.wisp) g.wisp.rate = (g.big ? 1.2 : 0.7) * (1 + 4 * st.lead * (st.phase === 'lead' ? 1 : 0));
        // the spray off the ragged crown: drops thrown 1 to 2 m out that fall back round the jet
        if (!k.jump && st.h > 0.4) {
          g.acc = (g.acc || 0) + dt * (g.big ? 110 : 45) * Math.min(1, st.h / g.hMax + 0.15);
          const C = k.night > 0.5 ? NIGHT : DAY;
          const crownR = g.T.w * (g.big ? 1.6 : 1.4);
          while (g.acc >= 1) {
            g.acc -= 1;
            const a = rng.float(0, Math.PI * 2);
            const hy = st.h * rng.float(0.72, 1.0);
            const fall = Math.sqrt((2 * hy) / 9.8) + 0.25;
            const out = rng.float(1.0, 2.0) * (rng.chance(0.3) ? 0.5 : 1);
            const r0 = crownR * rng.float(0.5, 1.0);
            EM.x = g.x + Math.cos(a) * r0; EM.z = g.z + Math.sin(a) * r0; EM.y = g.top + hy;
            EM.vx = (Math.cos(a) * out) / fall; EM.vz = (Math.sin(a) * out) / fall; EM.vy = rng.float(-0.3, 1.8);
            EM.life = fall + 0.3;
            EM.size = rng.chance(0.3) ? 2 : 1;
            EM.color = C[rng.int(0, 2)];
            ps.emit(EM);
          }
          // (round 3, R3-L1) spray torn off the column's sides all the way up: a halo of drops out to about 1.5 times
          // its width, racing up with the water and dropping off it
          g.accS = (g.accS || 0) + dt * (g.big ? 70 : 30) * Math.min(1, st.h / g.hMax + 0.2);
          while (g.accS >= 1) {
            g.accS -= 1;
            const a = rng.float(0, Math.PI * 2);
            const v = rng.float(0.05, 0.9);
            const rv = g.T.w * (0.9 + 0.5 * v + 1.7 * Math.pow(smoothstep(0.55, 1.0, v), 1.2)) * (0.6 + 0.4 * Math.min(1, st.h / 2));
            const r0 = rv * rng.float(1.0, 1.5);
            const out = rng.float(0.2, 0.7);
            EM.x = g.x + Math.cos(a) * r0; EM.z = g.z + Math.sin(a) * r0; EM.y = g.top + v * st.h;
            EM.vx = Math.cos(a) * out; EM.vz = Math.sin(a) * out; EM.vy = rng.float(0.5, 3.0);
            EM.life = rng.float(0.3, 0.6);
            EM.size = 1;
            EM.color = C[rng.int(0, 1)];
            ps.emit(EM);
          }
        }
      }
      ps.update(dt, (p) => p.y > H(p.x, p.z) - 0.1);
    },
  };
}

function mergeGeos(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

const VERT = /* glsl */ `
in vec4 aJ;
uniform vec4 uGP[${MAX_G}];
uniform vec4 uGS[${MAX_G}];
uniform float uT;
out vec3 vWorld;
out vec4 vJ;
out float vOn;
out float vR;
void main() {
  vJ = aJ;
  vec3 wp = position;
  vOn = 1.0;
  vR = 0.0;
  if (aJ.w >= 0.0) {
    int i = int(aJ.w + 0.5);
    vec4 gp = uGP[i], gs = uGS[i];
    float h = gs.x, v = aJ.z, y = v * h;
    // the column (look round 2, R2-L1): narrow at the pool, widening as it climbs, then tearing open into a ragged
    // crown 1.8 times its width; its girth breathes in lumps that race up with the water
    float r = gp.w * (0.9 + 0.5 * v + 1.7 * pow(smoothstep(0.55, 1.0, v), 1.2)) * (0.6 + 0.4 * min(1.0, h / 2.0));
    float a = atan(aJ.y, aJ.x);
    r *= 0.86 + 0.12 * sin(y * 2.1 - uT * 9.0 + gs.w * 5.0 + a * 2.0) + 0.08 * sin(y * 4.7 - uT * 13.0 + a * 3.0 + gs.w) + 0.22 * v * v * sin(a * 3.0 + uT * 2.0 + gs.w * 3.0);
    vec2 sway = vec2(sin(uT * 2.3 + gs.w + v * 3.0), cos(uT * 1.9 + gs.w * 2.0 + v * 2.4)) * 0.12 * v * v * h * 0.25;
    wp = vec3(gp.x + aJ.x * r + sway.x, gp.y + y * (1.0 + 0.12 * v * v), gp.z + aJ.y * r + sway.y);
    vOn = step(0.05, h);
    vR = r;
  }
  vWorld = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = (nl) => /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${glslUniforms(nl)}
${HEAT_GLSL}
uniform float uRampJet;
uniform float uRampJetNight;
uniform float uRampJetWarm;
uniform float uRampWater;
uniform float uRampNight;
uniform float uT;
uniform float uNightK;
uniform vec4 uGP[${MAX_G}];
uniform vec4 uGS[${MAX_G}];
in vec3 vWorld;
in vec4 vJ;
in float vOn;
in float vR;
${glslCommon(nl)}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  float t = uT;
  float night = uNightK;
  vec3 col;
  vec3 N;
  if (vJ.w >= 0.0) {
    if (vOn < 0.5) discard;
    int i = int(vJ.w + 0.5);
    vec4 gs = uGS[i];
    float h = gs.x, v = vJ.z, seed = gs.w;
    float y = v * h;
    float ang = atan(vJ.y, vJ.x);
    float sp = 8.0 + 4.0 * gs.y;
    // white-cream water racing up in streaks of their own speeds (look round 2, R2-L1: no glass, no cyan)
    // (round 3, R3-L1: shorter streaks, so they race up as dashes instead of standing as long glass facets)
    float st1 = iNoise2(vec2(ang * 5.0 + seed * 5.0, y * 0.8 - t * sp * 0.5));
    float st2 = iNoise2(vec2(ang * 12.0 + seed, y * 1.9 - t * sp * 1.2));
    float streak = smoothstep(0.3, 0.7, st1 * 0.55 + st2 * 0.45);
    // pale dashes racing up (whole pixels): the white water tearing past
    float dash = step(0.74, iNoise2(vec2(ang * 15.0 + seed * 2.0, y * 3.0 - t * sp * 1.5)));
    // the column tears near its top into strands, then into blobs thrown up out of the crown (whole pixels, never a
    // dithered fade)
    float tearK = smoothstep(0.6, 1.0, v);
    float strand = iNoise2(vec2(ang * 3.2 + seed * 3.0, y * 0.7 - t * sp * 0.7));
    if (strand < tearK * 0.5 - 0.08) discard;
    // the crown dissolves upward into lumps and drops (the mesh reaches a little over the jet's height for them)
    if (v > 0.84) {
      float blob = iNoise(vec3(ang * 6.0 + seed, y * 3.2 - t * 15.0, seed * 2.0)) * 0.7 + iHash(floor(vec2(ang * 18.0, y * 9.0 - t * 30.0))) * 0.3;
      if (blob < 0.2 + (v - 0.84) * 3.2) discard;
    }
    N = normalize(vec3(vJ.x, 0.12, vJ.y));
    vec3 V = normalize(-uCamDir);
    vec2 vh = normalize(V.xz + 1e-5);
    float facing = dot(normalize(vJ.xy), vh);
    // a ragged silhouette: a pixel or two bitten out of the edge as the water races up
    // (round 3, R3-L1: torn edges all the way down, deeper bites, a finer jag over the coarse one)
    float bite = 0.42 * (iNoise2(vec2(y * 3.4 - t * sp, ang * 2.0 + seed)) - 0.5) + 0.22 * (iHash(floor(vec2(ang * 22.0 + seed, y * 10.0 - t * sp * 2.5))) - 0.5);
    if (facing < 0.14 + bite * (0.8 + tearK)) discard;
    float lit = max(dot(N, uSunDir), 0.0);
    float litD = lit * uSunAmt;
    // day: the shade side a warm grey (tone 3 to 4), the lit side cream, a cream white core down the middle where the
    // water is thickest (round 3, R3-L1), streaks a tone either way, pale dashes on top
    float core = smoothstep(0.55, 0.92, facing);
    float tv = 3.0 + 2.4 * smoothstep(0.05, 0.6, litD) + 1.4 * core + 3.4 * (streak - 0.5) + 0.5 * tearK - 1.2 * (1.0 - facing) * (1.0 - litD) + 2.2 * dash * (0.4 + 0.6 * core);
    float tone = clamp(floor(tv + (bay - 0.5) * 0.7), 0.0, 7.0);
    // only a touch of the light's tint (the shade tint turned the shade side glass blue)
    col = pal(uRampJet, tone) * mix(vec3(1.0), mix(mix(vec3(1.0), uShadeTint, 0.5), uSunTint, step(0.2, litD)), 0.3);
    // night: moonlit greys two tones over the ground, the moon's rim on its side, the foot lit warm from the pool
    if (night > 0.001) {
      float rimK = step(0.45, lit) * step(facing, 0.5);
      float nt = 3.5 + 2.4 * (streak - 0.5) + 1.2 * lit + 2.2 * rimK + 0.5 * tearK;
      vec3 nc = pal(uRampJetNight, clamp(floor(nt + (bay - 0.5) * 0.7), 0.0, 7.0));
      float warm = (1.0 - smoothstep(0.0, 2.6, y)) * (0.55 + 0.45 * facing);
      if (warm > bayer4(pix + ivec2(1, 2)) * 0.9 + 0.05) nc = pal(uRampJetWarm, clamp(floor(3.6 + 2.0 * warm + 1.2 * (streak - 0.5) + (bay - 0.5) * 0.6), 0.0, 7.0));
      vec3 lampC;
      float lampQ = lampsAt(vWorld, N, pix, lampC);
      nc *= vec3(1.0) + lampC * lampQ * 0.8;
      col = mix(col, nc, night);
    }
    vec3 vn0 = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    oColor = vec4(col, 0.0);
    oNormal = vec4(vn0 * 0.5 + 0.5, 0.0);
    oNormal.a = isleHeatA(0.0, 0.15);
    return;
  } else {
    // the pool on the mound: hot water, rings, and in the lead-in a boil that grows
    int i = int(-vJ.w - 0.5);
    vec4 gp = uGP[i], gs = uGS[i];
    vec2 P = vWorld.xz;
    float d = length(P - gp.xz);
    float ring = step(0.82, fract(d * 4.0 - t * 0.6)) * 0.5;
    float boil = gs.z * step(0.62 - 0.3 * gs.z, iNoise(vec3(P * 9.0, t * 4.0)));
    float tv = 4.2 - 1.4 * (1.0 - vJ.z) + ring + 2.2 * boil + (bay - 0.5) * 0.8;
    col = pal(uRampWater, clamp(floor(tv), 0.0, 7.0));
    if (boil > 0.5) col = pal(uRampJet, 5.0 + step(0.5, bay));
    vec3 nc = pal(uRampNight, clamp(floor(2.4 + ring * 2.0 + boil * 2.0 + (bay - 0.5) * 0.8), 0.0, 6.0));
    col = mix(col * mix(uShadeTint, uSunTint, 0.8), nc, night);
    N = vec3(0.0, 1.0, 0.0);
  }
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, 0.0);
  oNormal = vec4(vn * 0.5 + 0.5, -1.0);
  oNormal.a = isleHeatA(-1.0, 0.2);
}
`;

export { clamp };
