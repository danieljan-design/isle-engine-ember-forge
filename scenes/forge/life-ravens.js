import * as THREE from 'three';
import { makeMaterial } from '../../engine/material.js';
import { Builder, at, box, cyl } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import { RigDef, PartPose, Dots, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob, lin, RAMP, MAT, glowMaterial, inView, glyph, viewAxes, makeView } from './life-kit.js';

// The cinder ravens (DESIGN.md section 4): a flock of nine, black with an ember-red eye and a sooty violet shine. Eight
// wheel over the Summit Vent's plume and the town's chimneys (they switch now and then), and every so often come down
// together onto roofs, rails, chimney pots and the Great Forge's chains, where they hop, peck, look about, stretch a
// wing and caw; now and then one picks up something shiny and flies it to the nest. The ninth sits on the nest at the
// Summit Vent (where the hammer's grip is): she shifts, turns round, watches the smith come up and squawks at him.
// At night they roost on warm spots (chimney pots, the chains), eyes glowing; in the fire blizzard they all go up and
// ride its wind over the vent, wide and fast. A slam flushes every bird near it (up, cawing, round a while); a breath
// on the ember pot makes the near ones look.
//
// In the air a raven is a pixel glyph (broad fingered wings, a wedge tail, the red eye), three sizes by zoom, so it
// reads at any heading. Perched it is a small 3D bird (instanced parts) with glowing eyes.

const RS = 1.3; // perched size (about 0.7 m beak to tail: a big raven, toy scale)
const N = 9; // eight in the flock and the nest's
const COLS = ['#1b1921', '#3d3850', '#ff4a1c', '#ffe08a'].map((c) => lin(c));
// in the fire blizzard: the edge of the wings lit from below by the burning wind, so black birds read on the red-black
const STORM_EDGE = lin('#d2602c'), STORM_BODY = lin('#1c1416');
const KEYS = ['k', 'g', 'r', 'y'];
const G = (rows) => glyph(rows, KEYS, 'b');
const GLYPH = {
  tiny: { glide: G(['kbk']), up: G(['k.k', '.b.']), down: G(['.b.', 'k.k']) },
  small: {
    glide: G(['kk.........kk', '.kkk.....kkk.', '..kkkkrkkkk..', '....gkbkg....', '.....kkk.....', '......k......']),
    up: G(['k...........k', 'kk.........kk', '.kk.......kk.', '..kkk.r.kkk..', '....kkbkk....', '.....kkk.....', '......k......']),
    down: G(['......r......', '...gkkbkkg...', '..kkkkkkkkk..', '.kk..kkk..kk.', 'kk....k....kk']),
  },
  large: {
    glide: G(['k.k.k...........k.k.k', '.kkkkk.........kkkkk.', '..kkkkkk.....kkkkkk..', '...ggkkkkkrkkkkkgg...', '.....gggkkbkkggg.....', '........kkkkk........', '.........kkk.........', '........kk.kk........']),
    up: G(['kk.................kk', '.kkk.............kkk.', '..kkkk.........kkkk..', '...gkkkk..r..kkkkg...', '.....ggkkkbkkkgg.....', '........kkkkk........', '.........kkk.........', '........kk.kk........']),
    down: G(['..........r..........', '......gkkkbkkkg......', '....kkkkkkkkkkkkk....', '..kkkk...kkk...kkkk..', '.kkk......k......kkk.', 'kk.................kk']),
  },
};
// each glyph's underside: the pixels with nothing under them (lit from below by the fire blizzard)
const BELOW = new Map();
for (const set of Object.values(GLYPH)) for (const pts of Object.values(set)) {
  const has = new Set();
  for (let i = 0; i < pts.length; i += 3) has.add(`${pts[i]},${pts[i + 1]}`);
  const m = new Uint8Array(pts.length / 3);
  for (let i = 0; i < pts.length; i += 3) m[i / 3] = has.has(`${pts[i]},${pts[i + 1] - 1}`) ? 0 : 1;
  BELOW.set(pts, m);
}
// the carried shiny bit: a pixel under the head in each glyph
const GLINT = { tiny: [0, -1], small: [0, 2], large: [0, 3] };

function ravenRig(bank) {
  const def = new RigDef();
  const black = bank.ref('birds', RAMP('raven'), 'ell');
  const tail = bank.ref('birds', RAMP('raven'), 'box');
  const beak = bank.ref('birds', RAMP('beak'), 'ell');
  const legs = bank.ref('birds', RAMP('beak'), 'box');
  const eye = bank.own('birds', 'eye', glowMaterial(RAMP('redEye'), [1.3, 0.12, 0.04], { day: 0.7, night: 0.15, glow: 0.35, lift: 0.3, outline: 0 }), 'ell');
  def.bone('body', null, [0, 0.16, 0]);
  def.bone('head', 'body', [0, 0.27, 0.1]);
  def.bone('jaw', 'head', [0, 0.29, 0.2]);
  def.bone('eyeL', 'head', [0.052, 0.322, 0.18]);
  def.bone('eyeR', 'head', [-0.052, 0.322, 0.18]);
  def.bone('wingL', 'body', [0.08, 0.25, 0.06]);
  def.bone('wingR', 'body', [-0.08, 0.25, 0.06]);
  def.bone('tail', 'body', [0, 0.2, -0.14]);
  def.bone('legL', null, [0.035, 0.1, 0]);
  def.bone('legR', null, [-0.035, 0.1, 0]);
  def.part('legL', legs, [0.035, 0.055, 0.01], [0.024, 0.11, 0.024], [0, 0, 0], 'legs');
  def.part('legR', legs, [-0.035, 0.055, 0.01], [0.024, 0.11, 0.024], [0, 0, 0], 'legs');
  def.part('legL', legs, [0.035, 0.006, 0.045], [0.034, 0.014, 0.08], [0, 0, 0], 'legs');
  def.part('legR', legs, [-0.035, 0.006, 0.045], [0.034, 0.014, 0.08], [0, 0, 0], 'legs');
  def.part('body', black, [0, 0.19, -0.01], [0.095, 0.09, 0.165]);
  def.part('body', black, [0, 0.205, 0.085], [0.085, 0.088, 0.09], [0, 0, 0], null, 0.03); // chest
  def.part('head', black, [0, 0.312, 0.15], [0.068, 0.066, 0.076], [0, 0, 0], null, 0.04);
  def.part('head', black, [0, 0.272, 0.15], [0.052, 0.048, 0.054], [0.3, 0, 0], null, -0.04); // shaggy throat
  def.part('head', beak, [0, 0.305, 0.25], [0.027, 0.027, 0.068], [0.12, 0, 0]);
  def.part('jaw', beak, [0, 0.287, 0.235], [0.02, 0.014, 0.05], [0.05, 0, 0], null, -0.05);
  def.part('eyeL', eye, [0.052, 0.322, 0.18], [0.019, 0.019, 0.017]);
  def.part('eyeR', eye, [-0.052, 0.322, 0.18], [0.019, 0.019, 0.017]);
  def.part('wingL', black, [0.088, 0.222, -0.05], [0.032, 0.075, 0.16], [0.12, 0, 0], null, 0.08); // folded wings (a sheen)
  def.part('wingR', black, [-0.088, 0.222, -0.05], [0.032, 0.075, 0.16], [0.12, 0, 0], null, 0.08);
  def.part('tail', tail, [0, 0.2, -0.27], [0.12, 0.022, 0.2], [-0.18, 0, 0], null, -0.04);
  return def;
}

export function buildRavens(K, places) {
  const { world, rng, cond, bank, rig, smith, sparks } = K;
  const def = ravenRig(bank);
  const dots = new Dots(K.scene, 900, { lit: 1, name: 'life:ravens' });
  const eyes = new Dots(K.scene, 900, { lit: 0, name: 'life:ravenEyes' }); // (in the fire blizzard every pixel of every bird is drawn here)
  const wheels = places.wheels.length ? places.wheels : [{ x: 0, y: 30, z: -30, r: 9, kind: 'vent' }];
  const perches = places.perches;
  const roosts = places.roost.length ? places.roost : perches;
  const nestP = places.nest || { x: wheels[0].x + 3, y: wheels[0].y - 10, z: wheels[0].z + 3, ry: 0.8, own: true };
  const view = makeView();

  // ---- the nest (life's own when no module gives one): a ring of charred twigs and iron bits on the rim
  let nestMesh = null;
  if (nestP.own) {
    const b = new Builder();
    const twig = makeMaterial({ ramp: RAMP('twig'), ...MAT.base, ...MAT[RAMP('twig')] });
    const iron = makeMaterial({ ramp: RAMP('hide'), ...MAT.base, ...MAT[RAMP('hide')] });
    const nr = new Rng(77);
    // a deep bowl of charred twigs: three courses laid round the rim (each twig along the ring, crossing a little),
    // a few sticking out, wire and iron scraps woven in
    b.add(cyl(0.44, 0.3, 0.2, 10), twig, at(nestP.x, nestP.y - 0.02, nestP.z));
    for (let c = 0; c < 3; c++) {
      const n = 14 + c * 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU + c * 0.21 + nr.float(-0.08, 0.08);
        const r = 0.34 + c * 0.05 + nr.float(-0.02, 0.02);
        const len = nr.float(0.2, 0.3);
        b.add(box(0.05, 0.045, len), twig, at(nestP.x + Math.cos(a) * r, nestP.y + 0.05 + c * 0.055, nestP.z + Math.sin(a) * r, -a + nr.float(-0.3, 0.3), 1, nr.float(-0.25, 0.25), nr.float(-0.2, 0.2)));
      }
    }
    for (let k = 0; k < 5; k++) {
      const a = nr.float(0, TAU);
      b.add(box(0.035, 0.035, nr.float(0.3, 0.42)), twig, at(nestP.x + Math.cos(a) * 0.4, nestP.y + 0.1, nestP.z + Math.sin(a) * 0.4, -a + Math.PI / 2 + nr.float(-0.4, 0.4), 1, nr.float(-0.3, 0.1), 0));
    }
    for (let k = 0; k < 4; k++) {
      const a = nr.float(0, TAU), r = nr.float(0.36, 0.44);
      b.add(box(0.12, 0.03, 0.05), iron, at(nestP.x + Math.cos(a) * r, nestP.y + 0.16, nestP.z + Math.sin(a) * r, nr.float(0, TAU), 1, 0.2, 0.3));
    }
    nestMesh = b.build({ name: 'life:nest' });
    K.scene.add(nestMesh);
  }
  // the seat: the bird sits in the bowl; the shiny bits she keeps round its rim (glints, a few to start)
  const seat = { x: nestP.x, y: nestP.y + 0.14, z: nestP.z };
  const glints = [];
  const addGlint = () => {
    if (glints.length >= 7) return;
    const a = rng.float(0, TAU), r = rng.float(0.18, 0.34);
    glints.push({ x: seat.x + Math.cos(a) * r, y: seat.y + rng.float(0.06, 0.12), z: seat.z + Math.sin(a) * r, ph: rng.float(0, TAU) });
  };
  for (let k = 0; k < 3; k++) addGlint();
  // the spot beside the nest she hops to when the smith takes the grip (nest.away)
  // (the most level walkable spot 0.9 m round it, the side the default view sees first)
  // (chosen when she hops: the most level walkable spot 0.9 m round the nest on the side away from the smith, so
  // she stays in sight beside him)
  const beside = { x: nestP.x + 0.9, y: nestP.y, z: nestP.z };
  const chooseBeside = (fx, fz) => {
    let best = null;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const x = nestP.x + Math.sin(a) * 0.95, z = nestP.z + Math.cos(a) * 0.95;
      const y = world.standHeight(x, z);
      const away = Number.isFinite(fx) ? Math.hypot(x - fx, z - fz) : 0;
      const sc = -Math.abs(y - nestP.y) * 3 + (world.walkable && world.walkable(x, z) ? 0 : -5) + away * 0.8 + Math.cos(a - Math.PI / 4) * 0.2;
      if (!best || sc > best.sc) best = { x, y, z, sc };
    }
    beside.x = best.x;
    beside.y = best.y;
    beside.z = best.z;
  };
  chooseBeside();

  const birds = Array.from({ length: N }, (_, i) => ({
    i, x: wheels[0].x, y: wheels[0].y, z: wheels[0].z, h: 0,
    pos: new THREE.Vector3(), pose: new PartPose(def),
    mode: i === 0 ? 'nest' : 'fly', // fly | land | perch | up | toRoost | roost | fetch | nest
    a0: (i / N) * TAU, dr: rng.float(-2.5, 3), dy: rng.float(-1.8, 1.8), seed: rng.float(0, 60), spd: rng.float(0.26, 0.36),
    perch: null, from: null, t: 0, T: 1, hop: 0, hopFrom: null, hopTo: null, peck: 0, look: 0, lookGoal: 0, lookT: 0, caw: 0, stretch: 0, tuck: 0, glint: false,
    stand: 0, // the nest bird: 0 sitting low .. 1 standing
  }));
  const flock = birds.slice(1);
  const nb = birds[0];
  const F = { startle: 0, wheel: 0, t: rng.float(20, 40), phase: 'air', calm: 0, custom: null, fetchT: rng.float(50, 90), away: false, awayAuto: false, farT: 0, hopU: 1, hopFrom: null, wasAway: false, squawkT: 0, settleT: rng.float(20, 40), danceCaw: 0 };
  const roosting = () => cond.night && cond.blizzard < 0.5;
  const riding = () => cond.blizzard > 0.5;

  // ---- the wheel: a slow circle with a wobble; over the vent the thermal lifts them higher. In the fire blizzard they
  // ride its wind: a wider, faster circle drifting downwind and back, and more tumbling
  function wheelPos(b, time, out) {
    const ride = riding();
    let w = wheels[F.wheel % wheels.length];
    if (ride) w = wheels[0];
    if (F.custom && b.mode !== 'nest') w = F.custom;
    const dance = !!(F.custom && F.custom.dance && b.mode !== 'nest');
    const sp = b.spd * (ride ? 1.7 : 1) * (w.r < 6 ? 1.2 : 1) * (dance ? 2.4 : 1);
    const a = time * sp + b.a0 + wob(time * 0.07, b.seed) * (dance ? 0.1 : 0.5);
    const r = dance ? w.r + Math.sin(time * 2.2 + b.a0 * 2) * 1.2 : (w.r + b.dr + wob(time * 0.09, b.seed + 3) * 2) * (ride ? 1.2 : 1) + F.startle * 7;
    let cx = w.x, cz = w.z;
    if (ride) {
      const d = 4 + Math.sin(time * 0.13) * 3;
      cx += cond.windX * d;
      cz += cond.windZ * d;
    }
    out.x = cx + Math.cos(a) * r;
    out.z = cz + Math.sin(a) * r;
    out.y = dance ? w.y + Math.sin(time * 3.1 + b.a0 * 3) * 1.3 : w.y + b.dy + wob(time * 0.13, b.seed + 7) * (ride ? 3.2 : 1.6) + (ride ? Math.sin(time * 1.3 + b.seed) * 1.1 - 3 : 0);
    out.h = a + Math.PI / 2;
    return out;
  }
  const _w = {};
  let time = 0;

  // ---- landings: a group onto a cluster of perches (all one kind), in view when there are any
  const busy = new Set();
  function goLand() {
    if (!perches.length) return;
    const vis = perches.filter((p) => inView(rig, p.x, p.z, -3));
    const pool = vis.length >= 3 && rng.next() < 0.7 ? vis : perches;
    const c = pool[Math.floor(rng.next() * pool.length)];
    const near = perches.filter((p) => p.kind === c.kind && Math.hypot(p.x - c.x, p.z - c.z) < 7 && Math.abs(p.y - c.y) < 4).sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z));
    busy.clear();
    flock.forEach((b, k) => {
      if (b.mode === 'fetch') return;
      const p = near[k % near.length];
      busy.add(p);
      const jit = k >= near.length && p.kind !== 'rail' && p.kind !== 'chain' ? 0.25 : 0;
      b.perch = { ...p, x: p.x + rng.float(-jit, jit), z: p.z + rng.float(-jit, jit), idx: perches.indexOf(p) };
      b.from = { x: b.x, y: b.y, z: b.z };
      b.mode = 'land';
      b.t = -k * 0.3;
      b.T = 1.7 + Math.hypot(p.x - b.x, p.z - b.z) / 8;
    });
    F.phase = 'down';
    F.t = rng.float(18, 36);
  }
  function takeOff(calls = true, only = null) {
    flock.forEach((b, k) => {
      if (only && !only.includes(b)) return;
      if (b.mode === 'fly' || b.mode === 'fetch' || b.mode === 'up') return;
      b.mode = 'up';
      b.from = { x: b.x, y: b.y, z: b.z };
      b.t = -k * 0.1 * rng.next();
      b.T = 1.5;
      b.perch = null;
    });
    if (!only) {
      F.phase = 'air';
      F.t = rng.float(25, 50);
    }
    if (calls) K.emit('raven', (only?.[0] || flock[0]).pos, { what: 'caw' });
  }
  function goRoost() {
    F.phase = 'roost';
    const spots = roosts.slice().sort((a, b) => Math.hypot(a.x - flock[0].x, a.z - flock[0].z) - Math.hypot(b.x - flock[0].x, b.z - flock[0].z));
    flock.forEach((b, k) => {
      const p = spots[k % Math.max(1, spots.length)] || { x: wheels[0].x, y: wheels[0].y - 10, z: wheels[0].z };
      const jit = k >= spots.length ? 0.3 : 0;
      b.perch = { ...p, x: p.x + rng.float(-jit, jit), z: p.z + rng.float(-jit, jit), roost: true };
      b.from = { x: b.x, y: b.y, z: b.z };
      b.mode = 'land';
      b.t = -k * 0.35;
      b.T = 2.2 + Math.hypot(p.x - b.x, p.z - b.z) / 9;
    });
  }

  function placeNest() {
    nb.mode = 'nest';
    nb.x = F.away ? beside.x : seat.x;
    nb.y = F.away ? beside.y : seat.y;
    nb.z = F.away ? beside.z : seat.z;
    nb.h = nestP.ry ?? Math.PI / 4;
  }

  function snap() {
    F.custom = F.custom && F.custom.until > time ? F.custom : null;
    placeNest();
    if (roosting()) {
      F.phase = 'roost';
      const spots = roosts.length ? roosts : [{ x: wheels[0].x, y: wheels[0].y - 10, z: wheels[0].z }];
      flock.forEach((b, k) => {
        const p = spots[k % spots.length];
        const jit = k >= spots.length ? 0.3 : 0;
        b.perch = { ...p, x: p.x + rng.float(-jit, jit), z: p.z + rng.float(-jit, jit), roost: true };
        b.mode = 'roost';
        b.x = b.perch.x;
        b.y = b.perch.y;
        b.z = b.perch.z;
        b.h = rng.float(0, TAU);
        b.tuck = 1;
      });
    } else {
      F.phase = 'air';
      for (const b of flock) {
        b.mode = 'fly';
        b.perch = null;
        b.tuck = 0;
        wheelPos(b, time, _w);
        b.x = _w.x;
        b.y = _w.y;
        b.z = _w.z;
        b.h = _w.h;
      }
      F.t = rng.float(6, 14);
    }
  }
  snap();

  // ---- the vent's cough (the sky's 'erupt' world event): the birds near it scatter wider a few seconds, cawing; the
  // ones perched by it go up
  const vent = places.vent || wheels[0];
  world.on?.((type, e) => {
    if (type !== 'erupt') return;
    const k = Number.isFinite(e?.size) ? e.size : 0.5;
    F.startle = Math.max(F.startle, 0.5 + k * 0.5);
    const near = flock.filter((b) => (b.mode === 'perch' || b.mode === 'roost') && Math.hypot(b.x - vent.x, b.z - vent.z) < 22);
    if (near.length) {
      takeOff(false, near);
      F.calm = Math.max(F.calm, roosting() ? 16 : 0);
    }
    K.emit('raven', flock[0].pos, { what: 'caw' });
    nb.stand = 1;
    nb.lookT = 3;
  });

  // ---- the smith: a slam flushes the near birds; a breath on the pot makes them look
  smith.on((ev) => {
    if (ev.type === 'slam') {
      const near = flock.filter((b) => (b.mode === 'perch' || b.mode === 'roost' || b.mode === 'land') && Math.hypot(b.x - ev.x, b.z - ev.z) < 15 * ev.k);
      if (near.length) {
        if (near.length >= flock.filter((b) => b.mode === 'perch' || b.mode === 'roost' || b.mode === 'land').length) takeOff(true);
        else takeOff(true, near);
        F.calm = roosting() ? 22 : 0; // at night they go round a while, then back to the roost
        F.phase = 'air';
        F.t = rng.float(20, 35);
      }
      if (Math.hypot(nb.x - ev.x, nb.z - ev.z) < 12) {
        nb.caw = 0.5;
        nb.stand = 1;
        K.emit('raven', nb.pos, { what: 'squawk' });
      }
    } else if (ev.type === 'blow') {
      for (const b of birds) if ((b.mode === 'perch' || b.mode === 'roost' || b.mode === 'nest') && Math.hypot(b.x - ev.x, b.z - ev.z) < 9) b.lookT = 3;
    }
  });

  function perchUpdate(b, dt) {
    // on a perch: look about, peck, hop along a ridge or a rail, stretch a wing, caw now and then
    b.peck = Math.max(0, b.peck - dt);
    b.caw = Math.max(0, b.caw - dt);
    b.stretch = Math.max(0, b.stretch - dt);
    const line = b.perch && (b.perch.kind === 'roof' || b.perch.kind === 'rail');
    if (b.hop > 0) {
      b.hop -= dt;
      const u = clamp(1 - b.hop / 0.32);
      b.x = lerp(b.hopFrom.x, b.hopTo.x, u);
      b.z = lerp(b.hopFrom.z, b.hopTo.z, u);
      b.y = lerp(b.hopFrom.y, b.hopTo.y, u) + Math.sin(u * Math.PI) * 0.16;
      if (b.hop <= 0) {
        b.perch = { ...b.perch, x: b.hopTo.x, y: b.hopTo.y, z: b.hopTo.z };
      }
      return;
    }
    b.x = b.perch.x;
    b.y = b.perch.y;
    b.z = b.perch.z;
    if (b.mode === 'roost') {
      b.tuck += (1 - b.tuck) * Math.min(1, dt * 0.5);
      return;
    }
    b.tuck += (0 - b.tuck) * Math.min(1, dt * 2);
    if (rng.next() < dt / 2.4) {
      const r = rng.next();
      if (r < 0.3 && line) {
        // a hop along the line (the next spot on its ridge or rail, either way), else a little hop round
        const idx = b.perch.idx ?? -1;
        const opts = [idx - 1, idx + 1].filter((j) => j >= 0 && j < perches.length && perches[j].line === b.perch.line && perches[j].line !== undefined);
        const p = opts.length ? perches[opts[(rng.next() * opts.length) | 0]] : null;
        const to = p && Math.hypot(p.x - b.x, p.z - b.z) < 1.4 ? p : { x: b.x + rng.float(-0.25, 0.25), y: b.y, z: b.z + rng.float(-0.25, 0.25) };
        b.hopFrom = { x: b.x, y: b.y, z: b.z };
        b.hopTo = { x: to.x, y: to.y, z: to.z };
        b.hop = 0.32;
        b.h = turnTo(b.h, headingTo(to.x - b.x, to.z - b.z), 3);
        if (p) b.perch.idx = perches.indexOf(p);
      } else if (r < 0.55) b.peck = 0.45;
      else if (r < 0.62) b.stretch = 1.4;
      else if (r < 0.85) b.lookGoal = rng.float(-1.1, 1.1);
      else b.h += rng.float(-1.4, 1.4);
      if (rng.next() < 0.12) {
        b.caw = 0.4;
        K.emit('raven', b.pos, { what: 'caw' });
      }
    }
  }

  function update(dt) {
    time += dt;
    if (cond.jump) snap();
    F.t -= dt;
    if (F.calm > 0) F.calm -= dt;
    if (F.startle > 0) F.startle = Math.max(0, F.startle - dt * 0.25);
    if (F.custom && F.custom.until <= time) F.custom = null;
    if (F.custom?.dance) {
      F.danceCaw -= dt;
      if (F.danceCaw < 0) {
        F.danceCaw = rng.float(0.5, 1.3);
        K.emit('raven', flock[(rng.next() * flock.length) | 0].pos, { what: 'caw', dance: true });
      }
    }
    // the phases: the roost at night (after a slam they go round a while first), the wind in the fire blizzard
    if (riding()) {
      if (F.phase !== 'air') takeOff(false);
      F.phase = 'air';
      F.t = 5;
    } else if (roosting() && F.phase !== 'roost' && F.calm <= 0 && !F.custom) {
      goRoost();
    } else if (!roosting() && F.phase === 'roost') {
      takeOff(true);
    } else if (F.t < 0 && F.phase === 'air' && !F.custom) {
      if (rng.next() < 0.65) goLand();
      else {
        F.wheel++;
        F.t = rng.float(25, 45);
      }
    } else if (F.t < 0 && F.phase === 'down') takeOff();
    // the shiny bit: once in a while a bird on a perch takes one up to the nest
    F.fetchT -= dt;
    if (F.fetchT < 0 && F.phase === 'down') {
      F.fetchT = rng.float(70, 130);
      const b = flock.find((q) => q.mode === 'perch');
      if (b) {
        b.peck = 0.45;
        b.mode = 'fetch';
        b.glint = true;
        b.from = { x: b.x, y: b.y, z: b.z };
        b.t = -0.5;
        b.T = 3 + Math.hypot(seat.x - b.x, seat.z - b.z) / 7;
        b.perch = null;
      }
    }
    for (const b of flock) {
      b.t += dt;
      if (b.lookT > 0) {
        b.lookT -= dt;
        if (smith.has) b.lookGoal = clamp(angDiff(b.h, headingTo(smith.pos.x - b.x, smith.pos.z - b.z)), -1.3, 1.3);
      }
      if (b.mode === 'fly') {
        wheelPos(b, time, _w);
        const k = Math.min(1, dt * (riding() ? 2.2 : 1.5));
        b.x += (_w.x - b.x) * k;
        b.y += (_w.y - b.y) * k;
        b.z += (_w.z - b.z) * k;
        b.h = _w.h;
      } else if (b.mode === 'land') {
        const tgt = b.perch;
        const u = clamp(b.t / b.T);
        if (b.t < 0) {
          wheelPos(b, time, _w);
          b.x = _w.x;
          b.y = _w.y;
          b.z = _w.z;
          b.from.x = b.x;
          b.from.y = b.y;
          b.from.z = b.z;
        } else {
          b.x = lerp(b.from.x, tgt.x, smooth(u));
          b.z = lerp(b.from.z, tgt.z, smooth(u));
          b.y = lerp(b.from.y, tgt.y, u * u) + Math.sin(u * Math.PI) * 1.2;
          b.h = headingTo(tgt.x - b.from.x, tgt.z - b.from.z);
          if (u >= 1) {
            b.mode = tgt.roost ? 'roost' : 'perch';
            b.t = 0;
            b.h += rng.float(-1.2, 1.2);
            b.hop = 0;
          }
        }
      } else if (b.mode === 'up') {
        const u = clamp(b.t / b.T);
        wheelPos(b, time, _w);
        if (b.t > 0) {
          b.x = lerp(b.from.x, _w.x, smooth(u));
          b.z = lerp(b.from.z, _w.z, smooth(u));
          b.y = lerp(b.from.y, _w.y, Math.sqrt(u));
          b.h = headingTo(_w.x - b.from.x, _w.z - b.from.z);
          if (u >= 1) b.mode = 'fly';
        }
      } else if (b.mode === 'fetch') {
        // up off its perch with the shiny bit, over to the nest, onto its rim a moment, then back to the others
        const u = clamp(b.t / b.T);
        const tx = seat.x + 0.5, tz = seat.z - 0.35, ty = seat.y + 0.12;
        if (b.t > 0 && !b.atNest) {
          b.x = lerp(b.from.x, tx, smooth(u));
          b.z = lerp(b.from.z, tz, smooth(u));
          b.y = lerp(b.from.y, ty, u) + Math.sin(u * Math.PI) * 4;
          b.h = headingTo(tx - b.from.x, tz - b.from.z);
          if (u >= 1) {
            b.atNest = true;
            b.t = 0;
            b.glint = false;
            addGlint();
            nb.caw = 0.4;
            K.emit('raven', nb.pos, { what: 'caw' });
          }
        } else if (b.atNest) {
          b.x = tx;
          b.y = ty;
          b.z = tz;
          b.h = turnTo(b.h, headingTo(seat.x - tx, seat.z - tz), dt * 3);
          b.peck = b.t < 1 ? 0.3 : 0;
          if (b.t > 5) {
            b.atNest = false;
            b.mode = 'up';
            b.from = { x: b.x, y: b.y, z: b.z };
            b.t = 0;
            b.T = 2.2;
          }
        }
      } else if (b.mode === 'perch' || b.mode === 'roost') {
        perchUpdate(b, dt);
        // the smith right by it: it hops up and away (and comes down with the others later)
        if (smith.has && smith.dist(b.x, b.z) < 2.2 && Math.abs(smith.pos.y - b.y) < 2.5) takeOff(true, [b]);
      }
      if (!(b.lookT > 0) && b.mode !== 'perch') b.lookGoal = 0;
      b.look += (b.lookGoal - b.look) * Math.min(1, dt * 3);
      b.pos.set(b.x, b.y, b.z);
    }
    // ---- the nest bird: sits low, turns her head; now and then stands, turns round and settles; watches the smith
    // come up and squawks when he is close
    {
      const b = nb;
      b.caw = Math.max(0, b.caw - dt);
      b.stretch = Math.max(0, b.stretch - dt);
      b.peck = Math.max(0, b.peck - dt);
      const d = smith.dist(seat.x, seat.z);
      const close = smith.has && Math.abs(smith.pos.y - b.y) < 4 && d < 5.5;
      // reach for the nest (inside 1.8 m) and she hops off it onto the rim beside it, squawking, and lets you; she
      // hops back once you are 4.5 m off for 3 s
      if (smith.has && d < 1.8 && Math.abs(smith.pos.y - b.y) < 2) {
        if (!F.awayAuto) {
          b.caw = 0.55;
          b.stretch = 1.0;
          K.emit('raven', b.pos, { what: 'squawk' });
        }
        F.awayAuto = true;
        F.farT = 0;
      } else if (F.awayAuto) {
        F.farT = d > 4.5 ? F.farT + dt : 0;
        if (F.farT > 3) F.awayAuto = false;
      }
      const away = F.away || F.awayAuto;
      if (away !== F.wasAway) {
        if (away) chooseBeside(smith.has ? smith.pos.x : NaN, smith.has ? smith.pos.z : NaN);
        F.wasAway = away;
        F.hopU = 0;
        F.hopFrom = { x: b.x, y: b.y, z: b.z };
      }
      F.settleT -= dt;
      let standGoal = 0;
      if (away) standGoal = 1;
      if (close) {
        standGoal = 1;
        b.lookGoal = clamp(angDiff(b.h, headingTo(smith.pos.x - b.x, smith.pos.z - b.z)), -1.4, 1.4);
        F.squawkT -= dt;
        if (d < 3 && F.squawkT < 0) {
          F.squawkT = rng.float(4.5, 7);
          b.caw = 0.55;
          b.stretch = 1.0;
          K.emit('raven', b.pos, { what: 'squawk' });
        }
      } else {
        F.squawkT = 0.6;
        if (b.lookT > 0) {
          b.lookT -= dt;
          if (smith.has) b.lookGoal = clamp(angDiff(b.h, headingTo(smith.pos.x - b.x, smith.pos.z - b.z)), -1.4, 1.4);
        } else b.lookGoal = Math.sin(time * 0.17 + b.seed) * 0.9 * smooth(Math.abs(Math.sin(time * 0.05 + b.seed)) * 1.4);
        if (F.settleT < 0) {
          F.settleT = rng.float(22, 45);
          b.settle = 2.6; // stand, turn round, sit again
        }
        if (rng.next() < dt / 9) b.peck = 0.4; // tidying the nest
      }
      if (b.settle > 0) {
        b.settle -= dt;
        standGoal = Math.max(standGoal, b.settle > 0.7 ? 1 : 0);
        if (b.settle < 1.9 && b.settle > 0.9) b.h += dt * 2.2;
      }
      b.stand += (standGoal - b.stand) * Math.min(1, dt * 3);
      const tx = away ? beside.x : seat.x, ty = away ? beside.y : seat.y, tz = away ? beside.z : seat.z;
      if (F.hopU < 1 && F.hopFrom) {
        // a hop with a flap: up off the rim and down
        F.hopU = Math.min(1, F.hopU + dt / 0.45);
        const u = smooth(F.hopU);
        b.x = lerp(F.hopFrom.x, tx, u);
        b.z = lerp(F.hopFrom.z, tz, u);
        b.y = lerp(F.hopFrom.y, ty, u) + Math.sin(F.hopU * Math.PI) * 0.35;
        b.stretch = Math.max(b.stretch, 0.6);
      } else {
        b.x = tx;
        b.y = ty;
        b.z = tz;
      }
      b.look += (b.lookGoal - b.look) * Math.min(1, dt * 3);
      b.pos.set(b.x, b.y, b.z);
    }
  }

  function poseBird(b, time, eyeK) {
    const P = b.pose;
    P.reset();
    const B = (n) => P.b(n);
    const tuck = smooth(b.tuck);
    P.rx[B('head')] = (b.peck > 0 ? Math.sin((b.peck / 0.45) * Math.PI) * 0.9 : 0) + tuck * 0.5;
    P.oz[B('head')] = -tuck * 0.06;
    P.oy[B('head')] = -tuck * 0.05;
    P.ry[B('head')] = b.look * (1 - tuck * 0.6) + Math.sin(time * 0.9 + b.seed) * 0.05;
    P.rz[B('head')] = Math.sin(time * 0.37 + b.seed) * 0.12 * (1 - tuck); // a tilt of the head (ravens look sideways)
    // perched upright: the body tipped up at the chest (tail down), the head level again on top; a peck tips it
    // forward, a caw throws the head up
    P.rx[B('body')] = -0.55 + (b.peck > 0 ? 0.55 : b.caw > 0 ? -0.1 : 0) + tuck * 0.15;
    P.rx[B('head')] += 0.45;
    P.rx[B('tail')] += 0.25;
    if (b.caw > 0) {
      const c = Math.sin((b.caw / 0.4) * Math.PI);
      P.rx[B('jaw')] = 0.55 * c;
      P.rx[B('head')] -= 0.25 * c;
    }
    if (b.stretch > 0) {
      // a wing out and back (or both up, half raised, at a squawk)
      const s = Math.sin(clamp(b.stretch / 1.4) * Math.PI);
      if (b.i === 0) {
        P.rz[B('wingL')] = -0.8 * s;
        P.rz[B('wingR')] = 0.8 * s;
      } else {
        P.rz[B('wingL')] = -1.1 * s;
        P.rx[B('wingL')] = -0.3 * s;
      }
    }
    // the eyes: bigger as the zoom drops (they keep a pixel at play zoom); roosting, half shut, but still two red
    // sparks in the dark, with a slow blink now and then
    const blink = (time * 0.23 + b.seed) % 1 < 0.025 ? 0.15 : 1;
    for (const n of ['eyeL', 'eyeR']) {
      P.sx[B(n)] = P.sz[B(n)] = eyeK * (1 - tuck * 0.2);
      P.sy[B(n)] = eyeK * (1 - tuck * 0.45) * blink;
    }
    P.rx[B('tail')] += Math.sin(time * 1.7 + b.seed) * 0.05;
    return P;
  }

  function drawGlyph(b, set, glint) {
    let pts = set.glide;
    const ride = riding();
    const flap = b.mode === 'up' || b.mode === 'land' || b.mode === 'fetch' || !!F.custom?.dance || (!ride && (time * 0.15 + b.seed) % 1 < 0.22) || (ride && (time * 0.4 + b.seed) % 1 < 0.08);
    if (flap) {
      const beat = Math.sin(time * 9 + b.seed);
      pts = beat > 0.4 ? set.up : beat < -0.4 ? set.down : set.glide;
    }
    const k = 1 / Math.max(1, view.ppu);
    const r = view.right, u = view.up;
    const storm = cond.blizzard > 0.4;
    const below = BELOW.get(pts);
    for (let i = 0; i < pts.length; i += 3) {
      const dx = pts[i] * k, dy = pts[i + 1] * k, c = pts[i + 2];
      const x = b.x + r.x * dx + u.x * dy, y = b.y + r.y * dx + u.y * dy, z = b.z + r.z * dx + u.z * dy;
      if (c >= 2) eyes.add(x, y, z, 1, 0, COLS[c], 1.2);
      else if (storm && (c === 1 || below[i / 3])) eyes.add(x, y, z, 1, 0, STORM_EDGE, 0.3);
      else if (storm) eyes.add(x, y, z, 1, 0, STORM_BODY, 0);
      else dots.add(x, y, z, 1, 0, COLS[c], 0);
    }
    if (b.glint) {
      const dx = glint[0] * k, dy = glint[1] * k;
      eyes.add(b.x + r.x * dx + u.x * dy, b.y + r.y * dx + u.y * dy, b.z + r.z * dx + u.z * dy, 1, 0, COLS[3], 1.3);
    }
  }

  function draw(t) {
    dots.begin();
    eyes.begin();
    viewAxes(rig, view);
    const size = rig.ppu < 8 ? 'tiny' : rig.ppu < 18 ? 'small' : 'large';
    const set = GLYPH[size];
    const eyeK = clamp(20 / Math.max(1, rig.ppu), 1, 1.9);
    for (const b of birds) {
      if (!inView(rig, b.x, b.z, 10)) continue;
      if (b.mode === 'perch' || b.mode === 'roost' || b.mode === 'nest' || (b.mode === 'fetch' && b.atNest)) {
        const P = poseBird(b, t, eyeK);
        const B = (n) => P.b(n);
        let hy = 0;
        if (b.hop > 0) hy = 0;
        if (b.mode === 'nest') {
          // sitting low in the bowl (legs hidden), standing up to turn round or to see the smith off
          const st = smooth(b.stand);
          P.show('legs', st > 0.5);
          P.oy[B('body')] = -0.085 * (1 - st);
          P.oy[B('head')] += -0.04 * (1 - st);
          P.rx[B('body')] += 0.4 * (1 - st); // brooding: low and level
          P.rx[B('head')] -= 0.3 * (1 - st);
          hy = 0;
        } else P.show('legs', true);
        P.setRoot(b.x, b.y + hy, b.z, b.h, 0, 0, RS);
        P.emit(0, 0);
        // a small pool under a bird on a low perch (rails); roofs and chains are too high for one
        if (b.perch?.kind === 'rail') K.shadows.add(b.x, world.standHeight(b.x, b.z), b.z, 0.12, 0.2, b.h, 0.7, 0.05);
        continue;
      }
      drawGlyph(b, set, GLINT[size]);
    }
    // the shiny bits in the nest: glints that twinkle now and then
    if (inView(rig, seat.x, seat.z, 6)) {
      for (const g of glints) {
        const tw = Math.sin(t * 1.3 + g.ph);
        eyes.add(g.x, g.y, g.z, 1, tw > 0.93 && rig.ppu > 15 ? 2 : 0, COLS[3], tw > 0.7 ? 1.4 : 0.6);
      }
    }
    dots.end();
    eyes.end();
  }

  return {
    update,
    draw,
    snap,
    list: birds,
    nestMesh,
    /** the nest: { x, y, z } (the bowl's seat), the bird's state; away(true) hops her off to beside it, away(false)
     * back; squawk() makes her stand and squawk (the quest, when the grip is taken) */
    nest: {
      get pos() {
        return seat;
      },
      get bird() {
        return nb;
      },
      get away() {
        return F.away || F.awayAuto;
      },
      set away(v) {
        F.away = !!v;
      },
      squawk() {
        nb.caw = 0.55;
        nb.stretch = 1.0;
        nb.stand = 1;
        K.emit('raven', nb.pos, { what: 'squawk' });
        return true;
      },
      glints,
      addGlint,
    },
    /**
     * circle a point: the flock wheels round (x, y, z) at radius r for `for` seconds (30), from wherever they are
     * (a capture: "a raven circle to a point"); circle(null) lets them go back to their own wheel
     */
    circle(x, y, z, r = 5, o = {}) {
      if (x === null || x === undefined) {
        F.custom = null;
        return false;
      }
      F.custom = { x, y, z, r, until: time + (o.for ?? 30) };
      for (const b of flock) {
        if (b.mode === 'fly') continue;
        b.mode = 'up';
        b.from = { x: b.x, y: b.y, z: b.z };
        b.t = -rng.next() * 0.4;
        b.T = 1.6;
        b.perch = null;
      }
      F.phase = 'air';
      F.t = (o.for ?? 30) + 5;
      if (o.instant) {
        for (const b of flock) {
          b.mode = 'fly';
          wheelPos(b, time, _w);
          b.x = _w.x;
          b.y = _w.y;
          b.z = _w.z;
        }
      }
      return true;
    },
    /**
     * the ravens dance (the forge tune egg): the flock up and round a point in a tight, quick, bobbing ring, cawing,
     * for `for` seconds (9); { x, y, z } defaults to over the town (the third wheel), r 3.5
     */
    dance(o = {}) {
      const w = wheels.find((q) => q.kind === 'town') || wheels[0];
      const x = o.x ?? w.x, y = o.y ?? w.y - 2, z = o.z ?? w.z;
      this.circle(x, y, z, o.r ?? 3.5, { for: o.for ?? 9, instant: o.instant });
      F.custom.dance = true;
      F.calm = Math.max(F.calm, (o.for ?? 9) + 2);
      return true;
    },
    /** every bird up at once, cawing (the finale); they stay up `for` seconds (40), even at night */
    scatter(o = {}) {
      F.calm = o.for ?? 40;
      takeOff(true);
      return flock.length;
    },
    /** bring the flock down onto perches now (a still: they are there at once) */
    land() {
      goLand();
      for (const b of flock) if (b.mode === 'land') b.t = b.T;
      return true;
    },
    get phase() {
      return F.phase;
    },
    creatures: () => birds.map((b) => ({ id: `raven${b.i}`, kind: 'raven', pos: b.pos, state: b.mode })),
  };
}
