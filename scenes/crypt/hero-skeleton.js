import * as THREE from 'three';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { groundFor } from '../../engine/ground.js';
import {
  SkinRig, Pose, humanoid, makeHero, heroMat, KIT_RAMPS, pickTarget, snapToPixels,
  ellipsoid, capsule, cylinder, lathe, tubeThrough, flatBottom, warp,
  sstep, clamp01, clamp, lerp, keys, wrapAngle, Spring, Swing, TAU, DEG,
} from './hero-kit.js';

// The skeleton (key 1): the abbey's old bell-ringer and the crypt's tidy host (docs/crypt/DESIGN.md section 6, the
// build sheet; docs/crypt/HERO-KIT.md, the kit). A cheerful little skeleton with a candle stub stuck on his skull,
// an ochre scarf wound twice round his neck, a coil of bell rope over his left shoulder and a besom broom: over his
// right shoulder when he walks, in his hand (and in use) when he stands.
//
//   Walk 1.3 m/s, a jaunty rattle with the jaw clacking on every step; run 2.6 m/s, the scarf streaming.
//   E      bows his candle to a wick in reach (a polite bow; deep, knees bent, for candles on the floor). With his
//          candle out he bows to any lit flame to relight it (and does it by himself when he walks past one).
//          With nothing to light: a quick sweep of the floor, or a shrug at a fire (a candle stub can't light a log).
//   Space  Heads up: lifts his skull off, sets it down and it rolls where you steer it (2.2 m/s, up to 12 m, a
//          0.13 m collision radius so it fits 0.3 m gaps), candle and all; the camera follows it. The body stands
//          groping with its arms out. Space again (or past 12 m) and it rolls home and hops back on; if it can't
//          get back, the body shuffles over and picks it up.
//   Q      rattle: he shimmies and every bone nearby rattles back (world event 'rattle' { kind, x, z, r }).
//   Idles  sweeping, chatting to himself (jaw clacks), polishing his skull with a scarf tail, tipping his skull
//          like a hat, a little jig (the 0.3 m hop), a creaky stretch, glances. A happy hop when you switch to him.
//   Light  a honey wax stub, a dark wick pixel and a 2 px flame (3 as it flares) in a small ring of warm pixels, and
//          an engine light at 1.74 m, radius 3.0, #ffd98a, flicker 'candle', bobbing with the walk; it rides the
//          loose skull too. Under water (when the crypt's plan knows water) it goes out with a puff of steam. Night
//          sight while you play him (spec.nightSight 1).
//
// Model: about 1.5 m to the top of the skull in the bind pose, shown at 1.08x (1.62 m, 1.75 m to the flame). Bones
// 0.12 m thick with knobby joints, a barrel ribcage with three rib bands over a dark inside, a bowl pelvis, mitten
// hands, big flat feet. The skull is a second little rig (skullRig) whenever it is off the neck.
//
// Test hooks (besides __crypt): hero.skull (state, put(x, z), home()), hero.candle(on), hero.testWater(depth),
// hero.snow(k) (snow settled on his skull, 0..1; null: what the Frost air does), hero.sit(k) (sat on the floor, 0..1,
// for a still: shot 6; he gets up by himself when he is moved or acts).

const KIND = 'skeleton';
const SCALE = 1.08;
const V3 = THREE.Vector3;

// ---- ramps (DESIGN.md section 6; the broom's two are ours) -------------------------------------------------------
defineRamp('crypt.hero.skeleton.bone', ['#2e2a26', '#5a5446', '#8a8068', '#b3a888', '#d3c8a8', '#ebe2c8']);
defineRamp('crypt.hero.skeleton.scarf', ['#3a2412', '#6a4318', '#9a6420', '#c08a2e', '#dcae4e']);
defineRamp('crypt.hero.skeleton.wax', ['#40220e', '#6c3c14', '#9c5c1c', '#c6842c', '#e0a646']); // honey, not bone
defineRamp('crypt.hero.skeleton.rope', ['#3a2a1c', '#5e4630', '#8a6a44', '#a8885c']);
defineRamp('crypt.hero.skeleton.wood', ['#24180f', '#3d2a1a', '#5c4128', '#7b5a38', '#9a7650']);
defineRamp('crypt.hero.skeleton.twig', ['#2a2015', '#463521', '#66512f', '#8a7140', '#a88d55']);
// settled snow on his skull in the Frost air (shot 6): the crypt's snow tones, never pure white
defineRamp('crypt.hero.skeleton.snow', ['#425062', '#58677c', '#74839a', '#929fb3', '#aeb9c7', '#c3ccd7']);

// ---- proportions (bind metres, before the 1.08x) ------------------------------------------------------------------
const DIMS = {
  hipY: 0.5, hipX: 0.095, chestY: 0.66, neckY: 1.08, headY: 1.31, headTop: 1.5,
  shoulderX: 0.215, shoulderY: 0.975, elbowY: 0.79, wristY: 0.625, kneeY: 0.28, ankleY: 0.085,
};
// The skull is drawn about 0.4 m wide as shown (DESIGN.md asks 0.36 m, but also "about 5 px wide at ppu 12, 6 at ppu
// 15", which is 0.4 m; the pixel targets win, so his face reads at play zoom; Daniel kept 0.4 m on Nov 8)
const SKULL_C = new V3(0, 1.312, 0); // the skull's centre: the loose skull's pivot
const SKULL_LOW = 1.13; // the chin: the loose skull rests on it
const REST = (SKULL_C.y - SKULL_LOW) * SCALE; // the loose skull's centre over the floor (world metres)
const CANDLE_TIP = new V3(0, 1.607, -0.016);
const GRIP = new V3(-0.236, 0.58, 0.036); // the right mitten's grip on the broom (the broom bone)
const HAND_C = { L: new V3(0.236, 0.585, 0.014), R: new V3(-0.236, 0.585, 0.014) }; // mitten centres
const SHOULDER = { L: new V3(DIMS.shoulderX, DIMS.shoulderY, 0), R: new V3(-DIMS.shoulderX, DIMS.shoulderY, 0) };
const ARM_A = Math.hypot(DIMS.shoulderX * 0.055, DIMS.shoulderY - DIMS.elbowY); // shoulder to elbow
const ARM_B = Math.hypot(0.236 - DIMS.shoulderX * 1.055, DIMS.elbowY - 0.585, 0.014); // elbow to mitten centre
const SKULL_SIDE = new V3(0.21, -0.02, 0.0); // the left mitten on the skull's left side, from its centre
const SKULL_SPEED = 2.2;
const SKULL_REACH = 12;
const SKULL_R = 0.13;

// ---- modelling helpers ----------------------------------------------------------------------------------------------

/** ellipsoid turned by roll (z), then pitch (x), then yaw (y) */
function ell(rx, ry, rz, x, y, z, yaw = 0, pitch = 0, roll = 0, ws = 8, hs = 6) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.scale(rx, ry, rz);
  if (roll) g.rotateZ(roll);
  if (pitch) g.rotateX(pitch);
  if (yaw) g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}
/** the front surface of an ellipsoid E at (x, y): its z there, and the yaw and pitch that face a disc along its normal */
function onDome(E, x, y) {
  const u = (x - E.x) / E.rx, v = (y - E.y) / E.ry;
  const w = Math.sqrt(Math.max(0, 1 - u * u - v * v));
  const nx = u / E.rx, ny = v / E.ry, nz = w / E.rz;
  return { z: E.z + w * E.rz, yaw: Math.atan2(nx, nz), pitch: -Math.atan2(ny, Math.hypot(nx, nz)) };
}
/** squash the top of a geometry flat at y = top */
function flatTop(g, top) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > top) p.setY(i, top);
  g.computeVertexNormals();
  return g;
}
/** linear lookup in a [[r, y], ...] profile (y ascending) */
function profileR(prof, y) {
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
  }
  return 0;
}

// the skull's two main masses: the round cranium, and the cheeks and upper jaw (flat underneath, at the grin)
const CRANIUM = { rx: 0.183, ry: 0.162, rz: 0.19, x: 0, y: 1.338, z: -0.016 };
const FACE = { rx: 0.14, ry: 0.08, rz: 0.128, x: 0, y: 1.222, z: 0.05 };
const MOUTH_Y = 1.178;
const JAW = { rx: 0.125, ry: 0.052, rz: 0.104, x: 0, y: MOUTH_Y + 0.004, z: 0.038 };

/**
 * The skull: cranium, cheeks, big round sockets with a highlight, a nose, a wide grin with tooth marks, a jaw on its
 * own bone (it clacks), the candle stub with wax runs. Shared by the body (tag 'skull') and the loose skull rig.
 */
function addSkull(R, M, head, jaw, tag) {
  const T = tag ? { tag } : {};
  const bone = (o = {}) => ({ ...T, blend: 0, ...o });
  const wax = (o = {}) => ({ ...T, blend: 1, ...o });
  const C = CRANIUM, F = FACE, J = JAW;
  // cranium: lighter on the crown, darker towards the back of the head
  R.add(ellipsoid(C.rx, C.ry, C.rz, C.x, C.y, C.z, 18, 12), M.bone, head, bone({ light: (x, y, z) => 0.13 * sstep(0.04, 0.13, z) * (1 - sstep(1.35, 1.42, y)) - 0.02 * sstep(1.42, 1.49, y) - 0.04 * sstep(-0.07, -0.19, z) }));
  // cheeks and upper jaw, flat underneath at the grin; the upper teeth along its lower front a touch paler
  R.add(flatBottom(ellipsoid(F.rx, F.ry, F.rz, F.x, F.y, F.z, 14, 9), MOUTH_Y), M.bone, head, bone({ light: (x, y, z) => (y < MOUTH_Y + 0.034 && z > 0.08 ? 0.18 : 0.14) }));
  for (const sd of [1, -1]) {
    // cheekbones
    R.add(ell(0.045, 0.03, 0.04, sd * 0.124, 1.226, 0.1, sd * 0.66, 0.1), M.bone, head, bone({ light: 0.15 }));
    // big round eye sockets, set high on the dome (about halfway down the skull) and a touch taller than wide, so at
    // ppu 12 to 14 each is an upright dark mark (1x2 or 2x2 px), clear of the grin by a light row of teeth
    const sx = sd * 0.09, sy = 1.372;
    const so = onDome(C, sx, sy);
    R.add(ell(0.052, 0.068, 0.028, sx, sy, so.z + 0.003, so.yaw, so.pitch, 0, 10, 7), M.ink, head, T);
    // the highlight high in each socket (a pixel from about ppu 20)
    const hx = sd * 0.104, hy = 1.404;
    const hi = onDome(C, hx, hy);
    R.add(ell(0.018, 0.02, 0.008, hx, hy, hi.z + 0.032, hi.yaw, hi.pitch, 0, 6, 4), M.bone, head, bone({ light: 0.3 }));
  }
  // the nose: a small dark hole under the sockets (small enough that it seldom drops a dark pixel into the light row
  // of teeth at play zoom; from ppu 20 it shows now and then)
  {
    const no = onDome(F, 0, 1.262);
    R.add(ell(0.011, 0.013, 0.011, 0, 1.262, no.z - 0.003, 0, no.pitch), M.ink, head, T);
  }
  // the grin: a dark line along the mouth (thick enough to make a row of 2 or 3 px at ppu 12 to 14), curling up at
  // the ends, with tooth marks into the upper teeth
  {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const x = -0.112 + (0.224 * i) / 10;
      const y = MOUTH_Y + 0.032 * (x / 0.112) ** 2;
      pts.push([x, y, onDome(F, x, Math.max(y, MOUTH_Y + 0.004)).z - 0.002]);
    }
    R.add(tubeThrough(pts, (t) => 0.029 - 0.014 * Math.abs(t - 0.5) * 2, 4, 18), M.ink, head, T);
    for (const x of [-0.07, -0.024, 0.024, 0.07]) {
      const y = MOUTH_Y + 0.02 + 0.032 * (x / 0.112) ** 2;
      const tz = onDome(F, x, y);
      R.add(ell(0.012, 0.019, 0.008, x, y, tz.z - 0.001, tz.yaw, tz.pitch, 0, 5, 4), M.ink, head, T);
    }
  }
  // inside the mouth (dark): seen when the jaw drops
  R.add(ellipsoid(0.1, 0.03, 0.085, 0, MOUTH_Y - 0.004, 0.045, 10, 4), M.ink, head, T);
  // the jaw: a rounded U below the grin, flat on top; the lower teeth paler, two little tooth marks
  R.add(flatTop(ellipsoid(J.rx, J.ry, J.rz, J.x, J.y, J.z, 12, 7), MOUTH_Y), M.bone, jaw, bone({ light: (x, y, z) => (y > MOUTH_Y - 0.024 && z > 0.07 ? 0.15 : 0.06) }));
  R.add(ell(0.052, 0.028, 0.034, 0, 1.14, 0.106, 0, -0.3), M.bone, jaw, bone({ light: 0.02 }));
  for (const x of [-0.044, 0.044]) {
    const y = MOUTH_Y - 0.022;
    const z = J.z + J.rz * Math.sqrt(Math.max(0, 1 - (x / J.rx) ** 2 - ((y - J.y) / J.ry) ** 2)) - 0.001;
    R.add(ell(0.012, 0.019, 0.007, x, y, z, Math.atan2(x, 0.1), 0, 0, 5, 4), M.ink, jaw, T);
  }
  // the candle stub on the crown (honey wax on its own ramp, so it never reads as more bone; 0.12 m across, 1 to 2 px
  // at play zoom, with the pool round its foot a 2 px honey band on the crown), wax running down the cranium
  const cz = C.z;
  R.add(cylinder([0, 1.49, cz], [0, 1.6, cz], 0.058, 0.055, 10), M.bone, head, wax({ light: (x, y, z) => -0.04 + 0.06 * sstep(1.575, 1.6, y) + 0.04 * Math.sign(x + (z - cz) * 0.5) }));
  R.add(ellipsoid(0.076, 0.013, 0.074, 0.004, 1.497, cz, 8, 4), M.bone, head, wax({ light: -0.06 }));
  for (const [ang, len] of [[0.5, 0.05], [2.4, 0.038], [4.4, 0.044], [5.6, 0.03]]) {
    // a run of wax down the dome from the candle's foot
    const x = Math.sin(ang) * 0.08, z = cz + Math.cos(ang) * 0.08;
    const y = C.y + C.ry * Math.sqrt(Math.max(0, 1 - (x / C.rx) ** 2 - ((z - C.z) / C.rz) ** 2)) - 0.012;
    R.add(ell(0.016, len, 0.012, x, y - len * 0.45, z, ang, 0, 0, 5, 4), M.bone, head, wax({ light: -0.04 }));
  }
}

/**
 * Snow on the skull (look round 1, shot 6: in the Frost air it settles on his cranium beside the candle while he stands
 * or sits still under the falling flakes). Two stages on the body's skull only: a dusting (tag 'snow1': three small
 * pats on the crown), then a cap round the candle's foot (tag 'snow2'). Hidden unless it has settled (build() below).
 */
function addSnow(R, M, head) {
  const C = CRANIUM;
  const top = (x, z) => C.y + C.ry * Math.sqrt(Math.max(0, 1 - (x / C.rx) ** 2 - ((z - C.z) / C.rz) ** 2));
  for (const [x, z, r] of [[-0.098, C.z + 0.03, 0.05], [0.09, C.z - 0.05, 0.044], [0.03, C.z + 0.1, 0.04]]) {
    R.add(ell(r, 0.016, r * 0.9, x, top(x, z) + 0.002, z, 0, 0, 0, 7, 4), M.snow, head, { tag: 'snow1', blend: 0, light: 0.06 });
  }
  // the cap: a soft ring on the crown, the candle stub and its flame standing out of the middle
  R.add(ellipsoid(0.142, 0.03, 0.146, 0.004, top(0, C.z) - 0.012, C.z + 0.006, 12, 5), M.snow, head, { tag: 'snow2', blend: 0, light: (x, y, z) => 0.04 + 0.1 * sstep(1.49, 1.515, y) });
  R.add(ell(0.06, 0.02, 0.05, -0.1, top(-0.1, C.z + 0.06) + 0.002, C.z + 0.06, 0.4, 0, 0, 7, 4), M.snow, head, { tag: 'snow2', blend: 0, light: 0.1 });
}

/** the body: ribcage, spine, pelvis, limbs, scarf, rope coil and broom (everything but the skull) */
function addBody(R, M) {
  const D = R.dims;
  const BONE = { blend: 0 };
  // ---- neck: three chunky vertebrae (the top one is the stub left when the skull is off) ----
  for (const [y, r] of [[1.036, 0.045], [1.076, 0.041], [1.112, 0.037]]) R.add(ellipsoid(r, 0.026, r * 0.92, 0, y, -0.014, 8, 5), M.bone, 'chest', { ...BONE, light: -0.02 });

  // ---- ribcage: a barrel with a dark inside, three rib bands sloping down to a sternum, a chunky spine behind ----
  const RIB = [[0.0, 0.7], [0.1, 0.708], [0.138, 0.738], [0.155, 0.79], [0.159, 0.86], [0.153, 0.93], [0.137, 0.975], [0.104, 1.005], [0.058, 1.02], [0.0, 1.024]];
  const RZ = 0.82;
  R.add(lathe(RIB.map(([r, y]) => [r * 0.92, y]), 14, RZ), M.ink, 'chest', { light: 0.03 });
  const slope = (v) => {
    v.y -= 0.024 * Math.max(0, v.z) / 0.13;
  };
  for (const [y, tube] of [[0.988, 0.031], [0.868, 0.03], [0.745, 0.03]]) {
    const rr = profileR(RIB, y) - tube * 0.35;
    const g = new THREE.TorusGeometry(rr, tube, 5, 16).rotateX(Math.PI / 2).scale(1, 1, RZ).translate(0, y, 0);
    R.add(warp(g, slope), M.bone, 'chest', { ...BONE, light: (x, yy, z) => (y > 0.95 ? 0.04 : 0) + 0.03 * sstep(0, 0.12, z) });
  }
  // a pale collar over the top of the barrel (the scarf sits on it)
  R.add(ellipsoid(0.11, 0.03, 0.09, 0, 1.012, -0.004, 10, 5), M.bone, 'chest', { ...BONE, light: 0.02 });
  // sternum
  {
    const pts = [];
    for (const y of [1.0, 0.93, 0.86, 0.79]) pts.push([0, y - 0.024, profileR(RIB, y) * RZ + 0.006]);
    R.add(tubeThrough(pts, 0.026, 5, 10), M.bone, 'chest', { ...BONE, light: 0.05 });
  }
  // the spine: knobs down the back of the ribcage, then the lumbar column between ribs and pelvis
  for (const y of [0.96, 0.89, 0.82, 0.75]) R.add(ellipsoid(0.034, 0.028, 0.026, 0, y, -profileR(RIB, y) * RZ - 0.004, 7, 5), M.bone, 'chest', { ...BONE, light: -0.03 });
  R.add(ellipsoid(0.05, 0.03, 0.044, 0, 0.705, -0.03, 8, 5), M.bone, 'chest', BONE);
  R.add(ellipsoid(0.05, 0.03, 0.044, 0, 0.652, -0.03, 8, 5), M.bone, 'hips', { ...BONE, bone2: 'chest', weight: () => 0.5 });
  R.add(ellipsoid(0.05, 0.03, 0.044, 0, 0.6, -0.028, 8, 5), M.bone, 'hips', BONE);

  // ---- pelvis: a bowl, dark inside ----
  const PEL = [[0.0, 0.438], [0.07, 0.443], [0.112, 0.462], [0.134, 0.5], [0.141, 0.54], [0.133, 0.571], [0.114, 0.58]];
  R.add(lathe(PEL, 14, 0.78), M.bone, 'hips', { ...BONE, light: (x, y) => 0.04 * sstep(0.55, 0.58, y) - 0.03 * sstep(0.48, 0.44, y) });
  R.add(ellipsoid(0.104, 0.012, 0.078, 0, 0.568, 0, 10, 3), M.ink, 'hips');

  // ---- legs: hip balls, thigh bones, knobby knees, shins, ankles, big flat feet with toes ----
  for (const [S, sd] of [['L', 1], ['R', -1]]) {
    const hx = sd * D.hipX;
    R.add(ellipsoid(0.062, 0.058, 0.062, hx, 0.47, 0.0, 8, 6), M.bone, 'thigh' + S, BONE);
    R.add(capsule([hx, 0.455, 0], [hx, 0.31, 0.004], 0.054, 7), M.bone, 'thigh' + S, BONE);
    R.add(ellipsoid(0.074, 0.066, 0.072, hx, 0.282, 0.01, 9, 6), M.bone, 'shin' + S, { ...BONE, light: 0.04 });
    R.add(capsule([hx, 0.262, 0.004], [hx, 0.118, 0.006], 0.049, 7), M.bone, 'shin' + S, BONE);
    R.add(ellipsoid(0.056, 0.05, 0.056, hx, 0.1, 0.004, 7, 5), M.bone, 'foot' + S, { ...BONE, light: 0.02 });
    R.add(flatBottom(ellipsoid(0.066, 0.05, 0.11, hx, 0.046, 0.052, 10, 6), 0.004), M.bone, 'foot' + S, { ...BONE, light: (x, y) => -0.04 + 0.06 * sstep(0.05, 0.09, y) });
    for (const k of [-1, 0, 1]) R.add(ellipsoid(0.024, 0.023, 0.026, hx + k * 0.037, 0.025, 0.152, 5, 4), M.bone, 'foot' + S, { ...BONE, light: 0.03 });
  }

  // ---- arms: shoulder knobs, upper arms, elbows, forearms, mitten hands with a thumb ----
  for (const [S, sd] of [['L', 1], ['R', -1]]) {
    const x = sd * D.shoulderX;
    R.add(ellipsoid(0.07, 0.064, 0.068, x * 0.98, 0.97, 0, 8, 6), M.bone, 'arm' + S, { ...BONE, light: 0.04 });
    R.add(capsule([x, 0.95, 0], [x * 1.05, 0.81, 0], 0.05, 7), M.bone, 'arm' + S, BONE);
    R.add(ellipsoid(0.062, 0.06, 0.062, x * 1.055, 0.79, 0, 8, 6), M.bone, 'fore' + S, { ...BONE, light: 0.03 });
    R.add(capsule([x * 1.056, 0.77, 0.002], [x * 1.078, 0.655, 0.006], 0.046, 7), M.bone, 'fore' + S, BONE);
    R.add(ellipsoid(0.042, 0.064, 0.058, sd * 0.236, 0.585, 0.014, 8, 6), M.bone, 'hand' + S, { ...BONE, light: 0.03 });
    R.add(ellipsoid(0.023, 0.031, 0.023, sd * 0.214, 0.607, 0.06, 5, 4), M.bone, 'hand' + S, BONE);
  }

  // ---- the ochre scarf: wound twice round the neck, knotted at the front, two tails with moth holes ----
  const knit = (x, y, z) => 0.05 * Math.sin(Math.atan2(z, x) * 7);
  R.add(new THREE.TorusGeometry(0.084, 0.043, 5, 16).rotateX(Math.PI / 2 + 0.14).scale(1, 1, 0.95).translate(0, 1.02, 0.004), M.cloth, 'chest', { blend: 0, light: knit });
  R.add(new THREE.TorusGeometry(0.076, 0.038, 5, 14).rotateX(Math.PI / 2 - 0.12).rotateY(0.5).translate(0, 1.07, -0.006), M.cloth, 'chest', { blend: 0, light: (x, y, z) => 0.04 + knit(x, y, z) });
  R.add(ell(0.046, 0.04, 0.034, 0.062, 1.022, 0.1, 0.35, 0.2), M.cloth, 'chest', { blend: 0, light: 0.03 });
  const tail = (bone, x, y, z, w, h, tilt, light) => R.add(new THREE.BoxGeometry(w, h, 0.022, 1, 3, 1).rotateZ(tilt).translate(x, y, z), M.cloth, bone, { blend: 0, light });
  const stripes = (x, y) => 0.05 * Math.sin(y * 95);
  tail('scarfA', 0.068, 0.95, 0.146, 0.062, 0.15, 0.03, stripes);
  tail('scarfA2', 0.072, 0.812, 0.15, 0.058, 0.142, 0.02, (x, y) => stripes(x, y) - (y < 0.755 ? 0.07 : 0));
  tail('scarfB', 0.112, 0.955, 0.13, 0.056, 0.14, 0.24, stripes);
  tail('scarfB2', 0.142, 0.826, 0.13, 0.054, 0.132, 0.18, (x, y) => stripes(x, y) - (y < 0.774 ? 0.07 : 0));
  // the two moth holes
  R.add(ell(0.019, 0.021, 0.008, 0.075, 0.818, 0.162), M.ink, 'scarfA2');
  R.add(ell(0.017, 0.019, 0.008, 0.106, 0.968, 0.142, 0, 0, 0.24), M.ink, 'scarfB');

  // ---- a coil of bell rope hung over the left shoulder: a 0.3 m loop of three turns and a hanging end. It hangs
  // behind the shoulder, so from the front it is a rope over the shoulder and from behind a coil on his back ----
  for (let i = 0; i < 3; i++) {
    const g = new THREE.TorusGeometry(0.138 - i * 0.005, 0.02, 4, 14);
    g.rotateZ(0.12 * i - 0.1).rotateY(0.5 + 0.06 * (i - 1)).rotateX(-0.12);
    g.translate(0.165 + i * 0.01, 0.87 - i * 0.012, -0.16 - i * 0.014);
    R.add(g, M.cloth, 'rope', { blend: 1, light: (x, y, z) => 0.1 + 0.07 * Math.sin(Math.atan2(y - 0.87, x - 0.165) * 9 + i * 2) - 0.03 * i });
  }
  R.add(tubeThrough([[0.12, 0.74, -0.2], [0.135, 0.68, -0.205], [0.128, 0.625, -0.2]], 0.017, 5, 8), M.cloth, 'rope', { blend: 1, light: 0.05 });

  // ---- the besom broom (1.1 m), modelled upright in the right mitten: a handle, a binding, a bundle of twigs ----
  const gx = GRIP.x, gz = GRIP.z;
  R.add(cylinder([gx, 1.04, gz], [gx, 0.3, gz], 0.031, 0.032, 7), M.broom, 'broom', { blend: 0, light: (x, y) => 0.04 * Math.sin(y * 31) });
  R.add(ellipsoid(0.036, 0.03, 0.036, gx, 1.045, gz, 6, 4), M.broom, 'broom', { blend: 0, light: 0.06 });
  R.add(cylinder([gx, 0.33, gz], [gx, 0.27, gz], 0.05, 0.052, 8), M.broom, 'broom', { blend: 0, light: -0.2 });
  {
    const g = lathe([[0.0, 0.33], [0.047, 0.315], [0.056, 0.262], [0.078, 0.16], [0.097, 0.05], [0.1, 0.012], [0.0, 0.0]], 11, 0.78);
    const rnd = new Float32Array(64).map((_, i) => Math.sin(i * 12.9898) * 43758.5453 % 1);
    warp(g, (v) => {
      if (v.y < 0.03 && Math.hypot(v.x, v.z) > 0.04) {
        const a = Math.atan2(v.z, v.x);
        v.y += 0.022 * Math.abs(rnd[Math.floor(((a + Math.PI) / TAU) * 24) % 64]);
      }
    });
    g.translate(gx, 0, gz);
    R.add(g, M.broom, 'broom', { blend: 1, light: (x, y, z) => 0.07 * Math.sin(Math.atan2(z - gz, x - gx) * 11) + 0.04 * sstep(0.2, 0.3, y) });
  }
}

// ---- small helpers for posing ---------------------------------------------------------------------------------------

const _t1 = new V3();
const _s1 = new V3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _d = new V3();
const _u = new V3();
const _ev = new V3();
const _f = new V3();
const _xl = new V3();
const _yl = new V3();
const DOWN = new V3(0, -1, 0);
const _zl = new V3();

/**
 * Two-bone arm IK in the chest's frame: shoulder S, target T (the mitten centre), the elbow towards `pole`.
 * Fills out.q (the upper arm's rotation, relative to the chest) and out.elbow (the forearm's pitch).
 */
function solveArm(S, T, pole, a, b, out) {
  _d.subVectors(T, S);
  let dl = _d.length();
  if (dl < 1e-5) {
    _d.set(0, -1, 0);
    dl = 1e-5;
  }
  _d.multiplyScalar(1 / dl);
  const c = clamp(dl, Math.abs(a - b) + 0.005, a + b - 0.0015);
  const cosA = clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _ev.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_ev.lengthSq() < 1e-8) _ev.set(0, 0, -1).addScaledVector(_d, _d.z);
  _ev.normalize();
  _u.copy(_d).multiplyScalar(cosA).addScaledVector(_ev, sinA);
  _f.copy(_d).multiplyScalar(c).addScaledVector(_u, -a).normalize();
  const beta = Math.acos(clamp(_u.dot(_f), -1, 1));
  _yl.copy(_u).negate();
  _zl.copy(_f).addScaledVector(_u, -_f.dot(_u));
  if (_zl.lengthSq() < 1e-8) _zl.copy(_ev).negate();
  _zl.normalize();
  _xl.crossVectors(_yl, _zl);
  _m1.makeBasis(_xl, _yl, _zl);
  out.q.setFromRotationMatrix(_m1);
  out.elbow = -beta;
  return out;
}

// ---- the hero ---------------------------------------------------------------------------------------------------------

export function build(ctx) {
  const { world, rig, scene } = ctx;
  const M = {
    bone: heroMat('crypt.hero.skeleton.bone', 'crypt.hero.skeleton.wax'),
    cloth: heroMat('crypt.hero.skeleton.scarf', 'crypt.hero.skeleton.rope', { outline: 0.75 }),
    ink: heroMat(KIT_RAMPS.ink, KIT_RAMPS.ink, { lift: 0 }),
    broom: heroMat('crypt.hero.skeleton.wood', 'crypt.hero.skeleton.twig', { outline: 0.9, lift: 0.09 }),
    snow: heroMat('crypt.hero.skeleton.snow', null, { outline: 0.3 }),
  };

  // ---- the rig ----
  const R = humanoid(KIND, DIMS);
  R.bone('jaw', 'head', 0, 1.212, -0.05);
  R.bone('broom', 'handR', GRIP.x, GRIP.y, GRIP.z);
  R.bone('rope', 'chest', 0.2, 1.0, -0.08);
  R.bone('scarfA', 'chest', 0.066, 1.025, 0.13);
  R.bone('scarfA2', 'scarfA', 0.07, 0.884, 0.15);
  R.bone('scarfB', 'chest', 0.09, 1.025, 0.12);
  R.bone('scarfB2', 'scarfB', 0.128, 0.892, 0.13);
  addSkull(R, M, 'head', 'jaw', 'skull');
  addSnow(R, M, 'head');
  addBody(R, M);
  R.build({ center: [0, 0.8, -0.05], radius: 1.08 });
  const B = R.index;
  R.show('snow1', false);
  R.show('snow2', false);

  // ---- the loose skull: a little rig of its own, shown while the skull is off the neck ----
  const SR = new SkinRig('skeleton:skull');
  SR.bone('skull', null, SKULL_C.x, SKULL_C.y, SKULL_C.z);
  SR.bone('jaw', 'skull', 0, 1.212, -0.05);
  addSkull(SR, M, 'skull', 'jaw', null);
  SR.build({ center: [0, 1.36, 0], radius: 0.42 });
  SR.group.scale.setScalar(SCALE);
  SR.group.visible = false;
  scene.add(SR.group);
  const SP = new Pose(SR.bones.length);
  const SB = SR.index;

  // ---- the candle flame (the wick, the flame and its glow ring, all pixel dots) and the loose skull's ground pool ----
  const dots = new Particles({ capacity: 16, lit: 0, name: 'wick:skeleton:flame' });
  scene.add(dots.points);
  const skullPool = groundFor(ctx).add({ x: 0, z: 0, rx: 0.17, rz: 0.13, strength: 0, lean: 0.03 });
  const FLAME = { core: hexToLinear('#fff3c8'), mid: hexToLinear('#ffd98a'), tip: hexToLinear('#ffb04a'), wick: hexToLinear('#24160e'), ring: hexToLinear('#8a6a3a') };

  // ---- state ----
  const mats = R.bones.map(() => new THREE.Matrix4());
  const jaw = new Spring(700, 18, 0, 0.6);
  const headRoll = new Spring(160, 9, -0.25, 0.25);
  const tailP = new Spring(55, 7, -0.6, 1.9);
  const tailR = new Spring(55, 7, -0.6, 0.9);
  const flut = new Spring(140, 5, -0.8, 0.8);
  const ropeSwing = new Swing(0.16, 6, 0.32);
  const ropeSide = new Swing(0.16, 6, 0.25);
  const sk = {
    mode: 'on', // 'on' (on the neck) | 'held' (in the left mitten) | 'drop' | 'free' (rolling, steered) | 'return' | 'hop' | 'wait' | 'pickup'
    pos: new V3(), // the skull's centre (world)
    vel: new V3(),
    vy: 0,
    yaw: 0,
    spin: 0,
    speed: 0,
    phase: 0,
    still: 0,
    rock: new Spring(110, 5.5, -0.9, 0.9),
    side: new Spring(90, 6, -0.4, 0.4),
    bounce: 0,
    jaw: new Spring(500, 14, 0, 0.55),
    chatter: 0,
    input: new THREE.Vector2(),
    hold: new V3(), // body-space centre while held
    hop: { t: 0, dur: 0.5, from: new V3(), to: new V3() },
    best: Infinity,
    since: 0,
    fetchT: 0,
    cam: new V3(),
    out: { x: 0, z: 0 },
  };
  const candle = { on: true, flare: 0, smokeT: 0, smokeAcc: 0, gutter: 0 };
  const auto = { on: false, x: 0, z: 0 };
  const test = { water: null, snow: null };
  // how deep he can wade before the water puts his candle out (look round 1, W1 and shot 7: chest-deep in the Drowned
  // Crypt's middle he sloshes it out, so no candle pool lies on the water; it relights as DESIGN.md 6 says, below)
  const WADE_OUT = 0.9;
  // snow settled on his skull (0..1; Frost air, under the open sky or a shaft, standing still: shot 6)
  const snow = { k: 0, shown: 0 };
  // sat on the floor (shot 6, look round 2): 0 unless hero.sit() asks; play never sets it
  // (move, t0: the seated idle for the capture's shot 6, hero.sit(1, { idle: 1 }): 0 unless asked, so the pose is still)
  const sit = { k: 0, goal: 0, idle: false, move: 0, t0: 0 };
  const SIT_LOOP = 6.4; // seconds: he watches the flakes, lifts his mitten under one, looks down at it, looks up again
  /** the seated idle now, from his own clock: { up: the slow drift of the watching skull, lift: the mitten rising under a
   * flake, look: the skull tipping down to the mitten } each 0..1 (or -1..1 for up), times sit.move */
  const sitNow = { up: 0, sway: 0, lift: 0, look: 0 };
  function sitIdle(s) {
    const m = sit.move * sit.k;
    if (m <= 0) {
      sitNow.up = sitNow.sway = sitNow.lift = sitNow.look = 0;
      return sitNow;
    }
    const u = ((((s.time - sit.t0) / SIT_LOOP) % 1) + 1) % 1;
    const bump = (a, b, c, d) => (u <= a || u >= d ? 0 : u < b ? ((x) => x * x * (3 - 2 * x))((u - a) / (b - a)) : u <= c ? 1 : ((x) => x * x * (3 - 2 * x))((d - u) / (d - c)));
    sitNow.up = Math.sin(u * TAU) * m;
    sitNow.sway = Math.sin(u * TAU * 2 + 1.1) * m;
    sitNow.lift = bump(0.3, 0.44, 0.72, 0.9) * m;
    sitNow.look = bump(0.46, 0.58, 0.74, 0.92) * m;
    return sitNow;
  }
  const SNOW_OFF = ['signature', 'headless', 'catch', 'pickup', 'second', 'jig', 'hop', 'polish', 'tip', 'douse'];
  let relightCD = 0;
  let bubbleT = 0;
  const req = {
    L: { w: 0, t: new V3(), pole: new V3() },
    R: { w: 1, t: new V3(), pole: new V3() },
    broom: new THREE.Quaternion(),
    slide: 0, // where the mitten holds the broom: 0 at mid-handle, negative higher up the handle
    skull: false,
  };
  const ik = { q: new THREE.Quaternion(), elbow: 0 };
  const tip = new V3();
  const tmp = new V3();
  const tmp2 = new V3();
  const snapped = new V3();
  const inv = new THREE.Matrix4();
  let hero = null;

  // ---- pose helpers ----
  function computeMats(P) {
    const A = P.a;
    for (let i = 0; i < R.bones.length; i++) {
      const b = R.bones[i], o = i * 9;
      _e1.set(A[o], A[o + 1], A[o + 2], b.order);
      _q1.setFromEuler(_e1);
      _t1.set(b.lx + A[o + 3], b.ly + A[o + 4], b.lz + A[o + 5]);
      _s1.set(1 + A[o + 6], 1 + A[o + 7], 1 + A[o + 8]);
      mats[i].compose(_t1, _q1, _s1);
      if (b.parent >= 0) mats[i].premultiply(mats[b.parent]);
    }
  }
  /** a bind point carried by bone bi, in body space (the group's local space), from the last computeMats */
  function bodyPoint(bi, p, out) {
    const b = R.bones[bi];
    return out.set(p.x - b.bx, p.y - b.by, p.z - b.bz).applyMatrix4(mats[bi]);
  }
  /** body space to world (this frame's group matrix) and back */
  const toWorld = (p, out) => out.copy(p).applyMatrix4(R.group.matrixWorld);
  function toBody(p, out) {
    inv.copy(R.group.matrixWorld).invert();
    return out.copy(p).applyMatrix4(inv);
  }
  /** solve one arm to its request and blend it over what the base pose put there */
  function applyArm(P, side, r) {
    if (r.w <= 0.001) return;
    const arm = side === 'L' ? B.armL : B.armR, fore = side === 'L' ? B.foreL : B.foreR;
    // the target in the chest's frame
    inv.copy(mats[B.chest]).invert();
    tmp.copy(r.t).applyMatrix4(inv);
    const cj = R.bones[B.chest];
    tmp2.set(SHOULDER[side].x - cj.bx, SHOULDER[side].y - cj.by, SHOULDER[side].z - cj.bz);
    solveArm(tmp2, tmp, r.pole, ARM_A, ARM_B, ik);
    const o = arm * 9;
    _e1.set(P.a[o], P.a[o + 1], P.a[o + 2], 'YXZ');
    _q2.setFromEuler(_e1).slerp(ik.q, clamp01(r.w));
    _e1.setFromQuaternion(_q2, 'YXZ');
    P.a[o] = _e1.x;
    P.a[o + 1] = _e1.y;
    P.a[o + 2] = _e1.z;
    const f = fore * 9;
    P.a[f] = lerp(P.a[f], ik.elbow, r.w);
    P.a[f + 1] = lerp(P.a[f + 1], 0, r.w);
    P.a[f + 2] = lerp(P.a[f + 2], 0, r.w);
  }
  /** turn bone bi so its body-space rotation is q (mats must hold its parent's), slid `slide` metres along its length */
  function orientBone(P, bi, q, slide = 0) {
    mats[R.bones[bi].parent].decompose(_t1, _q3, _s1);
    _q3.invert().multiply(q);
    _e1.setFromQuaternion(_q3, R.bones[bi].order);
    P.zero(bi);
    P.r(bi, _e1.x, _e1.y, _e1.z);
    if (slide) {
      _d.set(0, slide, 0).applyQuaternion(_q3);
      P.t(bi, _d.x, _d.y, _d.z);
    }
  }
  /** a body-space rotation from yaw / pitch / roll (YXZ) */
  const qYXZ = (q, x, y, z) => q.setFromEuler(_e1.set(x, y, z, 'YXZ'));
  /** the rotation that points the broom's bristle end along (x, y, z) */
  const qDir = (q, x, y, z) => q.setFromUnitVectors(DOWN, _d.set(x, y, z).normalize());

  /** a bow (0..1 deep: knees bend for the deep ones), weight k */
  function bow(P, depth, k) {
    const d = depth * k;
    P.t(B.hips, 0, -0.085 * d, -0.035 * d);
    P.r(B.hips, 0.12 * k + 0.2 * d, 0, 0);
    P.r(B.chest, 0.28 * k + 0.42 * d, 0, 0);
    P.r(B.head, 0.3 * k + 0.25 * d, 0, 0);
    for (const S of ['L', 'R']) {
      P.r(B['thigh' + S], -0.12 * k - 0.62 * d, 0, 0);
      P.r(B['shin' + S], 1.02 * d, 0, 0);
      P.r(B['foot' + S], -(0.2 * d) + 0.0, 0, 0);
    }
  }
  /** feet flat on the floor again after the hips and legs were turned (the sum of pitches down the leg) */
  function plantFeet(P) {
    for (const S of ['L', 'R']) {
      const h = P.a[B.hips * 9], t = P.a[B['thigh' + S] * 9], sh = P.a[B['shin' + S] * 9];
      const f = B['foot' + S] * 9;
      P.a[f] = -(h + t + sh) * 0.85 + P.a[f] * 0.15;
    }
  }

  /**
   * Sat on the floor like a rag doll (weight k): the pelvis on the stone, the legs out in front with the toes up and a
   * little apart, the back a touch slumped, the skull tipped back to watch what falls. Called after the stance, so
   * his sway, his nodding and the jaw go on.
   */
  function sitTorso(P, k) {
    P.t(B.hips, 0, -0.4 * k, -0.05 * k);
    P.r(B.hips, -0.1 * k, 0, 0);
    P.r(B.chest, 0.16 * k, 0, 0);
    P.r(B.head, -0.36 * k, 0.1 * k, 0.07 * k);
    // the seated idle (capture, shot 6): the skull drifts as he watches the flakes, then tips down to the mitten
    if (sit.move > 0) {
      const I = sitIdle(hero.state);
      P.r(B.head, (-0.07 * I.up + 0.42 * I.look) * k, (0.1 * I.sway + 0.26 * I.look) * k, (0.05 * I.sway - 0.08 * I.look) * k);
      P.r(B.chest, 0.05 * I.look * k, 0.05 * I.look * k, 0);
    }
    for (const [S, side] of [['L', 1], ['R', -1]]) {
      const o = B['thigh' + S] * 9, sh = B['shin' + S] * 9, f = B['foot' + S] * 9;
      // the legs' own walk and idle give way to the pose
      for (const b of [o, sh, f]) for (let i = 0; i < 3; i++) P.a[b + i] *= 1 - k;
      P.r(B['thigh' + S], (-1.4 + (side > 0 ? 0.05 : -0.04)) * k, side * 0.2 * k, 0);
      P.r(B['shin' + S], (side > 0 ? 0.08 : 0.2) * k, 0, 0);
      P.r(B['foot' + S], (side > 0 ? -0.1 : 0.12) * k, side * 0.12 * k, 0);
    }
  }
  /** his hands while he sits: the broom stood on the floor beside him, the left mitten held out to catch a flake */
  function sitHands(P, k) {
    req.R.t.x -= 0.1 * k;
    req.R.t.y += 0.1 * k;
    req.R.t.z -= 0.12 * k;
    req.slide += (0.545 - req.R.t.y - req.slide) * k;
    // (the seated idle: the mitten rises under a flake and comes in a little as he looks at it)
    const I = sit.move > 0 ? sitNow : null;
    bodyPoint(B.chest, _t1.set(0.25 - (I ? 0.03 * I.look : 0), 0.86 + (I ? 0.09 * I.lift : 0), 0.3 - (I ? 0.05 * I.look : 0)), tmp);
    req.L.t.lerp(tmp, k);
    req.L.w = Math.max(req.L.w, k);
    req.L.pole.lerp(_t1.set(0.8, -0.6, -0.2), k);
  }

  // ---- the candle ----
  function setCandle(on) {
    if (candle.on === on) return;
    candle.on = on;
    hero?.setLight('candle', on);
    if (!on) {
      // a puff of steam and a thin thread of smoke
      candleTip(tip);
      for (let i = 0; i < 8; i++) {
        hero.fx.lit.emit({ x: tip.x + (Math.random() - 0.5) * 0.06, y: tip.y + 0.02, z: tip.z + (Math.random() - 0.5) * 0.06, vx: (Math.random() - 0.5) * 0.5, vy: 0.5 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.5, gravity: -0.3, drag: 2.2, life: 0.55 + Math.random() * 0.5, size: 1, color: i % 2 ? '#c9cfd4' : '#a7aeb5' });
      }
      candle.smokeT = 2.4;
      world.emit('hero', { kind: KIND, action: 'candle', phase: 'out' });
    } else {
      candle.flare = 1;
      candle.smokeT = 0;
      world.emit('hero', { kind: KIND, action: 'candle', phase: 'lit' });
    }
  }
  /** the candle's wick (world): on the body's skull or the loose one (from the last draw) */
  function candleTip(out) {
    if (sk.mode === 'on') return R.worldPoint(B.head, CANDLE_TIP.x, CANDLE_TIP.y, CANDLE_TIP.z, out);
    return SR.worldPoint(SB.skull, CANDLE_TIP.x, CANDLE_TIP.y, CANDLE_TIP.z, out);
  }
  /** the nearest lit flame his candle can bow to (horizontal metres from his feet, height over them) */
  function litFlameNear(p, max = 0.95, facing = null) {
    const LS = ctx.lightables;
    if (!LS) return null;
    let best = null, bd = Infinity;
    for (const L of LS.list) {
      if (!L.lit || L.hidden) continue;
      const dx = L.pos.x - p.x, dz = L.pos.z - p.z, d = Math.hypot(dx, dz);
      const up = L.pos.y - p.y;
      if (d > max || up < 0.18 || up > 1.95) continue;
      if (facing !== null && d > 0.3 && Math.abs(wrapAngle(Math.atan2(dx, dz) - facing)) > 1.5) continue;
      if (d < bd) {
        bd = d;
        best = L;
      }
    }
    return best;
  }
  /**
   * Another hero's flame his candle can bow to (DESIGN.md 6, who can light what: his candle is a wick, so the knight's
   * open lantern and the wizard's moth relight it as any lit flame does): the nearest within `max` metres of his feet
   */
  const _flame = { pos: new V3(), lit: true };
  function heroFlameNear(p, max = 1.05) {
    const hs = ctx.controls?.heroes;
    if (!hs) return null;
    let best = null, bd = Infinity;
    for (const [kind, name] of [['knight', 'lantern'], ['wizard', 'moth']]) {
      const o = hs[kind];
      const l = o?.light?.(name);
      if (!o || o.shown === false || !l || !l.on || (kind === 'knight' && o.knight?.shut)) continue;
      const d = Math.hypot(l.pos.x - p.x, l.pos.z - p.z), up = l.pos.y - p.y;
      if (d > max || up < 0.18 || up > 1.95) continue;
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    if (!best) return null;
    _flame.pos.copy(best.pos);
    return _flame;
  }
  /** do the Frost air's flakes fall here: under the open sky, or in the pool under a hole in a vault (plan x, z) */
  function underFlakes(x, z) {
    const VS = ctx.layout?.VAULTS;
    if (!VS) return false;
    let covered = false;
    for (const V of VS) {
      if (!V.rects.some(([x0, z0, x1, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1)) continue;
      covered = true;
      for (const o of V.holes || []) {
        if (o.r !== undefined ? Math.hypot(x - o.x, z - o.z) < o.r + 0.45 : x > o.x0 - 0.45 && x < o.x1 + 0.45 && z > o.z0 - 0.45 && z < o.z1 + 0.45) return true;
      }
    }
    return !covered;
  }

  // ---- the loose skull ----
  const skullOut = () => sk.mode !== 'on';
  const headless = () => sk.mode === 'free' || sk.mode === 'return' || sk.mode === 'drop' || sk.mode === 'wait';
  /** the skull's centre on the neck (world), from the body's last draw */
  const neckPoint = (out) => R.worldPoint(B.head, SKULL_C.x, SKULL_C.y, SKULL_C.z, out);
  /** put the skull straight back on the neck (tests, line-ups, anything that interrupts) */
  function snapOn() {
    if (sk.mode !== 'on') world.emit('hero', { kind: KIND, action: 'skull', phase: 'on' });
    sk.mode = 'on';
    sk.vel.set(0, 0, 0);
    sk.input.set(0, 0);
    auto.on = false;
    if (hero) hero.state.cam = null;
  }
  /** set the skull down at (x, z) (world), resting, facing yaw */
  function putSkull(x, z, yaw) {
    sk.mode = 'free';
    sk.pos.set(x, world.standHeight(x, z) + REST, z);
    sk.vel.set(0, 0, 0);
    sk.yaw = yaw;
    sk.rock.x = sk.rock.v = 0;
    sk.side.x = sk.side.v = 0;
    sk.still = 0;
  }
  function startReturn() {
    if (sk.mode !== 'free' && sk.mode !== 'drop') return;
    sk.mode = 'return';
    sk.best = Infinity;
    sk.since = 0;
  }
  function startHop(dur = 0.5) {
    sk.mode = 'hop';
    sk.hop.t = 0;
    sk.hop.dur = dur;
    sk.hop.from.copy(sk.pos);
    neckPoint(sk.hop.to);
    sk.vel.set(0, 0, 0);
    hero.play('catch');
  }
  function updateSkull(dt, s) {
    sk.jaw.step(dt, sk.chatter > 0 ? 0.32 * Math.max(0, Math.sin(world.time * 26)) : Math.max(0, -sk.rock.x) * 0.55);
    sk.chatter = Math.max(0, sk.chatter - dt);
    if (sk.mode === 'on' || sk.mode === 'held' || sk.mode === 'pickup') return;
    const floor = world.standHeight(sk.pos.x, sk.pos.z) + REST;
    if (sk.mode === 'drop') {
      // let go of: falls to the floor, one small bounce, a wobble
      sk.vy -= 9.8 * dt;
      sk.pos.y += sk.vy * dt;
      world.move(sk.pos.x, sk.pos.z, sk.pos.x + sk.vel.x * dt, sk.pos.z + sk.vel.z * dt, SKULL_R, sk.out);
      sk.pos.x = sk.out.x;
      sk.pos.z = sk.out.z;
      if (sk.pos.y <= floor) {
        sk.pos.y = floor;
        if (sk.vy < -0.9) {
          sk.vy = -sk.vy * 0.32;
          sk.rock.v += 5;
          sk.jaw.v += 8;
          hero.fx.dust(sk.pos.x, floor - REST, sk.pos.z, 3, 0.1);
        } else {
          sk.vy = 0;
          sk.mode = 'free';
          if (!s.active) startReturn();
        }
      }
      sk.rock.step(dt, 0);
      return;
    }
    if (sk.mode === 'hop') {
      // the hop home: an arc up onto the neck, spinning round once
      const h = sk.hop;
      h.t += dt;
      const k = clamp01(h.t / h.dur);
      neckPoint(h.to);
      const e = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
      sk.pos.lerpVectors(h.from, h.to, e);
      sk.pos.y += 0.42 * 4 * k * (1 - k);
      sk.spin = TAU * sstep(0.05, 0.95, k);
      sk.rock.step(dt, -0.25 * Math.sin(Math.PI * k));
      if (k >= 1) {
        snapOn();
        jaw.v += 10;
        sk.spin = 0;
      }
      return;
    }
    // rolling: steered (free) or home (return), or waiting to be picked up
    let tx = 0, tz = 0;
    const body = hero.pos;
    if (sk.mode === 'free') {
      tx = sk.input.x * SKULL_SPEED;
      tz = sk.input.y * SKULL_SPEED;
      if (Math.hypot(sk.pos.x - body.x, sk.pos.z - body.z) > SKULL_REACH) startReturn();
    } else if (sk.mode === 'return') {
      const f = hero.facing;
      const gx = body.x + Math.sin(f) * 0.56, gz = body.z + Math.cos(f) * 0.56;
      const dx = gx - sk.pos.x, dz = gz - sk.pos.z, d = Math.hypot(dx, dz);
      const db = Math.hypot(body.x - sk.pos.x, body.z - sk.pos.z);
      if (d < 0.12 || (db < 0.85 && sk.speed < 0.25 && sk.since > 0.4)) {
        startHop();
        return;
      }
      const sp = Math.min(SKULL_SPEED, 0.35 + d * 2.2);
      tx = (dx / Math.max(d, 1e-4)) * sp;
      tz = (dz / Math.max(d, 1e-4)) * sp;
      if (d < sk.best - 0.06) {
        sk.best = d;
        sk.since = 0;
      } else sk.since += dt;
      if (sk.since > 1.4) {
        // stuck behind something: the body comes to pick it up
        sk.mode = 'wait';
        sk.fetchT = 0;
        auto.on = true;
      }
    } else if (sk.mode === 'wait') {
      sk.fetchT += dt;
      sk.chatter = Math.max(sk.chatter, 0.1);
      const dx = sk.pos.x - body.x, dz = sk.pos.z - body.z, d = Math.hypot(dx, dz);
      auto.x = dx / Math.max(d, 1e-4);
      auto.z = dz / Math.max(d, 1e-4);
      if (d < 0.62) {
        auto.on = false;
        sk.mode = 'pickup';
        hero.face(sk.pos.x, sk.pos.z);
        hero.play('pickup');
        return;
      }
      if (sk.fetchT > 6) {
        // the body can't get there either: the skull makes one long hop home
        auto.on = false;
        startHop(0.9);
        return;
      }
    }
    // eases up to speed, and rolls out gently when let go of
    const k = 1 - Math.exp(-dt * (tx || tz ? 7 : 2.6));
    sk.vel.x += (tx - sk.vel.x) * k;
    sk.vel.z += (tz - sk.vel.z) * k;
    if (Math.hypot(sk.vel.x, sk.vel.z) < 0.02 && !tx && !tz) sk.vel.set(0, 0, 0);
    const x0 = sk.pos.x, z0 = sk.pos.z;
    if (sk.vel.x || sk.vel.z) {
      world.move(x0, z0, x0 + sk.vel.x * dt, z0 + sk.vel.z * dt, SKULL_R, sk.out);
      sk.pos.x = sk.out.x;
      sk.pos.z = sk.out.z;
    }
    const moved = Math.hypot(sk.pos.x - x0, sk.pos.z - z0);
    sk.speed += (moved / Math.max(dt, 1e-4) - sk.speed) * (1 - Math.exp(-dt * 12));
    const mk = clamp01(sk.speed / 0.7);
    sk.phase += moved / 0.46;
    // it rolls like a roly-poly toy: rocks forward and back as it goes, leaning into the roll, bouncing a little
    sk.rock.step(dt, (0.36 * Math.sin(sk.phase * TAU) + 0.16) * mk);
    sk.side.step(dt, 0.13 * Math.sin(sk.phase * Math.PI) * mk);
    sk.bounce = 0.035 * Math.abs(Math.sin(sk.phase * TAU)) * mk;
    sk.pos.y = world.standHeight(sk.pos.x, sk.pos.z) + REST + sk.bounce;
    if (moved > 0.002) {
      sk.still = 0;
      const goal = Math.atan2(sk.vel.x, sk.vel.z);
      sk.yaw = wrapAngle(sk.yaw + wrapAngle(goal - sk.yaw) * Math.min(1, dt * 9));
    } else {
      sk.still += dt;
      // at rest it turns to grin at you
      if (sk.still > 0.6 && sk.mode === 'free') sk.yaw = wrapAngle(sk.yaw + wrapAngle((rig.azimuth * Math.PI) / 180 - sk.yaw) * Math.min(1, dt * 3));
    }
  }
  function drawSkull() {
    if (sk.mode === 'on') {
      SR.group.visible = false;
      skullPool.move(hero.pos.x, hero.pos.z, 0, undefined, 0);
      return;
    }
    if (sk.mode === 'held' || sk.mode === 'pickup') {
      if (req.skull) toWorld(sk.hold, sk.pos);
    }
    SR.group.visible = hero.shown;
    SP.clear();
    SP.t(SB.skull, -SKULL_C.x, -SKULL_C.y, -SKULL_C.z);
    const held = sk.mode === 'held' || sk.mode === 'pickup';
    SP.r(SB.skull, held ? 0.05 : sk.rock.x, 0, held ? 0 : sk.side.x);
    SP.r(SB.jaw, held ? jaw.x : sk.jaw.x, 0, 0);
    SR.apply(SP);
    snapToPixels(rig, sk.pos, snapped);
    SR.group.position.copy(snapped);
    SR.group.rotation.y = (held ? hero.facing + hero.state.yaw : sk.yaw) + sk.spin;
    SR.group.updateMatrixWorld(true);
    const fy = world.standHeight(sk.pos.x, sk.pos.z);
    const lift = Math.max(0, sk.pos.y - REST - fy);
    skullPool.move(sk.pos.x, sk.pos.z, sk.yaw, undefined, hero.shown ? 0.85 * Math.max(0, 1 - lift / 0.9) : 0);
  }

  // ---- the flame ----
  // At play zoom (ppu 12 to 15) the candle reads as honey wax, a dark wick pixel and a 2 px flame (a hot core and a
  // tip that flickers yellow and orange) in a small glow ring: dim warm pixels either side of the flame and one over
  // it. The ring is drawn pixel by pixel: the engine's bloom makes no ring for one small flame until its glow is
  // about doubled, and then a smudge 5 to 8 px wide that also covers the wick and bleaches the wax.
  function drawFlame(s) {
    let n = 0;
    if (candle.on && hero.shown) {
      candleTip(tip);
      const px = 1 / Math.max(4, rig.ppu);
      // one screen pixel up and one to the right, in world metres (the camera looks down at its elevation), so the
      // wick, the flame and the ring land on whole pixels side by side at any zoom
      const py = px / Math.cos(rig.elevation * DEG);
      const az = rig.azimuth * DEG, rx = Math.cos(az) * px, rz = -Math.sin(az) * px;
      const v = sk.mode === 'on' || sk.mode === 'held' || sk.mode === 'pickup' ? hero.vel : sk.vel;
      const lx = clamp(-v.x * 0.045, -px * 1.2, px * 1.2), lz = clamp(-v.z * 0.045, -px * 1.2, px * 1.2);
      const t = world.time;
      const fl = Math.sin(t * 12.7 + 1.3) * Math.sin(t * 7.3) + candle.gutter;
      const big = candle.flare > 0.25;
      const tall = big ? 3 : fl > -0.85 ? 2 : 1; // flame pixels: 2, 3 as it flares, 1 when it gutters
      const w = FLAME.wick, g = FLAME.ring;
      dots.write(n++, tip.x, tip.y + py * 0.55, tip.z, 1, 0, w[0], w[1], w[2], 0);
      for (let i = 0; i < tall; i++) {
        const k = i === 0 ? 0.4 : i === 1 ? 1 : 1.3; // the flame leans back as he moves, the tip the most
        const x = tip.x + lx * k, y = tip.y + py * (1.55 + i), z = tip.z + lz * k;
        const c = i === 0 ? FLAME.core : fl > 0.4 && !big && i === 1 ? FLAME.mid : FLAME.tip;
        dots.write(n++, x, y, z, 1, 0, c[0], c[1], c[2], i === 0 ? 2.2 + candle.flare * 1.5 : 1.6 + candle.flare);
        dots.write(n++, x - rx, y, z - rz, 1, 0, g[0], g[1], g[2], 0);
        dots.write(n++, x + rx, y, z + rz, 1, 0, g[0], g[1], g[2], 0);
        if (i === tall - 1) dots.write(n++, x, y + py, z, 1, 0, g[0], g[1], g[2], 0);
      }
      // the light sits a little in front of the flame, so his face catches it as well as his crown
      const l = hero.light('candle');
      const yaw = sk.mode === 'on' || sk.mode === 'held' || sk.mode === 'pickup' ? hero.facing + s.yaw : sk.yaw;
      l.pos.set(tip.x + Math.sin(yaw) * 0.24, tip.y - 0.04, tip.z + Math.cos(yaw) * 0.24);
    }
    dots.setCount(n);
  }

  // ---- the stance: what is always there (broom, jaw, scarf, rope, the jaunty walk, his idle sway) ----
  function stanceTorso(P, s) {
    const t = s.time, m = s.moveK, still = 1 - m, rk = s.runK;
    const ph = s.phase * TAU;
    // jaunty walk: the head bobbles side to side, the shoulders roll, a little extra bounce
    P.r(B.head, -0.03 * rk * m, 0, (0.075 * Math.sin(ph) * m + headRoll.x) * (1 - 0.6 * rk));
    P.r(B.chest, 0, 0, 0.035 * Math.sin(ph + 0.6) * m * (1 - rk));
    P.r(B.hips, 0, 0, -0.02 * Math.sin(ph) * m);
    // standing: a slow, creaky sway, a little weight on the broom, the head nodding to a tune
    P.r(B.head, 0.03 * Math.sin(t * 2.2) * still * 0.5, 0.02 * Math.sin(t * 0.37) * still, 0.045 * Math.sin(t * 1.1) * still);
    P.r(B.chest, 0, 0, -0.025 * still);
    // the jaw: clacks on each step and as he chats
    P.r(B.jaw, jaw.x, 0, 0);
  }
  /** the scarf's tails and the rope coil: they hang whatever the hips and chest do (call after the action's torso) */
  function hangers(P, s) {
    const rk = s.runK;
    // the scarf tails hang from the knot, and stream when he runs
    const hp = P.a[B.hips * 9] + P.a[B.chest * 9];
    const hr = P.a[B.hips * 9 + 2] + P.a[B.chest * 9 + 2];
    const fl = flut.x;
    P.r(B.scarfA, -hp * 0.85 + tailP.x, 0, -hr * 0.8 + tailR.x * 0.6 + 0.04);
    P.r(B.scarfA2, tailP.x * 0.35 + fl * (0.4 + 0.6 * rk), 0, fl * 0.2);
    P.r(B.scarfB, -hp * 0.85 + tailP.x * 1.08, 0, -hr * 0.8 + tailR.x + 0.1);
    P.r(B.scarfB2, tailP.x * 0.4 - fl * (0.4 + 0.6 * rk), 0, -fl * 0.2);
    // the rope coil hangs on the shoulder and swings a little
    P.r(B.rope, -hp * 0.5 + ropeSwing.a, 0, -hr * 0.5 + ropeSide.a);
  }
  /** what the hands do by default: the broom in the right mitten, planted beside him standing, over his shoulder walking */
  function defaultHands(P, s) {
    const m = sstep(0.05, 0.85, s.moveK);
    const rk = s.runK;
    // standing: the mitten high on the handle at chest height, the broom planted upright in front of his right foot
    bodyPoint(B.hips, _t1.set(-0.25, 0.9, 0.17), tmp);
    // walking: the mitten in front of the right shoulder, the broom over it (chest space, so it rides the twist)
    bodyPoint(B.chest, _t1.set(-0.165, 0.995 - 0.02 * rk, 0.15 + 0.03 * rk), tmp2);
    req.R.w = 1;
    req.R.t.lerpVectors(tmp, tmp2, m);
    req.R.pole.set(-0.35, -0.8, -0.5).lerp(_t1.set(-0.85, -0.45, -0.1), m);
    // the left mitten is the base pose's (weight 0) unless an action asks for it; a fresh target each frame
    bodyPoint(B.chest, _t1.set(0.25, 0.6, 0.06), req.L.t);
    req.L.pole.set(0.8, -0.3, -0.5);
    req.L.w = 0;
    req.slide = -0.355 * (1 - m) - 0.2 * m;
    // the broom: upright (leaning out a touch) when standing; over the shoulder when walking, the bristles out to
    // his right and behind him, a little up (never pointing straight back, where it would vanish end-on)
    qYXZ(_q1, 0.03, 0, -0.05 + 0.02 * Math.sin(s.time * 1.1) * (1 - m));
    mats[B.chest].decompose(_t1, _q2, _s1);
    const bob = 0.1 * Math.sin(s.phase * TAU * 2) * s.moveK * (0.5 + rk);
    _q2.multiply(qDir(_q3, -0.76, 0.42 + bob - 0.1 * rk, -0.5 - 0.08 * rk));
    req.broom.copy(_q1).slerp(_q2, m);
    req.skull = false;
  }

  // ---- actions (their own `torso` and `hands` stages run from spec.pose, in that order) ----
  const ACT = {};

  // E on a wick: bows his candle to it (deep and with bent knees for candles on the floor), the wick catches
  ACT.light = {
    dur: 1.8, freeze: true, in: 0.25, out: 0.35,
    start(a, s, h) {
      const L = a.data.L;
      a.data.depth = L ? clamp01((1.62 - (L.pos.y - h.pos.y)) / 1.2) : 0.5;
      a.data.done = false;
      if (L) h.face(L.pos.x, L.pos.z);
    },
    update(dt, a, s) {
      if (!a.data.done && a.t > 0.88) {
        a.data.done = true;
        const L = a.data.L;
        if (a.data.relight) {
          setCandle(true);
          jaw.v += 9;
        } else if (L && !L.lit) {
          L.light(KIND);
          hero.fx.sparks(L.pos.x, L.pos.y + 0.03, L.pos.z, { n: 5, color: '#ffe3a0', color2: '#ffc060', speed: 0.35, up: 0.5, life: 0.45, glow: 1.5, gravity: 0.4 });
        }
        candle.flare = Math.max(candle.flare, 0.6);
      }
      if (a.data.done && a.t > 1.32 && !a.data.clack) {
        a.data.clack = true;
        jaw.v += 7;
        s.user.chat = 0.4;
      }
    },
    torso(P, a, s) {
      const k = a.w * keys(a.t, [0.05, 0, 0.62, 1, 1.12, 1, 1.5, 0.15]);
      bow(P, a.data.depth, k);
      // the candle dips to the wick, and a pleased little nod after
      P.r(B.head, 0.12 * Math.sin(Math.PI * clamp01((a.t - 0.75) / 0.3)) * a.w + 0.1 * Math.sin(clamp01((a.t - 1.35) / 0.4) * TAU) * a.w, 0, 0);
      plantFeet(P);
    },
    hands(P, a, s) {
      // the free mitten shields the flame on the way down, then on the knee for a deep bow
      const deep = a.data.depth;
      const k = a.w * keys(a.t, [0.05, 0, 0.5, 1, 1.2, 1, 1.55, 0]);
      bodyPoint(B.head, _t1.set(0.13, 1.5, 0.14), tmp);
      bodyPoint(B.shinL, _t1.set(0.13, 0.33, 0.1), tmp2);
      req.L.w = k;
      req.L.t.lerpVectors(tmp, tmp2, sstep(0.45, 0.85, deep));
      req.L.pole.set(0.9, -0.3, -0.2);
      // the broom held a little out of the way
      req.R.t.x -= 0.06 * a.w;
      req.R.t.z -= 0.05 * a.w;
    },
  };
  // E (or by himself) at a lit flame while his candle is out: the same bow, and his own candle catches
  ACT.relight = { ...ACT.light, start(a, s, h) {
    ACT.light.start(a, s, h);
    a.data.relight = true;
  } };

  // E with nothing to light: a quick sweep; a shrug at a fire (a candle stub can't light a log); a reach at a thing
  ACT.interact = {
    dur: 1.4, freeze: 0.9, in: 0.2, out: 0.3, cancelOnMove: true,
    start(a, s, h) {
      a.data.kind = a.data.target ? 'reach' : unlitFireAhead(h) ? 'shrug' : 'sweep';
      if (a.data.kind === 'sweep') a.dur = 1.6;
    },
    torso(P, a, s) {
      if (a.data.kind === 'sweep') sweepTorso(P, a, s, 2);
      else if (a.data.kind === 'shrug') {
        const w = a.w;
        P.r(B.head, 0.06 * w, 0, 0.2 * w);
        P.r(B.chest, -0.04 * w, 0, 0.03 * w);
        P.t(B.armL, 0, 0.025 * w, 0);
        P.t(B.armR, 0, 0.025 * w, 0);
      } else {
        P.r(B.chest, 0.14 * a.w, 0.08 * a.w, 0);
        P.r(B.head, 0.12 * a.w, 0, 0);
      }
    },
    hands(P, a, s) {
      if (a.data.kind === 'sweep') return sweepHands(P, a, s);
      if (a.data.kind === 'shrug') {
        req.L.w = a.w;
        bodyPoint(B.chest, _t1.set(0.33, 0.86, 0.12), req.L.t);
        req.L.pole.set(0.6, -0.8, -0.2);
        req.R.t.x -= 0.09 * a.w;
        req.R.t.y += 0.05 * a.w;
        return;
      }
      req.L.w = a.w;
      bodyPoint(B.chest, _t1.set(0.14, 0.88, 0.42), req.L.t);
      req.L.pole.set(0.7, -0.6, -0.3);
    },
  };
  function unlitFireAhead(h) {
    const LS = ctx.lightables;
    if (!LS) return false;
    return !!LS.nearest(h.pos, { kind: 'fire', lit: false, max: 2.3, maxUp: 3.2, facing: h.facing, cone: 1.2 });
  }

  // sweeping with the broom: both mittens on the handle, the bristles on the floor in front, the torso twisting
  function sweepTorso(P, a, s, strokes) {
    const w = a.w;
    const sw = Math.sin(clamp01((a.t - 0.25) / (a.dur - 0.55)) * Math.PI * strokes) * sstep(0.2, 0.4, a.t);
    a.data.sw = sw;
    P.r(B.hips, 0.06 * w, -0.12 * sw * w, 0);
    P.r(B.chest, 0.2 * w, -0.32 * sw * w, 0.04 * sw * w);
    P.r(B.head, 0.12 * w, 0.2 * sw * w, 0);
    P.t(B.hips, 0, -0.02 * w, 0);
    P.r(B.thighL, -0.08 * w, 0, 0);
    P.r(B.thighR, -0.08 * w, 0, 0);
    P.r(B.shinL, 0.14 * w, 0, 0);
    P.r(B.shinR, 0.14 * w, 0, 0);
    plantFeet(P);
  }
  function sweepHands(P, a) {
    const w = a.w;
    // the right mitten up the handle, the left lower down it; the broom pitched forward, bristles on the floor
    bodyPoint(B.chest, _t1.set(-0.1, 0.83, 0.2), tmp);
    req.R.t.lerp(tmp, w);
    req.R.pole.lerp(_t1.set(-0.8, -0.3, -0.5), w);
    mats[B.chest].decompose(_t1, _q2, _s1);
    _q2.multiply(qYXZ(_q3, -0.62, -0.2, -0.1));
    req.broom.slerp(_q2, w);
    req.slide = lerp(req.slide, -0.04, w);
    // the left mitten 0.3 m down the handle from the right's grip
    _d.set(0, -1, 0).applyQuaternion(_q2);
    req.L.t.copy(req.R.t).addScaledVector(_d, 0.28);
    req.L.t.x += 0.02;
    req.L.w = w;
    req.L.pole.set(0.8, -0.5, -0.2);
  }

  // Space: Heads up. He lifts his skull off (left mitten), shows it off, bows and sets it down; it rolls
  ACT.signature = {
    dur: 1.35, freeze: true, in: 0.18, out: 0.32,
    start(a, s) {
      a.data.frozen = !!s.frozen;
      a.data.grab = false;
      a.data.let = false;
      a.data.p0 = new V3();
    },
    update(dt, a) {
      if (!a.data.grab && a.t >= 0.32) {
        a.data.grab = true;
        sk.mode = 'held';
        a.data.p0.set(0, 0, 0);
        jaw.v += 6;
        world.emit('hero', { kind: KIND, action: 'skull', phase: 'off' });
      }
      if (!a.data.let && a.t >= 0.98) {
        a.data.let = true;
        // let go of: it drops the last few centimetres and rolls on a little way
        sk.mode = 'drop';
        sk.vy = -0.2;
        sk.yaw = hero.facing;
        sk.rock.v = 2;
        sk.vel.set(Math.sin(hero.facing) * 0.75, 0, Math.cos(hero.facing) * 0.75);
      }
    },
    end(a, s, h) {
      if (a.data.frozen || sk.mode === 'held' || sk.mode === 'on') {
        snapOn();
        return;
      }
      h.play('headless');
    },
    torso(P, a) {
      const w = a.w, t = a.t;
      // proud: leans back as he lifts it, then bows to set it down, then straightens up
      const back = keys(t, [0.05, 0, 0.3, 0.6, 0.55, 1, 0.66, 0]);
      const down = keys(t, [0.5, 0, 0.9, 1, 1.02, 1, 1.3, 0]);
      P.r(B.chest, -0.12 * back * w, 0, 0.05 * back * w);
      P.r(B.head, -0.18 * back * w, 0, 0);
      bow(P, 0.75, down * w);
      // the head rides up with the mitten until it is let go of (then it's the loose skull's)
      if (t < 0.34) P.t(B.head, 0, 0.03 * sstep(0.22, 0.32, t) * w, 0);
      plantFeet(P);
    },
    hands(P, a) {
      const w = a.w, t = a.t;
      // the skull's centre: on the neck, lifted high ("heads up!"), then down in front of his feet
      bodyPoint(B.head, SKULL_C, tmp);
      if (a.data.grab) {
        if (a.data.p0.lengthSq() === 0) a.data.p0.copy(tmp);
        const p0 = a.data.p0;
        const up = sstep(0.32, 0.55, t);
        const down = sstep(0.58, 0.96, t);
        // up and out in front of him, presented like a prize, then down to the floor
        tmp.copy(p0);
        tmp.y += 0.09 * up;
        tmp.z += 0.17 * up;
        tmp.x -= 0.06 * up;
        tmp2.set(0.05, 0.45, 0.42);
        tmp.lerp(tmp2, down);
      }
      const k = keys(t, [0.02, 0, 0.3, 1, 0.98, 1, 1.22, 0]) * w;
      req.L.w = k;
      req.L.t.copy(tmp).add(SKULL_SIDE);
      req.L.pole.set(1, -0.25, -0.35);
      // the broom out for balance
      req.R.t.x -= 0.1 * k;
      req.R.t.y += 0.08 * k;
      req.skull = a.data.grab && !a.data.let;
    },
  };

  // while the skull is away: the body gropes about with its arms out, like someone who has lost their glasses
  ACT.headless = {
    dur: 1e6, freeze: 0, in: 0.4, out: 0.4,
    start(a, s, h) {
      a.data.frozen = !!s.frozen;
      if (sk.mode === 'on') {
        // posed directly (tests): the skull sits on the floor in front
        const f = h.facing;
        putSkull(h.pos.x + Math.sin(f) * 0.9, h.pos.z + Math.cos(f) * 0.9, f);
        if (s.frozen) a.t = Math.max(a.t, 2);
      }
    },
    update(dt, a, s, h) {
      // done when the skull hops home or is picked up
      if (!headless() && a.t < a.dur - 0.45) a.t = a.dur - 0.4;
      // turn to face the skull when it comes home
      if (sk.mode === 'return' || sk.mode === 'wait') {
        const d = Math.hypot(sk.pos.x - h.pos.x, sk.pos.z - h.pos.z);
        if (d < 2.5 && d > 0.3) h.face(sk.pos.x, sk.pos.z);
      }
    },
    end(a) {
      if (a.data.frozen || headless()) snapOn();
    },
    torso(P, a, s) {
      const w = a.w, t = s.time;
      const near = sk.mode === 'return' ? 1 - sstep(1.2, 2.6, Math.hypot(sk.pos.x - hero.pos.x, sk.pos.z - hero.pos.z)) : 0;
      // searching: the chest turns slowly from side to side, leans forward, small shuffling steps
      const look = Math.sin(t * 0.85) * (1 - near);
      P.r(B.chest, 0.14 * w, 0.32 * look * w, 0.04 * Math.sin(t * 1.7) * w);
      P.r(B.hips, 0.04 * w, -0.1 * look * w, 0);
      const st = Math.max(0, Math.sin(t * 2.9));
      const L = Math.sin(t * 1.45) > 0 ? 1 : 0;
      P.r(B.thighL, -0.2 * st * L * w * (1 - near), 0, 0);
      P.r(B.shinL, 0.38 * st * L * w * (1 - near), 0, 0);
      P.r(B.thighR, -0.2 * st * (1 - L) * w * (1 - near), 0, 0);
      P.r(B.shinR, 0.38 * st * (1 - L) * w * (1 - near), 0, 0);
      P.t(B.hips, 0, 0.012 * st * w, 0);
    },
    hands(P, a, s) {
      const w = a.w, t = s.time;
      const near = sk.mode === 'return' ? 1 - sstep(1.2, 2.6, Math.hypot(sk.pos.x - hero.pos.x, sk.pos.z - hero.pos.z)) : 0;
      // the left mitten pats the air in front; when the skull comes home, both reach for it
      req.L.w = w;
      bodyPoint(B.chest, _t1.set(0.17 + 0.05 * Math.sin(t * 1.3), 0.9 + 0.045 * Math.sin(t * 5.2) * (1 - near), 0.38 + 0.03 * Math.sin(t * 2.1)), req.L.t);
      req.L.pole.set(0.8, -0.5, -0.3);
      bodyPoint(B.chest, _t1.set(-0.2 + 0.04 * Math.sin(t * 1.1), 0.86, 0.32), tmp);
      req.R.t.lerp(tmp, w);
      req.R.pole.lerp(_t1.set(-0.8, -0.5, -0.3), w);
      // the broom feels about in front, bristles down
      mats[B.chest].decompose(_t1, _q2, _s1);
      _q2.multiply(qYXZ(_q3, -0.95 + 0.12 * Math.sin(t * 1.6), 0.35 * Math.sin(t * 0.9), 0));
      req.broom.slerp(_q2, w);
      req.slide = lerp(req.slide, -0.12, w);
    },
  };

  // the skull hops home: the mittens come up to catch it, a little squash when it lands, a happy shake
  ACT.catch = {
    dur: 1.05, freeze: true, in: 0.15, out: 0.3,
    end() {
      if (sk.mode === 'hop') snapOn();
    },
    torso(P, a) {
      const w = a.w, t = a.t;
      const land = sstep(0.45, 0.52, t) * (1 - sstep(0.52, 0.7, t));
      P.t(B.hips, 0, -0.035 * land * w, 0);
      P.r(B.chest, -0.06 * w * (1 - sstep(0.5, 0.7, t)), 0, 0);
      const shake = Math.sin(t * 34) * sstep(0.55, 0.65, t) * (1 - sstep(0.85, 1.0, t));
      P.r(B.chest, 0, 0, 0.06 * shake * w);
      P.r(B.head, 0, 0.12 * shake * w, 0.1 * shake * w);
      P.r(B.thighL, 0.0, 0, 0);
    },
    hands(P, a) {
      const w = a.w, t = a.t;
      const k = w * (1 - sstep(0.55, 0.85, t));
      bodyPoint(B.head, SKULL_C, tmp);
      tmp.y += 0.08 * (1 - sstep(0.3, 0.5, t));
      req.L.w = k;
      req.L.t.copy(tmp).add(SKULL_SIDE);
      req.L.pole.set(1, -0.3, -0.3);
      req.R.t.x -= 0.08 * k;
      req.R.t.y += 0.1 * k;
    },
  };

  // the body walked over to its skull: bends, picks it up, puts it back on
  ACT.pickup = {
    dur: 1.5, freeze: true, in: 0.2, out: 0.3,
    start(a) {
      a.data.grab = false;
      a.data.from = new V3();
    },
    update(dt, a) {
      if (!a.data.grab && a.t >= 0.55) {
        a.data.grab = true;
        toBody(sk.pos, a.data.from);
        sk.mode = 'pickup';
      }
      if (a.t >= 1.15 && sk.mode === 'pickup') {
        snapOn();
        jaw.v += 9;
      }
    },
    end() {
      if (sk.mode === 'pickup') snapOn();
    },
    torso(P, a) {
      const k = a.w * keys(a.t, [0.05, 0, 0.45, 1, 0.65, 1, 1.05, 0]);
      bow(P, 1, k);
      plantFeet(P);
    },
    hands(P, a) {
      const w = a.w, t = a.t;
      if (!a.data.grab) toBody(sk.pos, tmp);
      else {
        bodyPoint(B.head, SKULL_C, tmp2);
        tmp.lerpVectors(a.data.from, tmp2, sstep(0.6, 1.12, t));
      }
      req.L.w = w * (1 - sstep(1.15, 1.4, t));
      req.L.t.copy(tmp).add(SKULL_SIDE);
      req.L.pole.set(1, -0.3, -0.3);
      req.skull = a.data.grab && sk.mode === 'pickup';
    },
  };

  // Q: rattle. A shimmy from top to toe; the bones clack and chatter; a little "ta-da" at the end
  ACT.second = {
    dur: 1.7, freeze: 1.25, in: 0.12, out: 0.35,
    start(a, s, h) {
      world.emit('rattle', { kind: KIND, x: h.pos.x, z: h.pos.z, r: 4 });
      hero.fx.dust(h.pos.x, h.pos.y, h.pos.z, 5, 0.22);
      candle.gutter = 0.6;
    },
    update(dt, a) {
      if (a.t < 1.15) jaw.v += Math.sin(a.t * 60) > 0.6 ? 2.2 : 0;
      if (!a.data.ta && a.t > 1.2) {
        a.data.ta = true;
        jaw.v += 10;
      }
    },
    torso(P, a, s) {
      const w = a.w, t = a.t;
      const sh = w * (1 - sstep(0.95, 1.2, t)) * sstep(0, 0.12, t);
      const f = t * TAU;
      P.r(B.hips, 0, 0.1 * Math.sin(f * 4.2) * sh, 0.14 * Math.sin(f * 7) * sh);
      P.r(B.chest, 0.04 * Math.sin(f * 5.3) * sh, -0.16 * Math.sin(f * 4.2 + 1) * sh, -0.2 * Math.sin(f * 7 + 0.4) * sh);
      P.r(B.head, 0.12 * Math.sin(f * 6.1) * sh, 0.2 * Math.sin(f * 3.3) * sh, 0.18 * Math.sin(f * 8.3) * sh);
      P.t(B.hips, 0, 0.012 * Math.abs(Math.sin(f * 7)) * sh, 0);
      for (const [S, sd, o] of [['L', 1, 0], ['R', -1, 1.7]]) {
        P.r(B['thigh' + S], -0.12 * Math.max(0, Math.sin(f * 7 + o)) * sh, 0.15 * Math.sin(f * 7 + o) * sh, sd * 0.06 * sh);
        P.r(B['shin' + S], 0.22 * Math.max(0, Math.sin(f * 7 + o)) * sh, 0, 0);
        P.r(B['arm' + S], 0.25 * Math.sin(f * 6 + o) * sh, 0, sd * (0.35 + 0.25 * Math.sin(f * 9 + o)) * sh);
        P.r(B['fore' + S], -0.5 * Math.abs(Math.sin(f * 8 + o)) * sh, 0, 0);
        P.r(B['hand' + S], 0, 0, sd * 0.5 * Math.sin(f * 10 + o) * sh);
      }
      // ta-da
      const ta = sstep(1.12, 1.28, t) * w;
      P.r(B.head, -0.1 * ta, 0, 0.15 * ta);
      P.r(B.chest, -0.05 * ta, 0, 0);
      P.r(B.armL, -0.2 * ta, 0, 0.9 * ta);
      P.r(B.foreL, -0.3 * ta, 0, 0);
    },
    hands(P, a) {
      // the broom shakes in his mitten with him
      const sh = a.w * (1 - sstep(0.95, 1.2, a.t));
      req.R.t.x += 0.035 * Math.sin(a.t * 44) * sh;
      req.R.t.y += 0.03 * Math.sin(a.t * 37) * sh;
      const ta = sstep(1.12, 1.28, a.t) * a.w;
      req.R.t.x -= 0.12 * ta;
      req.R.t.y += 0.14 * ta;
    },
  };

  // ---- idles ----
  ACT.sweep = {
    dur: 3.4, cancelOnMove: true, in: 0.4, out: 0.45,
    update(dt, a) {
      // a puff of dust off the bristles at each end of a stroke
      const sw = a.data.sw ?? 0;
      const edge = Math.abs(sw) > 0.92;
      if (edge && !a.data.edge && a.w > 0.6) bristleDust(2);
      a.data.edge = edge;
    },
    torso(P, a, s) {
      sweepTorso(P, a, s, 3);
    },
    hands: sweepHands,
  };
  function bristleDust(n) {
    R.worldPoint(B.broom, GRIP.x, 0.04, GRIP.z, tmp);
    hero.fx.dust(tmp.x, Math.max(hero.pos.y, tmp.y - 0.04), tmp.z, n, 0.1);
  }
  ACT.clack = {
    // chatting to himself: the jaw clacks away, the head bobs, a little shrug of delight
    dur: 1.5, cancelOnMove: true, in: 0.2, out: 0.35,
    update(dt, a) {
      const n = Math.floor(a.t / 0.17);
      if (a.t < 1.05 && n !== a.data.n) {
        a.data.n = n;
        jaw.v += 7 + (n % 3) * 2;
      }
    },
    torso(P, a) {
      const w = a.w;
      P.r(B.head, -0.06 * w + 0.07 * Math.sin(a.t * 18) * w * (1 - sstep(0.9, 1.1, a.t)), 0.15 * Math.sin(a.t * 3) * w, 0.12 * w);
      P.t(B.armL, 0, 0.02 * Math.max(0, Math.sin(a.t * 9)) * w, 0);
      P.t(B.armR, 0, 0.02 * Math.max(0, Math.sin(a.t * 9 + 1)) * w, 0);
    },
  };
  ACT.polish = {
    // gives his skull a polish: the left mitten takes the scarf's end up to his face and rubs round, head tilted into it
    dur: 2.9, cancelOnMove: true, in: 0.45, out: 0.5,
    torso(P, a) {
      const w = a.w;
      P.r(B.head, 0.06 * w, -0.12 * w, 0.22 * w);
      P.r(B.chest, 0, 0.05 * w, 0.03 * w);
      // the tail comes up with the mitten
      const up = sstep(0.15, 0.55, a.t) * (1 - sstep(a.dur - 0.6, a.dur - 0.15, a.t));
      P.r(B.scarfA, -2.45 * up, 0, 0.32 * up);
      P.r(B.scarfA2, -0.35 * up, 0, 0.1 * up);
    },
    hands(P, a) {
      const w = a.w;
      const c = (a.t - 0.45) * 10;
      bodyPoint(B.head, _t1.set(0.12 + 0.025 * Math.cos(c), 1.28 + 0.03 * Math.sin(c), 0.25), req.L.t);
      req.L.w = w;
      req.L.pole.set(1, -0.4, -0.1);
    },
  };
  ACT.tip = {
    // shows off: lifts his skull off his neck like a hat, a little bow, and pops it back on
    dur: 1.8, cancelOnMove: true, in: 0.3, out: 0.35,
    update(dt, a) {
      if (!a.data.pop && a.t > 1.18) {
        a.data.pop = true;
        jaw.v += 10;
      }
    },
    torso(P, a) {
      const w = a.w;
      const lift = keys(a.t, [0.25, 0, 0.55, 1, 1.0, 1, 1.18, 0]) * w;
      P.t(B.head, 0.02 * lift, 0.2 * lift, 0.05 * lift);
      P.r(B.head, 0.3 * lift, 0, -0.12 * lift);
      P.r(B.chest, 0.16 * lift, 0, 0);
      P.r(B.hips, 0.04 * lift, 0, 0);
      jaw.x = Math.max(jaw.x, 0.22 * lift);
    },
    hands(P, a) {
      const k = a.w * keys(a.t, [0.05, 0, 0.3, 1, 1.25, 1, 1.5, 0]);
      bodyPoint(B.head, SKULL_C, tmp);
      req.L.w = k;
      req.L.t.copy(tmp).add(SKULL_SIDE);
      req.L.pole.set(1, -0.2, -0.2);
    },
  };
  ACT.jig = {
    // a little hop (0.3 m) with a heel click and a clack
    dur: 1.05, freeze: 0.5, cancelOnMove: false, in: 0.08, out: 0.2,
    update(dt, a) {
      if (!a.data.land && a.t > 0.72) {
        a.data.land = true;
        jaw.v += 9;
        hero.fx.dust(hero.pos.x, hero.pos.y, hero.pos.z, 3, 0.15);
      }
    },
    torso(P, a, s) {
      const t = a.t, w = a.w;
      const crouch = keys(t, [0.0, 0, 0.16, 1, 0.26, 0, 0.7, 0, 0.78, 0.7, 0.95, 0]);
      const air = clamp01((t - 0.22) / 0.5);
      s.lift = 0.3 * 4 * air * (1 - air) * (t > 0.22 && t < 0.72 ? 1 : 0);
      P.t(B.hips, 0, -0.06 * crouch * w, 0);
      for (const [S, sd] of [['L', 1], ['R', -1]]) {
        P.r(B['thigh' + S], (-0.35 * crouch - 0.25 * Math.sin(Math.PI * air)) * w, 0, -sd * 0.12 * Math.sin(Math.PI * air) * w);
        P.r(B['shin' + S], (0.7 * crouch + 0.55 * Math.sin(Math.PI * air)) * w, 0, 0);
      }
      plantFeet(P);
      P.r(B.armL, -0.4 * Math.sin(Math.PI * air) * w, 0, 0.9 * Math.sin(Math.PI * air) * w);
      P.r(B.head, -0.12 * Math.sin(Math.PI * air) * w, 0, 0);
      jaw.x = Math.max(jaw.x, 0.25 * Math.sin(Math.PI * air));
    },
    end(a, s) {
      s.lift = 0;
    },
  };
  ACT.hop = { ...ACT.jig, freeze: 0.4 }; // the happy hop when you switch to him
  ACT.wave = {
    // G, and he can't get to you: waves his broom over his head, the jaw going
    dur: 1.9, freeze: 1.0, in: 0.3, out: 0.4,
    update(dt, a) {
      if (Math.floor(a.t * 4) !== a.data.n && a.t < 1.4) {
        a.data.n = Math.floor(a.t * 4);
        jaw.v += 6;
      }
    },
    torso(P, a) {
      P.r(B.head, -0.14 * a.w, 0, 0.1 * a.w);
      P.r(B.chest, -0.06 * a.w, 0, 0.05 * a.w);
    },
    hands(P, a) {
      const w = a.w;
      const wv = Math.sin(a.t * 9) * sstep(0.25, 0.45, a.t);
      bodyPoint(B.chest, _t1.set(-0.26 + 0.06 * wv, 1.38, 0.06), tmp);
      req.R.t.lerp(tmp, w);
      req.R.pole.lerp(_t1.set(-1, 0, -0.2), w);
      qYXZ(_q2, Math.PI, 0, 0.45 * wv);
      req.broom.slerp(_q2, w);
      req.slide = lerp(req.slide, -0.2, w);
    },
  };
  ACT.stretch = {
    // a creaky stretch: arms up, the spine pops (a quick shiver at the top)
    dur: 2.1, cancelOnMove: true, in: 0.5, out: 0.55,
    update(dt, a) {
      if (!a.data.pop && a.t > 1.0) {
        a.data.pop = true;
        jaw.v += 8;
        headRoll.v += 3;
      }
    },
    torso(P, a) {
      const w = a.w;
      const pop = Math.sin(a.t * 50) * sstep(0.95, 1.0, a.t) * (1 - sstep(1.1, 1.25, a.t));
      P.r(B.chest, -0.18 * w, 0.05 * pop, 0.05 * pop);
      P.r(B.head, -0.3 * w, 0, 0.06 * pop);
      P.t(B.hips, 0, 0.02 * w, 0);
      P.r(B.armL, -2.8 * w, 0, 0.32 * w);
      P.r(B.foreL, -0.25 * w, 0, 0);
    },
    hands(P, a) {
      const w = a.w;
      bodyPoint(B.chest, _t1.set(-0.24, 1.55, 0.02), tmp);
      req.R.t.lerp(tmp, w);
      req.R.pole.lerp(_t1.set(-1, 0, 0), w);
      qYXZ(_q2, Math.PI, 0, -0.15);
      req.broom.slerp(_q2, w * 0.9);
      req.slide = lerp(req.slide, -0.1, w);
    },
  };
  ACT.douse = {
    // (tests, and when water closes over his head) the candle goes out with a puff of steam; he flinches
    dur: 1.1, freeze: 0.6, in: 0.08, out: 0.4,
    start() {
      setCandle(false);
    },
    torso(P, a) {
      const k = a.w * (1 - sstep(0.3, 1.0, a.t));
      P.r(B.head, -0.15 * k, 0, 0.1 * k);
      P.r(B.chest, -0.08 * k, 0, 0);
      P.t(B.armL, 0, 0.03 * k, 0);
      P.t(B.armR, 0, 0.03 * k, 0);
      jaw.x = Math.max(jaw.x, 0.3 * k);
    },
  };

  // ---- wading and the bottom of deep water (when the crypt's plan knows water: ctx.layout.waterLevelAt) ----
  function waterAt(x, z) {
    if (test.water !== null) return world.heightAt(x, z) + test.water;
    const lev = ctx.layout?.waterLevelAt?.(x, z);
    return lev === null || lev === undefined ? null : lev;
  }

  // ---- the spec ----
  hero = makeHero(ctx, {
    kind: KIND,
    label: 'Skeleton',
    rig: R,
    scale: SCALE,
    size: { height: 1.62, radius: 0.24 },
    move: { walk: 1.3, run: 2.6, accel: 9, turnRate: 11, maxWade: 99, wadeSlow: 0.25 },
    gait: {
      stride: 1.08, knee: 1.12, bob: 1.55, twist: 1.2, lean: 1.0, arms: 1.35, armL: 1, armR: 'hold', elbows: 0.9,
      head: 1.15, breath: 0, sway: 1.35, armOut: 0.16, elbow: 0.22, cycle: 0.94, runCycle: 1.58,
    },
    nightSight: 1,
    pool: { rx: 0.4, rz: 0.3, strength: 1 },
    // the dimmest hero light, but a small pool on the floor round his feet (fix 4, Nov 8: was radius 2.6 at 2.6, which
    // barely reached the floor from 1.7 m up; more strength alone lit his bones flat before the floor showed)
    lights: [{ name: 'candle', radius: 3.0, color: '#ffd98a', intensity: 5.0, flicker: 'candle' }],
    actions: ACT,
    idles: [['look', 2], ['sweep', 3], ['clack', 2], ['polish', 1.4], ['tip', 1.1], ['jig', 0.9], ['stretch', 0.6]],
    onStep(side, ev, s) {
      // every step clacks the jaw and rattles the bones a little
      jaw.v += s.runK > 0.5 ? 11 : 7.5;
      headRoll.v += side * (s.runK > 0.5 ? 1.3 : 0.8);
      flut.v += side * 2;
    },
    onKey(name, down, s, h) {
      if (!down) return name === 'signature';
      if (name === 'signature') {
        const busy = s.act && (s.act.name === 'signature' || s.act.name === 'catch' || s.act.name === 'pickup');
        if (sk.mode === 'on' && !busy && !h.mover.air) h.play('signature');
        else if (sk.mode === 'free' || sk.mode === 'drop') startReturn();
        return true;
      }
      if (skullOut()) {
        // no head, no E; Q makes the loose skull chatter
        if (name === 'second' && sk.mode === 'free') sk.chatter = 0.9;
        return true;
      }
      return false;
    },
    onInput(x, z, run, s) {
      if (auto.on) return false;
      if (sk.mode === 'free' && s.active) {
        sk.input.set(x, z);
        return true;
      }
      return skullOut();
    },
    onActive(on, s, h) {
      if (!on && sk.mode === 'free') startReturn();
      if (on && sk.mode === 'on' && !s.act && h.state.moveK < 0.1 && !s.frozen) h.play('hop');
    },
    pick(s, h) {
      if (skullOut()) return false;
      if (!candle.on) {
        // candle out: a lit flame to bow to comes first; else whatever else is in reach that is not a wick or a fire
        // (the fish key in the silt, the cage's lock, a crank: his candle is out whenever he stands chest-deep)
        const L = litFlameNear(h.pos, 1.3, h.facing);
        return L ? L.interactable : pickTarget(ctx, h, { wick: false, fire: false });
      }
      return pickTarget(ctx, h, { wick: { max: 1.3, maxUp: 1.6 }, fire: false });
    },
    lightIt(L, s, h) {
      if (skullOut()) return true;
      if (!candle.on) {
        if (!L.lit) {
          h.play('shrug');
          return true;
        }
        h.face(L.pos.x, L.pos.z);
        h.play('relight', { L });
        return true;
      }
      if (L.kind === 'fire') {
        if (!L.lit) {
          h.play('interact');
          return true;
        }
        return false;
      }
      if (L.lit) return false; // the test stage puts it out again; in the crypt lit things stay lit
      h.play('light', { L });
      return true;
    },
    update(dt, s, h) {
      // springs: the jaw, the head's rattle, the scarf tails, the rope coil
      jaw.step(dt, s.user.chat > 0 ? 0.18 : 0);
      s.user.chat = Math.max(0, (s.user.chat || 0) - dt);
      headRoll.step(dt, 0);
      const sp = s.speed;
      tailP.step(dt, 0.2 * s.moveK + 0.95 * s.runK + 0.12 * clamp01(sp / 2.6), clamp(-s.bobA, -40, 40) * 0.25 + clamp(s.acc, -12, 12) * 0.9);
      tailR.step(dt, 0.95 * s.runK + 0.12 * s.moveK, clamp(s.turn * sp, -8, 8) * 1.2);
      flut.step(dt, 0.2 * Math.sin(s.time * 15) * s.runK + 0.06 * Math.sin(s.time * 8) * s.moveK);
      ropeSwing.step(dt, clamp(s.acc, -12, 12) * 0.5 + clamp(-s.bobA, -40, 40) * 0.12);
      ropeSide.step(dt, s.turn * sp * 0.8);
      candle.flare = Math.max(0, candle.flare - dt * 1.4);
      candle.gutter = Math.max(0, candle.gutter - dt * 0.7);
      const l = h.light('candle');
      l.k = 1 + 0.45 * candle.flare - 0.3 * candle.gutter * (0.5 + 0.5 * Math.sin(s.time * 31));
      updateSkull(dt, s);
      s.cam = sk.mode === 'on' || sk.mode === 'held' || sk.mode === 'pickup' ? null : sk.cam.set(sk.pos.x, sk.pos.y - REST, sk.pos.z);
      // the candle: out under water (with a puff of steam), smoke after it goes out, relit by bowing to a flame
      candleTip(tip);
      const lev = waterAt(tip.x, tip.z);
      if (candle.on && lev !== null && tip.y < lev - 0.02) setCandle(false);
      if (candle.smokeT > 0 && !(lev !== null && tip.y < lev)) {
        candle.smokeT -= dt;
        candle.smokeAcc += dt;
        if (candle.smokeAcc > 0.13) {
          candle.smokeAcc = 0;
          h.fx.lit.emit({ x: tip.x, y: tip.y + 0.02, z: tip.z, vx: (Math.random() - 0.5) * 0.06 - h.vel.x * 0.3, vy: 0.32, vz: (Math.random() - 0.5) * 0.06 - h.vel.z * 0.3, gravity: -0.05, drag: 0.8, life: 1.1, size: 1, color: '#80868d' });
        }
      }
      // bubbles from his ribs on the bottom of deep water
      const hl = waterAt(h.pos.x, h.pos.z);
      if (hl !== null && hl - h.pos.y > 0.9) {
        bubbleT -= dt;
        if (bubbleT <= 0) {
          bubbleT = 0.35 + Math.random() * 0.4;
          R.worldPoint(B.chest, (Math.random() - 0.5) * 0.12, 0.88, 0.05, tmp);
          h.fx.lit.emit({ x: tmp.x, y: tmp.y, z: tmp.z, vx: 0, vy: 0.55, vz: 0, gravity: -0.4, drag: 0.4, life: Math.max(0.3, (hl - tmp.y) / 0.7), size: 1, color: '#bfe0dc' });
        }
      }
      // chest-deep the water puts his candle out too (a puff of steam): the wade's slosh reaches it (WADE_OUT)
      const chest = hl !== null && hl - h.pos.y > WADE_OUT;
      if (candle.on && chest && sk.mode === 'on') setCandle(false);
      // under water he walks the bottom at 0.9 m/s
      const deep = hl !== null && hl - h.pos.y > 1.2;
      h.mover.walk = deep ? 0.9 : 1.3;
      h.mover.run = deep ? 0.9 : 2.6;
      h.mover.wadeSlow = deep ? 0 : 0.25;
      // relight by himself when he walks past a lit flame with his candle out
      relightCD = Math.max(0, relightCD - dt);
      if (!candle.on && !s.act && !s.frozen && sk.mode === 'on' && relightCD <= 0 && !chest && !(lev !== null && tip.y < lev)) {
        // he bows his head to it, so his candle reaches about 0.6 m from a flame up to 1 m from his feet (a lit wick or
        // fire of the crypt, or a friend's flame: the knight's open lantern, the wizard's moth)
        const L = litFlameNear(h.pos, 1.05, null) || heroFlameNear(h.pos, 1.3);
        if (L) {
          relightCD = 2.5;
          h.face(L.pos.x, L.pos.z);
          h.play('relight', { L });
        }
      }
      // sat down (hero.sit): he gets up by himself as soon as he is moved, acts, wades or loses his head, and no idle
      // starts while he sits
      if (sit.goal > 0) {
        if (s.moveK > 0.08 || h.mover.speed > 0.1 || (s.act && !s.frozen && !sit.idle) || sk.mode !== 'on' || (hl !== null && hl - h.pos.y > 0.25)) sit.goal = 0;
        else s.idleT = 0;
        if (!s.act) sit.idle = false;
      }
      if (sit.k !== sit.goal) sit.k = sit.goal > sit.k ? Math.min(sit.goal, sit.k + dt / 0.5) : Math.max(sit.goal, sit.k - dt / 0.35);
      // snow on his skull (shot 6): in the Frost air it settles while he keeps still where the flakes fall, a dusting
      // after a couple of seconds and a cap by about eight; a walk thins it, a run, a hop, a rattle or losing his head
      // shakes it off in a little puff
      {
        const frost = test.snow !== null ? 1 : ctx.env?.air?.frost ?? 0;
        const act = s.act?.name;
        const shake = !!act && SNOW_OFF.includes(act); // what tips, wipes or rattles it off
        const still = s.moveK < 0.15 && !shake;
        const under = frost > 0.35 && sk.mode === 'on' && h.shown && (test.snow !== null || underFlakes(h.pos.x, h.pos.z));
        if (test.snow !== null) snow.k = test.snow;
        else if (under && still) snow.k = Math.min(1, snow.k + (dt / 8) * frost);
        else if (sk.mode !== 'on' || s.runK > 0.5 || shake) snow.k = 0;
        else snow.k = Math.max(0, snow.k - (under ? dt / 14 : dt / 5) * (0.3 + s.moveK));
        const stage = snow.k > 0.62 ? 2 : snow.k > 0.2 ? 1 : 0;
        if (stage !== snow.shown) {
          if (stage < snow.shown && snow.k === 0 && h.shown) {
            candleTip(tip);
            for (let i = 0; i < 5; i++) h.fx.lit.emit({ x: tip.x + (Math.random() - 0.5) * 0.3, y: tip.y - 0.12, z: tip.z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.5, vy: 0.3 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.5, gravity: 1.6, drag: 0.6, life: 0.7, size: 1, color: '#aeb9c7' });
          }
          snow.shown = stage;
          R.show('snow1', stage >= 1);
          R.show('snow2', stage >= 2);
        }
      }
      // hidden (a retired hero): no flame
      if (!h.shown) {
        dots.setCount(0);
        SR.group.visible = false;
      }
    },
    pose(P, B_, s, h) {
      stanceTorso(P, s);
      const a = s.act, d = a?.def;
      d?.torso?.(P, a, s, h);
      if (sit.k > 0.001) sitTorso(P, sit.k);
      hangers(P, s);
      // wading chest-deep: arms up; on the bottom of deep water: a slow, floaty walk
      const lev = waterAt(h.pos.x, h.pos.z);
      const wade = lev === null ? 0 : clamp01((lev - h.pos.y - 0.75) / 0.25) * (1 - clamp01((lev - h.pos.y - 1.35) / 0.25));
      if (wade > 0) {
        P.r(B.chest, -0.05 * wade, 0, 0);
        P.r(B.head, -0.12 * wade, 0, 0);
      }
      computeMats(P);
      defaultHands(P, s);
      d?.hands?.(P, a, s, h);
      if (sit.k > 0.001 && !(d && d.hands)) sitHands(P, sit.k);
      if (wade > 0 && !(d && d.hands)) {
        bodyPoint(B.chest, _t1.set(0.22, 1.32, 0.1), tmp);
        req.L.t.lerp(tmp, wade);
        req.L.w = Math.max(req.L.w, wade);
        req.L.pole.set(1, 0, -0.3);
        bodyPoint(B.chest, _t1.set(-0.2, 1.3, 0.12), tmp);
        req.R.t.lerp(tmp, wade);
      }
      applyArm(P, 'L', req.L);
      applyArm(P, 'R', req.R);
      computeMats(P);
      orientBone(P, B.broom, req.broom, req.slide);
      if (req.skull) {
        bodyPoint(B.handL, HAND_C.L, tmp);
        sk.hold.copy(tmp).sub(SKULL_SIDE);
      }
      R.show('skull', sk.mode === 'on');
    },
    draw(s, h) {
      drawSkull();
      drawFlame(s);
    },
  });

  // steer the body by itself while it walks over to fetch its skull (G and WASD wait meanwhile)
  const kitInput = hero.input;
  hero.input = function input(x, z, run) {
    if (auto.on) return kitInput.call(hero, auto.x, auto.z, false);
    return kitInput.call(hero, x, z, run);
  };
  // anything that puts him somewhere puts his skull back on first
  const kitPlace = hero.place;
  hero.place = function place(x, z, yaw) {
    if (skullOut()) snapOn();
    return kitPlace.call(hero, x, z, yaw);
  };
  const kitDispose = hero.dispose;
  hero.dispose = function dispose() {
    kitDispose.call(hero);
    scene.remove(SR.group, dots.points);
    skullPool.remove();
  };
  // test hooks
  hero.skull = {
    get mode() {
      return sk.mode;
    },
    pos: sk.pos,
    /** set the loose skull down at (x, z) (takes it off the neck; the body gropes) */
    put(x, z, yaw = hero.facing) {
      if (sk.mode === 'on') {
        hero.play('headless');
      }
      putSkull(x, z, yaw);
      return true;
    },
    /** send it home (as Space does) */
    home() {
      startReturn();
      return sk.mode;
    },
  };
  hero.candle = (on) => {
    setCandle(!!on);
    return candle.on;
  };
  /** snow on his skull for a test or a still (0..1; null: back to what the air does). Returns what has settled */
  hero.snow = (k) => {
    if (k !== undefined) test.snow = k;
    return snow.k;
  };
  /**
   * Sit him down on the floor where he stands (0..1; for a still: shot 6). It lands at once, so a held world shows
   * it in the next frame; hero.sit(0) stands him up, and so does moving him, any action, water or Heads up. Returns
   * how far down he is. Play never calls it.
   */
  hero.sit = (k, o) => {
    if (k !== undefined) {
      sit.k = sit.goal = clamp01(+k || 0);
      // (an idle that is already playing may finish; none starts while he sits)
      sit.idle = !!hero.state.act;
      hero.state.idleT = 0;
      // the seated idle (capture, shot 6): o.idle 0..1 how much he moves (the skull watching the flakes and tipping down
      // to his mitten, the mitten lifting under one), a loop of SIT_LOOP seconds on his own clock; o.phase 0..1 where
      // in the loop he is now. Without o the pose is as still as it was
      sit.move = clamp01(+(o?.idle ?? 0) || 0);
      if (sit.move > 0) sit.t0 = hero.state.time - clamp01(+(o?.phase ?? 0) || 0) * SIT_LOOP;
    }
    return sit.k;
  };
  /** pretend the floor is under water this deep (metres; null: no water) to try the wade, the bubbles, the candle */
  hero.testWater = (depth = null) => {
    test.water = depth;
    return true;
  };
  return hero;
}
