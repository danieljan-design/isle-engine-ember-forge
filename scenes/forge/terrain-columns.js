import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { fbm, vnoise, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';
import { hoodAt } from './terrain-mine.js';

// Basalt columns: the crater's cliffs, the terraces' edges, the gully's walls and the crest's crags are stacks of
// upright hexagonal columns (the cooled lava cracked into prisms), each standing at its own height so a face reads as
// organ pipes stepping down the slope, each column's six faces lit a tone apart, a cross-joint every metre or so, its
// top a little domed and worn. One cell of a hexagonal lattice per column (about 1 m across): a cell gets a column
// where the ground in it is steep basalt, its top at the highest ground in the cell (plus a little), its foot sunk
// under the lowest. A few columns along the crest stand proud (crags), a few lean.
//
// Exported: planColumns() (node-runnable, no three.js in it) and buildColumns(plan, M) (one instanced draw per height
// variant). The tops of the proud ones are where ravens and goats like to stand: plan.tops.
//
// (Nov 29, look round 1, T2) They read as pale hexagonal pucks on a ruled grid: one size, one turn, flat tops the
// lightest tone in the frame. Now each column takes its own turn (any angle) and width (0.84 to 1.44 m, broader in
// patches, so neighbours overlap into blocky clusters and a few cells stay empty), the top is cut on a slant with a
// broken corner and sits only a tone over a lit face, the joints are darker and a little taller (a one-pixel line at
// ppu 13) and the faces of one column differ a little in tone.

const SQ3 = Math.sqrt(3);
/** column heights of the geometry variants (metres): an instance picks the shortest that reaches its foot */
export const VARIANTS = [1.8, 3.4, 5.6, 9.0];

/** the centres of a hex lattice of radius `size` (flat-topped spacing SQ3 * size) covering the island */
function* lattice(size) {
  const B = L.BOUNDS;
  const dx = SQ3 * size, dz = 1.5 * size;
  let row = 0;
  for (let z = B.z0; z <= B.z1; z += dz, row++) {
    for (let x = B.x0 + (row % 2) * dx * 0.5; x <= B.x1; x += dx) yield [x, z, row];
  }
}

/**
 * Plan the columns. Returns { items: [{ x, z, top, foot, r, v (variant), ry, rx, rz, light, proud }], tops: [{ x, y, z }] }.
 * heightAt: the drawn ground's height (terrain's meshHeight); weightsAt(x, z): the ground's layer weights.
 */
export function planColumns({ heightAt = L.height, weightsAt = null, size = 0.6 } = {}) {
  const items = [];
  const tops = [];
  const F = L.GREAT_FORGE.face;
  const corner = [];
  for (let k = 0; k < 6; k++) corner.push([Math.cos((k / 6) * Math.PI * 2 + Math.PI / 6), Math.sin((k / 6) * Math.PI * 2 + Math.PI / 6)]);
  for (const [x, z] of lattice(size)) {
    if (L.edgeDist(x, z) < 1.2) continue;
    // (Lowlands) the Glass Spire is obsidian, not basalt columns
    if (L.inSpireBox(x, z)) continue;
    // ...and the Old Lava Tube's cut is plain rock (its roof is terrain-lowlands.js's)
    if (L.nearestOnPolyline(L.TUBE.pts, x, z).d < L.TUBE.hw + 4) continue;
    // the region's own column size breathes a little, and the lattice is nudged per cell so rows never look ruled
    const jx = (hash2(Math.round(x * 7), Math.round(z * 7), 1201) - 0.5) * size * 0.34;
    const jz = (hash2(Math.round(x * 7), Math.round(z * 7), 1203) - 0.5) * size * 0.34;
    const cx = x + jx, cz = z + jz;
    // over the Old Mine's tunnel the columns stand on its vault (the cliff over the mouth is columns too); round the
    // mouth's open front and its sides, none
    {
      const hd = hoodAt(cx, cz, heightAt);
      if (hd) {
        if (hd.s < 0.12 || hd.top - hd.crown < 0.7) continue;
        const brk = hash2(Math.round(cx * 3.3), Math.round(cz * 3.3), 1225) < 0.35 ? 0.2 + hash2(Math.round(cx * 5), 1, 1227) * 0.6 : 0;
        const top = Math.max(hd.crown + 0.5, hd.top - brk);
        const need = top - hd.crown;
        let v = VARIANTS.findIndex((h) => h >= need);
        if (v < 0) v = VARIANTS.length - 1;
        items.push({ x: cx, z: cz, top, foot: hd.crown, r: size * 0.93, v, ry: (hash2(Math.round(cx * 4), Math.round(cz * 4), 1217) - 0.5) * 0.18, rx: 0, rz: 0, light: (hash2(Math.round(cx * 6), Math.round(cz * 6), 1219) - 0.5) * 0.09, proud: 0 });
        continue;
      }
    }
    // steepness: the height range over the cell
    let hi = -Infinity, lo = Infinity;
    const hc = heightAt(cx, cz);
    hi = Math.max(hi, hc); lo = Math.min(lo, hc);
    for (const [ax, az] of corner) {
      const h = heightAt(cx + ax * size * 0.95, cz + az * size * 0.95);
      hi = Math.max(hi, h); lo = Math.min(lo, h);
    }
    const range = hi - lo;
    const sl = L.slopeAt(cx, cz);
    const cd = L.craterDist(cx, cz);
    // the crest's crags: proud columns along the crest line in patches (not in the breach)
    const crestK = (1 - smoothstep(1.2, 3.0, Math.abs(cd + 0.6))) * smoothstep(0.52, 0.66, fbm(cx * 0.09 + 3, cz * 0.09 - 1, 2, 1205)) * smoothstep(4, 8, hc);
    // cliffs only: a face over about 46 degrees (or a terrace's edge, where a metre of the cell drops away); moderate
    // rocky slopes keep their scree and boulders
    const inner = cd < 0.5 || L.terraceAt(cx, cz) !== null;
    const steep = inner ? (range > 1.0 && sl > 46) || (range > 1.6 && sl > 40) : range > 1.6 && sl > 56;
    if (!steep && crestK < 0.3) continue;
    // never on a terrace's flat ground (a pool's basin, a pad's edge), never round the pools
    if (sl < 30 && L.terraceAt(cx, cz) !== null) continue;
    if (L.poolAt(cx, cz).d < 2.1) continue;
    // where the face is basalt (the ground says rock), not loose ash on a steep bank
    if (steep && weightsAt) {
      const w = weightsAt(cx, cz);
      if (w.rock + w.scree * 0.6 < 0.3 && crestK < 0.3) continue;
    }
    // never on the ways, the lots, the lava, the pools, the mine's mouth, the great door's face, the vent's throat
    if (L.reserved(cx, cz, 0.15)) continue;
    if (L.lavaDist(cx, cz) < 0.5) continue;
    {
      const [lx, lz] = L.toLocal(F, cx, cz);
      if (Math.abs(lx) < F.w / 2 + 0.6 && lz > -3 && lz < 1.2) continue;
    }
    if (Math.hypot(cx - L.VENT.x, cz - L.VENT.z) < L.VENT.r + 0.5) continue;
    if (L.nearestOnPolyline([[L.MINE.mouth.x + L.MINE.dir[0] * 2.5, L.MINE.mouth.z + L.MINE.dir[1] * 2.5], [L.MINE.mouth.x, L.MINE.mouth.z]], cx, cz).d < L.MINE.hw + 1.2) continue;
    // the column: its top at the highest ground in the cell, so the columns' tops make the cliff's lip level with the
    // ground above (no palisade); about two in five are broken off lower, so a face steps like organ pipes. Proud ones
    // (the crest's crags) stand higher
    const n = vnoise(cx * 0.8 + 3, cz * 0.8, 1207);
    const hb = hash2(Math.round(cx * 3.3), Math.round(cz * 3.3), 1225);
    const brk = hb < 0.4 ? 0.2 + (hb / 0.4) * Math.min(1.1, range * 0.45) : 0;
    let top = hi - 0.03 + n * 0.08 - brk;
    if (top < lo + 0.3) top = lo + 0.3;
    let proud = 0;
    if (crestK >= 0.3) {
      proud = crestK * (0.5 + hash2(Math.round(cx * 3), Math.round(cz * 3), 1209) * 1.4);
      top = Math.max(top, hc + proud);
    }
    // never over the Quench Pools' sightline (the notch in the east crest)
    if (top > L.sightCap(cx, cz) - 0.25) continue;
    if (top > L.mineCap(cx, cz) - 0.25) continue;
    const foot = lo - 0.5;
    const need = top - foot;
    let v = VARIANTS.findIndex((h) => h >= need);
    if (v < 0) v = VARIANTS.length - 1;
    // width: 0.84 to 1.44 m across, broader in patches (neighbours overlap into blocky clusters); about one cell in
    // nine stays empty where the columns are broad, so the lattice never reads
    const patch = smoothstep(0.42, 0.68, fbm(cx * 0.21 + 4, cz * 0.21 - 2, 2, 1229));
    const hr = hash2(Math.round(cx * 5), Math.round(cz * 5), 1211);
    if (proud < 0.3 && patch > 0.4 && hr < 0.11) continue;
    const r = size * (0.7 + hr * 0.3 + patch * 0.2);
    // a slight lean (more on the proud crags), the hexagon turned any way per cell
    const lean = proud > 0.4 ? 0.09 : 0.07;
    const rx = (hash2(Math.round(cx * 9), Math.round(cz * 9), 1213) - 0.5) * lean;
    const rz = (hash2(Math.round(cx * 9), Math.round(cz * 9), 1215) - 0.5) * lean;
    const ry = hash2(Math.round(cx * 4), Math.round(cz * 4), 1217) * Math.PI * 2;
    // tone: neighbouring columns a step apart, in soft patches, darker deep in the faces' gullies
    const light = (hash2(Math.round(cx * 6), Math.round(cz * 6), 1219) - 0.5) * 0.09 + (fbm(cx * 0.15, cz * 0.15 + 5, 2, 1221) - 0.5) * 0.08;
    // (look round 1, life's LI1) the salamanders' first two bask rocks are columns: theirs stand a tone lighter, so the
    // dark lizards read on them
    let bask = 0;
    for (const [bx, bz] of (L.SITES.salamanderRocks || []).slice(0, 2)) bask = Math.max(bask, 1 - smoothstep(0.8, 1.8, Math.hypot(cx - bx, cz - bz)));
    items.push({ x: cx, z: cz, top, foot, r, v, ry, rx, rz, light: light + bask * 0.17, proud });
    if (proud > 0.6 || (steep && range > 2.2 && hash2(Math.round(cx * 2), Math.round(cz * 2), 1223) > 0.9)) tops.push({ x: +cx.toFixed(2), y: +top.toFixed(2), z: +cz.toFixed(2) });
  }
  return { items, tops };
}

/**
 * A column of height H (top at y 0): a hexagonal prism of radius 1, flat-shaded faces, a cross-joint every 0.8 to
 * 1.2 m (a slight inset band and a dark seam in the vertex light), a worn top (a lower inner hexagon, a bevel).
 */
function columnGeo(H, seed) {
  const pos = [], col = [];
  const ring = (r, y) => {
    const out = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return out;
  };
  const quad = (a, b, c, d, la, lb) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    col.push(la, 0, 0, la, 0, 0, lb, 0, 0, la, 0, 0, lb, 0, 0, lb, 0, 0);
  };
  // joints down the column
  const ys = [0];
  let y = -0.12;
  ys.push(y);
  let k = 0;
  while (y > -H) {
    y -= 1.0 + hash2(k++, seed, 1231) * 0.6;
    ys.push(Math.max(-H, y));
  }
  // the top is cut on a slant (about 9 degrees, down towards corner 0) with one corner broken off lower: `cut(p)` is
  // how far a point at the top drops
  const brk = Math.floor(hash2(seed, 3, 1233) * 6);
  const cut = (x, z) => 0.16 * (1 - x) * 0.5 + 0.12 * Math.max(0, x * Math.cos((brk / 6) * Math.PI * 2 + Math.PI / 6) + z * Math.sin((brk / 6) * Math.PI * 2 + Math.PI / 6) - 0.45);
  const cutRing = (r, y) => ring(r, y).map(([x, yy, z]) => [x, yy - cut(x, z), z]);
  // sides: between joints a full-radius drum (lit along its upper edge, darker to its foot; each face a little apart in
  // tone); at each joint an inset seam (one quad per face, sloping in: a dark one-pixel line at ppu 13)
  const fl = [0, 1, 2, 3, 4, 5].map((f) => (hash2(f, seed, 1235) - 0.5) * 0.07);
  for (let i = 1; i < ys.length - 1; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    const seam = 0.1;
    const last = y1 <= -H + 0.01;
    const A = i === 1 ? cutRing(1, y0) : ring(1, y0), B = ring(1, last ? y1 : y1 + seam), D = ring(0.9, y1);
    for (let f = 0; f < 6; f++) {
      const g = (f + 1) % 6;
      quad(A[f], A[g], B[g], B[f], 0.52 + fl[f], 0.45 + fl[f]);
      if (!last) quad(B[f], B[g], D[g], D[f], 0.2, 0.24);
    }
  }
  // the top: a bevel from the side's top to an inner hexagon a little lower (worn), then the inner face; a top sits
  // only about a tone over a lit face (its light is pulled down: the sun lands full on it)
  {
    const A = cutRing(1, ys[1]), B = cutRing(0.88, -0.02), C = cutRing(0.6, -0.05);
    for (let f = 0; f < 6; f++) {
      const g = (f + 1) % 6;
      quad(A[f], A[g], B[g], B[f], 0.38, 0.42);
      quad(B[f], B[g], C[g], C[f], 0.42, 0.37);
    }
    for (let f = 0; f < 6; f++) {
      const g = (f + 1) % 6;
      pos.push(0, -0.07 - cut(0, 0), 0, ...C[g], ...C[f]);
      col.push(0.35, 0, 0, 0.37, 0, 0, 0.37, 0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // flat-shaded faces: each facet's own normal (three's winding here faces outward for the sides; fix any that face in)
  g.computeVertexNormals();
  const p = g.attributes.position, nn = g.attributes.normal;
  for (let t = 0; t < p.count; t += 3) {
    const ax = p.getX(t), ay = p.getY(t), az = p.getZ(t);
    const ux = p.getX(t + 1) - ax, uy = p.getY(t + 1) - ay, uz = p.getZ(t + 1) - az;
    const vx = p.getX(t + 2) - ax, vy = p.getY(t + 2) - ay, vz = p.getZ(t + 2) - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    // outward: away from the axis, or up on the top
    const mx = (ax + p.getX(t + 1) + p.getX(t + 2)) / 3, mz = (az + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    const out = nx * mx + nz * mz + ny * 0.5;
    if (out < 0) {
      nx = -nx; ny = -ny; nz = -nz;
      // swap two vertices so the winding agrees with the normal
      for (const a of [p.array, g.attributes.color.array]) for (let q = 0; q < 3; q++) { const tmp = a[(t + 1) * 3 + q]; a[(t + 1) * 3 + q] = a[(t + 2) * 3 + q]; a[(t + 2) * 3 + q] = tmp; }
    }
    for (let q = 0; q < 3; q++) nn.setXYZ(t + q, nx, ny, nz);
  }
  return g;
}

/**
 * (perf, Nov 30) The shadow pass's stand-in for a column of height H: the same hexagon (radius 1, the same slanted
 * and broken top as columnGeo's edge ring) as a plain prism, no joints, no bevel: 16 triangles instead of 66 to 210.
 * The shadow test's depth bias is about 0.6 m, so the 0.1 m joint insets and the 0.1 m worn dome cannot show in any
 * shadow; the cap sits at the top's edge ring, under the worn dome, so a column never shades its own top.
 */
export function columnShadowGeo(H, seed) {
  const brk = Math.floor(hash2(seed, 3, 1233) * 6);
  const cut = (x, z) => 0.16 * (1 - x) * 0.5 + 0.12 * Math.max(0, x * Math.cos((brk / 6) * Math.PI * 2 + Math.PI / 6) + z * Math.sin((brk / 6) * Math.PI * 2 + Math.PI / 6) - 0.45);
  const top = [], bot = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a), z = Math.sin(a);
    top.push([x, -0.12 - cut(x, z), z]);
    bot.push([x, -H, z]);
  }
  const pos = [], col = [];
  // vertex light as columnGeo's (it also serves as the far-zoom stand-in below ppu 5: a face lit at its top, darker to
  // its foot, each face a little apart; the top a tone over a lit face)
  const fl = [0, 1, 2, 3, 4, 5].map((f) => (hash2(f, seed, 1235) - 0.5) * 0.07);
  for (let f = 0; f < 6; f++) {
    const g = (f + 1) % 6;
    // outward winding (counter-clockwise seen from outside)
    pos.push(...top[f], ...top[g], ...bot[g], ...top[f], ...bot[g], ...bot[f]);
    const a = 0.52 + fl[f], b = 0.45 + fl[f];
    col.push(a, 0, 0, a, 0, 0, b, 0, 0, a, 0, 0, b, 0, 0, b, 0, 0);
  }
  for (let f = 1; f < 5; f++) {
    pos.push(...top[0], ...top[f + 1], ...top[f]);
    col.push(0.4, 0, 0, 0.4, 0, 0, 0.4, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // fix any face wound inwards (as columnGeo does)
  const p = geo.attributes.position, nn = geo.attributes.normal;
  for (let t = 0; t < p.count; t += 3) {
    const ax = p.getX(t), ay = p.getY(t), az = p.getZ(t);
    const ux = p.getX(t + 1) - ax, uy = p.getY(t + 1) - ay, uz = p.getZ(t + 1) - az;
    const vx = p.getX(t + 2) - ax, vy = p.getY(t + 2) - ay, vz = p.getZ(t + 2) - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const mx = (ax + p.getX(t + 1) + p.getX(t + 2)) / 3, mz = (az + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    if (nx * mx + nz * mz + ny * 0.5 < 0) {
      nx = -nx; ny = -ny; nz = -nz;
      for (const a of [p.array, geo.attributes.color.array]) for (let q = 0; q < 3; q++) { const tmp = a[(t + 1) * 3 + q]; a[(t + 1) * 3 + q] = a[(t + 2) * 3 + q]; a[(t + 2) * 3 + q] = tmp; }
    }
    for (let q = 0; q < 3; q++) nn.setXYZ(t + q, nx, ny, nz);
  }
  return geo;
}

/**
 * One instanced draw per height variant per 44 m square of the island (so the camera culls what it cannot see).
 * (perf, Nov 30) The detailed columns draw in the world pass only; each cell has a shadow stand-in (columnShadowGeo)
 * sharing its instance matrices, drawn in the shadow pass only.
 * Returns { group, count, tris, draws }
 */
export function buildColumns(plan, M, { shadowProxy = true } = {}) {
  const group = new THREE.Group();
  group.name = 'terrain:columns';
  let tris = 0, draws = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const color = new THREE.Color();
  const CELL = 44;
  const chunks = new Map();
  for (const it of plan.items) {
    const key = `${it.v}:${Math.floor(it.x / CELL)}:${Math.floor(it.z / CELL)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(it);
  }
  const geos = VARIANTS.map((H, v) => columnGeo(H, 7 + v * 13));
  const shadowGeos = VARIANTS.map((H, v) => columnShadowGeo(H, 7 + v * 13));
  for (const [key, list] of chunks) {
    const v = +key.split(':')[0];
    const geo = geos[v];
    const mesh = new THREE.InstancedMesh(geo, M.column, list.length);
    mesh.name = `terrain:columns:${key}`;
    list.forEach((it, i) => {
      e.set(it.rx, it.ry, it.rz);
      q.setFromEuler(e);
      s.set(it.r, 1, it.r);
      p.set(it.x, it.top, it.z);
      m4.compose(p, q, s);
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, color.setRGB(0.5 + it.light, 0, 0));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (!shadowProxy) {
      mesh.layers.enable(LAYER_SHADOW);
      tris += (geo.attributes.position.count / 3) * list.length;
      draws++;
      continue;
    }
    const sh = new THREE.InstancedMesh(shadowGeos[v], M.column, list.length);
    sh.name = `terrain:columns:${key}:shadow`;
    sh.instanceMatrix = mesh.instanceMatrix;
    sh.instanceColor = mesh.instanceColor;
    sh.count = list.length;
    sh.computeBoundingSphere();
    sh.layers.set(LAYER_SHADOW);
    group.add(sh);
    tris += (geo.attributes.position.count / 3) * list.length;
    draws++;
  }
  return { group, count: plan.items.length, tris, draws };
}

export { lerp, clamp };
