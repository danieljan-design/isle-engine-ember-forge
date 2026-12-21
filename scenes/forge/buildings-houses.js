import * as THREE from 'three';
import { vary, cyl, boxC } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import * as L from './layout.js';
import {
  DEG, wallAt, gableRoof, gableEnd, quoins, townWindow, townDoor, stack, pipe, balcony, outsideStair, soot, windowBox, plant, roofSoot,
} from './buildings-kit.js';
import { shopSign } from './buildings-signs.js';

// The forge town's houses (DESIGN section 5): narrow tall town houses of black basalt with rust-red brick quoins,
// arches and string courses, upper storeys of dark timber framing with brick nogging that jetty out over the street,
// steep roofs of red-orange clay tiles or riveted iron sheet (gable to the street, or eaves to the street with a
// dormer), stone stacks and iron stovepipes, small warm windows, iron balconies, outside stairs, window boxes; the
// shops with their picture signs; the two stilt houses over the gate river's north bank.
//
// One builder, driven by a spec per lot (HOUSES below). Local frame: origin at the lot's centre on its pad, +z the
// front (the street), x along the front. FOOT is the floor (the plinth's top).

const FOOT = 0.3;

/**
 * The specs. floors: storey heights (the first counts from the floor); walls: 'basalt' | 'frame' per storey; jetty:
 * how far each storey's front steps out over the one under it; roof: kind 'tiles' | 'iron', dir 'front' (the gable
 * to the street) | 'side' (eaves to the street, a dormer); front: per storey, the openings across the front (door,
 * win, shop, bal = a balcony door); right / left / back: per storey, how many windows (or a list of u); stack / pipes:
 * chimneys; stair: an outside stair up a side wall to the first floor's side door; balcony; sign: the shop's picture.
 */
export const HOUSES = {
  // Cinder Square's north side (facing south): the Lantern Row stair runs up the alley east of house1
  house1: {
    floors: [2.75, 2.35, 2.2], walls: ['basalt', 'basalt', 'frame'], jetty: [0, 0, 0.28],
    roof: { kind: 'tiles', dir: 'front', pitch: 56, hoist: true },
    front: [[{ door: -0.95, fanlight: true }, { win: 0.95, box: true }], [{ win: -0.95, box: true }, { win: 0.95, box: true }], [{ win: -0.9 }, { win: 0.9 }]],
    right: [2, 2, 2], left: [1, 1, 1], back: [1, 1, 1],
    stack: [{ face: 'back', u: -0.55, pots: 2 }], pipes: [{ face: 'right', u: -1.9, y: 3.6, hat: 'cone' }],
    light: 'cream',
  },
  house2: {
    floors: [2.8, 2.35, 2.0], walls: ['basalt', 'frame', 'frame'], jetty: [0, 0.25, 0.0],
    roof: { kind: 'iron', dir: 'side', pitch: 52, dormer: true },
    front: [[{ shop: 0.45, w: 1.7 }, { door: -1.3, w: 0.86 }], [{ win: -0.95, box: true }, { win: 0.95, shutters: true }], []],
    right: [0, 1, 1], left: [1, 2, 1], back: [1, 1, 0],
    stack: [{ face: 'back', u: 0.7, pots: 1 }], pipes: [{ roof: [1.2, -1.2], hat: 'cowl' }],
    sign: 'horseshoe', signU: -1.85, light: 'amber',
  },
  // the west side (facing east), the lane west to the lake between them
  house3: {
    floors: [2.8, 2.3, 2.25], walls: ['basalt', 'basalt', 'frame'], jetty: [0, 0.2, 0.22],
    roof: { kind: 'tiles', dir: 'front', pitch: 55 },
    front: [[{ shop: -0.5, w: 1.6 }, { door: 1.35, w: 0.86 }], [{ win: -1.0 }, { win: 1.0, box: true }], [{ bal: 0 }]],
    balcony: { storey: 2, u0: -1.2, u1: 1.2 },
    right: [1, 1, 1], left: [0, 1, 1], back: [1, 1, 1],
    stair: { face: 'left', kind: 'iron', u0: 2.2, u1: -1.6 },
    stack: [{ face: 'right', u: -1.4, pots: 2 }], pipes: [{ face: 'back', u: 1.0, y: 2.4, hat: 'cone' }],
    sign: 'pot', signU: -1.95, light: 'fire',
  },
  house4: {
    floors: [2.75, 2.35], walls: ['basalt', 'frame'], jetty: [0, 0.24],
    roof: { kind: 'tiles', dir: 'side', pitch: 50, dormer: true },
    front: [[{ door: -0.75, flap: true }, { win: 1.0, box: true, shutters: true }], [{ win: -1.0, box: true }, { win: 1.0, box: true }]],
    right: [1, 1], left: [1, 2], back: [1, 1],
    stack: [{ face: 'left', u: 0.9, pots: 2 }], pipes: [{ face: 'back', u: -0.9, y: 3.1, hat: 'cowl' }],
    light: 'cream',
  },
  // the east side (facing west)
  // (two storeys under a hipped iron roof of 48 degrees: from the default view it leaves the Bellows Works' open bay
  // in sight across the square, which three storeys and a steep gable hid)
  house5: {
    floors: [2.85, 2.4], walls: ['basalt', 'basalt'], jetty: [0, 0],
    roof: { kind: 'iron', dir: 'front', pitch: 48, hip: true },
    front: [[{ shop: 0.5, w: 1.6 }, { door: -1.3, w: 0.86, fanlight: true }], [{ bal: -0.95 }, { win: 0.95, box: true }]],
    balcony: { storey: 1, u0: -1.65, u1: -0.25 },
    right: [1, 2], left: [1, 1], back: [1, 1],
    stack: [{ face: 'right', u: 0.8, pots: 2 }], pipes: [{ roof: [1.0, 1.3], hat: 'cowl' }],
    sign: 'key', signU: 1.9, light: 'cream',
  },
  house6: {
    floors: [2.7, 2.3], walls: ['basalt', 'frame'], jetty: [0, 0.22],
    roof: { kind: 'tiles', dir: 'front', pitch: 54, attic: true },
    front: [[{ door: 0.8 }, { win: -0.9, box: true }], [{ win: -0.85 }, { win: 0.85, box: true }]],
    right: [1, 1], left: [1, 1], back: [1, 1],
    stair: { face: 'right', kind: 'stone', u0: 1.9, u1: -1.6 },
    pipes: [{ roof: [-0.7, -0.8], hat: 'cone' }, { face: 'left', u: 1.2, y: 2.2, hat: 'cowl' }],
    stack: [{ face: 'back', u: 0.4, pots: 1 }],
    light: 'fire',
  },
  // the river's north bank (facing south over the lava, on stilts at the front)
  stilt1: {
    stilts: true, floors: [2.45, 2.2], walls: ['frame', 'frame'], jetty: [0, 0.2],
    roof: { kind: 'iron', dir: 'side', pitch: 48, dormer: false },
    front: [[{ door: 0.85, kind: 'frame' }, { win: -0.95, box: true }], [{ win: -0.95 }, { win: 0.95, box: true }]],
    right: [1, 1], left: [1, 1], back: [1, 1],
    veranda: 1.0,
    stack: [{ face: 'back', u: -0.5, pots: 1 }], pipes: [{ roof: [1.1, 0.6], hat: 'cone' }],
    light: 'amber',
  },
  stilt2: {
    stilts: true, floors: [2.45, 2.25], walls: ['basalt', 'frame'], jetty: [0, 0.22],
    roof: { kind: 'tiles', dir: 'front', pitch: 53 },
    front: [[{ door: -0.85 }, { win: 0.95, box: true }], [{ bal: 0 }]],
    balcony: { storey: 1, u0: -1.1, u1: 1.1 },
    right: [1, 1], left: [1, 1], back: [1, 1],
    veranda: 0.9,
    stack: [{ face: 'right', u: 0.4, pots: 2 }],
    light: 'cream',
  },
  // the slope between the square and the Lantern Row (small terraces, facing south)
  house7: {
    floors: [2.75, 2.3, 2.2], walls: ['basalt', 'frame', 'frame'], jetty: [0, 0.24, 0.2],
    roof: { kind: 'tiles', dir: 'front', pitch: 57, hoist: true },
    front: [[{ door: 0.95 }, { win: -0.95, box: true }], [{ bal: -0.9 }, { win: 0.9, box: true }], [{ win: 0 }]],
    balcony: { storey: 1, u0: -1.6, u1: -0.2 },
    right: [1, 1, 1], left: [1, 1, 1], back: [1, 1, 0],
    stack: [{ face: 'left', u: -0.6, pots: 1 }], pipes: [{ face: 'right', u: -1.6, y: 2.2, hat: 'cone' }],
    light: 'amber',
  },
  house8: {
    floors: [2.8, 2.3], walls: ['basalt', 'basalt'], jetty: [0, 0],
    roof: { kind: 'iron', dir: 'front', pitch: 55, attic: true },
    front: [[{ shop: 0.45, w: 1.6 }, { door: -1.25, w: 0.86 }], [{ win: -0.9, box: true }, { win: 0.9, shutters: true }]],
    right: [1, 2], left: [1, 1], back: [1, 1],
    stack: [{ face: 'back', u: -0.9, pots: 2 }], pipes: [{ roof: [0.9, -0.6], hat: 'cowl' }],
    sign: 'lantern', signU: -1.85, light: 'cream',
  },
  // the Lantern Row's guild houses (facing south-south-east over the street)
  house9: {
    floors: [2.85, 2.35, 2.25], walls: ['basalt', 'frame', 'frame'], jetty: [0, 0.25, 0.22],
    roof: { kind: 'tiles', dir: 'front', pitch: 56, hoist: true },
    front: [[{ shop: -0.45, w: 1.7 }, { door: 1.35, w: 0.86 }], [{ win: -1.0, box: true }, { win: 1.0, box: true }], [{ win: -0.9 }, { win: 0.9 }]],
    right: [1, 2, 1], left: [1, 1, 1], back: [1, 1, 1],
    stack: [{ face: 'right', u: 1.2, pots: 2 }], pipes: [{ roof: [-0.8, -1.3], hat: 'cone' }],
    sign: 'anvil', signU: 2.05, light: 'fire',
  },
  house10: {
    floors: [2.8, 2.35, 2.2], walls: ['basalt', 'basalt', 'frame'], jetty: [0, 0, 0.25],
    roof: { kind: 'iron', dir: 'side', pitch: 52, dormer: true },
    front: [[{ door: -0.9, fanlight: true }, { win: 1.0, box: true }], [{ win: -1.0 }, { win: 1.0, box: true }], [{ win: -1.0 }, { win: 1.0 }]],
    right: [1, 1, 1], left: [1, 1, 1], back: [1, 1, 1],
    stair: { face: 'left', kind: 'iron', u0: 2.2, u1: -1.5 },
    stack: [{ face: 'back', u: 0.9, pots: 2 }], pipes: [{ face: 'right', u: -1.3, y: 3.5, hat: 'cowl' }, { roof: [-1.2, -1.4], hat: 'cone' }],
    light: 'cream',
  },
  house11: {
    floors: [2.8, 2.3, 2.2], walls: ['basalt', 'basalt', 'frame'], jetty: [0, 0.18, 0.22],
    roof: { kind: 'tiles', dir: 'front', pitch: 55, attic: true },
    front: [[{ shop: 0.5, w: 1.5 }, { door: -1.25, w: 0.86 }], [{ win: -0.9, box: true }, { win: 0.9, box: true }], [{ bal: 0 }]],
    balcony: { storey: 2, u0: -1.1, u1: 1.1 },
    right: [1, 1, 1], left: [1, 1, 1], back: [1, 1, 0],
    stack: [{ face: 'back', u: -0.5, pots: 1 }], pipes: [{ face: 'left', u: -1.2, y: 3.3, hat: 'cone' }],
    sign: 'bell', signU: 1.85, light: 'amber',
  },
  house12: {
    floors: [2.8, 2.3, 2.1], walls: ['basalt', 'frame', 'frame'], jetty: [0, 0.22, 0.0],
    roof: { kind: 'tiles', dir: 'side', pitch: 52, dormer: true },
    front: [[{ shop: -0.45, w: 1.6 }, { door: 1.3, w: 0.86 }], [{ bal: -0.9 }, { win: 0.9, box: true }], []],
    balcony: { storey: 1, u0: -1.65, u1: -0.15 },
    right: [1, 1, 1], left: [1, 1, 0], back: [1, 1, 0],
    stack: [{ face: 'right', u: 0.3, pots: 2 }], pipes: [{ roof: [-1.2, -1.0], hat: 'cowl' }],
    sign: 'boot', signU: -1.85, light: 'cream',
  },
};

/** the lot's frame origin height: its pad, or (the stilt houses) the bank under its back half */
export function lotY(l) {
  if (l.kind !== 'stilt') return l.y ?? L.height(l.x, l.z);
  let y = -Infinity;
  for (const lx of [-l.w / 2, 0, l.w / 2]) {
    const [x, z] = L.toWorld(l, lx, -l.d / 2 + 0.3);
    y = Math.max(y, L.height(x, z));
  }
  return y + 0.05;
}

const even = (n, Ln, m = 0.55) => {
  if (Array.isArray(n)) return n;
  const out = [];
  const a = -Ln / 2 + m, b = Ln / 2 - m;
  for (let k = 0; k < n; k++) out.push(n === 1 ? 0 : a + ((b - a) * k) / (n - 1));
  return out;
};

/**
 * A timber frame on a wall (wall frame, the nogging behind it): sill and head beams, corner posts, posts between the
 * openings, a mid rail and braces in the solid panels. openings: [[u0, u1], ...] already framed by their windows.
 */
function frameWall(p, M, { Ln, y0, y1, open = [], rng, braces = true }) {
  const P = 0.075; // proud of the nogging
  p.cube(M.timber, -Ln / 2 - 0.02, y0, 0, Ln / 2 + 0.02, y0 + 0.17, P, -0.02);
  p.cube(M.timber, -Ln / 2 - 0.02, y1 - 0.17, 0, Ln / 2 + 0.02, y1, P, 0.02);
  for (const s of [-1, 1]) p.cube(M.timber, s * Ln / 2 - (s > 0 ? 0.16 : 0), y0, 0, s * Ln / 2 + (s < 0 ? 0.16 : 0), y1, P + 0.005, 0.0);
  // the solid panels between the openings
  const ops = open.map(([a, b]) => [Math.min(a, b) - 0.12, Math.max(a, b) + 0.12]).sort((a, b) => a[0] - b[0]);
  const segs = [];
  let u = -Ln / 2 + 0.16;
  for (const [a, b] of ops) {
    if (a > u + 0.1) segs.push([u, a]);
    u = Math.max(u, b);
  }
  if (Ln / 2 - 0.16 > u + 0.1) segs.push([u, Ln / 2 - 0.16]);
  const ym = y0 + (y1 - y0) * 0.46;
  for (const [a, b] of segs) {
    const wseg = b - a;
    // a post at each opening's edge (where the panel meets a window), one in the middle of a long panel
    if (a > -Ln / 2 + 0.2) p.cube(M.timber, a - 0.07, y0, 0, a + 0.07, y1, P, -0.03);
    if (b < Ln / 2 - 0.2) p.cube(M.timber, b - 0.07, y0, 0, b + 0.07, y1, P, -0.03);
    const mids = wseg > 1.5 ? [(a + b) / 2] : [];
    for (const m of mids) p.cube(M.timber, m - 0.07, y0, 0, m + 0.07, y1, P, 0.02);
    // the mid rail
    p.cube(M.timber, a, ym - 0.07, 0, b, ym + 0.07, P - 0.01, 0.03);
    // braces: in the panels at the corners, from the corner post's foot up to the rail
    if (braces && wseg > 0.5) {
      const atL = a < -Ln / 2 + 0.3, atR = b > Ln / 2 - 0.3;
      if (atL) p.beam(M.timber, [a + 0.04, y0 + 0.16, P / 2], [Math.min(b, a + (ym - y0) * 0.9) - 0.04, ym, P / 2], 0.13, 0.065, -0.05, 0);
      if (atR) p.beam(M.timber, [b - 0.04, y0 + 0.16, P / 2], [Math.max(a, b - (ym - y0) * 0.9) + 0.04, ym, P / 2], 0.13, 0.065, -0.05, 0);
      // the upper half of a wide panel: a short cross
      if (wseg > 1.2 && !atL && !atR) {
        p.beam(M.timber, [a + 0.06, ym + 0.06, P / 2], [b - 0.06, y1 - 0.18, P / 2], 0.11, 0.06, -0.06, 0);
        p.beam(M.timber, [b - 0.06, ym + 0.06, P / 2], [a + 0.06, y1 - 0.18, P / 2], 0.11, 0.06, -0.06, 0);
      }
    }
  }
}

/**
 * Build one house in p's current frame (the lot's centre on its pad). C is the collector (buildings.js).
 */
export function buildHouse(p, M, C, lot, spec, seed) {
  const rng = new Rng(seed);
  const name = lot.key;
  const W = lot.w, D = lot.d, hw = W / 2, hd = D / 2;
  const nF = spec.floors.length;
  // storey i runs from ys[i] to ys[i + 1] (the first from the floor)
  const ys = [FOOT];
  for (let i = 0; i < nF; i++) ys.push(ys[i] + spec.floors[i]);
  const zf = [];
  let acc = hd;
  for (let i = 0; i < nF; i++) {
    acc += spec.jetty[i] || 0;
    zf.push(acc);
  }
  const top = ys[nF];
  const zfTop = zf[nF - 1];
  const stilts = !!spec.stilts;
  C.begin(name);

  // ---- plinth (or the stilt platform) ------------------------------------------------------------
  const g4 = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => p.ground(x, z));
  if (!stilts) {
    const base = Math.min(...g4, 0) - 0.5;
    p.cube(M.rubble, -hw - 0.08, base, -hd - 0.08, hw + 0.08, FOOT - 0.06, hd + 0.08, -0.03);
    p.cube(M.stone, -hw - 0.11, FOOT - 0.07, -hd - 0.11, hw + 0.11, FOOT, hd + 0.11, 0.04);
  } else {
    stiltBase(p, M, C, { hw, hd, rng, veranda: spec.veranda || 0, name });
  }

  // ---- the storeys -------------------------------------------------------------------------------
  for (let i = 0; i < nF; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    const zb = -hd, zfr = zf[i];
    const frame = spec.walls[i] === 'frame';
    p.cube(frame ? M.daub : M.basalt, -hw, y0, zb, hw, y1, zfr, rng.float(-0.03, 0.03));
    if (!frame) {
      // brick quoins at the four corners
      for (const [sx, sz, z] of [[-1, -1, zb], [1, -1, zb], [-1, 1, zfr], [1, 1, zfr]]) quoins(p, M.brick, { x: sx * hw, z, sx, sz, y0: y0 + (i === 0 ? 0.02 : 0.2), y1: y1 - 0.18, rng });
    }
    // a brick string course (or the jetty's bressumer) under the next storey
    if (i < nF - 1) {
      const j = spec.jetty[i + 1] || 0;
      if (j > 0.05) {
        // the jetty: joist ends along the front, a bressumer beam, two curved brackets at the corners
        const zj = zf[i + 1];
        const n = Math.max(4, Math.round(W / 0.42));
        for (let k = 0; k <= n; k++) {
          const x = -hw + 0.06 + ((W - 0.12) * k) / n;
          p.cube(M.timber, x - 0.065, y1 - 0.15, zfr - 0.05, x + 0.065, y1, zj + 0.02, rng.float(-0.05, 0.02));
        }
        p.cube(M.timber, -hw - 0.02, y1, zj - 0.04, hw + 0.02, y1 + 0.2, zj + 0.05, -0.02);
        for (const sx of [-1, 1]) p.beam(M.timber, [sx * (hw - 0.1), y1 - 0.75, zfr], [sx * (hw - 0.1), y1 - 0.08, zj - 0.02], 0.13, 0.13, -0.04);
      } else {
        p.cube(M.brick, -hw - 0.05, y1 - 0.08, zb - 0.05, hw + 0.05, y1 + 0.1, zfr + 0.05, 0.03);
      }
    }
  }
  // the wall plate under the roof
  p.cube(M.timber, -hw - 0.04, top - 0.12, -hd - 0.04, hw + 0.04, top + 0.04, zfTop + 0.04, -0.02);

  // ---- the faces: openings, frames, windows ----------------------------------------------------------
  const face = (side, i) => {
    const zm = (zf[i] - hd) / 2;
    if (side === 'front') return { x: 0, z: zf[i], ry: 0, Ln: W };
    if (side === 'back') return { x: 0, z: -hd, ry: Math.PI, Ln: W };
    if (side === 'right') return { x: hw, z: zm, ry: Math.PI / 2, Ln: zf[i] + hd };
    return { x: -hw, z: zm, ry: -Math.PI / 2, Ln: zf[i] + hd };
  };
  // the outside stair (its foot on the ground, its landing at the first floor's side door) and the chimney breasts
  // take space on their walls: windows keep clear of them
  // (u on a side wall is given in the ground storey's frame; a jettied storey's side wall is longer, its middle
  // further forward: shiftU moves a ground-storey u into storey i's frame)
  const shiftU = (side, i) => {
    const zm = (zf[i] - hd) / 2;
    return side === 'right' ? zm : side === 'left' ? -zm : 0;
  };
  const busy = { front: [], back: [], right: [], left: [] };
  const st = spec.stair;
  if (st) busy[st.face].push([Math.min(st.u0, st.u1) - 0.15, Math.max(st.u0, st.u1) + 0.15, [0, 1]]);
  for (const s of spec.stack || []) if (s.face) busy[s.face].push([s.u - 0.6, s.u + 0.6, null]);
  for (const q of spec.pipes || []) if (q.face) busy[q.face].push([q.u - 0.25, q.u + 0.25, null]);
  const clear = (side, u, w, i) => busy[side].every(([a, b, only]) => (only && !only.includes(i)) || u + w / 2 < a + shiftU(side, i) || u - w / 2 > b + shiftU(side, i));

  const lightKind = () => {
    const k = spec.light || 'cream';
    const r = rng.next();
    if (k === 'fire') return r < 0.45 ? 'fire' : r < 0.75 ? 'amber' : 'cream';
    if (k === 'amber') return r < 0.6 ? 'amber' : r < 0.8 ? 'cream' : 'fire';
    return r < 0.65 ? 'cream' : r < 0.9 ? 'amber' : 'fire';
  };
  const winKind = (i) => (spec.walls[i] === 'frame' ? 'frame' : 'arch');

  for (const side of ['front', 'right', 'back', 'left']) {
    for (let i = 0; i < nF; i++) {
      const F = face(side, i);
      const y0 = ys[i], y1 = ys[i + 1];
      const sh = y1 - y0;
      const frame = spec.walls[i] === 'frame';
      p.push(F.x, 0, F.z, F.ry);
      C.wall(`${side}${i}`);
      const open = [];
      const winH = i === 0 ? 0.92 : Math.min(0.86, sh - 1.25);
      const sillY = y0 + (i === 0 ? 0.95 : 0.78);
      if (side === 'front') {
        for (const it of spec.front[i] || []) {
          if (it.door !== undefined) {
            const w = it.w || 0.95, h = Math.min(2.0, sh - 0.55);
            const kind = it.kind || (frame ? 'frame' : 'arch');
            const r = townDoor(p, M, C, { u: it.door, y0: y0, w, h, kind, rng, fanlight: !!it.fanlight, flap: !!it.flap, step: i === 0 && !stilts, hingeSide: it.door > 0 ? 1 : -1, building: name, light: lightKind() });
            if (r.flap) C.hook(p, 'catFlap', r.flap.u, r.flap.y, 0.1, { building: name });
            C.door(p, name, it.door, y0, 0.45, { w, h });
            open.push([it.door - w / 2 - 0.16, it.door + w / 2 + 0.16]);
            if (i === 0) C.step(p, { x0: it.door - w / 2 - 0.18, x1: it.door + w / 2 + 0.18, z0: 0, z1: 0.44, y: y0 - 0.005 });
          } else if (it.shop !== undefined) {
            const w = it.w || 1.6;
            shopFront(p, M, C, { u: it.shop, y0, w, rng, building: name, light: lightKind() });
            open.push([it.shop - w / 2 - 0.16, it.shop + w / 2 + 0.16]);
          } else if (it.bal !== undefined) {
            // a tall glazed door onto the balcony
            const w = 0.78, h = Math.min(1.95, sh - 0.45);
            townWindow(p, M, C, { u: it.bal, y0: y0 + 0.08, w, h, kind: winKind(i), panes: [2, 4], rng, sill: false, building: name, light: lightKind(), curtains: rng.next() < 0.5 });
            open.push([it.bal - w / 2 - 0.14, it.bal + w / 2 + 0.14]);
          } else if (it.win !== undefined) {
            const w = it.w || 0.62;
            const r = townWindow(p, M, C, { u: it.win, y0: sillY, w, h: winH, kind: winKind(i), rng, box: !!it.box, shutters: !!it.shutters, curtains: rng.next() < 0.4, sootK: rng.next() < 0.35 ? rng.next() : 0, building: name, light: lightKind() });
            open.push([it.win - w / 2 - 0.14, it.win + w / 2 + 0.14]);
            if (it.box) C.sill(p, r);
          }
        }
      } else {
        const n = (spec[side] || [])[i] ?? 0;
        const us = even(n, F.Ln, F.Ln > 4 ? 0.9 : 0.7);
        for (const u of us) {
          if (!clear(side, u, 0.62, i)) continue;
          const box = (side === 'right' || side === 'left') && i > 0 && rng.next() < 0.22;
          townWindow(p, M, C, { u, y0: sillY, w: 0.58, h: winH, kind: winKind(i), rng, box, shutters: !frame && rng.next() < 0.25, curtains: rng.next() < 0.3, sootK: rng.next() < 0.3 ? rng.next() : 0, building: name, light: lightKind() });
          open.push([u - 0.43, u + 0.43]);
        }
      }
      // a side door at the outside stair's landing
      if (st && st.face === side && i === 1) {
        const ud = st.u1 + Math.sign(st.u0 - st.u1) * 0.5 + shiftU(side, 1);
        townDoor(p, M, C, { u: ud, y0, w: 0.8, h: Math.min(1.9, sh - 0.4), kind: frame ? 'frame' : 'arch', rng, step: false, building: name, hingeSide: Math.sign(st.u1 - st.u0) });
        open.push([ud - 0.6, ud + 0.6]);
      }
      if (frame) frameWall(p, M, { Ln: F.Ln, y0, y1, open, rng });
      p.pop();
    }
  }

  // ---- balcony, outside stair ---------------------------------------------------------------------
  if (spec.balcony) {
    const b = spec.balcony;
    const F = face('front', b.storey);
    p.push(F.x, 0, F.z, F.ry);
    balcony(p, M, { u0: b.u0, u1: b.u1, y: ys[b.storey] + 0.06, depth: 0.72, rng });
    // a pot or two on the balcony
    for (const [u, k] of [[b.u0 + 0.22, 1], [b.u1 - 0.24, 2]]) {
      p.add(vary(cyl(0.13, 0.1, 0.24, 7), rng.float(-0.05, 0.05)), M.clay, u, ys[b.storey] + 0.07, 0.42);
      plant(p, M, { x: u, y: ys[b.storey] + 0.3, z: 0.42, seed: seed * 0.1 + k * 3.3, s: 1.5 });
    }
    C.rail(p, { a: [b.u0, ys[b.storey] + 1.0, 0.68], b: [b.u1, ys[b.storey] + 1.0, 0.68] });
    p.pop();
  }
  if (st) {
    const F = face(st.face, 0);
    p.push(F.x, 0, F.z, F.ry);
    const y1 = ys[1] - 0.02;
    const r = outsideStair(p, M, { u0: st.u0, u1: st.u1, y1, width: 0.85, kind: st.kind, rng });
    const f = r.foot;
    C.collider(p, { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2, hw: (f.x1 - f.x0) / 2, hd: (f.z1 - f.z0) / 2 + 0.05 });
    C.hook(p, `${name}Landing`, r.landing.u, y1, r.landing.z, { building: name });
    p.pop();
  }

  // ---- the roof ------------------------------------------------------------------------------------
  const rf = spec.roof;
  const pitch = (rf.pitch || 55) * DEG;
  const t = Math.tan(pitch);
  const thick = 0.18;
  const zc = (zfTop - hd) / 2;
  const depthTop = zfTop + hd;
  let roof, roofAt;
  if (rf.dir === 'front') {
    const RH = depthTop / 2 + 0.3, RD = hw + 0.32;
    const yE = top + 0.05 + thick - t * (RD - hw);
    p.push(0, 0, zc, Math.PI / 2);
    roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: rf.kind, thick, rng, hip: !!rf.hip });
    C.ridge(p, roof.ridgeA, roof.ridgeB);
    C.eaves(p, roof.R, thick);
    p.pop();
    roofAt = (x, z) => roof.R.f(zc - z, x);
    // (a hipped roof has no gables: the front and back walls stop at the wall plate)
    if (!rf.hip)
    // the gables: the top storey's wall carried up to the roof (basalt, or framed nogging with a king post)
    for (const [zz, ry, side] of [[zfTop, 0, 'front'], [-hd, Math.PI, 'back']]) {
      p.push(0, 0, zz, ry);
      C.wall(`${side}G`);
      const frame = spec.walls[nF - 1] === 'frame';
      gableEnd(p, frame ? M.daub : M.basalt, { ...roof.R, hd: RD, yE }, hw, top - 0.02, thick, 0.16, rng.float(-0.03, 0.03));
      const apex = top + 0.05 + t * hw;
      if (frame) {
        // a collar beam, a king post and two raking struts
        const yc = top + (apex - top) * 0.42;
        p.cube(M.timber, -hw * 0.62, yc - 0.07, 0.06, hw * 0.62, yc + 0.07, 0.15, 0.02);
        p.cube(M.timber, -0.07, top, 0.06, 0.07, apex - 0.1, 0.15, -0.02);
        for (const s of [-1, 1]) p.beam(M.timber, [s * hw * 0.92, top + 0.06, 0.11], [s * 0.08, apex - 0.2, 0.11], 0.12, 0.07, -0.04);
        p.cube(M.timber, -hw, top - 0.02, 0.06, hw, top + 0.14, 0.16, 0.0);
      }
      // the attic light, and at the front the hoist beam under the apex
      if (side === 'front' || rf.attic) {
        const ay = top + 0.32;
        if (apex - ay > 1.0) townWindow(p, M, C, { u: 0, y0: ay + (frame ? 0.08 : 0), w: 0.5, h: 0.55, kind: frame ? 'frame' : 'round', panes: [2, 2], rng, sill: !frame, building: name, light: lightKind(), tag: 'attic' });
      }
      if (side === 'front' && rf.hoist) {
        const hy = apex - 0.35;
        p.cube(M.timber, -0.09, hy - 0.09, -0.2, 0.09, hy + 0.09, 0.85, -0.03);
        p.add(vary(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 8).rotateZ(Math.PI / 2), 0.02), M.iron, 0, hy - 0.2, 0.72);
        p.cube(M.iron, -0.02, hy - 0.2, 0.7, 0.02, hy - 0.03, 0.74, 0.0);
        // the rope down to a hook
        p.cube(M.planks, -0.015, hy - 1.3, 0.83, 0.015, hy - 0.2, 0.86, 0.1);
        p.add(vary(new THREE.TorusGeometry(0.06, 0.018, 4, 8, Math.PI * 1.3), 0.02), M.iron, 0, hy - 1.36, 0.845, 0, 0, Math.PI * 0.85);
        C.perch(p, [0, hy + 0.1, 0.8]);
      }
      p.pop();
    }
  } else {
    // eaves to the street: the ridge runs along x; the side walls carry the gables
    const RH = hw + 0.3, RD = depthTop / 2 + 0.32;
    const yE = top + 0.05 + thick - t * (RD - depthTop / 2);
    p.push(0, 0, zc, 0);
    roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: rf.kind, thick, rng });
    C.ridge(p, roof.ridgeA, roof.ridgeB);
    C.eaves(p, roof.R, thick);
    roofAt = (x, z) => roof.R.f(x, z - zc);
    for (const s of [-1, 1]) {
      p.push(s * hw, 0, 0, (s * Math.PI) / 2);
      C.wall(s > 0 ? 'rightG' : 'leftG');
      const frame = spec.walls[nF - 1] === 'frame';
      gableEnd(p, frame ? M.daub : M.basalt, { ...roof.R, yE }, depthTop / 2, top - 0.02, thick, 0.16, rng.float(-0.03, 0.03));
      const apex = top + 0.05 + t * (depthTop / 2);
      if (frame) {
        const yc = top + (apex - top) * 0.42;
        p.cube(M.timber, -depthTop * 0.31, yc - 0.07, 0.06, depthTop * 0.31, yc + 0.07, 0.15, 0.02);
        p.cube(M.timber, -0.07, top, 0.06, 0.07, apex - 0.1, 0.15, -0.02);
        p.cube(M.timber, -depthTop / 2, top - 0.02, 0.06, depthTop / 2, top + 0.14, 0.16, 0.0);
      }
      if (apex - top > 1.3 && (s > 0 || rng.next() < 0.6)) townWindow(p, M, C, { u: 0, y0: top + 0.4, w: 0.5, h: 0.55, kind: frame ? 'frame' : 'round', panes: [2, 2], rng, sill: !frame, building: name, light: lightKind(), tag: 'attic' });
      p.pop();
    }
    // a gabled dormer on the front slope
    if (rf.dormer) {
      const dw = 1.3, dz0 = depthTop / 2 - 0.08; // its front, just behind the wall's line
      const yb = roof.R.f(0, dz0) - 0.05;
      const dh = 1.25;
      p.push(0, 0, dz0 - 0.9, 0);
      // cheeks and front
      p.cube(spec.walls[nF - 1] === 'frame' ? M.daub : M.basalt, -dw / 2, yb - 0.4, -0.9, dw / 2, yb + dh, 0.9, -0.02);
      p.push(0, 0, 0.9, 0);
      C.wall('dormer');
      townWindow(p, M, C, { u: 0, y0: yb + 0.12, w: 0.62, h: 0.78, kind: 'frame', panes: [2, 2], rng, sill: true, building: name, light: lightKind(), box: rng.next() < 0.5, tag: 'dormer' });
      p.cube(M.timber, -dw / 2 - 0.02, yb - 0.02, 0, dw / 2 + 0.02, yb + 0.1, 0.08, 0.0);
      p.pop();
      // its little roof, ridge running back into the main slope
      const dp = 48 * DEG;
      p.push(0, 0, 0, Math.PI / 2);
      const dr = gableRoof(p, M, { hw: 1.15, hd: dw / 2 + 0.2, yE: yb + dh + 0.12 - Math.tan(dp) * 0.2, pitch: dp, kind: rf.kind, thick: 0.12, rng });
      p.pop();
      p.push(0, 0, 0.92, 0);
      gableEnd(p, M.planks, { ...dr.R }, dw / 2, yb + dh - 0.02, 0.12, 0.06, -0.02);
      p.pop();
      p.pop();
    }
    p.pop();
  }

  // ---- chimneys --------------------------------------------------------------------------------------
  const roofTop = (x0, x1, z0, z1) => {
    let m = -Infinity;
    for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) {
      const xx = Math.max(-hw - 0.3, Math.min(hw + 0.3, x)), zz = Math.max(-hd - 0.3, Math.min(zfTop + 0.3, z));
      m = Math.max(m, roofAt(xx, zz));
    }
    return m;
  };
  // (the roof soot's own random and the roof's plan, so a patch never hangs past the eaves)
  let sootSeed = 900 + Math.round(Math.abs(hw * 37 + hd * 53 + top * 11));
  const roofBounds = [-hw - 0.22, hw + 0.22, -hd - 0.22, zfTop + 0.22];
  for (const s of spec.stack || []) {
    // a chimney breast against a wall, from the ground up past the roof
    const sw = 0.86, sd = 0.52;
    let x, z;
    if (s.face === 'back') { x = -s.u; z = -hd - sd / 2 + 0.04; }
    else if (s.face === 'right') { x = hw + sd / 2 - 0.04; z = -s.u; }
    else if (s.face === 'left') { x = -hw - sd / 2 + 0.04; z = s.u; }
    else { x = s.u; z = zfTop + sd / 2; }
    const across = s.face === 'right' || s.face === 'left';
    const ww = across ? sd : sw, dd = across ? sw : sd;
    const rtop = roofTop(x - ww / 2, x + ww / 2, z - dd / 2, z + dd / 2);
    const ttop = Math.max(rtop + 0.85, top + 0.6);
    const base = stilts ? FOOT : Math.min(...g4) - 0.3;
    p.cube(M.rubble, x - ww / 2 - 0.06, base, z - dd / 2 - 0.06, x + ww / 2 + 0.06, FOOT + 0.9, z + dd / 2 + 0.06, -0.02);
    p.cube(M.stone, x - ww / 2 - 0.08, FOOT + 0.9, z - dd / 2 - 0.08, x + ww / 2 + 0.08, FOOT + 0.98, z + dd / 2 + 0.08, 0.04);
    stack(p, M, C, { x, z, y0: FOOT + 0.98, top: ttop, w: ww, d: dd, pots: s.pots || 1, rng, building: name, brick: !!s.brick });
    // soot on an iron roof round the stack (look round 1, B1), on the roof just inside the wall it climbs
    if (rf.kind === 'iron') {
      const ix = s.face === 'right' ? -1 : s.face === 'left' ? 1 : 0, iz = s.face === 'back' ? 1 : s.face === 'right' || s.face === 'left' ? 0 : -1;
      roofSoot(p, M, roofAt, { x: x + ix * (ww / 2 + 0.3), z: z + iz * (dd / 2 + 0.3), r: 0.42, seed: sootSeed++, bounds: roofBounds });
    }
    // an offset: the breast narrows over the eaves (a sloped weathering), drawn as a brick band
    p.cube(M.brick, x - ww / 2 - 0.02, top - 0.4, z - dd / 2 - 0.02, x + ww / 2 + 0.02, top - 0.26, z + dd / 2 + 0.02, 0.02);
    C.collider(p, { x, z, hw: ww / 2 + 0.08, hd: dd / 2 + 0.08 });
  }
  for (const q of spec.pipes || []) {
    if (q.roof) {
      // through the roof from inside
      const [x, z] = q.roof;
      const ry = roofAt(x, z);
      pipe(p, M, C, { x, z, y0: top - 0.2, top: ry + 1.25 + rng.float(0, 0.4), roofY: ry, r: 0.1, hat: q.hat, rng, building: name, ry: 2.4 });
      if (rf.kind === 'iron') roofSoot(p, M, roofAt, { x, z, r: 0.36, seed: sootSeed++, bounds: roofBounds });
    } else {
      // out of a wall at y, an elbow, then up the wall on brackets past the eaves
      const F = face(q.face, 0);
      const out = 0.32;
      // the pipe's foot in the house frame
      const ang = F.ry;
      const px = F.x + Math.cos(ang) * q.u + Math.sin(ang) * out;
      const pz = (q.face === 'front' ? zf[0] : F.z) - Math.sin(ang) * q.u + Math.cos(ang) * out;
      const ptop = roofTop(px - 0.1, px + 0.1, pz - 0.1, pz + 0.1) + 0.9 + rng.float(0, 0.3);
      const top2 = Math.max(ptop, top + 0.9);
      pipe(p, M, C, { x: px, z: pz, y0: q.y, top: top2, r: 0.085, hat: q.hat, rng, building: name, ry: ang + 1.2 });
      if (rf.kind === 'iron') roofSoot(p, M, roofAt, { x: px - Math.sin(ang) * 0.62, z: pz - Math.cos(ang) * 0.62, r: 0.3, seed: sootSeed++, bounds: roofBounds });
      // the stub back into the wall, the elbow, wall brackets, soot over the wall
      p.push(F.x, 0, q.face === 'front' ? zf[0] : F.z, F.ry);
      p.beam(M.iron, [q.u, q.y + 0.05, 0.0], [q.u, q.y + 0.05, out], 0.17, 0.17, 0.02);
      for (let y = q.y + 1.2; y < top - 0.3; y += 1.3) p.beam(M.iron, [q.u, y, 0.0], [q.u, y, out - 0.06], 0.05, 0.05, -0.03);
      soot(p, M, { u: q.u, y: q.y + 0.25, w: 0.5, hgt: 1.0, rng });
      p.pop();
    }
  }

  // ---- the sign ----------------------------------------------------------------------------------------
  if (spec.sign) {
    p.push(0, 0, zf[0], 0);
    C.wall('front0');
    shopSign(p, M, C, { u: spec.signU ?? -1.8, y: ys[1] - 0.12, picture: spec.sign, reach: 1.05, rng, building: name });
    p.pop();
  }

  // ---- night lights: one before the front, one on the side the stair or most windows are ---------------------
  p.push(0, 0, zf[0], 0);
  C.wall('front0');
  C.light(p, 0, FOOT + 1.25, 0.6, { radius: 3.7, intensity: 1.9, faces: ['front0', 'front1'] });
  p.pop();
  // (a second light only on the side an outside stair climbs: the town's lights share the scene's 48 with the forges
  // and the lamps)
  const sideL = st ? st.face : null;
  if (sideL) {
    const F = face(sideL, 0);
    p.push(F.x, 0, F.z, F.ry);
    C.wall(`${sideL}0`);
    C.light(p, 0, FOOT + 1.6, 0.6, { radius: 3.4, intensity: 1.4, faces: [`${sideL}0`, `${sideL}1`] });
    p.pop();
  }

  // ---- footprint, collider, pool -------------------------------------------------------------------------
  C.footprint(p, name, { w: W, d: D, floorY: FOOT, eaveY: top, ridgeY: roof.top, front: zf[0] });
  if (!stilts) C.collider(p, { x: 0, z: 0, hw: hw + 0.04, hd: hd + 0.06 });
  else C.collider(p, { x: 0, z: (spec.veranda || 0) / 2, hw: hw + 0.1, hd: hd + (spec.veranda || 0) / 2 + 0.1 });
  C.pool(p, { x: 0, z: 0, rx: hw + 0.5, rz: hd + 0.6, box: true, lean: 0.3 });
  return { top, ridge: roof.top };
}

/**
 * A shop front (wall frame) at u: a wide multi-pane window over a stall board, a timber fascia over it, iron
 * shutters folded back. The panes light up at night like the windows.
 */
function shopFront(p, M, C, { u, y0, w = 1.6, rng, building, light }) {
  const h = 1.3, sy = y0 + 0.72;
  // the stall board under the window (a hinged counter, let down), on two iron chains
  p.cube(M.rubble, u - w / 2 - 0.1, y0, -0.02, u + w / 2 + 0.1, sy - 0.08, 0.1, -0.02);
  p.cube(M.planks, u - w / 2, sy - 0.16, 0.0, u + w / 2, sy - 0.08, 0.42, 0.02);
  for (const s of [-1, 1]) p.beam(M.iron, [u + s * (w / 2 - 0.08), sy + 0.5, 0.02], [u + s * (w / 2 - 0.08), sy - 0.1, 0.4], 0.025, 0.025, 0.0);
  // a few wares on the counter: pots and a lump or two of iron
  for (let k = 0; k < 3; k++) {
    const x = u - w / 2 + 0.25 + k * ((w - 0.5) / 2) + rng.float(-0.05, 0.05);
    if (k === 1) p.add(vary(new THREE.SphereGeometry(0.1, 6, 4).scale(1, 0.75, 1), 0.02, 0.4), M.iron, x, sy - 0.04, 0.24);
    else p.add(vary(cyl(0.08, 0.07, 0.16, 6), rng.float(-0.05, 0.05)), M.clay, x, sy - 0.08, 0.24);
  }
  townWindow(p, M, C, { u, y0: sy, w, h, kind: 'frame', panes: [3, 2], rng, sill: false, building, light, curtains: false, tag: 'shop' });
  // a deeper fascia board over it
  p.cube(M.timber, u - w / 2 - 0.25, sy + h + 0.1, -0.01, u + w / 2 + 0.25, sy + h + 0.36, 0.14, -0.04);
  p.cube(M.iron, u - w / 2 - 0.27, sy + h + 0.34, -0.01, u + w / 2 + 0.27, sy + h + 0.4, 0.2, 0.02, 0.2);
}

/**
 * The stilt platform: a basalt foundation under the back half on the bank, a timber floor frame over the river with
 * basalt piers down to the bed at the front, and a veranda deck out over the lava with an iron rail.
 */
function stiltBase(p, M, C, { hw, hd, rng, veranda = 0, name }) {
  // the back half's footing on the bank
  const gb = Math.min(p.ground(-hw, -hd), p.ground(hw, -hd), p.ground(0, -hd), p.ground(-hw, 0), p.ground(hw, 0));
  p.cube(M.rubble, -hw - 0.08, gb - 0.5, -hd - 0.08, hw + 0.08, FOOT - 0.22, -hd * 0.1, -0.03);
  // the floor frame: a deep beam round the edge, joists showing under it
  p.cube(M.timber, -hw - 0.06, FOOT - 0.24, -hd - 0.06, hw + 0.06, FOOT, hd + veranda + 0.06, -0.03);
  p.cube(M.planks, -hw - 0.04, FOOT - 0.02, hd, hw + 0.04, FOOT + 0.02, hd + veranda + 0.04, 0.02);
  // piers: basalt, square, down to the river's bed (they stand in the lava), each with a dark collar at the lava line
  const piers = [];
  for (const z of [hd + veranda - 0.2, hd * 0.25]) for (const x of [-hw + 0.25, 0, hw - 0.25]) piers.push([x, z]);
  for (const [x, z] of piers) {
    const g = p.ground(x, z);
    if (g > FOOT - 0.35) continue;
    p.cube(M.rubble, x - 0.24, g - 0.4, z - 0.24, x + 0.24, FOOT - 0.24, z + 0.24, rng.float(-0.05, 0.05));
    p.cube(M.stone, x - 0.28, FOOT - 0.36, z - 0.28, x + 0.28, FOOT - 0.24, z + 0.28, 0.04);
    // cross braces between the front piers (iron rods)
  }
  for (const sx of [-1, 1]) {
    const x = sx * (hw - 0.25);
    const g = Math.max(p.ground(x, hd + veranda - 0.2), p.ground(0, hd + veranda - 0.2));
    if (g < FOOT - 1.0) p.beam(M.iron, [x, Math.max(g + 0.6, 0.6), hd + veranda - 0.2], [0, FOOT - 0.3, hd + veranda - 0.2], 0.06, 0.06, -0.02);
  }
  if (veranda > 0) {
    // the veranda's rail along its front and ends
    const zr = hd + veranda;
    for (const [[a0, b0], [a1, b1]] of [[[-hw, zr - 0.04], [hw, zr - 0.04]], [[-hw + 0.03, hd], [-hw + 0.03, zr - 0.04]], [[hw - 0.03, hd], [hw - 0.03, zr - 0.04]]]) {
      p.beam(M.iron, [a0, FOOT + 0.95, b0], [a1, FOOT + 0.95, b1], 0.07, 0.06, 0.06);
      p.beam(M.iron, [a0, FOOT + 0.45, b0], [a1, FOOT + 0.45, b1], 0.05, 0.05, 0.0);
      const len = Math.hypot(a1 - a0, b1 - b0);
      const n = Math.max(2, Math.round(len / 0.5));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        p.cube(M.iron, a0 + (a1 - a0) * t - 0.03, FOOT, b0 + (b1 - b0) * t - 0.03, a0 + (a1 - a0) * t + 0.03, FOOT + 0.95, b0 + (b1 - b0) * t + 0.03, 0.02);
      }
    }
    // a bench and a pot on the veranda
    p.cube(M.planks, -hw + 0.3, FOOT + 0.38, hd + 0.12, -hw + 1.4, FOOT + 0.44, hd + 0.45, 0.04);
    for (const x of [-hw + 0.38, -hw + 1.32]) p.cube(M.timber, x - 0.04, FOOT, hd + 0.16, x + 0.04, FOOT + 0.38, hd + 0.41, -0.02);
    p.add(vary(cyl(0.14, 0.11, 0.26, 7), 0.02), M.clay, hw - 0.4, FOOT, hd + veranda - 0.35);
    plant(p, M, { x: hw - 0.4, y: FOOT + 0.26, z: hd + veranda - 0.35, seed: hw * 7.7 + veranda * 3, s: 1.6 });
    C.hook(p, `${name}Veranda`, 0, FOOT, hd + veranda / 2, { building: name, w: 2 * hw, d: veranda });
  }
}

export { FOOT, frameWall, windowBox };
