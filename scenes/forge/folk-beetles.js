import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, headingTo, FolkBank, RigDef, PartPose, PoolShadows, Dots, Track, lin, inView, hash1, HARD } from './folk-kit.js';

// Ember beetles (DESIGN.md section 4): six round beetles with glowing orange backs (a dark seam down the middle where
// the wing cases meet), rolling balls of ore along the Old Mine's rails like dung beetles: walking backwards, head
// down, the hind legs up on the ball. Frozen still while the Smelter (forge 5) is cold: grey backs, no glow. When it
// is lit their backs warm one after another (a few sparks each) and they start rolling. A beam falling in the mine
// (the haft taken, quest.js) scatters them for a moment.
//
// Instanced parts: the backs in two sets (cold and warm, each beetle in the one it is in), the bodies, heads and legs,
// the ore balls, and their glints as pixel dots.

const N = 6;
const SPEED = 0.32;
const BALL = 0.3;
const SC = 1.55; // the beetles' size (the rig is modelled at about a third of a metre long)
const GLINT = [lin('#f4d68a'), lin('#ffe9b8'), lin('#c89a52')];

function rigDef(bank) {
  const shellOpts = { ...HARD, outline: 0.9, grain: 0.2, speckle: 0.4, sunK: 0.55, skyK: 0.22, lampK: 1.2 };
  const cold = bank.ref('beetles', ['beetleCold', 'ink'], 'dome', { cap: N + 2, opts: shellOpts });
  // (look round 1, FK2: the warm back a deep ember dome in three tones with a low glow, not a bright blob that blooms)
  const warm = bank.ref('beetles', ['beetleBack', 'ink'], 'dome', { cap: N + 2, glow: { emissive: [0.2, 0.065, 0.015], glow: 0.2, owner: 'folk.beetles.warm', opts: { sunK: 0.62, skyK: 0.22, outline: 0.9, grain: 0.15, ditherW: 0.18 } } });
  const dark = bank.ref('beetles', ['beetle', 'ink'], 'ell', { cap: N * 6, opts: shellOpts });
  const seam = bank.ref('beetles', ['beetle', 'ink'], 'box', { cap: N * 3, opts: shellOpts });
  const leg = bank.ref('beetles', ['beetle', 'ink'], 'cyl', { cap: N * 9, opts: shellOpts });
  const D = new RigDef();
  D.bone('body', null, [0, 0.1, 0]);
  D.bone('head', 'body', [0, 0.1, 0.17]);
  for (let i = 0; i < 3; i++) {
    D.bone('legL' + i, 'body', [0.1, 0.07, 0.08 - i * 0.09]);
    D.bone('legR' + i, 'body', [-0.1, 0.07, 0.08 - i * 0.09]);
  }
  // (look round 1: a dark body wider than the back, so a black rim frames it; a clear dark seam; a bigger head)
  D.part('body', dark, [0, 0.075, 0], [0.165, 0.065, 0.2], [0, 0, 0], null, -0.04);
  D.part('body', cold, [0, 0.085, -0.01], [0.138, 0.11, 0.172], [0, 0, 0], 'cold', 0.0);
  D.part('body', warm, [0, 0.085, -0.01], [0.138, 0.11, 0.172], [0, 0, 0], 'warm', 0.0);
  // (look round 4, R4-C2) at ppu 48 the seam and the legs were under a pixel wide and the beetle read as an orange
  // blob: the seam is wider (0.03 to 0.05) with a cross line behind the head, the legs thicker and longer (0.022 x 0.1
  // to 0.036 x 0.125) and set a little further out
  D.part('body', seam, [0, 0.186, -0.015], [0.05, 0.034, 0.31], [0.12, 0, 0], null, -0.14);
  D.part('body', seam, [0, 0.165, 0.118], [0.25, 0.034, 0.05], [0.3, 0, 0], null, -0.14);
  D.part('head', dark, [0, 0.1, 0.22], [0.09, 0.072, 0.08], [0, 0, 0], null, 0.03);
  for (const k of [1, -1]) {
    D.part('head', dark, [k * 0.035, 0.08, 0.27], [0.018, 0.014, 0.04], [0, k * 0.4, 0], null, 0.06); // mandibles
    D.part('head', leg, [k * 0.04, 0.15, 0.25], [0.008, 0.07, 0.008], [-0.6, 0, -k * 0.5], null, 0.04); // antennae
  }
  for (let i = 0; i < 3; i++) {
    for (const [s, k] of [['L', 1], ['R', -1]]) {
      D.part('leg' + s + i, leg, [k * 0.2, 0.04, 0.08 - i * 0.09], [0.036, 0.125, 0.036], [0, 0, k * 1.2], null, -0.02);
    }
  }
  return D;
}

export function buildBeetles(K, places) {
  const { world, rig, fx } = K;
  const bank = new FolkBank(K.scene);
  const D = rigDef(bank);
  const ore = bank.ref('beetles', ['ore', 'oreGlint'], 'ore', { cap: N + 2, opts: { ...HARD, outline: 0.9, grain: 0.35, speckle: 0.6, sunK: 0.55, skyK: 0.22, lampK: 1.2, flat: true }, shadow: true });
  const glints = new Dots(K.scene, N * 3, { lit: 0, name: 'folk:beetles:glints' });
  const shadows = new PoolShadows(K.ctx, N * 2, { strength: 0.7, lean: 0.03 });
  const rails = new Track(places.rails);
  const H = (x, z) => world.standHeight(x, z);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), ax = new THREE.Vector3();
  const _o = {};
  const B = [];
  for (let i = 0; i < N; i++) {
    const rng = new Rng(6200 + i * 23);
    B.push({
      i, rng, pose: new PartPose(D),
      s: ((i + 0.3) / N) * rails.len, dir: i % 2 ? 1 : -1, side: (i % 3 - 1) * 0.22,
      warm: 0, warmAt: -1, phase: rng.float(0, 1), roll: rng.float(0, TAU), rollQ: new THREE.Quaternion(),
      pause: rng.float(0, 2), turn: 0, scatter: 0, sx: 0, sz: 0,
      x: 0, z: 0, y: 0, h: 0, bx: 0, bz: 0, by: 0,
    });
  }
  const st = { awake: false, t: 0, warmT: -1 };
  const emit = (what, b, extra = {}) => world.emit('beetle', { what, i: b.i, x: b.x, z: b.z, source: 'folk', ...extra });

  function place(b) {
    // the ball on the rails at s (a little to one side of the line), the beetle behind it (against the way it rolls)
    rails.at(b.s, _o);
    const h = _o.h + (b.dir < 0 ? Math.PI : 0);
    const nx = Math.cos(_o.h), nz = -Math.sin(_o.h);
    b.bx = _o.x + nx * b.side;
    b.bz = _o.z + nz * b.side;
    const ry = rails.yAt(b.s);
    b.by = (ry ?? H(b.bx, b.bz)) + BALL;
    b.h = h + Math.PI; // the beetle faces away from the way it pushes (it walks backwards)
    b.x = b.bx - Math.sin(h) * (BALL + 0.17 * SC);
    b.z = b.bz - Math.cos(h) * (BALL + 0.17 * SC);
    b.y = ry ?? H(b.x, b.z);
    b.travel = h;
  }
  B.forEach(place);

  function wakeAll(moment = true) {
    st.awake = true;
    st.warmT = 0;
    B.forEach((b, k) => {
      b.warmAt = moment ? 0.6 + k * 0.55 : 0;
      if (!moment) b.warm = 1;
    });
  }
  function coldAll() {
    st.awake = false;
    st.warmT = -1;
    for (const b of B) {
      b.warm = 0;
      b.warmAt = -1;
      b.scatter = 0;
    }
  }

  function update(dt) {
    if (st.warmT >= 0) st.warmT += dt;
    for (const b of B) {
      // warming: the back glows up over a second, a few sparks
      if (b.warmAt >= 0 && st.warmT >= b.warmAt && b.warm < 1) {
        if (b.warm === 0 && inView(rig, b.x, b.z, 3)) {
          fx.sparks(b.x, b.y + 0.22, b.z, 6, 0.8, 0.8, 0.7);
          emit('warm', b);
        }
        b.warm = Math.min(1, b.warm + dt * 1.2);
      }
      if (!st.awake || b.warm < 1) continue;
      if (b.scatter > 0) {
        // scattered: scurry off from the ball, then back
        b.scatter -= dt;
        const k = b.scatter > 1.6 ? 1 : b.scatter < 0.8 ? -1 : 0;
        const sp = 1.1 * k;
        b.x += Math.sin(b.sh) * sp * dt;
        b.z += Math.cos(b.sh) * sp * dt;
        b.h = b.sh + (k < 0 ? Math.PI : 0);
        b.y = H(b.x, b.z);
        b.phase += dt * 4 * Math.abs(k);
        if (b.scatter <= 0) place(b);
        continue;
      }
      if (b.pause > 0) {
        b.pause -= dt;
        b.walk = 0;
        continue;
      }
      // roll: along the rails until near an end, then a pause and back the other way (round the ball)
      const ns = b.s + b.dir * SPEED * dt;
      if (ns < 0.5 || ns > rails.len - 0.5) {
        b.dir = -b.dir;
        b.pause = b.rng.float(1.5, 3.5);
        place(b);
        continue;
      }
      b.s = ns;
      place(b);
      b.walk = 1;
      b.phase += dt * 3.4;
      // the ball turns as it rolls: about the axis across its way
      b.roll += (SPEED * dt) / BALL;
      ax.set(Math.cos(b.travel), 0, -Math.sin(b.travel));
      b.rollQ.setFromAxisAngle(ax, b.roll);
      if (hash1(Math.floor(K.time * 2) + b.i * 13) > 0.985) b.pause = b.rng.float(0.8, 2);
    }
  }

  function draw() {
    bank.begin();
    glints.begin();
    shadows.begin();
    const tick = Math.floor(K.time * 3);
    for (const b of B) {
      if (!inView(rig, b.bx, b.bz, 2)) continue;
      // the ball
      m4.compose(v.set(b.bx, b.by, b.bz), b.rollQ, sc.set(BALL, BALL * 0.96, BALL));
      ore.set.push(m4, 0.02 * Math.sin(b.i * 2.1), 0);
      // glints: two points on the ball turning with it, each twinkling now and then
      for (let g = 0; g < 2; g++) {
        const tw = hash1(tick * 7 + b.i * 31 + g * 3);
        if (tw < 0.45) continue;
        v.set(Math.sin(g * 2.4 + 0.7) * 0.9, 0.35 + g * 0.3, Math.cos(g * 2.4 + 0.7) * 0.9).normalize().multiplyScalar(BALL * 1.02).applyQuaternion(b.rollQ);
        if (v.x * rig.forward.x + v.y * rig.forward.y + v.z * rig.forward.z > 0) continue; // on the far side
        glints.add(b.bx + v.x, b.by + v.y, b.bz + v.z, 1, tw > 0.85 ? 2 : 0, GLINT[g], tw > 0.85 ? 1.2 : 0.6);
      }
      shadows.add(b.bx, b.by - BALL, b.bz, BALL * 1.05, BALL, 0, 1);
      // the beetle: head down, tail up on the ball, hind legs raised to push; legs walking backwards
      const P = b.pose;
      P.reset();
      P.show('cold', b.warm < 0.5);
      P.show('warm', b.warm >= 0.5);
      const w = b.walk || 0;
      const pushing = b.scatter > 0 ? 0 : 1;
      for (let i = 0; i < 3; i++) {
        for (const [s, k] of [['L', 1], ['R', -1]]) {
          const bn = P.b('leg' + s + i);
          const ph = b.phase * TAU + i * 2.1 + (k > 0 ? 0 : Math.PI);
          P.rx[bn] = 0.45 * Math.sin(ph) * w;
          P.rz[bn] = k * 0.15 * Math.max(0, Math.cos(ph)) * w;
          // the hind pair reaches up and back onto the ball
          if (i === 2 && pushing) {
            P.rx[bn] += -1.0;
            P.rz[bn] += k * -0.5;
          }
        }
      }
      P.rx[P.b('head')] = 0.25 + 0.06 * Math.sin(K.time * 2 + b.i);
      const pitch = pushing ? 0.42 : 0;
      P.setRoot(b.x, b.y + (pushing ? 0.06 * SC : 0), b.z, b.h, pitch, 0, SC);
      P.emit(b.warm > 0 && b.warm < 1 ? 0.1 * Math.sin(K.time * 20) : 0, 0);
      shadows.add(b.x, b.y, b.z, 0.17 * SC, 0.2 * SC, b.h, 0.8);
    }
    bank.end();
    glints.end();
    shadows.end();
  }

  const api = {
    list: B,
    st,
    wake: () => wakeAll(true),
    warmNow: () => wakeAll(false),
    coldAll,
    /** the beam falls (the haft taken): they leave their balls and scurry off a few metres, then come back */
    scatter() {
      for (const b of B) {
        if (b.warm < 1) continue;
        b.scatter = 3.2;
        b.sh = b.rng.float(0, TAU);
        emit('scatter', b);
      }
    },
  };
  return { api, update, draw };
}
