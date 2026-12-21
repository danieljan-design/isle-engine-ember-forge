import * as THREE from 'three';
import { TAU, PACE, clamp, clamp01, sstep, keys, wrapAngle, makeHero, Spring, Swing, GESTURES } from '../crypt/hero-kit.js';
import { buildModel, SCALE, POT_HOOK, POT_AT, POT_LEN, POT_MOUTH, BELT_HOOK, FIST_L, FIST_R, MOUTH, HAMMER_HEAD, GREAT_HEAD } from './characters-model.js';
import { U } from '../../engine/material.js';
import { Rng } from '../../engine/noise.js';

// The little smith, Ember Forge's hero (docs/forge/DESIGN.md section 3), on the crypt hero kit (scenes/crypt/hero-kit.js,
// imported read only: rig, mover, gait, gestures, lights, pools). The body is characters-model.js; the controls that
// drive him are characters-controls.js; his effects characters-fx.js. Notes: docs/forge/characters.md.
//
//   WASD   walk (screen relative), Shift run (the apron flapping, the pot swinging wide); every footfall emits the
//          kit's 'step' (with the surface: ash puffs, cinder crunches, iron rings) and stamps a boot print on ash
//   E      use what is in front of him (world.addInteractable), else a reach with the free right hand
//   Q      blow on the ember pot: it flares (a bigger, brighter pool, a puff of sparks); world event 'blow'
//   Space  the hammer slam: a ring of sparks over the ground, a clang, a shock; world event 'slam'
//   idle   wipes his brow, blows on the pot, flips the hammer, checks the goggles, glances about
//
// The ember pot hangs from his left fist on a short chain and swings as a damped pendulum; it carries a real light
// (radius 4.5 m at night, breathing slowly) and a small warm light on his face. It hangs from his belt while both
// hands work, sits on the ground beside him when he sits, and is held by its bail when he tips the ember out.
//
// The story's actions (act(name, opts) from code, the quest and the capture tool; each emits its events):
//   tip      tip the ember into a hearth (opts.at = the hearth's mouth)        'tip'
//   bellows  pump a bellows lever three times (opts.at = the lever)            'pump' { n } (hero.pumpK 0 up .. 1 down)
//   strike   strike an anvil once (opts.at, opts.tool 'hammer' | 'great')     'strike' { n: 1, of: 1 }
//   reforge  three strikes with the big hammer (opts.at, opts.tool)           'strike' { n, of: 3 }, 'reforged'
//   pickup   pick something up and hold it up (opts.at, opts.item)            'pickup' { phase: 'take' | 'raise' }
//   mural    look at a wall mural (opts.at)                                    'look'
//   pet      pet a cat (low) or the tortoise (high) (opts.at)                  'pet'
//   cheer    both fists up and a hop (the finale)
// and the modes: sitAt({ x, y, z, ry, warm }) sits and warms his hands, shoulder(on) carries the great hammer on his
// shoulder, ride(fn) stands in a mine cart while code moves him, hold(item) carries something in his right fist.

export const KIND = 'smith';
const HEIGHT = 1.4; // shown metres to the top of the bandana
const RADIUS = 0.26;
// the design speeds at pace 1; play runs at PACE.k (2): a walk of 2.4 m/s and a run of 4.9 m/s
const WALK = 1.2;
const RUN = 2.45;
export const POTLIGHT = {
  // (look round 4, R4-L3: a yellower ember, was #ff9a48, so its pool lands amber and not red-orange)
  radius: 4.6, intensity: 2.5, color: '#ffbc6c',
  // (look round 1, C1) at night the pool reaches 5.5 m and its outer ring sits a tone brighter (nightK), so the light
  // sliding over the black rock reads at ppu 13 to 16 (the gate walk-in)
  radiusNight: 5.5, nightK: 1.14,
  day: 0.38, // of its night strength by day (it is always on)
  flareRadius: 7.8, flareK: 1.35, // the flare (Q): a much wider pool, a little brighter
};
// the slam: how far in front of his feet the hammer lands, how far its shock reaches (for listeners)
export const SLAM = { reach: 0.5, radius: 3.5 };
const L_POT = POT_LEN * SCALE; // the pendulum's length (metres)
// the golden ember's light (linear): a clear yellow-gold (#ffe58a-ish), the pot's own orange is (1, 0.32, 0.065)
const GOLD_LIGHT = [1.0, 0.7, 0.1];

// how he walks (kit walkPose options): a stocky, bouncy little walk with short steps; the pot arm swings less
const GAIT = {
  stride: 0.86, knee: 1.05, bob: 1.3, twist: 0.85, lean: 1.15, arms: 1.0, armL: 0.5, armR: 1.0, elbows: 1, head: 0.9,
  breath: 1.25, breathPeriod: 3.4, sway: 1.15, armOut: 0.16, elbow: 0.22,
  cycle: 0.84, runCycle: 1.42,
};
const IDLES = [['look', 2], ['wipe', 1.2], ['puff', 1.3], ['flip', 1], ['goggles', 0.9]];
const IDLE_NAMES = new Set(IDLES.map(([n]) => n));
const REFORGE_HITS = [0.92, 2.02, 3.12]; // the reforge's three strokes (seconds into it)
// Space and Q's actions have names of their own (the kit announces every action as world 'hero' { action }, and the
// folk read a 'hero' action called 'slam' or 'blow' as the move itself: the real 'slam' and 'blow' events come at the
// hammer's impact and the puff); act() and pose() take the short names too
const ALIAS = { slam: 'hammerSlam', blow: 'potBlow' };
// queue() steps that are done once started (modes, not timed actions)
const MODE_ACTS = new Set(['sit', 'warm', 'stand', 'up', 'shoulder']);

const _qm = new THREE.Matrix4();
const _qk = new THREE.Matrix4();
const _qq = new THREE.Quaternion();
const _qe = new THREE.Euler();
const _qv = new THREE.Vector3();
const _qs = new THREE.Vector3();

const _am = new THREE.Matrix4();
const _ap = new THREE.Vector3();
const _aq = new THREE.Quaternion();
const _aq2 = new THREE.Quaternion();
const _ae = new THREE.Euler();
const AXIS_X = new THREE.Vector3(1, 0, 0);

/** the chain's last bone's matrix in the body's frame (its joint's place and turn), from the pose buffer -> out */
function fkMatrix(R, P, chain, out) {
  fkPoint(R, P, chain, 0, 0, 0, _qv);
  return out.copy(_qm);
}

/** where the bind point (x, y, z) carried by the chain's last bone lands in the body's frame, from the pose buffer */
function fkPoint(R, P, chain, x, y, z, out) {
  _qm.identity();
  for (let n = 0; n < chain.length; n++) {
    const i = chain[n], b = R.bones[i], o = i * 9;
    _qe.set(P.a[o], P.a[o + 1], P.a[o + 2], b.order);
    _qq.setFromEuler(_qe);
    _qv.set(b.lx + P.a[o + 3], b.ly + P.a[o + 4], b.lz + P.a[o + 5]);
    _qs.set(1 + P.a[o + 6], 1 + P.a[o + 7], 1 + P.a[o + 8]);
    _qk.compose(_qv, _qq, _qs);
    _qm.multiply(_qk);
  }
  const last = R.bones[chain[chain.length - 1]];
  return out.set(x - last.bx, y - last.by, z - last.bz).applyMatrix4(_qm);
}

export function buildSmith(ctx, fx) {
  const { world, env, rig } = ctx;
  const { R, M } = buildModel(KIND);
  const B = R.index;
  const CHAIN_L = ['hips', 'chest', 'armL', 'foreL', 'handL'].map((n) => B[n]);
  const CHAIN_R = ['hips', 'chest', 'armR', 'foreR', 'handR'].map((n) => B[n]);
  const CHAIN_HIPS = [B.hips];
  const CHAIN_HAMMER = [...CHAIN_R, B.hammer];
  const rng = new Rng(5150);

  // ---- secondary motion ----
  const potX = new Swing(L_POT, 1.5, 1.15); // the pot, fore and aft (+ swings it back)
  const potZ = new Swing(L_POT, 1.5, 1.15); // and side to side (+ to his left)
  const apronS = new Spring(140, 9, -0.5, 0.35); // the skirt's flap
  const tailP = new Spring(70, 6, -0.4, 1.3), tailR = new Spring(70, 6, -0.9, 0.9); // the bandana's tails
  const ponyP = new Spring(220, 9, -0.5, 0.5), ponyR = new Spring(220, 9, -0.5, 0.5); // the ponytail
  const dr = { vx: 0, vz: 0, turn: 0, hf: 0, hv: 0, init: false };

  // ---- the pot: its light, its glow, the flare, the golden ember, the lost lantern ----
  const pot = {
    level: 1, goal: 1, // 0 out .. 1 alight (setPot); over 1 brighter
    flare: 0, flareHold: 0, // Q: 0..~1, eased down after a short hold
    dim: 0, // after the ember is tipped out: drops, then the coal catches again
    gold: 0, goldT: 0, // the golden ember (egg 10): seconds left
    lantern: false, // the Old Smith's lantern on the chain (egg 12)
    moteT: 0.6,
    breath: 1,
    hook: new THREE.Vector3(), // body frame, last drawn
    world: new THREE.Vector3(), // the pot's centre in the world (last drawn)
    mouth: new THREE.Vector3(), // the coal (last drawn)
    drawnAt: -1,
  };
  const emberE = M.ember.uniforms.uEmissive.value;
  const emberBase = emberE.clone();
  const emberGold = new THREE.Vector3(2.4, 1.75, 0.32);
  // the ember material's ramps: its own orange, swapped for the gold ramp while the golden ember burns
  const emberRamp = M.ember.uniforms.uRamp, emberRampOwn = emberRamp.value, emberRampGold = M.ember.uniforms.uRamp2.value;
  const emberGlow = M.ember.uniforms.uGlow;
  const glowBase = emberGlow ? emberGlow.value : 1.7;
  // what actions ask of the pot this frame (reset after each pose): hang from the belt, held by the bail and tipped,
  // set on the ground, how stiff its swing is
  const ctl = { belt: 0, grip: 0, ground: 0, hold: 0, tipX: 0, tipZ: 0, gx: 0, gy: 0, gz: 0 };
  const hHand = new THREE.Vector3(), hBelt = new THREE.Vector3(), cGrip = new THREE.Vector3(), jt = new THREE.Vector3(), jg = new THREE.Vector3();

  // ---- the modes other modules drive ----
  let hero = null, mover = null, potLight = null, faceLight = null, flashLight = null, lanternLight = null;
  let rideFn = null;
  const rideOut = { x: 0, y: 0, z: 0, ry: undefined };
  const ride = { aF: 0, aL: 0, vx: 0, vz: 0, init: false };
  let seat = null; // { x, y, z, ry, mode: 'bench' | 'floor', drop, warm, t, pot: [x, y, z] body frame }
  const shoulder = { want: false, k: 0 };
  let held = null; // { kind, draw(handMatrix, hero), object? }
  let auto = null; // walkTo: { x, z, stop, run, then, t, best, since, dodge, dodgeT, tries }
  let steps = null; // queue(): [{ walk | face | act | wait | call }], and its done
  let stepsDone = null;
  const misc = { jolt: 0, pumpK: 0, flash: 0, hammerOut: false, greatOut: false, inAir: false, goldOn: false, drawnAt: -1, mouth: new THREE.Vector3(), chainT: 0 };
  const handM = new THREE.Matrix4(), boneM = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  const emitAt = (type, data) => world.emit(type, { kind: KIND, x: mover.pos.x, z: mover.pos.z, ...data });
  const stamp = (x, z, ry, side, surface) => world.prints?.stamp?.({ x, z, ry, kind: 'boot', side, surface });
  const fwd = () => [Math.sin(mover.facing), Math.cos(mover.facing)];

  /** bone b's world matrix (bind space in, world out) after the last draw -> out */
  function boneWorld(b, out) {
    boneM.fromArray(R.K, b * 16);
    return out.multiplyMatrices(R.group.matrixWorld, boneM);
  }
  /** a point in front of him (metres ahead, metres to his left) at height y over his feet */
  function ahead(d, side, y, out) {
    const f = mover.facing;
    return out.set(mover.pos.x + Math.sin(f) * d + Math.cos(f) * side, mover.pos.y + y, mover.pos.z + Math.cos(f) * d - Math.sin(f) * side);
  }
  /** a target's world point from opts.at ({ x, y, z } or [x, y, z] or a Vector3), else null */
  function atOf(o) {
    const a = o?.at;
    if (!a) return null;
    if (Array.isArray(a)) return { x: a[0], y: a[1] ?? null, z: a[2] ?? a[1] };
    return { x: a.x, y: a.y ?? null, z: a.z };
  }

  // ---- the hammer and the great hammer in his fist ----
  function hammerIn(on) {
    misc.hammerOut = !!on;
    R.show('hammerHand', misc.hammerOut && !misc.inAir);
    R.show('hammerBelt', !misc.hammerOut);
  }
  function greatIn(on) {
    misc.greatOut = !!on;
    R.show('great', misc.greatOut || shoulder.want);
  }
  const toolOf = (a) => (a.data.tool === 'great' || (a.data.tool === undefined && shoulder.want) ? 'great' : 'hammer');

  // ---- the flare (Q), the slam, a strike's sparks ----
  function flareNow(k = 1, idle = false) {
    pot.flare = Math.max(pot.flare, k);
    pot.flareHold = 0.35 * k;
    potX.v -= 1.2 * k;
    // a puff of sparks blown out of the coal, away from his face, and a wisp of smoke
    const m = potMouth(), [fxx, fzz] = fwd();
    fx.sparks(m.x, m.y + 0.03, m.z, { n: Math.round(4 + 10 * k), speed: 0.45 + 0.35 * k, up: 1.2 + 0.5 * k, life: 0.8, gravity: 1.0, spread: 0.03, glow: 1.4, bx: fxx * 0.9 * k, bz: fzz * 0.9 * k });
    fx.smoke(m.x, m.y + 0.06, m.z, Math.round(1 + 2 * k));
    emitAt('blow', { y: m.y, k, idle, px: m.x, pz: m.z });
  }
  /** the coal's world point now (the last drawn frame's, else estimated by his left side) */
  function potMouth() {
    if (pot.drawnAt >= 0 && world.time - pot.drawnAt < 0.25) return pot.mouth;
    return ahead(0.12, 0.34, 0.33, pot.mouth);
  }
  function flash(x, y, z, k = 1, life = 0.32) {
    flashLight.pos.set(x, y, z);
    misc.flash = life;
    misc.flashLife = life;
    misc.flashK = k;
    hero.setLight('flash', true);
  }
  function slamHit() {
    const p = ahead(SLAM.reach * SCALE, -0.06, 0, tmp);
    const y = world.standHeight(p.x, p.z, mover.pos.y + 0.4);
    fx.ring(p.x, y, p.z, { k: 1 });
    fx.sparks(p.x, y + 0.08, p.z, { n: 14, speed: 1.4, up: 1.8, life: 0.6, gravity: 4 });
    fx.smoke(p.x, y + 0.05, p.z, 3);
    // (the flash a step past the hammer, low: it lights the ground round the blow, not his front)
    const [fxx, fzz] = fwd();
    flash(p.x + fxx * 0.3, y + 0.22, p.z + fzz * 0.3, 0.9, 0.38);
    potX.v -= 3.2;
    potZ.v += 1.6 * (rng.next() < 0.5 ? -1 : 1);
    misc.jolt = 1;
    apronS.v -= 3;
    emitAt('slam', { x: p.x, y, z: p.z, r: SLAM.radius, k: 1 });
  }
  /** a strike on an anvil at (x, y, z): sparks, a flash; n of `of`, with the tool */
  function strikeHit(at, n, of, tool, join = false) {
    const big = tool === 'great' ? 1.5 : 1;
    fx.sparks(at.x, at.y + 0.04, at.z, { n: Math.round((join ? 34 : 18) * big), speed: 1.3 * big, up: 1.6, life: 0.55, gravity: 4.5 });
    if (join) fx.ring(at.x, at.y + 0.02, at.z, { k: 0.55, speed: 2.2 });
    flash(at.x, at.y + 0.3, at.z, join ? 1.6 : 0.85 * big, join ? 0.55 : 0.26);
    potX.v -= 1.2 * big;
    if (tool === 'great') misc.jolt = Math.max(misc.jolt, join ? 0.9 : 0.55);
    world.emit('strike', { kind: KIND, x: at.x, y: at.y, z: at.z, n, of, tool, join });
  }
  /** where a strike lands: opts.at, else an anvil's face in front of him at about his waist */
  function strikeAt(a, out) {
    const t = atOf(a.data);
    if (t) return out.set(t.x, t.y ?? mover.pos.y + 0.7, t.z);
    return ahead(0.55, -0.05, 0.68, out);
  }
  /** the arm's pitch (radians, from hanging) that brings a strike down at world height y */
  function strikePitch(y, tool) {
    const drop = (0.86 * SCALE + mover.pos.y - y) / SCALE; // the shoulder over the target (bind metres)
    const reach = tool === 'great' ? 0.95 : 0.58;
    return -(Math.PI / 2 - Math.asin(clamp(drop / reach, -0.6, 0.95)));
  }

  // ---- sitting (a bench, a warm ledge, the floor by a fire) ----
  function sitAt(o) {
    if (!o) return standUp();
    if (rideFn) rideStop();
    const ground = world.heightAt(o.x, o.z);
    const hgt = o.y - ground;
    const mode = o.mode || (hgt > 0.24 ? 'bench' : 'floor');
    const ry = o.ry ?? mover.facing;
    const y = mode === 'bench' ? ground : o.y;
    const drop = mode === 'bench' ? clamp(0.46 - (hgt / SCALE + 0.075), -0.1, 0.25) : 0.37;
    mover.pos.set(o.x, y, o.z);
    mover.y = y;
    mover.vel.set(0, 0, 0);
    mover.speed = 0;
    mover.air = null;
    mover.facing = ry;
    mover.faceGoal = null;
    auto = null;
    // the pot set down by his left side, on whatever is there
    const px = o.x + Math.cos(ry) * 0.42 + Math.sin(ry) * 0.14, pz = o.z - Math.sin(ry) * 0.42 + Math.cos(ry) * 0.14;
    const gy = (world.standHeight(px, pz, o.y + 0.3) - y) / SCALE;
    hero.play('sit');
    seat = { x: o.x, y: o.y, z: o.z, ry, mode, drop, warm: o.warm !== false, t: 0, pot: [0.4, gy, 0.135] };
    fx.ash(o.x, y, o.z, 4, { spread: 0.2, up: 0.3, out: 0.4 });
    emitAt('sit', { on: true, mode, warm: seat.warm });
    return true;
  }
  function standUp() {
    if (!seat) return false;
    const was = seat;
    seat = null;
    mover.y = world.standHeight(was.x, was.z, was.y + 0.3);
    mover.pos.y = Math.max(mover.pos.y, mover.y);
    emitAt('sit', { on: false });
    return true;
  }

  // ---- riding (the mine cart): code moves him, he stands in it ----
  function rideStart(fn) {
    if (seat) standUp();
    auto = null;
    rideFn = fn;
    mover.vel.set(0, 0, 0);
    mover.input.set(0, 0);
    mover.air = null;
    ride.init = false;
    hero.play('ride');
    emitAt('ride', { on: true });
  }
  function rideStop() {
    if (!rideFn) return;
    rideFn = null;
    mover.vel.set(0, 0, 0);
    const h = world.standHeight(mover.pos.x, mover.pos.z, mover.pos.y + 0.3);
    mover.y = h;
    if (h < mover.pos.y - 0.34) {
      mover.air = { fall: true };
      mover.airT = 0;
      mover.vy = 0;
      mover.y = mover.pos.y;
    } else mover.pos.y = h;
    emitAt('ride', { on: false });
  }
  function rideWith(fn) {
    if (fn) rideStart(fn);
    else rideStop();
    return true;
  }

  // ---- walking somewhere on his own (walkTo), and a queue of steps (the quest's relighting, captures) ----
  function walkTo(x, z, o = {}) {
    if (seat) standUp();
    auto = { x, z, stop: o.stop ?? 0.22, run: !!o.run, then: o.then || null, face: o.face || null, t: o.timeout ?? 20, best: Infinity, since: 0, dodge: 0, dodgeT: 0, tries: 0 };
    return true;
  }
  function autoStep(dt) {
    const a = auto;
    const dx = a.x - mover.pos.x, dz = a.z - mover.pos.z;
    const d = Math.hypot(dx, dz);
    a.t -= dt;
    if (d <= a.stop || a.t <= 0 || a.tries > 4) {
      auto = null;
      kitInput(0, 0, false);
      if (a.face) hero.face(a.face[0], a.face[1]);
      a.then?.(d <= a.stop);
      return;
    }
    if (d < a.best - 0.12) {
      a.best = d;
      a.since = 0;
    } else a.since += dt;
    if (a.since > 1.0 && a.dodgeT <= 0) {
      a.tries++;
      a.dodge = a.tries % 2 ? 1 : -1;
      a.dodgeT = 0.5 + 0.25 * a.tries;
      a.best = d;
      a.since = 0;
    }
    let ux = dx / d, uz = dz / d;
    if (a.dodgeT > 0) {
      a.dodgeT -= dt;
      const r = a.dodge * 1.2, c = Math.cos(r), sn = Math.sin(r);
      const rx = ux * c - uz * sn, rz = ux * sn + uz * c;
      ux = rx;
      uz = rz;
    }
    const k = Math.min(1, (d - a.stop) / 0.3 + 0.3);
    kitInput(ux * k, uz * k, a.run);
  }
  /** steps: { walk: [x, z], stop?, run? } | { face: [x, z] } | { act: name, opts? } | { wait: s } | { call: fn } */
  function queue(list, done) {
    steps = (list || []).map((s) => ({ ...s, started: false }));
    stepsDone = done || null;
    return true;
  }
  function stepsUpdate(dt) {
    if (!steps) return;
    const s = steps[0];
    if (!s) {
      steps = null;
      const f = stepsDone;
      stepsDone = null;
      f?.();
      return;
    }
    if (!s.started) {
      s.started = true;
      if (s.walk) walkTo(s.walk[0], s.walk[1], { stop: s.stop, run: s.run, face: s.faceTo, then: () => (s.done = true) });
      else if (s.face) {
        hero.face(s.face[0], s.face[1]);
        s.wait = s.wait ?? 0.35;
      } else if (s.act) {
        s.ok = act(s.act, s.opts || {});
        s.name = ALIAS[s.act] || (s.act === 'reach' ? 'interact' : s.act);
        if (MODE_ACTS.has(s.act)) s.done = true;
      } else if (s.call) {
        s.call(hero);
        s.done = true;
      }
    }
    if (s.wait !== undefined && !s.act) {
      s.wait -= dt;
      if (s.wait <= 0) s.done = true;
    }
    if (s.act && !s.done && (!s.ok || !hero.state.act || hero.state.act.name !== s.name)) s.done = true;
    if (s.done) steps.shift();
  }

  // ---- the mover: riding, sitting, walking somewhere on his own ----
  function wrapMover() {
    const baseUpdate = mover.update.bind(mover);
    mover.update = function update(dt) {
      if (rideFn) {
        const p = rideFn(rideOut);
        if (p) {
          const px = mover.pos.x, pz = mover.pos.z;
          mover.pos.set(p.x, p.y, p.z);
          mover.y = p.y;
          const jump = Math.hypot(p.x - px, p.z - pz) > 3;
          mover.vel.set(jump ? 0 : (p.x - px) / dt, 0, jump ? 0 : (p.z - pz) / dt);
          if (p.ry !== undefined && p.ry !== null) mover.facing = p.ry;
        }
        mover.speed = 0;
        mover.air = null;
        mover.input.set(0, 0);
        mover.frozen = Math.max(0, mover.frozen - dt);
        return;
      }
      if (seat) {
        seat.t += dt;
        mover.vel.set(0, 0, 0);
        mover.speed = 0;
        mover.pos.y = mover.y;
        return;
      }
      if (auto) autoStep(dt);
      baseUpdate(dt);
    };
  }

  // ---- actions ----------------------------------------------------------------------------------------------
  // def flags (read by spec.pose): ownsL (the action poses the pot arm itself), ownsR (the right arm: the shoulder
  // carry eases off), pot(a, ctl, s) (what it asks of the pot: belt, grip, ground, hold, tipX, tipZ)
  const reachDef = GESTURES.reach;
  const actions = {
    // E with nothing to use (and the default for interactables): a reach with the free right hand
    interact: { ...reachDef, ownsR: true },
    wave: { ...GESTURES.wave, ownsR: true },

    // ---- Q: he lifts the pot to his face and blows on it: it flares ----
    potBlow: {
      dur: 1.55, freeze: 0.5, ownsL: true, in: 0.3, out: 0.5,
      start(a) {
        a.data.done = false;
        a.data.k = a.data.k ?? 1;
      },
      update(dt, a) {
        if (!a.data.done && a.t >= 0.6) {
          a.data.done = true;
          flareNow(a.data.k, !!a.data.idle);
        }
      },
      pose(P, B, a) {
        const w = a.w;
        const b = keys(a.t, [0.42, 0, 0.6, 1, 0.95, 0.55, 1.2, 0]);
        P.r(B.armL, -1.05 * w, 0.2 * w, -0.05 * w);
        P.r(B.foreL, -1.55 * w, -0.45 * w, 0);
        P.r(B.handL, 0.2 * w, 0, 0);
        P.r(B.head, (0.32 + 0.05 * b) * w, -0.12 * w, 0.04 * w);
        P.r(B.chest, (0.1 + 0.06 * b) * w, -0.14 * w, 0);
        P.s(B.head, 1 + 0.03 * b * w, 1 - 0.01 * b * w, 1 + 0.02 * b * w); // his cheeks puffed
        P.r(B.armR, 0.1 * w, 0, -0.1 * w);
      },
      pot(a, c) {
        c.hold = 0.5 * a.w;
      },
    },

    // ---- Space: the hammer slam. He pulls the hammer off his belt, swings it high and brings it down on the
    // ground in front of him: a ring of sparks races out, a shock of ash, a clang; then a spin and back on the belt ----
    hammerSlam: {
      dur: 1.55, freeze: true, ownsR: true, in: 0.1, out: 0.3,
      start(a) {
        a.data.drawn = a.data.hit = a.data.back = false;
      },
      update(dt, a) {
        if (!a.data.drawn && a.t > 0.17) {
          a.data.drawn = true;
          hammerIn(true);
        }
        if (!a.data.hit && a.t >= 0.62) {
          a.data.hit = true;
          slamHit();
        }
        if (!a.data.back && a.t >= 1.32) {
          a.data.back = true;
          hammerIn(false);
        }
      },
      end() {
        hammerIn(false);
      },
      pose(P, B, a, s) {
        const t = a.t, w = a.w;
        const grab = keys(t, [0, 0, 0.13, 1, 0.24, 0]) + keys(t, [1.16, 0, 1.3, 1, 1.45, 0]);
        const up = keys(t, [0.14, 0, 0.44, 1, 0.53, 1.06, 0.6, 0]);
        const down = keys(t, [0.52, 0, 0.61, 1, 0.74, 0.96, 0.98, 0.88, 1.28, 0]);
        const spin = sstep(1.0, 1.25, t);
        // reach back to the hip for the hammer (and to put it back)
        P.r(B.armR, 0.3 * grab, 0, -0.22 * grab);
        P.r(B.foreR, -0.5 * grab, 0, 0);
        // up overhead, leaning back on his toes
        P.r(B.armR, -2.95 * up, 0.15 * up, -0.08 * up);
        P.r(B.foreR, -0.55 * up, 0, 0);
        P.r(B.chest, -0.2 * up, 0.12 * up, 0);
        P.r(B.head, -0.18 * up, 0, 0);
        P.t(B.hips, 0, 0.018 * up, 0);
        P.r(B.footL, 0.22 * up, 0, 0);
        P.r(B.footR, 0.22 * up, 0, 0);
        // down: a deep crouch, bent over, the hammer on the ground ahead
        P.t(B.hips, 0, -0.19 * down, -0.05 * down);
        P.r(B.hips, 0.12 * down, 0, 0);
        P.r(B.thighL, -1.0 * down, 0, 0.12 * down);
        P.r(B.thighR, -0.55 * down, 0, -0.12 * down);
        P.r(B.shinL, 1.25 * down, 0, 0);
        P.r(B.shinR, 0.95 * down, 0, 0);
        P.r(B.footL, -0.3 * down, 0, 0);
        P.r(B.footR, -0.42 * down, 0, 0);
        P.r(B.chest, 0.62 * down, 0.08 * down, 0);
        P.r(B.head, -0.2 * down, 0, 0);
        P.r(B.armR, -1.22 * down, 0.05 * down, -0.04 * down);
        P.r(B.foreR, -0.12 * down, 0, 0);
        // the pot arm thrown out for balance
        P.r(B.armL, (-0.35 * up - 0.5 * down) * w, 0, (0.35 * up + 0.45 * down) * w);
        P.r(B.foreL, -0.4 * (up + down) * w, 0, 0);
        // the hammer spun once in the fist on the way back
        P.r(B.hammer, -TAU * spin * (t < 1.3 ? 1 : 0), 0, 0);
      },
      pot(a, c) {
        c.hold = 0;
      },
    },

    // ---- the story's actions ----
    // tip the ember into a hearth: the pot held out by its bail over the hearth's mouth and tipped, a stream of
    // embers pours in (world 'tip' at the pour); the coal in the pot dips, then catches again
    tip: {
      dur: 2.7, freeze: true, ownsL: true, ownsR: true, in: 0.35, out: 0.55,
      start(a) {
        a.data.poured = false;
        a.data.n = 0;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
      },
      update(dt, a) {
        if (a.t > 0.78 && a.t < 1.45) {
          a.data.n += dt * 70;
          const m = potMouth(), [fxx, fzz] = fwd();
          while (a.data.n > 1) {
            a.data.n -= 1;
            fx.pour(m.x + fxx * 0.03, m.y - 0.02, m.z + fzz * 0.03, fxx * 0.45, fzz * 0.45);
          }
        }
        if (!a.data.poured && a.t >= 0.95) {
          a.data.poured = true;
          pot.dim = 1;
          const t = atOf(a.data) || ahead(0.6, 0.1, 0.45, tmp);
          world.emit('tip', { kind: KIND, x: t.x, y: t.y ?? mover.pos.y + 0.45, z: t.z });
        }
      },
      pose(P, B, a) {
        const w = a.w;
        const tip = keys(a.t, [0.45, 0, 0.85, 1, 1.45, 1, 1.85, 0]);
        // the pot held out in front, the right gauntlet under it to tip it
        P.r(B.armL, -1.15 * w, 0.25 * w, -0.12 * w);
        P.r(B.foreL, -0.5 * w, 0, 0);
        P.r(B.armR, -1.0 * w, -0.3 * w, 0.1 * w);
        P.r(B.foreR, -0.75 * w, 0, 0);
        P.r(B.chest, (0.18 + 0.08 * tip) * w, 0.05 * w, 0);
        P.r(B.head, 0.28 * w, 0, 0);
        P.t(B.hips, 0, -0.02 * w, 0);
      },
      pot(a, c) {
        c.grip = a.w;
        c.tipX = 1.75 * keys(a.t, [0.45, 0, 0.85, 1, 1.45, 1, 1.85, 0]);
      },
    },
    // pump a bellows lever three times: up, pull down, up (world 'pump' { n } at each pull; hero.pumpK follows the
    // hands, 0 up .. 1 down, for the bellows to follow)
    bellows: {
      dur: 3.9, freeze: true, ownsL: true, ownsR: true, in: 0.4, out: 0.5,
      start(a) {
        a.data.n = 0;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
      },
      update(dt, a) {
        const hits = [1.02, 2.02, 3.02];
        while (a.data.n < 3 && a.t >= hits[a.data.n]) {
          a.data.n++;
          const t = atOf(a.data) || ahead(0.5, 0, 1.0, tmp);
          world.emit('pump', { kind: KIND, n: a.data.n, x: t.x, z: t.z });
          potX.v += 0.8;
        }
        misc.pumpK = pumpCurve(a.t) * a.w;
      },
      end() {
        misc.pumpK = 0;
      },
      pose(P, B, a) {
        const w = a.w;
        const d = pumpCurve(a.t); // 0 hands up on the lever, 1 pulled down
        const reach = 1 - d;
        for (const [arm, fore, sd] of [[B.armL, B.foreL, 1], [B.armR, B.foreR, -1]]) {
          P.r(arm, (-2.45 * reach - 1.2 * d) * w, 0, sd * -0.18 * w);
          P.r(fore, (-0.25 * reach - 0.85 * d) * w, 0, 0);
        }
        P.r(B.chest, (-0.12 * reach + 0.22 * d) * w, 0, 0);
        P.r(B.head, (-0.28 * reach + 0.05 * d) * w, 0, 0);
        P.t(B.hips, 0, (0.015 * reach - 0.08 * d) * w, 0);
        for (const [th, sh, ft] of [[B.thighL, B.shinL, B.footL], [B.thighR, B.shinR, B.footR]]) {
          P.r(th, -0.32 * d * w, 0, 0);
          P.r(sh, 0.5 * d * w, 0, 0);
          P.r(ft, (-0.18 * d + 0.12 * reach) * w, 0, 0);
        }
      },
      pot(a, c) {
        c.belt = a.w;
      },
    },
    // strike an anvil once (the small hammer, or the great hammer two-handed with opts.tool 'great')
    strike: {
      dur: 1.4, freeze: true, ownsR: true, in: 0.15, out: 0.35,
      start(a) {
        a.data.drawn = a.data.hit = a.data.back = false;
        a.data.great = toolOf(a) === 'great';
        a.data.y = strikeAt(a, tmp).y;
        a.data.pitch = strikePitch(a.data.y, a.data.great ? 'great' : 'hammer');
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
      },
      update(dt, a) {
        if (!a.data.drawn && a.t > 0.14) {
          a.data.drawn = true;
          if (a.data.great) greatIn(true);
          else hammerIn(true);
        }
        if (!a.data.hit && a.t >= 0.66) {
          a.data.hit = true;
          strikeHit(strikeAt(a, tmp), 1, 1, a.data.great ? 'great' : 'hammer');
        }
        if (!a.data.back && a.t >= 1.15) {
          a.data.back = true;
          if (a.data.great) greatIn(false);
          else hammerIn(false);
        }
      },
      end(a) {
        if (a.data.great) greatIn(false);
        else hammerIn(false);
      },
      pose(P, B, a) {
        strikePose(P, B, a, a.t, a.data.pitch, a.data.great, a.w);
      },
      pot(a, c) {
        if (a.data.great) c.belt = a.w;
      },
    },
    // three ringing strokes with the big hammer (opts.tool 'hammer' for his own small one): world 'strike' { n, of: 3 }
    // at each, the third with a flash ('join'), then 'reforged'; he lifts it high
    reforge: {
      dur: 4.9, freeze: true, ownsL: true, ownsR: true, in: 0.25, out: 0.5,
      start(a) {
        a.data.n = 0;
        a.data.great = (a.data.tool ?? 'great') === 'great';
        a.data.y = strikeAt(a, tmp).y;
        a.data.pitch = strikePitch(a.data.y, a.data.great ? 'great' : 'hammer');
        a.data.done = false;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
        if (a.data.great) greatIn(true);
        else hammerIn(true);
      },
      update(dt, a) {
        const hits = REFORGE_HITS;
        while (a.data.n < 3 && a.t >= hits[a.data.n]) {
          a.data.n++;
          strikeHit(strikeAt(a, tmp), a.data.n, 3, a.data.great ? 'great' : 'hammer', a.data.n === 3);
        }
        if (!a.data.done && a.t >= 3.3) {
          a.data.done = true;
          const at = strikeAt(a, tmp);
          world.emit('reforged', { kind: KIND, x: at.x, y: at.y, z: at.z });
        }
        if (a.data.n === 3 && a.t > 3.6 && a.t < 4.4 && rng.next() < 0.3) {
          const h = handPoint(tmp);
          fx.twinkle(h.x, h.y + 0.2, h.z, 1, 0.25);
        }
      },
      end(a) {
        if (a.data.great) greatIn(false);
        else hammerIn(false);
      },
      pose(P, B, a) {
        const t = a.t, w = a.w;
        // three swings 1.1 s apart (each its own curve, summed: the recoil of one runs into the next wind-up), then the
        // hammer lifted high (3.45 to 4.4)
        let up = 0, down = 0;
        for (const h of REFORGE_HITS) {
          up += keys(t, [h - 0.78, 0, h - 0.34, 1, h - 0.12, 1.05, h - 0.02, 0]);
          down += keys(t, [h - 0.12, 0, h, 1, h + 0.1, 0.85, h + 0.4, 0]);
        }
        swingPose(P, B, Math.min(1.05, up), Math.min(1, down), a.data.pitch, a.data.great, w);
        const lift = keys(t, [3.4, 0, 3.75, 1, 4.35, 1, 4.7, 0]);
        if (lift > 0) {
          P.r(B.armR, -2.7 * lift * w, 0.1 * lift * w, -0.1 * lift * w);
          P.r(B.foreR, -0.3 * lift * w, 0, 0);
          P.r(B.armL, -2.6 * lift * w, -0.1 * lift * w, 0.1 * lift * w);
          P.r(B.foreL, -0.35 * lift * w, 0, 0);
          P.r(B.chest, -0.12 * lift * w, 0, 0);
          P.r(B.head, -0.3 * lift * w, 0, 0);
          if (a.data.great) P.r(B.great, -1.2 * lift * w, 0, 0);
          else P.r(B.hammer, -1.2 * lift * w, 0, 0);
          P.t(B.hips, 0, 0.02 * lift * w * Math.max(0, Math.sin((t - 3.75) * 12)), 0);
        }
      },
      pot(a, c) {
        c.belt = a.w;
      },
    },
    // pick something up and hold it high in both fists (opts.at its world point, opts.item to carry it on: { kind,
    // draw(handMatrix, hero) }, opts.keep false to let go of it at the end); world 'pickup' { phase: 'take' | 'raise' }
    pickup: {
      dur: 3.1, freeze: true, ownsL: true, ownsR: true, in: 0.3, out: 0.5,
      start(a) {
        a.data.took = a.data.raised = false;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
        const y = t?.y !== null && t?.y !== undefined ? (t.y - mover.pos.y) / SCALE : 0.1;
        a.data.reach = y < 0.45 ? 'low' : y > 1.05 ? 'high' : 'mid';
      },
      update(dt, a) {
        if (!a.data.took && a.t >= 0.55) {
          a.data.took = true;
          if (a.data.item) hold(a.data.item);
          if (a.data.item === 'great') greatIn(true);
          emitAt('pickup', { phase: 'take', what: a.data.item?.kind ?? a.data.what ?? null });
        }
        if (!a.data.raised && a.t >= 1.15) {
          a.data.raised = true;
          emitAt('pickup', { phase: 'raise', what: a.data.item?.kind ?? a.data.what ?? null });
        }
        if (a.t > 1.15 && a.t < 2.3 && rng.next() < 0.35) {
          const h = handPoint(tmp);
          fx.twinkle(h.x, h.y + 0.12, h.z, 1, 0.22);
        }
      },
      end(a) {
        // the great hammer goes on to his shoulder (hold('great')); keep: false lets go of what he picked up
        if (a.data.item === 'great') {
          misc.greatOut = false;
          if (a.data.keep === false) shoulderOn(false);
          R.show('great', shoulder.want);
        } else if (a.data.keep === false && held === a.data.item) held = null;
      },
      pose(P, B, a) {
        const t = a.t, w = a.w;
        const r = keys(t, [0.05, 0, 0.45, 1, 0.68, 1, 0.95, 0]); // reaching for it
        const up = keys(t, [0.7, 0, 1.12, 1, 2.3, 1, 2.75, 0]); // held high
        const bob = up * 0.5 * Math.max(0, Math.sin((t - 1.12) * 9)) * (t > 1.12 && t < 1.6 ? 1 : 0);
        const low = a.data.reach === 'low', high = a.data.reach === 'high';
        if (low) {
          P.t(B.hips, 0, -0.2 * r, -0.04 * r);
          P.r(B.thighL, -1.1 * r, 0, 0.1 * r);
          P.r(B.thighR, -1.1 * r, 0, -0.1 * r);
          P.r(B.shinL, 1.45 * r, 0, 0);
          P.r(B.shinR, 1.45 * r, 0, 0);
          P.r(B.footL, -0.35 * r, 0, 0);
          P.r(B.footR, -0.35 * r, 0, 0);
          P.r(B.chest, 0.45 * r, 0, 0);
          P.r(B.head, 0.15 * r, 0, 0);
        } else if (high) {
          P.t(B.hips, 0, 0.03 * r, 0);
          P.r(B.footL, 0.3 * r, 0, 0);
          P.r(B.footR, 0.3 * r, 0, 0);
          P.r(B.head, -0.4 * r, 0, 0);
          P.r(B.chest, -0.1 * r, 0, 0);
        } else {
          P.r(B.chest, 0.2 * r, 0, 0);
          P.r(B.head, 0.12 * r, 0, 0);
        }
        const armA = low ? -0.95 : high ? -2.6 : -1.45;
        for (const [arm, fore, sd] of [[B.armL, B.foreL, 1], [B.armR, B.foreR, -1]]) {
          P.r(arm, armA * r * w, 0, sd * -0.12 * r * w);
          P.r(fore, -0.3 * r * w, 0, 0);
          // held high: both fists up over his head, close together
          P.r(arm, (-2.75 - 0.08 * bob) * up * w, 0, sd * -0.16 * up * w);
          P.r(fore, -0.3 * up * w, 0, 0);
        }
        P.r(B.chest, -0.14 * up * w, 0, 0);
        P.r(B.head, -0.32 * up * w, 0, 0);
        P.t(B.hips, 0, 0.025 * bob * w, 0);
        P.r(B.held, -1.4 * up * w, 0, 0);
        if (a.data.item === 'great') P.r(B.great, -1.4 * up * w, 0, 0);
      },
      pot(a, c) {
        c.belt = a.w;
      },
    },
    // look at a wall mural: up at it, a gauntlet to his chin, the head tilted, a nod (world 'look' { at })
    mural: {
      dur: 3.9, freeze: true, ownsR: true, keepLook: true, in: 0.5, out: 0.6,
      start(a) {
        a.data.looked = false;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
        const dy = t?.y !== null && t?.y !== undefined ? t.y - mover.pos.y - 1.15 : 0.4;
        const d = t ? Math.max(0.5, Math.hypot(t.x - mover.pos.x, t.z - mover.pos.z)) : 1.5;
        a.data.up = clamp(Math.atan2(dy, d), -0.2, 0.7);
      },
      update(dt, a) {
        if (!a.data.looked && a.t > 0.6) {
          a.data.looked = true;
          const t = atOf(a.data);
          emitAt('look', { at: t ? [t.x, t.y, t.z] : null });
        }
      },
      pose(P, B, a) {
        const w = a.w, t = a.t;
        const chin = sstep(0.4, 0.9, t) * (1 - sstep(2.9, 3.4, t));
        const tilt = Math.sin(t * 1.6) * sstep(0.9, 1.4, t) * (1 - sstep(2.6, 3.0, t));
        const nod = Math.sin(clamp01((t - 2.9) / 0.5) * TAU) * (t > 2.9 && t < 3.4 ? 1 : 0);
        P.r(B.head, (-a.data.up + 0.18 * nod) * w, 0.05 * w, 0.12 * tilt * w);
        P.r(B.chest, -0.06 * w, 0, 0);
        P.r(B.armR, -1.0 * chin * w, -0.45 * chin * w, 0.32 * chin * w);
        P.r(B.foreR, -2.0 * chin * w, 0.3 * chin * w, 0);
        P.t(B.hips, 0, -0.005 * w, -0.02 * w);
      },
    },
    // pet a cat (low: a crouch, three pats) or the tortoise (high: on tiptoe) (opts.at its head); world 'pet'
    pet: {
      dur: 2.4, freeze: true, ownsR: true, in: 0.35, out: 0.45,
      start(a) {
        a.data.petted = false;
        const t = atOf(a.data);
        if (t) hero.face(t.x, t.z);
        const y = t?.y !== null && t?.y !== undefined ? (t.y - mover.pos.y) / SCALE : 0.3;
        a.data.reach = a.data.high ? 'high' : y < 0.55 ? 'low' : y > 1.1 ? 'high' : 'mid';
      },
      update(dt, a) {
        if (!a.data.petted && a.t >= 0.75) {
          a.data.petted = true;
          const t = atOf(a.data);
          emitAt('pet', { at: t ? [t.x, t.y, t.z] : null, reach: a.data.reach });
        }
      },
      pose(P, B, a) {
        const w = a.w, t = a.t;
        const pat = Math.max(0, Math.sin((t - 0.7) * 11)) * sstep(0.6, 0.75, t) * (1 - sstep(1.75, 1.9, t));
        const r = a.data.reach;
        if (r === 'low') {
          P.t(B.hips, 0, -0.17 * w, -0.03 * w);
          P.r(B.thighL, -0.95 * w, 0, 0.12 * w);
          P.r(B.thighR, -0.7 * w, 0, -0.1 * w);
          P.r(B.shinL, 1.3 * w, 0, 0);
          P.r(B.shinR, 1.05 * w, 0, 0);
          P.r(B.footL, -0.3 * w, 0, 0);
          P.r(B.footR, -0.3 * w, 0, 0);
          P.r(B.chest, 0.42 * w, 0, 0);
          P.r(B.head, 0.12 * w, 0, 0);
          P.r(B.armR, (-0.9 + 0.16 * pat) * w, 0.1 * w, 0.06 * w);
          P.r(B.foreR, -0.4 * w, 0, 0);
        } else if (r === 'high') {
          P.t(B.hips, 0, 0.03 * w, 0);
          P.r(B.footL, 0.3 * w, 0, 0);
          P.r(B.footR, 0.3 * w, 0, 0);
          P.r(B.head, -0.38 * w, 0, 0);
          P.r(B.chest, -0.06 * w, 0, 0);
          P.r(B.armR, (-2.45 + 0.16 * pat) * w, 0.1 * w, 0.05 * w);
          P.r(B.foreR, -0.45 * w, 0, 0);
        } else {
          P.r(B.chest, 0.15 * w, 0, 0);
          P.r(B.armR, (-1.5 + 0.18 * pat) * w, 0.1 * w, 0.05 * w);
          P.r(B.foreR, -0.45 * w, 0, 0);
        }
        P.r(B.handR, 0.3 * pat * w, 0, 0);
      },
    },
    // both fists up and a little hop (the finale)
    cheer: {
      dur: 1.7, freeze: true, ownsR: true, in: 0.2, out: 0.4,
      update(dt, a, s) {
        const t = a.t;
        s.lift = 0.12 * Math.max(0, Math.sin(clamp01((t - 0.35) / 0.4) * Math.PI)) + 0.07 * Math.max(0, Math.sin(clamp01((t - 0.85) / 0.32) * Math.PI));
      },
      end(a, s) {
        s.lift = 0;
      },
      pose(P, B, a) {
        const w = a.w;
        const sh = Math.sin(a.t * 14) * 0.12 * sstep(0.3, 0.45, a.t) * (1 - sstep(1.2, 1.4, a.t));
        P.r(B.armR, (-2.85 + sh) * w, 0, -0.35 * w);
        P.r(B.foreR, -0.25 * w, 0, 0);
        P.r(B.armL, (-1.9 - sh) * w, 0, 0.4 * w);
        P.r(B.foreL, -0.5 * w, 0, 0);
        P.r(B.head, -0.25 * w, 0, 0);
        P.r(B.chest, -0.1 * w, 0, 0);
      },
    },

    // ---- idles ----
    // wipes his brow with the back of a gauntlet, a puffed 'phew'
    wipe: {
      dur: 2.4, freeze: true, cancelOnMove: true, ownsR: true, in: 0.35, out: 0.45,
      pose(P, B, a) {
        const w = a.w, t = a.t;
        const across = sstep(0.55, 1.25, t);
        const ph = keys(t, [1.3, 0, 1.55, 1, 2.0, 0]);
        P.r(B.armR, -2.15 * w, (-0.55 + 0.9 * across) * w, 0.55 * w);
        P.r(B.foreR, -1.85 * w, 0, 0);
        P.r(B.head, (-0.12 + 0.1 * ph) * w, (0.18 - 0.3 * across) * w, 0.06 * w);
        P.r(B.chest, -0.05 * w, 0, 0);
        P.s(B.chest, 1 + 0.03 * ph * w, 1 + 0.02 * ph * w, 1 + 0.03 * ph * w);
      },
    },
    // an idle puff on the pot (a small flare)
    puff: {
      dur: 1.55, freeze: true, cancelOnMove: true, ownsL: true, in: 0.3, out: 0.5,
      start(a) {
        a.data.done = false;
      },
      update(dt, a) {
        if (!a.data.done && a.t >= 0.6) {
          a.data.done = true;
          flareNow(0.45, true);
        }
      },
      pose(P, B, a, s) {
        actions.potBlow.pose(P, B, a, s);
      },
      pot(a, c) {
        c.hold = 0.5 * a.w;
      },
    },
    // flips the hammer: off the belt, up spinning, caught, back on the belt
    flip: {
      dur: 2.3, freeze: true, cancelOnMove: true, ownsR: true, in: 0.25, out: 0.4,
      start(a) {
        a.data.drawn = a.data.back = false;
      },
      update(dt, a) {
        if (!a.data.drawn && a.t > 0.25) {
          a.data.drawn = true;
          hammerIn(true);
        }
        if (!a.data.back && a.t > 1.95) {
          a.data.back = true;
          hammerIn(false);
        }
      },
      end() {
        hammerIn(false);
      },
      // the toss (0.62 to 1.22 s): it leaves his fist as he held it, climbs up beside his head end over end, and drops
      // back into his fist (framePose flies it on the 'air' bone)
      air(a) {
        const u = (a.t - 0.62) / 0.6;
        if (u <= 0 || u >= 1) return null;
        return { h: 0.75 * Math.sin(Math.PI * u), spin: -TAU * u, k: Math.sin(Math.PI * u) };
      },
      pose(P, B, a) {
        const w = a.w, t = a.t;
        const grab = keys(t, [0.05, 0, 0.2, 1, 0.34, 0]) + keys(t, [1.75, 0, 1.92, 1, 2.1, 0]);
        const hold = keys(t, [0.25, 0, 0.5, 1, 1.6, 1, 1.85, 0]);
        // the toss: from 0.62 to 1.22 the hammer leaves his fist, up and over once (its own bone, in the fist's frame,
        // whose +z points up while his forearm is level)
        const u = clamp01((t - 0.62) / 0.6);
        const air = t > 0.62 && t < 1.22 ? Math.sin(Math.PI * u) : 0;
        const dip = keys(t, [0.5, 0, 0.6, 1, 0.68, 0]) + keys(t, [1.2, 0, 1.28, 1, 1.4, 0]);
        P.r(B.armR, 0.3 * grab, 0, -0.22 * grab);
        P.r(B.foreR, -0.5 * grab, 0, 0);
        // (the fist out to his side, so the hammer flies up beside his head, not across his face)
        P.r(B.armR, (-0.5 + 0.15 * dip) * hold, 0.15 * hold, -0.5 * hold);
        P.r(B.foreR, (-1.2 + 0.2 * dip) * hold, 0, 0);
        P.r(B.chest, 0, 0.12 * hold * w, 0.04 * hold * w);
        P.r(B.hammer, -1.45 * hold, 0, 0);
        P.r(B.head, (-0.12 * hold - 0.42 * air) * w, -0.32 * hold * w, 0.08 * hold * w);
      },
    },
    // pulls the goggles down over his eyes, looks round, pushes them back up
    goggles: {
      dur: 3.5, freeze: true, cancelOnMove: true, ownsR: true, in: 0.3, out: 0.4,
      pose(P, B, a) {
        const w = a.w, t = a.t;
        const hand = keys(t, [0.05, 0, 0.35, 1, 0.75, 1, 1.0, 0]) + keys(t, [2.45, 0, 2.7, 1, 3.05, 1, 3.25, 0]);
        const on = keys(t, [0.35, 0, 0.72, 1, 2.7, 1, 3.05, 0]);
        const look = Math.sin((t - 1.0) * 2.6) * sstep(1.0, 1.3, t) * (1 - sstep(2.2, 2.5, t));
        P.r(B.armR, -2.25 * hand * w, -0.1 * hand * w, 0.28 * hand * w);
        P.r(B.foreR, -1.6 * hand * w, 0, 0);
        P.r(B.goggles, 0.6 * on, 0, 0);
        P.r(B.head, (-0.08 * hand + 0.05 * on) * w, 0.55 * look * w, -0.06 * look * w);
        P.r(B.chest, 0, 0.12 * look * w, 0);
      },
    },

    // ---- riding the mine cart: knees bent, a fist on the rim, the pot held out ahead like a lamp ----
    ride: {
      dur: 1.2, freeze: 0, ownsL: true, ownsR: true, in: 0.3, out: 0.4,
      update(dt, a, s) {
        if (rideFn) a.t = Math.min(a.t, 0.6);
        s.moveK *= 1 - a.w;
      },
      end() {
        if (rideFn) rideStop();
      },
      pose(P, B, a, s) {
        const w = a.w;
        const lf = clamp(ride.aF * 0.05, -0.25, 0.25), ll = clamp(ride.aL * 0.05, -0.2, 0.2);
        const jig = 0.008 * Math.sin(s.time * 21) * Math.sin(s.time * 6.3) * clamp01(Math.hypot(ride.vx, ride.vz) / 3);
        P.t(B.hips, 0, (-0.07 + jig) * w, 0);
        P.r(B.hips, 0, 0, ll * w);
        P.r(B.thighL, -0.42 * w, 0, 0.08 * w);
        P.r(B.thighR, -0.42 * w, 0, -0.08 * w);
        P.r(B.shinL, 0.7 * w, 0, 0);
        P.r(B.shinR, 0.7 * w, 0, 0);
        P.r(B.footL, -0.28 * w, 0, 0);
        P.r(B.footR, -0.28 * w, 0, 0);
        P.r(B.chest, (0.12 - lf) * w, 0, -ll * 0.6 * w);
        P.r(B.head, (-0.08 + lf * 0.5) * w, 0, 0);
        P.r(B.armR, -0.75 * w, 0.1 * w, 0.05 * w);
        P.r(B.foreR, -0.7 * w, 0, 0);
        P.r(B.armL, -1.45 * w, 0.15 * w, -0.05 * w);
        P.r(B.foreL, -0.25 * w, 0, 0);
      },
      pot(a, c) {
        c.hold = 0.15 * a.w;
      },
    },

    // ---- sitting (sitAt): on a bench, the feet down, or on the ground, the legs out; warming his hands ----
    sit: {
      dur: 1.5, freeze: 0, ownsL: true, ownsR: true, in: 0.45, out: 0.45,
      update(dt, a, s) {
        if (seat) a.t = Math.min(a.t, 0.75);
        s.moveK *= 1 - a.w;
      },
      end() {
        if (seat) standUp();
      },
      pose(P, B, a, s) {
        const w = a.w;
        const st = seat || DEFAULT_SEAT;
        const bench = st.mode === 'bench';
        P.t(B.hips, 0, -st.drop * w, 0.04 * w);
        P.r(B.chest, (bench ? 0.12 : 0.02) * w, 0, 0);
        P.r(B.head, (bench ? 0.08 : 0.0) * w, 0, 0);
        if (bench) {
          P.r(B.thighL, -1.5 * w, 0, 0.1 * w);
          P.r(B.thighR, -1.5 * w, 0, -0.1 * w);
          P.r(B.shinL, 1.42 * w, 0, 0);
          P.r(B.shinR, 1.42 * w, 0, 0);
        } else {
          P.r(B.thighL, -1.35 * w, 0, 0.2 * w);
          P.r(B.thighR, -1.35 * w, 0, -0.2 * w);
          P.r(B.shinL, 0.35 * w, 0, 0);
          P.r(B.shinR, 0.35 * w, 0, 0);
          P.r(B.footL, 0.25 * w, 0, 0);
          P.r(B.footR, 0.25 * w, 0, 0);
        }
        // warming his hands: both held out to the fire, palms forward, now and then rubbed together
        const warm = st.warm !== false ? 1 : 0;
        const t = s.time;
        const rub = Math.max(0, Math.sin(t * 0.9)) ** 6 * warm;
        const rr = Math.sin(t * 13) * rub;
        for (const [arm, fore, hand, sd] of [[B.armL, B.foreL, B.handL, 1], [B.armR, B.foreR, B.handR, -1]]) {
          P.r(arm, (-1.15 * warm - 0.3 * (1 - warm)) * w, sd * -0.2 * w * warm, (sd * -0.12 * warm - sd * 0.2 * rub + sd * 0.12 * (1 - warm)) * w);
          P.r(fore, (-0.45 * warm - 0.9 * (1 - warm) - 0.25 * rub) * w, sd * (0.04 * rr) * w, 0);
          P.r(hand, -0.6 * warm * w * (1 - rub), 0, 0);
        }
        P.r(B.head, (0.1 * warm) * w, 0, 0);
      },
      pot(a, c) {
        const st = seat || DEFAULT_SEAT;
        c.ground = a.w;
        c.gx = st.pot[0];
        c.gy = st.pot[1];
        c.gz = st.pot[2];
      },
    },
  };
  actions.reach = actions.interact;
  // stills (pose()): the kit runs an action's update once at the posed moment (dt 0); one-shot effects and world
  // events (a slam's flash and 'slam', a pump, a strike) stay out of stills, so nothing reacts to a pose and nothing
  // lingers in the next still. The cheer's hop is a pose, so it keeps its update.
  for (const def of Object.values(actions)) {
    if (!def.update || def === actions.cheer || def.__still) continue;
    const u = def.update;
    def.update = function update(dt, a, s, h) {
      if (s.frozen && dt === 0) return undefined;
      return u.call(this, dt, a, s, h);
    };
    def.__still = true;
  }
  // a seat for stills (pose('sit')): a bench at knee height
  const DEFAULT_SEAT = { mode: 'bench', drop: 0.02, warm: true, pot: [0.4, 0, 0.135] };

  /** 0 hands up on the bellows lever .. 1 pulled down (three pulls) */
  function pumpCurve(t) {
    return keys(t, [0.4, 0, 0.62, 0, 1.0, 1, 1.18, 1, 1.55, 0, 2.0, 1, 2.18, 1, 2.55, 0, 3.0, 1, 3.15, 1, 3.5, 0]);
  }
  /** one strike's swing at time k into it: { up (overhead), down (struck) } */
  function strikeCurve(k, hit) {
    return {
      up: keys(k, [0.12, 0, hit - 0.32, 1, hit - 0.12, 1.05, hit - 0.02, 0]),
      down: keys(k, [hit - 0.12, 0, hit, 1, hit + 0.1, 0.85, hit + 0.42, 0]),
    };
  }
  /** a strike's arms: up overhead, then down to the arm pitch that lands it (great: both hands on the haft) */
  function swingPose(P, B, up, down, pitch, great, w) {
    const twoHands = great ? 1 : 0;
    P.r(B.armR, (-2.8 * up + pitch * down) * w, 0.1 * up * w, (-0.08 * up + 0.12 * twoHands * down) * w);
    P.r(B.foreR, (-0.7 * up - 0.15 * down) * w, 0, 0);
    P.r(B.chest, (-0.16 * up + 0.22 * down) * w, (0.1 * up - 0.05 * down) * (1 - twoHands) * w, 0);
    P.r(B.head, (-0.15 * up + 0.12 * down) * w, 0, 0);
    P.t(B.hips, 0, (0.012 * up - 0.06 * down) * w, 0);
    for (const [th, sh] of [[B.thighL, B.shinL], [B.thighR, B.shinR]]) {
      P.r(th, -0.2 * down * w, 0, 0);
      P.r(sh, 0.35 * down * w, 0, 0);
    }
    if (great) {
      // the left fist on the haft under the right one
      P.r(B.armL, (-2.75 * up + pitch * down) * w, -0.1 * up * w, (0.05 * up - 0.18 * down) * w);
      P.r(B.foreL, (-0.75 * up - 0.2 * down) * w, 0, 0);
      P.r(B.great, 0.25 * down * w, 0, 0);
    } else {
      P.r(B.hammer, 0.15 * down * w, 0, 0);
    }
  }
  /** strike (one): drawn, up, down, back */
  function strikePose(P, B, a, t, pitch, great, w) {
    const grab = great ? 0 : keys(t, [0, 0, 0.12, 1, 0.22, 0]) + keys(t, [1.02, 0, 1.14, 1, 1.3, 0]);
    P.r(B.armR, 0.3 * grab, 0, -0.22 * grab);
    P.r(B.foreR, -0.5 * grab, 0, 0);
    const c = strikeCurve(t, 0.66);
    swingPose(P, B, c.up, c.down, pitch, great, w);
  }
  /** the right fist's world point (the last drawn frame's) */
  function handPoint(out) {
    if (misc.drawnAt >= 0) return R.worldPoint(B.handR, FIST_R[0], FIST_R[1], FIST_R[2], out);
    return ahead(0.1, -0.25, 1.3, out);
  }

  // ---- the hero (the kit's makeHero) -------------------------------------------------------------------------
  hero = makeHero(ctx, {
    kind: KIND,
    label: 'Smith',
    rig: R,
    scale: SCALE,
    size: { height: HEIGHT, radius: RADIUS },
    focus: 0.78,
    move: { walk: WALK, run: RUN, accel: 9.5, turnRate: 11, maxStep: 0.5, maxWade: 0.3, wadeSlow: 1.4 },
    gait: GAIT,
    pool: { rx: 0.48, rz: 0.38, strength: 1 },
    idles: IDLES,
    lights: [
      { name: 'pot', bone: 'pot', at: [POT_AT[0], POT_AT[1] + 0.1, POT_AT[2]], radius: POTLIGHT.radius, color: POTLIGHT.color, intensity: POTLIGHT.intensity, flicker: 0 },
      // a soft warm light on his face and chest from the pot below (too short to reach the ground)
      { name: 'face', bone: 'chest', at: [0.06, 0.93, 0.36], radius: 0.62, color: '#ffa860', intensity: 0.8, flicker: 0 },
      // the slam's and a strike's flash (free: placed where the hammer lands)
      { name: 'flash', radius: 3.0, color: '#ffc27a', intensity: 3.0, flicker: 0, on: false },
      // the Old Smith's lantern on the chain (egg 12), off until found
      { name: 'lantern', bone: 'pot', at: [POT_HOOK[0] - 0.035, POT_HOOK[1] - 0.055, POT_HOOK[2]], radius: 2.4, color: '#ffd27a', intensity: 1.1, flicker: 'lantern', on: false },
    ],
    actions,
    pick: (s, h) => pickFront(h),
    onKey(name, down, s, h, target) {
      if (name === 'second') {
        if (!down || rideFn) return true;
        if (seat) {
          flareNow(0.7);
          return true;
        }
        // (not in the middle of a slam or a story action: those keep both hands busy)
        if (s.act && !IDLE_NAMES.has(s.act.name) && s.act.def.freeze && s.act.name !== 'interact') return true;
        if (!s.act || s.act.name !== 'potBlow') hero.play('potBlow');
        return true;
      }
      if (name === 'signature') {
        if (!down || rideFn) return true;
        if (seat) {
          if (seat.t > 0.4) standUp();
          return true;
        }
        signature();
        return true;
      }
      if (name === 'interact') {
        if (down && seat && !target && seat.t > 0.4) {
          standUp();
          return true;
        }
      }
      return false;
    },
    update(dt, s, h) {
      frameUpdate(dt, s, h);
    },
    pose(P, B, s, h) {
      framePose(P, B, s, h);
    },
    draw(s, h) {
      frameDraw(s, h);
    },
    onStep(side, ev) {
      if (ev.surface === 'ash') stamp(ev.x, ev.z, mover.facing, side, 'ash');
    },
  });
  mover = hero.mover;
  potLight = hero.light('pot');
  faceLight = hero.light('face');
  flashLight = hero.light('flash');
  lanternLight = hero.light('lantern');
  for (const l of [potLight, faceLight, flashLight, lanternLight]) l.night = false; // they shine by day too (the pot a little)
  const potColor = potLight.color.slice(); // linear rgb (the engine's), lerped towards gold for the golden ember
  wrapMover();
  R.show('hammerHand', false);
  R.show('great', false);
  R.show('lantern', false);

  // E: the nearest interactable in front of him (within reach), never one behind his back
  function pickFront(h) {
    const p = h.pos, f = mover.facing, fx0 = Math.sin(f), fz0 = Math.cos(f);
    const reach = 0.95 + RADIUS * 2;
    let best = null, bs = Infinity;
    for (const o of world.interactables) {
      if (o.enabled === false || o.lightable) continue;
      const dx = o.pos.x - p.x, dz = o.pos.z - p.z;
      const dc = Math.hypot(dx, dz);
      const d = dc - (o.r ?? 0);
      if (d > reach) continue;
      if (o.pos.y !== undefined && Math.abs(o.pos.y - p.y) > 3.2) continue;
      const cos = dc > 1e-3 ? (dx * fx0 + dz * fz0) / dc : 1;
      if (cos < -0.25 && d > 0.25) continue; // behind him
      const score = d + (1 - cos) * 0.45;
      if (score < bs) {
        bs = score;
        best = o;
      }
    }
    return best || false;
  }

  /** Space: the hammer slam (not while riding, sitting or in the air) */
  function signature() {
    if (mover.air || hero.state.frozen || rideFn) return 'none';
    const a = hero.state.act;
    if (a && (a.name === 'hammerSlam' || (!IDLE_NAMES.has(a.name) && a.def.freeze && a.name !== 'potBlow'))) return 'busy';
    hero.play('hammerSlam');
    return 'slam';
  }

  // ---- every step: the pot's swing, its light and glow, motes, the apron, the bandana, the flash ----
  function frameUpdate(dt, s) {
    stepsUpdate(dt);
    const f = mover.facing, sf = Math.sin(f), cf = Math.cos(f);
    const vx = mover.vel.x, vz = mover.vel.z;
    if (!dr.init) {
      dr.vx = vx;
      dr.vz = vz;
      dr.turn = mover.turnVel || 0;
      dr.init = true;
    }
    const ax = clamp((vx - dr.vx) / dt, -30, 30), az = clamp((vz - dr.vz) / dt, -30, 30);
    dr.vx = vx;
    dr.vz = vz;
    const tv = mover.turnVel || 0;
    const dTurn = clamp((tv - dr.turn) / dt, -60, 60);
    dr.turn = tv;
    const aF = ax * sf + az * cf;
    const aL = ax * cf - az * sf + mover.speed * tv;
    if (rideFn) {
      ride.aF += (aF - ride.aF) * (1 - Math.exp(-dt * 6));
      ride.aL += (aL - ride.aL) * (1 - Math.exp(-dt * 6));
      ride.vx = vx;
      ride.vz = vz;
    }
    // the pot arm's own swing with the walk: the hook's fore and aft offset, its acceleration
    const arA = (0.36 + 0.46 * s.runK) * GAIT.arms * GAIT.armL;
    const armAng = arA * Math.cos(s.phase * TAU) * s.moveK;
    const hf = -0.36 * SCALE * Math.sin(armAng);
    const hv = (hf - dr.hf) / dt;
    const ha = clamp((hv - dr.hv) / dt, -40, 40);
    dr.hf = hf;
    dr.hv = hv;
    const posed = !!s.frozen;
    const potF = aF - dTurn * 0.3 + ha;
    const potL = aL + dTurn * 0.1;
    potX.step(dt, posed ? 0 : (potF / L_POT) * 0.85);
    potZ.step(dt, posed ? 0 : (-potL / L_POT) * 0.85);
    // a chain's jingle when it swings hard (for the sound)
    misc.chainT -= dt;
    if (misc.chainT <= 0 && Math.abs(potX.v) + Math.abs(potZ.v) > 5 && !posed) {
      misc.chainT = 0.45;
      emitAt('chain', { k: clamp01((Math.abs(potX.v) + Math.abs(potZ.v)) / 10) });
    }
    // the apron's flap, the bandana's tails and the ponytail (the wind in a fire blizzard tugs them)
    const w = env.wind, ws = env.windStrength ?? 0.3;
    const wF = (w.x * sf + w.y * cf) * ws * 1.8 - mover.speed * 0.3;
    const wL = (w.x * cf - w.y * sf) * ws * 1.8;
    const flut = Math.sin(s.time * 11.5 + Math.sin(s.time * 2.1) * 2) * (0.07 * ws + 0.03 * mover.speed);
    apronS.step(dt, clamp(-wF * 0.12, -0.25, 0.2) + flut * 0.3, aF * 0.35 - s.bobA * 0.03);
    tailP.step(dt, clamp(-wF * 0.55, -0.2, 1.1) + flut, -s.bobA * 0.03 + aF * 0.6);
    tailR.step(dt, clamp(wL * 0.6, -0.8, 0.8) + flut * 0.5, -aL * 0.5);
    ponyP.step(dt, 0, -aF * 1.6 + s.bobA * 0.5);
    ponyR.step(dt, 0, aL * 1.6);
    // the pot's light and its glow: breathing, the flare, the dip after the tip, the golden ember, the hour
    const t = world.time;
    pot.level += (pot.goal - pot.level) * (1 - Math.exp(-dt * 2.5));
    if (pot.flareHold > 0) pot.flareHold -= dt;
    else pot.flare *= Math.exp(-dt * 1.7);
    if (pot.flare < 0.002) pot.flare = 0;
    pot.dim = Math.max(0, pot.dim - dt / 1.9);
    const dimK = 1 - 0.65 * Math.sin(Math.min(1, pot.dim) * Math.PI * 0.5);
    if (pot.goldT > 0) pot.goldT = Math.max(0, pot.goldT - dt);
    pot.gold += ((pot.goldT > 0 ? 1 : 0) - pot.gold) * (1 - Math.exp(-dt * 1.5));
    // (C1: the flicker a touch stronger)
    pot.breath = 1 + 0.095 * Math.sin(t * 1.85 + 0.7 * Math.sin(t * 0.47)) + 0.05 * Math.sin(t * 5.3 + 1.1) * Math.sin(t * 3.1);
    const fl = pot.flare;
    const lamps = U.uLamps.value;
    const day = POTLIGHT.day + (1 - POTLIGHT.day) * lamps;
    const lv = Math.max(0, pot.level);
    // (the golden ember: a wider, brighter, yellow-gold pool, plainly not the orange one)
    const r0 = POTLIGHT.radius + (POTLIGHT.radiusNight - POTLIGHT.radius) * lamps;
    potLight.radius = (r0 + (Math.max(r0, POTLIGHT.flareRadius) - r0) * Math.min(1, fl)) * (0.7 + 0.3 * Math.min(1, lv)) * (1 + 0.3 * pot.gold);
    potLight.k = lv * dimK * pot.breath * (1 + (POTLIGHT.flareK - 1) * fl) * day * (1 + (POTLIGHT.nightK - 1) * lamps) * (1 + 0.45 * pot.gold);
    faceLight.k = Math.min(1.3, lv) * dimK * pot.breath * (1 + 0.6 * fl) * (0.15 + 0.85 * lamps);
    const ek = lv * dimK * pot.breath * (1 + 0.9 * fl);
    emberE.copy(emberBase).lerp(emberGold, pot.gold).multiplyScalar(ek);
    // (the glow's rings don't follow the emissive, so they go with the level: none when the pot is out)
    if (emberGlow) emberGlow.value = glowBase * Math.min(1.6, lv * dimK) * (1 + 0.45 * fl) * (1 + 0.35 * pot.gold);
    for (let i = 0; i < 3; i++) potLight.color[i] = potColor[i] + (GOLD_LIGHT[i] - potColor[i]) * pot.gold;
    // the coal and the holes on the gold ramp, the gold rim on the pot, from half way in
    const goldOn = pot.gold > 0.5;
    if (goldOn !== misc.goldOn) {
      misc.goldOn = goldOn;
      emberRamp.value = goldOn ? emberRampGold : emberRampOwn;
      R.show('goldRim', goldOn);
    }
    // (R2-C1) his copper crown shows while the bandana is off his head (egg 13's geyser hat)
    R.show('bareHair', !R.shown('bandana'));
    // the flash (a slam, a strike) fades fast
    if (misc.flash > 0) {
      misc.flash = Math.max(0, misc.flash - dt);
      const u = misc.flash / (misc.flashLife || 0.3);
      flashLight.k = (misc.flashK || 1) * u * u;
      if (misc.flash <= 0) hero.setLight('flash', false);
    }
    lanternLight.k = pot.lantern ? 0.75 + 0.25 * lamps : 0;
    // ember motes off the coal now and then (more when he runs, a burst when it flares)
    pot.moteT -= dt * (1 + 2.5 * fl + 1.4 * s.runK) * Math.min(1, lv);
    if (pot.moteT <= 0 && lv > 0.1) {
      pot.moteT = 0.35 + rng.next() * 0.9;
      const m = potMouth();
      fx.mote(m.x, m.y + 0.03, m.z, 1 + fl);
    }
    // gold sparkles rising off the golden ember (about seven a second), and a twinkle round the pot now and then
    if (pot.gold > 0.2) {
      pot.goldMoteT = (pot.goldMoteT ?? 0) - dt * 7 * pot.gold;
      while (pot.goldMoteT <= 0) {
        pot.goldMoteT += 0.6 + rng.next() * 0.8;
        const m = potMouth();
        fx.goldMote(m.x, m.y + 0.04, m.z);
      }
      if (rng.next() < 0.12 * pot.gold) {
        const m = potMouth();
        fx.twinkle(m.x, m.y - 0.04, m.z, 1, 0.14);
      }
    }
    // the shoulder carry eases in and out
    const sw = shoulder.want ? 1 : 0;
    shoulder.k += (sw - shoulder.k) * (1 - Math.exp(-dt * 6));
    if (!shoulder.want && shoulder.k < 0.02 && !misc.greatOut) R.show('great', false);
    // the bellows' pull, for whoever animates the lever (0 when not pumping)
    if (!s.act || s.act.name !== 'bellows') misc.pumpK = 0;
    // a fall off something: a puff of ash where he lands
    for (const e of mover.events) {
      if (e.type !== 'land') continue;
      const surf = world.surfaceAt(e.x, e.z);
      if (surf === 'ash' || surf === 'cinder') fx.ash(e.x, mover.pos.y, e.z, 6, { spread: 0.2, up: 0.6, out: 0.6 });
      if (surf === 'ash') for (const sd of [1, -1]) stamp(e.x + cf * 0.1 * sd, e.z - sf * 0.1 * sd, f, sd, surf);
    }
    // sitting: a stick held for a moment gets him up (after a short grace, so the key that sat him down doesn't)
    if (seat && seat.t > 0.6 && s.active && Math.abs(seatIn.x) + Math.abs(seatIn.z) > 0.3) standUp();
  }
  const seatIn = { x: 0, z: 0 };

  // ---- every drawn frame: the always-there pose (after the base and the action) ----
  function framePose(P, B, s) {
    const a = s.act, def = a?.def;
    const ownL = def?.ownsL ? a.w : 0;
    const ownR = def?.ownsR ? a.w : 0;
    const m = s.moveK, rn = s.runK;
    // the pot arm: a little out from his side and forward, so the pot hangs clear of his boot
    const k = 1 - ownL;
    P.r(B.armL, (-0.1 - 0.05 * rn) * k, 0.05 * k, (0.24 + 0.06 * rn) * k);
    P.r(B.foreL, (-0.38 - 0.2 * rn) * k, 0.12 * k, 0);
    // the great hammer on his right shoulder: the arm up, the fist in front of the shoulder, the head behind it
    const sk = shoulder.k * (1 - ownR);
    if (sk > 0.001) {
      const arA = (0.36 + 0.46 * rn) * GAIT.arms * GAIT.armR;
      P.r(B.armR, (arA * Math.cos(s.phase * TAU) * m - 0.42) * sk, 0.1 * sk, -0.12 * sk);
      P.r(B.foreR, -1.85 * sk, 0.25 * sk, 0);
      P.r(B.handR, 0.1 * sk, 0, 0);
      P.r(B.great, -1.95 * sk, -0.05 * sk, 0.12 * sk);
      P.r(B.chest, 0, 0.05 * sk, -0.03 * sk);
    }
    // the apron's skirt: kept clear of the knee that comes forward, and flapping
    const thL = P.a[B.thighL * 9], thR = P.a[B.thighR * 9];
    const fwdK = Math.min(thL, thR);
    const lap = Math.min(0, fwdK + 0.12) * 0.86;
    P.r(B.apron, lap + apronS.x * (1 - sstep(-0.6, -1.0, fwdK)), 0, 0.15 * (thR - thL) * (1 - sstep(-0.5, -1, fwdK)));
    // the bandana's tails and the ponytail
    P.r(B.tailA, 0.25 + tailP.x * 0.8, 0, tailR.x * 0.6 + 0.08);
    P.r(B.tailB, 0.22 + tailP.x * 0.75 + 0.05 * Math.sin(s.time * 9.7) * Math.abs(tailR.x), 0, tailR.x * 0.55 - 0.08);
    P.r(B.pony, ponyP.x - 0.1 * P.a[B.head * 9], 0, ponyR.x);
    // the hammer in the air (the flip): the 'air' bone takes the hammer's place in the body's frame at the toss, turned
    // as his fist held it, then spun about its own crosswise axis and lifted
    const air = def?.air ? def.air(a) : null;
    if (air) {
      fkMatrix(R, P, CHAIN_HAMMER, _am);
      _ap.setFromMatrixPosition(_am);
      _aq.setFromRotationMatrix(_am).multiply(_aq2.setFromAxisAngle(AXIS_X, air.spin));
      _ae.setFromQuaternion(_aq, 'YXZ');
      const o = B.air * 9;
      P.a[o] = _ae.x;
      P.a[o + 1] = _ae.y;
      P.a[o + 2] = _ae.z;
      // (out to his right and a touch back as it climbs, so it flies beside his head, not across his face)
      P.a[o + 3] = _ap.x - FIST_R[0] - 0.3 * air.k;
      P.a[o + 4] = _ap.y - FIST_R[1] + air.h;
      P.a[o + 5] = _ap.z - FIST_R[2] - 0.2 * air.k;
    }
    if (!!air !== misc.inAir) {
      misc.inAir = !!air;
      R.show('hammerAir', misc.inAir);
      R.show('hammerHand', misc.hammerOut && !misc.inAir);
    }
    // the pot: hung from the fist (or the belt hook), held by its bail and tipped, or set on the ground
    ctl.belt = ctl.grip = ctl.ground = ctl.hold = ctl.tipX = ctl.tipZ = 0;
    if (def?.pot) def.pot(a, ctl, s);
    fkPoint(R, P, CHAIN_L, POT_HOOK[0], POT_HOOK[1], POT_HOOK[2], hHand);
    jt.copy(hHand);
    if (ctl.belt > 0.001) {
      fkPoint(R, P, CHAIN_HIPS, BELT_HOOK[0], BELT_HOOK[1], BELT_HOOK[2], hBelt);
      jt.lerp(hBelt, ctl.belt);
    }
    const free = 1 - Math.max(ctl.grip, ctl.ground);
    const hold = Math.max(ctl.hold, 1 - free);
    let rx = potX.a * (1 - hold), rz = potZ.a * (1 - hold);
    if (ctl.grip > 0.001) {
      // held by its bail just under the fist, turned by the tip (about its own middle)
      fkPoint(R, P, CHAIN_L, FIST_L[0], FIST_L[1] - 0.1, FIST_L[2] + 0.05, cGrip);
      potJoint(cGrip, ctl.tipX, ctl.tipZ, jg);
      jt.lerp(jg, ctl.grip);
      rx += ctl.tipX * ctl.grip;
      rz += ctl.tipZ * ctl.grip;
    }
    if (ctl.ground > 0.001) {
      cGrip.set(ctl.gx, ctl.gy + 0.095, ctl.gz);
      potJoint(cGrip, 0, 0, jg);
      jt.lerp(jg, ctl.ground);
    }
    pot.hook.copy(jt);
    P.t(B.pot, jt.x - POT_HOOK[0], jt.y - POT_HOOK[1], jt.z - POT_HOOK[2]);
    P.r(B.pot, rx, 0, rz);
  }
  /** the pot bone's joint that puts the pot's middle at c (body frame) when it is turned (ax, az) about its hook */
  function potJoint(c, ax, az, out) {
    _qe.set(ax, 0, az, 'YXZ');
    _qv.set(0, -POT_LEN, 0).applyEuler(_qe);
    return out.copy(c).sub(_qv);
  }

  // ---- after the kit placed him: remember where the pot and his mouth are, draw what he carries ----
  function frameDraw(s) {
    // while the pot is up at his face (the blow) its light sits a step out in front of it, off his chest, so the flare
    // lights the ground round him rather than burning his front out; the face light gives way to it
    const a = s.act;
    const up = a && (a.name === 'potBlow' || a.name === 'puff' || a.name === 'tip') ? a.w : 0;
    if (up > 0.001 && potLight.on) {
      const f = mover.facing;
      potLight.pos.x += Math.sin(f) * 0.32 * up;
      potLight.pos.z += Math.cos(f) * 0.32 * up;
    }
    faceLight.k *= 1 - 0.8 * up;
    R.worldPoint(B.pot, POT_AT[0], POT_AT[1], POT_AT[2], pot.world);
    R.worldPoint(B.pot, POT_MOUTH[0], POT_MOUTH[1], POT_MOUTH[2], pot.mouth);
    R.worldPoint(B.head, MOUTH[0], MOUTH[1], MOUTH[2], misc.mouth);
    pot.drawnAt = misc.drawnAt = world.time;
    if (held?.draw) {
      try {
        held.draw(boneWorld(B.held, handM), hero);
      } catch (e) {
        console.error('[forge] held item draw failed:', e);
        held = null;
      }
    }
  }

  // ---- the wider interface (other modules, the quest, the capture tool) -------------------------------------------
  const kitInput = hero.input;
  hero.input = function input(x, z, run = false) {
    if (rideFn) return;
    if (seat) {
      seatIn.x = x;
      seatIn.z = z;
      return;
    }
    if (auto) {
      if (!x && !z) return;
      auto = null; // the player took over
      steps = null;
    }
    kitInput(x, z, run);
  };
  const kitPose = hero.pose;
  hero.pose = function pose(name, phase = 0, opts = {}) {
    name = ALIAS[name] || name;
    if (name === 'shoulder') {
      // a still of the shoulder carry: standing (or walking with opts.walk)
      shoulderOn(true);
      shoulder.k = 1;
      return kitPose(opts.walk ? 'walk' : 'idle', phase, opts);
    }
    const ok = kitPose(name, phase, opts);
    misc.flash = 0;
    hero.setLight('flash', false);
    // a still's tools: the hammer in the fist for the moves that draw it, the great one for its strikes
    if (ok) {
      const a = hero.state.act;
      const t = a?.t ?? 0;
      const tool = a ? toolOf(a) : 'hammer';
      hammerIn((name === 'hammerSlam' && t > 0.17 && t < 1.32) || (name === 'flip' && t > 0.25 && t < 1.95) || (name === 'strike' && tool === 'hammer' && t > 0.14 && t < 1.15) || (name === 'reforge' && (a?.data.tool ?? 'great') === 'hammer'));
      greatIn((name === 'strike' && tool === 'great' && t > 0.14 && t < 1.15) || (name === 'reforge' && (a?.data.tool ?? 'great') === 'great') || (name === 'pickup' && opts.item === 'great' && t > 0.55));
      if (name === 'bellows') misc.pumpK = pumpCurve(t);
      pot.flare = (name === 'potBlow' || name === 'puff') && t > 0.6 ? Math.exp(-(t - 0.6) * 1.7) * (name === 'potBlow' ? 1 : 0.45) : 0;
      pot.flareHold = 0;
    }
    return ok;
  };
  const kitRelease = hero.release;
  hero.release = function release() {
    kitRelease();
    hammerIn(false);
    greatIn(false);
  };
  const kitPlace = hero.place;
  hero.place = function place(x, z, yaw) {
    if (rideFn) rideStop();
    seat = null;
    auto = null;
    steps = null;
    kitPlace(x, z, yaw);
  };
  function shoulderOn(on) {
    shoulder.want = !!on;
    if (on) R.show('great', true);
    return true;
  }
  /** carry something: 'great' (the great hammer on his shoulder), an item { kind, draw(handMatrix, hero) } in his right
   * fist, or null (nothing) */
  function carry(item) {
    if (item === 'great' || item?.kind === 'great') {
      held = null;
      return shoulderOn(true);
    }
    if (!item) {
      held = null;
      shoulderOn(false);
      return true;
    }
    return hold(item);
  }
  function hold(item) {
    if (item === 'great') return shoulderOn(true);
    held = item || null;
    if (held) emitAt('take', { what: held.kind || 'item' });
    return true;
  }
  /** play one of his actions by name (see the list at the top), with options; false for an unknown one */
  function act(name, opts = {}) {
    if (name === 'sit' || name === 'warm') {
      // at opts.at (its y the seat's top; without one, the ground there), else where he stands, on the ground
      const t = atOf(opts);
      const x = t ? t.x : mover.pos.x, z = t ? t.z : mover.pos.z;
      const y = t?.y ?? opts.y ?? world.standHeight(x, z, mover.pos.y + 0.5);
      return sitAt({ x, y, z, ry: opts.ry ?? mover.facing, warm: opts.warm, mode: opts.mode });
    }
    if (name === 'stand' || name === 'up') return standUp();
    if (name === 'shoulder') return shoulderOn(opts.on !== false);
    if (hero.state.frozen) hero.release();
    if (name === 'slam' || name === 'hammerSlam') return signature() === 'slam';
    name = ALIAS[name] || name;
    if (!actions[name] && !GESTURES[name]) return false;
    if (seat) standUp();
    return hero.play(name, opts);
  }
  /** the pot's glow: a level (0 out, 1 alight, up to 2 brighter), or 'gold' for the golden ember (seconds) */
  function setPot(level, o = {}) {
    if (level === 'gold') {
      pot.goldT = typeof o === 'number' ? o : o.seconds ?? 60;
      return true;
    }
    if (level === 'flare') {
      flareNow(typeof o === 'number' ? o : o.k ?? 1);
      return true;
    }
    if (level === 'lantern') {
      pot.lantern = o !== false && o.on !== false;
      R.show('lantern', pot.lantern);
      hero.setLight('lantern', pot.lantern);
      return true;
    }
    pot.goal = clamp(Number(level) || 0, 0, 2);
    if (o.now) pot.level = pot.goal;
    return true;
  }
  // interactables may ask for any of his actions by gesture(name), short names included
  hero.gesture = (name, opts) => act(name, opts || {});
  Object.assign(hero, {
    act,
    walkTo,
    queue,
    carry,
    hold,
    setPot,
    sitAt,
    ride: rideWith,
    shoulder: shoulderOn,
    /** Space as the player presses it: 'slam' | 'busy' | 'none' */
    signature,
    /** Q as the player presses it: a blow on the pot */
    blow: () => hero.key('second', true),
    /** the pot's centre and its coal in the world (the last drawn frame's), for the moths, the sprites, the camera */
    potPos: pot.world,
    potMouth: pot.mouth,
    potState: pot,
  });
  Object.defineProperties(hero, {
    sitting: { get: () => !!seat, enumerable: true },
    riding: { get: () => !!rideFn, enumerable: true },
    carried: { get: () => !!rideFn, enumerable: true },
    holding: { get: () => held, enumerable: true },
    shouldering: { get: () => shoulder.want, enumerable: true },
    walking: { get: () => !!auto, enumerable: true },
    busy: { get: () => !!steps || !!auto || !!(hero.state.act && hero.state.act.def.freeze), enumerable: true },
    /** the bellows' pull, 0 hands up .. 1 pulled down (while pumping), for the props' lever */
    pumpK: { get: () => misc.pumpK, enumerable: true },
    /** 0..1 how hard the pot flares now (Q), for the moths and the soot sprites */
    flare: { get: () => pot.flare, enumerable: true },
    /** the slam's camera jolt (the controls read it and clear it) */
    jolt: { get: () => misc.jolt, set: (v) => (misc.jolt = v), enumerable: true },
    potLight: { get: () => potLight, enumerable: true },
  });
  return hero;
}
