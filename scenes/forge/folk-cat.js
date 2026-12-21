import * as THREE from 'three';
import { snapToPixels } from '../crypt/hero-kit.js';
import { Rng } from '../../engine/noise.js';
import { felineMaterials, buildFelineModel, felinePose, Pose } from './folk-feline.js';
import { RAMP, TAU, clamp, sstep, angDiff, turnTo, headingTo, movingPool, inView, hash1 } from './folk-kit.js';

// The forge cat (DESIGN.md section 4, a nod to Homestead's cat; egg 6 "the farm cat's cousin"): a sleek black cat
// with ember-orange eyes and one white sock (front left). She sleeps curled on the warm anvil of whichever forge was
// lit last (before any is lit, on a warm rock by the lava lake). Come close and she wakes, stretches, hops down and
// follows a few steps behind you with her tail up, then sits and watches you go and goes back up to her anvil. E pets
// her: a purr, eyes shut, a head rub. Three pets in a row (each within 6 s of the last) and she rolls over on her
// back, paws in the air, and shows the flame-shaped orange patch on her belly (world 'cat' { what: 'roll' }, the
// eggs module's cue). In the fire blizzard she curls up tight on her anvil with her tail over her nose.

const SCALE = 1.75;
const WALK = 0.9;
const FOLLOW = 4; // metres at most she follows you from her anvil

export function buildCat(K, places) {
  const { ctx, world, rig, cond, smith, fx } = K;
  const M = felineMaterials({ fur: RAMP('catFur'), fur2: RAMP('catSock'), pink: RAMP('catPink'), eye: RAMP('ember'), eyeGlow: [1.6, 0.6, 0.12], flame: RAMP('catFlame'), furOpts: { lift: 0.14, skyK: 0.36, sunK: 0.62, shadowRecv: 0.5, outline: 1, speckle: 0.4 } });
  // the eyes glow at night only by default: Ember Forge's cat keeps a faint glow by day too
  M.eye.uniforms.uEmissiveDay.value = 0.35;
  const R = buildFelineModel(M, {
    name: 'folk:forgecat',
    fat: 1.08,
    long: 1.04,
    head: 1.02,
    ear: 1.12,
    tailN: 5,
    tailR0: 0.03,
    tailR1: 0.024,
    sock: 'FL',
    // (look round 1, FK5: the white sock up to her wrist, eyes a third bigger, a light rim along her back, so she reads
    // at ppu 24)
    sockH: 0.12,
    eyeK: 1.35,
    backTop: 0.06,
    pattern: (x, y, z, part) => {
      // a sheen along her back (the violet-black catches the light), darker legs and tail tip
      if (part === 'body') return 0.1 * sstep(0.2, 0.24, y);
      if (part === 'leg') return -0.03;
      return 0;
    },
    belly: () => 0,
    tailTip: 0.0,
    earTip: -0.05,
  });
  R.group.scale.setScalar(SCALE);
  K.scene.add(R.group);
  const pose = new Pose(R.bones.length);
  const pool = movingPool(ctx, 0.26, 0.4, { lean: 0.06 });
  const rng = new Rng(8181);
  const snapped = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const st = {
    x: 0, z: 0, y: 0, h: 0, time: 0,
    w: { stand: 0, sit: 0, loaf: 0, sleep: 1, roll: 0 },
    posture: 'sleep', state: 'sleep', t: 0,
    speed: 0, phase: 0, moveK: 0,
    look: { yaw: 0, pitch: 0 }, act: null,
    bed: null, // { x, y, z, ry } where she sleeps now
    pets: 0, lastPet: -99, purr: 0, blink: 0, blinkT: 3,
    ear: 0, earSide: 1, flick: 0, held: null, jump: null, followT: 0,
    curl: null,
  };
  const interact = world.addInteractable({ id: 'cat', pos: [0, 0, 0], r: 0.9, label: 'Pet the cat', icon: 'hand', kind: 'cat', gesture: 'pat', onInteract: () => api.pet() });
  const emit = (what, extra = {}) => world.emit('cat', { what, x: st.x, z: st.z, source: 'folk', ...extra });
  const play = (name, dur) => (st.act = { name, t: 0, dur });
  const groundY = (x, z) => world.standHeight(x, z);

  /** her bed: the last lit forge's anvil top, else the warm rock */
  function bedNow() {
    const id = K.lastLit;
    const f = id ? places.forges.find((q) => q.id === id) : null;
    // (on the anvil's top when the props give it; else curled on the ground at its foot, a step out from the forge)
    if (f && f.anvil && Number.isFinite(f.anvil.top) && f.anvilTopKnown !== false && places.anvilTops) return { x: f.anvil.x, y: f.anvil.top, z: f.anvil.z, ry: (f.anvil.ry ?? 0) + 0.3, up: true };
    if (f && f.anvil) {
      const a = Math.atan2(f.anvil.x - f.x, f.anvil.z - f.z);
      const x = f.anvil.x + Math.sin(a + 0.9) * 0.8, z = f.anvil.z + Math.cos(a + 0.9) * 0.8;
      return { x, y: groundY(x, z), z, ry: a + 1.4, up: false };
    }
    const c = places.catSleep;
    return { x: c.x, y: c.y ?? groundY(c.x, c.z), z: c.z, ry: c.ry ?? 0, up: false };
  }
  function toBed(instant = true) {
    st.bed = bedNow();
    if (instant) {
      st.x = st.bed.x;
      st.z = st.bed.z;
      st.y = st.bed.y;
      st.h = st.bed.ry;
      st.state = 'sleep';
      setW('sleep');
      st.jump = null;
    } else st.state = 'home';
  }
  function setW(p) {
    for (const k of Object.keys(st.w)) st.w[k] = k === p ? 1 : 0;
    st.posture = p;
  }
  const easeW = (p, dt, rate = 3) => {
    for (const k of Object.keys(st.w)) st.w[k] += ((k === p ? 1 : 0) - st.w[k]) * Math.min(1, dt * rate);
    st.posture = p;
  };

  /** a hop between heights (down off the anvil, back up): a short arc over `dur` */
  function hop(tx, ty, tz, dur = 0.55) {
    st.jump = { fx: st.x, fy: st.y, fz: st.z, tx, ty, tz, t: 0, dur };
    st.h = headingTo(tx - st.x, tz - st.z);
  }

  function update(dt) {
    st.time += dt;
    st.t += dt;
    st.purr = Math.max(0, st.purr - dt);
    st.flick = Math.max(0, st.flick - dt * 3);
    st.blinkT -= dt;
    if (st.blinkT < 0) {
      st.blink = 0.15;
      st.blinkT = rng.float(2.5, 6);
    }
    st.blink = Math.max(0, st.blink - dt);
    if (st.held) return;
    if (st.act) {
      st.act.t += dt;
      if (st.act.t >= st.act.dur) st.act = null;
    }
    // her bed moves when a new forge is lit (she goes over when nobody is looking, or walks if close)
    const b = bedNow();
    if (!st.bed || Math.hypot(b.x - st.bed.x, b.z - st.bed.z) > 0.2) {
      if (!inView(rig, st.x, st.z, 4) || !inView(rig, b.x, b.z, 4)) toBed(true);
      else {
        // in view: she gets up and walks over to the new warm anvil (down off the old one first)
        st.bed = b;
        if (st.state === 'sleep' || st.state === 'settle') {
          st.state = 'home';
          st.t = 0;
        }
      }
    }
    if (st.jump) {
      const j = st.jump;
      j.t += dt;
      const k = clamp(j.t / j.dur);
      st.x = j.fx + (j.tx - j.fx) * k;
      st.z = j.fz + (j.tz - j.fz) * k;
      st.y = j.fy + (j.ty - j.fy) * k + 0.45 * 4 * k * (1 - k);
      easeW('stand', dt, 8);
      if (k >= 1) st.jump = null;
      return;
    }
    const near = smith.has ? smith.dist(st.x, st.z) : Infinity;
    const stormy = cond.blizzard > 0.5;
    if (st.state === 'sleep') {
      // on a warm anvil she dozes in a loaf (ears up, eyes shut, chin down: a cat's shape on the dark iron, where a
      // black curl would read as part of the anvil); on the ground, and in the fire blizzard, curled up
      easeW(st.bed && st.bed.up && !stormy ? 'loaf' : 'sleep', dt, 2);
      st.curl = stormy ? { ...CURL_TIGHT } : null;
      if (near < 2.6 && !stormy) {
        st.state = 'wake';
        st.t = 0;
        play('stretch', 2.4);
        emit('meow');
      }
    } else if (st.state === 'wake') {
      easeW('stand', dt, 2);
      if (st.t > 2.4) {
        // down from the anvil to the ground on the side nearest you, then follow
        if (st.bed.up) {
          const a = smith.has ? headingTo(smith.pos.x - st.x, smith.pos.z - st.z) : st.h;
          const tx = st.x + Math.sin(a) * 0.7, tz = st.z + Math.cos(a) * 0.7;
          hop(tx, groundY(tx, tz), tz);
        }
        st.state = 'follow';
        st.t = 0;
        st.followT = 0;
      }
    } else if (st.state === 'follow') {
      st.followT += dt;
      const fromBed = Math.hypot(st.x - st.bed.x, st.z - st.bed.z);
      const want = smith.has ? Math.hypot(smith.pos.x - st.x, smith.pos.z - st.z) : 0;
      if (smith.has && want > 1.1 && fromBed < FOLLOW && st.followT < 25 && !stormy) {
        walkTo(smith.pos.x, smith.pos.z, WALK * (want > 3 ? 1.5 : 1), dt);
        easeW('stand', dt, 4);
      } else {
        st.speed = 0;
        if (smith.has) st.h = turnTo(st.h, headingTo(smith.pos.x - st.x, smith.pos.z - st.z), dt * 3);
        // sit and watch; when you are gone (or after a while) back to bed
        easeW(st.w.roll > 0.5 || (st.act && st.act.name === 'roll') ? 'roll' : 'sit', dt, 3);
        if ((near > 7 || st.followT > 40 || stormy) && !(st.act && st.act.name === 'roll')) {
          st.state = 'home';
          st.t = 0;
        }
      }
    } else if (st.state === 'home') {
      const bx = st.bed.x, bz = st.bed.z;
      const d = Math.hypot(bx - st.x, bz - st.z);
      if (d > 0.75 || !st.bed.up) {
        walkTo(bx, bz, WALK, dt);
        easeW('stand', dt, 4);
        if (!st.bed.up && d < 0.1) {
          st.state = 'sleep';
          st.h = st.bed.ry;
        }
      } else {
        hop(bx, st.bed.y, bz);
        st.state = 'settle';
        st.t = 0;
      }
    } else if (st.state === 'settle') {
      st.h = turnTo(st.h, st.bed.ry, dt * 2);
      easeW('loaf', dt, 2);
      if (st.t > 2.5) {
        st.state = 'sleep';
        play('yawn', 1.4);
      }
    }
    // the moving gait
    st.moveK += ((st.speed > 0.05 ? 1 : 0) - st.moveK) * Math.min(1, dt * 8);
    st.phase += (st.speed * dt) / (0.44 * SCALE);
    // the look at you (awake), an ear twitch now and then
    const awake = 1 - st.w.sleep;
    const dozing = st.state === 'sleep';
    const ly = smith.has && near < 6 && !dozing ? clamp(angDiff(st.h, headingTo(smith.pos.x - st.x, smith.pos.z - st.z)), -0.9, 0.9) : 0;
    st.look.yaw += (ly * awake - st.look.yaw) * Math.min(1, dt * 3);
    st.look.pitch += ((dozing ? 0.28 : 0) - st.look.pitch) * Math.min(1, dt * 2);
    st.ear = hash1(Math.floor(st.time * 1.3)) > 0.88 ? 1 : Math.max(0, st.ear - dt * 4);
    st.earSide = hash1(Math.floor(st.time * 1.3) + 5) > 0.5 ? 1 : -1;
    // three pets in a row: the roll
    if (st.act && st.act.name === 'roll') {
      st.w.roll = Math.min(1, st.w.roll + dt * 2.5);
      if (st.act.t > st.act.dur - 0.6) st.w.roll = Math.max(0, st.w.roll - dt * 4);
    } else st.w.roll = Math.max(0, st.w.roll - dt * 3);
    if (st.purr > 0 && Math.floor(st.time * 3) !== Math.floor((st.time - dt) * 3)) emit('purr');
    interact.pos.set(st.x, st.y + 0.3, st.z);
  }
  const _mv = { x: 0, z: 0 };
  function walkTo(tx, tz, v, dt) {
    const dx = tx - st.x, dz = tz - st.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      st.speed = 0;
      return d;
    }
    const want = headingTo(dx, dz);
    st.h = turnTo(st.h, want, dt * 5);
    const sp = v * clamp(Math.cos(angDiff(st.h, want)) * 1.5 - 0.3, 0, 1);
    const o = world.move(st.x, st.z, st.x + Math.sin(st.h) * sp * dt, st.z + Math.cos(st.h) * sp * dt, 0.2, _mv);
    st.speed = Math.hypot(o.x - st.x, o.z - st.z) / Math.max(dt, 1e-4);
    st.x = o.x;
    st.z = o.z;
    st.y = groundY(st.x, st.z);
    return d;
  }

  function draw() {
    const vis = inView(rig, st.x, st.z, 4);
    R.group.visible = vis;
    if (!vis) {
      pool.move(st.x, st.z, st.h, undefined, 0);
      return;
    }
    if (st.held) applyHeld(st.held);
    const a = st.act;
    const shut = st.w.sleep > 0.5 || (st.state === 'sleep' && !st.held) || st.blink > 0 || st.purr > 0 || st.w.roll > 0.5 || (a && a.name === 'yawn' && a.t > 0.3 && a.t < a.dur - 0.3);
    R.show('eyes', !shut);
    R.show('mouth', !!(a && ((a.name === 'yawn' && a.t > 0.35 && a.t < a.dur - 0.35) || (a.name === 'meow' && a.t > 0.1 && a.t < 0.5))));
    pose.clear();
    felinePose(R, pose, st);
    R.apply(pose);
    tmp.set(st.x, st.y, st.z);
    snapToPixels(rig, tmp, snapped);
    R.group.position.copy(snapped);
    R.group.rotation.y = st.h;
    R.group.updateMatrixWorld(true);
    const onAnvil = st.bed && st.bed.up && Math.hypot(st.x - st.bed.x, st.z - st.bed.z) < 0.3 && !st.jump;
    pool.rx = onAnvil ? 0.2 : 0.28 + 0.12 * st.w.roll;
    pool.rz = 0.4;
    pool.move(st.x, st.z, st.h, st.y + 0.02, st.jump ? 0 : 0.9);
  }

  const CURL_TIGHT = { rearT: [0, -0.1, 0.04], rearY: -0.62, rearS: [1.15, 1.0, 1.15], frontY: 1.7, frontT: [0.02, -0.004, -0.035], frontS: null, headR: [0.78, 1.05, 0.38], headT: [0, -0.066, -0.012], tail0: [-0.45, -0.7], tail1: 0.32, tailY: -0.8, ear: [-0.5, 0.35] };

  function applyHeld(h) {
    const n = h.name, ph = clamp(h.phase ?? 0.5);
    setW({ sleep: 'sleep', curl: 'sleep', doze: 'loaf', loaf: 'loaf', sit: 'sit', stand: 'stand', walk: 'stand', roll: 'roll', pet: 'sit', stretch: 'stand' }[n] || 'stand');
    st.curl = n === 'curl' ? CURL_TIGHT : null;
    st.moveK = n === 'walk' ? 1 : 0;
    st.speed = st.moveK * WALK;
    st.phase = ph;
    st.purr = n === 'pet' ? 1 : 0;
    st.act = n === 'pet' ? { name: 'headbutt', t: ph * 2, dur: 2 } : n === 'stretch' ? { name: 'stretch', t: ph * 2.4, dur: 2.4 } : null;
    st.time = ph * 4;
  }

  toBed(true);
  const api = {
    st,
    get state() {
      return st.held ? 'pose:' + st.held.name : st.state;
    },
    get pos() {
      return tmp2.set(st.x, st.y, st.z);
    },
    get pets() {
      return st.pets;
    },
    /** E: a pet. Three in a row (each within 6 s of the last) and she rolls over */
    pet() {
      if (st.state === 'sleep') {
        st.state = 'follow';
        st.followT = 0;
        st.t = 0;
      }
      const now = st.time;
      st.pets = now - st.lastPet < 6 ? st.pets + 1 : 1;
      st.lastPet = now;
      st.purr = 2.2;
      st.followT = 0;
      if (st.pets >= 3) {
        st.pets = 0;
        play('roll', 4.5);
        emit('roll', { egg: 'cat' });
      } else {
        play('headbutt', 2);
        emit('pet', { n: st.pets });
      }
      return true;
    },
    /** back to her bed and asleep at once (a still, the reset) */
    home: () => toBed(true),
    /** hold a pose for a still: sleep curl loaf sit stand walk roll pet stretch; pose(null) lets go */
    pose(name, phase = 0.5) {
      st.held = name ? { name, phase } : null;
    },
    place(x, z, h, y = null) {
      st.x = x;
      st.z = z;
      if (h !== undefined) st.h = h;
      st.y = y ?? groundY(x, z);
    },
    bedNow,
  };
  return { api, update, draw, R, M };
}
