import * as THREE from 'three';
import { at, cyl, boxC, blob } from '../../engine/geo.js';
import { EBuilder, ell, shade, ownMaterial, setShadow, ease, easeOut, step, bump, wobble, rnd, clamp, TAU, DEG } from './eggs-kit.js';

// The eggs round the Lava Lake: 1 the lava duck, 2 the marshmallow, 8 the tortoise's dream. Each builder returns the
// egg ({ n, id, name, hint, where, how, anchor, stand, update, draw, play, at, release, restore, reset }) or null
// when what it needs is missing. Moments run on their own clock (Moment): play() starts it, at(t) holds it at t.

const V3 = THREE.Vector3;

/** a moment's clock: start() runs it live, hold(t) freezes it at t, cross(x) is true in the step that passes x */
export function Moment(dur) {
  const m = { t: 0, prev: 0, on: false, held: false, dur };
  m.start = () => {
    m.t = 0;
    m.prev = -1e-6;
    m.on = true;
    m.held = false;
  };
  m.hold = (t) => {
    m.t = t;
    m.prev = t;
    m.on = t <= m.dur + 0.5;
    m.held = true;
  };
  m.stop = () => {
    m.on = false;
    m.held = false;
  };
  m.step = (dt) => {
    if (!m.on || m.held) return;
    m.prev = m.t;
    m.t += dt;
    if (m.t > m.dur) m.on = false;
  };
  m.cross = (x) => m.on && !m.held && m.prev < x && m.t >= x;
  m.live = () => m.on && !m.held;
  return m;
}

/** the nearest point of a polyline [[x, z, ...], ...] to (x, z): { x, z, d, i, u } */
export function nearestOn(pts, x, z) {
  let best = { x: pts[0][0], z: pts[0][1], d: Infinity, i: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const L2 = dx * dx + dz * dz || 1;
    const u = clamp(((x - ax) * dx + (z - az) * dz) / L2);
    const px = ax + dx * u, pz = az + dz * u;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d, i, u };
  }
  return best;
}

/** the smith if he is within r metres of (x, z) (played or not: captures place him), else null */
export function smithNear(K, x, z, r = 4) {
  const s = K.smith;
  if (!s || !s.pos) return null;
  return Math.hypot(s.pos.x - x, s.pos.z - z) < r ? s : null;
}

// ======================================================================================================
// 1. The lava duck: a little cast-iron duck bobbing on the lake by the causeway. E: it squeaks, hops and spins, a
// puff of steam, a ring of bubbles.

export function lavaDuck(K) {
  const { L, scene, fx, M } = K;
  const S = L.SITES.eggDuck;
  if (!S) return null;
  // on lava, a little way off the causeway. Look round 1 (EG1): 3 m further out along the causeway from the plan's
  // spot (towards the islet) and 1.5 m off its south edge. From az 45 the plan's spot had mural 4's stand (forges, at
  // (-10, 7.2)) right in front of it, and the north side has house4 on the line; out here the view to it is open lava.
  // Else the plan's spot, else the nearest lava
  let home = { x: S.x, z: S.z };
  {
    const cw0 = L.LAVA.causeway;
    const n0 = nearestOn(cw0.pts, S.x, S.z);
    const a0 = cw0.pts[n0.i], b0 = cw0.pts[n0.i + 1] || a0;
    const l0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1;
    const nr = nearestOn(cw0.pts, n0.x + ((b0[0] - a0[0]) / l0) * 3, n0.z + ((b0[1] - a0[1]) / l0) * 3);
    const a = cw0.pts[nr.i], b = cw0.pts[nr.i + 1] || a;
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    // the normal pointing south (+z, towards the default view)
    let nx = -tz, nz = tx;
    if (nz < 0) (nx = -nx), (nz = -nz);
    const c = { x: nr.x + nx * (cw0.hw + 1.5), z: nr.z + nz * (cw0.hw + 1.5) };
    const lavaRound = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].every(([ox, oz]) => L.lavaAt(c.x + ox, c.z + oz) !== null);
    if (lavaRound) home = c;
  }
  if (L.lavaAt(home.x, home.z) === null) {
    let best = null;
    for (let r = 0.3; r < 3 && !best; r += 0.3) for (let a = 0; a < TAU; a += 0.4) {
      const x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
      if (L.lavaAt(x, z) !== null) {
        best = { x, z };
        break;
      }
    }
    if (!best) return null;
    home = best;
  }
  const lavaY = (x, z) => K.modules.lava?.levelAt?.(x, z) ?? L.lavaAt(x, z) ?? L.LAVA.lake.y;
  const cw = L.LAVA.causeway;
  const near = nearestOn(cw.pts, home.x, home.z);
  // where the smith stands to poke it: on the causeway's edge nearest the duck
  const dd = Math.hypot(home.x - near.x, home.z - near.z) || 1;
  const stand = { x: near.x + ((home.x - near.x) / dd) * (cw.hw - 0.5), z: near.z + ((home.z - near.z) / dd) * (cw.hw - 0.5) };

  // ---- the duck (local +z its bill), 0.6 m long ----
  // (EG1: bigger, 0.45 m to the top of its head over the lava, and riding higher so its body shows)
  const SC = 1.9;
  const b = new EBuilder();
  const hotLow = (y) => (y < 0.045 ? 1 : 0);
  // (EG1: a light rim along its back and the top of its head, so the dark iron reads on the dark crust)
  const body = shade(ell(0.17, 0.12, 0.235, 0, 0.1, 0, 12, 8), (x, y, z) => 0.05 * Math.sign(y - 0.1) + (y > 0.19 ? 0.14 : 0) + (y < 0.045 ? 0.12 : 0), (x, y) => hotLow(y));
  b.add(body, M.iron);
  // the tail, up-swept
  b.add(shade(new THREE.ConeGeometry(0.075, 0.16, 7).rotateX(-2.2).translate(0, 0.2, -0.24), 0.02), M.iron);
  // wings
  for (const sd of [1, -1]) b.add(shade(ell(0.045, 0.07, 0.14, sd * 0.155, 0.13, -0.03, 8, 6), (x, y) => 0.06 * (y - 0.13) * 10), M.iron);
  // the head and neck
  b.add(shade(ell(0.085, 0.09, 0.08, 0, 0.215, 0.12, 9, 7), 0.04), M.iron);
  b.add(shade(ell(0.1, 0.1, 0.1, 0, 0.3, 0.15, 12, 8), (x, y) => 0.08 * (y - 0.3) * 10 + (y > 0.37 ? 0.12 : 0)), M.iron);
  // a brass bill and brass eyes
  b.add(ell(0.062, 0.028, 0.075, 0, 0.285, 0.26, 9, 6), M.brass, null, 0.06, 0);
  for (const sd of [1, -1]) b.add(ell(0.024, 0.026, 0.02, sd * 0.07, 0.33, 0.22, 6, 5), M.brass, null, 0.18, 0);
  // the waterline: where it sits in the lava the iron glows hot, a ring round it (reads on the dark crust by day)
  const hotMat = ownMaterial({ ramp: 'feggs.hot', ramp2: 'feggs.hot', grain: 0.2, outline: 0, snow: 0, wet: 0, speckle: 0, lift: 0.1, sunK: 0.1, skyK: 0.1, emissive: [1.6, 0.6, 0.15], emissiveDay: 0.9, emissiveNight: 1.0, glow: 1.0, eggId: 'duck-hot' });
  b.add(new THREE.TorusGeometry(0.175, 0.03, 4, 18).rotateX(Math.PI / 2).scale(1, 1, 1.3).translate(0, 0.04, -0.005), hotMat, null, 0.1, 1);
  const duck = b.make('eggs:duck');
  duck.scale.setScalar(SC);
  const root = new THREE.Group();
  root.name = 'eggs:duck-root';
  root.add(duck);
  scene.add(root);

  const pos = new V3(home.x, lavaY(home.x, home.z), home.z);
  const it = K.interact({ id: 'eggs.duck', pos: [home.x, pos.y + 0.3, home.z], r: 1.35, label: 'Poke', promptH: 0.5, onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  const m = Moment(2.9);
  let smithRef = null;
  const st = { x: home.x, z: home.z, y: pos.y, yaw: 0 };

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, home.x, home.z, 3.5);
    if (smithRef) K.act('reach', {}, st);
  }

  /** where it bobs at world time t (and the moment's offsets) */
  function place(t) {
    const a = (t / 42) * TAU;
    st.x = home.x + Math.cos(a) * 0.22;
    st.z = home.z + Math.sin(a) * 0.22;
    const ly = lavaY(st.x, st.z);
    st.y = ly - 0.04 + 0.026 * Math.sin(t * 1.6);
    // mostly in profile to the view (its bill and tail read best side on), turning a little as it drifts
    let yaw = K.rig.azimuth * DEG + Math.PI / 2 + 0.45 * Math.sin(t * 0.21) + 0.2 * Math.sin(a);
    let pitch = 0.06 * Math.sin(t * 1.6 + 1.1), roll = 0.05 * Math.sin(t * 1.13);
    if (m.on) {
      const u = m.t;
      // pressed down, then a hop with two whole spins, a splash, a settling wobble
      st.y += -0.08 * bump(0, 0.12, 0.2, 0.3, u);
      const hop = clamp((u - 0.3) / 0.9);
      st.y += 0.34 * 4 * hop * (1 - hop);
      yaw += TAU * 2 * ease((u - 0.28) / 1.0);
      pitch += 0.25 * wobble(u - 1.2, 2.2, 3) - 0.3 * bump(0.3, 0.45, 0.7, 1.1, u);
      roll += 0.2 * wobble(u - 1.25, 1.7, 2.6);
      st.y -= 0.05 * wobble(u - 1.2, 2.4, 3.5) * (u > 1.2 ? 1 : 0);
    }
    st.yaw = yaw;
    root.position.set(st.x, st.y, st.z);
    root.rotation.set(pitch, yaw, roll, 'YXZ');
  }

  return {
    n: 1,
    id: 'duck',
    name: 'the lava duck',
    hint: 'Something small bobs on the lava by the causeway. It would love a poke.',
    where: 'on the Lava Lake, just off the causeway',
    how: 'Stand on the causeway by the little cast-iron duck and press E: it squeaks, hops and spins in a puff of steam.',
    anchor: pos,
    stand,
    standY: cw.y,
    root,
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, home.x, home.z, 3.5);
      if (smithRef) {
        smithRef.face?.(home.x, home.z);
        if (t < 0.75) smithRef.pose?.('reach', t / 0.75);
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      root.visible = K.inView(home.x, home.z, 3);
    },
    update(dt, t) {
      m.step(dt);
      root.visible = K.inView(home.x, home.z, 3);
      place(t);
      it.pos.set(st.x, st.y + 0.3, st.z);
      if (m.cross(0.25)) {
        K.found('duck');
        K.emit('duck', 'squeak', st);
      }
      if (m.cross(1.2)) {
        K.modules.lava?.bubbleAt?.(st.x, st.z, 'ring', { scale: 0.75, life: 2.2, size: 0.11 });
        K.emit('duck', 'plop', st);
      }
    },
    draw(t) {
      if (!root.visible || !m.on) return;
      const u = m.t;
      const ox = st.x, oz = st.z, oy = st.y;
      // the steam: a puff out of its back as it hops (seven puffs, rising, growing, thinning)
      for (let i = 0; i < 7; i++) {
        const b0 = 0.3 + i * 0.06;
        const age = u - b0;
        if (age < 0 || age > 1.9) continue;
        const f = age / 1.9;
        const a = rnd(i, 1, 11) * TAU;
        const r = 0.08 + 0.25 * easeOut(f);
        fx.puff(ox + Math.cos(a) * r, oy + 0.4 + 1.1 * easeOut(f) + 0.06 * i, oz + Math.sin(a) * r, 0.26 + 0.5 * f, 0, f < 0.1 ? 0.6 : f < 0.55 ? 1 : f < 0.8 ? 0.6 : 0.3, rnd(i, 2, 11), 0.4);
      }
      // lava drops flicked off as it leaves the surface, and splashed as it lands
      for (const [t0, n, sp] of [[0.32, 10, 1.3], [1.2, 12, 1.0]]) {
        const age = u - t0;
        if (age < 0 || age > 1.0) continue;
        for (let i = 0; i < n; i++) {
          const a = rnd(i, t0 * 10, 13) * TAU;
          const v = sp * (0.5 + 0.6 * rnd(i, 3, 13));
          const vy = 1.4 + 1.2 * rnd(i, 4, 13);
          const y = oy + 0.08 + vy * age - 4.9 * age * age;
          if (y < oy - 0.05) continue;
          const k = 1 - age;
          fx.spark(ox + Math.cos(a) * v * age, y, oz + Math.sin(a) * v * age, 1, 0, k > 0.5 ? '#ffd27a' : '#ff7a2a', 1.2 * k);
        }
      }
      // the squeak: a little burst of white-gold glints round its head
      if (u > 0.25 && u < 0.7) {
        const k = 1 - (u - 0.25) / 0.45;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + 0.4;
          const r = 0.2 + 0.35 * (1 - k);
          fx.spark(ox + Math.cos(a) * r, oy + 0.5 + Math.sin(a) * r * 0.6, oz - Math.cos(a) * r * 0.3, i % 2 ? 2 : 1, i % 2 ? 2 : 0, '#fff0c0', 1.3 * k);
        }
      }
    },
    restore() {},
    reset() {
      m.stop();
    },
  };
}

// ======================================================================================================
// 2. The marshmallow: a long stick pushed into the ash by the glowing crack, a marshmallow on its end over the
// glow, a little bag of them beside it. E: it toasts, catches fire, the smith blows it out: a perfect golden brown.

export function marshmallow(K) {
  const { L, scene, fx, M } = K;
  const S = L.SITES.eggMarshmallow;
  if (!S) return null;
  const crack = (L.CRACKS || []).find((c) => c.name === 'marshmallow');
  // over the crack where the ground is gentlest, within a few metres of the plan's spot (the bank steepens westwards)
  let cp = { x: S.x, z: S.z }, cdir = { x: 1, z: 0 };
  if (crack) {
    let best = Infinity;
    crack.pts.forEach((p, i) => {
      const d = Math.hypot(p[0] - S.x, p[1] - S.z);
      if (d > 1.3 || i === 0 || i === crack.pts.length - 1) return;
      const sc = (L.slopeAt ? L.slopeAt(p[0], p[1]) : 0) + d * 0.6;
      if (sc < best) {
        best = sc;
        cp = { x: p[0], z: p[1] };
        const a = crack.pts[i - 1], c = crack.pts[i + 1];
        const dl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        cdir = { x: (c[0] - a[0]) / dl, z: (c[1] - a[1]) / dl };
      }
    });
  }
  const gy = K.ground(cp.x, cp.z);
  // the stick leans across the default view (left to right on screen at az 45), so it reads long
  const R = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
  const Fw = { x: Math.SQRT1_2, z: Math.SQRT1_2 }; // towards the camera
  const base = { x: cp.x - R.x * 0.9 + Fw.x * 0.08, z: cp.z - R.z * 0.9 + Fw.z * 0.08 };
  base.y = K.ground(base.x, base.z) - 0.06;
  const tip = new V3(cp.x + R.x * 0.14, gy + 0.55, cp.z + R.z * 0.14);
  const dir = new V3(tip.x - base.x, tip.y - base.y, tip.z - base.z);
  const len = dir.length();
  dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir);
  const stickM = new THREE.Matrix4().compose(new V3(base.x, base.y, base.z), q, new V3(1, 1, 1));

  const b = new EBuilder();
  // the stick: peeled pale wood (it reads against the dark ash), a knot, a side twig
  b.add(shade(cyl(0.03, 0.042, len + 0.16, 6), (x, y) => 0.05 * Math.sin(y * 9) + 0.06), M.wood, stickM, 0.04, 1);
  b.add(cyl(0.02, 0.026, 0.2, 5).rotateZ(0.7).translate(0, 0.32, 0), M.wood, stickM, 0.04, 1);
  // a stone propping it, and a little paper bag of marshmallows beside it (towards the camera)
  b.add(blob(0.13, { detail: 1, lump: 0.25, seed: 3, squash: 0.6, flatBottom: 0.3 }), M.stone, at(base.x + R.x * 0.22, base.y + 0.07, base.z + R.z * 0.22), 0.02, 0);
  const bag = { x: base.x + Fw.x * 0.42 - R.x * 0.12, z: base.z + Fw.z * 0.42 - R.z * 0.12 };
  bag.y = K.ground(bag.x, bag.z);
  const bagM = at(bag.x, bag.y, bag.z, 0.5);
  b.add(shade(boxC(0.22, 0.24, 0.15).translate(0, 0.12, 0), (x, y) => 0.05 * Math.sin(x * 40 + y * 30) + 0.04 * (y - 0.1) * 6), M.bag, bagM, 0, 0);
  b.add(shade(boxC(0.23, 0.05, 0.1).rotateZ(0.08).translate(0.0, 0.265, -0.01), 0.06), M.bag, bagM, 0, 0);
  for (const [x, y, z, r] of [[-0.05, 0.27, 0.05, 0.3], [0.06, 0.26, 0.06, -0.4]]) b.add(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 8).rotateX(Math.PI / 2 + r).translate(x, y, z), M.bag, bagM, 0.12, 1);
  // the crack opens up under the marshmallow: a short glowing fissure in the ash, a few live coals in it
  const fissureMat = ownMaterial({ ramp: 'feggs.ember', ramp2: 'feggs.hot', grain: 0.35, mottle: 0.5, mottleScale: 9, outline: 0, snow: 0, wet: 0, speckle: 0.4, sunK: 0.2, skyK: 0.1, lift: 0.08, emissive: [1.3, 0.42, 0.1], emissiveDay: 0.55, emissiveNight: 1.0, glow: 0.8, eggId: 'fissure', heat: 0.45 });
  {
    const pos = [], col = [];
    const N = 10, HL = 0.55;
    const px = -cdir.z, pz = cdir.x;
    for (let i = 0; i < N; i++) {
      const s0 = -HL + (2 * HL * i) / N, s1 = -HL + (2 * HL * (i + 1)) / N;
      const w = (s) => 0.13 * Math.max(0.15, 1 - (s / HL) ** 2) * (1 + 0.25 * Math.sin(s * 23));
      const pt = (s, side) => {
        const x = cp.x + cdir.x * s + px * w(s) * side, z = cp.z + cdir.z * s + pz * w(s) * side;
        return [x, K.ground(x, z) + 0.012, z];
      };
      const a0 = pt(s0, -1), a1 = pt(s0, 1), b0 = pt(s1, -1), b1 = pt(s1, 1);
      const m0 = [(a0[0] + a1[0]) / 2, Math.max(a0[1], a1[1]) - 0.004, (a0[2] + a1[2]) / 2], m1 = [(b0[0] + b1[0]) / 2, Math.max(b0[1], b1[1]) - 0.004, (b0[2] + b1[2]) / 2];
      for (const [v, c] of [[a0, 0], [m0, 1], [b0, 0], [b0, 0], [m0, 1], [m1, 1], [m0, 1], [a1, 0], [m1, 1], [m1, 1], [a1, 0], [b1, 0]]) {
        pos.push(v[0], v[1], v[2]);
        col.push(0.5 + 0.08 * c - 0.04, c * 0.7, 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    b.add(g, fissureMat);
    for (let i = 0; i < 4; i++) {
      const s = (i - 1.5) * 0.18;
      const x = cp.x + cdir.x * s + px * 0.05 * (i % 2 ? 1 : -1), z = cp.z + cdir.z * s + pz * 0.05 * (i % 2 ? 1 : -1);
      b.add(blob(0.04, { detail: 0, lump: 0.3, seed: 20 + i, squash: 0.6 }), fissureMat, at(x, K.ground(x, z) + 0.02, z), 0.1, 1);
    }
  }
  const props = b.make('eggs:marshmallow');
  scene.add(props);
  K.clearAround(cp.x, cp.z, 0.8);
  K.clearAround(base.x, base.z, 0.6);
  K.clearAround(bag.x, bag.z, 0.4);

  // the marshmallow itself: its own mesh, its toast written into the vertex colours as it roasts
  const mallowMat = M.mallow || (M.mallow = ownMaterial({ ramp: 'feggs.mallow', ramp2: 'feggs.toast', grain: 0.25, snow: 0, outline: 0.85, lift: 0.05, sunK: 0.5, skyK: 0.3, wrap: 0.25 }));
  const mg = new THREE.CylinderGeometry(0.095, 0.095, 0.15, 10, 1).toNonIndexed();
  const cols = new Float32Array(mg.attributes.position.count * 3);
  mg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  mg.computeVertexNormals();
  const mallow = new THREE.Mesh(mg, mallowMat);
  mallow.name = 'eggs:marshmallow:mallow';
  mallow.position.copy(tip).addScaledVector(dir, -0.05);
  mallow.quaternion.copy(q);
  scene.add(mallow);
  setShadow(mallow, true);
  const MP = mallow.position.clone();
  function toast(k, char = 0) {
    const p = mg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      // the side towards the crack (down) toasts first; the ends stay paler
      const under = clamp(0.5 - y * 2 + 0.25);
      cols[i * 3] = 0.5 + 0.04 - char * 0.28 - 0.05 * k * under;
      cols[i * 3 + 1] = clamp(k * (0.75 + 0.25 * under));
    }
    mg.attributes.color.needsUpdate = true;
  }
  const state = { done: false, was: false };
  toast(0);
  const light = K.light({ pos: MP.clone().add(new V3(0, 0.15, 0)), radius: 1.8, color: '#ffa040', intensity: 0, flicker: 'candle' });
  const m = Moment(5.4);
  let smithRef = null;
  // the smith stands by the stick's butt, facing the marshmallow
  const stand = { x: base.x - R.x * 0.55 + Fw.x * 0.35, z: base.z - R.z * 0.55 + Fw.z * 0.35 };
  const stands = [{ x: base.x + Fw.x * 0.8, z: base.z + Fw.z * 0.8 }, { x: cp.x + R.x * 1.1 + Fw.x * 0.3, z: cp.z + R.z * 1.1 + Fw.z * 0.3 }];
  const it = K.interact({ id: 'eggs.marshmallow', pos: [MP.x, MP.y, MP.z], r: 0.8, label: 'Roast', promptH: 0.4, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, MP.x, MP.z, 3);
    if (smithRef) smithRef.face?.(MP.x, MP.z);
  }
  // the roast's colour at moment time u
  function roastAt(u) {
    if (u < 1.5) return { k: (state.done ? 1 : 0) * (1 - ease(u / 0.4)) + 0.6 * ease(u / 1.5), char: 0 };
    if (u < 2.35) return { k: 0.75, char: 0.55 * ease((u - 1.5) / 0.4) };
    return { k: 1, char: 0.55 * (1 - ease((u - 2.35) / 0.35)) };
  }
  const BLOW = 1.62;

  return {
    n: 2,
    id: 'marshmallow',
    name: 'a perfect marshmallow',
    hint: 'Someone left a snack on a stick by a glowing crack, south of the lake. It only needs a little heat.',
    where: 'by the glowing crack south of the Lava Lake',
    how: 'Press E at the marshmallow on the long stick: it toasts, catches fire, the smith blows it out, and it is a perfect golden brown.',
    anchor: MP,
    stand,
    stands,
    standY: base.y + 0.06,
    root: props,
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, MP.x, MP.z, 3);
      if (smithRef) {
        smithRef.face?.(MP.x, MP.z);
        if (t >= BLOW && t < BLOW + 1.3) smithRef.pose?.('blow', (t - BLOW) / 1.3);
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      props.visible = mallow.visible = K.inView(MP.x, MP.z, 3);
    },
    update(dt) {
      m.step(dt);
      const vis = K.inView(MP.x, MP.z, 3);
      props.visible = mallow.visible = vis;
      if (m.on) {
        const r = roastAt(m.t);
        toast(r.k, r.char);
        state.was = true;
      } else if (state.was) {
        toast(state.done ? 1 : 0);
        state.was = false;
      }
      const fire = m.on ? bump(1.5, 1.62, 2.2, 2.38, m.t) : 0;
      light.on = fire > 0.01 && vis;
      light.intensity = 1.6 * fire * (0.8 + 0.2 * Math.sin(K.t * 31));
      if (m.cross(0.05)) K.emit('marshmallow', 'roast', MP);
      if (m.cross(1.5)) K.emit('marshmallow', 'fire', MP);
      if (m.cross(BLOW) && smithRef) K.act('blow', {});
      if (m.cross(2.35)) K.emit('marshmallow', 'puff', MP);
      if (m.cross(2.9)) {
        state.done = true;
        K.found('marshmallow');
        K.emit('marshmallow', 'glint', MP);
      }
      if (m.cross(3.4) && smithRef) K.act('nod', {});
      it.label = state.done ? 'Toast again' : 'Roast';
    },
    draw(t) {
      if (!props.visible) return;
      const x = MP.x, y = MP.y, z = MP.z;
      // the crack's heat: now and then a spark rises from under the marshmallow (always, it is a warm spot)
      for (let i = 0; i < 3; i++) {
        const per = 2.6 + i * 0.7, ph = (t + i * 1.3) % per;
        if (ph > 1.2) continue;
        const k = 1 - ph / 1.2;
        fx.spark(cp.x + (rnd(Math.floor((t + i * 1.3) / per), i, 21) - 0.5) * 0.3, gy + 0.05 + ph * 0.45, cp.z + (rnd(i, Math.floor((t + i * 1.3) / per), 22) - 0.5) * 0.3, 1, 0, k > 0.6 ? '#ffb24e' : '#d4501a', 0.9 * k);
      }
      if (!m.on) {
        // the finished one keeps a faint toasty wisp now and then
        if (state.done) {
          const ph = t % 7;
          if (ph < 2.4) fx.puff(x + ph * 0.05, y + 0.12 + ph * 0.25, z - ph * 0.03, 0.06 + ph * 0.04, 0, 0.5 * (1 - ph / 2.4), 0.3, 0.3);
        }
        return;
      }
      const u = m.t;
      // roasting: heat shimmer sparks up its sides
      if (u < 1.5) {
        for (let i = 0; i < 4; i++) {
          const ph = (u * 1.6 + i * 0.25) % 1;
          fx.spark(x + (rnd(i, 5, 23) - 0.5) * 0.16, y - 0.12 + ph * 0.35, z + (rnd(i, 6, 23) - 0.5) * 0.16, 1, 0, '#ffb24e', 0.9 * (1 - ph) * ease(u / 0.4));
        }
        if (u > 0.9) fx.puff(x, y + 0.1 + (u - 0.9) * 0.5, z, 0.06 + (u - 0.9) * 0.08, 2, 0.5, 0.2, 0.2);
      }
      // on fire: a little flame licking up off it (flickering dots, yellow at the root, orange up top)
      const fire = bump(1.5, 1.62, 2.2, 2.38, u);
      if (fire > 0) {
        const n = Math.round(10 * fire);
        for (let i = 0; i < n; i++) {
          const ph = (u * 3.1 + rnd(i, 7, 24)) % 1;
          const sx = (rnd(i, 8, 24) - 0.5) * 0.13 * (1 - ph * 0.5);
          const sz = (rnd(i, 9, 24) - 0.5) * 0.13 * (1 - ph * 0.5);
          fx.spark(x + sx + Math.sin(u * 17 + i) * 0.02, y + 0.04 + ph * 0.3 * fire, z + sz, ph < 0.3 ? 2 : 1, ph < 0.4 ? 0 : 3, ph < 0.3 ? '#fff1b0' : ph < 0.65 ? '#ffb240' : '#ff6a1e', 1.6 * fire * (1 - ph * 0.6));
        }
      }
      // blown out: a puff of smoke and a scatter of sparks blown off, away from the smith
      if (u > 2.3 && u < 4.2) {
        const age = u - 2.3;
        let wx = R.x, wz = R.z;
        if (smithRef) {
          const dx = x - smithRef.pos.x, dz = z - smithRef.pos.z, d = Math.hypot(dx, dz) || 1;
          wx = dx / d;
          wz = dz / d;
        }
        for (let i = 0; i < 5; i++) {
          const a0 = age - i * 0.08;
          if (a0 < 0 || a0 > 1.7) continue;
          const f = a0 / 1.7;
          fx.puff(x + wx * (0.15 + 0.6 * easeOut(f)) + (rnd(i, 1, 25) - 0.5) * 0.2, y + 0.08 + 0.55 * easeOut(f), z + wz * (0.15 + 0.6 * easeOut(f)), 0.08 + 0.2 * f, 2, f < 0.5 ? 0.85 : f < 0.8 ? 0.5 : 0.25, rnd(i, 2, 25), 0.15);
        }
        if (age < 0.6) {
          for (let i = 0; i < 8; i++) {
            const v = 0.8 + rnd(i, 3, 26);
            const yy = y + 0.1 + (0.6 + rnd(i, 4, 26)) * age - 2 * age * age;
            fx.spark(x + wx * v * age + (rnd(i, 5, 26) - 0.5) * 0.3 * age, yy, z + wz * v * age + (rnd(i, 6, 26) - 0.5) * 0.3 * age, 1, 0, '#ff8a2e', 1.1 * (1 - age / 0.6));
          }
        }
      }
      // the reveal: a gold four-point glint on its toasty side
      if (u > 2.85 && u < 3.7) {
        const k = bump(2.85, 3.0, 3.25, 3.7, u);
        fx.spark(x - 0.05, y + 0.06, z + 0.06, k > 0.6 ? 5 : 3, 2, '#fff2b0', 1.8 * k);
        fx.spark(x - 0.05, y + 0.06, z + 0.06, 1, 0, '#ffffff', 2 * k);
      }
    },
    restore() {
      state.done = true;
      toast(1);
    },
    reset() {
      m.stop();
      state.done = false;
      toast(0);
      light.on = false;
    },
  };
}

// ======================================================================================================
// 8. The tortoise's dream: at night, keep the sleeping tortoise company on the causeway and the lava between you
// bubbles up in the shape of a little hammer, then a heart, and they pop.

export function tortoiseDream(K) {
  const { L, fx } = K;
  const S = L.SITES.eggDream;
  if (!S) return null;
  const T = L.SITES.tortoise || { x: -22.2, z: -1.0, ry: 2.1, len: 7.2 };
  const tort = () => K.modules.folk?.tortoise || null;
  // his head: from the folk's tortoise when it is there, else from the plan
  function head(out) {
    const tt = tort();
    if (tt?.nosePos) {
      try {
        const p = tt.nosePos(out);
        if (p && Number.isFinite(p.x)) return out;
      } catch {
        // (fall back to the plan's guess)
      }
    }
    const x = tt?.pos?.x ?? T.x, z = tt?.pos?.z ?? T.z, h = tt?.facing ?? T.ry ?? 2.1;
    const f = (T.len ?? 7.2) * 0.5;
    return out.set(x + Math.sin(h) * f, L.LAVA.lake.y, z + Math.cos(h) * f);
  }
  const hp = head(new V3());
  // where the dream rises: open lava between his head and the causeway spot, clear of both
  let spot = null, best = Infinity;
  for (let dz = -4; dz <= 4; dz += 0.25) for (let dx = -4; dx <= 4; dx += 0.25) {
    const x = (hp.x + S.x) / 2 + dx, z = (hp.z + S.z) / 2 + dz;
    if (L.lavaAt(x, z) === null) continue;
    // at least 1 m of lava all round
    let ok = true;
    for (let a = 0; a < TAU && ok; a += TAU / 10) if (L.lavaAt(x + Math.cos(a) * 1.05, z + Math.sin(a) * 1.05) === null) ok = false;
    if (!ok) continue;
    const dh = Math.hypot(x - hp.x, z - hp.z), ds = Math.hypot(x - S.x, z - S.z);
    const cwd = nearestOn(L.LAVA.causeway.pts, x, z).d - L.LAVA.causeway.hw;
    if (dh < 1.7 || ds < 2.2 || cwd < 1.1) continue;
    // nearer his head than the causeway spot is, and on his side of it
    const score = dh * 1.0 + ds * 0.35 + (Math.hypot(S.x - hp.x, S.z - hp.z) < Math.hypot(x - S.x, z - S.z) ? 3 : 0);
    if (score < best) {
      best = score;
      spot = { x, z };
    }
  }
  if (!spot) spot = { x: (hp.x + S.x) / 2, z: (hp.z + S.z) / 2 };
  // the lava's own dream ('dream': the hammer, then the heart, at its spot by the causeway, laid out on the screen)
  const LD = K.modules.lava?.dream || null;
  if (LD?.hammer) spot = { x: LD.hammer.x, z: LD.hammer.z };
  const ly = L.lavaAt(spot.x, spot.z) ?? L.LAVA.lake.y;
  const anchor = new V3(spot.x, ly, spot.z);
  // the two shapes, stretched along the view's depth (the 30 degree view halves it), about 1.5 m across
  const HAMMER = [[-0.5, -0.5], [-0.25, -0.55], [0, -0.55], [0.25, -0.55], [0.5, -0.5], [-0.5, -0.28], [0.5, -0.28], [-0.25, -0.3], [0.25, -0.3], [0, -0.05], [0, 0.2], [0, 0.45], [0, 0.7]];
  const HEART = [];
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * TAU;
    HEART.push([(16 * Math.sin(a) ** 3) / 26, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 26 + 0.05]);
  }
  const STRETCH = 1.7;
  const SHAPES = { hammer: HAMMER.map(([x, z]) => [x, z * STRETCH]), heart: HEART.map(([x, z]) => [x, z * STRETCH]) };
  const LIFE = LD ? 5.5 : 4.2, POP = LD ? 5.4 : LIFE * 0.82;
  const BEATS = { hammer: 0.4, heart: 0.4 + (LD?.gap ?? 4.2) };
  const m = Moment(BEATS.heart + POP + 1.2);
  const st = { still: 0, lastNight: -1, ry: -Math.PI / 4, fallback: false, day: 0 };

  function asleep() {
    const tt = tort();
    if (!tt) return true;
    const s = tt.state;
    return s === 'sleep' || s === 'stir';
  }
  function bubbles(name, delay) {
    const lava = K.modules.lava;
    if (!lava?.bubbleAt) {
      st.fallback = true;
      return;
    }
    st.fallback = false;
    // the lava's dream raises both (the heart its gap later); our own shapes one at a time
    if (LD) {
      if (name === 'hammer') lava.bubbleAt(0, 0, 'dream', { delay });
      return;
    }
    lava.bubbleAt(spot.x, spot.z, SHAPES[name], { ry: st.ry, scale: 1.0, life: LIFE, size: 0.15, delay });
  }
  function play() {
    m.start();
    st.lastNight = 1;
    st.ry = -K.rig.azimuth * DEG;
    K.emit('dream', 'dream', anchor);
  }

  return {
    n: 8,
    id: 'dream',
    name: "the tortoise's dream",
    hint: 'The old tortoise dreams at night. Keep him company on the causeway for a while.',
    where: 'the causeway by the sleeping Hearth Tortoise',
    how: 'At night (20:00 to 05:00), stand still on the causeway near the sleeping tortoise for a couple of seconds: lava bubbles rise in the shape of a little hammer, then a heart, and pop.',
    anchor,
    stand: { x: S.x, z: S.z },
    standY: L.LAVA.causeway.y,
    setup: { hour: 22 },
    m,
    play,
    at(t) {
      m.hold(t);
      st.ry = -K.rig.azimuth * DEG;
      // the lava draws the bubbles from their start time: start them t seconds ago
      if (LD) {
        if (t < BEATS.heart + LIFE + 0.2) bubbles('hammer', BEATS.hammer - t);
      } else for (const k of ['hammer', 'heart']) if (t < BEATS[k] + LIFE + 0.2) bubbles(k, BEATS[k] - t);
    },
    release() {
      m.stop();
    },
    update(dt) {
      m.step(dt);
      if (m.cross(BEATS.hammer)) bubbles('hammer', 0);
      if (m.cross(BEATS.heart)) bubbles('heart', 0);
      if (m.cross(BEATS.hammer + POP)) K.emit('dream', 'pop', anchor);
      if (m.cross(BEATS.heart + POP)) {
        K.emit('dream', 'pop', anchor);
        K.found('dream');
      }
      // the trigger: night, he sleeps, the smith stands still on the causeway near him, once a night
      const a = K.actor;
      const night = K.isNight();
      if (!night) st.lastNight = -1;
      if (!a || !night || m.on) {
        st.still = 0;
        return;
      }
      const onCw = L.pathAt ? L.pathAt(a.pos.x, a.pos.z) : null;
      const cwOk = (onCw && onCw.kind === 'causeway' && onCw.d < onCw.w + 0.4) || Math.hypot(a.pos.x - S.x, a.pos.z - S.z) < 2.6;
      const close = Math.hypot(a.pos.x - spot.x, a.pos.z - spot.z) < 7.5;
      const moving = (a.vel ? Math.hypot(a.vel.x, a.vel.z) : 0) > 0.25;
      if (cwOk && close && !moving && asleep()) st.still += dt;
      else st.still = 0;
      // once a night (the night counted from the clock: a new one after each day)
      if (st.still > 1.6 && st.lastNight !== 1) {
        st.lastNight = 1;
        play();
      }
    },
    draw(t) {
      if (!m.on || !K.inView(spot.x, spot.z, 4)) return;
      const u = m.t;
      // dreamy motes drifting up off his head while he dreams
      const hp2 = head(K.v);
      const k = bump(0, 0.8, m.dur - 1.6, m.dur, u);
      for (let i = 0; i < 6; i++) {
        const ph = (u * 0.22 + i / 6) % 1;
        const a = rnd(i, 1, 31) * TAU;
        fx.spark(hp2.x + Math.cos(a) * 0.25 + Math.sin(u * 0.9 + i) * 0.15, hp2.y + 0.3 + ph * 1.5, hp2.z + Math.sin(a) * 0.25, ph < 0.5 ? 1 : 2, ph < 0.5 ? 0 : 2, ph < 0.6 ? '#ffe7a8' : '#ffc070', 1.1 * k * (1 - ph));
      }
      // without the lava's bubbles: glowing domes of our own in the shapes, swelling and popping
      if (st.fallback) {
        const c = Math.cos(st.ry), s = Math.sin(st.ry);
        for (const name of ['hammer', 'heart']) {
          const age = u - BEATS[name];
          if (age < 0 || age > LIFE) continue;
          const sw = age < POP ? ease(age / POP) : 1 - (age - POP) / (LIFE - POP);
          for (const [px, pz] of SHAPES[name]) {
            const x = spot.x + px * c - pz * s, z = spot.z + px * s + pz * c;
            fx.spark(x, ly + 0.05 + 0.1 * sw, z, age < POP ? 2 + Math.round(sw) : 1, age < POP ? 3 : 2, age < POP ? '#ffb24e' : '#fff0c0', 1.4 * sw);
          }
        }
      }
      // each shape's pop: a ring of sparks off every bubble
      for (const name of ['hammer', 'heart']) {
        const age = u - BEATS[name] - POP;
        if (age < 0 || age > 0.7) continue;
        const c = Math.cos(st.ry), s = Math.sin(st.ry);
        const kk = 1 - age / 0.7;
        SHAPES[name].forEach(([px, pz], i) => {
          const x = spot.x + px * c - pz * s, z = spot.z + px * s + pz * c;
          const a = rnd(i, 2, 32) * TAU;
          fx.spark(x + Math.cos(a) * age * 0.4, ly + 0.08 + age * 1.1 - age * age * 1.4, z + Math.sin(a) * age * 0.4, 1, 0, kk > 0.5 ? '#ffe08a' : '#ff7a2a', 1.3 * kk);
        });
      }
    },
    restore() {},
    reset() {
      m.stop();
      st.lastNight = -1;
    },
  };
}
