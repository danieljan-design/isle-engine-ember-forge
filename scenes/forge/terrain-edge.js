import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { instances } from '../../engine/geo.js';
import { Rng, fbm, vnoise, ridged, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';
import { groundWeights, GROUND_SKY } from './terrain-surface.js';
import { cellInstances } from './terrain-lowlands.js';

// The island's rim and what hangs below it:
//   - an ash lip that rolls over the edge a little, with a ragged lower edge
//   - the wall: the rim's cross-section, the volcano's beds laid one on another (an ash band at the top, then dark
//     basalt flows, rust-red scoria and pale tuff), with ledges, pocks and the mouths of old lava tubes; the glowing
//     seams between some beds are terrain-cracks.js's (from the wall's samples returned here)
//   - the underside: an inverted, tiered rock mass with hanging spikes, tapering to a tip at y = -45
//
// (Nov 30, the Lowlands) The wall runs round any ring: the main land (the heart and its three lobes, L.rimPoint round
// L.CENTRE) and the Glass Spire's islet (L.isletPoint round L.SPIRE). Each part of the underside tapers to its own
// keel: the heart's at y -45, each lobe's a shallower one under the lobe (RING_MAIN.tipAt), so the floating land reads
// as several hanging masses, not one cone.

const TAU = Math.PI * 2;
export const TIP_Y = -45;
export const TIP = { x: -4, z: -6 };

/** split a ring grid (N columns x K rows, column-major) into sector meshes so the camera culls what it cannot see */
function sectorMeshes(N, K, attrs, material, { sectors = 12, name = 'ring', shadow = true } = {}) {
  const out = [];
  const per = Math.ceil(N / sectors);
  for (let s0 = 0; s0 < N; s0 += per) {
    const cols = Math.min(per, N - s0) + 1;
    const g = new THREE.BufferGeometry();
    for (const [key, [arr, size]] of Object.entries(attrs)) {
      const sub = new Float32Array(cols * K * size);
      for (let c = 0; c < cols; c++) {
        const src = ((s0 + c) % N) * K * size;
        sub.set(arr.subarray(src, src + K * size), c * K * size);
      }
      g.setAttribute(key, new THREE.BufferAttribute(sub, size));
    }
    const idx = [];
    for (let c = 0; c < cols - 1; c++) {
      for (let k = 0; k < K - 1; k++) {
        const a = c * K + k, b = (c + 1) * K + k, cc = c * K + k + 1, d = (c + 1) * K + k + 1;
        idx.push(a, b, cc, b, d, cc);
      }
    }
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.name = `${name}:${s0}`;
    if (shadow) m.layers.enable(LAYER_SHADOW);
    out.push(m);
  }
  return out;
}

// the keels under each part of the main land: [angle round CENTRE (degrees), x, z, y]
const KEELS = [
  [0, 74, 18, -36], [30, 74, 22, -36], [46, 46, 50, -33], [62, 18, 80, -34], [100, 14, 84, -34], [116, -34, 74, -30],
  [134, -74, 30, -32], [198, -78, 16, -32], [214, -40, -10, -40], [232, TIP.x, TIP.z, TIP_Y], [338, TIP.x, TIP.z, TIP_Y], [352, 40, 4, -40],
];
function keelAt(aDeg) {
  const a = ((aDeg % 360) + 360) % 360;
  for (let i = 0; i < KEELS.length; i++) {
    const r0 = KEELS[i], r1 = KEELS[(i + 1) % KEELS.length];
    const a1 = i === KEELS.length - 1 ? r1[0] + 360 : r1[0];
    const aa = a < r0[0] ? a + 360 : a;
    if (aa >= r0[0] && aa < a1) {
      const t = smoothstep(0, 1, (aa - r0[0]) / (a1 - r0[0]));
      return { x: lerp(r0[1], r1[1], t), z: lerp(r0[2], r1[2], t), y: lerp(r0[3], r1[3], t) };
    }
  }
  return { x: TIP.x, z: TIP.z, y: TIP_Y };
}
/** the main land's ring (the heart and the lobes) and the Glass Spire islet's */
export const RING_MAIN = { name: 'main', centre: L.CENTRE, point: (a) => L.rimPoint(a), tipAt: (a) => keelAt(a / (Math.PI / 180)) };
export const RING_ISLET = { name: 'islet', centre: L.SPIRE, point: (a) => L.isletPoint(a), tipAt: () => ({ x: L.SPIRE.x, z: L.SPIRE.z, y: -40 }) };

/** rim samples: { a, x, z, y, nx, nz (outward), rocky, fall } */
export function rimSamples(n, ring = RING_MAIN) {
  const cols = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const [x, z] = ring.point(a);
    cols.push({ a, x, z });
  }
  const w = {};
  for (let i = 0; i < n; i++) {
    const p = cols[(i - 1 + n) % n], q = cols[(i + 1) % n], c = cols[i];
    const tx = q.x - p.x, tz = q.z - p.z;
    const tl = Math.hypot(tx, tz);
    c.nx = tz / tl;
    c.nz = -tx / tl;
    if (c.nx * (c.x - ring.centre.x) + c.nz * (c.z - ring.centre.z) < 0) { c.nx = -c.nx; c.nz = -c.nz; }
    c.y = L.height(c.x, c.z);
    groundWeights(c.x - c.nx * 0.3, c.z - c.nz * 0.3, w);
    c.rocky = clamp(w.rock + w.scree * 0.5);
    c.fall = 0;
    for (const f of L.LAVA.falls) if (f.river !== 'gully' && Math.hypot(c.x - f.x, c.z - f.z) < f.w * 0.8) c.fall = 1;
  }
  return cols;
}

const TOP_ROWS = [0.06, 0.15, 0.27, 0.42, 0.6, 0.82, 1.05, 1.3, 1.58, 1.9, 2.25, 2.62, 3.0];
const LOW_ROWS = 40;

function wallBottom(c) {
  const n1 = fbm(Math.cos(c.a) * 2 + 9, Math.sin(c.a) * 2, 3, 1001);
  return Math.min(c.y - 8.5 - n1 * 2.6, -5 + (n1 - 0.5) * 2.8);
}

// (look round 3, R3-T3) the chain bridge's landing on the Ashwood's rim: the wall under it was one smooth bed with a
// straight top and evenly spaced joints. Near it the beds run thinner, the top edge breaks, the columns stand proud
const LANDING = (() => {
  const B = L.BRIDGES.find((b) => b.name === 'chain');
  return B ? { x: B.a.x, z: B.a.z } : null;
})();
/** 1 at the chain bridge's landing, fading out 9 to 18 m along the rim */
export function landingK(c) {
  if (!LANDING) return 0;
  return 1 - smoothstep(9, 18, Math.hypot(c.x - LANDING.x, c.z - LANDING.z));
}

/** the wall's beds: the bed at depth d. Each bed has a kind (0 ash, 1 basalt, 2 scoria, 3 tuff) by a hash of its index */
export function wallLayer(c, d, D) {
  const ca = Math.cos(c.a), sa = Math.sin(c.a);
  const lk = c.landK ?? (c.landK = landingK(c));
  // (R3-T3) a broken top edge at the landing: the ash band's foot jumps up and down every metre or so
  const ashD = 0.7 + vnoise(ca * 9 + 3, sa * 9, 1003) * 0.6 + (lk > 0 ? (hash2(Math.floor(c.a * 58 / 0.8), 3, 1004) - 0.35) * 1.1 * lk : 0);
  const tall = smoothstep(8, 30, D);
  // the beds dip a little round the island (old flows ran down the cone), so they read as laid strata
  const dip = (vnoise(ca * 2.2 + 1, sa * 2.2, 1005) - 0.5) * 2.4;
  // (Nov 30, T8) beds that thicken, thin and pinch out round the rim (a warp in angle and depth at a few metres' scale),
  // not even rings of one thickness
  const pinch = (vnoise(ca * 23 + 3, sa * 23 + d * 0.35, 1010) - 0.5) * 1.1 + (vnoise(ca * 61, sa * 61 + d * 0.9, 1012) - 0.5) * 0.35;
  const u = (d - ashD + dip) / ((0.9 + vnoise(ca * 4, sa * 4 + 7, 1007) * 1.1 + tall * 0.9) * (1 - 0.5 * lk)) + vnoise(ca * 6 + 1, sa * 6, 1009) * 0.8 + pinch * (1 + lk);
  const lay = Math.floor(u);
  const h = hash2(lay, 1, 1011);
  const kind = d < ashD ? 0 : h < 0.5 ? 1 : h < 0.75 ? 2 : 3;
  return { ashD, tall, lay, fr: u - lay, kind };
}

// the mouths of old lava tubes in the wall: about one in three 9 m bins, a round dark hole 0.8 to 1.4 m across, from
// 2 to 6 m under the rim. Returns 0..1 across the hole (1 at its middle)
export function wallTube(a, d) {
  const BIN = 9 / (Math.PI * 2 * 58);
  const u = a / (Math.PI * 2) / BIN;
  const b = Math.floor(u);
  if (hash2(b, 5, 1013) > 0.36) return 0;
  const centre = 0.25 + hash2(b, 7, 1015) * 0.5, r = 0.4 + hash2(b, 9, 1017) * 0.3;
  const depth = 2.2 + hash2(b, 11, 1019) * 3.8;
  const du = (u - b - centre) * BIN * Math.PI * 2 * 58; // metres along the rim
  const f = Math.hypot(du, d - depth) / r;
  return f >= 1 ? 0 : 1 - f * f;
}

/**
 * The old lava tubes' mouths in the wall: [{ x, y, z, nx, nz, r, glow }] (their centres, a little inside the hole; glow
 * 1 for the one in three that still holds a little heat). wall: buildWall's return.
 */
export function tubeMouths(wall) {
  const out = [];
  const R = 58;
  const BIN = 9 / (Math.PI * 2 * R);
  const nb = Math.floor(1 / BIN);
  const N = wall.cols.length;
  for (let b = 0; b < nb; b++) {
    if (hash2(b, 5, 1013) > 0.36) continue;
    const centre = 0.25 + hash2(b, 7, 1015) * 0.5, r = 0.4 + hash2(b, 9, 1017) * 0.3;
    const depth = 2.2 + hash2(b, 11, 1019) * 3.8;
    const a = (b + centre) * BIN * Math.PI * 2;
    const c = wall.cols[((Math.round((a / TAU) * N) % N) + N) % N];
    if (c.y - c.yb < depth + 1.5) continue;
    const o = wall.offsetAt(a, depth) - 0.15;
    out.push({ x: c.x + c.nx * o, y: c.y - depth, z: c.z + c.nz * o, nx: c.nx, nz: c.nz, r, glow: hash2(b, 13, 1021) < 0.4 ? 1 : 0 });
  }
  return out;
}

/** outward offset of the wall at column c and depth d (negative: recessed under the rim) */
function wallOffset(c, d, D) {
  const a = c.a;
  const ca = Math.cos(a), sa = Math.sin(a);
  if (d < 0.05) return -0.02;
  const { ashD, tall, lay, kind } = wallLayer(c, d, D);
  // the ash band under the lip: tucked in, soft
  const ash = -0.14 + (vnoise(ca * 60, sa * 60 + d * 2.2, 1021) - 0.5) * 0.1;
  if (d < ashD) return ash;
  // the beds: each its own step (basalt stands out, scoria and tuff erode back), ribs (columns) and pocks
  const step = ((hash2(lay, 3, 1023) - 0.5) * 0.6 + (kind === 1 ? 0.18 : -0.12) + (hash2(lay, Math.floor(a * 11), 1025) - 0.5) * 0.24) * (1 + tall * 1.4);
  // basalt beds break into columns: a ridged rib every metre or so round the rim
  const ribK = kind === 1 ? 1 : 0.35;
  const rib = (ridged(ca * 26 + 5, sa * 26 + 2, 2, 1027) - 0.45) * 0.45 * ribK + (ridged(ca * 7 + 5, sa * 7 + 2, 3, 1029) - 0.45) * (0.8 + tall * 1.4);
  const pock = (vnoise(ca * 40 + d * 0.7, sa * 40, 1031) - 0.5) * 0.3;
  // (T8) a column standing proud every few metres in the basalt beds, a dark vertical joint beside it
  // (look round 3, R3-T3: the joints spaced unevenly, wandering a little with depth, and some beds without one, so they
  // never read as a row of slots; at the landing the columns stand prouder and closer)
  const lk = c.landK ?? 0;
  const jt = (a * 58 + (vnoise(ca * 31 + lay * 0.7, sa * 31 + d * 0.15, 1037) - 0.5) * 2.4) / (3.2 - 1.1 * lk), jf = jt - Math.floor(jt), jh = hash2(Math.floor(jt), lay, 1035);
  const jOn = hash2(Math.floor(jt), lay, 1039) > 0.3;
  const joint = kind === 1 ? (jh > 0.55 - 0.25 * lk ? smoothstep(0.1, 0.25, jf) * (1 - smoothstep(0.6, 0.8, jf)) * (0.35 + 0.25 * lk) : 0) - (jOn && jf > 0.9 ? 0.12 : 0) : 0;
  const k = smoothstep(ashD, ashD + 0.4, d);
  const tuck = -smoothstep(D - 2.5, D, d) * 0.7;
  const tube = wallTube(a, d) * 0.9;
  return lerp(ash, step + rib + pock + joint, k) + tuck - tube;
}

/** wall band weights at column c, depth d: [ash, basalt, scoria, tuff] */
function wallBands(c, d, out) {
  const D = c.y - c.yb;
  const { ashD, lay, kind, fr } = wallLayer(c, d, D);
  out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
  if (d < ashD) out[0] = 1;
  else out[kind] = 1;
  // a thin ash parting at the top of some beds
  if (d >= ashD && fr < 0.08 && hash2(lay, 13, 1033) > 0.6) { out[kind] = 0; out[0] = 1; }
  return out;
}

/** The wall, the lip and the underside. Returns { group, cols, bottom, offsetAt(angle, depth), under, ledges, seams } */
export function buildWall(M, { columns = 900, meshHeight, ring = RING_MAIN } = {}) {
  const cols = rimSamples(columns, ring);
  for (const c of cols) c.tip = ring.tipAt(c.a);
  const N = cols.length;
  const K = TOP_ROWS.length + LOW_ROWS;
  const pos = new Float32Array(N * K * 3);
  const spl = new Float32Array(N * K * 4);
  const shade = new Float32Array(N * K * 3);
  const depthAt = (c, k) => {
    if (k < TOP_ROWS.length) return TOP_ROWS[k];
    const D = c.y - c.yb;
    const t = (k - TOP_ROWS.length + 1) / LOW_ROWS;
    return lerp(TOP_ROWS[TOP_ROWS.length - 1], D, t);
  };
  const bands = [0, 0, 0, 0];
  const ledges = []; // proud beds (offset jumps out): ash and lichen sit on them
  const seams = []; // the bed boundaries (for the glowing seams): { i, d, x, y, z, a }
  for (let i = 0; i < N; i++) {
    const c = cols[i];
    c.yb = wallBottom(c);
    const D = c.y - c.yb;
    let prev = null, prevLay = null;
    for (let k = 0; k < K; k++) {
      const d = depthAt(c, k);
      const o = wallOffset(c, d, D);
      const v = (i * K + k) * 3;
      pos[v] = c.x + c.nx * o;
      pos[v + 1] = c.y - d;
      pos[v + 2] = c.z + c.nz * o;
      wallBands(c, d, bands);
      spl.set(bands, (i * K + k) * 4);
      let lt = clamp((o + 0.1) * 0.15, -0.1, 0.08);
      if (d < 0.3) lt -= 0.08 * (1 - d / 0.3); // in the lip's shade
      if (d > 1.0) lt -= 0.03;
      const ly = wallLayer(c, d, D);
      if (d > ly.ashD + 0.25) lt += 0.07 - ly.fr * 0.16; // each bed lit along its top, darker to its foot
      lt -= wallTube(c.a, d) * 0.5; // the tubes' mouths are dark
      shade[(i * K + k) * 3] = 0.5 + lt;
      if (prev !== null && i % 3 === 0 && d > 1.0 && d < Math.min(D - 1, 14) && prev - o > 0.26) ledges.push({ i, x: c.x + c.nx * prev, y: c.y - depthAt(c, k - 1), z: c.z + c.nz * prev, nx: c.nx, nz: c.nz, a: c.a, w: prev - o });
      if (prevLay !== null && ly.lay !== prevLay && d > ly.ashD && d < D - 1.5) seams.push({ i, d, x: c.x + c.nx * (o + 0.04), y: c.y - d, z: c.z + c.nz * (o + 0.04), a: c.a, lay: ly.lay });
      prev = o;
      prevLay = d > ly.ashD ? ly.lay : null;
    }
  }
  const nrm = new Float32Array(N * K * 3);
  {
    const P = (i, k) => {
      const b = (((i + N) % N) * K + k) * 3;
      return [pos[b], pos[b + 1], pos[b + 2]];
    };
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < K; k++) {
        const a = P(i + 1, k), b = P(i - 1, k);
        const c = P(i, Math.max(0, k - 1)), d = P(i, Math.min(K - 1, k + 1));
        const tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2];
        const ux = c[0] - d[0], uy = c[1] - d[1], uz = c[2] - d[2];
        let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        const col = cols[i];
        if (nx * col.nx + nz * col.nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const v = (i * K + k) * 3;
        nrm[v] = nx; nrm[v + 1] = ny; nrm[v + 2] = nz;
      }
    }
  }
  const group = new THREE.Group();
  group.name = `terrain:edge:${ring.name}`;
  // (perf, Nov 30) the wall casts no shadow: it falls on the cloud sea only, and the shadow pass drew all of it
  for (const m of sectorMeshes(N, K, { position: [pos, 3], normal: [nrm, 3], aSplat: [spl, 4], color: [shade, 3] }, M.wall, { name: `terrain:wall:${ring.name}`, sectors: Math.max(4, Math.round(N / 75)), shadow: false })) group.add(m);

  // ---- the ash lip: rolls over the edge a little ------------------------------------------------------
  {
    const lp = [];
    const quad = (a, b, c, d) => lp.push(...a, ...b, ...c, ...a, ...c, ...d);
    const pts = [];
    for (let i = 0; i < N; i++) {
      const c = cols[i];
      const rough = vnoise(Math.cos(c.a) * 90, Math.sin(c.a) * 90, 1041);
      const jag = hash2(i, 7, 1043);
      const over = (0.12 + rough * 0.12) * (c.rocky > 0.6 ? 0.4 : 1) * (c.fall ? 0.3 : 1);
      const drop = (0.22 + rough * 0.16 + (jag > 0.8 ? 0.1 : 0)) * (c.rocky > 0.6 ? 0.55 : 1);
      c.over = over;
      c.drop = drop;
      const ix = c.x - c.nx * 0.45, iz = c.z - c.nz * 0.45;
      const iy = meshHeight(ix, iz) + 0.012;
      pts.push({
        p0: [ix, iy, iz],
        p1: [c.x + c.nx * over * 0.7, c.y + 0.03, c.z + c.nz * over * 0.7],
        p2: [c.x + c.nx * over, c.y - 0.02 - drop * 0.25, c.z + c.nz * over],
        p3: [c.x + c.nx * (over * 0.85), c.y - drop, c.z + c.nz * (over * 0.85)],
        p4: [c.x - c.nx * 0.12, c.y - drop + 0.03, c.z - c.nz * 0.12],
      });
    }
    for (let i = 0; i < N; i++) {
      const A = pts[i], B = pts[(i + 1) % N];
      quad(A.p0, B.p0, B.p1, A.p1);
      quad(A.p1, B.p1, B.p2, A.p2);
      quad(A.p2, B.p2, B.p3, A.p3);
      quad(A.p3, B.p3, B.p4, A.p4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    g.computeVertexNormals();
    {
      const nn = g.attributes.normal, p = g.attributes.position;
      let flip = 0;
      for (let v = 0; v < p.count; v += 6) {
        const c = cols[Math.floor(v / 24) % N];
        flip += nn.getX(v) * c.nx + nn.getZ(v) * c.nz + nn.getY(v) > 0 ? 1 : -1;
      }
      if (flip < 0) {
        for (let v = 0; v < nn.count; v++) nn.setXYZ(v, -nn.getX(v), -nn.getY(v), -nn.getZ(v));
        const arr = p.array;
        for (let t = 0; t < arr.length; t += 9) for (let q = 0; q < 3; q++) { const tmp = arr[t + 3 + q]; arr[t + 3 + q] = arr[t + 6 + q]; arr[t + 6 + q] = tmp; }
      }
    }
    const p = g.attributes.position;
    const s1 = new Float32Array(p.count * 4), s2 = new Float32Array(p.count * 4), col = new Float32Array(p.count * 3);
    const w = {};
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v);
      const [rx, rz] = ring.point(Math.atan2(z - ring.centre.z, x - ring.centre.x));
      const ix = rx + (ring.centre.x - rx) * 0.012, iz = rz + (ring.centre.z - rz) * 0.012;
      groundWeights(ix, iz, w);
      // the lip is ash (a rocky rim keeps its rock); paving and paths end before it
      s1.set([w.ash + w.stone + w.sulfur, w.cinder, w.crust, 0], v * 4);
      s2.set([w.rock * 0.7, w.scree + w.rock * 0.3, w.hot, 0], v * 4);
      const ny = g.attributes.normal.getY(v);
      col[v * 3] = 0.5 + (ny < 0.5 ? -0.16 : ny < 0.85 ? -0.05 : 0) + GROUND_SKY.comp * (1 - ny);
    }
    g.setAttribute('aSplat', new THREE.BufferAttribute(s1, 4));
    g.setAttribute('aSplat2', new THREE.BufferAttribute(s2, 4));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // (perf) the lip in sectors of about 75 columns (24 vertices a column), so the camera culls what it cannot see
    const per = 75 * 24;
    for (let v0 = 0; v0 < p.count; v0 += per) {
      const n = Math.min(per, p.count - v0);
      const sub = new THREE.BufferGeometry();
      for (const [key, attr] of Object.entries(g.attributes)) sub.setAttribute(key, new THREE.BufferAttribute(attr.array.slice(v0 * attr.itemSize, (v0 + n) * attr.itemSize), attr.itemSize));
      sub.computeBoundingSphere();
      const lip = new THREE.Mesh(sub, M.ground);
      lip.name = `terrain:lip:${ring.name}:${v0 / per}`;
      lip.layers.enable(LAYER_SHADOW);
      group.add(lip);
    }
  }

  // ---- underside -----------------------------------------------------------------------------------
  const bottom = [];
  for (let i = 0; i < N; i++) {
    const v = (i * K + K - 1) * 3;
    bottom.push([pos[v], pos[v + 1], pos[v + 2]]);
  }
  const under = buildUnderside(bottom, cols, M);
  group.add(under.mesh);

  const offsetAt = (a, d) => {
    const i = ((Math.round((a / TAU) * N) % N) + N) % N;
    const c = cols[i];
    return wallOffset(c, d, c.y - c.yb);
  };
  return { group, cols, bottom, offsetAt, under, ledges, seams, tris: N * (K - 1) * 2 + N * 8 };
}

// tiers of the underside: [fraction of the way down, radius scale]. Steep bands near the rim with inward shelves
// between, then a tapering root to the tip (the volcano's old feeder pipe, a craggy keel)
const TIERS = [
  [0.0, 1.0], [0.05, 0.985], [0.11, 0.962], [0.13, 0.92], [0.21, 0.9], [0.28, 0.862], [0.3, 0.81], [0.4, 0.78], [0.47, 0.72],
  [0.49, 0.655], [0.58, 0.59], [0.66, 0.5], [0.69, 0.41], [0.78, 0.31], [0.85, 0.21], [0.91, 0.12], [0.96, 0.05], [1.0, 0.0],
];

// (look round 3, R3-T4) under the lobes (their keels shallow, so the tiers above lay nearly flat: a table) the tiers
// hang: steep risers between narrow shelves, so each tier shows a face to the light and the underside reads as lumpy
// hanging tiers. Same count as TIERS (one grid)
const TIERS_LOBE = [
  [0.0, 1.0], [0.07, 0.99], [0.15, 0.975], [0.17, 0.9], [0.27, 0.885], [0.3, 0.8], [0.4, 0.785], [0.43, 0.69], [0.52, 0.67],
  [0.55, 0.57], [0.63, 0.54], [0.68, 0.44], [0.75, 0.38], [0.8, 0.28], [0.86, 0.2], [0.92, 0.11], [0.97, 0.04], [1.0, 0.0],
];

function buildUnderside(bottom, cols, M) {
  const N = bottom.length;
  const R = TIERS.length;
  const pos = new Float32Array(N * R * 3);
  const shade = new Float32Array(N * R * 3);
  const spl = new Float32Array(N * R * 4);
  const bands = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const c = cols[i];
    const ca = Math.cos(c.a), sa = Math.sin(c.a);
    const [bx, by, bz] = bottom[i];
    const lobe = ridged(ca * 2.2 + 4, sa * 2.2 + 1, 3, 1051);
    const isLobe = !!(c.tip && c.tip.y > -38.5);
    const D = c.y - by;
    for (let j = 0; j < R; j++) {
      let [t, s] = (isLobe ? TIERS_LOBE : TIERS)[j];
      if (j > 0 && j < R - 1) {
        t = clamp(t + (vnoise(ca * 5 + j * 1.7, sa * 5, 1053) - 0.5) * 0.05 + (lobe - 0.5) * 0.06 * t, 0.01, 0.99);
        s *= 1 + (vnoise(ca * 13 + j, sa * 13 - j, 1055) - 0.5) * 0.13 + (ridged(ca * 16 + j * 0.3, sa * 16, 2, 1057) - 0.5) * 0.09
          // (T8) lumpy tiers: bulges every 8 to 15 m round the rim that swell and shrink down the underside
          + (vnoise(ca * 34 + j * 0.45, sa * 34 - j * 0.3, 1059) - 0.5) * (c.tip && c.tip.y > -38.5 ? 0.26 : 0.16) * Math.sin((j / R) * Math.PI);
      }
      const T = c.tip || { x: TIP.x, z: TIP.z, y: TIP_Y };
      const y = lerp(by, T.y, t) - (lobe - 0.5) * 3 * Math.sin(t * Math.PI);
      const v = (i * R + j) * 3;
      pos[v] = T.x + (bx - T.x) * s;
      pos[v + 1] = j === 0 ? by : y;
      pos[v + 2] = T.z + (bz - T.z) * s;
      shade[v] = 0.5 + (j % 2 ? -0.03 : 0.02);
      // (R3-T4) the wall's beds carry on down the underside's upper tiers (scoria, tuff and basalt in their bands),
      // fading to the basalt of the root; the heart's underside keeps its basalt
      const sv = (i * R + j) * 4;
      if (isLobe && j > 0 && t < 0.62) {
        wallBands(c, D + (by - pos[v + 1]) * 0.9, bands);
        if (bands[0] > 0.5) { bands[0] = 0; bands[1] = 1; }
        const keep = 1 - smoothstep(0.35, 0.62, t + (vnoise(ca * 19 + j, sa * 19, 1061) - 0.5) * 0.2);
        spl[sv] = 0; spl[sv + 1] = bands[1] * keep + (1 - keep); spl[sv + 2] = bands[2] * keep; spl[sv + 3] = bands[3] * keep;
        // each hanging tier's face lit along its top edge, darker into the shelf under it
        shade[v] += (j % 2 ? 0.05 : -0.04);
      } else {
        spl[sv + 1] = 1;
      }
    }
  }
  const nrm = new Float32Array(N * R * 3);
  for (let i = 0; i < N * R; i++) nrm[i * 3 + 1] = -1;
  const mesh = new THREE.Group();
  mesh.name = 'terrain:under';
  for (const m of sectorMeshes(N, R, { position: [pos, 3], normal: [nrm, 3], color: [shade, 3], aSplat: [spl, 4] }, M.underBeds || M.under, { name: 'terrain:under', shadow: false, sectors: Math.max(4, Math.round(N / 75)) })) mesh.add(m);
  return { mesh, tiersAt: (i, j) => [pos[(i * R + j) * 3], pos[(i * R + j) * 3 + 1], pos[(i * R + j) * 3 + 2]], tipAt: (i) => cols[i].tip || { x: TIP.x, z: TIP.z, y: TIP_Y }, R, N };
}

// ---- hanging spikes under the island --------------------------------------------------------------

function spikeGeo(seed, sides = 7, rings = 7, jit = 0.35) {
  const rng = new Rng(seed);
  const pts = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const r = j === rings ? 0 : Math.pow(1 - t, 0.85) * (1 + rng.float(-0.12, 0.12));
    const ox = rng.float(-0.08, 0.08) * t, oz = rng.float(-0.08, 0.08) * t;
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + seed;
      const k = r * (1 + (hash2(i, j, seed) - 0.5) * jit);
      ring.push([Math.cos(a) * k + ox, -t, Math.sin(a) * k + oz]);
    }
    pts.push(ring);
  }
  const p = [];
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      const a = pts[j][i], b = pts[j][(i + 1) % sides], c = pts[j + 1][i], d = pts[j + 1][(i + 1) % sides];
      p.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  for (let i = 0; i < sides; i++) {
    const a = pts[0][i], b = pts[0][(i + 1) % sides];
    p.push(0, 0, 0, ...b, ...a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export function buildSpikes(under, M, rng, count = 56, knobs = 0) {
  const geos = [0, 1, 2, 3].map((k) => spikeGeo(3 + k * 11));
  const items = [[], [], [], []];
  const { N, R } = under;
  // (T8) deeper shelves only (no comb along the rim's foot), lumpy (wide for their length), leaning, a few long spurs
  const shelves = [5, 6, 7, 9, 10, 11, 12, 13, 14];
  for (let n = 0; n < count; n++) {
    const j = shelves[rng.int(0, shelves.length - 1)];
    const i = rng.int(0, N - 1);
    const [x, y, z] = under.tiersAt(i, j);
    const T = under.tipAt ? under.tipAt(i) : { x: TIP.x, z: TIP.z, y: TIP_Y };
    const depth = T.y - y;
    // a few long hanging spurs among shorter lumps
    // (look round 2, R2-T10) under the lobes (their keels shallower than the heart's) the spikes are lumps: shorter,
    // fatter, a long spur rarely, so the lobes' undersides read as lumpy tiers, not a comb
    const lobe = T.y > -38.5;
    const long = rng.next() < (lobe ? 0.08 : 0.18) ? rng.float(1.6, 2.4) : 1;
    const len = clamp(rng.float(2, 7) * (1 - j / R) * long * long + 1.5, 1.5, Math.max(2.5, -depth * 0.9 + 4) * long) * (lobe && long === 1 ? 0.55 : 1);
    const rad = rng.float(1.4, 3.6) * (1 - (j / R) * 0.5) * (long > 1 ? 0.8 : 1) * (lobe ? 1.45 : 1);
    const cx = T.x + (x - T.x) * 0.96, cz = T.z + (z - T.z) * 0.96;
    items[n % 4].push({ x: cx, y: y + 0.6, z: cz, ry: rng.float(0, TAU), rx: rng.float(-0.22, 0.22), rz: rng.float(-0.22, 0.22), s: [rad, len, rad * rng.float(0.7, 1.3)] });
  }
  const g = new THREE.Group();
  g.name = 'terrain:spikes';
  items.forEach((list, k) => list.length && g.add(cellInstances(geos[k], M.under, list, { name: `terrain:spike${k}`, castShadow: false }, 50)));
  // (look round 3, R3-T4) under the lobes many short knobbly spurs hang from every shelf (a lumpy fringe), so the long
  // ones are one or two among many, not a table on cone legs
  if (knobs > 0) {
    const kg = [0, 1, 2].map((k) => spikeGeo(71 + k * 13, 6, 4, 0.8));
    const kl = [[], [], []];
    for (let n = 0, tries = 0; n < knobs && tries < knobs * 6; tries++) {
      const i = rng.int(0, N - 1);
      const T = under.tipAt ? under.tipAt(i) : { x: TIP.x, z: TIP.z, y: TIP_Y };
      if (!(T.y > -38.5)) continue;
      const j = rng.int(1, 9);
      const [x, y, z] = under.tiersAt(i, j);
      const len = rng.float(1.4, 4.2) * (1 - j / R * 0.3);
      const rad = rng.float(0.8, 2.2);
      // (on the tier's outer face, so the knob hangs out of it rather than inside the rock)
      const cx = T.x + (x - T.x) * 0.995, cz = T.z + (z - T.z) * 0.995;
      kl[n % 3].push({ x: cx, y: y + 0.3, z: cz, ry: rng.float(0, TAU), rx: rng.float(-0.3, 0.3), rz: rng.float(-0.3, 0.3), s: [rad, len, rad * rng.float(0.7, 1.3)] });
      n++;
    }
    kl.forEach((list, k) => list.length && g.add(cellInstances(kg[k], M.knob || M.under, list, { name: `terrain:knob${k}`, castShadow: false }, 50)));
  }
  return g;
}
