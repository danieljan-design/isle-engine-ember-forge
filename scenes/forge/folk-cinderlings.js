import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, angDiff, turnTo, headingTo, FolkBank, RigDef, PartPose, Dots, PoolShadows, Track, lin, inView, hash1, HARD } from './folk-kit.js';

// Cinderlings (DESIGN.md section 12): knee-high walking lumps of cooling magma, round, a crust of dark plates over a
// glowing core that shows through every groove, glowing cracks for eyes and a mouth, stubby feet and nubs of arms.
// At dusk they crawl out of the ember vents (SITES.emberVents) in bands of three to six and roam the Lowlands round
// their vent in a waddling line; every minute and a half a band sits in a ring round the nearest warm thing (a geyser,
// a lava bomb someone reports with warm(), a spot from gather()) to warm up. The smith's blow on his ember pot draws a
// band within 12 m to follow him for 25 s; his hammer slam scatters every cinderling within 9 m (a squeak, a dash
// away, a tremble), and they drift back. At dawn they waddle home and climb back down into their vents. In the fire
// blizzard they glow white-hot and run with the wind.
//
// Their roaming is a function of time (each band's leader walks a closed loop round its vent, a member at a time
// behind it), so a capture scrubs it (at(t)); reactions blend in over it and ease back out.
//
// The emergence (look round 2, R2-FK2) is a function of the band's own clock too, the same live and in a capture: a
// burst at the pit first (the pit's glow flaring, a fountain of sparks, a smoke puff about 1.5 m tall), then each one
// heaves up out of the pit over 0.8 s (white-hot as it comes, its glow lighting the rim), 0.42 s apart, hops down off
// the lip and stands with the others beside the vent until about 4.2 s; then they walk off to their loop. Its sparks,
// smoke and glow are drawn from that clock (seeded), not simulated, so at(0.8) shows the burst in a still.
//
// Drawn as instanced parts: the crust (one draw), two cores (warm and white-hot: a cinderling sits in one or the
// other), the feet and arms; eyes and mouths as glowing pixel dots (sized by the zoom, so they read at ppu 13); by day
// a lit rim on the crust's sunny edge and a small warm pool of light on the ground (look round 2, R2-FK1); scaled up
// a little at play zoom (as the wyrms are), so a band at ppu 13 reads as creatures.

const MAX = 36;
const OUT = 18.6, IN = 5.8; // the hours they come out and go home
const SPEED = 0.55; // m/s along their loop
const SIZE = 0.27; // body radius (about 0.55 m tall standing: knee-high)
const EYE = [lin('#ffd27a'), lin('#ffeab0'), lin('#ffb24a')];
const MOUTH = [lin('#f08a2a'), lin('#ffc060')];
// the lit rim on the crust's sunny edge (by day), the warm pool under them, the vent's burst
const RIM = [lin('#9a7a68'), lin('#86685a'), lin('#b8957c')];
const POOL = [lin('#7a2c16'), lin('#a03e1c'), lin('#5a1e12')];
const POOL_DAY = [lin('#8a4a2c'), lin('#9a5632'), lin('#74402a')];
const SPARK = [lin('#ffe6a0'), lin('#ffd27a'), lin('#ffb24a'), lin('#f78a2a'), lin('#de621c')];
const PIT = [lin('#ffd27a'), lin('#ffb24a'), lin('#ff8a3a'), lin('#c04a1c'), lin('#8a2412')];
const SMOKE = [lin('#4c4550'), lin('#6a6270'), lin('#8a8290'), lin('#a8a0ac')];
const SMOKE_HOT = [lin('#8a3a1e'), lin('#a8502a')];
// the emergence's beats (seconds from the band's start)
const EM = { burst: 0.55, heave: 0.8, gap: 0.42, hop: 0.45, settle: 0.7, gather: 4.2, walk: 0.9, out: 1.9 };
// where each member stands while they gather beside the vent: (right, forward) of the gathering's centre
const GATHER = [[0, 0.32], [-0.62, 0.05], [0.62, 0.0], [-0.36, -0.52], [0.42, -0.55], [-1.05, -0.45]];
const easeOutBack = (u) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
};

export function buildCinderlings(K, places) {
  const { world, rig, cond, fx, smith, ctx } = K;
  const L = ctx.layout || {};
  const bank = new FolkBank(K.scene);
  // (look round 2: a lighter crust by day, so the plates read on the dark glass; the core a little bigger and hotter, so
  // the grooves glow two tones over the crust)
  const crust = bank.ref('cinder', ['cinderCrust', 'ink'], 'lump', { cap: MAX + 4, opts: { ...HARD, outline: 0.9, grain: 0.34, speckle: 0.45, mottle: 0.2, mottleScale: 6, sunK: 0.55, skyK: 0.24, lampK: 1.2, lift: 0.0 }, shadow: false });
  const core = bank.ref('cinder', ['ember', 'ember'], 'ball', { cap: MAX + 4, glow: { emissive: [1.5, 0.46, 0.1], glow: 0.12, owner: 'folk.cinder.core' } });
  const hot = bank.ref('cinder', ['amber', 'amber'], 'ball', { cap: MAX + 4, glow: { emissive: [2.2, 1.3, 0.45], glow: 0.9, owner: 'folk.cinder.hot' } });
  const dark = bank.ref('cinder', ['cinderCrust', 'ink'], 'ell', { cap: MAX * 4 + 8, opts: { ...HARD, outline: 0.85, grain: 0.25, speckle: 0.4, sunK: 0.6, skyK: 0.26, lampK: 1.2, lift: 0.02 } });
  const D = new RigDef();
  D.bone('body', null, [0, 0.27, 0]);
  D.bone('footL', null, [0.12, 0.06, 0]);
  D.bone('footR', null, [-0.12, 0.06, 0]);
  D.bone('armL', 'body', [0.25, 0.27, 0.02]);
  D.bone('armR', 'body', [-0.25, 0.27, 0.02]);
  D.part('body', core, [0, 0.27, 0], [0.256, 0.24, 0.256], [0, 0, 0], 'core', 0);
  D.part('body', hot, [0, 0.27, 0], [0.256, 0.24, 0.256], [0, 0, 0], 'hot', 0);
  D.part('body', crust, [0, 0.27, 0], [0.27, 0.27, 0.27], [0, 0, 0], null, 0);
  D.part('footL', dark, [0.12, 0.06, 0.03], [0.085, 0.06, 0.11], [0, 0, 0], null, -0.02);
  D.part('footR', dark, [-0.12, 0.06, 0.03], [0.085, 0.06, 0.11], [0, 0, 0], null, -0.02);
  D.part('armL', dark, [0.29, 0.24, 0.03], [0.06, 0.075, 0.06], [0, 0, 0.4], null, 0.02);
  D.part('armR', dark, [-0.29, 0.24, 0.03], [0.06, 0.075, 0.06], [0, 0, -0.4], null, 0.02);
  const faces = new Dots(K.scene, MAX * 8, { lit: 0, name: 'folk:cinder:faces' });
  // the warm pools, the vent's burst (pit glow, rim glow, sparks): glowing dots; the lit rims and the smoke: lit dots
  const glows = new Dots(K.scene, 2600, { lit: 0, name: 'folk:cinder:glow' });
  const litDots = new Dots(K.scene, 2600, { lit: 1, name: 'folk:cinder:rim' });
  const pools = new PoolShadows(K.ctx, MAX, { strength: 0.6, lean: 0.03 });
  const H = (x, z) => world.standHeight(x, z);
  const walk = (x, z) => (world.walkable ? world.walkable(x, z) : true) && !(L.lavaAt && L.lavaAt(x, z) !== null);
  const lobe = (x, z) => (L.lobeAt ? L.lobeAt(x, z) : 'any');

  // ---- the vents and the bands (one band a vent; vents off the walkable land are skipped). Each vent's mouth from
  // terrain (its rim's height, the pit's floor and radius) when terrain gives them, else read off the ground.
  const mouths = (K.modules.terrain && K.modules.terrain.mouths) || [];
  const vents = (places.emberVents || []).map(([x, z], i) => {
    const m = mouths.find((q) => q.kind === 'vent' && Math.hypot(q.x - x, q.z - z) < 0.6);
    let rim = -Infinity;
    for (let k = 0; k < 8; k++) rim = Math.max(rim, H(x + Math.cos(k * 0.785) * 0.8, z + Math.sin(k * 0.785) * 0.8));
    const floor = m && Number.isFinite(m.floor) ? m.floor : world.heightAt(x, z);
    rim = m && Number.isFinite(m.y) ? Math.max(m.y, floor + 0.2) : Math.max(rim, floor + 0.2);
    return { i, x, z, y: H(x, z), rim, floor, pit: m && m.r ? m.r : 0.55 };
  }).filter((v) => walk(v.x + 0.8, v.z + 0.8) || walk(v.x - 0.8, v.z - 0.8));
  const warmSpots = (places.geysers || []).map(([x, z]) => ({ x, z, y: H(x, z), kind: 'geyser', until: Infinity }));
  const bands = [];
  const C = [];
  let total = 0;
  vents.forEach((v, vi) => {
    const rng = new Rng(9100 + v.i * 37);
    const n = Math.min(3 + rng.int(0, 3), MAX - total);
    if (n < 3) return;
    // the loop: ten points round the vent at 5 to 11 m, each walkable, on the vent's lobe and within 4 m of its
    // height; any that fails comes in towards the vent
    const pts = [];
    const lb = lobe(v.x, v.z);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU + rng.float(-0.2, 0.2);
      let r = rng.float(5, 11), ok = false;
      for (let tries = 0; tries < 5 && !ok; tries++, r *= 0.65) {
        const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r;
        ok = walk(x, z) && lobe(x, z) === lb && Math.abs(H(x, z) - v.y) < 4;
        if (ok) pts.push([x, z]);
      }
      if (!ok) pts.push([v.x + Math.cos(a) * 1.4, v.z + Math.sin(a) * 1.4]);
    }
    const loop = new Track(pts, true);
    // the side they gather on as they come out: towards +z (the side both default views see), turned to open ground
    let gDir = 0;
    for (const a of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0, Math.PI]) {
      const fx = Math.sin(a), fz = Math.cos(a), rx = fz, rz = -fx;
      const ok = GATHER.slice(0, n).every(([r, f]) => walk(v.x + fx * (EM.out + f) + rx * r, v.z + fz * (EM.out + f) + rz * r));
      if (ok) {
        gDir = a;
        break;
      }
    }
    const band = { i: bands.length, vent: v, loop, n, gDir, members: [], seed: rng.float(0, 1000), out: 0, follow: 0, warm: null, gather: null, emergeT: null, ev: null, emitted: false, delay: vi * 0.9 + rng.float(0, 2) };
    for (let k = 0; k < n; k++) {
      const c = {
        i: C.length, band, k, rng: new Rng(9500 + C.length * 13), pose: new PartPose(D),
        x: v.x, z: v.z, y: v.y, h: 0, px: v.x, pz: v.z, phase: rng.float(0, 1), speed: 0,
        free: 0, fx: v.x, fz: v.z, scatter: 0, sx: 0, sz: 0, squeak: 0, sit: 0, inVent: 1, hotK: 0, blink: 0, blinkT: rng.float(1, 4),
        scale: rng.float(0.88, 1.12), emerging: false, heave: -1, stretch: 0, land: 0,
      };
      band.members.push(c);
      C.push(c);
    }
    total += n;
    bands.push(band);
  });
  const emergeEnd = (b) => Math.max(EM.gather, EM.burst + (b.n - 1) * EM.gap + EM.heave + EM.hop + EM.settle);

  const st = { clock: null, flare: 0, forced: null };
  // the sky's lava bombs (world 'bomb' { x, y, z, size, lava }): one that lands on open ground is warm for 20 s, and
  // a band within 16 m of it sits round it on its next warm-up
  world.on((type, d) => {
    if (type !== 'bomb' || !d || d.lava || !Number.isFinite(d.x) || !Number.isFinite(d.z)) return;
    const w = { x: d.x, z: d.z, y: d.y ?? H(d.x, d.z), kind: 'bomb', until: K.time + 20, r: 0.9 };
    warmSpots.push(w);
    if (warmSpots.length > 40) warmSpots.splice(0, warmSpots.length - 40);
    // a band out nearby (its leader within 16 m) goes straight over to sit round it while it is warm
    for (const b of bands) {
      const l = b.members[0];
      if (b.out >= 1 && !b.home && !b.gather && b.emergeT === null && Math.hypot(l.x - w.x, l.z - w.z) < 16) {
        b.bombSit = w;
        for (const c of b.members) {
          c.free = Math.max(c.free, 0.999);
          c.fx = c.x;
          c.fz = c.z;
        }
      }
    }
  });
  const emit = (what, c, extra = {}) => world.emit('cinderling', { what, i: c ? c.i : -1, x: c ? c.x : 0, z: c ? c.z : 0, source: 'folk', ...extra });

  /** are they out by the clock (null: a scripted at(t) decides) */
  const outByHour = () => cond.between(OUT, IN);

  // reactions to the smith
  smith.on((kind, d) => {
    if (st.clock !== null) return;
    for (const b of bands) {
      if (b.out < 0.5 || b.emergeT !== null) continue;
      for (const c of b.members) {
        const dd = Math.hypot(c.x - smith.pos.x, c.z - smith.pos.z);
        if (kind === 'slam' && dd < 9) {
          // a squeak, a dash away from the slam, a tremble; then back to their band
          const a = Math.atan2(c.x - smith.slamAt.x, c.z - smith.slamAt.z) + c.rng.float(-0.5, 0.5);
          const r = 3 + c.rng.float(0, 2.5);
          c.sx = c.x + Math.sin(a) * r;
          c.sz = c.z + Math.cos(a) * r;
          if (!walk(c.sx, c.sz)) (c.sx = c.x), (c.sz = c.z);
          c.scatter = 3.5;
          c.squeak = 0.5;
          c.fx = c.x;
          c.fz = c.z;
          c.free = 1;
          if (c.k === 0) emit('squeak', c);
        }
      }
      if (kind === 'blow' && !(d && d.idle)) {
        const bc = b.members[0];
        if (Math.hypot(bc.x - smith.pos.x, bc.z - smith.pos.z) < 12) {
          b.follow = 25;
          if (b.gather) st.flare = 3; // the birthday: they all light up
          emit('follow', bc, { band: b.i });
        }
      }
    }
  });

  /** where member c belongs by the band's clock T (its loop, its sitting ring, the blizzard's run) -> out { x, z, sit } */
  const _o = {}, _n = {};
  function slot(c, T, out) {
    const b = c.band;
    // the warm-up: every 90 s (its own phase) the band sits 25 s in a ring round the nearest warm spot (within 16 m)
    if (b.bombSit && b.bombSit.until < K.time) b.bombSit = null;
    const g = b.gather || b.bombSit || (((T + b.seed) % 90) < 25 ? b.warm : null);
    if (g && !(cond.blizzard > 0.5)) {
      const a = (c.k / b.n) * TAU + b.seed;
      const r = (g.r ?? 0.95) + 0.08 * (c.k % 2);
      out.x = g.x + Math.sin(a) * r;
      out.z = g.z + Math.cos(a) * r;
      out.sit = 1;
      out.face = headingTo(g.x - out.x, g.z - out.z);
      return out;
    }
    // walking the loop: a stop-go waddle (each band its own rhythm), a member every 0.95 m behind the leader
    const v = SPEED * (cond.blizzard > 0.5 ? 2.2 : 1);
    const s = v * (T + 3.2 * Math.sin((T + b.seed) / 3.2) * 0.5) - c.k * 0.95;
    b.loop.at(s, _o);
    const sway = 0.28 * Math.sin(T * 1.7 + c.k * 2.1);
    b.loop.at(s + 0.3, _n);
    const hx = _n.x - _o.x, hz = _n.z - _o.z, hl = Math.hypot(hx, hz) || 1;
    out.x = _o.x - (hz / hl) * sway;
    out.z = _o.z + (hx / hl) * sway;
    // the fire blizzard: the whole band leans downwind of its loop, running with the wind
    if (cond.blizzard > 0.05) {
      const k = cond.blizzard * (2.5 + 1.5 * Math.sin(T * 0.4 + b.seed));
      const wx = out.x + cond.windX * k, wz = out.z + cond.windZ * k;
      if (walk(wx, wz)) (out.x = wx), (out.z = wz);
    }
    out.sit = 0;
    out.face = null;
    return out;
  }

  // ---- the emergence (R2-FK2): a pure function of the band's clock e
  /** where member c stands while they gather beside the vent -> out { x, z, face } */
  function gatherSpot(c, out) {
    const b = c.band, v = b.vent;
    const fx = Math.sin(b.gDir), fz = Math.cos(b.gDir);
    const [r, f] = GATHER[c.k % GATHER.length];
    out.x = v.x + fx * (EM.out + f) + fz * r;
    out.z = v.z + fz * (EM.out + f) - fx * r;
    out.face = b.gDir + (c.k === 0 ? 0 : 0.35 * Math.sign(r || 1));
    return out;
  }
  const _g = { x: 0, z: 0, face: 0 };
  /** member c at e seconds into its band's emergence (e under emergeEnd): x, y, z, h and the heave's look */
  function placeEmerge(c, e) {
    const b = c.band, v = b.vent;
    const sc = (SIZE / 0.27) * c.scale;
    const fx = Math.sin(b.gDir), fz = Math.cos(b.gDir);
    const hs = EM.burst + c.k * EM.gap;
    c.emerging = true;
    c.stretch = 0;
    c.land = 0;
    c.heave = -1;
    c.sit = 0;
    c.speed = 0;
    if (e < hs) {
      // still down in the pit
      c.inVent = 1;
      c.x = v.x;
      c.z = v.z;
      c.y = v.floor - 0.7;
      c.h = b.gDir;
      return;
    }
    c.inVent = 0;
    const u = (e - hs) / EM.heave;
    if (u < 1) {
      // heaving up out of the pit: from under its floor to its feet on the lip, stretched, white-hot as it comes
      c.x = v.x + fx * 0.14 * u;
      c.z = v.z + fz * 0.14 * u;
      c.y = lerp(v.floor - 0.6 * sc, v.rim - 0.04, easeOutBack(clamp(u)));
      c.heave = u;
      c.stretch = Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.9;
      c.h = b.gDir + 0.35 * Math.sin(u * 11 + c.k);
      return;
    }
    gatherSpot(c, _g);
    const u2 = (e - hs - EM.heave) / EM.hop;
    if (u2 < 1) {
      // a hop down off the lip to its place beside the vent
      const sx = v.x + fx * 0.3, sz = v.z + fz * 0.3, sy = v.rim - 0.04;
      c.x = lerp(sx, _g.x, u2);
      c.z = lerp(sz, _g.z, u2);
      c.y = lerp(sy, H(_g.x, _g.z), u2) + 1.3 * u2 * (1 - u2);
      c.h = headingTo(_g.x - sx, _g.z - sz);
      c.stretch = 0.45 * Math.sin(Math.PI * u2);
      return;
    }
    // gathered beside the vent: a squash as it lands, then a look about (the leader towards the way they will go)
    const u3 = e - hs - EM.heave - EM.hop;
    c.x = _g.x;
    c.z = _g.z;
    c.y = H(c.x, c.z);
    c.land = Math.max(0, 1 - u3 / 0.28);
    c.h = _g.face + 0.55 * Math.sin(e * 1.5 + c.k * 2.1) * sstep(0.3, 0.9, u3);
  }
  /** capture (at(t)): member c at clock T: the emergence, then a walk from the vent to its loop at EM.walk m/s */
  const _w = { x: 0, z: 0, sit: 0, face: null };
  function placeScripted(c, T) {
    const b = c.band;
    const end = emergeEnd(b);
    if (T < end) {
      placeEmerge(c, T);
      c.fx = c.x;
      c.fz = c.z;
      c.free = 1;
      return;
    }
    c.emerging = false;
    c.heave = -1;
    c.stretch = 0;
    c.land = 0;
    c.inVent = 0;
    gatherSpot(c, _g);
    slot(c, T, _w);
    const dx = _w.x - _g.x, dz = _w.z - _g.z, d = Math.hypot(dx, dz);
    const go = (T - end) * EM.walk;
    const k = d > 1e-3 ? Math.min(1, go / d) : 1;
    c.x = _g.x + dx * k;
    c.z = _g.z + dz * k;
    c.fx = c.x;
    c.fz = c.z;
    c.free = 0;
    c.y = H(c.x, c.z);
    c.speed = k < 1 ? EM.walk : _w.sit ? 0 : SPEED;
    c.sit = k >= 1 && _w.sit ? 1 : 0;
    c.h = k < 1 ? headingTo(dx, dz) : _w.face ?? headingTo(dx, dz);
    if (k >= 1 && !_w.sit) {
      slot(c, T + 0.2, _o);
      if (Math.hypot(_o.x - c.x, _o.z - c.z) > 1e-3) c.h = headingTo(_o.x - c.x, _o.z - c.z);
    }
    c.phase = (T * SPEED + c.k * 0.3) / 0.42;
  }

  function nearestWarm(b) {
    let best = null, bd = 16;
    // (a bomb counts 6 m nearer than a geyser: a fresh one is the warmest thing about)
    for (const w of warmSpots) {
      if (w.until < K.time) continue;
      const d = Math.hypot(w.x - b.vent.x, w.z - b.vent.z) - (w.kind === 'bomb' ? 6 : 0);
      if (d < bd) (bd = d), (best = w);
    }
    return best;
  }

  const _s = { x: 0, z: 0, sit: 0, face: null };
  function update(dt) {
    st.flare = Math.max(0, st.flare - dt);
    const scripted = st.clock !== null;
    if (scripted) st.clock += dt;
    const T = scripted ? st.clock : K.time;
    for (const b of bands) {
      b.follow = Math.max(0, b.follow - dt);
      b.warm = nearestWarm(b);
      if (scripted) {
        // a capture: every band its emergence and walk off by the clock
        b.ev = T;
        for (const c of b.members) {
          tickLook(c, dt);
          placeScripted(c, T);
        }
        continue;
      }
      // out or in: by the hour (each band a little later than the last), or emerge()
      const want = st.forced ?? (outByHour() ? 1 : 0);
      if (want && b.out < 1 && b.emergeT === null && (cond.jump || !inView(rig, b.vent.x, b.vent.z, 6))) {
        b.out = 1;
        for (const c of b.members) (c.inVent = 0), (c.emerging = false);
      } else if (want && b.out < 1 && b.emergeT === null) {
        b.emergeT = -b.delay;
        b.emitted = false;
      }
      if (!want && b.out > 0 && b.emergeT === null) {
        if (cond.jump || !inView(rig, b.vent.x, b.vent.z, 6)) {
          b.out = 0;
          for (const c of b.members) c.inVent = 1;
        } else b.home = true;
      }
      if (b.emergeT !== null) {
        b.emergeT += dt;
        const e = b.emergeT;
        b.ev = e >= 0 ? e : null;
        if (e >= 0) {
          b.out = 1;
          if (!b.emitted) {
            b.emitted = true;
            emit('emerge', b.members[0], { vent: b.vent.i, band: b.i });
          }
        }
        if (e < emergeEnd(b)) {
          for (const c of b.members) {
            tickLook(c, dt);
            if (e < 0) {
              c.inVent = 1;
              continue;
            }
            placeEmerge(c, e);
            c.fx = c.x;
            c.fz = c.z;
            c.free = 1;
          }
          continue;
        }
        // gathered: now they walk off to their loop (the free steering eases them into it)
        b.emergeT = null;
        for (const c of b.members) {
          gatherSpot(c, _g);
          c.emerging = false;
          c.heave = -1;
          c.stretch = c.land = 0;
          c.inVent = 0;
          c.x = c.fx = _g.x;
          c.z = c.fz = _g.z;
          c.free = 1;
        }
      } else b.ev = null;
      for (const c of b.members) step(c, dt, T);
      if (b.home && b.members.every((c) => c.inVent >= 1)) {
        b.home = false;
        b.out = 0;
      }
    }
  }

  function tickLook(c, dt) {
    c.squeak = Math.max(0, c.squeak - dt);
    c.blinkT -= dt;
    if (c.blinkT < 0) (c.blink = 0.14), (c.blinkT = c.rng.float(2, 5));
    c.blink = Math.max(0, c.blink - dt);
    c.hotK += ((cond.blizzard > 0.5 || st.flare > 0 ? 1 : 0) - c.hotK) * Math.min(1, dt * 3);
  }

  function step(c, dt, T) {
    const b = c.band;
    tickLook(c, dt);
    if (b.out <= 0) {
      c.inVent = 1;
      return;
    }
    const v = b.vent;
    // going home: waddle to the vent, sink in
    if (b.home) {
      const d = Math.hypot(v.x - c.x, v.z - c.z);
      if (d > 0.2 && c.inVent <= 0) {
        const sp = Math.min(d, 0.8 * dt);
        c.fx = c.x + ((v.x - c.x) / d) * sp;
        c.fz = c.z + ((v.z - c.z) / d) * sp;
        c.free = 1;
      } else {
        c.inVent = Math.min(1, c.inVent + dt / 1.2);
        c.fx = v.x;
        c.fz = v.z;
        if (c.inVent >= 1 && c.k === 0) emit('home', c, { vent: v.i });
      }
      finish(c, dt, null);
      return;
    }
    // where it belongs now
    slot(c, T, _s);
    let tx = _s.x, tz = _s.z;
    // following the smith: a loose crowd behind him
    if (b.follow > 0 && smith.has) {
      const a = smith.heading + Math.PI + (c.k - (b.n - 1) / 2) * 0.45;
      const r = 1.6 + (c.k % 2) * 0.9;
      tx = smith.pos.x + Math.sin(a) * r;
      tz = smith.pos.z + Math.cos(a) * r;
      _s.sit = 0;
      _s.face = null;
      c.free = 1;
    }
    if (c.scatter > 0) {
      c.scatter -= dt;
      if (c.scatter > 2.2) (tx = c.sx), (tz = c.sz);
      else if (c.scatter > 1.2) (tx = c.fx), (tz = c.fz); // trembling where it got to
      c.free = 1;
    }
    if (c.free > 0) {
      // steer the free position towards the target (fast when scattering), and ease back into the band's slot
      const d = Math.hypot(tx - c.fx, tz - c.fz);
      const v2 = c.scatter > 2.2 ? 4 : b.follow > 0 || b.gather || b.bombSit ? 1.6 : 1.0;
      if (d > 0.02) {
        const sp = Math.min(d, v2 * dt);
        // straight at it, else round whatever is in the way (a few turns either side, keeping its side once picked)
        const base = Math.atan2(tx - c.fx, tz - c.fz);
        const here = walk(c.fx, c.fz);
        for (const turn of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
          const a = base + turn * (c.side || 1);
          const nx = c.fx + Math.sin(a) * sp, nz = c.fz + Math.cos(a) * sp;
          if (walk(nx, nz) || !here) {
            c.fx = nx;
            c.fz = nz;
            if (turn) c.side = Math.sign(turn) * (c.side || 1);
            break;
          }
        }
      }
      if (c.scatter <= 0 && b.follow <= 0 && d < 0.15) c.free = Math.max(0, c.free - dt * 1.5);
    }
    finish(c, dt, _s);
  }
  function finish(c, dt, s) {
    const x = s ? lerp(s.x, c.fx, c.free) : c.fx, z = s ? lerp(s.z, c.fz, c.free) : c.fz;
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    c.speed += (d / Math.max(dt, 1e-4) - c.speed) * Math.min(1, dt * 8);
    if (d > 0.002) c.h = turnTo(c.h, headingTo(dx, dz), dt * 8);
    else if (s && s.face !== null && s.face !== undefined) c.h = turnTo(c.h, s.face, dt * 3);
    c.x = x;
    c.z = z;
    c.phase += d / 0.42;
    c.sit += (((s && s.sit && c.free < 0.5) ? 1 : 0) - c.sit) * Math.min(1, dt * 3);
    c.y = H(x, z) - c.inVent * 0.7;
  }

  // ---- drawing
  const _cam = new THREE.Vector3();
  /** the vent's burst at e s: the pit's glow flaring, the rim lit by whoever is heaving up, sparks, a smoke puff */
  function drawBurst(b, e, ppu) {
    const v = b.vent;
    if (e < 0 || e > 4.6 || !inView(rig, v.x, v.z, 3)) return;
    const k1 = 1 / Math.max(1, ppu);
    const R = rig.right, U = rig.up, cam = rig.forward;
    const seed = b.i * 977 + 13;
    // the flare: up fast, down over a second; each one heaving lights the pit and the rim again
    let flare = e < 0.12 ? e / 0.12 : Math.max(0, 1 - (e - 0.12) / 1.0);
    let rimK = flare;
    for (const c of b.members) if (c.heave >= 0 && c.heave < 1) rimK = Math.max(rimK, 0.85 * Math.sin(Math.PI * Math.min(1, c.heave * 1.3 + 0.1)));
    flare = Math.max(flare, rimK * 0.6);
    // the pit's mouth: a dithered disc of glow just under the lip (hot middle, darker edge)
    if (flare > 0.04) {
      const pr = v.pit * 0.92;
      const n = Math.min(40, Math.ceil(pr * ppu));
      const sE = Math.max(0.3, -cam.y); // ground rows per screen row
      const cl = Math.hypot(cam.x, cam.z) || 1;
      const gx = cam.x / cl, gz = cam.z / cl;
      const rx = R.x, rz = R.z;
      for (let i = -n; i <= n; i++) {
        for (let j = -Math.ceil(n * sE); j <= Math.ceil(n * sE); j++) {
          const lx = i * k1, lz = (j * k1) / sE;
          const r = Math.hypot(lx, lz) / pr;
          if (r > 1) continue;
          const hsh = hash1(seed + i * 131 + j * 71);
          // dithered: the middle solid, the edge a checker, thinning as the flare dies
          if (r > 0.55 && ((i + j) & 1)) continue;
          if (hsh > flare * 1.25 + 0.05 - r * 0.3) continue;
          const col = r < 0.3 && flare > 0.5 ? PIT[0] : r < 0.55 ? PIT[1] : r < 0.8 ? PIT[2] : PIT[3];
          glows.add(v.x + rx * lx + gx * lz, v.rim - 0.1, v.z + rz * lx + gz * lz, 1, 0, col, 0.9 * flare + 0.2);
        }
      }
    }
    // the rim: an ember line round the lip (two tones, a pixel), as bright as the heave under it
    if (rimK > 0.05) {
      const rr = v.pit * 1.06;
      const nR = Math.min(200, Math.max(16, Math.ceil(rr * TAU * ppu * 0.75)));
      for (let i = 0; i < nR; i++) {
        const a = (i / nR) * TAU;
        if (hash1(seed + 5000 + i) > rimK + 0.15) continue;
        const col = i % 3 === 0 ? PIT[3] : rimK > 0.6 && i % 2 ? PIT[1] : PIT[2];
        glows.add(v.x + Math.cos(a) * rr, v.rim + 0.02, v.z + Math.sin(a) * rr, 1, 0, col, 0.7 * rimK);
      }
    }
    // sparks: a fountain in the burst, then a few with each one that heaves out
    const NS = 26;
    for (let i = 0; i < NS + b.n * 5; i++) {
      const burst = i < NS;
      const k = burst ? -1 : Math.floor((i - NS) / 5);
      const t0 = burst ? hash1(seed + i * 7) * 0.45 : EM.burst + k * EM.gap + 0.25 + hash1(seed + i * 7) * 0.3;
      const life = 0.7 + hash1(seed + i * 11) * (burst ? 0.7 : 0.5);
      const a = e - t0;
      if (a < 0 || a > life) continue;
      const ang = hash1(seed + i * 13) * TAU;
      const vh = (burst ? 0.5 : 0.35) + hash1(seed + i * 17) * (burst ? 1.1 : 0.7);
      const vy = (burst ? 2.6 : 1.8) + hash1(seed + i * 19) * (burst ? 1.6 : 1.0);
      const x = v.x + Math.cos(ang) * (0.1 + vh * a), z = v.z + Math.sin(ang) * (0.1 + vh * a);
      const y = v.rim + vy * a - 2.9 * a * a;
      if (y < v.rim - 0.3) continue;
      const age = a / life;
      const col = SPARK[Math.min(SPARK.length - 1, Math.floor(age * SPARK.length + hash1(seed + i) * 0.8))];
      const sz = ppu >= 28 && age < 0.35 ? 2 : 1;
      glows.add(x, y, z, sz, age < 0.25 && hash1(seed + i * 23) < 0.3 ? 2 : 0, col, 1.3 * (1 - age * 0.6));
    }
    // the smoke puff: soft round blobs boiling up to about 1.5 m, lit warm from below while the pit flares, then thinning
    const NB = 14;
    for (let j = 0; j < NB; j++) {
      const t0 = 0.03 + j * 0.045;
      const a = e - t0;
      const life = 2.6 + hash1(seed + 900 + j) * 0.9;
      if (a < 0 || a > life) continue;
      const u = a / life;
      const rise = 1.55 * (1 - Math.exp(-a * 1.6)) * (0.55 + 0.6 * hash1(seed + 910 + j));
      const sp = 0.12 + 0.35 * u;
      const ang = hash1(seed + 920 + j) * TAU;
      const dr = sp * hash1(seed + 930 + j);
      const x = v.x + Math.cos(ang) * dr + cond.windX * 0.25 * a, z = v.z + Math.sin(ang) * dr + cond.windZ * 0.25 * a;
      const y = v.rim + 0.15 + rise;
      const rM = (0.12 + 0.3 * Math.sqrt(Math.min(1, a / 1.2))) * (1 - sstep(0.7, 1, u) * 0.7) * (0.75 + 0.5 * hash1(seed + 940 + j));
      // a dithered puff (the island's smoke look): an ordered checker, denser in the middle, lit on its upper left,
      // warm underneath while the pit flares
      const rp = rM * ppu;
      if (rp < 0.8) continue;
      const g = ppu >= 30 ? 2 : 1;
      const n = Math.min(30, Math.ceil(rp / g));
      const hotK = flare * (1 - Math.min(1, rise / 0.9));
      const fade = 1 - sstep(0.55, 1, u);
      for (let i = -n; i <= n; i++) {
        for (let jj = -n; jj <= n; jj++) {
          const q = Math.hypot(i, jj) / n;
          if (q > 1) continue;
          if ((i + jj + j) & 1) continue;
          if (q > 0.6 && (i & 1)) continue;
          if (hash1(seed + j * 4001 + i * 37 + jj * 101) > fade * (1.15 - q * 0.5)) continue;
          const lit = (-i + jj) / n; // upper left lit
          const col = hotK > 0.3 && jj < 0 ? SMOKE_HOT[(i + jj) & 1 ? 1 : 0] : SMOKE[lit > 0.35 ? 3 : lit > -0.2 ? 2 : lit > -0.6 ? 1 : 0];
          const ox = i * g * k1, oy = jj * g * k1;
          litDots.add(x + R.x * ox + U.x * oy, y + R.y * ox + U.y * oy, z + R.z * ox + U.z * oy, g, 0, col, 0);
        }
      }
    }
  }

  function draw() {
    bank.begin();
    faces.begin();
    glows.begin();
    litDots.begin();
    pools.begin();
    const ppu = rig.ppu;
    const cam = rig.forward;
    const R = rig.right, U = rig.up;
    // (look round 2) a little bigger at play zoom, as the wyrms are, so a band at ppu 13 reads as creatures
    const zk = clamp(20 / Math.max(1, ppu), 1, 1.4);
    const px = ppu < 16 ? 1 : ppu < 36 ? 2 : 3;
    const k1 = 1 / Math.max(1, ppu);
    const t = K.time;
    const day = cond.day;
    const sE = Math.max(0.3, -cam.y);
    const cl = Math.hypot(cam.x, cam.z) || 1;
    const gx = cam.x / cl, gz = cam.z / cl;
    for (const b of bands) if (b.ev !== null) drawBurst(b, b.ev, ppu);
    // the sun's side on the screen (for the lit rims)
    const sd = K.env.sunDir;
    const sunUp = !!sd && sd.y > 0.05;
    const sunA = sd ? Math.atan2(sd.x * U.x + sd.y * U.y + sd.z * U.z, sd.x * R.x + sd.y * R.y + sd.z * R.z) : 2;
    for (const c of C) {
      if (c.inVent >= 0.999 || !inView(rig, c.x, c.z, 2)) continue;
      const P = c.pose;
      P.reset();
      const m = clamp(c.speed / 0.5) * (1 - c.sit);
      const ph = c.phase * TAU;
      const run = c.scatter > 2.2 ? 1 : 0;
      // the waddle: rock side to side, feet lifting in turn, arms swinging; sitting: squat, feet out, a slow glow breath
      P.rz[P.b('body')] = 0.16 * Math.sin(ph) * m;
      P.rx[P.b('body')] = 0.12 * m + 0.2 * run - 0.12 * c.sit;
      P.oy[P.b('body')] = 0.035 * Math.abs(Math.cos(ph)) * m - 0.07 * c.sit + 0.08 * Math.max(0, Math.sin(t * 30)) * (c.squeak > 0 ? 1 : 0);
      P.oy[P.b('footL')] = 0.06 * Math.max(0, Math.sin(ph)) * m;
      P.oy[P.b('footR')] = 0.06 * Math.max(0, -Math.sin(ph)) * m;
      P.oz[P.b('footL')] = 0.06 * Math.cos(ph) * m + 0.1 * c.sit;
      P.oz[P.b('footR')] = -0.06 * Math.cos(ph) * m + 0.1 * c.sit;
      P.rx[P.b('armL')] = -0.6 * Math.sin(ph) * m - 0.8 * run;
      P.rx[P.b('armR')] = 0.6 * Math.sin(ph) * m - 0.8 * run;
      P.rz[P.b('armL')] = c.squeak > 0 ? 1.2 : 0;
      P.rz[P.b('armR')] = c.squeak > 0 ? -1.2 : 0;
      // heaving up out of the pit: arms up and out, pulling; stretched tall, squashed as it lands
      if (c.heave >= 0) {
        P.rz[P.b('armL')] = 1.5 - 0.6 * c.heave;
        P.rz[P.b('armR')] = -1.5 + 0.6 * c.heave;
        P.rx[P.b('armL')] = -0.8 * Math.sin(c.heave * 9);
        P.rx[P.b('armR')] = 0.8 * Math.sin(c.heave * 9);
      }
      const br = 1 + 0.03 * Math.sin(t * 2.2 + c.i);
      const st2 = c.stretch, ld = c.land;
      P.sx[P.b('body')] = br * (1 + 0.06 * c.sit) * (1 - 0.12 * st2 + 0.16 * ld);
      P.sy[P.b('body')] = br * (1 - 0.06 * c.sit) * (1 + 0.28 * st2 - 0.24 * ld);
      P.sz[P.b('body')] = br * (1 - 0.12 * st2 + 0.16 * ld);
      const hotNow = c.hotK >= 0.5 || (c.heave >= 0 && c.heave < 0.6);
      P.show('core', !hotNow);
      P.show('hot', hotNow);
      const sc = (SIZE / 0.27) * c.scale * zk;
      P.setRoot(c.x, c.y, c.z, c.h, 0, 0, sc);
      P.emit(0, 0);
      const bodyY = c.y + (0.27 + 0.02) * sc * (1 + 0.28 * st2 - 0.24 * ld) - 0.07 * c.sit * sc;
      // the face: two crack eyes and a crack mouth on the front, when it faces the camera
      const fxv = Math.sin(c.h), fzv = Math.cos(c.h);
      const facing = -(fxv * cam.x + fzv * cam.z) / Math.max(1e-3, Math.hypot(cam.x, cam.z));
      if (facing > -0.1) {
        const out = 0.25 * sc;
        const ex = c.x + fxv * out - cam.x * 0.08, ez = c.z + fzv * out - cam.z * 0.08, ey = bodyY - cam.y * 0.08;
        const g = 0.55 - 0.25 * day + 0.6 * Math.max(c.hotK, hotNow ? 1 : 0);
        const sep = Math.max(0.075 * sc, 1.4 * k1);
        if (c.blink <= 0) {
          for (const side of [1, -1]) {
            // (look round 2) eyes px x px art pixels of #ffd27a (2 x 2 from ppu 16), a clear pixel apart
            const bx = ex + R.x * side * sep, by = ey + 0.05 * sc, bz = ez + R.z * side * sep;
            faces.add(bx, by, bz, px, 0, EYE[c.hotK > 0.5 || hotNow ? 1 : 0], g);
            // (close up, the crack a pixel taller, as the night ring at ppu 40 has it)
            if (px >= 3) faces.add(bx + U.x * k1, by + U.y * k1, bz + U.z * k1, px - 1, 0, EYE[2], g);
          }
        }
        // the mouth: a short crack smile (corners up), 3 to 4 px at ppu 24; an O when it squeaks or heaves
        const my = ey - 0.075 * sc;
        if (c.squeak > 0 || (c.heave >= 0 && c.heave < 0.7)) faces.add(ex, my - k1, ez, px + 1, 3, MOUTH[1], g);
        else {
          // (3 to 4 px with its corners at ppu 24; the wide grin of the night ring close up)
          const w = ppu >= 30 ? Math.max(2, Math.round(px * 1.5)) : px >= 2 ? 2 : 1;
          for (let j = -w; j <= w; j++) {
            const up = Math.abs(j) === w ? 1 : 0;
            if (w === 2 && Math.abs(j) === 2 && ppu < 30) {
              faces.add(ex + R.x * j * k1 * 0.8, my + U.y * k1, ez + R.z * j * k1 * 0.8, 1, 0, MOUTH[1], g * 0.9);
              continue;
            }
            faces.add(ex + R.x * j * k1, my + U.y * up * k1, ez + R.z * j * k1, 1, 0, MOUTH[up ? 1 : 0], g * 0.9);
          }
        }
      }
      // (look round 2) the lit rim: the crust's sunny edge a pixel lighter, by day
      if (day > 0.25 && sunUp) {
        const r = 0.27 * sc * (1 - 0.12 * st2 + 0.16 * ld) * 0.97 - 0.6 * k1;
        const ry = 0.27 * sc * (1 + 0.28 * st2 - 0.24 * ld) * 0.9 - 0.6 * k1;
        const pull = r * 0.7;
        const cx = c.x - cam.x * pull, cy = bodyY - cam.y * pull, cz = c.z - cam.z * pull;
        const n = Math.min(80, Math.max(6, Math.round(r * ppu * 2.0)));
        for (let i = 0; i <= n; i++) {
          const a = sunA - 1.05 + (i / n) * 2.1; // round the side the sun is on
          const ca = Math.cos(a) * r, sa = Math.sin(a) * ry;
          const col = a > 1.2 && a < 2.2 ? RIM[2] : RIM[i & 1];
          litDots.add(cx + R.x * ca + U.x * sa, cy + R.y * ca + U.y * sa, cz + R.z * ca + U.z * sa, 1, 0, col, 0);
        }
      }
      // (look round 2) a small warm pool of light on the ground round it: a dithered ring, warmer and brighter at night
      const onGround = c.heave < 0 && !(c.emerging && c.stretch > 0.05);
      if (onGround && ppu >= 9) {
        const gy = c.y + 0.07;
        const night = 1 - day;
        // (look round 3, R3-FK3) by day one more ring of checker (out to 0.62 m, the checker held further out) and a
        // touch brighter, so the pool still grounds them on the pale ash; the night pool is as it was
        const dk = day > 0.5 ? 1 : 0;
        const r0 = 0.18 * sc, r1 = (0.46 + 0.16 * dk) * sc;
        const n = Math.min(40, Math.ceil(r1 * ppu));
        const nj = Math.ceil(n * sE);
        const pal = night > 0.5 ? POOL : POOL_DAY;
        for (let i = -n; i <= n; i++) {
          for (let j = -nj; j <= nj; j++) {
            const lx = i * k1, lz = (j * k1) / sE;
            const r = Math.hypot(lx, lz * 1.1);
            if (r < r0 || r > r1) continue;
            const q = (r - r0) / (r1 - r0);
            // an ordered dither: a checker near it, every other pixel of that further out (a lantern's pool, small)
            if ((i + j) & 1) continue;
            if (q > 0.45 + 0.17 * dk && (i & 1)) continue;
            if (q > 0.8 + 0.06 * dk && (j & 1)) continue;
            glows.add(c.x + R.x * lx + gx * lz, gy, c.z + R.z * lx + gz * lz, 1, 0, pal[q < 0.35 ? 1 : q < 0.7 ? 0 : 2], 0.12 + 0.05 * dk + 0.25 * night);
          }
        }
      }
      pools.add(c.x, c.y + c.inVent * 0.7, c.z, 0.26 * sc, 0.22 * sc, c.h, onGround ? 1 - c.inVent : 0);
    }
    bank.end();
    faces.end();
    glows.end();
    litDots.end();
    pools.end();
  }

  const api = {
    list: C,
    bands,
    vents,
    warmSpots,
    st,
    /** a band climbs out of vent v (an index into SITES.emberVents, or the nearest to { x, z }) now */
    emerge(v = 0) {
      const b = typeof v === 'object' ? bands.reduce((a, q) => (Math.hypot(q.vent.x - v.x, q.vent.z - v.z) < Math.hypot(a.vent.x - v.x, a.vent.z - v.z) ? q : a), bands[0]) : bands.find((q) => q.vent.i === v) || bands[v % bands.length];
      if (!b) return null;
      b.out = 0;
      b.home = false;
      b.emergeT = 0;
      b.emitted = false;
      for (const c of b.members) c.inVent = 1;
      st.forced = st.forced ?? 1;
      return b.i;
    },
    /**
     * the nearest band walks to (x, z) and sits round it (o.ring: a tight ring facing in, the birthday egg's lava bomb;
     * o.r the ring's radius, o.band a band index; o.instant: sat there at once, for a still); gather(null) lets every
     * band go
     */
    gather(x, z, o = {}) {
      if (x === null || x === undefined) {
        for (const b of bands) b.gather = null;
        return null;
      }
      const b = o.band !== undefined ? bands[o.band] : bands.reduce((a, q) => (Math.hypot(q.vent.x - x, q.vent.z - z) < Math.hypot(a.vent.x - x, a.vent.z - z) ? q : a), bands[0]);
      if (!b) return null;
      b.gather = { x, z, y: H(x, z), r: o.r ?? (o.ring ? 0.8 : 1.0) };
      if ((b.out < 1 && b.emergeT === null) || o.instant) {
        b.out = 1;
        b.home = false;
        b.emergeT = null;
        b.ev = null;
        for (const c of b.members) {
          c.inVent = 0;
          c.free = 0;
          c.emerging = false;
          c.heave = -1;
          c.stretch = c.land = 0;
        }
      }
      for (const c of b.members) {
        if (o.instant) {
          // sat in the ring now, facing in
          slot(c, st.clock ?? K.time, _s);
          c.x = c.fx = _s.x;
          c.z = c.fz = _s.z;
          c.y = H(c.x, c.z);
          c.h = _s.face ?? c.h;
          c.sit = 1;
          c.speed = 0;
          c.free = 0;
          c.scatter = 0;
          continue;
        }
        c.free = Math.max(c.free, 0.999);
        c.fx = c.x;
        c.fz = c.z;
      }
      return b.i;
    },
    /** a warm thing (a lava bomb, a splat) at (x, z) for `life` seconds: bands within 16 m sit round it on their warm-ups */
    warm(x, z, life = 60) {
      warmSpots.push({ x, z, y: H(x, z), kind: 'bomb', until: K.time + life });
      if (warmSpots.length > 40) warmSpots.splice(0, warmSpots.length - 40);
    },
    /** they all light up for a few seconds (the birthday's blow) */
    flare(s = 3) {
      st.flare = s;
    },
    /** out now (true), home now (false), or by the clock again (null) */
    out(on) {
      st.forced = on === null || on === undefined ? null : on ? 1 : 0;
      for (const b of bands) {
        b.emergeT = null;
        b.ev = null;
        b.home = false;
        b.out = st.forced === null ? b.out : st.forced;
        for (const c of b.members) {
          c.inVent = b.out ? 0 : 1;
          c.free = 0;
          c.emerging = false;
          c.heave = -1;
          c.stretch = c.land = 0;
          if (b.out) {
            slot(c, K.time, _s);
            c.x = c.fx = _s.x;
            c.z = c.fz = _s.z;
            c.y = H(c.x, c.z);
          }
        }
      }
    },
    /**
     * capture: every band as it is t seconds after it came out (0 to about 4.2 the burst, the heave out of the pit one
     * by one and the gathering beside the vent; then the walk off to the loop, and on round it by the clock; reactions
     * off). The clock runs on with each step. at(null) gives them back to the hour.
     */
    at(t) {
      if (t === null || t === undefined) {
        st.clock = null;
        for (const b of bands) {
          b.ev = null;
          for (const c of b.members) {
            c.emerging = false;
            c.heave = -1;
            c.stretch = c.land = 0;
          }
        }
        return null;
      }
      st.clock = t;
      for (const b of bands) {
        b.out = 1;
        b.home = false;
        b.emergeT = null;
        b.follow = 0;
        b.ev = t;
        for (const c of b.members) {
          c.scatter = 0;
          placeScripted(c, t);
        }
      }
      return t;
    },
    /** the emergence's beats (seconds) and its length for band b */
    EM,
    emergeEnd: (i = 0) => (bands[i] ? emergeEnd(bands[i]) : null),
  };
  return { api, update, draw };
}
