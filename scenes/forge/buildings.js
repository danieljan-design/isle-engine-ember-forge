import * as THREE from 'three';
import * as L from './layout.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { U } from '../../engine/material.js';
import { at } from '../../engine/geo.js';
import { groundFor } from '../../engine/ground.js';
import { Rng, hash2 } from '../../engine/noise.js';
import { makeKit, Part } from './buildings-kit.js';
import { HOUSES, buildHouse, lotY } from './buildings-houses.js';
import { buildGuildhall, buildWorks, buildBathHut, buildStation } from './buildings-civic.js';
import { Smoke } from './buildings-smoke.js';
import { buildWarehouse, buildLighthouse, buildHut } from './buildings-lowlands.js';

// Buildings (Ember Forge, docs/forge/DESIGN.md section 5; notes in docs/forge/buildings.md): the forge town's
// fourteen narrow tall houses (seven of them shops with picture signs, two on stilts over the gate river), the
// guildhall on the Lantern Row with its amber rose window, the Bellows Works' tall shed (forge 2's building, its bay
// left clear for the forges builder's bellows and hearth), the steam baths' hut at the Quench Pools and the cart
// station's canopy. The five forges' own bodies are the forges builder's; bridges, rails, lamps and the rest of the
// dressing are the props builder's.
//
// Static parts are merged per material in three clusters (the lower town, the Lantern Row, the Quench Pools). Every
// window's warm pane is an instance in one of three instanced meshes (cream, amber, firelight), so each window lights
// on its own: at dusk with a little variety, dark in a cold town until its forge is lit, and in a wave down the
// crater walls in the finale (setLit, setCold, forgeLit, lightWave below). Chimney smoke is ours (a copy of
// Homestead's, sooty, thicker near a lit forge); the bath hut steams.
//
// Returns { anchors, windows, chimneys, setLit, setCold, forgeLit, lightWave, update, ... } and the anchors again at
// the top level; also window.__forge.buildings.

const PANE_KINDS = ['cream', 'amber', 'fire'];
const NO_SHADOW = /fbld\.(glass|pane|rose|ember|soot|curtain|interior)/;

export async function build(ctx) {
  const { engine, scene, world, env } = ctx;
  const t0 = performance.now();
  const M = makeKit();
  const pools = groundFor(ctx);

  // ---- the collector: builders report windows, chimneys, lights, doors... in their own frames ---------------------
  const yawOf = (p) => {
    const n = p.dir(0, 0, 1);
    return Math.atan2(n.x, n.z);
  };
  const v3 = (q) => [+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)];
  const D = {
    windows: [], chimneys: [], lights: [], doors: {}, hooks: {}, footprints: {}, colliders: [], pools: [], surfaces: [],
    ridges: [], ridgePts: [], eaveLines: [], perches: [], rails: [], sills: [], steam: [], rose: null,
  };
  const cur = { building: '', wall: '' };
  const count = {};
  const C = {
    D,
    begin(name) {
      cur.building = name;
      cur.wall = '';
    },
    wall(id) {
      cur.wall = id;
    },
    /** a window's warm pane (w x h at (u, y, z) in the frame, turned ry): one instance, lit on its own */
    pane(p, { u, y, z, w, h, light = 'cream', building, tag = '', ry = 0 }) {
      const b = building || cur.building;
      count[b] = (count[b] || 0) + 1;
      const m = p.m.clone().multiply(at(u, y, z, ry, [w, h, 1]));
      const pos = p.world(u, y, z);
      const n = p.dir(Math.sin(ry), 0, Math.cos(ry));
      const kind = PANE_KINDS.includes(light) ? light : 'cream';
      const e = { id: `${b}:${count[b]}`, building: b, wall: cur.wall, tag, kind, matrix: m, pos, normal: n, w, h, lit: false };
      D.windows.push(e);
      return e;
    },
    rose(p, { x, y, z, r }) {
      const pos = p.world(x, y, z);
      const e = { id: 'guildhall:rose', building: cur.building, wall: 'rose', tag: 'rose', kind: 'rose', matrix: null, pos, normal: p.dir(0, 0, 1), w: 2 * r, h: 2 * r, lit: false };
      D.windows.push(e);
      D.rose = e;
      return e;
    },
    chimney(p, { x, y, z, r, kind, building, w }) {
      const q = p.world(x, y, z);
      const e = { id: `${building || cur.building}:c${D.chimneys.length}`, building: building || cur.building, x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3), r, kind, w };
      e.top = { x: e.x, y: e.y, z: e.z };
      D.chimneys.push(e);
      return e;
    },
    light(p, x, y, z, o = {}) {
      D.lights.push({ pos: p.world(x, y, z), building: cur.building, ...o });
    },
    door(p, key, u, y, z, o = {}) {
      const q = p.world(u, y, z);
      D.doors[key] = { x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3), ry: +yawOf(p).toFixed(4), building: cur.building, ...o };
    },
    hook(p, key, x, y, z, o = {}) {
      const q = p.world(x, y, z);
      const h = { x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3), ry: +yawOf(p).toFixed(4), ...o };
      if (o.points) h.points = o.points.map((pt) => v3(p.world(pt[0], pt[1], pt[2])));
      D.hooks[key] = h;
    },
    footprint(p, name, o) {
      const c = p.world(0, 0, 0);
      const f = { x: +c.x.toFixed(3), z: +c.z.toFixed(3), ry: +yawOf(p).toFixed(4), w: o.w, d: o.d };
      for (const k of ['floorY', 'eaveY', 'ridgeY']) if (o[k] !== undefined) f[k] = +(c.y + o[k]).toFixed(3);
      f.groundY = +c.y.toFixed(3);
      D.footprints[name] = f;
    },
    collider(p, c) {
      const w = p.world(c.x, 0, c.z);
      if (c.r !== undefined) D.colliders.push({ x: w.x, z: w.z, r: c.r, building: cur.building });
      else D.colliders.push({ x: w.x, z: w.z, hw: c.hw, hd: c.hd, ry: -yawOf(p), building: cur.building });
    },
    pool(p, o) {
      const w = p.world(o.x, 0, o.z);
      D.pools.push({ ...o, x: w.x, z: w.z, ry: yawOf(p) + (o.ry || 0) });
    },
    /** a walkable rectangle in the frame (a step, a platform) at height y */
    surfaceRect(p, { x0, x1, z0, z1, y }) {
      const inv = p.m.clone().invert();
      const y0 = p.m.elements[13];
      const v = new THREE.Vector3();
      D.surfaces.push((x, z) => {
        v.set(x, 0, z).applyMatrix4(inv);
        return v.x > x0 && v.x < x1 && v.z > z0 && v.z < z1 ? y0 + y : null;
      });
    },
    step(p, r) {
      C.surfaceRect(p, r);
    },
    ridge(p, a, b) {
      const A = p.world(...a), B = p.world(...b);
      D.ridges.push({ building: cur.building, a: v3(A), b: v3(B) });
      const n = Math.max(1, Math.round(A.distanceTo(B) / 0.6));
      for (let i = 0; i <= n; i++) {
        const q = A.clone().lerp(B, i / n);
        D.ridgePts.push({ x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3) });
      }
    },
    /** both eave lines of a roof (frame: ridge along x), under the fascia */
    eaves(p, R, thick) {
      for (const s of [1, -1]) {
        const a = p.world(-R.hw, R.yE - thick, s * R.hd), b = p.world(R.hw, R.yE - thick, s * R.hd);
        D.eaveLines.push({ building: cur.building, a: v3(a), b: v3(b) });
      }
    },
    perch(p, ...pts) {
      for (const q of pts) D.perches.push(v3(p.world(...q)));
    },
    rail(p, { a, b }) {
      D.rails.push({ building: cur.building, kind: 'balcony', a: v3(p.world(...a)), b: v3(p.world(...b)) });
    },
    sill(p, r) {
      const q = p.world(r.u, r.sillY ?? r.y, 0.12);
      D.sills.push({ building: cur.building, x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3), ry: +yawOf(p).toFixed(4), w: r.w, box: true });
    },
    steam(p, list) {
      for (const s of list) {
        const q = p.world(s.x, s.y, s.z);
        const out = s.door ? p.dir(0, 0, 1) : null;
        D.steam.push({ x: q.x, y: q.y, z: q.z, door: !!s.door, out });
      }
    },
  };

  // ---- the clusters -------------------------------------------------------------------------------------------------
  const lots = Object.fromEntries(L.LOTS.map((l) => [l.key, l]));
  const parts = { town: new Part('buildings:town'), row: new Part('buildings:row'), quench: new Part('buildings:quench') };
  const clusterOf = (k) => (['house9', 'house10', 'house11', 'house12', 'guildhall'].includes(k) ? 'row' : k === 'bathHut' ? 'quench' : 'town');
  const errors = [];
  const keys = Object.keys(HOUSES);
  keys.forEach((k, i) => {
    const l = lots[k];
    if (!l) return;
    const p = parts[clusterOf(k)];
    p.push(l.x, lotY(l), l.z, l.ry || 0);
    try {
      buildHouse(p, M, C, l, HOUSES[k], 4100 + i * 37);
    } catch (e) {
      errors.push(k);
      console.error(`[buildings] ${k} failed:`, e);
    }
    p.pop();
  });
  for (const [k, fn, s] of [['guildhall', buildGuildhall, 5101], ['bellowsWorks', buildWorks, 5203], ['bathHut', buildBathHut, 5307], ['cartStation', buildStation, 5411]]) {
    const l = lots[k];
    if (!l) continue;
    const p = parts[clusterOf(k)];
    p.push(l.x, lotY(l), l.z, l.ry || 0);
    try {
      fn(p, M, C, l, s);
    } catch (e) {
      errors.push(k);
      console.error(`[buildings] ${k} failed:`, e);
    }
    p.pop();
  }

  // ---- the Lowlands (DESIGN 12): the harbour's warehouse and lighthouse, the Ashwood's hut, each lobe its own cluster
  // so a view of one culls the other (and the town), built after the town so its windows and chimneys keep their ids
  let lighthouse = null;
  {
    const LL = Object.fromEntries((L.LOWLAND_LOTS || []).map((l) => [l.key, l]));
    for (const [k, fn, s, cl] of [['warehouse', buildWarehouse, 6101, 'harbour'], ['lighthouse', buildLighthouse, 6203, 'harbour'], ['woodcutter', buildHut, 6307, 'ashwood']]) {
      const l = LL[k];
      if (!l) continue;
      const p = (parts[cl] ||= new Part(`buildings:${cl}`));
      p.push(l.x, l.y, l.z, l.ry || 0);
      try {
        const r = fn(p, M, C, l, s);
        if (k === 'lighthouse') lighthouse = r;
      } catch (e) {
        errors.push(k);
        console.error(`[buildings] ${k} failed:`, e);
      }
      p.pop();
    }
  }
  const LOWLAND = new Set(['warehouse', 'lighthouse', 'woodcutter']);

  // meshes: see-through and glowing parts never cast shadows
  let tris = 0, draws = 0;
  const groups = [];
  for (const p of Object.values(parts)) {
    const grp = p.build({ name: p.name });
    grp.traverse((o) => {
      if (!o.isMesh) return;
      const r = o.material?.userData?.isle?.ramp || '';
      if (NO_SHADOW.test(r)) o.layers.disable(LAYER_SHADOW);
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      draws++;
    });
    scene.add(grp);
    groups.push(grp);
  }

  // ---- the warm panes: one instanced mesh per kind; a window that is off is parked far below the island ------------
  const paneGeo = new THREE.BoxGeometry(1, 1, 0.012);
  const panes = {};
  for (const kind of PANE_KINDS) {
    const list = D.windows.filter((w) => w.kind === kind);
    if (!list.length) continue;
    const mat = kind === 'cream' ? M.paneCream : kind === 'amber' ? M.paneAmber : M.paneFire;
    const mesh = new THREE.InstancedMesh(paneGeo, mat, list.length);
    mesh.name = `buildings:panes:${kind}`;
    mesh.frustumCulled = false;
    list.forEach((w, i) => {
      w.index = i;
      w.mesh = mesh;
      w.parked = w.matrix.clone();
      w.parked.elements[13] = -9999;
      mesh.setMatrixAt(i, w.parked);
    });
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
    panes[kind] = mesh;
    tris += 12 * list.length;
    draws++;
  }

  // ---- each window's own evening: when it lights, when it sleeps, its forge, its place in the finale's wave -----------
  const forgeOf = (x, z) => {
    let best = 1, bd = Infinity;
    for (const f of L.FORGES) {
      if (f.n < 1 || f.n > 5) continue;
      const d = Math.hypot(f.x - x, f.z - z);
      if (d < bd) (bd = d), (best = f.n);
    }
    return best;
  };
  let yMin = Infinity, yMax = -Infinity;
  for (const w of D.windows) {
    if (LOWLAND.has(w.building)) continue; // (the Lowlands' windows light last in the wave; the town's order is as it was)
    yMin = Math.min(yMin, w.pos.y);
    yMax = Math.max(yMax, w.pos.y);
  }
  D.windows.forEach((w, i) => {
    const r = new Rng(9001 + i * 13);
    const fp = D.footprints[w.building] || w.pos;
    w.forge = forgeOf(fp.x, fp.z);
    w.on = r.float(17.9, 19.5);
    w.off = r.float(5.6, 7.1);
    w.sleep = r.next() < 0.24 ? r.float(22.6, 26.2) : null;
    w.wake = w.sleep !== null && r.next() < 0.45 ? r.float(4.4, 5.6) : null;
    // about one window in six stays dark (an empty room) until the story lights it; shops' and the guildhall's
    // front windows and the rose never do
    const keep = w.tag === 'shop' || w.tag === 'rose' || w.tag === 'sign' || (w.building === 'guildhall' && w.wall.startsWith('front'));
    w.dark = !keep && r.next() < 0.17;
    // in a cold town about one window in seven keeps a candle going anyway
    w.candle = !w.dark && r.next() < 0.14;
    // the finale's wave: from the top of the crater walls down, a little jitter so it ripples
    w.order = Math.min(1, Math.max(0, ((yMax - w.pos.y) / Math.max(1, yMax - yMin)) * 0.86 + hash2(w.pos.x * 3.1, w.pos.z * 2.7, 77) * 0.14));
    if (LOWLAND.has(w.building)) w.order = 0.94 + hash2(w.pos.x * 3.1, w.pos.z * 2.7, 79) * 0.06;
    // the woodcutter's hut has gone quiet: its windows stay dark until the story lights them (setLit('woodcutter'))
    if (w.building === 'woodcutter') (w.dark = true), (w.candle = false);
    // (look round 2, R2-B1) the harbour's keeper works late in the warehouse's office end (its east end, towards the
    // lighthouse): the two windows on the east side and the front's east window keep a lamp going even in a cold town,
    // from early dusk to dawn, so the night harbour has a warm counterpoint to the lava before the lighthouse is lit
    if (w.building === 'warehouse') {
      const wh = L.SITES.warehouse;
      const lx = wh ? (w.pos.x - wh.x) * Math.cos(wh.ry || 0) - (w.pos.z - wh.z) * Math.sin(wh.ry || 0) : 0;
      if (w.wall === 'right0' || (w.wall.startsWith('front') && lx > 1)) {
        w.dark = false;
        w.candle = true;
        w.sleep = null;
        w.on = r.float(17.6, 18.3);
        w.office = true;
      }
    }
  });

  // ---- night lights, each tied to the windows on its walls ---------------------------------------------------------------
  const WIN_REACH = 1;
  const lights = [];
  let seed = 3;
  for (const q of D.lights) {
    const { pos, radius = 3.6, intensity = 1.6, color = '#ffbe6e', flicker = 0.03, faces = null } = q;
    const fk = typeof flicker === 'string' ? { flicker, flickerAmt: 0.18 } : { flicker };
    // (look round 4, R4-L5: each window wall's pool reaches a quarter further)
    const l = engine.addLight({ pos, radius: radius * WIN_REACH, color, intensity, ...fk, night: true, seed: seed++ * 7.31 });
    const wins = D.windows.filter((w) => w.building === q.building && (!faces || faces.includes(w.wall)));
    lights.push({ l, I: intensity, wins });
  }

  // ---- chimney smoke, bath steam ------------------------------------------------------------------------------------------
  D.chimneys.forEach((c, i) => {
    const r = new Rng(7001 + i * 29);
    c.forge = forgeOf(c.x, c.z);
    c.k = r.float(0.75, 1.25);
    c.coldSmoke = r.next() < 0.35; // smokes thin even in a cold town
    c.src = { x: c.x, y: c.y + 0.02, z: c.z, w: 0, size: c.kind === 'pipe' ? 0.85 : 1.35, spread: c.kind === 'pipe' ? 0.03 : 0.07 };
  });
  const smoke = D.chimneys.length ? new Smoke(scene, D.chimneys.map((c) => c.src), { capacity: 1600, rate: 2.0 }) : null;
  const steamSrc = D.steam.map((s) => ({
    x: s.x, y: s.y, z: s.z, w: s.door ? 0.9 : 1.6, size: s.door ? 1.1 : 0.9, spread: s.door ? 0.3 : 0.18,
    vx: s.door ? s.out.x * 0.35 : 0, vz: s.door ? s.out.z * 0.35 : 0, rise: s.door ? 0.55 : 1, life: s.door ? 0.55 : 0.6,
  }));
  const steam = steamSrc.length ? new Smoke(scene, steamSrc, { steam: true, capacity: 260, rate: 3.0, name: 'buildings:steam', rise: [0.6, 0.85], life: [2.6, 3.6], seed: 91 }) : null;

  // ---- colliders, pools, surfaces -------------------------------------------------------------------------------------------
  for (const c of D.colliders) world.addCollider(c);
  for (const o of D.pools) pools.add(o);
  for (const fn of D.surfaces) world.addSurface(fn);

  // ---- the town's state and the hooks (docs/forge/buildings.md "Hooks") ------------------------------------------------
  const S = { cold: false, forges: [false, false, false, false, false, false], forced: new Map(), wave: null, dirty: true };
  const winById = new Map(D.windows.map((w) => [w.id, w]));
  const buildingsSet = new Set(D.windows.map((w) => w.building));
  const scheduleLit = (w, h, stormy) => {
    if (stormy > 0.45) return true;
    const H = h < 12 ? h + 24 : h;
    if (H < w.on) return false;
    if (w.sleep !== null && H >= w.sleep) return w.wake !== null && H >= w.wake + 24 && H < w.off + 24;
    return H < w.off + 24;
  };
  const isLit = (w, h, stormy) => {
    if (S.wave !== null && w.order <= S.wave) return true;
    const f = S.forced.get(w.id) ?? S.forced.get(w.building) ?? S.forced.get('all');
    if (f === true) return scheduleLit(w, h, stormy) || f;
    if (f === false) return false;
    if (w.dark) return false;
    if (S.cold && !S.forges[w.forge] && !w.candle) return false;
    return scheduleLit(w, h, stormy);
  };
  /**
   * setLit(id, on): id is a window id ('house3:4'), a building key ('house3'), 'guildhall:rose' or 'all'; on true lights
   * it (from dusk to dawn, or at once if the night is on), false keeps it dark, null hands it back to the town.
   */
  const setLit = (id, on) => {
    if (on === null || on === undefined) S.forced.delete(id);
    else S.forced.set(id, !!on);
    S.dirty = true;
  };
  /** the cold start (true): most windows dark and the chimneys thin until the forges near them are lit */
  const setCold = (on = true) => {
    S.cold = !!on;
    S.dirty = true;
  };
  /** forge n (1..5) lit or out: its houses' windows wake at dusk, the chimneys near it smoke thicker */
  const forgeLit = (n, on = true) => {
    if (n >= 1 && n <= 5) S.forges[n] = !!on;
    S.dirty = true;
  };
  /** the finale: k 0..1, every window whose place in the wave is under k is lit (top of the crater first); null ends */
  const lightWave = (k) => {
    S.wave = k === null || k === undefined ? null : Math.max(0, Math.min(1, k));
    S.dirty = true;
  };

  // ---- the lighthouse's lamp (the eggs builder relights it: lighthouse.setLit(on)) ----------------------------------
  const LH = { lit: false, k: 0, light: null };
  const lhHook = D.hooks.lighthouseLamp || null;
  if (lighthouse && lhHook) {
    LH.light = engine.addLight({ pos: [lhHook.x, lhHook.y, lhHook.z], radius: 7.5, color: '#ffd08a', intensity: 0, flicker: 'lantern', night: false, on: false, seed: 61.7 });
  }
  const lighthouseAPI = lhHook ? {
    lamp: { x: lhHook.x, y: lhHook.y, z: lhHook.z, r: lhHook.r },
    // the beam's anchor: it sweeps from the lamp's centre, level, round the gallery (the eggs builder draws it)
    beam: { x: lhHook.x, y: lhHook.y, z: lhHook.z, r: lhHook.r, gallery: lhHook.gallery, galleryR: lhHook.galleryR },
    door: D.doors.lighthouse || null,
    setLit(on = true) {
      LH.lit = !!on;
      return LH.lit;
    },
    get lit() {
      return LH.lit;
    },
    get strength() {
      return LH.k;
    },
  } : null;

  let lastH = -1, lastStorm = -1;
  const roseU = M.rose.uniforms;
  let roseK = 0;
  const apply = () => {
    const h = env.hour, stormy = env.stormy || 0;
    let changed = false;
    for (const w of D.windows) {
      const lit = isLit(w, h, stormy);
      if (lit === w.lit) continue;
      w.lit = lit;
      if (w.mesh) {
        w.mesh.setMatrixAt(w.index, lit ? w.matrix : w.parked);
        changed = true;
      }
    }
    if (changed) for (const m of Object.values(panes)) m.instanceMatrix.needsUpdate = true;
    for (const q of lights) {
      let n = 0;
      for (const w of q.wins) if (w.lit) n++;
      q.l.on = n > 0;
      q.l.intensity = q.I * (0.6 + 0.4 * (q.wins.length ? n / q.wins.length : 1));
    }
  };
  const smokeWeights = () => {
    let warmth = S.cold ? 0 : 1;
    for (const c of D.chimneys) {
      let boost = 0;
      for (const f of L.FORGES) {
        if (f.n < 1 || f.n > 5 || !S.forges[f.n]) continue;
        const d = Math.hypot(f.x - c.x, f.z - c.z);
        boost = Math.max(boost, Math.min(1, Math.max(0, (26 - d) / 18)));
      }
      const base = S.cold ? (c.coldSmoke ? 0.35 : 0) : 0.85;
      c.src.w = (base + 1.1 * boost) * c.k * (c.kind === 'pipe' ? 0.6 : 1);
      warmth = Math.max(warmth, boost);
    }
    // the pots' embers: dull in a cold town, a little shimmer when warm
    M.ember.uniforms.uHeat.value = 0.32 * (0.35 + 0.65 * warmth);
    M.ember.uniforms.uEmissiveNight.value = 0.9 * (0.4 + 0.6 * warmth);
  };
  smokeWeights();
  apply();
  if (smoke) smoke.warm(env, 7);
  if (steam) steam.warm(env, 4);

  // ---- anchors -------------------------------------------------------------------------------------------------------------
  // the moths' perches under the guildhall's back eaves: points (folk reads a list), each with the eave's facing and
  // the gap's width; mothEaves is the whole eave as one { x, y, z, ry, w, points }
  const mh = D.hooks.mothEaves || null;
  const moth = mh?.points?.map(([x, y, z]) => ({ x, y, z, ry: mh.ry, w: 0.5 })) || [];
  const mothEaves = mh ? { x: mh.x, y: mh.y, z: mh.z, ry: mh.ry, w: 9.4, points: moth } : null;
  const P3 = (a) => ({ x: a[0], y: a[1], z: a[2] });
  const anchors = {
    doors: D.doors,
    hooks: D.hooks,
    footprints: D.footprints,
    chimneys: D.chimneys.map(({ src, ...c }) => c),
    ridges: D.ridges.map((r) => ({ building: r.building, a: P3(r.a), b: P3(r.b) })),
    ridgePoints: D.ridgePts,
    eaveLines: D.eaveLines,
    eaves: moth,
    mothEaves,
    perches: D.perches,
    balconies: D.rails.map((r) => ({ building: r.building, kind: r.kind, a: P3(r.a), b: P3(r.b) })),
    sills: D.sills,
    sauna: D.hooks.sauna || null,
    catFlap: D.hooks.catFlap || null,
    works: D.hooks.worksBay ? { bay: D.hooks.worksBay, flue: D.hooks.worksFlue || null, vent: D.hooks.worksVent || null, footprint: D.footprints.bellowsWorks } : null,
    guildhall: { footprint: D.footprints.guildhall, door: D.doors.guildhall, rose: D.rose ? { x: D.rose.pos.x, y: D.rose.pos.y, z: D.rose.pos.z, r: D.rose.w / 2 } : null, mothEaves },
    station: D.hooks.stationPlatform || null,
    lighthouse: lighthouseAPI ? { lamp: lighthouseAPI.lamp, beam: lighthouseAPI.beam, door: lighthouseAPI.door, footprint: D.footprints.lighthouse } : null,
    warehouse: D.footprints.warehouse ? { footprint: D.footprints.warehouse, door: D.doors.warehouse || null, hoist: D.hooks.warehouseHoist || null } : null,
    woodcutter: D.footprints.woodcutter ? { footprint: D.footprints.woodcutter, door: D.doors.woodcutter || null, woodstore: D.hooks.woodstore || null } : null,
    windows: D.windows.map((w) => ({ id: w.id, building: w.building, wall: w.wall, tag: w.tag, kind: w.kind, x: +w.pos.x.toFixed(3), y: +w.pos.y.toFixed(3), z: +w.pos.z.toFixed(3), normal: [+w.normal.x.toFixed(3), +w.normal.y.toFixed(3), +w.normal.z.toFixed(3)], w: w.w, h: w.h, forge: w.forge, order: +w.order.toFixed(3), dark: w.dark })),
  };

  const ms = Math.round(performance.now() - t0);
  console.info(`[buildings] ${ms} ms; ${draws} meshes, about ${Math.round(tris / 1000)}k triangles; ${lights.length} night lights, ${D.windows.length} windows, ${D.chimneys.length} chimneys${errors.length ? `; FAILED: ${errors.join(', ')}` : ''}`);

  const api = {
    anchors,
    ...anchors,
    // (the sky's Fire blizzard reads ridges as points; anchors.ridges keeps the lines for life's perches)
    ridges: D.ridgePts,
    windowList: D.windows,
    colliders: D.colliders,
    stats: { tris: Math.round(tris), meshes: draws, lights: lights.length, windows: D.windows.length, chimneys: D.chimneys.length },
    lighthouse: lighthouseAPI,
    setLit,
    setCold,
    forgeLit,
    lightWave,
    isLit: (id) => (winById.get(id) ? winById.get(id).lit : buildingsSet.has(id) ? D.windows.some((w) => w.building === id && w.lit) : false),
    state: () => ({ cold: S.cold, forges: S.forges.slice(1, 6), wave: S.wave, forced: Object.fromEntries(S.forced), lit: D.windows.filter((w) => w.lit).length, windows: D.windows.length }),
    meshes: groups,
    update(dt) {
      const h = env.hour, st = env.stormy || 0;
      if (S.dirty || Math.abs(h - lastH) > 0.004 || Math.abs(st - lastStorm) > 0.02) {
        if (S.dirty) smokeWeights();
        S.dirty = false;
        lastH = h;
        lastStorm = st;
        apply();
      }
      // the rose window eases on and off (lit from inside at night)
      const roseOn = D.rose && D.rose.lit ? 1 : 0;
      roseK += (roseOn - roseK) * (1 - Math.exp(-dt * 3));
      roseU.uEmissiveNight.value = roseK;
      roseU.uEmissiveDay.value = 0.03 + 0.09 * roseK;
      // the lighthouse's lamp eases up in about a second and down slower
      if (lighthouse) {
        const goal = LH.lit ? 1 : 0;
        LH.k += (goal - LH.k) * (1 - Math.exp(-dt * (goal > LH.k ? 2.2 : 0.8)));
        if (Math.abs(goal - LH.k) < 0.002) LH.k = goal;
        const u = lighthouse.lamp.uniforms;
        u.uEmissiveNight.value = 1.0 * LH.k;
        u.uEmissiveDay.value = 0.7 * LH.k;
        u.uGlow.value = 0.6 * LH.k;
        if (LH.light) {
          LH.light.on = LH.k > 0.02;
          LH.light.intensity = 4.5 * LH.k;
        }
      }
      if (smoke) smoke.update(dt, env);
      if (steam) steam.update(dt, env);
    },
  };
  if (typeof window !== 'undefined' && window.__forge) window.__forge.buildings = api;
  if (ctx.forge) ctx.forge.buildings = api;
  void U;
  return api;
}
