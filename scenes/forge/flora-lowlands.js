import { Rng, fbm, vnoise, smoothstep, clamp, lerp } from '../../engine/noise.js';
import { spread } from '../homestead/flora-place.js';
import * as TL from './terrain-lowlands.js';

// Where the Lowlands' plants grow (flora module, DESIGN 12; docs/forge/notes/lowlands-ready.md). Called by planFlora
// after the crater's own dressing, which stays on the heart. Every lobe plants from its own zones:
//   - the Ashwood (zones.ashwood): the one living wood, tall trees with ember-red crowns, dense in the valley and
//     thinning to the edges; ferns on its floor (zones.litter), fire lilies in drifts along the warm stream, glowing
//     mushrooms in the trees' shade, moss round the hot spring and the stream's first run, a few red shrubs where the
//     wood opens out
//   - ash grass where the Ashbacks graze (zones.ashGrass: the Flats' edges, the Ashwood's open edge), very sparse hardy
//     tufts on the Flats' dunes (zones.dunes), none on the obsidian glass (zones.obsidian)
//   - roots of the Ashwood hanging through the Old Lava Tube's roof (terrain-lowlands.js planTubeRoof: the spans), most
//     of them at the skylights' rims where the camera sees them
//   - a few hardy plants clinging to the Glass Spire's spiral ledge (at the foot of its inner wall, now and then on the
//     outer lip)
// Kept clear: L.reserved (the lowland lots, paths, the tube, the stream and its pool, the lagoon, geysers, vents, the
// stones' ring, the mirror, the eggs, the spire's cone), the six new eggs' spots (1.5 m for anything taller than grass,
// and their view from az 45), the herd routes' line (2.4 m for trees and shrubs, 1 m for the small plants; the grass
// they graze may grow on it), the wyrms' roosts, the cranes, the barge, terrain's columns and boulders. Own seeded
// streams (8901 to 8999), so the planting on the heart is untouched by anything here.

const TAU = Math.PI * 2;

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
 * Plant the Lowlands into `out` (the plan's lists, plus out.ashTrees and out.roots). h: planFlora's helpers
 * { inSolid, near, take, kind }. opts.ashTrees: [{ crown, h }] the Ashwood tree variants' sizes.
 */
export function planLowlands(L, T, H, h, opts = {}) {
  const { inSolid, near, take } = h;
  const S = L.SITES;
  const Z = L.zones;
  if (!Z.lowland || !L.lobeAt) return;
  out_init(h.out);
  const out = h.out;

  // each lobe's bounds (a 2 m sweep of the land), so the spreads only walk the ground they plant
  const lobeB = {};
  {
    const B = L.BOUNDS;
    for (let z = B.z0; z <= B.z1; z += 2) {
      for (let x = B.x0; x <= B.x1; x += 2) {
        const k = L.lobeAt(x, z);
        if (!k || k === 'heart') continue;
        const b = lobeB[k] || (lobeB[k] = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
        b.x0 = Math.min(b.x0, x - 2); b.x1 = Math.max(b.x1, x + 2);
        b.z0 = Math.min(b.z0, z - 2); b.z1 = Math.max(b.z1, z + 2);
      }
    }
  }
  const union = (...ks) => {
    const r = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const k of ks) {
      const b = lobeB[k];
      if (!b) continue;
      r.x0 = Math.min(r.x0, b.x0); r.x1 = Math.max(r.x1, b.x1); r.z0 = Math.min(r.z0, b.z0); r.z1 = Math.max(r.z1, b.z1);
    }
    return r.x0 < r.x1 ? r : null;
  };

  // ---- what is kept clear ----
  const eggs = ['eggGeyser', 'eggMirror', 'eggBirthday', 'eggBottle', 'eggLighthouse', 'eggWyrm'].map((k) => S[k]).filter((e) => e && Number.isFinite(e.x));
  const eggD = (x, z) => eggs.reduce((m, e) => Math.min(m, Math.hypot(x - e.x, z - e.z)), Infinity);
  const spots = [];
  const addSpots = (list, r) => { for (const p of list || []) if (p) spots.push({ x: p[0] ?? p.x, z: p[1] ?? p.z, r }); };
  addSpots(S.geysers, 2.2);
  addSpots(S.emberVents, 2.0);
  addSpots(S.cranes, 1.6);
  addSpots(S.wyrmRoosts, 1.0);
  addSpots([S.mirror, S.barge, S.hotSpring].filter(Boolean), 2.0);
  if (S.standingStones) spots.push({ x: S.standingStones.x, z: S.standingStones.z, r: S.standingStones.r + 1.6 });
  const spotHit = (x, z, r) => spots.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r);
  const herd = (S.herdRoutes || []).map((rt) => (rt.loop ? [...rt.pts, rt.pts[0]] : rt.pts));
  const herdD = (x, z) => herd.reduce((m, pts) => Math.min(m, polyDist(x, z, pts)), Infinity);
  const streamPts = L.STREAM ? L.STREAM.pts.map(([x, z]) => [x, z]) : [];
  const pool = L.STREAM?.pool || null;
  const streamD = (x, z) => Math.min(streamPts.length > 1 ? polyDist(x, z, streamPts) : Infinity, pool ? Math.hypot(x - pool.x, z - pool.z) - pool.r : Infinity);
  /** is (x, z) clear for a plant reaching r metres; tall: taller than the grass (eggs 1.5 m, the herd's line 2.4 m) */
  const ok = (x, z, r, tall = true) => {
    if (L.reserved(x, z, 0.3 + r * 0.6)) return false;
    if (L.edgeDist(x, z) < 1.4 + r * 0.5) return false;
    if (eggD(x, z) < (tall ? 1.5 + r : 0.9)) return false;
    if (spotHit(x, z, tall ? r : 0)) return false;
    if (herd.length && herdD(x, z) < (tall ? 2.4 + r : 1.0)) return false;
    if (inSolid(x, z, Math.min(0.6, 0.1 + r * 0.3))) return false;
    if (L.lavaAt(x, z) !== null || L.waterDepthAt(x, z) > 0.02) return false;
    return true;
  };
  // what the camera must see from az 45 in the Lowlands: the eggs, the stones' ring, the woodcutter's hut's front, the
  // hot spring, and the Ashwood's track every 3 m (so the smith reads under the wood): a tree that would stand between
  // one of them and the camera is grown smaller, or not at all (screen metres as in planFlora)
  const SQ = Math.SQRT1_2;
  const view = [];
  const addView = (x, z, y0, hs) => {
    for (const dy of hs) view.push({ d: (x + z) * SQ, sx: (x - z) * SQ, sy: (y0 + dy) * 0.866 - (x + z) * SQ * 0.5 });
  };
  for (const e of eggs) addView(e.x, e.z, Number.isFinite(e.y) ? e.y : H(e.x, e.z), [0.3, 1.2]);
  if (S.standingStones) {
    const st = S.standingStones;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      addView(st.x + Math.cos(a) * st.r, st.z + Math.sin(a) * st.r, H(st.x + Math.cos(a) * st.r, st.z + Math.sin(a) * st.r), [0.5, 1.8]);
    }
  }
  if (S.woodcutter && L.toWorld) {
    for (const lx of [-1.5, 0, 1.5]) {
      const [x, z] = L.toWorld(S.woodcutter, lx, S.woodcutter.d / 2 + 0.8);
      addView(x, z, H(x, z), [0.4, 1.8]);
    }
  }
  if (S.hotSpring) addView(S.hotSpring.x, S.hotSpring.z, H(S.hotSpring.x, S.hotSpring.z), [0.3, 1.2]);
  for (const name of ['ashwoodWalk']) {
    const p = (L.PATHS || []).find((q) => q.name === name);
    if (!p) continue;
    let acc = 3;
    for (let i = 1; i < p.pts.length; i++) {
      const [ax, az, ay] = p.pts[i - 1], [bx, bz, by] = p.pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < len; s += 0.5) {
        acc += 0.5;
        if (acc < 3) continue;
        acc = 0;
        const t = s / len;
        addView(lerp(ax, bx, t), lerp(az, bz, t), lerp(ay ?? 0, by ?? 0, t), [0.3, 1.4]);
      }
    }
  }
  const hides = (x, z, R, Ht) => {
    const d = (x + z) * SQ, sx = (x - z) * SQ;
    const yb = H(x, z);
    const topSy = (yb + Ht) * 0.866 - d * 0.5, y0Sy = yb * 0.866 - d * 0.5;
    for (const p of view) {
      if (d < p.d + 0.3) continue;
      if (p.sy > topSy + 0.3 || p.sy < y0Sy - R * 0.4) continue;
      if (Math.abs(p.sx - sx) < R * 1.1 + 0.4) return true;
    }
    return false;
  };
  const lobeOf = (x, z) => L.lobeAt(x, z);

  // ---- the Ashwood's trees ----
  const AW = lobeB.ashwood;
  const sizes = opts.ashTrees || [];
  if (AW && sizes.length) {
    const rng = new Rng(8901);
    const pts = spread({ ...AW, r: 3.3, rng, accept: (x, z) => {
      const w = Z.ashwood(x, z);
      return w > 0.04 && rng.next() < 0.4 + 0.6 * w;
    } });
    for (const [x, z] of pts) {
      const w = Z.ashwood(x, z);
      // (look round 2, R2-FL1) three kinds mixed through the wood (tall and layered, spreading, broken with a snag)
      // at three sizes (young, grown, old: older where the wood is thickest), each a little taller or squatter
      const roll = rng.next();
      const v0 = roll < 0.4 ? 0 : roll < 0.72 ? 1 : 2;
      const size = clamp(w + rng.float(-0.5, 0.35), 0, 1);
      const s0 = size < 0.33 ? rng.float(0.68, 0.8) : size < 0.7 ? rng.float(0.88, 1.0) : rng.float(1.06, 1.18);
      const sy = rng.float(0.86, 1.16);
      const ry = rng.float(0, TAU), light = rng.float(-0.12, 0.05);
      if (L.slopeAt(x, z) > 30) continue;
      let fit = null;
      for (const v of [v0, (v0 + 1) % 3, (v0 + 2) % 3]) {
        for (const k of [1, 0.85, 0.72]) {
          const s = s0 * k;
          const reach = sizes[v].crown * s * 0.62;
          if (!ok(x, z, reach)) continue;
          if (near(x, z, Math.max(1.8, reach * 0.9))) continue;
          if (hides(x, z, sizes[v].crown * s, sizes[v].h * s * sy)) continue;
          fit = { v, s };
          break;
        }
        if (fit) break;
      }
      if (!fit) continue;
      out.ashTrees.push({ x, z, ry, s: fit.s, sy, v: fit.v, light });
      take(x, z, Math.max(1.4, sizes[fit.v].crown * fit.s * 0.5));
    }
  }

  // ---- red shrubs where the wood opens out (its edge, in thickets of two or three) ----
  if (AW) {
    const rng = new Rng(8911);
    const centres = spread({ ...AW, r: 7, rng, accept: (x, z) => {
      const w = Z.ashwood(x, z), g = Z.ashGrass(x, z);
      return w > 0.04 && w < 0.45 && g < 0.5 && rng.next() < 0.5;
    } });
    for (const [cx, cz] of centres) {
      const n = rng.int(2, 3);
      for (let i = 0, made = 0; i < n * 3 && made < n; i++) {
        const a = rng.float(0, TAU), d = made === 0 ? rng.float(0, 0.3) : rng.float(1.0, 1.9);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const v = rng.int(0, 2), s = rng.float(0.8, 1.15);
        const r = 0.8 * s;
        if (!ok(x, z, r * 0.7) || near(x, z, r * 0.6) || L.slopeAt(x, z) > 32 || hides(x, z, r, 0.9 * s)) continue;
        out.shrubs.push({ x, z, ry: rng.float(0, TAU), s, v, light: rng.float(-0.05, 0.04) });
        take(x, z, r * 0.6);
        made++;
      }
    }
  }

  // ---- ferns on the Ashwood's floor (clumps under the trees, thicker by the stream) ----
  if (AW) {
    const rng = new Rng(8921);
    const clump = (x, z) => smoothstep(0.48, 0.68, vnoise(x * 0.22 + 4, z * 0.22 - 7, 2061));
    const pts = spread({ ...AW, r: 1.05, rng, accept: (x, z) => {
      const c = clump(x, z);
      if (c <= 0) return false;
      const lit = Z.litter(x, z);
      if (lit <= 0.05) return false;
      const wet = streamPts.length ? 1 - smoothstep(1.5, 4, streamD(x, z)) : 0;
      return rng.next() < c * (Z.ashwood(x, z) * 0.75 + wet * 0.6);
    } });
    for (const [x, z] of pts) {
      const v = rng.int(0, 2), s = rng.float(0.85, 1.25), ry = rng.float(0, TAU), light = rng.float(-0.05, 0.04);
      if (!ok(x, z, 0.5 * s, false) || near(x, z, 0.5 * s) || L.slopeAt(x, z) > 36 || hides(x, z, 0.6 * s, 0.6 * s)) continue;
      out.ferns.push({ x, z, ry, s, v, light });
      take(x, z, 0.5 * s);
    }
  }

  // ---- fire lilies in drifts along the warm stream (and round the hot spring and the pool) ----
  if (streamPts.length) {
    const rng = new Rng(8931);
    const sb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const [x, z] of [...streamPts, ...(pool ? [[pool.x - pool.r, pool.z - pool.r], [pool.x + pool.r, pool.z + pool.r]] : [])]) {
      sb.x0 = Math.min(sb.x0, x - 6); sb.x1 = Math.max(sb.x1, x + 6); sb.z0 = Math.min(sb.z0, z - 6); sb.z1 = Math.max(sb.z1, z + 6);
    }
    const pts = spread({ ...sb, r: 0.95, rng, accept: (x, z) => {
      const d = streamD(x, z);
      const band = smoothstep(0.75, 1.3, d) * (1 - smoothstep(3.2, 5, d));
      if (band <= 0) return false;
      const drift = smoothstep(0.42, 0.62, vnoise(x * 0.16 + 9, z * 0.16 + 2, 2063));
      return rng.next() < band * drift * 1.4;
    } });
    for (const [x, z] of pts) {
      const v = rng.int(0, (opts.lilyVariants ?? 4) - 1), s = rng.float(0.85, 1.15), ry = rng.float(0, TAU), light = rng.float(-0.05, 0.05);
      if (!ok(x, z, 0.35 * s, false) || near(x, z, 0.38 * s) || L.slopeAt(x, z) > 30) continue;
      out.lilies.push({ x, z, ry, s, v, light });
      take(x, z, 0.38 * s);
    }
  }

  // ---- glowing mushrooms in the Ashwood's shade: at the trees' feet and where the wood is thickest ----
  if (AW) {
    const rng = new Rng(8941);
    for (const t of out.ashTrees) {
      if (!rng.chance(0.45)) continue;
      const n = rng.int(1, 2);
      for (let i = 0; i < n; i++) {
        const a = rng.float(0, TAU), d = rng.float(0.8, 1.6) * t.s;
        const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
        if (!ok(x, z, 0.3, false) || near(x, z, 0.3) || L.slopeAt(x, z) > 36) continue;
        out.mushrooms.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.15), v: rng.int(0, 2), light: rng.float(-0.04, 0.04) });
        take(x, z, 0.3);
      }
    }
    const pts = spread({ ...AW, r: 2.2, rng, accept: (x, z) => {
      const w = Z.ashwood(x, z);
      return w > 0.55 && rng.next() < (w - 0.5) * smoothstep(0.55, 0.7, vnoise(x * 0.3 - 2, z * 0.3 + 5, 2065)) * 1.6;
    } });
    for (const [x, z] of pts) {
      if (!ok(x, z, 0.3, false) || near(x, z, 0.32) || L.slopeAt(x, z) > 36) continue;
      out.mushrooms.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.2), v: rng.int(0, 2), light: rng.float(-0.04, 0.04) });
      take(x, z, 0.32);
    }
  }

  // ---- moss round the hot spring and along the warm stream's first run ----
  if (S.hotSpring) {
    const rng = new Rng(8951);
    const hs = S.hotSpring;
    const pts = spread({ x0: hs.x - 12, x1: hs.x + 4, z0: hs.z - 8, z1: hs.z + 8, r: 0.8, rng, accept: (x, z) => {
      const dh = Math.hypot(x - hs.x, z - hs.z);
      const ds = streamD(x, z);
      const w = Math.max(1 - smoothstep(2.5, 6.5, dh), (1 - smoothstep(1.6, 2.8, ds)) * smoothstep(0.6, 0.9, ds) * (1 - smoothstep(6, 12, dh)));
      return w > 0.05 && rng.next() < w * smoothstep(0.3, 0.5, vnoise(x * 0.5 + 1, z * 0.5, 2067) + 0.1);
    } });
    for (const [x, z] of pts) {
      if (!ok(x, z, 0.3, false) || near(x, z, 0.28) || L.slopeAt(x, z) > 38) continue;
      out.moss.push({ x, z, ry: rng.float(0, TAU), s: rng.float(0.85, 1.3), v: rng.int(0, 1), light: rng.float(-0.04, 0.04) });
      take(x, z, 0.28);
    }
  }

  // ---- ash grass: where the Ashbacks graze, very sparse on the dunes, none on the glass ----
  {
    const rng = new Rng(8961);
    const GB = union('flats', 'ashwood', 'spur', 'harbour');
    const cell = 0.62;
    if (GB) {
      for (let z = GB.z0; z < GB.z1; z += cell) {
        for (let x = GB.x0; x < GB.x1; x += cell) {
          const px = x + rng.float(0, cell), pz = z + rng.float(0, cell);
          const roll = rng.next(), vroll = rng.next();
          if (roll > 0.6) continue;
          const lob = lobeOf(px, pz);
          if (!lob || lob === 'heart' || lob === 'spire') continue;
          const patch = smoothstep(0.4, 0.66, fbm(px * 0.13 + 7, pz * 0.13 - 2, 2, 2069));
          let p = 0;
          const g = Z.ashGrass(px, pz);
          // (look round 2, R2-FL2: an even sprinkle) clumps of a metre or two with bare ash between, thick along the
          // herd's grazing lines and thin away from them
          if (g > 0.02) {
            const graze = 1 - smoothstep(3, 13, herdD(px, pz));
            const clump = smoothstep(0.4, 0.6, fbm(px * 0.55 + 3.3, pz * 0.55 - 5.1, 2, 2071));
            p = Math.min(0.6, g * (0.015 + clump * (0.18 + 0.9 * graze) * (0.55 + 0.45 * patch)) + 0.35 * clump * graze * graze);
          }
          else {
            const dn = Z.dunes(px, pz);
            if (dn > 0.1) p = dn * 0.018 * (0.3 + patch);
          }
          if (p < 0.004 || roll > p) continue;
          if (Z.obsidian(px, pz) > 0.25) continue;
          if (S.standingStones && Math.hypot(px - S.standingStones.x, pz - S.standingStones.z) < S.standingStones.r + 1.5) continue; // (R2-P2) the stones' trampled disc
          if (L.slopeAt(px, pz) > 36) continue;
          if (L.reserved(px, pz, 0.15) || L.edgeDist(px, pz) < 1.3 || eggD(px, pz) < 0.75 || inSolid(px, pz, 0.1)) continue;
          if (near(px, pz, 0.18)) continue;
          out.tufts.push({ x: px, z: pz, v: Math.floor(vroll * 3), s: 0.72 + 0.6 * (1 - roll / Math.max(p, 1e-3)) * Math.min(1, p * 3), light: (vroll - 0.5) * 0.1 });
        }
      }
    }
  }

  // ---- roots of the Ashwood through the Old Lava Tube's roof ----
  if (L.TUBE) {
    const rng = new Rng(8971);
    const Tb = L.TUBE;
    const P2 = Tb.pts.map(([x, z]) => [x, z]);
    let spans = [];
    // (Nov 30, look round 2: the terrain fixer's R2-T3 made the roof one half-pipe, TUBE_ROOF, and hangs its own roots
    // through the skylights; flora keeps its curtains at the roof's two ends and along its flanks)
    try {
      spans = TL.planTubeRoof ? TL.planTubeRoof() : TL.TUBE_ROOF ? [{ s0: TL.TUBE_ROOF.s0, s1: TL.TUBE_ROOF.s1 }] : [];
    } catch {
      spans = [];
    }
    const W = Tb.hw + 0.35;
    const at = (s, u) => {
      const p = L.pointAlong(Tb.pts, s);
      const q = L.nearestOnPolyline(P2, p[0], p[1]);
      const nx = -q.dz, nz = q.dx;
      return { x: p[0] + nx * u * W, z: p[1] + nz * u * W, y: p[2] + Tb.h - u * u * 1.1 };
    };
    for (const sp of spans) {
      // at both rims (where the skylights let the light in) a curtain of three to five, along the span a few more
      for (const [s0, n] of [[sp.s0 + 0.35, rng.int(3, 5)], [sp.s1 - 0.35, rng.int(3, 5)]]) {
        for (let i = 0; i < n; i++) {
          const u = rng.float(-0.8, 0.8);
          const p = at(clamp(s0 + rng.float(-0.25, 0.25), sp.s0, sp.s1), u);
          out.roots.push({ x: p.x, y: p.y + 0.04, z: p.z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.2), v: rng.int(0, 2), light: rng.float(-0.04, 0.04) });
        }
      }
      for (let s = sp.s0 + 1.2; s < sp.s1 - 1.2; s += rng.float(1.1, 1.8)) {
        const u = rng.chance(0.5) ? rng.float(0.45, 0.85) : -rng.float(0.45, 0.85);
        const p = at(s, u);
        out.roots.push({ x: p.x, y: p.y + 0.04, z: p.z, ry: rng.float(0, TAU), s: rng.float(0.7, 1.05), v: rng.int(0, 2), light: rng.float(-0.04, 0.04) });
      }
    }
    // through the skylights: roots hanging over the far wall's lip into the open stretches (the wall that faces the
    // camera at az 45), where the spur stands over the tube
    const len = L.polylineLength(Tb.pts);
    const covered = (s) => spans.some((sp) => s > sp.s0 - 0.3 && s < sp.s1 + 0.3);
    for (let s = 0.8; s < len - 0.8; s += rng.float(0.9, 1.6)) {
      if (covered(s)) continue;
      const p = L.pointAlong(Tb.pts, s);
      const q = L.nearestOnPolyline(P2, p[0], p[1]);
      let nx = -q.dz, nz = q.dx;
      // the far side: away from the camera (az 45 looks along -x, -z)
      if (nx + nz > 0) { nx = -nx; nz = -nz; }
      const side = rng.chance(0.8) ? 1 : -1;
      const ex = p[0] + nx * side * (Tb.hw + 0.15), ez = p[1] + nz * side * (Tb.hw + 0.15);
      const lip = H(p[0] + nx * side * (Tb.hw + 0.6), p[1] + nz * side * (Tb.hw + 0.6));
      if (lip < p[2] + 1.6) continue; // no wall to hang from
      out.roots.push({ x: ex, y: Math.min(lip, p[2] + Tb.h + 0.6) - 0.05, z: ez, ry: rng.float(0, TAU), s: rng.float(0.85, 1.25), v: rng.int(0, 2), light: rng.float(-0.04, 0.04) });
    }
  }

  // ---- hardy plants clinging to the Glass Spire's spiral ledge ----
  {
    const sp = (L.PATHS || []).find((q) => q.name === 'spiral');
    const SP = L.SPIRE;
    if (sp && SP) {
      const rng = new Rng(8981);
      const roosts = (S.wyrmRoosts || []).map(([x, z]) => ({ x, z }));
      const n = sp.pts.length;
      for (let i = 2; i < n - 3; i++) {
        if (!rng.chance(0.6)) continue;
        const [x, z, y] = sp.pts[i];
        const dx = SP.x - x, dz = SP.z - z, l = Math.hypot(dx, dz) || 1;
        const inner = rng.chance(0.75);
        const off = (sp.w ?? 0.85) + (inner ? 0.22 : 0.12);
        const px = x + (dx / l) * off * (inner ? 1 : -1), pz = z + (dz / l) * off * (inner ? 1 : -1);
        if (eggD(px, pz) < 1.5 && Math.abs((S.eggWyrm?.y ?? 99) - y) < 2) continue;
        if (roosts.some((r) => Math.hypot(px - r.x, pz - r.z) < 1.0)) continue;
        const kind = inner ? rng.pick(['tuft', 'tuft', 'fern', 'shrub']) : 'tuft';
        const item = { x: px, z: pz, y: y - 0.03, ry: rng.float(0, TAU), light: rng.float(-0.04, 0.04), noCol: true, spire: true };
        if (kind === 'tuft') out.tufts.push({ ...item, v: rng.int(0, 2), s: rng.float(0.95, 1.25) });
        else if (kind === 'fern') out.ferns.push({ ...item, v: 0, s: rng.float(0.55, 0.75) });
        else out.shrubs.push({ ...item, v: 0, s: rng.float(0.55, 0.75) });
      }
    }
  }

  // every Lowlands item knows its lobe (flora.js draws one mesh per model and lobe, culled with its bounds)
  for (const k of Object.keys(out)) {
    for (const p of out[k]) if (!p.lobe) p.lobe = lobeOf(p.x, p.z) || 'heart';
  }
}

function out_init(out) {
  if (!out.ashTrees) out.ashTrees = [];
  if (!out.roots) out.roots = [];
}

export { lerp };
