import * as THREE from 'three';
import { at, cyl, boxC, blob } from '../../engine/geo.js';
import { EBuilder, ell, shade, setShadow, ease, easeOut, step, bump, wobble, rnd, clamp, TAU, DEG, framePoint } from './eggs-kit.js';
import { Moment, smithNear } from './eggs-lake.js';

// The other worlds' nods, at the Quench Pools: 3 the melting snowman (the Monastery's: the mountaineer's cream and
// teal scarf), 4 the skeleton's sauna (the Crypt's skeleton, built from the Crypt's own model code, read only), 5 the
// yeti's mitten (the Monastery's yeti fur, and one of his turnips inside).

const V3 = THREE.Vector3;
const SITE = (L, k, d) => L.SITES[k] || d;

/** a turnip about 0.25 m across (scenes/monastery/life-turnips.js, copied): its root at y 0, blend 1 on the leaves */
function turnipGeometry() {
  const body = new THREE.LatheGeometry(
    [[0, 0], [0.025, 0.012], [0.06, 0.035], [0.092, 0.07], [0.105, 0.11], [0.098, 0.15], [0.07, 0.18], [0.03, 0.195], [0, 0.198]].map(([r, y]) => new THREE.Vector2(r, y)),
    9,
  );
  const parts = [shade(body, (x, y) => (y < 0.09 ? 0.26 : 0.04), 0)];
  parts.push(shade(new THREE.ConeGeometry(0.014, 0.06, 4).rotateX(Math.PI).translate(0, -0.02, 0), 0.26, 0));
  for (let i = 0; i < 3; i++) {
    const g = new THREE.ConeGeometry(0.03, 0.15, 4).translate(0, 0.075, 0).rotateZ(0.42).rotateY((i / 3) * TAU + 0.4).translate(0, 0.19, 0);
    parts.push(shade(g, 0.05, 1));
  }
  return parts.map((g) => g.scale(1.25, 1.25, 1.25));
}

// ======================================================================================================
// 3. The melting snowman: a small snowman in a cool shady corner by the pools, the mountaineer's scarf round his
// neck, melting very slowly forever (a puddle, a drip off his nose). E: his carrot nose drops off; the smith picks it
// up and puts it back.

export function snowman(K) {
  const { L, scene, fx, M } = K;
  const S = SITE(L, 'eggSnowman', null);
  if (!S) return null;
  const gy = K.ground(S.x, S.z);
  const yaw = Math.PI / 4; // faces the default camera
  const O = { x: S.x, y: gy, z: S.z };
  const root = new THREE.Group();
  root.name = 'eggs:snowman';
  root.position.set(S.x, gy, S.z);
  root.rotation.y = yaw;
  scene.add(root);

  const b = new EBuilder();
  // the meltwater puddle round his foot (a ragged flat patch)
  {
    const n = 18;
    const g = new THREE.CircleGeometry(1, n).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 1; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const r = 0.58 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 5 + 2);
      p.setXYZ(i, Math.cos(a) * r * 1.15 + 0.08, 0.012, Math.sin(a) * r + 0.12);
    }
    b.add(g, M.puddle);
  }
  // the body: a slumped base with a melted skirt, the middle, the head (leaning a little, he is melting)
  const ball = (r, sq, seed, lump = 0.06) => blob(r, { detail: 2, lump, seed, squash: sq });
  b.add(ball(0.4, 0.28, 2, 0.1), M.snow, at(0.02, 0.04, 0.03), -0.02, 0);
  b.add(ball(0.31, 0.78, 3), M.snow, at(0, 0.24, 0), 0.0, 0);
  b.add(ball(0.22, 0.88, 5), M.snow, at(0.015, 0.56, 0.01, 0, 1, 0.02, -0.05), 0.04, 0);
  const HEAD = { x: 0.04, y: 0.84, z: 0.02 };
  b.add(ball(0.165, 0.95, 8, 0.04), M.snow, at(HEAD.x, HEAD.y, HEAD.z, 0, 1, 0.08, -0.12), 0.07, 0);
  // coal eyes, a coal smile, two coal buttons
  for (const sd of [1, -1]) b.add(boxC(0.065, 0.07, 0.045), M.snow, at(HEAD.x + sd * 0.062 - 0.01, HEAD.y + 0.05, HEAD.z + 0.145, 0, 1, 0, -0.12), -0.25, 1);
  for (let i = 0; i < 5; i++) {
    const u = (i - 2) / 2;
    b.add(boxC(0.034, 0.034, 0.03), M.snow, at(HEAD.x - 0.012 + u * 0.06, HEAD.y - 0.065 + 0.022 * u * u, HEAD.z + 0.145 - 0.012 * u * u), -0.2, 1);
  }
  for (const yy of [0.6, 0.5]) b.add(boxC(0.046, 0.046, 0.04), M.snow, at(0.015, yy, 0.21), -0.2, 1);
  // twig arms, drooping as he melts
  for (const sd of [1, -1]) {
    const rz = sd * (2.2 - (sd > 0 ? 0.25 : 0));
    b.add(new THREE.CylinderGeometry(0.018, 0.026, 0.46, 5).translate(0, 0.23, 0), M.carrot, at(sd * 0.18, 0.58, 0.02, 0, 1, 0.15, rz), -0.02, 1);
    b.add(new THREE.CylinderGeometry(0.013, 0.017, 0.14, 4).translate(0, 0.07, 0), M.carrot, at(sd * 0.42, 0.34, 0.06, 0, 1, 0.3, rz + sd * 0.6), 0.02, 1);
  }
  // the mountaineer's scarf: a chunky wrap in cream and teal stripes, a knot, a long striped end with a fringe
  {
    const N = 10, Y = 0.71, R0 = 0.155;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
      const g = new THREE.TorusGeometry(R0, 0.05, 5, 3, a1 - a0 + 0.02).rotateX(Math.PI / 2).rotateY(-a0);
      b.add(g, M.scarf, at(0.02, Y, 0.01, 0, [1, 0.85, 1]), 0.02, i % 2);
    }
    b.add(new THREE.TorusGeometry(R0 + 0.02, 0.035, 4, 14).rotateX(Math.PI / 2), M.scarf, at(0.02, Y - 0.045, 0.01), -0.04, 1);
    b.add(ell(0.055, 0.05, 0.04, 0.1, Y - 0.02, 0.15, 8, 6), M.scarf, null, 0.03, 0);
    // the end: three pieces down his front, each a cream and a teal stripe, a fringe at the bottom
    for (let i = 0; i < 3; i++) {
      const y0 = Y - 0.07 - i * 0.1;
      const z = 0.2 + i * 0.02 - (i === 2 ? 0.0 : 0);
      b.add(boxC(0.085, 0.05, 0.028), M.scarf, at(0.11 + i * 0.006, y0, z, 0, 1, -0.12 - i * 0.04, -0.06), 0.02, 0);
      b.add(boxC(0.085, 0.048, 0.028), M.scarf, at(0.112 + i * 0.006, y0 - 0.05, z + 0.005, 0, 1, -0.12 - i * 0.04, -0.06), 0, 1);
    }
    for (const fx2 of [-0.026, 0, 0.026]) b.add(boxC(0.014, 0.04, 0.014), M.scarf, at(0.126 + fx2, Y - 0.39, 0.268), -0.03, 0);
  }
  const body = b.make('eggs:snowman:body');
  root.add(body);
  K.clearAround(S.x, S.z, 0.85);
  // the carrot nose: its own mesh (it falls off)
  const nb = new EBuilder();
  nb.add(new THREE.ConeGeometry(0.036, 0.17, 7).rotateX(Math.PI / 2).translate(0, 0, 0.085), M.carrot, null, 0.04, 0);
  for (const zz of [0.04, 0.09]) nb.add(new THREE.TorusGeometry(0.03 - zz * 0.15, 0.006, 3, 8).translate(0, 0, zz), M.carrot, null, -0.12, 0);
  const nose = nb.make('eggs:snowman:nose');
  const noseHeld = nb.make('eggs:snowman:nose-held');
  scene.add(nose, noseHeld);
  noseHeld.matrixAutoUpdate = false;
  noseHeld.visible = false;

  // the nose on his face (local), its tip; where it lands in the puddle
  const NOSE = { x: HEAD.x - 0.01, y: HEAD.y + 0.0, z: HEAD.z + 0.15, pitch: 0.2 };
  const LAND = { x: 0.24, y: 0.035, z: 0.42 };
  const tmp = new V3(), tmp2 = new V3();
  const W = (lx, ly, lz, out = tmp) => framePoint(O, yaw, lx, ly, lz, out);
  const noseOnFace = W(NOSE.x, NOSE.y, NOSE.z, new V3());
  const noseOnGround = W(LAND.x, LAND.y, LAND.z, new V3());
  // beside him on the screen's left (the bath hut stands to the south-east, between him and the default camera)
  const stand = W(-1.05, 0, 0.45, new V3());
  const stands = [W(1.05, 0, 0.5, new V3()), W(0, 0, 1.2, new V3())];
  const it = K.interact({ id: 'eggs.snowman', pos: [noseOnFace.x, gy + 0.5, noseOnFace.z], r: 0.55, label: 'Boop', promptH: 1.1, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  const m = Moment(5.6);
  let smithRef = null;
  const held = new THREE.Matrix4();
  const item = {
    kind: 'carrot',
    draw(hm, hero) {
      // in his right fist, pointing out of it
      const bi = hero?.bones?.held;
      const bb = bi !== undefined ? hero.rig.bones[bi] : null;
      held.makeTranslation(bb ? bb.bx : 0, bb ? bb.by : 0, bb ? bb.bz + 0.02 : 0);
      noseHeld.matrix.copy(hm).multiply(held).multiply(new THREE.Matrix4().makeRotationX(-0.6));
      noseHeld.matrixWorldNeedsUpdate = true;
      noseHeld.visible = true;
      st.inHand = true;
    },
  };
  const st = { inHand: false, gone: false };
  // the beats (seconds into the moment)
  const B = { drop: 0.15, land: 0.62, pick: 0.75, take: 0.75 + 0.55, reach: 3.85, back: 4.2, self: 2.0 };

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, S.x, S.z, 3.5);
    if (smithRef) smithRef.face?.(S.x, S.z);
  }
  /** where the nose is at moment time u (null: in the smith's hand) */
  function nosePose(u) {
    const back = smithRef ? B.back : B.self + 0.5;
    if (!m.on || u >= back) {
      // on his face, a little boing when it comes back
      const k = m.on ? wobble(u - back, 3, 4) : 0;
      return { p: noseOnFace, pitch: NOSE.pitch + 0.25 * k, roll: 0, yaw: 0 };
    }
    if (u < B.drop) return { p: noseOnFace, pitch: NOSE.pitch - 0.3 * (u / B.drop), roll: 0, yaw: 0 };
    if (u < B.land) {
      const f = (u - B.drop) / (B.land - B.drop);
      const lx = NOSE.x + (LAND.x - NOSE.x) * f, lz = NOSE.z + (LAND.z - NOSE.z) * f;
      const ly = NOSE.y + (LAND.y - NOSE.y) * f + 0.12 * Math.sin(f * Math.PI) * (1 - f);
      return { p: W(lx, ly, lz, tmp2), pitch: NOSE.pitch + f * 2.6, roll: f * 1.2, yaw: 0 };
    }
    if (smithRef && u >= B.take) return null;
    if (!smithRef && u >= B.self) {
      // no one to help: it hops back up by itself
      const f = clamp((u - B.self) / 0.5);
      const lx = LAND.x + (NOSE.x - LAND.x) * f, lz = LAND.z + (NOSE.z - LAND.z) * f;
      const ly = LAND.y + (NOSE.y - LAND.y) * f + 0.35 * Math.sin(f * Math.PI);
      return { p: W(lx, ly, lz, tmp2), pitch: NOSE.pitch + 2.6 * (1 - f) + TAU * f, roll: 1.2 * (1 - f), yaw: 0 };
    }
    // lying in the puddle, a little bounce as it lands
    const k = wobble(u - B.land, 2.5, 6);
    return { p: noseOnGround, pitch: NOSE.pitch + 2.6 + 0.2 * k, roll: 1.2, yaw: 0 };
  }

  return {
    n: 3,
    id: 'snowman',
    name: 'the melting snowman',
    hint: 'A visitor from the snowy mountains is losing his cool in a shady corner by the pools.',
    where: 'a shady corner of the Quench Pools terrace, against the back wall',
    how: 'Press E at the little snowman in the mountaineer\'s scarf: his carrot nose drops off, and the smith picks it up and puts it back.',
    anchor: noseOnFace,
    stand,
    stands,
    root,
    roots: [nose],
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, S.x, S.z, 3.5);
      const s = smithRef;
      if (!s) return;
      s.face?.(S.x, S.z);
      if (t >= B.pick && t < B.reach) s.pose?.('pickup', (t - B.pick) / 3.1, { at: noseOnGround, item, keep: true });
      else if (t >= B.reach && t < B.reach + 0.75) {
        s.pose?.('reach', (t - B.reach) / 0.75);
        if (t < B.back) s.hold?.(item);
      } else s.release?.();
    },
    release() {
      m.stop();
      smithRef?.hold?.(null);
    },
    cull() {
      const vis = K.inView(S.x, S.z, 3);
      root.visible = vis;
      nose.visible = vis && !!nosePose(m.t);
    },
    update(dt, t) {
      m.step(dt);
      const vis = K.inView(S.x, S.z, 3);
      root.visible = vis;
      // he sags and recovers very slowly (melting, forever)
      body.scale.set(1 + 0.012 * Math.sin(t * 0.21), 1 - 0.018 * Math.sin(t * 0.21), 1 + 0.012 * Math.sin(t * 0.21));
      noseHeld.visible = false;
      st.inHand = false;
      const np = nosePose(m.t);
      nose.visible = vis && !!np;
      if (np) {
        nose.position.copy(np.p);
        nose.rotation.set(np.pitch, yaw + np.yaw, np.roll, 'YXZ');
      }
      if (m.cross(B.drop)) K.emit('snowman', 'boop', noseOnFace);
      if (m.cross(B.land)) K.emit('snowman', 'plop', noseOnGround);
      if (smithRef) {
        if (m.cross(B.pick)) K.act('pickup', { at: noseOnGround, item, keep: true }, noseOnGround);
        if (m.cross(B.reach)) K.act('reach', {}, noseOnFace);
        if (m.cross(B.back)) {
          smithRef.hold?.(null);
          K.emit('snowman', 'boing', noseOnFace);
          K.found('snowman');
        }
      } else if (m.cross(B.self + 0.5)) {
        K.emit('snowman', 'boing', noseOnFace);
        K.found('snowman');
      }
    },
    draw(t) {
      if (!root.visible) return;
      // the drip off the end of his nose: a bead swells for two seconds, falls, a tiny ring in the puddle
      const np = nosePose(m.t);
      if (np && np.p === noseOnFace) {
        const per = 2.9, ph = t % per;
        const tipL = W(NOSE.x, NOSE.y - 0.035, NOSE.z + 0.16, tmp2);
        if (ph < 2.2) {
          if (ph > 0.4) fx.drop(tipL.x, tipL.y - 0.01 * (ph / 2.2), tipL.z, ph > 1.5 ? 2 : 1, 0, '#c4dbe6');
        } else if (ph < 2.55) {
          const f = (ph - 2.2) / 0.35;
          fx.drop(tipL.x, tipL.y - (tipL.y - gy - 0.02) * f * f, tipL.z, 1, 1, '#c4dbe6');
        } else {
          const f = (ph - 2.55) / 0.35;
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * TAU + 0.3;
            fx.drop(tipL.x + Math.cos(a) * 0.1 * f, gy + 0.02, tipL.z + Math.sin(a) * 0.06 * f, 1, 0, '#9fc0cf');
          }
        }
      }
      // meltwater trickling down his base now and then
      for (let i = 0; i < 3; i++) {
        const per = 5 + i * 1.7, ph = (t + i * 2.3) % per;
        if (ph > 1.6) continue;
        const a = rnd(Math.floor((t + i * 2.3) / per), i, 41) * 2.4 - 1.2 + yaw;
        const f = ph / 1.6;
        const r = 0.24 + 0.14 * f;
        fx.drop(S.x + Math.sin(a) * r, gy + 0.4 - 0.34 * f, S.z + Math.cos(a) * r, 1, 0, '#b8d0dc');
      }
      // a wisp of melt-steam off his head now and then (it is warm here)
      const ph = t % 6.5;
      if (ph < 2.6) {
        const top = W(HEAD.x, HEAD.y + 0.18, HEAD.z, tmp2);
        const f = ph / 2.6;
        fx.puff(top.x + f * 0.15, top.y + f * 0.6, top.z - f * 0.1, 0.07 + 0.12 * f, 0, f < 0.2 ? 0.5 : f < 0.6 ? 0.75 : 0.35, 0.7, 0);
      }
      if (!m.on) return;
      const u = m.t;
      // the splash where the nose lands
      if (u > B.land && u < B.land + 0.45) {
        const f = (u - B.land) / 0.45;
        for (let i = 0; i < 7; i++) {
          const a = rnd(i, 1, 42) * TAU;
          fx.drop(noseOnGround.x + Math.cos(a) * 0.2 * f, gy + 0.03 + 0.35 * f - 0.6 * f * f, noseOnGround.z + Math.sin(a) * 0.2 * f, 1, 0, '#c4dbe6');
        }
      }
      // back on: a few white glints round his face
      const back = smithRef ? B.back : B.self + 0.5;
      if (u > back && u < back + 0.8) {
        const k = 1 - (u - back) / 0.8;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          const r = 0.22 + 0.25 * (1 - k);
          fx.spark(noseOnFace.x + Math.cos(a) * r, noseOnFace.y + 0.05 + Math.sin(a) * r * 0.7, noseOnFace.z - Math.cos(a) * r * 0.4, i % 2 ? 1 : 2, i % 2 ? 0 : 2, '#f4fbff', 1.2 * k);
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
// 4. The skeleton's sauna: the Crypt's skeleton (scenes/crypt/hero-skeleton.js, its own model, read only) sat on a
// little bench in the steam baths' hut doorway, a towel round his neck and his candle on his head, steaming. E: he
// gives a thumbs up and his skull pops up a little and settles.

export async function sauna(K) {
  const { L, scene, fx, M, world } = K;
  // the hut's own seat when buildings gives it (its threshold, a bucket and a towel of its own); else a bench of ours
  const hutSeat = K.modules.buildings?.anchors?.sauna || K.modules.buildings?.sauna || null;
  const door = hutSeat || SITE(L, 'eggSauna', null) || SITE(L, 'bathDoor', null);
  const hut = SITE(L, 'bathHut', { ry: -0.42 });
  if (!door) return null;
  const ry = door.ry ?? hut.ry ?? 0;
  const out = { x: Math.sin(ry), z: Math.cos(ry) };
  const side = { x: Math.cos(ry), z: -Math.sin(ry) };
  // the bench a step out from the door; he sits on its middle, facing out of the hut
  // (on the threshold his hips sit a hand out from its back, so his feet clear its front edge)
  const C = hutSeat ? { x: door.x + out.x * 0.1, z: door.z + out.z * 0.1 } : { x: door.x + out.x * 0.55, z: door.z + out.z * 0.55 };
  C.y = K.ground(C.x, C.z);
  const SEAT = hutSeat ? Math.max(0.2, Math.min(0.5, hutSeat.y - C.y)) : 0.29;

  const b = new EBuilder();
  const benchM = at(C.x, C.y, C.z, ry);
  if (!hutSeat) {
  // a low slatted sauna bench: two legs, three slats
  for (const lx of [-0.5, 0.5]) b.add(boxC(0.08, SEAT - 0.04, 0.34).translate(0, (SEAT - 0.04) / 2, 0), M.wood, new THREE.Matrix4().multiplyMatrices(benchM, at(lx, 0, -0.04)), -0.04, 0);
  for (const lz of [-0.16, -0.04, 0.08]) b.add(shade(boxC(1.2, 0.04, 0.1).translate(0, SEAT - 0.02, lz), (x) => 0.04 * Math.sin(x * 13 + lz * 50)), M.wood, benchM, 0.02, 1);
  // a wooden bucket with a ladle beside him, and a folded towel on the bench's end
  const BK = { x: C.x + side.x * 0.85 - out.x * 0.05, z: C.z + side.z * 0.85 - out.z * 0.05 };
  BK.y = K.ground(BK.x, BK.z);
  const bucketM = at(BK.x, BK.y, BK.z, ry + 0.4);
  b.add(shade(new THREE.CylinderGeometry(0.16, 0.13, 0.26, 10, 1, true).translate(0, 0.13, 0), (x, y, z) => 0.05 * Math.sin(Math.atan2(z, x) * 9)), M.wood, bucketM, 0.02, 1);
  b.add(new THREE.CircleGeometry(0.15, 10).rotateX(-Math.PI / 2).translate(0, 0.2, 0), M.puddle, bucketM);
  for (const yy of [0.04, 0.2]) b.add(new THREE.TorusGeometry(0.15 - yy * 0.1, 0.012, 3, 12).rotateX(Math.PI / 2).translate(0, yy, 0), M.brass, bucketM, -0.06, 0);
  b.add(new THREE.CylinderGeometry(0.012, 0.014, 0.5, 5).rotateZ(0.6).translate(0.12, 0.38, 0), M.wood, bucketM, 0.05, 1);
  b.add(ell(0.05, 0.03, 0.05, -0.02, 0.18, 0), M.wood, bucketM, 0.03, 1);
  b.add(shade(boxC(0.3, 0.07, 0.22).translate(0, SEAT + 0.035, -0.04), (x, y) => 0.06 * Math.sign(y - SEAT - 0.04)), M.towel, new THREE.Matrix4().multiplyMatrices(benchM, at(-0.42, 0, 0, 0.2)), 0, 0);
  b.add(boxC(0.3, 0.02, 0.06).translate(0, SEAT + 0.07, 0.02), M.towel, new THREE.Matrix4().multiplyMatrices(benchM, at(-0.42, 0, 0, 0.2)), 0, 1);
  }
  const props = b.make('eggs:sauna');
  scene.add(props);
  K.clearAround(C.x, C.z, 1.3);

  // ---- the skeleton: the Crypt's own hero, never played: posed here every frame ----
  let hero = null;
  try {
    const mod = await import('../crypt/hero-skeleton.js');
    // his own context: no plan (no water to wade, no snow to settle), no controls, no lightables
    hero = mod.build({ ...K.ctx, layout: null, controls: null, lightables: null });
  } catch (e) {
    console.error('[eggs] the Crypt\'s skeleton failed to build:', e);
    hero = null;
  }
  if (!hero) return null;
  const R = hero.rig, Bn = hero.bones;
  hero.place(C.x, C.z, ry);
  // the hips' drop in bind metres: the hip joint 4 cm over the seat (the group stands on whatever is under C)
  const HIPS = (C.y + SEAT + 0.04 - hero.pos.y) / 1.08 - 0.5;
  hero.pose('idle', 0.3);
  const candle = hero.light('candle');
  if (candle) candle.base = 2.4;

  // the towel round his neck: off-white with a red stripe, drawn on the chest bone
  const tb = new EBuilder();
  {
    const NY = 1.025;
    tb.add(shade(new THREE.TorusGeometry(0.13, 0.055, 5, 14).rotateX(Math.PI / 2 + 0.1).scale(1, 1, 0.9).translate(0, NY, -0.005), (x, y) => 0.05 * Math.sign(y - NY)), M.towel, null, 0, 0);
    // the two ends down his front
    for (const sd of [1, -1]) {
      tb.add(shade(boxC(0.1, 0.24, 0.035).translate(0, -0.12, 0), (x, y) => (y < -0.17 && y > -0.205 ? 0 : 0.02)), M.towel, at(sd * 0.085, NY - 0.02, 0.12, 0, 1, -0.18, sd * 0.1), 0, 0);
      tb.add(boxC(0.102, 0.03, 0.037).translate(0, -0.19, 0), M.towel, at(sd * 0.085, NY - 0.02, 0.12, 0, 1, -0.18, sd * 0.1), 0, 1);
    }
  }
  const towel = tb.make('eggs:sauna:towel');
  towel.matrixAutoUpdate = false;
  scene.add(towel);
  const KM = new THREE.Matrix4();
  const chestM = () => KM.fromArray(R.K, Bn.chest * 16);

  // the seated pose, laid over what his own pose code put in the buffer, every draw (R.apply is his rig's skinning)
  const m = Moment(2.8);
  const pz = { k: 0, t: 0 };
  const apply0 = R.apply.bind(R);
  const scaleOut = (P, bi) => {
    if (bi === undefined) return;
    P.zero(bi);
    P.s(bi, 0.001, 0.001, 0.001);
  };
  R.apply = (P) => {
    const t = pz.t;
    const br = Math.sin(t * 1.3);
    // sat on the bench, leaning back on the door post, at ease
    P.zero(Bn.hips);
    P.t(Bn.hips, 0, HIPS + 0.004 * br, -0.03);
    P.r(Bn.hips, -0.12, 0, 0);
    for (const [S, sd] of [['L', 1], ['R', -1]]) {
      P.zero(Bn['thigh' + S]);
      P.r(Bn['thigh' + S], -1.42, sd * 0.16, 0);
      P.zero(Bn['shin' + S]);
      P.r(Bn['shin' + S], 1.48 + (sd > 0 ? 0.06 : -0.08), 0, 0);
      P.zero(Bn['foot' + S]);
      P.r(Bn['foot' + S], 0.08, sd * 0.25, 0);
    }
    P.r(Bn.chest, 0.04 + 0.015 * br, 0, 0);
    P.r(Bn.head, -0.16 + 0.03 * Math.sin(t * 0.37), 0.18 * Math.sin(t * 0.23), 0.06);
    // the left arm on his knee; the right on his other knee, or up in a thumbs up
    P.zero(Bn.armL);
    P.r(Bn.armL, -0.62, 0, 0.14);
    P.zero(Bn.foreL);
    P.r(Bn.foreL, -0.72, 0, 0);
    P.zero(Bn.handL);
    P.r(Bn.handL, 0.2, 0, 0);
    const k = pz.k;
    const u = m.on ? m.t : 0;
    P.zero(Bn.armR);
    P.r(Bn.armR, -0.62 + (-0.62 - 0.3 * wobble(u - 0.45, 2.2, 5)) * k, 0, -0.14 - 0.36 * k);
    P.zero(Bn.foreR);
    P.r(Bn.foreR, -0.72 - 0.95 * k, 0, 0);
    P.zero(Bn.handR);
    P.r(Bn.handR, 0.2 - 0.25 * k, -0.6 * k, 0);
    // the skull pops up off his neck and drops back with a bounce
    const pop = m.on ? 0.16 * bump(0.5, 0.62, 0.66, 0.92, u) + 0.035 * Math.max(0, wobble(u - 0.92, 3.5, 5)) : 0;
    P.t(Bn.head, 0, pop, 0);
    if (Bn.jaw !== undefined) P.r(Bn.jaw, (m.on ? 0.28 * bump(0.45, 0.55, 1.2, 1.5, u) * (0.6 + 0.4 * Math.abs(Math.sin(u * 14))) : 0.05 + 0.04 * Math.max(0, Math.sin(t * 0.8))), 0, 0);
    // what he leaves outside the sauna: the broom, the bell rope, the scarf's tails (the towel covers the rest)
    for (const n of ['broom', 'rope', 'scarfA', 'scarfB']) scaleOut(P, Bn[n]);
    apply0(P);
  };

  const anchor = new V3(C.x, C.y + 1.0, C.z);
  // the smith stands at the hut's front, west of the bench (the pool is close in front)
  const stand = { x: C.x - out.x * 0.05 - side.x * 1.45, z: C.z - out.z * 0.05 - side.z * 1.45 };
  const stands = [{ x: C.x + out.x * 0.45 + side.x * 1.15, z: C.z + out.z * 0.45 + side.z * 1.15 }, { x: C.x + out.x * 0.9 + side.x * 0.8, z: C.z + out.z * 0.9 + side.z * 0.8 }];
  const it = K.interact({ id: 'eggs.sauna', pos: [C.x, C.y + 0.6, C.z], r: 0.75, label: 'Say hello', promptH: 1.6, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  let smithRef = null;
  let shown = true;
  const tmp = new V3();

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, C.x, C.z, 4);
    if (smithRef) K.act('wave', {}, anchor);
  }

  return {
    n: 4,
    id: 'sauna',
    name: "the skeleton's sauna",
    hint: 'An old friend from the crypt is enjoying the steam baths. Say hello at the door.',
    where: 'the steam baths\' hut doorway at the Quench Pools',
    how: 'Press E at the skeleton resting on the bench by the steam baths\' door: he gives you a thumbs up and his skull pops up a little.',
    anchor,
    stand,
    stands,
    root: props,
    roots: [towel, ...R.meshes.map((x) => x.mesh)],
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, C.x, C.z, 4);
      if (smithRef) {
        smithRef.face?.(C.x, C.z);
        smithRef.pose?.('wave', clamp(t / 1.6));
      }
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(C.x, C.z, 3);
      if (vis !== shown) {
        shown = vis;
        hero.show(vis);
        props.visible = towel.visible = vis;
      }
    },
    update(dt, t) {
      m.step(dt);
      const vis = K.inView(C.x, C.z, 3);
      if (vis !== shown) {
        shown = vis;
        hero.show(vis);
        props.visible = towel.visible = vis;
      }
      pz.t = t;
      const want = m.on ? bump(0, 0.35, 1.9, 2.5, m.t) : 0;
      pz.k = want;
      if (vis) hero.update(dt);
      if (m.cross(0.55)) {
        K.emit('sauna', 'clack', anchor);
        K.found('sauna');
      }
    },
    draw(t) {
      if (!shown) return;
      hero.draw();
      towel.matrix.copy(R.group.matrixWorld).multiply(chestM());
      towel.matrixWorldNeedsUpdate = true;
      // steam: off his bones and the towel, out of the doorway behind him, off the bucket
      const head = R.worldPoint(Bn.head, 0, 1.3, 0, tmp);
      const hx = head.x, hy = head.y, hz = head.z;
      for (let i = 0; i < 9; i++) {
        const per = 3.4, life = 3.0;
        const off = (i / 9) * per;
        const cyc = Math.floor((t + off) / per);
        const age = (t + off) % per;
        if (age > life) continue;
        const f = age / life;
        const src = i % 3;
        const r1 = rnd(cyc, i, 51), r2 = rnd(i, cyc, 52);
        let x, y, z, s0;
        if (src === 0) {
          // off his shoulders and ribs
          x = C.x + (r1 - 0.5) * 0.45; y = C.y + 0.75 + r2 * 0.35; z = C.z + (r2 - 0.5) * 0.3; s0 = 0.12;
        } else if (src === 1) {
          // the doorway behind him
          x = door.x + side.x * (r1 - 0.5) * 0.9 - out.x * 0.1; y = C.y + 0.4 + r2 * 1.2; z = door.z + side.z * (r1 - 0.5) * 0.9 - out.z * 0.1; s0 = 0.2;
        } else {
          if (hutSeat) continue;
          x = BK.x + (r1 - 0.5) * 0.15; y = BK.y + 0.25; z = BK.z + (r2 - 0.5) * 0.15; s0 = 0.08;
        }
        fx.puff(x + f * 0.25, y + f * 1.1, z - f * 0.1, s0 + 0.3 * f, 0, f < 0.12 ? 0.5 : f < 0.55 ? 0.85 : f < 0.8 ? 0.5 : 0.25, r1, 0.1);
      }
      if (!m.on) return;
      const u = m.t;
      // the pop: a puff of steam out of his neck, and a clack of glints
      if (u > 0.5 && u < 2.2) {
        for (let i = 0; i < 5; i++) {
          const age = u - 0.5 - i * 0.05;
          if (age < 0 || age > 1.5) continue;
          const f = age / 1.5;
          const a = (i / 5) * TAU;
          fx.puff(hx + Math.cos(a) * (0.1 + 0.3 * f), hy - 0.18 + 0.9 * easeOut(f), hz + Math.sin(a) * (0.1 + 0.3 * f), 0.12 + 0.3 * f, 0, f < 0.5 ? 1 : f < 0.8 ? 0.6 : 0.3, rnd(i, 3, 53), 0.15);
        }
      }
      if (u > 0.55 && u < 1.1) {
        const k = 1 - (u - 0.55) / 0.55;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + 0.5;
          const r = 0.25 + 0.3 * (1 - k);
          fx.spark(hx + Math.cos(a) * r, hy + 0.1 + Math.sin(a) * r * 0.6, hz - Math.cos(a) * r * 0.3, i % 2 ? 1 : 2, i % 2 ? 0 : 2, '#fff4d6', 1.3 * k);
        }
      }
    },
    restore() {},
    reset() {
      m.stop();
    },
    hero,
  };
}

// ======================================================================================================
// 5. The yeti's mitten: a giant shaggy white-grey mitten hung up to dry on a line by the Quench Forge (pegged by its
// fingertips, the cuff open at the bottom), dripping; a little sock beside it for scale. E: it swings and a turnip
// falls out of the cuff.

export function mitten(K) {
  const { L, scene, fx, M } = K;
  const S = SITE(L, 'eggMitten', null);
  if (!S) return null;
  const ry = S.ry ?? 0;
  const gy = K.ground(S.x, S.z);
  const O = { x: S.x, y: gy, z: S.z };
  const W = (lx, ly, lz, out = new V3()) => framePoint(O, ry, lx, ly, lz, out);
  const POST = 1.3, TOP = 1.78, SAG = 0.16;
  const ropeY = (lx) => TOP - 0.06 - SAG * (1 - (lx / POST) ** 2);
  const MX = -0.15; // where the mitten hangs along the line

  // ---- the line: two posts, a sagging rope ----
  const b = new EBuilder();
  for (const lx of [-POST, POST]) {
    const ly = K.ground(W(lx, 0, 0).x, W(lx, 0, 0).z) - gy;
    b.add(cyl(0.05, 0.06, TOP - ly + 0.06, 6), M.wood, at(lx, ly - 0.06, 0), 0, 0);
    b.add(boxC(0.18, 0.05, 0.05), M.wood, at(lx, TOP - 0.06, 0), 0.03, 0);
    b.add(blob(0.13, { detail: 1, lump: 0.3, seed: lx > 0 ? 4 : 7, squash: 0.5, flatBottom: 0.3 }), M.stone, at(lx + 0.08, ly + 0.03, 0.05), 0, 0);
  }
  {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const lx = -POST + (2 * POST * i) / 16;
      pts.push(new V3(lx, ropeY(lx), 0));
    }
    b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.02, 4, false), M.rope, null, 0, 0);
  }
  // the little sock (the smith's, for scale), pegged further along
  {
    const sx = 0.78, sy = ropeY(sx);
    b.add(shade(boxC(0.1, 0.24, 0.07).translate(0, -0.12, 0), (x, y) => (y > -0.06 ? 0.12 : 0)), M.rope, at(sx, sy, 0, 0, 1, 0, 0.05), 0, 1);
    b.add(shade(boxC(0.17, 0.08, 0.075).translate(0.04, -0.26, 0), 0), M.rope, at(sx, sy, 0, 0, 1, 0, 0.05), 0, 1);
    b.add(boxC(0.03, 0.07, 0.04), M.wood, at(sx, sy + 0.01, 0.0), 0.08, 1);
  }
  // the wet patch under the mitten
  {
    const g = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 1; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const r = 0.36 + 0.06 * Math.sin(a * 3) + 0.04 * Math.sin(a * 5 + 1);
      p.setXYZ(i, MX + Math.cos(a) * r * 1.2, 0.014, Math.sin(a) * r + 0.06);
    }
    b.add(g, M.puddle);
  }
  for (const lx of [-POST, MX, POST]) {
    const p = W(lx, 0, 0);
    K.clearAround(p.x, p.z, 0.6);
  }
  const line = b.make('eggs:mitten:line');
  line.position.set(O.x, gy, O.z);
  line.rotation.y = ry;
  scene.add(line);

  // ---- the mitten: hangs from the line (its pivot), fingertips up, cuff down. The Monastery yeti's fur: dark under-fur
  // cores under a shaggy run of wet locks hanging down (lit roots, darker tips), so its outline is ragged; a thumb
  // standing out to one side with a gap, and a cuff band of denser, deeper fur at the open end ----
  const mb = new EBuilder();
  {
    const HAND = { rx: 0.27, ry: 0.35, rz: 0.12, y: -0.37 };
    const THUMB = { x: 0.33, y: -0.36, len: 0.2, r: 0.085, tilt: -0.62 };
    const CUFF = { y: -0.8, rx: 0.3, ry: 0.14, rz: 0.15 };
    // a pale solid body (so the mitten reads as one shape), the cuff a band of the deep fur
    mb.add(shade(ell(HAND.rx, HAND.ry, HAND.rz, 0, HAND.y, 0, 16, 12), (x, y, z) => 0.06 + 0.08 * ((y - HAND.y) / HAND.ry) + 0.03 * Math.sign(z), 0), M.fur);
    mb.add(shade(ell(THUMB.r, THUMB.len * 0.62, THUMB.r * 0.95, 0, 0, 0, 10, 8), (x, y) => 0.08 + 0.1 * y * 5, 0), M.fur, at(THUMB.x, THUMB.y, 0.01, 0, 1, 0, THUMB.tilt));
    mb.add(shade(ell(CUFF.rx, CUFF.ry, CUFF.rz, 0, CUFF.y, 0, 16, 7), (x, y) => -0.02 + 0.06 * ((y - CUFF.y) / CUFF.ry), 1), M.fur);
    // the locks: little cones hanging down off the outline (the hand's sides and top, the thumb), a few on the faces
    let i = 0;
    const lock = (x, y, z, len, r, lit, deep, out = 0) => {
      const g = new THREE.ConeGeometry(r, len, 4).rotateX(Math.PI).translate(0, -len * 0.45, 0);
      mb.add(g, M.fur, at(x, y, z, rnd(i, 9, 60) * TAU, 1, (rnd(i, 7, 60) - 0.5) * 0.3, out + (rnd(i, 8, 60) - 0.5) * 0.3), lit, deep);
      i++;
    };
    for (let row = 0; row < 10; row++) {
      const v = -0.98 + row * 0.2;
      const yy = HAND.y - v * HAND.ry * 0.96;
      const w = Math.sqrt(Math.max(0, 1 - v * v));
      // the two sides (the outline people see), tufts leaning out
      for (const sd of [1, -1]) {
        if (sd > 0 && v > -0.3 && v < 0.5) continue; // (the thumb is there)
        lock(sd * (HAND.rx * w + 0.01), yy, 0, 0.12 + 0.05 * rnd(i, 4, 61), 0.05, 0.08 - 0.05 * (row / 9), rnd(i, 5, 61) < 0.25 ? 1 : 0, sd * 0.35);
      }
      // a few on each face, as pale as the body
      for (let k = 0; k < 3; k++) {
        const x = (k - 1) * HAND.rx * w * 0.55;
        for (const sz of [1, -1]) lock(x, yy - 0.03, sz * HAND.rz * Math.sqrt(Math.max(0, w * w - (x / HAND.rx) ** 2)) * 0.98, 0.08, 0.04, 0.07, 0);
      }
    }
    // across the fingertips
    for (let k = 0; k < 6; k++) {
      const x = (k / 5 - 0.5) * HAND.rx * 1.2;
      lock(x, HAND.y + HAND.ry * 0.95, (k % 2 ? 0.03 : -0.03), 0.1, 0.045, 0.12, 0);
    }
    // round the thumb
    for (let k = 0; k < 6; k++) {
      const u = k / 5;
      const sn = Math.sin(THUMB.tilt), c = Math.cos(THUMB.tilt);
      const ly = (u - 0.4) * THUMB.len * 1.1;
      lock(THUMB.x - ly * sn + 0.06, THUMB.y + ly * c, 0, 0.1, 0.04, 0.1 - 0.05 * u, 0, 0.4);
    }
    // the cuff: dense deep locks, and a ragged hem of long ones off the open end
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * TAU + row * 0.2;
        lock(Math.cos(a) * CUFF.rx * 1.02, CUFF.y + 0.06 - row * 0.09, Math.sin(a) * CUFF.rz * 1.05, 0.1, 0.045, -0.04 + 0.05 * Math.sin(a + 0.6), 1);
      }
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      lock(Math.cos(a) * CUFF.rx * 0.95, CUFF.y - CUFF.ry + 0.03, Math.sin(a) * CUFF.rz, 0.13 + 0.06 * rnd(k, 1, 63), 0.04, -0.02 + 0.05 * Math.sin(a), 1);
    }
    // the dark opening, seen from below, and two wooden pegs on the line
    mb.add(new THREE.CircleGeometry(1, 12).rotateX(Math.PI / 2).scale(CUFF.rx * 0.8, 1, CUFF.rz * 0.75).translate(0, CUFF.y - CUFF.ry + 0.03, 0), M.fur, null, -0.25, 1);
    for (const px of [-0.13, 0.12]) mb.add(boxC(0.035, 0.12, 0.05), M.wood, at(px, -0.02, 0, 0, 1, 0, 0.1 * Math.sign(px)), 0.08, 1);
  }
  const mit = mb.make('eggs:mitten');
  mit.scale.setScalar(1.22); // a giant's mitten: taller than the smith's chest
  const pivot = new THREE.Group();
  pivot.add(mit);
  scene.add(pivot);
  const PIV = W(MX, ropeY(MX) + 0.02, 0);
  pivot.position.copy(PIV);
  pivot.rotation.y = ry;
  // the turnips that fall out (up to three lie on the ground)
  const tg = turnipGeometry();
  const tb = new EBuilder();
  for (const g of tg) tb.add(g, M.turnip);
  const tProto = tb.make('eggs:turnip');
  const turnips = [0, 1, 2].map((i) => {
    const g = tProto.clone();
    g.name = `eggs:turnip${i}`;
    g.visible = false;
    scene.add(g);
    return g;
  });

  const m = Moment(4.9);
  const st = { dir: 1, fallen: 0, rests: [] };
  let smithRef = null;
  const tmp = new V3();
  // the swing at moment time u: an angle about the line (local x), damped
  const swingAt = (u) => (m.on ? st.dir * 0.62 * Math.sin(Math.max(0, u - 0.12) * 4.3) * Math.exp(-Math.max(0, u - 0.12) * 0.75) : 0);
  // the turnip's flight: out of the cuff at REL, falling, a bounce, a roll; returns its world pose at time a
  const REL = 1.12;
  const CUFF = -1.14;
  function turnipAt(a, k, out) {
    // where it leaves the cuff (the mitten swung by `th`), its velocity out along the swing
    const th = swingAt(REL);
    const ly = ropeY(MX) + 0.02 + CUFF * Math.cos(th), lz = CUFF * Math.sin(th);
    const vz = -st.dir * 1.0, vy = 0.35;
    const lx = MX + (k - 1) * 0.12;
    const g0 = 0.1;
    // fall to the ground (local y g0)
    const tf = (vy + Math.sqrt(vy * vy + 2 * 9.8 * (ly - g0))) / 9.8;
    let x = lx, y, z, rot;
    if (a < tf) {
      y = ly + vy * a - 4.9 * a * a;
      z = lz + vz * a;
      rot = a * 6;
    } else {
      const zl = lz + vz * tf;
      const b2 = a - tf;
      // one bounce (0.3 s), then a roll that slows to a stop
      if (b2 < 0.32) {
        y = g0 + 0.16 * 4 * (b2 / 0.32) * (1 - b2 / 0.32);
        z = zl + vz * 0.5 * b2;
        rot = tf * 6 + b2 * 5;
      } else {
        const r2 = Math.min(0.8, b2 - 0.32);
        const s = 0.35 * (1 - (1 - r2 / 0.8) ** 2);
        y = g0;
        z = zl + vz * 0.16 + Math.sign(vz) * s;
        rot = tf * 6 + 1.6 + s * 8;
      }
    }
    const p = W(x, 0, z, out);
    p.y = K.ground(p.x, p.z) + Math.max(0, y - g0) + 0.0;
    return { p, rot, landed: a >= tf, tf };
  }
  const stand = W(MX - 1.0, 0, 0.7, new V3());
  const stands = [W(MX + 1.0, 0, 0.7, new V3()), W(MX - 1.0, 0, -0.7, new V3()), W(MX, 0, 1.0, new V3())];
  const anchor = W(MX, 1.1, 0, new V3());
  const it = K.interact({ id: 'eggs.mitten', pos: [anchor.x, gy + 0.9, anchor.z], r: 0.7, label: 'Give it a push', promptH: 1.2, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, anchor.x, anchor.z, 4);
    // pushed away from whoever pushes it (towards local -z when he stands in front)
    if (smithRef) {
      const lz = (smithRef.pos.x - S.x) * Math.sin(ry) + (smithRef.pos.z - S.z) * Math.cos(ry);
      st.dir = lz >= 0 ? -1 : 1;
      K.act('reach', {}, anchor);
    } else st.dir = -1;
    st.k = st.fallen % 3;
  }
  function placeTurnips(u) {
    // the ones already lying about
    for (let i = 0; i < 3; i++) {
      const r = st.rests[i];
      turnips[i].visible = !!r && pivot.visible;
      if (r) {
        turnips[i].position.copy(r.p);
        turnips[i].rotation.set(0, r.yaw, Math.PI / 2 + 0.2, 'YXZ');
      }
    }
    if (!m.on || u < REL) return;
    const k = st.k ?? 0;
    const tp = turnipAt(u - REL, k, tmp);
    const g = turnips[k];
    g.visible = pivot.visible;
    g.position.copy(tp.p);
    g.rotation.set(tp.rot * 0.3, ry, tp.landed ? Math.PI / 2 + 0.2 * Math.min(1, (u - REL - tp.tf) * 3) : tp.rot, 'YXZ');
  }

  return {
    n: 5,
    id: 'mitten',
    name: "the yeti's mitten",
    hint: 'Something very big and very woolly is hung up to dry by the Quench Forge.',
    where: 'a drying line beside the Quench Forge',
    how: 'Press E at the giant mitten on the drying line: it swings, and a turnip falls out.',
    anchor,
    stand,
    stands,
    root: line,
    roots: [pivot, ...turnips],
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, anchor.x, anchor.z, 4);
      st.dir = -1;
      st.k = st.fallen % 3;
      if (smithRef) {
        smithRef.face?.(anchor.x, anchor.z);
        if (t < 0.75) smithRef.pose?.('reach', t / 0.75);
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(S.x, S.z, 3);
      line.visible = pivot.visible = vis;
      placeTurnips(m.t);
    },
    update(dt, t) {
      m.step(dt);
      const vis = K.inView(S.x, S.z, 3);
      line.visible = pivot.visible = vis;
      // a slow sway in the warm air, the push's swing on top
      const sway = 0.03 * Math.sin(t * 1.1) + 0.015 * Math.sin(t * 2.3 + 1);
      pivot.rotation.set(sway + swingAt(m.t), ry, 0.02 * Math.sin(t * 0.7), 'YXZ');
      placeTurnips(m.t);
      if (m.cross(0.12)) K.emit('mitten', 'swing', anchor);
      if (m.cross(REL)) K.emit('mitten', 'drop', anchor);
      if (m.on && !m.held) {
        const tp = turnipAt(m.t - REL, st.k ?? 0, tmp);
        if (m.t > REL && tp.landed && !st.thud) {
          st.thud = true;
          K.emit('mitten', 'thud', tp.p);
          K.found('mitten');
        }
        if (m.cross(m.dur - 0.05)) {
          // it lies where it stopped
          const k = st.k ?? 0;
          const end = turnipAt(5, k, new V3());
          st.rests[k] = { p: end.p.clone(), yaw: ry + 0.6 * k };
          st.fallen++;
        }
      } else st.thud = false;
    },
    draw(t) {
      if (!pivot.visible) return;
      // drips off the hem (three of them, each its own beat), steaming a little where they land
      const th = pivot.rotation.x;
      for (let i = 0; i < 3; i++) {
        const per = 1.7 + i * 0.45, ph = (t + i * 0.6) % per;
        const hx = MX + (i - 1) * 0.16;
        const hemY = ropeY(MX) + 0.02 - 1.2 * Math.cos(th);
        const hz = -1.2 * Math.sin(th);
        const p = W(hx, hemY, hz, tmp);
        if (ph < 1.0) {
          if (ph > 0.3) fx.drop(p.x, p.y - 0.02, p.z, 1, 0, '#b8cad3');
        } else {
          const f = (ph - 1.0) / 0.4;
          if (f < 1) fx.drop(p.x, p.y - 0.02 - (p.y - gy) * f * f, p.z, 1, 1, '#b8cad3');
        }
      }
      // a wisp of steam off the wet patch (the ground is warm)
      for (let i = 0; i < 2; i++) {
        const ph = (t * 0.32 + i * 0.5) % 1;
        const p = W(MX + (i - 0.5) * 0.3, 0.05 + ph * 0.7, 0.05, tmp);
        fx.puff(p.x, p.y, p.z, 0.08 + 0.14 * ph, 0, ph < 0.2 ? 0.4 : ph < 0.6 ? 0.6 : 0.3, 0.4 + i * 0.3, 0.05);
      }
      if (!m.on) return;
      const u = m.t;
      // drops flung off as it swings
      if (u > 0.15 && u < 1.3) {
        for (let i = 0; i < 12; i++) {
          const t0 = 0.18 + (i % 6) * 0.08;
          const a = u - t0;
          if (a < 0 || a > 0.6) continue;
          const ang = swingAt(t0);
          const p = W(MX + (rnd(i, 1, 62) - 0.5) * 0.5, ropeY(MX) - 0.6 * Math.cos(ang), 0.6 * Math.sin(ang), tmp);
          const v = (0.6 + rnd(i, 2, 62)) * st.dir;
          fx.drop(p.x + Math.sin(ry) * v * a * (rnd(i, 3, 62) - 0.2), p.y + 0.5 * a - 4.9 * a * a, p.z + Math.cos(ry) * v * a, 1, 0, '#c4d6de');
        }
      }
      // the thud: a little puff of ash where the turnip lands
      const tp = turnipAt(u - REL, st.k ?? 0, tmp);
      if (u > REL && tp.landed) {
        const a = u - REL - tp.tf;
        if (a < 0.8) {
          const f = a / 0.8;
          for (let i = 0; i < 3; i++) fx.puff(tp.p.x + (i - 1) * 0.12 * (0.5 + f), tp.p.y + 0.04 + 0.12 * f, tp.p.z, 0.08 + 0.1 * f, 2, 0.7 * (1 - f), 0.2 * i, 0);
        }
      }
    },
    restore() {
      if (!st.rests.length) {
        const end = turnipAt(5, 0, new V3());
        st.rests[0] = { p: end.p.clone(), yaw: ry };
        st.fallen = 1;
      }
    },
    reset() {
      m.stop();
      st.rests = [];
      st.fallen = 0;
      for (const g of turnips) g.visible = false;
    },
  };
}
