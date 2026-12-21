import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { A, box, boxC, cyl, cone, blob, rock, vary, lathe, beam, litTop } from '../homestead/props-shapes.js';
import { hammer, tongs, chain, cauldron, crate, web } from './props-shapes.js';

// Cinder Square's dressing (look round 1, P2: "a big grey paved field with a cold brazier and two benches"). The
// shapes the square's new clusters need that props-shapes.js has none of: the smith's stall (a lean-to over a counter,
// an anvil on a stump in front of it), a water butt, a frame of hanging cauldrons and a chain-block gantry over a
// stack of iron bars. Same rules as props-shapes.js: a builder, the materials, a parent matrix P (prop space: +y up,
// front +z), sizes in metres, thin parts at least about 0.05 m, soot and rust in the materials' pairs. The placing is
// props-places.js's (the square's block).

const TAU = Math.PI * 2;
const hoop = (r, y, h, seg = 12) => new THREE.CylinderGeometry(r, r, h, seg, 1, true).translate(0, y, 0);

/**
 * a smith's anvil on a stump (London pattern: a horn along +x, a heel along -x, the face 0.86 m up), a hammer lying
 * on its face. Returns the face's height.
 */
export function anvilStump(b, M, P, seed = 1) {
  const rng = new Rng(seed);
  // the stump: a round of elm, its top charred, two iron bands
  b.add(vary(cyl(0.27, 0.31, 0.5, 10), -0.02), M.timber, P);
  b.add(cyl(0.272, 0.272, 0.05, 10), M.charred, A(P, 0, 0.47, 0));
  for (const y of [0.08, 0.36]) b.add(hoop(y < 0.1 ? 0.305 : 0.284, y, 0.04, 10), M.rust, P);
  // feet, waist, body, face
  const y0 = 0.5;
  b.add(litTop(box(0.46, 0.08, 0.3), 0.14), M.iron, A(P, 0, y0, 0));
  b.add(box(0.24, 0.12, 0.16), M.iron, A(P, 0, y0 + 0.08, 0));
  b.add(litTop(box(0.5, 0.14, 0.2), 0.2), M.iron, A(P, -0.02, y0 + 0.2, 0));
  b.add(litTop(boxC(0.52, 0.03, 0.2), 0.32), M.iron, A(P, -0.03, y0 + 0.355, 0));
  // the horn and the heel
  b.add(new THREE.ConeGeometry(0.085, 0.34, 8).rotateZ(-Math.PI / 2), M.iron, A(P, 0.39, y0 + 0.29, 0));
  b.add(litTop(box(0.14, 0.1, 0.16), 0.2), M.iron, A(P, -0.32, y0 + 0.27, 0));
  // a rust bloom down one flank, the hardy hole
  b.add(boxC(0.2, 0.08, 0.012), M.rust, A(P, 0.06, y0 + 0.22, 0.104));
  b.add(boxC(0.03, 0.012, 0.03), M.coal, A(P, -0.28, y0 + 0.372, 0));
  // a hammer left on the face, a pair of tongs against the stump
  hammer(b, M, A(P, 0.05, y0 + 0.4, 0.02, 0.3, 1, 0, Math.PI / 2 - 0.05), 0.85);
  tongs(b, M, A(P, 0.1, 0, 0.3, 0.4, 1, -0.25, 0.05), 1.0);
  if (rng.chance(0.5)) b.add(blob(0.06, { detail: 0, seed }), M.slag, A(P, -0.22, 0.02, 0.26));
  return y0 + 0.37;
}

/**
 * a smith's stall: a lean-to of planks on four posts (len along x, its high side at the back, -z), a striped cloth
 * valance along its front, a counter on two trestles under it with a few wares (horseshoes, a bar, a pot of nails).
 * The back is open (it stands with its back to a wall). Front +z, about 2.3 m tall at the back.
 */
export function smithStall(b, M, P, len = 2.1, depth = 1.1, seed = 2) {
  const rng = new Rng(seed);
  const hb = 2.35, hf = 1.95;
  for (const sx of [-1, 1]) {
    const x = sx * (len / 2 - 0.05);
    b.add(litTop(box(0.09, hb, 0.09), 0.14), M.timber, A(P, x, -0.05, -depth / 2));
    b.add(litTop(box(0.09, hf, 0.09), 0.14), M.timber, A(P, x, -0.05, depth / 2));
    // a rail and a knee brace each side
    b.add(beam([x, 1.55, -depth / 2], [x, 1.45, depth / 2], 0.06, 0.07), M.timber, P);
    b.add(beam([x, hf - 0.45, depth / 2], [x, hf - 0.06, depth / 2 - 0.36], 0.05, 0.06), M.timber, P);
  }
  // the roof: planks lying back to front with an overhang, a bit of tarred felt
  const n = Math.round((len + 0.3) / 0.22);
  const run = depth + 0.4, fall = hb - hf;
  const pitch = Math.atan2(fall, depth);
  for (let i = 0; i < n; i++) {
    const x = -len / 2 - 0.15 + (i + 0.5) * ((len + 0.3) / n);
    b.add(vary(boxC(0.2, 0.04, run / Math.cos(pitch)), rng.float(-0.08, 0.06)), rng.chance(0.3) ? M.boardDark : M.board, A(P, x, (hb + hf) / 2 + 0.05 + rng.float(-0.01, 0.01), 0, 0, 1, pitch));
  }
  b.add(vary(boxC(len + 0.32, 0.03, 0.4), -0.1), M.leather, A(P, 0, hb - 0.02, -depth / 2 + 0.1, 0, 1, pitch));
  // the valance: alternate red and ochre cloth panels along the front, a little ragged at the bottom
  const nv = Math.round(len / 0.3);
  for (let i = 0; i < nv; i++) {
    const x = -len / 2 + (i + 0.5) * (len / nv);
    const h = 0.26 + rng.float(-0.04, 0.03);
    b.add(vary(boxC(len / nv - 0.01, h, 0.02), rng.float(-0.05, 0.03)), i % 2 ? M.ochre : M.red, A(P, x, hf - h / 2 - 0.02, depth / 2 + 0.2));
  }
  b.add(boxC(len + 0.3, 0.05, 0.05), M.timber, A(P, 0, hf - 0.01, depth / 2 + 0.2));
  // the counter on two trestles
  const cy = 0.82;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.add(beam([sx * len * 0.32, 0, sz * 0.22], [sx * len * 0.32, cy - 0.04, sz * 0.05], 0.05, 0.05), M.timber, P);
    b.add(boxC(0.06, 0.06, 0.4), M.timber, A(P, sx * len * 0.32, cy - 0.06, 0));
  }
  b.add(vary(boxC(len * 0.85, 0.06, 0.5), 0.02), M.weathered, A(P, 0, cy, 0.05));
  // wares: a row of horseshoes, two bars, a pot of nails, a lump of iron
  const shoe = new THREE.TorusGeometry(0.06, 0.02, 3, 10, Math.PI * 1.35).rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) b.add(shoe, rng.chance(0.4) ? M.rust : M.iron, A(P, -len * 0.3 + i * 0.16, cy + 0.04, 0.16, rng.float(-0.3, 0.3)));
  for (let i = 0; i < 2; i++) b.add(litTop(boxC(0.62, 0.05, 0.05), 0.2), M.iron, A(P, 0.25, cy + 0.055 + i * 0.05, -0.05 + i * 0.03, 0.08));
  b.add(lathe([[0, 0], [0.08, 0], [0.09, 0.12], [0.07, 0.14], [0, 0.12]], 8), M.clay, A(P, len * 0.3, cy + 0.03, 0.12));
  b.add(blob(0.07, { detail: 0, seed }), M.iron, A(P, -0.05, cy + 0.08, -0.1));
  // a cobweb of ash under the roof's back corner
  web(b, M, A(P, len / 2 - 0.06, hb - 0.12, -depth / 2 + 0.04, -Math.PI / 2), 0.3, seed);
}

/**
 * a water butt: a big open cask on a stone, dark water in it with a skin of ash, a plank lid half across, a brass tap
 * low down and a bucket under it (1.0 m tall)
 */
export function waterButt(b, M, P, seed = 3) {
  const rng = new Rng(seed);
  b.add(vary(box(0.66, 0.14, 0.62), -0.02), M.stone, P);
  const prof = [[0.0, 0], [0.27, 0], [0.31, 0.12], [0.34, 0.42], [0.32, 0.74], [0.3, 0.84], [0.27, 0.84], [0.28, 0.74], [0.29, 0.42], [0.0, 0.42]];
  b.add(lathe(prof, 14), M.boardDark, A(P, 0, 0.14, 0));
  for (const y of [0.06, 0.32, 0.62, 0.79]) b.add(hoop([0.3, 0.342, 0.33, 0.302][[0.06, 0.32, 0.62, 0.79].indexOf(y)], 0.14 + y, 0.04, 14), rng.chance(0.4) ? M.rust : M.iron, P);
  // the water (dark, a little ash floating) and the lid
  b.add(cyl(0.285, 0.285, 0.02, 14), M.slag, A(P, 0, 0.88, 0));
  b.add(blob(0.07, { detail: 0, seed, squash: 0.15 }), M.ash, A(P, 0.1, 0.9, 0.05));
  b.add(vary(boxC(0.34, 0.04, 0.64), 0.02), M.weathered, A(P, -0.14, 0.99, 0, 0.1, 1, 0, -0.06));
  // the tap and its bucket
  b.add(cyl(0.025, 0.025, 0.12, 6).rotateX(Math.PI / 2), M.brass, A(P, 0, 0.3, 0.33));
  b.add(boxC(0.03, 0.06, 0.03), M.brass, A(P, 0, 0.27, 0.4));
  b.add(lathe([[0, 0], [0.12, 0], [0.14, 0.24], [0.13, 0.24], [0.115, 0.02], [0, 0.02]], 10), M.boardDark, A(P, 0.04, 0, 0.5));
  b.add(hoop(0.138, 0.18, 0.03, 10), M.iron, A(P, 0.04, 0, 0.5));
}

/**
 * a frame of hanging cauldrons: two splayed timber A-legs, an iron bar across (len along x, 1.75 m up), two or three
 * cauldrons on chains at different heights over a bed of cold ash and charred sticks, a ladle hooked on the bar
 */
export function cauldronFrame(b, M, P, len = 2.2, seed = 4) {
  const rng = new Rng(seed);
  const h = 1.75;
  for (const sx of [-1, 1]) {
    const x = sx * len / 2;
    b.add(beam([x, 0, -0.42], [x, h + 0.06, 0], 0.08, 0.08), M.timber, P);
    b.add(beam([x, 0, 0.42], [x, h + 0.06, 0], 0.08, 0.08), M.timber, P);
    b.add(boxC(0.06, 0.06, 0.62), M.timber, A(P, x, 0.55, 0));
  }
  b.add(new THREE.CylinderGeometry(0.035, 0.035, len + 0.3, 6).rotateZ(Math.PI / 2), M.iron, A(P, 0, h, 0));
  const hang = [[-len * 0.27, 0.42, 0.85], [len * 0.2, 0.62, 0.7]];
  if (len > 1.8) hang.push([len * 0.4, 0.3, 0.55]);
  hang.forEach(([x, drop, s], i) => {
    chain(b, M, [[x, h - 0.02, 0], [x, h - drop, 0]], 0.1, seed + i);
    cauldron(b, M, A(P, x, h - drop - 0.62 * s - 0.02, 0, rng.float(0, TAU)), s, seed + i);
    b.add(blob(0.3 * s + 0.05, { detail: 1, lump: 0.25, seed: seed + i, squash: 0.22 }), M.ash, A(P, x, 0, 0));
    for (let k = 0; k < 3; k++) b.add(boxC(0.05, 0.05, rng.float(0.25, 0.4)), M.charred, A(P, x + rng.float(-0.12, 0.12), 0.05, rng.float(-0.12, 0.12), rng.float(0, 3), 1, 0, rng.float(-0.2, 0.2)));
  });
  // a ladle hooked on the bar
  b.add(boxC(0.03, 0.7, 0.03), M.iron, A(P, -len * 0.02, h - 0.38, 0.05));
  b.add(lathe([[0, 0], [0.07, 0.0], [0.08, 0.05], [0, 0.04]], 8), M.iron, A(P, -len * 0.02, h - 0.78, 0.05));
}

/**
 * a gantry with a chain block: two timber posts with knee braces and a beam across (len along x, h up), a chain block
 * hanging under the beam, its chain down to a hook with a sling of three iron bars. Returns the hook's point.
 */
export function gantry(b, M, P, len = 2.2, h = 2.6, seed = 5) {
  const rng = new Rng(seed);
  for (const sx of [-1, 1]) {
    const x = sx * len / 2;
    b.add(litTop(box(0.14, h, 0.14), 0.15), M.timber, A(P, x, -0.05, 0));
    // splayed feet and a knee brace up to the beam
    for (const sz of [-1, 1]) b.add(beam([x, 0, sz * 0.5], [x, 0.7, sz * 0.05], 0.08, 0.08), M.timber, P);
    b.add(beam([x, h - 0.65, 0], [x - sx * 0.48, h - 0.1, 0], 0.08, 0.08), M.timber, P);
  }
  b.add(litTop(boxC(len + 0.34, 0.18, 0.16), 0.18), M.timber, A(P, 0, h + 0.02, 0));
  // the chain block: a strap, the block, its hand chain loop
  const bx = -len * 0.12;
  b.add(boxC(0.06, 0.16, 0.2), M.iron, A(P, bx, h - 0.15, 0));
  b.add(vary(boxC(0.22, 0.24, 0.16), -0.04), M.rust, A(P, bx, h - 0.35, 0));
  b.add(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 10).rotateX(Math.PI / 2), M.iron, A(P, bx, h - 0.35, 0.1));
  chain(b, M, [[bx + 0.1, h - 0.4, 0.12], [bx + 0.1, h - 1.55, 0.12], [bx + 0.14, h - 1.6, 0.12], [bx + 0.18, h - 1.55, 0.12], [bx + 0.18, h - 0.4, 0.12]], 0.08, seed + 1);
  const hy = h - 1.5;
  chain(b, M, [[bx, h - 0.48, 0], [bx, hy, 0]], 0.12, seed + 2);
  b.add(new THREE.TorusGeometry(0.07, 0.022, 3, 8, Math.PI * 1.4).rotateZ(Math.PI * 0.8), M.iron, A(P, bx, hy - 0.07, 0, Math.PI / 2));
  // the sling of bars, slung on a chain loop under the hook
  const sy = hy - 0.38;
  chain(b, M, [[bx, hy - 0.1, 0], [bx - 0.34, sy, 0]], 0.09, seed + 3);
  chain(b, M, [[bx, hy - 0.1, 0], [bx + 0.34, sy, 0]], 0.09, seed + 4);
  for (let i = 0; i < 3; i++) b.add(litTop(boxC(1.3 + rng.float(-0.1, 0.1), 0.07, 0.07), 0.22), i === 2 ? M.rust : M.iron, A(P, bx + rng.float(-0.04, 0.04), sy - 0.03 - (i === 2 ? 0.07 : 0), (i - 0.5) * 0.08 - (i === 2 ? 0.04 : 0), 0, 1, 0, rng.float(-0.03, 0.03)));
  // a crate at one post's foot
  crate(b, M, A(P, len / 2 + 0.05, 0, 0.42, 0.3), 0.5, 0.42, 0.46, 'coal', seed + 5);
  return [bx, hy, 0];
}

/** a stack of sacks: n sacks leaning and lying, some slumped (coal and grain) */
export function sackPile(b, M, P, sackFn, n = 4, seed = 6) {
  const rng = new Rng(seed);
  const spots = [[0, 0, 0, 0], [0.38, 0.02, 0.05, 0.2], [-0.36, 0.06, 0.02, 0.6], [0.14, 0.3, 0.42, 0.9], [-0.1, -0.34, 0.0, 0.4]];
  for (let i = 0; i < Math.min(n, spots.length); i++) {
    const [x, z, y, sl] = spots[i];
    sackFn(b, M, A(P, x, y, z, rng.float(0, TAU)), rng.float(0.9, 1.1), sl);
  }
}
