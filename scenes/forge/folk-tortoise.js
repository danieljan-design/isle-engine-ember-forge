import * as THREE from 'three';
import { SkinRig, Pose, ellipsoid, capsule, snapToPixels, keys, tubeThrough } from '../crypt/hero-kit.js';
import { Rng } from '../../engine/noise.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAMP, TAU, clamp, lerp, smooth, sstep, angDiff, turnTo, headingTo, varyMat, glowVaryMat, movingPool, inView, Track, hash1, setRamps, Dots, lin } from './folk-kit.js';

// The Hearth Tortoise (DESIGN.md section 4): huge (about 7 m long, his shell's vent about 3.4 m up), ancient and
// gentle. His shell is a little volcano: three rings of basalt plates (the rim's small marginal plates, the big costal
// plates, the upper plates) over a glowing layer that shows through every seam, a rocky cone on top split by five
// glowing cracks, a crater with a glowing throat that puffs smoke when he breathes out, and a crown of ash-ferns
// round the crater's rim. A wrinkled, kind face with heavy eyelids, a beak, stubby elephant legs with rock-plate
// scales.
//
// He is a CPU-skinned rig (the Crypt's hero kit, read only). Five materials: skin, shell, face (beak, nails, eyes),
// the seam glow (his own: it breathes) and the ferns. His day: asleep half sunk in the Lava Lake (slow breaths, the
// vent puffing on each breath out, a lava bubble swelling and popping by his nose); stir() lifts his head, half
// opens an eye and mumbles; wake() and the finale bring him up out of the lava, along his route (the causeway, the
// town) to lie down by the Great Forge, eyes half shut and happy. There E pets him: his vent puffs a smoke ring.

const SINK = 1.12; // metres his origin sits under the lava's surface asleep (the plates' rim just under it)
const WADE = 0.55; // metres his origin sits under the lava's surface standing in it (the lava over his feet)
const WALK = 1.0; // m/s
const STRIDE = 2.6; // metres a whole gait cycle
const BREATH = 6.2; // seconds a breath asleep (4.6 awake)
const AX = 2.05, AZ = 2.5; // the shell's half width and half length at the rim
const RAVG = (AX + AZ) / 2;

// ---- the shell ---------------------------------------------------------------------------------

// the profile from the underside's lip up over the rim, the dome, the cone and into the crater: [rho (share of the
// rim's half axes), y metres]
const PROFILE = [
  [0.8, 0.9], [0.97, 0.93], [1.04, 1.04], [1.035, 1.22], [0.985, 1.52], [0.9, 1.86], [0.77, 2.2], [0.6, 2.5],
  [0.45, 2.72], [0.335, 2.97], [0.265, 3.2], [0.225, 3.42], [0.17, 3.36], [0.11, 3.22], [0.0, 3.16],
];
const RIM_I = 2, CRATER_I = 11;

function profileCurve() {
  const pts = PROFILE.map(([r, y]) => new THREE.Vector2(r * RAVG, y));
  const c = new THREE.SplineCurve(pts);
  const N = 400;
  const samples = c.getSpacedPoints(N);
  // arc length of the rim and the crater rim
  let sRim = 0, sCrater = 0, best1 = 1e9, best2 = 1e9;
  const cum = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + samples[i].distanceTo(samples[i - 1]));
  for (let i = 0; i <= N; i++) {
    const d1 = samples[i].distanceTo(pts[RIM_I]), d2 = samples[i].distanceTo(pts[CRATER_I]);
    if (d1 < best1) (best1 = d1), (sRim = cum[i]);
    if (d2 < best2) (best2 = d2), (sCrater = cum[i]);
  }
  return { samples, cum, len: cum[N], sRim, sCrater, N };
}

/** point on the shell (before plates) at angle phi (0 = front, +z) and arc length s: out (metres), with q */
function shellPoint(P, phi, s, out) {
  const t = clamp(s / P.len, 0, 1) * P.N;
  const i = Math.min(P.N - 1, Math.floor(t)), f = t - i;
  const a = P.samples[i], b = P.samples[i + 1];
  let r = lerp(a.x, b.x, f) / RAVG, y = lerp(a.y, b.y, f);
  const q = (s - P.sRim) / (P.sCrater - P.sRim);
  const front = Math.max(0, Math.cos(phi)), back = Math.max(0, -Math.cos(phi));
  // the neck's notch: the front rim lifts over the neck; the back rim flares out and down a little
  const low = 1 - sstep(0.05, 0.3, q);
  y += 0.26 * front ** 6 * low;
  r *= 1 + 0.05 * back * back * low;
  // the cone sits a little behind the middle
  const zoff = -0.22 * sstep(0.3, 1, q);
  out.set(Math.sin(phi) * r * AX, y, Math.cos(phi) * r * AZ + zoff);
  return q;
}

// the plates: a Voronoi of seeds laid out like a tortoise's scutes (a ring of small marginal plates round the rim, a
// staggered ring of big costal plates, a ring of upper plates under the cone), so every plate is its own polygon;
// the cone above them is one rock split by five cracks
const CONE_Q = 0.8;
const CRACKS = 5;
function plateSeeds(Pc, rng) {
  const seeds = [];
  const add = (phi, q) => {
    const s = Pc.sRim + q * (Pc.sCrater - Pc.sRim);
    const p = new THREE.Vector3();
    shellPoint(Pc, phi, s, p);
    seeds.push({ p, phi, q, id: seeds.length });
  };
  for (const [q, n, off, jq, jp] of [[0.07, 15, 0.5, 0.02, 0.08], [0.32, 8, 0.0, 0.03, 0.1], [0.6, 5, 0.5, 0.03, 0.12]]) {
    for (let i = 0; i < n; i++) add(((i + off + rng.float(-jp, jp)) / n) * TAU, q + rng.float(-jq, jq));
  }
  // a row of three down the front and the back between the rings (the vertebral plates' ends)
  add(0.0, 0.45);
  add(Math.PI, 0.44);
  return seeds;
}
const coneQ = (phi) => CONE_Q + 0.025 * Math.sin(phi * 4 + 0.7) + 0.012 * Math.sin(phi * 9);
/** which plate a point is on and how far (metres) it is from the nearest seam */
function plateAt(phi, q, p, Pc, seeds) {
  const mq = Pc.sCrater - Pc.sRim;
  const cq = coneQ(phi);
  if (q >= cq) {
    // the cone: one rock with five cracks down from the crater
    const rho = Math.max(0.15, 0.45 - 0.25 * clamp((q - cq) / 0.2, 0, 1));
    let dc = 1e9;
    for (let k = 0; k < CRACKS; k++) {
      const a = (k / CRACKS) * TAU + 0.35 + 0.16 * Math.sin(q * 9 + k * 2.1);
      dc = Math.min(dc, Math.abs(angDiff(phi, a)) * rho * RAVG);
    }
    // the cracks stop short of the crater's lip and of the cone's foot; the foot is a seam all round
    const foot = (q - cq) * mq;
    return { plate: -1, other: -2, edge: Math.min(q > 0.97 ? 9 : dc + Math.max(0, 0.1 - foot) * 0, foot), crack: dc };
  }
  let d1 = 1e9, d2 = 1e9, i1 = -1, i2 = -1;
  for (const sd of seeds) {
    const d = (p.x - sd.p.x) ** 2 + (p.y - sd.p.y) ** 2 + (p.z - sd.p.z) ** 2;
    if (d < d1) (d2 = d1), (i2 = i1), (d1 = d), (i1 = sd.id);
    else if (d < d2) (d2 = d), (i2 = sd.id);
  }
  const a = seeds[i1].p, b = seeds[i2].p;
  const ab = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2) || 1;
  const edge = Math.min((d2 - d1) / (2 * ab), (cq - q) * mq);
  return { plate: i1, other: (cq - q) * mq < (d2 - d1) / (2 * ab) ? -2 : i2, edge, crack: 9 };
}

const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
/**
 * the shell's two layers: the plates (pillowed, grooved down to below the glow at every seam and crack, the crater's
 * throat sunk under it) and the glow layer under them. Returns { plates, glow, tone } where tone(x, y, z) -> { light,
 * blend } for a plates vertex.
 */
function buildShell(seed) {
  const Pc = profileCurve();
  const NA = 112, NS = 46;
  const s0 = Pc.sRim - 0.32; // from just under the rim's lip
  const grid = (na, ns, fn) => {
    const pos = new Float32Array((na + 1) * (ns + 1) * 3);
    for (let j = 0; j <= ns; j++) {
      for (let i = 0; i <= na; i++) {
        const phi = (i / na) * TAU;
        const s = s0 + (j / ns) * (Pc.len - s0);
        fn(phi, s, _p, i, j);
        const o = (j * (na + 1) + i) * 3;
        pos[o] = _p.x;
        pos[o + 1] = _p.y;
        pos[o + 2] = _p.z;
      }
    }
    const idx = [];
    for (let j = 0; j < ns; j++) {
      for (let i = 0; i < na; i++) {
        const a = j * (na + 1) + i, b = a + 1, c = a + na + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // weld the normals of the seam column (phi 0 and TAU are the same points)
    const nr = g.attributes.normal;
    for (let j = 0; j <= ns; j++) {
      const a = j * (na + 1), b = a + na;
      _n.set(nr.getX(a) + nr.getX(b), nr.getY(a) + nr.getY(b), nr.getZ(a) + nr.getZ(b)).normalize();
      nr.setXYZ(a, _n.x, _n.y, _n.z);
      nr.setXYZ(b, _n.x, _n.y, _n.z);
    }
    return g;
  };
  /** the smooth surface's outward normal at (phi, s) */
  const normalAt = (phi, s, out) => {
    shellPoint(Pc, phi + 0.01, s, _a);
    shellPoint(Pc, phi - 0.01, s, _b);
    const tx = _a.x - _b.x, ty = _a.y - _b.y, tz = _a.z - _b.z;
    shellPoint(Pc, phi, s + 0.02, _a);
    shellPoint(Pc, phi, s - 0.02, _b);
    const ux = _a.x - _b.x, uy = _a.y - _b.y, uz = _a.z - _b.z;
    out.set(ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux).normalize();
    return out;
  };
  const rng = new Rng(seed);
  const seeds = plateSeeds(Pc, rng);
  const plateTone = new Map();
  const toneOf = (ring, sec) => {
    const k = ring * 100 + sec;
    if (!plateTone.has(k)) plateTone.set(k, { l: rng.float(-0.06, 0.05), ash: rng.next() < 0.25 ? rng.float(0.4, 0.75) : 0, ph: rng.float(0, TAU) });
    return plateTone.get(k);
  };
  const tones = new Map();
  const key = (x, y, z) => `${x.toFixed(3)}|${y.toFixed(3)}|${z.toFixed(3)}`;
  const N = new THREE.Vector3();
  // (look round 1) fewer, larger glowing seams: about a third of the seams between plates are cut down to the glow,
  // the rest are dark gaps; the rim's small plates are never split by glow; the cone's cracks and foot always glow
  const NRIM = 15;
  const seamGlows = (a, b) => {
    if (a < 0 || b < 0) return true;
    if (a < NRIM && b < NRIM) return false;
    return hash1(Math.min(a, b) * 37 + Math.max(a, b) * 11 + 5) < 0.42;
  };
  const plates = grid(NA, NS, (phi, s, out) => {
    const q = shellPoint(Pc, phi, s, out);
    normalAt(phi, s, N);
    const pl = plateAt(phi, q, out, Pc, seeds);
    const tn = pl.plate >= 0 ? toneOf(0, pl.plate) : { l: -0.02, ash: 0.5, ph: 0 };
    const glows = seamGlows(pl.plate, pl.other);
    // a seam: a glowing one cut down below the glow, a dark one a shallow gap above it; a plate: domed up in its middle,
    // its edge bevelled down
    const e = pl.edge;
    const gw = glows ? 0.07 : 0.04;
    let d = 0;
    if (q > 0.98) {
      // the crater: the inner wall dark rock, the floor sunk below the glow (the throat)
      d = -0.32 * sstep(1.25, 1.55, q);
    } else if (e < gw) d = (glows ? -0.14 : -0.035) * (1 - e / gw) ** 0.7;
    else d = 0.13 * sstep(gw, 0.5, e) * (pl.plate >= 0 ? 1 : 0.4) - 0.012 * (1 - sstep(gw, gw + 0.06, e));
    // the rim's lip underside tucks in (it is the shell's edge, not a plate's)
    if (q < -0.05) d = 0;
    out.addScaledVector(N, d);
    // tone: each plate its own; a lit rim just inside the seam (brightest on the plate's upper side), a dark gap in the
    // seam, the domed middle a touch lighter; a little ash crust on a few plates' tops; the lip and crater's wall dark
    const rim = sstep(gw - 0.005, gw + 0.02, e) * (1 - sstep(gw + 0.05, gw + 0.12, e));
    let light = tn.l + 0.04 * sstep(0.15, 0.45, e) + rim * (0.1 + 0.08 * clamp(N.y, 0, 1)) - (e < gw ? 0.22 : 0);
    if (q < -0.02) light -= 0.12;
    if (q > 0.98) light -= 0.1 + 0.08 * sstep(1.05, 1.3, q);
    // crusty speckle within a plate
    light += 0.025 * Math.sin(out.x * 7.1 + out.z * 5.3 + tn.ph) * Math.sin(out.y * 6.7 - out.x * 3.1);
    let blend = 0;
    if (tn.ash > 0 && N.y > 0.45 && q < 0.98) {
      const crust = tn.ash * sstep(0.45, 0.85, N.y) * sstep(0.2, 0.4, e) + 0.2 * Math.sin(out.x * 4.3 + out.z * 3.7 + tn.ph);
      blend = 0 * crust; // (look round 1: no ash crust; the plates read as black basalt with lit rims)
    }
    // the lower rim lit by the lava he lies in (ramp2: a dark ember red), dithered out up the shell, so his outline
    // reads against the dark crust at night
    if (q < 0.98) blend = sstep(0.2, 0.0, q) * 0.95;
    tones.set(key(out.x, out.y, out.z), { light, blend });
  });
  // the glow layer: the same shell a little inside (under the plates everywhere but in the seams and the throat)
  const glow = grid(56, 26, (phi, s, out) => {
    const q = shellPoint(Pc, phi, s, out);
    normalAt(phi, s, N);
    out.addScaledVector(N, q > 1.2 ? -0.2 : -0.06);
  });
  const tone = (x, y, z) => tones.get(key(x, y, z)) || { light: 0, blend: 0 };
  // the crater's rim points and the throat (for the ferns, the smoke and the light)
  const crater = [];
  for (let k = 0; k < 11; k++) {
    const phi = (k / 11) * TAU + 0.2;
    const s = Pc.sCrater - 0.06;
    shellPoint(Pc, phi, s, _p);
    normalAt(phi, s, N);
    crater.push({ p: _p.clone(), n: N.clone(), phi });
  }
  shellPoint(Pc, 0, Pc.len, _p);
  const throat = _p.clone();
  // a few points on the shoulders for small fern cushions (between the upper plates)
  const shoulders = [];
  for (const [phi, q] of [[0.9, 0.55], [2.4, 0.5], [3.9, 0.56], [5.2, 0.52], [1.6, 0.18], [4.6, 0.2]]) {
    const s = Pc.sRim + q * (Pc.sCrater - Pc.sRim);
    shellPoint(Pc, phi, s, _p);
    normalAt(phi, s, N);
    shoulders.push({ p: _p.clone(), n: N.clone() });
  }
  // where the Old Smith's hammer head lies on his shell (quest.js / props place it there): the upper plates on his
  // left front shoulder, the side the default camera sees
  const hs = Pc.sRim + 0.5 * (Pc.sCrater - Pc.sRim);
  shellPoint(Pc, 0.85, hs, _p);
  normalAt(0.85, hs, N);
  const hammer = { p: _p.clone().addScaledVector(N, 0.06), n: N.clone() };
  return { plates, glow, tone, crater, throat, shoulders, hammer };
}

/** a tuft of ash-fern fronds at p (normal n): thin arched blades (both faces), tips curling out and down */
function fernTuft(p, n, k, seed) {
  const rng = new Rng(seed);
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const nf = 5 + (seed % 3);
  for (let f = 0; f < nf; f++) {
    const a = (f / nf) * TAU + rng.float(-0.3, 0.3);
    // the frond's way out: the surface normal tipped round the tuft
    const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).addScaledVector(n, 1.1).normalize();
    side.crossVectors(out, up).normalize();
    if (side.lengthSq() < 0.1) side.set(1, 0, 0);
    const L = k * rng.float(0.32, 0.48), W = k * rng.float(0.075, 0.1);
    const pts = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const c = p.clone().addScaledVector(out, L * t).addScaledVector(up, L * (0.55 * t - 0.75 * t * t * t));
      const w = W * (1 - t * 0.85) * (0.6 + 0.4 * Math.sin(t * Math.PI));
      pts.push([c.clone().addScaledVector(side, w), c.clone().addScaledVector(side, -w), t]);
    }
    const pos = [];
    const tval = [];
    for (let i = 0; i < steps; i++) {
      const [a1, b1, t1] = pts[i], [a2, b2, t2] = pts[i + 1];
      // both faces
      for (const [x, y, z, tt] of [[a1, b1, a2, t1], [b1, b2, a2, t1], [a1, a2, b1, t1], [b1, a2, b2, t1]]) {
        pos.push(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z);
        tval.push(tt, tt, tt);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  return parts;
}

// the head's parts are modelled round (0, 1.62, 3.3); HEAD moves them out along the neck and up, and makes them big
// (look round 1: 1.5 times the first build's 1.3, so his face reads at ppu 13 to 28: he is the world's star)
const HEAD_K = 1.9;
// the eye (his left; the right mirrors it) in the head's model space, and its radius
const EYE = { x: 0.29, y: 1.74, z: 3.58, r: 0.15 };
const HEAD = new THREE.Matrix4().makeTranslation(0, 1.98, 3.62).multiply(new THREE.Matrix4().makeScale(HEAD_K, HEAD_K, HEAD_K)).multiply(new THREE.Matrix4().makeTranslation(0, -1.62, -3.3));
const hp = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(HEAD);
// (look round 2, R2-FK3) the face's lines as the model lays them (bind space, after HEAD): each lid's shut and half edge
// and the mouth, drawn again over him as crisp one-pixel lines so his face reads at play zoom and at night
const FACE_LINES = { lidShutL: null, lidShutR: null, lidHalfL: null, lidHalfR: null, mouth: null, eyeL: null, eyeR: null };

function buildModel(M, seed = 31) {
  const rng = new Rng(seed);
  const R = new SkinRig('folk:tortoise');
  // parts on the head's bones go through HEAD; parts on the shell are rigid on its bone (one matrix a frame instead of
  // skinning their vertices: the plates, the glow and the ferns are most of him)
  const add0 = R.add.bind(R);
  const rigid = new Map();
  R.add = (g, mat, bone, o = {}) => {
    if (bone === 'shell') {
      const src = g.index ? g.toNonIndexed() : g;
      if (!src.attributes.normal) src.computeVertexNormals();
      const p = src.attributes.position, n = src.attributes.normal;
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        col[i * 3] = 0.5 + (typeof o.light === 'function' ? o.light(x, y, z, nx, ny, nz) : o.light ?? 0);
        col[i * 3 + 1] = typeof o.blend === 'function' ? o.blend(x, y, z, nx, ny, nz) : o.blend ?? 0;
      }
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', p);
      q.setAttribute('normal', n);
      q.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (!rigid.has(mat)) rigid.set(mat, []);
      rigid.get(mat).push(q);
      return R;
    }
    return add0(['head', 'jaw', 'lidL', 'lidR'].includes(bone) ? g.applyMatrix4(HEAD) : g, mat, bone, o);
  };
  R.rigid = rigid;
  // bones (bind: standing, feet at y 0, facing +z, his left on +x)
  R.bone('body', null, 0, 1.25, 0);
  R.bone('shell', 'body', 0, 1.3, -0.1);
  R.bone('neck', 'body', 0, 1.25, 1.75);
  const hb = hp(0, 1.55, 2.95), jb = hp(0, 1.5, 3.3), lb = hp(EYE.x, EYE.y, EYE.z);
  R.bone('head', 'neck', hb.x, hb.y, hb.z);
  R.bone('jaw', 'head', jb.x, jb.y, jb.z);
  R.bone('lidL', 'head', lb.x, lb.y, lb.z);
  R.bone('lidR', 'head', -lb.x, lb.y, lb.z);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    R.bone('legF' + s, 'body', k * 1.2, 1.12, 1.5);
    R.bone('footF' + s, 'legF' + s, k * 1.42, 0.55, 1.72);
    R.bone('legB' + s, 'body', k * 1.18, 1.08, -1.45);
    R.bone('footB' + s, 'legB' + s, k * 1.34, 0.52, -1.62);
  }
  R.bone('tail', 'body', 0, 1.0, -2.3);

  // ---- the shell
  const sh = buildShell(seed + 5);
  R.add(sh.plates, M.shell, 'shell', {
    light: (x, y, z) => sh.tone(x, y, z).light,
    blend: (x, y, z) => sh.tone(x, y, z).blend,
  });
  R.add(sh.glow, M.glow, 'shell', { light: (x, y) => (y > 3.0 ? 0.12 : 0) });
  // the plastron (his flat belly plate), pale shell, hidden but for the walk's lifted views
  R.add(ellipsoid(1.95, 0.16, 2.35, 0, 0.94, -0.05, 18, 6), M.shell, 'shell', { light: 0.04, blend: 0 });
  // the ash-fern crown round the crater, and a few cushions on the shoulders
  sh.crater.forEach((c, i) => {
    for (const g of fernTuft(c.p.clone().addScaledVector(c.n, 0.02), c.n, 0.95 + 0.2 * hash1(i * 7 + 1), seed + i * 13)) {
      R.add(g, M.fern, 'shell', { light: (x, y) => 0.02 * Math.sin(i * 2.3) + 0.08 * sstep(3.35, 3.65, y), blend: (x, y) => (y > 3.6 ? 1 : 0) });
    }
  });
  sh.shoulders.forEach((c, i) => {
    for (const g of fernTuft(c.p.clone().addScaledVector(c.n, -0.02), c.n, 0.7, seed + 90 + i * 7)) {
      R.add(g, M.fern, 'shell', { light: -0.02, blend: (x, y, z) => (Math.sin(x * 9 + z * 7) > 0.6 ? 1 : 0) });
    }
  });
  R.throat = sh.throat;
  R.crater = sh.crater;
  R.hammer = sh.hammer;

  // ---- the neck: thick and wrinkled, coming out from under the front rim (rings of wrinkles, paler underneath)
  {
    const A = [0, 1.2, 1.35], B = [0, 1.82, 3.05];
    const g = capsule(A, B, 0.6, 14, 3);
    R.add(g, M.skin, 'neck', {
      bone2: 'body',
      weight: (x, y, z) => sstep(1.6, 2.2, z),
      // (the far end of the neck rides the head a little, so a nod bends it)
      light: (x, y, z, nx, ny) => {
        const along = (z - 1.35) / 1.5;
        const wr = Math.sin(along * 26 + Math.sin(x * 6) * 0.8);
        return -0.05 + 0.06 * (wr > 0.55 ? 1 : wr < -0.7 ? -1 : 0) + 0.05 * ny;
      },
      blend: (x, y, z, nx, ny) => (ny < -0.35 ? 1 : 0),
    });
    // folds of loose skin at the neck's root (where it slides into the shell)
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI - Math.PI / 2 + 0.2;
      R.add(ellipsoid(0.22, 0.14, 0.2, Math.sin(a) * 0.42, 1.25 + Math.cos(a) * 0.3, 1.62, 8, 5), M.skin, 'neck', { bone2: 'body', weight: () => 0.4, light: -0.06 });
    }
  }

  // ---- the head: a broad rounded wedge, a flat crown, heavy brows, a beak
  const HC = { y: 1.62, z: 3.3 };
  {
    const g = ellipsoid(0.41, 0.38, 0.7, 0, HC.y, HC.z, 18, 12);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const fr = clamp((z - HC.z) / 0.7, -1, 1);
      // narrower towards the snout, flatter on the crown, a fuller jowl
      const kx = 1 - 0.3 * Math.max(0, fr) ** 1.5 + 0.06 * Math.max(0, -fr);
      let yy = y;
      if (y > HC.y + 0.2) yy = HC.y + 0.2 + (y - HC.y - 0.2) * 0.7;
      p.setXYZ(i, x * kx, yy, z);
    }
    g.computeVertexNormals();
    R.add(g, M.skin, 'head', {
      light: (x, y, z, nx, ny) => -0.05 + 0.04 * sstep(HC.y, HC.y + 0.3, y) + 0.04 * (Math.sin(x * 22 + z * 3) > 0.5 ? 1 : 0) * sstep(HC.y + 0.1, HC.y + 0.3, y) - 0.04 * (Math.sin(z * 26 + y * 9) > 0.7 ? 1 : 0),
      blend: (x, y, z, nx, ny) => (y < HC.y - 0.12 && ny < 0.2 ? 1 : 0),
    });
    // the crown's plates: three big flat scales on top of the head (rock-plate look)
    for (const [x, z, r] of [[0, 3.22, 0.2], [0.17, 3.45, 0.13], [-0.17, 3.45, 0.13], [0, 3.6, 0.12]]) {
      R.add(ellipsoid(r, 0.04, r * 0.9, x, HC.y + 0.3 - (z - 3.2) * 0.25, z, 8, 4), M.skin, 'head', { light: -0.13 + rng.float(-0.02, 0.02) });
    }
    // heavy brows over the eyes
    for (const k of [1, -1]) {
      {
        const g = ellipsoid(0.12, 0.035, 0.08, 0, 0, 0, 10, 6);
        g.rotateZ(-0.3 * k);
        g.translate(k * (EYE.x + 0.03), EYE.y + 0.1, EYE.z - 0.07);
        R.add(g, M.skin, 'head', { light: -0.02 });
      }
    }
    // cheek wrinkles: three thin folds on each side behind the eye
    for (const k of [1, -1]) {
      for (let i = 0; i < 3; i++) R.add(ellipsoid(0.03, 0.12, 0.06, k * (0.4 - i * 0.015), 1.56 - i * 0.03, 3.12 - i * 0.12, 6, 5), M.skin, 'head', { light: -0.08 });
    }
  }
  // the beak: an upper beak hooked a little, a lower jaw on its own bone (mumbles, a yawn)
  {
    // (look round 1: the beak stands out of the snout's front, a horn tip the view from above sees)
    const up = ellipsoid(0.24, 0.18, 0.24, 0, 1.56, 3.86, 12, 8);
    const p = up.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      // the hook: the front lip dips
      const fr = clamp((z - 3.86) / 0.24, 0, 1);
      p.setY(i, y - 0.07 * fr * fr * sstep(1.5, 1.4, y));
    }
    up.computeVertexNormals();
    R.add(up, M.face, 'head', { light: (x, y) => 0.08 + 0.08 * sstep(1.5, 1.7, y) });
    R.add(ellipsoid(0.27, 0.11, 0.3, 0, 1.4, 3.6, 12, 6), M.skin, 'jaw', { blend: 1, light: 0.02 });
    R.add(ellipsoid(0.2, 0.08, 0.14, 0, 1.4, 3.84, 10, 5), M.face, 'jaw', { light: -0.04 });
    // the mouth's line: a kind smile, its corners turned up under the cheeks
    const mouthPts = [[0.33, 1.53, 3.38], [0.24, 1.46, 3.62], [0.12, 1.44, 3.86], [0, 1.43, 3.94], [-0.12, 1.44, 3.86], [-0.24, 1.46, 3.62], [-0.33, 1.53, 3.38]];
    R.add(tubeThrough(mouthPts, 0.032, 4, 14), M.face, 'head', { blend: 1, light: 0 });
    FACE_LINES.mouth = mouthPts.map(([x, y, z]) => hp(x, y + 0.012, z + 0.02));
    // nostrils
    for (const k of [1, -1]) R.add(ellipsoid(0.035, 0.03, 0.03, k * 0.075, 1.7, 4.0, 5, 4), M.face, 'head', { light: -0.2 });
  }
  // eyes: dark, a warm glint; heavy lids on their own bones: open (a fold above), half (the kind sleepy look), shut
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const ex = k * EYE.x, ey = EYE.y, ez = EYE.z, er = EYE.r;
    // (look round 1: the eyes moved up and forward onto the brow's front, where the view from above sees them)
    const eo = new THREE.Vector3(k * 0.72, 0.36, 0.6).normalize();
    // a pale rim of skin round the eye (so the dark eye reads on the face at play zoom), the eye, a warm glint
    const onEye = (g, sink = 0) => g.lookAt(eo).translate(ex - eo.x * sink, ey - eo.y * sink, ez - eo.z * sink);
    R.add(onEye(ellipsoid(er * 1.3, er * 1.25, er * 0.75, 0, 0, 0, 10, 8), 0.03), M.skin, 'head', { blend: 1, light: 0.02 });
    R.add(onEye(ellipsoid(er, er * 0.96, er * 0.8, 0, 0, 0, 10, 8)), M.face, 'head', { blend: 1, light: 0.04 });
    R.add(ellipsoid(0.035, 0.035, 0.02, ex + eo.x * er * 0.7 - k * 0.02, ey + eo.y * er * 0.7 + 0.04, ez + eo.z * er * 0.7, 5, 4), M.skin, 'head', { blend: 1, light: 0.5, tag: 'glint' + s });
    // the lid: a shell of skin over the eye's top; 'half' rolls it down over half the eye, 'shut' over all of it
    const lid = (cover, tag) => {
      const g = new THREE.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI * cover);
      g.scale(er * 1.1, er * 1.08, er * 1.05);
      g.rotateX(0.35);
      // droopy to the outside (kind and sleepy, never cross)
      g.rotateZ(-0.32 * k);
      g.translate(ex, ey, ez);
      R.add(g, M.skin, 'lid' + s, { light: (x, y) => 0.06 - 0.12 * sstep(ey + 0.02, ey - 0.08, y), tag });
    };
    lid(0.32, 'lidOpen' + s);
    lid(0.5, 'lidHalf' + s);
    lid(0.8, 'lidShut' + s);
    // (look round 1) the shut and the half lid's edge as a clear dark arc across the eye: a heavy sleepy lid, its edge
    // drooping in the middle, so a closed eye reads at ppu 13
    {
      const out = eo.clone();
      const tan = new THREE.Vector3(out.z, 0, -out.x).normalize();
      for (const [tag, y0, sag] of [['lidShut' + s, -0.03, 0.06], ['lidHalf' + s, 0.035, 0.02]]) {
        const pts = [];
        for (let i = 0; i <= 6; i++) {
          const a = i / 3 - 1;
          const c = new THREE.Vector3(ex, ey, ez).addScaledVector(out, er * 1.14 - 0.035 * a * a).addScaledVector(tan, a * er * 1.1);
          c.y += y0 - sag * (1 - a * a) + 0.02 * a * k;
          pts.push([c.x, c.y, c.z]);
        }
        R.add(tubeThrough(pts, 0.055, 4, 12), M.face, 'lid' + s, { light: -0.25, tag });
        FACE_LINES[tag] = pts.map(([x, y, z]) => hp(x + out.x * 0.03, y + out.y * 0.03, z + out.z * 0.03));
      }
    }
    FACE_LINES['eye' + s] = { c: hp(ex + eo.x * er * 0.9, ey + eo.y * er * 0.9 - 0.02, ez + eo.z * er * 0.9), n: eo.clone() };
    // a crease line under the lid's edge (wrinkles round the eye)
    R.add(ellipsoid(er * 1.1, 0.03, 0.06, ex - k * 0.02, ey - er * 1.15, ez - 0.01, 8, 4), M.skin, 'head', { light: -0.08 });
  }

  // ---- legs: stubby pillars with rock-plate scales down their fronts, broad feet with pale nails
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    for (const [bone, foot, A, B, r, z0] of [['legF' + s, 'footF' + s, [k * 1.15, 1.18, 1.45], [k * 1.42, 0.55, 1.72], 0.42, 1.78], ['legB' + s, 'footB' + s, [k * 1.12, 1.12, -1.4], [k * 1.34, 0.52, -1.62], 0.46, -1.6]]) {
      const front = bone.startsWith('legF');
      R.add(capsule(A, B, r, 12, 2), M.skin, bone, { light: (x, y, z, nx, ny) => -0.02 + 0.04 * ny + 0.04 * Math.sin(y * 18 + x * 4), blend: (x, y, z, nx) => (nx * k < -0.5 ? 1 : 0) });
      // the pillar and the foot: a column flaring at the bottom
      const fx = B[0];
      const col = new THREE.CylinderGeometry(r * 0.9, r * 1.05, 0.56, 12, 3);
      col.translate(fx, 0.3, z0);
      R.add(col, M.skin, foot, { light: (x, y) => -0.04 + 0.05 * Math.sin(y * 22) });
      R.add(ellipsoid(r * 1.1, 0.12, r * 1.15, fx, 0.07, z0 + 0.04, 12, 5), M.skin, foot, { light: -0.1 });
      // nails: four (three behind) pale stubby nails round the foot's front
      const nn = front ? 5 : 4;
      for (let i = 0; i < nn; i++) {
        const a = ((i - (nn - 1) / 2) / nn) * 1.9;
        R.add(ellipsoid(0.09, 0.07, 0.1, fx + Math.sin(a) * r * 1.02, 0.08, z0 + 0.04 + Math.cos(a) * r * 1.02, 6, 5), M.face, foot, { light: 0.16 });
      }
      // rock-plate scales: rows of flat plates on the leg's outside and front (big on the forelegs)
      const rows = front ? [[0.9, 6, 0.15], [0.62, 6, 0.14], [0.36, 6, 0.13]] : [[0.85, 4, 0.16], [0.5, 4, 0.14]];
      for (const [yy, n, sz] of rows) {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * (front ? 1.25 : 1.0) - (front ? 0.2 : 0.1) + (yy * 3) % 0.4;
          // round the outside and the front of the leg (k: which side is out)
          const dx = Math.sin(a) * k, dz = Math.cos(a) * (front ? 1 : -0.3);
          const len = Math.hypot(dx, dz) || 1;
          const nx = dx / len, nz = dz / len;
          const t = clamp((yy - 0.3) / 0.9, 0, 1);
          const cx = lerp(fx, A[0], t) + nx * r * (yy > 0.6 ? 1.0 : 0.95);
          const cz = lerp(z0, A[2], t) + nz * r * (yy > 0.6 ? 1.0 : 0.95);
          const g = ellipsoid(sz, sz * 1.05, 0.05, 0, 0, 0, 7, 5);
          g.lookAt(new THREE.Vector3(nx, 0.25, nz));
          g.translate(cx, yy, cz);
          R.add(g, M.shell, yy > 0.6 ? bone : foot, { light: 0.06 + rng.float(-0.05, 0.04), blend: rng.next() < 0.35 ? 0 : 0 });
        }
      }
    }
  }
  // ---- the tail: a short stubby cone with a few plates
  {
    const g = capsule([0, 1.05, -2.2], [0, 0.62, -3.05], 0.22, 9, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const k = lerp(1, 0.35, clamp((-2.2 - z) / 0.85, 0, 1));
      p.setX(i, p.getX(i) * k);
      p.setY(i, 1.05 + (p.getY(i) - 1.05) * (0.7 + 0.3 * k) - (1 - k) * 0.25 * 0);
    }
    g.computeVertexNormals();
    R.add(g, M.skin, 'tail', { light: -0.04 });
    for (let i = 0; i < 3; i++) R.add(ellipsoid(0.1 - i * 0.02, 0.05, 0.1, 0, 1.12 - i * 0.15, -2.35 - i * 0.22, 6, 4), M.shell, 'tail', { light: 0.04 });
  }

  R.build({ center: [0, 1.7, 0.4], radius: 4.4 });
  // the shell's rigid meshes (children of the rig's group, their matrix the shell bone's skin matrix each frame)
  R.shellMeshes = [];
  for (const [mat, list] of rigid) {
    const g = mergeGeometries(list, false);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = `folk:tortoise:shell:${mat.userData.isle?.ramp || 'mat'}`;
    m.matrixAutoUpdate = false;
    m.layers.enable(LAYER_SHADOW);
    R.group.add(m);
    R.shellMeshes.push(m);
  }
  return R;
}

// ---- the module ------------------------------------------------------------------------------------

const ACTS = {
  stir: { dur: 6.5 },
  mumble: { dur: 2.4 },
  wake: { dur: 9.5 },
  yawn: { dur: 2.6 },
  pet: { dur: 3.2 },
  lieDown: { dur: 4.5 },
  getUp: { dur: 3.5 },
};

// his sleeping pose (tuned on the plan's lake at az 45: the head on the islet's shore, the near foreleg over the lava)
export const SLEEP = { neckY: 0.22, neckZ: 0.95, neckP: 0.06, headP: -0.3, headYaw: -0.1, headRoll: 0.05, legX: -0.5, legY: 0.35, legZ: 0.55, legP: -1.2, legYaw: 0.0, legRoll: 0.3, footP: 1.0 };

const SNORE = hp(-0.1, 1.68, 4.12);
const NOSE = hp(0, 1.68, 3.98), CHIN = hp(0.3, 1.36, 4.05), HEADC = hp(0, 1.7, 3.4);

export function buildTortoise(K, places) {
  const { ctx, world, rig, cond, fx, smith } = K;
  const own = { owner: 'folk.tortoise' };
  const M = {
    skin: varyMat('tortSkin', 'tortPale', { grain: 0.2, speckle: 0.5, sunK: 0.58, skyK: 0.2, wrap: 0.14, outline: 1, shadowRecv: 0.7, lampK: 1.45 }),
    shell: varyMat('tortShell', 'tortLit', { grain: 0.3, speckle: 0.5, mottle: 0.25, mottleScale: 1.6, sunK: 0.6, skyK: 0.22, wrap: 0.06, outline: 1, ditherW: 0.16, shadowRecv: 0.8, lampK: 1.1, lift: -0.05 }),
    face: varyMat('beak', 'ink', { grain: 0.12, speckle: 0.3, sunK: 0.5, skyK: 0.2, wrap: 0.2, outline: 0.9, lampK: 1.1 }),
    glow: glowVaryMat('ember', [1.5, 0.52, 0.12], 0.35, own),
    fern: varyMat('fern', 'fernTip', { grain: 0.3, speckle: 0.4, sunK: 0.5, skyK: 0.28, wrap: 0.35, outline: 0.7, doubleSide: true }),
  };
  const R = buildModel(M, 31);
  K.scene.add(R.group);
  const B = R.index;
  const pose = new Pose(R.bones.length);
  const pool = movingPool(ctx, 2.6, 3.2, { lean: 0.2, solid: 0.6, depth: 1.1 });
  const snapped = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const _o = {};

  // the lava bubble by his nose (asleep): a glowing dome that swells and pops
  const bubbleMat = glowVaryMat('ember', [1.7, 0.75, 0.2], 1.2, { owner: 'folk.tortoise.bubble' });
  const bubbleG = new THREE.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI / 2);
  bubbleG.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(bubbleG.attributes.position.count * 3).map((v, i) => (i % 3 === 0 ? 0.55 : 0)), 3));
  const bubble = new THREE.Mesh(bubbleG, bubbleMat);
  bubble.name = 'folk:tortoise:bubble';
  bubble.visible = false;
  K.scene.add(bubble);

  // (look round 1) the sleep bubble at his nostril: it swells on every breath out and shrinks on the breath in, a pale
  // glossy dome with a lit glint (the cartoon snore, so he reads as asleep at ppu 13)
  const snoreMat = varyMat('tortBubble', 'tortBubble', { grain: 0.05, speckle: 0, sunK: 0.45, skyK: 0.3, wrap: 0.5, outline: 1, lampK: 1.3, lift: 0.08 });
  const snoreG = new THREE.IcosahedronGeometry(1, 2);
  {
    const p = snoreG.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      // a glint on the upper side towards the default view, the rest pale
      const gl = p.getY(i) * 0.7 + (p.getX(i) + p.getZ(i)) * 0.45;
      col[i * 3] = 0.5 + (gl > 0.75 ? 0.35 : gl > 0.2 ? 0.08 : -0.06);
    }
    snoreG.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  let snoreNight = false;
  // (look round 2, R2-FK3) the face drawn over him in pixels: the lids' edges and the mouth as one-pixel dark lines,
  // and at night a warm glint of the lava in an open eye (the white one read as a lamp)
  const faceDots = new Dots(K.scene, 900, { lit: 0, name: 'folk:tortoise:face' });
  const LINE = lin('#22130f'), LINE_SOFT = lin('#3a2219'), GLINT = lin('#ffb24a'), UNDER = lin('#c0603a');
  const snore = new THREE.Mesh(snoreG, snoreMat);
  snore.name = 'folk:tortoise:snore';
  snore.visible = false;
  K.scene.add(snore);

  // (look round 1) the lava's glow on his face at night while he lies in it: one warm light low in front of his chin,
  // so his face reads by the lake's light (it goes when he climbs out)
  const faceLight = K.ctx.engine?.addLight?.({ pos: new THREE.Vector3(), radius: 3.8, color: '#ff8a3c', intensity: 0, flicker: 'breath', night: true, on: false, seed: 31 }) || null;

  const home = places.tortoise; // { x, z, ry, lavaY }
  const route = places.tortoiseRoute && places.tortoiseRoute.length > 1 ? new Track(places.tortoiseRoute) : null;
  const lieAt = places.tortoiseLie || null; // { x, z, ry }

  const st = {
    x: home.x, z: home.z, y: home.lavaY - SINK, h: home.ry ?? 0, time: 0,
    state: 'sleep', t: 0,
    sunk: 1, // 1 half sunk in the lava, 0 standing on the ground
    w: { stand: 0, sleep: 1, lie: 0 },
    moveK: 0, phase: 0, speed: 0,
    act: null,
    look: { yaw: 0, pitch: 0 }, lookGoal: { yaw: 0, pitch: 0 },
    eyeL: 0, eyeR: 0, // 0 shut, 1 half, 2 open
    blinkT: 4, blink: 0,
    breathT: 0, exhaled: false,
    bubbleT: 3.2, bubble: 0, bubbleAt: { x: 0, z: 0 },
    s: 0, goal: null, // walking: arc length on the route or a point
    drip: 0, // seconds of lava still dripping off him
    pets: 0, held: null, scripted: null,
  };
  const collider = world.addCollider({ x: st.x, z: st.z, r: 2.5 });
  const headCollider = world.addCollider({ x: st.x, z: st.z, r: 0.7 });
  const interact = world.addInteractable({
    id: 'tortoise', pos: [st.x, 0, st.z], r: 3.2, label: 'Pet the tortoise', icon: 'hand', enabled: false, kind: 'tortoise', gesture: 'pat',
    onInteract: () => api.pet(),
  });

  const lavaY = (x, z) => {
    const v = K.modules.lava?.levelAt?.(x, z) ?? K.modules.lava?.lavaAt?.(x, z) ?? ctx.layout?.lavaAt?.(x, z);
    return typeof v === 'number' ? v : home.lavaY;
  };
  const groundY = (x, z) => world.standHeight(x, z);
  /** where his feet stand: the ground, or wading in the lava (WADE under its surface) where it is deeper */
  const footY = (x, z) => {
    const g = groundY(x, z);
    const lv = K.modules.lava?.levelAt?.(x, z) ?? ctx.layout?.lavaAt?.(x, z);
    return typeof lv === 'number' ? Math.max(g, lv - WADE) : g;
  };
  /** his standing height at (x, z) facing h: the mean of his four feet and his middle (smooth over steps, no state) */
  const standY = (x, z, h) => {
    const c = Math.cos(h), s = Math.sin(h);
    let sum = footY(x, z) * 2;
    for (const [lx, lz] of [[1.4, 1.75], [-1.4, 1.75], [1.35, -1.6], [-1.35, -1.6]]) sum += footY(x + lx * c + lz * s, z - lx * s + lz * c);
    return sum / 6;
  };
  const play = (name, data = {}) => {
    const d = ACTS[name];
    st.act = { name, t: 0, dur: data.dur || d.dur, data };
  };
  const setState = (s) => {
    if (st.state !== s) {
      st.state = s;
      st.t = 0;
    }
  };
  const emit = (what, extra = {}) => world.emit('tortoise', { what, x: st.x, z: st.z, source: 'folk', ...extra });

  /** a point on him in the world (bind-space x, y, z on bone b), after the last draw */
  function point(b, x, y, z, out) {
    return R.worldPoint(B[b], x, y, z, out);
  }

  // ---- the vent: puff on the breath out, an ember now and then; a smoke ring when petted
  function ventPuff(k = 1) {
    if (!inView(rig, st.x, st.z, 12)) return;
    point('shell', R.throat.x, R.throat.y + 0.15, R.throat.z, tmp);
    // (look round 1: a fuller puff, so the vent's smoke reads at ppu 13)
    fx.smoke(tmp.x, tmp.y, tmp.z, k > 1.2 ? 6 : 4, 1.7 * k, [cond.windX * cond.windK, cond.windZ * cond.windK]);
    if (fx.rand() < 0.5 * k) fx.ember(tmp.x, tmp.y, tmp.z, 0.7, 1.8);
  }
  function nosePuff() {
    if (!inView(rig, st.x, st.z, 12)) return;
    point('head', NOSE.x, NOSE.y, NOSE.z, tmp);
    const f = st.h + st.look.yaw;
    fx.smoke(tmp.x, tmp.y, tmp.z, 2, 0.6, [Math.sin(f) * 0.5, Math.cos(f) * 0.5], [fx.rand() < 0.5 ? K.COL.SMOKE[1] : K.COL.SMOKE[2]]);
  }

  // ---- moving
  function stepFoot(which) {
    const fb = which === 'F' ? 1.75 : -1.6;
    for (const k of [1, -1]) {
      const lx = k * 1.42, lz = fb;
      const c = Math.cos(st.h), s = Math.sin(st.h);
      const x = st.x + lx * c + lz * s, z = st.z - lx * s + lz * c;
      if (st.sunk < 0.3 && inView(rig, x, z, 4)) fx.soot(x, groundY(x, z), z, 3, 0.3);
    }
    world.emit('step', { kind: 'tortoise', x: st.x, z: st.z, big: true, surface: world.surfaceAt?.(st.x, st.z), source: 'folk' });
  }
  function walkTowards(tx, tz, v, dt) {
    const dx = tx - st.x, dz = tz - st.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const want = headingTo(dx, dz);
    st.h = turnTo(st.h, want, dt * 0.45);
    const face = Math.cos(angDiff(st.h, want));
    const sp = v * clamp(face * 1.8 - 0.8, 0.15, 1) * clamp(d / 1.2, 0.3, 1);
    st.x += Math.sin(st.h) * sp * dt;
    st.z += Math.cos(st.h) * sp * dt;
    st.speed = sp;
    return d;
  }

  // ---- the states
  function sleepNow() {
    st.state = 'sleep';
    st.t = 0;
    st.x = home.x;
    st.z = home.z;
    st.h = home.ry ?? 0;
    st.sunk = 1;
    st.y = lavaY(st.x, st.z) - SINK;
    st.w.stand = 0;
    st.w.sleep = 1;
    st.w.lie = 0;
    st.moveK = 0;
    st.speed = 0;
    st.act = null;
    st.s = 0;
    st.goal = null;
    st.scripted = null;
    st.eyeL = st.eyeR = 0;
    interact.enabled = false;
  }
  const api = {
    get state() {
      return st.held ? 'pose:' + st.held.name : st.state;
    },
    get pos() {
      return tmp2.set(st.x, st.y, st.z);
    },
    get facing() {
      return st.h;
    },
    st,
    /** back to sleep in the lava at once (the reset) */
    sleep: () => sleepNow(),
    /** asleep: lift his head, half open an eye, mumble and settle (the hammer head taken off his shell) */
    stir() {
      if (st.state !== 'sleep') return false;
      play('stir');
      emit('stir');
      return true;
    },
    /** wake him: he opens his eyes, yawns, rises out of the lava and stands on his island (then walks if told to) */
    wake() {
      if (st.state === 'sleep') {
        setState('wake');
        play('wake');
        emit('wake');
      }
      return true;
    },
    /** walk to (x, z) (from the lava he wakes first) */
    walkTo(x, z) {
      st.goal = { x, z };
      if (st.state === 'sleep') api.wake();
      else if (st.state !== 'wake') setState('walk');
      return true;
    },
    /** walk his route to the Great Forge and lie down there (the finale) */
    walkToForge() {
      st.goal = 'route';
      st.s = route ? route.nearest(st.x, st.z) : 0;
      if (st.state === 'sleep') api.wake();
      else if (st.state !== 'wake') setState('walk');
      return true;
    },
    /** lie down where he stands (or at the Great Forge's spot: { at: true }) */
    lie(o = {}) {
      if (o.at && lieAt) {
        st.x = lieAt.x;
        st.z = lieAt.z;
        st.h = lieAt.ry ?? st.h;
        st.sunk = 0;
      }
      setState('lie');
      play('lieDown');
      emit('lie');
      return true;
    },
    /** E: a pet (he lies at the forge): eyes shut happily, a rumble, the vent puffs a smoke ring */
    pet() {
      if (st.state !== 'lie') return false;
      play('pet');
      st.pets++;
      emit('pet');
      return true;
    },
    /**
     * the finale's walk scrubbed by time: t seconds since he was told to wake (0 = still asleep, the wake takes about
     * 9.5 s, then he walks at 1 m/s along the route and lies down at its end). Deterministic: the same t, the same
     * frame. Returns the seconds the whole thing takes.
     */
    scrub(t) {
      st.scripted = t;
      return scriptLen();
    },
    release() {
      st.scripted = null;
      st.held = null;
    },
    /** the scripted finale ends: he carries on by himself from where the script left him (waking, walking or lying) */
    goOn() {
      const T = st.scripted;
      st.scripted = null;
      if (T === null || T === undefined || T <= 0) return;
      if (st.state === 'wake') {
        st.goal = 'route';
        st.s = 0;
        st.act = { name: 'wake', t: T, dur: ACTS.wake.dur, data: {} };
      } else if (st.state === 'walk') {
        // (look round 1, FK6) carry on from the script's own arc length: the nearest point on the route can snap to
        // an earlier stretch where the route folds back on itself (the row stair) and the walk stalled there
        st.goal = 'route';
        st.s = route ? clamp((T - ACTS.wake.dur) * WALK, 0, route.len) : 0;
        st.moveK = 1;
      } else if (st.state === 'lie') {
        st.act = null;
        st.w.lie = 1;
        st.w.stand = 0;
      }
    },
    get route() {
      return route;
    },
    /** hold a pose for a still: sleep breathe stir wake yawn stand walk lie pet; pose(null) lets go */
    pose(name, phase = 0.5) {
      st.held = name ? { name, phase } : null;
    },
    place(x, z, h, sunk = null) {
      st.x = x;
      st.z = z;
      if (h !== undefined) st.h = h;
      if (sunk !== null) st.sunk = sunk;
    },
    headPos(out) {
      return point('head', HEADC.x, HEADC.y, HEADC.z, out);
    },
    /** his nose (the dream egg's bubbles rise by it) */
    nosePos(out) {
      return point('head', NOSE.x, NOSE.y, NOSE.z, out);
    },
    /**
     * where the hammer head lies on his shell, in the world (as he is now; asleep he does not move, so read it once),
     * and the shell's outward normal there: { pos, normal } (for quest.js / props)
     */
    hammerSpot(out = { pos: new THREE.Vector3(), normal: new THREE.Vector3() }) {
      // (look round 1) the forges module places the head itself (forges-hammer.js placeHead, from his frame): when it is
      // there, this follows it, so the two never disagree; the normal is the shell's outward way there
      const hp0 = K.modules.forges?.hammerPiece?.('head')?.pos;
      if (hp0 && Number.isFinite(hp0[0])) {
        out.pos.set(hp0[0], hp0[1], hp0[2]);
        out.normal.set(hp0[0] - st.x, hp0[1] - (st.y + 1.3), hp0[2] - st.z).normalize();
        return out;
      }
      if (!drawnOnce) draw(true);
      point('shell', R.hammer.p.x, R.hammer.p.y, R.hammer.p.z, out.pos);
      out.normal.copy(R.hammer.n).applyAxisAngle(_up, st.h);
      return out;
    },
  };
  const scriptLen = () => ACTS.wake.dur + (route ? route.len / WALK : 0) + ACTS.lieDown.dur;

  /** the scripted finale walk at time t (see scrub) */
  function applyScript(T) {
    const wake = ACTS.wake.dur;
    st.act = null;
    st.look.yaw = 0;
    st.look.pitch = 0;
    if (T <= 0) {
      sleepNow();
      st.scripted = T;
      return;
    }
    if (T < wake) {
      st.state = 'wake';
      st.x = home.x;
      st.z = home.z;
      st.h = home.ry ?? 0;
      st.act = { name: 'wake', t: T, dur: wake, data: {} };
      st.w.sleep = 1 - sstep(wake * 0.62, wake * 0.95, T);
      st.w.stand = 1 - st.w.sleep;
      st.w.lie = 0;
      st.sunk = 1 - sstep(wake * 0.45, wake * 0.98, T);
      st.moveK = 0;
      return;
    }
    const walkT = T - wake;
    const L = route ? route.len : 0;
    if (route && walkT < L / WALK) {
      const s = walkT * WALK;
      route.at(s, _o);
      st.x = _o.x;
      st.z = _o.z;
      st.h = route.heading(s, 1.6);
      st.state = 'walk';
      st.moveK = sstep(0, 1.2, walkT) * (1 - sstep(L - 1.2, L, s));
      st.phase = s / STRIDE;
      st.w.stand = 1;
      st.w.sleep = 0;
      st.w.lie = 0;
      st.sunk = clamp(1 - s / 3) * 0;
      return;
    }
    const lt = walkT - L / WALK;
    const k = sstep(0, ACTS.lieDown.dur, lt);
    if (route) {
      route.at(L, _o);
      st.x = _o.x;
      st.z = _o.z;
      const h0 = route.heading(L - 1.6, 1.5);
      st.h = lieAt ? h0 + angDiff(h0, lieAt.ry ?? h0) * sstep(0, 0.6, k) : h0;
    }
    st.state = 'lie';
    st.moveK = 0;
    st.sunk = 0;
    st.w.lie = k;
    st.w.stand = 1 - k;
    st.w.sleep = 0;
    interact.enabled = k > 0.9;
  }

  // ---- the step
  function update(dt) {
    st.time += dt;
    st.t += dt;
    if (st.scripted !== null && st.scripted !== undefined) {
      applyScript(st.scripted);
      st.y = lerp(standY(st.x, st.z, st.h), lavaY(st.x, st.z) - SINK, st.sunk);
    } else if (!st.held) live(dt);
    // the breath (asleep slow and deep, awake quicker); the vent puffs on the breath out
    const per = st.w.sleep > 0.5 ? BREATH : 4.6;
    st.breathT += dt;
    if (st.breathT > per) st.breathT -= per;
    const ph = st.breathT / per;
    if (ph > 0.55 && !st.exhaled) {
      st.exhaled = true;
      ventPuff(st.w.sleep > 0.5 ? 1 : 0.8);
      if (st.w.sleep > 0.5 && st.sunk > 0.5) nosePuff();
    } else if (ph < 0.5) st.exhaled = false;
    // a blink now and then awake
    st.blinkT -= dt;
    if (st.blinkT < 0) {
      st.blink = 0.18;
      st.blinkT = 3 + hash1(Math.floor(st.time * 3)) * 4;
    }
    st.blink = Math.max(0, st.blink - dt);
    // the lava bubble by his nose, asleep in the lava
    if (st.w.sleep > 0.8 && st.sunk > 0.8) {
      st.bubbleT -= dt;
      if (st.bubbleT < 0) {
        st.bubbleT = 4.2 + hash1(Math.floor(st.time)) * 3.5;
        st.bubble = 0.001;
      }
      if (st.bubble > 0) {
        st.bubble += dt / 1.6;
        if (st.bubble >= 1) {
          st.bubble = 0;
          if (inView(rig, st.x, st.z, 10)) {
            fx.sparks(st.bubbleAt.x, lavaY(st.x, st.z) + 0.15, st.bubbleAt.z, 7, 0.9, 0.9, 0.8);
            fx.smoke(st.bubbleAt.x, lavaY(st.x, st.z) + 0.2, st.bubbleAt.z, 1, 0.6);
          }
          world.emit('tortoise', { what: 'bubble', x: st.bubbleAt.x, z: st.bubbleAt.z, source: 'folk' });
        }
      }
    } else st.bubble = 0;
    // lava dripping off him once he has climbed out
    if (st.drip > 0) {
      st.drip -= dt;
      if (inView(rig, st.x, st.z, 10) && fx.rand() < dt * 14 * Math.min(1, st.drip / 3)) {
        const a = fx.rand() * TAU;
        const c = Math.cos(st.h), s = Math.sin(st.h);
        const lx = Math.sin(a) * AX * 1.02, lz = Math.cos(a) * AZ * 1.02;
        const x = st.x + lx * c + lz * s, z = st.z - lx * s + lz * c;
        fx.glow.emit({ x, y: st.y + 1.0, z, vy: -0.2, gravity: 4, drag: 0.2, life: 0.5, size: 1, color: K.COL.SPARK[1 + ((fx.rand() * 3) | 0)], glow: 1.2 });
      }
    }
    // colliders follow him (the shell and the head)
    const c = Math.cos(st.h), s = Math.sin(st.h);
    collider.x = st.x - s * 0.2;
    collider.z = st.z - c * 0.2;
    collider.enabled = st.sunk < 0.9;
    headCollider.x = st.x + s * 3.6;
    headCollider.z = st.z + c * 3.6;
    headCollider.enabled = st.sunk < 0.9;
    interact.pos.set(st.x + s * 2.6, st.y + 1.2, st.z + c * 2.6);
    if (!st.held && st.scripted == null) interact.enabled = st.state === 'lie' && st.w.lie > 0.9;
  }

  function live(dt) {
    const a = st.act;
    if (a) {
      a.t += dt;
      if (a.t >= a.dur) st.act = null;
    }
    const sunkGoal = st.state === 'sleep' || (st.state === 'wake' && a && a.name === 'wake' && a.t < a.dur * 0.45) ? 1 : 0;
    if (st.state === 'sleep') {
      st.w.sleep = Math.min(1, st.w.sleep + dt * 0.5);
      st.w.stand = 1 - st.w.sleep;
      st.w.lie = 0;
      st.moveK = Math.max(0, st.moveK - dt);
    } else if (st.state === 'wake') {
      // rising: the wake act carries him up out of the lava; then he stands (or goes on to his goal)
      const k = a && a.name === 'wake' ? a.t / a.dur : 1;
      st.w.sleep = 1 - sstep(0.62, 0.95, k);
      st.w.stand = 1 - st.w.sleep;
      st.sunk = Math.min(st.sunk, 1 - sstep(0.45, 0.98, k));
      if (k > 0.5 && st.drip <= 0 && k < 0.6) st.drip = 6;
      if (!a) {
        st.sunk = 0;
        setState(st.goal ? 'walk' : 'stand');
      }
    } else if (st.state === 'stand') {
      st.moveK = Math.max(0, st.moveK - dt * 0.8);
      st.w.stand = Math.min(1, st.w.stand + dt);
      st.w.lie = Math.max(0, st.w.lie - dt * 0.4);
      if (st.goal) setState('walk');
    } else if (st.state === 'walk') {
      st.w.stand = 1;
      st.w.lie = Math.max(0, st.w.lie - dt * 0.4);
      st.w.sleep = 0;
      let left = 0;
      if (st.goal === 'route' && route) {
        // along the route by arc length, as the scripted walk goes (look round 1, FK6: steering at a point ahead and
        // reading back the nearest point stalled where the route folds back on itself); a few metres to ease onto it
        // when he starts off the route
        route.at(st.s, _o);
        const off = Math.hypot(_o.x - st.x, _o.z - st.z);
        if (off > 0.4) walkTowards(_o.x, _o.z, WALK, dt);
        else {
          const ease = sstep(0, 1.2, st.t) * clamp((route.len - st.s) / 1.2, 0.3, 1);
          st.s = Math.min(route.len, st.s + WALK * ease * dt);
          route.at(st.s, _o);
          st.x = _o.x;
          st.z = _o.z;
          st.h = turnTo(st.h, route.heading(st.s, 1.6), dt * 1.2);
          st.speed = WALK * ease;
        }
        left = route.len - st.s;
        if (left < 0.05) {
          st.goal = null;
          api.lie({});
        }
      } else if (st.goal && st.goal.x !== undefined) {
        left = walkTowards(st.goal.x, st.goal.z, WALK, dt);
        if (left < 0.4) {
          st.goal = null;
          setState('stand');
        }
      } else setState('stand');
      st.moveK = Math.min(1, st.moveK + dt * 0.8) * clamp(left / 1.2, 0.2, 1);
      st.sunk = Math.max(0, st.sunk - dt * 0.4);
      const ph0 = st.phase;
      st.phase += (st.speed * dt) / STRIDE;
      // footfalls: the front pair at 0 and 0.5 of the cycle
      if (Math.floor(st.phase * 2) !== Math.floor(ph0 * 2)) stepFoot(Math.floor(st.phase * 2) % 2 ? 'F' : 'B');
    } else if (st.state === 'lie') {
      st.moveK = Math.max(0, st.moveK - dt);
      // settling round to face his spot's way as he lies down
      if (lieAt && Math.hypot(st.x - lieAt.x, st.z - lieAt.z) < 1.5) st.h = turnTo(st.h, lieAt.ry ?? st.h, dt * 0.35);
      const k = a && a.name === 'lieDown' ? sstep(0, 1, a.t / a.dur) : 1;
      st.w.lie = Math.max(st.w.lie, k);
      st.w.stand = 1 - st.w.lie;
      st.w.sleep = 0;
      st.sunk = 0;
      // the pet: a smoke ring from the vent at 1.1 s
      if (a && a.name === 'pet' && a.t >= 1.1 && !a.data.ring) {
        a.data.ring = true;
        point('shell', R.throat.x, R.throat.y + 0.2, R.throat.z, tmp);
        fx.ring(tmp.x, tmp.y, tmp.z, 0.3, 16);
        emit('ring');
      }
    }
    if (sunkGoal && st.state === 'sleep') st.sunk = 1;
    // the height: half sunk in the lava, or on the ground (the lowest of his feet's ground, so he never floats)
    const gy = standY(st.x, st.z, st.h);
    const ly = lavaY(st.x, st.z);
    st.y = lerp(gy, ly - SINK, st.sunk);
    // the look: at the smith when he is near and awake, else ahead; asleep a little towards the smith while stirring
    const awake = 1 - st.w.sleep;
    st.lookGoal.yaw = 0;
    st.lookGoal.pitch = 0;
    if (smith.has && awake > 0.5 && st.moveK < 0.3) {
      const d = smith.dist(st.x, st.z);
      if (d < 14) {
        st.lookGoal.yaw = clamp(angDiff(st.h, headingTo(smith.pos.x - st.x, smith.pos.z - st.z)), -0.6, 0.6);
        st.lookGoal.pitch = clamp((smith.pos.y - st.y - 1.4) / 6, -0.25, 0.2);
      }
    }
    st.look.yaw += (st.lookGoal.yaw - st.look.yaw) * Math.min(1, dt * 1.2);
    st.look.pitch += (st.lookGoal.pitch - st.look.pitch) * Math.min(1, dt * 1.2);
    // a slam close by while he sleeps: he stirs (never more than once in 12 s)
    if (st.state === 'sleep' && smith.slamT < dt * 1.5 && smith.dist(st.x, st.z) < 12 && !(st.act && st.act.name === 'stir')) {
      if (!st.slamStir || st.time - st.slamStir > 12) {
        st.slamStir = st.time;
        play('stir');
        emit('stir');
      }
    }
  }

  // ---- the pose
  function buildPose(P) {
    P.clear();
    const w = st.w, t = st.time;
    const per = w.sleep > 0.5 ? BREATH : 4.6;
    const br = Math.sin((st.breathT / per) * TAU);
    const a = st.act;
    // the eyes: shut asleep (half while stirring), half by default awake (heavy lids, kind), open when looking at you
    let eyeL = w.sleep > 0.5 ? 0 : 2, eyeR = eyeL;
    // lying by the forge: content, heavy-lidded
    if (w.lie > 0.5) eyeL = eyeR = 1;
    if (a && a.name === 'stir') {
      const o = keys(a.t, [0, 0, 1.0, 0, 1.6, 1, 4.4, 1, 5.0, 0]);
      eyeL = o > 0.5 ? 1 : 0;
    }
    if (a && a.name === 'wake') {
      eyeL = eyeR = a.t < 0.8 ? 0 : a.t < 1.4 ? 1 : a.t < 3.4 ? 2 : a.t < 4.6 && a.t > 4.3 ? 0 : 1;
    }
    if (a && a.name === 'pet' && a.t > 0.5 && a.t < 2.8) eyeL = eyeR = 0;
    if (w.sleep < 0.5 && st.blink > 0) eyeL = eyeR = 0;
    st.eyeL = eyeL;
    st.eyeR = eyeR;

    // standing (the bind) breathing
    P.s(B.shell, 1 + 0.006 * br, 1 + 0.012 * br, 1 + 0.006 * br);
    P.r(B.head, -0.04 * br * (1 - w.sleep), 0, 0);
    // asleep half sunk: neck out, his big head resting on the islet's shore (chin down, a little turned to the view),
    // his near (right) foreleg stretched out over the lava with its plate scales showing, the far one and the hind
    // legs tucked under; a slow deep breath (look round 1: the first build drew his head in under the rim)
    if (w.sleep > 1e-3) {
      const k = w.sleep;
      P.t(B.neck, 0, SLEEP.neckY, SLEEP.neckZ, k);
      P.r(B.neck, SLEEP.neckP, 0, 0, k);
      P.r(B.head, SLEEP.headP + 0.03 * br, SLEEP.headYaw, SLEEP.headRoll, k);
      P.r(B.legFL, -0.5, 0, -0.5, k);
      P.r(B.footFL, 0.9, 0, 0, k);
      P.t(B.legFR, SLEEP.legX, SLEEP.legY, SLEEP.legZ, k);
      P.r(B.legFR, SLEEP.legP, SLEEP.legYaw, SLEEP.legRoll, k);
      P.r(B.footFR, SLEEP.footP, 0, 0, k);
      for (const s of ['L', 'R']) {
        const sd = s === 'L' ? 1 : -1;
        P.r(B['legB' + s], 0.6, 0, -0.4 * sd, k);
        P.r(B['footB' + s], -0.6, 0, 0, k);
      }
      P.r(B.tail, 0.3, 0.3, 0, k);
      P.s(B.shell, 1 + 0.006 * br, 1 + 0.012 * br, 1 + 0.006 * br, k);
    }
    // lying by the forge: plastron down, legs splayed flat, neck long and head on the ground, eyes half shut
    if (w.lie > 1e-3) {
      const k = w.lie;
      P.t(B.body, 0, -0.78, 0, k);
      P.r(B.body, 0.02, 0, 0, k);
      for (const s of ['L', 'R']) {
        const sd = s === 'L' ? 1 : -1;
        P.r(B['legF' + s], -1.0, 0.25 * sd, 0.75 * sd, k);
        P.r(B['footF' + s], 0.5, 0, -0.25 * sd, k);
        P.r(B['legB' + s], 1.05, -0.2 * sd, 0.6 * sd, k);
        P.r(B['footB' + s], -0.4, 0, -0.2 * sd, k);
      }
      P.t(B.neck, 0, -0.05, 0.12, k);
      P.r(B.neck, 0.36, 0, 0, k);
      P.r(B.head, -0.22 + 0.025 * br, 0, 0.05, k);
      P.r(B.tail, 0.25, -0.35, 0, k);
    }
    // walking: diagonal pairs (front left with back right), heavy slow steps, the shell rolling, the head nodding
    const m = st.moveK * w.stand;
    if (m > 1e-3) {
      const ph = st.phase * TAU;
      for (const [s, off] of [['L', 0], ['R', Math.PI]]) {
        const f = ph + off, b = ph + off + Math.PI;
        const sd = s === 'L' ? 1 : -1;
        P.r(B['legF' + s], -0.38 * Math.cos(f) * m, 0, 0.05 * sd * m);
        P.r(B['footF' + s], (0.38 * Math.cos(f) + 0.45 * Math.max(0, Math.sin(f))) * m, 0, 0);
        P.t(B['legF' + s], 0, 0.14 * Math.max(0, Math.sin(f)) * m, 0);
        P.r(B['legB' + s], -0.34 * Math.cos(b) * m, 0, 0.05 * sd * m);
        P.r(B['footB' + s], (0.34 * Math.cos(b) - 0.3 * Math.max(0, Math.sin(b))) * m, 0, 0);
        P.t(B['legB' + s], 0, 0.12 * Math.max(0, Math.sin(b)) * m, 0);
      }
      P.t(B.body, 0, 0.06 * Math.cos(ph * 2) * m, 0);
      P.r(B.body, 0.015 * Math.sin(ph * 2) * m, 0.03 * Math.sin(ph) * m, 0.035 * Math.sin(ph) * m);
      P.r(B.neck, -0.06 * m + 0.05 * Math.sin(ph * 2 + 0.6) * m, -0.04 * Math.sin(ph) * m, 0);
      P.r(B.head, 0.05 * Math.sin(ph * 2 + 1.2) * m, 0, -0.03 * Math.sin(ph) * m);
      P.r(B.tail, 0, 0.2 * Math.sin(ph) * m, 0);
    }
    // acts
    if (a) {
      const T = a.t, d = a.dur;
      const e = sstep(0, 0.6, T) * (1 - sstep(d - 0.8, d, T));
      if (a.name === 'stir') {
        // the head comes up off the lava, turns a little, mumbles three times, sinks back
        const up = keys(T, [0, 0, 1.2, 1, 4.6, 1, 6.2, 0]);
        P.r(B.neck, -0.28 * up, 0.08 * up, 0);
        P.r(B.head, -0.12 * up, 0.15 * up, -0.05 * up);
        const mum = Math.max(0, Math.sin((T - 1.8) * 9)) * sstep(1.8, 2.0, T) * (1 - sstep(3.6, 3.8, T));
        P.r(B.jaw, 0.16 * mum, 0, 0);
      } else if (a.name === 'wake') {
        // eyes open, the head up high (a blink), a big yawn, then up out of the lava, shaking a little
        const up = keys(T, [0, 0, 1.4, 1, 8.5, 1, 9.5, 0.4]);
        P.r(B.neck, -0.45 * up, 0, 0);
        P.r(B.head, -0.15 * up, 0.1 * Math.sin(T * 0.9) * up, 0);
        const yawn = keys(T, [2.0, 0, 2.6, 1, 3.6, 1, 4.2, 0]);
        P.r(B.jaw, 0.55 * yawn, 0, 0);
        P.r(B.head, -0.25 * yawn, 0, 0);
        // the rise: legs push down, the body lifts (st.sunk carries the height)
        const rise = sstep(4.2, 9.2, T);
        const shake = Math.sin(T * 13) * sstep(6.5, 7, T) * (1 - sstep(7.6, 8, T));
        P.r(B.body, 0.04 * rise * (1 - rise) * 4, 0, 0.025 * shake);
      } else if (a.name === 'pet') {
        // eyes shut, the head lifts and leans into it, a happy rumble (the vent's ring at 1.1 s, in live)
        P.r(B.neck, -0.16 * e, 0, 0);
        P.r(B.head, -0.14 * e, 0, 0.1 * e * Math.sin(T * 2));
      } else if (a.name === 'lieDown') {
        // (the posture weight carries it; a long sigh)
        P.r(B.head, -0.08 * e, 0, 0);
      }
    }
    // the look
    const awake = 1 - w.sleep;
    P.r(B.neck, 0, st.look.yaw * 0.5 * awake, 0);
    P.r(B.head, -st.look.pitch * awake, st.look.yaw * 0.5 * awake, 0);
  }

  // held poses for stills
  function applyHeld(h) {
    const n = h.name, ph = clamp(h.phase ?? 0.5);
    st.act = null;
    st.w.sleep = ['sleep', 'breathe', 'stir'].includes(n) ? 1 : 0;
    st.w.lie = n === 'lie' || n === 'pet' ? 1 : 0;
    st.w.stand = 1 - st.w.sleep - st.w.lie;
    st.moveK = n === 'walk' ? 1 : 0;
    st.phase = ph;
    st.sunk = st.w.sleep > 0.5 ? 1 : 0;
    st.breathT = ph * (st.w.sleep > 0.5 ? BREATH : 4.6);
    if (n === 'stir') st.act = { name: 'stir', t: ph * ACTS.stir.dur, dur: ACTS.stir.dur, data: {} };
    if (n === 'wake') {
      st.act = { name: 'wake', t: ph * ACTS.wake.dur, dur: ACTS.wake.dur, data: {} };
      st.w.sleep = 1 - sstep(0.62, 0.95, ph);
      st.w.stand = 1 - st.w.sleep;
      st.sunk = 1 - sstep(0.45, 0.98, ph);
    }
    if (n === 'yawn') st.act = { name: 'wake', t: 3.0, dur: ACTS.wake.dur, data: {} };
    if (n === 'pet') st.act = { name: 'pet', t: ph * ACTS.pet.dur, dur: ACTS.pet.dur, data: { ring: true } };
    const gy = standY(st.x, st.z, st.h), ly = lavaY(st.x, st.z);
    st.y = lerp(gy, ly - SINK, st.sunk);
  }

  // ---- drawing (in post)
  let glowK = 1;
  let drawnOnce = false;
  const _up = new THREE.Vector3(0, 1, 0);
  function draw(force = false) {
    const vis = force || inView(rig, st.x, st.z, 14);
    drawnOnce = drawnOnce || vis;
    R.group.visible = vis;
    if (!vis) {
      pool.move(st.x, st.z, st.h, undefined, 0);
      bubble.visible = false;
      faceDots.begin();
      faceDots.end();
      return;
    }
    if (st.held) applyHeld(st.held);
    for (const s of ['L', 'R']) {
      const e = s === 'L' ? st.eyeL : st.eyeR;
      R.show('lidOpen' + s, e === 2);
      R.show('lidHalf' + s, e === 1);
      R.show('lidShut' + s, e === 0);
      R.show('glint' + s, e > 0);
    }
    buildPose(pose);
    // the eyes as the pose made them (held poses set them inside buildPose)
    for (const s of ['L', 'R']) {
      const e = s === 'L' ? st.eyeL : st.eyeR;
      R.show('lidOpen' + s, e === 2);
      R.show('lidHalf' + s, e === 1);
      R.show('lidShut' + s, e === 0);
      R.show('glint' + s, e > 0 && cond.day >= 0.4);
    }
    R.apply(pose);
    for (const m of R.shellMeshes) m.matrix.fromArray(R.K, B.shell * 16);
    tmp.set(st.x, st.y, st.z);
    snapToPixels(rig, tmp, snapped);
    R.group.position.copy(snapped);
    R.group.rotation.y = st.h;
    R.group.updateMatrixWorld(true);
    // the seams breathe: brighter on the breath in, brighter at night and in the fire blizzard; a little dimmer when he
    // is cooling off out of the lava (the glow comes back as he warms by the forge)
    const per = st.w.sleep > 0.5 ? BREATH : 4.6;
    const br = 0.5 + 0.5 * Math.sin((st.breathT / per) * TAU);
    const goal = (0.85 + 0.25 * br) * (1 + 0.1 * (1 - cond.day) + 0.2 * cond.blizzard);
    glowK += (goal - glowK) * 0.2;
    M.glow.uniforms.uEmissive.value.set(1.5 * glowK, 0.52 * glowK, 0.12 * glowK);
    // (look round 1: a lighter bloom, so the seams stay lines and the plates between them stay black rock at night)
    M.glow.uniforms.uGlow.value = (0.11 + 0.07 * (1 - cond.day)) * glowK;
    // the pool under him on the ground (none in the lava)
    pool.rx = 2.5 + 0.5 * st.w.lie;
    pool.rz = 3.2 + 0.4 * st.w.lie;
    pool.move(st.x - Math.sin(st.h) * 0.2, st.z - Math.cos(st.h) * 0.2, st.h, undefined, st.sunk > 0.5 ? 0 : 1);
    // the bubble by his nose
    if (st.bubble > 0) {
      point('head', CHIN.x, CHIN.y, CHIN.z, tmp);
      if (st.bubble < 0.05) {
        st.bubbleAt.x = tmp.x;
        st.bubbleAt.z = tmp.z;
      }
      const k = Math.sin(st.bubble * Math.PI * 0.5) * 0.24 + 0.04;
      bubble.position.set(st.bubbleAt.x, lavaY(st.x, st.z) - 0.02, st.bubbleAt.z);
      bubble.scale.set(k, k * 0.85, k);
      bubble.visible = true;
    } else bubble.visible = false;
    // the lava's light on his face (night, in the lava)
    if (faceLight) {
      const k = st.sunk * (1 - 0.6 * st.w.stand);
      faceLight.on = k > 0.05;
      if (faceLight.on) {
        point('head', CHIN.x, CHIN.y, CHIN.z, tmp);
        const f = st.h + st.look.yaw;
        // (look round 2, R2-FK3: from below, the lava's glow under his chin and cheeks, out a little to the side the
        // default view sees, so his face is underlit warm rather than lit from above)
        const ly = Math.min(tmp.y - 0.25, lavaY(st.x, st.z) + 0.12);
        faceLight.pos.set(tmp.x + Math.sin(f) * 0.95 + 0.45, ly, tmp.z + Math.cos(f) * 0.95 + 0.45);
        faceLight.radius = 4.4;
        faceLight.intensity = 5.2 * k;
      }
    }
    drawFace();
    // the snore bubble: swells on the breath out, shrinks on the breath in (asleep, not stirring)
    const asleep = st.w.sleep > 0.8 && st.sunk > 0.5 && !(st.act && st.act.name !== 'sleep');
    const bph = st.breathT / per;
    // (look round 3, R3-FK1: never quite gone while he sleeps, so a held still always shows the snore in front)
    const sk = asleep ? 0.08 + 0.17 * Math.sin(clamp((bph - 0.35) / 0.65) * Math.PI) ** 0.8 : 0;
    snore.visible = sk > 0.06;
    const nightB = cond.day < 0.4;
    if (nightB !== snoreNight) {
      snoreNight = nightB;
      setRamps(snoreMat, nightB ? 'tortBubbleNight' : 'tortBubble');
      // (R3-FK1) his skin by night is the lava's warm underlight, not the night's grey-violet
      setRamps(M.skin, nightB ? 'tortSkinNight' : 'tortSkin', nightB ? 'tortPaleNight' : 'tortPale');
    }
    if (snore.visible) {
      point('head', SNORE.x, SNORE.y, SNORE.z, tmp);
      snore.position.copy(tmp);
      snore.scale.set(sk, sk * 0.94, sk);
    }
  }

  // ---- the face's pixel lines (R2-FK3)
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _hc = new THREE.Vector3(), _ec = new THREE.Vector3();
  /** a polyline on bone b (bind-space points) as a crisp line of art pixels, pulled a little towards the camera */
  function pixLine(b, pts, col, px, edgeCol = null) {
    const cam = rig.forward, Rt = rig.right, Up = rig.up, ppu = rig.ppu;
    const pull = 0.05;
    for (let i = 0; i < pts.length - 1; i++) {
      point(b, pts[i].x, pts[i].y, pts[i].z, _a);
      point(b, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z, _b);
      const dx = _b.x - _a.x, dy = _b.y - _a.y, dz = _b.z - _a.z;
      const sx = (dx * Rt.x + dy * Rt.y + dz * Rt.z) * ppu, sy = (dx * Up.x + dy * Up.y + dz * Up.z) * ppu;
      const sl = Math.hypot(sx, sy);
      if (!Number.isFinite(sl) || sl > 400) continue;
      const n = Math.max(1, Math.ceil(sl * 1.5));
      for (let j = 0; j <= n; j++) {
        if (j === n && i < pts.length - 2) continue;
        const t = j / n;
        const x = _a.x + dx * t - cam.x * pull, y = _a.y + dy * t - cam.y * pull, z = _a.z + dz * t - cam.z * pull;
        faceDots.add(x, y, z, px, 0, col, 0);
        // a warm pixel under the line (the lava's light on the cheek under the lid), at night
        if (edgeCol) faceDots.add(x - Up.x / ppu, y - Up.y / ppu, z - Up.z / ppu, 1, 0, edgeCol, 0.15);
      }
    }
  }
  function drawFace() {
    faceDots.begin();
    const ppu = rig.ppu;
    if (ppu >= 9 && R.group.visible) {
      const cam = rig.forward;
      const night = cond.day < 0.4;
      const px = ppu >= 44 ? 2 : 1;
      point('head', HEADC.x, HEADC.y, HEADC.z, _hc);
      for (const s of ['L', 'R']) {
        const e = s === 'L' ? st.eyeL : st.eyeR;
        const E = FACE_LINES['eye' + s];
        if (!E) continue;
        point('head', E.c.x, E.c.y, E.c.z, _ec);
        // the eye's side faces the camera (else the head hides it)
        const fx = _ec.x - _hc.x, fy = _ec.y - _hc.y, fz = _ec.z - _hc.z, fl = Math.hypot(fx, fy, fz) || 1;
        if (-(fx * cam.x + fy * cam.y + fz * cam.z) / fl < -0.3) continue;
        const lineP = e === 0 ? FACE_LINES['lidShut' + s] : e === 1 ? FACE_LINES['lidHalf' + s] : null;
        if (lineP) pixLine('lid' + s, lineP, LINE, px, night && e === 0 ? UNDER : null);
        // the glint of an open eye: warm at night (the lava in it), the model's own pale one by day
        if (e > 0 && night) faceDots.add(_ec.x - cam.x * 0.08 + rig.up.x * 0.03, _ec.y - cam.y * 0.08 + rig.up.y * 0.03, _ec.z - cam.z * 0.08 + rig.up.z * 0.03, px, 0, GLINT, 1.0);
      }
      // (R3-FK1) the beak line as dark as the lids' at night, where the warm skin round it lets it read
      if (FACE_LINES.mouth) pixLine('head', FACE_LINES.mouth, night ? LINE : LINE_SOFT, 1);
    }
    faceDots.end();
  }

  sleepNow();
  return { api, update, draw, R, M };
}
