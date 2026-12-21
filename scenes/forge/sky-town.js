import { clamp } from '../../engine/noise.js';

// (look round 4, R4-L5) The lit town's warm fill. Lighting a forge used to switch on points (windows, a brazier,
// small pools) and nothing spread, so "cold town to all forges lit" read as dots. This bakes a warm fill into the map
// the ground already samples (engine/material.js uFgWarm: the vents' and hot pools' bounce): every lit forge, lamp,
// brazier and window stamps a soft round source into it, and the material turns the cool night tint under it warm
// (as under a lamp) and adds a little amber on top, on the streets and up the walls (not the roofs, which keep the
// moon). No light and no draw call is added; the map is re-baked only while something is lighting or going out.
//
// A town texel is marked with alpha 0 (the vents' and pools' texels keep alpha 255): red is its strength, green the
// ground's height as before, blue the amber's gain (TOWN.coreBase on a street, more in a fire's core). Its strength follows the lamps (U.uLamps) through uFgWarmK.z, so
// by day there is no fill at all.

export const TOWN = {
  // reach (m) and strength of each kind of source
  // (look round 4, finisher) Shorter and stronger: the fill used to reach 18 to 52 m in three dim steps, which read as
  // a brown wash over the cliff, the roofs and the outskirts. Now each source warms a few metres of street and wall in
  // five dithered bands of clear amber, and everything past that keeps the moon.
  forge: [14, 1.1], // at the forge's mouth
  great: [16, 1.2],
  bowl: [30, 0.36], // the upper town's streets, once all five are lit and the Great Forge is open (was 52 m, 0.7)
  lamp: [7.5, 0.85],
  weak: 0.18, // a guttering (kept) lamp's share of a lit one
  brazier: [10.5, 1.0],
  window: [6.5, 0.55],
  candle: 0.15, // a lone candle in a cold town: this share of a lit window
  out: 1.5, // a window's source sits this far out from its wall (m)
  amber: 1, // the amber's share per texel (the map's blue), 0..1
  gain: 1.9, // the fill's strength at full lamps (uFgWarmK.z)
  rise: 6.5, // how far up the walls it reaches (m, uFgWarmK.w)
  roof: 1.3, // how far up an up-facing face (a roof, a ledge) it reaches (m, uFgTownK.x)
  steps: 5, // dithered bands from the source out (uFgTownK.y)
  floor: 0.46, // the outermost band's share of the amber (uFgTownC.w)
  swap: 1.6, // how fast the cool night tint under the fill turns warm (uFgTownK.z)
  add: 1.5, // the amber's gain (uFgTownK.w)
  dusk: 0.3, // at dusk (lamps on, the land still bright) the amber is this much stronger, so the flip shows at 19 h
  under: 0.07, // a field level under this is no fill at all: a lone candle or a guttering lamp stays a point
  // (finisher) a source lights the ground near its own level only: full up to up[0] m above it, none past up[1] (and
  // down[0] to down[1] below), so a forge at a cliff's foot no longer paints the cliff and the terrace above it
  up: [1.5, 5],
  down: [3, 9],
  tone: 1.6, // tone steps the fill lifts the ground under it, as a lamp's pool does (uFgTownTone)
  color: [1.0, 0.5, 0.12], // the amber, linear (uFgTownC.rgb)
  // (clip plan v3, the light fix) A forge used to come on as a flat wash in about nine stair steps (one re-bake every
  // 0.1 s over 0.9 s) and then sat dead still. Now the fill is re-baked every frame while it moves (only the part of the
  // map the moving sources reach), it travels out from its source behind a soft front, a fire (a forge, the Great
  // Forge, a brazier) has a brighter core that flares as it catches and settles, and the core flickers
  // (engine/material.js uFgTownF). At rest, away from a fire's core, the fill is what it was.
  ease: 1.6, // a source comes up over about this many seconds, and goes out in half that
  every: 0.03, // at most one re-bake in this many seconds (every frame at 30 fps)
  front: 0.5, // the travelling edge's width, as a share of the source's reach
  core: { forge: 6.5, great: 7.5, brazier: 4 }, // a fire's brighter core reaches this far (m)
  coreBase: 0.5, // the map's blue at a town texel with no core; the core takes the rest of the channel
  coreRest: 0.6, // a settled fire's core, as a share of its flare's peak
  coreGain: 0.62, // the amber at a flaring core's heart is this much stronger (uFgTownF.y)
  coreTone: 0.5, // and its tone lift (uFgTownF.w)
  flare: [0.3, 2.4], // a fire catching: its core peaks after [0] s and has settled by [1] s
  flick: 0.22, // the core's flicker, as a share of its gain (uFgTownF.z)
  cell: 1, // the fill's own grid (m), drawn into the map's 0.5 m texels
};

export class TownWarm {
  /**
   * map: { px (Uint8Array rgba, the baked vents and pools), nx, nz, x0, z0, cell, tex }; heightAt(x, z) the ground
   */
  constructor(map, heightAt) {
    this.map = map;
    this.heightAt = heightAt;
    this.base = map.px.slice();
    this.src = [];
    this.t = 0;
    this.last = -1;
    this.dirty = true;
    this.bakes = 0;
    const f = TOWN.cell / map.cell;
    this.f = f;
    this.fx = Math.ceil(map.nx / f) + 1;
    this.fz = Math.ceil(map.nz / f) + 1;
    this.field = new Float32Array(this.fx * this.fz);
    this.coreF = new Float32Array(this.fx * this.fz); // the fires' cores (the map's blue)
    this.hy = null; // the ground's height per field cell (found once, where a source can reach)
  }

  /**
   * a source: at (x, z), reach R, strength k, level() 0..1 read every frame; ease false = follows at once.
   * Set the returned source's core (m) to make it a fire: a brighter heart that flares as it catches.
   */
  add(x, z, R, k, level, ease = true) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const s = { x, z, R, k, level, lv: 0, baked: 0, ease, y: NaN, free: false, core: 0, goal: 0, top: 0, ft: Infinity, fl: 0, bakedF: 0 };
    this.src.push(s);
    return s;
  }

  /** the ground under every cell a source can reach (once, after the last add) */
  ready() {
    const { map, fx, fz } = this;
    const hy = (this.hy = new Float32Array(fx * fz).fill(NaN));
    for (const s of this.src) this.span(s, (i, j) => {
      const o = j * fx + i;
      if (Number.isNaN(hy[o])) hy[o] = this.heightAt(map.x0 + i * TOWN.cell, map.z0 + j * TOWN.cell);
    });
    for (const s of this.src) s.y = this.heightAt(s.x, s.z);
    // the first bake at the sources' present levels (a still's set-up state, a loaded game): no flare, no front
    for (const s of this.src) s.lv = s.goal = s.top = clamp(s.level());
    this.bake();
  }

  span(s, fn) {
    const { map, fx, fz } = this;
    const c = TOWN.cell;
    const i0 = Math.max(0, Math.floor((s.x - s.R - map.x0) / c)), i1 = Math.min(fx - 1, Math.ceil((s.x + s.R - map.x0) / c));
    const j0 = Math.max(0, Math.floor((s.z - s.R - map.z0) / c)), j1 = Math.min(fz - 1, Math.ceil((s.z + s.R - map.z0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(i, j);
  }

  /**
   * every frame: ease the sources, re-bake what the moving ones reach (at most every TOWN.every s).
   * instant: no easing, no flare
   */
  update(dt, instant = false) {
    this.t += dt;
    const rate = dt / TOWN.ease;
    const [fRise, fLen] = TOWN.flare;
    let any = false;
    let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    const c = TOWN.cell, map = this.map;
    for (const s of this.src) {
      const goal = clamp(s.level());
      // a fire catching (not one that is only brightening): its core flares
      if (s.core && !instant && s.ease && goal - s.goal > 0.5 && s.lv < 0.5) s.ft = 0;
      s.goal = goal;
      if (s.lv !== goal) {
        if (instant || !s.ease) s.lv = goal;
        else s.lv = goal > s.lv ? Math.min(goal, s.lv + rate) : Math.max(goal, s.lv - rate * 2);
      }
      // the level it is heading for (kept while it goes out), so the front runs 0..1 whatever the level
      if (goal > 0) s.top = Math.max(goal, s.lv);
      else if (s.lv <= 0) s.top = 0;
      if (s.top < s.lv) s.top = s.lv;
      let fl = 0;
      if (s.ft < fLen) {
        if (instant) s.ft = Infinity;
        else {
          s.ft += dt;
          const u = s.ft / fRise;
          if (s.ft < fLen) fl = u * Math.exp(1 - u) * (1 - smooth((s.ft - 0.75 * fLen) / (0.25 * fLen)));
        }
      }
      s.fl = s.lv > 0 ? fl : 0;
      const d = Math.max(Math.abs(s.lv - s.baked), Math.abs(s.fl - s.bakedF));
      const rest = s.lv === goal && !(s.ft < fLen);
      s.dirty = d > 0.003 || (rest && d > 0);
      if (s.dirty) {
        any = true;
        i0 = Math.min(i0, Math.floor((s.x - s.R - map.x0) / c)); i1 = Math.max(i1, Math.ceil((s.x + s.R - map.x0) / c));
        j0 = Math.min(j0, Math.floor((s.z - s.R - map.z0) / c)); j1 = Math.max(j1, Math.ceil((s.z + s.R - map.z0) / c));
      }
    }
    if (any && (instant || this.t - this.last >= TOWN.every)) this.bake([i0, i1, j0, j1]);
  }

  /** rect: [i0, i1, j0, j1] in field cells, the part to re-bake (the moving sources' reach); none = all of it */
  bake(rect) {
    const { map, fx, fz, field, coreF, hy, base, f } = this;
    if (!hy) return;
    const c = TOWN.cell, w = TOWN.front, cRest = TOWN.coreRest;
    const ri0 = rect ? Math.max(0, rect[0]) : 0, ri1 = rect ? Math.min(fx - 1, rect[1]) : fx - 1;
    const rj0 = rect ? Math.max(0, rect[2]) : 0, rj1 = rect ? Math.min(fz - 1, rect[3]) : fz - 1;
    if (ri1 < ri0 || rj1 < rj0) return;
    for (let j = rj0; j <= rj1; j++) {
      field.fill(0, j * fx + ri0, j * fx + ri1 + 1);
      coreF.fill(0, j * fx + ri0, j * fx + ri1 + 1);
    }
    for (const s of this.src) {
      // (a source that has not moved enough to count keeps its own baked level: outside the rect it is still drawn
      // at that level, and the difference is under one step of the map)
      if (!rect || s.dirty) {
        s.baked = s.lv;
        s.bakedF = s.fl;
        s.dirty = false;
      }
      if (s.lv < 0.01 || !(s.top > 0)) continue;
      const R = s.R;
      const i0 = Math.max(ri0, Math.floor((s.x - R - map.x0) / c)), i1 = Math.min(ri1, Math.ceil((s.x + R - map.x0) / c));
      const j0 = Math.max(rj0, Math.floor((s.z - R - map.z0) / c)), j1 = Math.min(rj1, Math.ceil((s.z + R - map.z0) / c));
      if (i1 < i0 || j1 < j0) continue;
      const k = s.k * s.top;
      const reach = (s.lv / s.top) * (1 + w); // the front: 0 at the source as it catches, past its reach once it is up
      const ck = s.core ? s.top * (cRest + (1 - cRest) * s.fl) : 0;
      const lim = !s.free && Number.isFinite(s.y);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(map.x0 + i * c - s.x, map.z0 + j * c - s.z);
        if (d >= R) continue;
        let e = (reach - d / R) / w;
        if (e <= 0) continue;
        e = e >= 1 ? 1 : e * e * (3 - 2 * e);
        const q = 1 - d / R;
        let hk = 1;
        if (lim) {
          const dh = hy[j * fx + i] - s.y;
          if (dh === dh) {
            const [a, b] = dh > 0 ? TOWN.up : TOWN.down;
            const u = clamp((Math.abs(dh) - a) / (b - a));
            hk = 1 - u * u * (3 - 2 * u);
          }
        }
        const o = j * fx + i;
        field[o] += k * e * hk * q * q * (3 - 2 * q);
        if (ck > 0 && d < s.core) {
          const cq = 1 - d / s.core;
          const cv = ck * e * hk * cq * cq * (3 - 2 * cq);
          if (cv > coreF[o]) coreF[o] = cv;
        }
      }
    }
    // into the map: the fill where it is stronger than the vents' and pools' own bounce there
    const px = map.px;
    const amber = clamp(TOWN.amber) * 255, cb = clamp(TOWN.coreBase);
    const tj0 = rect ? Math.max(0, Math.floor((rj0 - 1) * f)) : 0, tj1 = rect ? Math.min(map.nz - 1, Math.ceil((rj1 + 1) * f)) : map.nz - 1;
    const ti0 = rect ? Math.max(0, Math.floor((ri0 - 1) * f)) : 0, ti1 = rect ? Math.min(map.nx - 1, Math.ceil((ri1 + 1) * f)) : map.nx - 1;
    for (let j = tj0; j <= tj1; j++) {
      const v = j / f, j0 = Math.min(fz - 2, Math.floor(v)), tv = v - j0;
      for (let i = ti0; i <= ti1; i++) {
        const u = i / f, i0 = Math.min(fx - 2, Math.floor(u)), tu = u - i0;
        const a = j0 * fx + i0;
        const o = (j * map.nx + i) * 4;
        const val = (field[a] * (1 - tu) + field[a + 1] * tu) * (1 - tv) + (field[a + fx] * (1 - tu) + field[a + fx + 1] * tu) * tv;
        // (sources add up, easing into the top so a street between a forge and its windows is not one flat step)
        const r = Math.round((1 - Math.exp(-1.4 * Math.max(0, val - TOWN.under))) * 255);
        if (r > 3 && r >= base[o]) {
          // the nearest cell's ground (never a blend across a terrace's edge and a hole)
          let h = hy[(tv < 0.5 ? j0 : j0 + 1) * fx + (tu < 0.5 ? i0 : i0 + 1)];
          if (Number.isNaN(h)) h = hy[a];
          if (Number.isNaN(h)) h = 0;
          const cv = (coreF[a] * (1 - tu) + coreF[a + 1] * tu) * (1 - tv) + (coreF[a + fx] * (1 - tu) + coreF[a + fx + 1] * tu) * tv;
          px[o] = r;
          px[o + 1] = Math.round(clamp((h + 20) / 80) * 255);
          px[o + 2] = Math.round(amber * (cb + (1 - cb) * clamp(cv)));
          px[o + 3] = 0;
        } else {
          px[o] = base[o];
          px[o + 1] = base[o + 1];
          px[o + 2] = base[o + 2];
          px[o + 3] = base[o + 3];
        }
      }
    }
    map.tex.needsUpdate = true;
    this.last = this.t;
    this.bakes++;
  }
}

const smooth = (x) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
