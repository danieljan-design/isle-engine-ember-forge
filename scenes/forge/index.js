import * as L from './layout.js';
import { lodSwitch, cellStats } from '../../engine/cells.js';
import { perfPass } from './perf.js';

// Ember Forge, world four (docs/forge/DESIGN.md): a forge town inside a sleeping volcano on a floating island above
// the cloud sea, on the engine's island profile (sun, moon, weather, the cloud sea), the Crypt's light path. This file
// only wires the modules together; the plan is layout.js.
//
// forges.js is the five forges, the Great Forge and the murals; props.js the town's dressing.
//
// Each module exports build(ctx) and may return { update(dt, t), post(post, env), ... }. Modules build in MODULES'
// order; a later one reads an earlier one's return value from ctx.modules.<name> (check it exists). Only modules
// whose file exists are loaded (the dev server lists the folder, so a module not written yet costs no 404), and one
// that throws is logged and skipped, so one broken part never takes the volcano down.
//
//   ?only=terrain,sky     build only those modules        ?skip=life     build all but those
//   ?season=2             start in that season (spring, 0, "Stirring", is the default here)
//
// window.__forge = { layout, modules } (capture hooks: each module hangs its own on it as __forge.<module>).
// Characters (characters.js, the smith) returns { controls, hud? }; app.js uses the controls instead of its free
// camera. The HUD config is hud.js (forgeHud(ctx), or a default export / `hud` object) when that file exists, else the
// characters module's, else the place card from the plan.

export const MODULES = ['terrain', 'lava', 'flora', 'buildings', 'props', 'forges', 'life', 'folk', 'sky', 'characters', 'quest', 'eggs', 'sound'];

const PLAY_PPU = 13;

/** which files exist in this folder: the dev server's folder listing (no 404s); elsewhere null (try them all) */
async function listing() {
  if (typeof location === 'undefined' || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return null;
  try {
    const r = await fetch(new URL('./', import.meta.url), { cache: 'no-store' });
    if (!r.ok) return null;
    const html = await r.text();
    if (!/href="index\.js"/.test(html)) return null;
    return new Set([...html.matchAll(/href="([^"?#/]+\.js)"/g)].map((m) => m[1]));
  } catch {
    return null;
  }
}

export async function build(ctx) {
  const { world, params, rig, env, engine } = ctx;
  const t0 = performance.now();

  // the forge profile (the island's sun, moon, weather and cloud sea, plus the forge's hours, weathers, mood, lava
  // heat, ash cover and heat shimmer: docs/forge/notes/engine-ready.md), set first so nothing left over from a lab
  // carries in; spring ("Stirring") by default; the Crypt's light path (48 lights in every material's loop)
  // perf (docs/forge/perf.md): ?perf=0 builds the world as it was before the Nov 30 speed pass (A/B renders)
  ctx.perfOff = params?.get('perf') === '0';
  // (single parts off, for checks: ?perfoff=cull,proxy,cells)
  ctx.perfSkip = new Set((params?.get('perfoff') || '').split(','));
  env.setProfile?.('forge', { engine });
  if (!params?.has('season')) env.setSeason(0, true);
  engine.setLightCap?.(48);
  // perf (docs/forge/perf.md): casters whose shadow cannot land in view leave the shadow pass (the underside's keels
  // reach about y -45, the cloud sea's landing grid -60)
  engine.shadowCull = ctx.perfOff || ctx.perfSkip.has('cull') ? null : { floor: -60, margin: 1.5 };

  ctx.layout = L;
  world.bounds = L.BOUNDS;
  world.heightAt = L.height;
  // surfaces first (the bridges, stairs, decks a module adds), then the plan's ground
  world.surfaceAt = (x, z) => {
    for (const b of L.BRIDGES) if (b.heightAt(x, z) !== null) return b.kind === 'iron' ? 'iron' : 'stone';
    if (L.stairAt(x, z) !== null) return 'stone';
    if (world.onSurface(x, z)) return 'wood';
    return L.surfaceAt(x, z);
  };
  world.walkable = (x, z) => world.onSurface(x, z) || L.walkable(x, z);
  // the bridges' decks are walkable from the start (their meshes are other modules'; these are their surfaces)
  world.addSurface(L.bridgeAt);

  const files = await listing();
  const only = params?.get('only')?.split(',').map((s) => s.trim()).filter(Boolean);
  const skip = params?.get('skip')?.split(',').map((s) => s.trim()) || [];
  const apis = [];
  ctx.modules = {};
  // the capture hooks' home: every module hangs its own on window.__forge.<module>
  const hooks = { layout: L, modules: ctx.modules };
  if (typeof window !== 'undefined') window.__forge = hooks;
  ctx.forge = hooks;
  for (const name of MODULES) {
    if ((only && !only.includes(name)) || skip.includes(name)) continue;
    if (files && !files.has(`${name}.js`)) continue; // not written yet
    const t1 = performance.now();
    // perf (Nov 30): every scene child a module adds is tagged with its name (userData.module), so a profiler can
    // hide or count one module at a time (docs/forge/perf.md)
    const had = new Set(ctx.scene?.children || []);
    try {
      const mod = await import(`./${name}.js`);
      if (typeof mod.build !== 'function') throw new Error(`${name}.js has no build(ctx) export`);
      const api = (await mod.build(ctx)) || {};
      api.name = name;
      apis.push(api);
      ctx.modules[name] = api;
      console.info(`[forge] ${name}: ${Math.round(performance.now() - t1)} ms`);
    } catch (e) {
      console.error(`[forge] module "${name}" failed:`, e);
    }
    for (const o of ctx.scene?.children || []) if (!had.has(o) && !o.userData.module) o.userData.module = name;
  }

  // perf: the shadow cull's ground grid (the lowest drawn ground per 2 m cell; off the land, and on cells the rim
  // cuts, -Infinity: no stop there), so a shadow ray stops where it goes under the rock
  if (engine.shadowCull) {
    const t2 = performance.now();
    const hAt = ctx.modules.terrain?.heightAt || L.height;
    const B = L.BOUNDS, step = 2;
    const nx = Math.ceil((B.x1 - B.x0) / step), nz = Math.ceil((B.z1 - B.z0) / step);
    const data = new Float32Array(nx * nz).fill(-Infinity);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = B.x0 + i * step, z = B.z0 + j * step;
      if (L.edgeDist(x + step / 2, z + step / 2) < step * 1.5) continue;
      let m = Infinity;
      for (let b = 0; b <= 2; b++) for (let a = 0; a <= 2; a++) m = Math.min(m, hAt(x + a * step / 2, z + b * step / 2));
      data[j * nx + i] = m;
    }
    engine.shadowCull.ground = {
      step,
      at(x, z) {
        const i = Math.floor((x - B.x0) / step), j = Math.floor((z - B.z0) / step);
        return i < 0 || j < 0 || i >= nx || j >= nz ? -Infinity : data[j * nx + i];
      },
    };
    console.info(`[forge] shadow ground grid ${nx} x ${nz} in ${Math.round(performance.now() - t2)} ms`);
  }

  // perf: each module's culling cells, splits and far-zoom merges (scenes/forge/perf.js)
  if (!ctx.perfOff && !ctx.perfSkip.has('cells')) {
    const t3 = performance.now();
    try {
      const r = perfPass(ctx);
      console.info(`[forge] perf: ${r.n} far merges; shadow merges ${JSON.stringify(r.shadow)}`);
    } catch (e) {
      console.error('[forge] perf pass failed:', e);
    }
    console.info(`[forge] perf pass ${Math.round(performance.now() - t3)} ms ${JSON.stringify(cellStats())}`);
  }

  // the camera at the spawn, at the play zoom, from the south-east
  const s = L.SITES.spawn;
  rig.goal.target.set(s.x, L.height(s.x, s.z) + 0.9, s.z);
  rig.goal.ppu = PLAY_PPU;
  rig.goal.azimuth = 45;
  rig.cut();

  const hud = await hudConfig(ctx, files);
  console.info(`[forge] built in ${Math.round(performance.now() - t0)} ms (${apis.map((a) => a.name).join(', ') || 'no modules'})`);

  return {
    modules: apis,
    layout: L, // the plan, read only (the HUD's place card names the areas from L.placeAt)
    controls: ctx.modules.characters?.controls || null,
    hud,
    update(dt, t) {
      for (const a of apis) {
        try {
          a.update?.(dt, t);
        } catch (e) {
          if (!a._failed) console.error(`[forge] module "${a.name}" update failed:`, e);
          a._failed = true;
        }
      }
    },
    post(post, envr) {
      // the far-zoom merges (engine/cells.js): the whole meshes below their zoom, the cells above
      lodSwitch(rig.ppu);
      for (const a of apis) a.post?.(post, envr);
    },
  };
}

/**
 * The scene's HUD config (ui/hud-config.js lays it over the island's). Hook: hud.js in this folder exporting
 * forgeHud(ctx) (or a default export / `hud` object) wins when it exists; else the characters module's `hud`; else
 * the place card from the plan only.
 */
async function hudConfig(ctx, files) {
  if (!files || files.has('hud.js')) {
    try {
      const m = await import('./hud.js');
      const f = m.forgeHud || m.default || m.hud;
      const cfg = typeof f === 'function' ? f(ctx) : f;
      if (cfg) return cfg;
    } catch (e) {
      if (files) console.error('[forge] hud.js failed:', e);
    }
  }
  if (ctx.modules.characters?.hud) return ctx.modules.characters.hud;
  if (ctx.hud) return ctx.hud;
  return { place: { at: (x, z) => L.placeAt(x, z), far: 'Ember Forge' } };
}
