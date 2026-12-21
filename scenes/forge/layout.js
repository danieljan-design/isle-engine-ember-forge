// The Ember Forge plan (world four, docs/forge/DESIGN.md section 2). Every module places things from here, so the
// terrain, lava, buildings, props, plants, folk, creatures and the smith all agree on where everything is.
// Node-runnable (no three.js): `import('./scenes/forge/layout.js')`.
//
// Units are metres. +x east, +z south, +y up. The default camera looks from the south-east (az 45). The volcano's
// crater is breached on its south-east side, so the caldera opens towards that camera and its inner walls stack up
// the screen behind the town:
//
//   front (south-east, y 0):     the Breach Gate between two black shoulders, the Gate Bridge, the Lava Fall
//   crater floor (y 1 to 4):     Cinder Square (the lower town), the lava river south of it, the Lava Lake (west)
//   east inner wall (y 7):       the Quench Pools terrace
//   north inner wall (y 11-13):  the Lantern Row, the upper town's terrace street
//   west inner wall (y 14):      the Old Mine
//   north wall (y 18):           the Great Forge, carved into the cliff under the summit
//   the rim (north-west, y 34):  the Summit Vent
//   outside the cone:            the Outer Slopes (ash, old flows, cinder cones), the north-west lava fall
//
// Rotations (`ry`) are three.js rotation.y: local +z (a building's front, its door side) faces world (sin ry, cos ry).
// ry 0 faces south, PI / 2 east, -PI / 2 west, PI / 4 south-east. world.addCollider boxes rotate the other way
// (world.move turns by -ry), so pass `ry: -site.ry` for a rotated box.
//
// Heights come from one analytic function (a low field under everything, the crater's crest ring with its inner
// walls and outer slopes, basalt ledges on the walls, terraces cut and filled at their levels, the vent cone, the
// lake, the rivers, the gully, the pools and the mine carved), sampled into a 0.5 m grid, then every route is graded
// into it as a bench and the rails are cut in (L.height is a fast bilinear lookup of that grid).

import { fbm, ridged, vnoise, hash2, smoothstep, lerp, clamp } from '../../engine/noise.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------
// small geometry helpers (exported: other modules use the same ones)

/** a point in a site's local frame (three.js rotation.y convention): [lx, lz] */
export function toLocal(s, x, z) {
  const c = Math.cos(s.ry || 0), sn = Math.sin(s.ry || 0);
  const dx = x - s.x, dz = z - s.z;
  return [dx * c - dz * sn, dx * sn + dz * c];
}
/** a site's local point in world space: [x, z] */
export function toWorld(s, lx, lz) {
  const c = Math.cos(s.ry || 0), sn = Math.sin(s.ry || 0);
  return [s.x + lx * c + lz * sn, s.z - lx * sn + lz * c];
}
/** signed distance to a site's footprint rectangle (w along local x, d along local z; negative inside) */
export function rectDist(s, x, z, round = 0) {
  const [lx, lz] = toLocal(s, x, z);
  const qx = Math.abs(lx) - s.w / 2 + round, qz = Math.abs(lz) - s.d / 2 + round;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - round;
}
/** nearest point on a polyline ([[x, z, ...], ...]): { d, i (segment), t (0..1 in segment), s (metres along), x, z, dx, dz } */
export function nearestOnPolyline(pts, x, z) {
  let best = { d: Infinity, i: 0, t: 0, s: 0, x: 0, z: 0, dx: 1, dz: 0 };
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1];
    const bx = pts[i + 1][0], bz = pts[i + 1][1];
    const vx = bx - ax, vz = bz - az;
    const len2 = vx * vx + vz * vz;
    const len = Math.sqrt(len2) || 1e-9;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (len2 || 1e-9), 0, 1);
    const px = ax + vx * t, pz = az + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, i, t, s: acc + len * t, x: px, z: pz, dx: vx / len, dz: vz / len };
    acc += len;
  }
  return best;
}
export function polylineLength(pts) {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return s;
}
/** the point at arc length s along a polyline: [x, z, y?] (y interpolated when the points carry one) */
export function pointAlong(pts, s) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= acc + l || i === pts.length - 2) {
      const t = clamp((s - acc) / (l || 1e-9));
      const out = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
      if (a.length > 2) out.push(lerp(a[2], b[2], t));
      return out;
    }
    acc += l;
  }
  return pts[pts.length - 1].slice();
}
/** smooth max / min (k: the blend width in metres) */
export function smax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}
export function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** a Catmull-Rom through control points, resampled every `step` metres: [[x, z], ...] */
function spline(C, step = 0.6) {
  const fine = [];
  for (let i = 0; i < C.length - 1; i++) {
    const p0 = C[Math.max(0, i - 1)], p1 = C[i], p2 = C[i + 1], p3 = C[Math.min(C.length - 1, i + 2)];
    for (let k = 0; k < 12; k++) {
      const t = k / 12, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      fine.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  fine.push([C[C.length - 1][0], C[C.length - 1][1]]);
  const out = [[fine[0][0], fine[0][1]]];
  let acc = 0;
  for (let i = 1; i < fine.length; i++) {
    acc += Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]);
    if (acc >= step || i === fine.length - 1) {
      out.push([+fine[i][0].toFixed(3), +fine[i][1].toFixed(3)]);
      acc = 0;
    }
  }
  return out;
}
/** a smooth cyclic table lookup: rows [angleDeg, ...values], returns the values at aDeg */
function cyclic(table, aDeg) {
  const a = ((aDeg % 360) + 360) % 360;
  const n = table.length;
  for (let i = 0; i < n; i++) {
    const r0 = table[i];
    const r1 = table[(i + 1) % n];
    const a0 = r0[0], a1 = i === n - 1 ? r1[0] + 360 : r1[0];
    const aa = a < a0 ? a + 360 : a;
    if (aa >= a0 && aa < a1) {
      const t = (aa - a0) / (a1 - a0);
      const s = t * t * (3 - 2 * t);
      const out = [];
      for (let k = 1; k < r0.length; k++) out.push(lerp(r0[k], r1[k], s));
      return out;
    }
  }
  return table[0].slice(1);
}

// ---------------------------------------------------------------------------------------------
// island outline: a ragged rim round a centre a little north-west of the origin

export const CENTRE = { x: -2, z: -4 };
// rim radius at control angles (degrees, atan2(z - cz, x - cx): 0 east, 90 south, 180 west, 270 north)
// (look round 1, T1: the rim bulges out about 6 m round the vent cone, 216 to 250 degrees, so the taller cone has a
// skirt down to the lip instead of standing on a pillar of the rim's wall)
const RIM_CTRL = [
  [0, 61.5], [32, 63.5], [58, 59.5], [90, 57.5], [125, 59.5], [160, 62.5], [200, 64.5], [216, 68], [233, 71.5], [250, 66.5], [266, 60.5], [290, 58.5], [320, 60], [345, 61],
];
/** radius of the crater island's own edge (the heart) at angle a (radians, atan2(z - CENTRE.z, x - CENTRE.x)) */
export function heartRadius(a) {
  const ca = Math.cos(a), sa = Math.sin(a);
  const n = fbm(ca * 1.9 + 4, sa * 1.9 + 4, 3, 877) - 0.5;
  const rag = vnoise(ca * 11 + 2, sa * 11 - 3, 879) - 0.5;
  return cyclic(RIM_CTRL, a / DEG)[0] + n * 5 + rag * 1.5;
}
/** metres from (x, z) to the heart's edge (the crater island before the Lowlands), positive inside */
export function heartDist(x, z) {
  const dx = x - CENTRE.x, dz = z - CENTRE.z;
  return heartRadius(Math.atan2(dz, dx)) - Math.hypot(dx, dz);
}
/** the heart's edge point at angle a: [x, z] */
export function heartPoint(a) {
  const r = heartRadius(a);
  return [CENTRE.x + Math.cos(a) * r, CENTRE.z + Math.sin(a) * r];
}
/** the heart's outward normal at angle a: [nx, nz] */
export function heartNormal(a) {
  const e = 0.01;
  const [x1, z1] = heartPoint(a + e), [x0, z0] = heartPoint(a - e);
  let tx = x1 - x0, tz = z1 - z0;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl; tz /= tl;
  let nx = tz, nz = -tx;
  const [x, z] = heartPoint(a);
  if (nx * (x - CENTRE.x) + nz * (z - CENTRE.z) < 0) { nx = -nx; nz = -nz; }
  return [nx, nz];
}

// ---------------------------------------------------------------------------------------------
// the Lowlands (DESIGN 12, Nov 30): the crater island is the high heart of a ragged, lopsided land; three lower lobes
// reach out from it (the Obsidian Flats south and south-east under the Breach Gate, the Lava Harbour east under the
// main fall, the Ashwood west and south-west), a rock spur between the Flats and the Ashwood carries the Old Lava Tube,
// and the Glass Spire stands on its own islet off the far west. The land's edge is still a ring round CENTRE (every
// lobe is a bulge of it, so the rim's wall, the bounds and every edge query work as before); the islet is a second ring.
// LAND_CTRL: [angle, radius] of the lobes (0 where the heart's own edge is the land's edge).
const LAND_CTRL = [
  [0, 70], [10, 92], [22, 103], [34, 97], [42, 82], [50, 84], [60, 100], [72, 112], [86, 114], [98, 104],
  [108, 96], [118, 96], [128, 98], [142, 104], [156, 106], [170, 104], [184, 96], [196, 84], [206, 70], [214, 0],
  [340, 0], [352, 60],
];
/** the land's edge radius at angle a: the heart's edge or a lobe's, whichever reaches further */
export function rimRadius(a) {
  const h = heartRadius(a);
  const lob = cyclic(LAND_CTRL, a / DEG)[0];
  if (lob < h - 4) return h;
  const ca = Math.cos(a), sa = Math.sin(a);
  // the lobes' edges are raggeder than the heart's: bays and headlands every 10 to 20 m
  const n = (fbm(ca * 3.1 + 7, sa * 3.1 - 2, 3, 2001) - 0.5) * 11 + (vnoise(ca * 17 + 1, sa * 17 + 5, 2003) - 0.5) * 2.4;
  return smax(h, lob + n, 6);
}
/** the Glass Spire's islet: its centre, its edge radius (wobbly) */
// (look round 2, R2-T5: `p` the profile's power: over 1 the cone is concave, a spike rising off a flared skirt instead
// of a silo; terrain stands obsidian shards on it)
export const SPIRE = { x: -124, z: 4, r: 10.5, foot: -11.5, top: 9, platform: 2.8, coneR: 7.6, p: 1.25 };
export function isletRadius(a) {
  const ca = Math.cos(a), sa = Math.sin(a);
  return SPIRE.r + (fbm(ca * 2.2 + 3, sa * 2.2, 3, 2005) - 0.5) * 3.2 + (vnoise(ca * 9, sa * 9 + 2, 2007) - 0.5) * 1.2;
}
/** metres from (x, z) to the islet's edge, positive inside */
export function isletDist(x, z) {
  const dx = x - SPIRE.x, dz = z - SPIRE.z;
  return isletRadius(Math.atan2(dz, dx)) - Math.hypot(dx, dz);
}
/** (look round 3, R3-T3) the main land's own ground inside the spire islet's box (the Ashwood's west edge, by the chain
 * bridge): the box no longer claims it, so its straight east side (x -102) cuts no step across the Ashwood; the land
 * keeps its ground up to its own wandering rim */
function mainlandInBox(x, z) {
  const dx = x - CENTRE.x, dz = z - CENTRE.z;
  return rimRadius(Math.atan2(dz, dx)) - Math.hypot(dx, dz) > -1.5 && isletDist(x, z) < -1.5;
}
/** the spire islet's ground: its box round SPIRE, less the main land's ground inside it */
export function inSpireBox(x, z) {
  return Math.abs(x - SPIRE.x) < 22 && Math.abs(z - SPIRE.z) < 22 && !mainlandInBox(x, z);
}
/** the spire's strip (the box's x range at any z), less the main land's ground inside the box */
export function inSpireStrip(x, z) {
  return Math.abs(x - SPIRE.x) < 22 && !(Math.abs(z - SPIRE.z) < 22 && mainlandInBox(x, z));
}
/** metres from (x, z) to the land's edge (the main land or the spire's islet), positive inside */
export function edgeDist(x, z) {
  const dx = x - CENTRE.x, dz = z - CENTRE.z;
  const m = rimRadius(Math.atan2(dz, dx)) - Math.hypot(dx, dz);
  return Math.abs(x - SPIRE.x) < 20 && Math.abs(z - SPIRE.z) < 20 ? Math.max(m, isletDist(x, z)) : m;
}
/** the main land's rim point at angle a: [x, z] */
export function rimPoint(a) {
  const r = rimRadius(a);
  return [CENTRE.x + Math.cos(a) * r, CENTRE.z + Math.sin(a) * r];
}
/** the main land's rim as a closed polygon [[x, z], ...] (n points, going round from the east through the south) */
export function rimPolygon(n = 360) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(rimPoint((i / n) * TAU));
  return out;
}
/** the islet's rim point at angle a (round SPIRE): [x, z] */
export function isletPoint(a) {
  const r = isletRadius(a);
  return [SPIRE.x + Math.cos(a) * r, SPIRE.z + Math.sin(a) * r];
}
/** the main land's outward normal at angle a: [nx, nz] */
export function rimNormal(a) {
  const e = 0.01;
  const [x1, z1] = rimPoint(a + e), [x0, z0] = rimPoint(a - e);
  let tx = x1 - x0, tz = z1 - z0;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl; tz /= tl;
  let nx = tz, nz = -tx;
  const [x, z] = rimPoint(a);
  if (nx * (x - CENTRE.x) + nz * (z - CENTRE.z) < 0) { nx = -nx; nz = -nz; }
  return [nx, nz];
}
/** which lobe (or 'heart', 'spire', null off the land) holds (x, z) */
export function lobeAt(x, z) {
  if (edgeDist(x, z) < 0) return null;
  if (isletDist(x, z) > -2 && Math.abs(x - SPIRE.x) < 20) return 'spire';
  if (heartDist(x, z) > 0) return 'heart';
  const a = ((Math.atan2(z - CENTRE.z, x - CENTRE.x) / DEG) % 360 + 360) % 360;
  if (a < 46 || a > 340) return 'harbour';
  if (a < 106) return 'flats';
  if (a < 126) return 'spur';
  return 'ashwood';
}

// ---------------------------------------------------------------------------------------------
// the crater: a crest ring round CRATER (a horseshoe: highest at the Summit Vent in the north-west, low shoulders
// either side of the breach in the south-east). Angles are atan2(z - CRATER.z, x - CRATER.x) in degrees (0 east,
// 90 south, 180 west, 270 north). Each row: [angle, crest radius, crest height, inner slope (metres down per metre in),
// crown (look round 1: metres the crest stands over the old table; it fades out over the top CROWN metres of the
// inner wall, so every terrace, route and stair below keeps its level), lip (the outer slope's foot at the rim)]
//
// (Nov 29, look round 1, T1) The island read as a dish: the crest a low even ring a few metres over a high outer
// apron, the rim's wall a tall drum under it. Now the north-west, north and north-east crest stands 5 to 9.5 m higher
// (a steep crown of basalt over the inner walls), the outer slopes fall concave (steep under the crest, easing to
// about 15 degrees at the lip) down to a lip 8 to 12 m lower than before, and the vent cone stands 8 m higher on a
// broad foot. The switchback's top leg and the summit platform keep the old crest (crown 0.5 to 1.5 there).

export const CRATER = { x: -6, z: -8 };
const CROWN = 9;
const CREST_CTRL = [
  [0, 42, 13.0, 0.9, 1.5, 4],
  [18, 45, 11.0, 0.85, 1, 2],
  [31, 47.5, 10, 0.85, 0, 0],
  [38.5, 49, -4, 0.8, 0, -2],
  [52, 49.5, -4, 0.8, 0, -2],
  [59, 49, 9, 0.8, 0, 0],
  [72, 46.5, 12.5, 0.78, 0, 4],
  [95, 44, 14.5, 0.8, 0.5, 5],
  [125, 42, 18.5, 0.9, 1.5, 7],
  [155, 41.5, 22, 1.0, 3.5, 8],
  [180, 41.5, 25, 1.05, 5, 8.5],
  [205, 41, 27.5, 1.0, 5, 9.5],
  [220, 40.5, 32.0, 0.95, 1.5, 11],
  [230, 41, 35.0, 0.9, 0.5, 12],
  [244, 40.5, 33.5, 0.82, 1.5, 12],
  [262, 41, 31, 0.7, 8, 12],
  [285, 41.5, 27.5, 0.62, 9.5, 11],
  [310, 43, 22.5, 0.7, 8, 9],
  [335, 43, 18.5, 0.85, 5, 6],
];
/** the crest at angle a (radians from CRATER): { r, y, k, crown, lip } (radius, height with its crags and crown, inner slope, the crown's share of y, the outer slope's foot) */
export function crestAt(a) {
  const [r0, y0, k, crown, lip] = cyclic(CREST_CTRL, a / DEG);
  const ca = Math.cos(a), sa = Math.sin(a);
  const r = r0 + (fbm(ca * 2.4 + 3, sa * 2.4 - 1, 3, 701) - 0.5) * 3.2;
  // crags along the crest (the breach keeps none: its floor is the road); the crown's crags stand a little taller
  const crag = (ridged(ca * 9 + 1, sa * 9 + 4, 3, 703) - 0.45) * (2.6 + crown * 0.18) + (vnoise(ca * 31, sa * 31, 705) - 0.5) * 0.9;
  const y = y0 + crown + crag * smoothstep(0, 6, y0);
  return { r, y, k, crown, lip };
}
/** the crest point at angle a: [x, z, y] */
export function crestPoint(a) {
  const c = crestAt(a);
  return [CRATER.x + Math.cos(a) * c.r, CRATER.z + Math.sin(a) * c.r, c.y];
}
/** metres from (x, z) to the crest line, negative inside the crater */
export function craterDist(x, z) {
  const dx = x - CRATER.x, dz = z - CRATER.z;
  return Math.hypot(dx, dz) - crestAt(Math.atan2(dz, dx)).r;
}
/** the angle (degrees, 0..360) of (x, z) round the crater */
export function craterAngle(x, z) {
  return (((Math.atan2(z - CRATER.z, x - CRATER.x) / DEG) % 360) + 360) % 360;
}

/** the point at angle aDeg (degrees) and radius r round the crater: [x, z] */
export function craterPoint(aDeg, r) {
  return [+(CRATER.x + Math.cos(aDeg * DEG) * r).toFixed(2), +(CRATER.z + Math.sin(aDeg * DEG) * r).toFixed(2)];
}
const CP = (aDeg, r, y) => [...craterPoint(aDeg, r), y];

// ---------------------------------------------------------------------------------------------
// the Quench Pools' sightline from the default camera (az 45, 30 degrees up). The terrace sits on the east inner wall,
// so from the south-east the east crest stood in front of it. In a band as wide on screen as the terrace's contents
// (u, the screen's horizontal at az 45: (x - z) / sqrt 2; v, towards the camera: (x + z) / sqrt 2), the ground in front
// of the pools never stands over a plane rising 0.52 m per metre (the view rises 0.577) from y 7.02 at v 19.5: a broad
// notch in the east crest. sightCap(x, z) is that height (Infinity outside the band); the columns, trees and rocks keep
// under it (reserved).

export const QUENCH_VIEW = { az: 45, u0: 22.8, u1: 37.8, fade: 2.6, v0: 19.5, y0: 7.02, k: 0.52 };
// (Nov 29, look round 1, T9) the Lava Lake from az 315 (the camera to the south-west): the west and south-west crest
// stood in front of the lake, the causeway, the islet and the tortoise. A second notch, in the south-west crest: in the
// band the lake's middle, the islet and the causeway cover on screen at az 315 (u = (x + z) / sqrt 2, v = (z - x) /
// sqrt 2 towards that camera), the ground keeps under a plane rising 0.52 m per metre from just over the lava behind
// the tortoise. The crest there comes down about 7 m (a saddle the Ashwood side can join later).
export const LAKE_VIEW = { az: 315, u0: -18, u1: -4, fade: 7, rise: 0.9, v0: 15.5, y0: 0.6, k: 0.52 };
/** a view's screen axes at its azimuth: u across, v towards the camera */
function viewUV(az, x, z) {
  const sa = Math.sin(az * DEG), ca = Math.cos(az * DEG);
  return [x * ca - z * sa, x * sa + z * ca];
}
function capOf(Q, x, z) {
  const [u, v] = viewUV(Q.az, x, z);
  if (v < Q.v0 || v > 48 || u < Q.u0 - Q.fade || u > Q.u1 + Q.fade) return Infinity;
  const side = Math.max(Q.u0 - u, u - Q.u1, 0) / Q.fade; // 0 in the band, 1 at its edge
  // the notch's sides: a cliff (Quench) or a broad saddle rising `rise` metres per metre across (the lake)
  return Q.y0 + Q.k * (v - Q.v0) + (Q.rise ? Math.max(Q.u0 - u, u - Q.u1, 0) ** 1.3 * Q.rise : smoothstep(0, 1, side) * 10);
}
/** the sight notches' height at (x, z): the Quench Pools' from az 45, the Lava Lake's from az 315 (Infinity outside) */
export function sightCap(x, z) {
  return Math.min(capOf(QUENCH_VIEW, x, z), capOf(LAKE_VIEW, x, z));
}

// ---------------------------------------------------------------------------------------------
// the Lantern Row's street frame (the terrace street runs west-south-west to east-north-east up the north wall)

const ROW = { x: -2, z: -22, ry: 0.18 };
const rowAt = (lx, lz) => toWorld(ROW, lx, lz);

// ---------------------------------------------------------------------------------------------
// sites: every place, building lot, forge, mural, hammer piece, egg spot, folk home, creature spot and the spawn.
// y comes from L.height (sites with a `y` give the walking level they were planned at). Footprints: w along local x,
// d along local z.

const R = (lx, lz, o = {}) => {
  const [x, z] = rowAt(lx, lz);
  return { x: +x.toFixed(2), z: +z.toFixed(2), ry: ROW.ry, ...o };
};

export const SITES = {
  // ---- the nine places (centres, for the HUD card and the creatures)
  gate: { x: 30, z: 26, y: 0, r: 11, name: 'The Breach Gate' },
  square: { x: 8, z: 5, y: 3, r: 13, name: 'Cinder Square' },
  lake: { x: -18, z: 2, y: 0.4, r: 11, name: 'The Lava Lake' },
  quench: { x: 26, z: -10, y: 7, r: 9, name: 'The Quench Pools' },
  lanternRow: { x: -2, z: -21, y: 12, r: 16, name: 'The Lantern Row' },
  mine: { x: -38, z: -16, y: 14, r: 8, name: 'The Old Mine' },
  greatForge: { x: -10, z: -38, y: 18, r: 10, name: 'The Great Forge' },
  summit: { x: -34.6, z: -37.6, y: 34, r: 7, name: 'The Summit Vent' },
  slopes: { x: -50, z: -20, y: 14, r: 30, name: 'The Outer Slopes' },

  // ---- the Breach Gate (y 0)
  spawn: { x: 36.2, z: 38.6, ry: -2.75 }, // the smith starts here, facing the bridge and the gate (north-north-west)
  landing: { x: 36.5, z: 38.5, r: 4.5 }, // the arrival ledge at the island's south-east edge
  gateIron: { x: 31.2, z: 25.4, ry: 0.68, w: 5.2 }, // the big old iron gate (hanging open on one hinge), across the road; local +z faces out (south-east)
  gatePierW: { x: 29.4, z: 27.7 }, // the gate's two stone piers (the hinge is on the west pier)
  gatePierE: { x: 33.0, z: 23.1 },
  forge1: { x: 25.9, z: 14.8, ry: -0.8, w: 5, d: 4.4, name: 'The Gate Forge' }, // a small roadside forge, faces the road (south-west)
  forge1Anvil: { x: 25.7, z: 16.6 },
  cartTrack: { a: [33.6, 22.4], b: [40.5, 17.5] }, // an old cart track off the road along the east shoulder's foot
  lavaFall: { x: 0, z: 0 }, // filled from LAVA.falls below (the main fall's lip on the south-east rim)

  // ---- Cinder Square, the lower town (y 2 to 4)
  plaza: { x: 8.5, z: 4.5, w: 15, d: 11, ry: 0 }, // the paved square (x 1..16, z -1..10)
  brazier: { x: 8.6, z: 4.4, r: 1.3 }, // the big cold brazier in the middle
  forge2: { x: 15.6, z: -6.1, ry: 0, w: 8, d: 6.4, name: 'The Bellows Works' }, // the tall shed with the giant bellows (faces south)
  bellowsWorks: { x: 15.6, z: -6.1, ry: 0, w: 8, d: 6.4 },
  forge2Anvil: { x: 13.4, z: -2.2 },
  golemHome: { x: 17.6, z: -3.6, ry: 0 }, // where the bellows golem sleeps (inside the shed's open front)
  cartStation: { x: -5.4, z: -5.2, ry: 0, w: 5.2, d: 3.4, y: 3.45 }, // the mine cart station (the rails' lower end; local x along the rails)
  // ---- the Quench Pools (y 7)
  forge3: { x: 22.6, z: -13.6, ry: 0.35, w: 5, d: 4.4, name: 'The Quench Forge' },
  forge3Anvil: { x: 23.1, z: -11.1 }, // (anvils stand between the forge's front and the way past it, never on it)
  // (Nov 24, the sightline fix: the hut moved from the terrace's north-east corner (33.0, -15.2) to its east end, facing
  // the default camera, and the spring and its waterwheel to the back wall behind pool A, so from az 45 nothing tall
  // stands in front of the pools, the hut's door or the snowman's corner; QUENCH_VIEW notches the east crest)
  bathHut: { x: 35.9, z: -12.6, w: 4.4, d: 3.6, ry: 0.3 }, // the steam baths' hut, at the terrace's east end, faces south-south-east
  bathDoor: { x: 36.43, z: -10.88, ry: 0.3 },
  waterwheel: { x: 25.9, z: -16.4, ry: 0.09, r: 1.8 }, // turned by the hot spring, at the back wall behind pool A (axle along local x)
  spring: { x: 26.1, z: -18.5 }, // the hot spring's source at the back wall (SPRING has its run, down past the wheel into pool A)
  // ---- the Lantern Row, the upper town (y 11 to 13)
  forge4: R(11.9, -3.8, { w: 6, d: 5.6, name: 'The Lantern Foundry' }),
  forge4Anvil: R(11.5, -0.45),
  guildhall: R(-1.8, -4.4, { w: 10, d: 7.0 }), // the biggest building, a round rose window of amber glass
  // ---- the Old Mine (y 14)
  // (Nov 24: the Smelter moved 2.8 m south-west from (-37.6, -12.4), its anvil from (-39.8, -15.0): its stack stood in
  // front of the mine's haft and beam from the default view)
  forge5: { x: -39.6, z: -10.4, ry: 1.2, w: 4.6, d: 4.6, y: 14.0, name: 'The Smelter' }, // a tall brick furnace stack, faces east-south-east
  forge5Anvil: { x: -40.8, z: -14.0 },
  mineMouth: { x: -40.6, z: -17.8, ry: 1.2 }, // the mouth's centre, opening east-south-east (MINE has the tunnel)
  mineBeam: { x: -44.4, z: -19.3, ry: 1.2 }, // the sagging beam inside, held up by the hammer's haft
  oreHeap1: { x: -36.8, z: -20.6, r: 1.5 },
  oreHeap2: { x: -39.4, z: -21.4, r: 1.1 },
  coalHeap: { x: -34.8, z: -11.2, r: 1.2 },
  // ---- the Great Forge (y 18)
  greatDoor: { x: -9.6, z: -42.4, y: 18, ry: 0.12, r: 3.4 }, // the huge round furnace door in the cliff face (faces south)
  greatAnvil: { x: -9.2, z: -37.6, ry: 0.12 }, // the anvil the size of a cart
  bellowsArmW: { x: -15.6, z: -40.8, ry: 0.12 },
  bellowsArmE: { x: -3.4, z: -40.0, ry: 0.12 },
  hoist: { x: -2.2, z: -36.4, ry: 0.12 },
  // ---- the Summit Vent (y 34)
  vent: { x: -33.7, z: -44.7 }, // VENT holds the cone (on the rim's outer shoulder, behind the platform)
  lookout: { x: -32.6, z: -35.4, ry: 0.62 }, // a lookout ledge at the platform's crater side, facing south-east
  ravenNest: { x: -38.6, z: -35.2, r: 1.0 }, // on a crag at the platform's west end

  // ---- the six murals (carved stone reliefs; ry the face's direction) and the seventh the finale adds
  mural1: { x: 0.6, z: 1.0, ry: Math.PI / 2 }, // Cinder Square: on the west side, facing east (the Old Smith and the tortoise)
  mural2: { x: 20.2, z: -5.4, ry: -0.9 }, // the Bellows Works' east wall: the town's folk at work
  mural3: { x: -39.2, z: -21.2, ry: 0.9 }, // the Old Mine: the volcano's sneeze (on the rock north of the mouth)
  mural4: { x: -7.6, z: 6.2, ry: 1.3 }, // by the Lava Lake causeway: the tortoise curling up
  mural5: R(-7.4, -0.6, { }), // the Lantern Row's guildhall (its west corner): the Old Smith gives the apprentice the ember
  mural6: { x: -15.0, z: -40.2, ry: 0.15 }, // the Great Forge: an empty frame with a hammer outline
  mural7: { x: -3.8, z: -39.6, ry: 0.0 }, // beside the Great Forge: the apprentice and the tortoise (after the finale)

  // ---- the hammer's three pieces
  hammerHead: { x: -22.0, z: -1.2 }, // on the sleeping tortoise's shell (tortoise below)
  hammerHaft: { x: -44.4, z: -19.3 }, // holding up the sagging beam in the Old Mine
  hammerGrip: { x: -38.6, z: -35.2 }, // in the cinder ravens' nest

  // ---- the folk
  tortoise: { x: -23.1, z: -1.45, ry: 1.1, len: 7.2 }, // asleep half sunk in the lake beside the islet (look round 1: moved by the folk fixer from (-22.2, -1.0) ry 2.1)
  tortoiseRest: { x: -13.6, z: -35.6, ry: 0.4 }, // where he lies by the Great Forge after the finale
  tortoiseWalk: null, // filled below: the finale's walk (lake, causeway, lane, square, stairs... the Great Forge)
  sootSpots: [[2.4, -6.4], [9.0, -6.6], [15.6, -9.6], [-34.8, -11.2], [24.0, 14.4], [22.0, -16.0], [-3.6, -7.8], [3.0, 12.2], [-1.6, 11.4], [-39.0, -10.6], [-8.0, -36.2], [12.8, -15.8]], // chimney feet, coal heaps, cold forges
  crabPools: ['poolA', 'poolB', 'poolC'],
  mothEaves: R(-1.8, -8.2, {}), // the guildhall's back eaves (the moths sleep there)
  beetleRails: { from: 0.72, to: 1.0 }, // the stretch of RAILS (0 station .. 1 mine) the beetles roll ore along
  catStart: { x: 24.6, z: 16.2 }, // the forge cat's first bed (by the cold Gate Forge)
  ghost: { x: -9.4, z: -39.4 }, // the Old Smith's ghost, in the sparks before the great door

  // ---- the wildlife
  salamanderRocks: [[-10.4, -3.8], [-26.4, 9.2], [-6.2, 11.4], [27.6, 29.8]], // warm rocks by the lava
  leaperStretch: { river: 'gate', from: 0.35, to: 0.8 }, // where the lava leapers jump (share of the gate river)
  ravenRoosts: [[-38.6, -35.2], [-9.6, -43.4], [15.6, -9.6], [-1.8, -27.4], [31.2, 25.4], [-39.6, -10.4]],
  goatSpots: [[-52.0, 6.0], [-46.0, -38.0], [18.0, -50.0]],
  ashMothFields: [[-46, 18], [-52, -12], [6, -54], [44, -24], [-20, 30]],

  // ---- the twelve egg spots (DESIGN section 8)
  eggDuck: { x: -13.4, z: 4.6 }, // 1 the cast-iron duck bobbing on the lake by the causeway
  eggMarshmallow: { x: -14.6, z: 14.2 }, // 2 a stick by a glowing crack (CRACKS has one here)
  eggSnowman: { x: 28.4, z: -16.0 }, // 3 a cool shady corner by the pools, against the back wall
  eggSauna: { x: 36.45, z: -10.7 }, // 4 the steam baths' hut doorway
  eggMitten: { x: 20.6, z: -10.4, ry: 0.35 }, // 5 a drying line by the Quench Forge
  eggCat: { x: 24.6, z: 16.2 }, // 6 the forge cat (it moves; this is where it first sleeps)
  eggTune: ['forge1Anvil', 'forge2Anvil', 'forge3Anvil', 'forge4Anvil', 'forge5Anvil'], // 7 the five anvils in order
  eggDream: { x: -15.6, z: 1.4 }, // 8 on the causeway near the sleeping tortoise
  eggCrater: { x: 34.6, z: 23.4, ry: 0.55 }, // 9 the hammer-shaped dent in the east shoulder's foot rock (carved here)
  eggGolden: null, // 10 the golden ember follows the smith in the fire blizzard (no spot)
  eggSmokeRing: { x: -33.7, z: -44.7 }, // 11 the vent's midnight smoke ring
  eggLantern: { x: -47.6, z: -20.2 }, // 12 the Old Smith's lantern on a nail deep in the mine, behind the ore carts
};

// ---- building lots: the town houses (narrow and tall), the stilt houses on the river's north bank, the others.
// kind: 'house' | 'shop' | 'stilt' | 'guild'; sign: a shop's picture sign (no words)
export const LOTS = [
  // Cinder Square's north side (facing south), the Lantern Row stair between house1 and house2
  { key: 'house1', x: 1.6, z: -4.4, w: 4.0, d: 5.0, ry: 0, kind: 'house' },
  { key: 'house2', x: 9.0, z: -4.4, w: 4.0, d: 5.0, ry: 0, kind: 'shop', sign: 'horseshoe' },
  // the west side (facing east), the lane west to the lake between them
  { key: 'house3', x: -3.0, z: -0.5, w: 4.2, d: 5.0, ry: Math.PI / 2, y: 3.3, kind: 'shop', sign: 'pot' },
  { key: 'house4', x: -2.8, z: 7.7, w: 4.0, d: 5.0, ry: Math.PI / 2, kind: 'house' },
  // the east side (facing west)
  { key: 'house5', x: 20.0, z: 4.2, w: 4.2, d: 5.0, ry: -Math.PI / 2, kind: 'shop', sign: 'key' },
  { key: 'house6', x: 21.2, z: 9.2, w: 3.8, d: 4.6, ry: -Math.PI / 2 + 0.2, kind: 'house' },
  // the river's north bank (facing south over the lava, on stilts at the front)
  { key: 'stilt1', x: 2.4, z: 14.0, w: 4.0, d: 4.2, ry: 0.12, kind: 'stilt' },
  { key: 'stilt2', x: 9.8, z: 15.4, w: 4.0, d: 4.2, ry: 0.2, kind: 'stilt' },
  // on the slope between the square and the Lantern Row (small terraces, facing south)
  { key: 'house7', x: -5.6, z: -10.6, w: 4.0, d: 4.6, ry: 0.15, kind: 'house' },
  { key: 'house8', x: 11.6, z: -13.6, w: 4.0, d: 4.6, ry: 0.1, kind: 'shop', sign: 'lantern' },
  // the Lantern Row's guild houses (facing south-south-east over the street)
  { key: 'house9', ...R(6.0, -3.4), w: 4.2, d: 5.0, kind: 'shop', sign: 'anvil' },
  { key: 'house10', ...R(-13.2, -3.4), w: 4.2, d: 5.0, kind: 'house' },
  { key: 'house11', ...R(-18.1, -3.2), w: 4.0, d: 4.8, kind: 'shop', sign: 'bell' },
  { key: 'house12', ...R(17.7, -3.0), w: 4.0, d: 4.8, kind: 'shop', sign: 'boot' },
  // the others
  { key: 'guildhall', ...SITES.guildhall, kind: 'guild' },
  { key: 'bellowsWorks', ...SITES.bellowsWorks, kind: 'works' },
  { key: 'bathHut', ...SITES.bathHut, kind: 'hut' },
  { key: 'cartStation', ...SITES.cartStation, kind: 'station' },
  { key: 'forge1', ...SITES.forge1, kind: 'forge' },
  { key: 'forge3', ...SITES.forge3, kind: 'forge' },
  { key: 'forge4', ...SITES.forge4, kind: 'forge' },
  { key: 'forge5', ...SITES.forge5, kind: 'forge' },
];
for (const l of LOTS) SITES[l.key] = l; // one object per lot (its pad level, l.y, is set when the ground is made)
/** the six forges in story order (DESIGN 7): { key, site, anvil, name } */
/** the Old Lava Tube: a level-ish floor cut through the spur (its roof is terrain's vault, open in skylights) */
export const TUBE = { pts: [[-11.5, 78.4, -7.7], [-20, 73.6, -7.3], [-28, 68.8, -6.8], [-36, 64.6, -6.3], [-45, 60.8, -5.8]], hw: 2.1, h: 3.4 };
/** the Ashwood's warm stream: from the hot spring at the heart's cliff foot west to a pool by the standing stones */
export const STREAM = (() => {
  const C = [[-58.6, 33.4], [-63, 31], [-68, 30.2], [-73, 27.6], [-78, 27.4], [-83, 30.4]];
  const pts = spline(C, 0.5);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = S[S.length - 1];
  return { source: { x: -58.6, z: 33.4, y: -4.0 }, pool: { x: -86.2, z: 31.6, r: 3.2, y: -6.55, depth: 0.7 }, hw: 0.55, pts: pts.map(([x, z], i) => [x, z, +lerp(-4.2, -6.5, S[i] / len).toFixed(3)]), len };
})();

/** the Lowlands' lots (DESIGN 12; separate from LOTS so the town's builders are not handed them unasked): the harbour's
 * quays, its warehouse and lighthouse, the woodcutter's hut. { key, kind, x, z, w, d, ry, y (pad level), edge } */
export const LOWLAND_LOTS = [
  { key: 'quay1', kind: 'quay', x: 72.6, z: 25.0, w: 15, d: 3.4, ry: 0.08, y: -10.45, edge: 1.4 },
  { key: 'quay2', kind: 'quay', x: 58.2, z: 23.4, w: 8, d: 3.0, ry: 0.0, y: -10.35, edge: 1.4 },
  { key: 'warehouse', kind: 'warehouse', x: 70.0, z: 15.2, w: 10, d: 6, ry: 0.08, y: -10.4, edge: 1.8 },
  { key: 'lighthouse', kind: 'lighthouse', x: 82.4, z: 12.4, w: 4.2, d: 4.2, ry: 0.4, y: -11.0, edge: 1.6 },
  { key: 'woodcutter', kind: 'hut', x: -76.0, z: 11.6, w: 5, d: 4, ry: 0.5, y: -5.8, edge: 1.6 },
];
for (const l of LOWLAND_LOTS) SITES[l.key] = l;

// the Lowlands' places and spots (DESIGN 12). y is the walking level near the centre.
Object.assign(SITES, {
  flats: { x: 18, z: 76, y: -7.4, r: 26, name: 'The Obsidian Flats' },
  harbour: { x: 74, z: 22, y: -10.6, r: 20, name: 'The Lava Harbour' },
  ashwood: { x: -74, z: 26, y: -5.8, r: 30, name: 'The Ashwood' },
  spire: { x: -124, z: 4, y: -11.5, r: 13, name: 'The Glass Spire' },
  tube: { x: -28, z: 68.8, y: -6.8, r: 10, name: 'The Old Lava Tube' },
  // the Obsidian Flats: geysers that puff on a rhythm (the biggest is the geyser hat egg's), the cinderlings' vents
  // (also two on the heart's north outer slopes, one at the harbour's edge, one in the Ashwood), the obsidian mirror
  geysers: [[22.0, 80.0], [8.0, 72.0], [32.0, 90.0], [40.0, 72.5], [-4.0, 92.0], [14.0, 98.0]],
  geyserBig: { x: 22.0, z: 80.0 },
  emberVents: [[4.0, 88.0], [30.0, 96.0], [47.0, 68.0], [-12.0, 86.0], [74.0, 8.0], [-90.0, 6.0], [-28.0, 54.0], [-21.0, 53.0]], // (Nov 30: the harbour's at its edge on walkable ground, the two from the heart's steep north slopes moved onto the spur's walkable crest)
  mirror: { x: 30.0, z: 77.0, ry: 0.79 }, // a polished slab, its face to the south-east (az 45)
  // the Lava Harbour: the barge half sunk in the lagoon, two cranes on the long quay, the lighthouse's lamp
  barge: { x: 60.6, z: 34.6, ry: 0.55, len: 6.2, w: 2.3 },
  cranes: [[69.0, 23.9], [77.6, 24.6]],
  lighthouseLamp: { x: 82.4, z: 12.4, y: -11.0 + 7.5 },
  // the Ashwood: the hot spring and its stream (STREAM), the standing stones (seven, no symbols), the tree zone (zones.ashwood)
  hotSpring: { x: STREAM.source.x, z: STREAM.source.z },
  standingStones: { x: -90.0, z: 41.0, r: 4.4, n: 7 },
  // the Glass Spire: the flare wyrms' roost round the top and the nest on it, the chain bridge's ends
  wyrmNest: { x: SPIRE.x, z: SPIRE.z, y: SPIRE.top },
  wyrmRoosts: [[SPIRE.x + 2.0, SPIRE.z + 0.6], [SPIRE.x - 1.4, SPIRE.z + 1.6], [SPIRE.x - 0.6, SPIRE.z - 2.0], [SPIRE.x + 6.6, SPIRE.z - 3.8], [SPIRE.x - 7.2, SPIRE.z + 2.4]],
  // the Ashbacks' herd: a grazing loop on the Flats, the slow migration through the tube to the Ashwood's edge, a
  // grazing loop there (each a closed or open polyline of [x, z]; the creatures read heights)
  herdRoutes: [
    { name: 'flatsLoop', loop: true, pts: [[8, 70], [24, 67], [40, 66], [46, 80], [32, 94], [12, 96], [-4, 88], [-8, 76]] },
    { name: 'migration', loop: false, pts: [[-8, 76], [-11.5, 78.4], ...TUBE.pts.map(([x, z]) => [x, z]), [-52, 56], [-60, 46]] },
    { name: 'ashwoodLoop', loop: true, pts: [[-60, 46], [-68, 54], [-80, 50], [-84, 38], [-74, 36]] },
  ],
  // the six new eggs (DESIGN 12)
  eggGeyser: { x: 22.0, z: 80.0 },
  eggMirror: { x: 30.0, z: 77.0, ry: 0.79 },
  eggBirthday: { x: 6.0, z: 64.0 }, // a lava bomb on the Flats (the eggs' builder puts the bomb and its candle)
  eggBottle: { x: 65.6, z: 26.3 }, // washed up at the long quay's lagoon end
  eggLighthouse: { x: 82.4, z: 12.4 },
  eggWyrm: { x: SPIRE.x, z: SPIRE.z, y: SPIRE.top },
});
/**
 * (Nov 30) the mouths the lava builder's jets and the folk builder's cinderlings come out of: the geysers' sinter cones
 * and the ember vents' rocky lips, cut into the ground. { kind ('geyser' | 'vent'), x, z, r (the mound's foot), h (its
 * rise), pit (the mouth's radius), deep (the pit under the ground), big }. Their y is the ground at the mouth's
 * rim (terrain's `mouths` gives { x, y, z, r } with y read off the drawn mesh).
 */
export const MOUTHS = [
  // (look round 2, R2-T2: the mounds a little taller so their terraces step: 0.25 to 0.33 m a terrace)
  ...SITES.geysers.map(([x, z], i) => ({ kind: 'geyser', x, z, r: i === 0 ? 3.4 : 2.4, h: i === 0 ? 1.0 : 0.66, pit: i === 0 ? 0.65 : 0.45, deep: 0.6, big: i === 0 })),
  // (look round 2, R2-T2: the vents a low scoria cone 0.4 to 0.7 m with a lumpy rim, was a 0.35 m ring)
  ...SITES.emberVents.map(([x, z]) => ({ kind: 'vent', x, z, r: 2.0, h: 0.55, pit: 0.55, deep: 1.0, big: false, heart: heartDist(x, z) > 0 })),
];
/** every place the HUD card names: { key, name, x, z, y, r } (the nine of the crater island, then the five Lowlands) */
export const PLACES = ['gate', 'square', 'lake', 'quench', 'lanternRow', 'mine', 'greatForge', 'summit', 'slopes', 'flats', 'harbour', 'ashwood', 'spire', 'tube'].map((key) => ({ key, ...SITES[key] }));
export const FORGES = [1, 2, 3, 4, 5].map((n) => ({ key: `forge${n}`, n, ...SITES[`forge${n}`], anvil: SITES[`forge${n}Anvil`] }));
FORGES.push({ key: 'greatForge', n: 6, ...SITES.greatDoor, name: 'The Great Forge', anvil: SITES.greatAnvil });
/** the murals in order 1..7 */
export const MURALS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ n, key: `mural${n}`, ...SITES[`mural${n}`] }));
/** the hammer's three pieces */
export const HAMMER = [
  { piece: 'head', key: 'hammerHead', ...SITES.hammerHead, on: 'tortoise' },
  { piece: 'haft', key: 'hammerHaft', ...SITES.hammerHaft, on: 'mineBeam' },
  { piece: 'grip', key: 'hammerGrip', ...SITES.hammerGrip, on: 'ravenNest' },
];

// ---------------------------------------------------------------------------------------------
// lava: the lake, the rivers (their surface heights), the falls. The lava module draws the moving surface; the
// terrain carves clean beds a little under it with banks a little over it.

/** the vent cone on the rim at the summit: centre, foot radius, top, throat (radius, floor y: where it glows) */
// (Nov 29, look round 1, T1) 8 m taller (top 39.4 -> 47.4) on a broad foot (r 5.8 -> 12), so it stands clearly over
// the crest from every turn
export const VENT = { x: SITES.vent.x, z: SITES.vent.z, r: 12, top: 47.4, throat: 1.7, throatY: 44.5, footY: 31 };

export const LAVA = {
  /** the Lava Lake: centre, mean radius, surface y; its shore wobbles (lakeDist) */
  lake: { x: -18, z: 2, r: 9.2, y: 0.4, depth: 1.1 },
  /** the stone causeway out to the islet (walkable, its top at y) and the islet */
  causeway: { pts: [[-9.0, 3.9], [-12.6, 2.7], [-16.2, 1.5]], hw: 1.15, y: 1.0 },
  islet: { x: -18.4, z: 0.6, r: 2.3, y: 1.05 },
  rivers: [],
  falls: [],
};
const LAKE = LAVA.lake;

/** 0 at the lake's centre, 1 on its shore */
export function lakeDist(x, z) {
  const a = Math.atan2(z - LAKE.z, x - LAKE.x);
  const wob = 1 + (vnoise(Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6 - 2, 711) - 0.5) * 0.2 + (vnoise(Math.cos(a) * 5 + 1, Math.sin(a) * 5, 713) - 0.5) * 0.06;
  return Math.hypot(x - LAKE.x, z - LAKE.z) / (LAKE.r * wob);
}

/** 0 at the Lava Harbour lagoon's centre, 1 on its shore (LAVA.lagoon is set with the main fall, below) */
export function lagoonDist(x, z) {
  const G0 = LAVA.lagoon;
  if (!G0) return 99;
  const a = Math.atan2(z - G0.z, x - G0.x);
  const wob = 1 + (vnoise(Math.cos(a) * 1.8 + 1, Math.sin(a) * 1.8 + 4, 2011) - 0.5) * 0.24;
  return Math.hypot(x - G0.x, z - G0.z) / (G0.r * wob);
}

// The rivers' centrelines (Catmull-Rom through control points, every 0.6 m) with surface heights (falling all the
// way) and half widths. gate: out of the lake east past the square, through the breach beside the road, under the
// Gate Bridge, on to the main Lava Fall. gully: from the lava fall in the north-west inner wall down a gully under
// the ledge path's iron bridge into the lake. outer: from the vent's west lip down the outer slope to the small fall
// off the north-west rim.
function riverOf(name, C, levels, hws) {
  const pts = spline(C, 0.6);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = S[S.length - 1];
  const at = (tab, u) => {
    for (let i = 0; i < tab.length - 1; i++) if (u <= tab[i + 1][0] || i === tab.length - 2) return lerp(tab[i][1], tab[i + 1][1], clamp((u - tab[i][0]) / (tab[i + 1][0] - tab[i][0])));
    return tab[tab.length - 1][1];
  };
  let last = Infinity;
  const out = pts.map(([x, z], i) => {
    const u = S[i] / len;
    const y = Math.min(at(levels, u), last - 0.002);
    last = y;
    return [x, z, +y.toFixed(3), +at(hws, u).toFixed(3)];
  });
  return { name, pts: out, len };
}

// the main fall: where the gate river meets the south-east rim
const FALL_A = Math.atan2(30.2 - CENTRE.z, 52.6 - CENTRE.x);
const FALL_NW_A = Math.atan2(-59.8 - CENTRE.z, -47.6 - CENTRE.x);
{
  const [fx, fz] = heartPoint(FALL_A);
  const [nx, nz] = heartNormal(FALL_A);
  LAVA.rivers.push(riverOf('gate',
    [[-9.6, 8.6], [-4.6, 12.6], [2.0, 16.0], [9.0, 18.4], [16.0, 20.6], [22.0, 24.0], [27.0, 28.2], [31.5, 31.0], [36.0, 31.9], [41.0, 31.8], [46.0, 31.2], [fx - nx * 0.4, fz - nz * 0.4]],
    [[0, 0.36], [0.2, 0.22], [0.45, 0.02], [0.62, -0.18], [0.75, -0.34], [0.88, -0.52], [1, -0.78]],
    [[0, 1.6], [0.15, 1.3], [0.5, 1.45], [0.7, 1.25], [0.85, 1.4], [1, 1.7]]));
  // (Lowlands) the main fall now lands in the Lava Harbour's lagoon, 11 m down, before the lava spills off the land
  LAVA.lagoon = { x: +(fx + nx * 6.6).toFixed(2), z: +(fz + nz * 6.6).toFixed(2), r: 6.6, y: -11.6, depth: 1.2 };
  LAVA.falls.push({ name: 'main', river: 'gate', x: fx, z: fz, a: FALL_A, nx, nz, w: 3.6, top: -0.78, bottom: LAVA.lagoon.y });
}
{
  // the lagoon's outflow: east past the quays to the harbour's rim, and off it (the harbour fall)
  const G0 = LAVA.lagoon;
  const ae = 15 * DEG;
  const [ex, ez] = rimPoint(ae);
  const [enx, enz] = rimNormal(ae);
  LAVA.rivers.push(riverOf('harbour',
    [[G0.x + 5.4, G0.z - 0.8], [69, 29.6], [77, 28.6], [84, 26.4], [ex - enx * 0.4, ez - enz * 0.4]],
    [[0, -11.62], [0.5, -11.8], [1, -12.4]],
    [[0, 1.7], [0.4, 1.45], [1, 1.6]]));
  LAVA.falls.push({ name: 'harbour', river: 'harbour', x: ex, z: ez, a: ae, nx: enx, nz: enz, w: 3.0, top: -12.4, bottom: -46 });
}
{
  // the gully's fall: lava pours out of an old lava tube in the north-west inner wall
  LAVA.falls.push({ name: 'gully', river: 'gully', x: -34.0, z: -26.2, nx: 0.5, nz: 0.87, w: 1.7, top: 17.8, bottom: 13.6, tube: { x: -34.5, z: -27.0, y: 18.2, r: 1.25 } });
  LAVA.rivers.push(riverOf('gully',
    [[-33.6, -25.4], [-32.4, -23.0], [-30.8, -20.2], [-29.2, -17.6], [-27.4, -14.8], [-25.2, -12.0], [-23.0, -9.4], [-20.8, -7.0]],
    [[0, 13.5], [0.12, 12.9], [0.28, 11.0], [0.42, 9.2], [0.58, 7.0], [0.74, 4.6], [0.88, 2.2], [1, 0.42]],
    [[0, 1.25], [0.3, 0.95], [0.6, 1.0], [1, 1.25]]));
}
// (the outer river's levels follow the ground it runs down: set after the raw ground exists, below)
const OUTER_C = [[-37.4, -49.2], [-39.4, -51.6], [-41.4, -53.6], [-43.4, -55.6], [-45.4, -57.6], [-47.2, -59.4]];

/** the river by name */
export function riverByName(n) {
  return LAVA.rivers.find((r) => r.name === n) || null;
}

// ---------------------------------------------------------------------------------------------
// the quench pools (the only water): three stone pools on the east terrace, a hot spring's little run past the
// waterwheel into them. y is the water surface; the ground is a basin under each with a stone lip at the surface level

export const POOLS = [
  { name: 'poolA', x: 27.4, z: -8.6, r: 2.0, y: 6.84, depth: 0.85 },
  { name: 'poolB', x: 31.2, z: -6.6, r: 1.8, y: 6.88, depth: 0.8 },
  { name: 'poolC', x: 30.6, z: -11.2, r: 2.1, y: 6.86, depth: 0.9 },
];
/** the hot spring's run from its source at the back wall past the waterwheel into poolC: [[x, z, waterY], ...] */
export const SPRING = (() => {
  const C = [[26.1, -18.5], [26.0, -16.4], [26.3, -14.2], [26.9, -11.2]];
  const pts = spline(C, 0.5);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = S[S.length - 1];
  return { source: { x: 26.1, z: -18.5, y: 7.55 }, into: 'poolA', pts: pts.map(([x, z], i) => [x, z, +lerp(7.42, 6.9, S[i] / len).toFixed(3)]) };
})();

function poolShape(p, x, z) {
  const a = Math.atan2(z - p.z, x - p.x);
  const wob = 1 + (vnoise(Math.cos(a) * 1.4 + p.x, Math.sin(a) * 1.4 + p.z, 721) - 0.5) * 0.16;
  return Math.hypot(x - p.x, z - p.z) / (p.r * wob);
}
/** 0 at a pool's centre, 1 on its shore: { d, pool } of the nearest pool */
export function poolAt(x, z) {
  let best = { d: 99, pool: null };
  for (const p of POOLS) {
    const d = poolShape(p, x, z);
    if (d < best.d) best = { d, pool: p };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// the Old Mine's tunnel (cut into the west wall, its roof is terrain's rock hood) and the Great Forge's cliff face

// (Nov 24) The first `open` metres from the mouth are open to the sky (a quarried cut: the beam, the hammer's haft, the
// parked carts and the lost lantern stand there, in daylight); the rest is a roofed adit under the crest. In front of
// the open floor the ground keeps under a sight plane from the default camera (mineCap below), so from az 45 the cut's
// south flank no longer hides its floor.
export const MINE = (() => {
  const m = SITES.mineMouth;
  const dir = [Math.sin(m.ry), Math.cos(m.ry)]; // out of the mine
  return { mouth: { x: m.x, z: m.z }, back: { x: m.x - dir[0] * 8.6, z: m.z - dir[1] * 8.6 }, dir, floorY: 14.0, hw: 2.0, h: 3.3, open: 5.0 };
})();
/**
 * The Old Mine's sightline from the default camera (az 45, 30 degrees up): in the band the open floor covers on screen
 * (u = (x - z) / sqrt 2), the ground in front of it (v = (x + z) / sqrt 2 over the floor's back edge there) stays under
 * a plane rising 0.55 m per metre from just over the floor. Infinity outside the band.
 */
function mineCapFor(az, K = 0.55) {
  const D = MINE.dir, SD = [-D[1], D[0]];
  const B = new Map(); // u bucket (0.25 m) -> the least v of the open floor there
  for (let a = 0; a <= MINE.open; a += 0.2) for (let l = -MINE.hw; l <= MINE.hw; l += 0.2) {
    const x = MINE.mouth.x - D[0] * a + SD[0] * l, z = MINE.mouth.z - D[1] * a + SD[1] * l;
    const [u, v] = viewUV(az, x, z);
    const k = Math.round(u / 0.25);
    if (!B.has(k) || B.get(k) > v) B.set(k, v);
  }
  const ks = [...B.keys()];
  const k0 = Math.min(...ks), k1 = Math.max(...ks);
  const FADE = 1.4, Y0 = MINE.floorY + 0.15;
  return (x, z) => {
    const [u, v] = viewUV(az, x, z);
    const k = Math.round(u / 0.25);
    const kk = Math.min(k1, Math.max(k0, k));
    const vb = B.get(kk);
    if (vb === undefined || v < vb || v > vb + 26) return Infinity;
    const side = Math.max(k0 * 0.25 - u, u - k1 * 0.25, 0) / FADE;
    if (side >= 1) return Infinity;
    return Y0 + K * (v - vb) + smoothstep(0, 1, side) * 10;
  };
}
const mineCap45 = mineCapFor(45);
// (look round 1, T9) and from az 315: the west crest in front of the cut comes down the same way
const mineCap315 = mineCapFor(315, 0.42);
export const mineCap = (x, z) => Math.min(mineCap45(x, z), mineCap315(x, z));
/** the Great Forge's cliff face (a plane square to `ry`), the door's centre on it, the door's radius */
export const GREAT_FORGE = {
  face: { x: SITES.greatDoor.x, z: SITES.greatDoor.z, ry: SITES.greatDoor.ry, w: 18, top: 30 },
  door: { x: SITES.greatDoor.x, z: SITES.greatDoor.z, y: 18 + 3.6, r: SITES.greatDoor.r },
  floorY: 18,
};

// ---------------------------------------------------------------------------------------------
// routes: { name, kind, w (half width), pts: [[x, z, y], ...] } with y the walking level along the centreline.
// Segments steeper than STAIR_GRADE are stone stairs (STAIRS); the rest are paved ('road', 'street'), trodden
// ash ('track') or the causeway's stone. `bridge: [i, j]` marks a span (points i to j) that is not graded.

export const STAIR_GRADE = 0.24; // about 13.5 degrees: steeper segments get treads
const LR = (lx, lz, y) => { const [x, z] = rowAt(lx, lz); return [+x.toFixed(2), +z.toFixed(2), y]; };
export const PATHS = [
  // the landing over the Gate Bridge to the gate, then the road up the breach to the square's south-east corner
  { name: 'road', kind: 'road', w: 1.25, bridge: [2, 3], pts: [[36.2, 38.4, -0.3], [35.8, 36.0, -0.25], [35.4, 34.2, -0.2], [34.7, 29.4, -0.08], [33.4, 27.2, 0.0], [31.2, 25.4, 0.05], [27.4, 21.6, 0.5], [22.6, 17.6, 1.3], [18.4, 13.4, 2.1], [15.6, 10.4, 2.62]] },
  // across the square (south-east corner to the lane west), round the brazier's south side (its collider is r 1.3)
  { name: 'plaza', kind: 'street', w: 1.2, pts: [[15.6, 10.4, 2.62], [11.8, 7.8, 2.85], [8.6, 7.0, 2.95], [5.4, 5.2, 3.05], [0.6, 3.8, 3.1]] },
  // the lane west to the lake's shore, then the causeway out to the islet
  { name: 'lane', kind: 'street', w: 1.05, pts: [[0.6, 3.8, 3.1], [-4.0, 3.8, 2.55], [-7.0, 3.9, 1.55], [-9.0, 3.9, 1.0]] },
  { name: 'causeway', kind: 'causeway', w: 1.0, pts: [[-9.0, 3.9, 1.0], [-12.6, 2.7, 1.0], [-16.2, 1.5, 1.0], [-17.6, 0.9, 1.05]] },
  // the square to the Quench Pools: east past the Bellows Works, then a stair up the east wall's terrace edge
  { name: 'quench', kind: 'stair', w: 1.0, pts: [[13.6, 1.0, 3.2], [17.0, -0.9, 3.4], [20.0, -1.4, 3.6], [20.6, -2.0, 3.62], [22.8, -7.6, 7.0], [23.2, -8.8, 7.0], [24.9, -9.5, 7.0]] },
  // the square to the Lantern Row: a long stair with two landings (north-west, north-east, north-west)
  { name: 'rowStair', kind: 'stair', w: 1.0, pts: [[5.2, 0.8, 3.25], [5.2, -1.8, 3.45], [5.2, -7.4, 6.2], [5.0, -8.6, 6.25], [4.0, -9.2, 6.27], [-0.4, -11.8, 9.0], [-1.6, -12.4, 9.05], [-1.8, -13.4, 9.07], [1.4, -17.6, 11.8], LR(3.4, 1.6, 11.88)] },
  // along the Lantern Row's street (east end to west end, on the terrace's front)
  { name: 'row', kind: 'street', w: 1.25, pts: [LR(16.5, 1.4, 11.0), LR(6.0, 1.6, 11.62), LR(-6.0, 1.6, 12.34), LR(-19.0, 1.4, 13.12)] },
  // the Lantern Row to the Great Forge: a stair up between the guildhall and house10
  { name: 'forgeStair', kind: 'stair', w: 1.0, pts: [LR(-9.2, 0.6, 12.5), LR(-9.2, -1.6, 12.6), LR(-9.4, -2.6, 12.65), [-12.6, -31.4, 17.0], [-12.2, -33.2, 18.0], [-11.0, -35.2, 18.0]] },
  // the Lantern Row's west end along the wall to the Old Mine, over the gully by the iron bridge
  { name: 'ledge', kind: 'track', w: 1.0, bridge: [3, 4], pts: [LR(-19.0, 1.4, 13.12), [-23.4, -19.0, 13.2], [-26.2, -20.6, 13.3], [-28.0, -21.3, 13.35], [-32.8, -18.3, 13.6], [-34.4, -17.4, 13.9], [-36.4, -16.6, 14.0]] },
  // into the Old Mine (the tunnel's floor), keeping to its left side past the hammer's haft (the beam's prop, in the
  // middle) and the ore carts (on the right)
  { name: 'mineIn', kind: 'track', w: 0.8, pts: [[-36.4, -16.6, 14.0], [-40.6, -17.8, 14.0], [-43.76, -17.95, 14.0], [-45.81, -18.75, 14.0], [-46.56, -19.58, 14.0]] },
  // the Great Forge's terrace, from the stair's top to the anvil
  { name: 'forgeWalk', kind: 'street', w: 1.1, pts: [[-11.0, -35.2, 18.0], [-9.4, -36.6, 18.0], [-15.6, -36.8, 18.0], [-19.4, -36.3, 18.0]] },
  // the Great Forge to the Summit Vent: a switchback stair, three legs (west, east, west) up the north-west inner wall
  // beside the cliff of the great door, landings at the turns
  { name: 'switchback', kind: 'stair', w: 1.0, pts: [[-19.4, -36.3, 18.0], CP(243.5, 31.0, 18.0), CP(224, 31.8, 23.3), CP(221.5, 33.1, 23.35), CP(222.5, 34.4, 23.4), CP(225.5, 34.9, 23.42), CP(245, 35.4, 28.7), CP(247.5, 36.6, 28.75), CP(247.5, 38.0, 28.8), CP(245.5, 38.7, 28.82), CP(231, 39.2, 34.0), CP(228.5, 39.6, 34.0)] },
  // on the summit platform: from the switchback's top past the lookout to the ravens' nest
  { name: 'summitWalk', kind: 'track', w: 1.0, pts: [CP(228.5, 39.6, 34.0), CP(224, 40.0, 34.0), CP(220.5, 40.8, 34.0)] },
];
// ---- the Lowlands' ways (DESIGN 12): a switchback road down from the Breach Gate's landing to the Obsidian Flats, a
// track across the Flats to the Old Lava Tube, the tube under the spur, a track through the Ashwood to the iron chain
// bridge, the bridge to the Glass Spire's islet and a spiral ledge stair up the spire; a track from the Flats along
// the heart's foot to the Lava Harbour (a stone bridge over the harbour river), the quay; a way along the gate river's
// north bank to stairs cut in the heart's east cliff down to the quays
{
  const spiral = [];
  {
    // marched by arc length at a steady grade (so the tight top turns are no steeper than the foot), the grade set so
    // the path ends on the spire's south-east face (az 45 sees the last turn and the nest)
    const S = SPIRE;
    // (look round 2: the ledge follows the spike's concave profile, cut into its face)
    const rAt = (y) => S.platform - 0.15 + (S.coneR - S.platform) * (1 - Math.pow(clamp((y - S.foot) / (S.top - S.foot)), 1 / S.p)) + 0.2;
    const march = (g) => {
      const out = [];
      let y = S.foot, th = 0;
      out.push([th, y]);
      while (y < S.top - 1e-6) {
        const ds = 0.9;
        th += ds / Math.max(1.6, rAt(y));
        y = Math.min(S.top, y + ds * g);
        out.push([th, y]);
      }
      return out;
    };
    // find the grade (0.3 to 0.46: about 22 degrees, under 32 as walked on the inside of the turn) whose end angle is
    // nearest 405 or 765 degrees
    let best = null;
    for (let g = 0.3; g <= 0.46; g += 0.004) {
      const m = march(g), end = m[m.length - 1][0] / DEG;
      const err = Math.min(Math.abs(end - 405), Math.abs(end - 765));
      if (!best || err < best.err) best = { g, m, err };
    }
    const m = best.m;
    for (let k = 0; k < m.length; k += 1) {
      const [th, y] = m[k];
      const r = rAt(y);
      if (k % 2 && k !== m.length - 1) continue;
      spiral.push([+(S.x + Math.cos(th) * r).toFixed(2), +(S.z + Math.sin(th) * r).toFixed(2), +y.toFixed(2)]);
    }
    const [lx, lz] = spiral[spiral.length - 1];
    const lth = Math.atan2(lz - S.z, lx - S.x);
    spiral.push([+(S.x + Math.cos(lth) * 0.9).toFixed(2), +(S.z + Math.sin(lth) * 0.9).toFixed(2), S.top]);
  }
  PATHS.push(
    { name: 'flatsRoad', kind: 'road', w: 1.25, lowland: true, pts: [[36.2, 38.4, -0.3], [33.6, 42.4, -0.4], [24.4, 46.2, -2.5], [23.6, 48.2, -2.55], [24.8, 49.8, -2.6], [35.0, 52.4, -4.75], [35.8, 54.2, -4.8], [34.8, 55.8, -4.85], [25.0, 58.6, -7.0], [20.0, 62.0, -6.85]] },
    { name: 'flatsWalk', kind: 'track', w: 1.1, lowland: true, pts: [[20.0, 62.0, -6.85], [16.0, 70.0, -7.1], [16.0, 78.0, -7.4], [8.0, 86.0, -7.8], [-2.0, 85.0, -8.0], [-8.0, 81.0, -7.8], [-11.5, 78.4, -7.7]] },
    { name: 'tube', kind: 'track', w: 1.3, lowland: true, pts: TUBE.pts.map((p) => p.slice()) },
    { name: 'ashwoodWalk', kind: 'track', w: 1.0, lowland: true, pts: [[-45.0, 60.8, -5.8], [-52.0, 55.0, -5.45], [-60.0, 47.0, -5.25], [-66.0, 40.0, -5.3], [-71.0, 33.0, -5.55], [-75.5, 28.2, -5.8], [-80.0, 23.0, -6.15], [-87.0, 16.0, -6.75], [-94.0, 8.4, -7.4], [-99.4, 4.6, -8.0]] },
    { name: 'spireWalk', kind: 'track', w: 0.9, lowland: true, bridge: [0, 1], pts: [[-99.4, 4.6, -8.0], [-114.8, 4.1, -11.5], [spiral[0][0], spiral[0][1], -11.5]] },
    { name: 'spiral', kind: 'stair', w: 0.85, lowland: true, pts: spiral },
    { name: 'flatsHarbour', kind: 'track', w: 1.1, lowland: true, bridge: [8, 9], pts: [[34.0, 62.0, -6.9], [40.0, 54.0, -6.9], [44.0, 47.0, -7.6], [52.0, 43.0, -8.7], [60.0, 42.0, -9.4], [67.0, 39.6, -10.0], [74.0, 36.6, -10.5], [77.2, 33.0, -10.7], [77.5, 31.0, -10.7], [77.3, 26.2, -10.7], [76.8, 24.4, -10.65]] },
    { name: 'quayWalk', kind: 'street', w: 1.15, lowland: true, pts: [[64.4, 21.2, -10.35], [70.0, 22.6, -10.4], [76.8, 24.4, -10.65], [82.0, 23.0, -10.8], [84.0, 17.0, -11.0]] },
    { name: 'harbourWay', kind: 'track', w: 1.0, lowland: true, pts: [[33.4, 27.2, 0.0], [40.0, 27.6, 0.2], [46.0, 27.2, 0.8], [48.4, 26.4, 1.0]] },
    { name: 'harbourStair', kind: 'stair', w: 1.0, lowland: true, pts: [[48.4, 26.4, 1.0], [52.2, 23.6, 0.6], [55.6, 21.6, 0.3], [57.4, 12.0, -4.6], [57.6, 10.6, -4.65], [59.4, 9.8, -4.7], [60.4, 10.6, -4.75], [63.2, 21.0, -10.3], [64.4, 21.2, -10.35]] },
  );
}
const PATH = Object.fromEntries(PATHS.map((p) => [p.name, p]));

/** the walking routes of DESIGN section 2 (the walk test walks each, start to end): { name, paths, pts: [[x, z], ...] } */
export const ROUTES = [
  { name: 'gate-square', paths: ['road'] },
  { name: 'square-lake', paths: ['plaza', 'lane', 'causeway'] },
  { name: 'square-quench', paths: ['quench'], via: [[15.6, 10.4], [13.6, 1.0]] },
  { name: 'square-row', paths: ['rowStair'], via: [[11.8, 7.8], [8.6, 7.0], [5.6, 5.0], [5.2, 2.6]] },
  { name: 'row-street', paths: ['row'] },
  { name: 'row-mine', paths: ['ledge', 'mineIn'] },
  { name: 'row-forge', paths: ['forgeStair', 'forgeWalk'] },
  { name: 'forge-summit', paths: ['switchback', 'summitWalk'] },
  // the Lowlands (DESIGN 12)
  { name: 'gate-flats', paths: ['flatsRoad'] },
  { name: 'flats-tube-ashwood', paths: ['flatsWalk', 'tube'] },
  { name: 'ashwood-spire', paths: ['ashwoodWalk', 'spireWalk', 'spiral'] },
  { name: 'flats-harbour', paths: ['flatsHarbour', 'quayWalk'], via: [[34.0, 62.0]] },
  { name: 'gate-harbour', paths: ['harbourWay', 'harbourStair'] },
].map((r) => {
  const pts = [];
  for (const [x, z] of r.via || []) pts.push([x, z]);
  for (const n of r.paths) for (const [x, z] of PATH[n].pts) {
    const l = pts[pts.length - 1];
    if (!l || Math.hypot(l[0] - x, l[1] - z) > 0.05) pts.push([x, z]);
  }
  return { name: r.name, paths: r.paths, pts };
});

// ---------------------------------------------------------------------------------------------
// the bridges: deck height along a straight span from a to b (an arch of `arch` metres at the middle), walkable half
// width hw. gate: the stone Gate Bridge over the lava river; iron: the ledge path's iron bridge over the gully.

function bridgeOf(name, P, kind, hw, arch) {
  const [i, j] = P.bridge;
  const a = { x: P.pts[i][0], z: P.pts[i][1], y: P.pts[i][2] };
  const b = { x: P.pts[j][0], z: P.pts[j][1], y: P.pts[j][2] };
  const B = { name, kind, a, b, hw, arch, path: P.name };
  B.len = Math.hypot(b.x - a.x, b.z - a.z);
  B.ry = Math.atan2(b.x - a.x, b.z - a.z); // local +z from a to b
  B.heightAt = (x, z) => {
    const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz;
    const t = ((x - a.x) * vx + (z - a.z) * vz) / L2;
    if (t < -0.02 || t > 1.02) return null;
    const px = a.x + vx * t, pz = a.z + vz * t;
    if (Math.hypot(x - px, z - pz) > hw) return null;
    const tt = clamp(t);
    return lerp(a.y, b.y, tt) + arch * 4 * tt * (1 - tt);
  };
  return B;
}
export const BRIDGES = [bridgeOf('gate', PATH.road, 'stone', 1.3, 0.55), bridgeOf('iron', PATH.ledge, 'iron', 0.95, 0.18),
  // (Lowlands) the iron chain bridge to the Glass Spire (its deck sags), the stone bridge over the harbour river
  bridgeOf('chain', PATH.spireWalk, 'chain', 0.95, -0.55), bridgeOf('harbour', PATH.flatsHarbour, 'stone', 1.2, 0.5)];
export const BRIDGE = Object.fromEntries(BRIDGES.map((b) => [b.name, b]));
/** the deck under (x, z) on any bridge, or null */
export function bridgeAt(x, z) {
  for (const b of BRIDGES) {
    const h = b.heightAt(x, z);
    if (h !== null) return h;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// the mine cart line (rails from the cart station in Cinder Square up to the Old Mine): [[x, z, railTopY], ...]
// every 0.6 m. The ground is cut down to the rails where it stands higher; where it falls away (the gully, the lake's
// north shore) the props draw a trestle. `trestle(s)` says how high the rails stand over the ground at arc length s.

export const RAILS = (() => {
  const C = [[-3.4, -5.2], [-7.4, -6.4], [-12.0, -9.4], [-16.6, -11.6], [-21.0, -12.6], [-25.6, -13.0], [-30.0, -13.6], [-34.0, -14.6], [-37.6, -16.0], [-40.4, -17.2]];
  const pts = spline(C, 0.6);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = S[S.length - 1];
  // a steady climb from the station (y 3.35) to the mine's floor (y 14.05), easing in and out at the ends
  const y0 = 3.35, y1 = 14.05;
  // piecewise: level for the first 3 m and the last 3 m, a constant grade between
  const flat0 = 3 / len, flat1 = 1 - 6.4 / len;
  const out = pts.map(([x, z], i) => {
    const u = S[i] / len;
    const k = smoothstep(flat0 * 0.4, flat0, u) * (1 - smoothstep(flat1 - (1 - flat1) * 0.3, flat1, u));
    // integrate the grade (k) numerically: done below
    return [x, z, 0, k, S[i]];
  });
  let acc = 0;
  const raw = [0];
  for (let i = 1; i < out.length; i++) {
    acc += (out[i][3] + out[i - 1][3]) * 0.5 * (out[i][4] - out[i - 1][4]);
    raw.push(acc);
  }
  for (let i = 0; i < out.length; i++) out[i][2] = +(y0 + (y1 - y0) * (raw[i] / acc)).toFixed(3);
  return { pts: out.map(([x, z, y]) => [x, z, y]), len, gauge: 0.9, station: { x: C[0][0], z: C[0][1] }, mine: { x: C[C.length - 1][0], z: C[C.length - 1][1] } };
})();

// ---------------------------------------------------------------------------------------------
// height

// the low field under everything: a normalised Gaussian blend of control heights (the crater floor, the breach and
// the aprons round the outside of the cone)
const LOW = [
  // the crater floor
  [8, 5, 3.0], [-2, 4, 2.6], [-18, 2, 1.0], [-28, 10, 2.6], [-10, 16, 1.8], [4, 18, 1.4], [16, 21, 0.9], [24, 24, 0.45], [31, 27, 0.0],
  [18, 2, 4.0], [24, -3, 5.6], [0, -8, 6.0], [-6, -15, 9.0], [-2, -21, 12.0], [10, -18, 10.0], [-14, -23, 13.0], [-24, -14, 7.5],
  [-32, -8, 6.5], [-36, -16, 13.0], [-10, -34, 18.0], [-22, -32, 19.0], [18, -16, 8.5], [30, -10, 7.0], [-30, 2, 4.0], [-16, -10, 4.0],
  // outside the breach (the landing and the fall)
  [38, 37, -0.4], [46, 36, -0.8], [52, 26, -0.4], [26, 36, 0.4],
  // the aprons outside the cone
  // (look round 1, T1: the north and west aprons 3 to 7 m lower, under the cone's new lip, so the cone sets the lip)
  [0, 46, 2.2], [-22, 42, 4.0], [-44, 30, 6.0], [-58, 6, 7.0], [-58, -22, 8.0], [-44, -50, 9.0], [-22, -60, 9.0], [4, -60, 8.0],
  [28, -50, 6.5], [48, -32, 4.5], [58, -10, 3.0], [58, 12, 1.0], [16, 46, 0.8],
];
const SIG2 = 11.5 * 11.5;
function lowField(x, z) {
  let sw = 1e-30, sh = 0;
  for (let i = 0; i < LOW.length; i++) {
    const c = LOW[i];
    const w = Math.exp(-((x - c[0]) ** 2 + (z - c[1]) ** 2) / SIG2);
    sw += w;
    sh += w * c[2];
  }
  return sh / sw;
}

/**
 * the cone: the crest ring with its inner wall (falling in at the crest's slope; the crown fades over its top CROWN
 * metres) and its outer slope: concave from the crest down to the crest table's lip at the rim (steep under the crest,
 * about 15 degrees at the lip), going on down a little past it
 */
function coneAt(x, z) {
  const dx = x - CRATER.x, dz = z - CRATER.z;
  const r = Math.hypot(dx, dz);
  const a = Math.atan2(dz, dx);
  const c = crestAt(a);
  const s = r - c.r;
  const w = 2.4; // the crest's rounding
  if (s < 0) {
    const u = -s;
    const drop = u < w ? (u * u) / (2 * w) : u - w / 2;
    return { h: c.y - drop * c.k - c.crown * smoothstep(0, CROWN, u), wall: 1, s, crest: c };
  }
  const e = heartDist(x, z);
  const d = s < w ? (s * s) / (2 * w) : s - w / 2; // (rounded over the crest)
  const span = Math.max(4, d + Math.max(e, 0));
  const t = clamp(d / span);
  const h = c.lip + (c.y - c.lip) * (0.8 * Math.pow(1 - t, 1.6) + 0.2 * (1 - t)) - Math.max(0, -e) * 0.35;
  return { h, wall: 0, s, crest: c };
}

// basalt ledges: the inner walls are stepped into broad shelves and steep risers (lava beds), the step height and
// the risers' share wandering with the noise
function stepify(h, x, z) {
  const T = 3.2 + (fbm(x * 0.03 + 7, z * 0.03 - 3, 2, 741) - 0.5) * 1.4;
  const ph = h / T + (fbm(x * 0.04 - 2, z * 0.04 + 5, 3, 743) - 0.5) * 1.1 + (vnoise(x * 0.17, z * 0.17 + 2, 747) - 0.5) * 0.2;
  const f = ph - Math.floor(ph);
  const riser = 0.34 + (vnoise(x * 0.07 + 1, z * 0.07, 745) - 0.5) * 0.16;
  const g = f < 1 - riser ? 0 : smoothstep(1 - riser, 1, f);
  return (Math.floor(ph) + g) * T - (ph - h / T) * T;
}

// terraces: flat (or tilted) pads cut into and built out of the walls at their levels. shape: rect (w, d, ry, round)
// or ellipse (rx, rz, ry). edge: the cliff's width outside the pad. lv(x, z): the pad's level (a plane).
const plane = (y0, cx, cz, gx = 0, gz = 0) => (x, z) => y0 + gx * (x - cx) + gz * (z - cz);
const TERRACES = [
  { name: 'landing', shape: 'ell', x: 36.6, z: 37.6, rx: 6.0, rz: 4.6, ry: 0.4, edge: 2.4, lv: plane(-0.32, 0, 0) },
  { name: 'breach', shape: 'rect', x: 30.2, z: 24.6, w: 15, d: 9, ry: -0.82, round: 3, edge: 3.0, k: 0.8, lv: plane(0.1, 31.2, 25.4, -0.11, -0.09) },
  { name: 'gateForge', shape: 'rect', x: 25.6, z: 15.0, w: 7.5, d: 6.5, ry: -0.8, round: 1.2, edge: 2.2, lv: plane(1.4, 0, 0) },
  { name: 'square', shape: 'rect', x: 8.6, z: 4.6, w: 26, d: 21, ry: 0, round: 3.5, edge: 2.6, lv: plane(3.0, 8.6, 4.6, -0.012, -0.05) },
  { name: 'works', shape: 'rect', x: 15.2, z: -6.4, w: 11, d: 8.5, ry: 0, round: 1.5, edge: 2.2, lv: plane(3.45, 0, 0) },
  { name: 'house7', shape: 'rect', x: -5.6, z: -10.6, w: 6.4, d: 6.2, ry: 0.15, round: 1, edge: 2.0, lv: plane(7.2, 0, 0) },
  { name: 'house8', shape: 'rect', x: 11.6, z: -13.6, w: 6.4, d: 6.2, ry: 0.1, round: 1, edge: 2.0, lv: plane(7.8, 0, 0) },
  { name: 'quench', shape: 'ell', x: 28.0, z: -10.6, rx: 9.8, rz: 7.4, ry: 0.35, edge: 2.6, lv: plane(7.0, 0, 0) },
  { name: 'row', shape: 'rect', ...(([x, z]) => ({ x, z }))(rowAt(0, -1.8)), w: 42.5, d: 14, ry: ROW.ry, round: 2.5, edge: 2.6, lv: (x, z) => { const [lx] = toLocal(ROW, x, z); return 12.08 - lx * 0.06; } },
  { name: 'mine', shape: 'rect', x: -36.4, z: -16.4, w: 13, d: 11, ry: 1.2, round: 2.5, edge: 2.4, lv: plane(14.0, 0, 0) },
  { name: 'greatForge', shape: 'rect', x: -9.6, z: -37.2, w: 22, d: 10, ry: 0.12, round: 2.0, edge: 2.2, lv: plane(18.0, 0, 0) },
  { name: 'summit', shape: 'ell', ...(([x, z]) => ({ x, z }))(craterPoint(225.0, 41.2)), rx: 5.0, rz: 2.9, ry: Math.atan2(-Math.cos(225.5 * DEG), -Math.sin(225.5 * DEG)), edge: 2.0, lv: plane(34.0, 0, 0) },
  { name: 'islet', shape: 'ell', x: LAVA.islet.x, z: LAVA.islet.z, rx: LAVA.islet.r, rz: LAVA.islet.r * 0.85, ry: 0.4, edge: 0.9, lv: plane(LAVA.islet.y, 0, 0) },
];
const TERRACE = Object.fromEntries(TERRACES.map((t) => [t.name, t]));
function terraceDist(t, x, z) {
  if (t.shape === 'rect') return rectDist(t, x, z, t.round || 0);
  const [lx, lz] = toLocal(t, x, z);
  const e = Math.hypot(lx / t.rx, lz / t.rz);
  return (e - 1) * Math.min(t.rx, t.rz);
}
/** which terrace (name) holds (x, z), or null */
export function terraceAt(x, z) {
  for (let i = TERRACES.length - 1; i >= 0; i--) if (terraceDist(TERRACES[i], x, z) < 0) return TERRACES[i].name;
  return null;
}
/** the terrace level at a site's centre (or the low field there when no terrace holds it) */
function padLevel(s) {
  for (let i = TERRACES.length - 1; i >= 0; i--) {
    const t = TERRACES[i];
    if (terraceDist(t, s.x, s.z) < 0) return t.lv(s.x, s.z);
  }
  return lowField(s.x, s.z);
}
// flat building pads under every lot (the stilt houses stand on their stilts over the bank instead); a lot's level is
// its `y` if it has one, else its terrace's level at its centre. Exported: lot.y is set to the pad's level.
const PADS = LOTS.filter((l) => l.kind !== 'stilt').map((l) => ({ l, m: 0.3, edge: 1.6 }));

// the old cooled lava flows (ropey black tongues, a little proud of the ground): centrelines with a half width
export const FLOWS = [
  { name: 'southWall', pts: spline([[-30.8, 24.4], [-28.0, 19.6], [-25.2, 15.8], [-22.4, 12.6]], 0.8), w: 2.6 },
  { name: 'westOuter', pts: spline([[-47.2, -4.0], [-51.4, -1.0], [-55.4, 2.4], [-59.6, 4.4]], 0.8), w: 3.0 },
  { name: 'northOuter', pts: spline([[-2.0, -49.6], [-1.0, -53.0], [0.6, -56.8], [1.4, -59.6]], 0.8), w: 2.6 },
  { name: 'southWest', pts: spline([[-30.0, 30.6], [-33.0, 35.4], [-36.4, 40.2], [-39.0, 44.0]], 0.8), w: 2.8 },
  { name: 'eastOuter', pts: spline([[38.6, -16.4], [43.4, -14.4], [48.6, -13.0], [54.4, -11.0]], 0.8), w: 2.4 },
  { name: 'floorEast', pts: spline([[24.6, 3.6], [27.2, 7.2], [29.0, 11.6], [30.4, 16.4]], 0.8), w: 1.8 },
  // (Nov 30, T10) old flows that ran on down the heart's outer slopes into the Lowlands
  { name: 'ashwoodTongue', pts: spline([[-56.0, 6.0], [-63.0, 3.2], [-70.0, 0.4], [-77.0, -1.4], [-83.0, -3.0]], 0.8), w: 2.6 },
  { name: 'flatsTongue', pts: spline([[-4.0, 55.0], [-5.6, 62.0], [-4.4, 69.0], [-0.6, 74.0]], 0.8), w: 2.3 },
  { name: 'harbourTongue', pts: spline([[59.0, -6.0], [66.0, -4.4], [73.0, -1.2], [79.0, 2.0]], 0.8), w: 2.1 },
];
/** the cinder cones on the outer slopes: centre, foot radius, height over the ground, crater radius */
export const CONES = [
  { x: -55.4, z: -6.6, r: 5.2, h: 3.6, cr: 1.3 },
  { x: -41.6, z: 38.4, r: 4.6, h: 2.8, cr: 1.1 },
  { x: 10.4, z: -55.2, r: 4.2, h: 2.6, cr: 1.0 },
  { x: 50.6, z: -22.6, r: 3.8, h: 2.2, cr: 0.9 },
];

function flowAt(x, z) {
  let best = 0;
  for (const f of FLOWS) {
    const q = nearestOnPolyline(f.pts, x, z);
    if (q.d > f.w + 2) continue;
    const L = polylineLength(f.pts);
    const tip = smoothstep(0, 2.5, q.s) * (1 - smoothstep(L - 3.5, L + 0.5, q.s) * 0.7);
    const edge = f.w * (0.85 + 0.3 * vnoise(q.s * 0.35 + f.w, 3, 751));
    const k = (1 - smoothstep(edge - 0.6, edge + 0.4, q.d)) * tip;
    best = Math.max(best, k);
  }
  return best;
}
/** 0..1: an old cooled lava flow at (x, z) */
export const flowWeight = flowAt;

/** the heart's (the crater island's) analytic ground height. `rivers` false skips the outer river (used to lay it) */
function heartRaw(x, z, rivers = true) {
  const low = lowField(x, z);
  const cone = coneAt(x, z);
  let h = smax(low, cone.h, 3.0);
  // how much this point is the cone's wall or slope rather than the floor
  const wallK = smoothstep(-0.5, 2.5, cone.h - low);
  // gentle undulation everywhere, bigger on the slopes
  h += (fbm(x * 0.05 + 3, z * 0.05 - 1, 3, 731) - 0.5) * (1.0 + wallK * 1.4);
  // ash gullies down the outer slopes (running down the slope: the noise in the angle round the crater, stretched)
  if (cone.s > 0) {
    const a = Math.atan2(z - CRATER.z, x - CRATER.x);
    const r = Math.hypot(x - CRATER.x, z - CRATER.z);
    const g = ridged(a * 14 + 3, r * 0.06, 3, 733);
    h -= (g - 0.5) * 1.15 * smoothstep(1, 6, cone.s) * wallK;
  }
  // basalt ledges on the inner walls (strata of old flows)
  const stepK = wallK * (cone.s < 0 ? 0.85 : 0.35) * smoothstep(0.3, 0.55, fbm(x * 0.03 + 9, z * 0.03 - 4, 2, 735) + 0.15) * (1 - smoothstep(-1.5, 0.5, cone.s));
  if (stepK > 0.01) h = lerp(h, stepify(h, x, z), stepK);
  // the rim falls away a little in its last metres (more on the high north-west, where the lip rolls over)
  const e = heartDist(x, z);
  h -= (1 - smoothstep(-2, 7, e)) * (1.2 + (cone.s > 0 ? 1.3 * smoothstep(6, 11, cone.crest.lip) : 0));
  // the Quench Pools' sightline: the notch in the east crest
  {
    const cap = sightCap(x, z);
    if (h > cap) h = cap + (h - cap) * 0.08;
  }

  // the old flows: ropey tongues a little proud of the ground
  const fl = flowAt(x, z);
  // (T10: proud enough to read at ppu 13, a ropey swell along each tongue)
  if (fl > 0) h += fl * (0.55 + 0.25 * vnoise(x * 0.4, z * 0.4, 753) + 0.12 * Math.sin((x * 0.7 + z * 0.9) * 1.6));
  // cinder cones
  for (const c of CONES) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d > c.r + 1) continue;
    const top = c.h * (1 - smoothstep(c.cr, c.r, d));
    const pit = d < c.cr * 1.4 ? (1 - smoothstep(0, c.cr * 1.4, d)) * c.h * 0.6 : 0;
    h += Math.max(0, top - pit);
  }

  // the vent cone on the rim (a crater throat at its top where it glows)
  {
    const d = Math.hypot(x - VENT.x, z - VENT.z);
    if (d < VENT.r + 6) {
      const rim = VENT.throat + 1.0;
      // the cone's sides: a little concave (steeper under the rim, easing to the foot), ridged by a few gullies; past
      // the foot it runs on down into the slopes; towards the island's edge it keeps under a steep fall to the lip, so
      // the vent never stands on a pillar of the rim's wall
      const tt = clamp((d - rim) / (VENT.r - rim));
      const gul = (ridged(Math.atan2(z - VENT.z, x - VENT.x) * 2.2 + 3, d * 0.08, 2, 767) - 0.5) * 1.4 * smoothstep(0.1, 0.5, tt);
      let cone2 = d < rim ? lerp(VENT.throatY, VENT.top, smoothstep(VENT.throat * 0.6, rim, d)) : VENT.top - (VENT.top - VENT.footY) * (1 - Math.pow(1 - tt, 1.25)) - gul - Math.max(0, d - VENT.r) * 1.1;
      if (d >= rim) cone2 = Math.min(cone2, cone.crest.lip + 1 + Math.max(0, heartDist(x, z)) * 2.2);
      h = d < rim ? Math.min(Math.max(h, VENT.throatY), cone2) : Math.max(h, cone2);
    }
  }

  // terraces at their levels, with cliffs round them
  for (const t of TERRACES) {
    let d = terraceDist(t, x, z);
    if (d > t.edge + 2) continue;
    d += (fbm(x * 0.12 + t.x, z * 0.12 + t.z, 3, 761) - 0.5) * 1.8 + (vnoise(x * 0.6, z * 0.6, 763) - 0.5) * 0.4;
    const w = d <= 0 ? 1 : 1 - Math.pow(clamp(d / t.edge), 0.62);
    const top = t.lv(x, z) + (fbm(x * 0.3 + 2, z * 0.3, 2, 765) - 0.5) * 0.14;
    h = lerp(h, top, w * (t.k ?? 1));
  }

  // the lake: a basin under the lava with a low bank, the causeway and the islet standing out of it
  {
    const ld = lakeDist(x, z);
    if (ld < 1.7) {
      if (ld < 1) {
        const bed = LAKE.y - 0.3 - LAKE.depth * Math.pow(Math.max(0, 1 - ld * ld), 0.6);
        h = Math.min(h, bed);
      } else {
        const bank = LAKE.y + 0.28 + (ld - 1) * 1.4;
        h = lerp(Math.min(h, bank), h, smoothstep(1.05, 1.7, ld));
      }
    }
    // the causeway: a raised stone strip with steep sides, its top level
    const q = nearestOnPolyline(LAVA.causeway.pts, x, z);
    if (q.d < LAVA.causeway.hw + 1.2 && ld < 1.3) {
      const top = LAVA.causeway.y;
      const side = top - Math.max(0, q.d - LAVA.causeway.hw + 0.15) * 2.4;
      h = Math.max(h, side);
    }
    const il = Math.hypot(x - LAVA.islet.x, (z - LAVA.islet.z) / 0.85) / LAVA.islet.r;
    if (il < 1.5) h = Math.max(h, LAVA.islet.y + 0.12 * (1 - il) - Math.max(0, il - 0.85) * 1.6);
  }
  // the rivers: a bed under the lava, a bank a little over it, then the ground
  for (const rv of LAVA.rivers) {
    if (!rivers && rv.name === 'outer') continue;
    const q = nearestOnPolyline(rv.pts, x, z);
    if (q.d > 6) continue;
    const p0 = rv.pts[q.i], p1 = rv.pts[q.i + 1];
    const ly = lerp(p0[2], p1[2], q.t);
    const hw = lerp(p0[3], p1[3], q.t) * (1 + (vnoise(q.s * 0.3 + 5, 1, 771) - 0.5) * 0.22);
    // the gully's walls are steep (it cuts deep); the others have soft banks
    const steep = rv.name === 'gully' ? 2.2 : 1.1;
    const reach = rv.name === 'gully' ? 6 : 3.6;
    if (q.d < hw) h = Math.min(h, ly - 0.42 - 0.25 * (1 - (q.d / hw) ** 2));
    else {
      const bank = ly + 0.32 + (q.d - hw) * steep;
      const k = smoothstep(hw, reach, q.d);
      h = lerp(Math.min(h, bank), h, k);
    }
    // the ends fade into the lake (gate's start, gully's end) or run off the rim
  }
  // the quench pools: basins with a stone lip at their surface level; the spring's little run
  for (const p of POOLS) {
    const d = poolShape(p, x, z);
    if (d > 1.9) continue;
    if (d < 1) h = Math.min(h, p.y - 0.12 - p.depth * Math.pow(Math.max(0, 1 - d * d), 0.6));
    else {
      const lip = p.y + 0.16 - (d - 1) * 0.3;
      h = lerp(Math.max(h, lip), h, smoothstep(1.05, 1.9, d));
    }
  }
  {
    const q = nearestOnPolyline(SPRING.pts, x, z);
    if (q.d < 1.4) {
      const wy = lerp(SPRING.pts[q.i][2], SPRING.pts[q.i + 1][2], q.t);
      const bed = wy - 0.16 + Math.max(0, q.d - 0.22) * 0.5;
      h = lerp(Math.min(h, bed), h, smoothstep(0.35, 1.4, q.d));
    }
  }
  // flat pads under the buildings (their falloffs first, then every footprint, so no pad's skirt tilts another's core)
  for (let pass = 0; pass < 2; pass++) {
    for (const p of PADS) {
      const d = rectDist(p.l, x, z) - p.m;
      if (d > p.edge || (pass === 0) !== (d > 0)) continue;
      if (p.l.y === undefined) p.l.y = +padLevel(p.l).toFixed(3);
      h = lerp(h, p.l.y, d <= 0 ? 1 : 1 - smoothstep(0, p.edge, d));
    }
  }
  // the Old Mine's tunnel: a level floor cut into the wall, walls rising steeply (the roof is terrain's rock hood)
  {
    const q = nearestOnPolyline([[MINE.mouth.x + MINE.dir[0] * 1.2, MINE.mouth.z + MINE.dir[1] * 1.2], [MINE.back.x, MINE.back.z]], x, z);
    if (q.d < MINE.hw + 2.4) h = Math.min(h, MINE.floorY + Math.max(0, q.d - MINE.hw + 0.35) * 5);
    // the open cut's sightline (its south flank sliced down so the default view sees the floor)
    const mc = mineCap(x, z);
    if (h > mc) h = mc + (h - mc) * 0.03;
  }
  // the Great Forge's cliff: a flat face square to the door's direction, from the terrace up
  {
    const F = GREAT_FORGE.face;
    const [lx, lz] = toLocal(F, x, z);
    if (Math.abs(lx) < F.w / 2 + 2 && lz < 2 && lz > -6) {
      const side = 1 - smoothstep(F.w / 2 - 1, F.w / 2 + 2, Math.abs(lx));
      // the face: past it (behind, -lz) the ground stands at least as high as the cliff; in front at the terrace
      const behind = smoothstep(0.2, -0.6, lz);
      const target = lerp(GREAT_FORGE.floorY, Math.max(h, F.top - Math.max(0, -lz - 1.5) * 0.4), behind);
      h = lerp(h, Math.max(h * (1 - behind), target), side * (lz < 0.2 ? 1 : 0));
    }
  }
  // the hammer's crater egg: a hammer-shaped dent in the east shoulder's rock (a head and a haft)
  {
    const E = SITES.eggCrater;
    const [lx, lz] = toLocal(E, x, z);
    if (Math.abs(lx) < 1.6 && Math.abs(lz) < 1.6) {
      const head = Math.max(Math.abs(lx) / 0.75, Math.abs(lz - 0.45) / 0.32);
      const haft = Math.max(Math.abs(lx) / 0.14, Math.abs(lz + 0.35) / 0.62);
      const k = Math.min(head, haft);
      h -= (1 - smoothstep(0.75, 1.05, k)) * 0.22;
    }
  }
  return h;
}

// ---------------------------------------------------------------------------------------------
// the Lowlands' ground (DESIGN 12): a Gaussian blend of control heights per lobe (the Obsidian Flats -6 to -9, the Lava
// Harbour -10 to -12, the Ashwood -4 to -8), the spur's ridge between the Flats and the Ashwood (the Old Lava Tube runs
// under it), dunes on the Flats' outer edges, the lagoon's basin and the harbour river's bed, the Ashwood's stream,
// the quays' and the lots' pads, the tube's cut, and the Glass Spire on its islet. Where a lobe meets the heart, the
// heart's edge drops to it as a steep slope 6 to 12 m wide (basalt and scree), or as set where a way comes down (JOINS).

const LOWLAND = [
  // the Obsidian Flats
  [30, 58, -6.6], [44, 64, -7.0], [56, 74, -7.6], [18, 66, -7.0], [6, 74, -7.4], [-6, 80, -7.8], [14, 86, -8.0], [30, 82, -7.6],
  [44, 88, -8.4], [24, 100, -8.8], [2, 96, -8.6], [-14, 90, -8.6], [36, 98, -9.0], [54, 54, -7.0], [-16, 74, -7.6],
  // the neck to the harbour, the Lava Harbour
  [60, 46, -9.0], [66, 42, -10.0], [64, 22, -10.4], [74, 20, -10.6], [84, 14, -11.0], [92, 24, -11.4], [78, 36, -10.8],
  [70, 6, -10.5], [86, 2, -11.2], [96, 10, -11.6], [62, 12, -10.3], [88, 38, -11.4], [72, -6, -10.6],
  // the Ashwood
  [-60, 30, -4.6], [-66, 46, -5.0], [-54, 58, -5.4], [-72, 16, -5.2], [-82, 30, -6.0], [-76, 56, -6.4], [-92, 14, -7.0],
  [-96, 30, -7.2], [-88, 46, -7.0], [-64, 70, -6.6], [-100, 2, -8.0], [-84, 0, -6.8], [-70, 2, -5.6], [-44, 64, -5.8], [-50, 76, -6.6],
];
const LSIG2 = 13 * 13;
function lowlandField(x, z) {
  let sw = 1e-30, sh = 0;
  for (let i = 0; i < LOWLAND.length; i++) {
    const c = LOWLAND[i];
    const w = Math.exp(-((x - c[0]) ** 2 + (z - c[1]) ** 2) / LSIG2);
    sw += w;
    sh += w * c[2];
  }
  return sh / sw;
}
/** where a way comes down from the heart the cliff is a broad slope instead: { x, z, r, w (width of the fall) } */
export const JOINS = [
  { name: 'switchback', x: 29, z: 50, r: 13, w: 15 },
  { name: 'harbourStair', x: 59.5, z: 15.5, r: 10, w: 8 },
  { name: 'spur', x: -27, z: 54, r: 14, w: 12 },
];
function joinWidth(x, z) {
  // the heart's edge over a lobe: a steep slope 6 to 12 m wide (broken basalt and scree, never one straight palisade)
  let w = 6 + 6 * smoothstep(0.3, 0.7, fbm(x * 0.05 + 3, z * 0.05 - 8, 3, 2061));
  for (const j of JOINS) w = lerp(w, j.w, 1 - smoothstep(j.r * 0.6, j.r, Math.hypot(x - j.x, z - j.z)));
  return w;
}
/** the spur's ridge between the Flats and the Ashwood: its axis from the heart's edge out, its crest falling */
export const SPUR = { a: [-25.2, 50.8], b: [-43.5, 88], top0: 5.2, top1: -2.4, flat: 1.6, k: 0.85 };
function spurAt(x, z) {
  const q = nearestOnPolyline([SPUR.a, SPUR.b], x, z);
  const L0 = Math.hypot(SPUR.b[0] - SPUR.a[0], SPUR.b[1] - SPUR.a[1]);
  const t = clamp(q.s / L0);
  const top = lerp(SPUR.top0, SPUR.top1, t) + (fbm(x * 0.2, z * 0.2, 2, 2021) - 0.5) * 1.2;
  const end = q.t >= 1 ? Math.hypot(x - SPUR.b[0], z - SPUR.b[1]) : 0;
  let h = top - Math.max(0, q.d - SPUR.flat) * SPUR.k - end * 1.2;
  // (look round 2, R2-T4) the flanks broken into basalt ledges and outcrops (the crest stays walkable)
  const fl = smoothstep(0.6, 2.4, q.d - SPUR.flat + end);
  if (fl > 0) h = lerp(h, ledges(h, x, z), fl * 0.85) + (ridged(x * 0.3 + 5, z * 0.3 - 1, 2, 2097) - 0.55) * 0.7 * fl;
  return h;
}
/**
 * (look round 2, R2-T4) the joins' and the spur's broken basalt: the slope stepped into ledges (risers 1.8 to 3 m that
 * the columns stand on, treads of scree), the step and the risers' share wandering
 */
function ledges(h, x, z) {
  const T = 2.4 + (fbm(x * 0.05 + 3, z * 0.05 - 9, 2, 2091) - 0.5) * 1.4;
  const ph = h / T + (fbm(x * 0.09 - 2, z * 0.09 + 5, 2, 2093) - 0.5) * 1.7 + (vnoise(x * 0.32 + 4, z * 0.32, 2094) - 0.5) * 0.35;
  const f = ph - Math.floor(ph);
  const riser = 0.45 + (vnoise(x * 0.11 + 1, z * 0.11, 2095) - 0.5) * 0.3;
  const g = f < 1 - riser ? 0 : smoothstep(1 - riser, 1, f);
  const st = (Math.floor(ph) + g) * T - (ph - h / T) * T;
  // the ledges come and go: in some stretches the slope is plain scree between outcrops
  return lerp(h, st, smoothstep(0.3, 0.55, fbm(x * 0.06 - 7, z * 0.06 + 2, 2, 2096)));
}
/** (look round 2) where the ledges keep off: the lagoon, the rivers' banks, the Lowlands' lots, the mouths */
function ledgeKeep(x, z) {
  let k = smoothstep(1.2, 3.2, lavaDist(x, z));
  for (const l of LOWLAND_LOTS) { const d = rectDist(l, x, z); if (d < l.edge + 2.5) k = Math.min(k, smoothstep(l.edge, l.edge + 2.5, d)); }
  return k;
}
/**
 * (look round 2, R2-T4, T9) the slope where a lobe meets the heart: 0 off it, else 0 (its foot) to 1 (the heart's
 * edge). The ground there is stepped into ledges (heightRaw), darker than the lobes with a lit top edge (terrain).
 */
export function joinBand(x, z) {
  const dx = x - CENTRE.x, dz = z - CENTRE.z;
  const a = Math.atan2(dz, dx);
  const hR = heartRadius(a);
  const hd = hR - Math.hypot(dx, dz);
  if (hd > 0.6 || !(rimRadius(a) - hR > 2)) return 0;
  const W = joinWidth(x, z);
  if (hd < -W) return 0;
  return smoothstep(-W, 0.6, hd);
}
/** the Lowlands' ground before the routes are graded in (noTube: without the Old Lava Tube's cut, the tube's roof) */
function lowRaw(x, z, noTube = false) {
  // the Glass Spire's islet: a plateau round a tall cone with a small platform at its top
  if (inSpireBox(x, z)) {
    const d = Math.hypot(x - SPIRE.x, z - SPIRE.z);
    const a = Math.atan2(z - SPIRE.z, x - SPIRE.x);
    const ed = isletDist(x, z);
    let h = SPIRE.foot + (fbm(x * 0.3, z * 0.3, 2, 2031) - 0.5) * 0.4 - (1 - smoothstep(-1, 3, ed)) * 1.0;
    // the spire: jagged (ridged in the angle), steep, its top a small platform
    const jag = (ridged(Math.cos(a) * 2.6 + 3, Math.sin(a) * 2.6 + d * 0.06, 2, 2033) - 0.5) * 1.1;
    const rc = SPIRE.coneR + jag;
    if (d < rc) {
      const t = clamp((rc - d) / (rc - SPIRE.platform));
      h = Math.max(h, lerp(SPIRE.foot, SPIRE.top, Math.pow(t, SPIRE.p)));
    }
    return h;
  }
  let h = lowlandField(x, z) + (fbm(x * 0.06 + 5, z * 0.06 - 3, 3, 2041) - 0.5) * 0.8;
  // the spur's ridge
  h = smax(h, spurAt(x, z), 2.5);
  // dunes of ash on the Flats' outer half: long low ridges across the wind (from the north-west)
  {
    const fl = smoothstep(60, 74, Math.hypot(x - CENTRE.x, z - CENTRE.z)) * (lobeKind(x, z) === 'flats' ? 1 : 0);
    if (fl > 0) {
      const u = x * 0.62 + z * 0.78;
      const dune = Math.pow(0.5 + 0.5 * Math.sin(u * 0.55 + fbm(x * 0.05, z * 0.05, 2, 2043) * 5), 2.2);
      h += fl * dune * 0.9 * smoothstep(0.4, 0.7, fbm(x * 0.04 + 2, z * 0.04, 2, 2045));
    }
  }
  // the old flows that reach the Lowlands
  {
    const fl = flowAt(x, z);
    if (fl > 0) h += fl * (0.55 + 0.25 * vnoise(x * 0.4, z * 0.4, 753) + 0.12 * Math.sin((x * 0.7 + z * 0.9) * 1.6));
  }
  // the geysers' sinter cones (a low mound, a pit at the top) and the ember vents' mouths (a rocky lip round a hole)
  // (look round 2, R2-T2) the geyser's mound in two or three stepped sinter terraces (flat treads, a riser, a little rim
  // proud at each tread's outer edge); the vent's a scoria cone, its rim lumpy, its flanks falling concave
  for (const m of MOUTHS) {
    const d = Math.hypot(x - m.x, z - m.z);
    if (d > m.r + 1) continue;
    const a = Math.atan2(z - m.z, x - m.x);
    let mound;
    if (m.kind === 'geyser') {
      const { u, k, f, N } = geyserTerrace(m, x, z);
      const step = (k + smoothstep(0.8, 1.0, f)) / N;
      const rim = smoothstep(0.0, 0.07, f) * (1 - smoothstep(0.07, 0.2, f)) * (k > 0 || f > 0.02 ? 0.05 : 0);
      mound = (m.h * step + rim) * smoothstep(0.0, 0.05, u);
    } else {
      const lump = 0.7 + 0.5 * vnoise(Math.cos(a) * 2.6 + m.x, Math.sin(a) * 2.6 + m.z, 2087) + (vnoise(x * 2.3, z * 2.3, 2089) - 0.5) * 0.35;
      const rimR = m.pit * 1.6;
      mound = m.h * lump * (d < rimR ? smoothstep(m.pit * 0.85, rimR, d) : Math.pow(1 - smoothstep(rimR, m.r, d), 1.6));
    }
    const pit = d < m.pit * 1.2 ? (1 - smoothstep(0, m.pit * 1.2, d)) * (m.h + m.deep) : 0;
    h += mound - pit;
  }
  // the edge rolls over in its last metres
  h -= (1 - smoothstep(-2, 6, edgeDist(x, z))) * 1.2;
  // the lagoon: a basin with a low bank
  {
    const ld = lagoonDist(x, z);
    const G0 = LAVA.lagoon;
    if (ld < 1) h = Math.min(h, G0.y - 0.3 - G0.depth * Math.pow(Math.max(0, 1 - ld * ld), 0.6));
    else if (ld < 1.9) h = lerp(Math.min(h, G0.y + 0.3 + (ld - 1) * G0.r * 0.7), h, smoothstep(1.05, 1.9, ld));
  }
  // the harbour river's bed
  {
    const rv = LAVA.rivers.find((r) => r.name === 'harbour');
    const q = nearestOnPolyline(rv.pts, x, z);
    if (q.d < 5) {
      const p0 = rv.pts[q.i], p1 = rv.pts[q.i + 1];
      const ly = lerp(p0[2], p1[2], q.t), hw = lerp(p0[3], p1[3], q.t);
      if (q.d < hw) h = Math.min(h, ly - 0.45 - 0.25 * (1 - (q.d / hw) ** 2));
      else h = lerp(Math.min(h, ly + 0.32 + (q.d - hw) * 1.3), h, smoothstep(hw, 3.6, q.d));
    }
  }
  // the Ashwood's stream and its pool
  {
    const q = nearestOnPolyline(STREAM.pts, x, z);
    if (q.d < 3) {
      const wy = lerp(STREAM.pts[q.i][2], STREAM.pts[q.i + 1][2], q.t);
      const bed = wy - 0.22 + Math.max(0, q.d - STREAM.hw * 0.7) * 0.45;
      h = lerp(Math.min(h, bed), h, smoothstep(0.6, 3, q.d));
    }
    const P = STREAM.pool, pd = Math.hypot(x - P.x, z - P.z) / P.r;
    if (pd < 1.8) h = pd < 1 ? Math.min(h, P.y - 0.1 - P.depth * (1 - pd * pd)) : lerp(Math.min(h, P.y + 0.12), h, smoothstep(1, 1.8, pd));
  }
  // flat pads under the Lowlands' lots
  for (const l of LOWLAND_LOTS) {
    const d = rectDist(l, x, z) - 0.3;
    if (d > l.edge) continue;
    h = lerp(h, l.y, d <= 0 ? 1 : 1 - smoothstep(0, l.edge, d));
  }
  // the Old Lava Tube: its floor cut level across, the walls rising steeply (the roof is terrain's)
  if (!noTube) {
    const q = nearestOnPolyline(TUBE.pts, x, z);
    if (q.d < TUBE.hw + 3) {
      const fy = lerp(TUBE.pts[q.i][2], TUBE.pts[q.i + 1][2], q.t);
      h = Math.min(h, fy + Math.max(0, q.d - TUBE.hw + 0.4) * 4.5);
    }
  }
  return h;
}
/**
 * (look round 2, R2-T2) a geyser's sinter terraces at (x, z): u 0 at the mound's foot to 1 at the pit's edge (ragged),
 * k the terrace (0 the outermost), f 0..1 across it from its outer rim inwards, N the terraces (2, the big one 3)
 */
export function geyserTerrace(m, x, z) {
  const d = Math.hypot(x - m.x, z - m.z);
  const a = Math.atan2(z - m.z, x - m.x);
  const u = clamp((m.r - d) / (m.r - m.pit) + (vnoise(Math.cos(a) * 2.2 + m.x, Math.sin(a) * 2.2 + m.z, 2085) - 0.5) * 0.22 + (vnoise(x * 1.7, z * 1.7, 2086) - 0.5) * 0.06);
  const N = m.big ? 3 : 2;
  const ph = u * N, k = Math.min(N - 1, Math.floor(ph)), f = ph - k;
  return { u, k, f, N, d, a };
}
/** the ground over the Old Lava Tube as it stood before the tube was cut (the roof's top follows it) */
export function tubeRoofAt(x, z) {
  return lowRaw(x, z, true);
}
/** which lobe's ground (by angle round CENTRE, ignoring the heart) */
function lobeKind(x, z) {
  const a = ((Math.atan2(z - CENTRE.z, x - CENTRE.x) / DEG) % 360 + 360) % 360;
  if (a < 46 || a > 340) return 'harbour';
  if (a < 106) return 'flats';
  if (a < 126) return 'spur';
  return 'ashwood';
}

/** analytic ground height before the routes are graded in. `rivers` false skips the outer river (used to lay it) */
export function heightRaw(x, z, rivers = true) {
  const dx = x - CENTRE.x, dz = z - CENTRE.z;
  const a = Math.atan2(dz, dx);
  const hR = heartRadius(a), r = Math.hypot(dx, dz);
  const hd = hR - r;
  const lobe = rimRadius(a) - hR > 2 || inSpireBox(x, z);
  if (!lobe || hd > 0.6) return heartRaw(x, z, rivers);
  const W = joinWidth(x, z);
  const lo = lowRaw(x, z);
  if (hd < -W) return lo;
  const t = smoothstep(-W, 0.6, hd);
  const hi = Math.max(lo, heartRaw(x, z, rivers));
  let h = lerp(lo, hi, t * t * (3 - 2 * t) * 0.35 + t * 0.65);
  // (look round 2, R2-T4) no smooth sheet: the fall stepped into basalt ledges with outcrops, kept off the lagoon, the
  // rivers and the lots (the ways are graded over it after)
  const band = smoothstep(0.03, 0.18, t) * (1 - smoothstep(0.84, 0.97, t));
  if (band > 0 && !inSpireStrip(x, z)) {
    const k = band * ledgeKeep(x, z);
    if (k > 0) h = clamp(lerp(h, ledges(h, x, z), k * 0.9) + (ridged(x * 0.28 + 5, z * 0.28 - 1, 2, 2097) - 0.55) * 0.9 * k, lo - 0.05, hi);
  }
  return h;
}

// the outer river: its levels follow the raw ground it runs down (0.42 m under it, falling all the way)
{
  const pts = spline(OUTER_C, 0.6);
  let last = Infinity;
  const out = pts.map(([x, z], i) => {
    const g = heightRaw(x, z, false);
    const y = Math.min(g - 0.45, last - 0.02);
    last = y;
    const hw = lerp(0.9, 1.2, i / (pts.length - 1));
    return [x, z, +y.toFixed(3), +hw.toFixed(3)];
  });
  LAVA.rivers.push({ name: 'outer', pts: out, len: polylineLength(out) });
  const a = FALL_NW_A;
  const [fx, fz] = rimPoint(a);
  const [nx, nz] = rimNormal(a);
  LAVA.falls.push({ name: 'northWest', river: 'outer', x: fx, z: fz, a, nx, nz, w: 2.2, top: out[out.length - 1][2], bottom: -28 });
}
SITES.lavaFall.x = LAVA.falls[0].x;
SITES.lavaFall.z = LAVA.falls[0].z;

// sample into a grid
// (Lowlands) the grid covers the whole land: the lobes and the spire's islet
const LAND_BOX = (() => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < 720; i++) {
    const [x, z] = rimPoint((i / 720) * TAU);
    const [ix, iz] = isletPoint((i / 720) * TAU);
    x0 = Math.min(x0, x, ix); x1 = Math.max(x1, x, ix); z0 = Math.min(z0, z, iz); z1 = Math.max(z1, z, iz);
  }
  return { x0: Math.floor(x0 - 3), x1: Math.ceil(x1 + 3), z0: Math.floor(z0 - 3), z1: Math.ceil(z1 + 3) };
})();
const G = { x0: LAND_BOX.x0, z0: LAND_BOX.z0, step: 0.5, nx: 0, nz: 0, data: null };
G.nx = Math.round((LAND_BOX.x1 - LAND_BOX.x0) / G.step) + 1;
G.nz = Math.round((LAND_BOX.z1 - LAND_BOX.z0) / G.step) + 1;
G.data = new Float32Array(G.nx * G.nz);
for (let j = 0; j < G.nz; j++) {
  const z = G.z0 + j * G.step;
  for (let i = 0; i < G.nx; i++) {
    const x = G.x0 + i * G.step;
    G.data[j * G.nx + i] = edgeDist(x, z) < -3 ? -20 : heightRaw(x, z);
  }
}

// grade every route into the grid as a bench: on the path the ground follows the route's profile (level across it);
// beside it the ground may stand at most a steep bank (K per metre) above or below, then it is left as it was. The
// pools, the lava and the bridge spans keep their ground.
function profileOf(pts) {
  const S = [0];
  for (let i = 0; i < pts.length - 1; i++) S.push(S[i] + Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  return { S, at: (s) => {
    for (let i = 0; i < pts.length - 1; i++) if (s <= S[i + 1]) return lerp(pts[i][2], pts[i + 1][2], (s - S[i]) / Math.max(1e-6, S[i + 1] - S[i]));
    return pts[pts.length - 1][2];
  } };
}
const onLavaRaw = (x, z) => lakeDist(x, z) < 1.02 && nearestOnPolyline(LAVA.causeway.pts, x, z).d > LAVA.causeway.hw + 0.1 && Math.hypot(x - LAVA.islet.x, (z - LAVA.islet.z) / 0.85) > LAVA.islet.r;
function grade(pts, W, K, R, skip) {
  const prof = profileOf(pts);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const copy = G.data.slice();
  const i0 = Math.max(0, Math.floor((x0 - R - G.x0) / G.step)), i1 = Math.min(G.nx - 1, Math.ceil((x1 + R - G.x0) / G.step));
  const j0 = Math.max(0, Math.floor((z0 - R - G.z0) / G.step)), j1 = Math.min(G.nz - 1, Math.ceil((z1 + R - G.z0) / G.step));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = G.x0 + i * G.step, z = G.z0 + j * G.step;
      const q = nearestOnPolyline(pts, x, z);
      if (q.d > R) continue;
      if (skip && skip(x, z)) continue;
      const idx = j * G.nx + i;
      const hOld = copy[idx];
      const ht = prof.at(q.s);
      const lim = Math.max(0, q.d - W) * K;
      // past the route's two ends the bench fades out (the ends sit on terraces or meet another route)
      let endD = 0;
      if (q.i === 0 && q.t <= 0) endD = -((x - pts[0][0]) * q.dx + (z - pts[0][1]) * q.dz);
      else if (q.i === pts.length - 2 && q.t >= 1) endD = (x - pts[pts.length - 1][0]) * q.dx + (z - pts[pts.length - 1][1]) * q.dz;
      const k = 1 - smoothstep(0.3, 1.6, endD);
      G.data[idx] = lerp(hOld, clamp(hOld, ht - lim, ht + lim), k);
    }
  }
}
const nearLiquid = (x, z) => poolAt(x, z).d < 1.05 || onLavaRaw(x, z) || lagoonDist(x, z) < 1.08 || LAVA.rivers.some((rv) => {
  const q = nearestOnPolyline(rv.pts, x, z);
  if (q.d > 2.2) return false;
  return q.d < lerp(rv.pts[q.i][3], rv.pts[q.i + 1][3], q.t) + 0.1;
});
const inLot = (x, z) => PADS.some((p) => rectDist(p.l, x, z) < 0.6);
const gradeSkip = (x, z) => nearLiquid(x, z) || inLot(x, z);
for (const P of PATHS) {
  const spans = [];
  if (P.bridge) {
    if (P.bridge[0] > 0) spans.push(P.pts.slice(0, P.bridge[0] + 1));
    if (P.bridge[1] < P.pts.length - 1) spans.push(P.pts.slice(P.bridge[1]));
  } else spans.push(P.pts);
  // stairs on the walls keep a narrower, steeper bench (stacked flights cut into a cliff)
  for (const pts of spans) grade(pts, P.w + 0.35, P.kind === 'stair' ? 3.0 : 2.5, P.kind === 'stair' ? 3.4 : 4.5, gradeSkip);
}
// the rails: cut the ground down to the rail bed where it stands higher (never fill: the props' trestles stand there)
{
  const pts = RAILS.pts;
  const prof = profileOf(pts);
  const copy = G.data.slice();
  for (let j = 0; j < G.nz; j++) {
    const z = G.z0 + j * G.step;
    if (z < -24 || z > 2) continue;
    for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i * G.step;
      if (x < -46 || x > 1) continue;
      const q = nearestOnPolyline(pts, x, z);
      if (q.d > 4.5) continue;
      if (inLot(x, z)) continue;
      const idx = j * G.nx + i;
      const bed = prof.at(q.s) - 0.22 + Math.max(0, q.d - 1.3) * 1.6;
      if (copy[idx] > bed) G.data[idx] = lerp(bed, copy[idx], smoothstep(3.2, 4.5, q.d));
    }
  }
}
// (look round 2) the Ashwood stream's ford: where the Ashwood track crosses the stream the graded track had filled the
// channel up to the water's level (the water showed a gap). The channel is cut back across the track to 0.12 m under
// the water, so the water runs on over it (shallow: walkable); terrain lays stepping stones awash in it.
// FORD: { x, z (the crossing), y (the water there), bed, s0, s1 (the span along STREAM, metres), hw, w (the track's
// half width), dir [dx, dz] (the track's heading) }
export const FORD = (() => {
  const P = PATH.ashwoodWalk;
  let best = null;
  let sAcc = 0;
  for (let i = 0; i < STREAM.pts.length; i++) {
    const [x, z, wy] = STREAM.pts[i];
    if (i) sAcc += Math.hypot(x - STREAM.pts[i - 1][0], z - STREAM.pts[i - 1][1]);
    const q = nearestOnPolyline(P.pts, x, z);
    if (!best || q.d < best.d) best = { x, z, y: wy, d: q.d, s: sAcc, dir: [q.dx, q.dz] };
  }
  const half = P.w + 1.1;
  const F = { x: +best.x.toFixed(2), z: +best.z.toFixed(2), y: best.y, bed: +(best.y - 0.12).toFixed(3), s0: +(best.s - half).toFixed(2), s1: +(best.s + half).toFixed(2), hw: STREAM.hw, w: P.w, dir: best.dir };
  const S2 = STREAM.pts.map(([x, z]) => [x, z]);
  for (let j = 0; j < G.nz; j++) {
    const z = G.z0 + j * G.step;
    if (Math.abs(z - F.z) > 4) continue;
    for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i * G.step;
      if (Math.abs(x - F.x) > 4) continue;
      const q = nearestOnPolyline(S2, x, z);
      if (q.d > STREAM.hw + 0.6) continue;
      const p = nearestOnPolyline(P.pts, x, z);
      if (p.d > P.w + 1.2) continue;
      const wy = lerp(STREAM.pts[q.i][2], STREAM.pts[q.i + 1][2], q.t);
      const bed = wy - 0.12 + Math.max(0, q.d - STREAM.hw * 0.75) * 0.35;
      const k = (1 - smoothstep(P.w + 0.4, P.w + 1.2, p.d)) * (1 - smoothstep(STREAM.hw + 0.1, STREAM.hw + 0.6, q.d));
      const idx = j * G.nx + i;
      G.data[idx] = lerp(G.data[idx], Math.min(G.data[idx], bed), k);
    }
  }
  return F;
})();
export const HEIGHT_GRID = G;

/** fast ground height (bilinear from the 0.5 m grid) */
export function height(x, z) {
  const fx = (x - G.x0) / G.step;
  const fz = (z - G.z0) / G.step;
  const i = clamp(Math.floor(fx), 0, G.nx - 2);
  const j = clamp(Math.floor(fz), 0, G.nz - 2);
  const u = clamp(fx - i, 0, 1);
  const v = clamp(fz - j, 0, 1);
  const a = G.data[j * G.nx + i];
  const b = G.data[j * G.nx + i + 1];
  const c = G.data[(j + 1) * G.nx + i];
  const d = G.data[(j + 1) * G.nx + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** ground normal [x, y, z] */
export function normalAt(x, z, e = 0.5) {
  const hx = height(x + e, z) - height(x - e, z);
  const hz = height(x, z + e) - height(x, z - e);
  const n = [-hx, 2 * e, -hz];
  const l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}
/** slope in degrees */
export function slopeAt(x, z) {
  return (Math.acos(normalAt(x, z)[1]) * 180) / Math.PI;
}

// the rails' heights over the ground (the trestle's height at each point; 0 where the rails lie on the ground)
RAILS.trestle = (s) => {
  const p = pointAlong(RAILS.pts, s);
  return Math.max(0, p[2] - 0.22 - height(p[0], p[1]));
};
RAILS.at = (u, out = [0, 0, 0]) => {
  const p = pointAlong(RAILS.pts, clamp(u) * RAILS.len);
  out[0] = p[0]; out[1] = p[2]; out[2] = p[1];
  return out;
};

// ---------------------------------------------------------------------------------------------
// stairs: every route segment steeper than STAIR_GRADE becomes a flight of cut stone treads.
// Tread: { x, z, y (top), ry, hw (half width across), hd (half depth along), rise, flight, i }. A tread covers its
// stretch of the ramp and stands at the ramp's height at its upper end, so each riser is one step of `rise`.

export const STAIRS = [];
export const TREADS = [];
for (const P of PATHS) {
  for (let i = 0; i < P.pts.length - 1; i++) {
    if (P.bridge && i >= P.bridge[0] && i < P.bridge[1]) continue;
    const [ax, az, ay] = P.pts[i], [bx, bz, by] = P.pts[i + 1];
    const run = Math.hypot(bx - ax, bz - az);
    const rise = by - ay;
    if (run < 0.5 || Math.abs(rise) / run < STAIR_GRADE) continue;
    const n = Math.max(2, Math.ceil(Math.abs(rise) / 0.21));
    const dd = run / n, rr = rise / n;
    const dx = (bx - ax) / run, dz = (bz - az) / run;
    const up = rise > 0 ? 1 : -1;
    const ry = Math.atan2(dx * up, dz * up);
    const flight = { name: `${P.name}:${i}`, path: P.name, seg: i, a: [ax, az, ay], b: [bx, bz, by], n, rise: Math.abs(rr), tread: dd, w: P.w, ry, treads: [] };
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * dd;
      const top = rise > 0 ? ay + (k + 1) * rr : ay + k * rr;
      const t = { x: ax + dx * s, z: az + dz * s, y: top, ry, hw: P.w + 0.08, hd: dd / 2, rise: Math.abs(rr), flight: flight.name, i: k };
      flight.treads.push(t);
      TREADS.push(t);
    }
    STAIRS.push(flight);
  }
}
const TREAD_CELL = 2;
const treadMap = new Map();
for (const t of TREADS) {
  const r = Math.hypot(t.hw, t.hd);
  for (let j = Math.floor((t.z - r) / TREAD_CELL); j <= Math.floor((t.z + r) / TREAD_CELL); j++) {
    for (let i = Math.floor((t.x - r) / TREAD_CELL); i <= Math.floor((t.x + r) / TREAD_CELL); i++) {
      const k = i * 92821 + j;
      if (!treadMap.has(k)) treadMap.set(k, []);
      treadMap.get(k).push(t);
    }
  }
}
const _hold = new Float64Array(8);
/**
 * The tread top under (x, z), or null off the stairs (world.addSurface takes this; terrain registers it). Where
 * three or more treads hold a point (the inside of a turn), the middle one by height.
 */
export function stairAt(x, z) {
  const list = treadMap.get(Math.floor(x / TREAD_CELL) * 92821 + Math.floor(z / TREAD_CELL));
  if (!list) return null;
  let best = null, bd = Infinity, n = 0;
  for (const t of list) {
    const [lx, lz] = toLocal(t, x, z);
    if (Math.abs(lx) <= t.hw && Math.abs(lz) <= t.hd) {
      if (n < _hold.length) _hold[n] = t.y;
      n++;
      const d = lx * lx + lz * lz;
      if (d < bd) { bd = d; best = t.y; }
    }
  }
  if (n >= 3 && n <= _hold.length) {
    for (let i = 1; i < n; i++) {
      const v = _hold[i];
      let j = i - 1;
      while (j >= 0 && _hold[j] > v) { _hold[j + 1] = _hold[j]; j--; }
      _hold[j + 1] = v;
    }
    return _hold[(n - 1) >> 1];
  }
  return best;
}

/** the nearest path: { d, w, kind, name, s, x, z, dx, dz, y (route level there), onBridge } */
export function pathAt(x, z) {
  let best = null;
  for (const p of PATHS) {
    const n = nearestOnPolyline(p.pts, x, z);
    if (!best || n.d - p.w < best.d - best.w) {
      const a = p.pts[n.i], b = p.pts[n.i + 1];
      best = { ...n, w: p.w, kind: p.kind, name: p.name, y: lerp(a[2], b[2], n.t), onBridge: !!(p.bridge && n.i >= p.bridge[0] && n.i < p.bridge[1]) };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// lava queries

/** the lava surface height at (x, z) (the lake, the rivers), or null where there is none. Falls are LAVA.falls */
/** the causeway's or the islet's top under (x, z): metres in from their edge (positive on them), or a negative number */
export function causewayIn(x, z) {
  const q = nearestOnPolyline(LAVA.causeway.pts, x, z);
  const c = LAVA.causeway.hw + 0.05 - q.d;
  const il = (1 - Math.hypot(x - LAVA.islet.x, (z - LAVA.islet.z) / 0.85) / (LAVA.islet.r * 0.98)) * LAVA.islet.r;
  return Math.max(c, il);
}
export function lavaAt(x, z) {
  // (under a bridge the lava still runs: the deck is a surface over it, and walkable says so)
  const ld = lakeDist(x, z);
  if (ld < 1.0 && causewayIn(x, z) < 0) return LAKE.y;
  if (lagoonDist(x, z) < 1.0) return LAVA.lagoon.y;
  for (const rv of LAVA.rivers) {
    const q = nearestOnPolyline(rv.pts, x, z);
    if (q.d > 2.6) continue;
    const p0 = rv.pts[q.i], p1 = rv.pts[q.i + 1];
    const hw = lerp(p0[3], p1[3], q.t) * (1 + (vnoise(q.s * 0.3 + 5, 1, 771) - 0.5) * 0.22);
    if (q.d < hw) return lerp(p0[2], p1[2], q.t);
  }
  return null;
}
/** the river (name) and its info at (x, z) within reach: { river, d, s, u (0..1 along), y, hw, dx, dz } or null */
export function riverInfo(x, z, reach = 0) {
  let best = null;
  for (const rv of LAVA.rivers) {
    const q = nearestOnPolyline(rv.pts, x, z);
    const p0 = rv.pts[q.i], p1 = rv.pts[q.i + 1];
    const hw = lerp(p0[3], p1[3], q.t);
    if (q.d > hw + reach) continue;
    if (!best || q.d < best.d) best = { river: rv.name, d: q.d, s: q.s, u: q.s / rv.len, y: lerp(p0[2], p1[2], q.t), hw, dx: q.dx, dz: q.dz };
  }
  return best;
}
/** metres to the nearest lava (lake shore or river edge); 99 far away */
export function lavaDist(x, z) {
  let d = 99;
  const ld = lakeDist(x, z);
  if (ld < 2.5) {
    const cw = ld < 1.0 ? causewayIn(x, z) : -1;
    d = Math.min(d, cw > 0 ? cw : Math.max(0, (ld - 1) * LAKE.r));
  }
  {
    const gd = lagoonDist(x, z);
    if (gd < 3) d = Math.min(d, Math.max(0, (gd - 1) * LAVA.lagoon.r));
  }
  for (const rv of LAVA.rivers) {
    const q = nearestOnPolyline(rv.pts, x, z);
    if (q.d > 12) continue;
    d = Math.min(d, Math.max(0, q.d - lerp(rv.pts[q.i][3], rv.pts[q.i + 1][3], q.t)));
  }
  return d;
}
/** water surface height at (x, z) (the quench pools and the spring's run), or null */
export function waterLevelAt(x, z) {
  const p = poolAt(x, z);
  if (p.d < 1.02) return p.pool.y;
  const q = nearestOnPolyline(SPRING.pts, x, z);
  if (q.d < 0.3) return lerp(SPRING.pts[q.i][2], SPRING.pts[q.i + 1][2], q.t);
  // (Lowlands) the Ashwood's warm stream and its pool
  if (x < -50 && x > -95 && z > 20 && z < 42) {
    const P = STREAM.pool;
    if (Math.hypot(x - P.x, z - P.z) < P.r) return P.y;
    const s2 = nearestOnPolyline(STREAM.pts, x, z);
    if (s2.d < STREAM.hw) return lerp(STREAM.pts[s2.i][2], STREAM.pts[s2.i + 1][2], s2.t);
  }
  return null;
}
export function waterDepthAt(x, z) {
  const l = waterLevelAt(x, z);
  return l === null ? 0 : Math.max(0, l - height(x, z));
}

// ---------------------------------------------------------------------------------------------
// the glowing cracks: thin seams of orange in the rock and ash (the terrain draws them; others may read them).
// { name, pts: [[x, z], ...] (about 0.4 m apart), w (seam half width), glow (0..1 strength) }. Hand-placed ones (by
// the eggs, the forges, the lava) and seeded wanderers across the floor and up the walls.

export const CRACKS = [];
// (Nov 29, look round 1, T4) Cracks read as glowing worms and letters: an X where two wanderers crossed by the square,
// Y and K forks. Now no crack may cross or touch another (a walk stops 0.6 m short of any other crack), a fork leaves
// its parent at 25 to 35 degrees, at least 1.2 m from the parent's ends, and runs at most half the parent's length; a
// crack whose box holds more than two other cracks' ends is dropped (no clusters that spell). Fewer wander the open
// slopes; more run along the lava's banks and the cliffs' feet, where the heat is.
{
  // every crack point so far, in a 1 m spatial hash: [x, z, crack index]
  const GRID = new Map();
  const key = (x, z) => `${Math.floor(x)}:${Math.floor(z)}`;
  const addPts = (pts, id) => { for (const [x, z] of pts) { const k = key(x, z); if (!GRID.has(k)) GRID.set(k, []); GRID.get(k).push([x, z, id]); } };
  const nearOther = (x, z, id, r, skip) => {
    for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) {
      const c = GRID.get(`${i}:${j}`);
      if (!c) continue;
      for (const [px, pz, o] of c) if (o !== id && Math.hypot(px - x, pz - z) < r && !(skip && skip(px, pz, o))) return true;
    }
    return false;
  };
  const ENDS = []; // [x, z, crack index]
  let nextId = 0;
  // a wandering crack from (x, z) heading a (radians), n steps of `step` m, avoiding what reserved() keeps clear and
  // every other crack (skip: points of the parent a branch may start beside)
  const walk = (name, x, z, a, n, { step = 0.42, wob = 0.34, w = 0.07, glow = 0.8, seed = 1, avoid = true, skip = null, solo = false } = {}) => {
    const id = nextId;
    const pts = [[x, z]];
    let ang = a, turned = 0;
    if (!solo && nearOther(x, z, id, 0.6, skip)) return [];
    for (let k = 0; k < n; k++) {
      ang += (hash2(k, seed, 781) - 0.5) * wob + Math.sin(k * 0.37 + seed) * 0.08;
      let nx = x + Math.cos(ang) * step, nz = z + Math.sin(ang) * step;
      // blocked ahead: try turning a little either way before giving up (cracks skirt round paths and houses)
      if (avoid && blocked(nx, nz)) {
        let ok = false;
        // (only twice in a run, and never by much: a crack that curls round reads as a letter)
        if (turned < 2) for (const turn of [0.45, -0.45, 0.8, -0.8]) {
          const a2 = ang + turn;
          const tx = x + Math.cos(a2) * step, tz = z + Math.sin(a2) * step;
          if (!blocked(tx, tz)) { ang = a2; nx = tx; nz = tz; ok = true; turned++; break; }
        }
        if (!ok) break;
      }
      // never across or against another crack
      if (!solo && nearOther(nx, nz, id, 0.6, skip)) break;
      x = nx; z = nz;
      pts.push([+x.toFixed(2), +z.toFixed(2)]);
    }
    if (pts.length < 4) return [];
    // no clusters: the crack's box (plus 0.8 m) may hold at most two other cracks' ends
    if (!solo) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [px, pz] of pts) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
      let ends = 0;
      for (const [ex, ez, o] of ENDS) if (ex > x0 - 0.8 && ex < x1 + 0.8 && ez > z0 - 0.8 && ez < z1 + 0.8 && !(skip && skip(ex, ez, o))) ends++;
      if (ends > 2) return [];
    }
    CRACKS.push({ name, pts, w, glow });
    addPts(pts, id);
    ENDS.push([pts[0][0], pts[0][1], id], [pts[pts.length - 1][0], pts[pts.length - 1][1], id]);
    nextId++;
    return pts;
  };
  const blocked = (x, z) => {
    if (edgeDist(x, z) < 1.5) return true;
    if (lakeDist(x, z) < 1.08) return true;
    const p = pathAt(x, z);
    if (p.d < p.w + 0.65) return true;
    for (const l of LOTS) if (rectDist(l, x, z) < 1.4) return true;
    if (rectDist(SITES.plaza, x, z) < 1.0) return true;
    for (const rv of LAVA.rivers) {
      const q = nearestOnPolyline(rv.pts, x, z);
      if (q.d < lerp(rv.pts[q.i][3], rv.pts[q.i + 1][3], q.t) + 0.35) return true;
    }
    if (poolAt(x, z).d < 1.3) return true;
    // (cliffs are the basalt columns' faces: a crack there would hide behind them)
    if (slopeRaw(x, z) > 46) return true;
    return false;
  };
  const slopeRaw = (x, z) => {
    const e = 0.5;
    const hx = (heightRaw(x + e, z) - heightRaw(x - e, z)) / (2 * e), hz = (heightRaw(x, z + e) - heightRaw(x, z - e)) / (2 * e);
    return Math.atan(Math.hypot(hx, hz)) * 180 / Math.PI;
  };
  // hand-placed: the marshmallow's crack, round the hammer's crater (the eggs read these by name)
  walk('marshmallow', SITES.eggMarshmallow.x - 2.2, SITES.eggMarshmallow.z - 0.6, 0.15, 14, { seed: 3, glow: 1 });
  walk('crater', SITES.eggCrater.x + 0.9, SITES.eggCrater.z + 0.2, 0.5, 6, { seed: 5, glow: 0.9, avoid: false });
  walk('crater2', SITES.eggCrater.x - 0.8, SITES.eggCrater.z - 0.6, 3.6, 5, { seed: 6, glow: 0.8, avoid: false });
  let seed = 11;
  const tryAt = (x, z, a, n, o = {}) => { seed++; if (!blocked(x, z)) return walk(`c${seed}`, x, z, a, n, { seed, ...o }); return []; };
  // a fork off a crack: from 1.2 m or more inside its ends, 25 to 35 degrees off its run, at most half its length
  const fork = (main, k, o = {}) => {
    if (main.length < 10) return;
    const j = Math.floor(main.length * (0.35 + hash2(k, 26, 815) * 0.3));
    if (j < 3 || j > main.length - 4) return;
    const dir = Math.atan2(main[j + 1][1] - main[j][1], main[j + 1][0] - main[j][0]);
    const [fx, fz] = main[j];
    const pid = nextId - 1;
    const n = Math.min(Math.floor(main.length / 2) - 1, 4 + Math.floor(hash2(k, 28, 819) * 6));
    seed++;
    walk(`b${seed}`, fx, fz, dir + (hash2(k, 27, 817) < 0.5 ? -1 : 1) * (0.45 + hash2(k, 30, 823) * 0.15), n, {
      seed, glow: 0.5, w: 0.055, wob: 0.12, ...o,
      // the parent's own points near the fork don't count as a crossing
      skip: (px, pz, id) => id === pid && Math.hypot(px - fx, pz - fz) < 1.3,
    });
  };
  // off the lake's shore (all round it: the hottest ground)
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * TAU + 0.3;
    const r = LAKE.r * (1.1 + hash2(k, 1, 781) * 0.1);
    tryAt(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r, a + (hash2(k, 2, 783) - 0.5) * 0.8, 6 + Math.floor(hash2(k, 3, 785) * 10), { glow: 0.85 });
  }
  // off the rivers' banks, short, running out from the lava
  for (const rv of LAVA.rivers) {
    for (let s = 2; s < rv.len - 2; s += 1.7) {
      const p = pointAlong(rv.pts, s);
      const q = nearestOnPolyline(rv.pts, p[0], p[1]);
      const side = hash2(Math.round(s * 10), rv.name.length, 787) > 0.5 ? 1 : -1;
      const nx = -q.dz * side, nz = q.dx * side;
      const hw = lerp(rv.pts[q.i][3], rv.pts[q.i + 1][3], q.t);
      if (hash2(Math.round(s * 7), 9, 789) > 0.75) continue;
      tryAt(p[0] + nx * (hw + 0.6), p[1] + nz * (hw + 0.6), Math.atan2(nz, nx) + (hash2(Math.round(s), 4, 791) - 0.5) * 1.2, 4 + Math.floor(hash2(Math.round(s * 3), 5, 793) * 8), { glow: 0.85 });
    }
  }
  // along the cliffs' feet inside the crater (heat creeps out where the walls meet the floor): a crack runs along the
  // foot, square to the fall line
  for (let k = 0; k < 260; k++) {
    const a = hash2(k, 41, 831) * TAU, r = 8 + Math.sqrt(hash2(k, 42, 833)) * 30;
    const x = CRATER.x + Math.cos(a) * r, z = CRATER.z + Math.sin(a) * r;
    if (craterDist(x, z) > -2 || blocked(x, z)) continue;
    const e = 1.6;
    const hx = (heightRaw(x + e, z) - heightRaw(x - e, z)) / (2 * e), hz = (heightRaw(x, z + e) - heightRaw(x, z - e)) / (2 * e);
    const g = Math.hypot(hx, hz);
    // the foot: gentle here, steep a couple of metres uphill
    if (g > 0.35 || g < 0.04) continue;
    const ux = x - (hx / g) * 2.4, uz = z - (hz / g) * 2.4; // (downhill is -grad; uphill is +grad)
    const ux2 = x + (hx / g) * 2.4, uz2 = z + (hz / g) * 2.4;
    void ux; void uz;
    if (Math.max(slopeRaw(ux2, uz2), slopeRaw(x + (hx / g) * 1.6, z + (hz / g) * 1.6)) < 40) continue;
    tryAt(x, z, Math.atan2(hx, -hz) + (hash2(k, 43, 835) - 0.5) * 0.5, 5 + Math.floor(hash2(k, 44, 837) * 8), { glow: 0.7, wob: 0.24 });
  }
  // the crater floor: a loose web (the town's ground is warm underfoot), a few branching
  for (let k = 0; k < 120; k++) {
    const a = hash2(k, 21, 805) * TAU, r = Math.sqrt(hash2(k, 22, 807)) * 30;
    const x = CRATER.x + 6 + Math.cos(a) * r * 1.1, z = CRATER.z + 10 + Math.sin(a) * r * 0.8;
    if (craterDist(x, z) > -3) continue;
    seed++;
    if (blocked(x, z)) continue;
    const main = walk(`f${seed}`, x, z, hash2(k, 23, 809) * TAU, 8 + Math.floor(hash2(k, 24, 811) * 12), { seed, glow: 0.55 + hash2(k, 25, 813) * 0.3, wob: 0.26 });
    if (main.length > 11 && hash2(k, 29, 821) < 0.45) fork(main, k);
  }
  // the aprons and the outer slopes: a sparse scatter (the ash there is cool)
  for (let k = 0; k < 60; k++) {
    const x = -58 + hash2(k, 7, 795) * 116, z = -58 + hash2(k, 8, 797) * 112;
    if (heartDist(x, z) < 4 || craterDist(x, z) < 1) continue;
    tryAt(x, z, hash2(k, 9, 799) * TAU, 5 + Math.floor(hash2(k, 10, 801) * 10), { glow: 0.4 + hash2(k, 11, 803) * 0.3, wob: 0.26 });
  }
}

// (Lowlands) the Old Lava Tube's walls glow faintly at their feet, and the Glass Spire has glowing seams running down
// its faces (hand-placed, no wander: each is its own line, none cross)
{
  const len = polylineLength(TUBE.pts);
  for (const side of [-1, 1]) {
    const pts = [];
    for (let s0 = 1.2; s0 < len - 1.2; s0 += 0.42) {
      const p = pointAlong(TUBE.pts, s0), p1 = pointAlong(TUBE.pts, Math.min(len, s0 + 0.2));
      let tx = p1[0] - p[0], tz = p1[1] - p[1];
      const tl = Math.hypot(tx, tz) || 1;
      const off = TUBE.hw - 0.25 + (vnoise(s0 * 0.4, side, 2071) - 0.5) * 0.2;
      pts.push([+(p[0] - (tz / tl) * off * side).toFixed(2), +(p[1] + (tx / tl) * off * side).toFixed(2)]);
    }
    // (look round 2, R2-T3: hot enough to read through every skylight at night)
    CRACKS.push({ name: `tube${side > 0 ? 'R' : 'L'}`, pts, w: 0.07, glow: 0.95 });
  }
  // (look round 2, R2-T5) the spire's seams follow its facets: they wander down the faces in kinked runs, never a
  // straight ruler, and never fork (a fork on the steep faces reads as a letter); broken where the spiral ledge crosses
  const spiralP = PATHS.find((p) => p.name === 'spiral').pts;
  const offLedge = (x, z) => nearestOnPolyline(spiralP, x, z).d > 1.15;
  const push = (name, pts, glow) => {
    let run = [];
    let part = 0;
    const flush = () => { if (run.length >= 4) CRACKS.push({ name: part ? `${name}_${part}` : name, pts: run, w: 0.07, glow }); if (run.length) part++; run = []; };
    for (const p of pts) { if (offLedge(p[0], p[1])) run.push(p); else flush(); }
    flush();
  };
  for (let k = 0; k < 7; k++) {
    let a = (k / 7) * TAU + 0.4 + (hash2(k, 1, 2073) - 0.5) * 0.5;
    const pts = [];
    let dir = hash2(k, 2, 2075) < 0.5 ? -1 : 1, left = 4 + Math.floor(hash2(k, 3, 2077) * 4);
    let n = 0;
    for (let r = SPIRE.platform + 0.4; r < SPIRE.coneR + 0.4; r += 0.42, n++) {
      a += dir * (0.025 + hash2(k, n, 2079) * 0.05);
      if (--left <= 0) { dir = -dir; left = 4 + Math.floor(hash2(k, n + 50, 2081) * 5); }
      pts.push([+(SPIRE.x + Math.cos(a) * r).toFixed(2), +(SPIRE.z + Math.sin(a) * r).toFixed(2)]);
    }
    push(`spire${k}`, pts, 0.95);
  }
}

// ---------------------------------------------------------------------------------------------
// ground queries

const BUILDINGS = LOTS.map((l) => l.key);
/** the building lot whose footprint (plus m metres) holds (x, z), or null */
export function buildingAt(x, z, m = 0) {
  for (const l of LOTS) if (rectDist(l, x, z) < m) return l.key;
  return null;
}
const inPlaza = (x, z, m = 0) => rectDist(SITES.plaza, x, z) < m;

/** 0..1: the cinder fields (red-brown gravel): the floor round the lake and the river, the breach, the outer south */
function cinderK(x, z) {
  const n = fbm(x * 0.09 + 4, z * 0.09 - 7, 3, 811);
  const nearLava = 1 - smoothstep(2, 9, lavaDist(x, z));
  const breach = 1 - smoothstep(8, 16, Math.hypot(x - 30, z - 26));
  const south = smoothstep(6, 16, z) * (1 - smoothstep(48, 58, Math.hypot(x - CENTRE.x, z - CENTRE.z)));
  const coneK = CONES.reduce((m, c) => Math.max(m, 1 - smoothstep(c.r * 0.6, c.r * 1.8, Math.hypot(x - c.x, z - c.z))), 0);
  return clamp(Math.max(nearLava * 0.6, breach * 0.6, south * 0.5, coneK) * smoothstep(0.4, 0.62, n + 0.1) + coneK * 0.4);
}

/** ground for footsteps and decals: 'rock' | 'ash' | 'cinder' | 'stone' | 'wood' | 'iron' | 'lava' | 'water' | 'crust' */
export function surfaceAt(x, z) {
  const b = BRIDGES.find((bb) => bb.heightAt(x, z) !== null);
  if (b) return b.kind === 'iron' ? 'iron' : b.kind === 'chain' ? 'wood' : 'stone';
  if (lavaAt(x, z) !== null) return 'lava';
  if (waterDepthAt(x, z) > 0.03) return 'water';
  if (stairAt(x, z) !== null) return 'stone';
  if (inPlaza(x, z, 0.2) || buildingAt(x, z)) return 'stone';
  const p = pathAt(x, z);
  if (p.d < p.w) {
    if (p.kind === 'track') return 'ash';
    return 'stone';
  }
  // (Lowlands) the quays and pads are stone, the obsidian glass is rock underfoot, the dunes and the Ashwood's soil ash
  if (lowK(x, z) > 0.5) {
    if (zones.quay(x, z) > 0.5) return 'stone';
    if (glassAt(x, z) > 0.5 || (inSpireStrip(x, z) && obsidianK(x, z) > 0.5)) return 'rock';
    if (slopeAt(x, z) > 40) return 'rock';
    return 'ash';
  }
  const q = nearestOnPolyline(RAILS.pts, x, z);
  if (q.d < 0.75) return 'iron';
  if (flowAt(x, z) > 0.5) return 'crust';
  if (slopeAt(x, z) > 40) return 'rock';
  if (cinderK(x, z) > 0.5) return 'cinder';
  return 'ash';
}

/** ash depth (0 to 0.4 m): deeper in hollows, thin on slopes, 0 on paths, stone, rock, crust, cinder, lava and water */
export function ashDepthAt(x, z) {
  const s = surfaceAt(x, z);
  if (s !== 'ash') return s === 'cinder' ? 0.02 : 0;
  const h = height(x, z);
  let avg = 0;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    avg += height(x + Math.cos(a) * 2, z + Math.sin(a) * 2);
  }
  const cav = avg / 6 - h;
  const sl = slopeAt(x, z);
  let d = 0.18 + clamp(cav * 0.3, -0.12, 0.16) + (fbm(x * 0.21 + 4, z * 0.21, 2, 821) - 0.5) * 0.12;
  d *= 1 - smoothstep(26, 40, sl);
  const p = pathAt(x, z);
  d *= smoothstep(p.w, p.w + 0.8, p.d);
  d *= smoothstep(0.5, 3, lavaDist(x, z));
  return clamp(d, 0, 0.4);
}

// ---------------------------------------------------------------------------------------------
// zones (0..1 weights) for planting and dressing

export const zones = {
  /** the town: the square, its houses, the slope's terraces, the Lantern Row */
  town(x, z) {
    const sq = 1 - smoothstep(10, 17, Math.hypot(x - 8.6, (z - 4.6) * 1.1));
    const row = 1 - smoothstep(2, 7, rectDist({ ...ROW, w: 38, d: 12 }, x, z));
    const slope = 1 - smoothstep(3, 8, rectDist({ x: 3, z: -11, w: 22, d: 12, ry: 0 }, x, z));
    return clamp(Math.max(sq, row, slope * 0.7));
  },
  /** open ash slopes (soft, warm dark grey): the outer slopes and the floor's quiet corners */
  ash(x, z) {
    if (edgeDist(x, z) < 0.5) return 0;
    const s = surfaceAt(x, z);
    return s === 'ash' ? clamp(1 - zones.town(x, z) * 0.8) * (1 - smoothstep(32, 42, slopeAt(x, z))) : 0;
  },
  /** cinder fields (red-brown gravel) */
  cinder(x, z) {
    return clamp(cinderK(x, z) * (1 - zones.town(x, z)));
  },
  /** the old cooled lava flows */
  flow(x, z) {
    return flowAt(x, z);
  },
  /** ore and coal: the Old Mine's terrace and the cart station */
  ore(x, z) {
    const m = 1 - smoothstep(4, 9, Math.hypot(x - SITES.mine.x, z - SITES.mine.z));
    const st = 1 - smoothstep(2, 4, Math.hypot(x - SITES.cartStation.x, z - SITES.cartStation.z));
    return clamp(Math.max(m, st * 0.6));
  },
  /** sheltered pockets for hardy ferns: under the inner walls' feet, shaded, away from the lava's heat */
  ferns(x, z) {
    const n = fbm(x * 0.12 + 2, z * 0.12 - 5, 2, 831);
    const foot = smoothstep(12, 22, slopeAt(x, z)) * (1 - smoothstep(30, 38, slopeAt(x, z)));
    const cool = smoothstep(4, 9, lavaDist(x, z));
    const nearPools = 1 - smoothstep(4, 9, Math.hypot(x - SITES.quench.x, z - SITES.quench.z));
    return clamp(Math.max(foot * cool * smoothstep(0.5, 0.68, n), nearPools * smoothstep(0.42, 0.6, n)) * (craterDist(x, z) < 0 ? 1 : 0.5));
  },
  /** fire lilies: open warm ground a few metres from the lava (they like the heat), and round the town's edges */
  lilies(x, z) {
    const d = lavaDist(x, z);
    const warm = smoothstep(1.2, 2.5, d) * (1 - smoothstep(5, 9, d));
    const n = fbm(x * 0.2 + 7, z * 0.2, 2, 833);
    return clamp(warm * smoothstep(0.45, 0.62, n) * (1 - smoothstep(24, 34, slopeAt(x, z))));
  },
  /** glowing mushrooms: the mine and shady corners at the walls' feet */
  mushrooms(x, z) {
    const mine = 1 - smoothstep(MINE.hw + 1, MINE.hw + 4, nearestOnPolyline([[MINE.mouth.x, MINE.mouth.z], [MINE.back.x, MINE.back.z]], x, z).d);
    const n = fbm(x * 0.25 - 3, z * 0.25 + 1, 2, 835);
    const shade = smoothstep(18, 30, slopeAt(x, z)) * smoothstep(0.6, 0.75, n) * (craterDist(x, z) < 0 ? 1 : 0);
    return clamp(Math.max(mine, shade * 0.6));
  },
  /** charred dead trees: the outer slopes and the crater floor's quiet south-west */
  trees(x, z) {
    const n = fbm(x * 0.06 + 11, z * 0.06 - 2, 3, 837);
    const outer = smoothstep(2, 6, craterDist(x, z)) * smoothstep(3, 6, edgeDist(x, z));
    const floorSW = 1 - smoothstep(6, 12, Math.hypot(x + 24, z - 16));
    return clamp(Math.max(outer, floorSW * 0.8) * smoothstep(0.45, 0.6, n) * (1 - smoothstep(30, 40, slopeAt(x, z))) * smoothstep(3, 6, lavaDist(x, z)));
  },
  /** lichen in rust and ochre on the rocks: steep faces and crests, cooler ones */
  lichen(x, z) {
    return clamp(smoothstep(30, 45, slopeAt(x, z)) * smoothstep(0.5, 0.7, vnoise(x * 0.3 + 2, z * 0.3, 839)) * smoothstep(3, 8, lavaDist(x, z)));
  },
  /** bare basalt (cliffs, columns): the inner walls and the crest */
  basalt(x, z) {
    return clamp(smoothstep(36, 48, slopeAt(x, z)));
  },
};
// (Lowlands) the crater island's zones stay on the heart: the lobes are planted from their own zones below, by their
// builders, so nothing of the old dressing spills down onto them unasked
const heartK = (x, z) => smoothstep(-1.5, 1, heartDist(x, z));
for (const k of ['ash', 'cinder', 'flow', 'ferns', 'lilies', 'mushrooms', 'trees', 'lichen', 'basalt']) {
  const f = zones[k];
  zones[k] = (x, z) => { const h = heartK(x, z); return h > 0 ? f(x, z) * h : 0; };
}
const lowK = (x, z) => (edgeDist(x, z) > 0.5 ? 1 - heartK(x, z) : 0);
const inFlats = (x, z) => lowK(x, z) > 0 && lobeKind(x, z) === 'flats' && !inSpireStrip(x, z);
/** 0..1: the Flats' ash dunes (their outer half, where the dunes run) */
function duneK(x, z) {
  if (!inFlats(x, z)) return 0;
  return smoothstep(62, 76, Math.hypot(x - CENTRE.x, z - CENTRE.z)) * smoothstep(0.4, 0.7, fbm(x * 0.04 + 2, z * 0.04, 2, 2045));
}
/** 0..1: obsidian glass: the Flats' sheets of black glass (not on the dunes, the ways, the vents' rims), the spire */
function obsidianK(x, z) {
  if (lowK(x, z) <= 0) return 0;
  if (inSpireBox(x, z)) return isletDist(x, z) <= 0.5 ? 0 : clamp(smoothstep(0.35, 0.55, fbm(x * 0.2, z * 0.2, 2, 2051)) * 0.7 + (Math.hypot(x - SPIRE.x, z - SPIRE.z) < SPIRE.coneR + 1 ? 0.6 : 0));
  if (!inFlats(x, z)) return 0;
  const n = fbm(x * 0.045 + 9, z * 0.045 - 3, 3, 2053);
  const inner = 1 - smoothstep(-26, -10, heartDist(x, z));
  return clamp(smoothstep(0.3, 0.42, n) * (1 - duneK(x, z) * 1.4) * smoothstep(1.5, 4, edgeDist(x, z)) * (0.6 + 0.4 * inner));
}
/**
 * (look round 2, R2-T1) the Flats' glass as flow lobes: over 0.5 inside a sheet. The plan's obsidian zone with two
 * scales of rounded tongues on its edge (pahoehoe, never a stair), kept off the old flows, the ways, the mouths and
 * the steep ground. terrain-glass.js draws the sheets along its 0.5 contour; the ground paints its dark crust under.
 */
export function glassAt(x, z) {
  if (!inFlats(x, z)) return 0;
  const o = obsidianK(x, z);
  if (o <= 0.02) return 0;
  let g = o + (vnoise(x * 0.3 + 4, z * 0.3 - 2, 2081) - 0.5) * 0.55 + (vnoise(x * 0.85 - 1, z * 0.85 + 6, 2083) - 0.5) * 0.2;
  g -= smoothstep(0.1, 0.35, flowAt(x, z)) * 1.4;
  for (const m of MOUTHS) {
    const d = Math.hypot(x - m.x, z - m.z);
    if (d < m.r * 1.6) g -= (1 - smoothstep(m.r * 1.0, m.r * 1.6, d + (vnoise(x * 0.7, z * 0.7, 2084) - 0.5) * 1.6)) * 1.4;
  }
  const p = pathAt(x, z);
  if (p.d < p.w + 1.6 && !p.onBridge) g -= (1 - smoothstep(p.w + 0.25, p.w + 1.5, p.d)) * 1.4;
  return g * (1 - smoothstep(12, 20, slopeAt(x, z)));
}
Object.assign(zones, {
  /** (look round 2) the Flats' glass sheets as drawn (over 0.5 inside a sheet): glassAt */
  glass: glassAt,
  /** any of the Lowlands (the lobes, the spur, the spire's islet) */
  lowland: (x, z) => lowK(x, z),
  /** the Obsidian Flats' glass sheets and the spire's obsidian */
  obsidian: obsidianK,
  /** the Flats' ash dunes */
  dunes: duneK,
  /** ash grass the Ashbacks graze: the Flats' edges (between the glass and the dunes) and the Ashwood's open edge */
  ashGrass(x, z) {
    if (lowK(x, z) <= 0) return 0;
    const k = lobeKind(x, z);
    const n = fbm(x * 0.09 + 3, z * 0.09 + 1, 2, 2055);
    if (k === 'flats') return clamp((1 - obsidianK(x, z) * 1.6) * (1 - duneK(x, z)) * smoothstep(0.42, 0.6, n));
    if (k === 'ashwood') return clamp((1 - zones.ashwood(x, z)) * smoothstep(0.4, 0.58, n) * smoothstep(2, 6, edgeDist(x, z)));
    return 0;
  },
  /** the Ashwood: tall fire-adapted trees (dense in the valley, thinning to the edges and the stones' clearing) */
  ashwood(x, z) {
    if (lowK(x, z) <= 0 || lobeKind(x, z) !== 'ashwood' || inSpireStrip(x, z)) return 0;
    const n = fbm(x * 0.07 + 13, z * 0.07 - 6, 3, 2057);
    const clearing = 1 - smoothstep(6, 10, Math.hypot(x - SITES.standingStones.x, z - SITES.standingStones.z));
    const hut = 1 - smoothstep(4, 7, rectDist(SITES.woodcutter, x, z));
    return clamp(smoothstep(0.36, 0.55, n) * smoothstep(3, 8, edgeDist(x, z)) * smoothstep(2, 5, -heartDist(x, z)) * (1 - clearing) * (1 - hut));
  },
  /** the Ashwood's floor: dark soil and leaf litter (where the trees are and round them) */
  litter(x, z) {
    if (lowK(x, z) <= 0 || lobeKind(x, z) !== 'ashwood' || inSpireStrip(x, z)) return 0;
    return clamp(0.35 + zones.ashwood(x, z) * 0.9) * smoothstep(1, 3, edgeDist(x, z));
  },
  /** the harbour's built ground: the quays and the lots' pads */
  quay(x, z) {
    let k = 0;
    for (const l of LOWLAND_LOTS) if (l.kind !== 'hut') k = Math.max(k, 1 - smoothstep(-0.2, 0.6, rectDist(l, x, z)));
    return k;
  },
});

// ---------------------------------------------------------------------------------------------
// reserved ground (don't plant trees or scatter rocks here)

const near = (s, x, z, r) => Math.hypot(x - s.x, z - s.z) < r;

/** true where buildings, the square, paths, stairs, lava, water, bridges, rails, the mine and the forges are (plus margin m) */
export function reserved(x, z, m = 0.5) {
  if (edgeDist(x, z) < 1.2) return true;
  const S = SITES;
  if (inPlaza(x, z, m + 0.6)) return true;
  if (buildingAt(x, z, m + 0.8)) return true;
  if (near(S.spawn, x, z, 1.8 + m) || near(S.brazier, x, z, 1.8 + m)) return true;
  for (const k of ['forge1Anvil', 'forge2Anvil', 'forge3Anvil', 'forge4Anvil', 'forge5Anvil', 'oreHeap1', 'oreHeap2', 'coalHeap', 'waterwheel', 'ravenNest', 'lookout', 'eggSnowman', 'eggMitten', 'eggMarshmallow', 'eggCrater', 'gatePierW', 'gatePierE']) if (near(S[k], x, z, 1.4 + m)) return true;
  for (const k of ['mural1', 'mural2', 'mural3', 'mural4', 'mural5', 'mural6', 'mural7']) if (near(S[k], x, z, 1.2 + m)) return true;
  if (rectDist({ ...GREAT_FORGE.face, d: 9, z: GREAT_FORGE.face.z + 4.2 }, x, z) < m) return true;
  // (Lowlands) the lots, the tube and its portals, the stream and its pool, the lagoon, the geysers and vents, the
  // stones' ring, the mirror, the spire's cone, the eggs' spots
  if (heartDist(x, z) < 0 || inSpireStrip(x, z)) {
    for (const l of LOWLAND_LOTS) if (rectDist(l, x, z) < m + 0.8) return true;
    if (nearestOnPolyline(TUBE.pts, x, z).d < TUBE.hw + 1.2 + m) return true;
    if (nearestOnPolyline(STREAM.pts, x, z).d < STREAM.hw + 0.5 + m || Math.hypot(x - STREAM.pool.x, z - STREAM.pool.z) < STREAM.pool.r + 0.6 + m) return true;
    if (lagoonDist(x, z) < 1.15) return true;
    for (const [gx, gz] of [...S.geysers, ...S.emberVents]) if (Math.hypot(x - gx, z - gz) < 1.8 + m) return true;
    const ss = S.standingStones;
    if (Math.abs(Math.hypot(x - ss.x, z - ss.z) - ss.r) < 1.0 + m) return true;
    for (const k of ['mirror', 'eggBirthday', 'eggBottle', 'barge']) if (near(S[k], x, z, 1.6 + m)) return true;
    if (Math.hypot(x - SPIRE.x, z - SPIRE.z) < SPIRE.coneR + 0.8) return true;
  }
  if (lavaDist(x, z) < 0.6 + m) return true;
  if (lakeDist(x, z) < 1.05) return true;
  if (poolAt(x, z).d < 1.25 + m * 0.2) return true;
  if (nearestOnPolyline(SPRING.pts, x, z).d < 0.7 + m) return true;
  const p = pathAt(x, z);
  if (p.d < p.w + 0.4 + m) return true;
  for (const b of BRIDGES) if (nearestOnPolyline([[b.a.x, b.a.z], [b.b.x, b.b.z]], x, z).d < b.hw + 0.8 + m) return true;
  if (nearestOnPolyline(RAILS.pts, x, z).d < 1.2 + m) return true;
  const c = nearestOnPolyline([[MINE.mouth.x + MINE.dir[0] * 2, MINE.mouth.z + MINE.dir[1] * 2], [MINE.back.x, MINE.back.z]], x, z);
  if (c.d < MINE.hw + 0.6 + m) return true;
  if (Math.hypot(x - VENT.x, z - VENT.z) < VENT.throat + 1.4 + m) return true;
  // the Old Mine's sightline (nothing tall in front of its open floor from the default view)
  if (mineCap(x, z) < Infinity && terraceDist(TERRACE.mine, x, z) > -0.5 && Math.hypot(x - MINE.mouth.x, z - MINE.mouth.z) < 14) {
    const q = nearestOnPolyline([[MINE.mouth.x, MINE.mouth.z], [MINE.back.x, MINE.back.z]], x, z);
    if (q.d > MINE.hw - 0.3 || q.s < 0.2) return true;
  }
  // the Quench Pools' sightline (nothing tall in front of the terrace from the default view)
  {
    const Q = QUENCH_VIEW;
    const u = (x - z) * Math.SQRT1_2, v = (x + z) * Math.SQRT1_2;
    if (u > Q.u0 - 0.5 && u < Q.u1 + 0.5 && v > Q.v0 - 0.5 && v < 46 && terraceDist(TERRACE.quench, x, z) > -0.5) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// places (the HUD's place card) and walking

/** the place name at (x, z) for the HUD card: one of SITES' nine place names (or 'The Cloud Sea' off the island) */
export function placeAt(x, z) {
  if (edgeDist(x, z) < -2) return 'The Cloud Sea';
  const S = SITES;
  // (Lowlands) the lobes first: the spire's islet, the tube, then the lobe by its angle round the heart
  {
    const lb = lobeAt(x, z) || (inSpireStrip(x, z) ? 'spire' : heartDist(x, z) > 0 ? 'heart' : lobeKind(x, z));
    if (lb === 'spire') return S.spire.name;
    if (lb !== 'heart') {
      const q = nearestOnPolyline(TUBE.pts, x, z);
      if (q.d < TUBE.hw + 2.5 && q.s > 1 && q.s < polylineLength(TUBE.pts) - 1) return S.tube.name;
      if (lb === 'harbour') return S.harbour.name;
      if (lb === 'flats') return S.flats.name;
      if (lb === 'ashwood') return S.ashwood.name;
      return Math.hypot(x - S.flats.x, z - S.flats.z) < Math.hypot(x - S.ashwood.x, z - S.ashwood.z) ? S.flats.name : S.ashwood.name;
    }
  }
  const h = height(x, z);
  const d = (s) => Math.hypot(x - s.x, z - s.z);
  const cd = craterDist(x, z);
  if (cd > 1.5 && Math.hypot(x - 30, z - 26) > 14 && Math.hypot(x - 40, z - 34) > 12) return S.slopes.name;
  if (d(S.summit) < 8 && h > 29) return S.summit.name;
  if (d(S.greatForge) < 12 && h > 15.5 && z < -31) return S.greatForge.name;
  if (d(S.mine) < 9.5 && h > 11) return S.mine.name;
  if (rectDist({ ...ROW, w: 42, d: 15 }, x, z) < 0 && h > 9.5) return S.lanternRow.name;
  if (d(S.quench) < 10.5 && h > 5.2) return S.quench.name;
  if (lakeDist(x, z) < 1.45 || (x < -9 && d(S.lake) < 13)) return S.lake.name;
  if (d(S.gate) < 12 || d(S.landing) < 8) return S.gate.name;
  if (rectDist({ x: 8.6, z: 4.6, w: 30, d: 26, ry: 0 }, x, z) < 0) return S.square.name;
  // otherwise the nearest place
  let best = S.square, bd = Infinity;
  for (const k of ['gate', 'square', 'lake', 'quench', 'lanternRow', 'mine', 'greatForge', 'summit']) {
    const v = d(S[k]) - S[k].r;
    if (v < bd) { bd = v; best = S[k]; }
  }
  return best.name;
}

/**
 * can a walker stand at (x, z) on the plan's own ground (the scene adds the world's surfaces in front of this):
 * inside the rim, never on lava, out of the pools, on a path, a stair or a bridge, or on ground under about 40 degrees
 */
export function walkable(x, z) {
  if (bridgeAt(x, z) !== null) return true;
  if (edgeDist(x, z) < 0.7) return false;
  if (lavaAt(x, z) !== null) return false;
  if (lavaDist(x, z) < 0.25) return false;
  if (waterDepthAt(x, z) > 0.35) return false;
  if (Math.hypot(x - VENT.x, z - VENT.z) < VENT.throat + 0.6) return false;
  if (stairAt(x, z) !== null) return true;
  const p = pathAt(x, z);
  if (p.d < p.w + 0.3 && !p.onBridge) return true;
  return slopeAt(x, z) < 40;
}

/** the finale's walk for the Hearth Tortoise: from the lake up the causeway, the lane, the square, the stairs, the row, to the Great Forge */
SITES.tortoiseWalk = [[SITES.tortoise.x, SITES.tortoise.z], [-18.4, 0.8], ...PATH.causeway.pts.slice().reverse().map(([x, z]) => [x, z]), ...PATH.lane.pts.slice().reverse().slice(1).map(([x, z]) => [x, z]), [5.2, 2.6], ...PATH.rowStair.pts.slice(1).map(([x, z]) => [x, z]), ...PATH.row.pts.slice(1, 3).map(([x, z]) => [x, z]), ...PATH.forgeStair.pts.map(([x, z]) => [x, z]), [-11.6, -35.4], [SITES.tortoiseRest.x, SITES.tortoiseRest.z]];

export const BOUNDS = (() => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of rimPolygon(720)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  for (let i = 0; i < 360; i++) { const [x, z] = isletPoint((i / 360) * TAU); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0: Math.floor(x0 - 2), x1: Math.ceil(x1 + 2), z0: Math.floor(z0 - 2), z1: Math.ceil(z1 + 2) };
})();
