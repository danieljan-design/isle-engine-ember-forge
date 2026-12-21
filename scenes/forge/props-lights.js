import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Particles } from '../../engine/particles.js';
import { Rng, smoothstep, clamp } from '../../engine/noise.js';
import { lin, hotMaterial } from './props-mat.js';
import { A, at, blob, rock, lampPost, wallLantern, lanternHead, chain, brazier, greatBrazier, LANTERN } from './props-shapes.js';

// Lamps and braziers (props). The town went cold years ago: every lamp is dark at the cold start but one guttering
// lantern on the gate's hinge pier someone kept. Each lamp's glass is one of three instanced draws by state: dark
// (false), weak (the kept one: dim, guttering) and lit (true: amber at any hour, low by day). Only a few lamps carry a
// real light (engine.addLight, bounded to their spot), and it is on only while the lamp is lit, so the world's 48-light
// cap keeps room for the forges and the folk. The Lantern Row's lamps are the lantern moths' (folk-moths.js makes their
// lights when the moths settle in them and says so with world 'lamps' events, which light the glass here).
//
//   lamps.add({ kind: 'post' | 'wall' | 'hang', x, y?, z, ry, group, name, state, kept, light, region, h, reach, drop })
//     -> { i, kind, group, name, x, y, z, glass: [x, y, z], state, lit, setLit(on, ago), light }
//   setLit(true) lights it at any hour, setLit('weak') gutters, setLit(false) puts it out; ago (s) says it lit that
//   long ago (a scrubbed finale: its flare lands where the wave reached it).
//
// Braziers: buildBraziers(ctx, M, R, list, kit, lamps): the great brazier of Cinder Square and the small ones; each
// cold (grey ash, black coals) until setLit(true): then the coals glow and write heat, flames, sparks and smoke rise
// and a warm flickering light comes on.

const TAU = Math.PI * 2;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// the lamp light: warm amber, a broad pool (the town's paving is dark: a little more intensity than the island's)
// (look round 4, R4-L5: a wider, softer pool, was radius 3.8 at 4.2)
const LAMP = { radius: 3.8, color: '#ffb766', intensity: 3.4, flicker: 'lantern', boost: 1.2 };

// Beacons (the Monastery's, look round 4): zoomed out past play zoom a lantern's glass is a pixel or two, so the
// finale's wave would read as a few points appearing. Every lit lamp and brazier draws a beacon there: a hot core of a
// few art pixels that feeds the glow, a dithered warm halo and a pool on the ground, in whole screen pixels. They fade
// in from `near` (none at play zoom) to full at `far`. When one lights it flares and settles in quarter steps.
export const BEACON = {
  on: true,
  near: 12.5,
  far: 8.5,
  // look round 1 (P1): a 2 to 3 art px core that feeds the glow lightly, a one-pixel dithered halo, and the light
  // carried by the pool on the ground (was core 3, glow 1.6, halo 4: every lamp a soft ball at ppu 4 to 7)
  core: 2,
  // (look round 4, R4-L5: from far out the lit town was specks beside the lava; glow 0.35, halo 1.2 before)
  glow: 0.6,
  halo: 2.5,
  haloGlow: 0,
  pool: 7,
  poolGlow: 0.05,
  dim: 0.45, // a weak (kept) lamp draws this much of a lit one
  flare: { dur: 0.6, core: 1, halo: 2, pool: 3, glow: 0.9 },
  colors: { core: '#fff0c4', halo: '#ffb45a', pool: '#e29a5c', poolHot: '#f5c47e', fire: '#ff9a3a' },
};

function flareAt(age, dur) {
  if (!(age >= 0) || age > dur) return 0;
  if (age < 0.06) return age / 0.06;
  return Math.ceil((1 - (age - 0.06) / (dur - 0.06)) * 4) / 4;
}

export class Lamps {
  constructor(ctx, M, R, kit) {
    this.ctx = ctx;
    this.M = M;
    this.R = R;
    this.kit = kit;
    this.list = [];
    this.now = 0;
    this.fires = [];
    this.dirty = true;
  }

  add(o) {
    const { engine, layout: L } = this.ctx;
    const M = this.M;
    const kit = this.kit;
    const y = o.y ?? kit.H(o.x, o.z);
    const b = this.R.get(o.region || this.R.at(o.x, o.z));
    const P = at(o.x, y, o.z, o.ry || 0);
    let g, scale = 1;
    if (o.kind === 'post') g = lampPost(b, M, P, o.h ?? 2.7, o.seed ?? this.list.length * 7 + 3);
    else if (o.kind === 'wall') {
      scale = o.scale ?? 0.9;
      g = wallLantern(b, M, P, o.reach ?? 0.42, scale);
    } else {
      // hanging from a hook point (x, y, z): a short chain and the head under it
      scale = o.scale ?? 0.85;
      const drop = o.drop ?? 0.22;
      chain(b, M, [[0, 0, 0], [0, -drop, 0]], 0.09, 7 + this.list.length, null, P);
      lanternHead(b, M, A(P, 0, -drop - 0.55 * scale, 0, 0, scale), scale);
      g = [0, -drop - 0.55 * scale + LANTERN.glassY * scale, 0];
    }
    const c = Math.cos(o.ry || 0), sn = Math.sin(o.ry || 0);
    const glass = [o.x + g[0] * c + g[2] * sn, y + g[1], o.z - g[0] * sn + g[2] * c];
    const lamp = {
      i: this.list.length, kind: o.kind, group: o.group || 'town', name: o.name || null,
      x: o.x, y, z: o.z, ry: o.ry || 0, glass, scale,
      state: o.state ?? false, light: null, litAt: -1e9, folk: o.light === 'folk',
      // (look round 2) a kept lamp: the state it goes back to at the cold start (the gate's guttering lantern, the
      // harbour keeper's lanterns); null for every other lamp (dark)
      kept: o.kept ?? (o.name === 'gate-west' ? 'weak' : null),
    };
    // a real light (bounded to its spot: a box round the lamp down to the ground under it, so a lamp on a terrace never
    // lights the slope below), on only while the lamp is lit
    if (o.light && o.light !== 'folk') lamp.light = this.makeLight(lamp, o.light === true ? {} : o.light);
    const self = this;
    lamp.setLit = (on = true, ago = 0) => {
      const s = on === 'weak' ? 'weak' : on ? true : false;
      if (s === true && lamp.state !== true) lamp.litAt = self.now - (ago || 0);
      lamp.state = s;
      self.dirty = true;
      return lamp.state;
    };
    Object.defineProperty(lamp, 'lit', { get: () => lamp.state !== false });
    this.list.push(lamp);
    return lamp;
  }

  makeLight(lamp, lo = {}) {
    const { engine, layout: L } = this.ctx;
    const o = { ...LAMP, ...lo };
    const [gx, gy, gz] = lamp.glass;
    const floor = Math.min(this.kit.H(gx, gz), gy - 1.2) - 0.6;
    const r = o.radius + 0.4;
    const l = engine.addLight({
      pos: lamp.glass, radius: o.radius, color: o.color, intensity: o.intensity, flicker: o.flicker, night: true, on: false,
      seed: 31 + lamp.i * 7.3, bounds: [gx - r, floor, gz - r, gx + r, gy + 2.5, gz + r, 0.5],
    });
    l.color = l.color.map((v) => v * o.boost);
    return l;
  }

  build(scene) {
    const n = Math.max(1, this.list.length);
    const geo = new THREE.BoxGeometry(...LANTERN.glass);
    this.meshes = ['glassDark', 'glassWeak', 'glassLit'].map((k) => {
      const m = new THREE.InstancedMesh(geo, this.M[k], n);
      m.name = `fprops:lamps:${k}`;
      m.layers.enable(LAYER_SHADOW);
      scene.add(m);
      return m;
    });
    this.beacons = new Particles({ capacity: 6000, lit: 0, name: 'fprops:lamps:beacons' });
    scene.add(this.beacons.points);
    this.bc = Object.fromEntries(Object.entries(BEACON.colors).map(([k, v]) => [k, lin(v)]));
    this.mats = this.list.map((l) => at(l.glass[0], l.glass[1], l.glass[2], l.ry, l.scale));
    this.dirty = true;
    this.sync();
    for (const m of this.meshes) {
      const save = [];
      for (let i = 0; i < this.list.length; i++) {
        save.push(new THREE.Matrix4());
        m.getMatrixAt(i, save[i]);
        m.setMatrixAt(i, this.mats[i]);
      }
      m.computeBoundingSphere();
      if (m.boundingSphere) m.boundingSphere.radius += 1;
      for (let i = 0; i < this.list.length; i++) m.setMatrixAt(i, save[i]);
      m.instanceMatrix.needsUpdate = true;
    }
    return this.meshes;
  }

  /** put each glass in the draw for its state; switch the lights (a Row lamp gets a light of its own only when no
   *  folk module is there to light it) */
  sync() {
    if (!this.dirty || !this.meshes) return;
    this.dirty = false;
    const [dark, weak, lit] = this.meshes;
    const folk = !!this.ctx.modules?.folk;
    this.list.forEach((l, i) => {
      const s = l.state;
      dark.setMatrixAt(i, s === false ? this.mats[i] : ZERO);
      weak.setMatrixAt(i, s === 'weak' ? this.mats[i] : ZERO);
      lit.setMatrixAt(i, s === true ? this.mats[i] : ZERO);
      if (l.folk && !folk && s !== false && !l.light) l.light = this.makeLight(l, { radius: 3.6, intensity: 3.8 });
      if (l.light) {
        l.light.on = s !== false;
        l.light.intensity = (s === 'weak' ? 0.68 : 1) * (l.light._I ??= l.light.intensity);
      }
    });
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    this.sync();
    this.now += dt;
    this.drawBeacons();
  }

  /** the beacons (BEACON above): immediate mode, redrawn every frame; nothing at play zoom */
  drawBeacons() {
    const P = this.beacons, rig = this.ctx.rig;
    if (!P) return;
    const ppu = U.uPPU.value;
    const zk = rig && BEACON.on ? smoothstep(BEACON.near, BEACON.far, ppu) : 0;
    if (zk <= 0.001) {
      if (P.count) P.setCount(0);
      return;
    }
    const R = rig.right, V = rig.up, D = U.uCamDir.value;
    const C = this.bc, Bk = BEACON, F = Bk.flare;
    let fx = D.x, fz = D.z;
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    const sinE = Math.max(0.2, Math.sin(((rig.elevation ?? 30) * Math.PI) / 180));
    const ref = rig._snapped || rig.target;
    const px = 1 / ppu;
    let n = 0;
    const put = (x, y, z, size, shape, c, glow) => {
      if (n < P.capacity) P.write(n++, x, y, z, size, shape, c[0], c[1], c[2], glow);
    };
    const snap = (x, y, z, o) => {
      const dx = x - ref.x, dy = y - ref.y, dz = z - ref.z;
      const sx = (dx * R.x + dy * R.y + dz * R.z) * ppu, sy = (dx * V.x + dy * V.y + dz * V.z) * ppu;
      const ax = (Math.round(sx - 0.5) + 0.5 - sx) * px, ay = (Math.round(sy - 0.5) + 0.5 - sy) * px;
      o[0] = x + R.x * ax + V.x * ay;
      o[1] = y + R.y * ax + V.y * ay;
      o[2] = z + R.z * ax + V.z * ay;
      return o;
    };
    const g = [0, 0, 0], b0 = [0, 0, 0];
    const one = (gx, gy, gz, bx, by, bz, lit, age, fire, big = 1) => {
      const f = flareAt(age, F.dur) * Math.max(0.5, zk);
      const k = zk * lit;
      if (k < 0.02 && f <= 0) return;
      const pull = 0.45;
      snap(gx - D.x * pull, gy - D.y * pull, gz - D.z * pull, g);
      const cs = Math.max(1, Math.round(1 + (Bk.core * big - 1) * k + F.core * f));
      put(g[0], g[1], g[2], cs, cs >= 3 ? 3 : 0, fire ? C.fire : C.core, Bk.glow * k + F.glow * f);
      const r0 = cs / 2 + 0.5, hr = (Bk.halo * big * k + F.halo * f) + r0;
      const hR = Math.ceil(hr);
      for (let j = -hR; j <= hR; j++) {
        for (let i = -hR; i <= hR; i++) {
          const d = Math.hypot(i, j);
          if (d < r0 || d > hr) continue;
          const u = (d - r0) / Math.max(0.5, hr - r0);
          const on = u < 0.45 ? ((i + j) & 1) === 0 : (i & 1) === 0 && (j & 1) === 0;
          if (!on) continue;
          put(g[0] + (R.x * i + V.x * j) * px, g[1] + (R.y * i + V.y * j) * px, g[2] + (R.z * i + V.z * j) * px, 1, 0, C.halo, Bk.haloGlow * k);
        }
      }
      if (bx === null) return;
      snap(bx, by, bz, b0);
      const rx = Bk.pool * big * k + F.pool * f;
      if (rx < 1.5) return;
      const ry = rx / 2;
      const RX = Math.ceil(rx), RY = Math.ceil(ry);
      for (let j = -RY; j <= RY; j++) {
        for (let i = -RX; i <= RX; i++) {
          const d = Math.hypot(i / rx, j / ry);
          if (d > 1) continue;
          const on = d < 0.3 ? true : d < 0.65 ? ((i + j) & 1) === 0 : (i & 1) === 0 && (j & 1) === 0 && ((i + j) & 3) === 0;
          if (!on) continue;
          const s = (j * px) / sinE;
          put(b0[0] + R.x * i * px + fx * s, b0[1] + 0.06, b0[2] + R.z * i * px + fz * s, 1, 0, d < 0.3 ? C.poolHot : C.pool, Bk.poolGlow * k);
        }
      }
    };
    for (const l of this.list) {
      const lit = l.state === true ? 1 : l.state === 'weak' ? Bk.dim : 0;
      if (lit <= 0 && !(this.now - l.litAt < F.dur)) continue;
      const by = this.kit.H(l.glass[0], l.glass[2]);
      one(l.glass[0], l.glass[1], l.glass[2], l.glass[0], by, l.glass[2], lit, this.now - l.litAt, false);
    }
    for (const B of this.fires) one(B.x, B.top + 0.4, B.z, B.x, B.y, B.z, B.lit(), this.now - B.litAt, true, B.big);
    P.setCount(n);
  }
}

// ---- braziers -----------------------------------------------------------------------------------------------------

/**
 * list: [{ x, z, y?, kind: 'great' | 'small', name, s }] -> { braziers: [...], great, meshes, update(dt, env, wind) }.
 * Each brazier: { name, kind, x, y, z, top, setLit(on, ago), lit, strength, light }.
 */
export function buildBraziers(ctx, M, R, list, kit, lamps = null) {
  const { scene, engine, env } = ctx;
  const rng = new Rng(61);
  const flames = new Particles({ capacity: 900, lit: 0, name: 'fprops:brazier:flames', heat: 0.55 });
  const sparks = new Particles({ capacity: 260, lit: 0, name: 'fprops:brazier:sparks' });
  const smoke = new Particles({ capacity: 320, lit: 1, name: 'fprops:brazier:smoke' });
  scene.add(flames.points, sparks.points, smoke.points);
  const C = {
    core: lin('#fff0b0'), yellow: lin('#ffc64e'), orange: lin('#f7862c'), deep: lin('#d6501c'), red: lin('#8c2a14'),
    spark: lin('#ffd27a'), spark2: lin('#ff8a34'), smoke0: lin('#2c2629'), smoke1: lin('#463d40'), smoke2: lin('#5a5053'),
  };
  const rnd = () => rng.next();
  const out = list.map((o, idx) => {
    const y = o.y ?? kit.H(o.x, o.z);
    const b = R.get(R.at(o.x, o.z));
    const great = o.kind === 'great';
    const s = o.s ?? 1;
    const P = at(o.x, y, o.z, o.ry ?? 0);
    const bed = great ? greatBrazier(b, M, P) : brazier(b, M, P, s);
    // the bed: cold grey ash with black coal lumps in it (always there); the coals that glow when lit in their own
    // hot material (dark until lit: its emissive and heat follow the fire)
    const hot = hotMaterial(`brazier-${idx}`, { emissiveDay: 0, emissiveNight: 0, glow: 0 });
    const rad = great ? 0.9 : 0.34 * s;
    b.add(blob(rad, { detail: 1, lump: 0.18, seed: 300 + idx, squash: 0.22 }), M.ash, at(o.x, y + bed - 0.02, o.z));
    const nCoal = great ? 34 : 10;
    for (let i = 0; i < nCoal; i++) {
      const a = rng.float(0, TAU), r = Math.sqrt(rng.next()) * rad * 0.85;
      const sz = rng.float(0.05, 0.1) * (great ? 1.5 : s);
      const mat = rng.chance(0.55) ? hot : M.coal;
      b.add(rock(sz, 400 + idx * 50 + i, 0.75), mat, at(o.x + Math.cos(a) * r, y + bed + rad * 0.12 * (1 - (r / rad) ** 2) + 0.01, o.z + Math.sin(a) * r, rng.float(0, 3)));
    }
    // a few half-burnt logs across the big one's bed
    if (great) for (let i = 0; i < 5; i++) b.add(new THREE.CylinderGeometry(0.07, 0.08, rng.float(0.7, 1.1), 6).rotateZ(Math.PI / 2), M.charred, at(o.x + rng.float(-0.3, 0.3), y + bed + 0.08, o.z + rng.float(-0.3, 0.3), rng.float(0, 3), 1, 0, rng.float(-0.1, 0.1)));
    const r = great ? 1.15 : 0.42 * s;
    kit.collide({ x: o.x, z: o.z, r: great ? 1.3 : r });
    kit.pool({ x: o.x, z: o.z, rx: r + 0.2, rz: r + 0.15, lean: 0.15, strength: 0.8 });
    kit.drift(o.x, o.z, r * 0.8, { k: great ? 1.2 : 0.8, onPath: great });
    const top = y + bed;
    const light = engine.addLight({
      pos: [o.x, top + (great ? 0.9 : 0.45), o.z], radius: great ? 7.5 : 4.6, color: '#ffb060', intensity: 0, flicker: 'brazier', night: false, on: false,
      seed: 3.7 + o.x, bounds: [o.x - 9, y - 3, o.z - 9, o.x + 9, top + 5, o.z + 9, 0.6],
    });
    return { name: o.name || (great ? 'square' : `brazier-${idx}`), kind: o.kind || 'small', great, x: o.x, y, z: o.z, top, r: great ? 0.82 : 0.3 * s, light, hot, strength: 0, goal: 0, litAt: -1e9, acc: { f: 0, e: 0, s: 0 }, heatCol: null };
  });
  for (const B of out) lamps?.fires.push({ x: B.x, y: B.y, z: B.z, top: B.top, big: B.great ? 1.6 : 1, get litAt() { return B.litAt; }, lit: () => B.strength });

  const pxSize = (m) => Math.max(1, Math.round(m * U.uPPU.value));
  const emit = (B, dt) => {
    const s = B.strength;
    if (s < 0.02) return;
    B.acc.f += dt * 52 * s * (B.great ? 2.3 : 1);
    B.acc.e += dt * 3.5 * s * (B.great ? 2.6 : 1);
    B.acc.s += dt * 3.0 * s * (B.great ? 2 : 1);
    while (B.acc.f >= 1) {
      B.acc.f -= 1;
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * B.r * (0.6 + 0.4 * s);
      flames.emit({
        x: B.x + Math.cos(a) * r, y: B.top + 0.04 + rnd() * 0.06, z: B.z + Math.sin(a) * r,
        vx: (rnd() - 0.5) * 0.12, vy: (0.6 + rnd() * 0.6 * s) * (B.great ? 1.45 : 1), vz: (rnd() - 0.5) * 0.12,
        life: (0.32 + rnd() * 0.42 * (0.5 + s)) * (B.great ? 1.35 : 1), size: pxSize((0.07 + rnd() * 0.07) * (B.great ? 1.45 : 1)), color: C.core, glow: 0.8, gravity: -0.5, drag: 1.2, data: B,
      });
    }
    while (B.acc.e >= 1) {
      B.acc.e -= 1;
      sparks.emit({
        x: B.x + (rnd() - 0.5) * B.r, y: B.top + 0.3, z: B.z + (rnd() - 0.5) * B.r,
        vx: (rnd() - 0.5) * 0.5, vy: 0.9 + rnd() * 1.2 * (B.great ? 1.5 : 1), vz: (rnd() - 0.5) * 0.5,
        life: 0.9 + rnd() * 1.3, size: 1, color: C.spark, glow: 1.3, gravity: -0.12, drag: 0.6, data: 1,
      });
    }
    while (B.acc.s >= 1) {
      B.acc.s -= 1;
      smoke.emit({
        x: B.x + (rnd() - 0.5) * B.r * 0.5, y: B.top + (B.great ? 1.4 : 0.65), z: B.z + (rnd() - 0.5) * B.r * 0.5,
        vx: 0, vy: 0.4 + rnd() * 0.25, vz: 0,
        life: 2.4 + rnd() * 1.6, size: pxSize((0.12 + rnd() * 0.08) * (B.great ? 1.6 : 1)),
        color: C.smoke0, glow: 0, gravity: -0.03, drag: 0.22, data: 0,
      });
    }
  };
  const flameStep = (p) => {
    const a = p.age / p.life;
    const B = p.data;
    if (B && B.x !== undefined) {
      p.vx += (B.x - p.x) * 0.06;
      p.vz += (B.z - p.z) * 0.06;
    }
    p.color(a < 0.1 ? C.core : a < 0.3 ? C.yellow : a < 0.55 ? C.orange : a < 0.8 ? C.deep : C.red);
    p.glow = Math.max(0.1, 0.8 - a * 0.8); // look round 1 (P1): was 1.6, the bowl bloomed into a ball
    if (a > 0.6 && p.size > 1) p.size = Math.max(1, p.size - 1);
  };
  const sparkStep = (p) => {
    p.vx += Math.sin(p.age * 7 + p.y * 3) * 0.02;
    if (p.age / p.life > 0.5) p.color(C.spark2);
  };
  let wind = null;
  const smokeStep = (p) => {
    const a = p.age / p.life;
    const wx = wind ? wind.x : env.wind.x, wz = wind ? wind.z : env.wind.y, ws = env.windStrength;
    p.vx += wx * ws * 0.014 + Math.sin(p.age * 2.1 + p.y * 1.7) * 0.004;
    p.vz += wz * ws * 0.014 + Math.cos(p.age * 1.7 + p.y * 1.3) * 0.004;
    if (a > 0.3) p.color(a > 0.65 ? C.smoke2 : C.smoke1);
    if (a > 0.78 && p.size > 1) p.size = p.size - 1;
  };
  let snapped = false;
  const api = {
    braziers: out.map((B) => ({
      name: B.name, kind: B.kind, x: B.x, y: B.y, z: B.z, top: B.top, light: B.light,
      /** light it (true, at any hour; ago: how long ago, so a scrubbed finale is where it should be) or put it out */
      setLit(on = true, ago = 0) {
        const g = on ? 1 : 0;
        if (g && B.goal !== 1) B.litAt = (lamps?.now ?? 0) - (ago || 0);
        B.goal = g;
        if (ago >= 2.5 || ago < 0) {
          B.strength = g;
          snapped = true;
        }
        return !!on;
      },
      get lit() {
        return B.goal > 0;
      },
      get strength() {
        return B.strength;
      },
    })),
    meshes: [flames.points, sparks.points, smoke.points],
    update(dt, e, w) {
      wind = w && w.dir ? w.dir : null;
      const sky = ctx.modules?.sky;
      for (const B of out) {
        // up in about a second and a half, down slower
        const tau = B.goal > B.strength ? 0.7 : 2.2;
        B.strength += (B.goal - B.strength) * (1 - Math.exp(-dt / tau));
        if (Math.abs(B.goal - B.strength) < 0.002) B.strength = B.goal;
        const s = B.strength;
        const fl = 0.86 + 0.14 * Math.sin(e.time * 9.3 + B.x) * Math.sin(e.time * 5.1 + 1);
        B.light.intensity = (B.great ? 3.4 : 2.0) * s * fl;
        B.light.on = s > 0.02;
        // the coals: glow and heat with the fire
        const u = B.hot.uniforms;
        u.uEmissiveDay.value = 0.7 * s;
        u.uEmissiveNight.value = 1.0 * s;
        u.uGlow.value = 0.6 * s;
        if (u.uHeat) u.uHeat.value = 0.75 * s;
        // the air over a lit fire wobbles (the sky's heat column, when it has one)
        if (s > 0.05 && !B.heatCol && sky?.heat?.column) B.heatCol = sky.heat.column({ x: B.x, y: B.top + 0.4, z: B.z, r: B.great ? 1.1 : 0.45, h: B.great ? 3.2 : 1.6, k: 0 });
        if (B.heatCol) B.heatCol.k = 0.7 * s;
      }
      if (snapped) {
        // a scrubbed state (a cold start, a finale's later moment): no left-over flames, a lit fire already up
        snapped = false;
        flames.clear();
        sparks.clear();
        smoke.clear();
        for (let i = 0; i < 50; i++) {
          for (const B of out) emit(B, 1 / 30);
          flames.update(1 / 30, flameStep);
          sparks.update(1 / 30, sparkStep);
          smoke.update(1 / 30, smokeStep);
        }
        return;
      }
      for (const B of out) emit(B, dt);
      flames.update(dt, flameStep);
      sparks.update(dt, sparkStep);
      smoke.update(dt, smokeStep);
    },
  };
  api.great = api.braziers.find((b) => b.kind === 'great') || null;
  return api;
}
