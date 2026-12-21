import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { groundFor } from '../../engine/ground.js';
import { gable, gableEnd } from '../../engine/geo.js';
import { FBuilder, hotMats } from './forges-mat.js';
import {
  TAU, A, at, box, boxC, cyl, cone, blob, rock, vary, lathe, beam, pole, frustum, inside, stump, anvil, hearth, hood, chimney,
  bellowsBase, BELLOWS, quenchTub, toolRack, coalBin, heap, grindstone, ironBars, bucket, horseshoe, hammerStand, hammer, tongs,
} from './forges-kit.js';

// The five forges (DESIGN.md sections 5 and 7), each its own little smithy at its plan site (layout.js FORGES):
//   1 the Gate Forge       a small roadside forge under a lean-to, a horseshoe hung for luck
//   2 the Bellows Works    the hearth and the giant leather bellows in the shed's bay (the shed is buildings'),
//                          worked by the golem
//   3 the Quench Forge     a stone forge house with a great copper quench vat that hisses steam
//   4 the Lantern Foundry  a brick foundry: the hearth, a round casting kiln, sand moulds, a rack of half-made lanterns
//   5 the Smelter          a tall tapered brick furnace stack by the mine, a crucible on its cradle, an ore chute
// Each has a hearth with a hood and chimney (the smelter's stack is both), an anvil on a stump at the plan's anvil
// spot, bellows, a quench tub, tool racks and a coal bin. Static parts merge into one group per forge; what moves or
// glows (the bellows' boards, leather and lever, the lit coals, the fire, smoke, sparks, the light) is forges.js's,
// from the anchors each builder returns (all world space):
//   { n, key, name, site, y0, group, hot, bed: [{ x, y, z, r, th }], fire: { x, y, z, W, H }, light: [x, y, z],
//     chimney: [x, y, z], mouth: [x, y, z], hearth: { x, y, z }, anvil: { x, y, z, ry, top }, tub: { x, y, z, r },
//     bellows: { base: Matrix4, s, lever: { pivot, s } | null, handle: [x, y, z] }, stand: { tip, pump, strike },
//     extra: {...} }

/** the per-forge placing kit: its frame, heights, colliders and pools */
function siteKit(ctx, site, shared = null) {
  const { world, layout: L } = ctx;
  const ground = groundFor(ctx);
  const hAt = ctx.modules?.terrain?.heightAt || L.height;
  const y0 = Number.isFinite(site.y) ? site.y : L.height(site.x, site.z);
  const P = at(site.x, y0, site.z, site.ry);
  const b = shared || new FBuilder();
  const c = Math.cos(site.ry), s = Math.sin(site.ry);
  const K = {
    b, P, y0, site, ry: site.ry,
    /** local (lx, lz) to world [x, z] */
    xz: (lx, lz) => [site.x + lx * c + lz * s, site.z - lx * s + lz * c],
    /** local point to world [x, y, z] */
    W: (lx, ly, lz) => [site.x + lx * c + lz * s, y0 + ly, site.z - lx * s + lz * c],
    /** world to local [lx, lz] */
    local: (x, z) => {
      const dx = x - site.x, dz = z - site.z;
      return [dx * c - dz * s, dx * s + dz * c];
    },
    /** the ground's height at a local point, relative to y0 */
    gy: (lx, lz) => hAt(site.x + lx * c + lz * s, site.z - lx * s + lz * c) - y0,
    /** a matrix in the forge's frame */
    Q: (lx, ly, lz, ry = 0, sc = 1, rx = 0, rz = 0) => A(P, lx, ly, lz, ry, sc, rx, rz),
    /** a box collider (local centre, half sizes, local turn) and a circle collider */
    box(lx, lz, hw, hd, r = 0) {
      const [x, z] = K.xz(lx, lz);
      return world.addCollider({ x, z, hw, hd, ry: -(site.ry + r) });
    },
    circle(lx, lz, r) {
      const [x, z] = K.xz(lx, lz);
      return world.addCollider({ x, z, r });
    },
    /** a contact pool (local centre, half sizes, local turn) */
    pool(lx, lz, rx, rz, r = 0, o = {}) {
      const [x, z] = K.xz(lx, lz);
      return ground.add({ x, z, rx, rz, ry: site.ry + r, ...o });
    },
  };
  return K;
}

/** a forge floor of dark flags (a thin slab with the blocks pattern on its top), w x d centred at (lx, lz) */
function floor(K, M, lx, lz, w, d) {
  K.b.add(boxC(w, 0.08, d), M.blocks, K.Q(lx, 0.0, lz));
  // a kerb along its open edges
  K.b.add(boxC(w + 0.06, 0.06, 0.12), M.stone, K.Q(lx, 0.01, lz + d / 2));
}

/** a wall of dressed blocks from (x0, z0) to (x1, z1) (local), h high, t thick, with a timber plate on top */
function wall(K, M, x0, z0, x1, z1, h, t = 0.42, mat = 'blocks', cap = true) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const r = Math.atan2(-(z1 - z0), x1 - x0);
  K.b.add(box(len, h, t), M[mat], K.Q((x0 + x1) / 2, -0.1, (z0 + z1) / 2, r));
  if (cap) K.b.add(boxC(len + 0.04, 0.08, t + 0.06), M.stone, K.Q((x0 + x1) / 2, h - 0.06, (z0 + z1) / 2, r));
  K.box((x0 + x1) / 2, (z0 + z1) / 2, len / 2 + 0.02, t / 2 + 0.04, r);
  K.pool((x0 + x1) / 2, (z0 + z1) / 2, len / 2 + 0.25, t / 2 + 0.3, r, { box: true, lean: 0.25, strength: 0.7 });
}

/** a timber post from the floor to h, with a stone pad */
function post(K, M, lx, lz, h, w = 0.16) {
  K.b.add(box(w, h, w), M.timber, K.Q(lx, 0, lz));
  K.b.add(boxC(w + 0.12, 0.08, w + 0.12), M.stone, K.Q(lx, 0.04, lz));
  K.circle(lx, lz, w * 0.75);
}

/** a sloping roof slab from the back edge (zb at height yb) to the front edge (zf, yf), x0..x1, on rafters */
function leanRoof(K, M, { x0, x1, zb, yb, zf, yf, t = 0.08, mat = 'sheet', rafters = 4 }) {
  const dz = zf - zb, dy = yf - yb;
  const len = Math.hypot(dz, dy);
  const rx = -Math.atan2(dy, dz); // tilt about x
  const w = x1 - x0;
  // the deck (boards) and the covering on it
  K.b.add(boxC(w, t, len), M.plankDark, K.Q((x0 + x1) / 2, (yb + yf) / 2, (zb + zf) / 2, 0, 1, rx));
  const n = Math.max(2, Math.round(w / 0.62));
  for (let i = 0; i < n; i++) {
    const xx = x0 + ((i + 0.5) * w) / n;
    K.b.add(vary(boxC(w / n - 0.015, 0.03, len + 0.04), (i % 3) * 0.04 - 0.04, i % 4 === 1 ? 1 : 0), M[mat], K.Q(xx, (yb + yf) / 2 + t / 2 + 0.012, (zb + zf) / 2, 0, 1, rx));
  }
  // rafters under it
  for (let i = 0; i < rafters; i++) {
    const xx = x0 + 0.12 + (i * (w - 0.24)) / (rafters - 1);
    K.b.add(boxC(0.09, 0.12, len), M.timber, K.Q(xx, (yb + yf) / 2 - t / 2 - 0.05, (zb + zf) / 2, 0, 1, rx));
  }
  // the front edge's fascia
  K.b.add(boxC(w + 0.06, 0.14, 0.06), M.timber, K.Q((x0 + x1) / 2, yf - 0.04, zf));
}

/** a gabled roof with its ridge along local x: eaves at ye (front zf, back zb), ridge at yr over zr = mid */
function gableRoof(K, M, { x0, x1, zb, zf, ye, yr, mat = 'tile', o = 0.25 }) {
  const w = x1 - x0, d = zf - zb;
  // engine gable: width along x, depth along z, ridge along z; turned so the ridge runs along local x
  const g = gable(d, w, yr - ye, o).rotateY(Math.PI / 2);
  K.b.add(g, M[mat], K.Q((x0 + x1) / 2, ye, (zb + zf) / 2));
  // the ridge cap and the gable ends' barge boards
  K.b.add(boxC(w + 0.5, 0.1, 0.16), M.timber, K.Q((x0 + x1) / 2, yr + 0.02, (zb + zf) / 2));
  for (const xx of [x0 - o + 0.02, x1 + o - 0.02]) {
    for (const sd of [-1, 1]) {
      K.b.add(beam([xx, ye - 0.08, (zb + zf) / 2 + sd * (d / 2 + o)], [xx, yr - 0.02, (zb + zf) / 2], 0.06, 0.12), M.timber, K.P);
    }
  }
}

/** the hearth set: hearth, hood and chimney, from a frame Ph (its front +z); returns world anchors */
function hearthSet(K, M, hot, { lx, lz, r = 0, w = 1.15, d = 0.95, h = 0.8, brick = true, potW, potD, round = false, hoodTop = 2.45, hoodY = 1.55, chimTop = 4.6, chimW = 0.46, chimKind = 'brick', lean = 0.22, seed = 7, hoodMat = 'iron' }) {
  const Ph = K.Q(lx, 0, lz, r);
  const res = hearth(K.b, M, Ph, { w, d, h, brick, seed, potW: potW ?? w * 0.56, potD: potD ?? d * 0.5, round });
  // the firepot's glowing inside (the hot mouth material: dull iron cold, red-hot alight)
  const pw = (potW ?? w * 0.56) - 0.02, pd = (potD ?? d * 0.5) - 0.02;
  K.b.add(round ? new THREE.CircleGeometry(pw / 2, 12).rotateX(-Math.PI / 2) : new THREE.PlaneGeometry(pw, pd).rotateX(-Math.PI / 2), hot.mouth, A(Ph, 0, res.top - 0.002, 0));
  hood(K.b, M, Ph, { w: w + 0.1, d: d + 0.05, y0: hoodY, y1: hoodTop, cw: chimW - 0.04, cd: chimW - 0.04, lean, mat: hoodMat });
  // the hood's front lip: hot iron that glows with the fire (look round 1, F5: a lit forge reads by day)
  K.b.add(boxC(w + 0.14, 0.07, 0.05), hot.mouth, A(Ph, 0, hoodY + 0.03, (d + 0.05) / 2 + 0.03));
  // the hood's two iron straps up to the wall behind
  for (const sx of [-1, 1]) K.b.add(beam([sx * (w / 2 + 0.03), hoodY + 0.05, d / 2], [sx * (w / 2 + 0.03), h, d / 2 - 0.02], 0.04, 0.04), M.iron, Ph);
  const mouthTop = chimKind === 'none' ? [0, hoodTop, -lean] : chimney(K.b, M, Ph, { x: 0, z: -lean, y0: hoodTop - 0.05, y1: chimTop, w: chimW, kind: chimKind });
  // world anchors
  const c = Math.cos(K.ry + r), s = Math.sin(K.ry + r);
  const Wh = (x, y, z) => {
    const [wx, wz] = K.xz(lx, lz);
    return [wx + x * c + z * s, K.y0 + y, wz - x * s + z * c];
  };
  const bed = res.bed.map((p) => {
    const q = Wh(p.x, p.y, p.z);
    return { x: q[0], y: q[1], z: q[2], r: p.r, th: 0 };
  });
  K.box(lx, lz, w / 2 + 0.06, d / 2 + 0.06, r);
  K.pool(lx, lz, w / 2 + 0.3, d / 2 + 0.3, r, { box: true, lean: 0.2, strength: 0.8 });
  return {
    bed,
    top: res.top,
    hearth: { x: Wh(0, 0, 0)[0], y: K.y0 + res.top, z: Wh(0, 0, 0)[2] },
    mouth: Wh(0, res.top + 0.05, d / 2 - 0.08),
    chimney: Wh(mouthTop[0], mouthTop[1], mouthTop[2]),
    light: Wh(0, res.top + 0.55, d * 0.25),
    fire: Wh(0, res.top + 0.06, 0),
    front: (dist) => Wh(0, 0, d / 2 + dist),
  };
}

/** order the coal bed's catching: the middle first, out to the rim (th 0..1), seeded */
function catchOrder(bed, seed) {
  const rng = new Rng(seed);
  const cx = bed.reduce((a, p) => a + p.x, 0) / bed.length, cz = bed.reduce((a, p) => a + p.z, 0) / bed.length;
  const maxD = Math.max(...bed.map((p) => Math.hypot(p.x - cx, p.z - cz))) || 1;
  for (const p of bed) p.th = Math.min(1, 0.04 + 0.8 * (Math.hypot(p.x - cx, p.z - cz) / maxD) + rng.float(-0.12, 0.12));
  bed.sort((a, b) => a.th - b.th);
  return bed;
}

/** the anvil on its stump at a world spot (the plan's anvil site): returns the anchor */
function anvilAt(K, M, x, z, r, s = 1, seed = 1) {
  const [lx, lz] = K.local(x, z);
  const gy = K.gy(lx, lz);
  const sh = 0.44 * (0.9 + 0.1 * s);
  stump(K.b, M, K.Q(lx, gy, lz, r), 0.25 * (0.85 + 0.15 * s), sh, seed);
  const top = anvil(K.b, M, K.Q(lx, gy + sh, lz, r), s);
  K.circle(lx, lz, 0.32 * (0.8 + 0.2 * s));
  K.pool(lx, lz, 0.42, 0.36, r, { lean: 0.15, strength: 0.75 });
  return { x, y: K.y0 + gy, z, ry: K.ry + r, top: K.y0 + gy + sh + top };
}

/** the bellows at local (lx, ly, lz) turned r (its +x to the wide end), scale s */
function bellowsAt(K, M, { lx, lz, r = 0, s = 1, fh = 0.5, ly = null, lever = true, leverPivot = null, leverS = 1, post = true }) {
  const gy = ly ?? K.gy(lx, lz) + fh * s;
  const Pb = K.Q(lx, gy, lz, r, s);
  bellowsBase(K.b, M, Pb, { fh, post: post && lever && !leverPivot });
  const base = K.Q(lx, gy, lz, r); // the hinge's frame, unscaled
  const c = Math.cos(K.ry + r), sn = Math.sin(K.ry + r);
  const toW = (bx, by, bz) => {
    const [wx, wz] = K.xz(lx, lz);
    return [wx + bx * c + bz * sn, K.y0 + gy + by, wz - bx * sn + bz * c];
  };
  const pv = leverPivot || BELLOWS.pivot.map((v) => v * s);
  const ls = leverPivot ? leverS : s;
  const handle = toW(pv[0] + Math.cos(BELLOWS.leverOpen) * BELLOWS.lever * ls, pv[1] + Math.sin(BELLOWS.leverOpen) * BELLOWS.lever * ls, pv[2]);
  // its colliders: the trestle and boards, the post
  const mid = K.local(...toW(0.5 * s, 0, 0).filter((v, i) => i !== 1));
  K.box(mid[0], mid[1], 0.55 * s, 0.3 * s, r);
  K.pool(mid[0], mid[1], 0.6 * s, 0.32 * s, r, { lean: 0.2, strength: 0.6 });
  return {
    base, s, gy, r,
    lever: lever ? { pivot: pv, s: ls } : null,
    handle,
    grab: toW(0.95 * s, 0.25 * s, 0),
    nozzle: toW(-0.32 * s, 0.02 * s, 0),
    hinge: toW(0, 0, 0),
    toW,
  };
}

/** steam/hiss point and the anchor of a tub at local (lx, lz) */
function tubAt(K, M, lx, lz, o) {
  const gy = K.gy(lx, lz);
  const t = quenchTub(K.b, M, K.Q(lx, gy, lz, o.r0 ?? 0), o);
  K.circle(lx, lz, t.r + 0.05);
  K.pool(lx, lz, t.r + 0.12, t.r + 0.08, 0, { lean: 0.15, strength: 0.7 });
  const w = K.W(lx, gy + t.water, lz);
  return { x: w[0], y: w[1], z: w[2], r: t.r };
}

// ---------------------------------------------------------------------------------------------------------------
// 1 the Gate Forge: a small roadside forge under a lean-to. The back wall (local -z, north-east) and the left wall
// (local -x, north-west) make an L; it is open to the south-east (local +x: the default camera) and to the road
// (local +z). The hearth stands against the left wall with its fire towards the anvil; the bellows lie along the
// back wall with an iron pipe into the hearth's side.

function gateForge(ctx, M, site, shared) {
  const K = siteKit(ctx, site, shared);
  const hot = hotMats('forge1');
  floor(K, M, 0.05, -0.1, 4.7, 3.9);
  wall(K, M, -2.35, -1.95, 2.3, -1.95, 2.5);
  wall(K, M, -2.16, -1.75, -2.16, 0.45, 2.5);
  // the left wall's end steps down (a buttress)
  K.b.add(box(0.5, 1.3, 0.6), M.blocks, K.Q(-2.16, -0.1, 0.65));
  // the hearth in the open against the back wall, its hood and brick chimney up the wall
  const H = hearthSet(K, M, hot, { lx: 0.85, lz: -1.25, r: 0, w: 1.25, d: 0.95, h: 0.8, brick: true, hoodY: 1.6, hoodTop: 2.45, chimTop: 4.9, lean: 0.22, seed: 11 });
  // the lean-to over the back-left corner (the bellows, the tools): a post at its open corner
  leanRoof(K, M, { x0: -2.5, x1: 0.2, zb: -2.25, yb: 3.05, zf: 0.3, yf: 2.62, mat: 'sheet', rafters: 4 });
  post(K, M, 0.08, 0.15, 2.62);
  K.b.add(boxC(2.45, 0.15, 0.13), M.timber, K.Q(-1.05, 2.56, 0.15));
  K.b.add(boxC(0.13, 0.15, 2.3), M.timber, K.Q(0.08, 2.6, -0.95));
  K.b.add(beam([0.08, 2.15, 0.15], [-0.4, 2.55, 0.15], 0.08, 0.08), M.timber, K.P);
  K.b.add(beam([0.08, 2.15, 0.15], [0.08, 2.55, -0.35], 0.08, 0.08), M.timber, K.P);
  // the bellows on the hearth's west flank, the nozzle in its side, the lever's handle out under the lean-to
  const B = bellowsAt(K, M, { lx: 0.12, lz: -1.22, r: Math.PI, s: 1, fh: 0.5 });
  // the anvil at the plan's spot, side on to the default view
  const AN = anvilAt(K, M, site.anvil.x, site.anvil.z, Math.PI / 2 + 0.3, 1, 3);
  // a half barrel to quench in, by the anvil
  const T = tubAt(K, M, 2.0, 0.45, { r: 0.33, h: 0.48, kind: 'barrel', seed: 5 });
  // the tool rack on the back wall under the lean-to, a hammer stand by the anvil
  toolRack(K.b, M, K.Q(-1.2, 0, -1.72), { len: 1.25, y: 1.45, seed: 2 });
  hammerStand(K.b, M, K.Q(0.25, K.gy(0.25, 1.0), 1.0));
  K.circle(0.25, 1.0, 0.16);
  // the coal bin at the left wall's end, a grindstone in the back right corner, bars under the lean-to
  coalBin(K.b, M, K.Q(-1.6, 0, 1.05, Math.PI / 2), { w: 0.78, d: 0.55, h: 0.45, seed: 9 });
  K.box(-1.6, 1.05, 0.3, 0.42);
  K.pool(-1.6, 1.05, 0.38, 0.5, 0, { box: true, lean: 0.15, strength: 0.7 });
  grindstone(K.b, M, K.Q(1.95, 0, -1.25, 0.25));
  K.circle(1.95, -1.25, 0.36);
  ironBars(K.b, M, K.Q(-1.75, 0, -0.45, Math.PI / 2), { len: 0.85, n: 6, seed: 4 });
  // a big horseshoe hung for luck off the lean-to's corner (open end up), two on nails on the back wall
  K.b.add(boxC(0.42, 0.05, 0.05), M.iron, K.Q(0.3, 2.3, 0.15));
  K.b.add(boxC(0.02, 0.18, 0.02), M.iron, K.Q(0.48, 2.2, 0.15));
  horseshoe(K.b, M, K.Q(0.48, 2.0, 0.15, 0, 3.0, Math.PI / 2 + Math.PI, 0));
  for (const [x, y] of [[-0.35, 1.95], [-0.05, 2.0]]) horseshoe(K.b, M, K.Q(x, y, -1.73, 0, 1.15, Math.PI / 2, Math.PI));
  bucket(K.b, M, K.Q(1.55, 0, 0.95), 1);
  const bed = catchOrder(H.bed, 1);
  return {
    K, hot, bed, B, H, AN, T,
    fire: { x: H.fire[0], y: H.fire[1], z: H.fire[2], W: 5, H: 8 },
    stand: {
      tip: standPoint(H.front(0.45), H.hearth),
      pump: standPoint(K.W(-1.4, 0, -0.62), B.handle),
      strike: standPoint(K.W(...offsetLocal(K, AN, 0.62)), AN),
    },
  };
}

/** a stand spot: { x, z, ry } at p facing the target t (heading: (sin ry, cos ry) towards t) */
function standPoint(p, t) {
  const x = p[0] ?? p.x, z = p[2] ?? p.z;
  const tx = t[0] ?? t.x, tz = t[2] ?? t.z;
  return { x, z, ry: Math.atan2(tx - x, tz - z) };
}
/** a point d metres from an anvil on its long side facing the default view (local), returned as local [lx, 0, lz] */
function offsetLocal(K, AN, d) {
  const [lx, lz] = K.local(AN.x, AN.z);
  // the anvil's side: across its long axis (its ry + PI/2), the side towards local +x (the open side)
  const a = AN.ry - K.ry; // the anvil's turn in the forge's frame
  let ox = Math.cos(a + Math.PI / 2), oz = -Math.sin(a + Math.PI / 2);
  if (ox < 0) (ox = -ox), (oz = -oz);
  return [lx + ox * d, 0, lz + oz * d];
}

// ---------------------------------------------------------------------------------------------------------------
// 2 the Bellows Works: in the shed's bay (buildings builds the shed round it): a big brick hearth at the back, the
// giant leather bellows beside it on a low sledge, its nozzle in the hearth's flank; the golem works its grab handle
// from the bay's east side. The anvil stands outside the front on the plan's spot.

function bellowsWorks(ctx, M, site, shared) {
  const K = siteKit(ctx, site, shared);
  const hot = hotMats('forge2');
  // the shed is buildings' (open at the front and on its west side, a flue in the back wall's middle to a tall stack
  // behind). Raycast against it (Nov 24, the integrate pass): the bay reads whole from both az 45 and az 315 only in
  // a pocket near the open front (low things: x -1 to 1.5, z 0.6 to 2; tall things up to z 2.8), so the set stands in
  // it: the hearth on the pocket's west side, the giant bellows lying east from its flank (side on to both turns),
  // and the golem's spot behind their wide end facing out over them, so from either turn the low bellows lie in
  // front of him and he stands tall over them. The hood's stovepipe runs back under the roof into the flue. Without
  // the shed (a lab) the hearth gets a brick chimney of its own.
  const works = ctx.modules.buildings?.anchors?.works || ctx.modules.buildings?.works || null;
  const flue = works?.flue || null;
  const HX = -0.6, HZ = 1.4;
  const H = hearthSet(K, M, hot, { lx: HX, lz: HZ, r: 0, w: 1.1, d: 0.86, h: 0.82, brick: true, potW: 0.66, potD: 0.44, hoodY: 1.85, hoodTop: 2.6, chimTop: 7.4, chimW: 0.46, chimKind: flue ? 'none' : 'brick', lean: 0.22, seed: 21 });
  let stack = null;
  if (flue) {
    // the stovepipe: up out of the hood, back along the bay under the roof, across into the flue's mouth
    const [fx, fz] = K.local(flue.x, flue.z);
    const fy = flue.y - K.y0;
    const r = 0.16, y1 = fy + 0.32, tz = HZ - 0.22;
    const pts = [[HX, 2.5, tz], [HX, y1 - 0.25, tz], [HX, y1, tz - 0.22], [HX, y1, fz + 0.75], [HX - 0.2, y1, fz + 0.5], [fx + 0.25, y1, fz + 0.5], [fx, y1 - 0.15, fz + 0.3], [fx, fy, fz + 0.02]];
    const v = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    K.b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v, false, 'catmullrom', 0.1), 48, r, 8, false), M.iron, K.P);
    for (const [x, y, z] of [pts[1], pts[3], pts[5]]) K.b.add(new THREE.SphereGeometry(r + 0.03, 8, 6), M.rust, K.Q(x, y, z));
    // a brace from the pipe's long run up to the roof's tie
    K.b.add(boxC(0.05, 1.2, 0.05), M.iron, K.Q(HX, y1 + 0.6, (tz + fz) / 2));
    const st = (ctx.modules.buildings?.chimneys || []).filter((c) => c.building === 'bellowsWorks').sort((a, b) => b.y - a.y)[0];
    if (st) stack = [st.x, st.y, st.z];
  }
  // the giant bellows (1.3 times) on a low sledge, east from the hearth's flank
  const s = 1.3;
  const dir = [1, 0], perp = [0, 1]; // along the bellows (towards its wide end), across it (to the front)
  const br = Math.atan2(-dir[1], dir[0]); // the turn that sends the bellows' +x along dir
  const hx0 = HX + 0.7, hz0 = HZ + 0.08; // the hinge, its nozzle in the hearth's east flank
  const along = (t, w = 0) => [hx0 + dir[0] * t + perp[0] * w, hz0 + dir[1] * t + perp[1] * w];
  const [smx, smz] = along(s * 0.5);
  const B = bellowsAt(K, M, { lx: hx0, lz: hz0, r: br, s, fh: 0.0, ly: K.gy(smx, smz) + 0.3, lever: false });
  for (const w of [-0.3, 0.3]) {
    const [x, z] = along(s * 0.5, w);
    K.b.add(boxC(s * 1.1, 0.12, 0.12), M.timber, K.Q(x, K.gy(x, z) + 0.06, z, br));
  }
  for (const t of [0.05, 0.5, 0.95]) {
    const [x, z] = along(s * t);
    K.b.add(boxC(0.12, 0.14, 0.8), M.timber, K.Q(x, K.gy(x, z) + 0.18, z, br));
  }
  const AN = anvilAt(K, M, site.anvil.x, site.anvil.z, 0.25, 1.15, 7);
  const T = tubAt(K, M, -3.0, 2.35, { r: 0.38, h: 0.5, kind: 'barrel', seed: 17 });
  // tool racks on the bay's west wall, a stand by the anvil
  toolRack(K.b, M, K.Q(-3.48, 0, -0.8, Math.PI / 2), { len: 1.6, y: 1.55, seed: 3 });
  toolRack(K.b, M, K.Q(-3.2, K.gy(-3.2, 3.8), 3.8, Math.PI / 2 + 0.1), { len: 0.9, y: 1.2, stand: true, seed: 6 });
  K.box(-3.2, 3.8, 0.1, 0.5, Math.PI / 2);
  coalBin(K.b, M, K.Q(3.05, 0, 0.1, -Math.PI / 2), { w: 0.9, d: 0.6, h: 0.5, seed: 23 });
  K.box(3.05, 0.1, 0.32, 0.47, -Math.PI / 2);
  K.pool(3.05, 0.1, 0.4, 0.55, -Math.PI / 2, { box: true, strength: 0.7 });
  // the golem's coal heap in the bay's back, his ore baskets
  heap(K.b, M, K.Q(2.6, K.gy(2.6, -2.0), -2.0), { r: 0.75, h: 0.55, n: 34, mat: 'coal', seed: 31, size: [0.07, 0.13] });
  K.circle(2.6, -2.0, 0.7);
  heap(K.b, M, K.Q(-2.4, K.gy(-2.4, -2.1), -2.1), { r: 0.6, h: 0.45, n: 24, mat: 'coal', seed: 33, size: [0.07, 0.12] });
  for (const [x, z] of [[-2.55, -1.75], [-1.75, -2.15]]) {
    const gy = K.gy(x, z);
    K.b.add(lathe([[0, 0], [0.24, 0], [0.3, 0.34], [0.32, 0.36], [0, 0.36]], 9), M.plank, K.Q(x, gy, z));
    heap(K.b, M, K.Q(x, gy + 0.28, z), { r: 0.24, h: 0.12, n: 6, mat: 'ore', mat2: 'coal', seed: 41 + x * 3, size: [0.05, 0.08] });
    K.circle(x, z, 0.3);
  }
  ironBars(K.b, M, K.Q(-0.6, 0, -2.3, 0.1), { len: 1.1, n: 9, seed: 8 });
  K.box(-0.6, -2.3, 0.55, 0.2, 0.1);
  bucket(K.b, M, K.Q(-2.9, K.gy(-2.9, 1.5), 1.5), 1.1);
  const bed = catchOrder(H.bed, 2);
  // the golem's spot: behind the bellows' wide end, facing its grab handle (heading: he faces (sin h, cos h))
  const work = (() => {
    const [gx, gz] = along(s * 0.95);
    // (look round 4, finisher) he stood behind the handle (along 0.78 s, 0.62 m back), in the shed's shade and half
    // behind its roof from az 45. Now a step and a half out, at the handle's front east corner, facing in over it: the
    // same reach to the handle, in the day's light at the open front
    const [x, z] = along(s * 0.95 + 0.42, 0.52);
    const w = K.W(x, 0, z);
    return { x: w[0], z: w[2], h: Math.atan2(gx - x, gz - z) + site.ry };
  })();
  const pumpAt = along(s * 0.95, 0.75);
  return {
    K, hot, bed, B, H, AN, T, stack,
    fire: { x: H.fire[0], y: H.fire[1], z: H.fire[2], W: 6, H: 9 },
    golem: { handle: B.grab, work },
    stand: {
      tip: standPoint(H.front(0.45), H.hearth),
      pump: standPoint(K.W(pumpAt[0], 0, pumpAt[1]), B.grab),
      strike: standPoint(K.W(...offsetLocal(K, AN, 0.68)), AN),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 3 the Quench Forge: a stone forge house on the pools' terrace, open at the front under a gabled iron roof, low
// side walls; the hearth at the back, the bellows on its west flank, and the great copper quench vat at the front
// east corner (it hisses steam: forges.js). The anvil stands a metre out in front on the plan's spot.

function quenchForge(ctx, M, site, shared) {
  const K = siteKit(ctx, site, shared);
  const hot = hotMats('forge3');
  floor(K, M, 0, -0.15, 4.7, 3.8);
  wall(K, M, -2.3, -1.95, 2.3, -1.95, 2.4);
  wall(K, M, -2.25, -1.75, -2.25, 0.6, 1.05, 0.36);
  wall(K, M, 2.25, -1.75, 2.25, 0.2, 1.05, 0.36);
  // the hearth in the open at the back, a stone chimney breast corbelled out of the back wall over it
  const H = hearthSet(K, M, hot, { lx: 0.45, lz: -1.3, r: 0, w: 1.25, d: 0.92, h: 0.8, brick: false, hoodY: 1.62, hoodTop: 2.55, chimTop: 5.2, chimW: 0.5, chimKind: 'stone', lean: 0.24, seed: 31, round: true, potW: 0.62, hoodMat: 'rust' });
  // the canopy over the west part (the bellows, the coal): an iron-sheet lean-to on a post, braced
  leanRoof(K, M, { x0: -2.45, x1: -0.15, zb: -2.25, yb: 2.95, zf: 0.7, yf: 2.5, mat: 'sheet', rafters: 4 });
  post(K, M, -0.27, 0.55, 2.5);
  K.b.add(boxC(2.15, 0.15, 0.13), M.timber, K.Q(-1.3, 2.44, 0.55));
  K.b.add(boxC(0.13, 0.15, 2.5), M.timber, K.Q(-0.27, 2.47, -0.7));
  // the bellows on the hearth's west flank, the lever's handle out under the canopy
  const B = bellowsAt(K, M, { lx: -0.28, lz: -1.28, r: Math.PI, s: 0.95, fh: 0.5 });
  // the great quench vat: copper, riveted, on a stone ring; a copper pipe from the hot spring along the terrace
  const T = tubAt(K, M, 1.35, 0.5, { r: 0.62, h: 0.62, kind: 'vat', seed: 33 });
  K.b.add(pole([1.9, 0.6, 0.5], [2.7, 0.6, 0.5], 0.045, 6), M.copper, K.P);
  K.b.add(pole([2.7, 0.6, 0.5], [2.75, -0.2, 0.5], 0.045, 6), M.copper, K.P);
  K.b.add(new THREE.TorusGeometry(0.05, 0.02, 4, 8), M.brass, K.Q(1.95, 0.6, 0.5, Math.PI / 2));
  // tongs over the vat's rim and a rack of quench tongs on the back wall under the canopy
  tongs(K.b, M, K.Q(1.35, 0.72, -0.15, 0, 1.1, 1.0, 0));
  toolRack(K.b, M, K.Q(-1.3, 0, -1.73), { len: 1.3, y: 1.5, seed: 4 });
  const AN = anvilAt(K, M, site.anvil.x, site.anvil.z, 0.2, 1, 11);
  coalBin(K.b, M, K.Q(-1.75, 0, 1.15, Math.PI / 2), { w: 0.75, d: 0.5, h: 0.42, seed: 37 });
  K.box(-1.75, 1.15, 0.27, 0.4, Math.PI / 2);
  K.pool(-1.75, 1.15, 0.33, 0.45, Math.PI / 2, { box: true, strength: 0.7 });
  bucket(K.b, M, K.Q(0.45, 0, 1.0), 1);
  bucket(K.b, M, K.Q(0.72, 0, 1.25, 0.6), 0.9);
  ironBars(K.b, M, K.Q(1.85, 0, -1.2, Math.PI / 2), { len: 0.7, n: 5, seed: 9 });
  K.box(1.85, -1.2, 0.2, 0.4, Math.PI / 2);
  const bed = catchOrder(H.bed, 3);
  return {
    K, hot, bed, B, H, AN, T,
    fire: { x: H.fire[0], y: H.fire[1], z: H.fire[2], W: 5, H: 8 },
    stand: {
      tip: standPoint(H.front(0.45), H.hearth),
      pump: standPoint(K.W(-1.75, 0, -0.62), B.handle),
      strike: standPoint(K.W(...offsetLocal(K, AN, 0.62)), AN),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 4 the Lantern Foundry: brick back and west walls under a tiled gable roof, open to the street and the east. The
// forge hearth at the back west, a round brick casting kiln at the back east with its crucible and its own pipe
// chimney, a casting bed of sand moulds at the front, a rack of half-made lanterns on the east side.

function lanternFoundry(ctx, M, site, shared) {
  const K = siteKit(ctx, site, shared);
  const hot = hotMats('forge4');
  const rng = new Rng(404);
  floor(K, M, 0, -0.15, 5.8, 5.0);
  const EAVE = 4.25, RIDGE = 5.6;
  wall(K, M, -2.95, -2.55, 2.95, -2.55, EAVE, 0.4, 'bricks');
  wall(K, M, -2.85, -2.35, -2.85, 1.2, EAVE, 0.4, 'bricks');
  post(K, M, 2.8, 2.25, EAVE, 0.2);
  post(K, M, -2.8, 2.25, EAVE, 0.2);
  post(K, M, 2.8, -0.2, EAVE, 0.18);
  K.b.add(boxC(5.9, 0.2, 0.18), M.timber, K.Q(0, EAVE - 0.08, 2.25));
  K.b.add(boxC(0.18, 0.2, 4.9), M.timber, K.Q(2.8, EAVE - 0.08, -0.15));
  // knee braces at the open corners and a tie beam across the hall
  for (const [x, z, dx, dz] of [[2.8, 2.25, -0.55, 0], [-2.8, 2.25, 0.55, 0], [2.8, 2.25, 0, -0.55], [2.8, -0.2, 0, 0.55]]) K.b.add(beam([x, EAVE - 0.75, z], [x + dx, EAVE - 0.12, z + dz], 0.1, 0.1), M.timber, K.P);
  K.b.add(boxC(0.16, 0.2, 4.9), M.timber, K.Q(0, EAVE - 0.05, -0.15));
  gableRoof(K, M, { x0: -3.0, x1: 3.0, zb: -2.75, zf: 2.45, ye: EAVE + 0.04, yr: RIDGE, mat: 'tile', o: 0.3 });
  for (const sx of [-2.88, 2.88]) K.b.add(gableEnd(5.2, RIDGE - EAVE - 0.04, 0.12).rotateY(Math.PI / 2), sx < 0 ? M.bricks : M.plankDark, K.Q(sx, EAVE + 0.04, -0.15));
  // a round window high in the east gable (no glass: a dark ring of brick)
  const H = hearthSet(K, M, hot, { lx: -1.75, lz: -1.85, r: 0, w: 1.2, d: 0.92, h: 0.8, brick: true, hoodY: 1.65, hoodTop: 2.6, chimTop: 6.7, chimW: 0.48, lean: 0.26, seed: 41 });
  // the casting kiln: a round brick furnace, an iron band, a glowing fire door, a crucible on top, a pipe chimney
  const kx = 1.6, kz = -1.6;
  K.b.add(new THREE.CylinderGeometry(0.62, 0.74, 1.15, 12, 1), M.bricks, K.Q(kx, 0.575, kz));
  K.b.add(new THREE.CylinderGeometry(0.76, 0.76, 0.08, 12, 1, true), M.iron, K.Q(kx, 0.25, kz));
  K.b.add(new THREE.CylinderGeometry(0.66, 0.66, 0.1, 12, 1), M.stone, K.Q(kx, 1.18, kz));
  // the fire door (its arch glows with the forge)
  K.b.add(boxC(0.36, 0.3, 0.06), hot.mouth, K.Q(kx, 0.42, kz + 0.7));
  K.b.add(boxC(0.46, 0.06, 0.1), M.iron, K.Q(kx, 0.6, kz + 0.69));
  K.b.add(boxC(0.46, 0.05, 0.1), M.iron, K.Q(kx, 0.25, kz + 0.69));
  // the crucible on the kiln's top, a lid leaning on it, tongs for it
  K.b.add(lathe([[0, 0], [0.16, 0], [0.2, 0.1], [0.21, 0.3], [0.19, 0.32], [0, 0.32]], 10), M.copper, K.Q(kx - 0.1, 1.23, kz + 0.1));
  K.b.add(new THREE.CircleGeometry(0.17, 10).rotateX(-Math.PI / 2), hot.coals, K.Q(kx - 0.1, 1.54, kz + 0.1));
  chimney(K.b, M, K.Q(kx + 0.25, 0, kz - 0.25), { y0: 1.2, y1: 6.3, w: 0.26, kind: 'pipe' });
  K.circle(kx, kz, 0.78);
  K.pool(kx, kz, 0.95, 0.9, 0, { lean: 0.2, strength: 0.8 });
  // the bellows between the hearth and the kiln, along the back wall
  const B = bellowsAt(K, M, { lx: -0.95, lz: -2.05, r: 0, s: 0.95, fh: 0.5 });
  K.b.add(pole([-1.25, 0.5, -2.05], [-1.2, 0.6, -1.75], 0.04, 6), M.iron, K.P);
  // the casting bed: a timber frame of dark sand with lantern moulds pressed in it
  const cx = -0.95, cz = 0.75;
  K.b.add(boxC(1.7, 0.36, 1.0), M.plank, K.Q(cx, 0.18, cz));
  K.b.add(boxC(1.6, 0.04, 0.9), M.sand, K.Q(cx, 0.37, cz));
  const moulds = [];
  for (let i = 0; i < 6; i++) {
    const mx = cx - 0.6 + (i % 3) * 0.6, mz = cz - 0.2 + Math.floor(i / 3) * 0.4;
    // a lantern's outline in the sand: a body, a roof, a ring (dark hollows)
    K.b.add(boxC(0.16, 0.012, 0.22), M.soot, K.Q(mx, 0.39, mz));
    K.b.add(boxC(0.22, 0.012, 0.05), M.soot, K.Q(mx, 0.39, mz - 0.14));
    K.b.add(boxC(0.06, 0.012, 0.05), M.soot, K.Q(mx, 0.39, mz - 0.2));
    moulds.push(K.W(mx, 0.4, mz));
  }
  K.box(cx, cz, 0.88, 0.53);
  K.pool(cx, cz, 0.95, 0.6, 0, { box: true, strength: 0.7 });
  // ingots stacked by the bed, a ladle hung on the bed's edge
  for (let i = 0; i < 5; i++) K.b.add(boxC(0.22, 0.05, 0.09), M.copper, K.Q(cx + 1.05, 0.04 + Math.floor(i / 3) * 0.05, cz - 0.2 + (i % 3) * 0.11, 0.05 * i));
  K.b.add(pole([cx - 0.8, 0.42, cz + 0.52], [cx - 1.25, 0.85, cz + 0.6], 0.025, 5), M.iron, K.P);
  K.b.add(lathe([[0, 0], [0.09, 0], [0.11, 0.08], [0, 0.08]], 8), M.iron, K.Q(cx - 0.76, 0.34, cz + 0.52));
  // the rack of half-made lanterns on the east side, facing out (+x)
  const rx = 2.45, rz = 0.55;
  const rack = K.Q(rx, 0, rz, Math.PI / 2);
  for (const x of [-0.85, 0.85]) K.b.add(box(0.08, 2.0, 0.08), M.timber, A(rack, x, 0, -0.18)), K.b.add(box(0.08, 2.0, 0.08), M.timber, A(rack, x, 0, 0.18));
  const glass = [];
  [0.45, 1.0, 1.55].forEach((sy, j) => {
    K.b.add(boxC(1.8, 0.05, 0.42), M.plank, A(rack, 0, sy, 0));
    for (let i = 0; i < 3; i++) {
      const lxx = -0.55 + i * 0.55;
      const stage = (i + j * 2) % 4; // 0 a bare frame, 1 a frame and a roof, 2 glazed, 3 glazed with a ring
      lanternFrame(K.b, M, A(rack, lxx, sy + 0.025, 0, rng.float(-0.3, 0.3)), stage, glass);
    }
  });
  K.box(rx, rz, 0.24, 0.95);
  K.pool(rx, rz, 0.3, 1.0, 0, { box: true, strength: 0.6 });
  // tools: a rack on the west wall, the coal bin by the hearth, a quench tub out front by the street
  toolRack(K.b, M, K.Q(-2.63, 0, -0.35, Math.PI / 2), { len: 1.3, y: 1.55, seed: 7 });
  coalBin(K.b, M, K.Q(-2.3, 0, 1.55, Math.PI / 2), { w: 0.8, d: 0.55, h: 0.45, seed: 47 });
  K.box(-2.3, 1.55, 0.3, 0.42, Math.PI / 2);
  K.pool(-2.3, 1.55, 0.36, 0.48, Math.PI / 2, { box: true, strength: 0.7 });
  const T = tubAt(K, M, 0.7, 2.1, { r: 0.34, h: 0.48, kind: 'barrel', seed: 43 });
  const AN = anvilAt(K, M, site.anvil.x, site.anvil.z, 0.15, 1, 13);
  const bed = catchOrder(H.bed, 4);
  return {
    K, hot, bed, B, H, AN, T, moulds, glass,
    fire: { x: H.fire[0], y: H.fire[1], z: H.fire[2], W: 5, H: 8 },
    kiln: { door: K.W(kx, 0.42, kz + 0.75), crucible: K.W(kx - 0.1, 1.56, kz + 0.1), top: K.W(kx + 0.25, 6.35, kz - 0.25) },
    stand: {
      tip: standPoint(H.front(0.45), H.hearth),
      pump: standPoint(K.W(0.3, 0, -1.4), B.handle),
      strike: standPoint(K.W(...offsetLocal(K, AN, 0.62)), AN),
    },
  };
}

/** a lantern in the making (stage 0 a bare frame .. 3 finished but for its candle) */
function lanternFrame(b, M, P, stage, glass) {
  const w = 0.17, h = 0.26;
  b.add(boxC(w + 0.03, 0.025, w + 0.03), M.iron, A(P, 0, 0.012, 0));
  for (const [x, z] of [[-w / 2, -w / 2], [w / 2, -w / 2], [w / 2, w / 2], [-w / 2, w / 2]]) b.add(boxC(0.022, h, 0.022), M.iron, A(P, x, h / 2, z));
  if (stage >= 1) {
    b.add(boxC(w + 0.03, 0.022, w + 0.03), M.iron, A(P, 0, h, 0));
    b.add(cone(w * 0.75, 0.1, 4).rotateY(Math.PI / 4), M.iron, A(P, 0, h + 0.01, 0));
  }
  if (stage >= 2) {
    b.add(boxC(w - 0.01, h - 0.03, w - 0.01), M.glass, A(P, 0, h / 2 + 0.01, 0));
    glass.push(P);
  }
  if (stage >= 3) b.add(new THREE.TorusGeometry(0.035, 0.01, 4, 8), M.iron, A(P, 0, h + 0.13, 0));
}

// ---------------------------------------------------------------------------------------------------------------
// 5 the Smelter: a tall tapered brick stack (its own hearth and chimney) on a stone pad by the mine, an arched fire
// mouth at its foot facing the ledge path (local +z, east-south-east), a charging door half way up its north flank
// fed by an ore chute from a hopper on stilts, a crucible on a tipping cradle, the bellows at its west flank. The
// anvil stands behind it towards the mine mouth (the plan's spot).

function smelter(ctx, M, site, shared) {
  const K = siteKit(ctx, site, shared);
  const hot = hotMats('forge5');
  const rng = new Rng(505);
  floor(K, M, 0, 0, 4.5, 4.5);
  const sx = -0.45, sz = -0.6; // the stack's centre
  const base = 2.3, topW = 1.15, Hs = 7.6;
  // the plinth, then the tapered stack with iron bands and a corbelled crown
  K.b.add(boxC(base + 0.3, 0.3, base + 0.3), M.blocks, K.Q(sx, 0.15, sz));
  K.b.add(frustum(base, base, topW, topW, Hs - 0.3), M.bricks, K.Q(sx, 0.3, sz));
  for (const yy of [1.4, 2.9, 4.4, 5.9]) {
    const k = (yy - 0.3) / (Hs - 0.3);
    const ww = base + (topW - base) * k + 0.06;
    K.b.add(boxC(ww, 0.07, ww), M.iron, K.Q(sx, yy, sz));
  }
  K.b.add(boxC(topW + 0.2, 0.12, topW + 0.2), M.bricks, K.Q(sx, Hs + 0.02, sz));
  K.b.add(boxC(topW + 0.3, 0.1, topW + 0.3), M.stone, K.Q(sx, Hs + 0.12, sz));
  // the stack's open top: a glowing throat (lit: flames lick out of it)
  K.b.add(boxC(topW - 0.25, 0.02, topW - 0.25), hot.mouth, K.Q(sx, Hs + 0.18, sz));
  // the fire mouth: an arch at its foot, a sooty recess, the glowing coals inside, a stone arch ring
  const fz = sz + base / 2 + 0.01;
  K.b.add(boxC(0.86, 0.82, 0.04), M.soot, K.Q(sx, 0.75, fz - 0.02));
  K.b.add(boxC(0.74, 0.55, 0.03), hot.mouth, K.Q(sx, 0.68, fz - 0.3));
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI * (i / 6);
    K.b.add(vary(boxC(0.16, 0.2, 0.16), (i % 2) * 0.06 - 0.03), M.stone, K.Q(sx + Math.cos(a) * 0.5, 0.95 + Math.sin(a) * 0.36, fz + 0.04, 0, 1, 0, a - Math.PI / 2));
  }
  for (const xx of [-0.5, 0.5]) K.b.add(box(0.16, 0.95, 0.16), M.stone, K.Q(sx + xx, 0.3, fz + 0.04));
  // the mouth's coal bed (the lit coals sit here: forges.js), on a stone sill
  K.b.add(boxC(0.9, 0.12, 0.42), M.stone, K.Q(sx, 0.36, fz + 0.08));
  const bed = [];
  for (let i = 0; i < 16; i++) {
    const x = rng.float(-0.32, 0.32), z = rng.float(-0.22, 0.12);
    const y = 0.44 + (1 - Math.abs(x) / 0.4) * 0.05;
    K.b.add(rock(rng.float(0.04, 0.065), 600 + i, 0.75), rng.next() < 0.7 ? M.coal : M.ash, K.Q(sx + x, y, fz + z));
    const w = K.W(sx + x, y, fz + z);
    bed.push({ x: w[0], y: w[1], z: w[2], r: 0.05, th: 0 });
  }
  K.box(sx, sz, base / 2 + 0.15, base / 2 + 0.15);
  K.pool(sx, sz, base / 2 + 0.45, base / 2 + 0.45, 0, { box: true, lean: 0.4, strength: 0.9 });
  // the charging door half way up the north (+x) flank and the ore chute down to it from the hopper on stilts
  const cy = 3.4, kk = (cy - 0.3) / (Hs - 0.3);
  const face = sx + (base + (topW - base) * kk) / 2;
  K.b.add(boxC(0.06, 0.5, 0.5), M.iron, K.Q(face + 0.02, cy, sz + 0.1));
  K.b.add(boxC(0.03, 0.4, 0.4), hot.mouth, K.Q(face + 0.055, cy, sz + 0.1));
  const hx = 1.55, hz = -1.45;
  for (const [ox, oz] of [[-0.38, -0.38], [0.38, -0.38], [0.38, 0.38], [-0.38, 0.38]]) K.b.add(box(0.1, 3.6, 0.1), M.timber, K.Q(hx + ox, 0, hz + oz));
  for (const yy of [1.2, 2.4]) K.b.add(boxC(0.86, 0.07, 0.86), M.timber, K.Q(hx, yy, hz));
  K.b.add(frustum(0.95, 0.95, 1.15, 1.15, 0.7), M.plank, K.Q(hx, 3.55, hz));
  heap(K.b, M, K.Q(hx, 4.05, hz), { r: 0.5, h: 0.32, n: 18, mat: 'ore', mat2: 'coal', seed: 57, size: [0.06, 0.1] });
  // the chute: a trough from the hopper's mouth down to the door
  const c0 = [hx - 0.45, 3.85, hz + 0.25], c1 = [face + 0.1, cy + 0.12, sz + 0.1];
  K.b.add(beam(c0, c1, 0.42, 0.05), M.plank, K.P);
  for (const sd of [-1, 1]) K.b.add(beam([c0[0], c0[1] + 0.1, c0[2] + sd * 0.2], [c1[0], c1[1] + 0.1, c1[2] + sd * 0.2], 0.04, 0.18), M.plank, K.P);
  for (let i = 0; i < 4; i++) {
    const t = 0.2 + i * 0.2;
    const p = [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t + 0.06, c0[2] + (c1[2] - c0[2]) * t];
    K.b.add(rock(rng.float(0.05, 0.08), 650 + i, 0.8), M.ore, K.Q(p[0], p[1], p[2] + rng.float(-0.1, 0.1)));
  }
  // a ladder up to the hopper
  for (const sd of [-0.18, 0.18]) K.b.add(beam([hx + 0.55, 0, hz + sd], [hx + 0.48, 3.6, hz + sd], 0.05, 0.05), M.timber, K.P);
  for (let i = 0; i < 9; i++) K.b.add(boxC(0.04, 0.04, 0.4), M.timber, K.Q(hx + 0.55 - i * 0.008, 0.35 + i * 0.37, hz));
  K.box(hx, hz, 0.5, 0.5);
  K.pool(hx, hz, 0.65, 0.65, 0, { box: true, lean: 0.4, strength: 0.6 });
  // the crucible on its tipping cradle in front, a mould trough under its lip
  const ux = 1.05, uz = 1.15;
  for (const sd of [-0.42, 0.42]) {
    K.b.add(box(0.1, 1.0, 0.1), M.iron, K.Q(ux, 0, uz + sd));
    K.b.add(boxC(0.3, 0.06, 0.12), M.iron, K.Q(ux, 0.03, uz + sd));
  }
  K.b.add(pole([ux, 0.92, uz - 0.48], [ux, 0.92, uz + 0.48], 0.03, 6), M.iron, K.P);
  K.b.add(lathe([[0, 0], [0.2, 0], [0.27, 0.15], [0.28, 0.42], [0.25, 0.46], [0, 0.46]], 12), M.copper, K.Q(ux, 0.66, uz, 0, 1, 0, -0.35));
  K.b.add(new THREE.CircleGeometry(0.23, 12).rotateX(-Math.PI / 2), hot.coals, K.Q(ux - 0.15, 1.08, uz, 0, 1, 0, -0.35));
  K.b.add(boxC(0.9, 0.16, 0.34), M.stone, K.Q(ux + 0.15, 0.08, uz + 0.05, 0.1));
  K.b.add(boxC(0.8, 0.03, 0.22), hot.mouth, K.Q(ux + 0.15, 0.17, uz + 0.05, 0.1));
  K.box(ux, uz, 0.45, 0.55);
  // the bellows on the west flank: its wide end out towards the front, the nozzle back into the stack
  const B = bellowsAt(K, M, { lx: -1.45, lz: 0.85, r: -Math.PI / 2, s: 1.1, fh: 0.48 });
  K.b.add(pole([-1.45, 0.52, 0.5], [-1.2, 0.62, 0.15], 0.05, 6), M.iron, K.P);
  // the anvil behind it on the plan's spot, a quench tub and a stand rack beside it
  const AN = anvilAt(K, M, site.anvil.x, site.anvil.z, 0.25, 1, 17);
  const T = tubAt(K, M, 0.75, -2.55, { r: 0.33, h: 0.46, kind: 'barrel', seed: 53 });
  toolRack(K.b, M, K.Q(2.05, 0, 0.1, Math.PI / 2), { len: 0.95, y: 1.25, stand: true, seed: 8 });
  K.box(2.05, 0.1, 0.1, 0.48, Math.PI / 2);
  // charcoal heaped against the stack's south flank, an ore heap waiting by the hopper
  heap(K.b, M, K.Q(-1.75, 0, -1.75), { r: 0.55, h: 0.4, n: 20, mat: 'coal', seed: 59 });
  K.circle(-1.75, -1.75, 0.5);
  heap(K.b, M, K.Q(1.95, 0, -0.35), { r: 0.42, h: 0.3, n: 14, mat: 'ore', mat2: 'coal', seed: 61, size: [0.06, 0.1] });
  coalBin(K.b, M, K.Q(-1.85, 0, 1.75, Math.PI / 2 + 0.2), { w: 0.7, d: 0.5, h: 0.42, seed: 63, shovel: true });
  K.box(-1.85, 1.75, 0.26, 0.36, Math.PI / 2 + 0.2);
  catchOrder(bed, 5);
  const mouth = K.W(sx, 0.5, fz + 0.25);
  return {
    K, hot, bed, B, AN, T,
    H: {
      hearth: { x: K.W(sx, 0, fz)[0], y: K.y0 + 0.45, z: K.W(sx, 0, fz)[2] },
      mouth,
      chimney: K.W(sx, Hs + 0.2, sz),
      light: K.W(sx, 0.95, fz + 0.65),
      fire: K.W(sx, 0.46, fz + 0.0),
      front: (d) => K.W(sx, 0, fz + d),
    },
    fire: { ...(() => { const p = K.W(sx, 0.46, fz - 0.02); return { x: p[0], y: p[1], z: p[2] }; })(), W: 5, H: 6 },
    stackTop: K.W(sx, Hs + 0.2, sz),
    stackW: topW,
    stand: {
      tip: standPoint(K.W(sx, 0, fz + 0.75), mouth),
      pump: standPoint(K.W(-0.85, 0, 2.05), B.handle),
      strike: standPoint(K.W(...offsetLocal(K, AN, 0.62)), AN),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------

const BUILDERS = [gateForge, bellowsWorks, quenchForge, lanternFoundry, smelter];

/**
 * build the five forges into the shared builder (one merged mesh per material for the whole module: forges.js builds
 * it last): returns their descriptors (forges.js adds the moving and burning parts)
 */
export function buildFive(ctx, M, shared = null) {
  const L = ctx.layout;
  return L.FORGES.filter((f) => f.n >= 1 && f.n <= 5).map((site) => {
    const F = BUILDERS[site.n - 1](ctx, M, site, shared);
    // its own group (culled with its bounds), drawn before the ground under it
    let group = null;
    if (!shared) {
      group = F.K.b.build({ name: `forges:${site.key}`, renderOrder: -1 });
      ctx.scene.add(group);
    }
    return { n: site.n, key: site.key, name: site.name, site, y0: F.K.y0, group, ...F };
  });
}
