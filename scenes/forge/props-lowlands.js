import * as THREE from 'three';
import { Rng, clamp } from '../../engine/noise.js';
import { A, at, box, boxC, cyl, cone, blob, rock, vary, beam, litTop, lathe, chain, sagPts, rivet, bollard, barrel, crate, sack, basket, heap, signpost, pictogram } from './props-shapes.js';
import { PBuilder, hotMaterial } from './props-mat.js';
import { frameOf, gateBridge } from './props-bridges.js';

// The Lowlands' dressing (props; DESIGN 12, notes in docs/forge/props.md "The Lowlands"). Placed from the plan
// (layout.js: LOWLAND_LOTS, SITES, BRIDGE, JOINS), each lobe merged in its own region (props-mat.js Regions: flats,
// harbour, ashwood, spur, spire), so a view of one culls the rest:
//
//   - the iron chain bridge to the Glass Spire (BRIDGE.chain): basalt anchor pillars, two great sagging chains with
//     hangers, a plank deck on stringers; the deck and the chains sway a little (their own group, posed from the clock)
//   - the harbour's stone bridge over the harbour river (BRIDGE.harbour: the Gate Bridge's builder, a lamp of its own)
//   - the quays: iron bollards along the lava-side kerbs, chains slung between them, coiled ropes, a burnt mooring rope
//   - the two iron jib cranes on quay1 (SITES.cranes; anchors.cranes: the flare wyrms perch on them), one with a net of
//     ore on its hook
//   - the half-sunk iron ore barge in the lagoon (SITES.barge): rust, ore spilling over its low side, a leaning mast
//   - crates, barrels, sacks and nets of ore on the quays and by the warehouse, a small boat shed on the lagoon's shore
//   - lamps along the quays (group 'harbour', cold at the start, lit by the finale's wave); the keeper's two lanterns
//     on the cranes' masts are kept burning (look round 2)
//   - ore heaps, crates, barrels, sacks and rope coils on the quays, mooring rings in the kerbs (look round 2)
//   - the Ashwood: the seven standing stones (rough basalt, no symbols), the woodcutter's axe in a stump and his log pile
//   - picture signposts at the joins (switchback, harbour stair, spur, the chain bridge's landing)
//   - the Flats' geyser and vent mouths, only if the terrain left them to us (it has none: terrain.geysers / vents)
//
//   buildLowlands(ctx, M, R, kit, lamps) -> { anchors: { cranes, barge, chainBridge, harbourBridge, bollards, quayLamps,
//     stones, signs, geysers, vents, boatShed }, sway (the chain bridge's group), update(t), meshes, glints }

const TAU = Math.PI * 2;

export function buildLowlands(ctx, M, R, kit, lamps) {
  const L = ctx.layout;
  const S = L.SITES;
  const H = kit.H;
  const rng = new Rng(8801);
  const out = { anchors: {}, meshes: [], glints: [], update: null };
  if (!L.LOWLAND_LOTS) return out;
  const lots = Object.fromEntries(L.LOWLAND_LOTS.map((l) => [l.key, l]));
  const placed = [];

  // ---- the Lowlands' own clearances -------------------------------------------------------------------------------
  const EGGS = ['eggGeyser', 'eggMirror', 'eggBirthday', 'eggBottle', 'mirror', 'hotSpring'].map((k) => S[k]).filter(Boolean);
  const SPOTS = [...(S.geysers || []), ...(S.emberVents || [])];
  /** is the disc (x, z, r) free on a lobe: off the paths (path m), stairs, the lots (unless lots false), lava, water,
   *  bridges, the eggs' and the cinderlings' spots, the stones' ring, the barge, and what this file placed */
  const free = (x, z, r = 0.4, o = {}) => {
    if (L.edgeDist(x, z) < 1.1 + r) return false;
    const p = L.pathAt(x, z);
    if (p.d - p.w < (o.path ?? 0.5) + r) return false;
    if (L.stairAt(x, z) !== null || L.bridgeAt(x, z) !== null) return false;
    if (o.lots !== false && L.LOWLAND_LOTS.some((l) => L.rectDist(l, x, z) < r + 0.3)) return false;
    if (L.lavaDist(x, z) < (o.lava ?? 0.6) + r || L.waterDepthAt(x, z) > 0.01) return false;
    if (EGGS.some((s) => Math.hypot(x - s.x, z - s.z) < 1.7 + r)) return false;
    if (SPOTS.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 1.9 + r)) return false;
    const ss = S.standingStones;
    if (ss && Math.abs(Math.hypot(x - ss.x, z - ss.z) - ss.r) < 1.2 + r && !o.stones) return false;
    if (S.barge && Math.hypot(x - S.barge.x, z - S.barge.z) < 4 + r) return false;
    if (o.heart !== true && L.heartDist(x, z) > -0.5) return false;
    return placed.every(([px, pz, pr]) => Math.hypot(x - px, z - pz) > r + pr + 0.08);
  };
  const find = (x, z, r, o = {}) => {
    if (free(x, z, r, o)) return [x, z];
    for (let k = 1; k <= (o.tries ?? 40); k++) {
      const a = k * 2.4, d = 0.25 * Math.sqrt(k) * (o.reach ?? 1);
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (free(px, pz, r, o)) return [px, pz];
    }
    return null;
  };
  const mark = (x, z, r) => placed.push([x, z, r]);
  const solid = (x, z, r, o = {}) => {
    kit.collide(o.box ? { x, z, hw: o.box[0], hd: o.box[1], ry: -(o.ry || 0) } : { x, z, r });
    kit.pool({ x, z, rx: (o.box ? o.box[0] : r) + 0.12, rz: (o.box ? o.box[1] : r) + 0.1, ry: o.ry || 0, box: !!o.box, lean: 0.18, strength: o.pool ?? 0.7 });
    if (o.drift !== false) kit.drift(x, z, r, { k: o.k ?? 0.8 });
    mark(x, z, o.mark ?? (o.box ? Math.max(o.box[0], o.box[1]) : r));
  };
  /** a lot's frame: local (lx, lz) to world */
  const lotW = (l, lx, lz) => [l.x + lx * Math.cos(l.ry || 0) + lz * Math.sin(l.ry || 0), l.z - lx * Math.sin(l.ry || 0) + lz * Math.cos(l.ry || 0)];

  // ==== the chain bridge to the Glass Spire ==========================================================================
  const Bc = L.BRIDGE?.chain;
  if (Bc) out.anchors.chainBridge = chainBridge(ctx, M, R, kit, Bc, out);
  // ==== the harbour's stone bridge ===================================================================================
  const Bh = L.BRIDGE?.harbour;
  if (Bh) {
    try {
      const r = gateBridge(ctx, M, R, kit, lamps, Bh, { seed: 7791, group: 'harbour', lamp: 'harbour-bridge', light: null });
      out.anchors.harbourBridge = r.anchors;
    } catch (e) {
      console.error('[props] harbour bridge failed:', e);
    }
  }

  // ==== the quays: bollards on the lava-side kerbs, chains slung between them, ropes =================================
  const bollards = [];
  const quayLamps = [];
  for (const key of ['quay1', 'quay2']) {
    const q = lots[key];
    if (!q) continue;
    // which long side meets the lava
    const side = (() => {
      const [ax, az] = lotW(q, 0, q.d / 2 + 0.7), [bx, bz] = lotW(q, 0, -q.d / 2 - 0.7);
      return L.lavaDist(ax, az) < L.lavaDist(bx, bz) ? 1 : -1;
    })();
    const zE = side * (q.d / 2 - 0.42);
    const tops = [];
    const n = Math.max(2, Math.round(q.w / 2.6));
    for (let i = 0; i <= n; i++) {
      const lx = -q.w / 2 + 0.7 + ((q.w - 1.4) * i) / n;
      const [x, z] = lotW(q, lx, zE);
      if ((S.cranes || []).some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 1.3)) continue;
      if (EGGS.some((s) => Math.hypot(x - s.x, z - s.z) < 1.3)) continue;
      const p = L.pathAt(x, z);
      if (p.d - p.w < 0.05) continue;
      const y = H(x, z);
      const b = kit.b(x, z);
      const top = bollard(b, M, at(x, y, z, rng.float(0, TAU)), 900 + bollards.length);
      kit.collide({ x, z, r: 0.17 });
      kit.pool({ x, z, rx: 0.26, rz: 0.24, lean: 0.12, strength: 0.6 });
      mark(x, z, 0.2);
      bollards.push({ x, y: y + top, z, quay: key });
      tops.push([x, y + 0.36, z]);
      // a coil of rope on every third one, a chain's loose end on another
      if (bollards.length % 3 === 1) {
        for (let k = 0; k < 3; k++) b.add(new THREE.TorusGeometry(0.17 - k * 0.025, 0.035, 4, 10).rotateX(Math.PI / 2), M.rope, at(x, y + 0.4 + k * 0.06, z, k));
      }
    }
    // chains slung between neighbours (most pairs), sagging along the kerb
    for (let i = 0; i < tops.length - 1; i++) {
      if (Math.hypot(tops[i][0] - tops[i + 1][0], tops[i][2] - tops[i + 1][2]) > 3.6 || rng.chance(0.3)) continue;
      chain(kit.b(tops[i][0], tops[i][2]), M, sagPts(tops[i], tops[i + 1], 0.22, 7), 0.13, 920 + i + (key === 'quay2' ? 40 : 0));
    }
    // a burnt mooring rope over the kerb, its end hanging down towards the lava
    if (tops.length > 2) {
      const [x, y, z] = tops[1];
      const [ox, oz] = [lotW(q, 0, side)[0] - q.x, lotW(q, 0, side)[1] - q.z];
      const pts = [[x, y + 0.02, z], [x + ox * 0.5, y - 0.15, z + oz * 0.5], [x + ox * 0.9, y - 0.65, z + oz * 0.9], [x + ox * 1.0, y - 1.1, z + oz * 1.0]];
      const b = kit.b(x, z);
      for (let k = 0; k < pts.length - 1; k++) b.add(beam(pts[k], pts[k + 1], 0.07, 0.07), k === pts.length - 2 ? M.charred : M.rope, null);
    }
    // lamp posts along the quay's back (the street side), cold until the finale
    const nl = key === 'quay1' ? 3 : 1;
    for (let i = 0; i < nl; i++) {
      const lx = nl === 1 ? -q.w * 0.3 : -q.w / 2 + 1.6 + ((q.w - 3.2) * i) / (nl - 1);
      let [x, z] = lotW(q, lx, -side * (q.d / 2 - 0.35));
      const p = L.pathAt(x, z);
      if (p.d - p.w < 0.25) [x, z] = kit.clear(x, z, 0.3);
      if ((S.cranes || []).some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 1.5)) continue;
      const [tx, tz] = lotW(q, lx, zE);
      const ry = Math.atan2(-(tz - z), tx - x);
      const lamp = lamps?.add({ kind: 'post', x, z, ry, group: 'harbour', name: `quay-${key}-${i}`, light: i === 1 || key === 'quay2' ? { radius: 4.2, intensity: 4.0 } : null, h: 2.8 });
      if (lamp) quayLamps.push(lamp.glass);
      kit.collide({ x, z, r: 0.2 });
      kit.pool({ x, z, rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
      kit.drift(x, z, 0.24, { k: 0.7 });
      mark(x, z, 0.3);
    }
  }
  out.anchors.bollards = bollards;

  // ==== the two jib cranes on quay1 ===================================================================================
  const cranes = [];
  (S.cranes || []).forEach(([cx, cz], i) => {
    const q = lots.quay1;
    // the jib swings out over the lava side, a little turned along the quay
    let dx = 0, dz = 1;
    if (q) {
      const [ax, az] = lotW(q, 0, q.d / 2 + 0.7), [bx, bz] = lotW(q, 0, -q.d / 2 - 0.7);
      const s = L.lavaDist(ax, az) < L.lavaDist(bx, bz) ? 1 : -1;
      dx = Math.sin(q.ry || 0) * s;
      dz = Math.cos(q.ry || 0) * s;
    }
    const turn = i ? -0.45 : 0.55;
    const ry = Math.atan2(dx, dz) + turn;
    const y = H(cx, cz);
    const b = kit.b(cx, cz);
    const r = crane(b, M, at(cx, y, cz, ry), i ? 'empty' : 'ore', 940 + i * 17);
    const W = (p) => new THREE.Vector3(...p).applyMatrix4(at(cx, y, cz, ry));
    const tip = W(r.tip), hook = W(r.hook), mast = W(r.mast);
    cranes.push({ x: tip.x, y: tip.y, z: tip.z, tip: { x: tip.x, y: tip.y, z: tip.z }, mast: { x: mast.x, y: mast.y, z: mast.z }, hook: { x: hook.x, y: hook.y, z: hook.z }, base: { x: cx, y, z: cz }, ry, perches: [tip.toArray(), mast.toArray()] });
    kit.collide({ x: cx, z: cz, r: 0.62 });
    kit.pool({ x: cx, z: cz, rx: 0.8, rz: 0.8, lean: 0.2, strength: 0.75 });
    kit.drift(cx, cz, 0.5, { k: 0.8 });
    mark(cx, cz, 0.8);
  });
  out.anchors.cranes = cranes;

  // (look round 2, R2-P1: the quays read empty at play zoom) the keeper's two lanterns, hung off the cranes' masts on
  // iron brackets on the quay's street side, kept burning in a cold town (props.js cold(): back to lit); the first
  // throws a small warm pool on the flags (one light, bounded to its spot), the second is glass only
  cranes.forEach((c, i) => {
    const P = at(c.base.x, c.base.y, c.base.z, c.ry);
    const b = kit.b(c.base.x, c.base.z);
    const side = i ? 1 : -1;
    b.add(litTop(beam([side * 0.2, 2.85, -0.05], [side * 0.78, 2.85, -0.05], 0.08, 0.1), 0.2), M.iron, P);
    b.add(beam([side * 0.2, 2.45, -0.05], [side * 0.62, 2.83, -0.05], 0.05, 0.05), M.iron, P);
    const hk = new THREE.Vector3(side * 0.74, 2.8, -0.05).applyMatrix4(P);
    const lamp = lamps?.add({ kind: 'hang', x: hk.x, y: hk.y, z: hk.z, ry: c.ry, group: 'harbour', name: `quay-lantern-${i}`, state: true, kept: true, light: i ? null : { radius: 3.2, intensity: 2.6 }, drop: 0.16, scale: 1.05 });
    if (lamp) quayLamps.push(lamp.glass);
  });

  // the quays' working clutter: ore heaps under the ore crane's reach and at quay2's end, crates and barrels in
  // stacks, coils of rope lying on the flags, iron mooring rings set in the kerbs between the bollards
  {
    const glintAt = (P, list) => { for (const g of list || []) out.glints.push(new THREE.Vector3(...g).applyMatrix4(P).toArray()); };
    const spots = [];
    if (lots.quay1) spots.push(['heap', ...lotW(lots.quay1, -5.4, 0.1), 0.9], ['crates', ...lotW(lots.quay1, -2.4, -0.2), 0.08], ['barrels', ...lotW(lots.quay1, 4.4, -0.3), 0.2], ['coil', ...lotW(lots.quay1, 0.8, 0.5), 0], ['coil', ...lotW(lots.quay1, 6.3, 0.4), 0], ['sacks', ...lotW(lots.quay1, -0.6, -0.4), 0.3]);
    if (lots.quay2) spots.push(['heap', ...lotW(lots.quay2, 3.0, 0.2), 0.7], ['crates', ...lotW(lots.quay2, -0.2, -0.2), -0.1], ['coil', ...lotW(lots.quay2, 1.2, 0.5), 0]);
    spots.forEach(([kind, x0, z0, a0], si) => {
      const r = kind === 'heap' ? 0.8 : kind === 'coil' ? 0.3 : 0.55;
      const p = find(x0, z0, r, { path: kind === 'coil' ? 0.15 : 0.3, lots: false, reach: 0.7 });
      if (!p) return;
      const [x, z] = p;
      const y = H(x, z);
      const b = kit.b(x, z);
      const ry = a0 + rng.float(-0.2, 0.2);
      const c = Math.cos(ry), sn = Math.sin(ry);
      if (kind === 'heap') {
        const P = at(x, y, z, rng.float(0, TAU));
        glintAt(P, heap(b, M, P, 0.75 + rng.float(0, 0.15), 0.55, M.ore, 1100 + si, 18));
        solid(x, z, 0.75, { k: 0.6 });
      } else if (kind === 'crates') {
        crate(b, M, at(x, y - 0.01, z, ry), 0.62, 0.5, 0.54, 'ore', 1110 + si);
        crate(b, M, at(x + c * 0.66, y - 0.01, z - sn * 0.66, ry - 0.08), 0.58, 0.48, 0.52, null, 1111 + si);
        crate(b, M, at(x + c * 0.3, y + 0.49, z - sn * 0.3, ry + 0.15), 0.52, 0.44, 0.48, 'coal', 1112 + si);
        barrel(b, M, at(x - c * 0.6, y - 0.02, z + sn * 0.6, rng.float(0, TAU)), 0.95, 'lid', 1113 + si);
        solid(x + c * 0.1, z - sn * 0.1, 0.5, { box: [1.0, 0.36], ry, mark: 1.0 });
      } else if (kind === 'barrels') {
        for (let k = 0; k < 4; k++) barrel(b, M, at(x + c * ((k % 2) - 0.5) * 0.62 + sn * (k > 1 ? 0.6 : 0), y - 0.02, z - sn * ((k % 2) - 0.5) * 0.62 + c * (k > 1 ? 0.6 : 0), rng.float(0, TAU)), 0.92, k === 2 ? 'tar' : 'lid', 1120 + si * 4 + k);
        solid(x + sn * 0.3, z + c * 0.3, 0.6, { box: [0.62, 0.62], ry, mark: 0.85 });
      } else if (kind === 'sacks') {
        for (let k = 0; k < 3; k++) sack(b, M, at(x + c * (k - 1) * 0.45, y, z - sn * (k - 1) * 0.45, rng.float(0, TAU)), 1.0, 0.4);
        sack(b, M, at(x + c * 0.2, y + 0.32, z - sn * 0.2, rng.float(0, TAU), 1, 0, 1.2), 0.95, 0.4);
        solid(x, z, 0.5, { box: [0.75, 0.3], ry, mark: 0.8 });
      } else {
        // a coil of rope lying flat: turns stacked a little off true, its loose end trailing
        for (let k = 0; k < 4; k++) b.add(new THREE.TorusGeometry(0.24 - k * 0.012, 0.045, 4, 12).rotateX(Math.PI / 2), M.rope, at(x + k * 0.012, y + 0.045 + k * 0.07, z - k * 0.01, k * 0.4));
        b.add(beam([x + 0.22, y + 0.05, z], [x + 0.62, y + 0.03, z + 0.18], 0.06, 0.05), M.rope, null);
        kit.pool({ x, z, rx: 0.32, rz: 0.3, lean: 0.12, strength: 0.6 });
        mark(x, z, 0.32);
      }
    });
    // mooring rings in the kerbs, between the bollards (an iron ring on a staple, hanging against the kerb's face)
    for (const [key, list] of [['quay1', bollards.filter((q) => q.quay === 'quay1')], ['quay2', bollards.filter((q) => q.quay === 'quay2')]]) {
      const q = lots[key];
      if (!q) continue;
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i], c2 = list[i + 1];
        const x = (a.x + c2.x) / 2, z = (a.z + c2.z) / 2;
        const y = H(x, z);
        const ry = Math.atan2(c2.x - a.x, c2.z - a.z) + Math.PI / 2;
        const b = kit.b(x, z);
        b.add(boxC(0.12, 0.06, 0.08), M.iron, at(x, y + 0.03, z, ry));
        b.add(new THREE.TorusGeometry(0.13, 0.03, 4, 10), M.rust, at(x, y + 0.02, z, ry, 1, -1.2, 0));
      }
    }
  }

  // ==== the half-sunk ore barge ======================================================================================
  if (S.barge) out.anchors.barge = barge(kit.b(S.barge.x, S.barge.z), M, S.barge, L, out.glints);

  // ==== crates, barrels, sacks and nets of ore: on the quays and by the warehouse's doors ===========================
  {
    const wh = lots.warehouse;
    const clusters = [];
    if (wh) {
      // beside the big doors (never in front of them), and along the warehouse's west side
      for (const [lx, lz] of [[-2.9, wh.d / 2 + 0.9], [3.0, wh.d / 2 + 0.85], [-wh.w / 2 - 0.9, 0.8]]) clusters.push([...lotW(wh, lx, lz), wh.ry]);
    }
    if (lots.quay2) clusters.push([...lotW(lots.quay2, 2.3, 0), 0.2], [...lotW(lots.quay2, -2.6, -0.2), -0.3]);
    if (lots.quay1) clusters.push([...lotW(lots.quay1, 2.0, -0.3), 0.08]);
    clusters.forEach(([x0, z0, ry], ci) => {
      const p = find(x0, z0, 0.55, { path: 0.35, lots: false, reach: 0.8 });
      if (!p) return;
      const [x, z] = p;
      const b = kit.b(x, z);
      const y = H(x, z);
      const c = Math.cos(ry), s = Math.sin(ry);
      const kind = ci % 3;
      if (kind === 0) {
        crate(b, M, at(x, y - 0.01, z, ry), 0.62, 0.5, 0.54, 'ore', 960 + ci);
        crate(b, M, at(x + c * 0.68, y - 0.01, z - s * 0.68, ry + 0.1), 0.56, 0.46, 0.5, null, 961 + ci);
        crate(b, M, at(x + c * 0.25, y + 0.49, z - s * 0.25, ry - 0.2), 0.5, 0.42, 0.46, 'coal', 962 + ci);
        barrel(b, M, at(x - c * 0.62 + s * 0.1, y - 0.02, z + s * 0.62 + c * 0.1, rng.float(0, TAU)), 0.95, 'lid', 963 + ci);
        solid(x + c * 0.1, z - s * 0.1, 0.5, { box: [1.0, 0.36], ry, mark: 1.0 });
      } else if (kind === 1) {
        oreNet(b, M, at(x, y, z, rng.float(0, TAU)), 0.62, 970 + ci);
        barrel(b, M, at(x + c * 0.7, y - 0.02, z - s * 0.7, rng.float(0, TAU)), 1.0, rng.chance(0.5) ? 'tar' : 'open', 971 + ci);
        sack(b, M, at(x - c * 0.55, y, z + s * 0.55, rng.float(0, TAU)), 1.0, 0.4);
        solid(x + c * 0.1, z - s * 0.1, 0.55, { box: [0.9, 0.42], ry, mark: 0.95 });
      } else {
        for (let k = 0; k < 3; k++) barrel(b, M, at(x + c * (k - 1) * 0.62, y - 0.02, z - s * (k - 1) * 0.62, rng.float(0, TAU)), 0.95, k === 1 ? 'lid' : 'open', 980 + ci * 3 + k);
        barrel(b, M, at(x + c * 0.3, y + 0.74, z - s * 0.3, rng.float(0, TAU), 1, Math.PI / 2, 0), 0.85, 'lid', 984 + ci);
        solid(x, z, 0.5, { box: [0.95, 0.34], ry, mark: 1.0 });
      }
    });
  }
  // ==== the boat shed on the lagoon's west shore ======================================================================
  if (L.LAVA?.lagoon) {
    const lg = L.LAVA.lagoon;
    let best = null;
    for (let a = 2.3; a <= 4.4 && !best; a += 0.12) {
      for (const d of [1.35, 1.5, 1.7]) {
        // round the lagoon's west and north-west shore, its open front to the lagoon
        const x = lg.x + Math.cos(a) * lg.r * d, z = lg.z + Math.sin(a) * lg.r * d;
        const ry = Math.atan2(lg.x - x, lg.z - z);
        const ok = [[0, 0], [-1.4, -1.6], [1.4, -1.6], [-1.4, 1.6], [1.4, 1.6]].every(([lx, lz]) => {
          const wx = x + lx * Math.cos(ry) + lz * Math.sin(ry), wz = z - lx * Math.sin(ry) + lz * Math.cos(ry);
          return free(wx, wz, 0.2, { path: 0.4, lava: 0.2 });
        });
        if (ok) {
          best = { x, z, ry };
          break;
        }
      }
    }
    if (best) {
      const y = H(best.x, best.z);
      boatShed(kit.b(best.x, best.z), M, at(best.x, y, best.z, best.ry), 990);
      const c = Math.cos(best.ry), s = Math.sin(best.ry);
      for (const [lx, lz, hw, hd] of [[-1.32, 0, 0.08, 1.6], [1.32, 0, 0.08, 1.6], [0, -1.55, 1.4, 0.08]]) kit.collide({ x: best.x + lx * c + lz * s, z: best.z - lx * s + lz * c, hw, hd, ry: -best.ry });
      kit.collide({ x: best.x, z: best.z - 0.2 * c, hw: 0.5, hd: 1.0, ry: -best.ry });
      kit.pool({ x: best.x, z: best.z, rx: 1.6, rz: 1.9, ry: best.ry, box: true, lean: 0.25, strength: 0.7 });
      mark(best.x, best.z, 2.0);
      out.anchors.boatShed = { x: best.x, y, z: best.z, ry: best.ry };
    }
  }
  // a lamp by the warehouse's doors and one on the way to the lighthouse
  for (const [k, lx, lz, nm] of [['warehouse', 4.1, 3.9, 'harbour-warehouse'], ['lighthouse', -2.6, 1.4, 'harbour-lighthouse']]) {
    const l = lots[k];
    if (!l) continue;
    const [x0, z0] = lotW(l, lx, lz);
    const p = find(x0, z0, 0.3, { path: 0.3, lots: false, reach: 0.6 });
    if (!p) continue;
    const ry = Math.atan2(-(l.z - p[1]), l.x - p[0]) + Math.PI;
    const lamp = lamps?.add({ kind: 'post', x: p[0], z: p[1], ry, group: 'harbour', name: nm, light: k === 'warehouse' ? { radius: 4.2, intensity: 4.0 } : null, h: 2.7 });
    if (lamp) quayLamps.push(lamp.glass);
    kit.collide({ x: p[0], z: p[1], r: 0.2 });
    kit.pool({ x: p[0], z: p[1], rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
    mark(p[0], p[1], 0.3);
  }
  // (look round 2, R2-B1) a lantern on an iron bracket over the warehouse's doors, between the arch and the loft door,
  // kept burning like the cranes' (the building's door light and its office windows carry the warm pool)
  if (lots.warehouse) {
    const wh = lots.warehouse;
    const [x, z] = lotW(wh, 1.95, wh.d / 2);
    const lamp = lamps?.add({ kind: 'wall', x, y: wh.y + 0.3 + 3.05, z, ry: wh.ry || 0, group: 'harbour', name: 'warehouse-door', state: true, kept: true, light: null, reach: 0.4, scale: 0.95 });
    if (lamp) quayLamps.push(lamp.glass);
  }
  out.anchors.quayLamps = quayLamps;

  // ==== the Ashwood: the standing stones, the woodcutter's axe and log pile ===========================================
  const ss = S.standingStones;
  if (ss) {
    const stones = [];
    const rs = new Rng(8831);
    // (look round 2, R2-P2: they read as a few gravestones) seven hewn slabs 1.6 to 2.6 m, broad faces turned to the
    // ring's heart, their tops broken on a slant, most of them leaning, lichen on the tops; on a trampled disc kept
    // clear of grass (flora) so the ring reads as a ring at ppu 13
    const n = ss.n || 7;
    const H7 = [2.6, 1.8, 2.3, 1.6, 2.45, 2.0, 2.2];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + rs.float(-0.1, 0.1) + 0.3;
      const x = ss.x + Math.cos(a) * ss.r, z = ss.z + Math.sin(a) * ss.r;
      const y = H(x, z);
      const h = H7[k % H7.length] * rs.float(0.94, 1.04);
      const w = rs.float(0.85, 1.12) * (0.75 + h * 0.12), d = rs.float(0.42, 0.56);
      // leaning: most a little, two well over (towards or away from the ring's heart, or sideways)
      const lean = k === 2 ? 0.2 : k === 5 ? -0.16 : rs.float(-0.08, 0.08);
      const side = k === 4 ? 0.14 : rs.float(-0.05, 0.05);
      const b = kit.b(x, z);
      const ry = -a - Math.PI / 2 + rs.float(-0.22, 0.22);
      const P = at(x, y - 0.05, z, ry, 1, lean, side);
      const g = megalith(rs, w, h, d);
      b.add(vary(g, rs.float(-0.14, -0.04)), M.stone, P);
      // lichen crusts on the broken top and creeping down the upper faces
      for (let j = 0; j < 4; j++) {
        const lx = rs.float(-0.32, 0.32) * w, top = j < 2;
        const ly = top ? g.userData.topAt(lx, 0) - 0.03 : h * rs.float(0.62, 0.85);
        const lz = top ? rs.float(-0.12, 0.12) : (rs.chance(0.5) ? 1 : -1) * d * 0.5 * (1 - 0.2 * ly / h);
        const L1 = top ? at(lx, ly, lz, rs.float(0, TAU)) : at(lx, ly, lz, 0, 1, Math.PI / 2, 0);
        b.add(blob(rs.float(0.09, 0.15), { detail: 0, seed: 8850 + k * 4 + j, squash: 0.28 }), j % 2 ? M.ochre : M.verdigris, P.clone().multiply(L1));
      }
      kit.collide({ x, z, r: 0.5 });
      kit.pool({ x, z, rx: 0.75, rz: 0.55, lean: 0.25, strength: 0.75 });
      kit.drift(x, z, 0.45, { k: 0.9 });
      stones.push({ x, y, z, h, top: y + h - 0.3 });
    }
    // the trampled disc: the ring's floor packed darker than the ash round it, a worn band along the stones
    kit.pool({ x: ss.x, z: ss.z, rx: ss.r + 1.3, rz: ss.r + 1.2, lean: 0, strength: 0.38 });
    kit.pool({ x: ss.x, z: ss.z, rx: ss.r - 0.6, rz: ss.r - 0.7, lean: 0, strength: 0.18 });
    out.anchors.stones = stones;
  }
  const hut = lots.woodcutter;
  if (hut) {
    // the chopping stump with the axe left in it, in front of the hut's door side; the log pile under the woodstore
    const [sx0, sz0] = lotW(hut, 1.4, hut.d / 2 + 1.1);
    const p = find(sx0, sz0, 0.4, { path: 0.4, lots: false, reach: 0.7 });
    if (p) {
      const b = kit.b(p[0], p[1]);
      const y = H(p[0], p[1]);
      axeStump(b, M, at(p[0], y, p[1], hut.ry + 0.7), 1001);
      solid(p[0], p[1], 0.36, { k: 0.7 });
      // split logs strewn round it, chips of bark
      for (let k = 0; k < 4; k++) {
        const a = rng.float(0, TAU), d = rng.float(0.55, 0.95);
        b.add(new THREE.CylinderGeometry(0.1, 0.1, rng.float(0.32, 0.45), 6, 1).rotateZ(Math.PI / 2), M.weathered, at(p[0] + Math.cos(a) * d, y + 0.08, p[1] + Math.sin(a) * d, rng.float(0, TAU)));
      }
    }
    const [lx0, lz0] = lotW(hut, -hut.w / 2 - 0.45, 0);
    const b = kit.b(lx0, lz0);
    logPile(b, M, at(lx0, H(lx0, lz0), lz0, hut.ry + Math.PI / 2), 1003);
    kit.collide({ x: lx0, z: lz0, hw: 1.2, hd: 0.45, ry: -(hut.ry + Math.PI / 2) });
    kit.pool({ x: lx0, z: lz0, rx: 1.3, rz: 0.55, ry: hut.ry + Math.PI / 2, box: true, lean: 0.2, strength: 0.7 });
    mark(lx0, lz0, 1.2);
  }

  // ==== signposts at the joins (pictures only) =======================================================================
  const signs = [];
  const T = (q) => [q.x, q.z];
  const sitesFor = {
    switchback: [['anvil', T(S.square)], ['geyser', T(S.flats)], ['crane', T(S.harbour)]],
    harbourStair: [['anvil', T(S.square)], ['crane', T(lots.quay1 || S.harbour)], ['geyser', T(S.flats)]],
    spur: [['geyser', T(S.flats)], ['tree', T(S.ashwood)], ['anvil', T(S.square)]],
  };
  const signAt = (x0, z0, boards, seed) => {
    // a metre off the nearest way's edge, on a free spot
    let best = null;
    for (let k = 0; k <= 60 && !best; k++) {
      const a = k * 2.4, d = 0.3 * Math.sqrt(k);
      const x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d;
      const g = L.pathAt(x, z);
      if (g.d - g.w < 0.6 || g.d - g.w > 1.3) continue;
      if (!free(x, z, 0.3, { path: 0.55, heart: true })) continue;
      best = [x, z];
    }
    if (!best) return;
    const [x, z] = best;
    const dir = ([tx, tz]) => {
      const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz) || 1;
      return [dx / d, dz / d];
    };
    const top = signpost(kit.b(x, z), M, x, H(x, z), z, boards.map(([kind, to]) => ({ kind, dir: dir(to) })), seed, pictoLow);
    kit.collide({ x, z, r: 0.22 });
    kit.pool({ x, z, rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
    kit.drift(x, z, 0.25, { k: 0.8 });
    mark(x, z, 0.3);
    signs.push({ x, y: H(x, z), z, top });
  };
  (L.JOINS || []).forEach((j, i) => {
    const boards = sitesFor[j.name];
    if (!boards) return;
    // at the lobe end of the join (the way's foot): the join's centre pushed away from the heart
    const C0 = L.CENTRE || { x: -2, z: -4 };
    const dl = Math.hypot(j.x - C0.x, j.z - C0.z) || 1;
    const k = j.r * 0.55;
    const x0 = j.x + ((j.x - C0.x) / dl) * k, z0 = j.z + ((j.z - C0.z) / dl) * k;
    signAt(x0, z0, boards, 1100 + i * 7);
  });
  if (Bc) signAt(Bc.a.x + 2.0, Bc.a.z + 1.2, [['spire', [Bc.b.x, Bc.b.z]], ['tree', T(S.ashwood)]], 1131);
  out.anchors.signs = signs;

  // ==== the Flats' geysers and vents: only if the terrain left them to us =============================================
  const Tm = ctx.modules?.terrain;
  const terrainHas = !!(Tm?.mouths?.length || Tm?.geysers || Tm?.anchors?.geysers || Tm?.vents || Tm?.anchors?.vents);
  if (!terrainHas) {
    const hot = hotMaterial('lowland-vents', { emissiveDay: 0.45, emissiveNight: 1.0, glow: 0.45, heat: 0.4 });
    const gy = [], vn = [];
    (S.geysers || []).forEach(([x, z], i) => {
      const big = Math.hypot(x - (S.geyserBig?.x ?? 1e9), z - (S.geyserBig?.z ?? 1e9)) < 0.5;
      const r = big ? 1.5 : rng.float(0.95, 1.2);
      const y = H(x, z);
      const h = geyserMouth(kit.b(x, z), M, at(x, y, z, rng.float(0, TAU)), r, big, 1200 + i);
      // walkable: the smith stands on the big one when it blows
      ctx.world.addSurface((px, pz) => {
        const d = Math.hypot(px - x, pz - z) / r;
        return d < 1 ? y + h * (1 - d * d) * (d > 0.32 ? 1 : 0.85) : null;
      });
      gy.push({ x, y, z, r, top: y + h, big });
    });
    (S.emberVents || []).forEach(([x, z], i) => {
      if (L.edgeDist(x, z) < 0.5) return;
      const y = H(x, z);
      ventMouth(kit.b(x, z), M, hot, at(x, y, z, rng.float(0, TAU)), 1300 + i);
      vn.push({ x, y, z, r: 0.55 });
    });
    out.anchors.geysers = gy;
    out.anchors.vents = vn;
  }
  return out;
}

// ---- the chain bridge ------------------------------------------------------------------------------------------------

function chainBridge(ctx, M, R, kit, Bd, out) {
  const F = frameOf(Bd);
  const { len, W, deckY, AT, P3 } = F;
  const rng = new Rng(8901);
  const b = R.get(R.at(Bd.a.x, Bd.a.z)); // the pillars stay put
  const bs = new PBuilder(); // the deck and the chains sway
  const hw = Bd.hw;
  const G = (u, v) => {
    const [x, z] = W(u, v);
    return kit.H(x, z);
  };
  // ---- the anchor pillars: dressed basalt blocks at both ends, an iron cap and an eye for each chain ----
  const ends = [[-0.55, -1], [len + 0.55, 1]];
  const eyes = [];
  for (const [ue, dir] of ends) {
    for (const s of [-1, 1]) {
      const v = s * (hw + 0.3);
      const g = G(ue, v);
      const top = Math.max(g, deckY(clamp(ue, 0, len))) + 1.55;
      b.add(vary(box(0.56, top - g + 0.45, 0.56), rng.float(-0.06, 0.02)), M.blocks, AT(ue, v, g - 0.45));
      b.add(litTop(box(0.66, 0.12, 0.66), 0.16), M.stone, AT(ue, v, top));
      b.add(cone(0.4, 0.2, 4), M.stone, AT(ue, v, top + 0.12, 0, 0, 1, Math.PI / 4));
      b.add(new THREE.TorusGeometry(0.09, 0.03, 4, 8), M.iron, AT(ue - dir * 0.3, v, top - 0.2, 0, 0, 1, Math.PI / 2));
      // a back stay from the pillar into the ground behind it (an iron rod to a buried block)
      const [bx, bz] = W(ue + dir * 0.9, v);
      b.add(beam(P3(ue + dir * 0.28, v, top - 0.3), [bx, kit.H(bx, bz) + 0.05, bz], 0.06, 0.06), M.rust, null);
      b.add(vary(box(0.3, 0.16, 0.3), -0.04), M.stone, at(bx, kit.H(bx, bz) - 0.06, bz));
      const [x, z] = W(ue, v);
      kit.collide({ x, z, r: 0.38 });
      kit.pool({ x, z, rx: 0.45, rz: 0.45, lean: 0.25, strength: 0.75 });
      kit.drift(x, z, 0.35, { k: 0.8 });
      eyes.push({ u: ue - dir * 0.3, v, y: top - 0.2, s, end: dir });
    }
  }
  // ---- the deck: planks across on two stringers, a few gaps and slipped boards ----
  {
    let u = -0.25;
    while (u < len + 0.25) {
      const w = 0.2;
      const um = u + w / 2;
      const y0 = deckY(u), y1 = deckY(u + w);
      const pitch = Math.atan2(y1 - y0, w);
      const gap = rng.chance(0.06);
      if (!gap) bs.add(vary(boxC(2 * hw + rng.float(0.0, 0.14), 0.06, w - 0.025), rng.float(-0.08, 0.06)), rng.chance(0.3) ? M.boardDark : M.board, AT(um, rng.float(-0.04, 0.04), (y0 + y1) / 2 - 0.03, pitch, 0, 1, rng.float(-0.04, 0.04)));
      u += w;
    }
    for (const s of [-1, 1]) {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const ua = -0.3 + ((len + 0.6) * i) / n, ub = -0.3 + ((len + 0.6) * (i + 1)) / n;
        const ya = deckY(clamp(ua, 0, len)) - 0.1, yb = deckY(clamp(ub, 0, len)) - 0.1;
        bs.add(beam(P3(ua, s * (hw - 0.12), ya), P3(ub, s * (hw - 0.12), yb), 0.1, 0.12), M.timber, null);
      }
    }
  }
  // ---- the great chains: from each end's pillar eye, sagging over the deck, with hangers down to the deck's edge ----
  const chainLines = [];
  for (const s of [-1, 1]) {
    const ea = eyes.find((e) => e.s === s && e.end < 0), eb = eyes.find((e) => e.s === s && e.end > 0);
    const A0 = P3(ea.u, ea.v, ea.y), B0 = P3(eb.u, eb.v, eb.y);
    // the chain's curve: sags to 0.95 m over the deck at the middle
    const mid = deckY(len / 2) + 0.95;
    const sag = (A0[1] + B0[1]) / 2 - mid;
    const pts = sagPts(A0, B0, sag, 16);
    chain(bs, M, pts, 0.18, 8910 + (s > 0 ? 50 : 0));
    chainLines.push({ pts: pts.map(([x, y, z]) => ({ x, y, z })) });
    // hangers every 1.1 m: iron rods from the chain down to the stringer
    const n = Math.round(len / 1.1);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const u = -0.25 + (len + 0.5) * t;
      const p = pts[Math.round(t * 16)];
      const yd = deckY(clamp(u, 0, len)) - 0.02;
      const [x, z] = W(u, s * (hw - 0.08));
      if (p[1] - yd < 0.15) continue;
      bs.add(beam([x, p[1] - 0.04, z], [x, yd, z], 0.035, 0.035), i % 3 ? M.iron : M.rust, null);
    }
    // a rope hand line under the chain
    const lo = sagPts(P3(-0.2, s * (hw - 0.05), deckY(0) + 0.8), P3(len + 0.2, s * (hw - 0.05), deckY(len) + 0.8), 0.25, 12);
    for (let k = 0; k < lo.length - 1; k++) bs.add(beam(lo[k], lo[k + 1], 0.04, 0.04), M.rope, null);
    // colliders along both sides (the walker keeps to the planks)
    const [cx, cz] = W(len / 2, s * (hw + 0.06));
    kit.collide({ x: cx, z: cz, hw: 0.06, hd: len / 2 + 0.2, ry: -F.ry });
  }
  // ---- the swaying group: about the line between the two ends' chain eyes ----
  const g = bs.build({ name: 'fprops:chainBridge' });
  ctx.scene.add(g);
  g.matrixAutoUpdate = false;
  const ea = P3(-0.85, 0, eyes[0].y), eb = P3(len + 0.85, 0, eyes[2].y);
  const pivot = new THREE.Vector3(...ea);
  const axis = new THREE.Vector3(eb[0] - ea[0], eb[1] - ea[1], eb[2] - ea[2]).normalize();
  const mT = new THREE.Matrix4(), mR = new THREE.Matrix4(), mB = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
  out.meshes.push(g);
  const sway = (t) => {
    const a = 0.022 * Math.sin(t * 1.55) + 0.009 * Math.sin(t * 2.9 + 1.3);
    mR.makeRotationAxis(axis, a);
    mT.makeTranslation(pivot.x, pivot.y, pivot.z).multiply(mR).multiply(mB);
    g.matrix.copy(mT);
    g.matrixWorldNeedsUpdate = true;
  };
  sway(0);
  const prev = out.update;
  out.update = (t) => {
    prev?.(t);
    sway(t);
  };
  out.sway = g;
  return { a: { ...Bd.a }, b: { ...Bd.b }, len, eyes: eyes.map((e) => ({ x: W(e.u, e.v)[0], y: e.y, z: W(e.u, e.v)[1] })), chains: chainLines };
}

// ---- shapes ------------------------------------------------------------------------------------------------------

/**
 * an iron jib crane (front +z: the jib reaches out along +z): a stone footing, a riveted iron mast with a slewing
 * collar, a lattice jib up and out, a tie rod from the mast head, a counterweight box on a short tail, a winch drum
 * with a crank, a pulley at the tip and a chain down to a hook (a net of ore on it, or empty). Returns { tip, hook,
 * mast } points in prop space.
 */
export function crane(b, M, P, load = 'ore', seed = 1) {
  const rng = new Rng(seed);
  // footing and the mast
  b.add(vary(box(1.1, 0.42, 1.1), -0.04), M.blocks, A(P, 0, -0.1, 0));
  b.add(litTop(box(1.2, 0.08, 1.2), 0.14), M.stone, A(P, 0, 0.3, 0));
  b.add(vary(cyl(0.3, 0.34, 0.2, 10), 0.02), M.iron, A(P, 0, 0.38, 0));
  // (look round 2, R2-P1: the cranes read as thin black lines) every member about 2 art px at play zoom, a lit top
  // and a rust side, so the jib reads as a lattice and not a stroke
  const MH = 4.1;
  b.add(litTop(box(0.44, MH, 0.44), 0.18, -0.02), M.iron, A(P, 0, 0.55, 0));
  b.add(litTop(box(0.08, MH - 0.4, 0.46), 0.1), M.rust, A(P, 0.2, 0.75, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(litTop(beam([sx * 0.6, 0.42, sz * 0.6], [sx * 0.18, 1.7, sz * 0.18], 0.12, 0.12), 0.2), M.iron, P);
  for (let y = 0.9; y < MH; y += 0.55) for (const sx of [-1, 1]) b.add(rivet(0.06), M.iron, A(P, sx * 0.175, y, 0.08, 0, 1, 0, Math.PI / 2));
  b.add(vary(cyl(0.22, 0.22, 0.14, 10), -0.02), M.rust, A(P, 0, MH + 0.25, 0));
  b.add(cone(0.12, 0.3, 6), M.iron, A(P, 0, MH + 0.55, 0));
  // the jib: two chords from the mast out to the tip, lacing between them
  const R0 = 3.2;
  const tip = [0, MH + 0.6, R0];
  const foot = [0, MH - 0.75, 0.15], top0 = [0, MH + 0.35, 0.12];
  for (const sx of [-1, 1]) {
    b.add(litTop(beam([sx * 0.17, foot[1], foot[2]], [sx * 0.09, tip[1] - 0.1, tip[2]], 0.15, 0.17), 0.22), M.iron, P);
    b.add(litTop(beam([sx * 0.17, top0[1], top0[2]], [sx * 0.09, tip[1] + 0.05, tip[2] - 0.1], 0.14, 0.15), 0.22), sx > 0 ? M.iron : M.rust, P);
  }
  const nL = 5;
  for (let i = 0; i < nL; i++) {
    const t0 = i / nL, t1 = (i + 1) / nL;
    const lo = (t) => [0, foot[1] + (tip[1] - 0.1 - foot[1]) * t, foot[2] + (tip[2] - foot[2]) * t];
    const hi = (t) => [0, top0[1] + (tip[1] + 0.05 - top0[1]) * t, top0[2] + (tip[2] - 0.1 - top0[2]) * t];
    b.add(litTop(beam(lo(t0), hi(t1), 0.1, 0.1), 0.18), M.iron, P);
    if (i) b.add(litTop(beam(lo(t0), hi(t0), 0.09, 0.09), 0.15), M.rust, P);
  }
  // the tie rod from the mast's head, the tail with its counterweight
  b.add(beam([0, MH + 0.62, 0], [0, tip[1] + 0.1, tip[2] - 0.05], 0.06, 0.06), M.iron, P);
  b.add(litTop(beam([0, MH + 0.1, -0.1], [0, MH - 0.1, -1.1], 0.14, 0.16), 0.2), M.iron, P);
  b.add(vary(boxC(0.62, 0.7, 0.55), -0.06), M.rust, A(P, 0, MH - 0.45, -1.1));
  b.add(beam([0, MH + 0.62, 0], [0, MH - 0.15, -1.1], 0.03, 0.03), M.iron, P);
  // the winch on the mast: a drum with the chain wound on, a crank
  b.add(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 10).rotateZ(Math.PI / 2), M.iron, A(P, 0, 1.25, 0.28));
  for (const sx of [-1, 1]) b.add(boxC(0.04, 0.3, 0.22), M.iron, A(P, sx * 0.19, 1.25, 0.24));
  b.add(boxC(0.04, 0.26, 0.04), M.iron, A(P, 0.24, 1.18, 0.38, 0, 1, 0.6, 0));
  // the pulley at the tip and the chain to the hook
  b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 10).rotateZ(Math.PI / 2), M.rust, A(P, 0, tip[1] - 0.18, tip[2]));
  const drop = load === 'ore' ? 1.5 : 2.0 + rng.float(0, 0.3);
  const hook = [0, tip[1] - 0.25 - drop, tip[2]];
  chain(b, M, [[0, tip[1] - 0.25, tip[2]], [0, hook[1] + 0.32, tip[2]]], 0.15, seed);
  // the hook block (a sheave in iron cheeks) and a big open hook under it
  b.add(litTop(boxC(0.16, 0.32, 0.26), 0.2), M.iron, A(P, 0, hook[1] + 0.16, hook[2]));
  b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 8).rotateZ(Math.PI / 2), M.rust, A(P, 0, hook[1] + 0.2, hook[2]));
  b.add(boxC(0.06, 0.12, 0.06), M.iron, A(P, 0, hook[1] - 0.04, hook[2]));
  b.add(new THREE.TorusGeometry(0.14, 0.045, 4, 9, Math.PI * 1.45).rotateZ(Math.PI * 0.78), M.iron, A(P, hook[0], hook[1] - 0.2, hook[2], Math.PI / 2));
  if (load === 'ore') {
    // the sling of the net from the hook, the net of ore under it
    for (const [dx, dz] of [[-0.2, -0.15], [0.2, -0.15], [0, 0.22]]) b.add(beam([0, hook[1] - 0.1, hook[2]], [dx, hook[1] - 0.5, hook[2] + dz], 0.03, 0.03), M.rope, P);
    oreNet(b, M, A(P, 0, hook[1] - 1.05, hook[2], 0.4), 0.42, seed + 3);
  }
  return { tip: [0, tip[1] + 0.12, tip[2]], hook, mast: [0, MH + 0.7, 0] };
}

/** a net of ore: a heap of ore lumps gathered in a coarse rope net, the net's knots and its gathered neck (r across) */
export function oreNet(b, M, P, r = 0.5, seed = 1) {
  const rng = new Rng(seed);
  b.add(blob(r, { detail: 1, lump: 0.32, seed, squash: 0.7 }), M.ore, A(P, 0, r * 0.62, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rng.float(-0.2, 0.2);
    b.add(rock(r * rng.float(0.18, 0.28), seed + i, 0.7), M.ore, A(P, Math.cos(a) * r * 0.7, r * rng.float(0.3, 0.9), Math.sin(a) * r * 0.7, rng.float(0, 3)));
  }
  // the net: rope rings round it and meridians up to the neck
  for (const [y, k] of [[0.25, 0.92], [0.62, 1.03], [0.98, 0.8]]) b.add(new THREE.TorusGeometry(r * k, 0.028, 3, 12).rotateX(Math.PI / 2), M.rope, A(P, 0, r * y, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    b.add(beam([Math.cos(a) * r * 0.9, r * 0.15, Math.sin(a) * r * 0.9], [Math.cos(a) * r * 0.25, r * 1.3, Math.sin(a) * r * 0.25], 0.03, 0.03), M.rope, P);
  }
  b.add(cyl(0.07, 0.09, 0.12, 6), M.rope, A(P, 0, r * 1.28, 0));
}

/** the half-sunk ore barge in the lagoon: { x, z, ry, len, w } from the plan; returns its anchors */
function barge(b, M, B, L, glints) {
  const rng = new Rng(8951);
  const lg = L.LAVA?.lagoon;
  const ly = lg ? lg.y : -11.6;
  const len = B.len || 6.2, w = B.w || 2.3, hgt = 1.3;
  // sunk at the stern, rolled to its low side: the bow 0.75 m out, the stern awash
  const roll = 0.2, pitch = 0.11;
  const P = at(B.x, ly - 0.35, B.z, B.ry, 1, pitch, roll);
  // the hull: a riveted iron box, its ends raked, a rolled gunwale
  const hull = new THREE.BoxGeometry(w, hgt, len, 1, 1, 4);
  const p = hull.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), y = p.getY(i);
    const t = Math.abs(z) / (len / 2);
    if (t > 0.7 && y < 0) p.setZ(i, z * (1 - (t - 0.7) * 0.5));
    if (y < 0) p.setX(i, p.getX(i) * 0.86);
  }
  hull.computeVertexNormals();
  b.add(vary(hull.translate(0, hgt / 2 - 0.2, 0), -0.04), M.rust, P);
  for (const sx of [-1, 1]) b.add(litTop(boxC(0.1, 0.1, len - 0.1), 0.2), M.iron, A(P, sx * (w / 2 - 0.02), hgt - 0.17, 0));
  for (const sz of [-1, 1]) b.add(litTop(boxC(w - 0.1, 0.1, 0.1), 0.2), M.iron, A(P, 0, hgt - 0.17, sz * (len / 2 - 0.04)));
  for (const sx of [-1, 1]) for (let k = 0; k < 9; k++) b.add(rivet(0.05), M.iron, A(P, sx * (w / 2 + 0.005), hgt - 0.34, -len / 2 + 0.4 + k * ((len - 0.8) / 8), 0, 1, 0, Math.PI / 2));
  // ribs inside, the hold's ore heaped and spilling over the low side
  for (let k = 0; k < 5; k++) b.add(boxC(w - 0.2, 0.08, 0.08), M.iron, A(P, 0, hgt - 0.4, -len / 2 + 0.9 + k * ((len - 1.8) / 4)));
  b.add(blob(1.0, { detail: 1, lump: 0.3, seed: 8952, squash: 0.45 }).scale(0.95, 1, 2.0), M.ore, A(P, 0.15, hgt - 0.45, 0.2));
  for (let i = 0; i < 18; i++) {
    const z = rng.float(-len / 2 + 0.6, len / 2 - 0.6);
    const sz = rng.float(0.08, 0.16);
    const m = A(P, rng.float(-0.6, 0.9), hgt - 0.1 + rng.float(-0.05, 0.25), z, rng.float(0, 3));
    b.add(rock(sz, 8960 + i, 0.7), M.ore, m);
    if (i % 3 === 0) glints.push(new THREE.Vector3().setFromMatrixPosition(m).toArray());
  }
  // the spill over the low gunwale onto the crust (world space, so it lies on the lava's surface)
  const c = Math.cos(B.ry), s = Math.sin(B.ry);
  for (let i = 0; i < 9; i++) {
    const t = rng.float(-0.35, 0.35) * len, d = w / 2 + 0.25 + rng.float(0, 0.9);
    const x = B.x + c * d + s * t, z = B.z - s * d + c * t;
    b.add(rock(rng.float(0.1, 0.2), 8980 + i, 0.7), M.ore, at(x, ly + 0.02, z, rng.float(0, 3)));
  }
  // the mast: a stub of timber leaning off true, a yard across it, two stays and a torn sail's rag
  const mast = A(P, 0, hgt - 0.3, len * 0.18, 0, 1, -0.18, 0.12);
  b.add(vary(cyl(0.08, 0.1, 3.3, 7), -0.06), M.timber, mast);
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6).rotateZ(Math.PI / 2), M.timber, A(mast, 0, 2.7, 0, 0, 1, 0, 0.12));
  b.add(vary(boxC(1.0, 0.7, 0.02), -0.06), M.cloth, A(mast, 0.45, 2.3, 0.04, 0, 1, 0, 0.15));
  const top = new THREE.Vector3(0, 3.2, 0).applyMatrix4(mast);
  for (const sz of [-1, 1]) {
    const e = new THREE.Vector3(0, hgt - 0.12, sz * (len / 2 - 0.2)).applyMatrix4(P);
    b.add(beam(top.toArray(), e.toArray(), 0.035, 0.035), M.rope, null);
  }
  return { x: B.x, y: ly, z: B.z, ry: B.ry, mast: top.toArray(), deck: new THREE.Vector3(0, hgt - 0.15, 0).applyMatrix4(P).toArray() };
}

/** a small boat shed: three plank walls and a pitched roof, open to the lagoon (+z), an iron skiff upturned on trestles */
function boatShed(b, M, P, seed = 1) {
  const rng = new Rng(seed);
  const HW = 1.35, HD = 1.6, EH = 2.0, RH = 2.85;
  for (const [x, z] of [[-HW, -HD], [HW, -HD], [-HW, HD], [HW, HD]]) b.add(litTop(box(0.12, EH, 0.12), 0.14), M.timber, A(P, x, -0.05, z));
  // plank walls: the back and both sides
  for (let k = 0; k < 7; k++) {
    const y = 0.1 + k * 0.27;
    b.add(vary(boxC(2 * HW, 0.25, 0.05), rng.float(-0.08, 0.05)), M.board, A(P, 0, y + 0.12, -HD));
    for (const sx of [-1, 1]) b.add(vary(boxC(0.05, 0.25, 2 * HD), rng.float(-0.08, 0.05)), M.board, A(P, sx * HW, y + 0.12, 0));
  }
  // the gable fill at the back and the roof: planks lying down both slopes, a ridge board
  const pitch = Math.atan2(RH - EH, HW + 0.2);
  const sl = Math.hypot(HW + 0.25, RH - EH);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 9; k++) {
      const z = -HD - 0.2 + ((2 * HD + 0.5) * (k + 0.5)) / 9;
      b.add(vary(boxC(sl + 0.1, 0.05, (2 * HD + 0.5) / 9 - 0.02), rng.float(-0.1, 0.04)), rng.chance(0.3) ? M.boardDark : M.board, A(P, sx * (HW + 0.2) / 2, (EH + RH) / 2 + 0.03, z, 0, 1, 0, -sx * pitch));
    }
  }
  b.add(litTop(boxC(0.12, 0.1, 2 * HD + 0.5), 0.15), M.timber, A(P, 0, RH + 0.05, 0.05));
  const tri = new THREE.Shape();
  tri.moveTo(-HW, 0);
  tri.lineTo(HW, 0);
  tri.lineTo(0, RH - EH);
  tri.lineTo(-HW, 0);
  b.add(new THREE.ExtrudeGeometry(tri, { depth: 0.05, bevelEnabled: false }), M.boardDark, A(P, 0, EH, -HD - 0.02));
  // the skiff: an iron hull upturned on two trestles, oars against the wall, a coil of rope
  for (const z of [-0.7, 0.6]) for (const sx of [-1, 1]) b.add(beam([sx * 0.4, 0, z], [sx * 0.15, 0.55, z], 0.05, 0.05), M.timber, P);
  for (const z of [-0.7, 0.6]) b.add(boxC(0.6, 0.06, 0.08), M.timber, A(P, 0, 0.55, z));
  const hull = lathe([[0.0, 0.0], [0.4, 0.0], [0.5, 0.18], [0.52, 0.32], [0.0, 0.32]], 10).scale(1, 1, 2.6);
  b.add(vary(hull, -0.04), M.rust, A(P, 0, 0.92, -0.05, 0, 1, Math.PI, 0));
  for (const x of [-1.15, -1.0]) b.add(boxC(0.05, 1.7, 0.05), M.weathered, A(P, x, 0.85, -1.2, 0, 1, 0.1, 0.12));
  for (let k = 0; k < 3; k++) b.add(new THREE.TorusGeometry(0.2 - k * 0.03, 0.035, 4, 10).rotateX(Math.PI / 2), M.rope, A(P, 0.85, 0.05 + k * 0.06, -1.15));
}

/** the woodcutter's chopping stump with his axe left in it, a little cobweb of ash on the haft */
/**
 * (R2-P2) a hewn standing slab, w wide (local x), h tall, d thick, its foot sunk 0.3 m: rough flat facets, tapering a
 * little, the top broken off on a slant. userData.topAt(x, z) gives the top's height over (x, z).
 */
function megalith(rs, w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 4, 2).translate(0, h / 2, 0);
  const p = g.attributes.position;
  const jit = new Map();
  const tx = rs.float(-0.3, 0.3), tz = rs.float(-0.12, 0.12);
  const topAt = (x, z) => h * (1 + (tx * x) / w + (tz * z) / d);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let j = jit.get(key);
    if (!j) jit.set(key, (j = [rs.float(-1, 1), rs.float(-1, 1), rs.float(-1, 1)]));
    const t = v.y / h;
    const taper = 1 - 0.2 * t;
    let y = v.y + j[1] * h * 0.03;
    if (t > 0.99) y = topAt(v.x, v.z) + j[1] * 0.09;
    else if (t < 0.01) y = -0.3;
    p.setXYZ(i, v.x * taper + j[0] * w * 0.07, y, v.z * taper + j[2] * d * 0.12);
  }
  const n = g.toNonIndexed();
  n.computeVertexNormals();
  n.userData.topAt = topAt;
  return n;
}

function axeStump(b, M, P, seed = 1) {
  const rng = new Rng(seed);
  b.add(vary(cyl(0.3, 0.36, 0.55, 9), -0.04), M.timber, P);
  b.add(cyl(0.3, 0.3, 0.03, 9), M.weathered, A(P, 0, 0.55, 0));
  for (let k = 0; k < 3; k++) b.add(beam([Math.cos(k * 2.1) * 0.3, 0.05, Math.sin(k * 2.1) * 0.3], [Math.cos(k * 2.1) * 0.5, -0.02, Math.sin(k * 2.1) * 0.5], 0.08, 0.07), M.timber, P);
  // the axe: the head sunk in the top, the haft slanting up
  const T = A(P, 0.04, 0.55, 0, 0, 1, 0, 0.62);
  b.add(litTop(boxC(0.06, 0.16, 0.2), 0.3), M.iron, A(T, 0, 0.0, 0));
  b.add(boxC(0.04, 0.8, 0.045), M.weathered, A(T, 0, 0.46, -0.06, 0, 1, -0.06, 0));
  b.add(blob(0.04, { detail: 0, seed }), M.timber, A(T, 0, 0.86, -0.08));
  void rng;
}

/** a log pile: split logs stacked between two stakes (along x, about 2.2 m), the ends pale, a skin of ash on top */
function logPile(b, M, P, seed = 1) {
  const rng = new Rng(seed);
  for (const sx of [-1, 1]) b.add(litTop(box(0.08, 1.1, 0.08), 0.14), M.timber, A(P, sx * 1.1, -0.05, 0.25));
  for (let row = 0; row < 4; row++) {
    const n = 7 - row;
    for (let i = 0; i < n; i++) {
      const x = -0.95 + (i + row * 0.5) * 0.3;
      const r = rng.float(0.1, 0.14);
      const m = A(P, x + rng.float(-0.03, 0.03), 0.12 + row * 0.22, 0, 0, 1, Math.PI / 2, rng.float(-0.05, 0.05));
      b.add(new THREE.CylinderGeometry(r, r, 0.85, 7, 1), rng.chance(0.3) ? M.burntTimber : M.timber, m);
      b.add(new THREE.CircleGeometry(r * 0.92, 7), M.weathered, m.clone().multiply(at(0, 0.426, 0, 0, 1, -Math.PI / 2, 0)));
    }
  }
}

/**
 * a geyser's mouth (the Flats): a low mound of pale sinter in terraced rings round a dark wet throat, a crust of
 * mineral at the lip. r is its radius; returns its height (walkable: the plan's surface is added by the caller)
 */
function geyserMouth(b, M, P, r = 1.1, big = false, seed = 1) {
  const rng = new Rng(seed);
  const h = big ? 0.24 : 0.16;
  const prof = [[0, h - 0.06], [r * 0.22, h - 0.03], [r * 0.3, h], [r * 0.48, h * 0.8], [r * 0.62, h * 0.72], [r * 0.78, h * 0.42], [r * 0.9, h * 0.3], [r * 1.02, 0.0]];
  b.add(vary(lathe(prof, 16), 0.06), M.cold, A(P, 0, -0.02, 0));
  // the terrace rims (a ring a tone lighter), the throat dark and wet
  for (const [k, y] of [[0.62, 0.72], [0.9, 0.3]]) b.add(new THREE.TorusGeometry(r * k, 0.035, 3, 16).rotateX(Math.PI / 2), M.cold, A(P, 0, h * y - 0.01, 0));
  b.add(cyl(r * 0.22, r * 0.2, 0.03, 12), M.slag, A(P, 0, h - 0.07, 0));
  for (let i = 0; i < (big ? 7 : 4); i++) {
    const a = rng.float(0, TAU), d = rng.float(0.32, 0.5) * r;
    b.add(blob(rng.float(0.05, 0.09), { detail: 0, seed: seed + i, squash: 0.4 }), M.ochre, A(P, Math.cos(a) * d, h * 0.9, Math.sin(a) * d));
  }
  return h;
}

/** a vent's mouth (where the cinderlings come out): a ring of jagged dark glassy rocks round a glowing throat */
function ventMouth(b, M, hot, P, seed = 1) {
  const rng = new Rng(seed);
  b.add(cyl(0.36, 0.4, 0.04, 10), hot, A(P, 0, -0.01, 0));
  b.add(new THREE.TorusGeometry(0.42, 0.06, 3, 12).rotateX(Math.PI / 2), M.slag, A(P, 0, 0.03, 0));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + rng.float(-0.15, 0.15);
    const d = rng.float(0.5, 0.7);
    b.add(rock(rng.float(0.14, 0.26), seed + i, 0.8), M.slag, A(P, Math.cos(a) * d, rng.float(0.02, 0.1), Math.sin(a) * d, rng.float(0, 3), 1, rng.float(-0.4, 0.4), rng.float(-0.4, 0.4)));
  }
  for (let i = 0; i < 4; i++) {
    const a = rng.float(0, TAU);
    b.add(blob(0.06, { detail: 0, seed: seed + 20 + i, squash: 0.3 }), M.ochre, A(P, Math.cos(a) * 0.95, 0.01, Math.sin(a) * 0.95));
  }
}

/** the Lowlands' picture kinds on the signs' boards (props-shapes.js pictogram knows the town's) */
function pictoLow(b, M, P, kind, s = 0.2) {
  const m = M.iron;
  const Z = 0.025;
  if (kind === 'geyser') {
    // a mound with a plume of three puffs over it
    b.add(boxC(s * 0.9, s * 0.12, 0.03), m, A(P, 0, -s * 0.32, Z));
    b.add(boxC(s * 0.08, s * 0.4, 0.03), m, A(P, 0, -s * 0.08, Z));
    for (const [x, y, r] of [[-0.12, 0.18, 0.13], [0.1, 0.26, 0.15], [0, 0.4, 0.11]]) b.add(new THREE.CylinderGeometry(s * r, s * r, 0.03, 8).rotateX(Math.PI / 2), m, A(P, s * x, s * y, Z));
  } else if (kind === 'crane') {
    // a mast and a jib with a hook
    b.add(boxC(s * 0.08, s * 0.8, 0.03), m, A(P, -s * 0.25, -s * 0.02, Z));
    b.add(boxC(s * 0.7, s * 0.07, 0.03), m, A(P, s * 0.05, s * 0.3, Z, 0, 1, 0, -0.25));
    b.add(boxC(s * 0.03, s * 0.34, 0.03), m, A(P, s * 0.36, s * 0.07, Z));
    b.add(new THREE.TorusGeometry(s * 0.06, s * 0.02, 3, 8, Math.PI * 1.3), m, A(P, s * 0.36, -s * 0.14, Z, 0, 1, 0, Math.PI));
    b.add(boxC(s * 0.5, s * 0.08, 0.03), m, A(P, -s * 0.25, -s * 0.4, Z));
  } else if (kind === 'tree') {
    b.add(boxC(s * 0.1, s * 0.4, 0.03), M.timber, A(P, 0, -s * 0.22, Z));
    b.add(new THREE.ConeGeometry(s * 0.34, s * 0.4, 5).scale(1, 1, 0.12), M.red, A(P, 0, s * 0.1, Z));
    b.add(new THREE.ConeGeometry(s * 0.26, s * 0.32, 5).scale(1, 1, 0.12), M.red, A(P, 0, s * 0.32, Z));
  } else if (kind === 'spire') {
    b.add(new THREE.ConeGeometry(s * 0.22, s * 0.8, 4).scale(1, 1, 0.12), m, A(P, 0, s * 0.02, Z));
    b.add(new THREE.ConeGeometry(s * 0.1, s * 0.4, 4).scale(1, 1, 0.12), m, A(P, -s * 0.2, -s * 0.18, Z, 0, 1, 0, 0.25));
    b.add(boxC(s * 0.8, s * 0.08, 0.03), m, A(P, 0, -s * 0.4, Z));
  } else pictogram(b, M, P, kind, s);
}
