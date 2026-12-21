import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, angDiff, turnTo, headingTo, FolkBank, RigDef, PartPose, PoolShadows, inView, hash1, HARD } from './folk-kit.js';

// Kettle crabs (DESIGN.md section 4): five small crabs that wear old copper kettles for shells (a spout, a handle over
// the lid, verdigris in patches), stalk eyes peeking over the kettle's front, two red-brown claws and six legs. At the
// Quench Pools: they shuffle sideways along the pools' rims, bathe in the hot water up to their lids, and whistle
// steam from their spouts, one note each, joining into a little chord. Hidden under the water (only bubbles) until
// forge 3 is lit: then they pop up one by one, shake off and whistle the chord. In the fire blizzard they duck under.
//
// Instanced parts (one rig, five copies): about 20 parts a crab in six instanced meshes.

const NOTES = [0, 4, 7, 11, 14]; // semitones: a major ninth chord, for the sound module
const SIDE_SPEED = 0.45;

function rigDef(bank) {
  const cu = bank.ref('crabs', ['copper', 'verdigris'], 'kettle', { cap: 8, opts: { ...HARD, outline: 0.9, grain: 0.18, speckle: 0.55, sunK: 0.65, skyK: 0.2, lampK: 1.2 }, shadow: true });
  const ball = bank.ref('crabs', ['copper', 'verdigris'], 'ell', { cap: 8, opts: { ...HARD, outline: 0.9, grain: 0.18, speckle: 0.55, sunK: 0.65, skyK: 0.2, lampK: 1.2 } });
  const flesh = bank.ref('crabs', ['crab', 'ink'], 'ell', { cap: 120, opts: { ...HARD, outline: 0.85, grain: 0.2, speckle: 0.5, sunK: 0.6, skyK: 0.22, lampK: 1.2 } });
  const claw = bank.ref('crabs', ['crab', 'ink'], 'claw', { cap: 16, opts: { ...HARD, outline: 0.85, grain: 0.2, speckle: 0.5, sunK: 0.6, skyK: 0.22, lampK: 1.2 } });
  const leg = bank.ref('crabs', ['crab', 'ink'], 'cyl', { cap: 40, opts: { ...HARD, outline: 0.85, grain: 0.2, speckle: 0.4, sunK: 0.6, skyK: 0.22, lampK: 1.2 } });
  const D = new RigDef();
  D.bone('body', null, [0, 0.15, 0]);
  D.bone('shell', 'body', [0, 0.17, 0]);
  D.bone('eyes', 'body', [0, 0.18, 0.12]);
  D.bone('clawL', 'body', [0.15, 0.13, 0.12]);
  D.bone('clawR', 'body', [-0.15, 0.13, 0.12]);
  D.bone('pinL', 'clawL', [0.24, 0.13, 0.3]);
  D.bone('pinR', 'clawR', [-0.24, 0.13, 0.3]);
  for (let i = 0; i < 3; i++) {
    D.bone('legL' + i, 'body', [0.15, 0.12, 0.06 - i * 0.08]);
    D.bone('legR' + i, 'body', [-0.15, 0.12, 0.06 - i * 0.08]);
  }
  // the body under the kettle (a flat red-brown oval) and the kettle on it
  D.part('body', flesh, [0, 0.12, 0], [0.17, 0.06, 0.15], [0, 0, 0], null, -0.04);
  D.part('shell', cu, [0, 0.25, 0], [0.21, 0.21, 0.21], [0, 0, 0], null, 0.02);
  D.part('shell', { set: cu.set, blend: 1 }, [0.06, 0.2, -0.13], [0.11, 0.07, 0.08], [0, 0.6, 0], null, 0.0); // a verdigris patch
  D.part('shell', ball, [0, 0.41, 0], [0.035, 0.03, 0.035], [0, 0, 0], null, 0.1); // the lid's knob
  // eyes on stalks over the kettle's front rim
  for (const k of [1, -1]) {
    D.part('eyes', flesh, [k * 0.05, 0.27, 0.19], [0.018, 0.07, 0.018], [0.25, 0, -k * 0.2], null, 0.02);
    D.part('eyes', { set: flesh.set, blend: 1 }, [k * 0.07, 0.345, 0.2], [0.045, 0.048, 0.045], [0, 0, 0], 'eye', 0.06);
  }
  // claws: an arm, the pincer (its thumb on its own bone)
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    D.part('claw' + s, flesh, [k * 0.2, 0.12, 0.2], [0.035, 0.035, 0.08], [0, -k * 0.6, 0], null, -0.02);
    D.part('claw' + s, claw, [k * 0.24, 0.13, 0.3], [0.07, 0.06, 0.08], [0, -k * 0.3, 0], null, 0.04);
    D.part('pin' + s, claw, [k * 0.22, 0.155, 0.34], [0.035, 0.025, 0.05], [0.2, -k * 0.3, 0], null, 0.0);
  }
  // legs: three a side, each a thin bent stick (the bone swings it)
  for (let i = 0; i < 3; i++) {
    for (const [s, k] of [['L', 1], ['R', -1]]) {
      D.part('leg' + s + i, leg, [k * 0.25, 0.08, 0.06 - i * 0.08], [0.018, 0.2, 0.018], [0, 0, k * 1.15], null, -0.02);
    }
  }
  return D;
}

export function buildCrabs(K, places) {
  const { world, rig, cond, fx, smith } = K;
  const bank = new FolkBank(K.scene);
  const D = rigDef(bank);
  const pools = places.pools.length ? places.pools : [{ x: 0, z: 0, r: 1.5, y: 0 }];
  const shadows = new PoolShadows(K.ctx, 6, { strength: 0.7, lean: 0.03 });
  const C = [];
  for (let i = 0; i < 5; i++) {
    const p = pools[i % pools.length];
    const rng = new Rng(5100 + i * 17);
    const a = rng.float(0, TAU);
    C.push({
      i, rng, pool: p, pose: new PartPose(D),
      a, // where on its pool's rim (angle)
      x: p.x + Math.cos(a) * (p.r + 0.35), z: p.z + Math.sin(a) * (p.r + 0.35), y: p.y, h: 0,
      state: 'under', t: 0, inWater: 1, // 1 bathing (sunk to the lid), 0 on the rim
      move: 0, dir: 1, phase: 0, next: rng.float(1, 4), goalA: a,
      whistle: 0, whistleT: rng.float(8, 20), claw: 0, scuttle: 0, popT: -1, bob: rng.float(0, TAU),
    });
  }
  const st = { awake: false, chordT: 22, chord: -1, forcedUnder: null };
  const emit = (what, c, extra = {}) => world.emit('crab', { what, i: c.i, x: c.x, z: c.z, source: 'folk', ...extra });
  const H = (x, z) => world.standHeight(x, z);
  const rimPoint = (c, a) => ({ x: c.pool.x + Math.cos(a) * (c.pool.r + 0.32), z: c.pool.z + Math.sin(a) * (c.pool.r + 0.32) });
  const inPoint = (c, a) => ({ x: c.pool.x + Math.cos(a) * c.pool.r * 0.55, z: c.pool.z + Math.sin(a) * c.pool.r * 0.55 });
  const levelAt = (p) => {
    const v = K.modules.lava?.waterLevelAt?.(p.x, p.z) ?? K.modules.water?.levelAt?.(p.x, p.z);
    return typeof v === 'number' ? v : p.y;
  };

  function whistle(c, note = c.i) {
    c.whistle = 1.4;
    emit('whistle', c, { note: NOTES[note % NOTES.length] });
  }
  function wakeAll() {
    st.awake = true;
    C.forEach((c, k) => {
      if (inView(rig, c.pool.x, c.pool.z, 6)) {
        c.state = 'pop';
        c.popT = -0.6 - k * 0.7;
      } else {
        c.state = 'rim';
        c.inWater = 0;
      }
    });
    st.chordT = 5.5;
  }
  function hideAll() {
    st.awake = false;
    for (const c of C) {
      c.state = 'under';
      c.inWater = 1;
      c.whistle = 0;
    }
  }

  function update(dt) {
    const under = st.forcedUnder ?? (cond.blizzard > 0.5);
    st.chordT -= dt;
    // the chord: now and then one starts, the others join a beat apart
    if (st.awake && !under && st.chordT < 0) {
      st.chord = 0;
      st.chordT = 25 + hash1(Math.floor(K.time)) * 20;
    }
    if (st.chord >= 0) {
      st.chordAcc = (st.chordAcc || 0) + dt;
      if (st.chordAcc > 0.45) {
        st.chordAcc = 0;
        const c = C[st.chord];
        if (c && c.state !== 'under' && c.state !== 'pop') whistle(c, st.chord);
        st.chord++;
        if (st.chord >= C.length) st.chord = -1;
      }
    }
    for (const c of C) step(c, dt, under);
  }

  function step(c, dt, under) {
    c.t += dt;
    c.whistle = Math.max(0, c.whistle - dt);
    c.bob += dt;
    if (!st.awake) {
      c.state = 'under';
      // bubbles from under the water now and then
      if (hash1(Math.floor(K.time * 1.3) + c.i * 101) > 0.93 && inView(rig, c.pool.x, c.pool.z, 3) && Math.floor(K.time * 1.3) !== c.lastB) {
        c.lastB = Math.floor(K.time * 1.3);
        const p = inPoint(c, c.a);
        fx.steam(p.x, levelAt(c.pool) + 0.02, p.z, 0, 0.3, 0, 2, 0.6);
      }
      return;
    }
    if (under && c.state !== 'under') {
      c.state = 'dive';
    }
    if (c.state === 'dive') {
      const p = inPoint(c, c.a);
      c.x += (p.x - c.x) * Math.min(1, dt * 2);
      c.z += (p.z - c.z) * Math.min(1, dt * 2);
      c.inWater = Math.min(1.6, c.inWater + dt * 1.2);
      if (c.inWater >= 1.6) c.state = 'under';
      return;
    }
    if (c.state === 'under') {
      if (!under) {
        c.state = 'bathe';
        c.inWater = 1.6;
      }
      return;
    }
    if (c.state === 'pop') {
      c.popT += dt;
      const p = inPoint(c, c.a);
      c.x = p.x;
      c.z = p.z;
      c.inWater = c.popT < 0 ? 1.6 : 1.6 - 0.6 * sstep(0, 0.6, c.popT);
      if (c.popT > 0 && c.popT - dt <= 0 && inView(rig, c.x, c.z, 3)) {
        fx.steam(c.x, levelAt(c.pool) + 0.1, c.z, 0, 0.7, 0, 4, 0.9);
        emit('pop', c);
      }
      if (c.popT > 0.9 && !c.popped) {
        c.popped = true;
        whistle(c);
      }
      if (c.popT > 2.2) {
        c.popped = false;
        c.state = 'bathe';
        c.next = c.rng.float(2, 6);
      }
      return;
    }
    // the smith close: scuttle sideways away along the rim for a moment
    const near = smith.has ? smith.dist(c.x, c.z) : Infinity;
    if (near < 2.2 && c.state === 'rim' && c.scuttle <= 0) {
      c.scuttle = 1.6;
      const sa = Math.atan2(smith.pos.z - c.pool.z, smith.pos.x - c.pool.x);
      c.goalA = c.a + (angDiff(sa, c.a) > 0 ? 0.9 : -0.9);
      c.claw = 1;
    }
    c.scuttle = Math.max(0, c.scuttle - dt);
    c.claw = Math.max(0, c.claw - dt * 0.8);
    c.next -= dt;
    if (c.state === 'rim') {
      c.inWater = Math.max(0, c.inWater - dt * 1.5);
      // sideways along the rim towards goalA
      const da = angDiff(c.a, c.goalA);
      const sp = (SIDE_SPEED * (c.scuttle > 0 ? 2.2 : 1)) / (c.pool.r + 0.32);
      if (Math.abs(da) > 0.02) {
        c.a += Math.sign(da) * Math.min(Math.abs(da), sp * dt);
        c.move = Math.min(1, c.move + dt * 4);
        c.dir = Math.sign(da);
        c.phase += dt * (c.scuttle > 0 ? 6 : 3.2);
      } else c.move = Math.max(0, c.move - dt * 4);
      const p = rimPoint(c, c.a);
      c.x = p.x;
      c.z = p.z;
      // facing out from the pool (it walks sideways round it)
      c.h = turnTo(c.h, Math.atan2(Math.cos(c.a), Math.sin(c.a)), dt * 4);
      if (c.next <= 0) {
        const r = c.rng.next();
        if (r < 0.5) c.goalA = c.a + c.rng.float(-1.2, 1.2);
        else if (r < 0.75 || cond.night) {
          c.state = 'toBath';
          c.t = 0;
        } else c.claw = 1;
        c.next = c.rng.float(3, 7);
      }
    } else if (c.state === 'toBath') {
      // a sidle down into the water
      const p = inPoint(c, c.a);
      c.x += (p.x - c.x) * Math.min(1, dt * 1.6);
      c.z += (p.z - c.z) * Math.min(1, dt * 1.6);
      c.inWater = Math.min(1, c.inWater + dt * 0.9);
      c.move = 0.6;
      c.phase += dt * 3;
      if (c.inWater >= 1) {
        c.state = 'bathe';
        c.next = c.rng.float(6, 16) * (cond.night ? 3 : 1);
      }
    } else if (c.state === 'bathe') {
      c.inWater = Math.max(1, c.inWater - dt);
      c.move = 0;
      const p = inPoint(c, c.a);
      c.x = p.x;
      c.z = p.z;
      c.h = turnTo(c.h, Math.atan2(-Math.cos(c.a + 0.6), -Math.sin(c.a + 0.6)), dt);
      // the bath steams from its spout
      if (inView(rig, c.x, c.z, 2) && hash1(Math.floor(K.time * 2) + c.i * 7) > 0.8 && Math.floor(K.time * 2) !== c.lastS) {
        c.lastS = Math.floor(K.time * 2);
        fx.steam(c.x, c.y + 0.25, c.z, 0, 0.35, 0, 1, 0.7);
      }
      if (c.next <= 0 && !cond.night) {
        c.state = 'rim';
        c.goalA = c.a + c.rng.float(-0.8, 0.8);
        c.next = c.rng.float(3, 8);
        if (inView(rig, c.x, c.z, 2)) fx.steam(c.x, levelAt(c.pool) + 0.05, c.z, 0, 0.4, 0, 2, 0.6);
      }
    }
    // the whistle's steam: a jet from the spout, up and out
    if (c.whistle > 0 && inView(rig, c.x, c.z, 2)) {
      const sx = c.x + Math.sin(c.h) * 0.2 + Math.cos(c.h) * 0.16, sz = c.z + Math.cos(c.h) * 0.2 - Math.sin(c.h) * 0.16;
      if (Math.floor(c.whistle * 18) !== Math.floor((c.whistle + dt) * 18)) fx.steam(sx, c.y + 0.42, sz, Math.sin(c.h) * 0.5, 1.4, Math.cos(c.h) * 0.5, 2, 0.8);
    }
    const lv = levelAt(c.pool);
    const ground = H(c.x, c.z);
    // in the water: sunk so only the kettle's top half shows (bathing), down out of sight (under)
    c.y = lerp(ground, lv - 0.2, clamp(c.inWater)) - 0.3 * Math.max(0, c.inWater - 1);
  }

  function draw() {
    bank.begin();
    shadows.begin();
    for (const c of C) {
      if (c.state === 'under' || c.inWater > 1.45) continue;
      if (!inView(rig, c.x, c.z, 2)) continue;
      const P = c.pose;
      P.reset();
      const t = K.time;
      // legs: a sideways scuttle (alternate legs lift and swing along the walk)
      for (let i = 0; i < 3; i++) {
        for (const [s, k] of [['L', 1], ['R', -1]]) {
          const b = P.b('leg' + s + i);
          const ph = c.phase * TAU + i * 2.1 + (k > 0 ? 0 : Math.PI);
          P.rz[b] = k * (0.18 * Math.max(0, Math.sin(ph)) * c.move);
          P.ry[b] = 0.3 * Math.cos(ph) * c.move;
        }
      }
      // body: a bob as it walks, a slow breath in the bath, a little shake while whistling
      const bob = 0.012 * Math.abs(Math.sin(c.phase * TAU)) * c.move + 0.006 * Math.sin(c.bob * 1.3);
      P.oy[P.b('body')] = bob;
      const wh = c.whistle > 0 ? Math.sin(t * 40) * 0.03 * sstep(0, 0.2, c.whistle) : 0;
      P.rz[P.b('shell')] = wh + 0.05 * Math.sin(c.bob * 0.7) * (c.inWater > 0.5 ? 1 : 0.3);
      P.rx[P.b('shell')] = -0.08 * sstep(0, 0.3, c.whistle);
      // claws: up and snapping when it's startled or claw-waving; the thumbs open and shut
      const cl = c.claw;
      const snap = Math.max(0, Math.sin(t * 9 + c.i));
      for (const [s, k] of [['L', 1], ['R', -1]]) {
        P.rx[P.b('claw' + s)] = -0.7 * cl - 0.1 * Math.sin(t * 1.1 + c.i * k);
        P.ry[P.b('claw' + s)] = k * 0.2 * cl;
        P.rx[P.b('pin' + s)] = -0.5 * snap * (0.2 + cl);
      }
      // eyes: stalks up (shorter in the bath), a look round
      const eb = P.b('eyes');
      P.ry[eb] = 0.4 * Math.sin(t * 0.6 + c.i * 2);
      P.sy[eb] = 1 - 0.25 * clamp(c.inWater);
      P.setRoot(c.x, c.y, c.z, c.h, 0, 0, 1.0);
      P.emit(0, 0);
      if (c.inWater < 0.5) shadows.add(c.x, c.y, c.z, 0.3, 0.24, c.h, 1);
    }
    bank.end();
    shadows.end();
  }

  hideAll();
  const api = {
    list: C,
    st,
    wake: wakeAll,
    hideAll,
    /** all five out on the rims now (a still) */
    outNow() {
      st.awake = true;
      for (const c of C) {
        c.state = 'rim';
        c.inWater = 0;
        const p = rimPoint(c, c.a);
        c.x = p.x;
        c.z = p.z;
        c.h = Math.atan2(Math.cos(c.a), Math.sin(c.a));
      }
    },
    /** some bathing, some on the rim (a still) */
    batheNow() {
      st.awake = true;
      for (const c of C) {
        c.state = c.i % 2 ? 'rim' : 'bathe';
        c.inWater = c.i % 2 ? 0 : 1;
      }
    },
    /** the chord now (all five, a beat apart) */
    chord() {
      st.chord = 0;
      st.chordAcc = 0.45;
    },
    whistle: (i) => whistle(C[i % C.length]),
    under(on) {
      st.forcedUnder = on === null || on === undefined ? null : !!on;
    },
    NOTES,
  };
  return { api, update, draw };
}
