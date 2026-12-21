import * as THREE from 'three';
import { hexToLinear } from './palette.js';
import { Particles } from './particles.js';
import { CRYPT_U, CRYPT_LIMITS, cryptHook, installCryptComposite } from './shaders.js';
import { waterFor, viewTest } from './clearwater.js';

export { viewTest };

// Volumes for the crypt (world two): cold light beams falling through holes in the vaults with their floor pools,
// warm halos round flames, flat mist sheets, caustic patches, and flood surfaces (murky water, via clearwater.js).
//
// They are drawn by the crypt composite (engine/shaders.js), per art pixel from the depth buffer: each volume is a
// shape (an oblique cylinder, a sphere, a slab) whose chord along the view ray, cut by whatever the pixel shows, is
// cut into a few flat levels with narrow, noise-broken dithered seams. So they are depth-tested exactly, they show
// over the void as well as over stone, they cost no geometry and no draw calls (one pass over the frame, with early
// outs), and nothing in them is a smooth gradient or a regular dot screen. Needs the crypt profile:
// env.setProfile('crypt') (the island never runs any of this). Dust motes, drops, flakes and leaves in the beams are
// one Particles object in the world pass.
//
//   import { volumesFor } from '../../engine/volumes.js';
//   const vol = volumesFor(ctx);                                    // one per scene
//   vol.beam({ x, z, top: 4.6, floor: 0, r: 0.8 });                 // a hole in a vault at (x, top, z), the floor below
//   vol.halo({ light, r: 1.4 });                                    // round an engine light (follows it, flickers with it)
//   vol.halo({ pos: [x, y, z], r: 1, color: '#ffb35c' });          // or a fixed one
//   vol.mist({ x0, z0, x1, z1, y0: -6, y1: -2 });                   // a sheet (more in Mist air)
//   vol.caustics({ x0, y0, z0, x1, y1, z1 });                      // water light on columns and walls in a box
//   vol.flood({ x, z, w: 2.4, d: 2.4, shape: 'ellipse', level: 6.5 }); // a murky pool (clearwater.js preset 'flood')
// Every call returns a handle: h.set({...}) changes options, h.on = false hides it, h.remove() drops it.
// vol.look holds the shared gains (beam level, pool lift, pool add, pool core, halo gain, mote brightness).
// The air (env.air) reaches them by itself: Grey dims and pulses the beams with the key light, Rumble flashes them,
// Mist thickens the sheets and widens the halos, Drip turns the motes into drops and streams, Frost into flakes, and
// autumn above blows a few leaves down the shafts.

const LIM = CRYPT_LIMITS;
const cache = new WeakMap();

/** The scene's volume set (made on first use). ctx: { engine, rig, env, world, scene }. */
export function volumesFor(ctx) {
  const key = ctx.scene || ctx;
  let v = cache.get(key);
  if (!v) {
    v = new Volumes(ctx);
    cache.set(key, v);
  }
  return v;
}

const _lin = new Map();
// linear [r, g, b] for a colour (cached: nothing is allocated per frame)
const lin = (c) => {
  if (Array.isArray(c)) return c;
  const k = c || '#ffffff';
  let v = _lin.get(k);
  if (!v) _lin.set(k, (v = hexToLinear(k)));
  return v;
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));

class Handle {
  constructor(list, o) {
    this.list = list;
    this.o = o;
    this.on = o.on ?? true;
    this.alive = true;
  }
  set(o) {
    Object.assign(this.o, o);
    if (o.on !== undefined) this.on = o.on;
    this.list.changed?.(this);
    return this;
  }
  remove() {
    if (!this.alive) return;
    this.alive = false;
    const a = this.list.items;
    const i = a.indexOf(this);
    if (i >= 0) a.splice(i, 1);
  }
}

// mote kinds: dust (Still, Grey, Rumble), drops (Drip, Rumble), flakes (Frost), leaves (autumn above)
const DUST = 0, DROP = 1, FLAKE = 2, LEAF = 3;

class Volumes {
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.rig = ctx.rig;
    this.env = ctx.env;
    if (this.env && this.env.profile !== 'crypt') console.warn('[volumes] the crypt profile is off: call env.setProfile(\'crypt\') first');
    installCryptComposite(this.engine);
    this.beams = { items: [], changed: (h) => this._beamMotes(h) };
    this.halos = { items: [] };
    this.mists = { items: [] };
    this.caus = { items: [] };
    // shared gains (try them live): beam level, pool lift (share of the colour below per level), pool add (key colour
    // per level), pool core (the pool inside the hole's own patch: 0 when a shadow-only vault lets the key light in),
    // halo gain (linear colour per ring per unit of light), motes (brightness)
    this.look = { beam: 0.16, poolLift: 0.22, poolAdd: 0.05, poolCore: 0, halo: 0.024, motes: 1 };
    this.motes = new Particles({ capacity: 640, lit: 0, name: 'engine:volumes:motes' });
    this.motes.points.renderOrder = 2;
    ctx.scene?.add(this.motes.points);
    this.seed = 1;
    this._rng = mulberry(0x5eed);
    ctx.world?.onUpdate((dt) => this.update(dt));
    this._unhook = cryptHook(() => this.pack());
    this.time = 0;
    this.drift = new THREE.Vector2();
    this._picked = [];
  }

  // ---- adding volumes -------------------------------------------------------------------------------------------

  /**
   * A cold beam through a hole in a vault: hole centre (x, top, z), floor height below, radius r (or half sizes rx, rz
   * turned by ry), strength (1), fade (share of the height over which it fades out under the vault, 0.45), pool
   * (reach of the floor pool's ring in hole radii, 1.7; 0 = none), poolK (its strength, 1), motes (true or a count).
   * land (false): true makes (x, z) the spot where the beam lands and moves its hole with the key light, for vaults
   * that follow the key light so each shaft keeps its patch (scenes/crypt/stone.js post()).
   */
  beam(o) {
    const h = new Handle(this.beams, { strength: 1, fade: 0.45, pool: 1.7, poolK: 1, motes: true, r: 0.8, ...o });
    this.beams.items.push(h);
    this._beamMotes(h);
    return h;
  }

  /**
   * A warm halo: round an engine light (light: the object engine.addLight returned; it follows its position, colour,
   * on/off and flicker) or at pos [x, y, z] with color. r (metres, 1.2), strength (1). Mist air widens and brightens it.
   */
  halo(o) {
    const h = new Handle(this.halos, { r: 1.2, strength: 1, color: '#ffb35c', ...o });
    this.halos.items.push(h);
    return h;
  }

  /**
   * A mist sheet: the slab between y0 and y1 over the rectangle x0..x1, z0..z1. density (per metre of view path,
   * 0.45), levels (3), color (the veil per level, '#3c6f6e' x veil 0.05), lift (share of the colour below added per
   * level, 0.06), scale (noise, 0.07 per metre), drift (m/s with the wind, 0.5), edge (m, 4), base / boost (the density
   * is density x (base + boost x the Mist air): a chasm sheet base 1, a floor creep that shows only in Mist air base 0).
   */
  mist(o) {
    const h = new Handle(this.mists, { density: 0.3, levels: 3, color: '#3c6f6e', veil: 0.05, lift: 0.06, scale: 0.07, drift: 0.5, edge: 4, base: 1, boost: 1.2, ...o });
    this.mists.items.push(h);
    return h;
  }

  /**
   * Caustic light on whatever lies inside the box x0..x1, y0..y1, z0..z1 (fading out towards its top): columns and
   * walls round water. strength (1), scale (pattern, 1.6 per metre), color ('#6ad18a'), keyOnly (true: only where the
   * key light reaches, as under a shaft).
   */
  caustics(o) {
    const h = new Handle(this.caus, { strength: 1, scale: 1.6, color: '#6ad18a', keyOnly: true, ...o });
    this.caus.items.push(h);
    return h;
  }

  /** A flood surface: murky standing water (clearwater.js with the 'flood' preset; same options as water.add). */
  flood(o) {
    return waterFor(this.ctx).add({ preset: 'flood', ...o });
  }

  // ---- motes ----------------------------------------------------------------------------------------------------

  _beamMotes(h) {
    const o = h.o;
    const rx = o.rx ?? o.r, rz = o.rz ?? o.r;
    const hgt = Math.max(0.5, (o.top ?? 4) - (o.floor ?? 0));
    const n = o.motes === false ? 0 : typeof o.motes === 'number' ? o.motes : Math.round(Math.min(40, 6 + rx * rz * hgt * 2.2));
    if (h.mote && h.mote.n === n) return;
    const r = this._rng;
    const p = new Float32Array(n * 6); // u along the beam (0 top .. 1 floor), angle, radius share, speed, phase, kind
    for (let i = 0; i < n; i++) {
      p[i * 6] = r();
      p[i * 6 + 1] = r() * Math.PI * 2;
      p[i * 6 + 2] = Math.sqrt(r());
      p[i * 6 + 3] = 0.6 + r() * 0.8;
      p[i * 6 + 4] = r() * 100;
      p[i * 6 + 5] = DUST;
    }
    h.mote = { n, p };
  }

  // pick a kind for a mote starting its fall again, from the air and the year above
  _kind(r) {
    const env = this.env;
    if (!env) return DUST;
    const a = env.air;
    const y = env.year;
    const drop = a.drip * 0.85 + a.rumble * 0.5;
    const flake = a.frost * 0.9;
    const leaf = y.autumn * 0.12;
    if (r < drop) return DROP;
    if (r < drop + flake) return FLAKE;
    if (r < drop + flake + leaf) return LEAF;
    return DUST;
  }

  update(dt) {
    this.time += dt;
    const env = this.env;
    const wind = env?.wind;
    const ws = env ? 0.25 + 0.75 * env.windStrength : 0.5;
    if (wind) {
      this.drift.x += wind.x * ws * dt;
      this.drift.y += wind.y * ws * dt;
    }
    // motes: positions inside each beam along the current key light (written here, before the frame draws)
    const sd = env?.sunDir;
    const P = this.motes;
    let n = 0;
    if (sd && sd.y > 0.05) {
      const dx = -sd.x / sd.y, dz = -sd.z / sd.y; // ground offset per metre of fall along the light
      const key = env.crypt?.key ?? 0.5;
      const kc = env.crypt ? env.crypt._s.col : null; // the hour's colour (linear)
      const flash = env.crypt?.flashNow ?? 0;
      // summer above is dry and dusty: the motes catch more light
      const bright = this.look.motes * (0.35 + 0.9 * key) * (1 + 3 * flash) * (1 + 0.35 * env.year.summer);
      const t = this.time;
      const rng = this._rng;
      for (const h of this.beams.items) {
        if (!h.on || !h.mote || !h.mote.n) continue;
        const o = h.o;
        const top = o.top ?? 4, floor = o.floor ?? 0;
        const hgt = Math.max(0.3, top - floor);
        const rx = o.rx ?? o.r, rz = o.rz ?? o.r;
        const cr = Math.cos(o.ry || 0), sr = Math.sin(o.ry || 0);
        // the hole (with land, it follows the key light; see pack())
        const ox = o.land ? o.x - dx * (top - floor) : o.x, oz = o.land ? o.z - dz * (top - floor) : o.z;
        const p = h.mote.p;
        for (let i = 0; i < h.mote.n && n < P.capacity; i++) {
          const j = i * 6;
          let kind = p[j + 5];
          // fall speed (metres per second down the beam) and sway by kind
          const sp = kind === DROP ? 4.2 : kind === FLAKE ? 0.45 : kind === LEAF ? 0.6 : 0.07;
          p[j] += (dt * sp * p[j + 3]) / hgt;
          // when the air changes, motes turn into drops, flakes or leaves (and back) a few at a time
          if (rng() < dt * 0.5) {
            const k2 = this._kind(rng());
            if (k2 !== kind) {
              kind = p[j + 5] = k2;
              if (kind === DROP) p[j + 2] *= 0.35;
            }
          }
          if (p[j] >= 1) {
            p[j] -= 1;
            kind = p[j + 5] = this._kind(rng());
            p[j + 1] = rng() * Math.PI * 2;
            p[j + 2] = kind === DROP ? Math.sqrt(rng()) * 0.35 : Math.sqrt(rng());
          }
          const u = p[j];
          const sway = kind === DUST ? 0.18 : kind === FLAKE ? 0.25 : kind === LEAF ? 0.35 : 0;
          const ph = p[j + 4];
          const ang = p[j + 1] + (kind === DUST ? Math.sin(t * 0.21 + ph) * 0.6 : 0);
          let lx = Math.cos(ang) * p[j + 2] * rx + Math.sin(t * 0.7 + ph) * sway;
          let lz = Math.sin(ang) * p[j + 2] * rz + Math.cos(t * 0.53 + ph * 1.3) * sway * 0.6;
          // keep it inside the hole's ellipse
          const e = (lx / rx) ** 2 + (lz / rz) ** 2;
          if (e > 1) {
            const s = 1 / Math.sqrt(e);
            lx *= s;
            lz *= s;
          }
          const fall = u * hgt;
          const x = ox + lx * cr + lz * sr + dx * fall;
          const z = oz - lx * sr + lz * cr + dz * fall;
          const y = top - fall;
          // dust shows near the middle of its fall (it fades in under the vault and out at the floor)
          let a = kind === DUST ? Math.min(1, u * 4, (1 - u) * 6) : Math.min(1, (1 - u) * 12);
          if (kind === DUST && Math.sin(t * (0.9 + (ph % 1.3)) + ph) < -0.2) a *= 0.45; // some catch the light, some don't
          if (a <= 0.05) continue;
          let r, g, b, size = 1, shape = 0;
          if (kind === DROP) {
            r = 0.16; g = 0.2; b = 0.24;
            shape = 1;
            size = 3;
          } else if (kind === FLAKE) {
            r = 0.42; g = 0.45; b = 0.5;
            size = ph % 1 < 0.3 ? 2 : 1;
          } else if (kind === LEAF) {
            const w = ph % 1;
            r = 0.16 + 0.1 * w; g = 0.075 + 0.04 * w; b = 0.025;
            size = 2;
          } else if (kc) {
            r = kc.x * 0.55 + 0.03; g = kc.y * 0.55 + 0.035; b = kc.z * 0.55 + 0.04;
          } else {
            r = 0.2; g = 0.24; b = 0.28;
          }
          const k = a * bright * (kind === LEAF ? 0.8 : 1);
          P.write(n++, x, y, z, size, shape, r * k, g * k, b * k, 0);
        }
      }
    }
    P.setCount(n);
  }

  // ---- packing into the crypt composite (every frame, just before it draws) ---------------------------------------

  pack() {
    const U = CRYPT_U;
    const rig = this.rig;
    const env = this.env;
    const air = env ? env.air : null;
    const mistW = air ? air.mist : 0;
    const L = this.look;
    U.uBeamGain.value.set(L.beam, L.poolLift, L.poolAdd, L.poolCore);
    // beams
    let n = 0;
    for (const h of this.beams.items) {
      if (!h.on || n >= LIM.beams) continue;
      const o = h.o;
      const top = o.top ?? 4, floor = o.floor ?? 0;
      const rx = o.rx ?? o.r, rz = o.rz ?? o.r;
      const sd = env?.sunDir;
      const off = sd && sd.y > 0.05 ? (top - floor) / sd.y : 0;
      // land: (x, z) is where the beam lands and its hole follows the key light, as stone.js moves its shadow-only
      // vaults so each shaft stays on its patch (engine check, Nov 8)
      const hx = o.land && sd ? o.x + sd.x * off : o.x, hz = o.land && sd ? o.z + sd.z * off : o.z;
      const cx = hx - (sd ? sd.x * off * 0.5 : 0), cz = hz - (sd ? sd.z * off * 0.5 : 0);
      if (viewTest(rig, cx, (top + floor) / 2, cz, Math.max(rx, rz) * (o.pool || 1) + (top - floor) * 0.6) < 0) continue;
      U.uBeamA.value[n].set(hx, top, hz, floor);
      U.uBeamB.value[n].set(Math.cos(o.ry || 0), Math.sin(o.ry || 0), rx, rz);
      // (box: the pool and the cool cast take the hole's rectangle, flagged to the composite by a negative reach)
      U.uBeamC.value[n].set(o.strength, o.fade, (o.pool || 0) * (o.box ? -1 : 1), o.pool ? o.poolK : 0);
      n++;
    }
    U.uBeamN.value = n;
    // halos: round lights (found among this frame's picked lights, for their flickered intensity) or fixed
    n = 0;
    let np = 0;
    const pk = this._picked;
    const LP = this._lightUniforms();
    for (const h of this.halos.items) {
      if (!h.on) continue;
      const o = h.o;
      let x, y, z, c, k = 1;
      if (o.light) {
        const l = o.light;
        if (!l.on) continue;
        // its flickered intensity this frame, from the picked lights (not picked = out of reach of the view)
        const slot = LP ? findLight(LP, l.pos) : -2;
        if (slot === -1) continue;
        if (slot >= 0) {
          const now = LP.col[slot].w;
          if (now < 0.01) continue;
          k = now / Math.max(1e-3, l.intensity);
        }
        x = l.pos.x;
        y = l.pos.y;
        z = l.pos.z;
        c = o.color && o.color !== '#ffb35c' ? lin(o.color) : l.color;
      } else {
        const p = o.pos || [o.x, o.y, o.z];
        x = p[0] ?? p.x;
        y = p[1] ?? p.y;
        z = p[2] ?? p.z;
        c = lin(o.color);
      }
      const r = o.r * (1 + 0.35 * mistW);
      const d = viewTest(rig, x, y, z, r);
      if (d < 0) continue;
      if (np >= pk.length) pk.push({});
      const q = pk[np++];
      q.x = x; q.y = y; q.z = z; q.r = r; q.c = c; q.k = o.strength * k * (1 + 0.8 * mistW); q.d = d;
    }
    // more than fit: the nearest to the middle of the view win (an insertion sort in place: nothing allocated per frame)
    if (np > LIM.halos) {
      for (let i = 1; i < np; i++) {
        const q = pk[i];
        let j = i - 1;
        while (j >= 0 && pk[j].d > q.d) {
          pk[j + 1] = pk[j];
          j--;
        }
        pk[j + 1] = q;
      }
    }
    for (let i = 0; i < np && n < LIM.halos; i++) {
      const p = pk[i];
      U.uHaloP.value[n].set(p.x, p.y, p.z, p.r);
      const g = L.halo;
      U.uHaloC.value[n].set(p.c[0] * g, p.c[1] * g, p.c[2] * g, p.k);
      n++;
    }
    U.uHaloN.value = n;
    // mist sheets
    n = 0;
    for (const h of this.mists.items) {
      if (!h.on || n >= LIM.mist) continue;
      const o = h.o;
      const dens = o.density * ((o.base ?? 1) + (o.boost ?? 1) * mistW);
      if (dens <= 0.002) continue;
      const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, cy = (o.y0 + o.y1) / 2;
      const rad = Math.hypot(o.x1 - o.x0, o.z1 - o.z0) / 2 + (o.y1 - o.y0);
      if (viewTest(rig, cx, cy, cz, rad) < 0) continue;
      const c = lin(o.color);
      U.uMistA.value[n].set(o.x0, o.z0, o.x1, o.z1);
      U.uMistB.value[n].set(o.y0, o.y1, dens, o.levels);
      U.uMistC.value[n].set(c[0] * o.veil, c[1] * o.veil, c[2] * o.veil, o.lift);
      U.uMistD.value[n].set(o.scale, -this.drift.x * o.drift * o.scale, -this.drift.y * o.drift * o.scale, o.edge);
      n++;
    }
    U.uMistN.value = n;
    // caustic boxes
    n = 0;
    const keyL = env?.crypt ? env.crypt.key : 0.6;
    for (const h of this.caus.items) {
      if (!h.on || n >= LIM.caustics) continue;
      const o = h.o;
      const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2, cz = (o.z0 + o.z1) / 2;
      if (viewTest(rig, cx, cy, cz, Math.hypot(o.x1 - o.x0, o.y1 - o.y0, o.z1 - o.z0) / 2) < 0) continue;
      const c = lin(o.color);
      const k = o.keyOnly ? 0.012 + 0.07 * keyL : 0.025;
      U.uCausA.value[n].set(o.x0, o.y0, o.z0, o.x1);
      U.uCausB.value[n].set(o.y1, o.z1, o.strength, o.scale);
      U.uCausC.value[n].set(c[0] * k, c[1] * k, c[2] * k, o.keyOnly ? 1 : 0);
      n++;
    }
    U.uCausN.value = n;
  }

  _lightUniforms() {
    const u = this.engine?.mComposite?.uniforms;
    if (!u?.uLightPos) return null;
    const o = this._lu || (this._lu = { pos: null, col: null, n: 0 }); // reused: nothing allocated per frame
    o.pos = u.uLightPos.value;
    o.col = u.uLightCol.value;
    o.n = u.uLightCount.value;
    return o;
  }

  /** drop every volume (the scene is being rebuilt) */
  clear() {
    for (const l of [this.beams, this.halos, this.mists, this.caus]) l.items.length = 0;
    this.motes.clear();
  }
}

function findLight(LP, p) {
  for (let i = 0; i < LP.n; i++) {
    const q = LP.pos[i];
    if (q.x === p.x && q.y === p.y && q.z === p.z) return i;
  }
  return -1;
}

// a small seeded random stream (the motes stay the same from run to run)
function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
