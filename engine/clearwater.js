import * as THREE from 'three';
import { hexToLinear } from './palette.js';
import { CRYPT_U, CRYPT_LIMITS, cryptHook, installCryptComposite } from './shaders.js';

// Clear water for the crypt (world two): the drowned crypt's clear green water with the floor visible beneath it,
// whatever lies under the surface (the skeleton's legs, goldfish, coins, the founder's tomb) tinted and slightly
// gloss-banded, a soft surface sparkle, ripple rings, the flames' streaks on the surface, caustic lines where the key
// light reaches under the water, a contact line where things stand out of it and a dark wet band on the walls and
// columns just above it. The same machinery draws murky flood surfaces (the well pool) and puddles (presets).
//
// There is no water mesh. A body of water is a flat surface at a level over a footprint (a box or an ellipse); the
// crypt composite (engine/shaders.js) works out, per art pixel from the depth buffer, whether what the pixel shows lies
// under that surface, and how far the view travels through the water to reach it. So anything at all that goes under
// the surface is tinted by its true depth (a leg wading in, a fish near the top, the deep middle), with no geometry
// split at the waterline, and the level can rise and fall freely (the year above, a flood). The island's pond
// shaders are untouched: this runs only in the crypt composite (env.setProfile('crypt')).
//
//   import { waterFor } from '../../engine/clearwater.js';
//   const water = waterFor(ctx);                                             // one per scene
//   const pool = water.add({ x: 2.5, z: 32, w: 29, d: 12, level: -0.4 });  // preset 'clear'
//   water.add({ x, z, w: 2.4, d: 2.4, shape: 'ellipse', level: 6.5, preset: 'flood' });
//   water.ripple(x, z, 1);                // a ring (a coin, a toe, a fish), on whichever water is there
//   water.levelAt(x, z);                  // the surface height there now, or null (heroes: wading, the candle)
// Options: x, z (centre), w, d (full sizes, or hx, hz half sizes), ry (turn, radians), shape ('box' | 'ellipse'),
// level (surface y), preset ('clear' | 'flood' | 'puddle') and any preset field: absorb ([r, g, b] per metre of the
// view's path through the water: red and blue go first, so it turns green), step (metres of view path per flat step
// of tint), deep (the colour a long path ends in), caustics (strength), causticScale, sparkle, gloss (the share of the
// surface in bright dashes), rings, streaks, wetBand (m above the surface), wetMul, contact (the contact line), ice (the
// width of the ice rim along the edge in winter above, m; a puddle freezes over),
// drips (rings a second when the air is Still; more in Drip and Rumble), year ({ spring: +m, summer: -m, ... }).
// The handle: h.set({...}), h.on = false, h.remove(), h.level (the level now, with the year).

const LIM = CRYPT_LIMITS;
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const cache = new WeakMap();

export const WATER_PRESETS = {
  // the drowned crypt (crypt-09): clear, green, the floor and the founder's tomb plain to see under 0.3 to 0.8 m
  clear: { absorb: [1.35, 0.4, 0.95], step: 0.22, deep: '#123a22', caustics: 1, causticScale: 1.5, sparkle: 0.035, gloss: 0.14, rings: 1, streaks: 1, wetBand: 0.3, wetMul: 0.7, contact: 1, drips: 0.12, ice: 0.45, year: { spring: 0.06, summer: -0.08 } },
  // a flood surface: deep murky water (the well pool), almost nothing shows under a metre of it
  flood: { absorb: [2.6, 2.1, 1.8], step: 0.3, deep: '#0c1619', caustics: 0, causticScale: 1.5, sparkle: 0.03, gloss: 0.08, rings: 1, streaks: 1, wetBand: 0.25, wetMul: 0.76, contact: 0.8, drips: 0.08, ice: 0.3, year: {} },
  // a puddle in a shaft or on a wet floor: barely any tint, glints and streaks
  puddle: { absorb: [0.9, 0.75, 0.65], step: 0.08, deep: '#16202a', caustics: 0, causticScale: 1.5, sparkle: 0.06, gloss: 0.22, rings: 1, streaks: 1, wetBand: 0, wetMul: 1, contact: 0.5, drips: 0, ice: 2, year: {} },
};

/** The scene's water (made on first use). ctx: { engine, rig, env, world, scene }. */
export function waterFor(ctx) {
  const key = ctx.scene || ctx;
  let w = cache.get(key);
  if (!w) {
    w = new Water(ctx);
    cache.set(key, w);
  }
  return w;
}

/**
 * Is a sphere (centre x, y, z, radius r) inside the view of the rig's orthographic camera? Returns its distance from
 * the view's centre in half-view units (0 = middle, 1 = the edge), or -1 when it is out of sight.
 */
export function viewTest(rig, x, y, z, r) {
  const cam = rig.camera;
  _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  _v.set(x, y, z).applyMatrix4(_m);
  const ex = r / Math.max(1e-3, cam.right), ey = r / Math.max(1e-3, cam.top);
  if (Math.abs(_v.x) > 1 + ex || Math.abs(_v.y) > 1 + ey) return -1;
  return Math.hypot(_v.x, _v.y);
}

class Body {
  constructor(water, o) {
    this.water = water;
    this.o = o;
    this.on = o.on ?? true;
    this.alive = true;
    this.level = o.level;
    this._deep = hexToLinear(o.deep);
    this._acc = 0;
    this.ice = 0;
    this.slot = -1;
  }
  set(o) {
    Object.assign(this.o, o);
    if (o.on !== undefined) this.on = o.on;
    if (o.deep) this._deep = hexToLinear(o.deep);
    return this;
  }
  remove() {
    if (!this.alive) return;
    this.alive = false;
    const a = this.water.bodies;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }
  /** half sizes */
  get hx() {
    return this.o.hx ?? (this.o.w ?? 2) / 2;
  }
  get hz() {
    return this.o.hz ?? (this.o.d ?? 2) / 2;
  }
  /** is (x, z) on this water's footprint */
  contains(x, z) {
    const o = this.o;
    const c = Math.cos(o.ry || 0), s = Math.sin(o.ry || 0);
    const dx = x - o.x, dz = z - o.z;
    const lx = (c * dx - s * dz) / this.hx, lz = (s * dx + c * dz) / this.hz;
    return o.shape === 'ellipse' ? lx * lx + lz * lz < 1 : Math.abs(lx) < 1 && Math.abs(lz) < 1;
  }
  /** a random point on the footprint (for drips) */
  pick(rng, out) {
    const o = this.o;
    let lx, lz;
    do {
      lx = rng() * 2 - 1;
      lz = rng() * 2 - 1;
    } while (o.shape === 'ellipse' && lx * lx + lz * lz > 1);
    lx *= this.hx * 0.96;
    lz *= this.hz * 0.96;
    const c = Math.cos(o.ry || 0), s = Math.sin(o.ry || 0);
    out.x = o.x + lx * c + lz * s;
    out.z = o.z - lx * s + lz * c;
    return out;
  }
}

class Water {
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.rig = ctx.rig;
    this.env = ctx.env;
    if (this.env && this.env.profile !== 'crypt') console.warn('[clearwater] the crypt profile is off: call env.setProfile(\'crypt\') first');
    installCryptComposite(this.engine);
    this.bodies = [];
    this.ripples = []; // { x, z, age, life, k, body }
    this.speed = 0.55; // ring speed, m/s
    this._rng = mulberry(0xc1ea7);
    this._pt = { x: 0, z: 0 };
    ctx.world?.onUpdate((dt) => this.update(dt));
    this._unhook = cryptHook(() => this.pack());
  }

  /** add a body of water (see the options at the top of this file); returns its handle */
  add(o = {}) {
    const preset = WATER_PRESETS[o.preset || 'clear'] || WATER_PRESETS.clear;
    const b = new Body(this, { x: 0, z: 0, ry: 0, shape: 'box', level: 0, ...preset, ...o, year: { ...preset.year, ...(o.year || {}) } });
    this.bodies.push(b);
    return b;
  }

  /** the body of water at (x, z) (the first that holds it), or null */
  at(x, z) {
    for (const b of this.bodies) if (b.on && b.contains(x, z)) return b;
    return null;
  }
  /** the surface height at (x, z) now (with the year above), or null where there is no water */
  levelAt(x, z) {
    const b = this.at(x, z);
    return b ? b.level : null;
  }

  /** a ripple ring at (x, z) on whichever water is there (strength 0..1+, life in seconds) */
  ripple(x, z, k = 1, life = 1.7) {
    const b = this.at(x, z);
    if (!b) return false;
    const R = this.ripples;
    if (R.length >= 48) R.shift();
    R.push({ x, z, age: 0, life, k, body: b });
    return true;
  }

  update(dt) {
    const env = this.env;
    const air = env ? env.air : null;
    const y = env ? env.year : null;
    const wet = air ? 1 + 5 * air.drip + 7 * air.rumble : 1;
    for (const b of this.bodies) {
      const o = b.o;
      // the level now: the year above lifts or lowers it
      let lv = o.level;
      if (y && o.year) lv += (o.year.spring || 0) * y.spring + (o.year.summer || 0) * y.summer + (o.year.autumn || 0) * y.autumn + (o.year.winter || 0) * y.winter;
      b.level = lv;
      // ice at the edge in winter (and a little in Frost air)
      b.ice = (o.ice || 0) * (y ? Math.max(y.winter, 0.5 * (air ? air.frost : 0)) : 0);
      if (!b.on || !(o.drips > 0) || !o.rings) continue;
      // drips from the vault: a few rings at random, many more when it rains above
      const area = b.hx * b.hz * (o.shape === 'ellipse' ? 3.14 : 4);
      b._acc += dt * o.drips * wet * Math.min(4, Math.sqrt(area / 12));
      while (b._acc >= 1) {
        b._acc -= 1;
        b.pick(this._rng, this._pt);
        this.ripple(this._pt.x, this._pt.z, 0.75 + this._rng() * 0.35);
      }
    }
    const R = this.ripples;
    for (let i = R.length - 1; i >= 0; i--) {
      R[i].age += dt;
      if (R[i].age >= R[i].life || !R[i].body.alive) R.splice(i, 1);
    }
  }

  pack() {
    const U = CRYPT_U;
    const rig = this.rig;
    let n = 0;
    for (const b of this.bodies) {
      b.slot = -1;
      if (!b.on || n >= LIM.water) continue;
      const o = b.o;
      const hx = b.hx, hz = b.hz;
      if (viewTest(rig, o.x, b.level, o.z, Math.hypot(hx, hz) + 1.5) < 0) continue;
      b.slot = n;
      U.uWatA.value[n].set(o.x, o.z, hx, hz);
      U.uWatB.value[n].set(Math.cos(o.ry || 0), Math.sin(o.ry || 0), b.level, o.shape === 'ellipse' ? 1 : 0);
      U.uWatC.value[n].set(o.absorb[0], o.absorb[1], o.absorb[2], Math.max(0.02, o.step));
      U.uWatD.value[n].set(b._deep[0], b._deep[1], b._deep[2], o.caustics);
      U.uWatE.value[n].set(o.sparkle, o.gloss, o.rings, o.streaks);
      U.uWatF.value[n].set(o.wetBand, o.wetMul, o.contact, o.causticScale);
      U.uWatG.value[n].set(b.ice, 0, 0, 0);
      n++;
    }
    U.uWaterN.value = n;
    // the youngest rings first
    let r = 0;
    const R = this.ripples;
    for (let i = R.length - 1; i >= 0 && r < LIM.ripples; i--) {
      const q = R[i];
      if (q.body.slot < 0) continue;
      const u = q.age / q.life;
      U.uRipple.value[r].set(q.x, q.z, 0.04 + q.age * this.speed, q.k * (1 - u) * (1 - u * 0.4));
      U.uRippleW.value[r] = q.body.slot;
      r++;
    }
    U.uRippleN.value = r;
  }

  /** drop every body and ring (the scene is being rebuilt) */
  clear() {
    this.bodies.length = 0;
    this.ripples.length = 0;
  }
}

// a small seeded random stream (the drips fall the same way on every run)
function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
