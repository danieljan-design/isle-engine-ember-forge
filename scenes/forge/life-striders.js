import * as THREE from 'three';
import { RigDef, PartPose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, RAMP, glowMaterial, inView } from './life-kit.js';

// The lava striders (DESIGN.md section 12, a call): eight long-legged insects skating on the Lava Harbour lagoon's
// crust like water striders: a still pause, then a quick skate (the middle legs rowing back), a glide to a stop, a
// turn. Each stroke leaves a few glowing motes where the legs touched. Two ember spots on the back. A slam within
// 14 m sends them all skating off; the smith at the shore makes the near ones skate away. Only posed and stepped
// fully while the lagoon is in view (else they rest where they are). Instanced parts. They keep to the lagoon's near
// half (look round 2, LI1), clear of the fall's column and steam.

const N = 8;
const SCALE = 2.5; // about 1.6 m from leg tip to leg tip (look round 2, LI1: was 1.1 m, a few pixels in the lagoon)

function striderRig(bank) {
  const def = new RigDef();
  const body = bank.ref('striders', RAMP('strider'), 'ell');
  const spot = bank.own('striders', 'spot', glowMaterial(RAMP('ember'), [1.1, 0.45, 0.1], { day: 0.8, night: 0.14, glow: 0.22, lift: 0.4, outline: 0.3 }), 'ell');
  def.bone('body', null, [0, 0.06, 0]);
  def.part('body', body, [0, 0.075, 0.0], [0.062, 0.042, 0.13]);
  def.part('body', body, [0, 0.08, 0.14], [0.036, 0.032, 0.042], [0, 0, 0], null, 0.05); // head
  def.part('body', spot, [0.024, 0.112, -0.01], [0.018, 0.012, 0.028]);
  def.part('body', spot, [-0.024, 0.112, -0.01], [0.018, 0.012, 0.028]);
  // six legs: the front pair short and forward, the middle pair long (the oars), the back pair long and trailing.
  // Each leg is a bone at its hip with the leg out along local x (mirrored by ry for the right side). (look round 2:
  // the legs are the body's own pale ramp a tone down, ellipsoids in the body's set, so they read on the crust's dark
  // plates with the outline round them, and cost no draw of their own)
  const LEGS = [['fL', 0.03, 0.08, 0.6, 0.15], ['fR', -0.03, 0.08, Math.PI - 0.6, 0.15], ['mL', 0.04, 0.02, -0.15, 0.36], ['mR', -0.04, 0.02, Math.PI + 0.15, 0.36], ['bL', 0.03, -0.04, -0.6, 0.32], ['bR', -0.03, -0.04, Math.PI + 0.6, 0.32]];
  for (const [n, x, z, ry, len] of LEGS) {
    def.bone(n, 'body', [x, 0.07, z]);
    // a knee up in the middle, the foot down on the crust: two segments
    const c = Math.cos(ry), s = Math.sin(ry);
    const kx = x + c * len * 0.45, kz = z - s * len * 0.45;
    def.part(n, body, [lerp(x, kx, 0.5), 0.1, lerp(z, kz, 0.5)], [len * 0.25, 0.017, 0.017], [0, ry, 0.22], null, -0.12);
    const fx = x + c * len, fz = z - s * len;
    def.part(n, body, [lerp(kx, fx, 0.5), 0.055, lerp(kz, fz, 0.5)], [len * 0.3, 0.015, 0.015], [0, ry, -0.2], null, -0.18);
  }
  return def;
}

export function buildStriders(K, places) {
  const lg = places.low?.lagoon;
  if (!lg) return null;
  const { rng, cond, bank, rig, smith, sparks } = K;
  const def = striderRig(bank);
  // (look round 2, LI1: the far half lies behind the main fall's column and its steam from the default view, so they
  // never showed. They keep to the near half now, short of the near bank's last metres (az 45's view axis is
  // (x + z) / sqrt 2 towards the camera), and 3.4 m off the fall's foot, out of its steam)
  const fall = (K.L?.LAVA?.falls || []).find((f) => f.name === 'main');
  const ok = (x, z) => {
    const v = (x - lg.x + z - lg.z) * Math.SQRT1_2;
    return places.inLava(x, z, 0.45) && v > -lg.r * 0.2 && v < lg.r * 0.62 && notUnderFall(x, z);
  };
  const fallFoot = (() => {
    // the fall's foot in the lagoon: the lava point nearest the fall's lip, where it plunges
    if (!fall) return null;
    let best = null;
    for (let a = 0; a < TAU; a += 0.2) for (let r = 0; r < lg.r; r += 0.5) {
      const x = lg.x + Math.cos(a) * r, z = lg.z + Math.sin(a) * r;
      const d = Math.hypot(x - fall.x, z - fall.z);
      if (places.lavaAt(x, z) !== null && (!best || d < best.d)) best = { x, z, d };
    }
    return best;
  })();
  function notUnderFall(x, z) {
    return !fallFoot || Math.hypot(x - fallFoot.x, z - fallFoot.z) > 3.4;
  }
  const spot = () => {
    for (let i = 0; i < 30; i++) {
      const a = rng.next() * TAU, r = Math.sqrt(rng.next()) * lg.r * 0.85;
      const x = lg.x + Math.cos(a) * r, z = lg.z + Math.sin(a) * r;
      if (ok(x, z)) return { x, z };
    }
    return { x: lg.x, z: lg.z };
  };
  const list = Array.from({ length: N }, (_, i) => {
    const s = spot();
    return { i, x: s.x, z: s.z, y: lg.y, h: rng.float(0, TAU), pos: new THREE.Vector3(), pose: new PartPose(def), state: 'rest', t: rng.float(0, 2), dur: rng.float(0.6, 2.4), ax: 0, az: 0, bx: 0, bz: 0, T: 0.4, seed: rng.float(0, 30), flee: 0 };
  });
  const near = () => inView(rig, lg.x, lg.z, 10);

  function skate(q, dir, len, fast = false) {
    let bx = q.x + Math.sin(dir) * len, bz = q.z + Math.cos(dir) * len;
    if (!ok(bx, bz)) {
      dir = headingTo(lg.x - q.x, lg.z - q.z) + rng.float(-0.8, 0.8);
      bx = q.x + Math.sin(dir) * len;
      bz = q.z + Math.cos(dir) * len;
      if (!ok(bx, bz)) return false;
    }
    // (not onto another one)
    for (const o of list) if (o !== q && Math.hypot(o.x - bx, o.z - bz) < 1.1) return false;
    q.state = 'skate';
    q.ax = q.x;
    q.az = q.z;
    q.bx = bx;
    q.bz = bz;
    q.t = 0;
    q.T = fast ? 0.32 : rng.float(0.38, 0.55);
    q.h = dir;
    // motes where the oars touched
    if (sparks && near()) for (const k of [1, -1]) {
      const c = Math.cos(q.h), s = Math.sin(q.h);
      const ox = q.x + k * 0.38 * c * SCALE, oz = q.z - k * 0.38 * s * SCALE;
      sparks.mote(ox, places.lavaY(ox, oz, lg.y), oz);
    }
    return true;
  }

  smith.on((ev) => {
    if (ev.type !== 'slam' || Math.hypot(ev.x - lg.x, ev.z - lg.z) > 14 + lg.r) return;
    for (const q of list) {
      q.flee = 3;
      skate(q, headingTo(q.x - ev.x, q.z - ev.z) + rng.float(-0.5, 0.5), rng.float(1.2, 2), true);
    }
  });

  function update(dt) {
    if (!near()) return; // far away: they rest where they are
    for (const q of list) {
      q.t += dt;
      if (q.flee > 0) q.flee -= dt;
      if (q.state === 'skate') {
        const u = clamp(q.t / q.T);
        // a quick push then a glide to a stop
        const e = 1 - (1 - u) * (1 - u) * (1 - u);
        q.x = lerp(q.ax, q.bx, e);
        q.z = lerp(q.az, q.bz, e);
        if (u >= 1) {
          q.state = 'rest';
          q.t = 0;
          q.dur = q.flee > 0 ? rng.float(0.1, 0.3) : rng.float(0.6, 2.6);
        }
      } else if (q.t > q.dur) {
        const d = smith.dist(q.x, q.z);
        if (q.flee > 0 || d < 3) skate(q, (smith.has && d < 6 ? headingTo(q.x - smith.pos.x, q.z - smith.pos.z) : q.h) + rng.float(-0.6, 0.6), rng.float(1, 1.8), true);
        else if (rng.next() < 0.65) skate(q, q.h + rng.float(-1.4, 1.4), rng.float(0.5, 1.3));
        else {
          q.h += rng.float(-1.2, 1.2);
          q.t = 0;
          q.dur = rng.float(0.5, 1.6);
        }
        if (q.state === 'rest' && q.t >= q.dur) q.t = 0;
      }
      q.y = places.lavaY(q.x, q.z, lg.y) + 0.01;
      q.pos.set(q.x, q.y, q.z);
    }
  }

  function draw(time) {
    if (!near()) return;
    const zk = clamp(22 / Math.max(1, rig.ppu), 1, 1.3);
    for (const q of list) {
      const P = q.pose;
      P.reset();
      const B = (n) => P.b(n);
      if (q.state === 'skate') {
        const u = clamp(q.t / q.T);
        const row = Math.sin(Math.min(1, u * 2.5) * Math.PI);
        P.ry[B('mL')] = -0.5 * row;
        P.ry[B('mR')] = 0.5 * row;
      }
      // a small bob as it rests on the crust
      P.oy[B('body')] = Math.sin(time * 3 + q.seed) * 0.005;
      P.setRoot(q.x, q.y, q.z, q.h, 0, 0, SCALE * zk);
      P.emit(0, 0);
    }
  }

  return {
    update,
    draw,
    list,
    /** every strider off skating now (a test, as a slam at the shore) */
    scatter() {
      for (const q of list) {
        q.flee = 3;
        skate(q, q.h + rng.float(-1, 1), rng.float(1.2, 2), true);
      }
      return true;
    },
    creatures: () => list.map((q) => ({ id: `strider${q.i}`, kind: 'strider', pos: q.pos, state: q.state })),
  };
}
