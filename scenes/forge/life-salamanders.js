import * as THREE from 'three';
import { RigDef, PartPose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, RAMP, glowMaterial, inView, Track } from './life-kit.js';

// The lava salamanders (DESIGN.md section 4): four, black with glowing orange spots. They bask on warm rocks by the
// lava (still, breathing, the odd head bob and push-up), walk to the edge and slip into the lava with a sizzle, swim
// with only the back and the head out and the tail glowing, leaving a wake of motes, and climb out again onto a rock
// (the same or another) dripping sparks. A slam sends the basking ones scurrying into the lava and the swimming ones
// under for a moment; a breath on the ember pot makes them look; come too close and they slip away. In the fire
// blizzard they all go into the lava and keep low, heads up. Instanced parts on a small rig (a wiggling spine).

const SCALE = 1.2; // about 1.45 m nose to tail tip
const SWIM = 0.42; // m/s in the lava
const WALK = 0.55; // m/s on the rock
const SPOT = { full: 20, big: 15 }; // spots: the big set below ppu `big` (so they keep a pixel at play zoom)

function salamanderRig(bank) {
  const def = new RigDef();
  const hide = bank.ref('lava', RAMP('hide'), 'ell');
  const leg = bank.ref('lava', RAMP('hide'), 'box');
  const ink = bank.ref('lava', RAMP('ink'), 'ell');
  const spot = bank.own('lava', 'spot', glowMaterial(RAMP('ember'), [1.0, 0.36, 0.08], { day: 0.85, night: 0.12, glow: 0.22, lift: 0.4 }), 'ell');
  const belly = bank.ref('lava', RAMP('belly'), 'ell');
  // (look round 1, LI1) the tail's tip glows always, a bright point that says lizard at play zoom
  const tip = bank.own('lava', 'tip', glowMaterial(RAMP('ember'), [1.3, 0.55, 0.14], { day: 1.0, night: 0.22, glow: 0.2, lift: 0.5 }), 'ell');
  const hot = bank.own('lava', 'hot', glowMaterial(RAMP('ember'), [1.25, 0.5, 0.12], { day: 0.85, night: 0.05, glow: 0.15, lift: 0.45 }), 'ell');
  def.bone('root', null, [0, 0.07, 0]);
  def.bone('chest', 'root', [0, 0.07, 0.1]);
  def.bone('head', 'chest', [0, 0.08, 0.28]);
  def.bone('hip', 'root', [0, 0.065, -0.1]);
  def.bone('t1', 'hip', [0, 0.06, -0.24]);
  def.bone('t2', 't1', [0, 0.052, -0.38]);
  def.bone('t3', 't2', [0, 0.046, -0.51]);
  def.bone('t4', 't3', [0, 0.04, -0.63]);
  def.bone('lf', 'chest', [0.1, 0.06, 0.18]);
  def.bone('rf', 'chest', [-0.1, 0.06, 0.18]);
  def.bone('lb', 'hip', [0.09, 0.06, -0.12]);
  def.bone('rb', 'hip', [-0.09, 0.06, -0.12]);
  // body: a flat wide torso, chest, head with a blunt snout, a tapering tail
  def.part('root', hide, [0, 0.075, -0.01], [0.125, 0.068, 0.19]);
  // (LI1) the lighter belly and flanks: wider, lower shells under the black back, showing as a warm brown rim along
  // both sides, round the jaw and down the tail's underside
  def.part('root', belly, [0, 0.062, -0.01], [0.15, 0.052, 0.188]);
  def.part('chest', belly, [0, 0.066, 0.17], [0.142, 0.052, 0.128]);
  def.part('hip', belly, [0, 0.058, -0.16], [0.134, 0.048, 0.128]);
  def.part('head', belly, [0, 0.068, 0.35], [0.108, 0.04, 0.12]);
  def.part('t1', belly, [0, 0.045, -0.32], [0.088, 0.036, 0.105]);
  def.part('chest', hide, [0, 0.08, 0.17], [0.12, 0.068, 0.13], [0, 0, 0], null, 0.03);
  def.part('head', hide, [0, 0.09, 0.33], [0.11, 0.058, 0.115], [0, 0, 0], null, 0.05);
  def.part('head', hide, [0, 0.078, 0.43], [0.085, 0.042, 0.06], [0.1, 0, 0], null, 0.02);
  def.part('head', ink, [0.072, 0.128, 0.35], [0.028, 0.024, 0.026]); // eyes on top of the head
  def.part('head', ink, [-0.072, 0.128, 0.35], [0.028, 0.024, 0.026]);
  def.part('hip', hide, [0, 0.07, -0.16], [0.11, 0.062, 0.13]);
  def.part('t1', hide, [0, 0.06, -0.32], [0.082, 0.052, 0.11], [0, 0, 0], null, -0.02);
  def.part('t2', hide, [0, 0.052, -0.45], [0.062, 0.043, 0.1], [0, 0, 0], null, -0.03);
  def.part('t3', hide, [0, 0.046, -0.57], [0.045, 0.035, 0.09], [0, 0, 0], null, -0.04);
  def.part('t4', hide, [0, 0.04, -0.69], [0.03, 0.026, 0.09], [0, 0, 0], null, -0.05);
  // the swimming tail's glow (shown while it is in the lava): a hot core through the last three segments
  def.part('t2', hot, [0, 0.056, -0.45], [0.05, 0.04, 0.095], [0, 0, 0], 'hot');
  def.part('t3', hot, [0, 0.05, -0.57], [0.04, 0.034, 0.09], [0, 0, 0], 'hot');
  def.part('t4', hot, [0, 0.043, -0.69], [0.03, 0.027, 0.09], [0, 0, 0], 'hot');
  def.part('t4', tip, [0, 0.042, -0.76], [0.026, 0.024, 0.05]);
  // legs splayed out wide (LI1: a clear four-legged lizard from above): the upper leg out sideways, the forearm and
  // foot on further and forward (the front pair) or back (the hind pair), feet flat with a lighter sole
  for (const [b, s] of [['lf', 1], ['rf', -1], ['lb', 1], ['rb', -1]]) {
    const fr = b[1] === 'f';
    const z = fr ? 0.19 : -0.12, dz = fr ? 0.05 : -0.05;
    def.part(b, leg, [0.16 * s, 0.05, z], [0.12, 0.045, 0.05], [0, -0.25 * s * (fr ? 1 : -1), 0.3 * s]);
    def.part(b, leg, [0.27 * s, 0.026, z + dz], [0.06, 0.034, 0.045], [0, 0, 0.1 * s]);
    def.part(b, belly, [0.31 * s, 0.012, z + dz * 1.6], [0.055, 0.016, 0.06], [0, 0, 0], null, 0.02);
  }
  // the spots: a row of six down the spine, a little either side of it (a small set for close views, a bigger one for
  // play zoom and further out)
  const SP = [
    ['head', [0, 0.143, 0.3], 0.72], ['chest', [0.022, 0.142, 0.19], 0.9], ['root', [-0.022, 0.138, 0.04], 1], ['root', [0.022, 0.136, -0.08], 1],
    ['hip', [-0.02, 0.128, -0.18], 0.9], ['t1', [0.012, 0.106, -0.32], 0.75], ['t2', [-0.008, 0.09, -0.46], 0.6],
  ];
  for (const [b, p, k] of SP) {
    def.part(b, spot, p, [0.034 * k, 0.02, 0.04 * k], [0, 0, 0], 'spotS');
    def.part(b, spot, [p[0], p[1] + 0.004, p[2]], [0.052 * k, 0.024, 0.058 * k], [0, 0, 0], 'spotL');
  }
  return def;
}

export function buildSalamanders(K, places) {
  const { world, rng, cond, bank, smith, sparks } = K;
  const def = salamanderRig(bank);
  const bask = places.bask;
  if (!bask.length || !places.lavaAt) return null;
  const lavaY = (x, z, f) => places.lavaY(x, z, f);
  const N = Math.min(4, bask.length);
  const taken = new Set();
  const free = (me) => bask.map((_, i) => i).filter((i) => !taken.has(i) || i === me.rock);

  const list = Array.from({ length: N }, (_, i) => ({
    i, x: 0, y: 0, z: 0, h: 0, pitch: 0,
    pos: new THREE.Vector3(),
    pose: new PartPose(def),
    state: 'bask', t: 0, dur: 10,
    rock: -1, // the bask rock it is on or heading for
    path: null, s: 0, // swimming: a Track and the arc length along it
    from: null, to: null, // a short move: { x, y, z } to { x, y, z } over [t, T]
    sink: 0.03, sinkGoal: 0.03, dive: 0,
    look: 0, lookGoal: 0, lookT: 0,
    wig: rng.float(0, TAU), wigK: 0, // the spine's wave (phase, amount)
    pushT: rng.float(8, 20), push: 0,
    breath: rng.float(0, TAU),
    seed: rng.float(0, 40), light: rng.float(-0.03, 0.03),
    hot: 0, // the tail's glow 0..1 (in the lava)
    wake: 0,
  }));

  // ---- the swim: from the lava by one rock to the lava by another (or back), through points well inside the lava
  function inside(x, z) {
    return places.inLava(x, z, 0.55);
  }
  function segOk(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / 0.35));
    for (let k = 1; k < n; k++) if (!places.inLava(lerp(ax, bx, k / n), lerp(az, bz, k / n), 0.3)) return false;
    return true;
  }
  function swimPath(a, b) {
    const pts = [[a.ex, a.ez]];
    // out into the lava from the start (away from its rock), round, and in to the end
    const ox = a.ex - a.x, oz = a.ez - a.z, ol = Math.hypot(ox, oz) || 1;
    const legs = 2 + rng.int(0, 2);
    let px = a.ex, pz = a.ez;
    for (let k = 1; k <= legs; k++) {
      const t = k / (legs + 1);
      const bx = lerp(a.ex, b.ex, t) + (ox / ol) * 2.2 * Math.sin(t * Math.PI), bz = lerp(a.ez, b.ez, t) + (oz / ol) * 2.2 * Math.sin(t * Math.PI);
      let got = null;
      for (let tries = 0; tries < 14 && !got; tries++) {
        const r = tries === 0 ? 0 : rng.float(0.6, 2.6);
        const an = rng.float(0, TAU);
        const cx = bx + Math.cos(an) * r, cz = bz + Math.sin(an) * r;
        if (inside(cx, cz) && segOk(px, pz, cx, cz)) got = [cx, cz];
      }
      if (got) {
        pts.push(got);
        px = got[0];
        pz = got[1];
      }
    }
    if (!segOk(px, pz, b.ex, b.ez)) {
      // can't get there cleanly: back to where it went in
      if (b !== a) return null;
    }
    pts.push([b.ex, b.ez]);
    return pts.length >= 2 ? new Track(pts) : null;
  }
  function pickRock(q, near = true) {
    const opts = free(q);
    if (!opts.length) return q.rock;
    // mostly a rock near where it is (in the lava), now and then any free one
    opts.sort((i, j) => Math.hypot(bask[i].ex - q.x, bask[i].ez - q.z) - Math.hypot(bask[j].ex - q.x, bask[j].ez - q.z));
    const pick = near ? opts[Math.min(opts.length - 1, rng.int(0, Math.min(2, opts.length - 1)))] : opts[rng.int(0, opts.length - 1)];
    return pick;
  }
  function setRock(q, j) {
    if (q.rock >= 0) taken.delete(q.rock);
    q.rock = j;
    if (j >= 0) taken.add(j);
  }

  // ---- the states: bask (on the rock) -> toEdge (a few steps) -> slip (into the lava) -> swim -> climb (out onto a
  // rock) -> toSpot (up onto its bask spot, turning) -> bask. 'flee' is a fast toEdge; 'dive' sinks a swimmer a while
  function placeBask(q, j) {
    setRock(q, j);
    const b = bask[j];
    q.x = b.x;
    q.z = b.z;
    // (the rock's own top: a rock the terrain put there is not a walkable surface, so not in standHeight)
    q.y = Number.isFinite(b.y) ? b.y : world.standHeight(b.x, b.z);
    q.h = b.ry + rng.float(-0.4, 0.4);
    q.state = 'bask';
    q.t = 0;
    q.dur = rng.float(18, 50) * (cond.night ? 1.5 : 1);
    q.sink = q.sinkGoal = 0;
    q.hot = 0;
    q.pitch = 0;
  }
  function startSwim(q, from, to, s0 = 0) {
    const path = swimPath(bask[from], bask[to]);
    if (!path) {
      // nowhere to swim: stay on the rock a while longer
      placeBask(q, from);
      return;
    }
    setRock(q, to);
    q.path = path;
    q.s = s0;
    q.state = 'swim';
    q.t = 0;
    q.sinkGoal = 0.03;
    q.hot = 1;
  }
  function move(q, to, T, state) {
    q.from = { x: q.x, y: q.y, z: q.z, h: q.h };
    q.to = to;
    q.t = 0;
    q.T = T;
    q.state = state;
  }
  function goIn(q, fast = false) {
    const b = bask[q.rock] || bask[0];
    // the edge: between the rock and the entry, just short of the lava
    const ex = lerp(b.x, b.ex, 0.62), ez = lerp(b.z, b.ez, 0.62);
    const d = Math.hypot(ex - q.x, ez - q.z);
    move(q, { x: ex, y: world.standHeight(ex, ez), z: ez }, Math.max(0.25, d / (fast ? 2.2 : WALK)), fast ? 'flee' : 'toEdge');
  }

  function snap() {
    taken.clear();
    for (const q of list) q.rock = -1;
    const storm = cond.blizzard > 0.5;
    list.forEach((q, k) => {
      const j = (k * 3 + 1) % bask.length;
      const jj = free(q).includes(j) ? j : free(q)[0];
      if (storm || k === 2) {
        // in the lava (all of them in the fire blizzard), part way along a swim
        setRock(q, jj);
        const to = pickRock(q, true);
        startSwim(q, jj, to, 0);
        if (q.path) {
          q.s = q.path.len * (0.3 + 0.12 * k);
          const p = q.path.at(q.s, {});
          q.x = p.x;
          q.z = p.z;
          q.h = p.h;
          q.y = lavaY(q.x, q.z, q.y) - q.sink;
        }
      } else {
        placeBask(q, jj);
        q.t = rng.float(0, q.dur * 0.7);
      }
    });
  }
  snap();

  // ---- the smith: a slam sends them in or under, a breath on the pot makes them look
  smith.on((ev) => {
    for (const q of list) {
      const d = Math.hypot(ev.x - q.x, ev.z - q.z);
      if (ev.type === 'slam' && d < 12 * ev.k) {
        if (q.state === 'bask' || q.state === 'toSpot' || q.state === 'toEdge') goIn(q, true);
        else if (q.state === 'swim') q.dive = Math.max(q.dive, 2.6 + rng.float(0, 1.4));
        q.scared = 6;
      } else if (ev.type === 'blow' && d < 7) {
        q.lookT = 3.2;
      }
    }
  });

  const _p = {};
  function update(dt, time) {
    if (cond.jump) snap();
    const storm = cond.blizzard > 0.5;
    for (const q of list) {
      q.t += dt;
      if (q.scared > 0) q.scared -= dt;
      q.lookGoal = 0;
      const d = smith.dist(q.x, q.z);
      if (q.lookT > 0) q.lookT -= dt;
      const watch = smith.has && (q.lookT > 0 || d < 3.2);
      if (watch) q.lookGoal = clamp(angDiff(q.h, headingTo(smith.pos.x - q.x, smith.pos.z - q.z)), -1.0, 1.0);
      if (q.state === 'bask') {
        q.wigK += (0 - q.wigK) * Math.min(1, dt * 3);
        q.hot += (0 - q.hot) * Math.min(1, dt * 0.8);
        // a push-up now and then (three quick lifts), as lizards do
        q.pushT -= dt;
        if (q.pushT < 0) {
          q.push = 1.4;
          q.pushT = rng.float(14, 30);
        }
        q.push = Math.max(0, q.push - dt);
        if (!watch) q.lookGoal = Math.sin(time * 0.21 + q.seed) * 0.5 * smooth(Math.abs(Math.sin(time * 0.07 + q.seed)) * 1.5);
        // too close, the fire blizzard, or its time is up: off into the lava
        if (d < 1.4 || storm) goIn(q, d < 1.4);
        else if (q.t > q.dur) goIn(q, false);
      } else if (q.state === 'toEdge' || q.state === 'flee' || q.state === 'toSpot' || q.state === 'climb' || q.state === 'slip') {
        const u = clamp(q.t / q.T);
        const f = q.from, g = q.to;
        const e = q.state === 'slip' || q.state === 'climb' ? smooth(u) : u;
        q.x = lerp(f.x, g.x, e);
        q.z = lerp(f.z, g.z, e);
        if (q.state === 'toEdge' || q.state === 'flee' || q.state === 'toSpot') {
          // down off (or up onto) the rock: between its top and the ground at the edge, never under the ground
          q.y = Math.max(world.standHeight(q.x, q.z), lerp(f.y, g.y, e));
          const want = q.state === 'toSpot' ? (u > 0.6 ? g.h : headingTo(g.x - f.x, g.z - f.z)) : headingTo(g.x - f.x, g.z - f.z);
          q.h = turnTo(q.h, want, dt * (q.state === 'flee' ? 12 : 4));
          q.wigK += ((q.state === 'flee' ? 1.4 : 1) - q.wigK) * Math.min(1, dt * 6);
          q.wig += dt * (q.state === 'flee' ? 26 : 11);
          q.pitch += (0 - q.pitch) * Math.min(1, dt * 6);
        } else if (q.state === 'slip') {
          // nose down over the edge, into the lava
          q.y = lerp(f.y, g.y, e);
          q.pitch = Math.sin(u * Math.PI) * 0.45;
          q.wig += dt * 9;
          q.wigK += (0.8 - q.wigK) * Math.min(1, dt * 4);
          q.hot = Math.max(q.hot, u);
        } else {
          // climbing out: nose up, dripping
          q.y = lerp(f.y, g.y, e);
          q.h = turnTo(q.h, headingTo(g.x - f.x, g.z - f.z), dt * 5);
          q.pitch = -Math.sin(u * Math.PI) * 0.4;
          q.wig += dt * 10;
          q.wigK += (1 - q.wigK) * Math.min(1, dt * 4);
          q.hot = Math.min(q.hot, 1 - u * 0.6);
          if (inView(K.rig, q.x, q.z, 4) && rng.next() < dt * 9) sparks.drip(q.x - Math.sin(q.h) * 0.5, q.y + 0.05, q.z - Math.cos(q.h) * 0.5);
        }
        if (u >= 1) {
          if (q.state === 'toEdge' || q.state === 'flee') {
            // over the edge and in (a sizzle)
            const b = bask[q.rock] || bask[0];
            const ly = lavaY(b.ex, b.ez, q.y - 0.3);
            move(q, { x: b.ex, y: ly - 0.03, z: b.ez }, q.state === 'flee' ? 0.45 : 0.9, 'slip');
            if (inView(K.rig, q.x, q.z, 4)) sparks.burst(b.ex, ly, b.ez, 7, 1.6, 0.7, 0, 0, 0.6);
            K.emit('salamander', q.pos, { what: 'slip', i: q.i });
          } else if (q.state === 'slip') {
            const from = q.rock;
            const to = storm || q.scared > 0 ? from : pickRock(q, true);
            startSwim(q, from, to, 0.05);
            if (q.scared > 0) q.dive = Math.max(q.dive, 3);
          } else if (q.state === 'climb') {
            const b = bask[q.rock];
            move(q, { x: b.x, y: Number.isFinite(b.y) ? b.y : world.standHeight(b.x, b.z), z: b.z, h: b.ry + rng.float(-0.5, 0.5) }, Math.max(0.4, Math.hypot(b.x - q.x, b.z - q.z) / WALK), 'toSpot');
            K.emit('salamander', q.pos, { what: 'climb', i: q.i });
          } else if (q.state === 'toSpot') {
            const j = q.rock;
            placeBask(q, j);
            q.h = q.to.h;
          }
        }
      } else if (q.state === 'swim') {
        const P = q.path;
        // the fire blizzard: they stay in, low, circling; a dive (a slam) takes them under a while
        if (q.dive > 0) q.dive -= dt;
        // (swimming low: the back's ridge, the spots and the head out, the raised tail sweeping at the surface)
        q.sinkGoal = q.dive > 0 ? 0.38 : storm ? 0.11 : 0.05;
        const sp = SWIM * (q.dive > 0 ? 1.4 : 1);
        q.s += sp * dt;
        P.at(q.s, _p);
        q.x = _p.x;
        q.z = _p.z;
        q.h = turnTo(q.h, _p.h, dt * 3);
        q.wigK += (1.15 - q.wigK) * Math.min(1, dt * 3);
        q.wig += dt * 6.5;
        q.hot += (1 - q.hot) * Math.min(1, dt * 2);
        q.pitch += (0 - q.pitch) * Math.min(1, dt * 4);
        q.sink += (q.sinkGoal - q.sink) * Math.min(1, dt * 2.5);
        q.y = lavaY(q.x, q.z, q.y + q.sink) - q.sink;
        // the wake: glowing motes off the tail
        q.wake -= dt;
        if (q.wake < 0 && inView(K.rig, q.x, q.z, 4)) {
          q.wake = 0.11;
          const tx = q.x - Math.sin(q.h) * 0.7 * SCALE, tz = q.z - Math.cos(q.h) * 0.7 * SCALE;
          sparks.mote(tx, lavaY(tx, tz, q.y) + 0.01, tz);
        }
        if (q.s >= P.len - 0.02) {
          if (storm) {
            // round again, staying in (towards another rock's water, else back out and in by its own)
            const from = q.rock, to = pickRock(q, true);
            let path = to !== from ? swimPath(bask[from], bask[to]) : null;
            if (path) setRock(q, to);
            else path = swimPath(bask[from], bask[from]);
            if (path) q.path = path;
            q.s = 0;
          } else {
            // out onto its rock
            const b = bask[q.rock];
            const ox = lerp(b.x, b.ex, 0.6), oz = lerp(b.z, b.ez, 0.6);
            move(q, { x: ox, y: world.standHeight(ox, oz), z: oz }, 1.1, 'climb');
            q.sinkGoal = 0;
          }
        }
      }
      q.look += (q.lookGoal - q.look) * Math.min(1, dt * 3);
      q.pos.set(q.x, q.y, q.z);
    }
  }

  function draw(time) {
    const ppu = Math.max(1, K.rig.ppu);
    const bigSpots = ppu < SPOT.big;
    const zk = clamp(20 / ppu, 1, 1.2);
    for (const q of list) {
      if (!inView(K.rig, q.x, q.z, 4)) continue;
      const P = q.pose;
      P.reset();
      const B = (n) => P.b(n);
      P.show('spotS', !bigSpots);
      P.show('spotL', bigSpots);
      P.show('hot', q.hot > 0.35);
      // the spine's wave: a travelling S from the head to the tail tip
      const w = q.wig, k = q.wigK * 0.22;
      P.ry[B('chest')] = Math.sin(w) * k * 0.7;
      P.ry[B('head')] = -Math.sin(w) * k * 0.8 + q.look;
      P.ry[B('hip')] = Math.sin(w - 1.1) * k;
      P.ry[B('t1')] = Math.sin(w - 1.9) * k * 1.2;
      P.ry[B('t2')] = Math.sin(w - 2.7) * k * 1.4;
      P.ry[B('t3')] = Math.sin(w - 3.5) * k * 1.6;
      P.ry[B('t4')] = Math.sin(w - 4.3) * k * 1.8;
      // basking: the tail curled to one side, a slow breath, the head up a little
      if (q.state === 'bask' || q.state === 'toSpot') {
        const c = (q.seed % 2 < 1 ? 1 : -1) * (q.state === 'bask' ? 1 : 0.5);
        // (LI1: a clear curl, the tip hooked round towards the hind leg)
        P.ry[B('t1')] += 0.32 * c;
        P.ry[B('t2')] += 0.5 * c;
        P.ry[B('t3')] += 0.62 * c;
        P.ry[B('t4')] += 0.6 * c + Math.sin(time * 0.8 + q.seed) * 0.08;
        const br = Math.sin(time * 1.3 + q.breath);
        P.sy[B('root')] = 1 + br * 0.04;
        P.sx[B('root')] = 1 + br * 0.03;
        P.rx[B('head')] = -0.14;
        // the push-up: the front lifts three times
        if (q.push > 0) {
          const pu = Math.max(0, Math.sin((q.push / 1.4) * Math.PI * 3));
          P.rx[B('chest')] = -0.22 * pu;
          P.oy[B('chest')] = 0.03 * pu;
        }
      }
      // legs: a walk cycle (diagonal pairs) while it moves on the rock; tucked back along the body in the lava
      const moving = q.state === 'toEdge' || q.state === 'flee' || q.state === 'toSpot' || q.state === 'climb';
      const swim = q.state === 'swim' || q.state === 'slip';
      // in the lava the tail rides up at the surface (its glow shows), the head lifts a little
      const lift = swim ? smooth(q.hot) : 0;
      P.oy[B('t1')] = 0.05 * lift;
      P.rx[B('t2')] = -0.06 * lift;
      P.oy[B('head')] = 0.02 * lift;
      P.rx[B('head')] += -0.1 * lift;
      for (const [n, ph, s] of [['lf', 0, 1], ['rb', 0, -1], ['rf', Math.PI, -1], ['lb', Math.PI, 1]]) {
        if (moving) {
          P.ry[B(n)] = Math.sin(q.wig + ph) * 0.6 * s;
          P.rz[B(n)] = Math.max(0, Math.cos(q.wig + ph)) * 0.25 * s;
        } else if (swim) {
          P.ry[B(n)] = (n[1] === 'f' ? -0.9 : 0.8) * s;
          P.rz[B(n)] = -0.15 * s;
        }
      }
      // a little bigger as the zoom drops (true size from ppu 20, 1.2x at play zoom), so the body reads, not just the spots
      P.setRoot(q.x, q.y, q.z, q.h, q.pitch, 0, SCALE * zk);
      P.emit(q.light, 0);
      if (!swim && q.state !== 'climb') K.shadows.add(q.x, q.y, q.z, 0.2 * SCALE, 0.5 * SCALE, q.h, 0.9, 0.06);
    }
  }

  return {
    update,
    draw,
    snap,
    list,
    /** every salamander into the lava now (a test, a still) */
    dive() {
      for (const q of list) if (q.state === 'bask' || q.state === 'toSpot') goIn(q, true);
      for (const q of list) if (q.state === 'swim') q.dive = 3;
    },
    /** hold salamander i basking on its rock (or rock j) for a still; swim(i) sends it in */
    bask(i, j = null) {
      const q = list[i];
      if (!q) return false;
      const jj = j ?? (q.rock >= 0 ? q.rock : free(q)[0]);
      placeBask(q, jj);
      q.dur = 600;
      return true;
    },
    swim(i, s = 0.4) {
      const q = list[i];
      if (!q) return false;
      const from = q.rock >= 0 ? q.rock : 0;
      startSwim(q, from, pickRock(q, true), 0);
      if (q.path) {
        q.s = q.path.len * s;
        q.path.at(q.s, _p);
        q.x = _p.x;
        q.z = _p.z;
        q.h = _p.h;
        q.y = lavaY(q.x, q.z, q.y) - q.sink;
        q.hot = 1;
        q.wigK = 1.1;
      }
      return true;
    },
    creatures: () => list.map((q) => ({ id: `salamander${q.i}`, kind: 'salamander', pos: q.pos, state: q.state })),
  };
}
