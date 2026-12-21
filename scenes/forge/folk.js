import { defineFolkRamps, Conditions, SmithWatch, Fx, COL, inView, clamp } from './folk-kit.js';
import { folkPlaces } from './folk-places.js';
import { buildTortoise } from './folk-tortoise.js';
import { buildSprites } from './folk-sprites.js';
import { buildGolem } from './folk-golem.js';
import { buildCrabs } from './folk-crabs.js';
import { buildBeetles } from './folk-beetles.js';
import { buildMoths } from './folk-moths.js';
import { buildCat } from './folk-cat.js';
import { buildGhost } from './folk-ghost.js';
import { buildCinderlings } from './folk-cinderlings.js';
import { buildAshbacks } from './folk-ashbacks.js';

// Ember Forge's folk (docs/forge/DESIGN.md section 4, docs/forge/folk.md): the characters with a part in the story.
// This file wires them: ramps, the hour and weather gates, the smith watch, the shared smoke and sparks, the places
// table, every folk's system and the API the story (quest.js) drives. window.__forge.folk for the capture tool.
//
//   folk.wake(n)        forge n (1..5) was just lit: its folk come out (1 the soot sprites pop out, 2 the bellows
//                       golem wakes, 3 the kettle crabs surface, 4 the lantern moths fly to the lamps, 5 the ember
//                       beetles warm up; every forge: the cat moves her bed to its anvil, the sprites gather there)
//   folk.lightAll()     every forge's folk out at once, no moments (a still, a saved game loaded)
//   folk.sleepAll()     the reset: everyone back to hiding and sleeping, the tortoise in the lava
//   folk.finale(t, o)   the finale's beats at t seconds (deterministic; null ends it): see FINALE below
//   folk.tortoise       sleep() stir() wake() walkTo(x, z) walkToForge() lie() pet() scrub(t) pose(name, phase)

/** the finale's beats, in seconds from the finale's start (the quest's strike on the great anvil) */
export const FINALE = {
  sprites: 1.5, // the soot sprites run to the great anvil and dance a ring round it (from here on)
  lamps: [4, 11], // the moths light every lamp of the Lantern Row, one after another
  tortoise: 2.5, // the Hearth Tortoise wakes in the lake (then walks: about 9.5 s waking, then his route at 1 m/s)
  ghost: 12.5, // the Old Smith's ghost forms in the sparks, looks at the smith, nods and drifts up (6.6 s)
  end: 20,
};

export async function build(ctx) {
  defineFolkRamps();
  const { world, rig, env, scene } = ctx;
  const cond = new Conditions(env);
  const fx = new Fx(scene);
  const K = { ctx, world, rig, env, scene, modules: ctx.modules || {}, cond, fx, COL };
  K.smith = new SmithWatch(K);
  const places = folkPlaces(ctx);
  K.places = places;

  const lit = new Set();
  K.lit = lit;
  K.lastLit = 0;
  K.time = 0;
  const tortoise = buildTortoise(K, places);
  const sprites = buildSprites(K, places);
  const golem = buildGolem(K, places);
  const crabs = buildCrabs(K, places);
  const beetles = buildBeetles(K, places);
  const moths = buildMoths(K, places);
  const cat = buildCat(K, places);
  const ghost = buildGhost(K, places);
  // the Lowlands' ember creatures (DESIGN 12)
  const cinderlings = buildCinderlings(K, { emberVents: [], geysers: [], ...places });
  const ashbacks = buildAshbacks(K, { herdRoutes: [], ...places });
  const systems = [tortoise, sprites, golem, crabs, beetles, moths, cat, ghost, cinderlings, ashbacks];
  const NAMES = ['tortoise', 'sprites', 'golem', 'crabs', 'beetles', 'moths', 'cat', 'ghost', 'cinderlings', 'ashbacks'];
  // per-system CPU time (ms, eased), only measured while timing is on (__forge.folk.timing(true))
  const tm = { on: false, upd: new Float64Array(systems.length), draw: new Float64Array(systems.length), fx: 0 };
  const fin = { t: null };

  const api = {
    places,
    lit,
    FINALE,
    tortoise: tortoise.api,
    sprites: sprites.api,
    golem: golem.api,
    crabs: crabs.api,
    beetles: beetles.api,
    moths: moths.api,
    cat: cat.api,
    ghost: ghost.api,
    cinderlings: cinderlings.api,
    ashbacks: ashbacks.api,
    /** forge n (1..5) has just been lit: its folk come out, with a little moment */
    wake(n) {
      if (!(n >= 1 && n <= 5)) return false;
      lit.add(n);
      K.lastLit = n;
      sprites.api.wake(n);
      if (n === 2) (inView(rig, golem.api.st.x, golem.api.st.z, 4) ? golem.api.wake() : golem.api.awakeNow());
      if (n === 3) crabs.api.wake();
      if (n === 4) moths.api.wake();
      if (n === 5) beetles.api.wake();
      world.emit('folk', { what: 'wake', forge: n, source: 'folk' });
      return true;
    },
    /** every forge in `ids` (default all five) lit at once, the folk out with no moments (a still, a loaded save) */
    lightAll(ids = [1, 2, 3, 4, 5]) {
      for (const n of ids) {
        lit.add(n);
        K.lastLit = n;
      }
      sprites.api.outNow();
      if (lit.has(2)) golem.api.awakeNow();
      if (lit.has(3)) crabs.api.outNow();
      if (lit.has(4)) moths.api.litNow();
      if (lit.has(5)) beetles.api.warmNow();
      cat.api.home();
      return true;
    },
    /** the reset: every folk back to hiding and sleeping, the tortoise in the lava */
    sleepAll() {
      lit.clear();
      K.lastLit = 0;
      fin.t = null;
      tortoise.api.release();
      tortoise.api.sleep();
      sprites.api.dance(null);
      sprites.api.hideAll();
      golem.api.sleep();
      crabs.api.hideAll();
      beetles.api.coldAll();
      moths.api.finale(null);
      moths.api.sleepAll();
      cat.api.home();
      ghost.api.hide();
      return true;
    },
    /**
     * the finale at t seconds from its start (deterministic: the same t, the same frame; call it every frame of the
     * finale, or once for a still). o: { smith: { x, z } (who the ghost nods to; default the smith played), ghost:
     * { x, z } (default the plan's spot) }. finale(null) ends it: the sprites go back to their forges, the tortoise
     * walks on by himself (or lies down if he got there), the ghost is gone, the lamps stay lit.
     */
    finale(t, o = {}) {
      if (t === null || t === undefined) {
        if (fin.t !== null) {
          sprites.api.dance(null);
          moths.api.finale(null);
          ghost.api.hide();
          tortoise.api.goOn();
        }
        fin.t = null;
        return null;
      }
      fin.t = t;
      // the sprites: out (if they were not) and dancing round the great anvil
      if (t >= FINALE.sprites) sprites.api.dance(t - FINALE.sprites, places.greatForge);
      else sprites.api.dance(null);
      // the moths light the lamps in a wave
      moths.api.finale(t, FINALE.lamps[0], FINALE.lamps[1]);
      // the tortoise: asleep until his beat, then the scripted wake and walk
      tortoise.api.scrub(Math.max(0, t - FINALE.tortoise));
      // the ghost
      const gt = t - FINALE.ghost;
      if (gt >= 0 && gt <= ghost.api.length + 0.3) ghost.api.show(gt, { x: o.ghost?.x ?? places.ghost.x, z: o.ghost?.z ?? places.ghost.z, face: o.smith || null });
      else ghost.api.hide();
      return t;
    },
    get finaleT() {
      return fin.t;
    },
    /** the smith as the folk see him ({ has, pos, heading, speed, still }), for tests and captures */
    get smith() {
      return K.smith;
    },
    /** the skinned folk's vertex counts per mesh (skinned on the CPU every drawn frame) */
    skinned() {
      const o = {};
      for (const [n, sys] of [['tortoise', tortoise], ['golem', golem], ['cat', cat]]) o[n] = sys.R.meshes.map((m) => `${m.mesh.name}:${m.n}`).concat((sys.R.shellMeshes || []).map((m) => `${m.name}:rigid ${m.geometry.attributes.position.count}`));
      return o;
    },
    stats() {
      let tris = 0, calls = 0;
      scene.traverse((o) => {
        if ((o.isMesh || o.isPoints) && o.visible && /^(folk|tortoise|golem|forgecat)/.test(o.name || o.parent?.name || '') && (o.isPoints ? o.geometry.drawRange.count > 0 : true)) {
          calls++;
          const g = o.geometry;
          const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
          tris += o.isInstancedMesh ? n * o.count : o.isPoints ? 0 : n;
        }
      });
      return { calls, tris };
    },
    /** timing(true) starts measuring each system's CPU time; timing() returns { name: [update ms, draw ms] } */
    timing(on) {
      if (on !== undefined) tm.on = !!on;
      const o = { fx: +tm.fx.toFixed(3) };
      NAMES.forEach((n, i) => (o[n] = [+tm.upd[i].toFixed(3), +tm.draw[i].toFixed(3)]));
      return o;
    },
    /** every folk with where it is and what it does (for sound and eggs) */
    creatures() {
      const out = [];
      out.push({ id: 'tortoise', kind: 'tortoise', pos: tortoise.api.pos.clone(), state: tortoise.api.state });
      out.push({ id: 'golem', kind: 'golem', pos: golem.api.pos.clone(), state: golem.api.state });
      out.push({ id: 'cat', kind: 'cat', pos: cat.api.pos.clone(), state: cat.api.state });
      for (const s of sprites.api.list) out.push({ id: 'sprite' + s.i, kind: 'sprite', pos: { x: s.x, y: s.y, z: s.z }, state: s.state });
      for (const c of crabs.api.list) out.push({ id: 'crab' + c.i, kind: 'crab', pos: { x: c.x, y: c.y, z: c.z }, state: c.state });
      for (const b of beetles.api.list) out.push({ id: 'beetle' + b.i, kind: 'beetle', pos: { x: b.x, y: b.y, z: b.z }, state: b.warm > 0.5 ? 'roll' : 'cold' });
      return out;
    },
  };

  window.__forge = window.__forge || {};
  window.__forge.folk = api;
  return {
    ...api,
    update(dt) {
      K.time += dt;
      cond.update(dt);
      K.smith.update(dt);
      if (!tm.on) {
        for (const s of systems) s.update(dt);
        fx.update(dt, rig);
        return;
      }
      for (let i = 0; i < systems.length; i++) {
        const t0 = performance.now();
        systems[i].update(dt);
        tm.upd[i] += (performance.now() - t0 - tm.upd[i]) * 0.05;
      }
      const t1 = performance.now();
      fx.update(dt, rig);
      tm.fx += (performance.now() - t1 - tm.fx) * 0.05;
    },
    post() {
      if (!tm.on) {
        for (const s of systems) s.draw();
        return;
      }
      for (let i = 0; i < systems.length; i++) {
        const t0 = performance.now();
        systems[i].draw();
        tm.draw[i] += (performance.now() - t0 - tm.draw[i]) * 0.05;
      }
    },
  };
}
