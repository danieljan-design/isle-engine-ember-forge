import * as THREE from 'three';
import { RigDef, PartPose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob, RAMP, glowMaterial, inView } from './life-kit.js';

// The flare wyrms (DESIGN.md section 12): five cat-sized winged fire lizards with ember wings, roosting on the Glass
// Spire round its nest. By day most of them glide out over the Lowlands on long loops (the Ashwood, along the spur,
// over the Obsidian Flats, the harbour run), now and then landing on a harbour crane a while; when the vent coughs some
// fly off to chase its sparks and a lava bomb landing near one draws it down to circle the glow. A breath on the
// ember pot draws a near one round the smith; a slam sends a perched one up. At night they roost on the spire, wings
// folded, glowing; in the fire blizzard they all fly the Ashwood loop, fast.
//
// At dusk (17.3 to 19.9 h, look round 2, LI2) all five come home and wheel round the spire together on tight rings
// (r 8 to 14 m, each its own height and tilt), wings lit, a spark trail behind each, before they roost at nightfall;
// life.wyrms.spire() puts them there for a capture.
//
// life.wyrms.hatchling(x, y, z) (the eggs' wyrm egg): a tiny wyrm that hatches there and follows the smith a while,
// hopping and fluttering after him, then flies home to the spire.
// Everything from the simulation clock; instanced parts on a small rig; far ones are not posed.

const SPEED = 6.2; // m/s on a loop
const N = 5;
const RS = 1.35; // the rig to size: a cat-sized body, a wingspan of about 2.2 m

function wyrmRig(bank) {
  const def = new RigDef();
  const hide = bank.ref('wyrms', RAMP('wyrm'), 'ell');
  const horn = bank.ref('wyrms', RAMP('horn'), 'ell');
  const bone = bank.ref('wyrms', RAMP('wyrm'), 'box');
  // (the membranes: lit embers, a little glow, so the wing's shading and its dark bones still show by day)
  // (look round 2, LI2: the wings carry more glow, so a wyrm against the dusk sky is a lit ember shape with dark
  // bones and a dark outline, not a speck; the belly's glow brighter too)
  const membrane = bank.own('wyrms', 'wing', glowMaterial(RAMP('ember'), [0.95, 0.32, 0.06], { day: 0.6, night: 0.16, glow: 0.26, lift: 0.18, outline: 0.85 }), 'wing');
  const glow = bank.own('wyrms', 'glow', glowMaterial(RAMP('ember'), [1.2, 0.48, 0.12], { day: 0.75, night: 0.16, glow: 0.3, lift: 0.4, outline: 0.4 }), 'ell');
  const eye = bank.own('wyrms', 'eye', glowMaterial(RAMP('ember'), [1.3, 0.85, 0.3], { day: 0.8, night: 0.2, glow: 0.3, lift: 0.6, outline: 0 }), 'ell');
  def.bone('body', null, [0, 0.3, 0]);
  def.bone('neck', 'body', [0, 0.35, 0.14]);
  def.bone('head', 'neck', [0, 0.42, 0.27]);
  def.bone('t1', 'body', [0, 0.3, -0.14]);
  def.bone('t2', 't1', [0, 0.29, -0.3]);
  def.bone('t3', 't2', [0, 0.28, -0.45]);
  def.bone('wL', 'body', [0.07, 0.36, 0.04]);
  def.bone('wL2', 'wL', [0.42, 0.36, 0.04]);
  def.bone('wR', 'body', [-0.07, 0.36, 0.04]);
  def.bone('wR2', 'wR', [-0.42, 0.36, 0.04]);
  for (const [n, x, z] of [['lf', 0.06, 0.09], ['rf', -0.06, 0.09], ['lb', 0.06, -0.09], ['rb', -0.06, -0.09]]) {
    def.bone(n, 'body', [x, 0.26, z]);
    def.part(n, bone, [x, 0.14, z], [0.035, 0.22, 0.04], [0, 0, 0], 'legs', -0.06);
  }
  def.part('body', hide, [0, 0.3, 0], [0.085, 0.08, 0.16]);
  def.part('body', glow, [0, 0.25, 0.02], [0.07, 0.05, 0.135]); // a glowing belly (seen from below against the sky)
  def.part('body', hide, [0, 0.37, -0.02], [0.03, 0.03, 0.13], [0, 0, 0], null, -0.08); // the back's ridge
  def.part('neck', hide, [0, 0.37, 0.2], [0.05, 0.05, 0.085], [-0.6, 0, 0]);
  def.part('head', hide, [0, 0.435, 0.31], [0.058, 0.05, 0.075], [0, 0, 0], null, 0.04);
  def.part('head', hide, [0, 0.42, 0.38], [0.038, 0.032, 0.05], [0.12, 0, 0], null, 0.02);
  def.part('head', eye, [0.04, 0.455, 0.335], [0.016, 0.016, 0.014]);
  def.part('head', eye, [-0.04, 0.455, 0.335], [0.016, 0.016, 0.014]);
  def.part('head', horn, [0.03, 0.48, 0.26], [0.014, 0.014, 0.06], [-0.6, 0.2, 0]);
  def.part('head', horn, [-0.03, 0.48, 0.26], [0.014, 0.014, 0.06], [-0.6, -0.2, 0]);
  def.part('t1', hide, [0, 0.3, -0.22], [0.05, 0.05, 0.1], [0, 0, 0], null, -0.03);
  def.part('t2', hide, [0, 0.29, -0.37], [0.034, 0.034, 0.09], [0, 0, 0], null, -0.05);
  def.part('t3', hide, [0, 0.28, -0.5], [0.022, 0.022, 0.08], [0, 0, 0], null, -0.07);
  def.part('t3', glow, [0, 0.285, -0.6], [0.03, 0.045, 0.055], [0.3, 0, 0]); // the tail's flame tip
  // the wings: an inner and an outer ember membrane each side, a dark leading bone (the plate: root at x 0, tip x 1)
  // inner panel, the arm's bone along its leading edge; outer panel swept back with two finger bones
  for (const k of [1, -1]) {
    const w1 = k > 0 ? 'wL' : 'wR', w2 = k > 0 ? 'wL2' : 'wR2';
    const flip = k > 0 ? 0 : Math.PI;
    def.part(w1, membrane, [0.07 * k, 0.36, 0.0], [0.37, 0.14, 0.3], [0, 0, flip], 'wing');
    def.part(w1, bone, [0.25 * k, 0.37, 0.13], [0.38, 0.03, 0.035], [0, 0, 0], 'wing');
    def.part(w2, membrane, [0.42 * k, 0.36, 0.06], [0.44, 0.14, 0.3], [0, k * 0.45, flip], 'wing');
    def.part(w2, bone, [0.6 * k, 0.37, 0.07], [0.42, 0.025, 0.03], [0, k * 0.3, 0], 'wing');
    def.part(w2, bone, [0.58 * k, 0.37, -0.05], [0.36, 0.022, 0.025], [0, k * 0.75, 0], 'wing');
  }
  return def;
}

export function buildWyrms(K, places) {
  const low = places.low;
  if (!low || !low.loops?.length) return null;
  const { world, rng, cond, bank, rig, smith, sparks } = K;
  const def = wyrmRig(bank);
  // the loops as smooth closed curves (arc length parameterised)
  const loops = low.loops.map((pts) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    c.arcLengthDivisions = 400;
    return { c, len: c.getLength() };
  });
  // (LI2) the dusk rings round the spire: one each, r 8 to 14 m, heights from 8 m under the nest to 3 m over it (round the spire's body, not over its top),
  // tilted so each rises and dips once a lap; kept 3.5 m over the ground. loops[RING0 + i] is wyrm i's
  const RING0 = loops.length;
  for (let i = 0; i < N; i++) {
    const r = 8 + i * 1.5, base = low.nest.y + [-1.5, -5.5, 1.5, -3.5, -7][i], tilt = 1.2 + (i % 2) * 0.8, ph = i * 1.3;
    const pts = [];
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU + ph * 0.5;
      const x = low.nest.x + Math.cos(a) * r, z = low.nest.z + Math.sin(a) * r * 0.92;
      pts.push(new THREE.Vector3(x, Math.max(world.standHeight(x, z) + 3.5, base + Math.sin(a + ph) * tilt), z));
    }
    const c = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    c.arcLengthDivisions = 200;
    loops.push({ c, len: c.getLength(), ring: true });
  }
  const roosts = low.roosts.length ? low.roosts : [{ x: low.nest.x, y: low.nest.y, z: low.nest.z }];
  const cranes = low.cranes || [];
  const _v = new THREE.Vector3(), _t = new THREE.Vector3();
  const wyrms = Array.from({ length: N }, (_, i) => ({
    i, x: 0, y: 0, z: 0, h: 0, pitch: 0, roll: 0,
    pos: new THREE.Vector3(), pose: new PartPose(def),
    mode: 'roost', // roost | fly | go (to a spot in an arc) | perch | circle | up
    loop: i % 3, u0: i / N, // its loop and its place on it
    roost: roosts[i % roosts.length],
    goal: null, from: null, t: 0, T: 1, circle: null, flap: rng.float(0, TAU), seed: rng.float(0, 50), restT: rng.float(30, 90),
    scale: rng.float(0.95, 1.08), look: 0, hatch: 0,
  }));
  // the flock's loop clock: a flyer's place on its loop is u0 + clock * SPEED / len (at(t) scrubs it)
  let clock = 0;
  let time = 0;
  const loopPoint = (w, out, tan) => {
    const L = loops[w.loop];
    const u = (((w.u0 + (clock * SPEED) / L.len) % 1) + 1) % 1;
    L.c.getPointAt(u, out);
    if (tan) L.c.getTangentAt(u, tan);
    return out;
  };
  const sleeping = () => cond.night && cond.blizzard < 0.5;
  // (LI2) the dusk dance round the spire; forced: spire() for a capture, for its seconds
  let forced = 0;
  const dancing = () => cond.blizzard < 0.5 && (forced > 0 || (!cond.night && cond.between(17.3, 19.9)));
  const toRing = (w) => {
    w.loop = RING0 + w.i;
    w.u0 = w.i / N + 0.07 * w.i;
  };
  const _p = new THREE.Vector3();

  function goTo(w, goal, mode, T = null) {
    w.from = { x: w.x, y: w.y, z: w.z };
    w.goal = goal;
    w.t = 0;
    w.T = T ?? Math.max(1.4, Math.hypot(goal.x - w.x, goal.y - w.y, goal.z - w.z) / (SPEED * 0.9));
    w.mode = 'go';
    w.then = mode;
  }
  function placeRoost(w) {
    w.mode = 'roost';
    w.x = w.roost.x;
    w.y = w.roost.y;
    w.z = w.roost.z;
    w.h = headingTo(w.x - low.nest.x, w.z - low.nest.z) + Math.PI + rng.float(-0.6, 0.6);
    w.pitch = w.roll = 0;
    w.t = 0;
    w.T = rng.float(30, 80);
  }
  // (LI2) on the dusk rings they bank hard into the turn (about 55 degrees), so the ones crossing in front of the
  // spire show the whole lit wing to the camera, not a sliver edge on
  const BANK = 0.95;
  const ringRoll = (w) => -Math.sign(angDiff(w.h, headingTo(low.nest.x - w.x, low.nest.z - w.z))) * BANK;
  function placeFly(w) {
    w.mode = 'fly';
    loopPoint(w, _v, _t);
    w.x = _v.x;
    w.y = _v.y;
    w.z = _v.z;
    w.h = Math.atan2(_t.x, _t.z);
    w.roll = loops[w.loop].ring ? ringRoll(w) : 0;
  }
  function snap() {
    for (const w of wyrms) {
      w.circle = null;
      if (sleeping() && !(forced > 0)) placeRoost(w);
      else if (dancing()) {
        toRing(w);
        placeFly(w);
      } else if (cond.blizzard > 0.5) {
        w.loop = 0;
        placeFly(w);
      } else if (w.i === 1 || w.i === 4) placeRoost(w); // two at home by day, the others out
      else {
        w.loop = w.i % 3;
        placeFly(w);
      }
    }
  }
  snap();

  // ---- the volcano: a cough sends two flyers off to chase its sparks; a bomb landing near one draws it down
  const vent = places.vent || null;
  world.on?.((type, e) => {
    if (sleeping()) return;
    if (type === 'erupt' && vent) {
      const flyers = wyrms.filter((w) => w.mode === 'fly');
      flyers.sort((a, b) => Math.hypot(a.x - vent.x, a.z - vent.z) - Math.hypot(b.x - vent.x, b.z - vent.z));
      for (const w of flyers.slice(0, 2)) {
        w.circle = { x: vent.x + rng.float(-2, 2), y: vent.y + 7 + rng.float(0, 3), z: vent.z + rng.float(-2, 2), r: rng.float(3, 5), until: 0, dur: 9 };
        goTo(w, w.circle, 'circle');
      }
    } else if (type === 'bomb' && Number.isFinite(e?.x)) {
      const w = wyrms.filter((q) => q.mode === 'fly').sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z))[0];
      if (w && Math.hypot(w.x - e.x, w.z - e.z) < 45) {
        w.circle = { x: e.x, y: (e.y ?? world.heightAt(e.x, e.z)) + 2.2, z: e.z, r: 1.8, dur: 7 };
        goTo(w, w.circle, 'circle');
      }
    }
  });
  smith.on((ev) => {
    for (const w of wyrms) {
      const d = Math.hypot(ev.x - w.x, ev.z - w.z);
      if (ev.type === 'slam' && d < 12 && (w.mode === 'perch' || w.mode === 'roost')) {
        w.mode = 'up';
        w.from = { x: w.x, y: w.y, z: w.z };
        w.t = 0;
        w.T = 2;
        K.emit('wyrm', w.pos, { what: 'chirp' });
      }
    }
    if (ev.type === 'blow') {
      // a flyer within 30 m comes round the pot (fire lovers)
      const w = wyrms.filter((q) => q.mode === 'fly' || q.mode === 'circle').sort((a, b) => Math.hypot(a.x - ev.x, a.z - ev.z) - Math.hypot(b.x - ev.x, b.z - ev.z))[0];
      if (w && Math.hypot(w.x - ev.x, w.z - ev.z) < 30) {
        w.circle = { x: ev.px ?? ev.x, y: (ev.y ?? world.heightAt(ev.x, ev.z)) + 1.6, z: ev.pz ?? ev.z, r: 1.6, dur: 5 };
        goTo(w, w.circle, 'circle', 1.8);
      }
    }
  });

  // ---- the hatchling: a tiny wyrm following the smith a while (the wyrm egg)
  const hp = { x: 0, y: 0, z: 0, h: 0, flap: 0, pitch: 0, roll: 0, look: 0, seed: 7 }; // (the hatchling's pose input, reused)
  const hatch = { on: false, x: 0, y: 0, z: 0, h: 0, pos: new THREE.Vector3(), pose: new PartPose(def), t: 0, life: 180, hop: 0, fly: 0, flap: 0, home: false, mode: 'hatch' };

  function update(dt) {
    time += dt;
    clock += dt;
    if (forced > 0) forced -= dt;
    if (cond.jump) snap();
    const sleep = sleeping() && !(forced > 0);
    const dance = dancing();
    for (const w of wyrms) {
      w.t += dt;
      w.flap += dt * (w.mode === 'fly' ? 7 : 10);
      if (w.mode === 'fly') {
        loopPoint(w, _v, _t);
        const k = Math.min(1, dt * 3);
        const nh = Math.atan2(_t.x, _t.z);
        w.h = turnTo(w.h, nh, dt * 4);
        w.roll = loops[w.loop].ring ? lerp(w.roll, ringRoll(w), Math.min(1, dt * 3)) : clamp(angDiff(w.h, nh) * 6, -0.7, 0.7);
        w.pitch = -Math.asin(clamp(_t.y, -1, 1)) * 0.8;
        w.x += (_v.x - w.x) * k;
        w.y += (_v.y - w.y) * k;
        w.z += (_v.z - w.z) * k;
        // home at night; now and then one lands a while (a crane on the harbour run, else its roost)
        w.restT -= dt;
        if (sleep) goTo(w, w.roost, 'roost');
        else if (dance && !loops[w.loop].ring) {
          // home for the dusk dance: onto its ring round the spire
          toRing(w);
          loopPoint(w, _v);
          goTo(w, { x: _v.x, y: _v.y, z: _v.z }, 'fly');
        } else if (!dance && loops[w.loop].ring) {
          // (the dance over without nightfall: a forced one ran out) back out on a loop
          w.loop = w.i % 3;
          loopPoint(w, _v);
          goTo(w, { x: _v.x, y: _v.y, z: _v.z }, 'fly');
        } else if (dance) {
          // the trail: a spark hung every 0.045 s, alive 0.5 to 0.8 s, so each wyrm draws a short glowing streak
          w.trail = (w.trail || 0) - dt;
          if (w.trail < 0 && sparks && inView(rig, w.x, w.z, 10)) {
            w.trail = 0.045;
            sparks.streak(w.x - Math.sin(w.h) * 0.75, w.y - 0.32, w.z - Math.cos(w.h) * 0.75);
          }
        } else if (w.restT < 0 && cond.blizzard < 0.5) {
          w.restT = rng.float(40, 90);
          const near = cranes.filter((c) => Math.hypot(c.x - w.x, c.z - w.z) < 25);
          if (near.length) goTo(w, near[(rng.next() * near.length) | 0], 'perch');
          else if (rng.next() < 0.4) goTo(w, w.roost, 'perch');
        }
      } else if (w.mode === 'go') {
        const u = clamp(w.t / w.T), e = smooth(u);
        const g = w.goal;
        const nx = lerp(w.from.x, g.x, e), nz = lerp(w.from.z, g.z, e);
        const ny = lerp(w.from.y, g.y, e) + Math.sin(u * Math.PI) * Math.min(4, w.T * 0.8);
        w.h = turnTo(w.h, headingTo(nx - w.x, nz - w.z) || w.h, dt * 5);
        w.pitch = clamp(-(ny - w.y) / Math.max(dt, 1e-3) * 0.05, -0.6, 0.6);
        w.roll *= 0.9;
        w.x = nx;
        w.y = ny;
        w.z = nz;
        if (u >= 1) {
          if (w.then === 'circle') {
            w.mode = 'circle';
            w.t = 0;
          } else if (w.then === 'roost' || w.then === 'perch') {
            w.mode = w.then === 'roost' ? 'roost' : 'perch';
            w.t = 0;
            w.T = rng.float(18, 40);
            w.pitch = w.roll = 0;
            K.emit('wyrm', w.pos, { what: 'land' });
          } else w.mode = 'fly';
        }
      } else if (w.mode === 'circle') {
        const c = w.circle;
        const a = time * 1.6 + w.seed;
        const tx = c.x + Math.cos(a) * c.r, tz = c.z + Math.sin(a) * c.r, ty = c.y + Math.sin(time * 2.3 + w.seed) * 0.5;
        const k = Math.min(1, dt * 4);
        w.h = turnTo(w.h, a + Math.PI / 2 + Math.PI, dt * 6);
        w.roll = 0.5;
        w.x += (tx - w.x) * k;
        w.y += (ty - w.y) * k;
        w.z += (tz - w.z) * k;
        if (w.t > c.dur || sleep) {
          w.circle = null;
          // back onto its loop where it is now
          loopPoint(w, _v);
          goTo(w, { x: _v.x, y: _v.y, z: _v.z }, 'fly');
        }
      } else if (w.mode === 'up') {
        const u = clamp(w.t / w.T);
        loopPoint(w, _v);
        w.x = lerp(w.from.x, _v.x, smooth(u));
        w.z = lerp(w.from.z, _v.z, smooth(u));
        w.y = lerp(w.from.y, _v.y, Math.sqrt(u)) + Math.sin(u * Math.PI) * 1.5;
        w.h = turnTo(w.h, headingTo(_v.x - w.from.x, _v.z - w.from.z), dt * 5);
        if (u >= 1) w.mode = 'fly';
      } else {
        // perched or roosting: look about, a wing stretch now and then, off again when its time is up (not at night)
        w.roll *= 0.8;
        w.pitch *= 0.8;
        w.look = Math.sin(time * 0.4 + w.seed) * 0.8 * smooth(Math.abs(Math.sin(time * 0.13 + w.seed)) * 1.6);
        if (smith.has && smith.dist(w.x, w.z) < 6) w.look = clamp(angDiff(w.h, headingTo(smith.pos.x - w.x, smith.pos.z - w.z)), -1.2, 1.2);
        if (!sleep && (w.t > w.T || dance)) {
          if (dance) toRing(w);
          w.mode = 'up';
          w.from = { x: w.x, y: w.y, z: w.z };
          w.t = 0;
          w.T = 2.2;
          w.restT = rng.float(40, 90);
        }
        if (cond.blizzard > 0.5 && !sleep) {
          w.loop = 0;
          w.mode = 'up';
          w.from = { x: w.x, y: w.y, z: w.z };
          w.t = 0;
          w.T = 1.8;
        }
      }
      w.pos.set(w.x, w.y, w.z);
    }
    // the hatchling
    if (hatch.on) {
      const H = hatch;
      H.t += dt;
      H.hatch = Math.min(1, H.hatch + dt / 1.2);
      H.flap = Math.max(0, H.flap - dt);
      if (H.t < 1.4) {
        // out of the shell: a wobble on the spot
      } else if (!H.home && smith.has && H.t < H.life) {
        // behind him, a metre and a half back, hopping; a flutter to catch up when he is far
        const fx = smith.pos.x - Math.sin(H.h) * 1.4, fz = smith.pos.z - Math.cos(H.h) * 1.4;
        const d = Math.hypot(smith.pos.x - H.x, smith.pos.z - H.z);
        const sp = d > 6 ? 5 : d > 2.2 ? Math.max(1.4, smith.speed * 1.05) : 0;
        if (sp > 0) {
          const dx = fx - H.x, dz = fz - H.z, l = Math.hypot(dx, dz) || 1;
          const step = Math.min(l, sp * dt);
          H.x += (dx / l) * step;
          H.z += (dz / l) * step;
          H.h = turnTo(H.h, Math.atan2(dx, dz), dt * 8);
          H.hop += dt * (d > 6 ? 0 : 7);
          if (d > 6) H.flap = 0.3;
        } else H.h = turnTo(H.h, headingTo(smith.pos.x - H.x, smith.pos.z - H.z), dt * 3);
        const g = world.standHeight(H.x, H.z);
        const fly = d > 6 ? 1.2 : 0;
        H.fly += (fly - H.fly) * Math.min(1, dt * 3);
        H.y = g + H.fly + (sp > 0 && d <= 6 ? Math.abs(Math.sin(H.hop)) * 0.18 : 0);
      } else {
        // home to the spire: up and away
        if (!H.home) {
          H.home = true;
          H.from = { x: H.x, y: H.y, z: H.z };
          H.ht = 0;
          K.emit('wyrm', H.pos, { what: 'chirp', hatchling: true });
        }
        H.ht += dt;
        const u = clamp(H.ht / 8);
        const r = roosts[0];
        H.x = lerp(H.from.x, r.x, smooth(u));
        H.z = lerp(H.from.z, r.z, smooth(u));
        H.y = lerp(H.from.y, r.y, u) + Math.sin(u * Math.PI) * 8;
        H.h = headingTo(r.x - H.from.x, r.z - H.from.z);
        H.flap = 0.3;
        if (u >= 1) H.on = false;
      }
      H.pos.set(H.x, H.y, H.z);
    }
  }

  function poseWyrm(w, P, time, flying, s) {
    P.reset();
    const B = (n) => P.b(n);
    if (flying) {
      // wings: a slow beat with long glides (beating when climbing or turning hard)
      const glide = (time * 0.2 + w.seed) % 1 < 0.55 && Math.abs(w.pitch) < 0.25;
      const beat = glide ? Math.sin(time * 1.2 + w.seed) * 0.12 : Math.sin(w.flap * 1.6);
      P.rz[B('wL')] = beat * 0.75;
      P.rz[B('wR')] = -beat * 0.75;
      P.rz[B('wL2')] = beat * 0.45;
      P.rz[B('wR2')] = -beat * 0.45;
      P.show('legs', false);
      // tail streaming and swaying, neck out
      P.ry[B('t1')] = Math.sin(time * 2 + w.seed) * 0.15;
      P.ry[B('t2')] = Math.sin(time * 2 + w.seed - 0.8) * 0.2;
      P.ry[B('t3')] = Math.sin(time * 2 + w.seed - 1.6) * 0.25;
      P.rx[B('neck')] = 0.3;
    } else {
      // folded: the wings drawn in (shortened along the span) and swept back, a little raised over the back; a
      // stretch now and then opens them wide a moment
      P.show('legs', true);
      const st = Math.max(0, Math.sin(time * 0.31 + w.seed * 3)) ** 10;
      for (const [n, k] of [['wL', 1], ['wR', -1]]) {
        P.sx[B(n)] = lerp(0.42, 1, st);
        P.ry[B(n)] = -k * lerp(1.0, 0.2, st);
        P.rz[B(n)] = k * lerp(0.6, 0.35, st);
      }
      for (const [n, k] of [['wL2', 1], ['wR2', -1]]) {
        P.sx[B(n)] = lerp(0.5, 1, st);
        P.ry[B(n)] = -k * lerp(1.2, 0.2, st);
      }
      P.ry[B('head')] = w.look || 0;
      P.rx[B('neck')] = -0.15;
      // the tail curled round
      P.ry[B('t1')] = 0.4;
      P.ry[B('t2')] = 0.5;
      P.ry[B('t3')] = 0.5 + Math.sin(time * 0.7 + w.seed) * 0.15;
      P.sy[B('body')] = 1 + Math.sin(time * 1.4 + w.seed) * 0.03;
    }
    // (a pivot under the body: the rig stands its feet at y 0; in flight the body's middle at the point)
    P.setRoot(w.x, w.y - (flying ? 0.3 * s : 0), w.z, w.h, w.pitch, w.roll, s);
  }

  function draw(t) {
    // (LI2: up to 1.5x as the zoom drops, so the spire's framing at ppu 8 shows a wyrm about 3 m across the wings)
    const zk = clamp(18 / Math.max(1, rig.ppu), 1, 1.5);
    for (const w of wyrms) {
      if (!inView(rig, w.x, w.z, 8)) continue;
      const flying = !(w.mode === 'perch' || w.mode === 'roost');
      poseWyrm(w, w.pose, t, flying, w.scale * zk * RS);
      w.pose.emit(0, 0);
      // a few sparks off the tail's flame in flight
      if (flying && sparks && (t * 7 + w.seed) % 1 < 0.06) sparks.drip(w.x - Math.sin(w.h) * 0.6, w.y - 0.05, w.z - Math.cos(w.h) * 0.6);
    }
    if (hatch.on && inView(rig, hatch.x, hatch.z, 6)) {
      const H = hatch;
      const flying = H.fly > 0.3 || H.home || H.flap > 0;
      hp.x = H.x;
      hp.y = H.y;
      hp.z = H.z;
      hp.h = H.h;
      hp.flap = t * 12;
      poseWyrm(hp, H.pose, t, flying, 0.85 * (0.4 + 0.6 * smooth(H.hatch)));
      H.pose.emit(0.05, 0);
      if (!flying) K.shadows.add(H.x, world.standHeight(H.x, H.z), H.z, 0.1, 0.18, H.h, 0.8, 0.04);
    }
  }

  return {
    update,
    draw,
    snap,
    list: wyrms,
    loops,
    /** every wyrm up and out on its loop now (from a perch, the roost) */
    loop(o = {}) {
      for (const w of wyrms) {
        if (o.i !== undefined && o.i !== w.i) continue;
        if (o.loop !== undefined) w.loop = o.loop % 3;
        if (o.instant) placeFly(w);
        else if (w.mode !== 'fly') {
          w.mode = 'up';
          w.from = { x: w.x, y: w.y, z: w.z };
          w.t = 0;
          w.T = 2;
        }
        w.restT = rng.float(40, 90);
      }
      return true;
    },
    /** the nearest wyrm flies to (x, y, z) and perches there (for `for` seconds, 60); instant: there now */
    perch(x, y, z, o = {}) {
      const w = o.i !== undefined ? wyrms[o.i] : wyrms.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (!w) return null;
      const yy = Number.isFinite(y) ? y : world.standHeight(x, z);
      goTo(w, { x, y: yy, z }, 'perch');
      if (o.instant) {
        w.mode = 'perch';
        w.x = x;
        w.y = yy;
        w.z = z;
        w.t = 0;
      }
      w.T = o.for ?? 60;
      return w;
    },
    /** scrub the flock's loops to t seconds (a capture): every wyrm that is out flies at its place for t, now (on the
     * dusk rings with its spark trail already hanging behind it) */
    at(t) {
      clock = t;
      for (const w of wyrms) {
        if (!(w.mode === 'fly' || w.mode === 'go' || w.mode === 'up' || w.mode === 'circle')) continue;
        placeFly(w);
        if (loops[w.loop].ring && sparks && inView(rig, w.x, w.z, 10)) {
          // the last 0.7 s of its trail, each spark with the life it would have left
          const c0 = clock;
          for (let a = 0.045; a < 0.7; a += 0.045) {
            clock = c0 - a;
            loopPoint(w, _v, _t);
            const h = Math.atan2(_t.x, _t.z);
            sparks.streak(_v.x - Math.sin(h) * 0.75, _v.y - 0.32, _v.z - Math.cos(h) * 0.75, a);
          }
          clock = c0;
          w.trail = 0.045;
        }
      }
      return clock;
    },
    /** (LI2) the dusk dance now: all five out on their rings round the spire for `for` seconds (90; any hour but the
     * fire blizzard); instant: there now. Then at(t) scrubs them round */
    spire(o = {}) {
      forced = o.for ?? 90;
      for (const w of wyrms) {
        toRing(w);
        w.circle = null;
        if (o.instant) placeFly(w);
        else if (w.mode !== 'fly') {
          w.mode = 'up';
          w.from = { x: w.x, y: w.y, z: w.z };
          w.t = 0;
          w.T = 2;
        } else {
          loopPoint(w, _v);
          goTo(w, { x: _v.x, y: _v.y, z: _v.z }, 'fly');
        }
      }
      return true;
    },
    /** a hatchling at (x, y, z) that follows the smith `for` seconds (180), then flies home; returns its state */
    hatchling(x, y, z, o = {}) {
      Object.assign(hatch, { on: true, x, y: Number.isFinite(y) ? y : world.standHeight(x, z), z, t: 0, life: o.for ?? 180, hop: 0, fly: 0, flap: 0, home: false, hatch: 0 });
      hatch.h = smith.has ? headingTo(smith.pos.x - x, smith.pos.z - z) : 0;
      hatch.pos.set(hatch.x, hatch.y, hatch.z);
      if (sparks) sparks.burst(hatch.x, hatch.y + 0.1, hatch.z, 12, 1.6, 0.6, 0, 0, 0.6);
      K.emit('wyrm', hatch.pos, { what: 'hatch' });
      return hatch;
    },
    hatch,
    creatures: () => {
      const out = wyrms.map((w) => ({ id: `wyrm${w.i}`, kind: 'wyrm', pos: w.pos, state: w.mode }));
      if (hatch.on) out.push({ id: 'wyrmHatchling', kind: 'wyrm', pos: hatch.pos, state: hatch.home ? 'home' : 'follow' });
      return out;
    },
  };
}
