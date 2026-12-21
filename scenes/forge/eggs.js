import { makeKit, countTris } from './eggs-kit.js';
import { lavaDuck, marshmallow, tortoiseDream } from './eggs-lake.js';

// Ember Forge's eighteen Easter eggs (docs/forge/DESIGN.md section 8, notes: docs/forge/eggs.md). Each is found once
// (world.addEgg / findEgg; the HUD counts world.eggs and shows each egg's hint in its clue box), remembered in
// localStorage ('isle.forge.eggs') and restored quietly on load, like Homestead's. Every egg has a small moment
// that reads in a video, run on its own clock from the simulation time, so the capture tool can film it:
//
//   eggs-kit.js    ramps, materials, the immediate-mode effects (sparks, drops, puffs), the found list, helpers
//   eggs-lake.js   1 the lava duck, 2 the marshmallow, 8 the tortoise's dream
//   eggs-cross.js  3 the melting snowman, 4 the skeleton's sauna, 5 the yeti's mitten (the other worlds' nods)
//   eggs-town.js   6 the forge cat's roll, 7 the forge tune, 9 the hammer's crater, 10 the golden ember,
//                  11 the midnight smoke ring, 12 the Old Smith's lantern
//   eggs-low.js    the Lowlands (DESIGN 12): 13 the geyser hat, 14 the obsidian mirror, 15 the cinderling birthday,
//                  16 the message in a bottle, 17 the harbour lighthouse, 18 the wyrm egg
//
// window.__forge.eggs (and ctx.modules.eggs):
//   list                    [{ n, id, name, hint, where, how }]
//   trigger(n)              play egg n's moment now, as if found in play (it counts as found at its beat); the smith
//                           takes part when he stands within a few metres
//   at(n, t)                hold egg n's moment at t seconds (a still: the prop, its effects and the smith's pose);
//                           release(n) lets it go. The dream (8) starts the lava's bubbles t seconds ago
//   go(n, { ppu, az, setup })   put the smith where egg n is played and frame it (setup: the hour and weather it needs)
//   found()                 the numbers found so far; found(n) true / false; find(n) marks one found
//   reset()                 nothing found, every prop back as it was (the lantern off the smith's chain)
//   egg(n), stats()
// World events for the sound module: 'eggs' { id, kind, x, y, z } (kind: squeak, plop, roast, fire, puff, glint,
// boop, boing, clack, swing, drop, thud, chime, note, tune, dream, pop, ring, catch, light). docs/forge/eggs.md.

const BUILDERS = [lavaDuck, marshmallow, tortoiseDream];
const LATE = [
  ['./eggs-cross.js', ['snowman', 'sauna', 'mitten']],
  ['./eggs-town.js', ['catRoll', 'forgeTune', 'hammerCrater', 'goldenEmber', 'smokeRing', 'lostLantern']],
  ['./eggs-low.js', ['geyserHat', 'obsidianMirror', 'cinderBirthday', 'bottle', 'lighthouse', 'wyrmEgg']],
];

export async function build(ctx) {
  const t0 = performance.now();
  const { world } = ctx;
  if (!ctx.layout?.SITES) throw new Error('[eggs] needs the plan (ctx.layout)');
  const K = makeKit(ctx);
  const fns = [...BUILDERS];
  for (const [file, names] of LATE) {
    try {
      const mod = await import(file);
      for (const n of names) if (typeof mod[n] === 'function') fns.push(mod[n]);
    } catch (e) {
      console.error(`[eggs] ${file} failed:`, e);
    }
  }
  const list = [];
  const sc = ctx.scene;
  const n0 = sc?.children?.length ?? 0;
  for (const fn of fns) {
    try {
      const e = await fn(K);
      if (!e) {
        console.warn(`[eggs] ${fn.name}: skipped (what it hangs on is missing)`);
        continue;
      }
      list.push(e);
    } catch (err) {
      console.error(`[eggs] ${fn.name} failed:`, err);
    }
  }
  // (look round 1, V1) every scene root this module added carries its prefix, so captures and the frame-cost tools can
  // sort them: the Crypt's skeleton, its skull and its candle's flame come in with their own names, the marshmallow's
  // holder without one
  if (sc?.children) {
    for (let i = n0; i < sc.children.length; i++) {
      const o = sc.children[i];
      if ((o.name || '').startsWith('eggs:')) continue;
      o.name = o.name ? `eggs:${o.name.replace(/^wick:/, '')}` : `eggs:${o.children[0]?.name?.replace(/^eggs:/, '') || o.type.toLowerCase()}-holder`;
    }
  }
  list.sort((a, b) => a.n - b.n);
  for (const e of list) world.addEgg({ id: e.id, name: e.name, hint: e.hint, n: e.n });
  K.restore();
  for (const e of list) if (K.isFound(e.id)) safe(e, 'restore');
  const byN = new Map(list.map((e) => [e.n, e]));
  console.info(`[eggs] ${list.length} eggs in ${Math.round(performance.now() - t0)} ms`);

  function safe(e, fn, ...a) {
    try {
      return e[fn]?.(...a);
    } catch (err) {
      console.error(`[eggs] ${e.id}.${fn} failed:`, err);
      e[fn] = null;
      return undefined;
    }
  }
  const get = (n) => byN.get(Number(n)) || list.find((e) => e.id === n) || null;

  const api = {
    list: list.map(({ n, id, name, hint, where, how }) => ({ n, id, name, hint, where, how })),
    egg: get,
    trigger(n, o = {}) {
      const e = get(n);
      if (!e) return false;
      safe(e, 'release');
      safe(e, 'play', o.actor ?? null, o);
      return true;
    },
    at(n, t = 0) {
      const e = get(n);
      if (!e) return false;
      safe(e, 'at', t);
      return true;
    },
    release(n) {
      for (const e of n === undefined ? list : [get(n)].filter(Boolean)) safe(e, 'release');
      K.smith?.release?.();
      return true;
    },
    found(n) {
      if (n === undefined) return list.filter((e) => K.isFound(e.id)).map((e) => e.n);
      const e = get(n);
      return !!e && K.isFound(e.id);
    },
    find(n) {
      const e = get(n);
      if (!e) return false;
      K.found(e.id);
      safe(e, 'restore');
      return true;
    },
    reset() {
      K.resetSaved();
      for (const e of list) safe(e, 'reset');
      return true;
    },
    /** stand the smith where egg n is played, facing it, and frame the camera on it */
    go(n, o = {}) {
      const e = get(n);
      if (!e) return false;
      const C = window.__forge?.characters;
      if (o.setup !== false && e.setup) window.__isle?.set?.({ ...e.setup, keepMode: true });
      const a = e.anchor;
      // the egg's own stand spots (the first that is free), else a free spot near it
      const s = a && e.free !== false ? K.standNear([e.stand, ...(e.stands || [])], a, e.standY ?? null) : e.stand;
      if (C && s) {
        const yaw = a && (a.x !== s.x || a.z !== s.z) ? (Math.atan2(a.x - s.x, a.z - s.z) * 180) / Math.PI : 0;
        C.place(s.x, s.z, yaw);
        const k = o.mix ?? e.view?.mix ?? 0.6;
        C.cam({ ppu: o.ppu ?? e.view?.ppu ?? 22, az: o.az ?? e.view?.az ?? 45, follow: o.follow ?? e.view?.follow ?? true, dx: o.dx ?? e.view?.dx ?? ((a?.x ?? s.x) - s.x) * k, dz: o.dz ?? e.view?.dz ?? ((a?.z ?? s.z) - s.z) * k, dy: o.dy ?? e.view?.dy });
      } else if (a) window.__isle?.set?.({ x: a.x, z: a.z, ppu: o.ppu ?? e.view?.ppu ?? 22, az: o.az ?? e.view?.az ?? 45 });
      return true;
    },
    stats() {
      let tris = 0, calls = 0;
      const seen = new Set();
      for (const e of list) {
        for (const r of [e.root, ...(e.roots || [])]) {
          if (!r || seen.has(r)) continue;
          seen.add(r);
          const s = countTris(r);
          tris += s.tris;
          calls += s.calls;
        }
      }
      const fx = K.fx;
      return { eggs: list.length, tris, calls, particles: { glow: fx.ng, lit: fx.nl, puffs: fx.np }, fxCalls: [fx.ng, fx.nl, fx.np].filter((x) => x > 0).length };
    },
    K,
  };
  if (typeof window !== 'undefined') {
    window.__forge = window.__forge || {};
    window.__forge.eggs = api;
  }

  return {
    ...api,
    update(dt, t) {
      K.tick(dt);
      for (const e of list) if (e.update) safe(e, 'update', dt, t);
    },
    post() {
      const fx = K.fx;
      fx.begin();
      fx.tint(K.night());
      const t = K.t;
      for (const e of list) {
        if (e.cull) safe(e, 'cull');
        if (e.draw) safe(e, 'draw', ctx.app?.time ?? t);
      }
      fx.end();
    },
  };
}
