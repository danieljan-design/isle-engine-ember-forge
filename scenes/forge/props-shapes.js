import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { A, at, box, boxC, cyl, cone, blob, rock, tube, vary, flat, lathe, beam, pole, litTop } from '../homestead/props-shapes.js';

// Ember Forge's prop shapes. Each adder takes a builder, the materials (props-mat.js) and a parent matrix P (prop
// space: +y up, front +z unless noted) and adds its parts. Sizes in metres at the island's chunky toy scale; thin
// parts are at least about 0.05 m so they hold up at the play zoom. The general helpers (A, at, box, beam, pole,
// lathe, litTop...) come read only from Homestead's props-shapes.js.
//
// The town has stood cold for years: soot runs darker towards the tops of things (vary), iron goes to rust in
// patches (the metal pair's second ramp), and the settled ash dust is the materials' own cover.

const TAU = Math.PI * 2;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** a hoop: an open cylinder band (r at height y, h tall) */
const hoop = (r, y, h, seg = 12) => new THREE.CylinderGeometry(r, r, h, seg, 1, true).translate(0, y, 0);
/** a small rivet head */
const rivet = (s = 0.045) => litTop(box(s, s * 0.6, s), 0.25);

// ---- barrels, crates, buckets, tubs ------------------------------------------------------------------------------

/** a wooden barrel with iron hoops (0.8 m at s 1); kind: 'lid' (closed), 'open' (cold ash in it), 'tar' (a black
 *  crust); soot darkens its upper staves, a hoop or two gone to rust */
export function barrel(b, M, P, s = 1, kind = 'lid', seed = 1) {
  const rng = new Rng(seed);
  const prof = [[0.21, 0], [0.245, 0.02], [0.272, 0.15], [0.292, 0.32], [0.298, 0.41], [0.292, 0.5], [0.272, 0.67], [0.245, 0.79], [0.225, 0.81]];
  // staves in two bands: the lower plain, the upper sootier
  const lo = prof.slice(0, 5), hi = prof.slice(4);
  b.add(vary(lathe(lo.map(([r, y]) => [r * s, y * s]), 11), rng.float(-0.05, 0.04)), M.board, P);
  b.add(vary(lathe(hi.map(([r, y]) => [r * s, y * s]), 11), -0.12), M.board, P);
  for (const [y, k] of [[0.1, 0.276], [0.36, 0.3], [0.7, 0.28]]) {
    b.add(hoop((k + 0.004) * s, y * s, 0.05 * s, 11), rng.chance(0.45) ? M.rust : M.iron, P);
  }
  if (kind === 'lid') {
    b.add(vary(cyl(0.228 * s, 0.228 * s, 0.03 * s, 11), -0.06), M.boardDark, A(P, 0, 0.775 * s, 0));
    b.add(boxC(0.36 * s, 0.035 * s, 0.05 * s), M.boardDark, A(P, 0, 0.82 * s, 0, rng.float(0, 3)));
  } else {
    // open: a rim inside and what lies in it (cold grey ash, or a black tar crust)
    b.add(hoop(0.205 * s, 0.77 * s, 0.06 * s, 11), M.boardDark, P);
    b.add(blob(0.2 * s, { detail: 1, lump: 0.2, seed, squash: 0.25 }), kind === 'tar' ? M.coal : M.ash, A(P, 0, 0.72 * s, 0));
  }
}

/** a planked crate with corner battens and iron straps (w x h x d); fill: null | 'coal' | 'ore' | 'bars' (open top) */
export function crate(b, M, P, w = 0.56, h = 0.46, d = 0.5, fill = null, seed = 2) {
  const rng = new Rng(seed);
  const t = 0.055;
  // the four walls of planks (two boards a side, a seam between), a floor
  for (const sz of [-1, 1]) b.add(vary(box(w - 0.02, h - 0.02, 0.04), rng.float(-0.08, 0.02)), M.board, A(P, 0, 0.01, sz * (d / 2 - 0.02)));
  for (const sx of [-1, 1]) b.add(vary(box(0.04, h - 0.02, d - 0.06), rng.float(-0.1, 0.0)), M.board, A(P, sx * (w / 2 - 0.02), 0.01, 0));
  b.add(box(w - 0.04, 0.04, d - 0.04), M.boardDark, A(P, 0, 0.02, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(litTop(box(t, h + 0.01, t), 0.18), M.timber, A(P, sx * (w / 2 - t / 2 + 0.012), 0, sz * (d / 2 - t / 2 + 0.012)));
  // iron straps round the middle
  b.add(hoopBox(w + 0.03, d + 0.03, 0.04), rng.chance(0.5) ? M.rust : M.iron, A(P, 0, h * 0.55, 0));
  if (!fill) {
    b.add(vary(box(w - 0.02, 0.035, d - 0.02), -0.08), M.boardDark, A(P, 0, h - 0.025, 0));
    b.add(litTop(boxC(w + 0.02, 0.04, 0.06), 0.15), M.timber, A(P, 0, h + 0.015, 0, 0.02));
  } else if (fill === 'bars') {
    for (let i = 0; i < 5; i++) b.add(litTop(boxC(0.05, 0.05, d + 0.25), 0.2), i % 2 ? M.rust : M.iron, A(P, -w / 2 + 0.1 + i * (w - 0.2) / 4, h - 0.02 + (i % 2) * 0.03, rng.float(-0.06, 0.06), rng.float(-0.06, 0.06)));
  } else {
    const mat = fill === 'ore' ? M.ore : M.coal;
    for (let i = 0; i < 7; i++) b.add(rock(rng.float(0.07, 0.11), seed * 11 + i, 0.75), mat, A(P, rng.float(-w / 2 + 0.12, w / 2 - 0.12), h - 0.06 + rng.float(0, 0.05), rng.float(-d / 2 + 0.12, d / 2 - 0.12), rng.float(0, 3)));
    b.add(box(w - 0.08, 0.03, d - 0.08), mat, A(P, 0, h - 0.1, 0));
  }
}

/** a rectangular open band (a strap round a crate) */
function hoopBox(w, d, h) {
  const g = [];
  for (const sz of [-1, 1]) g.push(boxC(w, h, 0.02).translate(0, 0, sz * d / 2));
  for (const sx of [-1, 1]) g.push(boxC(0.02, h, d).translate(sx * w / 2, 0, 0));
  const out = new THREE.BufferGeometry();
  const merged = g.map((x) => x.toNonIndexed());
  const pos = [], nor = [];
  for (const m of merged) {
    pos.push(...m.attributes.position.array);
    nor.push(...m.attributes.normal.array);
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

/** an iron bucket with a bail (0.3 m at s 1); fill: null | 'coal' | 'ash' | 'water' (water: cold dark slurry) */
export function bucket(b, M, P, s = 1, fill = null, seed = 3) {
  const rng = new Rng(seed);
  b.add(lathe([[0.0, 0.0], [0.12, 0.0], [0.15, 0.27], [0.16, 0.285], [0.14, 0.285], [0.115, 0.025], [0.0, 0.025]].map(([r, y]) => [r * s, y * s]), 10), rng.chance(0.5) ? M.rust : M.iron, P);
  b.add(hoop(0.145 * s, 0.17 * s, 0.03 * s, 10), M.iron, P);
  const up = rng.chance(0.5);
  const bail = up
    ? [V3(-0.155 * s, 0.26 * s, 0), V3(-0.11 * s, 0.43 * s, 0), V3(0.11 * s, 0.43 * s, 0), V3(0.155 * s, 0.26 * s, 0)]
    : [V3(-0.155 * s, 0.26 * s, 0), V3(-0.1 * s, 0.29 * s, 0.14 * s), V3(0.1 * s, 0.29 * s, 0.15 * s), V3(0.155 * s, 0.26 * s, 0)];
  b.add(tube(bail, 0.016, 4), M.iron, P);
  if (fill) {
    const mat = fill === 'coal' ? M.coal : fill === 'water' ? M.slag : M.ash;
    b.add(blob(0.13 * s, { detail: 0, seed, squash: 0.25 }), mat, A(P, 0, 0.25 * s, 0));
  }
}

/** a low wooden tub (a sawn half barrel, 0.9 m across), with a cold slurry in it */
export function tub(b, M, P, s = 1, seed = 4) {
  const rng = new Rng(seed);
  b.add(lathe([[0.4, 0], [0.43, 0.04], [0.46, 0.2], [0.47, 0.36], [0.44, 0.36], [0.43, 0.06], [0, 0.06]].map(([r, y]) => [r * s, y * s]), 14), M.board, P);
  for (const y of [0.08, 0.28]) b.add(hoop((y < 0.1 ? 0.438 : 0.466) * s, y * s, 0.05 * s, 14), rng.chance(0.5) ? M.rust : M.iron, P);
  b.add(cyl(0.43 * s, 0.43 * s, 0.02, 14), M.slag, A(P, 0, 0.28 * s, 0));
  for (const sx of [-1, 1]) b.add(boxC(0.06 * s, 0.05 * s, 0.14 * s), M.timber, A(P, sx * 0.47 * s, 0.33 * s, 0));
}

/** a sack (coal, grain), tied at the neck */
export function sack(b, M, P, s = 1, slump = 0) {
  const prof = [[0.0, 0], [0.18, 0.01], [0.215, 0.1], [0.21, 0.27], [0.17, 0.38], [0.08, 0.45], [0.065, 0.48], [0.09, 0.54], [0.06, 0.58], [0.0, 0.58]];
  const g = lathe(prof.map(([r, y]) => [r * s, y * s * (1 - slump * 0.35)]), 8);
  b.add(g, M.sack, A(P, 0, 0, 0, 0, 1, slump * 0.25, 0));
  b.add(cyl(0.075 * s, 0.075 * s, 0.035 * s, 8), M.rope, A(P, 0, 0.45 * s * (1 - slump * 0.35), 0, 0, 1, slump * 0.25, 0));
}

// ---- heaps: coal, ore (with glints), slag -----------------------------------------------------------------------

/**
 * a heap of lumps (coal or ore) about r across and h high: a squat core under many faceted lumps. Returns the points
 * on its surface where an ore heap glints ([x, y, z] in prop space; for the glint sparkles).
 */
export function heap(b, M, P, r = 1.2, h = 0.75, mat = M.coal, seed = 7, n = 0) {
  const rng = new Rng(seed);
  b.add(blob(r * 0.95, { detail: 2, lump: 0.22, seed, squash: (h / r) * 0.95 }), mat, A(P, 0, -h * 0.1, 0));
  const lumps = n || Math.round(14 + r * 16);
  const glints = [];
  for (let i = 0; i < lumps; i++) {
    const a = rng.float(0, TAU);
    const u = Math.sqrt(rng.next());
    const rr = u * r * 0.95;
    // on the core's surface (a squashed dome)
    const y = Math.max(0.02, h * (1 - u * u) * 0.92 - 0.04);
    const s = rng.float(0.07, 0.15) * (1 - u * 0.35);
    b.add(vary(rock(s, seed * 31 + i, 0.75), rng.float(-0.1, 0.1)), mat, A(P, Math.cos(a) * rr, y, Math.sin(a) * rr, rng.float(0, 6)));
    if (rng.chance(0.4)) glints.push([Math.cos(a) * rr, y + s * 0.7, Math.sin(a) * rr]);
  }
  // a skirt of loose lumps on the ground round it
  for (let i = 0; i < Math.round(8 + r * 6); i++) {
    const a = rng.float(0, TAU), rr = r * rng.float(0.95, 1.4);
    b.add(rock(rng.float(0.05, 0.1), seed * 37 + i, 0.7), mat, A(P, Math.cos(a) * rr, 0.01, Math.sin(a) * rr, rng.float(0, 6)));
  }
  return glints;
}

/** a pile of slag: dark glassy chunks, some with a rusty skin, and cold clinker */
export function slagPile(b, M, P, r = 0.9, seed = 9) {
  const rng = new Rng(seed);
  b.add(blob(r * 0.85, { detail: 1, lump: 0.32, seed, squash: 0.4 }), M.slag, A(P, 0, -0.06, 0));
  for (let i = 0; i < Math.round(10 + r * 10); i++) {
    const a = rng.float(0, TAU), u = Math.sqrt(rng.next()), rr = u * r;
    const s = rng.float(0.08, 0.2) * (1 - u * 0.4);
    const mat = rng.chance(0.2) ? M.rust : rng.chance(0.3) ? M.cold : M.slag;
    b.add(vary(rock(s, seed * 17 + i, 0.6), rng.float(-0.08, 0.12)), mat, A(P, Math.cos(a) * rr, r * 0.32 * (1 - u * u), Math.sin(a) * rr, rng.float(0, 6)));
  }
}

// ---- tools -------------------------------------------------------------------------------------------------------

/** a forge hammer: handle along +y (head at the top), head across x */
export function hammer(b, M, P, s = 1) {
  b.add(boxC(0.045 * s, 0.5 * s, 0.045 * s), M.timber, A(P, 0, 0.25 * s, 0));
  b.add(litTop(boxC(0.2 * s, 0.08 * s, 0.08 * s), 0.2), M.iron, A(P, 0.02 * s, 0.5 * s, 0));
}
/** tongs: two long arms along +y, the jaws at the bottom */
export function tongs(b, M, P, s = 1) {
  b.add(beam([-0.04 * s, 0.6 * s, 0], [0.02 * s, 0.08 * s, 0], 0.03, 0.03), M.iron, P);
  b.add(beam([0.04 * s, 0.6 * s, 0], [-0.02 * s, 0.08 * s, 0], 0.03, 0.03), M.iron, P);
  b.add(boxC(0.1 * s, 0.035 * s, 0.035 * s), M.rust, A(P, 0, 0.06 * s, 0));
  b.add(blob(0.025, { detail: 0 }), M.iron, A(P, 0, 0.12 * s, 0));
}
/** a file or a poker: a thin bar with a handle */
export function file(b, M, P, s = 1, poker = false) {
  b.add(boxC(0.04 * s, 0.14 * s, 0.04 * s), M.timber, A(P, 0, 0.53 * s, 0));
  b.add(boxC(0.035 * s, 0.46 * s, 0.025 * s), poker ? M.rust : M.iron, A(P, 0, 0.23 * s, 0));
  if (poker) b.add(boxC(0.09 * s, 0.03 * s, 0.03 * s), M.rust, A(P, 0.03 * s, 0.01 * s, 0));
}
/** a pickaxe lying or leaning: handle along +y, head across x at the top */
export function pickaxe(b, M, P) {
  b.add(boxC(0.05, 0.85, 0.05), M.timber, A(P, 0, 0.42, 0));
  b.add(beam([-0.32, 0.8, 0], [0, 0.88, 0], 0.05, 0.06), M.iron, P);
  b.add(beam([0, 0.88, 0], [0.32, 0.8, 0], 0.05, 0.06), M.iron, P);
}
/** a coal shovel: handle along +y, the blade at the bottom */
export function shovel(b, M, P) {
  b.add(boxC(0.045, 0.95, 0.045), M.timber, A(P, 0, 0.72, 0));
  b.add(boxC(0.16, 0.04, 0.04), M.timber, A(P, 0, 1.2, 0));
  b.add(vary(boxC(0.3, 0.32, 0.03), -0.04), M.iron, A(P, 0, 0.16, 0, 0, 1, 0.15));
  b.add(boxC(0.06, 0.12, 0.05), M.rust, A(P, 0, 0.34, 0.02));
}

/**
 * a tool rack: two posts and two rails along x (len), front +z, with hammers, tongs, files and a poker hanging off
 * its pegs; wall: true leaves off the legs' back braces (it stands against a wall)
 */
export function toolRack(b, M, P, len = 1.4, seed = 5) {
  const rng = new Rng(seed);
  for (const sx of [-1, 1]) {
    b.add(litTop(box(0.09, 1.55, 0.09), 0.16), M.timber, A(P, sx * len / 2, -0.05, 0));
    b.add(box(0.2, 0.06, 0.32), M.timber, A(P, sx * len / 2, -0.02, 0));
  }
  b.add(litTop(boxC(len + 0.16, 0.08, 0.07), 0.18), M.weathered, A(P, 0, 1.36, 0.04));
  b.add(litTop(boxC(len + 0.16, 0.08, 0.07), 0.18), M.weathered, A(P, 0, 0.55, 0.04));
  // pegs, and what hangs on them
  const n = Math.max(3, Math.round(len / 0.24));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + 0.16 + (i * (len - 0.32)) / (n - 1);
    b.add(boxC(0.03, 0.03, 0.1), M.iron, A(P, x, 1.36, 0.11));
    const k = rng.int(0, 4);
    const T = A(P, x, 1.36 - (k === 0 ? 0.55 : 0.66), 0.12, 0, 1, rng.float(-0.06, 0.06), rng.float(-0.05, 0.05));
    if (k === 0) hammer(b, M, A(T, 0, 0.55, 0, 0, 1, Math.PI, 0), 1.0);
    else if (k === 1) tongs(b, M, T, 1.05);
    else if (k === 2) file(b, M, T, 1, false);
    else if (k === 3) file(b, M, T, 1.1, true);
    else hammer(b, M, A(T, 0, 0.55, 0, 0, 0.9, Math.PI, 0), 0.9);
  }
  // a cobweb of ash in an upper corner
  web(b, M, A(P, len / 2 - 0.02, 1.4, 0.02, -Math.PI / 2), 0.32, seed);
}

/** a stack of iron bars on two timber sleepers along x (len), rows of bars, the top ones rusted */
export function barStack(b, M, P, len = 1.6, rows = 3, seed = 6) {
  const rng = new Rng(seed);
  for (const z of [-0.32, 0.32]) b.add(litTop(box(0.14, 0.12, len * 0.5), 0.12), M.timber, A(P, 0, 0, z * len * 0.8 / 0.64 * 0.4, Math.PI / 2));
  for (const x of [-len * 0.32, len * 0.32]) b.add(litTop(box(0.12, 0.12, 0.8), 0.12), M.timber, A(P, x, 0, 0));
  for (let r = 0; r < rows; r++) {
    const n = 6 - r;
    for (let i = 0; i < n; i++) {
      const z = -0.3 + (i + r * 0.5) * 0.12;
      const mat = r === rows - 1 || rng.chance(0.3) ? M.rust : M.iron;
      b.add(litTop(boxC(len + rng.float(-0.1, 0.12), 0.07, 0.07), 0.22), mat, A(P, rng.float(-0.05, 0.05), 0.155 + r * 0.075, z, rng.float(-0.02, 0.02)));
    }
  }
}

/** a grinding wheel: a stone disc on an axle in a timber frame with a crank and a water trough under it (front +z) */
export function grindstone(b, M, P, seed = 8) {
  const rng = new Rng(seed);
  // the trough
  b.add(vary(box(0.8, 0.08, 0.42), -0.04), M.board, A(P, 0, 0.12, 0));
  for (const sz of [-1, 1]) b.add(box(0.8, 0.22, 0.05), M.board, A(P, 0, 0.12, sz * 0.19));
  for (const sx of [-1, 1]) b.add(box(0.05, 0.22, 0.38), M.board, A(P, sx * 0.38, 0.12, 0));
  b.add(box(0.7, 0.03, 0.32), M.slag, A(P, 0, 0.27, 0));
  // the legs and the frame
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(beam([sx * 0.42, 0, sz * 0.22], [sx * 0.3, 0.72, sz * 0.12], 0.07, 0.07), M.timber, P);
  for (const sx of [-1, 1]) b.add(litTop(boxC(0.1, 0.08, 0.36), 0.16), M.timber, A(P, sx * 0.3, 0.74, 0));
  // the stone: a thick disc across x
  b.add(vary(new THREE.CylinderGeometry(0.36, 0.36, 0.14, 16).rotateZ(Math.PI / 2), 0.04), M.stone, A(P, 0, 0.74, 0));
  b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.82, 6).rotateZ(Math.PI / 2), M.iron, A(P, 0, 0.74, 0));
  // the crank
  b.add(boxC(0.04, 0.22, 0.04), M.iron, A(P, 0.42, 0.68, 0, 0, 1, 0.5, 0));
  b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6).rotateZ(Math.PI / 2), M.timber, A(P, 0.48, 0.6, 0.06));
  // a seat plank on one side
  if (rng.chance(0.6)) b.add(vary(boxC(0.5, 0.05, 0.22), -0.06), M.weathered, A(P, -0.1, 0.45, -0.5));
}

// ---- carts, barrows ----------------------------------------------------------------------------------------------

/** a wheelbarrow, wheel at +z, handles towards -z; fill 'coal' | 'ore' | 'slag' | null */
export function wheelbarrow(b, M, P, fill = 'coal', seed = 10) {
  const rng = new Rng(seed);
  const tray = new THREE.BoxGeometry(0.6, 0.3, 0.84, 1, 1, 1);
  const p = tray.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) {
      p.setX(i, p.getX(i) * 0.72);
      p.setZ(i, p.getZ(i) * 0.76 + 0.04);
    }
  }
  tray.computeVertexNormals();
  b.add(vary(tray, -0.04), M.rust, A(P, 0, 0.5, -0.05));
  b.add(hoopBox(0.62, 0.86, 0.04), M.iron, A(P, 0, 0.64, -0.05));
  if (fill) {
    const mat = fill === 'ore' ? M.ore : fill === 'slag' ? M.slag : M.coal;
    b.add(blob(0.27, { detail: 1, lump: 0.25, seed, squash: 0.32 }).scale(1, 1, 1.35), mat, A(P, 0, 0.62, -0.06));
    for (let i = 0; i < 5; i++) b.add(rock(rng.float(0.06, 0.1), seed + i, 0.7), mat, A(P, rng.float(-0.15, 0.15), 0.7, rng.float(-0.25, 0.2), rng.float(0, 3)));
  }
  // wheel: an iron rim with spokes
  const W = A(P, 0, 0.21, 0.52);
  b.add(new THREE.TorusGeometry(0.19, 0.035, 4, 14).rotateY(Math.PI / 2), M.iron, W);
  for (let i = 0; i < 4; i++) b.add(boxC(0.03, 0.36, 0.03), M.rust, W.clone().multiply(at(0, 0, 0, 0, 1, (i / 4) * Math.PI, 0)));
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 6).rotateZ(Math.PI / 2), M.iron, W);
  for (const sx of [-1, 1]) {
    b.add(beam([sx * 0.06, 0.21, 0.52], [sx * 0.3, 0.42, -0.4], 0.05, 0.05), M.timber, P);
    b.add(beam([sx * 0.3, 0.42, -0.4], [sx * 0.31, 0.5, -0.98], 0.045, 0.05), M.timber, P);
    b.add(beam([sx * 0.25, 0.4, -0.36], [sx * 0.26, 0.0, -0.4], 0.045, 0.05), M.timber, P);
  }
}

/** a hand cart: a plank bed on two big iron-tyred wheels, shafts towards -z resting on a prop leg, a load aboard */
export function handCart(b, M, P, seed = 11) {
  const rng = new Rng(seed);
  b.add(box(1.0, 0.06, 1.4), M.board, A(P, 0, 0.58, 0.1));
  for (const sx of [-1, 1]) b.add(vary(box(0.05, 0.28, 1.4), -0.06), M.boardDark, A(P, sx * 0.5, 0.63, 0.1));
  b.add(box(1.0, 0.28, 0.05), M.boardDark, A(P, 0, 0.63, 0.79));
  for (const sx of [-1, 1]) for (const z of [-0.45, 0.2, 0.75]) b.add(box(0.06, 0.34, 0.06), M.timber, A(P, sx * 0.52, 0.6, z));
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 1.26, 6).rotateZ(Math.PI / 2), M.iron, A(P, 0, 0.38, 0.2));
  for (const sx of [-1, 1]) {
    const W = A(P, sx * 0.61, 0.38, 0.2);
    b.add(new THREE.TorusGeometry(0.35, 0.05, 4, 16).rotateY(Math.PI / 2), M.timber, W);
    b.add(new THREE.TorusGeometry(0.375, 0.022, 3, 16).rotateY(Math.PI / 2), M.rust, W);
    for (let i = 0; i < 6; i++) b.add(boxC(0.04, 0.66, 0.04), M.weathered, W.clone().multiply(at(0, 0, 0, 0, 1, (i / 6) * Math.PI, 0)));
    b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.13, 8).rotateZ(Math.PI / 2), M.iron, W);
  }
  for (const sx of [-1, 1]) b.add(beam([sx * 0.4, 0.6, -0.5], [sx * 0.32, 0.44, -1.5], 0.06, 0.07), M.timber, P);
  b.add(boxC(0.7, 0.05, 0.05), M.weathered, A(P, 0, 0.45, -1.47));
  b.add(beam([0, 0.58, -0.45], [0, 0.0, -0.62], 0.05, 0.05), M.timber, P);
  // load: two coal sacks and a small cask, a shovel across them
  for (let i = 0; i < 2; i++) sack(b, M, A(P, -0.22 + i * 0.4, 0.61, 0.38 + i * 0.1, rng.float(0, 3), 0.95, 0.22, i ? 0.32 : -0.22), 1, 0.2);
  barrel(b, M, A(P, 0.2, 0.61, -0.25, 0.3), 0.55, 'lid', seed + 3);
  shovel(b, M, A(P, -0.05, 0.95, 0.15, 0.2, 1, Math.PI / 2 - 0.15, 0));
}

/**
 * an ore cart: a riveted iron tub (tapered, rolled lip) on two axles and four flanged wheels, a coupling at each end.
 * Along local z (the rails' direction), floor at y `floor` over the rail tops (the wheels sit on y 0). fill: null |
 * 'ore' | 'coal'. Returns { floor, top } (heights over the rail tops).
 */
export const CART = { len: 1.25, w: 0.86, floor: 0.4, top: 0.98, wheelR: 0.19, axle: 0.42, gauge: 0.9 };
export function oreCart(b, M, P, fill = null, seed = 12, o = {}) {
  const rng = new Rng(seed);
  const { len, w, floor, top, wheelR, axle, gauge } = CART;
  // the tub: a box tapered in at the bottom
  const tubG = new THREE.BoxGeometry(w, top - floor, len, 1, 1, 1);
  const p = tubG.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) {
      p.setX(i, p.getX(i) * 0.84);
      p.setZ(i, p.getZ(i) * 0.9);
    }
  }
  tubG.computeVertexNormals();
  const rustK = o.rust ?? 0.5;
  b.add(vary(tubG, -0.03), rng.next() < rustK ? M.rust : M.iron, A(P, 0, (top + floor) / 2, 0));
  // inside: a dark floor a little under the lip
  b.add(box(w * 0.8, 0.02, len * 0.86), M.iron, A(P, 0, top - 0.12, 0));
  // the rolled lip and the ribs (riveted bands round the tub)
  b.add(hoopBox(w + 0.03, len + 0.03, 0.06), M.iron, A(P, 0, top - 0.02, 0));
  for (const z of [-len * 0.3, 0, len * 0.3]) {
    for (const sx of [-1, 1]) b.add(litTop(box(0.04, top - floor - 0.04, 0.06), 0.2), M.iron, A(P, sx * (w / 2 - 0.035 + 0.02), floor + 0.02, z, 0, 1, 0, sx * 0.09));
  }
  for (const sz of [-1, 1]) for (const x of [-0.25, 0.25]) b.add(rivet(0.05), M.iron, A(P, x, top - 0.18, sz * (len / 2 + 0.005), 0, 1, Math.PI / 2, 0));
  // the frame under it, the axle boxes, the couplings
  for (const sx of [-1, 1]) b.add(litTop(boxC(0.08, 0.1, len + 0.1), 0.15), M.timber, A(P, sx * (gauge / 2 - 0.1), floor - 0.02, 0));
  for (const sz of [-1, 1]) {
    b.add(boxC(w * 0.7, 0.09, 0.1), M.timber, A(P, 0, floor - 0.03, sz * (len / 2 + 0.06)));
    b.add(boxC(0.1, 0.06, 0.16), M.iron, A(P, 0, floor - 0.06, sz * (len / 2 + 0.16)));
    b.add(new THREE.TorusGeometry(0.05, 0.016, 3, 8).rotateY(Math.PI / 2), M.iron, A(P, 0, floor - 0.06, sz * (len / 2 + 0.26)));
  }
  if (o.wheels !== false) {
    for (const sz of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.035, 0.035, gauge + 0.1, 6).rotateZ(Math.PI / 2), M.iron, A(P, 0, wheelR, sz * axle));
      for (const sx of [-1, 1]) cartWheel(b, M, A(P, sx * gauge / 2, wheelR, sz * axle));
    }
  }
  if (fill) {
    const mat = fill === 'ore' ? M.ore : M.coal;
    b.add(blob(0.42, { detail: 1, lump: 0.28, seed, squash: 0.36 }).scale(0.9, 1, 1.25), mat, A(P, 0, top - 0.06, 0));
    for (let i = 0; i < 9; i++) b.add(rock(rng.float(0.07, 0.12), seed * 5 + i, 0.75), mat, A(P, rng.float(-0.28, 0.28), top + rng.float(0.0, 0.1), rng.float(-0.42, 0.42), rng.float(0, 3)));
  }
  return { floor: top - 0.12, top };
}
/** a flanged cart wheel (radius CART.wheelR) on its axle end, the axle along x */
export function cartWheel(b, M, W) {
  const r = CART.wheelR;
  b.add(new THREE.CylinderGeometry(r, r, 0.06, 12).rotateZ(Math.PI / 2), M.iron, W);
  b.add(new THREE.CylinderGeometry(r + 0.035, r + 0.035, 0.025, 12).rotateZ(Math.PI / 2), M.rust, W.clone().multiply(at(-0.035, 0, 0)));
  b.add(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6).rotateZ(Math.PI / 2), M.iron, W);
}

// ---- benches, cauldrons, hoists, chains --------------------------------------------------------------------------

/** an iron-legged bench with a thick plank seat (0.45 m), along x, facing +z; back: an iron-framed backrest */
export function bench(b, M, P, len = 1.5, back = false, seed = 12) {
  const rng = new Rng(seed);
  for (const sx of [-1, 1]) {
    const x = sx * (len / 2 - 0.2);
    b.add(beam([x, 0, 0.16], [x, 0.4, 0.1], 0.06, 0.06), M.iron, P);
    b.add(beam([x, 0, -0.16], [x, 0.4, -0.1], 0.06, 0.06), M.iron, P);
    b.add(boxC(0.06, 0.06, 0.4), M.iron, A(P, x, 0.37, 0));
    b.add(boxC(0.05, 0.05, 0.32), M.rust, A(P, x, 0.1, 0));
  }
  b.add(vary(boxC(len, 0.08, 0.2), rng.float(-0.03, 0.04)), M.weathered, A(P, 0, 0.43, 0.1));
  b.add(vary(boxC(len, 0.08, 0.2), rng.float(-0.08, 0.0)), M.weathered, A(P, 0, 0.43, -0.11));
  if (back) {
    for (const sx of [-1, 1]) b.add(beam([sx * (len / 2 - 0.2), 0.4, -0.12], [sx * (len / 2 - 0.2), 0.9, -0.24], 0.05, 0.05), M.iron, P);
    b.add(vary(boxC(len - 0.12, 0.16, 0.05), 0.02), M.weathered, A(P, 0, 0.74, -0.2, 0, 1, -0.24));
    b.add(litTop(boxC(len - 0.06, 0.05, 0.06), 0.18), M.iron, A(P, 0, 0.9, -0.245));
  }
}

/** an iron cauldron (0.6 m across at s 1) with a rolled lip, two lugs and a bail; cold ash in it. Hang it from its
 *  bail's top at (0, 0.62 s, 0) */
export function cauldron(b, M, P, s = 1, seed = 13) {
  const prof = [[0.0, 0.0], [0.16, 0.0], [0.27, 0.08], [0.31, 0.2], [0.3, 0.33], [0.27, 0.38], [0.29, 0.4], [0.26, 0.4], [0.24, 0.36], [0.0, 0.34]];
  b.add(lathe(prof.map(([r, y]) => [r * s, y * s]), 14), M.iron, P);
  b.add(hoop(0.312 * s, 0.22 * s, 0.05 * s, 14), M.rust, P);
  for (const sx of [-1, 1]) b.add(new THREE.TorusGeometry(0.045 * s, 0.016 * s, 3, 8), M.iron, A(P, sx * 0.3 * s, 0.37 * s, 0));
  b.add(tube([V3(-0.3 * s, 0.37 * s, 0), V3(-0.18 * s, 0.58 * s, 0), V3(0, 0.63 * s, 0), V3(0.18 * s, 0.58 * s, 0), V3(0.3 * s, 0.37 * s, 0)], 0.018 * s, 4), M.iron, P);
  b.add(blob(0.24 * s, { detail: 1, lump: 0.2, seed, squash: 0.2 }), M.ash, A(P, 0, 0.33 * s, 0));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    b.add(blob(0.035 * s, { detail: 0, seed: seed + i }), M.iron, A(P, Math.cos(a) * 0.12 * s, -0.02, Math.sin(a) * 0.12 * s));
  }
}

/** a tripod of three iron legs over a cauldron hung from its top by a short chain (h tall) */
export function tripod(b, M, P, h = 1.5, seed = 14) {
  const rng = new Rng(seed);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    b.add(beam([Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62], [0, h, 0], 0.05, 0.05), M.iron, P);
  }
  b.add(blob(0.06, { detail: 0 }), M.iron, A(P, 0, h, 0));
  chain(b, M, [[0, h - 0.04, 0], [0, h - 0.5, 0]], 0.1, seed);
  cauldron(b, M, A(P, 0, h - 0.52 - 0.62 * 0.8, 0, rng.float(0, 3)), 0.8, seed);
  // a heap of cold ash and charred sticks under it
  b.add(blob(0.36, { detail: 1, lump: 0.25, seed, squash: 0.25 }), M.ash, A(P, 0, 0.0, 0));
  for (let i = 0; i < 4; i++) b.add(boxC(0.05, 0.05, rng.float(0.3, 0.45)), M.charred, A(P, rng.float(-0.12, 0.12), 0.06, rng.float(-0.12, 0.12), rng.float(0, 3), 1, 0, rng.float(-0.2, 0.2)));
}

/**
 * a chain along a polyline (points [x, y, z] in P's space), links `link` m long, each turned 90 degrees on the last.
 * Returns the number of links.
 */
export function chain(b, M, pts, link = 0.11, seed = 15, mat = null, Pm = null) {
  const rng = new Rng(seed);
  let n = 0;
  const L0 = new THREE.TorusGeometry(link * 0.32, link * 0.11, 3, 6).scale(1, 1.5, 1);
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = V3(...pts[i]), c = V3(...pts[i + 1]);
    const d = c.clone().sub(a);
    const len = d.length();
    if (len < 1e-4) continue;
    d.normalize();
    q.setFromUnitVectors(up, d);
    const k = Math.max(1, Math.round(len / (link * 0.78)));
    for (let j = 0; j < k; j++) {
      const t = (j + 0.5) / k;
      const m = new THREE.Matrix4().compose(a.clone().lerp(c, t), q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, (n % 2) * Math.PI / 2)), new THREE.Vector3(1, 1, 1));
      b.add(L0, mat || (rng.chance(0.3) ? M.rust : M.iron), Pm ? Pm.clone().multiply(m) : m);
      n++;
    }
  }
  return n;
}
/** points of a chain hanging from a to b with a sag (a parabola), n segments */
export function sagPts(a, c, sag, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (c[2] - a[2]) * t]);
  }
  return out;
}

/**
 * a wall hoist: an iron jib off a wall (the wall at local z 0, the jib reaching out along +z, h up), a pulley at its
 * end, a chain hanging down with a hook (and a crate on it when `load`); returns the hook's point
 */
export function hoist(b, M, P, h = 3.2, reach = 1.1, drop = 1.6, load = false, seed = 16) {
  b.add(litTop(boxC(0.14, 0.5, 0.06), 0.15), M.iron, A(P, 0, h - 0.1, 0.03));
  b.add(litTop(boxC(0.1, 0.1, reach + 0.05), 0.2), M.iron, A(P, 0, h + 0.1, reach / 2));
  b.add(beam([0, h - 0.32, 0.05], [0, h + 0.06, reach * 0.7], 0.06, 0.06), M.iron, P);
  for (let i = 0; i < 3; i++) b.add(rivet(0.04), M.iron, A(P, 0, h - 0.25 + i * 0.12, 0.065, 0, 1, Math.PI / 2, 0));
  // the pulley block
  b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10).rotateZ(Math.PI / 2), M.rust, A(P, 0, h - 0.02, reach - 0.02));
  b.add(boxC(0.08, 0.2, 0.06), M.iron, A(P, 0, h + 0.02, reach - 0.02));
  const hook = [0, h - 0.12 - drop, reach - 0.02];
  chain(b, M, [[0, h - 0.12, reach - 0.02], hook], 0.11, seed, null, P);
  b.add(new THREE.TorusGeometry(0.06, 0.018, 3, 8, Math.PI * 1.4).rotateZ(Math.PI * 0.8), M.iron, A(P, hook[0], hook[1] - 0.06, hook[2], Math.PI / 2));
  if (load) crate(b, M, A(P, 0, hook[1] - 0.62, hook[2], 0.3), 0.5, 0.42, 0.46, 'coal', seed);
  return hook;
}

/** horseshoes on nails on a board (along x, front +z): a little row of the smith's work, some gone to rust */
export function horseshoes(b, M, P, len = 0.9, rows = 2, seed = 17) {
  const rng = new Rng(seed);
  b.add(vary(boxC(len, 0.2 * rows + 0.12, 0.04), -0.06), M.boardDark, A(P, 0, 0, 0.02));
  const shoe = new THREE.TorusGeometry(0.065, 0.02, 3, 10, Math.PI * 1.35).rotateZ(-Math.PI * 0.175 - Math.PI / 2);
  for (let r = 0; r < rows; r++) {
    const n = Math.max(2, Math.round(len / 0.2));
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.12 + (i * (len - 0.24)) / Math.max(1, n - 1);
      const y = (rows - 1) * 0.1 - r * 0.2 + 0.02;
      b.add(box(0.02, 0.02, 0.04), M.iron, A(P, x, y + 0.06, 0.06));
      b.add(shoe, rng.chance(0.5) ? M.rust : M.iron, A(P, x, y, 0.065, 0, 1, 0, rng.float(-0.25, 0.25)));
    }
  }
}

// ---- pipes, valves, railings -------------------------------------------------------------------------------------

/** a pipe through points ([x, y, z] in P's space), radius r, a flange at each joint (copper or iron) */
export function pipe(b, M, P, pts, r = 0.07, mat = null, seed = 18) {
  const rng = new Rng(seed);
  const m = mat || M.copper;
  for (let i = 0; i < pts.length - 1; i++) {
    b.add(pole(pts[i], pts[i + 1], r, 7), m, P);
    if (i > 0 || pts.length === 2) {
      const a = V3(...pts[i]);
      b.add(blob(r * 1.25, { detail: 0, seed: i }), rng.chance(0.5) ? M.verdigris : m, A(P, a.x, a.y, a.z));
    }
  }
  // flanges along long runs
  for (let i = 0; i < pts.length - 1; i++) {
    const a = V3(...pts[i]), c = V3(...pts[i + 1]);
    const len = a.distanceTo(c);
    if (len < 1.2) continue;
    const mid = a.clone().lerp(c, 0.5);
    const d = c.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d);
    const g = new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.05, 8).applyQuaternion(q).translate(mid.x, mid.y, mid.z);
    b.add(g, M.verdigris, P);
  }
}
/** a valve: a body on a pipe (at the origin, the pipe along x) and a wheel handle on top (a ring with four spokes) */
export function valve(b, M, P, s = 1) {
  b.add(blob(0.1 * s, { detail: 0 }).scale(1.2, 1, 1), M.copper, P);
  b.add(cyl(0.03 * s, 0.03 * s, 0.18 * s, 6), M.iron, A(P, 0, 0.05 * s, 0));
  const W = A(P, 0, 0.24 * s, 0);
  b.add(new THREE.TorusGeometry(0.11 * s, 0.022 * s, 4, 12).rotateX(Math.PI / 2), M.rust, W);
  for (let i = 0; i < 2; i++) b.add(boxC(0.22 * s, 0.025 * s, 0.025 * s), M.iron, W.clone().multiply(at(0, 0, 0, (i * Math.PI) / 2)));
}

/**
 * an iron railing along pts ([x, z] world) on the ground y(x, z): posts every `step` m (a knob on each), a top rail
 * and a middle rail; returns the post positions
 */
export function railing(b, M, pts, y, o = {}) {
  const h = o.h ?? 0.95, step = o.step ?? 1.35;
  const posts = [];
  const rng = new Rng(o.seed ?? 19);
  // walk the polyline and drop posts every `step`
  const P2 = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const d = Math.hypot(x1 - x0, z1 - z0);
    let s = i === 0 ? 0 : (step - (acc % step)) % step;
    for (; s <= d + 1e-6; s += step) P2.push([x0 + ((x1 - x0) * s) / d, z0 + ((z1 - z0) * s) / d]);
    acc += d;
  }
  const last = pts[pts.length - 1];
  if (!P2.length || Math.hypot(P2[P2.length - 1][0] - last[0], P2[P2.length - 1][1] - last[1]) > 0.3) P2.push(last);
  const tops = P2.map(([x, z]) => [x, y(x, z), z]);
  tops.forEach(([x, g, z], i) => {
    b.add(litTop(box(0.07, h + 0.1, 0.07), 0.2), M.iron, at(x, g - 0.1, z, rng.float(-0.1, 0.1), 1, rng.float(-0.03, 0.03), rng.float(-0.03, 0.03)));
    b.add(blob(0.055, { detail: 0, seed: i }), rng.chance(0.35) ? M.rust : M.iron, at(x, g + h + 0.03, z));
    b.add(box(0.15, 0.06, 0.15), M.iron, at(x, g - 0.02, z));
    posts.push({ x, y: g, z });
  });
  for (let i = 0; i < tops.length - 1; i++) {
    const [x0, g0, z0] = tops[i], [x1, g1, z1] = tops[i + 1];
    if (o.gap?.(i)) continue;
    b.add(litTop(beam([x0, g0 + h - 0.02, z0], [x1, g1 + h - 0.02, z1], 0.05, 0.05), 0.22), M.iron, null);
    b.add(beam([x0, g0 + h * 0.5, z0], [x1, g1 + h * 0.5, z1], 0.035, 0.035), rng.chance(0.3) ? M.rust : M.iron, null);
    // a bar in the middle of each panel
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, mg = (g0 + g1) / 2;
    b.add(box(0.035, h * 0.5, 0.035), M.iron, at(mx, mg + h * 0.5 - 0.02, mz));
  }
  return posts;
}

// ---- signs: pictures only (iron silhouettes nailed to arrow boards) --------------------------------------------

/** a picture in iron on a board face (local x across, y up, the face at z 0, out along +z); kind as below */
export function pictogram(b, M, P, kind, s = 0.2) {
  const m = M.iron;
  const Z = 0.025;
  if (kind === 'anvil') {
    b.add(boxC(s * 1.1, s * 0.22, 0.03), m, A(P, 0.05 * s, s * 0.2, Z));
    b.add(boxC(s * 0.36, s * 0.3, 0.03), m, A(P, 0.05 * s, -s * 0.05, Z));
    b.add(boxC(s * 0.8, s * 0.16, 0.03), m, A(P, 0.05 * s, -s * 0.28, Z));
    b.add(new THREE.ConeGeometry(s * 0.11, s * 0.44, 4).rotateZ(Math.PI / 2), m, A(P, -s * 0.66, s * 0.22, Z));
  } else if (kind === 'cart') {
    const g = new THREE.BoxGeometry(s * 0.9, s * 0.42, 0.03);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) * 0.75);
    b.add(g, m, A(P, 0, s * 0.08, Z));
    for (const sx of [-1, 1]) b.add(new THREE.CylinderGeometry(s * 0.13, s * 0.13, 0.03, 8).rotateX(Math.PI / 2), M.rust, A(P, sx * s * 0.26, -s * 0.24, Z + 0.005));
    b.add(boxC(s * 1.1, s * 0.04, 0.02), m, A(P, 0, -s * 0.38, Z));
  } else if (kind === 'flame') {
    b.add(new THREE.ConeGeometry(s * 0.3, s * 0.8, 5).scale(1, 1, 0.12), M.rust, A(P, 0, s * 0.02, Z));
    b.add(new THREE.ConeGeometry(s * 0.14, s * 0.46, 5).scale(1, 1, 0.12), M.rust, A(P, -s * 0.24, -s * 0.12, Z, 0, 1, 0, 0.35));
    b.add(new THREE.ConeGeometry(s * 0.14, s * 0.4, 5).scale(1, 1, 0.12), M.rust, A(P, s * 0.25, -s * 0.14, Z, 0, 1, 0, -0.35));
  } else if (kind === 'pools') {
    // three wavy lines (steam over water)
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) b.add(boxC(s * 0.3, s * 0.07, 0.03), m, A(P, (k - 1) * s * 0.28, (1 - i) * s * 0.24, Z, 0, 1, 0, (k % 2 ? -1 : 1) * 0.45));
  } else if (kind === 'lantern') {
    b.add(boxC(s * 0.34, s * 0.4, 0.03), M.brass, A(P, 0, -s * 0.06, Z));
    b.add(new THREE.ConeGeometry(s * 0.3, s * 0.22, 4).scale(1, 1, 0.12), m, A(P, 0, s * 0.25, Z));
    b.add(new THREE.TorusGeometry(s * 0.07, s * 0.025, 3, 8), m, A(P, 0, s * 0.42, Z));
    b.add(boxC(s * 0.42, s * 0.06, 0.03), m, A(P, 0, -s * 0.29, Z));
  } else if (kind === 'pick') {
    b.add(boxC(s * 0.07, s * 0.86, 0.03), M.timber, A(P, 0, 0, Z, 0, 1, 0, 0.5));
    b.add(boxC(s * 0.8, s * 0.1, 0.03), m, A(P, s * 0.17, s * 0.3, Z, 0, 1, 0, -0.55));
  } else if (kind === 'stair') {
    for (let i = 0; i < 4; i++) b.add(boxC(s * 0.24, s * 0.12, 0.03), m, A(P, -s * 0.36 + i * s * 0.24, -s * 0.3 + i * s * 0.18, Z));
  }
}

/**
 * a signpost: a timber post on a stone foot with arrow boards (pictures only). boards: [{ dir: [dx, dz] world,
 * kind }]; P is the post's foot (world matrix with no turn); returns the post's top
 */
export function signpost(b, M, x, y, z, boards, seed = 20, picto = pictogram) {
  const rng = new Rng(seed);
  b.add(vary(box(0.42, 0.24, 0.42), -0.02), M.stone, at(x, y - 0.08, z, rng.float(0, 1)));
  b.add(litTop(box(0.12, 2.3, 0.12), 0.14), M.timber, at(x, y - 0.1, z, rng.float(0, 1)));
  b.add(cone(0.11, 0.12, 4), M.iron, at(x, y + 2.2, z, Math.PI / 4));
  boards.forEach((bd, i) => {
    const [dx, dz] = bd.dir;
    const ry = Math.atan2(-dz, dx);
    const L0 = 0.78, H = 0.28;
    const s = new THREE.Shape();
    s.moveTo(0, -H / 2);
    s.lineTo(L0 - 0.16, -H / 2);
    s.lineTo(L0, 0);
    s.lineTo(L0 - 0.16, H / 2);
    s.lineTo(0, H / 2);
    s.lineTo(0, -H / 2);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }).translate(0.05, 0, -0.025);
    const yy = y + 1.95 - i * 0.36;
    const tilt = rng.float(-0.08, 0.08) + (i === boards.length - 1 && boards.length > 2 ? -0.22 : 0);
    const Pm = at(x, yy, z, ry, 1, 0, tilt);
    b.add(vary(g, rng.float(-0.06, 0.04)), i % 2 ? M.ochre : M.red, Pm);
    // the picture on both faces, near the board's middle
    picto(b, M, Pm.clone().multiply(at(L0 * 0.44, 0, 0.025)), bd.kind, 0.2);
    picto(b, M, Pm.clone().multiply(at(L0 * 0.44, 0, -0.025, Math.PI)), bd.kind, 0.2);
    b.add(box(0.03, 0.03, 0.08), M.iron, Pm.clone().multiply(at(0.08, -0.02, 0)));
  });
  return y + 2.2;
}

// ---- lamps ---------------------------------------------------------------------------------------------------

/**
 * A lantern head (0.3 m across at s 1): an iron cage (a base plate, four corner bars, a hooded cap with a ring), its
 * glass instanced separately (props-lights.js) at (0, LANTERN.glassY s, 0), size LANTERN.glass x s. Base at y 0.
 */
export const LANTERN = { glass: [0.2, 0.26, 0.2], glassY: 0.17 };
export function lanternHead(b, M, P, s = 1) {
  b.add(box(0.26 * s, 0.04 * s, 0.26 * s), M.iron, P);
  b.add(cone(0.1 * s, 0.06 * s, 4), M.iron, A(P, 0, -0.06 * s, 0, Math.PI / 4).multiply(at(0, 0, 0, 0, 1, Math.PI, 0)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(box(0.04 * s, 0.3 * s, 0.04 * s), M.iron, A(P, sx * 0.11 * s, 0.03 * s, sz * 0.11 * s));
  b.add(box(0.27 * s, 0.035 * s, 0.27 * s), M.iron, A(P, 0, 0.31 * s, 0));
  b.add(cone(0.22 * s, 0.16 * s, 4), M.iron, A(P, 0, 0.34 * s, 0, Math.PI / 4));
  b.add(new THREE.TorusGeometry(0.045 * s, 0.014 * s, 3, 8), M.brass, A(P, 0, 0.53 * s, 0));
}

/**
 * an iron lamp post (h to the arm): a stepped stone foot, a fluted iron post with a collar, a scrolled arm along +x
 * and the lantern hanging from it; returns the glass centre (prop space)
 */
export function lampPost(b, M, P, h = 2.7, seed = 21) {
  const rng = new Rng(seed);
  b.add(vary(box(0.46, 0.18, 0.46), -0.02), M.stone, A(P, 0, -0.06, 0));
  b.add(box(0.34, 0.12, 0.34), M.stone, A(P, 0, 0.12, 0));
  b.add(cyl(0.11, 0.13, 0.3, 8), M.iron, A(P, 0, 0.22, 0));
  b.add(cyl(0.06, 0.075, h - 0.5, 8), M.iron, A(P, 0, 0.5, 0));
  b.add(cyl(0.085, 0.085, 0.06, 8), rng.chance(0.4) ? M.rust : M.iron, A(P, 0, 1.2, 0));
  b.add(cyl(0.09, 0.09, 0.06, 8), M.iron, A(P, 0, h - 0.04, 0));
  b.add(blob(0.07, { detail: 0 }), M.iron, A(P, 0, h + 0.08, 0));
  // the arm: a bar out along +x with a scroll under it, a hook at its end
  b.add(litTop(boxC(0.6, 0.06, 0.06), 0.2), M.iron, A(P, 0.28, h - 0.02, 0));
  b.add(tube([V3(0.04, h - 0.42, 0), V3(0.18, h - 0.3, 0), V3(0.36, h - 0.12, 0), V3(0.5, h - 0.05, 0)], 0.022, 4), M.iron, P);
  b.add(new THREE.TorusGeometry(0.08, 0.02, 3, 10, Math.PI * 1.5), M.iron, A(P, 0.1, h - 0.3, 0));
  b.add(box(0.03, 0.1, 0.03), M.iron, A(P, 0.52, h - 0.12, 0));
  lanternHead(b, M, A(P, 0.52, h - 0.12 - 0.55, 0));
  // a cobweb of ash under the arm now and then
  if (rng.chance(0.5)) web(b, M, A(P, 0.06, h - 0.07, 0, 0), 0.3, seed);
  return [0.52, h - 0.12 - 0.55 + LANTERN.glassY, 0];
}

/** a wall lantern on an iron bracket (the wall at local z 0, the bracket reaching out along +z); returns the glass
 *  centre */
export function wallLantern(b, M, P, reach = 0.42, s = 0.9) {
  b.add(litTop(boxC(0.14, 0.32, 0.05), 0.15), M.iron, A(P, 0, 0, 0.025));
  b.add(litTop(boxC(0.05, 0.05, reach + 0.04), 0.2), M.iron, A(P, 0, 0.12, 0.03 + reach / 2));
  b.add(tube([V3(0, -0.12, 0.05), V3(0, 0.0, reach * 0.35), V3(0, 0.1, reach * 0.75)], 0.02, 4), M.iron, P);
  b.add(box(0.025, 0.1, 0.025), M.iron, A(P, 0, 0.02, reach));
  lanternHead(b, M, A(P, 0, 0.02 - 0.55 * s, reach, 0, s), s);
  return [0, 0.02 - 0.55 * s + LANTERN.glassY * s, reach];
}

// ---- braziers ------------------------------------------------------------------------------------------------

/** a standing brazier: a stone foot, an iron bowl on three legs; returns the coal bed's height */
export function brazier(b, M, P, s = 1) {
  b.add(vary(box(0.6 * s, 0.2 * s, 0.6 * s), -0.02), M.stone, A(P, 0, -0.04, 0));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    b.add(beam([Math.cos(a) * 0.22 * s, 0.16 * s, Math.sin(a) * 0.22 * s], [Math.cos(a) * 0.3 * s, 0.74 * s, Math.sin(a) * 0.3 * s], 0.05 * s, 0.05 * s), M.iron, P);
  }
  b.add(lathe([[0.1, 0.62], [0.26, 0.66], [0.38, 0.8], [0.42, 0.94], [0.44, 0.96], [0.4, 0.96], [0.36, 0.86], [0.24, 0.74], [0.0, 0.72]].map(([r, y]) => [r * s, y * s]), 12), M.iron, P);
  b.add(new THREE.TorusGeometry(0.43 * s, 0.025 * s, 4, 12).rotateX(Math.PI / 2), M.rust, A(P, 0, 0.955 * s, 0));
  for (const sx of [-1, 1]) b.add(new THREE.TorusGeometry(0.06 * s, 0.015 * s, 3, 8).rotateY(Math.PI / 2), M.iron, A(P, sx * 0.45 * s, 0.86 * s, 0));
  return 0.86 * s;
}

/**
 * The great brazier of Cinder Square (about 2.4 m across): an octagonal stone plinth of two steps, four scrolled iron
 * legs, a deep riveted iron bowl with a rolled rim and a ring of iron flame-teeth; its bed of cold ash and black coal
 * is added by the caller (props-lights.js) at the returned height
 */
export function greatBrazier(b, M, P, seed = 22) {
  const rng = new Rng(seed);
  b.add(vary(cyl(1.25, 1.3, 0.24, 8), -0.02), M.stone, A(P, 0, -0.08, 0, Math.PI / 8));
  b.add(vary(cyl(1.02, 1.06, 0.22, 8), 0.02), M.stone, A(P, 0, 0.14, 0, Math.PI / 8));
  b.add(cyl(0.6, 0.66, 0.16, 8), M.stone, A(P, 0, 0.36, 0, Math.PI / 8));
  const top = 1.18;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const cx = Math.cos(a), cz = Math.sin(a);
    b.add(beam([cx * 0.4, 0.46, cz * 0.4], [cx * 0.78, top - 0.2, cz * 0.78], 0.09, 0.09), M.iron, P);
    b.add(tube([V3(cx * 0.4, 0.5, cz * 0.4), V3(cx * 0.66, 0.6, cz * 0.66), V3(cx * 0.72, 0.8, cz * 0.72), V3(cx * 0.6, 0.86, cz * 0.6)], 0.03, 4), M.iron, P);
    b.add(blob(0.08, { detail: 0, seed: i }), M.iron, A(P, cx * 0.4, 0.48, cz * 0.4));
  }
  b.add(cyl(0.18, 0.22, 0.4, 8), M.iron, A(P, 0, 0.46, 0));
  const bowl = [[0.18, top - 0.48], [0.5, top - 0.42], [0.82, top - 0.26], [1.0, top - 0.04], [1.06, top], [1.02, top + 0.02], [0.94, top - 0.06], [0.76, top - 0.24], [0.46, top - 0.36], [0.0, top - 0.38]];
  b.add(lathe(bowl, 16), M.iron, P);
  b.add(new THREE.TorusGeometry(1.04, 0.045, 4, 16).rotateX(Math.PI / 2), M.rust, A(P, 0, top + 0.005, 0));
  b.add(hoop(0.86, top - 0.2, 0.06, 16), M.iron, P);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    b.add(rivet(0.05), M.iron, A(P, Math.cos(a) * 0.885, top - 0.2, Math.sin(a) * 0.885, -a + Math.PI / 2, 1, Math.PI / 2, 0));
  }
  // the flame-teeth round the rim (twelve little iron flames pointing up), a few bent
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.13;
    b.add(new THREE.ConeGeometry(0.07, 0.24, 4).scale(1, 1, 0.4), rng.chance(0.35) ? M.rust : M.iron, A(P, Math.cos(a) * 1.02, top + 0.12, Math.sin(a) * 1.02, -a + Math.PI / 2, 1, rng.float(-0.25, 0.25), 0));
  }
  return top - 0.12;
}

// ---- odds and ends ---------------------------------------------------------------------------------------------

/** a cobweb of ash: a pale triangular sheet in a corner (the corner at the origin, spanning +x and -y), size m */
export function web(b, M, P, size = 0.3, seed = 23) {
  const rng = new Rng(seed);
  const g = new THREE.BufferGeometry();
  const s = size * rng.float(0.8, 1.15);
  const sag = s * 0.25;
  const pos = [0, 0, 0, s, 0, 0, s * 0.42, -s * 0.42 + sag * 0.3, 0.0, 0, 0, 0, s * 0.42, -s * 0.42 + sag * 0.3, 0, 0, -s, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  b.add(g, M.web, P);
}

/** a basket of woven rope (an ore basket), 0.5 m across, full of ore or coal */
export function basket(b, M, P, fill = 'ore', seed = 24) {
  b.add(lathe([[0.0, 0], [0.2, 0.0], [0.26, 0.1], [0.28, 0.3], [0.3, 0.36], [0.27, 0.36], [0.25, 0.3], [0, 0.28]], 10), M.rope, P);
  for (const y of [0.08, 0.2, 0.32]) b.add(hoop(0.272 + y * 0.05, y, 0.025, 10), M.leather, P);
  if (fill) b.add(blob(0.24, { detail: 1, lump: 0.3, seed, squash: 0.4 }), fill === 'ore' ? M.ore : M.coal, A(P, 0, 0.32, 0));
  for (const sx of [-1, 1]) b.add(new THREE.TorusGeometry(0.06, 0.018, 3, 8), M.rope, A(P, sx * 0.29, 0.34, 0, Math.PI / 2));
}

/** a squat iron bollard (a mooring post on the causeway): returns its top */
export function bollard(b, M, P, seed = 25) {
  const rng = new Rng(seed);
  b.add(lathe([[0.12, 0], [0.14, 0.04], [0.11, 0.1], [0.1, 0.42], [0.13, 0.46], [0.14, 0.52], [0.1, 0.56], [0, 0.57]], 9), rng.chance(0.4) ? M.rust : M.iron, P);
  b.add(box(0.32, 0.06, 0.32), M.stone, A(P, 0, -0.03, 0, rng.float(0, 1)));
  return 0.5;
}

/** a brass telescope on a tripod, pointing along +z and up a little (the lookout) */
export function telescope(b, M, P) {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.3;
    b.add(beam([Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4], [0, 1.08, 0], 0.045, 0.045), M.timber, P);
  }
  b.add(blob(0.06, { detail: 0 }), M.brass, A(P, 0, 1.1, 0));
  const T = A(P, 0, 1.18, 0, 0, 1, -0.22, 0);
  b.add(new THREE.CylinderGeometry(0.06, 0.07, 0.62, 10).rotateX(Math.PI / 2), M.brass, A(T, 0, 0, 0.12));
  b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10).rotateX(Math.PI / 2), M.copper, A(T, 0, 0, 0.44));
  b.add(new THREE.CylinderGeometry(0.045, 0.05, 0.3, 8).rotateX(Math.PI / 2), M.brass, A(T, 0, 0, -0.32));
  b.add(hoop(0.072, 0, 0.04, 10).rotateX(Math.PI / 2), M.iron, A(T, 0, 0, 0.0));
}

/** a hand pump on a stone block (a spout along +z, a handle along -z) */
export function pump(b, M, P) {
  b.add(vary(box(0.5, 0.36, 0.5), -0.02), M.stone, A(P, 0, -0.04, 0));
  b.add(cyl(0.1, 0.12, 1.0, 8), M.verdigris, A(P, 0, 0.3, 0));
  b.add(cyl(0.13, 0.13, 0.06, 8), M.copper, A(P, 0, 1.28, 0));
  b.add(blob(0.07, { detail: 0 }), M.copper, A(P, 0, 1.36, 0));
  b.add(pole([0, 1.0, 0.06], [0, 0.9, 0.38], 0.04, 6), M.copper, P);
  b.add(cone(0.05, 0.08, 6).rotateX(Math.PI), M.copper, A(P, 0, 0.88, 0.38));
  b.add(beam([0, 1.25, 0], [0, 1.45, -0.62], 0.05, 0.05), M.iron, P);
  b.add(boxC(0.1, 0.04, 0.1), M.timber, A(P, 0, 1.46, -0.64));
}

/** a short length of pipe with a flange, lying on the ground along x (spare pipes) */
export function pipeLength(b, M, P, len = 1.2, r = 0.08) {
  b.add(new THREE.CylinderGeometry(r, r, len, 8).rotateZ(Math.PI / 2), M.copperOld, A(P, 0, r, 0));
  b.add(new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.05, 8).rotateZ(Math.PI / 2), M.verdigris, A(P, len / 2 - 0.03, r, 0));
}

export { A, at, box, boxC, cyl, cone, blob, rock, tube, vary, flat, lathe, beam, pole, litTop, hoop, rivet };
