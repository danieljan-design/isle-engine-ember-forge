import * as THREE from 'three';
import { RigDef, PartPose, TAU, clamp, lerp, smooth, RAMP, glowMaterial, inView } from './life-kit.js';

// The lava leapers (DESIGN.md section 4, a call): little fish of cooled rock and glow that leap from the lava rivers
// in arcs like salmon going upstream, a few a minute, dripping sparks. A leap: a splash of sparks as it breaks the
// surface, an arc (body bending along it, the tail flicking), drips of sparks off it all the way, a smaller splash
// where it goes back in. Now and then two go one after the other (a run). They choose spots in view first. All from
// the simulation clock and a seeded stream, so a capture repeats exactly. Instanced parts: three slots at most.

const SLOTS = 3;
const SCALE = 1.45; // about 0.7 m nose to tail (it has to read as a dark shape over the glow at play zoom)

function fishRig(bank) {
  const def = new RigDef();
  const crust = bank.ref('fish', RAMP('crust'), 'ell');
  const fin = bank.ref('fish', RAMP('crust'), 'fin');
  const dark = bank.ref('fish', RAMP('hide'), 'ell');
  const seam = bank.own('fish', 'seam', glowMaterial(RAMP('ember'), [1.15, 0.45, 0.1], { day: 0.8, night: 0.05, glow: 0.1, lift: 0.4 }), 'ell');
  def.bone('body', null, [0, 0, 0]);
  def.bone('tail', 'body', [0, 0, -0.12]);
  def.bone('fin', 'tail', [0, 0, -0.24]);
  // the body: plates of cooled rock over a glowing belly seam, a blunt head, a glowing eye
  def.part('body', crust, [0, 0.01, 0.02], [0.08, 0.095, 0.17]);
  def.part('body', crust, [0, 0.0, 0.16], [0.068, 0.075, 0.07], [0.15, 0, 0], null, 0.05); // head
  def.part('body', dark, [0, 0.085, 0.0], [0.04, 0.03, 0.12], [0, 0, 0], null, 0.0); // a dark ridge down the back
  // (the real lava's crust plates are dark: the leaper reads as glow with a dark back, so the hot belly and flanks
  // are wide and the cooled plates only cover the top)
  def.part('body', seam, [0, -0.05, 0.03], [0.06, 0.05, 0.15]); // the hot belly
  def.part('body', seam, [0.07, 0.0, 0.02], [0.018, 0.055, 0.11]); // the flanks' cracks
  def.part('body', seam, [-0.07, 0.0, 0.02], [0.018, 0.055, 0.11]);
  def.part('body', seam, [0.05, 0.03, 0.17], [0.018, 0.018, 0.016]); // eyes
  def.part('body', seam, [-0.05, 0.03, 0.17], [0.018, 0.018, 0.016]);
  // (the fin plate: x its reach from the root, z its chord, y its thickness 0.16 before scaling)
  def.part('body', fin, [0, 0.08, -0.02], [0.1, 0.14, 0.12], [0, 0, Math.PI / 2]); // dorsal fin (upright plate)
  def.part('body', fin, [0.06, -0.03, 0.08], [0.08, 0.14, 0.06], [0, 0.3, -0.5]); // pectorals, drooping, swept back
  def.part('body', fin, [-0.06, -0.03, 0.08], [0.08, 0.14, 0.06], [0, Math.PI - 0.3, -0.5]);
  def.part('tail', crust, [0, 0.0, -0.19], [0.05, 0.06, 0.09]);
  def.part('tail', seam, [0, -0.025, -0.18], [0.032, 0.03, 0.07]);
  const finHot = bank.own('fish', 'seam', glowMaterial(RAMP('ember'), [1.15, 0.45, 0.1], { day: 0.8, night: 0.05, glow: 0.1, lift: 0.4 }), 'fin');
  def.part('fin', finHot, [0, 0.0, -0.25], [0.15, 0.14, 0.16], [-Math.PI / 2, Math.PI / 2, 0]); // the tail fin (upright, back, glowing)
  return def;
}

export function buildLeapers(K, places) {
  const { rng, sparks, cond, rig } = K;
  const spots = places.leap;
  if (!spots.length || !places.lavaAt) return null;
  const def = fishRig(K.bank);
  const fish = Array.from({ length: SLOTS }, (_, i) => ({
    i, on: false, pose: new PartPose(def), pos: new THREE.Vector3(),
    ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, hgt: 1, t: 0, T: 1, drip: 0, flip: 1, seed: rng.float(0, 30),
  }));
  // the schedule: the next leap's time on the module's clock (a few a minute: 9 to 22 s apart; more when the
  // volcano is awake, the summer mood, and in the fire blizzard the rivers run bright and they leap more)
  let clock = 0;
  let next = rng.float(2.5, 6);
  const queue = []; // { at, spot, k } leaps waiting (a run's second fish, cued leaps)
  const gap = () => {
    const busy = cond.mood === 1 ? 0.7 : cond.mood === 3 ? 1.35 : 1;
    return rng.float(9, 22) * busy * (cond.blizzard > 0.5 ? 0.6 : 1);
  };

  /** the spot to leap from: one in view if any (seeded pick among them), else any */
  function pickSpot() {
    const vis = [];
    for (let j = 0; j < spots.length; j++) if (inView(K.rig, spots[j].x, spots[j].z, -2)) vis.push(j);
    const from = vis.length ? vis : spots.map((_, j) => j);
    return from[Math.floor(rng.next() * from.length)];
  }

  /** start a leap now: o = { x, z, dir, len, h, T } (any missing: from a spot or seeded) */
  function launch(o = {}) {
    const f = fish.find((q) => !q.on);
    if (!f) return null;
    const sp = Number.isFinite(o.x) ? o : spots[o.spot ?? pickSpot()];
    const up = Number.isFinite(o.dir) ? o.dir : sp.dir;
    const len = o.len ?? rng.float(1.8, 3.0);
    // upstream, but bent across the river towards the side the view sees (a leap straight up a river that runs away
    // from the camera shows only the fish's tail): the bend is the one of +-0.55 rad that puts the travel most square
    // to the view, starting on one side of the stream and landing on the other
    let dir = up, ax = sp.x, az = sp.z;
    if (!o.exact) {
      const a = ((rig.azimuth ?? 45) * Math.PI) / 180;
      const fx = -Math.sin(a), fz = -Math.cos(a);
      const along = (h) => Math.abs(Math.sin(h) * fx + Math.cos(h) * fz);
      const bend = (along(up + 0.55) < along(up - 0.55) ? 0.55 : -0.55) * rng.float(0.6, 1);
      dir = up + bend + rng.float(-0.12, 0.12);
      const cross = Math.sin(bend) * len; // metres across the stream
      const nx = Math.cos(up), nz = -Math.sin(up); // the stream's across (to the right of upstream)
      ax = sp.x - nx * cross * 0.5 + rng.float(-0.25, 0.25) * Math.sin(up);
      az = sp.z - nz * cross * 0.5 + rng.float(-0.25, 0.25) * Math.cos(up);
      if (!places.inLava(ax, az, 0.1)) {
        ax = sp.x;
        az = sp.z;
      }
    }
    let bx = ax + Math.sin(dir) * len, bz = az + Math.cos(dir) * len;
    // back into the lava: shorten the leap until it lands in it
    let n = 0;
    while (!places.inLava(bx, bz, 0.15) && n++ < 6) {
      bx = lerp(ax, bx, 0.75);
      bz = lerp(az, bz, 0.75);
    }
    const ay = places.lavaY(ax, az, 0), by = places.lavaY(bx, bz, ay);
    f.on = true;
    f.ax = ax;
    f.az = az;
    f.ay = ay - 0.12;
    f.bx = bx;
    f.bz = bz;
    f.by = by - 0.12;
    f.hgt = o.h ?? rng.float(1.0, 1.6);
    f.T = o.T ?? 0.7 + Math.hypot(bx - ax, bz - az) * 0.11;
    f.t = 0;
    f.drip = 0;
    f.flip = rng.next() < 0.5 ? 1 : -1;
    f.dir = Math.atan2(bx - ax, bz - az);
    f.pos.set(ax, ay, az);
    if (inView(K.rig, ax, az, 4)) {
      sparks.burst(ax, ay, az, 14, 2.6, 0.9, Math.sin(f.dir) * 0.6, Math.cos(f.dir) * 0.6, 0.8);
      sparks.ring(ax, ay + 0.12, az, 12, 1.5, 0.5); // (LI2) the splash ring where it breaks the surface
    }
    K.emit('leaper', f.pos, { what: 'leap' });
    return f;
  }

  const _o = new THREE.Vector3();
  function where(f, u, out) {
    out.x = lerp(f.ax, f.bx, u);
    out.z = lerp(f.az, f.bz, u);
    out.y = lerp(f.ay, f.by, u) + Math.sin(u * Math.PI) * f.hgt;
    return out;
  }

  function update(dt) {
    clock += dt;
    if (cond.jump) {
      for (const f of fish) f.on = false;
      queue.length = 0;
      next = clock + rng.float(1.5, 5);
    }
    if (clock >= next) {
      next = clock + gap();
      const j = pickSpot();
      launch({ spot: j });
      // a run now and then: a second fish from about the same spot a moment later
      if (rng.next() < 0.3) queue.push({ at: clock + rng.float(0.35, 0.8), spot: j });
    }
    for (let k = queue.length - 1; k >= 0; k--) {
      if (clock >= queue[k].at) {
        const q = queue.splice(k, 1)[0];
        launch(q.o || { spot: q.spot });
      }
    }
    for (const f of fish) {
      if (!f.on) continue;
      f.t += dt;
      const u = f.t / f.T;
      if (u >= 1) {
        f.on = false;
        if (inView(K.rig, f.bx, f.bz, 4)) {
          sparks.burst(f.bx, f.by + 0.12, f.bz, 9, 1.6, 0.7, 0, 0, 0.6);
          sparks.ring(f.bx, f.by + 0.12, f.bz, 14, 1.8, 0.55);
        }
        K.emit('leaper', f.pos, { what: 'splash' });
        continue;
      }
      where(f, u, _o);
      f.pos.copy(_o);
      // drips of sparks all the way (more at the start, when it has just come out of the lava)
      // (LI2) a short trail of hanging sparks behind it (3 to 5 dots at play zoom)
      f.trail = (f.trail ?? 0) - dt;
      if (f.trail < 0 && u > 0.04 && u < 0.96 && inView(K.rig, _o.x, _o.z, 4)) {
        f.trail = 0.055;
        sparks.trail(_o.x, _o.y, _o.z);
      }
      f.drip -= dt;
      if (f.drip < 0 && u > 0.08 && inView(K.rig, _o.x, _o.z, 4)) {
        f.drip = lerp(0.03, 0.07, u);
        sparks.drip(_o.x, _o.y - 0.04, _o.z, (f.bx - f.ax) / f.T, (f.bz - f.az) / f.T);
      }
    }
  }

  function draw(time) {
    for (const f of fish) {
      if (!f.on || !inView(K.rig, f.pos.x, f.pos.z, 4)) continue;
      const u = clamp(f.t / f.T);
      const P = f.pose;
      P.reset();
      // along the arc's tangent: nose up as it leaves, level at the top, nose down into the lava
      const dy = Math.cos(u * Math.PI) * Math.PI * f.hgt;
      const dl = Math.hypot(f.bx - f.ax, f.bz - f.az) || 1;
      const pitch = -Math.atan2(dy, dl);
      // the body bends with the arc and the tail flicks
      P.ry[P.b('tail')] = Math.sin(time * 26 + f.seed) * 0.45 * (1 - u * 0.5) * f.flip;
      P.ry[P.b('fin')] = Math.sin(time * 26 + f.seed - 0.9) * 0.4;
      P.rx[P.b('tail')] = (u - 0.5) * 0.4;
      // a little bigger as the zoom drops (true size from ppu 20, 1.35x at play zoom) so the dark leaper reads
      const zk = clamp(22 / Math.max(1, K.rig.ppu), 1, 1.5);
      // a salmon's twist in the air: the body turned a little off its travel, to the side the view sees
      const a = ((rig.azimuth ?? 45) * Math.PI) / 180;
      const fx = -Math.sin(a), fz = -Math.cos(a);
      const al = Math.sin(f.dir) * fx + Math.cos(f.dir) * fz; // + away from the view, - towards it
      const side = Math.sin(f.dir) * Math.cos(a) - Math.cos(f.dir) * Math.sin(a) >= 0 ? 1 : -1;
      const twist = Math.abs(al) * 0.6 * side * Math.sin(u * Math.PI);
      P.setRoot(f.pos.x, f.pos.y, f.pos.z, f.dir + twist, pitch, Math.sin(u * Math.PI) * 0.15 * f.flip, SCALE * zk);
      P.emit(0, 0);
    }
  }

  return {
    update,
    draw,
    list: fish,
    spots,
    /** a leap now (o: { x, z, dir, len, h, T, exact } or { spot }), or after `delay` seconds; returns the slot or null */
    leap(o = {}) {
      if (o.delay > 0) {
        queue.push({ at: clock + o.delay, o: { ...o, delay: 0 } });
        return true;
      }
      return launch(o);
    },
    /** a run: n fish from one spot, `gap` seconds apart */
    run(o = {}) {
      const j = o.spot ?? pickSpot();
      const n = o.n ?? 3;
      for (let k = 0; k < n; k++) queue.push({ at: clock + (o.delay || 0) + k * (o.gap ?? 0.45), spot: j });
      return n;
    },
    /** seconds to the next scheduled leap */
    get next() {
      return next - clock;
    },
    set next(s) {
      next = clock + s;
    },
    get flying() {
      return fish.filter((f) => f.on).length;
    },
    creatures: () => fish.filter((f) => f.on).map((f) => ({ id: `leaper${f.i}`, kind: 'leaper', pos: f.pos, state: 'leap' })),
  };
}
