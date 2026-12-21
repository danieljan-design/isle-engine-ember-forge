import * as THREE from 'three';
import { SkinRig, Pose, ellipsoid, capsule } from '../crypt/hero-kit.js';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { TAU, sstep } from './folk-kit.js';

// The forge cat's skinned feline: a copy of the Monastery's (scenes/monastery/life-felines.js, itself the island
// cat's model and poses), opened up a little more for Ember Forge: one white sock (o.sock: 'FL' | 'FR' | 'BL' | 'BR',
// the others stay the coat's colour), a flame-shaped belly patch on a material of its own (M.flame, o.flame: true),
// and the roll-over posture (w.roll: on her back, paws up, the belly patch showing). Bind units are the island cat's
// (about 0.55 m long); the creature scales it at the root.

const CHAR = { grain: 0.1, mottle: 0, ditherW: 0.12, sunK: 0.5, skyK: 0.24, wrap: 0.25, lift: 0.04, snow: 0, wet: 0.5, outline: 0.9 };

export function felineMaterials(o) {
  return {
    flame: o.flame ? makeVaryingMaterial({ ramp: o.flame, ramp2: o.flame, ...CHAR, lift: 0.08 }) : null,
    fur: makeVaryingMaterial({ ramp: o.fur, ramp2: o.fur2, ...CHAR, ...(o.furOpts || {}) }),
    pink: makeVaryingMaterial({ ramp: o.pink || o.fur2, ramp2: o.fur, ...CHAR }),
    eye: makeMaterial({ ramp: o.eye, grain: 0, sunK: 0.3, skyK: 0.1, outline: 0, snow: 0, wet: 0, emissive: o.eyeGlow || [0.55, 0.8, 0.25], emissiveNight: 0.75, emissiveDay: 0, glow: 0.7 }),
  };
}

/**
 * o: { name, fat (body width x), long (body length x), tailN, tailSeg, tailR0, tailR1, head (size x), ear (size x),
 *      legR (leg thickness x), pattern(x, y, z) -> tone shift, belly(x, y, z) -> 0..1 share of the second ramp }
 */
export function buildFelineModel(M, o = {}) {
  const fat = o.fat ?? 1, long = o.long ?? 1, hd = o.head ?? 1, er = o.ear ?? 1, lr = o.legR ?? 1;
  const TAIL_N = o.tailN ?? 5, TAIL_SEG = o.tailSeg ?? 0.082;
  const TAIL_BASE = [0, 0.2, -0.2 * long];
  const R = new SkinRig(o.name || 'feline');
  R.bone('rear', null, 0, 0.16, -0.13 * long);
  R.bone('front', 'rear', 0, 0.172, -0.02 * long);
  R.bone('head', 'front', 0, 0.235, 0.15 * long);
  R.bone('earL', 'head', 0.046 * hd, 0.326, 0.15 * long + 0.04 * hd);
  R.bone('earR', 'head', -0.046 * hd, 0.326, 0.15 * long + 0.04 * hd);
  let prev = 'rear';
  for (let i = 0; i < TAIL_N; i++) {
    R.bone('tail' + i, prev, 0, TAIL_BASE[1], TAIL_BASE[2] - i * TAIL_SEG, 'XYZ');
    prev = 'tail' + i;
  }
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('legF' + s, 'front', side * 0.042 * fat, 0.16, 0.1 * long);
    R.bone('pawF' + s, 'legF' + s, side * 0.042 * fat, 0.048, 0.106 * long);
    R.bone('legB' + s, 'rear', side * 0.055 * fat, 0.165, -0.12 * long);
    R.bone('shinB' + s, 'legB' + s, side * 0.055 * fat, 0.1, -0.158 * long);
  }
  const pat = o.pattern || (() => 0);
  const belly = o.belly || ((x, y, z) => sstep(0.118, 0.102, y));

  // body: one long ellipsoid, rear half on 'rear', front half on 'front' (the spine bends smoothly)
  const body = ellipsoid(0.088 * fat, 0.086 * (0.92 + 0.08 * fat), 0.215 * long, 0, 0.168, -0.015 * long, 18, 24, 'z');
  {
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const zz = (z + 0.015 * long) / (0.215 * long);
      const chest = Math.exp(-((zz - 0.45) ** 2) / 0.08);
      const waist = Math.exp(-((zz + 0.05) ** 2) / 0.05);
      // a fat cat has no waist: a round low belly instead
      const wk = fat > 1.15 ? -0.6 : 1;
      const sy = y < 0.168 ? 1 + 0.16 * chest - 0.1 * waist * wk : 1 - 0.05 * waist * wk;
      const sx = 1 - 0.1 * waist * wk + 0.04 * chest;
      p.setXYZ(i, x * sx, 0.168 + (y - 0.168) * sy, z);
    }
    body.computeVertexNormals();
  }
  R.add(body, M.fur, 'rear', {
    bone2: 'front',
    weight: (x, y, z) => sstep(0.06 * long, -0.1 * long, z),
    light: (x, y, z) => pat(x, y, z, 'body') + (o.backTop ?? -0.12) * sstep(0.235, 0.25, y),
    blend: belly,
  });
  if (M.flame) {
    // the flame on her belly: the body's underside triangles inside a flame shape (three tongues, the middle one
    // tallest, pointing to her chest), pushed out a hair so they sit over the fur
    const src = body.index ? body.toNonIndexed() : body.clone();
    const p = src.attributes.position;
    const keep = [];
    const zc = -0.015 * long, L = 0.215 * long;
    const inFlame = (x, y, z) => {
      if (y > 0.115) return false;
      const u = (z - zc) / L; // -1 tail .. 1 chest
      const ax = Math.abs(x) / (0.088 * fat);
      // a flame: wide at the base (towards the tail), three tongues licking up towards the chest
      const base = u > -0.55 && u < 0.05 && ax < 0.62 * (1 - Math.max(0, u + 0.2) * 1.4);
      const tongue = (cx, top, w) => u >= -0.1 && u < top && Math.abs(x / (0.088 * fat) - cx) < w * (1 - (u + 0.1) / (top + 0.1));
      return base || tongue(0, 0.5, 0.32) || tongue(0.32, 0.25, 0.2) || tongue(-0.32, 0.3, 0.2);
    };
    for (let i = 0; i < p.count; i += 3) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) ok = inFlame(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
      if (ok) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k) - 0.0015, p.getZ(i + k));
    }
    if (keep.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
      g.computeVertexNormals();
      R.add(g, M.flame, 'rear', { bone2: 'front', weight: (x, y, z) => sstep(0.06 * long, -0.1 * long, z), light: (x, y, z) => 0.06 * sstep(-0.05, 0.08, (z - zc) / L) });
    }
  }

  // head, cheeks, muzzle, chin, nose, eyes, ears
  const H = (v) => v * hd;
  const hzz = 0.15 * long + 0.055 * hd;
  R.add(ellipsoid(H(0.086), H(0.076), H(0.079), 0, 0.27, hzz, 14, 10), M.fur, 'head', {
    light: (x, y, z) => pat(x, y, z, 'head') + (y > 0.33 ? -0.05 : 0),
    blend: (x, y, z) => (z > hzz + H(0.045) && y < 0.255 ? 1 : 0),
  });
  for (const side of [1, -1]) {
    R.add(ellipsoid(H(0.044), H(0.035), H(0.042), side * H(0.054), 0.246, hzz + H(0.017), 8, 6), M.fur, 'head', { light: 0.04, blend: (x, y) => (y < 0.243 ? 1 : 0) });
  }
  R.add(ellipsoid(H(0.039), H(0.027), H(0.03), 0, 0.243, hzz + H(0.065), 8, 6), M.fur, 'head', { blend: 1 });
  R.add(ellipsoid(H(0.026), H(0.018), H(0.022), 0, 0.226, hzz + H(0.049), 6, 4), M.fur, 'head', { blend: 1, light: -0.05 });
  R.add(ellipsoid(H(0.016), H(0.011), H(0.012), 0, 0.262, hzz + H(0.091), 6, 4), M.pink, 'head', { light: 0.05 });
  R.add(ellipsoid(H(0.017), H(0.012), H(0.012), 0, 0.226, hzz + H(0.074), 6, 4), M.pink, 'head', { tag: 'mouth', light: -0.25 });
  for (const side of [1, -1]) {
    const ek = o.eyeK ?? 1;
    R.add(ellipsoid(H(0.0155) * ek, H(0.019) * ek, H(0.009), side * H(0.036 + 0.004 * (ek - 1)), 0.284, hzz + H(0.064), 6, 5), M.eye, 'head', { tag: 'eyes' });
    const ear = new THREE.ConeGeometry(0.037 * er * hd, 0.08 * er * (o.earTall ?? 1), 4).translate(0, 0.04 * er * (o.earTall ?? 1), 0).rotateY(Math.PI / 4);
    ear.scale(1, 1, 0.55).rotateX(-0.12).rotateZ(-side * 0.32 * (o.earSpread ?? 1)).translate(side * 0.046 * hd, 0.322, 0.15 * long + 0.04 * hd);
    R.add(ear, M.fur, side > 0 ? 'earL' : 'earR', { light: (x, y) => (y > 0.36 ? (o.earTip ?? -0.15) : 0) });
    const inner = new THREE.ConeGeometry(0.022 * er * hd, 0.052 * er * (o.earTall ?? 1), 3).translate(0, 0.026 * er * (o.earTall ?? 1), 0).rotateY(Math.PI);
    inner.scale(1, 1, 0.4).rotateX(-0.12).rotateZ(-side * 0.32 * (o.earSpread ?? 1)).translate(side * 0.046 * hd, 0.326, 0.15 * long + 0.05 * hd);
    R.add(inner, M.pink, side > 0 ? 'earL' : 'earR', { light: 0.05 });
  }

  // legs and paws (socks blend to the second ramp)
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    const x = side * 0.042 * fat;
    const sockF = o.sock ? o.sock === 'F' + s : o.socks !== false;
    const sockB = o.sock ? o.sock === 'B' + s : o.socks !== false;
    R.add(capsule([x, 0.19, 0.1 * long], [x, 0.05, 0.106 * long], 0.028 * lr, 7), M.fur, 'legF' + s, { light: (px, y, z) => pat(px, y, z, 'leg') * (y > 0.08 ? 1 : 0), blend: (px, y) => (sockF ? sstep((o.sockH ?? 0.075), (o.sockH ?? 0.075) - 0.015, y) : 0) });
    R.add(ellipsoid(0.03 * lr, 0.021, 0.04 * lr, x, 0.02, 0.12 * long, 8, 5), M.fur, 'pawF' + s, { blend: sockF ? 1 : 0, light: sockF ? 0.04 : 0 });
    const xb = side * 0.058 * fat;
    R.add(ellipsoid(0.044 * lr * fat, 0.066, 0.064 * lr, xb, 0.145, -0.125 * long, 9, 7), M.fur, 'legB' + s, { light: (px, y, z) => pat(px, y, z, 'leg') });
    R.add(capsule([side * 0.055 * fat, 0.105, -0.162 * long], [side * 0.053 * fat, 0.04, -0.148 * long], 0.026 * lr, 7), M.fur, 'shinB' + s, { blend: (px, y) => (sockB ? sstep((o.sockH ?? 0.075) - 0.025, (o.sockH ?? 0.075) - 0.037, y) : 0) });
    R.add(ellipsoid(0.028 * lr, 0.02, 0.037 * lr, side * 0.053 * fat, 0.019, -0.132 * long, 8, 5), M.fur, 'shinB' + s, { blend: sockB ? 1 : 0 });
  }

  // tail: rigid segments with ball joints
  const r0 = o.tailR0 ?? 0.034, r1 = o.tailR1 ?? 0.023;
  for (let i = 0; i < TAIL_N; i++) {
    const a = [0, TAIL_BASE[1], TAIL_BASE[2] - i * TAIL_SEG];
    const b = [0, TAIL_BASE[1], TAIL_BASE[2] - (i + 1) * TAIL_SEG];
    const ra = r0 + (r1 - r0) * (i / TAIL_N), rb = r0 + (r1 - r0) * ((i + 1) / TAIL_N);
    R.add(capsule(a, b, (ra + rb) / 2, 7, 2), M.fur, 'tail' + i, {
      light: (x, y, z) => pat(x, y, z, 'tail') - (i === TAIL_N - 1 ? (o.tailTip ?? 0.12) : 0),
    });
  }
  R.TAIL_N = TAIL_N;
  R.build({ center: [0, 0.22, -0.05 * long], radius: 0.7 * Math.max(long, 1) + TAIL_N * TAIL_SEG * 0.5 });
  return R;
}

/**
 * The sleeping curl (the island cat's): the rear half turned one way, the front half bent round towards it, the head
 * tucked, the tail wrapped round over the nose. A creature can bring its own (st.curl, same fields): the leopard's is
 * tighter and rounder (look round 3).
 */
export const CURL = {
  rearT: [0, -0.095, 0.035], rearY: -0.55, rearS: [1.18, 1.03, 1.18],
  frontY: 1.55, frontT: [0.02, -0.004, -0.03], frontS: null,
  headR: [0.72, 1.0, 0.33], headT: [0, -0.062, -0.01],
  tail0: [-0.45, -0.6], tail1: 0.3, tailY: -0.72, ear: [-0.35, 0.3],
};

/** the island cat's postures and gait, for a feline rig: P (Pose), B (bone index), st (state), mover info */
export function felinePose(R, P, st) {
  const B = R.index, w = st.w, t = st.time, N = R.TAIL_N;
  const tailWave = (amp, speed, k = 1) => {
    for (let i = 0; i < N; i++) P.r(B['tail' + i], 0, Math.sin(t * speed - i * 0.7) * amp * (0.4 + i * 0.2) * k, 0);
  };
  const tk = st.tailK ?? 1; // 0.6 for the leopard: a heavy tail held low
  if (w.stand > 1e-3) {
    const k = w.stand;
    P.r(B.head, 0.06, 0, 0, k);
    if (st.tailLow) {
      // a long heavy tail held low and curving up at the end
      P.r(B.tail0, -0.42, 0.05, 0, k);
      for (let i = 1; i < N; i++) P.r(B['tail' + i], i > N - 3 ? 0.34 : -0.03, 0, 0, k);
      tailWave(0.05, 1.2, k);
    } else {
      P.r(B.tail0, 1.38, 0.12, 0, k);
      P.r(B.tail1, 0.1, 0, 0, k);
      P.r(B.tail2, 0.1, 0, 0, k);
      if (N > 3) P.r(B.tail3, 0.38, 0, 0, k);
      if (N > 4) P.r(B.tail4, 0.55, 0, 0, k);
      tailWave(0.08 * tk, 1.8, k);
    }
  }
  if (w.sit > 1e-3) {
    const k = w.sit;
    P.t(B.rear, 0, -0.03, 0.01, k);
    P.r(B.rear, -0.8, 0, 0, k);
    P.t(B.front, 0, 0, -0.035, k);
    P.r(B.front, -0.12, 0, 0, k);
    P.r(B.head, 0.94, 0, 0, k);
    for (const s of ['L', 'R']) {
      P.r(B['legF' + s], 0.92, 0, 0, k);
      P.s(B['legF' + s], 1, 1.42, 1, k);
      P.s(B['pawF' + s], 1, 0.7, 1, k);
    }
    P.r(B.legBL, -0.75, 0, 0.16, k);
    P.r(B.legBR, -0.75, 0, -0.16, k);
    P.s(B.legBL, 1.12, 1.05, 1.1, k);
    P.s(B.legBR, 1.12, 1.05, 1.1, k);
    P.r(B.tail0, 0.6, 1.15, 0, k);
    for (let i = 1; i < N; i++) P.r(B['tail' + i], i === 1 ? 0.22 : 0, 0.62 * (5 / N), 0, k);
    const br = Math.sin((t * TAU) / 3.0);
    P.s(B.front, 1 + 0.015 * br, 1 + 0.02 * br, 1, k);
  }
  if (w.loaf > 1e-3) {
    const k = w.loaf;
    P.t(B.rear, 0, -0.08, 0.04, k);
    P.t(B.front, 0, -0.002, -0.06, k);
    P.r(B.front, 0.02, 0, 0, k);
    P.r(B.head, -0.04, 0, 0, k);
    P.t(B.head, 0, -0.004, 0, k);
    for (const s of ['L', 'R']) {
      P.s(B['legF' + s], 0.9, 0.3, 0.9, k);
      P.s(B['legB' + s], 1.0, 0.6, 0.95, k);
      P.s(B['shinB' + s], 0.9, 0.3, 0.9, k);
      P.t(B['legB' + s], 0, 0.0, 0.015, k);
    }
    P.r(B.tail0, -0.45, 0.55, 0, k);
    for (let i = 1; i < N; i++) P.r(B['tail' + i], i === 1 ? 0.3 : 0, 0.55 * (5 / N), 0, k);
    const br = Math.sin((t * TAU) / 3.4);
    P.s(B.rear, 1 + 0.02 * br, 1 + 0.03 * br, 1, k);
  }
  if (w.sleep > 1e-3) {
    const k = w.sleep;
    // curled into a ball, the tail wrapped round over the nose (st.curl: a creature's own curl, see CURL)
    const C = st.curl || CURL;
    P.t(B.rear, 0, C.rearT[1], C.rearT[2], k);
    P.r(B.rear, 0, C.rearY, 0.13, k);
    P.s(B.rear, C.rearS[0], C.rearS[1], C.rearS[2], k);
    P.r(B.front, 0.04, C.frontY, 0.05, k);
    P.t(B.front, C.frontT[0], C.frontT[1], C.frontT[2], k);
    if (C.frontS) P.s(B.front, C.frontS[0], C.frontS[1], C.frontS[2], k);
    P.r(B.head, C.headR[0], C.headR[1], C.headR[2], k);
    P.t(B.head, C.headT[0], C.headT[1], C.headT[2], k);
    for (const s of ['L', 'R']) {
      P.s(B['legF' + s], 0.8, 0.22, 0.8, k);
      P.s(B['legB' + s], 0.9, 0.5, 0.9, k);
      P.s(B['shinB' + s], 0.8, 0.25, 0.8, k);
    }
    P.r(B.tail0, C.tail0[0], C.tail0[1], 0, k);
    for (let i = 1; i < N; i++) P.r(B['tail' + i], i === 1 ? C.tail1 : i === 2 ? 0.04 : 0, C.tailY * (5 / N), 0, k);
    P.r(B.earL, C.ear[0], 0, C.ear[1], k);
    P.r(B.earR, C.ear[0], 0, -C.ear[1], k);
    const br = Math.sin((t * TAU) / 3.8);
    P.s(B.rear, 1 + 0.03 * br, 1 + 0.04 * br, 1, k);
    P.s(B.front, 1 + 0.02 * br, 1 + 0.03 * br, 1, k);
  }
  // rolled over on her back (Ember Forge's three pets): the whole body turned belly up, paws curled in the air, the head
  // tipped back, the tail swishing on the ground
  if (w.roll > 1e-3) {
    const k = w.roll;
    P.t(B.rear, 0, -0.055, 0, k);
    P.r(B.rear, 0, 0, Math.PI * 0.9, k);
    P.r(B.front, 0, -0.12, 0.08, k);
    P.r(B.head, -0.35, 0.3, -0.25, k);
    for (const s of ['L', 'R']) {
      P.r(B['legF' + s], 0.95, 0, 0, k);
      P.r(B['pawF' + s], -1.3, 0, 0, k);
      P.r(B['legB' + s], -0.6, 0, 0, k);
      P.r(B['shinB' + s], 0.9, 0, 0, k);
    }
    const sw = Math.sin(t * 2.4);
    P.r(B.legFL, 0.25 * Math.max(0, Math.sin(t * 3.1)), 0, 0, k);
    P.r(B.tail0, 0.2, 0.5 * sw, 0, k);
    for (let i = 1; i < N; i++) P.r(B['tail' + i], 0, 0.25 * sw, 0, k);
  }
  // the trot (diagonal pairs)
  const m = st.moveK * w.stand;
  if (m > 1e-3) {
    const ph = st.phase * TAU;
    for (const [s, off] of [['L', 0], ['R', Math.PI]]) {
      const f = ph + off, b = ph + off + Math.PI;
      P.r(B['legF' + s], -0.5 * Math.cos(f) * m, 0, 0);
      P.r(B['pawF' + s], 1.0 * Math.max(0, Math.sin(f)) * m, 0, 0);
      P.r(B['legB' + s], -0.42 * Math.cos(b) * m, 0, 0);
      P.r(B['shinB' + s], -0.75 * Math.max(0, Math.sin(b)) * m, 0, 0);
    }
    P.t(B.rear, 0, 0.007 * Math.cos(ph * 2) * m, 0);
    P.r(B.rear, 0, 0, 0.035 * Math.sin(ph) * m);
    P.r(B.front, 0, 0, -0.03 * Math.sin(ph) * m);
    P.r(B.head, 0.04 * m - 0.025 * Math.cos(ph * 2) * m + (st.prowl ? 0.12 * m : 0), 0, 0);
    if (st.prowl) {
      // the leopard pads low, shoulders rolling
      P.t(B.front, 0, -0.012 * m, 0);
      P.r(B.front, 0, 0.05 * Math.sin(ph) * m, 0);
    }
    tailWave(0.1 * tk, 3.2, m);
  }
  // little things: the look, an ear twitch, a tail-tip flick
  const awake = (1 - w.sleep) * (1 - (w.roll || 0));
  P.r(B.head, st.look.pitch * awake, st.look.yaw * awake, 0);
  P.r(B.front, 0, st.look.yaw * 0.15 * awake, 0);
  const ear = st.ear || 0;
  P.r(st.earSide > 0 ? B.earL : B.earR, -0.35 * ear, 0.25 * ear * (st.earSide || 1), 0);
  P.r(B['tail' + (N - 1)], 0.35 * (st.flick || 0) * awake, 0, 0);
  // a head rub or a purr (the cat)
  const a = st.act;
  if (a) {
    const e = sstep(0, 0.3, a.t) * (1 - sstep(a.dur - 0.4, a.dur, a.t));
    if (a.name === 'headbutt') {
      const rub = Math.sin(a.t * 6);
      P.r(B.head, 0.2 * e, (0.35 + 0.1 * rub) * e, 0.35 * e);
      P.r(B.front, 0, 0.25 * e, 0.12 * e);
      P.r(B.tail0, 0.35 * e, 0, 0);
    } else if (a.name === 'groom') {
      const lick = Math.sin(a.t * 13) * sstep(0.5, 0.7, a.t);
      P.r(B.legFL, -1.55 * e, 0, -0.12 * e);
      P.r(B.pawFL, -1.1 * e, 0, 0);
      P.r(B.head, (0.42 + 0.07 * lick) * e, 0.3 * e, 0.15 * e);
    } else if (a.name === 'yawn') {
      P.r(B.head, -0.5 * e, 0, 0);
      P.r(B.earL, -0.45 * e, 0, 0.2 * e);
      P.r(B.earR, -0.45 * e, 0, -0.2 * e);
    } else if (a.name === 'meow') {
      P.r(B.head, -0.3 * e, 0, 0);
    } else if (a.name === 'stretch') {
      P.r(B.front, 0.32 * e, 0, 0);
      P.t(B.front, 0, -0.045 * e, 0.02 * e);
      P.r(B.rear, 0.12 * e, 0, 0);
      P.r(B.legFL, -0.95 * e, 0, 0);
      P.r(B.legFR, -0.85 * e, 0, 0);
      P.r(B.head, -0.25 * e, 0, 0);
    }
  }
}

export { Pose };
