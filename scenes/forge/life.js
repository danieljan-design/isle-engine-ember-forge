import { Rng } from '../../engine/noise.js';
import { defineForgeLifeRamps, SetBank, Conditions, PoolShadows, Sparks, SmithWatch } from './life-kit.js';
import { resolvePlaces } from './life-places.js';

// The wildlife of Ember Forge (DESIGN.md section 4, the wildlife list): four lava salamanders, the lava leapers, a
// flock of cinder ravens with one on the nest at the Summit Vent, a few dozen ash moths at the lights after dusk, and
// three rock goats on the outer slopes and the rim. All seeded, calm, never busy; they follow the hour and the
// weather (they shelter in the fire blizzard; the ravens ride its wind) and react to the smith's slam and his breath
// on the ember pot (world events 'slam' and 'blow').
//
// The simulation runs in update() (fixed steps); the creatures are posed once per drawn frame in post(). The bodies
// are instanced parts (the island's life kit), refilled each frame without allocations; the birds in flight and the
// moths are pixel sprites in particle draws. Notes and the API: docs/forge/life.md.
//
// World events sent (source 'life'): 'raven' { what: 'caw' | 'squawk' }, 'salamander' { what: 'slip' | 'climb' },
// 'leaper' { what: 'leap' | 'splash' }, 'step' { kind: 'goat' }. Listened for: 'slam', 'blow' (the smith).

export async function build(ctx) {
  const t0 = performance.now();
  defineForgeLifeRamps();
  const { scene, world, env, rig } = ctx;
  const L = ctx.layout;
  const cond = new Conditions(env);
  const bank = new SetBank(scene);
  const K = {
    ctx,
    L,
    scene,
    world,
    env,
    rig,
    cond,
    bank,
    modules: ctx.modules || {},
    rng: new Rng(4417),
    shadows: new PoolShadows(ctx, 40),
    sparks: new Sparks(scene),
    emit: (type, pos, extra) => world.emit(type, { x: pos.x, y: pos.y, z: pos.z, source: 'life', ...extra }),
  };
  K.smith = new SmithWatch(K);
  const places = resolvePlaces(K);
  K.places = places;

  const systems = [];
  const add = async (name, load) => {
    try {
      const s = await load();
      if (!s) return null;
      s.name = name;
      systems.push(s);
      return s;
    } catch (e) {
      console.error(`[life] ${name} failed:`, e);
      return null;
    }
  };
  // each system has its own seeded stream, so adding or changing one never moves another
  const own = (seed, f) => () => f({ ...K, rng: new Rng(seed) });
  const salamanders = await add('salamanders', own(11, async (k) => (await import('./life-salamanders.js')).buildSalamanders(k, places)));
  const leapers = await add('leapers', own(23, async (k) => (await import('./life-leapers.js')).buildLeapers(k, places)));
  const ravens = await add('ravens', own(37, async (k) => (await import('./life-ravens.js')).buildRavens(k, places)));
  const moths = await add('moths', own(41, async (k) => (await import('./life-moths.js')).buildMoths(k, places)));
  const goats = await add('goats', own(53, async (k) => (await import('./life-goats.js')).buildGoats(k, places)));
  // the Lowlands (DESIGN 12): the flare wyrms, the lagoon's striders, two more goats on the spur (the ravens, moths
  // and crater goats read the Lowlands' places themselves)
  // (?lifelow=0 leaves the Lowlands' systems out, for measuring)
  const low = ctx.params?.get?.('lifelow') === '0' ? null : places.low || null;
  const wyrms = low ? await add('wyrms', own(61, async (k) => (await import('./life-wyrms.js')).buildWyrms(k, places))) : null;
  const striders = low ? await add('striders', own(67, async (k) => (await import('./life-striders.js')).buildStriders(k, places))) : null;
  const spurGoats = low?.spurLedges?.length >= 3 && low.spurSky ? await add('spurGoats', own(71, async (k) => (await import('./life-goats.js')).buildGoats(k, { ...places, ledges: low.spurLedges, sky: low.spurSky, goatHomes: [], vent: places.vent }, { n: 2, tag: 'spur' }))) : null;

  let time = 0;
  const timing = { update: 0, draw: 0, frames: 0, steps: 0 };
  console.info(`[life] built in ${Math.round(performance.now() - t0)} ms (${systems.map((s) => s.name).join(', ')})`);

  const creatures = () => {
    const out = [];
    for (const s of systems) if (s.creatures) out.push(...s.creatures());
    return out;
  };

  const api = {
    salamanders,
    leapers,
    ravens,
    moths,
    goats,
    wyrms,
    striders,
    spurGoats,
    places,
    creatures,
    events: ['raven', 'salamander', 'leaper', 'step', 'wyrm'],
    update(dt) {
      const a = performance.now();
      time += dt;
      cond.update(dt);
      K.smith.update(dt);
      K.sparks.update(dt);
      for (const s of systems) {
        try {
          s.update?.(dt, time);
        } catch (e) {
          console.error(`[life] ${s.name} update failed:`, e);
          s.update = null;
        }
      }
      timing.update += performance.now() - a;
      timing.steps++;
    },
    post() {
      const a = performance.now();
      bank.begin();
      K.shadows.far = rig.ppu < 6;
      K.shadows.begin();
      for (const s of systems) {
        try {
          s.draw?.(time);
        } catch (e) {
          console.error(`[life] ${s.name} draw failed:`, e);
          s.draw = null;
        }
      }
      K.shadows.end();
      bank.end();
      timing.draw += performance.now() - a;
      timing.frames++;
    },
    /** cost: draw calls and triangles of the module's meshes (visible now), and its own CPU time */
    stats() {
      let meshes = 0, tris = 0, calls = 0, points = 0;
      scene.traverse((o) => {
        if (!o.visible || !/^life[:]/.test(o.name)) return;
        if (o.isPoints) {
          const n = o.geometry.drawRange.count;
          if (n > 0) {
            calls++;
            points += Math.min(n, o.geometry.attributes.position.count);
          }
          return;
        }
        if (!o.isMesh) return; // (a group's meshes carry the prefix themselves: life:nest:...)
        meshes++;
        calls++;
        const g = o.geometry;
        const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        tris += o.isInstancedMesh ? n * o.count : n;
      });
      return { meshes, calls, tris: Math.round(tris), points, ms: { step: +(timing.update / Math.max(1, timing.steps)).toFixed(3), frame: +(timing.draw / Math.max(1, timing.frames)).toFixed(3) } };
    },
    resetTiming() {
      timing.update = timing.draw = 0;
      timing.frames = timing.steps = 0;
    },
    /** put every creature where the hour and the weather say, now (after a scripted cut) */
    snap() {
      for (const s of systems) s.snap?.();
    },
    debug: { systems, bank, cond, K },
  };
  // capture hooks (docs/forge/life.md)
  if (typeof window !== 'undefined') {
    window.__forge = window.__forge || {};
    window.__forge.life = api;
  }
  return api;
}
