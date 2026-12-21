import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { Particles } from '../../engine/particles.js';
import { hash2 } from '../../engine/noise.js';
import { propMats, Regions, lin } from './props-mat.js';
import { makeKit } from './props-kit.js';
import { Lamps, buildBraziers, BEACON } from './props-lights.js';
import { buildBridges } from './props-bridges.js';
import { buildGate } from './props-gate.js';
import { buildRails } from './props-rails.js';
import { buildPlaces } from './props-places.js';
import { buildWaterwheel } from './props-wheel.js';
import { buildLowlands } from './props-lowlands.js';

// Props (Ember Forge, DESIGN section 5; notes in docs/forge/props.md): the town's dressing. The two bridges (the Gate
// Bridge in stone, the iron bridge over the gully), the mine cart line (rails, the trestle, the cable incline and its
// winch, the ride cart, parked carts), the Breach Gate's piers and its broken iron gate, iron lamp posts and lanterns
// through the town and along the Lantern Row, the great cold brazier of Cinder Square and two small ones at the
// guildhall, coal and ore heaps (the ore glints), slag, barrels, crates, buckets, carts and barrows, benches (E: sit),
// a crane, hoists and chains, horseshoes on nails, pipes and valves at the Quench Pools, railings along the drops, the
// road's picture signs, a telescope at the lookout. Long abandoned: ash dust on every top, soot, rust, cobwebs of ash
// and drifts of ash at the feet of things, so the finale's relighting means something. Sub-builders: props-*.js.
//
// Returns (ctx.modules.props, also window.__forge.props):
//   lamps: { list, row, setLit(i, on, ago), group(name, on, ago), all(on, ago), wave(t, o), state() }
//          each lamp { i, kind, group, name, x, y, z, glass, state (false | 'weak' | true), lit, setLit(on, ago) }
//   rowLamps: the Lantern Row's lamps' glass points [{ i, x, y, z }] in order (the lantern moths settle in these)
//   brazier: the great brazier of Cinder Square { x, y, z, top, setLit(on, ago), lit, strength }; braziers: all of them
//   lightAll(on, ago), wave(t, o): every lamp and brazier (the finale's wave)
//   cart: the ride cart (props-rails.js): { at(u), ride(from), rideAt(t, from), release(), state, pos, floor, duration }
//   bridges: { gate, iron }, gate: the Breach Gate's anchors, anchors: { ...everything other modules may want }
//   seats, coalHeaps, oreHeaps, stats()
// Interactables: 'props.bench.N' (sit), 'props.cart.station' / 'props.cart.mine' (ride). World events: 'props' { id:
// 'bench' }, 'cart' { phase: 'depart' | 'arrive', at, rider }. Listens to 'lamps' { i, on, source: 'folk' } (the moths).

export async function build(ctx) {
  const t0 = performance.now();
  const { scene, world, env } = ctx;
  const L = ctx.layout;
  const c0 = world.colliders?.length ?? 0;
  const M = propMats();
  const R = new Regions();
  const kit = makeKit(ctx, M, R);
  const lamps = new Lamps(ctx, M, R, kit);
  const run = (name, fn) => {
    try {
      return fn();
    } catch (e) {
      console.error(`[props] ${name} failed:`, e);
      return null;
    }
  };
  const bridges = run('bridges', () => buildBridges(ctx, M, R, kit, lamps)) || {};
  const gate = run('gate', () => buildGate(ctx, M, R, kit, lamps));
  const rails = run('rails', () => buildRails(ctx, M, R, kit, lamps));
  const places = run('places', () => buildPlaces(ctx, M, R, kit, lamps)) || { seats: [], glints: [], coalHeaps: [], oreHeaps: [], chains: [], hoists: [], anchors: {}, rowLamps: [] };
  // the Quench Pools' waterwheel (unless the buildings put one up)
  const BA0 = ctx.modules?.buildings;
  const wheel = BA0?.waterwheel || BA0?.anchors?.waterwheel ? null : run('waterwheel', () => buildWaterwheel(ctx, M, R, kit));
  // the braziers: the great one in the middle of Cinder Square, two small ones either side of the guildhall's steps
  const brazList = [{ x: L.SITES.brazier.x, z: L.SITES.brazier.z, kind: 'great', name: 'square' }];
  run('guildhall braziers', () => {
    // either side of the guildhall's door (the buildings' door when it stands, else the lot's front), a little out
    const gh = L.SITES.guildhall;
    const d = ctx.modules?.buildings?.anchors?.doors?.guildhall;
    const ry = d ? d.ry : gh.ry;
    const c = Math.cos(ry), s = Math.sin(ry);
    const x0 = d ? d.x : gh.x + (gh.d / 2) * s, z0 = d ? d.z : gh.z + (gh.d / 2) * c;
    for (const side of [-1, 1]) {
      let x = x0 + c * side * 1.75 + s * 0.75, z = z0 - s * side * 1.75 + c * 0.75;
      if (L.pathAt(x, z).d - L.pathAt(x, z).w < -0.4) [x, z] = kit.clear(x, z, -0.4);
      brazList.push({ x, z, kind: 'small', s: 0.82, name: side < 0 ? 'guildhall-w' : 'guildhall-e' });
    }
  });
  const braz = run('braziers', () => buildBraziers(ctx, M, R, brazList, kit, lamps));
  // the Lowlands (DESIGN 12): the harbour, the Ashwood, the chain bridge, the Flats' mouths (props-lowlands.js)
  const low = run('lowlands', () => buildLowlands(ctx, M, R, kit, lamps)) || { anchors: {}, meshes: [], glints: [] };
  places.glints.push(...(low.glints || []));

  // ---- merge and draw ----
  let regions = {};
  run('regions', () => (regions = R.build(scene)));
  run('lamps', () => lamps.build(scene));
  const drifts = run('drifts', () => kit.buildDrifts(scene));
  // the ore's glints: a few pixels on the ore heaps that catch the light now and then (immediate mode)
  const glints = new Particles({ capacity: Math.max(8, places.glints.length), lit: 0, name: 'fprops:glints' });
  scene.add(glints.points);
  const GL = [lin('#ffe9a8'), lin('#ffd070'), lin('#f0b25a')];

  // flora planted its ground cover before we stood here: clear it inside our solid things
  run('clear', () => {
    const solid = world.colliders?.slice(c0).filter((c) => (c.r !== undefined ? c.r >= 0.2 : Math.min(c.hw, c.hd) >= 0.15)) || [];
    if (!solid.length || !ctx.modules?.flora?.clearGround) return;
    const inside = (c, x, z) => {
      if (c.r !== undefined) return (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r;
      const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
      const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
      return Math.abs(lx) < c.hw && Math.abs(lz) < c.hd;
    };
    const reach = solid.map((c) => (c.r !== undefined ? c.r : Math.hypot(c.hw, c.hd)));
    ctx.modules.flora.clearGround((x, z) => solid.some((c, i) => Math.abs(x - c.x) < reach[i] && Math.abs(z - c.z) < reach[i] && inside(c, x, z)));
  });

  // ---- the lamps' API ----
  const list = lamps.list;
  const rowIdx = (places.rowLamps || []).map((l) => l.i);
  const braziers = braz?.braziers || [];
  const lampAPI = {
    list,
    row: rowIdx,
    /** lamp i: true lit (any hour), 'weak' guttering, false dark; ago (s) how long ago it lit */
    setLit(i, on = true, ago = 0) {
      const l = typeof i === 'number' ? list[i] : list.find((q) => q.name === i);
      return l ? l.setLit(on, ago) : null;
    },
    /** every lamp of a group ('gate' | 'square' | 'station' | 'quench' | 'row' | 'mine' | 'harbour') */
    group(name, on = true, ago = 0) {
      let n = 0;
      for (const l of list) if (l.group === name) (l.setLit(on, ago), n++);
      return n;
    },
    all(on = true, ago = 0) {
      for (const l of list) l.setLit(on, ago);
      return list.length;
    },
    /** back to the cold start: every lamp dark but the kept ones (the gate's, the harbour keeper's) */
    cold() {
      for (const l of list) l.setLit(l.kept || false);
      return true;
    },
    /**
     * the finale's wave, scrubbable: every lamp (and brazier, unless braziers: false) lit once the wave from (x, z),
     * running at `speed` m/s from time t0, has reached it; t is the finale's time now. Returns how many are lit.
     */
    wave(t, { x = L.SITES.greatAnvil.x, z = L.SITES.greatAnvil.z, speed = 7, t0 = 0, braziers: bz = true } = {}) {
      let n = 0;
      for (const l of list) {
        const at0 = t0 + Math.hypot(l.x - x, l.z - z) / speed;
        if (t >= at0) {
          l.setLit(true, t - at0);
          n++;
        } else if (l.state === true) l.setLit(l.kept || false);
      }
      if (bz) for (const b of braziers) {
        const at0 = t0 + Math.hypot(b.x - x, b.z - z) / speed;
        if (t >= at0) (b.setLit(true, t - at0), n++);
        else b.setLit(false, 99);
      }
      return n;
    },
    state: () => list.map((l) => l.state),
  };
  const lightAll = (on = true, ago = 0) => {
    lampAPI.all(on, ago);
    for (const b of braziers) b.setLit(!!on, ago);
    return on;
  };
  // the lantern moths light the Row's lamps (folk-moths.js: world 'lamps' { i, on } in the order of rowLamps)
  world.on((type, e) => {
    if (type !== 'lamps' || !e || e.source !== 'folk') return;
    const idx = rowIdx[e.i];
    if (idx === undefined) return;
    list[idx].setLit(e.on ? true : false);
  });

  // ---- anchors ----
  const rowLamps = rowIdx.map((i, k) => ({ i: k, lamp: i, x: list[i].glass[0], y: list[i].glass[1], z: list[i].glass[2] }));
  // hanging chains (the ravens perch on them): as lines ({ pts }) and as one flat list of points along them
  const chainLines = [...(bridges.iron?.chains || []).map((pts) => ({ pts })), ...places.chains];
  const chains = [];
  for (const c of chainLines) for (let k = 1; k < c.pts.length - 1; k += 2) chains.push({ x: c.pts[k].x, y: c.pts[k].y, z: c.pts[k].z });
  for (const h of places.hoists) chains.push({ x: h.x, y: h.y + 0.3, z: h.z });
  const anchors = {
    ...places.anchors,
    seats: places.seats,
    lamps: list.map((l) => ({ i: l.i, x: l.glass[0], y: l.glass[1], z: l.glass[2], group: l.group, name: l.name })),
    rowLamps,
    chains,
    chainLines,
    hoists: places.hoists,
    coalHeaps: places.coalHeaps,
    oreHeaps: places.oreHeaps,
    braziers: braziers.map((b) => ({ name: b.name, kind: b.kind, x: b.x, y: b.y, z: b.z, top: b.top })),
    brazier: braziers[0] ? { x: braziers[0].x, y: braziers[0].y, z: braziers[0].z, top: braziers[0].top } : null,
    rails: rails?.anchors.rails || null,
    cart: rails?.anchors || null,
    gateBridge: bridges.gate?.anchors || null,
    ironBridge: bridges.iron?.anchors || null,
    gate: gate?.anchors || null,
    waterwheel: wheel?.anchors || null,
    lowlands: low.anchors,
    cranes: low.anchors.cranes || [],
    barge: low.anchors.barge || null,
    chainBridge: low.anchors.chainBridge || null,
    harbourBridge: low.anchors.harbourBridge || null,
    stones: low.anchors.stones || [],
  };

  // small things vanish when zoomed far out (sub-pixel specks would only flicker)
  const detail = [...Object.values(regions), ...(lamps.meshes || []), ...(rails?.meshes || []), wheel?.group, ...(low.meshes || [])].filter(Boolean);
  let far = null;
  const api = {
    anchors,
    lamps: lampAPI,
    rowLamps,
    coal: places.coalHeaps,
    coalHeaps: places.coalHeaps,
    oreHeaps: places.oreHeaps,
    chains,
    brazier: braz?.great || null,
    braziers,
    lightAll,
    wave: (t, o) => lampAPI.wave(t, o),
    cart: rails?.cart || null,
    rails: rails ? { railAt: rails.railAt, topAt: rails.topAt, anchors: rails.anchors } : null,
    bridges,
    gate,
    seats: places.seats,
    waterwheel: wheel,
    stats: () => stats({ regions, lamps, drifts, braz, rails, glints, wheel, low }),
    update(dt, t) {
      const isFar = U.uPPU.value < 5;
      if (isFar !== far) {
        far = isFar;
        for (const o of detail) o.visible = !far;
      }
      lamps.update(dt);
      braz?.update(dt, env, world.wind);
      rails?.update(dt);
      wheel?.update(env.time);
      low.update?.(env.time);
      drawGlints(env.time);
    },
  };

  function drawGlints(time) {
    const ppu = U.uPPU.value;
    if (ppu < 7 || !places.glints.length) {
      if (glints.count) glints.setCount(0);
      return;
    }
    let n = 0;
    const day = 1 - (U.uNight?.value ?? 0) * 0.55;
    places.glints.forEach(([x, y, z], i) => {
      // each glint catches the light for a moment every few seconds, at its own phase
      const ph = hash2(i, 7, 911);
      const per = 3.2 + ph * 4.1;
      const u = ((time + ph * per) % per) / per;
      const k = u < 0.08 ? Math.sin((u / 0.08) * Math.PI) : 0;
      const base = 0.18 + 0.12 * hash2(i, 9, 913);
      const lv = Math.max(base * day, k);
      if (lv < 0.16) return;
      const c = GL[k > 0.6 ? 0 : k > 0.25 ? 1 : 2];
      glints.write(n++, x, y, z, k > 0.6 && ppu > 15 ? 2 : 1, k > 0.6 ? 2 : 0, c[0] * lv * 1.4, c[1] * lv * 1.4, c[2] * lv * 1.4, 0.4 + 1.4 * k);
    });
    glints.setCount(n);
  }

  // the cold start: every lamp dark but the gate's kept one (set at add), the braziers cold
  installHooks(ctx, api);
  const st = api.stats();
  console.info(`[props] built in ${Math.round(performance.now() - t0)} ms: ${list.length} lamps (${st.lights} lights), ${braziers.length} braziers, ${st.draws} draws, ${Math.round(st.triangles / 1000)}k triangles`);
  return api;
}

// ---- stats and hooks -----------------------------------------------------------------------------------------------

function triCount(o) {
  let n = 0, d = 0;
  o?.traverse?.((m) => {
    if (!m.isMesh || !m.geometry) return;
    const g = m.geometry;
    const t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    n += t * (m.isInstancedMesh ? m.count : 1);
    d++;
  });
  return { n, d };
}

function stats(P) {
  let tris = 0, draws = 0;
  const add = (o) => {
    if (!o) return;
    const s = triCount(o);
    tris += s.n;
    draws += s.d;
  };
  for (const g of Object.values(P.regions)) add(g);
  for (const m of P.lamps.meshes || []) add(m);
  add(P.drifts);
  for (const m of P.rails?.meshes || []) add(m);
  add(P.wheel?.group);
  for (const m of P.low?.meshes || []) add(m);
  // particles: the lamps' beacons (1), the braziers' flames, sparks, smoke (3), the glints (1)
  draws += 1 + (P.braz?.meshes?.length || 0) + 1;
  const lights = P.lamps.list.filter((l) => l.light).length + (P.braz?.braziers?.length || 0) + 1;
  return { triangles: Math.round(tris), draws, lamps: P.lamps.list.length, lights, regions: Object.keys(P.regions).length };
}

// window.__forge.props (capture and test hooks):
//   .api                         the module's return value
//   .lamp(i, on, ago)            lamp i (index or name): true, 'weak' or false
//   .group(name, on)             a group's lamps ('gate', 'square', 'station', 'quench', 'row', 'mine')
//   .lightAll(on, ago)           every lamp and brazier
//   .cold()                      back to the cold start (lamps dark but the gate's kept one, braziers cold)
//   .wave(t, o)                  the finale's wave at time t (scrubbable): { x, z, speed, t0 }
//   .brazier(on, ago)            the great brazier
//   .cart: at(u), ride(from), rideAt(t, from), release(), state()
//   .beacon                      the zoomed-out beacons' tunables (live)
//   .stats()
function installHooks(ctx, api) {
  const F = (ctx.forge = ctx.forge || (typeof window !== 'undefined' ? (window.__forge = window.__forge || {}) : {}));
  const hooks = {
    api,
    lamp: (i, on = true, ago = 0) => api.lamps.setLit(i, on, ago),
    group: (name, on = true, ago = 0) => api.lamps.group(name, on, ago),
    lightAll: (on = true, ago = 0) => api.lightAll(on, ago),
    cold() {
      api.lamps.cold();
      for (const b of api.braziers) b.setLit(false, 99);
      return true;
    },
    wave: (t, o) => api.wave(t, o),
    brazier: (on = true, ago = 0) => api.brazier?.setLit(on, ago),
    cart: {
      at: (u) => api.cart?.at(u),
      ride: (from) => api.cart?.ride(from),
      rideAt: (t, from) => api.cart?.rideAt(t, from),
      release: () => api.cart?.release(),
      state: () => (api.cart ? { ...api.cart.state, pos: api.cart.pos.toArray() } : null),
    },
    beacon: BEACON,
    stats: () => api.stats(),
  };
  Object.assign(api, { hooks });
  F.props = Object.assign(Object.create(null), api, hooks, { cart: Object.assign(Object.create(null), api.cart || {}, hooks.cart) });
  if (typeof window !== 'undefined' && window.__forge && window.__forge !== F) window.__forge.props = F.props;
}
