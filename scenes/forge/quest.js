import * as THREE from 'three';
import { SEQ, LEAD, FIN, LOOK, clamp, sstep, hill, hourAt, isDay, camAt, azLerp } from './quest-finale.js';

// The story (docs/forge/DESIGN.md section 7; notes in docs/forge/quest.md): the game loop and its finale. Builds after
// characters and before eggs (index.js MODULES). It adds no meshes of its own but the small copies of the hammer's
// pieces the smith holds up; everything it shows is the other modules', driven through their APIs:
//
//   the cold start   the town cold (buildings.setCold, props' lamps dark, the forges cold, the folk asleep), unless a
//                    save says otherwise (localStorage 'forge.quest'; ?save=0 never reads or writes, captures and
//                    shot renders never do either unless ?save=1)
//   the five forges  E at a cold forge: the smith walks to its hearth, tips the ember in, pumps the bellows three times
//                    and strikes the anvil (the forges follow his own moves: forges.follow); on the forge's 'lit' its
//                    folk wake (folk.wake), its area's lamps light (props.lamps.group), the HUD's flame lights. Any order.
//                    E at a lit forge pumps its bellows (a flare)
//   the hammer       its three pieces (forges.hammerPiece) glint and the ravens circle the nearest once two forges burn;
//                    E: the smith reaches and holds it up (act 'pickup'), the piece goes, the head makes the tortoise
//                    stir, the haft drops the beam and scatters the beetles, the grip makes the nest raven squawk and hop
//                    aside; the hammer's picture card shows (hud.js hammerCard) and the HUD's mark fills in
//   the murals       E: the smith looks up at it (act 'mural') and its picture card shows (forges.muralImage)
//   the finale       five forges and three pieces: E at the great anvil. The smith reforges the hammer with his own
//                    small hammer, takes it up whole, strikes the great anvil with it, and the finale plays
//                    (quest-finale.js: the door, the roar, the town's lights out and back in a wave, the eruption, the
//                    lava, the folk, the ghost, mural 7). In play the view eases out to the whole crater and back.
//
// Hooks: window.__forge.quest (and ctx.modules.quest):
//   litCount(), pieces(), state(), setState({ lit, pieces, done }), reset(), ready()
//   relight(n), take(piece), mural(i), begin()     as E does (the smith walks and acts)
//   finale(t, o)    the whole finale as a pure function of t (seconds; 0 the great blow, -LEAD the reforging's start,
//                   up to FIN.dur, the tortoise lying at the Great Forge): o.smith 'auto' | 'pose' | 'act' | false,
//                   o.camera true frames the play view, o.sky false keeps the hour; finale(null) ends the preview
//   camera          false: the finale never moves the view in play (a capture drives its own)
//   SEQ, FIN, LOOK, LEAD

const KEY = 'forge.quest'; // localStorage: { v: 1, lit: [0 | 1 x 5], pieces: ['head', 'haft', 'grip'], done: 0 | 1 }
const PIECES = ['head', 'haft', 'grip'];
/** the smith's idles (characters-smith.js IDLES): a story gesture may cut one short */
const IDLE_ACTS = new Set(['look', 'wipe', 'puff', 'flip', 'goggles']);
/** the lamp groups each forge lights (props.lamps.group); the Lantern Row's are the moths' (folk) */
const AREAS = { 1: ['gate'], 2: ['square', 'station'], 3: ['quench'], 4: [], 5: ['mine'] };
const PIECE_LABEL = { head: "Take the hammer's head", haft: "Take the hammer's haft", grip: "Take the hammer's grip" };
const PIECE_ALT = { head: 'the head found', haft: 'the haft found', grip: 'the grip found' };
const MURAL_ALT = [
  'The Old Smith and the Hearth Tortoise at the Great Forge, the town busy below',
  'The town at work: the golem, the soot sprites, the crabs, the moths and the beetles',
  'The volcano sneezes and the great hammer flies apart',
  'The tortoise curls up in the lava and the forges go out',
  'The Old Smith gives a small apprentice a pot with an ember',
  'An empty frame of stone with the outline of a hammer',
  'The apprentice and the Hearth Tortoise together at the Great Forge',
];

export async function build(ctx) {
  const t0 = performance.now();
  const { world, env, rig, params, scene } = ctx;
  const P = (k) => params?.get?.(k) ?? null;
  const M = ctx.modules || {};
  const F = M.forges;
  if (!F?.hammerPiece || !F?.forges) {
    console.info('[quest] no forges to relight (forges not built)');
    return {};
  }
  // (the HUD's hammer card and the smith's fist are other modules' files: a broken one never takes the story down)
  let hammerCard = null;
  try {
    ({ hammerCard } = await import('./hud.js'));
  } catch (e) {
    console.error('[quest] hud.js failed to load (no hammer card):', e);
  }
  let FIST = [-0.231, 0.4, 0.06];
  try {
    const cm = await import('./characters-model.js');
    if (Array.isArray(cm.FIST_R)) FIST = cm.FIST_R;
  } catch {
    /* the lab's numbers */
  }

  const folk = () => M.folk || null;
  const props = () => M.props || null;
  const bld = () => M.buildings || null;
  const sky = () => M.sky || null;
  const lava = () => M.lava || null;
  const flora = () => M.flora || null;
  const life = () => M.life || null;
  const smith = () => M.characters?.smith || null;
  const controls = () => ctx.controls || M.characters?.controls || null;
  /** the smith on his way somewhere or in the middle of a story act (an idle fidget doesn't count: E still works) */
  const working = () => {
    const h = smith();
    if (!h?.busy) return false;
    const a = h.state?.act;
    return !(a && IDLE_ACTS.has(a.name) && !h.walking);
  };
  const great = F.great;
  const G = great?.anchors || null;

  // the joined hammer stays on the great anvil until the smith takes it: asked for through reforge(t, { lift }) (Q2);
  // REFORGE.lift is set too while forges' reforge reads only its own table
  const REF_O = { lift: SEQ.take };
  if (great?.REFORGE) great.REFORGE.lift = SEQ.take;
  const REF_END = great?.REFORGE?.end ?? 5.2;

  // ---- what you have done, saved ------------------------------------------------------------------------------------
  const S = { lit: [false, false, false, false, false], pieces: { head: false, haft: false, grip: false }, done: false };
  const capture = typeof window !== 'undefined' && window.__isleCapture === true;
  const saveOn = P('save') === '1' || (P('save') !== '0' && !params?.has?.('shot') && !capture);
  const store = {
    load() {
      if (!saveOn) return null;
      try {
        const s = JSON.parse(window.localStorage.getItem(KEY) || 'null');
        return s && s.v === 1 && Array.isArray(s.lit) ? s : null;
      } catch {
        return null;
      }
    },
    save() {
      if (!saveOn || scrub) return;
      try {
        window.localStorage.setItem(KEY, JSON.stringify({ v: 1, lit: S.lit.map((l) => (l ? 1 : 0)), pieces: PIECES.filter((p) => S.pieces[p]), done: S.done ? 1 : 0 }));
      } catch {
        /* storage blocked: the forges still burn, they just forget */
      }
    },
    clear() {
      if (!saveOn) return;
      try {
        window.localStorage.removeItem(KEY);
      } catch {
        /* nothing to clear */
      }
    },
  };
  const litCount = () => S.lit.reduce((n, l) => n + (l ? 1 : 0), 0);
  const piecesFound = () => PIECES.filter((p) => S.pieces[p]);
  const ready = () => litCount() === 5 && piecesFound().length === 3 && !S.done;
  const changed = (what, data = {}) => world.emit('quest', { what, ...data, lit: litCount(), pieces: piecesFound(), done: S.done, source: 'quest' });

  // ---- clocks, timers ----------------------------------------------------------------------------------------------
  let clock = 0; // seconds since build (update's dt)
  let loading = false; // applying a state: no moments, no saves, no events of ours
  const timers = []; // { at, fn }
  const later = (s, fn) => timers.push({ at: clock + s, fn });
  /** run fn with the world's events silenced (a still's pose replays its act's moments: no rings, no relights) */
  function quietly(fn) {
    const own = Object.prototype.hasOwnProperty.call(world, 'emit');
    const prev = world.emit;
    world.emit = () => {};
    try {
      return fn();
    } finally {
      if (own) world.emit = prev;
      else delete world.emit;
    }
  }
  const card = (image, alt) => {
    if (image) world.emit('card', { image, alt });
  };
  const H = (x, z) => world.heightAt(x, z);
  /** a free spot to stand (walkable, nothing in the way) near (x, z) at about height y: the nearest ring first, on
   *  it the point nearest `from` */
  function standNear(x, z, y, from, rMin = 0.6, rMax = 3.2) {
    const o = {};
    for (let r = rMin; r <= rMax + 1e-6; r += 0.2) {
      let best = null, bd = Infinity;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!world.walkable(px, pz)) continue;
        if (Math.abs(H(px, pz) - y) > 2.4) continue;
        world.move(px, pz, px, pz, 0.28, o);
        if (Math.hypot(o.x - px, o.z - pz) > 1e-3) continue;
        const d = from ? Math.hypot(px - from.x, pz - from.z) : r;
        if (d < bd) {
          bd = d;
          best = { x: px, z: pz };
        }
      }
      if (best) return best;
    }
    return null;
  }

  // ---- the five forges ---------------------------------------------------------------------------------------------
  const forges = F.forges; // anchors (forges.js api.forges)
  const busy = [null, null, null, null, null]; // a relight on its way: { t, by }
  const forgeIts = [];
  for (const f of forges) {
    const n = f.n;
    for (const [part, p] of [['anvil', f.anvil], ['hearth', f.mouth]]) {
      const it = world.addInteractable({
        id: `quest.forge.${n}.${part}`,
        pos: [p.x, f.y, p.z],
        r: LOOK.reach.forge,
        label: 'Relight the forge',
        icon: 'hand',
        selfGesture: true,
        kind: 'forge',
        promptH: part === 'anvil' ? 1.35 : 1.6,
        promptHidden: () => !!busy[n - 1] || working(),
        onInteract: (actor) => (S.lit[n - 1] ? pumpBellows(n, actor) : relight(n, actor)),
      });
      it.forge = n;
      forgeIts.push(it);
    }
  }
  const forgeOf = (n) => forges[n - 1];
  /** E at a cold forge: the smith tips the ember in, pumps three times, strikes the anvil (the forges follow him) */
  function relight(n, actor) {
    if (scrub || fin.play || S.lit[n - 1] || busy[n - 1]) return false;
    const f = forgeOf(n);
    if (!f) return false;
    const h = actor && actor.kind !== 'camera' && actor.queue ? actor : null;
    if (!h) {
      // the free camera's click (or a call with no smith): the forge plays its relight by itself
      F.relight(n);
      busy[n - 1] = { t: clock, by: 'script' };
      return true;
    }
    const s = f.stand;
    const anvil = { x: f.anvil.x, y: f.anvil.top, z: f.anvil.z };
    h.queue([
      { walk: [s.tip.x, s.tip.z], stop: 0.16 },
      { act: 'tip', opts: { at: f.mouth } },
      { walk: [s.pump.x, s.pump.z], stop: 0.16 },
      { act: 'bellows', opts: { at: f.lever } },
      { walk: [s.strike.x, s.strike.z], stop: 0.16 },
      { act: 'strike', opts: { at: anvil, tool: 'hammer' } },
    ]);
    busy[n - 1] = { t: clock, by: 'smith' };
    return true;
  }
  /** E at a lit forge: three pulls on its bellows (a flare and a puff of sparks each) */
  function pumpBellows(n, actor) {
    if (scrub || fin.play) return false;
    const f = forgeOf(n);
    const h = actor && actor.kind !== 'camera' && actor.queue ? actor : null;
    if (!f || !h) return false;
    h.queue([{ walk: [f.stand.pump.x, f.stand.pump.z], stop: 0.16 }, { act: 'bellows', opts: { at: f.lever } }]);
    return true;
  }
  /** a forge has caught (forges' 'lit'): its folk wake, its lamps light, the HUD's flame, saved */
  function onLit(n) {
    if (!(n >= 1 && n <= 5) || S.lit[n - 1]) return;
    S.lit[n - 1] = true;
    busy[n - 1] = null;
    if (!loading) folk()?.wake?.(n);
    for (const g of AREAS[n]) props()?.lamps?.group?.(g, true, loading ? 99 : 0);
    if (loading) return;
    store.save();
    labels();
    hints(true);
    changed('lit', { n });
    if (ready()) changed('ready');
  }
  /** a relight the player walked away from comes back to E */
  function busyStep() {
    const h = smith();
    for (let i = 0; i < 5; i++) {
      const b = busy[i];
      if (!b) continue;
      const st = F.state(i + 1);
      if (S.lit[i]) busy[i] = null;
      else if (b.by === 'smith' && clock - b.t > 1 && !working() && !(st?.mode === 'seq' && st.beats?.strike !== null && st.beats?.strike !== undefined)) busy[i] = null;
      else if (clock - b.t > 40) busy[i] = null;
    }
  }

  // ---- the hammer's pieces ---------------------------------------------------------------------------------------------
  const pieceOf = (name) => F.hammerPiece(name);
  const pieceMesh = (name) => F.hammer?.pieces?.[name]?.mesh || null;
  // the small copy he holds up: the world's piece (drawn 1.68 times the carried hammer's size) at the carried size, its
  // middle in his right fist (bind space, the held bone)
  const HELD = { head: { k: 0.66, c: [0, 0, 0] }, haft: { k: 0.66, c: [0, 0.98, 0] }, grip: { k: 0.8, c: [0, 0.02, 0] } };
  const held = {};
  for (const name of PIECES) {
    const src = pieceMesh(name);
    if (!src) continue;
    const mesh = src.clone(true);
    mesh.name = `quest:held:${name}`;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    scene.add(mesh);
    const H0 = HELD[name];
    const off = new THREE.Matrix4().makeTranslation(FIST[0], FIST[1], FIST[2]).multiply(new THREE.Matrix4().makeScale(H0.k, H0.k, H0.k)).multiply(new THREE.Matrix4().makeTranslation(-H0.c[0], -H0.c[1], -H0.c[2]));
    const item = {
      kind: `hammer:${name}`,
      draw(m) {
        mesh.visible = true;
        mesh.matrix.copy(m).multiply(off);
        mesh.matrixWorldNeedsUpdate = true;
      },
    };
    held[name] = { mesh, item };
  }
  const pieceStands = {};
  const pieceIts = PIECES.map((name) => {
    const p = pieceOf(name);
    const it = world.addInteractable({
      id: `quest.piece.${name}`,
      pos: p ? [p.pos[0], p.pos[1] - 0.3, p.pos[2]] : [0, -99, 0],
      r: name === 'head' ? 2.4 : LOOK.reach.piece,
      label: PIECE_LABEL[name],
      icon: 'hand',
      selfGesture: true,
      kind: 'hammer',
      promptH: 0.9,
      promptHidden: () => !!pend.piece || working(),
      onInteract: (actor) => takePiece(name, actor),
    });
    it.piece = name;
    return it;
  });
  const pend = { piece: null, mural: null, anvilLook: false, reforge: false };
  /** E at a piece: the smith steps up to it, reaches, takes it and holds it up */
  function takePiece(name, actor) {
    if (scrub || fin.play || S.pieces[name] || pend.piece) return false;
    const p = pieceOf(name);
    if (!p || p.taken) return false;
    const h = actor && actor.kind !== 'camera' && actor.queue ? actor : null;
    if (!h) {
      takeNow(name);
      later(0.3, () => pieceCard(name));
      return true;
    }
    const at = { x: p.pos[0], y: p.pos[1], z: p.pos[2] };
    const st = pieceStands[name] || (pieceStands[name] = standNear(at.x, at.z, at.y - 0.6, h.pos, name === 'head' ? 1.0 : 0.65, 3.4));
    const steps = [];
    if (st && Math.hypot(h.pos.x - st.x, h.pos.z - st.z) > 0.3) steps.push({ walk: [st.x, st.z], stop: 0.14 });
    steps.push({ act: 'pickup', opts: { at, item: held[name]?.item, keep: false, what: `hammer:${name}` } });
    h.queue(steps);
    pend.piece = { name, t: clock };
    return true;
  }
  /** the piece goes from the world (its moment: the tortoise stirs, the beam drops, the raven squawks), saved */
  function takeNow(name) {
    const p = pieceOf(name);
    if (!p) return;
    if (!p.taken) p.take(loading ? { at: -999 } : {});
    if (S.pieces[name]) return;
    S.pieces[name] = true;
    if (loading) return;
    if (name === 'head') folk()?.tortoise?.stir?.();
    if (name === 'haft') later(0.45, () => folk()?.beetles?.scatter?.());
    if (name === 'grip') {
      const nest = life()?.ravens?.nest;
      if (nest) {
        nest.squawk?.();
        nest.away = true;
        later(7, () => (nest.away = false));
      }
    }
    store.save();
    labels();
    hints(true);
    changed('piece', { piece: name });
    if (ready()) changed('ready');
  }
  function pieceCard(name) {
    if (!hammerCard) return;
    const have = piecesFound();
    const alt = have.length === 3 ? 'The great hammer: all three pieces found' : `The great hammer: ${PIECE_ALT[name]}`;
    card(hammerCard(have, { glint: name }), alt);
  }

  // ---- the murals --------------------------------------------------------------------------------------------------------
  const murals = F.murals || [];
  const muralIts = murals.map((m, i) => {
    const lx = m.look?.x ?? m.x, lz = m.look?.z ?? m.z;
    // between the relief's foot and the spot to look from, at the ground (murals 6 and 7 are high on the Great Forge's
    // cliff: their E is down on the terrace)
    const k = m.n >= 6 ? 1 : 0.55;
    const x = m.x + (lx - m.x) * k, z = m.z + (lz - m.z) * k;
    const it = world.addInteractable({
      id: `quest.mural.${m.n}`,
      pos: [x, H(x, z), z],
      r: LOOK.reach.mural,
      label: 'Look at the carving',
      icon: 'hand',
      selfGesture: true,
      kind: 'mural',
      enabled: m.n !== 7,
      promptH: 1.5,
      promptHidden: () => pend.mural !== null || working(),
      onInteract: (actor) => lookMural(i + 1, actor),
    });
    it.mural = m.n;
    return it;
  });
  function lookMural(n, actor) {
    if (scrub || fin.play) return false;
    const m = murals[n - 1];
    if (!m) return false;
    const h = actor && actor.kind !== 'camera' && actor.queue ? actor : null;
    if (!h) {
      later(0.2, () => muralCard(n));
      return true;
    }
    const c = m.centre || [m.x, m.y + 1.5, m.z];
    const steps = [];
    const lx = m.look?.x, lz = m.look?.z;
    if (Number.isFinite(lx) && Math.hypot(h.pos.x - lx, h.pos.z - lz) > 0.9) steps.push({ walk: [lx, lz], stop: 0.3 });
    steps.push({ act: 'mural', opts: { at: { x: c[0], y: c[1], z: c[2] } } });
    h.queue(steps);
    pend.mural = { n, t: clock };
    return true;
  }
  function muralCard(n) {
    const img = F.muralImage?.(n);
    if (img) card(img, MURAL_ALT[n - 1] || 'A carving');
  }

  // ---- the great anvil (the finale's E) -------------------------------------------------------------------------------------
  const anvil = G?.anvil || null;
  const ARY = anvil?.ry ?? 0.24;
  const AX = [Math.cos(ARY), -Math.sin(ARY)]; // along the anvil (east)
  const AZ = [Math.sin(ARY), Math.cos(ARY)]; // its front (south, towards the default view)
  const STAND = anvil
    ? {
        x: anvil.x + AX[0] * LOOK.along + AZ[0] * LOOK.stand,
        z: anvil.z + AX[1] * LOOK.along + AZ[1] * LOOK.stand,
        tx: anvil.x + AX[0] * LOOK.along,
        tz: anvil.z + AX[1] * LOOK.along,
      }
    : null;
  if (STAND) STAND.ry = Math.atan2(STAND.tx - STAND.x, STAND.tz - STAND.z);
  // where the Old Smith's ghost forms (between him and the door), and the way he faces once he has turned to it
  const GHOST = anvil ? { x: anvil.x + AX[0] * LOOK.ghost.along + AZ[0] * LOOK.ghost.across, z: anvil.z + AX[1] * LOOK.ghost.along + AZ[1] * LOOK.ghost.across } : null;
  if (STAND && GHOST) STAND.ghost = Math.atan2(GHOST.x - STAND.x, GHOST.z - STAND.z);
  const DOOR = G?.door ? { x: G.door.x, z: G.door.z } : null;
  if (STAND && DOOR) STAND.door = Math.atan2(DOOR.x - STAND.x, DOOR.z - STAND.z);
  const strikeAt = () => ({ x: STAND.tx, y: anvil.top, z: STAND.tz });
  const reachAt = () => ({ x: STAND.tx, y: anvil.top - LOOK.reachDrop, z: STAND.tz });
  const anvilIt = anvil
    ? world.addInteractable({
        id: 'quest.greatAnvil',
        pos: [anvil.x, anvil.y, anvil.z],
        r: LOOK.reach.anvil,
        label: 'Look at the great anvil',
        icon: 'hand',
        selfGesture: true,
        kind: 'anvil',
        promptH: 1.7,
        promptHidden: () => pend.reforge || pend.anvilLook || working(),
        onInteract: (actor) => useAnvil(actor),
      })
    : null;
  function useAnvil(actor) {
    if (scrub || fin.play || pend.reforge) return false;
    const h = actor && actor.kind !== 'camera' && actor.queue ? actor : null;
    if (ready()) return begin(actor);
    if (S.done) {
      // after the finale: a ring on the great anvil with the great hammer
      if (h) h.act('strike', { at: strikeAt(), tool: 'great' });
      return true;
    }
    // not yet: he looks the great anvil over, and the hammer's card shows what is still missing
    if (h) {
      h.act('mural', { at: { x: anvil.x, y: anvil.top + 0.3, z: anvil.z } });
      pend.anvilLook = true;
      later(LOOK.card.mural, () => {
        pend.anvilLook = false;
        if (hammerCard) card(hammerCard(piecesFound(), {}), `The great hammer: ${piecesFound().length} of 3 pieces found`);
      });
    } else if (hammerCard) card(hammerCard(piecesFound(), {}), `The great hammer: ${piecesFound().length} of 3 pieces found`);
    return true;
  }
  /** E at the great anvil with everything ready: he steps to its front, then the reforging and the finale play */
  function begin(actor) {
    if (!STAND || fin.play || scrub) return false;
    const h = smith();
    if (!h) return false;
    pend.reforge = true;
    const go = () => {
      pend.reforge = false;
      startPlay();
    };
    if (!actor || actor.kind === 'camera') {
      h.place(STAND.x, STAND.z, STAND.ry);
      go();
    } else {
      h.queue([{ walk: [STAND.x, STAND.z], stop: 0.1, timeout: 8 }, { face: [STAND.tx, STAND.tz] }], go);
      later(12, () => (pend.reforge && !working() ? (pend.reforge = false) : null));
    }
    return true;
  }

  // ---- labels, what E can do now --------------------------------------------------------------------------------------------
  function labels() {
    const off = !!scrub || !!fin.play;
    for (const it of forgeIts) {
      it.label = S.lit[it.forge - 1] ? 'Pump the bellows' : 'Relight the forge';
      it.enabled = !off;
    }
    for (const it of pieceIts) it.enabled = !off && !S.pieces[it.piece];
    for (const it of muralIts) it.enabled = !off && (it.mural !== 7 || S.done || mural7);
    if (anvilIt) {
      anvilIt.label = S.done ? 'Strike the great anvil' : ready() ? 'Reforge the great hammer' : 'Look at the great anvil';
      anvilIt.enabled = !off;
    }
  }

  // ---- the hints: the pieces glint and the ravens circle once two forges burn ----------------------------------------------
  const hint = { on: null, next: 0, at: null };
  function hints(force = false) {
    const on = litCount() >= LOOK.hint && !S.done;
    if (on !== hint.on || force) {
      hint.on = on;
      for (const name of PIECES) pieceOf(name)?.glint?.(on && !S.pieces[name] ? 1 : 0);
      if (!on && hint.at) {
        life()?.ravens?.circle?.(null);
        hint.at = null;
      }
      hint.next = Math.min(hint.next, clock + 1.5);
    }
  }
  function hintStep() {
    if (!hint.on || scrub || fin.play || clock < hint.next) return;
    const R = life()?.ravens;
    if (!R?.circle) return;
    hint.next = clock + LOOK.circle.every;
    // the way on: over the piece nearest the smith, or over the Great Forge once all three are found
    const h = smith();
    let goal = null;
    if (ready() && anvil) goal = { x: anvil.x, y: anvil.y + 4, z: anvil.z };
    else {
      let bd = Infinity;
      for (const name of PIECES) {
        if (S.pieces[name]) continue;
        const p = pieceOf(name);
        if (!p) continue;
        const d = h ? Math.hypot(p.pos[0] - h.pos.x, p.pos[2] - h.pos.z) : 0;
        if (d < bd) {
          bd = d;
          goal = { x: p.pos[0], y: p.pos[1], z: p.pos[2] };
        }
      }
    }
    if (!goal) return;
    R.circle(goal.x, goal.y + LOOK.circle.up, goal.z, LOOK.circle.r, { for: LOOK.circle.for });
    hint.at = goal;
  }

  // ---- the world's events --------------------------------------------------------------------------------------------------
  world.on((type, e) => {
    if (!e) return;
    if (type === 'forge' && e.what === 'lit' && e.source === 'forges') {
      if (!scrub) onLit(e.n);
      return;
    }
    if (e.kind !== 'smith' || loading || scrub) return;
    if (type === 'pickup' && e.phase === 'take' && pend.piece && e.what === `hammer:${pend.piece.name}`) {
      const name = pend.piece.name;
      takeNow(name);
      later(LOOK.card.piece - 0.55, () => {
        pieceCard(name);
        pend.piece = null;
      });
    } else if (type === 'look' && pend.mural) {
      const n = pend.mural.n;
      later(Math.max(0, LOOK.card.mural - 0.6), () => {
        muralCard(n);
        pend.mural = null;
      });
    }
  });
  function pendStep() {
    const h = smith();
    // the smith walked off before he got there: E comes back
    if (pend.piece && clock - pend.piece.t > 2 && !working() && !S.pieces[pend.piece.name]) pend.piece = null;
    if (pend.piece && clock - pend.piece.t > 20) pend.piece = null;
    if (pend.mural && clock - pend.mural.t > 2 && !working()) pend.mural = null;
  }

  // ---- the town lights: every lamp and brazier the wave lights (the Lantern Row's are the moths') ----------------------------
  const lampList = () => (props()?.lamps?.list || []).filter((l) => l.group !== 'row');
  const brazList = () => props()?.braziers || [];
  const waveAt = (x, z) => FIN.lamps.t0 + Math.hypot(x - (anvil?.x ?? -9.2), z - (anvil?.z ?? -37.6)) / FIN.lamps.speed;

  // ---- the finale: play and scrub share applyAt(t) ---------------------------------------------------------------------------
  const fin = { play: null, ended: true, post: false };
  let scrub = null;
  let mural7 = false;
  const memo = { reforge: undefined, great: undefined, folk: undefined, win: undefined, wave: undefined, heat: undefined, surge: undefined, smoulder: undefined, lamps: new Map(), braz: new Map() };
  // the folk's finale: the ghost looks at the smith where he stands, from her spot by the door
  const folkO = () => ({ smith: { x: STAND?.x ?? -9, z: STAND?.z ?? -39 }, ...(GHOST ? { ghost: GHOST } : {}) });

  /** the world's state for the finale at t (seconds, 0 the great blow): pure in t, but for the things that are
   *  simulations (the eruption, the ravens' scatter, the smith's live acts), which fire as t passes them going forward */
  function applyAt(T, prev, o) {
    const fwd = prev > -1e8 && T > prev && T - prev < 0.5;
    const cross = (b) => fwd && prev < b && T >= b;
    const R = T + LEAD; // seconds into the reforging
    // the Great Forge: the reforge on the anvil, then its finale (the door, the furnace, the bellows arms)
    if (great) {
      const rf = R >= 0 && R < REF_END ? R : null;
      if (rf !== null || memo.reforge !== null) {
        F.reforge(rf, REF_O);
        memo.reforge = rf;
      }
      if (T >= 0) {
        if (o.play && fin.ended) {
          /* handed over: the forge stays open by itself */
        } else F.finale(T);
        memo.great = 'fin';
      } else if (memo.great !== 'cold') {
        F.finale(null);
        great.open(false);
        memo.great = 'cold';
      }
    }
    // the folk: the sprites' dance, the moths, the tortoise waking and walking, the ghost
    const fk = folk();
    if (fk?.finale && !(o.play && fin.ended)) {
      if (T >= 0) fk.finale(T, folkO());
      else if (!o.play) fk.finale(0, folkO());
    }
    // mural 7 beside the door
    const m7 = T >= FIN.mural;
    if (m7 !== mural7) {
      mural7 = m7;
      F.showMural7?.(m7);
    }
    // the hour: a day eases into an ember dusk from the blow
    if (o.sky !== false && o.h0 !== undefined && isDay(o.h0)) {
      if (T >= 0 && T <= FIN.hourDur + 0.1) env.setHour(hourAt(T, o.h0));
      else if (T < 0 && !o.play) env.setHour(o.h0);
    }
    town(T, o);
    // the volcano's heat, the lava's surge, the trees' embers (eased each frame from the curves: instant setters)
    const hk = hill(T, FIN.heat), sk = hill(T, FIN.surge), fl = 1 + (FIN.smoulder.k - 1) * hill(T, FIN.smoulder.at);
    if (hk !== memo.heat) {
      sky()?.heatBoost?.(hk, 0);
      memo.heat = hk;
    }
    if (sk !== memo.surge) {
      lava()?.surge?.(sk, 0);
      memo.surge = sk;
    }
    if (fl !== memo.smoulder) {
      flora()?.smoulder?.(fl);
      memo.smoulder = fl;
    }
    // the moments that are simulations: forward only
    for (const [at, size, lead] of FIN.erupt) if (cross(at)) sky()?.erupt?.(size, lead);
    if (cross(FIN.burst)) life()?.ravens?.scatter?.({ for: 40 });
    if (cross(0)) world.emit('finale', { phase: 'start', source: 'quest' });
    if (!o.hold) smithAt(T, prev, o, fwd);
  }

  /** the windows, the lamps and the braziers: as they were, out on the roar, back on in the wave */
  function town(T, o) {
    const B = bld();
    if (B) {
      const out = T >= FIN.blackout;
      const done = !o.play || !fin.ended;
      if (done) {
        if (out !== memo.win) {
          B.setLit?.('all', out ? false : null);
          memo.win = out;
        }
        const k = T < FIN.wave[0] || !out ? null : clamp((T - FIN.wave[0]) / (FIN.wave[1] - FIN.wave[0]));
        if (k !== memo.wave) {
          B.lightWave?.(k);
          memo.wave = k;
        }
      }
    }
    const pre = o.pre;
    for (const l of lampList()) {
      const at0 = waveAt(l.x, l.z);
      const want = T < FIN.blackout ? 'pre' : T < at0 ? 'off' : 'on';
      if (memo.lamps.get(l) === want) continue;
      memo.lamps.set(l, want);
      if (want === 'pre') l.setLit(pre?.lamps.get(l) ?? false);
      else if (want === 'off') l.setLit(false);
      else {
        if (l.state === true) l.setLit(false);
        l.setLit(true, T - at0);
      }
    }
    for (const b of brazList()) {
      const at0 = waveAt(b.x, b.z);
      const want = T < at0 ? 'off' : 'on';
      if (memo.braz.get(b) === want) continue;
      memo.braz.set(b, want);
      if (want === 'off') b.setLit(pre?.braz.get(b) ?? false, 99);
      else b.setLit(true, T - at0);
    }
  }

  // the smith: his acts live (play, or a scrub moving forward from before them) or his poses (a scrub's jump)
  const ACTS = [
    { name: 'reforge', at: SEQ.reforge - LEAD, dur: 4.9, opts: () => ({ at: strikeAt(), tool: 'hammer' }), until: SEQ.pickup - LEAD },
    { name: 'pickup', at: SEQ.pickup - LEAD, dur: 3.1, opts: () => ({ at: reachAt(), item: 'great' }), until: SEQ.strike - LEAD },
    { name: 'strike', at: SEQ.strike - LEAD, dur: 1.4, opts: () => ({ at: strikeAt(), tool: 'great' }) },
    { name: 'turn', at: FIN.turn, dur: 0, idle: true, to: () => DOOR },
    { name: 'turnGhost', at: FIN.turnGhost, dur: 0, idle: true, to: () => GHOST },
    { name: 'nod', at: FIN.nod, dur: 1.2, opts: () => ({ dur: 1.2 }), idle: true },
    { name: 'cheer', at: FIN.cheer, dur: 1.7, opts: () => ({}), idle: true },
  ];
  function smithAt(T, prev, o, fwd) {
    const h = smith();
    const mode = o.smith ?? 'auto';
    if (!h || !STAND || mode === false) return;
    const s = o.state;
    // a jump: the acts already past count as started (none fires late)
    if (!fwd) {
      s.started.clear();
      for (const a of ACTS) if (T >= a.at + 0.3) s.started.add(a.name);
    }
    // live: a play, or a scrub that has run forward continuously since (about) the start of the act it is in
    const cur = ACTS.find((a) => T >= a.at && T < Math.min(a.at + a.dur, a.until ?? Infinity)) || null;
    const live = o.play || mode === 'act' || (mode === 'auto' && fwd && (!cur || s.contFrom <= cur.at + 0.05));
    if (live) {
      if (s.posed) {
        h.release();
        s.posed = false;
      }
      const near = Math.hypot(h.pos.x - STAND.x, h.pos.z - STAND.z) < 3;
      // no idle fidgets while the finale plays round him (his own gestures are the story's)
      if (near && T < FIN.end && h.state) h.state.idleT = 0;
      const act = h.state?.act;
      const occupied = h.busy && !(act && IDLE_ACTS.has(act.name) && !h.walking);
      for (const a of ACTS) {
        if (s.started.has(a.name) || T < a.at || T >= a.at + 0.3) continue;
        s.started.add(a.name);
        // the gestures after the blow only while he stands by the anvil doing nothing else (an idle gives way)
        if (a.idle && (occupied || !near || (o.play && controls()?.player !== h))) continue;
        if (a.to) {
          // from the anvil round to the door, and to the ghost as she forms
          const p = a.to();
          if (p) h.face(p.x, p.z);
        } else h.act(a.name, a.opts());
      }
      return;
    }
    // a pose (deterministic, silent): at his spot facing the anvil (the door, the ghost once he has turned), the great
    // hammer on his shoulder once he has it
    const yaw = T >= FIN.turnGhost && STAND.ghost !== undefined ? STAND.ghost : T >= FIN.turn && STAND.door !== undefined ? STAND.door : STAND.ry;
    if (!s.placed || s.yaw !== yaw) {
      h.place(STAND.x, STAND.z, yaw);
      s.placed = true;
      s.yaw = yaw;
    }
    s.posed = true;
    const R = T + LEAD;
    quietly(() => {
      h.shoulder(R >= SEQ.take);
      if (cur) h.pose(cur.name, (T - cur.at) / cur.dur, cur.opts());
      else if (R >= SEQ.take) h.pose('shoulder', ((T / 3.6) % 1 + 1) % 1);
      else h.pose('idle', 0.2);
    });
  }

  // ---- the finale in play -----------------------------------------------------------------------------------------------------
  function snapshot() {
    const pre = { lamps: new Map(), braz: new Map() };
    for (const l of lampList()) pre.lamps.set(l, l.state);
    for (const b of brazList()) pre.braz.set(b, b.lit);
    return pre;
  }
  function clearMemo() {
    for (const k of Object.keys(memo)) if (!(memo[k] instanceof Map)) memo[k] = undefined;
    memo.lamps.clear();
    memo.braz.clear();
  }
  function startPlay() {
    if (fin.play || scrub) return;
    clearMemo();
    fin.ended = false;
    fin.play = { T: -LEAD - 1e-4, prev: -LEAD - 2e-4, h0: env.hour, pre: snapshot(), play: true, smith: 'act', sky: true, state: { contFrom: -Infinity, started: new Set(), posed: false } };
    cam.done = false;
    labels();
    hint.at = null;
    life()?.ravens?.circle?.(null);
    changed('begin');
  }
  function playStep(dt) {
    const fp = fin.play;
    if (!fp) return;
    fp.prev = fp.T;
    fp.T += dt;
    const T = fp.T;
    // the Great Forge burns: done (saved), whatever happens next
    if (!S.done && T >= (great?.FIN?.lit ?? 7.5)) {
      S.done = true;
      store.save();
      changed('done');
    }
    if (!fin.ended && T >= FIN.end) endPlay();
    applyAt(T, fp.prev, fp);
    camStep(T);
    if (fin.ended && T >= Math.max(FIN.heat[3], FIN.surge[3], FIN.smoulder.at[3], FIN.release) + 0.5 && !cam.on) {
      fin.play = null;
      labels();
    }
  }
  // after the finale the Hearth Tortoise walks on by himself up through the town to the Great Forge and lies down there:
  // on his scripted way (folk.tortoise.scrub, the same as finale(t) shows; his free walk can stall on the Lantern Row)
  let walkOn = null;
  function walkStep(dt) {
    if (!walkOn) return;
    walkOn.T += dt;
    const tt = folk()?.tortoise;
    if (!tt) return (walkOn = null);
    if (walkOn.T >= FIN.lay + 0.3) {
      tt.release?.();
      walkOn = null;
      changed('tortoise');
      return;
    }
    tt.scrub?.(Math.max(0, walkOn.T - FIN.tortoise));
  }
  /** the finale proper's end in play: the folk and the Great Forge carry on by themselves, the town stays warm and lit */
  function endPlay() {
    fin.ended = true;
    folk()?.finale?.(null);
    walkOn = { T: fin.play?.T ?? FIN.end };
    walkStep(0);
    F.finale(null);
    const B = bld();
    B?.setCold?.(false);
    B?.setLit?.('all', null);
    B?.lightWave?.(1);
    memo.win = memo.wave = undefined;
    fin.post = true; // the town keeps every window lit until the morning
    props()?.lightAll?.(true, 99);
    smith()?.shoulder?.(true);
    labels();
    world.emit('finale', { phase: 'end', source: 'quest' });
    changed('finale');
  }
  function postStep() {
    if (!fin.post || fin.play || scrub) return;
    const h = env.hour;
    if (h >= 5.6 && h < 17.9) {
      bld()?.lightWave?.(null);
      fin.post = false;
    }
  }

  // ---- the view in play: in close for the reforging, out to the whole crater, back to the smith for the ghost ----------------
  const cam = { on: false, mode: null, prevPpu: 13, prevAz: 45, prevEase: null, from: null, last: { x: 0, z: 0, ppu: 0, az: 45 }, restoreAt: 0 };
  const camOut = { x: 0, y: 0, z: 0, ppu: 13, az: 45 };
  const views = () => {
    const h = smith();
    const y0 = anvil ? anvil.y : h?.pos.y ?? 0;
    const tx = (STAND?.x ?? 0) * 0.55 + (STAND?.tx ?? 0) * 0.45, tz = (STAND?.z ?? 0) * 0.55 + (STAND?.tz ?? 0) * 0.45;
    // the close view: between the smith and the ghost, a little towards the door
    const cx = GHOST ? (STAND.x + GHOST.x) / 2 : tx, cz = GHOST ? (STAND.z + GHOST.z) / 2 : tz;
    const dx = (G?.door?.x ?? cx) - cx, dz = (G?.door?.z ?? cz) - cz, d = Math.hypot(dx, dz) || 1;
    return {
      lead: { x: tx + (dx / d) * (LOOK.close.leadToward ?? 0), y: y0 + 1.0, z: tz + (dz / d) * (LOOK.close.leadToward ?? 0), ppu: LOOK.close.lead, az: LOOK.close.az },
      close: { x: cx + (dx / d) * LOOK.close.toward, y: y0 + LOOK.close.up, z: cz + (dz / d) * LOOK.close.toward, ppu: LOOK.close.ppu, az: LOOK.close.az },
    };
  };
  function camPath(T, from, out) {
    const v = views();
    if (T < -LEAD) return null;
    const mixTo = (a, b, e) => {
      out.x = a.x + (b.x - a.x) * e;
      out.y = a.y + (b.y - a.y) * e;
      out.z = a.z + (b.z - a.z) * e;
      out.ppu = Math.exp(Math.log(a.ppu) + (Math.log(b.ppu) - Math.log(a.ppu)) * e);
      out.az = azLerp(a.az, b.az, e);
      return out;
    };
    // the lead-in: in close on the anvil over the first 1.4 s
    if (T < FIN.out[0]) return mixTo(from, v.lead, sstep(-LEAD, -LEAD + 1.4, T));
    return camAt(T, v.lead, LOOK.wide, v.close, out);
  }
  function camStep(T) {
    const c = controls();
    if (cam.restoreAt && clock >= cam.restoreAt && !cam.on) {
      rig.ease.target = cam.prevEase?.target ?? 6;
      rig.ease.ppu = cam.prevEase?.ppu ?? 6;
      rig.ease.azimuth = cam.prevEase?.azimuth ?? 7;
      cam.restoreAt = 0;
    }
    if (!api.camera || P('quest-cam') === '0' || !c) return;
    if (!cam.on) {
      if (!fin.play || cam.done || T >= FIN.release) return;
      cam.on = true;
      cam.done = true;
      cam.mode = c.mode;
      cam.prevPpu = rig.goal.ppu;
      cam.prevAz = rig.goal.azimuth;
      cam.prevEase = { target: rig.ease.target, ppu: rig.ease.ppu, azimuth: rig.ease.azimuth };
      cam.from = { x: rig.goal.target.x, y: rig.goal.target.y, z: rig.goal.target.z, ppu: rig.goal.ppu, az: rig.goal.azimuth };
      cam.last = { x: rig.goal.target.x, z: rig.goal.target.z, ppu: rig.goal.ppu, az: rig.goal.azimuth };
      if (c.mode !== 'camera') c.camHold = true;
      rig.ease.target = LOOK.ease;
      rig.ease.ppu = LOOK.ease;
      rig.ease.azimuth = LOOK.ease;
    }
    // the player took over: another mode, the wheel, a pan, or he walked off
    const h = c.player;
    const moved =
      Math.hypot(rig.goal.target.x - cam.last.x, rig.goal.target.z - cam.last.z) > 0.05 ||
      Math.abs(rig.goal.ppu - cam.last.ppu) > 1e-3 ||
      Math.abs(((rig.goal.azimuth - cam.last.az + 540) % 360) - 180) > 0.01;
    if (c.mode !== cam.mode || moved || (h && Math.hypot(h.vel?.x || 0, h.vel?.z || 0) > 0.5)) return camEnd(true);
    const p = camPath(T, cam.from, camOut);
    if (!p) return camEnd(false);
    rig.goal.target.set(p.x, p.y, p.z);
    rig.goal.ppu = p.ppu;
    if (p.az !== undefined) rig.goal.azimuth = p.az;
    cam.last.x = p.x;
    cam.last.z = p.z;
    cam.last.ppu = p.ppu;
    cam.last.az = rig.goal.azimuth;
  }
  function camEnd(cancelled) {
    if (!cam.on) return;
    cam.on = false;
    const c = controls();
    if (c) c.camHold = false;
    if (!cancelled && c?.mode !== 'camera') {
      // back to the follow camera at the zoom you had, gently
      rig.goal.ppu = cam.prevPpu;
      rig.goal.azimuth = cam.prevAz;
      rig.ease.target = 1.6;
      rig.ease.ppu = 1.2;
      rig.ease.azimuth = 1.2;
      cam.restoreAt = clock + 3;
    } else {
      rig.ease.target = cam.prevEase?.target ?? 6;
      rig.ease.ppu = cam.prevEase?.ppu ?? 6;
      rig.ease.azimuth = cam.prevEase?.azimuth ?? 7;
    }
  }

  // ---- the state: load, setState, reset, a scrub's preview -----------------------------------------------------------------------
  /** everything back to the cold start (no events of ours) */
  function coldWorld() {
    F.finale(null);
    F.reforge(null);
    F.reset();
    great?.open?.(false);
    F.showMural7?.(false);
    mural7 = false;
    const fk = folk();
    fk?.finale?.(null);
    fk?.sleepAll?.();
    const pr = props();
    pr?.lamps?.cold?.();
    for (const b of pr?.braziers || []) b.setLit(false, 99);
    const B = bld();
    B?.setLit?.('all', null);
    B?.lightWave?.(null);
    B?.setCold?.(true);
    sky()?.heatBoost?.(0, 0);
    lava()?.surge?.(0, 0);
    flora()?.smoulder?.(1);
    life()?.ravens?.circle?.(null);
    const h = smith();
    if (h) {
      if (h.posed) h.release();
      h.shoulder?.(false);
      h.carry?.(null);
    }
    for (const name of PIECES) if (held[name]) held[name].mesh.visible = false;
    fin.post = false;
    walkOn = null;
    clearMemo();
  }
  /** a state (forges lit, pieces found, done) as a saved game loads: at once, no moments */
  function applyState(st) {
    loading = true;
    try {
      coldWorld();
      S.lit = [0, 1, 2, 3, 4].map((i) => !!st.lit[i]);
      S.pieces = { head: false, haft: false, grip: false };
      S.done = !!st.done;
      const ids = [];
      S.lit.forEach((l, i) => {
        if (!l) return;
        F.setLit(i + 1, 1);
        for (const g of AREAS[i + 1]) props()?.lamps?.group?.(g, true, 99);
        ids.push(i + 1);
      });
      if (ids.length) folk()?.lightAll?.(ids);
      for (const name of PIECES) if (st.pieces[name]) takeNow(name);
      if (S.done) {
        great?.open?.(true);
        F.showMural7?.(true);
        mural7 = true;
        smith()?.shoulder?.(true);
        folk()?.tortoise?.lie?.({ at: true });
        props()?.lightAll?.(true, 99);
        bld()?.setCold?.(false);
      }
    } finally {
      loading = false;
    }
    busy.fill(null);
    pend.piece = pend.mural = null;
    pend.anvilLook = pend.reforge = false;
    labels();
    hints(true);
  }
  /** { lit: forge numbers 1..5 or five flags, pieces: names (or an object, or a count), done } -> the inner shape */
  function normal(st = {}) {
    let lit = [false, false, false, false, false];
    const L0 = st.lit;
    if (Array.isArray(L0)) {
      const flags = L0.length === 5 && L0.every((v) => v === 0 || v === 1 || v === true || v === false);
      if (flags) lit = L0.map((v) => !!v);
      else for (const n of L0) if (n >= 1 && n <= 5) lit[n - 1] = true;
    } else if (Number.isFinite(L0)) lit = lit.map((_, i) => i < L0);
    const pieces = { head: false, haft: false, grip: false };
    const P0 = st.pieces;
    if (Array.isArray(P0)) for (const p of P0) if (p in pieces) pieces[p] = true;
    if (P0 && typeof P0 === 'object' && !Array.isArray(P0)) for (const p of PIECES) pieces[p] = !!P0[p];
    if (Number.isFinite(P0)) PIECES.forEach((p, i) => (pieces[p] = i < P0));
    const done = !!st.done;
    if (done) {
      lit = lit.map(() => true);
      for (const p of PIECES) pieces[p] = true;
    }
    return { lit, pieces, done };
  }

  // the scrub (finale(t)): a preview of the finale over everything ready (shown, not saved); finale(null) puts the
  // quest's own state back
  function beginScrub(o) {
    endPlayNow();
    const keep = { lit: S.lit.slice(), pieces: { ...S.pieces }, done: S.done };
    applyState({ lit: [1, 1, 1, 1, 1], pieces: { head: true, haft: true, grip: true }, done: false });
    S.lit = keep.lit;
    S.pieces = keep.pieces;
    S.done = keep.done;
    clearMemo();
    scrub = { T: null, prev: -1e9, keep, h0: env.hour, pre: snapshot(), play: false, smith: o.smith ?? 'auto', sky: o.sky !== false, camera: !!o.camera, state: { contFrom: -Infinity, started: new Set(), placed: false, posed: false } };
    labels();
    return scrub;
  }
  function endScrub() {
    const s = scrub;
    if (!s) return;
    scrub = null;
    if (s.camera && controls()) controls().camHold = false;
    if (s.state.posed) smith()?.release?.();
    if (s.sky && isDay(s.h0)) env.setHour(s.h0);
    applyState(s.keep);
  }
  /** stop a play at once (a reset, a scrub) */
  function endPlayNow() {
    if (!fin.play) return;
    fin.play = null;
    fin.ended = true;
    camEnd(true);
  }
  function scrubTo(t, o = {}) {
    if (t === null || t === undefined) {
      endScrub();
      return null;
    }
    if (!scrub) beginScrub(o);
    else {
      if (o.smith !== undefined) scrub.smith = o.smith;
      if (o.sky !== undefined) scrub.sky = o.sky !== false;
      if (o.camera !== undefined) scrub.camera = !!o.camera;
    }
    const T = clamp(+t || 0, -LEAD, FIN.dur);
    const prev = scrub.T === null ? -1e9 : scrub.T;
    const fwd = prev > -1e8 && T > prev && T - prev < 0.5;
    if (T === prev) {
      // the same moment again: hold it (nothing jumps, the smith's live acts carry on)
      scrub.hold = true;
      applyAt(T, prev, scrub);
      scrub.hold = false;
      return +T.toFixed(3);
    }
    if (!fwd) scrub.state.contFrom = T;
    scrub.prev = prev;
    scrub.T = T;
    applyAt(T, prev, scrub);
    if (scrub.camera) {
      if (controls()) controls().camHold = true;
      const p = camPath(T, views().lead, camOut);
      if (p) {
        rig.goal.target.set(p.x, p.y, p.z);
        rig.goal.ppu = p.ppu;
        if (p.az !== undefined) rig.goal.azimuth = p.az;
        if (!fwd) rig.cut();
      }
    }
    return +T.toFixed(3);
  }

  // ---- what was saved ---------------------------------------------------------------------------------------------------------
  const saved = store.load();
  if (saved) applyState(normal({ lit: saved.lit, pieces: saved.pieces, done: saved.done }));
  else {
    // the cold start: the town has stood cold for years
    bld()?.setCold?.(true);
    labels();
    hints(true);
  }

  // the timeline's tail: the tortoise's walk (folk's own length)
  {
    const fk = folk();
    let len = 108;
    if (fk?.tortoise?.scrub) {
      len = fk.tortoise.scrub(0);
      fk.tortoise.release();
    }
    FIN.lay = +(FIN.tortoise + len).toFixed(2);
    FIN.arrive = +(FIN.lay - 4.5).toFixed(2); // (his lie-down takes 4.5 s at the end of his way)
    FIN.dur = +(FIN.lay + 4).toFixed(2);
  }

  // ---- update ---------------------------------------------------------------------------------------------------------------------
  function update(dt) {
    clock += dt;
    for (let i = timers.length - 1; i >= 0; i--) {
      if (clock < timers[i].at) continue;
      const tm = timers.splice(i, 1)[0];
      try {
        tm.fn();
      } catch (e) {
        console.error('[quest] timer failed:', e);
      }
    }
    if (scrub) {
      // a scrub holds its moment between calls (the modules ease on; the pure parts stay where it put them)
      if (scrub.T !== null) {
        scrub.hold = true;
        applyAt(scrub.T, scrub.T, scrub);
        scrub.hold = false;
      }
    } else {
      playStep(dt);
      walkStep(dt);
    }
    if (!fin.play) camStep(-1e9);
    busyStep();
    pendStep();
    hintStep();
    postStep();
    // the head rides the tortoise's breathing: its E goes with it
    const ph = pieceOf('head');
    if (ph && !ph.taken) pieceIts[0].pos.set(ph.pos[0], ph.pos[1] - 0.3, ph.pos[2]);
    // the held copies only while he holds them
    const h = smith();
    for (const name of PIECES) {
      const hd = held[name];
      if (hd && hd.mesh.visible && h?.holding !== hd.item) hd.mesh.visible = false;
    }
  }

  // ---- the api -------------------------------------------------------------------------------------------------------------------
  const api = {
    SEQ,
    FIN,
    LOOK,
    LEAD,
    /** false: the finale never moves the view in play (a capture drives its own camera) */
    camera: true,
    litCount: () => (scrub ? 5 : litCount()),
    pieces: () => (scrub ? PIECES.slice() : piecesFound()),
    ready,
    get done() {
      return S.done;
    },
    /** E's moves by hand (the smith walks and acts as if E was pressed there; actor: the smith by default) */
    relight: (n, actor) => relight(n, actor === undefined ? smith() : actor),
    take: (name, actor) => takePiece(name, actor === undefined ? smith() : actor),
    mural: (n, actor) => lookMural(n, actor === undefined ? smith() : actor),
    begin: (actor) => (ready() ? begin(actor === undefined ? smith() : actor) : false),
    finale: scrubTo,
    at: scrubTo,
    /** a state at once, for stills (and saved, outside captures): { lit, pieces, done } */
    setState(st = {}) {
      endScrub();
      endPlayNow();
      applyState(normal(st));
      store.save();
      changed('state');
      return api.state();
    },
    /** the HUD's Reset the forges: every forge out, the pieces back, the folk asleep, the town cold */
    reset() {
      endScrub();
      endPlayNow();
      applyState({ lit: [], pieces: {}, done: false });
      store.clear();
      world.emit('card', null);
      changed('reset');
      return api.state();
    },
    state: () => ({
      lit: S.lit.map((l, i) => (l ? i + 1 : 0)).filter(Boolean),
      pieces: piecesFound(),
      done: S.done,
      ready: ready(),
      finale: fin.play ? +fin.play.T.toFixed(2) : null,
      scrub: scrub ? scrub.T : null,
      tortoise: walkOn ? +walkOn.T.toFixed(2) : null,
      view: cam.on,
      busy: busy.map((b) => (b ? b.by : null)),
      pending: { piece: pend.piece?.name ?? null, mural: pend.mural?.n ?? null, reforge: pend.reforge },
      save: saveOn,
    }),
    interactables: () => [...forgeIts, ...pieceIts, ...muralIts, anvilIt].filter(Boolean).map((i) => ({ id: i.id, label: i.label, enabled: i.enabled !== false, x: +i.pos.x.toFixed(2), y: +i.pos.y.toFixed(2), z: +i.pos.z.toFixed(2) })),
    stand: STAND,
    ghost: GHOST,
    update,
    stats: () => ({ interactables: forgeIts.length + pieceIts.length + muralIts.length + (anvilIt ? 1 : 0), timers: timers.length, held: Object.keys(held).length }),
  };
  if (typeof window !== 'undefined') {
    window.__forge = window.__forge || {};
    window.__forge.quest = api;
  }
  console.info(`[quest] built in ${Math.round(performance.now() - t0)} ms: ${litCount()} of 5 forges, ${piecesFound().length} of 3 pieces${S.done ? ', the finale done' : ''}${saved ? ' (saved)' : ''}; finale(t) from -${LEAD} to ${FIN.dur} s`);
  return api;
}
