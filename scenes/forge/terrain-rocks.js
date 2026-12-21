import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { instances } from '../../engine/geo.js';
import { Rng, fbm, vnoise, hash2, smoothstep, clamp } from '../../engine/noise.js';
import * as L from './layout.js';
import { cellInstances } from './terrain-lowlands.js';

// Loose rock on the volcano: basalt boulders (faceted, half sunk, in clusters with smaller ones leaning on them), old
// lava bombs on the outer slopes and round the cinder cones (round, their crust split), slabs of basalt (flat plates of
// the old flows' tops, tilted, in groups on the gentler rocky ground) and the small stuff (cinders and pebbles on the
// cinder fields and the ash, hidden when zoomed far out). Everything keeps off the ways, the lots, the lava and the
// pools (L.reserved). Boulders over about half a metre are colliders.

/** a lumpy faceted rock of radius about 1, its y 0 the ground line (the shape below it is sunk) */
export function rockGeo(seed, detail = 1, flat = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + (vnoise(x * 1.7 + seed, z * 1.7 - seed, 1401 + seed) - 0.5) * 0.45 + (hash2(Math.round(x * 5), Math.round(z * 5 + y * 3), 1403 + seed) - 0.5) * 0.12;
    x *= n; z *= n; y *= n * flat;
    // flatter underneath, a little flat-topped (basalt breaks along its joints)
    if (y > 0.55 * flat) y = 0.55 * flat + (y - 0.55 * flat) * 0.4;
    p.setXYZ(i, x, y - 0.18 * flat, z);
  }
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  // per-vertex light: the lower part darker (the contact), the top facets a touch lighter
  const q = f.attributes.position;
  const col = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i++) {
    const y = q.getY(i);
    col[i * 3] = 0.5 + (y < 0.05 ? -0.08 : 0) + (y > 0.4 * flat ? 0.03 : 0) + (hash2(i, seed, 1405) - 0.5) * 0.04;
  }
  f.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return f;
}

/** a basalt slab: a bevelled plate 1 x 1 m (x, z), 1 m thick (scaled), its top at y 0 */
function slabGeo(seed) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 3).translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (a) => hash2(Math.round(x * 6) + a * 11 + seed, Math.round(z * 6) + Math.round(y * 3) * 5, 1411 + a) - 0.5;
    let nx = x + k(1) * 0.08, ny = y + k(2) * 0.05, nz = z + k(3) * 0.08;
    // a hexagon-ish outline: cut the corners
    if (Math.abs(x) > 0.4 && Math.abs(z) > 0.4) { nx *= 0.82; nz *= 0.82; }
    if (y > -0.01) ny -= (Math.abs(x) > 0.45 || Math.abs(z) > 0.45) ? 0.06 : 0;
    p.setXYZ(i, nx, ny, nz);
  }
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

/** Plan the rocks. Returns { boulders, bombs, slabs, stones, colliders } */
export function planRocks({ heightAt = L.height, seed = 1500 } = {}) {
  const rng = new Rng(seed);
  const boulders = [], bombs = [], slabs = [], stones = [], colliders = [];
  const taken = [];
  const free = (x, z, r) => {
    for (const t of taken) if (Math.hypot(x - t.x, z - t.z) < r + t.r) return false;
    return true;
  };
  const ok = (x, z, m) => L.edgeDist(x, z) > 2 && !L.reserved(x, z, m) && L.lavaDist(x, z) > 0.8 + m;
  const B = L.BOUNDS;
  // boulder clusters on a jittered 6 m grid: where the ground says so (talus under the cliffs, the outer slopes, the
  // floor's quiet corners), fewer in town
  for (let gz = B.z0; gz < B.z1; gz += 6) {
    for (let gx = B.x0; gx < B.x1; gx += 6) {
      const x = gx + rng.float(0.5, 5.5), z = gz + rng.float(0.5, 5.5);
      const sl = L.slopeAt(x, z);
      if (sl > 38) continue;
      const talus = smoothstep(22, 34, sl) + smoothstep(0, 1, -L.craterDist(x, z) / 6) * 0;
      const outer = smoothstep(2, 6, L.craterDist(x, z));
      const quiet = 1 - L.zones.town(x, z);
      const want = (0.3 + talus * 0.5 + outer * 0.4) * quiet * smoothstep(0.3, 0.55, fbm(x * 0.06 + 2, z * 0.06, 2, 1421) + 0.15);
      if (rng.next() > want) continue;
      const big = rng.float(0.45, 1.25);
      if (!ok(x, z, big + 0.6) || !free(x, z, big + 0.4)) continue;
      const y = heightAt(x, z);
      boulders.push({ x, y, z, ry: rng.float(0, Math.PI * 2), s: [big, big * rng.float(0.65, 0.95), big * rng.float(0.8, 1.15)], light: rng.float(-0.06, 0.05), k: rng.int(0, 2) });
      taken.push({ x, z, r: big });
      if (big > 0.55) colliders.push({ x, z, r: big * 0.85 });
      // smaller ones leaning on it
      const n = rng.int(0, 3);
      for (let i = 0; i < n; i++) {
        const a = rng.float(0, Math.PI * 2), d = big * rng.float(0.9, 1.4);
        const sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d;
        const r = big * rng.float(0.3, 0.55);
        if (!ok(sx, sz, r + 0.3) || !free(sx, sz, r * 0.8)) continue;
        boulders.push({ x: sx, y: heightAt(sx, sz), z: sz, ry: rng.float(0, Math.PI * 2), s: [r, r * rng.float(0.6, 0.9), r * rng.float(0.8, 1.2)], light: rng.float(-0.06, 0.05), k: rng.int(0, 2) });
        taken.push({ x: sx, z: sz, r: r * 0.8 });
      }
    }
  }
  // old lava bombs: round lumps on the outer slopes and round the cinder cones
  for (let i = 0; i < 900; i++) {
    const x = rng.float(B.x0, B.x1), z = rng.float(B.z0, B.z1);
    const outer = smoothstep(1, 5, L.craterDist(x, z));
    const cone = L.CONES.reduce((m, c) => Math.max(m, 1 - smoothstep(c.r, c.r * 2.4, Math.hypot(x - c.x, z - c.z))), 0);
    if (rng.next() > Math.max(outer * 0.6, cone, 0.06)) continue;
    if (L.slopeAt(x, z) > 42) continue;
    const r = rng.float(0.22, 0.62);
    if (!ok(x, z, r + 0.3) || !free(x, z, r)) continue;
    bombs.push({ x, y: heightAt(x, z), z, ry: rng.float(0, Math.PI * 2), s: [r, r * rng.float(0.8, 1.0), r], light: rng.float(-0.05, 0.06) });
    taken.push({ x, z, r });
    if (r > 0.5) colliders.push({ x, z, r: r * 0.8 });
  }
  // (Nov 30, T10) bomb fields: dense scatters where old eruptions rained down, on the heart's north outer slopes and
  // out on the Lowlands (the Flats, the Ashwood's edge, the harbour's point), each 6 to 9 m across, a few big ones
  for (const [fx, fz, fr, n] of [[-46, -38, 8, 34], [20, -52, 7, 26], [-18, -58, 6, 20], [32, 86, 9, 40], [2, 98, 7, 28], [46, 80, 7, 26], [-6, 66, 6, 20], [-94, 22, 7, 26], [-62, -8, 7, 24], [76, 6, 6, 18]]) {
    let left = n;
    for (let k = 0; k < n * 3 && left > 0; k++) {
      const a = rng.float(0, Math.PI * 2), d = fr * Math.sqrt(rng.next());
      const x = fx + Math.cos(a) * d, z = fz + Math.sin(a) * d;
      if (L.slopeAt(x, z) > 40) continue;
      const r = rng.next() < 0.12 ? rng.float(0.6, 0.95) : rng.float(0.16, 0.5);
      if (!ok(x, z, r + 0.2) || !free(x, z, r * 0.9)) continue;
      bombs.push({ x, y: heightAt(x, z) - r * 0.25, z, ry: rng.float(0, Math.PI * 2), s: [r, r * rng.float(0.75, 1.0), r * rng.float(0.85, 1.1)], light: rng.float(-0.06, 0.06) });
      taken.push({ x, z, r: r * 0.9 });
      if (r > 0.5) colliders.push({ x, z, r: r * 0.8 });
      left--;
    }
  }
  // slabs: plates of old flow tops in groups on gentle rocky ground and the flows' edges
  for (let i = 0; i < 320; i++) {
    const x = rng.float(B.x0, B.x1), z = rng.float(B.z0, B.z1);
    const sl = L.slopeAt(x, z);
    const fl = L.flowWeight(x, z);
    const rocky = smoothstep(14, 26, sl) * (1 - smoothstep(34, 40, sl));
    if (rng.next() > Math.max(fl * 0.6, rocky * 0.35) * (1 - L.zones.town(x, z))) continue;
    const n = rng.int(2, 5);
    const a0 = rng.float(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const sx = x + Math.cos(a0 + k * 1.3) * rng.float(0.4, 1.8), sz = z + Math.sin(a0 + k * 1.3) * rng.float(0.4, 1.8);
      const w = rng.float(0.7, 1.5), d = w * rng.float(0.6, 1.0);
      if (!ok(sx, sz, w * 0.7) || !free(sx, sz, w * 0.5)) continue;
      const nrm = L.normalAt(sx, sz);
      // tilted with the slope plus a little of its own, its top a few centimetres proud of the ground
      slabs.push({ x: sx, y: heightAt(sx, sz) + rng.float(0.04, 0.14), z: sz, ry: rng.float(0, Math.PI * 2), rx: nrm[2] * 0.9 + rng.float(-0.12, 0.12), rz: -nrm[0] * 0.9 + rng.float(-0.12, 0.12), s: [w, rng.float(0.16, 0.3), d], light: rng.float(-0.05, 0.05) });
      taken.push({ x: sx, z: sz, r: w * 0.45 });
    }
  }
  // the small stuff: cinders and pebbles (on the cinder fields, the ash and the talus), thousands, one draw
  for (let i = 0; i < 14000; i++) {
    const x = rng.float(B.x0, B.x1), z = rng.float(B.z0, B.z1);
    const want = 0.12 + L.zones.cinder(x, z) * 0.6 + smoothstep(20, 34, L.slopeAt(x, z)) * 0.3;
    if (rng.next() > want) continue;
    if (L.slopeAt(x, z) > 42) continue;
    if (L.edgeDist(x, z) < 1 || L.lavaDist(x, z) < 0.4) continue;
    const p = L.pathAt(x, z);
    if (p.d < p.w - 0.1 && p.kind !== 'track') continue;
    if (L.buildingAt(x, z, 0.2) || L.rectDist(L.SITES.plaza, x, z) < 0) continue;
    const r = rng.float(0.06, 0.18);
    stones.push({ x, y: heightAt(x, z), z, ry: rng.float(0, Math.PI * 2), s: [r, r * rng.float(0.6, 1), r * rng.float(0.8, 1.2)], light: rng.float(-0.08, 0.08), blend: L.zones.cinder(x, z) > 0.4 ? 1 : 0 });
  }
  return { boulders, bombs, slabs, stones, colliders };
}

/** Build the rocks: boulders in three shapes, bombs, slabs, stones. Returns { group, stones (mesh), tris } */
export function buildRocks(plan, M) {
  const group = new THREE.Group();
  group.name = 'terrain:rocks';
  let tris = 0;
  const geos = [rockGeo(3, 1, 1), rockGeo(11, 1, 0.8), rockGeo(23, 1, 1.15)];
  for (let k = 0; k < 3; k++) {
    const items = plan.boulders.filter((b) => b.k === k);
    if (!items.length) continue;
    group.add(cellInstances(geos[k], M.boulder, items, { name: `terrain:boulders${k}` }, 80));
    tris += (geos[k].attributes.position.count / 3) * items.length;
  }
  if (plan.bombs.length) {
    const g = rockGeo(41, 1, 0.95);
    group.add(cellInstances(g, M.bomb, plan.bombs, { name: 'terrain:bombs' }, 80));
    tris += (g.attributes.position.count / 3) * plan.bombs.length;
  }
  if (plan.slabs.length) {
    const g = slabGeo(5);
    group.add(cellInstances(g, M.slab, plan.slabs, { name: 'terrain:slabs' }, 80));
    tris += (g.attributes.position.count / 3) * plan.slabs.length;
  }
  let stones = null;
  if (plan.stones.length) {
    const g = rockGeo(59, 0, 0.8);
    stones = cellInstances(g, M.stone, plan.stones, { name: 'terrain:stones', castShadow: false }, 80);
    group.add(stones);
    tris += (g.attributes.position.count / 3) * plan.stones.length;
  }
  return { group, stones, tris };
}

export { clamp };

/**
 * (look round 3, R3-T1) the outcrops along the big slopes' strata (terrain-surface.js strataAt): basalt blocks standing
 * out of each ledge's face in broken runs, long along the contour, leaning back with the slope, half buried, with a
 * few fallen stones in the scree under them. Their own seeded draw (the older rocks keep their places).
 * Returns { blocks, talus, colliders }
 */
export function planOutcrops({ heightAt = L.height, strataAt, coneAt = null, spoil = null, spoilAt = null, seed = 3141 } = {}) {
  const rng = new Rng(seed);
  const blocks = [], talus = [], colliders = [];
  const B = L.BOUNDS;
  const st = 1.05;
  for (let gz = B.z0; gz < B.z1; gz += st) {
    for (let gx = B.x0; gx < B.x1; gx += st) {
      const x = gx + rng.float(0, st), z = gz + rng.float(0, st);
      const pick = rng.next(), size = rng.next(), lean = rng.next(), sh = rng.next();
      if (L.edgeDist(x, z) < 2.2) continue;
      const sl = L.slopeAt(x, z);
      if (sl < 24 || sl > 64) continue;
      const s = strataAt(x, z, undefined, sl);
      if (!s || s.k < 0.7 || s.face < 0.5 || s.run < 0.5) continue;
      // denser on the steeper faces (a broken wall of blocks), sparse on the gentler ones
      if (pick > 0.45 + 0.5 * smoothstep(30, 46, sl)) continue;
      const p = L.pathAt(x, z);
      if (p.d < p.w + 2.2) continue;
      const n = L.normalAt(x, z, 0.8);
      const hl = Math.hypot(n[0], n[2]) || 1;
      const dx = n[0] / hl, dz = n[2] / hl;
      const len = 0.9 + size * 1.5, dep = 0.55 + sh * 0.5, hgt = 1.0 + lean * 0.6;
      const proud = 0.22 + size * 0.38;
      const y = heightAt(x, z) + proud;
      const slope = Math.acos(Math.min(1, n[1]));
      blocks.push({ x, y, z, ry: Math.atan2(dx, dz) + (lean - 0.5) * 0.35, rx: slope * (0.35 + lean * 0.3), rz: (sh - 0.5) * 0.16, s: [len, hgt, dep], light: (size - 0.5) * 0.08 - 0.03 });
      if (len > 1.6) colliders.push({ x, z, r: dep * 0.6 });
      // a stone or two fallen into the scree just under it
      const nt = rng.int(0, 2);
      for (let i = 0; i < nt; i++) {
        const d = rng.float(0.9, 2.2), sd = rng.float(-0.8, 0.8);
        const tx = x + dx * d - dz * sd, tz = z + dz * d + dx * sd;
        if (L.edgeDist(tx, tz) < 1.5 || L.reserved(tx, tz, 0.2)) continue;
        const pp = L.pathAt(tx, tz);
        if (pp.d < pp.w + 0.8) continue;
        const r = rng.float(0.14, 0.34);
        talus.push({ x: tx, y: heightAt(tx, tz) + r * 0.1, z: tz, ry: rng.float(0, Math.PI * 2), s: [r, r * rng.float(0.6, 0.9), r * rng.float(0.8, 1.2)], light: rng.float(-0.06, 0.05) });
      }
    }
  }
  // ---- (look round 4) more rock where the round asked for it, each from its own seeded draw (the outcrops above keep
  // their places) ----
  // (R4-T2) the vent cone: four broken rings of big basalt blocks set into the slope along its contours (each a
  // ledge: a level lit top, a dark face under it), and a ring of broken teeth on the crater's lip
  if (coneAt) {
    const r4 = new Rng(seed + 4001);
    const V = L.VENT, rim = V.throat + 1.0;
    const radiusAt = (a, y) => {
      // where the cone's surface passes height y along the ray at angle a (the cone falls outwards)
      let lo = rim + 0.3, hi = V.r + 3;
      if (L.height(V.x + Math.cos(a) * lo, V.z + Math.sin(a) * lo) < y) return null;
      if (L.height(V.x + Math.cos(a) * hi, V.z + Math.sin(a) * hi) > y) return null;
      for (let i = 0; i < 14; i++) {
        const m = (lo + hi) / 2;
        if (L.height(V.x + Math.cos(a) * m, V.z + Math.sin(a) * m) > y) lo = m; else hi = m;
      }
      return (lo + hi) / 2;
    };
    for (let lv = 0; lv < 5; lv++) {
      const y0 = V.top - 2.4 - lv * 2.7;
      let a = r4.float(0, 1);
      while (a < Math.PI * 2 + 0.01) {
        const len = r4.float(1.2, 2.1), hgt = r4.float(1.9, 2.5), dep = r4.float(0.9, 1.35), jy = r4.float(-0.3, 0.3), gap = r4.next(), tw = r4.float(-0.1, 0.1), li = r4.float(-0.2, -0.1);
        // the ring's line wanders up and down a little round the cone
        const y = y0 + Math.sin(a * 2 + lv * 1.9) * 0.7 + jy;
        const d = radiusAt(a, y);
        const step = (len * 0.93) / Math.max(4, d || 6);
        const a0 = a;
        a += step;
        if (d === null) continue;
        // the rings come and go: a stretch of ledge, a stretch of bare slope
        if (vnoise(Math.cos(a0) * 2.2 + lv * 3.1, Math.sin(a0) * 2.2 - lv * 1.7, 4119) < 0.3 || gap < 0.07) continue;
        const x = V.x + Math.cos(a0) * d, z = V.z + Math.sin(a0) * d;
        const c = coneAt(x, z);
        if (!c || c.k < 0.85 || c.tongue > 0.25) continue;
        blocks.push({ x, y: y + 0.3, z, ry: Math.atan2(Math.cos(a0), Math.sin(a0)) + tw, rx: 0, rz: 0, s: [len, hgt, dep], light: li });
      }
    }
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + r4.float(-0.08, 0.08);
      const d = rim + r4.float(0.05, 0.75);
      const x = V.x + Math.cos(a) * d, z = V.z + Math.sin(a) * d;
      const tall = r4.float(0.9, 2.0), wide = r4.float(0.5, 0.95), keep = r4.next();
      const c = coneAt(x, z);
      // none in the notches (the lip is broken there), on the lava's way out or where the stair lands
      if (!c || c.notch > 0.75 || keep < 0.18 || L.lavaDist(x, z) < 1.8) continue;
      const p = L.pathAt(x, z);
      if (p.d < p.w + 1.2) continue;
      blocks.push({ x, y: heightAt(x, z) + tall * 0.55, z, ry: a + r4.float(-0.5, 0.5), rx: r4.float(-0.14, 0.14), rz: r4.float(-0.2, 0.2), s: [wide, tall, wide * r4.float(0.7, 1.0)], light: r4.float(-0.14, -0.06) });
    }
  }
  // (R4-T1) the Old Lava Tube: blocks fallen from its roof along both flanks, a little rubble round each
  {
    const r4 = new Rng(seed + 4003);
    const T = L.TUBE, len = L.polylineLength(T.pts);
    let side = 1;
    for (let sAlong = len * 0.14; sAlong < len * 0.9; sAlong += r4.float(2.6, 4.2)) {
      side = -side;
      const [px, pz] = L.pointAlong(T.pts, sAlong), [qx, qz] = L.pointAlong(T.pts, sAlong + 0.5);
      const tl = Math.hypot(qx - px, qz - pz) || 1;
      const ax = -(qz - pz) / tl, az = (qx - px) / tl;
      const off = T.hw + r4.float(1.5, 3.0);
      const x = px + ax * off * side, z = pz + az * off * side;
      const sz = r4.float(0.8, 1.5), tall = r4.float(0.6, 1.0);
      if (L.edgeDist(x, z) < 2 || L.reserved(x, z, 0.3) || L.slopeAt(x, z) > 40) continue;
      const pp = L.pathAt(x, z);
      if (pp.d < pp.w + 1.0) continue;
      blocks.push({ x, y: heightAt(x, z) + tall * 0.55, z, ry: r4.float(0, Math.PI), rx: r4.float(-0.25, 0.25), rz: r4.float(-0.2, 0.2), s: [sz, tall, sz * r4.float(0.6, 0.9)], light: r4.float(-0.04, 0.04) });
      colliders.push({ x, z, r: sz * 0.42 });
      for (let i = 0, nt = r4.int(2, 4); i < nt; i++) {
        const a = r4.float(0, Math.PI * 2), d = r4.float(0.8, 2.0);
        const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
        const tp = L.pathAt(tx, tz);
        if (tp.d < tp.w + 0.6 || L.reserved(tx, tz, 0.2)) continue;
        const r = r4.float(0.14, 0.32);
        talus.push({ x: tx, y: heightAt(tx, tz) + r * 0.1, z: tz, ry: r4.float(0, Math.PI * 2), s: [r, r * r4.float(0.6, 0.9), r * r4.float(0.8, 1.2)], light: r4.float(-0.06, 0.05) });
      }
    }
  }
  // (R4-T4) the mine's spoil fans: a heap of ore blocks at each tip, waste rock scattered down the fan
  if (spoil && spoilAt) {
    const r4 = new Rng(seed + 4005);
    for (const f of spoil) {
      for (let i = 0; i < 4; i++) {
        const x = f.x + r4.float(-1.0, 0.6), z = f.z + r4.float(-1.1, 1.1);
        const sz = r4.float(0.7, 1.2), tall = r4.float(0.6, 0.95);
        blocks.push({ x, y: heightAt(x, z) + tall * 0.55, z, ry: r4.float(0, Math.PI), rx: r4.float(-0.3, 0.3), rz: r4.float(-0.25, 0.25), s: [sz, tall, sz * r4.float(0.65, 0.95)], light: r4.float(-0.02, 0.06) });
      }
      for (let i = 0; i < 46; i++) {
        const x = f.x - r4.float(0, f.len + 1), z = f.z + r4.float(-4, 4);
        const r = r4.float(0.16, 0.42);
        if (spoilAt(x, z) < 0.35 || L.edgeDist(x, z) < 1.5) continue;
        talus.push({ x, y: heightAt(x, z) + r * 0.15, z, ry: r4.float(0, Math.PI * 2), s: [r, r * r4.float(0.6, 0.9), r * r4.float(0.8, 1.2)], light: r4.float(-0.04, 0.07) });
      }
    }
  }
  return { blocks, talus, colliders };
}

/** Build the outcrops (rough blocks) and their talus. Returns { group, tris } */
export function buildOutcrops(plan, M, blockGeo) {
  const group = new THREE.Group();
  group.name = 'terrain:outcrops';
  let tris = 0;
  if (plan.blocks.length) {
    group.add(cellInstances(blockGeo, M.slab, plan.blocks, { name: 'terrain:outcrops:blocks' }, 60));
    tris += (blockGeo.index ? blockGeo.index.count : blockGeo.attributes.position.count) / 3 * plan.blocks.length;
  }
  if (plan.talus.length) {
    const g = rockGeo(67, 0, 0.85);
    group.add(cellInstances(g, M.boulder, plan.talus, { name: 'terrain:outcrops:talus', castShadow: false }, 60));
    tris += (g.attributes.position.count / 3) * plan.talus.length;
  }
  return { group, tris };
}
