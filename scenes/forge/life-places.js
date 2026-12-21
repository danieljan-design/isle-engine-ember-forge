import * as THREE from 'three';
import { clamp, headingTo, TAU } from './life-kit.js';
import { dig, asPoint } from '../homestead/life-kit.js';

// Where the wildlife lives: one table of places for every life-*.js file, resolved from the forge's plan
// (scenes/forge/layout.js: LAVA, SITES, RAILS, zones, edgeDist, slopeAt, surfaceAt, lavaAt) and the modules built
// before life (buildings' roofs and chimneys, props' chains and lamps, lava's surface), or from a scene's own
// `layout.LIFE` (the lab, scenes/lab-forge-life/), with DESIGN.md's coordinates as the last fallback.
//
// places = {
//   lake: { x, z, r, y } | null, rivers: [{ pts: [[x, z], ...], w, y }],       the lava (y: surface height)
//   bask: [{ x, y, z, ry, ex, ez }],                warm rocks by the lava: where a salamander lies (x, y, z, facing
//                                                   ry) and the point in the lava it slips in at (ex, ez)
//   leap: [{ x, z, dir }],                          spots on the rivers where a leaper jumps (dir: upstream heading)
//   wheels: [{ x, y, z, r, kind }],                 where the ravens circle (the vent first, then the chimneys)
//   perches: [{ x, y, z, kind, line }],             roofs, rails, chains, chimney tops and rim rocks
//   roost: [{ x, y, z }],                           where they sleep (warm spots)
//   nest: { x, y, z, ry, own },                     the ravens' nest at the Summit Vent (own: life builds it)
//   ledges: [{ x, y, z }], sky: { x, y, z, ry },    the goats' ledges and the big one's rock against the sky
//   lamps: [{ x, y, z }],                           lamp anchors (the moths read the engine's lights first)
//   mothGround: { x, z, r },                        where the moths come up out of the ash when no lamp is near
// }
// plus lavaAt(x, z) (surface y or null), attached after the table is resolved.

export function resolvePlaces(K) {
  const L = K.L || {};
  let P;
  if (L.LIFE) P = JSON.parse(JSON.stringify(L.LIFE));
  else if (L.LAVA?.lake && L.SITES?.salamanderRocks && typeof L.lavaAt === 'function') P = fromForgePlan(K, L);
  else P = fromPlan(K, L);
  return finish(K, P);
}

// ---------------------------------------------------------------------------------------------
// what stands at (x, z): the top of whatever the modules built there (a roof, a chimney pot, a rock), by a ray down
// onto the scene's static meshes (not life's, not particles, not the sky or the sea), else the walkable ground.
// Only at build, for a few dozen spots.

const _ray = new THREE.Raycaster();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(0, -1, 0);
function solidMeshes(K) {
  if (K._solid) return K._solid;
  const out = [];
  K.scene?.traverse?.((o) => {
    if (!o.isMesh || o.isPoints || !o.visible) return;
    if (/^(life|engine|sky|sea|cloud|lab:hero|folk|characters|smith)/i.test(o.name || '')) return;
    if (o.material?.transparent) return;
    out.push(o);
  });
  for (const o of out) o.updateMatrixWorld(true);
  K._solid = out;
  return out;
}
/** the highest solid surface at (x, z) under `top` (and no lower than the ground); `near`: only within near metres
 * over the ground (a rock, not a roof overhead) */
export function topAt(K, x, z, { top = 200, near = Infinity } = {}) {
  const g = K.world.standHeight(x, z);
  _o.set(x, Math.min(top, g + near), z);
  _ray.set(_o, _d);
  _ray.far = Math.min(top, g + near) - g + 0.3;
  const hits = _ray.intersectObjects(solidMeshes(K), false);
  for (const h of hits) if (h.point.y >= g - 0.05 && (!h.face || h.face.normal.y > -0.2)) return Math.max(g, h.point.y);
  return g;
}

// ---- Ember Forge's plan (scenes/forge/layout.js, Nov 24): LAVA, SITES (the wildlife's own spots: salamanderRocks,
// leaperStretch, ravenRoosts, ravenNest, goatSpots, ashMothFields), VENT, GREAT_FORGE, RAILS, lavaAt, riverInfo
function fromForgePlan(K, L) {
  const S = L.SITES, LV = L.LAVA;
  const world = K.world;
  const P = { rivers: [], bask: [], leap: [], wheels: [], perches: [], roost: [], ledges: [], lamps: [], goatHomes: [] };
  P.lake = { x: LV.lake.x, z: LV.lake.z, r: LV.lake.r, y: LV.lake.y };
  for (const rv of LV.rivers) {
    const hw = rv.pts.reduce((s, p) => s + (p[3] || 1), 0) / Math.max(1, rv.pts.length);
    P.rivers.push({ name: rv.name, pts: rv.pts.map((p) => [p[0], p[1]]), ys: rv.pts.map((p) => p[2]), w: hw * 2 });
  }
  const lavaAt = (x, z) => L.lavaAt(x, z);
  // ---- the salamanders' warm rocks: the plan's four first, then spots round the lake's shore and the gate river's
  // banks (south and east of the lava, where the default view sees them in front of the glow)
  /** the way into the lava from (x, z): the nearest lava point found on rays round it, 0.45 m in from its edge */
  const entry = (x, z) => {
    let best = null;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      for (let d = 0.3; d < 4.5; d += 0.15) {
        if (lavaAt(x + ca * d, z + sa * d) === null) continue;
        if (!best || d < best.d) best = { d, ca, sa };
        break;
      }
    }
    if (!best) return null;
    const din = best.d + 0.45;
    const ex = x + best.ca * din, ez = z + best.sa * din;
    return lavaAt(ex, ez) !== null ? { ex, ez, d: best.d } : { ex: x + best.ca * (best.d + 0.15), ez: z + best.sa * (best.d + 0.15), d: best.d };
  };
  const baskAt = (x, z, plan) => {
    let e = entry(x, z);
    if (!e || e.d > 3.2) return;
    // on a rock the terrain put there (within a metre and a half of the ground), else on the ground; never down on a
    // carved bank under the lava's surface (step back from the lava until the ground stands over it)
    let y = topAt(K, x, z, { near: 1.6 });
    const ly = lavaAt(e.ex, e.ez) ?? y;
    if (y < ly + 0.12) {
      const ox = x - e.ex, oz = z - e.ez, ol = Math.hypot(ox, oz) || 1;
      for (let k = 1; k <= 10 && y < ly + 0.12; k++) {
        x += (ox / ol) * 0.25;
        z += (oz / ol) * 0.25;
        y = topAt(K, x, z, { near: 1.6 });
      }
      if (y < ly + 0.12) return;
      e = entry(x, z) || e;
    }
    P.bask.push({ x, y, z, ry: headingTo(e.ex - x, e.ez - z) + (plan ? 0.9 : -0.9), ex: e.ex, ez: e.ez, plan });
  };
  for (const [x, z] of S.salamanderRocks || []) baskAt(x, z, true);
  {
    const cands = [];
    const okSpot = (x, z) => {
      if (lavaAt(x, z) !== null || !L.walkable(x, z)) return false;
      const ld = L.lavaDist(x, z);
      if (ld < 0.7 || ld > 1.6) return false;
      if (L.buildingAt?.(x, z, 0.8)) return false;
      const p = L.pathAt?.(x, z);
      if (p && p.d < p.w + 0.6) return false;
      if (L.slopeAt(x, z) > 28) return false;
      return true;
    };
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      for (let d = LV.lake.r * 0.8; d < LV.lake.r * 1.5; d += 0.25) {
        const x = LV.lake.x + Math.cos(a) * d, z = LV.lake.z + Math.sin(a) * d;
        if (okSpot(x, z)) {
          cands.push({ x, z, s: Math.sin(a) * 0.6 + Math.cos(a) * 0.4 });
          break;
        }
      }
    }
    const gate = P.rivers.find((r) => r.name === 'gate');
    if (gate) for (let i = 0; i < gate.pts.length; i += 6) {
      const [x0, z0] = gate.pts[i];
      for (const side of [1, -1]) for (let d = 1.2; d < 3.6; d += 0.3) {
        const n = gate.pts[Math.min(gate.pts.length - 1, i + 1)];
        const dx = n[0] - x0, dz = n[1] - z0, l = Math.hypot(dx, dz) || 1;
        const x = x0 - (dz / l) * d * side, z = z0 + (dx / l) * d * side;
        if (okSpot(x, z)) {
          cands.push({ x, z, s: 0.3 + ((z0 > 10 && side < 0) ? 0.2 : 0) });
          break;
        }
      }
    }
    cands.sort((a, b) => b.s - a.s);
    for (const c of cands) {
      if (P.bask.length >= 9) break;
      if (P.bask.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 3.2)) baskAt(c.x, c.z, false);
    }
  }
  // ---- the leapers: the plan's stretch of a river (share of its length), a spot every 2.4 m, facing upstream
  {
    const st = S.leaperStretch || { river: 'gate', from: 0.3, to: 0.8 };
    const rv = LV.rivers.find((r) => r.name === st.river) || LV.rivers[0];
    if (rv) {
      let acc = 0, next = rv.len * st.from;
      for (let i = 0; i < rv.pts.length - 1; i++) {
        const a = rv.pts[i], b = rv.pts[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (next <= acc + l && next <= rv.len * st.to) {
          const t = (next - acc) / (l || 1);
          const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
          // (not under a bridge: the deck would hide it)
          if (lavaAt(x, z) !== null && !(L.bridgeAt && L.bridgeAt(x, z) !== null)) P.leap.push({ x, z, dir: headingTo(a[0] - b[0], a[1] - b[1]), w: (a[3] || 1) * 2 });
          next += 2.4;
        }
        acc += l;
      }
    }
  }
  // ---- the ravens: wheels over the vent's plume, over the Great Forge, over the town; the nest; roosts; the rails
  const V = L.VENT || { x: S.vent.x, z: S.vent.z, top: 39 };
  P.vent = { x: V.x, y: V.top ?? 39, z: V.z };
  // (round the plume's base, a little to the crater's side of the cone, so the default view sees them against it)
  P.wheels.push({ x: V.x + 2.5, y: (V.top ?? 39) + 4.5, z: V.z + 3.5, r: 9, kind: 'vent' });
  const gf = S.greatForge;
  P.greatForge = { x: gf.x, y: gf.y ?? 18, z: gf.z };
  P.wheels.push({ x: gf.x, y: (gf.y ?? 18) + 12, z: gf.z + 2, r: 7, kind: 'forge' });
  P.wheels.push({ x: 6, y: 18, z: -6, r: 8, kind: 'town' });
  // the nest: the props' own when they give one (with the hammer's grip in it), else life builds it on the crag
  const nestA = asPoint(dig(K.modules, ['props.anchors.ravenNest', 'props.anchors.nest', 'props.ravenNest', 'props.nest']));
  const nn = S.ravenNest || S.hammerGrip;
  if (nestA && Number.isFinite(nestA.y)) P.nest = { x: nestA.x, y: nestA.y, z: nestA.z, ry: Math.PI / 4, own: false };
  else P.nest = { x: nn.x, y: topAt(K, nn.x, nn.z, { near: 2.5 }), z: nn.z, ry: Math.PI / 4, own: true };
  // roosts: the plan's spots (on top of whatever stands there: a roof, the gate, a stack), plus the nest's rim
  for (const [x, z] of S.ravenRoosts || []) {
    if (Math.hypot(x - P.nest.x, z - P.nest.z) < 1.2) continue;
    const y = topAt(K, x, z, { near: 14 });
    P.roost.push({ x, y: y + 0.02, z, kind: 'roost' });
    P.perches.push({ x, y: y + 0.02, z, kind: 'roost' });
  }
  // the crest round the vent: rim rocks to land on (in view against the sky from the default camera)
  if (typeof L.crestPoint === 'function') {
    const line = P.perches.length;
    for (let aDeg = 196; aDeg <= 262; aDeg += 3) {
      let [x, z] = L.crestPoint((aDeg * Math.PI) / 180);
      // on the skyline from the default view (the ground point highest on screen along the view's line through the
      // crest point), so a raven sitting there shows against the sky
      let top = null;
      for (let t = -6; t <= 10; t += 0.25) {
        const px = x - Math.SQRT1_2 * t, pz = z - Math.SQRT1_2 * t;
        const up = -0.354 * px + 0.866 * world.standHeight(px, pz) - 0.354 * pz;
        if (!top || up > top.up) top = { x: px, z: pz, up };
      }
      if (top) {
        x = top.x;
        z = top.z;
      }
      if (Math.hypot(x - V.x, z - V.z) < (V.r ?? 6) + 1) continue;
      // (on top of a column or a crag when the terrain stands one there)
      const y = topAt(K, x, z, { near: 3 });
      P.perches.push({ x, y: y + 0.02, z, kind: 'rim', line });
    }
  }
  // ---- the goats: ledges round each of the plan's goat spots (one goat each); the ram's rock against the sky is
  // the middle spot's top (on the north-west rim, the skyline from the default view)
  {
    const spots = (S.goatSpots || []).map((q) => q.slice());
    // the ram's rock against the sky: the plan's middle spot is on the outer slope behind the crest (hidden from the
    // default view), so his rock is the highest crag on the crest nearest it (the north-west skyline seen from az 45),
    // kept 7 m or more from the nest
    if (spots[1] && typeof L.crestPoint === 'function' && typeof L.craterAngle === 'function') {
      const a0 = L.craterAngle(spots[1][0], spots[1][1]);
      let best = null;
      for (let da = -14; da <= 14; da += 1) {
        const [x, z, cy] = L.crestPoint(((a0 + da) * Math.PI) / 180);
        if (P.nest && Math.hypot(x - P.nest.x, z - P.nest.z) < 7) continue;
        if (Math.hypot(x - V.x, z - V.z) < (V.r ?? 6) + 2) continue;
        const y = world.standHeight(x, z);
        if (!L.walkable(x, z) && L.slopeAt(x, z) > 42) continue;
        const sc = y - Math.abs(da) * 0.08;
        if (!best || sc > best.sc) best = { x, z, y, sc };
      }
      if (best) {
        // ...exactly on the skyline: along the default view's line through that crest point, the ground point that
        // stands highest on screen (screen up at az 45, 30 degrees: (-0.354, 0.866, -0.354))
        const fx = -Math.SQRT1_2, fz = -Math.SQRT1_2;
        let top = null;
        for (let t = -8; t <= 14; t += 0.25) {
          const x = best.x + fx * t, z = best.z + fz * t;
          const y = world.standHeight(x, z);
          const up = -0.354 * x + 0.866 * y - 0.354 * z;
          if (L.slopeAt(x, z) > 44) continue;
          if (!top || up > top.up) top = { x, z, up };
        }
        spots[1] = top ? [top.x, top.z] : [best.x, best.z];
      }
    }
    spots.forEach(([gx, gz], gi) => {
      const local = [];
      for (let r = 0; r <= 9; r += 1.3) for (let k = 0; k < Math.max(1, Math.round(r * 2.2)); k++) {
        const a = (k / Math.max(1, Math.round(r * 2.2))) * TAU + r;
        const x = gx + Math.cos(a) * r, z = gz + Math.sin(a) * r;
        if (!L.walkable(x, z) || L.edgeDist(x, z) < 2.2 || lavaAt(x, z) !== null || L.lavaDist(x, z) < 2) continue;
        if (L.slopeAt(x, z) > 36) continue;
        const p = L.pathAt?.(x, z);
        if (p && p.d < p.w + 0.4) continue;
        local.push({ x, z, y: topAt(K, x, z, { near: 2.6 }), d: r });
      }
      // the home ledge first (the nearest to the spot), then ledges within a goat's leap of its height (3 m up or
      // down), 2.2 m or more apart, nearest first
      const picked = [];
      if (local.length) {
        const home = local[0];
        picked.push(home);
        const rest = local.slice(1).filter((c) => Math.abs(c.y - home.y) < 3).sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z));
        for (const c of rest) {
          if (picked.length >= 6) break;
          if (picked.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 2.2) && picked.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 6.2 && Math.abs(q.y - c.y) < 3)) picked.push(c);
        }
      }
      if (gi === 1) {
        // the ram: his rock is the spot itself (on top of a rock if one stands there)
        P.sky = { x: gx, y: topAt(K, gx, gz, { near: 3 }), z: gz, ry: -Math.PI / 4 + 0.25 };
      }
      P.goatHomes.push(P.ledges.length);
      for (const c of picked) P.ledges.push({ x: c.x, y: c.y, z: c.z, group: gi });
    });
  }
  // ---- the moths: the ash fields they come up out of at dusk
  P.mothFields = (S.ashMothFields || []).map(([x, z]) => ({ x, z, y: world.heightAt(x, z) }));
  P.mothGround = { x: S.square.x, z: S.square.z, r: 18 };
  if (L.SPIRE && S.wyrmNest) P.low = fromLowlands(K, L, P);
  return P;
}

// ---- the Lowlands (DESIGN 12, docs/forge/notes/lowlands-ready.md): the Glass Spire's wyrms and their loops, the
// harbour (the lagoon's striders, the ravens' quays and cranes), the spur's goats, the moths' lowland fields. The
// crater's places are untouched; this only adds.
function fromLowlands(K, L, P) {
  const S = L.SITES, world = K.world;
  const G = (x, z) => world.standHeight(x, z);
  const low = {};
  // the wyrms: the nest on the spire's top, the roosts round it (on whatever stands there), and three loops out over
  // the Lowlands (closed, control points [x, height over the ground, z], kept 3.5 m or more over the ground)
  const SP = L.SPIRE;
  low.nest = { x: S.wyrmNest.x, y: topAt(K, S.wyrmNest.x, S.wyrmNest.z, { near: 3 }), z: S.wyrmNest.z };
  low.roosts = (S.wyrmRoosts || []).map(([x, z]) => ({ x, y: topAt(K, x, z, { near: 3 }) + 0.02, z }));
  const top = SP.top + 4;
  const loop = (pts) => pts.map(([x, h, z]) => [x, Math.max(G(x, z) + 3.5, h === 'top' ? top : G(x, z) + h), z]);
  low.loops = [
    // the Ashwood: out from the spire over the chain bridge, round the valley and back
    loop([[SP.x + 3, 'top', SP.z + 2], [-104, 8, 14], [-86, 9, 34], [-66, 10, 46], [-58, 11, 24], [-78, 10, 6], [-102, 9, -6], [SP.x - 4, 'top', SP.z - 3]]),
    // the long one: over the Ashwood, along the spur, out over the Obsidian Flats, back high along the heart's foot
    loop([[SP.x + 2, 'top', SP.z + 3], [-98, 9, 24], [-64, 9, 52], [-36, 8, 72], [-6, 8, 86], [22, 8, 84], [30, 9, 68], [2, 10, 60], [-32, 11, 46], [-70, 11, 22], [SP.x - 3, 'top', SP.z - 2]]),
    // the harbour run: across the Flats to the lagoon and the cranes, home over the Flats' south
    loop([[SP.x + 2, 'top', SP.z + 3], [-90, 10, 30], [-50, 10, 58], [-8, 9, 78], [30, 9, 70], [58, 8, 36], [76, 8, 22], [84, 9, 34], [56, 9, 52], [20, 10, 92], [-24, 10, 84], [-70, 11, 40], [SP.x - 3, 'top', SP.z - 2]]),
  ];
  // the harbour's cranes (props' anchors.cranes tips when there, else the plan's spots with a ray for whatever stands)
  const cranes = dig(K.modules, ['props.anchors.cranes', 'props.anchors.harbour.cranes']);
  low.cranes = [];
  if (Array.isArray(cranes)) for (const c of cranes) {
    const p = asPoint(c?.tip || c?.top || c);
    if (p && Number.isFinite(p.y)) low.cranes.push({ x: p.x, y: p.y + 0.02, z: p.z });
  }
  if (!low.cranes.length) for (const [x, z] of S.cranes || []) {
    const y = topAt(K, x, z, { near: 14 });
    if (y > G(x, z) + 2) low.cranes.push({ x, y: y + 0.02, z });
  }
  // the lagoon (the striders' crust)
  const lg = L.LAVA?.lagoon;
  low.lagoon = lg ? { x: lg.x, z: lg.z, r: lg.r, y: lg.y } : null;
  // the ravens: a wheel over the harbour, perches along the quays' lava-side kerbs, the cranes and the lighthouse
  P.wheels.push({ x: 72, y: -11 + 11, z: 22, r: 7, kind: 'harbour' });
  for (const k of ['quay1', 'quay2']) {
    const q = S[k];
    if (!q) continue;
    const line = P.perches.length;
    // the side towards the lava: the long edge whose middle is nearer it
    const [ax, az] = L.toWorld(q, 0, q.d / 2), [bx, bz] = L.toWorld(q, 0, -q.d / 2);
    const side = L.lavaDist(ax, az) < L.lavaDist(bx, bz) ? 1 : -1;
    for (let lx = -q.w / 2 + 1; lx <= q.w / 2 - 1; lx += 1.6) {
      const [x, z] = L.toWorld(q, lx, side * (q.d / 2 - 0.25));
      P.perches.push({ x, y: topAt(K, x, z, { near: 1.2 }) + 0.02, z, kind: 'quay', line });
    }
  }
  for (const c of low.cranes) P.perches.push({ ...c, kind: 'crane' });
  if (S.lighthouseLamp) {
    const { x, z } = S.lighthouseLamp;
    const y = topAt(K, x, z, { near: 14 });
    if (y > G(x, z) + 3) P.perches.push({ x, y: y + 0.02, z, kind: 'crane' });
  }
  // the spur's goats: ledges along its crest (a little off it either side), the high rock at its root on the skyline
  const SU = L.SPUR;
  low.spurLedges = [];
  if (SU) {
    for (let t = 0.12; t <= 0.92; t += 0.06) for (const off of [-1.6, 0, 1.8]) {
      const dx = SU.b[0] - SU.a[0], dz = SU.b[1] - SU.a[1], l = Math.hypot(dx, dz);
      const x = SU.a[0] + dx * t + (-dz / l) * off, z = SU.a[1] + dz * t + (dx / l) * off;
      if (!L.walkable(x, z) || L.slopeAt(x, z) > 34 || L.lavaDist(x, z) < 2) continue;
      const pa = L.pathAt?.(x, z);
      if (pa && pa.d < pa.w + 0.4) continue;
      const y = topAt(K, x, z, { near: 2.5 });
      const c = { x, y, z };
      if (low.spurLedges.every((q) => Math.hypot(q.x - x, q.z - z) > 2.3) && (!low.spurLedges.length || low.spurLedges.some((q) => Math.hypot(q.x - x, q.z - z) < 6.2 && Math.abs(q.y - y) < 3))) low.spurLedges.push(c);
    }
    const hi = low.spurLedges.slice(0, 6).reduce((a, b) => (b.y > (a?.y ?? -1e9) ? b : a), null);
    if (hi) {
      low.spurSky = { x: hi.x, y: hi.y, z: hi.z, ry: -Math.PI / 4 + 0.3 };
      low.spurLedges = low.spurLedges.filter((q) => q !== hi);
    }
  }
  // the moths: the Ashwood's clearings and the Flats' dunes
  for (const [x, z] of [[-70, 30], [-84, 44], [34, 94], [-2, 96]]) P.mothFields.push({ x, z, y: world.heightAt(x, z) });
  return low;
}

// DESIGN.md section 2, the fallbacks when the plan has no better anchor
const D = {
  lake: { x: -18, z: 2, r: 9, y: 0.4 },
  vent: { x: -24, z: -44, y: 34 },
  greatForge: { x: -10, z: -38, y: 18 },
  square: { x: 8, z: 6 },
  lantern: { x: -2, z: -20 },
  mine: { x: -38, z: -16 },
  gate: { x: 30, z: 26 },
};

function site(L, ...names) {
  const S = L.SITES || {};
  for (const n of names) {
    const v = S[n];
    const p = asPoint(v);
    if (p) return { ...v, ...p };
  }
  return null;
}

function lavaFn(K, L) {
  const lava = K.modules.lava;
  if (lava && typeof lava.levelAt === 'function') return (x, z) => lava.levelAt(x, z);
  if (lava && typeof lava.lavaAt === 'function') return (x, z) => lava.lavaAt(x, z);
  if (typeof L.lavaAt === 'function') return (x, z) => L.lavaAt(x, z);
  return null;
}

// ---- the forge's plan (written against DESIGN.md section 2; checked on the real layout.js when it lands)
function fromPlan(K, L) {
  const H = (x, z) => K.world.heightAt(x, z);
  const P = {};
  const LV = L.LAVA || {};
  // the lake: { x, z, r, y } under one of a few names
  const lk = LV.lake || LV.LAKE || null;
  if (lk) {
    const c = asPoint(lk.centre || lk.center || lk) || D.lake;
    P.lake = { x: c.x, z: c.z, r: lk.r ?? lk.radius ?? lk.rx ?? D.lake.r, y: lk.y ?? lk.surface ?? lk.level ?? D.lake.y };
  } else P.lake = null;
  // the rivers: polylines with widths and surface heights
  P.rivers = [];
  for (const rv of LV.rivers || LV.RIVERS || []) {
    const raw = rv.pts || rv.points || rv.line || rv.path || [];
    const pts = raw.map((q) => (Array.isArray(q) ? [q[0], q.length > 2 ? q[2] : q[1]] : [q.x, q.z]));
    const ys = raw.map((q) => (Array.isArray(q) && q.length > 2 ? q[1] : q.y));
    if (pts.length < 2) continue;
    P.rivers.push({ pts, w: rv.w ?? rv.width ?? 2, y: rv.y ?? rv.surface ?? null, ys: ys.every(Number.isFinite) ? ys : null, name: rv.name || '' });
  }
  P.bask = [];
  P.leap = [];
  // the vent, the Great Forge, the nest
  const vent = site(L, 'summitVent', 'vent', 'summit') || { ...D.vent };
  vent.y = Number.isFinite(vent.y) ? vent.y : H(vent.x, vent.z);
  const gf = site(L, 'greatForge', 'great') || { ...D.greatForge };
  gf.y = Number.isFinite(gf.y) ? gf.y : H(gf.x, gf.z);
  const grip = site(L, 'hammerGrip', 'grip', 'ravenNest', 'nest', 'hammerGripNest');
  const nestA = asPoint(dig(K.modules, ['props.anchors.ravenNest', 'props.anchors.nest', 'props.ravenNest']));
  if (nestA && Number.isFinite(nestA.y)) P.nest = { x: nestA.x, y: nestA.y, z: nestA.z, ry: Math.PI / 4, own: false };
  else {
    const n = grip || { x: vent.x + 4, z: vent.z + 3 };
    P.nest = { x: n.x, y: Number.isFinite(n.y) ? n.y : H(n.x, n.z), z: n.z, ry: Math.PI / 4, own: true };
  }
  P.wheels = [{ x: vent.x, y: vent.y + 12, z: vent.z, r: 9, kind: 'vent' }];
  P.perches = [];
  P.roost = [];
  P.ledges = [];
  P.sky = null;
  P.lamps = [];
  P.vent = { x: vent.x, y: vent.y, z: vent.z };
  P.greatForge = { x: gf.x, y: gf.y, z: gf.z };
  P.mothGround = { x: D.square.x, z: D.square.z, r: 18 };
  return P;
}

/** the anchors other modules give (buildings' roofs and chimneys, props' chains, rails and lamps) */
function fromModules(K, P) {
  const L = K.L || {};
  const push = (arr, q, extra) => {
    const p = asPoint(q);
    if (p && Number.isFinite(p.y)) arr.push({ x: p.x, y: p.y, z: p.z, ...extra });
  };
  const BA = dig(K.modules, ['buildings.anchors']) || {};
  const PA = dig(K.modules, ['props.anchors']) || {};
  // roof ridges: { a, b } lines, a spot every metre or so clear of the ends
  for (const r of BA.ridges || []) {
    const a = asPoint(r?.a), b = asPoint(r?.b);
    if (!a || !b || !Number.isFinite(a.y) || !Number.isFinite(b.y)) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.floor((len - 0.6) / 0.9);
    const line = P.perches.length;
    for (let k = 0; k <= n; k++) {
      const t = n > 0 ? 0.3 / len + (k / n) * (1 - 0.6 / len) : 0.5;
      P.perches.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + 0.04, z: a.z + (b.z - a.z) * t, kind: 'roof', line });
    }
  }
  for (const q of BA.perches || []) push(P.perches, q, { kind: 'roof' });
  // chimney tops (a raven on a warm chimney pot: by day a perch, at night a roost)
  const chim = BA.chimneys || BA.chimneyTops || [];
  for (const q of chim) {
    const p = asPoint(q?.top || q);
    if (!p || !Number.isFinite(p.y)) continue;
    P.perches.push({ x: p.x, y: p.y + 0.02, z: p.z, kind: 'chimney' });
    P.roost.push({ x: p.x, y: p.y + 0.02, z: p.z, kind: 'chimney' });
  }
  // the chimneys' clusters: where the ravens wheel over the town
  if (chim.length) {
    const pts = chim.map((q) => asPoint(q?.top || q)).filter((p) => p && Number.isFinite(p.y));
    const used = new Set();
    for (let i = 0; i < pts.length && P.wheels.length < 7; i++) {
      if (used.has(i)) continue;
      const near = pts.map((p, j) => [p, j]).filter(([p]) => Math.hypot(p.x - pts[i].x, p.z - pts[i].z) < 14);
      if (near.length < 2) continue;
      for (const [, j] of near) used.add(j);
      const cx = near.reduce((s, [p]) => s + p.x, 0) / near.length, cz = near.reduce((s, [p]) => s + p.z, 0) / near.length;
      const cy = Math.max(...near.map(([p]) => p.y));
      P.wheels.push({ x: cx, y: cy + 6, z: cz, r: 6, kind: 'chimneys' });
    }
  }
  // chains (the Great Forge's): points along each chain, or a list of { x, y, z }
  for (const c of PA.chains || BA.chains || []) {
    const pts = Array.isArray(c?.pts) ? c.pts : Array.isArray(c) ? c : [c];
    const line = P.perches.length;
    for (const q of pts) {
      const p = asPoint(q);
      if (!p || !Number.isFinite(p.y)) continue;
      P.perches.push({ x: p.x, y: p.y + 0.03, z: p.z, kind: 'chain', line });
      P.roost.push({ x: p.x, y: p.y + 0.03, z: p.z, kind: 'chain' });
    }
  }
  // rails: the props' mine rails, else the plan's RAILS ({ pts: [[x, z, railTopY], ...] }): a spot every 2.4 m
  // along one rail (a raven stands on its top), at most 16
  let rails = PA.rails || L.RAILS || [];
  if (rails && !Array.isArray(rails) && rails.pts) rails = [rails];
  const gauge = (L.RAILS?.gauge ?? 0.9) / 2;
  for (const r of Array.isArray(rails) ? rails : []) {
    const raw = r?.pts || r?.points || (Array.isArray(r) ? r : null);
    if (!raw || raw.length < 2) continue;
    // arrays are the plan's [x, z, y?]; objects { x, y, z }
    const pt = (q) => (Array.isArray(q) ? { x: q[0], z: q[1], y: q[2] } : asPoint(q));
    const line = P.perches.length;
    let acc = 0, next = 1.2, made = 0;
    for (let i = 0; i < raw.length - 1 && made < 16; i++) {
      const a = pt(raw[i]), b = pt(raw[i + 1]);
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      while (next <= acc + len && made < 16) {
        const t = (next - acc) / (len || 1);
        const dx = (b.x - a.x) / (len || 1), dz = (b.z - a.z) / (len || 1);
        // on the rail to the right of the way up
        const x = a.x + (b.x - a.x) * t + dz * gauge, z = a.z + (b.z - a.z) * t - dx * gauge;
        const y = Number.isFinite(a.y) && Number.isFinite(b.y) ? a.y + (b.y - a.y) * t + 0.03 : K.world.standHeight(x, z) + 0.12;
        P.perches.push({ x, y, z, kind: 'rail', line });
        made++;
        next += 2.4;
      }
      acc += len;
    }
  }
  // lamps
  for (const q of PA.lamps || PA.lanterns || BA.lamps || []) push(P.lamps, q?.light?.pos || q?.pos || q, {});
}

/** warm rocks by the lava: spots on firm ground 0.7 to 1.6 m off the lava's edge, with their way in */
function findBask(K, P) {
  const lavaAt = P.lavaAt;
  if (!lavaAt) return;
  const L = K.L || {};
  const world = K.world;
  const ok = (x, z) => {
    if (lavaAt(x, z) !== null) return false;
    if (world.walkable && !world.walkable(x, z)) return false;
    if (L.reserved && L.reserved(x, z, 0.3)) return false;
    if (L.slopeAt && L.slopeAt(x, z) > 30) return false;
    return true;
  };
  const cands = [];
  // round the lake
  if (P.lake) {
    const { x, z, r } = P.lake;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      // the edge along this ray, then a spot just past it
      let edge = null;
      for (let d = r * 0.6; d < r * 1.6; d += 0.2) if (lavaAt(x + ca * d, z + sa * d) === null) {
        edge = d;
        break;
      }
      if (edge === null) continue;
      const bx = x + ca * (edge + 0.9), bz = z + sa * (edge + 0.9);
      if (!ok(bx, bz)) continue;
      cands.push({ x: bx, z: bz, ex: x + ca * (edge - 0.5), ez: z + sa * (edge - 0.5), a });
    }
  }
  // along the rivers' banks
  for (const rv of P.rivers) {
    for (let i = 0; i < rv.pts.length - 1; i++) {
      const [ax, az] = rv.pts[i], [bx, bz] = rv.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      for (let s = 1.5; s < len; s += 3.0) {
        const cx = ax + dx * s, cz = az + dz * s;
        for (const side of [1, -1]) {
          const nx = -dz * side, nz = dx * side;
          let edge = null;
          for (let d = 0; d < rv.w + 2; d += 0.15) if (lavaAt(cx + nx * d, cz + nz * d) === null) {
            edge = d;
            break;
          }
          if (edge === null) continue;
          const px = cx + nx * (edge + 0.85), pz = cz + nz * (edge + 0.85);
          if (!ok(px, pz)) continue;
          cands.push({ x: px, z: pz, ex: cx + nx * Math.max(0, edge - 0.45), ez: cz + nz * Math.max(0, edge - 0.45) });
        }
      }
    }
  }
  // keep them apart (2.5 m) and prefer spots the default camera sees (south and east of the lava: the side towards
  // the view puts a salamander in front of the glow)
  const scored = cands.map((c) => ({ ...c, s: (c.x + c.z) * 0.02 + Math.sin(c.x * 1.7 + c.z * 2.3) * 0.2 }));
  scored.sort((a, b) => b.s - a.s);
  const out = [];
  for (const c of scored) {
    if (out.length >= 10) break;
    if (out.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 2.5)) out.push(c);
  }
  P.bask = out.map((c) => ({ x: c.x, y: world.standHeight(c.x, c.z), z: c.z, ry: headingTo(c.ex - c.x, c.ez - c.z) + 0.6, ex: c.ex, ez: c.ez }));
}

/** leap spots: along the rivers' middles, every few metres, facing upstream */
function findLeaps(P) {
  if (P.leap.length) return;
  for (const rv of P.rivers) {
    const pts = rv.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (let s = 1.2; s < len - 0.6; s += 2.6) {
        const x = ax + ((bx - ax) * s) / len, z = az + ((bz - az) * s) / len;
        if (P.lavaAt && P.lavaAt(x, z) === null) continue;
        // upstream: towards the polyline's start (the rivers run from the lake or the source downhill)
        P.leap.push({ x, z, dir: headingTo(ax - bx, az - bz), w: rv.w });
      }
    }
  }
  // the lake as well (fewer: every fourth spot), when there are no rivers
  if (!P.leap.length && P.lake) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      P.leap.push({ x: P.lake.x + Math.cos(a) * P.lake.r * 0.5, z: P.lake.z + Math.sin(a) * P.lake.r * 0.5, dir: a + Math.PI / 2, w: 2 });
    }
  }
}

/** goats: ledges on the outer slopes and the rim (from the plan's zones and slopes), and the rock against the sky */
function findLedges(K, P) {
  if (P.ledges.length) return;
  const L = K.L || {};
  const world = K.world;
  if (!L.BOUNDS || typeof L.height !== 'function') return;
  const B = L.BOUNDS;
  const cands = [];
  for (let x = B.x0 + 4; x <= B.x1 - 4; x += 1.6) for (let z = B.z0 + 4; z <= B.z1 - 4; z += 1.6) {
    const place = typeof L.placeAt === 'function' ? L.placeAt(x, z) : '';
    const outer = /outer|slope|rim/i.test(String(place || ''));
    if (!outer) continue;
    if (L.edgeDist && L.edgeDist(x, z) < 2.5) continue;
    if (L.reserved && L.reserved(x, z, 0.5)) continue;
    if (P.lavaAt && P.lavaAt(x, z) !== null) continue;
    const sl = L.slopeAt ? L.slopeAt(x, z) : 20;
    if (sl > 34) continue;
    const y = world.standHeight(x, z);
    cands.push({ x, y, z, s: y * 0.05 + Math.sin(x * 0.9 + z * 1.3) });
  }
  cands.sort((a, b) => b.s - a.s);
  for (const c of cands) {
    if (P.ledges.length >= 12) break;
    if (P.ledges.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 3)) P.ledges.push({ x: c.x, y: c.y, z: c.z });
  }
  if (!P.sky && P.ledges.length) {
    const top = P.ledges.reduce((a, b) => (b.y > a.y ? b : a));
    P.sky = { ...top, ry: -Math.PI / 4 + 0.3 };
  }
}

/** what every places table gets: lavaAt, heights filled in, bask rocks, leap spots, goat ledges, module anchors */
function finish(K, P) {
  const L = K.L || {};
  const world = K.world;
  P.rivers ||= [];
  P.bask ||= [];
  P.leap ||= [];
  P.wheels ||= [];
  P.perches ||= [];
  P.roost ||= [];
  P.ledges ||= [];
  P.lamps ||= [];
  const fn = lavaFn(K, L);
  P.lavaAt = fn || ((x, z) => {
    if (P.lake && Math.hypot(x - P.lake.x, z - P.lake.z) < P.lake.r) return P.lake.y;
    return null;
  });
  if (!L.LIFE) fromModules(K, P);
  if (!P.bask.length) findBask(K, P);
  findLeaps(P);
  findLedges(K, P);
  for (const b of P.bask) if (!Number.isFinite(b.y)) b.y = world.standHeight(b.x, b.z);
  for (const q of P.ledges) if (!Number.isFinite(q.y)) q.y = world.standHeight(q.x, q.z);
  for (const q of P.perches) if (!Number.isFinite(q.y)) q.y = world.standHeight(q.x, q.z) + 0.1;
  if (P.sky && !Number.isFinite(P.sky.y)) P.sky.y = world.standHeight(P.sky.x, P.sky.z);
  if (P.nest && !Number.isFinite(P.nest.y)) P.nest.y = world.standHeight(P.nest.x, P.nest.z);
  // the roost falls back to the perches nearest the Great Forge or the vent (warm), then any perch
  if (!P.roost.length) {
    const c = P.greatForge || P.vent || P.wheels[0] || { x: 0, z: 0 };
    P.roost = P.perches.slice().sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z)).slice(0, 10);
  }
  P.lavaY = (x, z, fallback = 0) => {
    const y = P.lavaAt(x, z);
    return y === null || y === undefined ? fallback : y;
  };
  /** is (x, z) in the lava with m metres of lava round it */
  P.inLava = (x, z, m = 0.4) => {
    if (P.lavaAt(x, z) === null) return false;
    if (m <= 0) return true;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      if (P.lavaAt(x + Math.cos(a) * m, z + Math.sin(a) * m) === null) return false;
    }
    return true;
  };
  P.clampY = (v) => clamp(v, -50, 200);
  return P;
}

export const _test = { D };
export { THREE };
