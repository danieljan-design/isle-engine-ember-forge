import * as THREE from 'three';
import { Rng, clamp, lerp } from '../../engine/noise.js';
import { Geo, tube, smoothPath, cluster, sphereDirs, gem, crownHeights } from '../homestead/flora-geo.js';

// The Lowlands' plant models (flora module, DESIGN 12):
//
//   ashwoodTree(v)        -> { bark, leaves, embers: Geo, height, crown, trunkR, snag }   the Ashwood's living trees:
//                            three fire-adapted kinds (tall and layered, spreading, broken with a dead snag), charred
//                            bark with ember cracks, crowns of wine to ember-red leaf pads with points of ember in
//                            their seams (look round 2, R2-FL1; see below)
//   hangingRoots(seed, len) -> Geo                                         a tangle of roots hanging from the Old Lava
//                            Tube's roof (modelled down from y 0: instance it at the roof's underside)
//
// The geometry's colour attribute is the flora convention (flora-geo.js): x = tone shift + 0.5, y = ramp2 blend,
// z = crown height for the leaf cells.

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// (look round 2, R2-FL1) the Ashwood's trees were one lollipop repeated: a thin stick under a round red ball. Now three
// fire-adapted kinds, each built once and drawn at three sizes (the instance's scale, a taller or squatter build by
// its own height scale) and turned every way, so no two read alike:
//   0 tall    a tall narrow tree, its crown in three or four layered pads up the top half on short limbs, gaps of
//             trunk between them, a bare dead limb low down, leaf sprouts hugging the trunk (fire-adapted trees
//             resprout from the bark)
//   1 spread  a short thick trunk forking into three long limbs that reach out and up to broad flat-topped pads at
//             different heights (an umbrella in layers, sky between them), one limb broken off bare, a fire scar
//   2 broken  a tree whose top snapped in a fire (a jagged splintered stub), its crown carried lopsided on two side
//             limbs and a low sucker, sprouts on the trunk; and beside it a bare dead snag with ember cracks
// Bark is charred (`fflora.awBark`) with a few ember cracks; the leaves run from deep wine through ember red to a few
// orange caps (`fflora.awLeaf`, `awLeafWarm`, per pad and per cluster), the pads' undersides dark. The embers geometry
// (`fflora.awEmber`, emissive) is the cracks in the bark and points of ember caught in the crowns' seams and on their
// undersides: by day a few orange flecks, at night the crowns glow in points instead of as a red mass.
// About 1.6k to 2.3k triangles a tree (bark about 0.6k, half of the old trees' 2.9k to 3.9k).
export const ASHWOOD_KINDS = [
  { name: 'tall', h: 9.4, crown: 2.1, trunkR: 0.46 },
  { name: 'spread', h: 8.0, crown: 3.7, trunkR: 0.56 },
  { name: 'broken', h: 7.4, crown: 3.1, trunkR: 0.48 },
];
// (flora.js builds one model per entry)
export const ASHWOOD_SPECS = ASHWOOD_KINDS;

/** a leaning, wavering line from below the ground up to height h (control points) */
function trunkLine(rng, h, lean, la, wob, n = 4) {
  const ca = Math.cos(la), sa = Math.sin(la);
  const ctrl = [V(0, -0.4, 0), V(0, 0.35, 0)];
  const ph = rng.float(0, TAU);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const off = lean * h * (0.6 * t * t + 0.4 * t);
    const side = Math.sin(t * 4.2 + ph) * wob;
    ctrl.push(V(ca * off - sa * side, h * t, sa * off + ca * side));
  }
  return ctrl;
}

/** a bark tube through control points (smoothed), tapering r0 to r1, with a root flare at the ground if flare > 0 */
function barkTube(bark, ctrl, r0, r1, { sides = 6, k = 2, flare = 0, cap = true, light = 0, rough = 0.16 } = {}) {
  const pts = ctrl.length > 2 ? smoothPath(ctrl, k) : ctrl.map((p) => p.clone());
  const radii = pts.map((p, i) => {
    const t = i / (pts.length - 1);
    return lerp(r0, r1, Math.pow(t, 0.85)) + (flare ? flare * r0 * Math.exp(-Math.max(0, p.y + 0.1) / (r0 * 1.5)) : 0);
  });
  tube(bark, pts, radii, { sides, rough, light: (t) => light - 0.03 + t * 0.05, blend: (t) => (flare && t < 0.06 ? 0.7 : 0), cap });
  return { pts, radii };
}

/** the point (and radius) on a line at height y (its first point at or over y) */
function at(line, y) {
  const { pts, radii } = line;
  for (let i = 0; i < pts.length; i++) if (pts[i].y >= y) return { p: pts[i].clone(), r: radii[i], i };
  const n = pts.length - 1;
  return { p: pts[n].clone(), r: radii[n], i: n };
}

/** a limb from `from` out to `to`, arching up by `arch`, tapering r0 to r1 */
function limb(bark, rng, from, to, r0, r1, { arch = 0.3, sides = 5, light = 0.02 } = {}) {
  const mid = from.clone().lerp(to, 0.5);
  const len = from.distanceTo(to);
  mid.y += arch * len * 0.35;
  mid.x += rng.float(-1, 1) * len * 0.06;
  mid.z += rng.float(-1, 1) * len * 0.06;
  return barkTube(bark, [from.clone(), mid, to.clone()], r0, r1, { sides, k: 2, light, rough: 0.1 });
}

/** splayed root claws over the ground */
function roots(bark, rng, r0, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.float(-0.35, 0.35);
    const len = r0 * rng.float(2.0, 3.0);
    const ca = Math.cos(a), sa = Math.sin(a);
    const rr = r0 * rng.float(0.5, 0.66);
    const pts = smoothPath([V(ca * r0 * 0.3, r0 * 0.6 + 0.15, sa * r0 * 0.3), V(ca * r0 * 0.95, 0.1, sa * r0 * 0.95), V(ca * len * 0.62, 0.0, sa * len * 0.62), V(ca * len, -0.1, sa * len)], 1);
    tube(bark, pts, pts.map((_, k) => rr * Math.pow(1 - k / pts.length, 1.3) + 0.04), { sides: 4, light: -0.05, blend: 1, cap: true });
  }
}

/** a snapped top: a few splinters standing up off the line's last ring, jagged heights */
function splinters(bark, rng, top, r) {
  const n = rng.int(3, 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.float(-0.4, 0.4);
    const b = V(top.x + Math.cos(a) * r * 0.55, top.y - 0.05, top.z + Math.sin(a) * r * 0.55);
    const t = V(b.x + Math.cos(a) * rng.float(0.02, 0.12), b.y + rng.float(0.25, 0.85), b.z + Math.sin(a) * rng.float(0.02, 0.12));
    tube(bark, [b, t], [r * rng.float(0.32, 0.45), 0.015], { sides: 3, light: 0.06, cap: true });
  }
}

/** an ember crack running up a bark line between t0 and t1 (shares of its length), a zig-zag strip just proud of it */
function crack(embers, rng, line, t0, t1, a0, w = 0.045) {
  const { pts, radii } = line;
  const n = pts.length - 1;
  const i0 = Math.round(t0 * n), i1 = Math.max(i0 + 1, Math.round(t1 * n));
  let a = a0;
  for (let i = i0; i < i1 && i < n; i++) {
    const a2 = a + rng.float(-0.4, 0.4);
    const p = pts[i], q = pts[i + 1];
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(a2), sb = Math.sin(a2);
    const ra = radii[i] * 1.09, rb = radii[i + 1] * 1.09;
    const wa = w * rng.float(0.7, 1.2), wb = w * rng.float(0.5, 1.1);
    const L = 0.12 + rng.float(-0.06, 0.06);
    // wound so the strip faces out (single sided)
    const v0 = embers.v(p.x + ca * ra + sa * wa, p.y, p.z + sa * ra - ca * wa, ca, 0.15, sa, L, 0);
    const v1 = embers.v(p.x + ca * ra - sa * wa, p.y, p.z + sa * ra + ca * wa, ca, 0.15, sa, L, 0);
    const v2 = embers.v(q.x + cb * rb - sb * wb, q.y, q.z + sb * rb + cb * wb, cb, 0.15, sb, L, 0);
    const v3 = embers.v(q.x + cb * rb + sb * wb, q.y, q.z + sb * rb - cb * wb, cb, 0.15, sb, L, 0);
    embers.quad(v0, v1, v2, v3);
    a = a2;
  }
}

/**
 * A pad of foliage: leaf clusters over a flattened dome (horizontal radius R, half thickness T) at c, the underside
 * flatter and dark, a ragged rim (some clusters left out), each pad its own tone (o.light) and warmth (o.warm: the
 * share of clusters on the ember-red ramp2). Points of ember go in the seams and on the underside (o.ember: the share
 * of clusters that carry one to three).
 */
function pad(leaves, embers, rng, c, R, T, o = {}) {
  const rz = R * rng.float(0.78, 1.0);
  const ry = rng.float(0, TAU), cr = Math.cos(ry), sr = Math.sin(ry);
  const padN = (x, y, z, out) => {
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * cr + dz * sr, lz = -dx * sr + dz * cr;
    const ux = lx / (R * R), uz = lz / (rz * rz);
    return out.set(ux * cr - uz * sr, (y - c.y) / (T * T) + 0.12 / T, ux * sr + uz * cr).normalize();
  };
  const cR = o.cr ?? 0.5;
  const n = clamp(Math.round(((R * rz * 2.6 + R * T * 1.4) / (cR * cR)) * (o.cover ?? 0.6)), 3, 22);
  const dirs = sphereDirs(n, rng, 0.5);
  const nrm = V();
  for (const d of dirs) {
    if (d.y < -0.6) continue;
    if (d.y < 0.6 && rng.chance(o.gap ?? 0.14)) continue; // a ragged rim with gaps
    const dy = d.y < 0 ? d.y * 0.55 : d.y;
    const lx = d.x * R, lz = d.z * rz;
    const depth = rng.float(0.78, 1.0);
    const p = V(c.x + (lx * cr - lz * sr) * depth, c.y + dy * T * depth, c.z + (lx * sr + lz * cr) * depth);
    const r = cR * rng.float(0.78, 1.25);
    padN(p.x, p.y, p.z, nrm);
    // the lit top a touch lighter, the underside and the deep clusters darker; some clusters ember-warm
    const light = (o.light ?? 0) + rng.float(-0.06, 0.06) + d.y * 0.05 - (d.y < -0.1 ? 0.12 : 0) - (1 - depth) * 0.3;
    const blend = rng.chance((o.warm ?? 0.25) * 0.7) ? 1 : 0;
    cluster(leaves, p, r, { axis: nrm.clone(), squash: 0.72, lump: 0.16, seed: rng.float(0, 100), canopyN: padN, k: 0.8, light, blend, low: true });
    // points of ember on the cluster's sides and underside (the seams between clusters and pads)
    if (embers && rng.chance(o.ember ?? 0.35)) {
      const m = rng.int(1, 2);
      for (let j = 0; j < m; j++) {
        const e = V(rng.float(-1, 1), rng.float(-1, 0.25), rng.float(-1, 1)).normalize();
        const q = p.clone().addScaledVector(e, r * rng.float(1.02, 1.14));
        const s = rng.float(0.045, 0.075);
        gem(embers, q.x, q.y, q.z, s, s * 1.15, rng.float(-0.12, 0.1), 0);
      }
    }
  }
  // a seam of ember under the pad's rim (where it overhangs the shade), broken into short runs
  if (embers) {
    const m = Math.round(R * 4.2);
    let a = rng.float(0, TAU);
    for (let j = 0; j < m; j++) {
      a += (TAU / m) * rng.float(0.6, 1.4);
      if (rng.chance(0.35)) continue;
      const k = rng.float(0.72, 0.95);
      const lx = Math.cos(a) * R * k, lz = Math.sin(a) * rz * k;
      const s = rng.float(0.045, 0.07);
      gem(embers, c.x + lx * cr - lz * sr, c.y - T * rng.float(0.32, 0.5), c.z + lx * sr + lz * cr, s, s, rng.float(-0.15, 0.05), 0);
    }
  }
  // a dark core so the pad never shows through itself
  cluster(leaves, c.clone().add(V(0, -T * 0.15, 0)), Math.min(R, rz) * 0.62, { axis: V(0, 1, 0), squash: 0.55, lump: 0.15, seed: rng.float(0, 100), canopyN: padN, k: 0.8, light: (o.light ?? 0) - 0.2, blend: 0, low: true });
  // a small hot cluster of ember caught on the top (the few orange points by day)
  if (embers && rng.chance(o.hot ?? 0.3)) {
    const a = rng.float(0, TAU), d = rng.float(0.2, 0.7);
    const q = V(c.x + Math.cos(a) * R * d, c.y + T * 0.95, c.z + Math.sin(a) * rz * d);
    for (let j = 0; j < 3; j++) gem(embers, q.x + rng.float(-0.12, 0.12), q.y + rng.float(-0.05, 0.08), q.z + rng.float(-0.12, 0.12), 0.06, 0.07, 0.15, 0);
  }
}

/** leaf sprouts hugging a trunk at y (fire-adapted trees resprout from the bark) */
function sprouts(leaves, embers, rng, line, y) {
  const { p, r } = at(line, y);
  const a = rng.float(0, TAU);
  const c = V(p.x + Math.cos(a) * (r + 0.18), p.y, p.z + Math.sin(a) * (r + 0.18));
  const n = rng.int(2, 3);
  for (let i = 0; i < n; i++) {
    const q = c.clone().add(V(rng.float(-0.15, 0.15), rng.float(-0.2, 0.25), rng.float(-0.15, 0.15)));
    cluster(leaves, q, rng.float(0.2, 0.3), { axis: V(Math.cos(a), 0.4, Math.sin(a)), squash: 0.75, lump: 0.2, seed: rng.float(0, 100), k: 0, light: rng.float(-0.06, 0.04), blend: rng.chance(0.5) ? 1 : 0, low: true });
  }
}

/** a bare branch with two or three twigs (dead wood) */
function bareBranch(bark, rng, from, dir, len, r0) {
  const to = from.clone().addScaledVector(dir, len);
  const line = limb(bark, rng, from, to, r0, 0.03, { arch: 0.15, sides: 4, light: 0.05 });
  const nt = rng.int(2, 3);
  for (let i = 0; i < nt; i++) {
    const k = Math.min(line.pts.length - 1, Math.round(rng.float(0.45, 0.9) * (line.pts.length - 1)));
    const b = line.pts[k];
    const d = dir.clone().add(V(rng.float(-0.9, 0.9), rng.float(0.1, 0.9), rng.float(-0.9, 0.9))).normalize();
    tube(bark, [b.clone(), b.clone().addScaledVector(d, len * rng.float(0.25, 0.4))], [Math.max(0.025, line.radii[k] * 0.7), 0.012], { sides: 3, light: 0.06, cap: true });
  }
  return line;
}

function tallTree(seed) {
  const rng = new Rng(seed * 7919 + 31);
  const bark = new Geo(), leaves = new Geo(), embers = new Geo();
  const la = rng.float(0, TAU);
  const H = 7.4;
  const line = barkTube(bark, trunkLine(rng, H, 0.075, la, 0.14), 0.46, 0.19, { sides: 6, flare: 0.75 });
  roots(bark, rng, 0.46, 5);
  // a thin leader up into the top pad
  const top = line.pts[line.pts.length - 1];
  barkTube(bark, [top.clone(), top.clone().add(V(rng.float(-0.2, 0.2), 0.9, rng.float(-0.2, 0.2)))], 0.19, 0.06, { sides: 4 });
  // the layered pads up the top half, each on a short limb turning round the trunk
  const tiers = [
    { y: 3.9, R: 1.5, T: 0.52, reach: 1.05, light: -0.06, warm: 0.15 },
    { y: 5.1, R: 1.75, T: 0.6, reach: 0.95, light: -0.03, warm: 0.25 },
    { y: 6.3, R: 1.45, T: 0.58, reach: 0.75, light: 0.0, warm: 0.3 },
    { y: 7.6, R: 1.1, T: 0.62, reach: 0.15, light: 0.03, warm: 0.4 },
  ];
  let a = la + Math.PI + rng.float(-0.5, 0.5);
  for (const t of tiers) {
    const b = at(line, t.y);
    const dir = V(Math.cos(a), 0.45, Math.sin(a)).normalize();
    const end = b.p.clone().addScaledVector(dir, t.reach * 1.5);
    if (t.reach > 0.3) limb(bark, rng, b.p, end, b.r * 0.55, 0.08, { arch: 0.25 });
    pad(leaves, embers, rng, end.clone().add(V(0, t.T * 0.45, 0)), t.R * rng.float(0.9, 1.1), t.T, { light: t.light, warm: t.warm, ember: 0.38 });
    // a smaller pad on the far side of the lower tiers fills the tier out unevenly
    if (t.reach > 0.6 && rng.chance(0.7)) {
      const a2 = a + Math.PI + rng.float(-0.6, 0.6);
      const d2 = V(Math.cos(a2), 0.5, Math.sin(a2)).normalize();
      const e2 = b.p.clone().addScaledVector(d2, t.reach * 0.9);
      limb(bark, rng, b.p, e2, b.r * 0.4, 0.06, { arch: 0.2, sides: 4 });
      pad(leaves, embers, rng, e2.clone().add(V(0, t.T * 0.35, 0)), t.R * 0.62, t.T * 0.8, { light: t.light - 0.04, warm: t.warm * 0.6, ember: 0.4, cr: 0.52 });
    }
    a += 2.3 + rng.float(-0.4, 0.4);
  }
  // a bare dead limb low down, sprouts on the trunk, ember cracks in the bark
  const low = at(line, 2.7);
  const ad = la + rng.float(1.2, 2.2);
  bareBranch(bark, rng, low.p, V(Math.cos(ad), 0.1, Math.sin(ad)).normalize(), 1.5, low.r * 0.32);
  sprouts(leaves, embers, rng, line, 1.9);
  sprouts(leaves, embers, rng, line, 3.0);
  crack(embers, rng, line, 0.06, 0.34, la + 2.6);
  crack(embers, rng, line, 0.1, 0.24, la + 4.4, 0.035);
  crownHeights(leaves);
  return { bark, leaves, embers, height: 9.4, snag: null };
}

function spreadTree(seed) {
  const rng = new Rng(seed * 7919 + 47);
  const bark = new Geo(), leaves = new Geo(), embers = new Geo();
  const la = rng.float(0, TAU);
  const line = barkTube(bark, trunkLine(rng, 3.3, 0.06, la, 0.1, 3), 0.56, 0.36, { sides: 7, flare: 0.7 });
  roots(bark, rng, 0.56, 6);
  const fork = line.pts[line.pts.length - 1];
  // three long limbs out to broad flat pads at different heights, smaller pads part way along two of them
  const specs = [
    { reach: 3.1, y: 6.9, R: 2.25, T: 0.72, light: 0.02, warm: 0.35 },
    { reach: 3.3, y: 5.6, R: 2.0, T: 0.66, light: -0.05, warm: 0.2 },
    { reach: 2.6, y: 6.3, R: 1.85, T: 0.7, light: -0.01, warm: 0.28 },
  ];
  let a = la + rng.float(0, 1);
  for (const [i, s] of specs.entries()) {
    const end = V(fork.x + Math.cos(a) * s.reach, s.y, fork.z + Math.sin(a) * s.reach);
    const ln = limb(bark, rng, fork, end, 0.3, 0.1, { arch: 0.55, sides: 5 });
    pad(leaves, embers, rng, end.clone().add(V(0, s.T * 0.35, 0)), s.R * rng.float(0.92, 1.08), s.T, { light: s.light, warm: s.warm, ember: 0.34 });
    if (i < 2) {
      const k = Math.round(0.55 * (ln.pts.length - 1));
      const m = ln.pts[k];
      const a2 = a + (i ? -0.9 : 0.9);
      const e2 = V(m.x + Math.cos(a2) * 0.9, m.y + 0.35, m.z + Math.sin(a2) * 0.9);
      limb(bark, rng, m, e2, ln.radii[k] * 0.6, 0.05, { arch: 0.2, sides: 4 });
      pad(leaves, embers, rng, e2.clone().add(V(0, 0.2, 0)), 1.15, 0.5, { light: s.light - 0.07, warm: s.warm * 0.5, ember: 0.42, cr: 0.55 });
    }
    a += 2.1 + rng.float(-0.25, 0.25);
  }
  // one limb broken off bare, ending in a snapped stub
  const ab = a - 1.05;
  const bEnd = V(fork.x + Math.cos(ab) * 1.9, fork.y + 1.1, fork.z + Math.sin(ab) * 1.9);
  const bl = limb(bark, rng, fork, bEnd, 0.24, 0.13, { arch: 0.3, sides: 5 });
  splinters(bark, rng, bl.pts[bl.pts.length - 1], 0.13);
  bareBranch(bark, rng, bl.pts[Math.round(bl.pts.length * 0.5)], V(Math.cos(ab + 0.7), 0.5, Math.sin(ab + 0.7)).normalize(), 0.9, 0.06);
  // a fire scar at the foot (a burnt hollow with an ember lip) and cracks up the trunk
  {
    const af = la + Math.PI * 0.7;
    const cf = Math.cos(af), sf = Math.sin(af);
    for (let j = 0; j < 7; j++) {
      const u = j / 6;
      const yy = 0.15 + Math.sin(u * Math.PI) * 0.95;
      const side = (u - 0.5) * 0.7;
      const r = 0.56 * (1.12 + 0.6 * Math.exp(-yy / 0.8));
      gem(embers, cf * r - sf * side, yy, sf * r + cf * side, 0.06, 0.08, rng.float(-0.05, 0.12), 0);
    }
  }
  crack(embers, rng, line, 0.12, 0.7, la + 2.0, 0.05);
  crack(embers, rng, line, 0.2, 0.55, la + 3.6);
  crack(embers, rng, line, 0.3, 0.9, la + 5.0, 0.035);
  sprouts(leaves, embers, rng, line, 2.2);
  crownHeights(leaves);
  return { bark, leaves, embers, height: 8.0, snag: null };
}

function brokenTree(seed) {
  const rng = new Rng(seed * 7919 + 61);
  const bark = new Geo(), leaves = new Geo(), embers = new Geo();
  const la = rng.float(0, TAU);
  const line = barkTube(bark, trunkLine(rng, 5.8, 0.09, la, 0.12), 0.48, 0.3, { sides: 6, flare: 0.75, cap: false });
  roots(bark, rng, 0.48, 5);
  const top = line.pts[line.pts.length - 1];
  splinters(bark, rng, top, 0.3);
  // a ring of ember where it snapped
  for (let j = 0; j < 6; j++) {
    const a = (j / 6) * TAU + rng.float(-0.2, 0.2);
    gem(embers, top.x + Math.cos(a) * 0.27, top.y + rng.float(-0.05, 0.08), top.z + Math.sin(a) * 0.27, 0.06, 0.06, 0.1, 0);
  }
  // the crown carried lopsided on two side limbs and a low sucker on the far side
  const side = la + Math.PI + rng.float(-0.4, 0.4);
  const specs = [
    { y: 3.8, a: side - 0.55, reach: 2.3, up: 1.7, R: 1.7, T: 0.62, light: -0.03, warm: 0.25 },
    { y: 4.9, a: side + 0.45, reach: 2.0, up: 1.6, R: 1.45, T: 0.6, light: 0.01, warm: 0.35 },
    { y: 2.6, a: side + Math.PI + 0.3, reach: 1.3, up: 0.6, R: 0.95, T: 0.48, light: -0.08, warm: 0.15 },
  ];
  for (const s of specs) {
    const b = at(line, s.y);
    const end = V(b.p.x + Math.cos(s.a) * s.reach, b.p.y + s.up, b.p.z + Math.sin(s.a) * s.reach);
    limb(bark, rng, b.p, end, b.r * 0.5, 0.08, { arch: 0.35 });
    pad(leaves, embers, rng, end.clone().add(V(0, s.T * 0.4, 0)), s.R, s.T, { light: s.light, warm: s.warm, ember: 0.4 });
  }
  sprouts(leaves, embers, rng, line, 1.6);
  sprouts(leaves, embers, rng, line, 3.2);
  crack(embers, rng, line, 0.05, 0.4, la + 1.2);
  crack(embers, rng, line, 0.5, 0.98, la + 3.0, 0.04);
  // the dead snag beside it: thinner, leaning away, bare branches, a broken top, cracks and a glowing hollow
  const sa = la + Math.PI * 0.5 + rng.float(-0.3, 0.3);
  const sx = Math.cos(sa) * 2.7, sz = Math.sin(sa) * 2.7;
  const sl0 = trunkLine(rng, 6.4, 0.11, sa, 0.1).map((p) => p.add(V(sx, 0, sz)));
  const sline = barkTube(bark, sl0, 0.32, 0.12, { sides: 5, flare: 0.7, cap: false, light: 0.02 });
  {
    const rr = new Rng(seed * 31 + 5);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rr.float(-0.3, 0.3);
      const pts = [V(sx + Math.cos(a) * 0.1, 0.35, sz + Math.sin(a) * 0.1), V(sx + Math.cos(a) * 0.45, 0.04, sz + Math.sin(a) * 0.45), V(sx + Math.cos(a) * 0.8, -0.1, sz + Math.sin(a) * 0.8)];
      tube(bark, pts, [0.17, 0.1, 0.04], { sides: 4, light: -0.03, blend: 1, cap: true });
    }
  }
  splinters(bark, rng, sline.pts[sline.pts.length - 1], 0.12);
  for (const [yy, da, len] of [[3.4, 0.9, 1.5], [4.6, -1.6, 1.2], [5.5, 2.6, 0.9]]) {
    const b = at(sline, yy);
    const d = V(Math.cos(sa + da), 0.55, Math.sin(sa + da)).normalize();
    bareBranch(bark, rng, b.p, d, len, b.r * 0.5);
  }
  crack(embers, rng, sline, 0.05, 0.55, sa + 1.0, 0.04);
  crack(embers, rng, sline, 0.3, 0.85, sa + 3.4, 0.035);
  {
    // the hollow at its foot, facing the camera's usual side half the time
    const ah = sa + Math.PI;
    const ch = Math.cos(ah), sh = Math.sin(ah);
    for (let j = 0; j < 5; j++) {
      const u = j / 4;
      gem(embers, sx + ch * 0.4 - sh * (u - 0.5) * 0.35, 0.15 + Math.sin(u * Math.PI) * 0.55, sz + sh * 0.4 + ch * (u - 0.5) * 0.35, 0.055, 0.07, 0.1, 0);
    }
  }
  crownHeights(leaves);
  return { bark, leaves, embers, height: 7.4, snag: [sx, sz] };
}

/**
 * one Ashwood tree kind (0 tall, 1 spread, 2 broken with its snag): { bark, leaves, embers: Geo, height, crown (the
 * crown's reach, m), trunkR, snag: [x, z] in model space | null }
 */
export function ashwoodTree(v) {
  const k = ASHWOOD_KINDS[v];
  const m = v === 0 ? tallTree(811) : v === 1 ? spreadTree(829) : brokenTree(853);
  return { ...m, height: k.h, crown: k.crown, trunkR: k.trunkR };
}

/**
 * Roots hanging from the tube's roof: three to five tapering, kinked strands (thick at the top where they come
 * through the rock, hair-thin at the tips), a few side rootlets, and a knot of them where they leave the roof. Built
 * from y 0 down (len: the longest strand, metres). Bark material (ramp2 for the paler, younger tips).
 */
export function hangingRoots(seed, len = 1.3) {
  const rng = new Rng(seed * 4423 + 19);
  const g = new Geo();
  const n = rng.int(3, 5);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2), d = i === 0 ? 0 : rng.float(0.08, 0.3);
    const L = len * (i === 0 ? 1 : rng.float(0.45, 0.85));
    const x0 = Math.cos(a) * d, z0 = Math.sin(a) * d;
    const ctrl = [V(x0, 0.08, z0)];
    const k = 4;
    let x = x0, z = z0;
    for (let j = 1; j <= k; j++) {
      x += rng.float(-0.09, 0.09);
      z += rng.float(-0.09, 0.09);
      ctrl.push(V(x, -L * (j / k), z));
    }
    const pts = smoothPath(ctrl, 2);
    const r0 = (i === 0 ? 0.075 : rng.float(0.04, 0.06)) * clamp(len / 1.3, 0.7, 1.3);
    tube(g, pts, pts.map((_, j) => lerp(r0, 0.018, Math.pow(j / (pts.length - 1), 0.8))), { sides: 4, cap: true, light: (t) => -0.04 + t * 0.08, blend: (t) => (t > 0.55 ? 1 : 0) });
    // a side rootlet or two
    const ns = rng.int(0, 2);
    for (let s = 0; s < ns; s++) {
      const p = pts[Math.floor(rng.float(0.25, 0.7) * (pts.length - 1))];
      const b = rng.float(0, Math.PI * 2);
      const q = V(p.x + Math.cos(b) * rng.float(0.12, 0.25), p.y - rng.float(0.1, 0.3), p.z + Math.sin(b) * rng.float(0.12, 0.25));
      tube(g, [p, q], [0.025, 0.012], { sides: 3, cap: true, light: 0.04, blend: 1 });
    }
  }
  // the knot where they come through the rock
  tube(g, [V(-0.18, 0.06, 0.02), V(0, -0.04, 0), V(0.2, 0.05, -0.03)], [0.06, 0.09, 0.05], { sides: 5, cap: true, light: -0.06 });
  return g;
}
