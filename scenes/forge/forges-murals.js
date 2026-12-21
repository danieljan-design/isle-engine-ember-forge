import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { groundFor } from '../../engine/ground.js';
import { FBuilder, defineRamps, inFamily } from './forges-mat.js';
import { TAU, A, at, box, boxC, vary, rock } from './forges-kit.js';
import { Rng } from '../../engine/noise.js';
import { gable } from '../../engine/geo.js';

// The seven murals (DESIGN.md section 7): carved stone reliefs telling the story without words.
//   1 the Old Smith and the tortoise at the Great Forge, the town busy   (Cinder Square)
//   2 the town's folk at work: the golem, sprites, crabs, moths, beetles  (the Bellows Works)
//   3 the volcano's sneeze, the great hammer flying apart                 (the Old Mine)
//   4 the tortoise curling up in the lava, the forges going out           (the Lava Lake causeway)
//   5 the Old Smith giving the small apprentice the pot with the ember    (the Lantern Row's guildhall)
//   6 an empty frame with a hammer's outline cut in it                    (the Great Forge)
//   7 the apprentice and the tortoise together (shown after the finale)    (the Great Forge)
// Each picture is drawn once in a small shape language on a 48 x 30 grid (PICS below), then made two ways: a relief
// (each cell raised to its level, greedy-merged into slabs and step walls, the ground cut back darker, the hot parts
// in a glowing stone that warms when the nearest forge burns) set in a stone stele, and a picture card for the HUD
// (muralImage(i): a canvas in the scene's pixel style, the relief shaded from the upper left in the story's colours).
// Murals 6 and 7 are carved into the cliff face either side of the great door, above the bellows arms; their anchors
// keep the plan's spots on the terrace as the place to stand and look.

const GW = 48, GH = 30; // the picture grid
const CELL = 0.065; // metres a cell (a 3.1 x 1.95 m panel: big enough to read at play zoom)
const LEVEL = 0.042; // metres a relief level
// (look round 1, F3: only the small hot details glow, an ember, a seam, a spark, an eye, the flames in a furnace's
// mouth; the furnace's mouth itself and the lava are painted, never a backlit field)
const HOT = new Set(['glow', 'seam', 'ember', 'spark', 'eye']);
// the relief's faded paint by colour key: [material class, ramp blend, light shift] (stone: the carved ground and
// frame; paintA terracotta / bone; paintB slate / soot; hot: the glowing stone)
const PAINT = {
  fire: ['A', 0, -0.1], lava: ['A', 0, 0.0],
  smith: ['A', 0, 0], apron: ['A', 0, 0.06], boot: ['A', 0, -0.12], wood: ['A', 0, 0.02], leather: ['A', 0, -0.04], copper: ['A', 0, 0.1], roof: ['A', 0, 0.04], brass: ['A', 0, 0.18],
  skin: ['A', 1, 0.04], hair: ['A', 1, 0.14], shirt: ['A', 1, 0.08], moon: ['A', 1, 0.14], smoke: ['A', 1, -0.02], moth: ['A', 1, 0.02], tort: ['A', 1, -0.06], ash: ['A', 1, -0.08],
  shell: ['B', 0, 0.04], golem: ['B', 0, 0.08], iron: ['B', 0, 0], volcano: ['B', 0, -0.04], house: ['B', 0, 0.02], ore: ['B', 0, -0.02],
  sprite: ['B', 1, 0], beetle: ['B', 1, 0.04], band: ['B', 1, 0],
};
const classOf = (k) => (HOT.has(k) ? 'H' : PAINT[k] ? PAINT[k][0] : 'S');

// ---- the shape language: e ellipse [cx, cy, rx, ry], c circle [cx, cy, r], r rect [x0, y0, x1, y1], p polygon
// [[x, y]...], l line [[x, y]...] (w wide), ring [cx, cy, r0, r1]; h the relief level (-1 cut in, 0 the ground, 1..3
// raised), k the colour key, y0 / y1 clip below / above ----
const E = (cx, cy, rx, ry, h, k, o = {}) => ({ t: 'e', a: [cx, cy, rx, ry], h, k, ...o });
const C = (cx, cy, r, h, k, o = {}) => ({ t: 'e', a: [cx, cy, r, r], h, k, ...o });
const R = (x0, y0, x1, y1, h, k, o = {}) => ({ t: 'r', a: [x0, y0, x1, y1], h, k, ...o });
const Pg = (pts, h, k, o = {}) => ({ t: 'p', a: pts, h, k, ...o });
const Ln = (pts, w, h, k, o = {}) => ({ t: 'l', a: pts, w, h, k, ...o });
const Rg = (cx, cy, r0, r1, h, k, o = {}) => ({ t: 'ring', a: [cx, cy, r0, r1], h, k, ...o });

/** a little house with a pitched roof and a chimney (x the left foot) */
const house = (x, y, w, hgt, h = 1, chim = true) => [
  R(x, y, x + w, y + hgt, h, 'house'),
  Pg([[x - 0.6, y + hgt], [x + w / 2, y + hgt + w * 0.55], [x + w + 0.6, y + hgt]], h + 1, 'roof'),
  ...(chim ? [R(x + w * 0.65, y + hgt, x + w * 0.65 + 1.2, y + hgt + w * 0.75, h + 1, 'house')] : []),
  R(x + w * 0.35, y, x + w * 0.35 + 1.2, y + 2, -1, 'shade'),
];
/** a puff of smoke: three overlapping blobs */
const puff = (x, y, s = 1, h = 1) => [C(x, y, 1.1 * s, h, 'smoke'), C(x + 1.2 * s, y + 0.8 * s, 0.9 * s, h, 'smoke'), C(x - 0.9 * s, y + 0.9 * s, 0.7 * s, h, 'smoke')];
/** the Old Smith: a broad old woman in an apron (x her middle, y her feet), facing f (1 right, -1 left) */
function oldSmith(x, y, f = 1, s = 1) {
  return [
    R(x - 2.2 * s, y, x - 0.6 * s, y + 3 * s, 2, 'boot'),
    R(x + 0.6 * s, y, x + 2.2 * s, y + 3 * s, 2, 'boot'),
    E(x, y + 7.2 * s, 4 * s, 4.8 * s, 2, 'smith'),
    Pg([[x - 2.6 * s, y + 2.6 * s], [x + 2.6 * s, y + 2.6 * s], [x + 2.2 * s, y + 8.4 * s], [x - 2.2 * s, y + 8.4 * s]], 3, 'apron'),
    C(x, y + 13.2 * s, 2.3 * s, 3, 'skin'),
    C(x - f * 0.5 * s, y + 15.6 * s, 1.5 * s, 3, 'hair'),
    C(x - f * 1.6 * s, y + 14.8 * s, 0.9 * s, 3, 'hair'),
    C(x + f * 0.9 * s, y + 13.6 * s, 0.35, -1, 'eye'),
    R(x - 0.8 * s, y + 11.6 * s, x + 0.8 * s, y + 11.9 * s, -1, 'shade'),
  ];
}
/** the little apprentice (x his middle, y his feet): goggles on his cap, an apron */
function apprentice(x, y, f = 1, s = 1) {
  return [
    R(x - 1.5 * s, y, x - 0.3 * s, y + 2.4 * s, 2, 'boot'),
    R(x + 0.3 * s, y, x + 1.5 * s, y + 2.4 * s, 2, 'boot'),
    E(x, y + 5 * s, 2.5 * s, 3.2 * s, 2, 'shirt'),
    Pg([[x - 1.7 * s, y + 2.2 * s], [x + 1.7 * s, y + 2.2 * s], [x + 1.4 * s, y + 6 * s], [x - 1.4 * s, y + 6 * s]], 3, 'apron'),
    C(x, y + 9.4 * s, 1.9 * s, 3, 'skin'),
    E(x, y + 10.9 * s, 2.1 * s, 1.0 * s, 3, 'band'),
    C(x + f * 0.6 * s, y + 11.2 * s, 0.6 * s, 3, 'iron'),
    C(x + f * 1.6 * s, y + 11.0 * s, 0.6 * s, 3, 'iron'),
    C(x + f * 0.9 * s, y + 9.6 * s, 0.32, -1, 'eye'),
  ];
}
/** the Hearth Tortoise (x the shell's middle, y the ground), facing f; awake: eye open */
function tortoise(x, y, f = -1, s = 1, awake = true) {
  const hx = x + f * 9.2 * s;
  return [
    R(x - 6 * s, y, x - 4 * s, y + 3 * s, 2, 'tort'),
    R(x + 3.5 * s, y, x + 5.5 * s, y + 3 * s, 2, 'tort'),
    E(hx, y + 4.2 * s, 2.8 * s, 2.2 * s, 2, 'tort'),
    Ln([[x + f * 6 * s, y + 3.4 * s], [hx - f * 1.5 * s, y + 3.8 * s]], 2.4 * s, 2, 'tort'),
    E(x, y + 3 * s, 8 * s, 6.5 * s, 2, 'shell', { y0: y + 2.2 * s }),
    R(x - 8.3 * s, y + 2 * s, x + 8.3 * s, y + 3.2 * s, 3, 'shell'),
    // the shell's plates (cut seams that glow) and its little volcano on top
    Ln([[x - 4 * s, y + 3.4 * s], [x - 3 * s, y + 8.4 * s]], 0.2, -1, 'seam'),
    Ln([[x + 4 * s, y + 3.4 * s], [x + 3 * s, y + 8.4 * s]], 0.2, -1, 'seam'),
    Ln([[x - 6.2 * s, y + 6 * s], [x + 6.2 * s, y + 6 * s]], 0.2, -1, 'seam', { y1: y + 6.5 * s }),
    Pg([[x - 2.4 * s, y + 8.8 * s], [x - 0.8 * s, y + 11.2 * s], [x + 0.8 * s, y + 11.2 * s], [x + 2.4 * s, y + 8.8 * s]], 3, 'shell'),
    R(x - 0.6 * s, y + 10.4 * s, x + 0.6 * s, y + 11.2 * s, -1, 'glow'),
    awake ? C(hx + f * 0.8 * s, y + 4.8 * s, 0.5, -1, 'eye') : R(hx + f * 0.2 * s, y + 4.6 * s, hx + f * 1.6 * s, y + 4.9 * s, -1, 'shade'),
    Ln([[hx + f * 1.2 * s, y + 3.3 * s], [hx + f * 2.4 * s, y + 3.6 * s]], 0.5, -1, 'shade'),
  ];
}
/** the great hammer (its head's middle at hx, hy; the haft down to the grip), turned a (radians) */
function greatHammer(hx, hy, a = 0, s = 1, h = 3) {
  const c = Math.cos(a), sn = Math.sin(a);
  const T = (x, y) => [hx + x * c - y * sn, hy + x * sn + y * c];
  return [
    Pg([T(-0.6 * s, -9 * s), T(0.6 * s, -9 * s), T(0.6 * s, 0), T(-0.6 * s, 0)], h, 'wood'),
    Pg([T(-0.9 * s, -10.6 * s), T(0.9 * s, -10.6 * s), T(0.9 * s, -8.6 * s), T(-0.9 * s, -8.6 * s)], h, 'leather'),
    Pg([T(-3.4 * s, -1.3 * s), T(3.4 * s, -1.3 * s), T(3.4 * s, 1.5 * s), T(-3.4 * s, 1.5 * s)], h, 'iron'),
    Pg([T(-2.2 * s, -1.4 * s), T(-1.6 * s, -1.4 * s), T(-1.6 * s, 1.6 * s), T(-2.2 * s, 1.6 * s)], h, 'brass'),
    Pg([T(1.6 * s, -1.4 * s), T(2.2 * s, -1.4 * s), T(2.2 * s, 1.6 * s), T(1.6 * s, 1.6 * s)], h, 'brass'),
  ];
}
/** mural 6's hammer outline turned about the panel's middle */
const rot = (pts, a = -0.6, cx = 24, cy = 15) => pts.map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]);
const sparks = (pts) => pts.map(([x, y]) => C(x, y, 0.55, 3, 'spark'));
/** the stone frame round every picture */
// (a low raised border, the carved ground at the stone's own face: no deep frame round a sunk dark field)
const FRAME = [R(0, 0, GW, GH, 1, 'frame'), R(1.2, 1.2, GW - 1.2, GH - 1.2, 0, 'bg')];

export const PICS = [
  // 1 the Old Smith and the tortoise at the Great Forge, the town busy
  [
    ...FRAME,
    // the town on the crater's walls behind: little houses, their chimneys smoking
    ...house(3, 17, 4, 4), ...house(8.5, 19, 3.6, 3.4), ...house(38, 18, 4, 4), ...house(42.5, 20, 2.6, 3, 1, false),
    ...puff(7.5, 26, 0.8), ...puff(41.5, 26.5, 0.8),
    // the great door open, the fire inside
    Rg(24, 17, 6.4, 7.6, 2, 'frame'),
    C(24, 17, 6.4, 1, 'fire'),
    Pg([[19, 11], [21, 17], [22.5, 13.5], [24, 20], [25.5, 13.5], [27, 17], [29, 11]], 2, 'glow'),
    R(15.5, 9.4, 32.5, 10.6, 2, 'frame'),
    ...sparks([[18, 25.5], [30, 25], [24, 26.4], [33, 21], [15, 22]]),
    // the Old Smith on the left, the great hammer on her shoulder
    ...oldSmith(10, 2.5, 1, 1),
    ...greatHammer(14.8, 21.5, -0.55, 0.9),
    // the tortoise on the right, looking at her
    ...tortoise(35, 2.5, -1, 0.95, true),
    R(2, 2, GW - 2, 2.6, 1, 'ground'),
  ],
  // 2 the town's folk at work
  [
    ...FRAME,
    // the golem at the giant bellows
    E(19, 10.5, 5, 6, 2, 'golem'),
    R(16.5, 16, 21.5, 19.5, 2, 'golem'),
    R(17.8, 19.5, 20.2, 22.5, 2, 'iron'),
    ...puff(19.5, 24.6, 0.7),
    C(17, 12.5, 1.1, 3, 'glow'), C(21, 12.5, 1.1, 3, 'glow'),
    R(15, 3, 17.4, 5.5, 2, 'iron'), R(20.6, 3, 23, 5.5, 2, 'iron'),
    Ln([[23.4, 11], [27, 13.6]], 1.6, 3, 'iron'),
    C(27.4, 13.8, 1.3, 3, 'iron'),
    Pg([[27, 6], [37, 4.4], [37, 10.6], [27, 9]], 2, 'leather'),
    Pg([[27, 9], [37, 10.6], [36.6, 12], [27, 9.6]], 3, 'wood'),
    Ln([[27.2, 7.5], [24.5, 7.5]], 1, 2, 'iron'),
    Ln([[29.5, 5.2], [29.5, 10.2]], 0.4, -1, 'shade'), Ln([[32, 4.9], [32, 10.6]], 0.4, -1, 'shade'), Ln([[34.5, 4.6], [34.5, 10.6]], 0.4, -1, 'shade'),
    // soot sprites bouncing in a line (eyes that glow)
    ...[[5.5, 4.6], [9, 7.2], [12.3, 4.4]].flatMap(([x, y]) => [C(x, y, 1.8, 2, 'sprite'), C(x - 0.6, y + 0.4, 0.4, -1, 'eye'), C(x + 0.6, y + 0.4, 0.4, -1, 'eye')]),
    // lantern moths up top, bodies glowing
    ...[[6, 22.5], [12, 25.5], [29.5, 24.5], [36.5, 22]].flatMap(([x, y]) => [E(x - 1.5, y + 0.6, 1.6, 1.2, 2, 'moth'), E(x + 1.5, y + 0.6, 1.6, 1.2, 2, 'moth'), E(x, y, 0.5, 1.2, 3, 'glow')]),
    // kettle crabs on the right, one whistling steam
    ...[[40.5, 4.2]].flatMap(([x, y]) => [E(x, y + 1.6, 3, 2.2, 2, 'copper'), Ln([[x + 2.6, y + 2], [x + 4.4, y + 3.6]], 0.9, 2, 'copper'), R(x - 0.6, y + 3.6, x + 0.6, y + 4.4, 3, 'copper'), Ln([[x - 2.6, y + 0.4], [x - 3.6, y - 1]], 0.6, 2, 'copper'), Ln([[x + 2, y + 0.4], [x + 3, y - 1]], 0.6, 2, 'copper'), ...puff(x + 5.3, y + 5.2, 0.55)]),
    // ember beetles rolling balls of ore, backs glowing
    ...[[37.5, 15], [43, 17.5]].flatMap(([x, y]) => [C(x - 2.6, y, 1.6, 2, 'ore'), E(x, y, 1.8, 1.2, 2, 'beetle'), E(x + 0.2, y + 0.3, 1.1, 0.6, -1, 'glow')]),
    R(2, 2, GW - 2, 2.6, 1, 'ground'),
  ],
  // 3 the volcano's sneeze: the great hammer flies apart
  [
    ...FRAME,
    Pg([[3, 2.6], [18.5, 17.5], [21, 18.4], [27, 18.4], [29.5, 17.5], [45, 2.6]], 1, 'volcano'),
    R(20, 17.4, 28, 18.4, -1, 'glow'),
    Ln([[24, 17.4], [22, 12], [23.5, 7], [21, 2.8]], 0.5, -1, 'seam'),
    Ln([[22.5, 12.5], [17, 8], [15, 3]], 0.4, -1, 'seam'),
    Ln([[25.2, 15], [29.5, 9], [33, 3]], 0.4, -1, 'seam'),
    // the sneeze: a burst of smoke and sparks out of the crater
    ...puff(24, 21.6, 1.7, 2), ...puff(19.5, 23.5, 1.1, 2), ...puff(29, 23.2, 1.2, 2),
    ...sparks([[16, 21.5], [32.5, 22.5], [24, 27], [21, 26.4], [27.6, 26.8], [12, 18], [36, 18.5]]),
    // the three pieces flying off, with their tracks cut in the stone
    Ln([[21, 22], [15, 25], [10.5, 24]], 0.45, -1, 'shade'),
    Pg([[5.4, 22], [11.4, 21.3], [11.8, 25], [5.8, 25.6]], 3, 'iron'),
    R(7.4, 21.6, 8.2, 25.5, 3, 'brass'),
    Ln([[27, 22.5], [33, 26], [36, 25]], 0.45, -1, 'shade'),
    Ln([[35.2, 24.8], [43.4, 21.4]], 1.3, 3, 'wood'),
    Ln([[25.5, 19.5], [37, 15], [40.5, 12.5]], 0.45, -1, 'shade'),
    Ln([[40.2, 12.2], [43.2, 10.2]], 1.4, 3, 'leather'),
    C(43.8, 9.8, 0.9, 3, 'brass'),
  ],
  // 4 the tortoise curls up in the lava; the forges go out
  [
    ...FRAME,
    R(2, 2, GW - 2, 7.8, 1, 'lava'),
    ...[3.6, 5.8].flatMap((y) => [Ln([[2.4, y], [8, y + 0.7], [14, y - 0.3], [20, y + 0.6], [26, y - 0.2], [32, y + 0.6], [38, y - 0.3], [45.6, y + 0.4]], 0.5, -1, 'seam')]),
    // the tortoise, curled up, asleep, his head tucked in
    E(24, 7.4, 9.4, 7.6, 2, 'shell', { y0: 7.0 }),
    R(14.2, 6.6, 33.8, 8, 3, 'shell'),
    Ln([[19.5, 7.8], [20.6, 13.6]], 0.2, -1, 'seam'), Ln([[28.5, 7.8], [27.4, 13.6]], 0.2, -1, 'seam'), Ln([[16.2, 10.8], [31.8, 10.8]], 0.2, -1, 'seam', { y1: 11.2 }),
    Pg([[21.6, 14.4], [23, 16.8], [25, 16.8], [26.4, 14.4]], 3, 'shell'),
    E(14.6, 8.8, 2.2, 1.7, 2, 'tort'),
    R(13.2, 9.0, 14.6, 9.3, -1, 'shade'),
    // bubbles of sleep rising from his nose
    C(12.6, 12.2, 0.7, 2, 'smoke'), C(11.6, 14.6, 1.0, 2, 'smoke'), C(12.4, 17.6, 1.3, 2, 'smoke'),
    // the forges going out up on the walls: cold hearths, chimneys, the last thin smoke
    ...[[4, 18], [35.5, 19.5]].flatMap(([x, y]) => [R(x, y, x + 6, y + 3, 2, 'house'), R(x + 1.5, y + 3, x + 4.5, y + 4, 1, 'ash'), R(x + 4, y + 3, x + 5.4, y + 7.5, 2, 'house'), Ln([[x + 4.7, y + 7.8], [x + 5.6, y + 8.8], [x + 4.6, y + 9.8]], 0.5, 1, 'smoke')]),
    // the moon over the cold town
    C(24, 23.8, 2.8, 2, 'moon'), C(25.3, 24.6, 2.4, 0, 'bg'),
  ],
  // 5 the Old Smith gives the small apprentice the pot with the last ember
  [
    ...FRAME,
    // the town and the great door behind them, cold
    Rg(37, 20.5, 4.4, 5.4, 1, 'frame'), C(37, 20.5, 4.4, 1, 'iron'),
    ...house(3, 18, 3.6, 3.6, 1),
    // the Old Smith bending to him, her hand holding out the pot on its chain
    ...oldSmith(11, 2.5, 1, 1.08),
    Ln([[13.5, 14.2], [18.6, 13.4]], 1.5, 3, 'smith'),
    C(19.2, 13.4, 0.9, 3, 'skin'),
    Ln([[19.4, 12.6], [20, 10.6]], 0.4, 3, 'iron'),
    E(20.2, 9.2, 2.1, 1.7, 3, 'iron'),
    C(20.2, 9.6, 0.9, 3, 'ember'),
    ...sparks([[17.8, 11.2], [22.6, 11.6], [20.4, 12.4]]),
    // the apprentice reaching up for it
    ...apprentice(27.5, 2.5, -1, 1.05),
    Ln([[25.4, 7.4], [22.4, 8.6]], 1.2, 3, 'shirt'),
    C(22.1, 8.7, 0.7, 3, 'skin'),
    R(2, 2, GW - 2, 2.6, 1, 'ground'),
  ],
  // 6 the empty frame: a hammer's outline cut in the stone (it glows when the Great Forge burns)
  [
    ...FRAME,
    R(5, 4, 43, 26, 1, 'frame'), R(6.5, 5.5, 41.5, 24.5, 0, 'bg'),
    // the outline: the head's box and the haft's two lines, cut in, the hammer lying well over (about 35 degrees) so
    // it reads as a hammer, never a letter
    Ln(rot([[15, 21.6], [33, 21.6], [33, 16.2], [15, 16.2], [15, 21.6]]), 0.8, -1, 'seam'),
    Ln(rot([[22.9, 16.2], [22.9, 7.5], [25.1, 7.5], [25.1, 16.2]]), 0.8, -1, 'seam'),
    // three small marks along the foot: the three pieces to find
    R(15, 6.6, 18, 8.4, 1, 'iron'), R(22.5, 6.6, 25.5, 8.4, 1, 'wood'), R(30, 6.6, 33, 8.4, 1, 'leather'),
  ],
  // 7 the apprentice and the tortoise together (after the finale)
  [
    ...FRAME,
    Rg(24, 18, 6.2, 7.4, 2, 'frame'), C(24, 18, 6.2, 1, 'fire'),
    Pg([[19.5, 12.5], [21.5, 18], [23, 14.6], [24, 21], [25, 14.6], [26.5, 18], [28.5, 12.5]], 2, 'glow'),
    ...sparks([[17, 26], [31, 26.2], [24, 27], [36, 22.4], [12, 23.4], [20, 26.8], [28, 26.8]]),
    // the apprentice holding the great hammer up
    ...apprentice(9.5, 2.5, 1, 1.2),
    Ln([[11.6, 9.8], [13.2, 14.4]], 1.3, 3, 'shirt'),
    ...greatHammer(14.4, 22.2, -0.2, 0.85),
    // the tortoise, awake and happy, a smoke ring off his shell
    ...tortoise(33, 2.5, -1, 0.9, true),
    Rg(33, 17.2, 1.1, 2.0, 2, 'smoke'),
    // the ember pot on the ground between them, its ember glowing
    E(20.4, 4.6, 2.2, 1.8, 3, 'iron'), Ln([[18.6, 6.0], [20.4, 8.0], [22.2, 6.0]], 0.35, 2, 'iron'), C(20.4, 5.2, 0.8, -1, 'ember'),
    R(2, 2, GW - 2, 2.6, 1, 'ground'),
  ],
];

// ---- rasterising ----
function inside(sh, x, y) {
  const a = sh.a;
  if (sh.y0 !== undefined && y < sh.y0) return false;
  if (sh.y1 !== undefined && y > sh.y1) return false;
  switch (sh.t) {
    case 'e':
      return ((x - a[0]) / a[2]) ** 2 + ((y - a[1]) / a[3]) ** 2 <= 1;
    case 'r':
      return x >= Math.min(a[0], a[2]) && x <= Math.max(a[0], a[2]) && y >= Math.min(a[1], a[3]) && y <= Math.max(a[1], a[3]);
    case 'ring': {
      const d = Math.hypot(x - a[0], y - a[1]);
      return d >= a[2] && d <= a[3];
    }
    case 'p': {
      let c = false;
      for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
        const [xi, yi] = a[i], [xj, yj] = a[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    }
    case 'l': {
      const w = sh.w / 2;
      for (let i = 0; i < a.length - 1; i++) {
        const [x0, y0] = a[i], [x1, y1] = a[i + 1];
        const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
        if (Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w + 0.35) return true;
      }
      return false;
    }
  }
  return false;
}
/** a picture's grid: h[y][x] (levels) and k[y][x] (colour keys), y up */
export function rasterise(pic) {
  const h = Array.from({ length: GH }, () => new Array(GW).fill(0));
  const k = Array.from({ length: GH }, () => new Array(GW).fill('bg'));
  for (const sh of pic) {
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        if (!inside(sh, x + 0.5, y + 0.5)) continue;
        h[y][x] = sh.h;
        k[y][x] = sh.k;
      }
    }
  }
  return { h, k };
}

// ---- the relief: greedy slabs for the tops, merged step walls between levels ----
function reliefGeometry(grid, cls, CELL = 0.065, LEVEL = 0.042) {
  const { h, k } = grid;
  const mine = (x, y) => classOf(k[y][x]) === cls;
  const pos = [], col = [];
  // (look round 1, F3) the carved ground the stone's own face, raised stone a touch paler, the cuts in the dark ramp;
  // painted parts their own faded colour. The step walls carry the relief: an edge facing up or to the light (upper
  // left) a tone lighter, one facing down or away a tone and a half darker, so the figures read in the stone's own
  // tones with lit top edges and dark lower ones
  const lightOf = (lv, key) => (PAINT[key] ? PAINT[key][2] - 0.04 + lv * 0.025 : lv < 0 ? -0.02 : lv === 0 ? -0.1 : -0.05 + 0.035 * lv);
  const blendOf = (lv, key) => (PAINT[key] ? PAINT[key][1] : lv < 0 ? 1 : 0);
  const WALL = { up: 0.12, left: 0.07, right: -0.12, down: -0.16 };
  const quad = (a, b, c, d, lv, key, face = 0) => {
    const l = 0.5 + lightOf(Math.max(0, Math.round(lv)), key) + face, bl = blendOf(lv, key);
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      col.push(l, bl, 0);
    }
  };
  const Z = (lv) => lv * LEVEL;
  const X = (x) => (x - GW / 2) * CELL, Y = (y) => (y - GH / 2) * CELL;
  // tops: greedy rectangles of one level and one colour key
  const used = Array.from({ length: GH }, () => new Array(GW).fill(false));
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (used[y][x] || !mine(x, y)) continue;
      const lv = h[y][x], key = k[y][x];
      let w = 1;
      while (x + w < GW && !used[y][x + w] && h[y][x + w] === lv && k[y][x + w] === key) w++;
      let hh = 1;
      outer: while (y + hh < GH) {
        for (let i = 0; i < w; i++) if (used[y + hh][x + i] || h[y + hh][x + i] !== lv || k[y + hh][x + i] !== key) break outer;
        hh++;
      }
      for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) used[y + j][x + i] = true;
      const z = Z(lv);
      quad([X(x), Y(y), z], [X(x + w), Y(y), z], [X(x + w), Y(y + hh), z], [X(x), Y(y + hh), z], lv, key);
    }
  }
  // walls: between a cell and its right / upper neighbour where the levels differ; the higher cell owns it
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (x + 1 < GW) {
        const a = h[y][x], b = h[y][x + 1];
        if (a !== b) {
          const hx = a > b ? x : x + 1;
          if (mine(hx, y)) {
            const top = Math.max(a, b), lo = Math.min(a, b), key = k[y][hx];
            const xx = X(x + 1);
            if (a > b) quad([xx, Y(y), Z(lo)], [xx, Y(y + 1), Z(lo)], [xx, Y(y + 1), Z(top)], [xx, Y(y), Z(top)], top, key, WALL.right);
            else quad([xx, Y(y + 1), Z(lo)], [xx, Y(y), Z(lo)], [xx, Y(y), Z(top)], [xx, Y(y + 1), Z(top)], top, key, WALL.left);
          }
        }
      }
      if (y + 1 < GH) {
        const a = h[y][x], b = h[y + 1][x];
        if (a !== b) {
          const hy = a > b ? y : y + 1;
          if (mine(x, hy)) {
            const top = Math.max(a, b), lo = Math.min(a, b), key = k[hy][x];
            const yy = Y(y + 1);
            if (a > b) quad([X(x + 1), yy, Z(lo)], [X(x), yy, Z(lo)], [X(x), yy, Z(top)], [X(x + 1), yy, Z(top)], top, key, WALL.up);
            else quad([X(x), yy, Z(lo)], [X(x + 1), yy, Z(lo)], [X(x + 1), yy, Z(top)], [X(x), yy, Z(top)], top, key, WALL.down);
          }
        }
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---- the picture card (the HUD's): the relief shaded from the upper left in the story's colours ----
const PAL = {
  bg: ['#4a4046', '#3e353b', '#322a30'], frame: ['#6e6168', '#584d55', '#3f363e'], shade: ['#1d181d', '#1a1519', '#141115'],
  ground: ['#4b3f45', '#3d3339', '#2e272c'],
  smith: ['#7a5444', '#62402f', '#4a2f22'], apron: ['#8e5d3a', '#734a2c', '#57361f'], skin: ['#d6a27c', '#b8835f', '#8f6046'],
  hair: ['#c9c2ba', '#a39b94', '#7a736d'], boot: ['#4a3a32', '#3a2d27', '#2a201c'], eye: ['#ffd27a', '#ffb04c', '#e8892e'],
  shirt: ['#d9ccb2', '#b8aa90', '#8f836d'], band: ['#3e3134', '#2f2427', '#22191c'],
  tort: ['#9a8a6c', '#7c6e55', '#5c5240'], shell: ['#7a6878', '#5f5060', '#453a48'],
  seam: ['#d0601e', '#a8441a', '#7a2e12'], glow: ['#ffe08a', '#ffbe55', '#f0902e'], fire: ['#ff9a40', '#e8682a', '#bf4a1e'],
  lava: ['#e86a24', '#c24a1a', '#8f3214'], ember: ['#fff0b0', '#ffc25a', '#ff8a34'], spark: ['#ffe9a0', '#ffc860', '#f09a3a'],
  iron: ['#8a8692', '#6a6672', '#4a4754'], wood: ['#8a6440', '#6c4c30', '#4f3622'], leather: ['#8a5a3a', '#6e462c', '#52331f'],
  brass: ['#d8b25a', '#b08a3c', '#82642a'], house: ['#76686e', '#5e5258', '#463c42'], roof: ['#a8553a', '#8a432c', '#673120'],
  smoke: ['#8c8488', '#726b70', '#5a5458'], golem: ['#8a8494', '#6c6776', '#4e4a57'], sprite: ['#5a5260', '#2a252d', '#18151a'],
  moth: ['#b9a98a', '#988a6f', '#756a55'], copper: ['#c07a4c', '#9c5e38', '#764428'], ore: ['#6b5a5a', '#544545', '#3c3131'],
  beetle: ['#5a4a54', '#40343c', '#2a2228'], volcano: ['#75646c', '#5c4e56', '#433840'], ash: ['#7b7478', '#625c60', '#4a4549'],
  moon: ['#e6dcc0', '#c8bea4', '#a59c86'],
};
const hex = (s) => s;
/** a canvas of picture i (0..6): scale art pixels per grid cell (3) and an upscale for the screen (4) */
export function pictureCanvas(i, cell = 3, up = 4) {
  const grid = rasterise(PICS[i]);
  const { h, k } = grid;
  const w = GW * cell, hh = GH * cell;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = hh;
  const g = cv.getContext('2d');
  const H = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? 3 : h[y][x]);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const key = k[y][x];
      const pal = PAL[key] || PAL.bg;
      const lv = h[y][x];
      for (let sy = 0; sy < cell; sy++) {
        for (let sx = 0; sx < cell; sx++) {
          // the sub-pixel's light: an edge facing the upper left is lit, one below a higher neighbour is shaded
          const px = x * cell + sx, py = (GH - 1 - y) * cell + sy; // canvas y down
          let t = 1;
          const upl = sx === 0 ? H(x - 1, y) : lv;
          const up = sy === 0 ? H(x, y + 1) : lv;
          if (upl > lv || up > lv) t = 2;
          else if (upl < lv || up < lv) t = 0;
          const right = sx === cell - 1 ? H(x + 1, y) : lv, down = sy === cell - 1 ? H(x, y - 1) : lv;
          if (t === 1 && (right < lv || down < lv)) t = 2;
          // a soft dither on flat areas, the hot parts steady
          if (t === 1 && !HOT.has(key) && ((px * 73 + py * 151 + ((px * py) % 7)) % 23) === 0) t = 2;
          if (t === 1 && !HOT.has(key) && ((px * 31 + py * 97 + ((px + py * 3) % 5)) % 29) === 0) t = 0;
          if (lv < 0 && HOT.has(key)) t = Math.min(t, 1);
          g.fillStyle = hex(pal[t]);
          g.fillRect(px, py, 1, 1);
        }
      }
    }
  }
  if (up <= 1) return cv;
  const out = document.createElement('canvas');
  out.width = w * up;
  out.height = hh * up;
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = false;
  o.drawImage(cv, 0, 0, out.width, out.height);
  out.style.imageRendering = 'pixelated';
  return out;
}

// ---- the steles ----

export function buildMurals(ctx, M, forges, great, shared = null) {
  defineRamps();
  const { scene, world, layout: L } = ctx;
  const ground = groundFor(ctx);
  const hAt = ctx.modules?.terrain?.heightAt || L.height;
  const list = [];
  const G = L.GREAT_FORGE.face;
  const gc = Math.cos(G.ry), gs = Math.sin(G.ry);
  // the carved stone and the faded paint, shared by every mural
  // (one family material: the vertex's own blend picks the ramp of each pair)
  const STONE = inFamily('mural', [0, 1], 0, true);
  const PA = inFamily('mural', [2, 3], 0, true);
  const PB = inFamily('mural', [4, 5], 0, true);
  for (const site of L.MURALS) {
    const i = site.n - 1;
    const onCliff = site.n >= 6;
    // where it stands: the plan's spot (mural 2 against the works' east wall, facing east: the plan's -0.9 put half
    // of it inside the wall); 6 and 7 on the cliff face beside the great door, above the bellows arms
    let x = site.x, z = site.z, ry = site.ry ?? 0, y;
    // nudged along their own line, clear of the paths beside them (metres along the face's local x)
    const NUDGE = { 1: 0.5, 5: 1.0 };
    if (NUDGE[site.n]) {
      x += Math.cos(ry) * NUDGE[site.n];
      z -= Math.sin(ry) * NUDGE[site.n];
    }
    // mural 4: house4 hides the whole causeway shore end from az 45 (raycast, Nov 24: every spot within 10 m behind
    // it as the default view sees it), so it stands 2.6 m west at the lake's edge in the one clear wedge, facing
    // south-south-east over the mouth of the Gate river. Look round 2 (R2-F2: it still read as a free-standing display
    // case): it is the quay wall of the causeway's landing now, the panel flush in its face, its top a parapet over
    // the landing's paving, which is carried out over the lake behind it to the causeway's south kerb; its foot in the
    // lava on a footing course. A 2.1 m panel
    const SHORE = site.n === 4 ? { x: -10.0, z: 7.2, ry: 0.65, look: { x: -8.0, z: 6.95 }, cell: 0.044, lvl: 0.03 } : null;
    if (SHORE) {
      x = SHORE.x;
      z = SHORE.z;
      ry = SHORE.ry;
    }
    const onWall = site.n === 2;
    if (onWall) {
      const bw = L.SITES.bellowsWorks;
      x = bw.x + bw.w / 2 + 0.02;
      ry = Math.PI / 2;
    }
    // (look round 1, F3: every relief is set into a wall or a rock face, 0.1 to 0.2 m proud of it: 6 and 7 into the
    // Great Forge's flanking walls above the bellows arms, 2 into the works' east wall, 1 and 5 into a wall of dressed
    // courses, 3 into the mine's rock, 4 into a shore wall standing on its footing in the lava. No steles, no frames)
    const kind = onCliff ? 'cliff' : onWall ? 'onWall' : site.n === 3 ? 'rock' : SHORE ? 'shore' : 'wall';
    const WALLF = 0.9; // the Great Forge's side walls' face (local z)
    if (onCliff) {
      const lx = site.n === 6 ? -7.3 : 7.3;
      x = G.x + lx * gc + WALLF * gs;
      z = G.z - lx * gs + WALLF * gc;
      ry = G.ry;
      y = L.GREAT_FORGE.floorY + 7.55;
    } else if (onWall) y = (L.SITES.bellowsWorks.y ?? hAt(x, z)) + 0.4;
    else y = SHORE ? (L.LAVA?.lake?.y ?? 0.4) - 0.02 : hAt(x, z);
    // each mural's own materials: the stone (warmed by the nearest forge) and its hot details (they glow); cold, the
    // hot details are a dark burnt red in the stone, not a lit orange
    // (the shore wall faces south-south-east, away from the sun: by day its face is in shade, so its stone and paint
    // carry a tone more, or the panel reads as a dark pane; R2-F2)
    const lift4 = SHORE ? 0.12 : 0;
    const stone = lift4 ? inFamily('mural', [0, 1], lift4, true) : STONE;
    const pA = lift4 ? inFamily('mural', [2, 3], lift4, true) : PA, pB = lift4 ? inFamily('mural', [4, 5], lift4, true) : PB;
    const glow = makeMaterial({ ramp: 'fforges.ember', grain: 0.3, snow: 0, wet: 0, outline: 0.4, lift: -0.42, sunK: 0.3, skyK: 0.2, flat: true, emissive: [1.5, 0.48, 0.1], emissiveDay: 0, emissiveNight: 0, glow: 0.6, heat: 0, muralGlow: site.n, speckle: 0.4 });
    const b = site.n === 7 || !shared ? new FBuilder() : shared;
    const gb = new FBuilder();
    const P = at(x, y, z, ry);
    const grid = rasterise(PICS[i]);
    const cell = onCliff ? 0.05 : SHORE ? SHORE.cell : CELL, lvl = onCliff ? 0.034 : SHORE ? SHORE.lvl : LEVEL;
    const PW = GW * cell, PH = GH * cell;
    // the panel's centre over the foot (on the cliff: at the frame's own height), and how far it stands off the face
    const py = onCliff ? 0 : onWall ? 1.75 : SHORE ? 0.12 + (GH * cell) / 2 : 1.5;
    const pz = 0.06;
    const relief = reliefGeometry(grid, 'S', cell, lvl);
    const hotG = reliefGeometry(grid, 'H', cell, lvl);
    const paintA = reliefGeometry(grid, 'A', cell, lvl);
    const paintB = reliefGeometry(grid, 'B', cell, lvl);
    const Pp = new THREE.Matrix4().multiplyMatrices(P, at(0, py, pz));
    if (relief) b.add(relief, stone, Pp);
    if (hotG) gb.add(hotG, glow, Pp);
    if (paintA) b.add(paintA, pA, Pp);
    if (paintB) b.add(paintB, pB, Pp);
    const V = (g, l, bl) => vary(g, l, bl);
    // the panel's own back (it fills the hand's gap under its rim) and a thin chamfered margin in the face round it
    b.add(V(boxC(PW, PH, 0.022), 0, 0), stone, A(P, 0, py, 0.001));
    // (the shore wall's panel has none: it sits flush in the courses, the wall's own stone round it)
    if (kind !== 'shore') {
      for (const [fx, fy, fw, fh] of [[0, PH / 2 + 0.05, PW + 0.2, 0.1], [0, -PH / 2 - 0.05, PW + 0.2, 0.1], [PW / 2 + 0.05, 0, 0.1, PH], [-PW / 2 - 0.05, 0, 0.1, PH]]) {
        b.add(V(boxC(fw, fh, 0.11), fy > 0 ? 0.08 : fy < 0 ? -0.1 : fx < 0 ? 0.04 : -0.06, 0), stone, A(P, fx, py + fy, 0.055));
      }
    }
    if (kind === 'onWall') {
      // into the works' east wall: a sill under it
      b.add(V(boxC(PW + 0.5, 0.12, 0.2), 0.06, 0), M.stone, A(P, 0, py - PH / 2 - 0.16, 0.06));
    } else if (kind === 'shore') {
      // the quay wall: courses of dressed stone from a footing course in the lava up to a coping, the panel flush in
      // its face (only its relief proud); behind it the landing's paving carried out to the wall's west end, so the
      // wall's top stands a parapet over the walk, not a box in the lava
      const WL = PW + 1.4, T = 0.5, foot = -0.9;
      const deck = (L.LAVA?.causeway?.y ?? 1.0) + 0.04 - y; // the landing's level (the causeway's deck)
      const top = py + PH / 2 + 0.12;
      // the footing course: a little proud and darker basalt, its top just over the lava's surface
      b.add(V(boxC(WL + 0.3, 0.08 - foot, T + 0.2), -0.1, 0), M.blocks, A(P, 0, (foot + 0.08) / 2, -T / 2 + 0.1));
      // the face: dressed blocks of the relief's own stone (the panel is carved in the wall, not a slab set in a dark
      // one), each its own length and a touch apart in tone, on a dark backing that shows in the joints
      b.add(V(boxC(WL - 0.04, top - 0.08, T - 0.04), -0.1, 1), stone, A(P, 0, (top + 0.08) / 2, -T / 2 - 0.01));
      const rr = new Rng(440);
      let yy = 0.08, k = 0;
      while (yy < top - 0.01) {
        const y1 = Math.min(top, yy + (k % 2 ? 0.3 : 0.36));
        let xx = -WL / 2;
        while (xx < WL / 2 - 0.01) {
          const len = Math.min(WL / 2 - xx, rr.float(0.5, 0.85));
          const l2 = WL / 2 - (xx + len) < 0.25 ? WL / 2 - xx : len;
          b.add(V(boxC(l2 - 0.03, y1 - yy - 0.03, T), rr.float(-0.06, 0.05) + (k === 0 ? -0.05 : 0), 0), stone, A(P, xx + l2 / 2, (yy + y1) / 2, -T / 2));
          xx += l2;
        }
        yy = y1;
        k++;
      }
      // the end piers a little proud and taller, with caps; the coping along the top
      for (const sx of [-1, 1]) {
        b.add(V(boxC(0.44, top - 0.08 + 0.16, T + 0.1), -0.02, 0), stone, A(P, sx * (WL / 2 - 0.22), (top + 0.08 + 0.16) / 2, -T / 2 + 0.03));
        b.add(V(boxC(0.54, 0.14, T + 0.2), 0.1, 0), stone, A(P, sx * (WL / 2 - 0.22), top + 0.23, -T / 2 + 0.03));
      }
      b.add(V(boxC(WL - 0.88, 0.14, T + 0.12), 0.08, 0), stone, A(P, 0, top + 0.07, -T / 2 + 0.01));
      // the landing's paving behind it, out over the lake to the causeway's south kerb (its east part runs into the
      // landing's ground)
      const DD = 1.9;
      b.add(V(boxC(WL, deck - foot, DD), -0.02, 0), M.blocks, A(P, 0, (deck + foot) / 2, -T - DD / 2));
      const cx = x - Math.sin(ry) * T / 2, cz = z - Math.cos(ry) * T / 2;
      world.addCollider({ x: cx, z: cz, hw: WL / 2 + 0.05, hd: T / 2 + 0.1, ry: -ry });
    } else if (kind === 'wall') {
      // a wall of dressed courses the panel is set into: wider than the panel by a pier's width each side, a coping
      // (only a short pier's width wider than the panel: mural 5's wall stands beside the stair up to the Great Forge)
      const WL = PW + 1.1, top = py + PH / 2 + 0.5, T = 0.7;
      const foot = -0.3;
      let yy = foot, k = 0;
      while (yy < top - 0.01) {
        const y1 = Math.min(top, yy + (k % 2 ? 0.42 : 0.5));
        b.add(V(boxC(WL, y1 - yy, T), (k % 3) * 0.035 - 0.05, 0), M.blocks, A(P, 0, (yy + y1) / 2, -T / 2));
        yy = y1;
        k++;
      }
      // the end piers a little proud and taller, the coping along the top
      for (const sx of [-1, 1]) {
        b.add(V(boxC(0.46, top - foot + 0.35, T + 0.12), -0.02, 0), M.blocks, A(P, sx * (WL / 2 - 0.23), (top + foot + 0.35) / 2, -T / 2 + 0.02));
        b.add(V(boxC(0.56, 0.16, T + 0.24), 0.1, 0), M.stone, A(P, sx * (WL / 2 - 0.23), top + 0.43, -T / 2 + 0.02));
      }
      b.add(V(boxC(WL - 0.9, 0.16, T + 0.14), 0.09, 0), M.stone, A(P, 0, top + 0.08, -T / 2 + 0.01));
      ground.add({ x, z, rx: WL / 2 + 0.25, rz: 0.6, ry, box: true, lean: 0.25, strength: 0.75 });
      const cx = x - Math.sin(ry) * T / 2, cz = z - Math.cos(ry) * T / 2;
      world.addCollider({ x: cx, z: cz, hw: WL / 2 + 0.05, hd: T / 2 + 0.1, ry: -ry });
    } else if (kind === 'rock') {
      // carved into an outcrop: a dressed face the panel sits in, rough rocks heaped round and behind it
      const top = py + PH / 2 + 0.35;
      b.add(V(boxC(PW + 0.7, top + 0.3, 0.8), -0.04, 0), M.stone, A(P, 0, (top - 0.3) / 2, -0.4));
      const rr = new Rng(900 + site.n);
      for (let j = 0; j < 16; j++) {
        const sx = j % 2 ? 1 : -1;
        const u = rr.float(0, 1);
        // round the panel's sides and over its top, set back of the face
        const px = j < 12 ? sx * (PW / 2 + 0.35 + rr.float(0.1, 0.7)) : rr.float(-PW / 2, PW / 2);
        const pyy = j < 12 ? u * (top + 0.2) : top + rr.float(0.1, 0.45);
        b.add(V(rock(rr.float(0.45, 0.85), 930 + j + site.n * 31, 0.8), rr.float(-0.08, 0.04), 0), M.stone, A(P, px, pyy, -rr.float(0.2, 0.8), rr.float(0, TAU)));
      }
      ground.add({ x, z, rx: PW / 2 + 0.9, rz: 0.8, ry, box: true, lean: 0.3, strength: 0.8 });
      const cx = x - Math.sin(ry) * 0.45, cz = z - Math.cos(ry) * 0.45;
      world.addCollider({ x: cx, z: cz, hw: PW / 2 + 0.9, hd: 0.6, ry: -ry });
    }
    const group = b === shared ? null : b.build({ name: `forges:mural${site.n}`, renderOrder: -1 });
    if (group) scene.add(group);
    const glowGroup = gb.build({ name: `forges:mural${site.n}:glow` });
    scene.add(glowGroup);
    if (site.n === 7) group.visible = glowGroup.visible = false;
    // the nearest forge warms it (6 and 7: the Great Forge)
    let near = null, nd = Infinity;
    for (const F of forges) {
      const d = Math.hypot(F.site.x - x, F.site.z - z);
      if (d < nd) (nd = d), (near = F);
    }
    const c = Math.cos(ry), s = Math.sin(ry);
    const centre = [x + (pz + 0.08) * s, y + py, z + (pz + 0.08) * c];
    // where to stand to look: 1.6 m out in front (6 and 7: the plan's spots on the terrace)
    // (6: the plan's spot is inside the west buttress now; both stand on the terrace before the buttresses)
    const lk = (lx, lz) => ({ x: +(G.x + lx * gc + lz * gs).toFixed(2), z: +(G.z - lx * gs + lz * gc).toFixed(2) });
    const look = onCliff ? lk(site.n === 6 ? -5.4 : 5.4, 3.6) : SHORE ? { ...SHORE.look } : { x: x + s * 2.0, z: z + c * 2.0 };
    list.push({ n: site.n, key: site.key, x, y, z, ry, group, glowGroup, stone, glow, near: onCliff ? 'great' : near, centre, look, warm: 0 });
  }

  const S = { show7: false };
  const api = {
    list,
    anchors: list.map((m) => ({ n: m.n, key: m.key, x: m.x, y: m.y, z: m.z, ry: m.ry, at: m.centre, look: m.look, shown: m.n !== 7 })),
    showMural7(on = true) {
      S.show7 = !!on;
      list[6].group.visible = list[6].glowGroup.visible = S.show7;
      api.anchors[6].shown = S.show7;
      return S.show7;
    },
    /** the picture card for mural i (1..7, or 0..6 as an index): a canvas, upscaled crisp (scale: screen px per art px) */
    image(i, scale = 4) {
      const n = i >= 1 && i <= 7 ? i - 1 : Math.max(0, Math.min(6, i | 0));
      return pictureCanvas(n, 3, scale);
    },
    update(dt, t, F5) {
      const night = U.uLamps.value;
      for (const m of list) {
        let k = 0;
        if (m.near === 'great') k = great?.vis ? great.vis.light : 0;
        else if (m.near) k = m.near.vis.light;
        // ease, so a relit forge warms its mural over a second or two
        m.warm += (k - m.warm) * Math.min(1, dt * 1.5);
        const w = m.warm;
        m.glow.uniforms.uEmissiveDay.value = 0.14 * w;
        m.glow.uniforms.uEmissiveNight.value = 0.45 * w;
        m.glow.uniforms.uLift.value = -0.42 + 0.32 * w;
        m.glow.uniforms.uHeat.value = 0;
        // mural 6's outline and mural 7 burn brightest with the Great Forge
        if (m.n >= 6) {
          m.glow.uniforms.uEmissiveDay.value = 0.4 * w;
          m.glow.uniforms.uEmissiveNight.value = 0.6 * w;
        }
      }
    },
  };
  return api;
}
