import * as THREE from 'three';
import { defineRamp } from '../../engine/palette.js';
import { makeVaryingMaterial } from '../../engine/material.js';
import { humanoid, heroMat, KIT_RAMPS, capsule, cylinder, cube, lathe, ring, tubeThrough, flatBottom, warp, sstep, TAU } from '../crypt/hero-kit.js';

// The little smith's body (docs/forge/DESIGN.md section 3): a rig of primitives on the crypt hero kit
// (scenes/crypt/hero-kit.js, read only), modelled in the bind pose (feet at y 0, facing +z, his left hand on +x) at
// about 1.33 m and shown at 1.05x (1.4 m to the top of the bandana). Notes: docs/forge/characters.md.
//
// A stocky, cheerful apprentice with a big round head: copper-red hair tied up under a soot-dark bandana (a knot and
// two tails at the back, a little copper ponytail), big round brass goggles pushed up on it, a soot smudge on one
// cheek; a cream shirt with rolled sleeves, a long thick leather apron with a bib, a riveted pocket and a few burn
// marks; a tool belt with a brass buckle, the small hammer on the right hip and the tongs on the left; chunky
// gauntlets; dark trousers tucked into big boots with brass toe caps. In his left fist, on a short chain, the ember
// pot: a round iron pot with holes round its belly and a glowing coal in its open top.
//
// Bones of his own: 'pot' is a second root (not under the arm), so the pot can hang from the fist, the belt hook or
// sit on the ground without fighting the arm's turn (characters-smith.js places it every frame from the pose).

// ---- ramps (5 or 6 tones, dark and cool to light and warm) ----------------------------------------------------
export const RAMP = {
  cream: 'forge.hero.cream', // the shirt
  char: 'forge.hero.char', // the trousers
  apron: 'forge.hero.apron', // the apron, the hammer's handle
  hide: 'forge.hero.hide', // gauntlets, boots, the belt, straps
  copper: 'forge.hero.copper', // the hair
  soot: 'forge.hero.soot', // the bandana, eyes, brows, the smudge
  iron: 'forge.hero.iron', // the pot, chain, hammer head, tongs, lenses
  brass: 'forge.hero.brass', // goggles' rims, toe caps, buckle, rivets
  ember: 'forge.hero.ember', // the glowing coal and the pot's holes
  gold: 'forge.hero.gold', // the coal as the golden ember (egg 10)
};
defineRamp(RAMP.cream, ['#4b4038', '#76655a', '#a08a74', '#c2ab8c', '#d8c5a4', '#e8dbbd']);
defineRamp(RAMP.char, ['#17121b', '#221b25', '#2f2731', '#3e343d', '#50444b', '#63565b']);
defineRamp(RAMP.apron, ['#2b170f', '#462616', '#643a1f', '#824e29', '#9e6636', '#b98048']);
defineRamp(RAMP.hide, ['#1a1110', '#2a1b16', '#3c281e', '#513727', '#684832', '#7f5c40']);
defineRamp(RAMP.copper, ['#3e150e', '#6a2214', '#96351a', '#bb4a1f', '#d8662b', '#ec8842']);
defineRamp(RAMP.soot, ['#17141b', '#221e27', '#2e2934', '#3c3643', '#4d4654', '#615a68']);
defineRamp(RAMP.iron, ['#18181e', '#25262e', '#363842', '#4b4e58', '#646872', '#80848e']);
defineRamp(RAMP.brass, ['#3a260c', '#664415', '#946a24', '#bc9236', '#d9b552', '#eed47e']);
defineRamp(RAMP.ember, ['#7a2610', '#b03e16', '#e06a22', '#ff9538', '#ffc062', '#ffe3a0']);
defineRamp(RAMP.gold, ['#7a5410', '#b58018', '#e8b22a', '#ffd350', '#ffe78a', '#fff4c4']);

// the body's joints (bind metres): stocky, short legs, a big head
export const DIMS = { hipY: 0.46, hipX: 0.098, chestY: 0.58, neckY: 0.88, headY: 1.1, headTop: 1.31, shoulderX: 0.22, shoulderY: 0.815, elbowY: 0.655, wristY: 0.505, kneeY: 0.25, ankleY: 0.082 };
export const SCALE = 1.05;
const HEAD = { y: 1.1, z: 0.012, rx: 0.2, ry: 0.19, rz: 0.193 };

// the fists' centres in the bind pose (hand bones sit at the wrist, the fist under it)
export const FIST_L = [DIMS.shoulderX * 1.08, DIMS.wristY - 0.035, 0.012];
export const FIST_R = [-DIMS.shoulderX * 1.08, DIMS.wristY - 0.035, 0.012];
// the ember pot: its hook (the 'pot' bone's joint) under the left fist, the chain, the bail, the pot's centre
export const POT = { chain: 0.085, bail: 0.05, r: 0.088, h: 0.17 };
export const POT_HOOK = [FIST_L[0], FIST_L[1] - 0.05, FIST_L[2] + 0.01];
const POT_TOP = POT_HOOK[1] - POT.chain; // the bail's top
const POT_Y = POT_TOP - POT.bail - 0.045; // the pot's centre
export const POT_AT = [POT_HOOK[0], POT_Y, POT_HOOK[2]];
/** how far the pot's centre hangs under its hook (the pendulum's length, bind metres) */
export const POT_LEN = POT_HOOK[1] - POT_Y;
// where its mouth is (the coal), over its centre
export const POT_MOUTH = [POT_HOOK[0], POT_Y + 0.07, POT_HOOK[2]];
// the hook on the belt (hips space) the pot hangs from while both hands work, and his mouth
export const BELT_HOOK = [0.262, 0.49, 0.045];
export const MOUTH = [0, 1.0, 0.2];
// the small hammer in the right fist: its handle down out of the fist, the head at the bottom (its striking faces
// fore and aft, so a forward swing lands it face down); the head's middle, bind metres
export const HAMMER = { len: 0.26, head: 0.12 };
export const HAMMER_HEAD = [FIST_R[0], FIST_R[1] - HAMMER.len, FIST_R[2]];
// the great hammer in the right fist (held 0.2 m from its pommel): the haft down out of the fist, the head 0.66 under it
export const GREAT = { pommel: 0.2, len: 0.66, head: 0.34, hr: 0.085 };
export const GREAT_HEAD = [FIST_R[0], FIST_R[1] - GREAT.len, FIST_R[2]];

/** an ellipsoid (rx, ry, rz) at (x, y, z), turned (ax, ay, az) about its own centre */
function ell(rx, ry, rz, x, y, z, ax = 0, ay = 0, az = 0, ws = 8, hs = 6) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.scale(rx, ry, rz);
  if (ax || ay || az) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(ax, ay, az, 'YXZ')));
  g.translate(x, y, z);
  return g;
}

// ---- the torso: a stocky barrel (the shirt), the apron lies on its front ------------------------------------------
const TORSO = [
  [0.172, 0.4], [0.196, 0.43], [0.211, 0.48], [0.219, 0.55], [0.218, 0.62], [0.21, 0.69], [0.196, 0.75],
  [0.172, 0.8], [0.14, 0.843], [0.1, 0.872], [0.055, 0.89], [0, 0.896],
];
const TORSO_Z = 0.86;
function torsoR(y) {
  if (y <= TORSO[0][1]) return TORSO[0][0];
  for (let i = 0; i < TORSO.length - 1; i++) {
    const [r0, y0] = TORSO[i], [r1, y1] = TORSO[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}
/** z of the torso's surface at (x, y), front (side 1) or back (-1), pushed out by off */
const torsoZ = (x, y, side = 1, off = 0) => side * (TORSO_Z * Math.sqrt(Math.max(0, torsoR(y) ** 2 - x * x)) + off);

/**
 * A curved slab: a box of nx by ny segments warped so its middle (u, v in -0.5..0.5) lands at (x(u, v), y(v)) with
 * its front at zf(x, y) and its back `thick` behind. The apron's bib and skirt, the pocket.
 */
function slab(nx, ny, x, y, zf, thick) {
  const g = new THREE.BoxGeometry(1, 1, 1, nx, ny, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i), w = p.getZ(i);
    const X = x(u, v), Y = y(v);
    p.setXYZ(i, X, Y, zf(X, Y) - (0.5 - w) * thick);
  }
  g.computeVertexNormals();
  return g;
}

// burn marks on the apron: [x, y, r] (scorched spots, darker and on the dark hide tones)
const BURNS = [[0.085, 0.3, 0.03], [-0.11, 0.37, 0.024], [0.04, 0.66, 0.022], [-0.06, 0.24, 0.02]];
const burnK = (x, y) => {
  let k = 0;
  for (const [bx, by, r] of BURNS) k = Math.max(k, 1 - Math.hypot(x - bx, y - by) / r);
  return Math.max(0, Math.min(1, k * 1.6));
};

/**
 * Build the materials (one skinned mesh and one draw call each) and the rig with every part added.
 * Returns { R, M } (R built, with its culling sphere).
 */
export function buildModel(owner = 'smith') {
  const M = {
    // (lampK 0.75, under the kit's 1.1: the pot hangs a hand's width from him, so a full response blew his front out
    // into one orange patch whenever it flared; lava and forges light him the same calmer way)
    cloth: heroMat(RAMP.cream, RAMP.char, { lift: 0.05, lampK: 0.75 }),
    leather: heroMat(RAMP.apron, RAMP.hide, { lift: 0.05, lampK: 0.75 }),
    skin: heroMat(KIT_RAMPS.skin, KIT_RAMPS.blush, { lift: 0.05, lampK: 0.75 }),
    hair: heroMat(RAMP.copper, RAMP.soot, { outline: 0.75, lift: 0.04, lampK: 0.75 }),
    metal: heroMat(RAMP.iron, RAMP.brass, { lift: 0.06, lampK: 0.75 }),
    // the coal and the holes: they glow by day a little and fully at night; ours alone (the owner key), so the
    // breathing, the flare and the golden ember can drive its emissive and glow
    ember: makeVaryingMaterial({ ramp: RAMP.ember, ramp2: RAMP.gold, grain: 0.04, mottle: 0, speckle: 0, ditherW: 0.12, sunK: 0.25, skyK: 0.2, wrap: 0.3, emissive: [2.2, 0.86, 0.26], emissiveDay: 0.75, emissiveNight: 1, glow: 2.5, outline: 0.3, snow: 0, wet: 0, lift: 0.14, owner }),
  };
  const R = humanoid(owner, DIMS);
  const D = R.dims;
  // bones of his own, after the standard ones
  R.bone('apron', 'hips', 0, 0.5, 0.17); // the skirt swings from the waist
  R.bone('knot', 'head', 0, 1.13, -0.2);
  R.bone('tailA', 'knot', 0.03, 1.11, -0.215); // the bandana's two tails
  R.bone('tailB', 'knot', -0.03, 1.11, -0.215);
  R.bone('pony', 'head', 0, 1.2, -0.2); // the copper ponytail out of the knot
  R.bone('goggles', 'head', 0, HEAD.y, HEAD.z); // at the head's middle: turned down, they come over his eyes
  R.bone('hammer', 'handR', ...FIST_R); // the small hammer in his fist (shown while he uses it)
  R.bone('great', 'handR', ...FIST_R); // the great hammer (the finale's)
  R.bone('held', 'handR', ...FIST_R); // anything else he carries (drawn by its owner off this bone's matrix)
  R.bone('pot', null, ...POT_HOOK); // the ember pot: a root of its own, placed every frame
  R.bone('air', null, ...FIST_R); // the small hammer in the air (the flip idle): a root of its own, placed every frame

  const SOOT = { blend: 1 };
  const CHAR = { blend: 1 };
  const HIDE = { blend: 1 };
  const BRASS = { blend: 1 };

  // ---- the shirt: a cream barrel, a soft open collar; the trousers' seat under it ----
  const upperW = (x, y) => sstep(0.5, 0.64, y);
  const lath = (lo, hi) => {
    const pts = TORSO.filter(([, y]) => y >= lo && y <= hi);
    if (pts[0][1] > lo) pts.unshift([torsoR(lo), lo]);
    if (lo <= 0.4) pts.unshift([0, 0.398]);
    return pts;
  };
  R.add(lathe(lath(0.55, 0.9), 16, TORSO_Z), M.cloth, 'chest', { bone2: 'hips', weight: upperW, light: (x, y) => 0.03 * sstep(0.78, 0.86, y) - 0.03 * (1 - sstep(0.6, 0.7, y)) });
  R.add(lathe(lath(0.4, 0.56), 16, TORSO_Z), M.cloth, 'chest', { bone2: 'hips', weight: upperW, light: -0.04 });
  // the collar: two soft cream points either side of the opening, the opening's skin
  for (const sd of [1, -1]) R.add(ell(0.06, 0.022, 0.035, sd * 0.055, 0.878, 0.105, -0.5, sd * 0.4, sd * 0.35, 7, 4), M.cloth, 'chest', { light: 0.06 });
  R.add(ell(0.04, 0.03, 0.02, 0, 0.865, 0.122, -0.4, 0, 0, 6, 4), M.skin, 'chest', { light: -0.04 });
  // the seat of the trousers (dark), seen at the back and when he sits
  R.add(ell(0.185, 0.09, 0.15, 0, 0.42, -0.01, 0, 0, 0, 12, 6), M.cloth, 'hips', { ...CHAR, light: -0.02 });

  // ---- the apron: a bib on the chest, a long skirt on its own bone, a neck strap, ties at the back ----
  // the bib: from the waist up over the chest, narrower at the top
  const bibX = (u, v) => u * (0.3 - 0.12 * (v + 0.5));
  const bibY = (v) => 0.5 + (v + 0.5) * 0.31;
  const bibZ = (x, y) => torsoZ(Math.min(Math.abs(x), torsoR(y) - 0.01), y, 1, 0.012) + 0.016;
  const burnLight = (x, y) => -0.16 * burnK(x, y) + 0.025 * Math.sin(y * 70 + x * 9);
  R.add(slab(6, 6, bibX, bibY, bibZ, 0.022), M.leather, 'chest', { bone2: 'hips', weight: upperW, light: (x, y) => burnLight(x, y) + 0.04 * sstep(0.74, 0.8, y), blend: (x, y) => 0.7 * burnK(x, y) });
  // the bib's hem, a rolled edge along its top
  R.add(tubeThrough([[-0.098, 0.81, bibZ(-0.098, 0.81) - 0.004], [0, 0.812, bibZ(0, 0.812) + 0.002], [0.098, 0.81, bibZ(0.098, 0.81) - 0.004]], 0.011, 4, 10), M.leather, 'chest', { light: 0.05 });
  // the neck strap
  for (const sd of [1, -1]) R.add(tubeThrough([[sd * 0.09, 0.805, bibZ(0.09, 0.805) - 0.01], [sd * 0.1, 0.86, 0.08], [sd * 0.085, 0.9, -0.02], [0, 0.905, -0.075]], 0.011, 4, 10), M.leather, 'chest', { ...HIDE, light: -0.04 });
  // the skirt (bone apron): from under the belt to below his knees, a gentle curve round his legs, flaring a little
  const skX = (u, v) => u * (0.38 + 0.06 * (0.5 - v));
  const skY = (v) => 0.205 + (v + 0.5) * 0.3;
  const skZ = (x, y) => {
    const t = sstep(0.505, 0.33, y);
    const top = Math.max(0.05, torsoZ(Math.min(Math.abs(x), 0.205), 0.5, 1, 0.012)) + 0.016;
    const bot = 0.205 - 1.15 * x * x;
    return top + (bot - top) * t;
  };
  R.add(slab(8, 9, skX, skY, skZ, 0.024), M.leather, 'apron', { light: (x, y) => burnLight(x, y) - 0.06 * (1 - sstep(0.21, 0.26, y)) + 0.02 * sstep(0.42, 0.5, y), blend: (x, y) => 0.7 * burnK(x, y) });
  // the hem, a touch darker and thicker
  R.add(tubeThrough([[-0.215, 0.207, skZ(-0.215, 0.207) - 0.012], [0, 0.205, skZ(0, 0.205) - 0.012], [0.215, 0.207, skZ(0.215, 0.207) - 0.012]], 0.013, 4, 12), M.leather, 'apron', { light: -0.08 });
  // the riveted pocket (on his left), brass rivets at its corners
  const pkX = (u) => 0.075 + u * 0.13;
  const pkY = (v) => 0.31 + (v + 0.5) * 0.1;
  R.add(slab(2, 2, pkX, pkY, (x, y) => skZ(x, y) + 0.012, 0.016), M.leather, 'apron', { light: (x, y) => 0.06 - 0.1 * sstep(0.395, 0.41, y) });
  for (const [rx, ry] of [[0.015, 0.405], [0.135, 0.405], [0.015, 0.318], [0.135, 0.318]]) R.add(ell(0.009, 0.009, 0.006, rx, ry, skZ(rx, ry) + 0.022, 0, 0, 0, 5, 3), M.metal, 'apron', { ...BRASS, light: 0.08 });
  // a chalk stick and a file poking out of the pocket
  R.add(cube(0.014, 0.05, 0.012, 0.1, 0.42, skZ(0.1, 0.42) + 0.006), M.cloth, 'apron', { light: 0.08 });
  R.add(cube(0.012, 0.06, 0.01, 0.12, 0.425, skZ(0.12, 0.425) + 0.004, 0, 0, -0.2), M.metal, 'apron', { light: 0.02 });
  // the apron's ties at the back: two straps from the waist's sides, a bow
  R.add(ell(0.035, 0.026, 0.02, 0, 0.5, torsoZ(0, 0.5, -1, 0.02), 0, 0, 0, 6, 4), M.leather, 'hips', { ...HIDE, light: 0.04 });
  for (const sd of [1, -1]) {
    R.add(ell(0.045, 0.022, 0.014, sd * 0.045, 0.505, torsoZ(sd * 0.04, 0.5, -1, 0.022), 0, 0, sd * 0.35, 6, 4), M.leather, 'hips', { ...HIDE, light: 0.02 });
    R.add(cube(0.018, 0.08, 0.008, sd * 0.03, 0.455, torsoZ(0.03, 0.47, -1, 0.02), 0.05, 0, sd * 0.2), M.leather, 'hips', { ...HIDE, light: -0.04 });
  }

  // ---- the tool belt: dark hide over the apron, a brass buckle; the hammer (right) and tongs (left) on it ----
  const belt = warp(lathe([[0.214, 0.488], [0.219, 0.497], [0.219, 0.528], [0.214, 0.537]], 18, 1), (v) => {
    v.z *= v.z > 0 ? 1.06 : 0.86;
  });
  R.add(belt, M.leather, 'hips', { ...HIDE, light: (x, y) => 0.03 * sstep(0.52, 0.535, y) });
  R.add(cube(0.058, 0.044, 0.014, 0, 0.512, 0.236), M.metal, 'hips', { ...BRASS, light: 0.06 });
  R.add(cube(0.032, 0.022, 0.008, 0, 0.512, 0.244), M.leather, 'hips', { ...HIDE, light: -0.06 });
  // the small hammer hung head up through a loop on his right hip (shown when it is in his fist instead: 'hammerHand')
  const hb = [-0.228, 0.06];
  R.add(cylinder([hb[0], 0.53, hb[1]], [hb[0] - 0.008, 0.3, hb[1] + 0.012], 0.016, 0.014, 6), M.leather, 'hips', { tag: 'hammerBelt', light: (x, y) => 0.08 - 0.08 * sstep(0.34, 0.3, y) });
  R.add(cube(0.045, 0.05, HAMMER.head, hb[0], 0.553, hb[1]), M.metal, 'hips', { tag: 'hammerBelt', light: (x, y, z) => 0.03 + 0.06 * sstep(0.565, 0.58, y) });
  R.add(ring(0.024, 0.008, hb[0], 0.505, hb[1], Math.PI / 2, 0, 8, 3), M.leather, 'hips', { ...HIDE, light: -0.05 });
  // the tongs on his left hip, a little behind: two long iron arms crossed at a rivet, jaws down
  const tx = 0.215, tz = -0.07;
  for (const sd of [1, -1]) R.add(tubeThrough([[tx + sd * 0.01, 0.53, tz], [tx + sd * 0.004, 0.42, tz - 0.004], [tx - sd * 0.008, 0.3, tz - 0.01], [tx - sd * 0.016, 0.24, tz - 0.012]], 0.008, 4, 10), M.metal, 'hips', { light: -0.02 });
  R.add(ell(0.012, 0.012, 0.012, tx, 0.43, tz - 0.004, 0, 0, 0, 5, 3), M.metal, 'hips', { ...BRASS, light: -0.04 });
  R.add(ring(0.022, 0.008, tx, 0.505, tz, Math.PI / 2, 0, 8, 3), M.leather, 'hips', { ...HIDE, light: -0.05 });

  // ---- arms: rolled cream sleeves, bare forearms, chunky gauntlets with flared cuffs ----
  for (const [S, sd] of [['L', 1], ['R', -1]]) {
    const x = sd * D.shoulderX;
    R.add(ell(0.082, 0.078, 0.08, x * 0.96, 0.79, 0, 0, 0, 0, 9, 7), M.cloth, 'arm' + S, { light: 0.03 });
    R.add(ell(0.07, 0.062, 0.07, x * 1.02, 0.715, 0.002, 0, 0, sd * 0.05, 8, 6), M.cloth, 'arm' + S, { light: -0.02 });
    // the rolled sleeve: a fat cream roll above the elbow
    R.add(ring(0.062, 0.022, x * 1.04, 0.672, 0.002, Math.PI / 2, 0, 12, 5), M.cloth, 'arm' + S, { light: (px, py) => 0.06 * sstep(0.665, 0.69, py) - 0.02 });
    // the bare forearm, then the gauntlet's flared cuff and the fist
    R.add(capsule([x * 1.055, 0.645, 0.004], [x * 1.075, 0.59, 0.006], 0.046, 6), M.skin, 'fore' + S, { light: 0.0 });
    R.add(cylinder([x * 1.08, 0.505, 0.008], [x * 1.074, 0.592, 0.006], 0.058, 0.072, 10, true), M.leather, 'fore' + S, { ...HIDE, light: (px, py) => 0.06 * sstep(0.565, 0.59, py) - 0.02 });
    R.add(ring(0.071, 0.01, x * 1.074, 0.59, 0.006, Math.PI / 2, 0, 12, 3), M.leather, 'fore' + S, { ...HIDE, light: 0.06 });
    const [fx, fy, fz] = S === 'L' ? FIST_L : FIST_R;
    R.add(ell(0.064, 0.07, 0.066, fx, fy, fz, 0, 0, 0, 9, 7), M.leather, 'hand' + S, { ...HIDE, light: (px, py) => 0.05 * sstep(fy - 0.03, fy + 0.05, py) });
    R.add(ell(0.026, 0.036, 0.026, fx - sd * 0.04, fy + 0.012, fz + 0.048, 0.3, 0, -sd * 0.5, 6, 5), M.leather, 'hand' + S, { ...HIDE, light: 0.03 });
    // the knuckles' seam, a darker band
    R.add(cylinder([fx, fy - 0.014, fz], [fx, fy + 0.002, fz], 0.064, 0.065, 9, true), M.leather, 'hand' + S, { ...HIDE, light: -0.08 });
  }

  // ---- legs: dark trousers, big boots with a turned-down cuff and brass toe caps ----
  for (const [S, sd] of [['L', 1], ['R', -1]]) {
    const x = sd * D.hipX;
    R.add(capsule([x, 0.43, 0], [x, 0.28, 0.002], 0.08, 8), M.cloth, 'thigh' + S, CHAR);
    R.add(capsule([x, 0.27, 0.002], [x, 0.17, 0.006], 0.07, 8), M.cloth, 'shin' + S, { ...CHAR, light: (px, py) => -0.04 * sstep(0.21, 0.17, py) });
    // the boot's shaft and its cuff
    R.add(cylinder([x, 0.07, 0.014], [x, 0.18, 0.008], 0.08, 0.076, 10), M.leather, 'shin' + S, { ...HIDE, light: 0.0 });
    R.add(cylinder([x, 0.165, 0.008], [x, 0.2, 0.006], 0.088, 0.092, 10, true), M.leather, 'shin' + S, { ...HIDE, light: (px, py) => 0.08 * sstep(0.185, 0.2, py) });
    R.add(ring(0.09, 0.012, x, 0.2, 0.006, Math.PI / 2, 0, 12, 3), M.leather, 'shin' + S, { ...HIDE, light: 0.06 });
    // the foot: a big rounded toe, a thick sole, the brass cap over the toe
    R.add(flatBottom(ell(0.088, 0.072, 0.14, x, 0.062, 0.045, 0, 0, 0, 10, 7), 0.024), M.leather, 'foot' + S, { ...HIDE, light: (px, py, pz) => 0.04 * sstep(0.06, 0.12, py) });
    R.add(cube(0.16, 0.03, 0.27, x, 0.016, 0.046), M.leather, 'foot' + S, { ...HIDE, light: -0.2 });
    R.add(flatBottom(ell(0.07, 0.046, 0.046, x, 0.05, 0.162, 0, 0, 0, 9, 6), 0.03), M.metal, 'foot' + S, { ...BRASS, light: (px, py, pz) => -0.06 + 0.07 * sstep(0.06, 0.09, py) });
  }

  // ---- head: a big round face, rosy cheeks, a button nose, a wide smile, a soot smudge on his left cheek ----
  const hy = HEAD.y, hz = HEAD.z;
  R.add(ell(HEAD.rx, HEAD.ry, HEAD.rz, 0, hy, hz, 0, 0, 0, 16, 11), M.skin, 'head', { light: (x, y) => 0.02 * sstep(1.0, 1.16, y) - 0.035 * (1 - sstep(0.93, 1.0, y)) });
  // ears
  for (const sd of [1, -1]) R.add(ell(0.03, 0.045, 0.026, sd * 0.198, 1.085, -0.002, 0, 0, sd * 0.2, 6, 5), M.skin, 'head', { light: -0.03 });
  // eyes (dark dots, they blink), brows (soot), cheeks (blush), nose, the smile
  for (const sd of [1, -1]) {
    R.add(ell(0.028, 0.04, 0.012, sd * 0.07, 1.118, 0.19, -0.15, 0, 0, 6, 5), M.hair, 'head', { tag: 'eyes', ...SOOT, light: -0.25 });
    // copper brows (a redhead's), a touch higher: dark ones merged with the eye on the shaded side into one blot
    R.add(ell(0.032, 0.01, 0.012, sd * 0.076, 1.18, 0.176, -0.25, 0, sd * -0.12, 6, 3), M.hair, 'head', { light: -0.08 });
    R.add(ell(0.04, 0.026, 0.014, sd * 0.124, 1.058, 0.16, 0, sd * 0.5, 0, 6, 4), M.skin, 'head', { blend: 1, light: 0.03 });
  }
  R.add(ell(0.034, 0.03, 0.03, 0, 1.076, 0.208, 0, 0, 0, 7, 5), M.skin, 'head', { blend: 0.55, light: 0.07 });
  R.add(tubeThrough([[-0.046, 1.022, 0.182], [0, 1.006, 0.197], [0.046, 1.022, 0.182]], 0.008, 4, 8), M.hair, 'head', { ...SOOT, light: -0.2 });
  // the soot smudge on his left cheek (+x): a soft grey-violet streak over the blush
  // (low on the cheek and pale, a smear rather than a patch: up by the eye it read as a black eye)
  R.add(ell(0.036, 0.011, 0.008, 0.128, 1.014, 0.162, 0.15, 0.62, 0.3, 6, 3), M.hair, 'head', { ...SOOT, light: 0.3 });
  R.add(ell(0.016, 0.008, 0.007, 0.152, 1.034, 0.146, 0.1, 0.75, 0.2, 5, 3), M.hair, 'head', { ...SOOT, light: 0.33 });

  // ---- hair: a copper fringe under the bandana's edge, tufts over the ears, the ponytail out at the back ----
  // (small locks peeking out under the bandana's edge, the forehead clear above his brows)
  const fringe = [[-0.115, 1.232, 0.128, -0.3], [-0.058, 1.245, 0.148, -0.12], [0.004, 1.242, 0.155, 0.06], [0.062, 1.246, 0.146, 0.2], [0.118, 1.23, 0.124, 0.32]];
  for (const [fx, fy, fz, rz] of fringe) R.add(ell(0.042, 0.03, 0.024, fx, fy, fz, 0.7, Math.atan2(fx, 0.2) * 0.8, rz, 7, 5), M.hair, 'head', { light: (x, y) => 0.06 * sstep(1.22, 1.25, y) - 0.03 });
  for (const sd of [1, -1]) {
    R.add(ell(0.04, 0.06, 0.05, sd * 0.188, 1.135, 0.04, 0, 0, sd * 0.15, 7, 5), M.hair, 'head', { light: 0.02 });
    R.add(ell(0.03, 0.05, 0.04, sd * 0.17, 1.12, -0.11, 0, 0, sd * 0.1, 6, 5), M.hair, 'head', { light: -0.03 });
  }
  // the ponytail (bone pony): a fat copper tuft out of the knot, tied with a soot band
  R.add(ell(0.05, 0.07, 0.05, 0, 1.15, -0.245, -0.5, 0, 0, 8, 6), M.hair, 'pony', { light: (x, y) => 0.05 * sstep(1.12, 1.2, y) });
  R.add(ell(0.036, 0.05, 0.036, 0, 1.095, -0.27, -0.25, 0, 0, 7, 5), M.hair, 'pony', { light: 0.02 });
  R.add(ring(0.032, 0.012, 0, 1.2, -0.228, Math.PI / 2 - 0.5, 0, 9, 3), M.hair, 'pony', { ...SOOT, light: 0.04 });

  // ---- the bandana: a soot-dark cap tied over the hair, its front edge high on the brow, a knot and two tails ----
  // (its front edge high on the brow, about 50 degrees up the head, so from the camera's 30 degrees his face fills the
  // middle of the head; the back edge just under the head's equator, where the knot is)
  const BAND = { theta: 1.2, tilt: 0.5, r: 0.214 };
  const band = new THREE.SphereGeometry(BAND.r, 18, 8, 0, TAU, 0, BAND.theta);
  band.scale(1.01, 0.98, 1.0);
  band.rotateX(-BAND.tilt);
  band.translate(0, hy + 0.005, hz - 0.004);
  // (look round 2, R2-C1: every bandana part carries the tag 'bandana', so egg 13's geyser hat can fly it off his head;
  // under it a copper crown of hair, tag 'bareHair', shown only while the bandana is off)
  const crown = new THREE.SphereGeometry(BAND.r * 0.975, 14, 6, 0, TAU, 0, BAND.theta * 0.96);
  crown.scale(1.01, 0.98, 1.0);
  crown.rotateX(-BAND.tilt);
  crown.translate(0, hy + 0.003, hz - 0.004);
  R.add(crown, M.hair, 'head', { tag: 'bareHair', light: (x, y, z) => 0.07 * sstep(1.24, 1.32, y) + 0.04 * Math.sin(Math.atan2(x, z) * 11 + y * 40) - 0.02 });
  R.add(band, M.hair, 'head', { tag: 'bandana', ...SOOT, light: (x, y, z) => 0.05 * sstep(1.26, 1.31, y) + 0.025 * Math.sin(Math.atan2(x, z) * 7 + y * 30) });
  // its rolled edge round the head (tilted like the cap)
  const edge = new THREE.TorusGeometry(BAND.r * Math.sin(BAND.theta) - 0.002, 0.014, 4, 20);
  edge.rotateX(Math.PI / 2);
  edge.translate(0, BAND.r * Math.cos(BAND.theta) + 0.002, 0);
  edge.rotateX(-BAND.tilt);
  edge.translate(0, hy + 0.005, hz - 0.004);
  R.add(edge, M.hair, 'head', { tag: 'bandana', ...SOOT, light: 0.07 });
  // the knot at the back of his head, and the two tails (bones tailA, tailB) that flutter
  R.add(ell(0.045, 0.036, 0.032, 0, 1.13, -0.205, 0, 0, 0, 7, 5), M.hair, 'knot', { tag: 'bandana', ...SOOT, light: 0.04 });
  for (const [bone, sd] of [['tailA', 1], ['tailB', -1]]) {
    R.add(cube(0.042, 0.1, 0.014, sd * 0.032, 1.06, -0.222, 0.12, 0, sd * 0.18), M.hair, bone, { tag: 'bandana', ...SOOT, light: (x, y) => 0.03 - 0.06 * sstep(1.04, 1.0, y) });
    R.add(cube(0.036, 0.03, 0.012, sd * 0.042, 1.005, -0.228, 0.12, 0, sd * 0.3), M.hair, bone, { tag: 'bandana', ...SOOT, light: -0.05 });
  }

  // ---- the goggles: big round brass rims with dark lenses, pushed up on the bandana's front, a strap round it ----
  // (high on the bandana, on the strap's front, tipped well back: from the camera's 30 degrees they sit over the
  // fringe and leave his eyes clear)
  const gTip = -1.08;
  const gy = 1.306, gz = 0.124;
  for (const sd of [1, -1]) {
    const gx = sd * 0.066;
    R.add(new THREE.CylinderGeometry(0.05, 0.052, 0.032, 12).rotateX(Math.PI / 2 + gTip).translate(gx, gy, gz), M.metal, 'goggles', { ...BRASS, light: (x, y) => 0.02 + 0.08 * sstep(gy, gy + 0.04, y) });
    R.add(new THREE.CylinderGeometry(0.037, 0.037, 0.012, 10).rotateX(Math.PI / 2 + gTip).translate(gx, gy + 0.016 * Math.sin(-gTip), gz + 0.016 * Math.cos(gTip)), M.metal, 'goggles', { light: (x, y) => -0.05 + 0.22 * sstep(gy + 0.01, gy + 0.035, y) });
  }
  R.add(cube(0.046, 0.016, 0.02, 0, gy + 0.004, gz + 0.008, gTip), M.metal, 'goggles', BRASS);
  // the strap: a ring tilted 34 degrees, through the goggles at the front (63 degrees up) and round the back of his
  // head just over the knot
  const strap = new THREE.TorusGeometry(0.193, 0.012, 3, 22);
  strap.rotateX(Math.PI / 2);
  strap.rotateX(-0.593);
  strap.translate(0, hy + 0.088, hz - 0.06);
  R.add(strap, M.leather, 'goggles', { ...HIDE, light: -0.02 });

  // ---- the small hammer in his fist (bone hammer): the handle down out of the fist, the head at its foot ----
  const [rfx, rfy, rfz] = FIST_R;
  R.add(cylinder([rfx, rfy + 0.07, rfz], [rfx, rfy - HAMMER.len + 0.02, rfz], 0.016, 0.017, 6), M.leather, 'hammer', { tag: 'hammerHand', light: 0.08 });
  R.add(cube(0.046, 0.052, HAMMER.head, rfx, rfy - HAMMER.len, rfz), M.metal, 'hammer', { tag: 'hammerHand', light: (x, y, z) => 0.03 + 0.07 * sstep(0.04, 0.06, Math.abs(z - rfz)) });
  // the same hammer on the 'air' bone, shown while it flies (the flip idle)
  R.add(cylinder([rfx, rfy + 0.07, rfz], [rfx, rfy - HAMMER.len + 0.02, rfz], 0.016, 0.017, 6), M.leather, 'air', { tag: 'hammerAir', light: 0.08 });
  R.add(cube(0.046, 0.052, HAMMER.head, rfx, rfy - HAMMER.len, rfz), M.metal, 'air', { tag: 'hammerAir', light: (x, y, z) => 0.03 + 0.07 * sstep(0.04, 0.06, Math.abs(z - rfz)) });

  // ---- the great hammer (bone great, the finale's): a long wooden haft, a big banded iron head ----
  const G = GREAT, gh = rfy - G.len;
  R.add(cylinder([rfx, rfy + G.pommel, rfz], [rfx, gh + 0.02, rfz], 0.024, 0.027, 7), M.leather, 'great', { tag: 'great', light: (x, y) => 0.09 + 0.02 * Math.sin(y * 60) });
  R.add(ell(0.032, 0.026, 0.032, rfx, rfy + G.pommel, rfz, 0, 0, 0, 7, 4), M.metal, 'great', { tag: 'great', ...BRASS, light: 0.02 });
  for (const wy of [rfy - 0.03, rfy + 0.06]) R.add(cylinder([rfx, wy - 0.02, rfz], [rfx, wy + 0.02, rfz], 0.029, 0.029, 7), M.leather, 'great', { tag: 'great', ...HIDE, light: -0.04 });
  R.add(cube(G.hr * 1.75, G.hr * 1.9, G.head, rfx, gh, rfz), M.metal, 'great', { tag: 'great', light: (x, y, z) => 0.02 + 0.06 * sstep(0.12, 0.17, Math.abs(z - rfz)) });
  for (const bz of [-0.115, 0.115]) R.add(cube(G.hr * 1.95, G.hr * 2.08, 0.03, rfx, gh, rfz + bz), M.metal, 'great', { tag: 'great', ...BRASS, light: 0.03 });
  // its striking faces a touch brighter (polished by use)
  for (const fz of [-1, 1]) R.add(cube(G.hr * 1.5, G.hr * 1.6, 0.012, rfx, gh, rfz + fz * (G.head / 2 + 0.004)), M.metal, 'great', { tag: 'great', light: 0.12 });

  // ---- the ember pot (bone pot, hung from its hook): chain links, a bail, a round iron pot, glowing holes, the coal ----
  const [px, , pz] = POT_HOOK;
  const py = POT_Y;
  // the chain: three links, alternately turned, from the hook down to the bail's ring
  for (let i = 0; i < 3; i++) {
    const ly = POT_HOOK[1] - 0.018 - i * 0.03;
    R.add(new THREE.TorusGeometry(0.013, 0.0045, 3, 7).scale(1, 1.45, 1).rotateY(i % 2 ? Math.PI / 2 : 0).translate(px, ly, pz), M.metal, 'pot', { light: 0.04 });
  }
  R.add(ring(0.014, 0.005, px, POT_TOP + 0.005, pz, 0, 0, 7, 3), M.metal, 'pot', { light: 0.02 });
  // the bail: an arch over the pot from its two lugs
  const bR = POT.r * 0.92;
  R.add(tubeThrough([[px - bR, py + 0.05, pz], [px - bR * 0.75, py + 0.082, pz], [px, POT_TOP, pz], [px + bR * 0.75, py + 0.082, pz], [px + bR, py + 0.05, pz]], 0.006, 3, 14), M.metal, 'pot', { light: -0.02 });
  for (const sd of [1, -1]) R.add(ell(0.014, 0.014, 0.014, px + sd * bR, py + 0.048, pz, 0, 0, 0, 5, 3), M.metal, 'pot', { light: 0.02 });
  // the pot: a round iron belly, a thick rolled rim, a knob underneath
  const r = POT.r;
  const prof = [[0, -0.088], [0.04, -0.086], [0.07, -0.072], [0.086, -0.045], [0.091, -0.01], [0.088, 0.02], [0.078, 0.046], [0.064, 0.06], [0.066, 0.068], [0.072, 0.07], [0.07, 0.076], [0.058, 0.074], [0.05, 0.062]].map(([a, b]) => [a * (r / 0.088), b]);
  const pot = lathe(prof, 14, 1);
  pot.translate(px, py, pz);
  R.add(pot, M.metal, 'pot', { light: (x, y, z) => 0.05 * sstep(py + 0.02, py + 0.07, y) - 0.06 * (1 - sstep(py - 0.07, py - 0.03, y)) + 0.025 * Math.sin(Math.atan2(x - px, z - pz) * 5) });
  R.add(ell(0.022, 0.012, 0.022, px, py - 0.09, pz, 0, 0, 0, 6, 3), M.metal, 'pot', { light: -0.08 });
  // the holes round its belly (glowing): two rows, staggered, standing a hair out of the iron
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    for (const [hy2, off, w, h] of [[0.004, 0, 0.026, 0.024], [-0.036, 0.5, 0.02, 0.018]]) {
      const aa = a + (off * TAU) / 9;
      const rr = hy2 > -0.01 ? r * 1.03 : r * 0.93;
      R.add(cube(w, h, 0.012, px + Math.sin(aa) * rr, py + hy2, pz + Math.cos(aa) * rr, 0, aa, 0), M.ember, 'pot', { light: hy2 > -0.01 ? 0.04 : -0.04 });
    }
  }
  // the coal in its open top: a glowing heap, a few dark cinders on it
  R.add(ell(0.052, 0.022, 0.052, px, py + 0.066, pz, 0, 0, 0, 9, 4), M.ember, 'pot', { light: (x, y) => 0.1 * sstep(py + 0.06, py + 0.085, y) });
  for (const [cx, cz, s] of [[0.022, 0.012, 0.016], [-0.018, -0.02, 0.014], [-0.02, 0.022, 0.012]]) R.add(ell(s, s * 0.7, s, px + cx, py + 0.078, pz + cz, 0, 0, 0, 5, 3), M.metal, 'pot', { light: -0.1 });
  // the golden ember (egg 10): a thin glowing gold rim on the pot's lip and a band round its belly over the holes,
  // shown only while it burns gold (tag goldRim; the ember material runs on the gold ramp then)
  R.add(ring(0.071 * (r / 0.088), 0.0075, px, py + 0.072, pz, Math.PI / 2, 0, 16, 3), M.ember, 'pot', { tag: 'goldRim', light: 0.08 });
  R.add(ring(r * 1.035, 0.006, px, py + 0.028, pz, Math.PI / 2, 0, 16, 3), M.ember, 'pot', { tag: 'goldRim', light: 0.04 });
  R.add(ring(r * 1.0, 0.006, px, py - 0.062, pz, Math.PI / 2, 0, 16, 3), M.ember, 'pot', { tag: 'goldRim', light: 0.0 });
  // the Old Smith's lost lantern (egg 12), hung on the chain once found: a tiny brass lantern, its glass on the
  // golden tones (tag lantern, hidden until then)
  const lx = px - 0.035, ly = POT_HOOK[1] - 0.055;
  R.add(cylinder([px, POT_HOOK[1] - 0.035, pz], [lx, ly + 0.03, pz], 0.003, 0.003, 3), M.metal, 'pot', { tag: 'lantern', light: -0.05 });
  R.add(new THREE.ConeGeometry(0.022, 0.018, 4).rotateY(Math.PI / 4).translate(lx, ly + 0.02, pz), M.metal, 'pot', { tag: 'lantern', ...BRASS, light: 0.05 });
  R.add(cube(0.026, 0.032, 0.026, lx, ly, pz), M.ember, 'pot', { tag: 'lantern', blend: 1, light: 0.06 });
  R.add(cube(0.032, 0.008, 0.032, lx, ly - 0.019, pz), M.metal, 'pot', { tag: 'lantern', ...BRASS, light: -0.04 });

  // the culling sphere (bind metres): the body, the raised hammer, the great hammer on his shoulder
  R.build({ center: [0, 0.85, 0], radius: 1.55 });
  for (const t of ['hammerHand', 'hammerAir', 'great', 'lantern', 'goldRim', 'bareHair']) R.show(t, false);
  return { R, M };
}
