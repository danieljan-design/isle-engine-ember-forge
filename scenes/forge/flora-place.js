import * as THREE from 'three';
import { register as registerSplit } from '../../engine/cells.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Rng, fbm, vnoise, smoothstep, clamp, lerp } from '../../engine/noise.js';
import { spread, baseHeight } from '../homestead/flora-place.js';
import { planLowlands } from './flora-lowlands.js';

// Where Ember Forge's plants grow (flora module), and the instancing batch that draws them.
//
// planFlora(L, T, H, opts) lays everything out on the plan's zones (layout.js zones.trees, ferns, lilies, mushrooms,
// ash, lichen, flow) with clumps and clearings, on the ground kinds each plant likes (terrain's groundKind), and keeps
// every path, stair, lot, the square, the lava, the pools, the bridges, the rails, the mine's floor, the forges'
// anvils, the murals, the eggs (L.reserved), the creatures' spots and the tortoise's finale walk clear. Its own
// seeded streams (8101 trees, 8203 ferns, 8307 lilies, 8401 mushrooms, 8503 grass, 8609 lichen, 8707 shrubs, 8803
// moss), so the same URL gives the same plants.
//
// Batch collects instances per (geometry, material, tag) and remembers, for every item, the InstancedMesh and index
// it landed in, so single instances can be moved (the slam's shiver). Items may carry a quaternion (q) instead of the
// Euler turn (lichen lying on a slope).

const TAU = Math.PI * 2;
// the prevailing wind (terrain-surface.js WIND): from the north-west, down the cone; ash grass leans this way
export const WIND_DIR = { x: 0.62, z: 0.78 };

/** distance in xz from (x, z) to the polyline pts ([[x, z], ...]) */
function polyDist(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2);
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

/**
 * The layout of every plant. Returns { trees, ferns, lilies, mushrooms, tufts, lichen, shrubs, moss } where each entry
 * carries { x, z, ry, s, v (model variant), light } (lichen also nx, ny, nz: the face it lies on).
 * opts.trees: [{ crown, h }] the tree variants' sizes (so a big crown keeps off the paths).
 */
export function planFlora(L, T, H, opts = {}) {
  const S = L.SITES;
  // the crater's own dressing walks the heart's bounds as the island's were before the Lowlands (the old rim is the
  // heart's edge), so its seeded streams and every plant on the heart stay where they were; the Lowlands plant from
  // their own (flora-lowlands.js)
  const B = (() => {
    if (!L.heartPoint) return L.BOUNDS;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < 720; i++) {
      const [x, z] = L.heartPoint((i / 720) * Math.PI * 2);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    return { x0: Math.floor(x0 - 2), x1: Math.ceil(x1 + 2), z0: Math.floor(z0 - 2), z1: Math.ceil(z1 + 2) };
  })();
  const kind = T?.groundKind ? (x, z) => T.groundKind(x, z) : (x, z) => {
    const s = L.surfaceAt(x, z);
    return s === 'stone' || s === 'iron' || s === 'wood' ? 'stone' : s === 'lava' || s === 'water' ? 'lava' : s;
  };
  // creatures' spots and the finale's walk: kept clear of anything taller than the ash grass
  const spots = [];
  const addSpots = (list, r) => { for (const p of list || []) if (p) spots.push({ x: p[0] ?? p.x, z: p[1] ?? p.z, r }); };
  addSpots(S.salamanderRocks, 1.9);
  addSpots(S.ravenRoosts, 1.2);
  addSpots(S.sootSpots, 1.0);
  addSpots(S.goatSpots, 1.6);
  addSpots([S.catStart, S.tortoiseRest, S.ghost].filter(Boolean), 2.6);
  addSpots([S.landing].filter(Boolean), (S.landing?.r ?? 4) + 0.8);
  addSpots([S.eggLantern, S.mineBeam, S.hammerHaft, S.hammerGrip, S.lookout, S.ravenNest, S.hoist, S.bellowsArmW, S.bellowsArmE, S.greatAnvil, S.golemHome, S.bathDoor, S.spring, S.lavaFall, S.cartStation].filter(Boolean), 1.6);
  const walk = S.tortoiseWalk || [];
  const spotHit = (x, z, r) => spots.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r);
  // the forges' working areas (each forge's lot, its anvil, the spots in front where the smith tips the ember, pumps
  // and strikes), the Great Forge's terrace and the murals' faces: kept clear, and no tree or shrub stands between
  // them and the camera at az 45 (the lead, Nov 24: a tree stood in front of the Gate Forge's anvil)
  const FG = (L.FORGES || []).filter((f) => f.key !== 'greatForge' && Number.isFinite(f.x) && f.w);
  // the strip in front of each forge's open side (local +z, its front): 2.5 m deep, a metre wider each side
  const fronts = new Map();
  const frontOf = (f) => {
    if (fronts.has(f)) return fronts.get(f);
    let fr = null;
    if (L.toWorld && Number.isFinite(f.d)) {
      const [x, z] = L.toWorld(f, 0, f.d / 2 + 1.25);
      fr = { x, z, ry: f.ry ?? 0, w: f.w + 2, d: 2.5 };
    }
    fronts.set(f, fr);
    return fr;
  };
  const GF = L.GREAT_FORGE || null;
  const gfTerrace = GF ? { ...GF.face, d: 9, z: GF.face.z + 4.2 } : null;
  const murals = (L.MURALS || []).filter((m) => Number.isFinite(m.x));
  const SQ0 = Math.SQRT1_2;
  // the Easter eggs (the lead, Nov 24: a tree by the sauna's door, lilies beside the marshmallow): their spots from the
  // plan (SITES.egg*, the sauna's doorway worked out from the bath hut's lot like buildings does), the marshmallow's
  // stick, bag and stand worked out like eggs-lake.js does (over its crack's gentlest point within 1.3 m of the spot)
  const eggPts = [];
  for (const k of ['eggSnowman', 'eggSauna', 'eggMitten', 'eggCat', 'eggDream', 'eggCrater', 'eggLantern', 'eggDuck']) {
    const e = S[k];
    if (e && Number.isFinite(e.x)) eggPts.push({ x: e.x, z: e.z });
  }
  if (S.bathHut && L.toWorld) {
    const [dx, dz] = L.toWorld(S.bathHut, 0.05, S.bathHut.d / 2 + 0.12);
    const [fx, fz] = L.toWorld(S.bathHut, 0.05, S.bathHut.d / 2 + 1.2);
    eggPts.push({ x: dx, z: dz }, { x: fx, z: fz });
  }
  const mallow = [];
  if (S.eggMarshmallow) {
    const E = S.eggMarshmallow;
    const crack = (L.CRACKS || []).find((c) => c.name === 'marshmallow');
    let cp = { x: E.x, z: E.z };
    if (crack) {
      let best = Infinity;
      crack.pts.forEach((q, i) => {
        const d = Math.hypot(q[0] - E.x, q[1] - E.z);
        if (d > 1.3 || i === 0 || i === crack.pts.length - 1) return;
        const sc = L.slopeAt(q[0], q[1]) + d * 0.6;
        if (sc < best) { best = sc; cp = { x: q[0], z: q[1] }; }
      });
    }
    const R = { x: SQ0, z: -SQ0 }, Fw = { x: SQ0, z: SQ0 };
    const base = { x: cp.x - R.x * 0.9 + Fw.x * 0.08, z: cp.z - R.z * 0.9 + Fw.z * 0.08 };
    mallow.push(cp, base, { x: (cp.x + base.x) / 2, z: (cp.z + base.z) / 2 }, { x: base.x + Fw.x * 0.42 - R.x * 0.12, z: base.z + Fw.z * 0.42 - R.z * 0.12 }, { x: base.x - R.x * 0.55 + Fw.x * 0.35, z: base.z - R.z * 0.55 + Fw.z * 0.35 }, { x: base.x + Fw.x * 0.8, z: base.z + Fw.z * 0.8 });
    eggPts.push(...mallow);
  }
  /** metres from (x, z) to the nearest egg spot */
  const eggDist = (x, z) => {
    let d = Infinity;
    for (const e of eggPts) d = Math.min(d, Math.hypot(x - e.x, z - e.z));
    return d;
  };
  /** metres from (x, z) to the marshmallow's stick, bag and stand */
  const mallowDist = (x, z) => {
    let d = Infinity;
    for (const e of mallow) d = Math.min(d, Math.hypot(x - e.x, z - e.z));
    return d;
  };
  /** metres from (x, z) to the nearest working area or mural face (negative inside); with eggs, 1.5 m round every egg */
  const workDist = (x, z, eggs = true) => {
    let d = eggs ? eggDist(x, z) - 1.5 : Infinity;
    for (const f of FG) {
      d = Math.min(d, L.rectDist(f, x, z) - 0.8);
      if (f.anvil) d = Math.min(d, Math.hypot(x - f.anvil.x, z - f.anvil.z) - 1.9);
      // (look round 1, FL3: 2.5 m clear in front of the forge's open side, its whole width and a metre either side)
      const fr = frontOf(f);
      if (fr) d = Math.min(d, L.rectDist(fr, x, z));
    }
    if (gfTerrace) d = Math.min(d, L.rectDist(gfTerrace, x, z));
    for (const m of murals) {
      const fx = Math.sin(m.ry ?? 0), fz = Math.cos(m.ry ?? 0);
      for (const k of [0, 1.2, 2.4]) d = Math.min(d, Math.hypot(x - (m.x + fx * k), z - (m.z + fz * k)) - 1.0);
    }
    return d;
  };
  // what the camera must see from az 45 (30 degrees down), in screen metres: across = (x - z) / sqrt 2, depth
  // (towards the camera) = (x + z) / sqrt 2, up = y cos 30 - depth sin 30
  const SQ = Math.SQRT1_2;
  const viewPts = [];
  const mallowView = [];
  const addView = (x, z, y0, hs, list = viewPts) => {
    for (const dy of hs) {
      const y = y0 + dy;
      list.push({ d: (x + z) * SQ, sx: (x - z) * SQ, sy: y * 0.866 - (x + z) * SQ * 0.5 });
    }
  };
  for (const f of FG) {
    for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0], [-0.3, 0.5], [0.3, 0.5]]) {
      const [x, z] = L.toWorld(f, u * f.w, v * f.d + (v > 0 ? 0.9 : 0));
      addView(x, z, H(x, z), [0.3, 1.3, 2.4]);
    }
    if (f.anvil) for (const [ox, oz] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) addView(f.anvil.x + ox, f.anvil.z + oz, H(f.anvil.x + ox, f.anvil.z + oz), [0.3, 1.2]);
  }
  if (GF) {
    addView(GF.door.x, GF.door.z, GF.door.y ?? GF.floorY + 3.6, [-2.4, 0, 2.4]);
    for (const lx of [-6, -3, 0, 3, 6]) for (const lz of [1.5, 4.5]) {
      const [x, z] = L.toWorld(GF.face, lx, lz);
      addView(x, z, GF.floorY ?? H(x, z), [0.4, 1.6]);
    }
  }
  for (const m of murals) addView(m.x, m.z, Number.isFinite(m.y) ? m.y : H(m.x, m.z), [0.4, 1.4, 2.2]);
  for (const e of eggPts) addView(e.x, e.z, H(e.x, e.z), [0.25, 0.9, 1.7]);
  for (const e of mallow) addView(e.x, e.z, H(e.x, e.z), [0.15, 0.45, 0.7], mallowView);
  /** would a plant at (x, z), crown radius R and height Ht, stand between the camera at az 45 and a working area */
  const hidesWork = (x, z, R, Ht, pts = viewPts) => {
    const d = (x + z) * SQ, sx = (x - z) * SQ;
    const yb = H(x, z), y0 = yb + 0.05 * Ht;
    const topSy = (yb + Ht) * 0.866 - d * 0.5, y0Sy = y0 * 0.866 - d * 0.5;
    for (const p of pts) {
      if (d < p.d + 0.3) continue; // behind it
      if (p.sy > topSy + 0.3 || p.sy < y0Sy - R * 0.5) continue; // over its top, or under its foot
      const w = R * 1.25 + 0.45;
      if (Math.abs(p.sx - sx) < w) return true;
    }
    return false;
  };
  /** is (x, z) clear for a plant reaching r metres (m: extra margin on the plan's reserved ground) */
  const clearOf = (x, z, r, m = 0.4, low = false, rockM = null) => {
    if (L.reserved(x, z, m + r * 0.6)) return false;
    if (L.edgeDist(x, z) < 1.4 + r * 0.5) return false;
    if (!low && spotHit(x, z, r)) return false;
    if (!low && walk.length > 1 && polyDist(x, z, walk) < 2.4 + r) return false;
    if (inSolid(x, z, rockM ?? Math.min(0.6, 0.1 + r * 0.3))) return false;
    return true;
  };
  // the terrain's basalt columns and boulders (opts.columns, opts.boulders: terrain's plans): nothing grows inside
  // them; lichen grows on them
  const columns = Array.isArray(opts.columns) ? opts.columns : [];
  const boulders = Array.isArray(opts.boulders) ? opts.boulders : [];
  const solid = new Map();
  const sk = (x, z) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  for (const c of columns) {
    const k = sk(c.x, c.z);
    if (!solid.has(k)) solid.set(k, []);
    solid.get(k).push({ x: c.x, z: c.z, r: c.r * 1.02 });
  }
  for (const b of boulders) {
    const k = sk(b.x, b.z);
    if (!solid.has(k)) solid.set(k, []);
    solid.get(k).push({ x: b.x, z: b.z, r: Math.max(b.s[0], b.s[2]) * 0.95 });
  }
  /** is (x, z) inside (or within m of) a column or a boulder */
  const inSolid = (x, z, m = 0.15) => {
    const gx = Math.floor(x / 2), gz = Math.floor(z / 2);
    for (let j = gz - 1; j <= gz + 1; j++) for (let i = gx - 1; i <= gx + 1; i++) {
      const list = solid.get(`${i},${j}`);
      if (list) for (const c of list) if (Math.hypot(x - c.x, z - c.z) < c.r + m) return true;
    }
    return false;
  };
  const out = { trees: [], ferns: [], lilies: [], mushrooms: [], tufts: [], lichen: [], shrubs: [], moss: [] };
  const taken = []; // { x, z, r } trunks and plants already standing
  const grid = new Map();
  const gk = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const take = (x, z, r) => {
    const k = gk(x, z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ x, z, r });
    taken.push({ x, z, r });
  };
  const near = (x, z, r) => {
    const gx = Math.floor(x / 4), gz = Math.floor(z / 4);
    for (let j = gz - 1; j <= gz + 1; j++) for (let i = gx - 1; i <= gx + 1; i++) {
      const list = grid.get(`${i},${j}`);
      if (list) for (const p of list) if (Math.hypot(p.x - x, p.z - z) < p.r + r) return true;
    }
    return false;
  };
  const soft = (k) => k === 'ash' || k === 'cinder' || k === 'scree' || k === 'crust';

  // ---- charred trees: loose groves on the outer slopes and the crater floor's quiet south-west, the big ones at a
  // grove's heart, a few lone ones ----
  {
    const rng = new Rng(8101);
    const sizes = opts.trees || [];
    const grove = (x, z) => fbm(x * 0.09 + 31, z * 0.09 - 17, 2, 841);
    // (and the crater floor's quiet ground away from the town: the cinder fields south of the river, the breach,
    // the east floor; they stand where the smith walks by)
    const floorK = (x, z) => {
      if (L.craterDist(x, z) > 0) return 0;
      const sl = L.slopeAt(x, z);
      if (sl > 26) return 0;
      return 0.6 * (1 - smoothstep(0.1, 0.5, L.zones.town(x, z))) * smoothstep(3.5, 7, L.lavaDist(x, z)) * (1 - smoothstep(16, 26, sl));
    };
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 3.6, rng, accept: (x, z) => {
      const g = grove(x, z);
      if (g < 0.36) return false;
      const w = Math.max(L.zones.trees(x, z), floorK(x, z));
      if (w < 0.1) return false;
      return rng.next() < w * (0.1 + 0.8 * smoothstep(0.42, 0.62, g));
    } });
    for (const [x, z] of pts) {
      const heart = clamp(smoothstep(0.45, 0.66, grove(x, z)) + rng.float(-0.3, 0.3));
      const vMax = Math.max(0, sizes.length - 1);
      let v = Math.round(clamp(heart * vMax * 0.84 + rng.float(-1.4, 1.2), 0, vMax));
      const ry = rng.float(0, TAU), s = rng.float(0.88, 1.12), light = rng.float(-0.04, 0.04);
      if (!soft(kind(x, z))) continue;
      let fit = false;
      for (; v >= 0; v--) {
        const sz = sizes[v] || { crown: 1.5 };
        const reach = sz.crown * s * 0.7;
        if (!clearOf(x, z, reach, 0.5)) continue;
        if (near(x, z, Math.max(1.4, reach))) continue;
        if (L.slopeAt(x, z) > 32) continue;
        if (workDist(x, z) < reach + 1.5 || hidesWork(x, z, sz.crown * s, (sz.h ?? 5) * s)) continue;
        fit = true;
        break;
      }
      if (!fit) continue;
      out.trees.push({ x, z, ry, s, v, light });
      take(x, z, Math.max(1.2, (sizes[v]?.crown ?? 1.5) * s * 0.55));
    }
    // a few lone ones where people look: by the breach outside the gate, the lake's south-west shore, the summit's
    // shoulder, the quench terrace's outer edge, the mine's terrace
    const lone = [[40.5, 33.5], [44, 24], [-27, 15.5], [-21, 19], [-44, -30], [-26, -32], [36.5, -2], [-45, -11], [17, 26], [-13, 22], [6, 21], [14, 23.5], [-4, 20.5], [22, 21], [-15, 12], [33, 6], [-30, -3], [-49, -22]];
    for (const [x0, z0] of lone) {
      for (let tries = 0; tries < 14; tries++) {
        const x = x0 + rng.float(-2.5, 2.5), z = z0 + rng.float(-2.5, 2.5);
        const v = rng.int(1, Math.max(1, sizes.length - 1));
        const s = rng.float(0.88, 1.05);
        const reach = (sizes[v]?.crown ?? 1.5) * s * 0.7;
        if (!soft(kind(x, z)) || !clearOf(x, z, reach, 0.5) || near(x, z, Math.max(1.4, reach)) || L.slopeAt(x, z) > 30 || L.lavaDist(x, z) < 3) continue;
        if (workDist(x, z) < reach + 1.5 || hidesWork(x, z, (sizes[v]?.crown ?? 1.5) * s, (sizes[v]?.h ?? 5) * s)) continue;
        out.trees.push({ x, z, ry: rng.float(0, TAU), s, v, light: rng.float(-0.04, 0.04) });
        take(x, z, Math.max(1.2, reach * 0.8));
        break;
      }
    }
  }

  // ---- shrubs with dark red leaves: little thickets of two to five on the outer slopes (open ash between them), a few
  // in the crater's quiet corners ----
  {
    const rng = new Rng(8707);
    const want = (x, z) => {
      const outer = smoothstep(0.5, 4, L.craterDist(x, z)) * smoothstep(3, 6, L.edgeDist(x, z));
      const inner = L.zones.trees(x, z) * 0.45;
      return Math.max(outer, inner) * (1 - smoothstep(30, 38, L.slopeAt(x, z))) * smoothstep(2.5, 5, L.lavaDist(x, z));
    };
    const centres = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 7.5, rng, accept: (x, z) => {
      const w = want(x, z);
      // (look round 1, FL2: fewer thickets out in the open ash, the crater's quiet corners as they were)
      const open = L.zones.trees(x, z) < 0.2;
      return w > 0.2 && rng.next() < w * (open ? 0.45 : 0.75);
    } });
    for (const [cx, cz] of centres) {
      const n = rng.int(2, 5);
      for (let i = 0, made = 0; i < n * 3 && made < n; i++) {
        const a = rng.float(0, TAU), d = made === 0 ? rng.float(0, 0.4) : rng.float(1.0, 2.2);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const big = made === 0;
        const v = big ? 2 : rng.int(0, 2), s = big ? rng.float(1.05, 1.3) : rng.float(0.75, 1.1), ry = rng.float(0, TAU), light = rng.float(-0.05, 0.04);
        const r = 0.85 * s;
        if (want(x, z) < 0.1 || !soft(kind(x, z)) || !clearOf(x, z, r * 0.7, 0.3) || near(x, z, r * 0.62)) continue;
        if (workDist(x, z) < r + 0.8 || hidesWork(x, z, r, 0.95 * s)) continue;
        out.shrubs.push({ x, z, ry, s, v, light });
        take(x, z, r * 0.62);
        made++;
      }
    }
  }

  // ---- hardy ferns: clumps in the sheltered pockets at the inner walls' feet and round the quench pools ----
  {
    const rng = new Rng(8203);
    const clump = (x, z) => smoothstep(0.5, 0.7, vnoise(x * 0.21 - 5, z * 0.21 + 2, 853));
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 1.0, rng, accept: (x, z) => {
      const c = clump(x, z);
      if (c <= 0) return false;
      const w = L.zones.ferns(x, z) * (L.craterDist(x, z) < 0 ? 1 : 0.3);
      if (w < 0.05) return false;
      return rng.next() < w * 1.4 * c;
    } });
    // and the pockets where people pass: the quench pools' damp corners, the mine mouth's sides, the Great Forge's
    // terrace corners, under the Lantern Row's wall, the lake's quiet shores (a clump of three to six each)
    const pockets = [[22.5, -17.5], [31.5, -16.2], [36, -6.5], [24.5, -6], [-36.4, -21], [-43.2, -14.2], [-17.2, -36.2], [-2.6, -35.6], [-12.5, -17], [14.5, -19.5], [-25, -9.5], [-28.5, 6], [-9, 9.5], [12, 19.5], [-20, -30]];
    for (const [cx, cz] of pockets) {
      const n = rng.int(3, 6);
      for (let i = 0; i < n * 3 && n > 0; i++) {
        const a = rng.float(0, TAU), d = rng.float(0, 2.4);
        pts.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d]);
      }
    }
    for (const [x, z] of pts) {
      const v = rng.int(0, 2), s = rng.float(0.8, 1.2), ry = rng.float(0, TAU), light = rng.float(-0.05, 0.04);
      const k = kind(x, z);
      if (k === 'stone' || k === 'hot' || k === 'sulfur' || k === 'lava') continue;
      if (!clearOf(x, z, 0.55 * s, 0.25) || near(x, z, 0.5 * s) || L.slopeAt(x, z) > 40) continue;
      if (workDist(x, z) < 0.6 * s + 0.3 || hidesWork(x, z, 0.6 * s, 0.6 * s)) continue;
      out.ferns.push({ x, z, ry, s, v, light });
      take(x, z, 0.5 * s);
    }
  }

  // ---- fire lilies: clumps on the warm ground a few metres from the lava (they like the heat) ----
  {
    const rng = new Rng(8307);
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 1.25, rng, accept: (x, z) => {
      const w = L.zones.lilies(x, z);
      if (w < 0.05) return false;
      return rng.next() < w * 1.3;
    } });
    for (const [x, z] of pts) {
      const v = rng.int(0, (opts.lilyVariants ?? 5) - 1), s = rng.float(0.85, 1.15), ry = rng.float(0, TAU), light = rng.float(-0.05, 0.05);
      const k = kind(x, z);
      if (!(soft(k) || k === 'hot')) continue;
      if (!clearOf(x, z, 0.35 * s, 0.2, true) || near(x, z, 0.4 * s) || L.slopeAt(x, z) > 32) continue;
      // (a few lilies may grow by the marshmallow, but never on its stick, bag or stand, nor in front of it)
      if (workDist(x, z, false) < 0.5 || eggDist(x, z) < 0.9 || mallowDist(x, z) < 1.0 || hidesWork(x, z, 0.4 * s, 0.85 * s, mallowView)) continue;
      if (spotHit(x, z, 0.2)) continue;
      out.lilies.push({ x, z, ry, s, v, light });
      take(x, z, 0.4 * s);
    }
  }

  // ---- glowing mushrooms: in the Old Mine along the walls' feet, and the shady corners at the inner walls' feet ----
  {
    const rng = new Rng(8401);
    // the mine: just inside and out of the mouth, along the foot of both walls (the floor's middle is the way in)
    const M = L.MINE;
    if (M) {
      const ax = M.back.x - M.mouth.x, az = M.back.z - M.mouth.z, len = Math.hypot(ax, az);
      const ux = ax / len, uz = az / len;
      for (let s = -2.4; s < len - 0.6; s += 0.95) {
        for (const side of [1, -1]) {
          if (!rng.chance(0.62)) continue;
          const off = M.hw * rng.float(0.7, 0.92);
          const x = M.mouth.x + ux * s + -uz * off * side + rng.float(-0.2, 0.2);
          const z = M.mouth.z + uz * s + ux * off * side + rng.float(-0.2, 0.2);
          if (spotHit(x, z, 0.1)) continue;
          if (workDist(x, z) < 0.5) continue;
          if (Math.abs(H(x, z) - M.floorY) > 0.35) continue;
          if (near(x, z, 0.3)) continue;
          out.mushrooms.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.15), v: rng.int(0, 2), light: rng.float(-0.04, 0.04), mine: true });
          take(x, z, 0.3);
        }
      }
    }
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 1.3, rng, accept: (x, z) => {
      const w = L.zones.mushrooms(x, z);
      if (w < 0.08) return false;
      return rng.next() < w * 0.75;
    } });
    for (const [x, z] of pts) {
      const v = rng.int(0, 2), s = rng.float(0.8, 1.15), ry = rng.float(0, TAU), light = rng.float(-0.04, 0.04);
      const k = kind(x, z);
      if (k === 'stone' || k === 'hot' || k === 'sulfur' || k === 'lava') continue;
      if (!clearOf(x, z, 0.3, 0.2, false, 0.02) || near(x, z, 0.32) || L.slopeAt(x, z) > 38) continue;
      if (workDist(x, z) < 0.5) continue;
      out.mushrooms.push({ x, z, ry, s, v, light });
      take(x, z, 0.32);
    }
    // clusters in the shade round the Old Mine's mouth and its terrace, under the Great Forge's cliff, the Lantern
    // Row's wall and the gully's walls (two to four each)
    const pockets = [[-38.5, -20.8], [-43, -14.8], [-35.2, -19.4], [-44.6, -21.8], [-36.4, -15.8], [-17, -37.5], [-3, -37], [-26, -22], [-14, -19], [16, -21], [-30, -14]];
    for (const [cx, cz] of pockets) {
      const n = rng.int(2, 4);
      for (let i = 0, made = 0; i < n * 4 && made < n; i++) {
        const a = rng.float(0, TAU), d = rng.float(0, 1.8);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const k = kind(x, z);
        if (k === 'stone' || k === 'hot' || k === 'sulfur' || k === 'lava') continue;
        if (!clearOf(x, z, 0.3, 0.15, false, 0.02) || near(x, z, 0.34) || L.slopeAt(x, z) > 40) continue;
        if (workDist(x, z) < 0.5) continue;
        out.mushrooms.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.85, 1.2), v: rng.int(0, 2), light: rng.float(-0.04, 0.04), mine: Math.hypot(x - S.mine.x, z - S.mine.z) < 9 });
        take(x, z, 0.34);
        made++;
      }
    }
    // a few at the trees' feet (the shade of a charred trunk)
    for (const t of out.trees) {
      if (!rng.chance(0.22)) continue;
      const a = rng.float(0, TAU), d = rng.float(0.7, 1.1);
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      if (!clearOf(x, z, 0.25, 0.2) || near(x, z, 0.25)) continue;
      if (workDist(x, z) < 0.5) continue;
      out.mushrooms.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.7, 0.95), v: rng.int(0, 2), light: 0 });
      take(x, z, 0.25);
    }
  }

  // ---- moss: on the old cooled flows near the quench pools (the damp), and round the pools' and the spring's lips ----
  {
    const rng = new Rng(8803);
    const Q = S.quench;
    const pools = Object.values(L.POOLS || {}).filter((p) => Number.isFinite(p?.x));
    const pts = spread({ x0: Q.x - 30, z0: Q.z - 26, x1: Q.x + 34, z1: Q.z + 32, r: 0.95, rng, accept: (x, z) => {
      const dq = Math.hypot(x - Q.x, z - Q.z);
      const flow = L.zones.flow(x, z) * (1 - smoothstep(10, 30, dq));
      let lip = 0;
      for (const p of pools) {
        const d = Math.hypot(x - p.x, z - p.z) - p.r;
        lip = Math.max(lip, 1 - smoothstep(1.3, 3.2, d));
      }
      const spr = L.SPRING ? 1 - smoothstep(0.9, 2.6, polyDist(x, z, L.SPRING.pts.map((p) => [p[0], p[1]]))) : 0;
      const w = Math.max(flow * 0.9, lip * 0.8, spr * 0.85) * smoothstep(0.35, 0.55, vnoise(x * 0.4 + 3, z * 0.4 - 1, 861) + 0.1);
      return w > 0.05 && rng.next() < w;
    } });
    for (const [x, z] of pts) {
      const k = kind(x, z);
      if (k === 'stone' || k === 'hot' || k === 'lava' || k === 'sulfur') continue;
      if (!clearOf(x, z, 0.3, 0.1, true) || near(x, z, 0.28) || L.slopeAt(x, z) > 36) continue;
      out.moss.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.25), v: rng.int(0, 1), light: rng.float(-0.04, 0.04) });
      take(x, z, 0.28);
    }
  }

  // ---- lichen: rust and ochre crusts on the steep basalt faces and crags (the inner walls, the crest), a few on the
  // scree's big blocks; turned to the face ----
  {
    const rng = new Rng(8609);
    const HEX = Math.PI / 3;
    for (const c of columns) {
      if (L.lavaDist(c.x, c.z) < 2) continue;
      const roll = rng.next(), roll2 = rng.next(), vroll = rng.next(), sroll = rng.next();
      // on a column's worn top: a small crust on fewer than one in five, about 0.15 to 0.3 m across, off the top's
      // centre and inside its worn inner hexagon, so it never covers a whole top (Nov 30, the terrain fixer). The
      // patch model (variant 0) reaches about 0.44 m at scale 1
      if (roll < 0.17) {
        const rad = 0.075 + 0.075 * sroll; // the patch's radius, 0.075 to 0.15 m
        const off = Math.max(0, Math.min(0.1, c.r * 0.62 - rad - 0.02));
        const oa = vroll * TAU * 3.1;
        out.lichen.push({ x: c.x + Math.cos(oa) * off, z: c.z + Math.sin(oa) * off, y: c.top - 0.045, ry: vroll * TAU, s: rad / 0.44, v: 0, light: (sroll - 0.5) * 0.08, nx: 0, ny: 1, nz: 0 });
      }
      // on its downhill face (the one the slope shows), part way down, where the face stands free
      if (roll2 < 0.2) {
        const n = L.normalAt(c.x, c.z, 0.6);
        const down = Math.atan2(n[2], n[0]);
        // the face normals point at k * 60 degrees - ry in the world
        const k = Math.round((down + c.ry) / HEX);
        const a = k * HEX - c.ry;
        const fx = Math.cos(a), fz = Math.sin(a);
        const ap = c.r * 0.866 + 0.012;
        const y = c.top - (0.3 + sroll * Math.min(1.4, Math.max(0.2, c.top - c.foot - 1.2)));
        const gx = c.x + fx * (ap + 0.5), gz = c.z + fz * (ap + 0.5);
        if (H(gx, gz) < y - 0.25 && !inSolid(gx, gz, -0.1)) {
          out.lichen.push({ x: c.x + fx * ap, z: c.z + fz * ap, y, ry: vroll * TAU, s: c.r * (0.6 + 0.35 * vroll) / 0.42, v: Math.floor(vroll * 2), light: (vroll - 0.5) * 0.08, nx: fx, ny: 0, nz: fz });
        }
      }
    }
    // the boulders' tops, on about one in three
    for (const b of boulders) {
      const roll = rng.next(), vroll = rng.next();
      if (roll > 0.36 || L.lavaDist(b.x, b.z) < 2) continue;
      const r = Math.min(b.s[0], b.s[2]);
      out.lichen.push({ x: b.x, z: b.z, y: b.y + b.s[1] * 0.86, ry: vroll * TAU, s: (r * 0.55) / 0.4, v: Math.floor(vroll * 2), light: (vroll - 0.5) * 0.08, nx: 0, ny: 1, nz: 0 });
    }
    const cell = 1.15;
    for (let z = B.z0; z < B.z1; z += cell) {
      for (let x = B.x0; x < B.x1; x += cell) {
        const px = x + rng.float(0, cell), pz = z + rng.float(0, cell);
        const roll = rng.next(), vroll = rng.next();
        if (roll > 0.85 || L.edgeDist(px, pz) < 1.2) continue;
        if (L.slopeAt(px, pz) < 29) continue;
        const w = Math.max(L.zones.lichen(px, pz), L.zones.basalt(px, pz) * 0.35 * smoothstep(0.55, 0.72, vnoise(px * 0.35 + 7, pz * 0.35, 863)));
        if (w < 0.04 || roll > w * 0.85) continue;
        const k = kind(px, pz);
        if (k !== 'rock' && k !== 'scree') continue;
        if (L.reserved(px, pz, 0.1) || L.edgeDist(px, pz) < 1.2) continue;
        if (L.lavaDist(px, pz) < 2.5) continue;
        if (inSolid(px, pz, 0.4)) continue;
        const n = L.normalAt(px, pz, 0.35);
        out.lichen.push({ x: px, z: pz, ry: vroll * TAU, s: 0.8 + 0.5 * (roll / Math.max(w, 1e-3)), v: Math.floor(vroll * 2), light: (vroll - 0.5) * 0.08, nx: n[0], ny: n[1], nz: n[2] });
      }
    }
  }

  // ---- ash grass: tufts on the open ash slopes, in streaks across the wind, thicker in the hollows and round the
  // trees and shrubs; none in town ----
  {
    const rng = new Rng(8503);
    const cell = 0.62;
    for (let z = B.z0; z < B.z1; z += cell) {
      for (let x = B.x0; x < B.x1; x += cell) {
        const px = x + rng.float(0, cell), pz = z + rng.float(0, cell);
        const roll = rng.next(), vroll = rng.next();
        if (roll > 0.72 || L.edgeDist(px, pz) < 1.4) continue;
        const u = px * WIND_DIR.x + pz * WIND_DIR.z, vv = -px * WIND_DIR.z + pz * WIND_DIR.x;
        const streak = smoothstep(0.5, 0.7, vnoise(u * 0.22 + 5, vv * 0.8, 867) * 0.7 + vnoise(px * 0.5, pz * 0.5 + 3, 869) * 0.3);
        const patch = smoothstep(0.42, 0.66, fbm(px * 0.12 + 5, pz * 0.12, 2, 871));
        if (roll > 0.015 + 0.16 * streak + 0.5 * patch * patch) continue;
        const sl = L.slopeAt(px, pz);
        if (sl > 40) continue;
        const town = L.zones.town(px, pz);
        if (town > 0.95) continue;
        // (the ground kind stands in for the plan's ash and cinder zones: one ground query per tuft, not three)
        const k = kind(px, pz);
        if (k !== 'ash' && k !== 'cinder' && k !== 'scree') continue;
        const ash = (k === 'ash' ? 1 : k === 'scree' ? 0.35 : 0.12) * (1 - smoothstep(32, 42, sl));
        const outer = smoothstep(-2, 3, L.craterDist(px, pz));
        let p = ash * (0.015 + 0.16 * streak * smoothstep(6, 18, sl) + 0.5 * patch * patch) * (0.5 + 0.5 * outer) * (1 - smoothstep(32, 40, sl));
        p *= 1 - town;
        if (p < 0.008 || roll > p) continue;
        if (L.reserved(px, pz, 0.15)) continue;
        if (near(px, pz, 0.18) || inSolid(px, pz, 0.1) || eggDist(px, pz) < 0.75) continue;
        out.tufts.push({ x: px, z: pz, v: Math.floor(vroll * 3), s: 0.8 + 0.45 * (roll / Math.max(p, 1e-3)), light: (vroll - 0.5) * 0.08 });
      }
    }
  }
  // (Lowlands, Nov 30) the crater's own dressing stays on the heart: what spread onto the lobes is dropped
  if (L.lobeAt) for (const k of Object.keys(out)) out[k] = out[k].filter((p) => L.lobeAt(p.x, p.z) === 'heart');
  // the Lowlands' plants (flora-lowlands.js), from their own zones and seeded streams
  planLowlands(L, T, H, { out, inSolid, near, take, kind }, { ashTrees: opts.ashTrees, lilyVariants: opts.lilyVariants });
  return out;
}

/**
 * Instancing batch (a copy of the Monastery's flora Batch): add(geom, mat, item, { tag, castShadow }); after
 * build(scene) each item has item._mesh and item._i, and setMatrix(item, sx, sy, sz, dy) rewrites one instance with its
 * own position and rotation (and its tilt: item.tx, item.tz) and a new scale.
 */
export class Batch {
  /**
   * (perf, Nov 30) opts.cell (metres, 0 off): a set heavier than opts.minTris whose items spread over more than one
   * cell is drawn as one InstancedMesh per cell (the camera culls what it cannot see), plus, unless its tag is in
   * opts.noWhole, the whole set as one more mesh drawn instead of the cells below ppu opts.far (engine/cells.js).
   * Every mesh of a set keeps the set's tag (byTag finds them all).
   */
  constructor(name, opts = {}) {
    this.name = name;
    this.sets = new Map();
    this.meshes = [];
    this.cell = opts.cell || 0;
    this.minTris = opts.minTris ?? 6000;
    this.far = opts.far ?? 5;
    this.noWhole = opts.noWhole || (() => false);
  }
  add(geom, mat, item, opts = {}) {
    const key = `${geom.uuid}|${mat.uuid}|${opts.castShadow === false ? 0 : 1}|${opts.tag || ''}`;
    let s = this.sets.get(key);
    if (!s) {
      s = { geom, mat, items: [], castShadow: opts.castShadow !== false, tag: opts.tag || '' };
      this.sets.set(key, s);
    }
    const rec = { ...item, _tag: opts.tag || '' };
    s.items.push(rec);
    return rec;
  }
  build(scene) {
    for (const s of this.sets.values()) {
      if (!s.items.length) continue;
      const gt = s.geom.index ? s.geom.index.count / 3 : s.geom.attributes.position.count / 3;
      if (this.cell > 0 && gt * s.items.length >= this.minTris) {
        const cells = new Map();
        for (const it of s.items) {
          const k = `${Math.floor(it.x / this.cell)}:${Math.floor(it.z / this.cell)}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(it);
        }
        if (cells.size > 1) {
          const parts = [...cells.values()].map((items) => this._mesh(scene, s, items, true));
          if (!this.noWhole(s.tag)) {
            const whole = this._mesh(scene, s, s.items, false);
            whole.name += ':whole';
            registerSplit(null, parts, whole, this.far);
          }
          continue;
        }
      }
      this._mesh(scene, s, s.items, true);
    }
    return this.meshes;
  }
  _mesh(scene, s, items, own) {
    {
      const mesh = new THREE.InstancedMesh(s.geom, s.mat, items.length);
      mesh.name = `flora:${this.name}${s.tag ? ':' + s.tag : ''}`;
      const useColor = s.items.some((it) => it.light !== undefined || it.blend !== undefined);
      const col = new THREE.Color();
      items.forEach((it, i) => {
        mesh.setMatrixAt(i, compose(it));
        if (useColor) mesh.setColorAt(i, col.setRGB(0.5 + (it.light ?? 0), it.blend ?? 0, 0));
        if (own) {
          it._mesh = mesh;
          it._i = i;
        }
      });
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      if (s.castShadow) mesh.layers.enable(LAYER_SHADOW);
      mesh.userData.floraTag = s.tag;
      scene.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    }
  }
  byTag(tag) {
    return this.meshes.filter((m) => m.userData.floraTag === tag || m.userData.floraTag.startsWith(tag + ':'));
  }
  /** rewrite one built item's instance (scale s * k, lowered by dy, tilted by item.tx / item.tz) */
  setMatrix(item, k = 1, dy = 0) {
    if (!item?._mesh) return;
    item._mesh.setMatrixAt(item._i, compose(item, k, dy));
    item._mesh.instanceMatrix.needsUpdate = true;
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
/**
 * an item's instance matrix: position, its quaternion (q) or turn (ry, with rx / rz), a tilt (tx, tz: radians
 * towards +x / +z in the world, about its foot), its own scale times k, lowered by dy; a shared Matrix4
 */
export function compose(it, k = 1, dy = 0) {
  const s = (it.s ?? 1) * k;
  if (it.q) _q.copy(it.q);
  else {
    _e.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0, 'YXZ');
    _q.setFromEuler(_e);
  }
  if (it.tx || it.tz) {
    // a tilt in the world: turn the up axis towards (tx, tz)
    _n.set(Math.sin(it.tx || 0), 1, Math.sin(it.tz || 0)).normalize();
    _q2.setFromUnitVectors(_up, _n);
    _q.premultiply(_q2);
  }
  _p.set(it.x, (it.y ?? 0) - dy, it.z);
  _s.set(s * (it.sx ?? 1), s * (it.sy ?? 1), s * (it.sz ?? 1));
  return _m.compose(_p, _q, _s);
}

/** the quaternion that turns a model's up (0, 1, 0) to the normal (nx, ny, nz) and spins it by ry about that normal */
export function faceQuat(nx, ny, nz, ry) {
  const q = new THREE.Quaternion().setFromAxisAngle(_up, ry);
  _n.set(nx, ny, nz).normalize();
  _q2.setFromUnitVectors(_up, _n);
  return q.premultiply(_q2);
}

export { baseHeight, lerp };
