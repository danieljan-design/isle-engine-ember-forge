import * as THREE from 'three';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';
import { plumeMaterial } from './sky-clouds.js';

// The vent's smoke plume (DESIGN section 6): puffs of dark smoke born at the summit vent every second or so, each a
// small heap of sphere-impostor lobes drawn with the forge's cloud shaders (the Monastery's dithered heaps: lumpy
// rims, three or four tones with dithered seams, eroding from the rim as they fade), rising, slowing, growing and
// bending downwind, thinning out high up. An eruption coughs a burst of bigger, darker puffs; ring() puffs one perfect
// smoke ring (the midnight egg's). One instanced draw call. Puffs are born on a fixed beat from the simulation time
// and moved by the simulation step with a seeded stream, so captures repeat.

const LOBES = 6;

export class VentPlume {
  constructor({ scene, vent, seed = 61, slots = 110 }) {
    this.vent = vent; // { x, y, z }: the throat's mouth
    this.rng = new Rng(seed);
    this.slots = slots;
    const n = slots * LOBES;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = {};
    for (const name of ['aLobe', 'aCloud', 'aInfo', 'aShape']) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      this.attrs[name] = a;
    }
    g.instanceCount = n;
    this.material = plumeMaterial(['fg.sky.smoke', 'fg.sky.smokeGrey', 'fg.sky.smokeStorm', 'fg.sky.smokeNight']);
    this.gain = this.material.uniforms.uGain.value;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'sky:plume';
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.puffs = Array.from({ length: slots }, (_, i) => ({ i, live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 1, r0: 1, r1: 6, age: 0, life: 1, tone: 0, dark: 0, ring: false, lobes: [] }));
    this.beat = 0; // time to the next puff
    this.next = 0; // the slot the next puff takes
    // how thick the plume runs (0 a wisp .. 1 a strong column) and how dark (0 grey .. 1 eruption black): sky.js
    this.k = 0.6;
    this.dark = 0;
    this.grey = 0;
    // the Smoke weather's lid: the puffs slow under its height and spread out along it (k its weight, y its height)
    this.lid = { y: 46, k: 0 };
    // (look round 1, S7) the mood's plume: how fast it rises (Awake taller) and how wide its puffs grow (Rumbling)
    this.rise = 1;
    this.wide = 1;
  }

  /** a puff from the throat: up at vy, size r0 growing to r1 over its life; dark 0..1; ring: a smoke ring */
  puff(vy = 3, r0 = 2.2, r1 = 7, life = 16, dark = 0, ring = false, spread = 0.6) {
    const r = this.rng;
    const p = this.puffs[this.next];
    this.next = (this.next + 1) % this.slots;
    const V = this.vent;
    p.live = true;
    p.x = V.x + r.float(-spread, spread);
    p.y = V.y + r.float(0, 0.6);
    p.z = V.z + r.float(-spread, spread);
    p.vx = r.float(-0.3, 0.3);
    p.vz = r.float(-0.3, 0.3);
    p.vy = vy * r.float(0.85, 1.15);
    p.r0 = r0 * r.float(0.85, 1.15);
    p.r1 = r1 * r.float(0.85, 1.2);
    p.r = p.r0;
    p.age = 0;
    p.life = life * r.float(0.85, 1.15);
    p.tone = r.float(-0.25, 0.2) - 0.45 * dark;
    p.dark = dark;
    p.ring = ring;
    p.spread = 0;
    // (look round 4, finisher) an eruption column's puff rolls outwards as its push is spent (sky.js sets these)
    p.ox = 0;
    p.oz = 0;
    p.vy0 = 0;
    p.lobes.length = 0;
    if (ring) {
      // a ring of lobes lying flat: a perfect smoke ring
      for (let k = 0; k < LOBES; k++) {
        const a = (k / LOBES) * Math.PI * 2;
        p.lobes.push([Math.cos(a) * 1.0, 0, Math.sin(a) * 1.0, 0.42]);
      }
    } else {
      p.lobes.push([0, 0, 0, 0.75]);
      const m = r.int(3, LOBES - 1);
      const a0 = r.float(0, 6.28);
      for (let k = 0; k < m; k++) {
        const a = a0 + (k / m) * Math.PI * 2 + r.float(-0.4, 0.4);
        const d = r.float(0.45, 0.75);
        p.lobes.push([Math.cos(a) * d, r.float(-0.25, 0.45), Math.sin(a) * d, r.float(0.42, 0.62)]);
      }
    }
    return p;
  }

  /** an eruption's cough: a burst of big dark puffs (size 0..1) */
  burst(size) {
    const n = Math.round(4 + 8 * size);
    for (let i = 0; i < n; i++) this.puff(5 + 9 * size * this.rng.float(0.5, 1), 1.8 + 1.4 * size, 5 + 4 * size, 18 + 8 * size, 0.7 + 0.3 * size, false, 1.2);
  }

  /** one perfect smoke ring rising over the crater (the midnight egg's) */
  ring() {
    return this.puff(2.2, 2.2, 6.5, 24, 0, true, 0);
  }

  /** S = { wind (sky.wind), k (thickness), cut } */
  update(dt, S) {
    const r = this.rng;
    const wind = S.wind;
    // the steady plume: a puff every second or so (more often when thick)
    this.beat -= dt;
    if (this.beat <= 0) {
      const k = clamp(this.k);
      // (in a strong wind the puffs are carried off faster: more of them, a little bigger, so the bent plume stays
      // one column instead of a string of beads)
      const ws = wind.strength(this.vent.y);
      this.beat += r.float(0.6, 1.2) / (0.4 + 0.9 * k) / (1 + 1.6 * ws);
      if (this.beat < 0) this.beat = 0.15;
      this.puff(2.4 + 1.4 * k, (1.1 + 0.6 * k) * (1 + 0.3 * ws) * this.wide, (3.4 + 2.6 * k) * (1 + 0.35 * ws) * this.wide, (24 + 12 * k) / (1 + 0.5 * ws), this.dark * 0.6, false, 0.5);
    }
    const wx = wind.dir.x, wz = wind.dir.z;
    for (const p of this.puffs) {
      if (!p.live) continue;
      p.age += dt;
      if (p.age > p.life) {
        p.live = false;
        continue;
      }
      // buoyant at first, slowing as it cools; carried downwind harder the higher it rises
      // (it keeps rising at about 1.4 m/s once the cough's push is spent: a column, not a heap)
      // (under Smoke's lid they slow as they reach it and spread out along it, so the plume pours into the lid)
      const lk = p.ring ? 0 : this.lid.k * smoothstep(this.lid.y - 9, this.lid.y - 1, p.y);
      p.vy += ((p.ring ? 0.7 : 1.4 * this.rise) * (1 - lk) - p.vy) * dt * (0.35 + 0.8 * lk);
      const s = wind.strength(p.y) * (p.ring ? 0.35 : 1);
      const u = (0.6 + 2.6 * s) * smoothstep(0, 6, p.y - this.vent.y + 1);
      p.vx += (wx * u - p.vx) * dt * 0.6;
      p.vz += (wz * u - p.vz) * dt * 0.6;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.vy0 > 0) {
        // the column's head: the slower a puff has become, the faster it rolls out from the column's axis
        const sl = 1 - clamp(p.vy / p.vy0);
        const ro = sl * sl * Math.max(0, 1 - p.age / 9);
        p.x += p.ox * ro * dt;
        p.z += p.oz * ro * dt;
      }
      const t = p.age / p.life;
      p.r = p.r0 + (p.r1 - p.r0) * (1 - (1 - t) * (1 - t));
      if (lk > 0) {
        p.spread = Math.min(1, (p.spread || 0) + lk * dt * 0.12);
        p.r *= 1 + 0.9 * p.spread;
      } else p.spread = Math.max(0, (p.spread || 0) - dt * 0.2);
    }
  }

  /** per frame: upload the lobes (alpha: grows in, erodes away) */
  sync() {
    const A = this.attrs;
    const lobe = A.aLobe.array, cl = A.aCloud.array, info = A.aInfo.array, shp = A.aShape.array;
    let k = 0;
    for (const p of this.puffs) {
      const t = p.live ? p.age / p.life : 1;
      const a = p.live ? Math.min(smoothstep(0, 0.08, t) * 1.2, 1) * (1 - smoothstep(0.55, 1, t)) : 0;
      for (let j = 0; j < LOBES; j++, k++) {
        const o = k * 4;
        const lb = p.lobes[j];
        if (!lb || a < 0.01) {
          lobe[o + 3] = 0;
          info[o] = 0;
          continue;
        }
        const R = p.r;
        lobe[o] = p.x + lb[0] * R;
        lobe[o + 1] = p.y + lb[1] * R;
        lobe[o + 2] = p.z + lb[2] * R;
        lobe[o + 3] = lb[3] * R * (p.ring ? 1 : 0.8 + 0.2 * Math.min(1, t * 6));
        cl[o] = p.x;
        cl[o + 1] = p.y;
        cl[o + 2] = p.z;
        cl[o + 3] = p.y - R * 3;
        info[o] = a;
        info[o + 1] = p.tone;
        info[o + 2] = this.grey;
        info[o + 3] = R * 1.6;
        shp[o] = p.ring ? 0 : R * 1.15;
        shp[o + 1] = p.ring ? 0 : R * 0.85;
        shp[o + 2] = -(k + 1);
        shp[o + 3] = 1;
      }
    }
    for (const n of ['aLobe', 'aCloud', 'aInfo', 'aShape']) A[n].needsUpdate = true;
  }

  /** how many puffs are alive (for the frame-cost print) */
  get alive() {
    let n = 0;
    for (const p of this.puffs) if (p.live) n++;
    return n;
  }
}
