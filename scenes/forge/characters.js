import { makeFx } from './characters-fx.js';
import { buildSmith, KIND } from './characters-smith.js';
import { makeControls, PLAY_PPU } from './characters-controls.js';

// characters: the little smith (Ember Forge's one hero) and the controls that drive him. app.js uses these controls
// instead of its plain free camera; the HUD reads controls.mode, setMode, player and nearest. Built on the Crypt's
// hero kit (scenes/crypt/hero-kit.js, read only) like the Monastery's mountaineer. Notes: docs/forge/characters.md.
//
//   build(ctx) -> { controls, smith, hero, hud, update, post, stats }
//
// smith (the hero object; world.actor while you play him): the kit's hero interface (pos, facing, mover, state,
// lights, light('pot'), size, play, gesture, face, place, pose, release...) plus act(name, opts), walkTo(x, z, opts),
// queue(steps, done), carry(item), hold(item), setPot(level), sitAt(seat), ride(fn), shoulder(on), signature(), blow(),
// potPos, potMouth, flare, pumpK, sitting, riding, shouldering, holding, busy.
// World events (all with kind 'smith', x, z): 'step' { surface, run, side } (the kit's), 'land', 'blow' { k, idle },
// 'slam' { x, z, y, r, k } (x, z where the hammer lands), 'tip', 'pump' { n }, 'strike' { n, of, tool, join },
// 'reforged', 'pickup' { phase }, 'look', 'pet', 'sit' { on }, 'ride' { on }, 'take', 'chain' { k }, 'hero' { action,
// phase } (the kit's) and the controls' 'interact' { id }. Footfalls on ash stamp world.prints?.stamp({ x, z, ry,
// kind: 'boot', side, surface }).
//
// Capture hooks: window.__forge.characters (installHooks below).

const DEG = Math.PI / 180;

/** where he starts: the plan's spawn (the Breach Gate), else the lab's origin */
function spawnPoint(L) {
  const S = L?.SITES || {};
  const s = S.spawn || S.gate || S.breachGate || null;
  if (s && Number.isFinite(s.x) && Number.isFinite(s.z)) return { x: s.x, z: s.z, ry: s.ry };
  return { x: 0, z: 0 };
}

export async function build(ctx) {
  const { rig, world } = ctx;
  const t0 = performance.now();
  const sc = ctx.scene;
  const n0 = sc?.children?.length ?? 0;
  const fx = makeFx(ctx);
  const hero = buildSmith(ctx, fx);
  // (look round 1, V1) every scene root of this module carries its prefix ('smith', 'forge:hero:lit' came in without)
  if (sc?.children) {
    for (let i = n0; i < sc.children.length; i++) {
      const o = sc.children[i];
      if (!(o.name || '').startsWith('characters:')) o.name = `characters:${(o.name || o.type.toLowerCase()).replace(/^forge:hero:/, 'fx:')}`;
    }
  }
  const controls = makeControls(ctx, hero, { playPpu: ctx.playPpu ?? PLAY_PPU });
  ctx.controls = controls;

  // he starts at the spawn, facing the camera
  const sp = spawnPoint(ctx.layout);
  const az = (rig.goal.azimuth || 45) * DEG;
  hero.place(sp.x, sp.z, sp.ry ?? Math.atan2(Math.sin(az), Math.cos(az)));
  rig.goal.target.set(hero.pos.x, hero.pos.y + hero.size.focus, hero.pos.z);
  rig.goal.ppu = PLAY_PPU;
  rig.cut();
  installHooks(ctx, hero, controls);
  const tris = hero.rig.meshes.reduce((n, m) => n + (m.mesh.geometry.index ? m.mesh.geometry.index.count / 3 : 0), 0);
  console.info(`[forge] smith: ${Math.round(performance.now() - t0)} ms, ${tris} triangles, ${hero.rig.meshes.length} meshes`);

  // skin only what can be seen (or cast a shadow into view), as on the island
  const near = () => {
    const t = rig.target;
    const r = (ctx.engine.low.w / rig.ppu) * 0.75 + 12;
    return Math.hypot(hero.pos.x - t.x, hero.pos.z - t.z) < r;
  };
  return {
    controls,
    smith: hero,
    hero,
    kind: KIND,
    // a stopgap HUD config (index.js uses it until the scene's own hud.js exists): the two modes, the moves, the place
    hud: hudConfig(ctx.layout),
    update() {},
    post() {
      if (near()) hero.draw();
      controls.eachFollower('draw');
    },
    /** triangles and draw calls (one skinned mesh per material, plus its shadow draw) */
    stats: () => ({ triangles: tris, meshes: hero.rig.meshes.length }),
    world,
  };
}

/** the HUD's modes and help rows for the smith (ui/hud-config.js lays them over the island's) */
export function hudConfig(L) {
  return {
    modes: {
      tip: 'Explore as {1}{2}',
      foot: '{Tab} switches. {W}{A}{S}{D} to walk, {Shift} to run, {E} to use things.',
      list: [
        { id: 'smith', label: 'Smith', icon: 'farmer', key: '1', line: 'The last ember, a hammer and a cold town', moves: '{Space} Hammer slam · {Q} Blow on the pot' },
        { id: 'camera', label: 'Free camera', icon: 'camera', key: '2', line: 'Fly anywhere', who: 'free camera', moves: 'Drag to pan, click to use things' },
      ],
    },
    help: {
      explore: [
        { keys: '{W}{A}{S}{D}', text: 'Walk or pan, arrows too' },
        { keys: '{Shift}', text: 'Run' },
        { keys: '{E}', text: 'Use what is in front of you', modes: true },
        { keys: '{Space}', text: 'Hammer slam', modes: true },
        { keys: '{Q}', text: 'Blow on the ember pot', modes: true },
        { keys: '{1}{2}', text: 'Smith, free camera', modes: true },
        { keys: '{Tab}', text: 'Switch', modes: true },
        { keys: '{[}{]}', text: 'Turn the view' },
        { keys: '{+}{&minus;}', text: 'Zoom, or the mouse wheel' },
        { keys: '<em>drag</em><em>or</em><em>click</em>', text: 'Pan the camera, use things', modes: true },
      ],
    },
    place: { at: (x, z) => L?.placeAt?.(x, z) ?? null, far: 'Ember Forge' },
    quiet: ['KeyQ'],
  };
}

// ---- capture and test hooks --------------------------------------------------------------------------------------
//
//   __forge.characters.hero()                    the smith (state, rig, mover, lights...)
//   __forge.characters.place(x, z, yawDeg)       put him somewhere (yaw in degrees, 0 faces +z; the follow camera cuts)
//   __forge.characters.face(deg)                 turn him: 0 faces the camera, 90 shows his left side, 180 his back
//   __forge.characters.faceTo(x, z)              turn him towards a point (eased)
//   __forge.characters.walkTo(x, z, { run, stop, then, face })   he walks there on his own (then __isle.advance(s))
//   __forge.characters.walk(dx, dz, seconds, run) a steered walk in a world direction (as WASD)
//   __forge.characters.act(name, opts)           play an action: 'tip' 'bellows' 'strike' 'reforge' 'pickup' 'mural'
//                                                'pet' 'cheer' 'blow' 'slam' 'wave' 'nod' 'sit' 'stand' 'shoulder'...
//   __forge.characters.queue(steps, done)        { walk: [x, z] } { face: [x, z] } { act, opts } { wait: s } { call }
//   __forge.characters.carry(item)               'great' (the great hammer on his shoulder), { kind, draw(m) }, null
//   __forge.characters.setPot(level)             0 out .. 1 alight .. 2 bright; 'gold' (seconds), 'flare', 'lantern'
//   __forge.characters.ride(fn | null)           stand in a mine cart: fn(out) returns { x, y, z, ry? } each step
//   __forge.characters.sit({ x, y, z, ry, warm } | null)
//   __forge.characters.pose(name, phase), release()   freeze him for a still at an action's phase (0..1)
//   __forge.characters.key(name, down)           E 'interact', Space 'signature', Q 'second'
//   __forge.characters.play('smith' | 'camera'), cam({ ppu, az, dx, dz, dy, follow }), stats(), controls

function installHooks(ctx, hero, controls) {
  const { rig, env } = ctx;
  const F = (window.__forge = window.__forge || {});
  const frame = (o) => {
    rig.goal.target.set(o.x, o.y, o.z);
    if (o.ppu !== undefined) rig.goal.ppu = o.ppu;
    if (o.az !== undefined) rig.goal.azimuth = o.az;
    rig.cut();
    env.settle();
  };
  const C = {
    hero: () => hero,
    smith: hero,
    controls,
    play(mode = 'smith') {
      controls.setMode(mode);
      return controls.mode;
    },
    place(x, z, yawDeg) {
      return controls.teleport(x, z, yawDeg === undefined ? undefined : yawDeg * DEG);
    },
    teleport(x, z, yawDeg) {
      return C.place(x, z, yawDeg);
    },
    face(deg = 0) {
      hero.facing = (rig.goal.azimuth + deg) * DEG;
      return true;
    },
    faceTo(x, z) {
      hero.face(x, z);
      return true;
    },
    walkTo(x, z, o = {}) {
      if (controls.mode !== 'smith') {
        const ppu = rig.goal.ppu;
        controls.setMode('smith');
        rig.goal.ppu = ppu;
      }
      return hero.walkTo(x, z, o);
    },
    walk(dx, dz, seconds = 1, run = false) {
      if (controls.mode !== 'smith') {
        // keep the zoom a test set (setMode goes back to the play zoom)
        const ppu = rig.goal.ppu;
        controls.setMode('smith');
        rig.goal.ppu = ppu;
      }
      return controls.debugWalk(dx, dz, seconds, run);
    },
    act: (name, opts) => hero.act(name, opts || {}),
    queue: (steps, done) => hero.queue(steps, done),
    carry: (item) => hero.carry(item ?? null),
    setPot: (level, o) => hero.setPot(level, o),
    ride: (fn) => hero.ride(fn || null),
    sit: (o) => hero.sitAt(o || null),
    pose(name = 'idle', phase = 0, opts = {}) {
      // the phase is a share of the action's length (0..1), as the kit's pose() takes it
      return hero.pose(name, phase, opts);
    },
    release() {
      hero.release();
      return true;
    },
    key(name, down = true) {
      return controls.key(name, down);
    },
    cam(o = {}) {
      controls.setMode(o.follow ? 'smith' : 'camera');
      if (o.az !== undefined) rig.goal.azimuth = o.az;
      frame({ x: hero.pos.x + (o.dx ?? 0), y: hero.pos.y + hero.size.focus + (o.dy ?? 0), z: hero.pos.z + (o.dz ?? 0), ppu: o.ppu, az: o.az });
      return true;
    },
    stats() {
      const tris = hero.rig.meshes.reduce((n, m) => n + m.mesh.geometry.index.count / 3, 0);
      return { triangles: tris, meshes: hero.rig.meshes.length, bones: hero.rig.bones.length };
    },
  };
  F.characters = C;
  F.smith = hero;
}
