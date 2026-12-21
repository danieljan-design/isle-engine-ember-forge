import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { instances, blob } from '../../engine/geo.js';
import { shadowMergeGroup } from '../../engine/cells.js';
import { smoothstep, clamp, lerp } from '../../engine/noise.js';
import { forgeMats, proto } from './forges-mat.js';
import { BELLOWS, bellowsTop, bellowsLeather, bellowsLever, rock } from './forges-kit.js';
import { buildFive } from './forges-five.js';
import { ForgeFx, h3 } from './forges-fx.js';
import { buildGreat } from './forges-great.js';
import { buildMurals } from './forges-murals.js';
import { buildHammer } from './forges-hammer.js';

// Ember Forge's forges (docs/forge/DESIGN.md sections 5, 7 and 10; notes in docs/forge/forges.md): the five forges
// (forges-five.js), the Great Forge on its terrace (forges-great.js), the seven murals (forges-murals.js) and the
// great hammer's pieces (forges-hammer.js). This file wires them: the moving bellows, the lit coals, the fires,
// smoke, sparks and steam (forges-fx.js), the lights, each forge's state and its relight sequence, the anvils' notes,
// and the API the story (quest.js) drives. Everything moves from the simulation time, so a capture repeats.
//
// A forge is cold (grey ash, dead coals, no light), lit at a level 0..1, or playing its relight sequence. The
// sequence is a handful of beats on the forge's own clock (RELIGHT): the ember tipped in, three pulls on the bellows
// (the coals catch in steps, a flare and a puff of sparks each), the anvil strike (a ring, a burst of sparks, the fire
// roars up), the chimney starting to smoke, the forge light coming on full. relight(n) plays it from now; at(n, T)
// holds it at T seconds in; the smith's own world events ('tip', 'pump', 'strike' near a forge) drive the same beats
// when he does it by hand (forges.follow). See the API at the end.

export const RELIGHT = {
  tip: 0.95, // the ember lands in the hearth (the smith's 'tip' act pours at 0.95 s)
  pumps: [3.72, 4.72, 5.72], // three pulls (his 'bellows' act straight after: 2.7 + 1.02, 2.02, 3.02)
  strike: 7.26, // the anvil strike (his 'strike' act after that: 2.7 + 3.9 + 0.66)
  end: 10.6, // done: the forge counts as lit
  // how alight after each beat (tip, the three pumps, the strike): the coal bed, the flames, the light
  bed: [0.14, 0.4, 0.66, 0.88, 1],
  flame: [0, 0.22, 0.42, 0.64, 1],
  light: [0.1, 0.3, 0.48, 0.68, 1],
  ramp: 0.45, // seconds each step takes to come in
};
/** the anvils' notes, forge 1 to 5 (the forge tune egg: strike them in this order: a rising major pentatonic) */
export const NOTES = [
  { note: 'C5', hz: 523.25 },
  { note: 'D5', hz: 587.33 },
  { note: 'E5', hz: 659.26 },
  { note: 'G5', hz: 783.99 },
  { note: 'A5', hz: 880.0 },
];
// (look round 4, R4-L5 and R4-L3: a wider, yellower pool from the mouth; weak by day so the yard is not washed peach)
const LIGHT = { radius: 6.4, color: '#ffae5a', day: 1.2, night: 3.2 };
const TUNE_WINDOW = 45; // seconds the five strikes of the tune may take
// the relight's strike (R2-F3): a burst of sparks 1 to 1.5 m tall off the anvil
const STRIKE = { n: 50, speed: 3.9, up: 1.0, life: 1.05, gravity: 3.6, size: 1.3 };

const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** a stepped value from the beats: targets[i] after beat i (beats in order, null = not yet) */
function stepped(beats, targets, tau, ramp) {
  let v = 0, prev = 0;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b === null || b === undefined || tau < b) break;
    const k = clamp((tau - b) / ramp);
    const e = k * k * (3 - 2 * k);
    v = prev + (targets[i] - prev) * e;
    prev = targets[i];
  }
  return v;
}
/** a flare after a moment d seconds ago: up in 0.12 s, down over about a second */
const pulse = (d) => (d < 0 ? 0 : d < 0.12 ? d / 0.12 : Math.exp(-(d - 0.12) * 2.6));
/** the bellows pressed down round a pull at d = 0: down over 0.5 s before it, back up over 0.6 s after */
const press = (d) => (d < -0.5 || d > 0.6 ? 0 : d < 0 ? smoothstep(-0.5, 0, d) : 1 - smoothstep(0, 0.6, d));

export async function build(ctx) {
  const t0 = performance.now();
  const { scene, engine, world, env, rig } = ctx;
  const L = ctx.layout;
  const M = forgeMats();
  const fx = new ForgeFx(ctx);
  // every site (each forge, the Great Forge, each mural) merges into its own group, one mesh per material, so a view
  // draws only the sites in it (look round 1, F4: the one island-wide static mesh was drawn in every view)
  const forges = buildFive(ctx, M, null);

  // ---- the Great Forge, the murals, the hammer (their own files) ----
  const great = buildGreat(ctx, M, fx, null);
  const murals = buildMurals(ctx, M, forges, great, null);
  const hammer = buildHammer(ctx, M, fx);

  // ---- the bellows' moving parts: one instanced draw per material for all seven (five forges, the Great Forge's two) ----
  const topP = proto((b) => bellowsTop(b, M));
  const leatherP = proto((b) => b.add(bellowsLeather(), M.leather));
  const leverP = proto((b) => bellowsLever(b, M));
  const items = [...forges, ...great.bellows].map(() => ({ x: 0, y: -999, z: 0, s: 0 }));
  const mk = (pr, name) => [...pr].map(([mat, geo]) => {
    const m = instances(geo, mat, items, { name: `forges:bellows:${name}` });
    // culled with real bounds once the first pose has placed them (round all seven: they barely move)
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  const bel = { top: mk(topP, 'top'), leather: mk(leatherP, 'leather'), lever: mk(leverP, 'lever') };
  const tanOpen = Math.tan(BELLOWS.open);
  function poseBellows(i, B, comp) {
    const a = lerp(BELLOWS.open, BELLOWS.shut, comp);
    const sc = B.s;
    // top board: base * scale * rotZ(a)
    _m.copy(B.base).multiply(_s.makeScale(sc, sc, sc)).multiply(_r.makeRotationZ(a));
    for (const m of bel.top) m.setMatrixAt(i, _m);
    // leather: base * scale * scaleY(ky)
    const ky = Math.max(0.02, Math.tan(a) / tanOpen);
    _m.copy(B.base).multiply(_s.makeScale(sc, sc * ky, sc));
    for (const m of bel.leather) m.setMatrixAt(i, _m);
    if (B.lever) {
      const b = lerp(BELLOWS.leverOpen, BELLOWS.leverShut, comp);
      const [px, py, pz] = B.lever.pivot;
      _m.copy(B.base).multiply(_s.makeTranslation(px, py, pz)).multiply(_r.makeScale(B.lever.s, B.lever.s, B.lever.s)).multiply(_s.makeRotationZ(b));
      for (const m of bel.lever) m.setMatrixAt(i, _m);
    } else for (const m of bel.lever) m.setMatrixAt(i, ZERO);
  }

  // ---- the lit coals: one instanced draw per forge (its own glowing material) ----
  const coalGeo = rock(0.1, 77, 0.8).scale(10, 10, 10);
  for (const F of forges) {
    F.coalMesh = instances(coalGeo, F.hot.coals, F.bed.map((p) => ({ x: p.x, y: p.y, z: p.z, s: p.r })), { name: `forges:${F.key}:coals`, castShadow: false });
    F.coalMesh.computeBoundingSphere(); // (round the whole bed: culled with its forge)
    scene.add(F.coalMesh);
    F.coalShown = -1;
    F.light = engine.addLight({ pos: F.H.light, radius: LIGHT.radius, color: LIGHT.color, intensity: 0, flicker: 'brazier', night: false, on: false, seed: 7 + F.n * 3.1 });
    F.st = { mode: 'cold', level: 0, beats: null, origin: null, scrub: null, lastTau: -1, puffs: [], bursts: [], hiss: [] };
    F.vis = { bed: 0, flame: 0, light: 0, smoke: 0, comp: 0, puff: 0, roar: 0, heat: 0 };
    F.tub = F.T;
    F.anvilTop = F.AN;
  }
  const byN = (n) => forges.find((f) => f.n === +n) || null;
  // (look round 2, R2-F3: the relight at night read in a few pixels) one more light for a forge being relit: low over
  // the floor in front of its hearth, so a pool of 3 to 4 m steps up with each pull, flares on the strike and eases
  // back to the forge's own light as it settles. Only on during a relight (one forge at a time; no cost otherwise)
  const POOL = { color: '#ff8a3c', day: 1.6, night: 4.6 };
  const pool = engine.addLight({ pos: [0, -99, 0], radius: 3.2, color: POOL.color, intensity: 0, flicker: 'brazier', night: false, on: false, seed: 71 });
  for (const F of forges) {
    // between the hearth's mouth and where the smith stands to tip the ember in, 0.35 m over the floor
    const m = F.H.mouth, s0 = F.stand?.tip;
    const k = s0 ? 0.7 : 0;
    F.poolAt = [lerp(m[0], s0?.x ?? m[0], k), F.y0 + 0.6, lerp(m[2], s0?.z ?? m[2], k)];
  }

  // ---- state ----
  const S = { t: 0, follow: true, tune: [], heatCols: null, lastNight: -1 };

  /** the forge's clock now: its scrub time, else the simulation time */
  const tauOf = (F) => (F.st.scrub !== null ? F.st.scrub : S.t);

  function beatsList(bt) {
    return [bt.tip, bt.pumps[0] ?? null, bt.pumps[1] ?? null, bt.pumps[2] ?? null, bt.strike];
  }
  /** the visual state of forge F at its clock tau (pure: the same tau, the same values) */
  function visOf(F, tau, out) {
    const st = F.st;
    if (st.mode === 'seq' && st.beats) {
      const bt = st.beats;
      const list = beatsList(bt);
      out.bed = stepped(list, RELIGHT.bed, tau, RELIGHT.ramp);
      out.flame = stepped(list, RELIGHT.flame, tau, RELIGHT.ramp);
      out.light = stepped(list, RELIGHT.light, tau, RELIGHT.ramp);
      let pf = 0;
      let comp = 0;
      for (const p of bt.pumps) {
        if (p === null || p === undefined) continue;
        pf = Math.max(pf, pulse(tau - p));
        comp = Math.max(comp, press(tau - p));
      }
      out.puff = pf;
      out.comp = comp;
      out.roar = bt.strike !== null ? pulse((tau - bt.strike) * 0.6) : 0;
      out.smoke = bt.strike !== null ? smoothstep(bt.strike + 0.3, bt.strike + 2.8, tau) : 0;
      // a thin pale wisp off the catching coals before the chimney draws
      out.wisp = bt.tip !== null && tau > bt.tip ? smoothstep(bt.tip + 0.3, bt.tip + 1.6, tau) * (1 - out.smoke) : 0;
      out.heat = out.bed;
    } else {
      const k = st.mode === 'lit' ? st.level : 0;
      out.bed = out.flame = out.light = out.smoke = out.heat = k;
      out.roar = 0;
      out.wisp = 0;
      // live puffs (the golem's strokes, a pull by hand on a lit forge)
      let pf = 0;
      for (const p of st.puffs) pf = Math.max(pf, pulse(tau - p));
      out.puff = pf * k;
      out.comp = 0;
    }
    return out;
  }

  /** start or replace the sequence: beats on the forge's clock */
  function startSeq(F, bt, origin) {
    F.st.mode = 'seq';
    F.st.beats = bt;
    F.st.origin = origin;
    F.st.lastTau = -1;
  }
  function canonical(base) {
    return { tip: base + RELIGHT.tip, pumps: RELIGHT.pumps.map((p) => base + p), strike: base + RELIGHT.strike, end: base + RELIGHT.end };
  }

  // ---- anvils: a ring and a burst of sparks; the notes; the tune ----
  function ring(F, k = 1, opts = {}) {
    const a = F.AN;
    const tt = opts.at ?? S.t;
    F.st.bursts.push({ t0: tt, x: a.x, y: a.top + 0.02, z: a.z, k, seed: Math.floor(tt * 31) % 997, tall: opts.by === 'relight' || opts.tall });
    if (F.st.bursts.length > 6) F.st.bursts.shift();
    if (opts.silent) return;
    const N = NOTES[F.n - 1];
    world.emit('anvil', { n: F.n, note: N.note, hz: N.hz, x: a.x, y: a.top, z: a.z, k, source: 'forges', by: opts.by || null });
    if (opts.tune) {
      S.tune.push({ n: F.n, t: S.t });
      if (S.tune.length > 5) S.tune.shift();
      const ok = S.tune.length === 5 && S.tune.every((s, i) => s.n === i + 1) && S.t - S.tune[0].t < TUNE_WINDOW;
      world.emit('tune', { notes: S.tune.map((s) => s.n), done: ok, source: 'forges' });
      if (ok) S.tune.length = 0;
    }
  }

  // ---- the smith's own moves drive the forges (forges.follow): the tip, the pulls, the strike, the slam ----
  const near = (x, z, p, r) => p && Math.hypot(x - (p[0] ?? p.x), z - (p[2] ?? p.z)) < r;
  world.on((type, e) => {
    if (!e) return;
    if (type === 'bellows' && e.forge) {
      // the golem's stroke at the giant bellows: a flare in a lit forge
      const F = byN(e.forge);
      if (F && F.st.mode === 'lit') {
        F.st.puffs.push(S.t);
        if (F.st.puffs.length > 4) F.st.puffs.shift();
      }
      return;
    }
    if (!Number.isFinite(e.x)) return;
    if (type === 'slam') {
      // a slam within reach of an anvil rings it (the forge tune)
      const reach = Math.min(e.r ?? 3.5, 2.6);
      for (const F of forges) if (near(e.x, e.z, F.AN, reach)) ring(F, 0.8, { tune: true, by: 'slam' });
      great?.slam?.(e);
      return;
    }
    if (e.kind !== 'smith' || !S.follow) return;
    if (type === 'tip') {
      for (const F of forges) {
        if (!near(e.x, e.z, F.H.mouth, 1.5)) continue;
        if (F.st.mode === 'seq' && F.st.origin === 'script') return;
        if (F.st.mode === 'lit' && F.st.level > 0.5) return;
        startSeq(F, { tip: S.t, pumps: [], strike: null, end: null }, 'smith');
        world.emit('forge', { n: F.n, what: 'tip', source: 'forges' });
        return;
      }
    } else if (type === 'pump') {
      for (const F of forges) {
        if (!near(e.x, e.z, F.B.handle, 1.8) && !near(e.x, e.z, F.B.grab, 1.8)) continue;
        if (F.st.mode === 'seq' && F.st.origin === 'smith' && F.st.beats.strike === null && F.st.beats.pumps.length < 3) {
          F.st.beats.pumps.push(S.t);
          world.emit('forge', { n: F.n, what: 'pump', k: F.st.beats.pumps.length, source: 'forges' });
        } else if (F.st.mode === 'lit') {
          F.st.puffs.push(S.t);
          if (F.st.puffs.length > 4) F.st.puffs.shift();
        }
        return;
      }
    } else if (type === 'strike') {
      for (const F of forges) {
        if (!near(e.x, e.z, F.AN, 1.1)) continue;
        ring(F, 1, { by: 'strike', tune: false, tall: F.st.mode === 'seq' && F.st.origin === 'smith' && F.st.beats?.strike === null });
        if (F.st.mode === 'seq' && F.st.origin === 'smith' && F.st.beats.strike === null && F.st.beats.tip !== null) {
          const bt = F.st.beats;
          while (bt.pumps.length < 3) bt.pumps.push(Math.max(bt.tip + 0.5, S.t - 0.6 * (3 - bt.pumps.length)));
          bt.strike = S.t;
          bt.end = S.t + (RELIGHT.end - RELIGHT.strike);
          world.emit('forge', { n: F.n, what: 'strike', source: 'forges' });
        }
        return;
      }
      great?.strike?.(e);
    }
  });

  // the buildings' windows and chimneys near a forge follow it (buildings.forgeLit)
  const litWas = forges.map(() => null);
  function tellBuildings(F) {
    const on = api.isLit(F.n);
    if (litWas[F.n - 1] === on) return;
    litWas[F.n - 1] = on;
    ctx.modules.buildings?.forgeLit?.(F.n, on);
  }

  // ---- per frame ----
  const night = () => U.uLamps.value;
  function updateForge(F, t) {
    const tau = tauOf(F);
    const st = F.st;
    const v = visOf(F, tau, F.vis);
    // scripted beats crossing (play): events and the sounds' cues; the end of the sequence
    if (st.mode === 'seq' && st.scrub === null) {
      const bt = st.beats;
      const was = st.lastTau;
      if (st.origin === 'script' && was >= 0) {
        const cross = (b) => b !== null && b !== undefined && was < b && tau >= b;
        if (cross(bt.tip)) world.emit('forge', { n: F.n, what: 'tip', source: 'forges' });
        bt.pumps.forEach((p, i) => cross(p) && world.emit('forge', { n: F.n, what: 'pump', k: i + 1, source: 'forges' }));
        if (cross(bt.strike)) {
          ring(F, 1, { by: 'relight', at: bt.strike });
          world.emit('forge', { n: F.n, what: 'strike', source: 'forges' });
        }
      }
      st.lastTau = tau;
      if (bt.end !== null && tau >= bt.end) {
        st.mode = 'lit';
        st.level = 1;
        st.beats = null;
        world.emit('forge', { n: F.n, what: 'lit', source: 'forges' });
      }
    }
    // the bellows: the smith's hands when he works this one, else the golem's (forge 2), else the sequence
    let comp = v.comp;
    const sm = ctx.modules.characters?.smith;
    if (sm && sm.pumpK > 0.01 && sm.pos && near(sm.pos.x, sm.pos.z, F.B.handle, 2.0)) comp = sm.pumpK;
    if (F.n === 2) {
      const g = ctx.modules.folk?.golem?.st;
      if (g && g.atWork && g.pumpK > 0.01) comp = (0.5 - 0.5 * Math.cos((g.pumpT % 1) * Math.PI * 2)) * g.pumpK;
    }
    v.comp = comp;
    poseBellows(F.n - 1, F.B, comp);
    // the coals: the bed's share alight
    const nShow = Math.round(v.bed * F.bed.length);
    if (nShow !== F.coalShown) {
      F.coalShown = nShow;
      for (let i = 0; i < F.bed.length; i++) {
        const p = F.bed[i];
        if (i < nShow) {
          _m.makeRotationY(i * 1.7).premultiply(_s.makeTranslation(p.x, p.y + 0.004, p.z));
          _m.multiply(_r.makeScale(p.r * 1.12, p.r * 0.95, p.r * 1.12));
          F.coalMesh.setMatrixAt(i, _m);
        } else F.coalMesh.setMatrixAt(i, ZERO);
      }
      F.coalMesh.instanceMatrix.needsUpdate = true;
    }
    const glowK = v.bed * (0.75 + 0.25 * v.flame) * (1 + 0.35 * v.puff + 0.25 * v.roar);
    F.hot.drive(glowK, v.heat, Math.max(v.puff, v.roar));
    // the light
    const li = v.light * (1 + 0.3 * v.puff + 0.35 * v.roar);
    F.light.on = li > 0.01;
    // (forge 2 burns inside the shed: a softer, shorter light, or its walls go flat cream)
    const inShed = F.n === 2 && F.stack ? 0.55 : 1;
    F.light.intensity = li * lerp(LIGHT.day, LIGHT.night, night()) * inShed;
    F.light.radius = LIGHT.radius * (0.65 + 0.35 * Math.min(1, v.light)) * (inShed < 1 ? 0.85 : 1);
  }

  /** the relight's floor pool (R2-F3): follows the forge in its sequence, steps with its pulls, eases out by its end */
  function updatePool() {
    let F = null;
    for (const G of forges) if (G.st.mode === 'seq' && G.st.beats && (!F || G.st.beats.tip > F.st.beats.tip)) F = G;
    if (!F) {
      pool.on = false;
      return;
    }
    const v = F.vis, bt = F.st.beats, tau = tauOf(F);
    // full through the strike's flare, then down to nothing as the forge's own light carries it (by the end)
    const fade = bt.strike !== null && bt.end !== null ? 1 - smoothstep(bt.strike + 1.2, bt.end, tau) : 1;
    const k = Math.min(1.2, v.light * 1.15) * (1 + 0.55 * v.puff + 0.7 * v.roar) * fade;
    pool.on = k > 0.01;
    pool.pos.set(F.poolAt[0], F.poolAt[1], F.poolAt[2]);
    pool.intensity = k * lerp(POOL.day, POOL.night, night());
    pool.radius = 3.0 + 2.2 * Math.min(1, v.light) + 0.6 * v.roar;
  }

  function drawForge(F, t) {
    const tau = tauOf(F);
    const v = F.vis;
    const fire = F.fire;
    const k = v.flame * (1 + 0.45 * v.puff + 0.4 * v.roar);
    const seed = F.n * 7.3;
    fx.hearthFire(fire.x, fire.y, fire.z, fire.W, fire.H, k, tau, seed, v.puff * 1.5);
    if (v.bed > 0.01 && v.flame < 0.2) fx.embers(fire.x, fire.y + 0.01, fire.z, 0.22, v.bed * 2.5, tau, seed);
    fx.risingEmbers(fire.x, fire.y + 0.1, fire.z, 0.35, v.flame * (0.45 + 0.8 * v.puff + 0.6 * v.roar), tau, seed + 1, 7);
    // bursts: the pumps' puffs of sparks off the bed, the anvil's rings
    const bt = F.st.mode === 'seq' ? F.st.beats : null;
    if (bt) {
      bt.pumps.forEach((p, i) => p !== null && fx.burst(tau, p + 0.05, fire.x, fire.y + 0.08, fire.z, { n: 14 + i * 6, speed: 1.4, up: 0.95, life: 0.7, seed: F.n * 11 + i, gravity: 3.5 }));
      if (bt.tip !== null) fx.burst(tau, bt.tip, F.H.mouth[0], F.H.mouth[1], F.H.mouth[2], { n: 10, speed: 0.8, up: 0.9, life: 0.6, seed: F.n * 13, gravity: 3 });
      if (bt.strike !== null && F.st.origin === 'script' && F.st.scrub !== null) {
        // a scrubbed strike: the anvil's burst from the timeline (in play the ring() list has it)
        const a = F.AN;
        fx.burst(tau, bt.strike, a.x, a.top + 0.02, a.z, { ...STRIKE, seed: F.n * 17 });
      }
    }
    for (const b of F.st.bursts) fx.burst(S.t, b.t0, b.x, b.y, b.z, b.tall ? { ...STRIKE, seed: b.seed } : { n: Math.round(26 * b.k), speed: 2.3, up: 0.6, life: 0.8, seed: b.seed });
    for (const p of F.st.puffs) fx.burst(S.t, p + 0.05, fire.x, fire.y + 0.08, fire.z, { n: 10, speed: 1.2, up: 0.95, life: 0.6, seed: Math.floor(p * 13) % 991, gravity: 3.5 });
    // smoke: the chimney once it draws; a pale wisp off the catching coals before that
    // (forge 2 in the shed: its stack is buildings', and buildings smokes it once forgeLit(2) is set)
    const ch = F.n === 5 ? F.stackTop : F.stack || F.H.chimney;
    // (look round 1, F5: a lit forge reads by day: a thick plume of dark coal smoke, the hood's lip lit, sparks off
    // the anvil every few seconds)
    // (forge 2's stack is buildings' and they smoke it; at night its foot is lit from below by the fire: a few warm
    // puffs at the stack's mouth, under their plume; R2-F3)
    if (F.stack && night() > 0.3 && v.smoke > 0.05) fx.chimneySmoke(F.stack[0], F.stack[1], F.stack[2], v.smoke * night(), tau, seed + 4, { rate: 3.2, life: 1.3, rise: 0.55, size: 0.22, grow: 0.12, warm: 1, lit: Math.min(1, v.flame) * (0.6 + 0.4 * Math.max(v.puff, v.roar)) });
    if (!F.stack) fx.chimneySmoke(ch[0], ch[1], ch[2], v.smoke, tau, seed + 3, { rate: F.n === 5 ? 6.5 : 5.5, size: F.n === 5 ? 0.3 : 0.24, grow: F.n === 5 ? 0.6 : 0.5, warm: night(), lit: night() * Math.min(1, v.flame) * (0.45 + 0.55 * Math.max(v.puff, v.roar)) });
    if (F.st.mode === 'lit' && v.flame > 0.5) {
      // someone keeps the iron going: a small shower off the anvil about every four seconds
      const P = 3.6 + 1.4 * h3(F.n, 2, 9);
      const m = Math.floor(S.t / P);
      const a = F.AN;
      for (const q of [m - 1, m]) fx.burst(S.t, q * P + P * 0.6 * h3(q, F.n, 4), a.x, a.top + 0.02, a.z, { n: 12, speed: 1.7, up: 0.65, life: 0.6, seed: (q * 7 + F.n * 13) % 997 });
    }
    if (v.wisp > 0.01) fx.steam(fire.x, fire.y + 0.1, fire.z, 0.12, v.wisp * 0.8, tau, seed + 5);
    // the forges' own extras
    if (F.n === 5 && v.flame > 0.05) {
      const s = F.stackTop;
      fx.hearthFire(s[0], s[1], s[2], 6, 5, v.flame * 0.7 * (1 + 0.5 * v.roar), tau, seed + 9);
      fx.risingEmbers(s[0], s[1], s[2], 0.6, v.flame * 0.8, tau, seed + 11, 5);
    }
    if (F.n === 4 && v.flame > 0.05) {
      const k4 = F.kiln.crucible;
      fx.risingEmbers(k4[0], k4[1], k4[2], 0.15, v.flame * 0.25, tau, seed + 13, 3);
      fx.chimneySmoke(F.kiln.top[0], F.kiln.top[1], F.kiln.top[2], v.smoke * 0.6, tau, seed + 15, { rate: 2.5, size: 0.12, grow: 0.22 });
    }
    if (F.T) {
      // steam: the quench vat at the Quench Forge steams hard and hisses now and then; the others breathe a little
      const T = F.T;
      if (F.n === 3) {
        const hiss = F.hiss || (F.hiss = []);
        hiss.length = 0;
        if (bt && bt.strike !== null) hiss.push(bt.strike + 1.1);
        if (v.smoke > 0.5) {
          const m = Math.floor(tau / 13);
          for (const q of [m - 1, m]) hiss.push(q * 13 + 2 + 6 * h3(q, 3, 1));
        }
        fx.steam(T.x, T.y, T.z, T.r * 0.8, 0.25 + 0.55 * v.smoke, tau, 31, hiss);
      } else if (v.smoke > 0.3) fx.steam(T.x, T.y, T.z, T.r * 0.7, 0.12 * v.smoke, tau, F.n * 5);
    }
  }

  function heatColumns() {
    if (S.heatCols || !ctx.modules.sky?.heat?.column) return;
    S.heatCols = forges.map((F) => {
      const ch = F.n === 5 ? F.stackTop : F.stack || F.H.chimney;
      return ctx.modules.sky.heat.column({ x: ch[0], y: ch[1], z: ch[2], r: F.n === 5 ? 0.8 : 0.45, h: 2.6, k: 0 });
    });
  }

  // ---- the API ----
  const api = {
    RELIGHT,
    NOTES,
    list: forges,
    /** follow the smith's own moves at a forge (his 'tip', 'pump' and 'strike' events drive the relight) */
    get follow() {
      return S.follow;
    },
    set follow(v) {
      S.follow = !!v;
    },
    /**
     * play forge n's relight from now (n 1..5): o.from (seconds into it, default 0), o.times ({ tip, pumps, strike,
     * end } seconds from the start, to match the smith's real moments). Returns its length (s).
     */
    relight(n, o = {}) {
      const F = byN(n);
      if (!F) return 0;
      const base = S.t - (o.from ?? 0);
      const T = { ...RELIGHT, ...(o.times || {}) };
      startSeq(F, { tip: base + T.tip, pumps: T.pumps.map((p) => base + p), strike: base + T.strike, end: base + T.end }, 'script');
      F.st.scrub = null;
      F.st.lastTau = S.t;
      return T.end;
    },
    /** jump forge n to a state: level 0 (cold) .. 1 (roaring); no sequence, no events */
    setLit(n, level = 1) {
      const F = byN(n);
      if (!F) return false;
      const k = clamp(+level || 0);
      F.st.mode = k > 0 ? 'lit' : 'cold';
      F.st.level = k;
      F.st.beats = null;
      F.st.scrub = null;
      F.st.puffs.length = 0;
      F.st.bursts.length = 0;
      F.coalShown = -1;
      return true;
    },
    /** scrub forge n's relight: hold it at T seconds in (0..RELIGHT.end); at(n, null) lets go (back to its last state) */
    at(n, T) {
      const F = byN(n);
      if (!F) return false;
      if (T === null || T === undefined) {
        F.st.scrub = null;
        if (F.st.mode === 'seq' && F.st.origin === 'script' && F.st.beats?.held) api.setLit(n, F.st.beats.heldLevel ?? 0);
        return true;
      }
      const prev = F.st.mode === 'lit' ? F.st.level : 0;
      startSeq(F, { ...canonical(0), held: true, heldLevel: prev }, 'script');
      F.st.scrub = Math.max(0, T);
      return true;
    },
    /** strike forge n's anvil: a ring (world 'anvil' { n, note, hz }) and a burst of sparks; o.tune counts it for the tune */
    anvil(n, k = 1, o = {}) {
      const F = byN(n);
      if (!F) return false;
      ring(F, k, { tune: o.tune ?? true, by: o.by || 'call' });
      return true;
    },
    /** is forge n lit (or past its strike)? */
    isLit(n) {
      const F = byN(n);
      if (!F) return false;
      if (F.st.mode === 'lit') return F.st.level > 0.5;
      return F.st.mode === 'seq' && F.st.beats?.strike !== null && tauOf(F) >= F.st.beats.strike;
    },
    litCount: () => forges.filter((F) => api.isLit(F.n)).length,
    /** forge n's state: { mode, level, origin, tau, vis } */
    state(n) {
      const F = byN(n);
      if (!F) return null;
      return { n: F.n, mode: F.st.mode, level: F.st.level, origin: F.st.origin, tau: tauOf(F), beats: F.st.beats, vis: { ...F.vis } };
    },
    /** every forge cold, the Great Forge shut, mural 7 hidden, the hammer pieces back (the HUD's Reset the forges) */
    reset() {
      for (const F of forges) api.setLit(F.n, 0);
      great?.reset?.();
      murals?.showMural7?.(false);
      hammer?.reset?.();
      S.tune.length = 0;
      return true;
    },
    // the Great Forge
    finale: (t, o) => great.finale(t, o),
    reforge: (t, o) => great.reforge(t, o),
    great,
    // the murals
    murals: murals.list,
    showMural7: (on = true) => murals.showMural7(on),
    muralImage: (i, scale) => murals.image(i, scale),
    // the hammer
    hammerPiece: (name) => hammer.piece(name),
    greatHammer: (o) => hammer.greatHammer(o),
    hammer,
    /** triangles and draw calls this module adds */
    stats() {
      let tris = 0, draws = 0;
      scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints) || !/^forges/.test(o.name)) return;
        draws++;
        const g = o.geometry;
        const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        tris += o.isInstancedMesh ? n * o.count : o.isPoints ? 0 : n;
      });
      return { triangles: Math.round(tris), draws, lights: forges.length + (great?.lights || 0), particles: { flames: fx.nF, sparks: fx.nS, smoke: fx.nM } };
    },
  };

  // the anchors other modules read (folk-places.js's shape: forges[i] { id, x, z, y, anvil, hearth, chimney, coal })
  api.forges = forges.map((F) => ({
    id: F.n, n: F.n, name: F.name, x: F.site.x, z: F.site.z, y: F.y0,
    anvil: { x: F.AN.x, y: F.AN.y, z: F.AN.z, ry: F.AN.ry, top: F.AN.top },
    hearth: { ...F.H.hearth },
    mouth: { x: F.H.mouth[0], y: F.H.mouth[1], z: F.H.mouth[2] },
    chimney: (() => { const c = F.n === 5 ? F.stackTop : F.stack || F.H.chimney; return { x: c[0], y: c[1], z: c[2] }; })(),
    coal: { x: F.fire.x, y: F.fire.y, z: F.fire.z },
    lever: { x: F.B.handle[0], y: F.B.handle[1], z: F.B.handle[2] },
    tub: F.T ? { x: F.T.x, y: F.T.y, z: F.T.z, r: F.T.r } : null,
    stand: F.stand,
    light: F.light,
  }));
  const F2 = byN(2);
  api.anchors = {
    forges: api.forges,
    bellows: { x: F2.B.hinge[0], y: F2.B.hinge[1], z: F2.B.hinge[2], ry: F2.site.ry },
    bellowsHandle: F2.golem.work,
    coal: forges.map((F) => ({ x: F.fire.x, y: F.fire.y, z: F.fire.z })),
    chimneys: api.forges.map((f) => f.chimney),
    greatForge: great?.anchors || null,
    murals: murals.anchors,
    hammer: hammer.anchors,
  };

  // ---- shadow merges (look round 2, docs/forge/perf.md): a site's static meshes draw one material each in the world
  // pass, but in the shadow pass every plain material only writes depth, so each static site (the five forges, the
  // Great Forge's masonry, each mural and its glow, the mine's fixed beam) casts from one position-only mesh (per 32 m
  // cell and face side) instead of one per material: the same triangles and the same depth, the same picture. The
  // moving parts (the door, the bellows arms, the bellows, the hammer's pieces) keep their own. Not with ?perf=0 or
  // ?perfoff=cells (A/B checks), nor ?perfoff=fshadow (this alone).
  const shadowMerged = [];
  if (!ctx.perfOff && !ctx.perfSkip?.has('cells') && !ctx.perfSkip?.has('fshadow')) {
    for (const m of murals.list) {
      // the glow rides in its mural's group (both hide and show together: mural 7), so it joins the mural's merge
      if (m.glowGroup && m.group && m.glowGroup.parent !== m.group) m.group.add(m.glowGroup);
    }
    for (const o of [...scene.children]) {
      if (!/^forges:(forge\d|great|mural\d|hammer:beamFixed)$/.test(o.name)) continue;
      const r = shadowMergeGroup(o, { cell: 4096 });
      shadowMerged.push([o.name, r.sources, r.draws]);
    }
  }

  if (typeof window !== 'undefined' && window.__forge) window.__forge.forges = api;
  console.info(`[forge] forges: ${Math.round(performance.now() - t0)} ms; shadow merges ${JSON.stringify(shadowMerged)}`);

  return {
    ...api,
    update(dt, t) {
      S.t = t;
      heatColumns();
      for (const F of forges) {
        updateForge(F, t);
        tellBuildings(F);
      }
      updatePool();
      for (const m of [...bel.top, ...bel.leather, ...bel.lever]) m.instanceMatrix.needsUpdate = true;
      great.update(dt, t);
      great.bellows.forEach((B, i) => poseBellows(forges.length + i, B, B.comp));
      if (!S.belBound) {
        S.belBound = true;
        for (const m of [...bel.top, ...bel.leather, ...bel.lever]) {
          m.computeBoundingSphere();
          m.boundingSphere.radius += 1.5;
          m.frustumCulled = true;
        }
      }
      murals?.update?.(dt, t, forges);
      hammer?.update?.(dt, t);
      if (S.heatCols) forges.forEach((F, i) => (S.heatCols[i].k = 0.65 * F.vis.smoke));
    },
    post() {
      fx.begin();
      for (const F of forges) drawForge(F, S.t);
      great?.draw?.(fx, S.t);
      hammer?.draw?.(fx, S.t);
      fx.end();
    },
  };
}
