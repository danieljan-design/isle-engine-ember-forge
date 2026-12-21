import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, angDiff, turnTo, headingTo, FolkBank, RigDef, PartPose, PoolShadows, Track, inView, hash1, HARD, SOFT } from './folk-kit.js';

// The Ashbacks (DESIGN.md section 12): a small herd of big gentle grazing beasts like bison (about 3 m long, 1.9 m at
// the hump), shaggy charcoal-brown fur with a darker beard and legs, short ash-pale horns, and on their backs a ridge
// of cooled lava rock: faceted slabs over a glowing seam that breathes. Four adults and a calf. They graze the ash
// grass and walk slow migrations along SITES.herdRoutes: the flats loop by day, the migration through the lava tube
// to the Ashwood's edge and its loop, and back. Steam snorts from their noses. The smith close by: the nearest lifts
// its head, looks at him, snorts and steps calmly aside. In the fire blizzard they huddle rumps to the wind with the
// calf in the middle, heads down.
//
// The herd's way is a function of time (the leader walks its route in a stop-go amble: grazing stops and slow walks),
// so at(t) scrubs it; the smith's sidestep blends in over it. Instanced parts (one rig, five copies), culled when far.

const N = 5;
const AMBLE = 0.42; // m/s at the walk
const PERIOD = 46; // s: one walk and one grazing stop
// (look round 3, R3-FK2) where the live glass crossing starts (m along its leg): the scrubbed moment, at(150,
// 'glassCrossing'), has the herd on the glass with the leader about 27 to 43 m along
const GLASS_IN = 25;

function rigDef(bank) {
  const fur = { ...SOFT, outline: 0.8, grain: 0.35, speckle: 0.55, mottle: 0.3, mottleScale: 3, sunK: 0.58, skyK: 0.22, wrap: 0.16, lampK: 1.15, lift: 0.02 };
  const body = bank.ref('ashbacks', ['ashFur', 'ashFurDark'], 'ball', { cap: N * 6, opts: fur, shadow: true });
  const limb = bank.ref('ashbacks', ['ashFur', 'ashFurDark'], 'ell', { cap: N * 22, opts: fur, shadow: true });
  const rock = bank.ref('ashbacks', ['tortShell', 'tortAsh'], 'rock', { cap: N * 18, opts: { ...HARD, grain: 0.3, speckle: 0.5, mottle: 0.25, sunK: 0.5, skyK: 0.16, lampK: 1.1, flat: true, lift: -0.08 }, shadow: true });
  const seam = bank.ref('ashbacks', ['ember', 'ember'], 'ell', { cap: N * 6, glow: { emissive: [1.45, 0.5, 0.12], glow: 0.2, owner: 'folk.ashbacks.seam' } });
  const hornL = bank.ref('ashbacks', ['ashHorn', 'ink'], 'hornL', { cap: N, opts: { ...HARD, grain: 0.15, speckle: 0.4 } });
  const hornR = bank.ref('ashbacks', ['ashHorn', 'ink'], 'hornR', { cap: N, opts: { ...HARD, grain: 0.15, speckle: 0.4 } });
  const D = new RigDef();
  // bind: feet at y 0, facing +z, about 3 m long (z -1.4 .. 1.6)
  D.bone('body', null, [0, 1.15, 0]);
  D.bone('neck', 'body', [0, 1.3, 0.9]);
  D.bone('head', 'neck', [0, 1.05, 1.45]);
  D.bone('jaw', 'head', [0, 0.8, 1.6]);
  D.bone('tail', 'body', [0, 1.2, -1.3]);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    D.bone('legF' + s, 'body', [k * 0.38, 1.0, 0.75]);
    D.bone('shinF' + s, 'legF' + s, [k * 0.38, 0.5, 0.78]);
    D.bone('legB' + s, 'body', [k * 0.36, 1.0, -0.85]);
    D.bone('shinB' + s, 'legB' + s, [k * 0.36, 0.5, -0.9]);
  }
  // the barrel and the big shaggy hump over the shoulders, the hindquarters lower
  D.part('body', body, [0, 1.12, 0.05], [0.62, 0.6, 1.15], [0, 0, 0], null, 0);
  D.part('body', body, [0, 1.38, 0.55], [0.66, 0.62, 0.7], [0.15, 0, 0], null, 0.04); // the hump
  D.part('body', limb, [0, 0.98, 0.75], [0.52, 0.42, 0.5], [0, 0, 0], null, -0.08, ); // the chest's shag
  D.part('body', { set: limb.set, blend: 1 }, [0, 0.78, 0.68], [0.36, 0.28, 0.42], [0, 0, 0], null, -0.02); // the chest's dark fringe
  D.part('body', body, [0, 1.06, -0.75], [0.54, 0.5, 0.6], [0, 0, 0], null, -0.02); // the rump
  // the lava ridge (look round 2: one continuous glowing seam down the spine, from the hump's crest to the rump, between
  // two rows of rock slabs leaning out from it, so the seam reads as a line at play zoom, not dots)
  const spine = [[1.0, 1.87], [0.62, 2.02], [0.2, 1.92], [-0.2, 1.75], [-0.55, 1.66], [-0.9, 1.55]]; // [z, the fur's top y]
  for (let i = 0; i < spine.length - 1; i++) {
    const [z0, y0] = spine[i], [z1, y1] = spine[i + 1];
    const len = Math.hypot(z1 - z0, y1 - y0);
    D.part('body', seam, [0, (y0 + y1) / 2 - 0.01, (z0 + z1) / 2], [0.075, 0.08, len * 0.62], [Math.atan2(y0 - y1, z0 - z1) * -1, 0, 0], null, 0);
  }
  const slabs = [];
  for (let i = 0; i < spine.length - 1; i++) {
    const [z0, y0] = spine[i], [z1, y1] = spine[i + 1];
    const z = (z0 + z1) / 2, y = (y0 + y1) / 2;
    for (const k of [1, -1]) slabs.push([k * (0.24 + 0.02 * (i % 2)), y - 0.03 - 0.02 * i, z + 0.05 * k * (i % 2 ? 1 : -1), 0.19 - 0.012 * i, 0.15 - 0.008 * i, k]);
  }
  // two lower slabs on the shoulders
  slabs.push([0.4, 1.74, 0.55, 0.17, 0.12, 1], [-0.4, 1.72, 0.5, 0.17, 0.12, -1]);
  slabs.forEach(([x, y, z, r, h, k], i) => D.part('body', { set: rock.set, blend: i % 5 === 2 ? 1 : 0 }, [x, y, z], [r, h, r * 1.2], [0.1 * Math.sin(i), i * 0.9, 0.42 * k], null, -0.06 + 0.03 * Math.cos(i * 2.1)));

  // the neck's mane, the head (a broad low brow, a dark muzzle, a beard), the horns
  D.part('neck', limb, [0, 1.22, 1.15], [0.42, 0.48, 0.42], [0.3, 0, 0], null, 0.02);
  D.part('head', body, [0, 1.02, 1.52], [0.33, 0.32, 0.38], [0.35, 0, 0], null, 0.04);
  D.part('head', limb, [0, 1.22, 1.45], [0.36, 0.2, 0.3], [0, 0, 0], null, 0.08); // the woolly brow
  D.part('head', { set: limb.set, blend: 1 }, [0, 0.86, 1.82], [0.2, 0.17, 0.18], [0.3, 0, 0], null, 0.0); // the muzzle
  D.part('jaw', { set: limb.set, blend: 1 }, [0, 0.66, 1.58], [0.17, 0.26, 0.15], [-0.1, 0, 0], null, -0.04); // the beard
  D.part('head', { set: limb.set, blend: 1 }, [0.2, 1.06, 1.76], [0.035, 0.035, 0.03], [0, 0, 0], 'eye', -0.3);
  D.part('head', { set: limb.set, blend: 1 }, [-0.2, 1.06, 1.76], [0.035, 0.035, 0.03], [0, 0, 0], 'eye', -0.3);
  D.part('head', hornL, [0.28, 1.22, 1.5], [0.36, 0.38, 0.36], [0, 0, 0], 'horns', 0.02);
  D.part('head', hornR, [-0.28, 1.22, 1.5], [0.36, 0.38, 0.36], [0, 0, 0], 'horns', 0.02);
  D.part('tail', { set: limb.set, blend: 1 }, [0, 0.95, -1.42], [0.07, 0.32, 0.07], [0.25, 0, 0], null, 0);
  D.part('tail', limb, [0, 0.66, -1.5], [0.09, 0.12, 0.09], [0, 0, 0], null, -0.04);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    D.part('legF' + s, limb, [k * 0.38, 0.8, 0.76], [0.2, 0.36, 0.22], [0, 0, 0], null, 0.0); // shaggy forearm
    D.part('shinF' + s, { set: limb.set, blend: 1 }, [k * 0.38, 0.3, 0.8], [0.11, 0.3, 0.12], [0, 0, 0], null, 0);
    D.part('shinF' + s, rock, [k * 0.38, 0.05, 0.84], [0.13, 0.07, 0.15], [0, 0, 0], null, -0.1); // hoof
    D.part('legB' + s, limb, [k * 0.36, 0.82, -0.86], [0.2, 0.34, 0.26], [0, 0, 0], null, -0.02);
    D.part('shinB' + s, { set: limb.set, blend: 1 }, [k * 0.36, 0.3, -0.92], [0.1, 0.3, 0.11], [0, 0, 0], null, 0);
    D.part('shinB' + s, rock, [k * 0.36, 0.05, -0.9], [0.12, 0.07, 0.14], [0, 0, 0], null, -0.1);
  }
  return D;
}

export function buildAshbacks(K, places) {
  const { world, rig, cond, fx, smith, ctx } = K;
  const bank = new FolkBank(K.scene);
  const D = rigDef(bank);
  const shadows = new PoolShadows(K.ctx, N, { strength: 1, lean: 0.05, solid: 0.6, depth: 1.08 });
  const H = (x, z) => world.standHeight(x, z);
  const routes = {};
  for (const r of places.herdRoutes || []) {
    routes[r.name] = new Track(r.pts, !!r.loop);
    if (!r.loop) routes[r.name + 'Back'] = new Track(r.pts.slice().reverse(), false);
  }
  const has = Object.keys(routes).length > 0;
  if (!has) routes.none = new Track([[places.greatForge.x, places.greatForge.z]], false);
  const first = routes.flatsLoop ? 'flatsLoop' : Object.keys(routes)[0];
  // the herd: who walks where (behind the leader, beside), each one's size; the calf (4) sticks by its mother (1)
  const FORM = [[0, 0, 1.0], [-3.6, 1.3, 1.04], [-4.2, -1.6, 0.94], [-7.6, 0.4, 0.98], [-3.9, 2.9, 0.55]];
  const A = FORM.map(([back, side, size], i) => ({
    i, back, side, size, calf: i === 4, rng: new Rng(7700 + i * 29), pose: new PartPose(D),
    x: 0, z: 0, y: 0, h: 0, phase: i * 0.37, speed: 0, graze: 0, chew: 0, look: 0, lookYaw: 0,
    aside: 0, asideX: 0, asideZ: 0, snortT: 3 + i * 2.3, huddle: 0, pitch: 0,
  }));
  const st = { route: first, t0: 0, s0: 0, clock: null, huddle: 0, forcedHuddle: null, plan: true, lastLeg: null, doneLeg: null };
  const emit = (what, a, extra = {}) => world.emit('ashback', { what, i: a.i, x: a.x, z: a.z, source: 'folk', ...extra });

  /** the herd's own day: the Flats by morning, the migration to the Ashwood at 11 h, its loop, back at 16 h */
  function plannedRoute() {
    if (!routes.migration) return first;
    if (cond.between(11, 12.6)) return 'migration';
    if (cond.between(12.6, 16)) return routes.ashwoodLoop ? 'ashwoodLoop' : first;
    if (cond.between(16, 17.4)) return 'migrationBack';
    // (look round 2) the evening: across the glass in the low sun, then the grazing loop
    if (cond.between(17.4, 19.6) && routes.glassCrossing) return 'glassCrossing';
    return first;
  }
  /** leader's arc length on the route at time T (a stop-go amble: graze, walk, graze) */
  function leaderS(T) {
    const w = (TAU * T) / PERIOD;
    return AMBLE * 0.5 * (T + (PERIOD / TAU) * Math.sin(w));
  }
  /** start following route `name` now from where the leader is (its nearest point), or from s0 */
  function goTo(name, o = {}) {
    if (!routes[name]) return false;
    const lead = A[0];
    const tr = routes[name];
    st.route = name;
    st.s0 = o.s ?? tr.nearest(lead.x, lead.z);
    st.t0 = clockNow();
    st.plan = !!o.plan;
    return true;
  }
  const clockNow = () => (st.clock !== null ? st.clock : K.time);

  const _o = {}, _p = {};
  /** where animal a belongs at T: the route point behind the leader, a little to one side; its heading */
  function slot(a, T, out) {
    const tr = routes[st.route];
    let s = st.s0 + leaderS(T - st.t0) + a.back;
    if (!tr.closed) s = clamp(s, 0, tr.len);
    tr.at(s, _o);
    tr.at(s + 0.8, _p);
    const hx = _p.x - _o.x, hz = _p.z - _o.z, hl = Math.hypot(hx, hz) || 1;
    const side = a.side + 0.4 * Math.sin(T * 0.11 + a.i * 1.9);
    out.x = _o.x - (hz / hl) * side;
    out.z = _o.z + (hx / hl) * side;
    out.h = Math.atan2(hx, hz);
    const v = AMBLE * 0.5 * (1 + Math.cos((TAU * (T - st.t0)) / PERIOD));
    out.v = !tr.closed && (s <= 0.01 || s >= tr.len - 0.01) ? 0 : v;
    return out;
  }

  const _s = { x: 0, z: 0, h: 0, v: 0 };
  function update(dt) {
    const T = clockNow();
    // the day's plan (not while scripted, not mid-route of a one-way leg)
    // (look round 2: the plan changes the herd's way only out of sight, or when a leg ends; a leg walked to its end is
    // not started again in the same window, so the herd no longer flickers between a leg's end and the loop after it)
    if (st.clock === null && st.plan !== false) {
      const want = plannedRoute();
      if (want !== st.doneLeg) st.doneLeg = null;
      const lead = A[0];
      // (look round 3, R3-FK2) the glass crossing, picked out of sight, starts from its own way in, not from the
      // leader's nearest point (that was on the ash past the glass, so live play never saw the herd on the obsidian).
      // Not from the tube's mouth itself: at the herd's amble (about 0.21 m/s with the grazing stops) the mouth is two
      // minutes of walking short of the glass and the window (17.4 to 19.6 h) lasts 110 s of play, so the leader starts
      // GLASS_IN m along, on the ash just short of the sheet, and the herd is on the glass for most of the window.
      if (want !== st.route && want !== st.doneLeg && (cond.jump || !inView(rig, lead.x, lead.z, 10))) {
        const wr = routes[want];
        goTo(want, { plan: true, s: want === 'glassCrossing' && wr ? Math.min(GLASS_IN, wr.len * 0.4) : undefined });
      }
    }
    // the end of a one-way leg: on to the loop at its end
    const tr = routes[st.route];
    if (!tr.closed && st.clock === null) {
      const s = st.s0 + leaderS(T - st.t0);
      if (s >= tr.len - 0.05) {
        st.doneLeg = st.route;
        goTo(st.route === 'migration' ? (routes.ashwoodLoop ? 'ashwoodLoop' : first) : first, { plan: st.plan });
      }
    }
    st.huddle += ((st.forcedHuddle ?? (cond.blizzard > 0.5 ? 1 : 0)) - st.huddle) * Math.min(1, dt * 0.6);
    for (const a of A) step(a, dt, T);
  }

  function step(a, dt, T) {
    slot(a, T, _s);
    let tx = _s.x, tz = _s.z, th = _s.h, v = _s.v;
    // the huddle: a tight knot round the leader's spot, rumps to the wind, the calf in the middle
    if (st.huddle > 0.01) {
      slot(A[0], T, _o);
      const wind = Math.atan2(cond.windX, cond.windZ);
      const k = a.calf ? 0 : 1;
      const ang = wind + Math.PI / 2 + (a.i - 1.5) * 1.1;
      const hx = _o.x + Math.sin(ang) * 1.9 * k, hz = _o.z + Math.cos(ang) * 1.9 * k;
      tx = lerp(tx, hx, st.huddle);
      tz = lerp(tz, hz, st.huddle);
      th = th + angDiff(th, wind + Math.PI) * st.huddle;
      v *= 1 - st.huddle;
    }
    // the smith close: look at him, a snort, and step calmly aside (up to 2 m off its slot, eased back after)
    const d = smith.has && st.clock === null ? Math.hypot(smith.pos.x - a.x, smith.pos.z - a.z) : 99;
    const near = d < 4.5;
    if (near) {
      const ax = a.x - smith.pos.x, az = a.z - smith.pos.z, al = Math.hypot(ax, az) || 1;
      a.asideX += ((ax / al) * 2 - a.asideX) * Math.min(1, dt * 0.5);
      a.asideZ += ((az / al) * 2 - a.asideZ) * Math.min(1, dt * 0.5);
      if (!a.noticed) {
        a.noticed = true;
        a.snortT = 0.6;
        emit('notice', a);
      }
    } else {
      a.asideX *= 1 - Math.min(1, dt * 0.25);
      a.asideZ *= 1 - Math.min(1, dt * 0.25);
      if (d > 7) a.noticed = false;
    }
    tx += a.asideX;
    tz += a.asideZ;
    const lookYaw = near ? clamp(angDiff(a.h, headingTo(smith.pos.x - a.x, smith.pos.z - a.z)), -1, 1) : 0;
    a.lookYaw += (lookYaw - a.lookYaw) * Math.min(1, dt * 1.5);
    // move (direct while scripted; eased live so the sidestep and huddle slide)
    const k = st.clock !== null ? 1 : Math.min(1, dt * 1.6);
    const nx = a.x + (tx - a.x) * k, nz = a.z + (tz - a.z) * k;
    const moved = Math.hypot(nx - a.x, nz - a.z);
    a.speed += (moved / Math.max(dt, 1e-4) - a.speed) * Math.min(1, dt * 4);
    a.x = nx;
    a.z = nz;
    a.h = st.clock !== null ? th : turnTo(a.h, th, dt * 0.9);
    a.phase += moved / (2.2 * a.size);
    // the head down to graze when the herd stops (and not looking at the smith); chewing
    const grazeGoal = v < 0.08 && !near && st.huddle < 0.5 ? 1 : 0;
    a.graze += (grazeGoal - a.graze) * Math.min(1, dt * 1.2);
    a.chew += dt;
    // the ground under it: front and back feet, so it pitches with the slope
    const c = Math.cos(a.h), s = Math.sin(a.h);
    const yf = H(a.x + s * 0.8 * a.size, a.z + c * 0.8 * a.size), yb = H(a.x - s * 0.9 * a.size, a.z - c * 0.9 * a.size);
    a.y = (yf + yb) / 2;
    a.pitch = Math.atan2(yb - yf, 1.7 * a.size);
    // snorts: steam from the nose every 6 to 12 s (sooner when it notices you), a big one in the cold blizzard
    a.snortT -= dt;
    if (a.snortT < 0) {
      a.snortT = 6 + hash1(Math.floor(T) * 7 + a.i) * 6;
      if (inView(rig, a.x, a.z, 4)) {
        const hx = a.x + s * 1.95 * a.size, hz = a.z + c * 1.95 * a.size;
        const hy = a.y + (0.85 - 0.6 * a.graze) * a.size;
        fx.steam(hx, hy, hz, s * 0.7, 0.2, c * 0.7, a.calf ? 1 : 2, a.calf ? 0.4 : 0.55);
        emit('snort', a);
      }
    }
  }

  function draw() {
    bank.begin();
    shadows.begin();
    const t = K.time;
    for (const a of A) {
      if (!inView(rig, a.x, a.z, 5)) continue;
      const P = a.pose;
      P.reset();
      const m = clamp(a.speed / 0.35) * (1 - st.huddle * 0.8);
      const ph = a.phase * TAU;
      // the walk: diagonal pairs, the hump rolling, the head nodding low
      for (const [sd, off] of [['L', 0], ['R', Math.PI]]) {
        const f = ph + off, b = ph + off + Math.PI;
        P.rx[P.b('legF' + sd)] = -0.32 * Math.cos(f) * m;
        P.rx[P.b('shinF' + sd)] = 0.45 * Math.max(0, Math.sin(f)) * m;
        P.rx[P.b('legB' + sd)] = -0.3 * Math.cos(b) * m;
        P.rx[P.b('shinB' + sd)] = -0.4 * Math.max(0, Math.sin(b)) * m;
      }
      P.oy[P.b('body')] = 0.04 * Math.cos(ph * 2) * m;
      P.rz[P.b('body')] = 0.03 * Math.sin(ph) * m;
      // grazing: the neck and head right down to the ash, the jaw chewing; a slow breath; the tail swishing
      const g = a.graze;
      P.rx[P.b('neck')] = 0.55 * g + 0.08 * Math.sin(ph * 2) * m + 0.25 * st.huddle - 0.15 * (1 - g) * clamp(Math.abs(a.lookYaw) * 3);
      P.rx[P.b('head')] = 0.35 * g + 0.15 * st.huddle;
      P.ry[P.b('neck')] = a.lookYaw * 0.5;
      P.ry[P.b('head')] = a.lookYaw * 0.4;
      P.rx[P.b('jaw')] = 0.12 * Math.max(0, Math.sin(a.chew * 5.5)) * g;
      const br = 1 + 0.012 * Math.sin(t * 1.3 + a.i);
      P.sx[P.b('body')] = br;
      P.sy[P.b('body')] = br;
      P.ry[P.b('tail')] = 0.35 * Math.sin(t * 1.7 + a.i * 2);
      P.show('horns', !a.calf);
      P.setRoot(a.x, a.y, a.z, a.h, a.pitch, 0, a.size);
      P.emit(0, 0);
      shadows.add(a.x, a.y, a.z, 0.85 * a.size, 1.6 * a.size, a.h, 1);
    }
    bank.end();
    shadows.end();
  }

  // place them on their route at once
  for (const a of A) {
    slot(a, 0, _s);
    a.x = _s.x;
    a.z = _s.z;
    a.h = _s.h;
  }
  const api = {
    list: A,
    st,
    routes: Object.keys(routes),
    /** walk route `name` ('flatsLoop', 'migration', 'migrationBack', 'ashwoodLoop', 'glassCrossing', 'glassCrossingBack')
     * from where the herd is; it stays
     * on it until told otherwise (goTo(null) gives the herd back to its own day) */
    goTo(name) {
      if (name === null) {
        st.plan = true;
        return true;
      }
      return goTo(name, { plan: false });
    },
    /** capture: the herd t seconds along route `name` (default the one it is on) from its start; at(null) lets go */
    at(t, name = null) {
      if (t === null || t === undefined) {
        st.clock = null;
        return null;
      }
      if (name && routes[name]) {
        st.route = name;
        // (a one-way leg starts with the whole herd on it: the leader 8 m along)
        st.s0 = routes[name].closed ? 0 : 8.5;
        st.t0 = 0;
        st.plan = false;
      }
      st.clock = t;
      for (const a of A) {
        a.asideX = a.asideZ = 0;
        slot(a, t, _s);
        a.x = _s.x;
        a.z = _s.z;
        a.h = _s.h;
        a.speed = _s.v;
        a.graze = _s.v < 0.08 ? 1 : 0;
      }
      return t;
    },
    huddle(on) {
      st.forcedHuddle = on === null || on === undefined ? null : on ? 1 : 0;
    },
  };
  return { api, update, draw };
}
