import * as THREE from 'three';
import { SkinRig, Pose, ellipsoid, capsule, cylinder, lathe, ring, snapToPixels, keys } from '../crypt/hero-kit.js';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, angDiff, turnTo, headingTo, varyMat, glowVaryMat, setRamps, movingPool, inView, Track, hash1, HARD } from './folk-kit.js';

// The bellows golem (DESIGN.md section 4): a squat, friendly iron automaton about 2.2 m to the top of his chimney hat.
// A riveted boiler of a body with his face on it (two round brass portholes for eyes that glow amber when he is
// awake, iron brows, a smiling grille), a little firebox door on his belly that glows like a warm heart, two leather
// bellows for lungs on his sides that wheeze, a stubby chimney for a hat, stove-pipe arms with big round mitten
// hands, short legs on round iron boots.
//
// His day: asleep and rusty in the Bellows Works until forge 2 is lit (slumped, his mitts on the ground, eyes dark).
// Then the wake (his eyes flicker on, a huge wheeze and a puff from his hat, he straightens with a creak and shakes
// the rust off in a cloud of flakes) and his routine: working the giant bellows by day (his own lungs wheeze in
// time, his hat puffs on every stroke), carrying an ore basket from the cart station to the square in the morning,
// strolling the town at dusk (he just likes walking), sitting by his bellows at night with his eyes low. He waves at
// the smith. In the fire blizzard he turns his back to the wind and holds a mitt over his chimney.

const WALK = 0.7;

function buildModel(M, seed = 51) {
  const rng = new Rng(seed);
  const R = new SkinRig('folk:golem');
  R.bone('hips', null, 0, 0.55, 0);
  R.bone('body', 'hips', 0, 0.75, 0);
  R.bone('lungL', 'body', 0.62, 1.22, -0.05);
  R.bone('lungR', 'body', -0.62, 1.22, -0.05);
  R.bone('hat', 'body', 0, 1.82, -0.04);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    R.bone('arm' + s, 'body', k * 0.68, 1.36, 0.02);
    R.bone('fore' + s, 'arm' + s, k * 0.86, 0.98, 0.08);
    R.bone('hand' + s, 'fore' + s, k * 0.9, 0.66, 0.14);
    R.bone('leg' + s, 'hips', k * 0.3, 0.52, 0.0);
    R.bone('foot' + s, 'leg' + s, k * 0.32, 0.16, 0.04);
  }
  // a little rust in patches all over (ramp2), heavier low down and round the rivets
  const rustAt = (x, y, z) => {
    const n = Math.sin(x * 9.3 + y * 4.1) * Math.sin(z * 8.7 - y * 6.3) + 0.35 * Math.sin(y * 23 + x * 3);
    return n > 0.55 - 0.4 * sstep(0.9, 0.5, y) ? 1 : 0;
  };

  // ---- the boiler body: a riveted barrel, a domed top, bands of rivets
  const prof = [[0.0, 0.5], [0.46, 0.5], [0.58, 0.58], [0.63, 0.75], [0.66, 1.05], [0.65, 1.38], [0.61, 1.56], [0.5, 1.7], [0.32, 1.8], [0.0, 1.84]];
  const bodyG = lathe(prof, 20);
  R.add(bodyG, M.iron, 'body', {
    bone2: 'hips',
    weight: (x, y) => sstep(0.55, 0.85, y),
    light: (x, y, z, nx, ny) => 0.03 * Math.sin(Math.atan2(x, z) * 20) - 0.05 * sstep(0.85, 0.55, y) + 0.04 * ny,
    blend: (x, y, z) => rustAt(x, y, z),
  });
  // bands: a hoop at the base, round the middle and under the dome, with rivets
  for (const [y, r] of [[0.62, 0.61], [1.06, 0.675], [1.52, 0.635]]) {
    R.add(ring(r, 0.035, 0, y, 0, Math.PI / 2, 0, 24, 4), M.iron, 'body', { light: 0.06, bone2: 'hips', weight: () => (y < 0.8 ? 0.5 : 1) });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.1;
      R.add(ellipsoid(0.03, 0.03, 0.03, Math.sin(a) * (r + 0.028), y, Math.cos(a) * (r + 0.028), 5, 4), M.iron, 'body', { light: 0.12 + 0.04 * Math.cos(a) });
    }
  }
  // the face: two portholes (brass rings, glass that glows), iron brows, a smiling grille
  for (const k of [1, -1]) {
    const ex = k * 0.24, ey = 1.36, ez = 0.62;
    const rg = ring(0.135, 0.04, 0, 0, 0, 0, 0, 16, 5);
    rg.rotateY(k * 0.36);
    rg.translate(ex, ey, ez);
    R.add(rg, M.brass, 'body', { light: 0.04 });
    const gl = ellipsoid(0.105, 0.105, 0.03, 0, 0, 0, 12, 6);
    gl.rotateY(k * 0.36);
    gl.translate(ex - k * 0.006, ey, ez - 0.005);
    R.add(gl, M.glow, 'body', { light: (x, y) => 0.06 * sstep(ey - 0.1, ey + 0.1, y), tag: 'eyes' });
    const glo = gl.clone();
    R.add(glo, M.brass, 'body', { blend: 1, light: -0.2, tag: 'eyesOff' });
    // a little bolt each side of the ring, and the brow: a half hoop over the porthole, tilted kindly
    const brow = new THREE.TorusGeometry(0.16, 0.035, 4, 10, Math.PI * 0.8);
    brow.rotateZ(Math.PI * 0.1 + (k > 0 ? -0.12 : 0.12));
    brow.rotateY(k * 0.36);
    brow.translate(ex, ey + 0.035, ez + 0.01);
    R.add(brow, M.iron, 'body', { light: 0.08, tag: 'brow' });
  }
  // the grille: a smile of four slots under the eyes (dark, a faint glow when he is awake)
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.075;
    const y = 1.14 + 0.02 * Math.abs(i - 2) ** 1.6;
    R.add(cylinder([x, y - 0.035, 0.665 - Math.abs(x) * 0.15], [x, y + 0.035, 0.665 - Math.abs(x) * 0.15], 0.016, 0.016, 5), M.brass, 'body', { blend: 1, light: -0.25 });
  }
  // the belly: a firebox door (a brass rim, three glowing slots: his warm heart)
  {
    const rg = ring(0.15, 0.035, 0, 0.82, 0.64, 0, 0, 14, 4);
    R.add(rg, M.brass, 'body', { bone2: 'hips', weight: () => 0.6, light: -0.02 });
    R.add(ellipsoid(0.13, 0.13, 0.03, 0, 0.82, 0.62, 12, 6), M.iron, 'body', { bone2: 'hips', weight: () => 0.6, light: -0.08 });
    for (let i = 0; i < 3; i++) {
      R.add(ellipsoid(0.085 - Math.abs(i - 1) * 0.02, 0.014, 0.02, 0, 0.78 + i * 0.045, 0.648, 8, 4), M.glow, 'body', { bone2: 'hips', weight: () => 0.6, tag: 'eyes' });
    }
  }
  // ---- the lungs: a leather bellows on each side between an iron board and the body, pleated
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const bx = k * 0.62;
    for (let p = 0; p < 3; p++) {
      const g = ellipsoid(0.07 + p * 0.025, 0.24 - p * 0.02, 0.3 - p * 0.03, bx + k * (0.06 + p * 0.05), 1.22, -0.05, 10, 6);
      R.add(g, M.leather, 'lung' + s, { light: -0.05 + p * 0.05 + 0.04 * (p % 2), bone2: 'body', weight: () => 0.25 + p * 0.3 });
    }
    // the board: a riveted plate with a handle loop
    const board = new THREE.BoxGeometry(0.04, 0.42, 0.56);
    board.translate(bx + k * 0.2, 1.22, -0.05);
    R.add(board, M.iron, 'lung' + s, { light: 0.05, blend: (x, y, z) => rustAt(x * 2, y, z) });
    R.add(ring(0.06, 0.016, bx + k * 0.225, 1.22, -0.05, 0, Math.PI / 2, 8, 3), M.brass, 'lung' + s, { light: 0 });
    // the nozzle: a little brass spout down the back of each lung
    R.add(cylinder([bx * 0.9, 1.12, -0.38], [bx * 0.8, 1.0, -0.56], 0.045, 0.025, 6), M.brass, 'body', { light: -0.04 });
  }
  // ---- the hat: a stubby chimney, a flared cap, a little tilt
  R.add(cylinder([0, 1.76, -0.04], [0.02, 2.18, -0.06], 0.14, 0.12, 10), M.iron, 'hat', { light: (x, y) => -0.02 + 0.04 * sstep(1.9, 2.1, y), blend: (x, y, z) => rustAt(x * 3, y * 2, z * 3) });
  R.add(ring(0.15, 0.035, 0.02, 2.18, -0.06, Math.PI / 2, 0, 12, 4), M.iron, 'hat', { light: 0.08 });
  R.add(ring(0.145, 0.03, 0.0, 1.84, -0.04, Math.PI / 2, 0, 12, 4), M.brass, 'hat', { light: 0.02 });
  R.add(ellipsoid(0.1, 0.02, 0.1, 0.02, 2.17, -0.06, 8, 3), M.brass, 'hat', { blend: 1, light: -0.3 });

  // ---- arms: stove pipes with ringed joints, a ball shoulder, big round mittens with a thumb and a brass cuff
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const sh = [k * 0.68, 1.36, 0.02], el = [k * 0.86, 0.98, 0.08], wr = [k * 0.9, 0.66, 0.14];
    R.add(ellipsoid(0.15, 0.15, 0.15, sh[0], sh[1], sh[2], 10, 8), M.iron, 'arm' + s, { light: 0.06, blend: (x, y, z) => rustAt(x, y, z) });
    R.add(cylinder(sh, el, 0.12, 0.11, 8), M.iron, 'arm' + s, { light: 0, blend: (x, y, z) => rustAt(x, y, z) });
    R.add(cylinder(el, wr, 0.11, 0.105, 8), M.iron, 'fore' + s, { light: 0, blend: (x, y, z) => rustAt(x, y, z) });
    for (const t of [0.33, 0.66]) {
      const p = [lerp(sh[0], el[0], t), lerp(sh[1], el[1], t), lerp(sh[2], el[2], t)];
      R.add(ring(0.13, 0.028, p[0], p[1], p[2], Math.PI / 2 - 0.4, 0, 10, 3), M.iron, 'arm' + s, { light: 0.07 });
      const q = [lerp(el[0], wr[0], t), lerp(el[1], wr[1], t), lerp(el[2], wr[2], t)];
      R.add(ring(0.125, 0.027, q[0], q[1], q[2], Math.PI / 2 - 0.1, 0, 10, 3), M.iron, 'fore' + s, { light: 0.07 });
    }
    R.add(ellipsoid(0.135, 0.135, 0.135, el[0], el[1], el[2], 8, 6), M.iron, 'arm' + s, { light: 0.04 });
    R.add(ring(0.125, 0.035, wr[0], wr[1] - 0.02, wr[2], Math.PI / 2, 0, 10, 4), M.brass, 'hand' + s, { light: 0.02 });
    R.add(ellipsoid(0.21, 0.24, 0.18, wr[0] + k * 0.01, wr[1] - 0.24, wr[2] + 0.02, 12, 8), M.iron, 'hand' + s, { light: 0.05, blend: (x, y, z) => rustAt(x, y, z) });
    R.add(ellipsoid(0.08, 0.12, 0.08, wr[0] - k * 0.16, wr[1] - 0.15, wr[2] + 0.12, 8, 6), M.iron, 'hand' + s, { light: 0.07 });
  }
  // ---- legs: short pipes on round iron boots
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    R.add(cylinder([k * 0.3, 0.56, 0], [k * 0.32, 0.18, 0.03], 0.13, 0.12, 8), M.iron, 'leg' + s, { light: -0.04, blend: (x, y, z) => rustAt(x, y, z) });
    R.add(ring(0.13, 0.03, k * 0.31, 0.38, 0.01, Math.PI / 2, 0, 10, 3), M.iron, 'leg' + s, { light: 0.06 });
    const boot = ellipsoid(0.21, 0.13, 0.29, k * 0.32, 0.11, 0.08, 12, 8);
    const p = boot.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.03) p.setY(i, 0.03);
    boot.computeVertexNormals();
    R.add(boot, M.iron, 'foot' + s, { light: (x, y) => -0.02 + 0.06 * sstep(0.1, 0.22, y), blend: (x, y, z) => rustAt(x, y, z) });
    for (let i = 0; i < 3; i++) R.add(ellipsoid(0.025, 0.025, 0.025, k * 0.32 + (i - 1) * 0.09, 0.15, 0.33, 5, 4), M.brass, 'foot' + s, { light: 0 });
  }
  // ---- the ore basket he carries (tagged: shown only while he carries it): wicker, a heap of ore
  {
    const bk = lathe([[0.0, 0.0], [0.26, 0.02], [0.32, 0.22], [0.34, 0.3], [0.3, 0.3], [0.27, 0.06], [0.0, 0.06]], 12);
    bk.translate(0, 0.62, 0.62);
    R.add(bk, M.leather, 'body', { tag: 'basket', blend: 1, light: (x, y, z) => 0.04 * Math.sin(y * 60) + 0.04 * Math.sin(Math.atan2(x, z - 0.62) * 12) });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU, r = i === 0 ? 0 : 0.15;
      R.add(ellipsoid(0.1, 0.08, 0.1, Math.sin(a) * r, 0.9 + (i === 0 ? 0.05 : 0), 0.62 + Math.cos(a) * r, 6, 4), M.brass, 'body', { tag: 'basket', blend: 1, light: rng.float(-0.05, 0.12) });
    }
  }
  R.build({ center: [0, 1.1, 0.1], radius: 1.5 });
  return R;
}

const ACTS = {
  wake: { dur: 7.5 },
  wave: { dur: 2.8 },
  pick: { dur: 1.6 },
  drop: { dur: 1.4 },
  look: { dur: 3.0 },
};

export function buildGolem(K, places) {
  const { ctx, world, rig, cond, fx, smith } = K;
  const own = { owner: 'folk.golem' };
  const M = {
    iron: varyMat('iron', 'rust', { ...HARD, ...own, grain: 0.22, speckle: 0.55, mottle: 0.2, mottleScale: 3, lift: 0.0, sunK: 0.6, skyK: 0.22, wrap: 0.1 }),
    brass: varyMat('brass', 'ink', { ...HARD, grain: 0.14, speckle: 0.45, lift: 0.0, sunK: 0.62, skyK: 0.2 }),
    leather: varyMat('leather', 'oreGlint', { ...HARD, outline: 0.85, grain: 0.3, speckle: 0.5 }),
    glow: glowVaryMat('amber', [1.6, 0.95, 0.32], 0.8, { owner: 'folk.golem.glow' }),
  };
  const R = buildModel(M, 51);
  K.scene.add(R.group);
  const B = R.index;
  const pose = new Pose(R.bones.length);
  const pool = movingPool(ctx, 0.75, 0.62, { lean: 0.14, solid: 0.55, depth: 1.08 });
  const snapped = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const G = places.golem;
  const stroll = new Track(G.stroll, true);
  const rng = new Rng(707);

  const st = {
    x: G.home.x, z: G.home.z, y: G.home.y, h: G.home.ry ?? 0, time: 0,
    state: 'sleep', t: 0, awake: 0, // awake 0 asleep (rusty) .. 1
    w: { stand: 0, slump: 1, sit: 0 },
    moveK: 0, phase: 0, speed: 0,
    act: null, look: { yaw: 0, pitch: 0 },
    pumpT: 0, pumpK: 0, lung: 0, // the bellows stroke, his own lungs
    eye: 0, // eye glow 0..1
    carry: 0, basket: 'from', // the basket: at the cart station ('from'), in his mitts, or at the square ('to')
    strollS: 0, stopT: 0,
    waveCool: 0, goal: null, held: null, rusty: false,
    shield: 0, // the blizzard's mitt over the hat
  };
  const collider = world.addCollider({ x: st.x, z: st.z, r: 0.7 });
  const emit = (what, extra = {}) => world.emit('golem', { what, x: st.x, z: st.z, source: 'folk', ...extra });
  const play = (name, data = {}) => (st.act = { name, t: 0, dur: data.dur || ACTS[name].dur, data });
  const setState = (s) => {
    if (st.state !== s) {
      st.state = s;
      st.t = 0;
    }
  };
  const groundY = (x, z) => world.standHeight(x, z);
  function point(b, x, y, z, out) {
    return R.worldPoint(B[b], x, y, z, out);
  }
  function hatPuff(k = 1, steam = false) {
    if (!inView(rig, st.x, st.z, 6)) return;
    point('hat', 0.02, 2.24, -0.06, tmp);
    if (steam) fx.steam(tmp.x, tmp.y, tmp.z, cond.windX * 0.3, 0.9, cond.windZ * 0.3, Math.round(3 * k), k);
    else fx.smoke(tmp.x, tmp.y, tmp.z, Math.max(1, Math.round(2 * k)), 0.7 * k, [cond.windX * cond.windK, cond.windZ * cond.windK]);
  }
  function rustFlakes(n) {
    if (!inView(rig, st.x, st.z, 6)) return;
    for (let i = 0; i < n; i++) {
      const a = fx.rand() * TAU, h = fx.rnd(0.6, 1.8);
      fx.lit.emit({ x: st.x + Math.sin(a) * 0.62, y: st.y + h, z: st.z + Math.cos(a) * 0.62, vx: Math.sin(a) * fx.rnd(0.3, 0.9), vy: fx.rnd(0.2, 1.0), vz: Math.cos(a) * fx.rnd(0.3, 0.9), gravity: 3, drag: 1.4, life: fx.rnd(0.6, 1.3), size: 1, color: K.COL.rust[(fx.rand() * 3) | 0] });
    }
  }
  function walkTowards(tx, tz, v, dt) {
    const dx = tx - st.x, dz = tz - st.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      st.speed = 0;
      return d;
    }
    const want = headingTo(dx, dz);
    st.h = turnTo(st.h, want, dt * 1.6);
    const face = Math.cos(angDiff(st.h, want));
    const sp = v * clamp(face * 1.6 - 0.5, 0, 1) * clamp(d / 0.6, 0.3, 1);
    const nx = st.x + Math.sin(st.h) * sp * dt, nz = st.z + Math.cos(st.h) * sp * dt;
    collider.enabled = false;
    const o = world.move(st.x, st.z, nx, nz, 0.55, _mv);
    collider.enabled = true;
    st.speed = Math.hypot(o.x - st.x, o.z - st.z) / Math.max(dt, 1e-4);
    st.x = o.x;
    st.z = o.z;
    return d;
  }
  const _mv = { x: 0, z: 0 };

  function sleepNow() {
    st.state = 'sleep';
    st.t = 0;
    st.awake = 0;
    st.x = G.home.x;
    st.z = G.home.z;
    st.h = G.home.ry ?? 0;
    st.w.stand = 0;
    st.w.slump = 1;
    st.w.sit = 0;
    st.act = null;
    st.moveK = 0;
    st.eye = 0;
    st.carry = 0;
    st.basket = 'from';
    st.goal = null;
    if (!st.rusty) {
      setRamps(M.iron, 'rust', 'rust');
      st.rusty = true;
    }
  }

  /** the daily routine once he is awake: what he should be doing now and where */
  function routine() {
    if (cond.blizzard > 0.5) return 'shelter';
    if (cond.dusk) return 'stroll';
    if (cond.night) return 'rest';
    if (cond.between(7, 10.5)) return st.basket === 'to' ? 'work' : 'carry';
    return 'work';
  }
  const workSpot = () => {
    if (G.work) return G.work;
    const b = G.bellows;
    // beside the bellows, on its handle's side (its local +x, a metre and a half out), facing it
    const c = Math.cos(b.ry ?? 0), s = Math.sin(b.ry ?? 0);
    return { x: b.x + c * 1.55, z: b.z - s * 1.55, h: headingTo(b.x - (b.x + c * 1.55), b.z - (b.z - s * 1.55)) };
  };

  function update(dt) {
    st.time += dt;
    st.t += dt;
    st.waveCool -= dt;
    if (st.held) return;
    const a = st.act;
    if (a) {
      a.t += dt;
      if (a.t >= a.dur) st.act = null;
    }
    if (st.state === 'sleep') {
      st.w.slump = 1;
      st.w.stand = 0;
      st.eye = 0;
      // a creak now and then, a tiny settle
      if (hash1(Math.floor(st.time / 9)) > 0.7 && st.t > 9) {
        st.t = 0;
        emit('creak');
      }
    } else if (st.state === 'wake') {
      const T = a ? a.t : ACTS.wake.dur;
      // eyes flicker on (1.0 to 2.4 s), a huge wheeze (2.6), the hat puffs (3.2), up with a creak, the shake (4.6 to 5.6)
      st.eye = T < 1.0 ? 0 : T < 2.4 ? (Math.sin(T * 31) > 0.2 ? sstep(1.0, 2.4, T) : 0.15) : 1;
      st.w.slump = 1 - sstep(3.4, 4.6, T);
      st.w.stand = 1 - st.w.slump;
      if (a && T > 3.2 && !a.data.puff) {
        a.data.puff = true;
        hatPuff(2.2, true);
        hatPuff(1.4);
        emit('wheeze', { big: true });
      }
      if (T > 4.6 && T < 5.6 && Math.floor(T * 12) !== Math.floor((T - dt) * 12)) rustFlakes(5);
      if (T > 5.1 && st.rusty) {
        setRamps(M.iron, 'iron', 'rust');
        st.rusty = false;
      }
      if (!st.act) {
        setState('do');
        if (smith.has && smith.dist(st.x, st.z) < 10) {
          play('wave');
          emit('wave');
        }
      }
    } else if (st.state === 'do') {
      st.eye = 1;
      st.w.slump = 0;
      doRoutine(dt);
    }
    // the lungs: a slow wheeze always awake (deeper when he works), the bellows' stroke while working
    const working = st.state === 'do' && st.doing === 'work' && st.atWork;
    st.pumpT += dt * (working ? 1 / 2.3 : 0);
    st.pumpK += ((working ? 1 : 0) - st.pumpK) * Math.min(1, dt * 2);
    const ph = st.pumpT % 1;
    if (working && Math.floor(st.pumpT) !== Math.floor(st.pumpT - dt / 2.3)) {
      hatPuff(1);
      emit('pump', { k: 1 });
      world.emit('bellows', { forge: 2, source: 'folk' });
    }
    const breath = st.state === 'sleep' ? 0.15 * Math.sin(st.time * 0.6) : Math.sin(st.time * (working ? TAU / 2.3 : 1.4));
    st.lung = working ? -Math.cos(ph * TAU) : breath;
    if (st.state === 'do' && !working && st.moveK < 0.1 && Math.floor(st.time / 6) !== Math.floor((st.time - dt) / 6)) hatPuff(0.6);
    // colliders and look
    collider.x = st.x;
    collider.z = st.z;
    st.y = groundY(st.x, st.z);
    const lookAtSmith = smith.has && st.state === 'do' && smith.dist(st.x, st.z) < 7 && !(st.doing === 'work' && st.atWork);
    const ly = lookAtSmith ? clamp(angDiff(st.h, headingTo(smith.pos.x - st.x, smith.pos.z - st.z)), -1, 1) : 0;
    st.look.yaw += (ly - st.look.yaw) * Math.min(1, dt * 2);
    // a wave when the smith comes near (at most once in 40 s)
    if (st.state === 'do' && smith.has && smith.dist(st.x, st.z) < 6 && st.waveCool <= 0 && !st.act && st.doing !== 'shelter') {
      st.waveCool = 40;
      play('wave');
      emit('wave');
    }
  }

  function doRoutine(dt) {
    const want = routine();
    if (want !== st.doing) {
      st.doing = want;
      st.atWork = false;
      st.goal = null;
    }
    st.w.sit = Math.max(0, st.w.sit - dt * (want === 'rest' ? -0.6 : 0.8));
    st.w.sit = clamp(st.w.sit);
    st.shield += ((want === 'shelter' ? 1 : 0) - st.shield) * Math.min(1, dt * 1.5);
    let moving = false;
    if (st.act && st.act.name === 'wave' && st.moveK < 0.2) {
      // stand still while waving
    } else if (want === 'work' || want === 'rest' || want === 'shelter') {
      const ws = want === 'work' ? workSpot() : { x: G.home.x, z: G.home.z, h: G.home.ry ?? 0 };
      if (want === 'shelter') ws.h = headingTo(cond.windX, cond.windZ);
      const d = Math.hypot(ws.x - st.x, ws.z - st.z);
      // (close enough when within 0.35 m, or held up for a second within a metre: the bellows' own collider)
      st.blockT = st.speed < 0.05 && d < 1 && st.moveK > 0.2 ? (st.blockT || 0) + dt : 0;
      if (d > 0.35 && st.blockT < 1 && st.w.sit < 0.3) {
        walkTowards(ws.x, ws.z, WALK, dt);
        moving = true;
        st.atWork = false;
      } else {
        st.h = turnTo(st.h, ws.h, dt * 1.5);
        st.atWork = Math.abs(angDiff(st.h, ws.h)) < 0.2;
        st.speed = 0;
      }
      if (want === 'rest' && !moving) st.w.sit = Math.min(1, st.w.sit + dt * 0.5);
    } else if (want === 'carry') {
      // to the cart station, pick up, to the square, put down
      const from = G.basketFrom, to = G.basketTo;
      const goal = st.carry < 0.5 ? from : to;
      const d = Math.hypot(goal.x - st.x, goal.z - st.z);
      if (st.act && (st.act.name === 'pick' || st.act.name === 'drop')) {
        if (st.act.name === 'pick' && st.act.t > 0.8) st.carry = 1;
        if (st.act.name === 'drop' && st.act.t > 0.7) {
          st.carry = 0;
          st.basket = 'to';
        }
      } else if (d > 0.7) {
        walkTowards(goal.x, goal.z, WALK * (st.carry ? 0.8 : 1), dt);
        moving = true;
      } else if (st.carry < 0.5 && st.basket === 'from') play('pick');
      else if (st.carry > 0.5) play('drop');
    } else if (want === 'stroll') {
      // along his stroll, a stop now and then to look about
      if (st.stopT > 0) {
        st.stopT -= dt;
        if (st.stopT <= 0 && !st.act) st.strollS += 0.5;
      } else {
        stroll.at(st.strollS + 1.6, _o);
        walkTowards(_o.x, _o.z, WALK * 0.85, dt);
        moving = true;
        const s = stroll.nearest(st.x, st.z);
        const ds = ((s - (st.strollS % stroll.len)) + stroll.len * 1.5) % stroll.len - stroll.len * 0.5;
        if (ds > 0 && ds < 3) st.strollS += ds;
        if (hash1(Math.floor(st.strollS / 3.7) + 17) > 0.72 && Math.floor(st.strollS / 3.7) !== st.lastStop) {
          st.lastStop = Math.floor(st.strollS / 3.7);
          st.stopT = 3 + hash1(st.lastStop) * 3;
          play('look');
        }
      }
    }
    if (st.carry && st.basket === 'to') st.carry = 0;
    // a new morning: the basket is back at the station
    if (cond.between(4, 6)) st.basket = 'from';
    st.moveK += ((moving && st.speed > 0.05 ? 1 : 0) - st.moveK) * Math.min(1, dt * 4);
    st.phase += (st.speed * dt) / 1.1;
    const ph0 = st.phase - (st.speed * dt) / 1.1;
    if (Math.floor(st.phase * 2) !== Math.floor(ph0 * 2) && st.moveK > 0.5) world.emit('step', { kind: 'golem', x: st.x, z: st.z, surface: world.surfaceAt?.(st.x, st.z), source: 'folk' });
  }
  const _o = {};

  function buildPose(P) {
    P.clear();
    const w = st.w, t = st.time, a = st.act;
    const breath = st.lung;
    // lungs: in and out (the boards swing out on the breath in)
    P.s(B.lungL, 1 + 0.35 * Math.max(0, breath) * (0.3 + 0.7 * st.awake), 1, 1);
    P.s(B.lungR, 1 + 0.35 * Math.max(0, breath) * (0.3 + 0.7 * st.awake), 1, 1);
    P.t(B.lungL, 0.03 * breath, 0, 0);
    P.t(B.lungR, -0.03 * breath, 0, 0);
    // the hat wobbles a little when he puffs
    P.r(B.hat, 0.04 * Math.sin(t * 5) * st.pumpK, 0, 0.05 * Math.sin(t * 3.3) * st.moveK);
    // standing idle: a slight sway, a tilt of the head (the body)
    if (w.stand > 1e-3) {
      P.r(B.body, 0.02 * Math.sin(t * 0.7), 0, 0.03 * Math.sin(t * 0.5));
    }
    // slumped asleep: bowed forward, sunk on his knees, arms hanging with the mitts on the ground, hat askew
    if (w.slump > 1e-3) {
      const k = w.slump;
      P.t(B.hips, 0, -0.14, 0, k);
      P.r(B.hips, 0.1, 0, 0, k);
      P.r(B.body, 0.42, 0.05, 0.12, k);
      P.r(B.legL, -0.45, 0, 0.12, k);
      P.r(B.legR, -0.45, 0, -0.12, k);
      P.r(B.footL, 0.45, 0, 0, k);
      P.r(B.footR, 0.45, 0, 0, k);
      P.r(B.armL, -0.35, 0, 0.32, k);
      P.r(B.armR, -0.35, 0, -0.32, k);
      P.r(B.foreL, -0.1, 0, 0.1, k);
      P.r(B.foreR, -0.1, 0, -0.1, k);
      P.r(B.hat, 0.1, 0, 0.32, k);
    }
    // sitting by his bellows at night: on the ground, legs out, mitts on his knees
    if (w.sit > 1e-3) {
      const k = w.sit;
      P.t(B.hips, 0, -0.42, -0.05, k);
      P.r(B.legL, -1.45, 0, 0.18, k);
      P.r(B.legR, -1.45, 0, -0.18, k);
      P.r(B.footL, 0.25, 0, 0, k);
      P.r(B.footR, 0.25, 0, 0, k);
      P.r(B.body, 0.08, 0, 0, k);
      P.r(B.armL, -0.6, 0, 0.15, k);
      P.r(B.armR, -0.6, 0, -0.15, k);
      P.r(B.foreL, -0.4, 0, 0, k);
      P.r(B.foreR, -0.4, 0, 0, k);
    }
    // walking: a heavy waddle, the body rocking side to side, arms swinging stiffly
    const m = st.moveK * (1 - w.slump);
    if (m > 1e-3) {
      const ph = st.phase * TAU;
      P.r(B.legL, -0.45 * Math.sin(ph) * m, 0, 0);
      P.r(B.legR, 0.45 * Math.sin(ph) * m, 0, 0);
      P.r(B.footL, 0.3 * Math.max(0, Math.cos(ph)) * m, 0, 0);
      P.r(B.footR, 0.3 * Math.max(0, -Math.cos(ph)) * m, 0, 0);
      P.t(B.hips, 0, 0.04 * Math.abs(Math.cos(ph)) * m, 0);
      P.r(B.hips, 0, 0, 0.07 * Math.sin(ph) * m);
      P.r(B.body, 0.05 * m, 0.06 * Math.sin(ph) * m, -0.04 * Math.sin(ph) * m);
      if (!st.carry) {
        P.r(B.armL, 0.4 * Math.sin(ph) * m, 0, 0.1 * m);
        P.r(B.armR, -0.4 * Math.sin(ph) * m, 0, -0.1 * m);
      }
    }
    // working the giant bellows: both mitts on the handle, a push down and a pull up, the whole body in it
    if (st.pumpK > 1e-3 && st.atWork) {
      const k = st.pumpK;
      const ph = st.pumpT % 1;
      const push = 0.5 - 0.5 * Math.cos(ph * TAU); // 0 up .. 1 down
      P.r(B.armL, (-1.1 + 0.55 * push) * k, 0.1 * k, 0.1 * k);
      P.r(B.armR, (-1.1 + 0.55 * push) * k, -0.1 * k, -0.1 * k);
      P.r(B.foreL, (-0.6 + 0.4 * push) * k, 0, 0);
      P.r(B.foreR, (-0.6 + 0.4 * push) * k, 0, 0);
      P.r(B.body, (0.08 + 0.22 * push) * k, 0, 0);
      P.t(B.hips, 0, -0.07 * push * k, 0);
      P.r(B.legL, -0.15 * push * k, 0, 0);
      P.r(B.legR, -0.15 * push * k, 0, 0);
    }
    // carrying the basket: both arms forward, mitts under it
    if (st.carry > 1e-3) {
      const k = st.carry;
      P.r(B.armL, -0.62 * k, 0.15 * k, -0.18 * k);
      P.r(B.armR, -0.62 * k, -0.15 * k, 0.18 * k);
      P.r(B.foreL, -0.6 * k, 0, 0);
      P.r(B.foreR, -0.6 * k, 0, 0);
      P.r(B.body, -0.08 * k, 0, 0);
    }
    // the blizzard: back to the wind, hunched, one mitt over his hat
    if (st.shield > 1e-3) {
      const k = st.shield;
      P.r(B.body, 0.15 * k, 0, 0);
      P.r(B.armR, -2.75 * k, 0.2 * k, 0.15 * k);
      P.r(B.foreR, -0.9 * k, 0, 0.2 * k);
      P.r(B.armL, -0.5 * k, 0, -0.2 * k);
      P.r(B.foreL, -0.9 * k, 0, 0);
    }
    if (a) {
      const T = a.t, d = a.dur;
      const e = sstep(0, 0.35, T) * (1 - sstep(d - 0.45, d, T));
      if (a.name === 'wave') {
        const wv = Math.sin(T * 8) * sstep(0.3, 0.5, T);
        P.r(B.armL, -0.3 * e, -0.3 * e, 2.5 * e);
        P.r(B.foreL, -0.2 * e, 0, (0.4 + 0.45 * wv) * e);
        P.r(B.body, -0.08 * e, 0, -0.08 * e);
      } else if (a.name === 'wake') {
        // the stretch after standing: both arms up, then the shake
        const up = keys(T, [4.2, 0, 4.8, 1, 5.6, 1, 6.4, 0]);
        P.r(B.armL, -2.6 * up, 0, 0.3 * up);
        P.r(B.armR, -2.6 * up, 0, -0.3 * up);
        P.r(B.body, -0.15 * up, 0, 0);
        const sh = Math.sin(T * 26) * sstep(4.6, 4.8, T) * (1 - sstep(5.5, 5.7, T));
        P.r(B.body, 0, 0.12 * sh, 0.05 * sh);
        P.r(B.hat, 0, 0, 0.25 * sh);
        // the eyes flicker on: the head lifts a little
        P.r(B.body, -0.1 * sstep(1.0, 2.4, T) * (1 - sstep(3.4, 4.0, T)), 0, 0);
      } else if (a.name === 'pick' || a.name === 'drop') {
        const dn = Math.sin((T / d) * Math.PI);
        P.r(B.body, 0.45 * dn, 0, 0);
        P.t(B.hips, 0, -0.15 * dn, 0);
        P.r(B.armL, -0.6 * dn, 0, -0.15 * dn);
        P.r(B.armR, -0.6 * dn, 0, 0.15 * dn);
      } else if (a.name === 'look') {
        P.r(B.body, -0.08 * e, 0.45 * Math.sin(T * 1.2) * e, 0);
      }
    }
    P.r(B.body, 0, st.look.yaw * 0.6, 0);
  }

  function applyHeld(h) {
    const n = h.name, ph = clamp(h.phase ?? 0.5);
    st.act = null;
    st.w.slump = n === 'sleep' ? 1 : 0;
    st.w.sit = n === 'sit' ? 1 : 0;
    st.w.stand = 1 - st.w.slump;
    st.moveK = n === 'walk' || n === 'carry' ? 1 : 0;
    st.phase = ph;
    st.carry = n === 'carry' ? 1 : 0;
    st.pumpK = n === 'work' ? 1 : 0;
    st.atWork = n === 'work';
    st.pumpT = ph;
    st.lung = n === 'work' ? -Math.cos(ph * TAU) : Math.sin(ph * TAU);
    st.shield = n === 'shelter' ? 1 : 0;
    st.eye = n === 'sleep' ? 0 : n === 'sit' ? 0.45 : 1;
    if (n === 'wave') st.act = { name: 'wave', t: ph * ACTS.wave.dur, dur: ACTS.wave.dur, data: {} };
    if (n === 'wake') {
      const T = ph * ACTS.wake.dur;
      st.act = { name: 'wake', t: T, dur: ACTS.wake.dur, data: { puff: true } };
      st.w.slump = 1 - sstep(3.4, 4.6, T);
      st.w.stand = 1 - st.w.slump;
      st.eye = T < 1.0 ? 0 : T < 2.4 ? sstep(1.0, 2.4, T) : 1;
    }
    const rusty = n === 'sleep' || (n === 'wake' && ph < 0.68);
    if (rusty !== st.rusty) {
      setRamps(M.iron, rusty ? 'rust' : 'iron', 'rust');
      st.rusty = rusty;
    }
  }

  let eyeShown = -1;
  function draw() {
    const vis = inView(rig, st.x, st.z, 6);
    R.group.visible = vis;
    if (!vis) {
      pool.move(st.x, st.z, st.h, undefined, 0);
      return;
    }
    if (st.held) applyHeld(st.held);
    st.awake = st.state === 'sleep' && !st.held ? 0 : st.held?.name === 'sleep' ? 0 : 1;
    R.show('basket', st.carry > 0.3);
    buildPose(pose);
    R.apply(pose);
    tmp.set(st.x, st.y, st.z);
    snapToPixels(rig, tmp, snapped);
    R.group.position.copy(snapped);
    R.group.rotation.y = st.h;
    R.group.updateMatrixWorld(true);
    // the eyes and the belly: amber glow, dimmer at rest at night, a flicker while waking
    const ek = st.eye * (st.w.sit > 0.5 ? 0.45 : 1);
    if (Math.abs(ek - eyeShown) > 0.01) {
      eyeShown = ek;
      M.glow.uniforms.uEmissive.value.set(1.6 * ek, 0.95 * ek, 0.32 * ek);
      M.glow.uniforms.uGlow.value = 0.8 * ek;
    }
    R.show('eyes', ek > 0.05);
    R.show('eyesOff', ek <= 0.05);
    pool.rx = 0.75 + 0.2 * st.w.sit;
    pool.rz = 0.62 + 0.25 * st.w.sit;
    pool.move(st.x, st.z, st.h, undefined, 1);
  }

  sleepNow();
  const api = {
    st,
    get state() {
      return st.held ? 'pose:' + st.held.name : st.state === 'do' ? st.doing || 'do' : st.state;
    },
    get pos() {
      return tmp2.set(st.x, st.y, st.z);
    },
    /** forge 2 is lit: the wake (about 7.5 s), then his routine */
    wake() {
      if (st.state !== 'sleep') return false;
      setState('wake');
      play('wake');
      emit('wake');
      return true;
    },
    /** awake now, no moment (out of view, a still) */
    awakeNow() {
      setState('do');
      st.eye = 1;
      st.w.slump = 0;
      st.w.stand = 1;
      st.act = null;
      if (st.rusty) {
        setRamps(M.iron, 'iron', 'rust');
        st.rusty = false;
      }
    },
    sleep: () => sleepNow(),
    wave() {
      play('wave');
      emit('wave');
    },
    /** hold a pose for a still: sleep wake work walk carry wave sit shelter stand; pose(null) lets go */
    pose(name, phase = 0.5) {
      st.held = name ? { name, phase } : null;
    },
    place(x, z, h) {
      st.x = x;
      st.z = z;
      if (h !== undefined) st.h = h;
      st.y = groundY(x, z);
    },
    workSpot,
  };
  return { api, update, draw, R, M };
}
