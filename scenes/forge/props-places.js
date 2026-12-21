import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import {
  at, A, box, boxC, blob, rock, vary, beam, litTop, barrel, crate, bucket, tub, sack, heap, slagPile, pickaxe, shovel, toolRack,
  barStack, grindstone, wheelbarrow, handCart, bench, cauldron, tripod, chain, sagPts, hoist, horseshoes, pipe, valve, railing,
  basket, bollard, telescope, pump, pipeLength, web, CART,
} from './props-shapes.js';
import { anvilStump, smithStall, waterButt, cauldronFrame, gantry, sackPile } from './props-square.js';

// The props' clusters, place by place (DESIGN section 5): the Breach Gate and the road, Cinder Square and the cart
// station, the Lava Lake's shore, the Quench Pools, the Lantern Row, the Old Mine, the Summit's lookout. Everything
// solid keeps the paths, stairs, lots, lava and the story's sites clear (kit.free, kit.clear), stands in a contact
// pool, has a collider and a drift of ash at its foot. The forges' own racks, bins and grindstones are forges.js's;
// these are the town's: what the smiths and the townsfolk left in the street when the fires went out.
//
// Returns { seats, glints, coalHeaps, oreHeaps, chains, hoists, anchors }.

const TAU = Math.PI * 2;

export function buildPlaces(ctx, M, R, kit, lamps) {
  const { world, layout: L } = ctx;
  const S = L.SITES;
  const rng = new Rng(2041);
  const out = { seats: [], glints: [], coalHeaps: [], oreHeaps: [], chains: [], hoists: [], anchors: {} };
  const H = kit.H;

  // ---- helpers ---------------------------------------------------------------------------------------------------

  /** the first spot near (x, z) free for radius r (a little spiral search), or null */
  const spot = (x, z, r = 0.5, o = {}) => {
    if (kit.free(x, z, r, o)) return [x, z];
    for (let k = 1; k <= 24; k++) {
      const a = k * 2.4, d = 0.25 * Math.sqrt(k) * (o.reach ?? 1);
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (kit.free(px, pz, r, o)) return [px, pz];
    }
    return null;
  };
  const solid = (x, z, r, o = {}) => {
    kit.collide(o.box ? { x, z, hw: o.box[0], hd: o.box[1], ry: -(o.ry || 0) } : { x, z, r });
    kit.pool({ x, z, rx: (o.box ? o.box[0] : r) + 0.12, rz: (o.box ? o.box[1] : r) + 0.1, ry: o.ry || 0, box: !!o.box, lean: 0.18, strength: o.pool ?? 0.75 });
    if (o.drift !== false) kit.drift(x, z, r, { k: o.k ?? 0.85 });
  };
  const barrelAt = (x, z, s = 1, kind = 'lid', seed = 1) => {
    barrel(kit.b(x, z), M, at(x, H(x, z) - 0.02, z, rng.float(0, TAU)), s, kind, seed);
    solid(x, z, 0.3 * s);
  };
  const crateAt = (x, z, ry, fill = null, seed = 2, w = 0.56, h = 0.46, d = 0.5) => {
    crate(kit.b(x, z), M, at(x, H(x, z) - 0.01, z, ry), w, h, d, fill, seed);
    solid(x, z, 0.32, { box: [w / 2 + 0.03, d / 2 + 0.03], ry });
  };
  /** a stack: a crate or two with a smaller one on top, a barrel beside */
  const stackAt = (x, z, ry, seed = 3, opt = {}) => {
    const b = kit.b(x, z);
    const y = H(x, z);
    const c = Math.cos(ry), s = Math.sin(ry);
    crate(b, M, at(x, y - 0.01, z, ry), 0.6, 0.48, 0.52, null, seed);
    if (opt.two !== false) crate(b, M, at(x + c * 0.66, y - 0.01, z - s * 0.66, ry + rng.float(-0.12, 0.12)), 0.56, 0.44, 0.5, opt.fill ?? 'coal', seed + 1);
    crate(b, M, at(x + c * 0.1, y + 0.47, z - s * 0.1, ry + rng.float(-0.3, 0.3)), 0.46, 0.38, 0.42, null, seed + 2);
    if (opt.barrel !== false) barrel(b, M, at(x - c * 0.6 + s * 0.15, y - 0.02, z + s * 0.6 + c * 0.15, rng.float(0, TAU)), 0.92, rng.chance(0.5) ? 'lid' : 'open', seed + 3);
    web(b, M, at(x + c * 0.05, y + 0.85, z - s * 0.05, ry + Math.PI), 0.24, seed);
    const cx = x + c * 0.1, cz = z - s * 0.1;
    kit.collide({ x: cx, z: cz, hw: 1.0, hd: 0.36, ry: -ry });
    kit.pool({ x: cx, z: cz, rx: 1.15, rz: 0.48, ry, box: true, lean: 0.2, strength: 0.8 });
    kit.drift(x + c * 0.7, z - s * 0.7, 0.4);
    kit.drift(x - c * 0.6, z + s * 0.6, 0.3, { k: 0.8 });
  };
  const benchAt = (x, z, ry, o = {}) => {
    const len = o.len ?? 1.5;
    const y = H(x, z);
    bench(kit.b(x, z), M, at(x, y, z, ry), len, !!o.back, o.seed ?? 12);
    kit.collide({ x, z, hw: len / 2 + 0.04, hd: 0.24, ry: -ry });
    kit.pool({ x, z, rx: len / 2 + 0.15, rz: 0.34, ry, box: true, lean: 0.2, strength: 0.7 });
    kit.drift(x - Math.cos(ry) * len * 0.4, z + Math.sin(ry) * len * 0.4, 0.25, { k: 0.8 });
    const seats = [-0.36, 0.36].map((o2) => ({ x: x + Math.cos(ry) * o2, y: y + 0.47, z: z - Math.sin(ry) * o2, ry, at: o.name || null }));
    out.seats.push(...seats);
    const n = out.seats.length;
    world.addInteractable({
      id: `props.bench.${n}`, pos: [x, y + 0.45, z], r: 1.15, label: 'Sit', icon: 'hand',
      onInteract(actor, w) {
        if (!actor?.sitAt) return;
        if (actor.sitting) actor.sitAt(null);
        else {
          const s = seats.reduce((a, b) => (Math.hypot(a.x - actor.pos.x, a.z - actor.pos.z) <= Math.hypot(b.x - actor.pos.x, b.z - actor.pos.z) ? a : b));
          actor.sitAt({ x: s.x, y: s.y, z: s.z, ry: s.ry });
        }
        w.emit?.('props', { id: 'bench', actor });
      },
    });
    return seats;
  };
  const lampPostAt = (x, z, ry, group, name, light = null, h = 2.7) => {
    lamps.add({ kind: 'post', x, z, ry, group, name, light, h });
    kit.collide({ x, z, r: 0.2 });
    kit.pool({ x, z, rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
    kit.drift(x, z, 0.24, { k: 0.75 });
  };
  /** a lamp post on a free spot near (x, z), its arm reaching towards (tx, tz) */
  const lampNear = (x, z, tx, tz, group, name, light = null, h = 2.7) => {
    const p = spot(x, z, 0.3, { path: 0.45 });
    if (!p) return null;
    const ry = Math.atan2(-(tz - p[1]), tx - p[0]);
    lampPostAt(p[0], p[1], ry, group, name, light, h);
    return p;
  };
  /**
   * railings along drops: walk the candidate line pts ([x, z] with an outward direction [ox, oz] each) and put an iron
   * railing where the ground falls away outside (more than `drop` within 1.3 m) and the inside is level, off the paths
   */
  const dropRail = (cands, o = {}) => {
    const runs = [];
    let cur = [];
    for (const [x, z, ox, oz] of cands) {
      const g = H(x, z);
      const fall = g - H(x + ox * 1.3, z + oz * 1.3);
      const flat = Math.abs(g - H(x - ox * 0.5, z - oz * 0.5)) < 0.25;
      const ok = fall > (o.drop ?? 0.8) && flat && kit.gap(x, z) > 0.2 && L.stairAt(x, z) === null && L.stairAt(x + ox * 0.6, z + oz * 0.6) === null && !L.buildingAt(x, z, 0.3) && L.lavaDist(x, z) > 0.8;
      if (ok) cur.push([x, z]);
      else {
        if (cur.length >= 3) runs.push(cur);
        cur = [];
      }
    }
    if (cur.length >= 3) runs.push(cur);
    const posts = [];
    for (const r of runs) {
      const b = kit.b(r[0][0], r[0][1]);
      posts.push(...railing(b, M, r, (x, z) => H(x, z), { step: 1.3, seed: rng.int(1, 999) }));
      // colliders along each run (thin boxes per segment)
      for (let i = 0; i < r.length - 1; i++) {
        const [x0, z0] = r[i], [x1, z1] = r[i + 1];
        const l = Math.hypot(x1 - x0, z1 - z0);
        kit.collide({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: l / 2 + 0.05, hd: 0.06, ry: -Math.atan2(-(z1 - z0), x1 - x0) });
      }
    }
    return posts;
  };

  const BA = ctx.modules?.buildings?.anchors || null;
  const bCols = ctx.modules?.buildings?.colliders || [];
  const inBuilding = (x, z, r) => bCols.some((c) => {
    if (c.r !== undefined) return Math.hypot(x - c.x, z - c.z) < c.r + r;
    const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
    const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
    return Math.abs(lx) < c.hw + r && Math.abs(lz) < c.hd + r;
  });
  /** a spot beside a house's door: side (+ the door's right as you face it), out from the wall; [x, z, ry] or null */
  const byDoor = (key, side, out0 = 0.5, r = 0.4) => {
    const d = BA?.doors?.[key];
    const l = S[key];
    let x0, z0, ry;
    if (d) [x0, z0, ry] = [d.x, d.z, d.ry];
    else if (l) {
      ry = l.ry;
      const c = Math.cos(ry), s2 = Math.sin(ry);
      x0 = l.x + (l.d / 2) * s2;
      z0 = l.z + (l.d / 2) * c;
    } else return null;
    const fx = Math.sin(ry), fz = Math.cos(ry), rx = Math.cos(ry), rz = -Math.sin(ry);
    for (const k of [0, 0.25, -0.2, 0.5, 0.75]) {
      for (const o of [out0, out0 + 0.25, out0 + 0.5]) {
        const x = x0 + rx * (side + Math.sign(side) * k) + fx * (o + r), z = z0 + rz * (side + Math.sign(side) * k) + fz * (o + r);
        if (inBuilding(x, z, r * 0.8)) continue;
        if (!kit.free(x, z, r, { path: 0.2, lots: false })) continue;
        return [x, z, ry];
      }
    }
    return null;
  };

  // ==== the Breach Gate and the road (y 0 to 2) ======================================================================
  {
    const road = L.PATHS.find((p) => p.name === 'road');
    // lamp posts up the road: inside the gate on the east side, and at the bend by the Gate Forge
    lampNear(29.6, 22.0, 28.0, 23.2, 'gate', 'road-gate', { radius: 3.8, intensity: 4.0 });
    lampNear(21.2, 18.6, 22.2, 17.2, 'gate', 'road-forge', null);
    // a bench on the landing, looking at the bridge and the gate (the default camera sees the sitter's face)
    {
      const p = spot(38.2, 36.2, 0.8, { path: 0.4 });
      if (p) {
        const ry = Math.atan2(S.gate.x - p[0], S.gate.z - p[1]);
        benchAt(p[0], p[1], ry, { name: 'landing', back: true });
      }
    }
    // the cart track off the road along the east shoulder's foot: an abandoned hand cart, a tipped wheelbarrow and slag
    {
      const ct = S.cartTrack;
      const t = (k) => [ct.a[0] + (ct.b[0] - ct.a[0]) * k, ct.a[1] + (ct.b[1] - ct.a[1]) * k];
      const yaw = Math.atan2(ct.b[0] - ct.a[0], ct.b[1] - ct.a[1]);
      let [x, z] = t(0.72);
      const p = spot(x, z, 1.0, { path: 0.4 });
      if (p) {
        [x, z] = p;
        handCart(kit.b(x, z), M, at(x, H(x, z), z, yaw + Math.PI + 0.25), 11);
        solid(x, z, 0.7, { box: [0.72, 1.1], ry: yaw + Math.PI + 0.25, k: 1 });
      }
      const q = spot(...t(0.45), 0.6, { path: 0.4 });
      if (q) {
        wheelbarrow(kit.b(q[0], q[1]), M, at(q[0], H(q[0], q[1]) + 0.28, q[1], yaw - 0.4, 1, 0.1, Math.PI / 2 - 0.15), 'slag', 13);
        kit.collide({ x: q[0], z: q[1], r: 0.5 });
        kit.drift(q[0], q[1], 0.45);
      }
      const r = spot(...t(0.95), 0.9, { path: 0.4 });
      if (r) {
        slagPile(kit.b(r[0], r[1]), M, at(r[0], H(r[0], r[1]), r[1], rng.float(0, TAU)), 0.85, 17);
        kit.collide({ x: r[0], z: r[1], r: 0.7 });
        kit.drift(r[0], r[1], 0.6, { k: 0.7 });
      }
    }
    // by the Gate Forge's south-east side (towards the gate): barrels, a crate stack, horseshoes on a post
    {
      const f = S.forge1;
      const c = Math.cos(f.ry), s = Math.sin(f.ry);
      const side = (lx, lz) => [f.x + lx * c + lz * s, f.z - lx * s + lz * c];
      const a = spot(...side(f.w / 2 + 1.0, 1.0), 0.6, { path: 0.5 });
      if (a) stackAt(a[0], a[1], f.ry + Math.PI / 2, 21, { fill: 'ore' });
      const bq = spot(...side(f.w / 2 + 0.9, -1.0), 0.35, { path: 0.5 });
      if (bq) barrelAt(bq[0], bq[1], 1.0, 'open', 23);
      // horseshoes nailed to a post for luck (the smith's work, rusted)
      const hp = spot(...side(-f.w / 2 - 0.9, 1.6), 0.3, { path: 0.5 });
      if (hp) {
        const [x, z] = hp;
        const y = H(x, z);
        const b = kit.b(x, z);
        b.add(litTop(box(0.14, 1.9, 0.14), 0.14), M.timber, at(x, y - 0.1, z, f.ry));
        horseshoes(b, M, at(x, y + 1.35, z, f.ry, 1).multiply(at(0, 0, 0.08)), 0.6, 3, 25);
        solid(x, z, 0.18, { k: 0.7 });
      }
    }
  }

  // ==== Cinder Square (y 2.6 to 3.5) and the cart station ============================================================
  {
    const B0 = S.brazier;
    // lamp posts at the square's corners (two of them carry a real light)
    lampNear(1.8, -0.2, 4.0, 1.6, 'square', 'square-nw', { radius: 4.0, intensity: 4.2 });
    lampNear(13.4, -0.6, 11.6, 1.0, 'square', 'square-ne', null);
    lampNear(16.4, 7.2, 14.6, 6.6, 'square', 'square-se', { radius: 4.0, intensity: 4.2 });
    lampNear(1.8, 9.2, 3.6, 8.2, 'square', 'square-sw', null);
    // benches round the great brazier, facing it
    for (const a of [-Math.PI / 2, 0.15, Math.PI / 2 + 0.25]) {
      const x = B0.x + Math.cos(a) * 3.7, z = B0.z + Math.sin(a) * 3.3;
      if (!kit.free(x, z, 0.75, { path: 0.25, brazier: true })) continue;
      benchAt(x, z, Math.atan2(B0.x - x, B0.z - z), { name: 'square', len: 1.6 });
    }
    // a cauldron on a tripod in the square's south-west corner (cold ash under it)
    {
      const p = spot(3.6, 9.2, 0.7, { path: 0.4 });
      if (p) {
        tripod(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], 0.4), 1.5, 31);
        solid(p[0], p[1], 0.62, { k: 0.8 });
      }
    }
    // a hand cart loaded with coal sacks by the square's east side, its shafts down
    {
      const p = spot(15.0, 3.2, 1.0, { path: 0.4 });
      if (p) {
        handCart(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], -2.1), 33);
        solid(p[0], p[1], 0.7, { box: [0.72, 1.1], ry: -2.1 });
      }
    }
    // the shop fronts: by the doors of the horseshoe shop (house2), the pot shop (house3), the key shop (house5), the
    // houses round the square: crates, barrels, buckets beside the doors (never in front of them), the smith's
    // horseshoes on a post by house2. From the buildings' doors when they stand, else the lots' fronts
    {
      const p = byDoor('house2', 1.15, 0.35, 0.36);
      if (p) barrelAt(p[0], p[1], 0.95, 'lid', 41);
      const q = byDoor('house2', -1.25, 0.3, 0.22);
      if (q) {
        const y = H(q[0], q[1]);
        const b = kit.b(q[0], q[1]);
        b.add(litTop(box(0.14, 1.7, 0.14), 0.14), M.timber, at(q[0], y - 0.1, q[1], q[2]));
        horseshoes(b, M, at(q[0], y + 1.2, q[1], q[2]).multiply(at(0, 0, 0.08)), 0.7, 2, 43);
        solid(q[0], q[1], 0.18, { k: 0.7 });
      }
    }
    {
      const p = byDoor('house3', -1.3, 0.35, 0.55);
      if (p) stackAt(p[0], p[1], p[2] + Math.PI / 2 * 0, 45, { barrel: false });
      const q = byDoor('house3', 1.15, 0.3, 0.3);
      if (q) {
        bucket(kit.b(q[0], q[1]), M, at(q[0], H(q[0], q[1]), q[1], 0.3), 1.1, 'ash', 47);
        bucket(kit.b(q[0], q[1]), M, at(q[0] + 0.32, H(q[0], q[1]), q[1] + 0.12, 1.2), 1.0, null, 48);
        solid(q[0] + 0.16, q[1] + 0.06, 0.3, { k: 0.6 });
      }
    }
    {
      const p = byDoor('house5', 1.3, 0.35, 0.55);
      if (p) stackAt(p[0], p[1], p[2], 51, { fill: 'bars' });
      const q = byDoor('house5', -1.2, 0.3, 0.34);
      if (q) barrelAt(q[0], q[1], 1.0, 'tar', 53);
    }
    {
      // the other houses round the square: a barrel, a crate, a bucket by a door or two
      const p = byDoor('house1', 1.2, 0.3, 0.34);
      if (p) crateAt(p[0], p[1], p[2] + 0.2, 'coal', 55);
      const q = byDoor('house4', -1.15, 0.3, 0.34);
      if (q) barrelAt(q[0], q[1], 0.9, 'open', 56);
      const r2 = byDoor('house6', 1.1, 0.3, 0.3);
      if (r2) {
        bucket(kit.b(r2[0], r2[1]), M, at(r2[0], H(r2[0], r2[1]), r2[1], 1.0), 1.0, 'coal', 57);
        solid(r2[0], r2[1], 0.18, { k: 0.5 });
      }
    }
    // ---- look round 1 (P2): the square's dressing. Clusters along the plaza's edges and in its corners, the walk
    // lines kept clear: the smith's stall by the horseshoe shop (an anvil on a stump, a tool rack, a grindstone), a
    // water butt at the stair's foot, a gantry with a chain block over stacked bars before the key shop, the hand
    // cart's sacks and ore basket, a coal heap with a shovel and a barrow, a frame of hanging cauldrons, crates and
    // barrels under the house fronts, ash swept into the corners. Its own random (the rest of the town's stays put)
    {
      const rq = new Rng(3301);
      const placed = [];
      /** is the disc (x, z, r) free: off the paths (by `path`), the lots' colliders, the sites and what this block placed */
      const ok = (x, z, r, path = 0.35) => kit.free(x, z, r, { path, lots: false }) && !inBuilding(x, z, r * 0.9) && placed.every((q) => Math.hypot(x - q[0], z - q[1]) > r + q[2] + 0.1);
      const find = (x, z, r, path = 0.35, reach = 1) => {
        if (ok(x, z, r, path)) return [x, z];
        for (let k = 1; k <= 30; k++) {
          const a = k * 2.4, d = 0.2 * Math.sqrt(k) * reach;
          const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
          if (ok(px, pz, r, path)) return [px, pz];
        }
        return null;
      };
      const mark = (x, z, r) => placed.push([x, z, r]);
      const barrelHere = (x, z, s, kind, seed) => {
        barrel(kit.b(x, z), M, at(x, H(x, z) - 0.02, z, rq.float(0, TAU)), s, kind, seed);
        solid(x, z, 0.3 * s);
        mark(x, z, 0.3 * s);
      };
      const crateHere = (x, z, ry, fill, seed, w = 0.56, h = 0.46, d = 0.5, onTop = false) => {
        const b = kit.b(x, z);
        const y = H(x, z);
        crate(b, M, at(x, y - 0.01, z, ry), w, h, d, fill, seed);
        if (onTop) crate(b, M, at(x + rq.float(-0.05, 0.05), y + h - 0.02, z + rq.float(-0.05, 0.05), ry + rq.float(-0.35, 0.35)), w * 0.8, h * 0.85, d * 0.8, null, seed + 1);
        solid(x, z, 0.32, { box: [w / 2 + 0.03, d / 2 + 0.03], ry });
        mark(x, z, Math.max(w, d) * 0.55);
      };
      const corner = (x, z, r) => {
        if (kit.free(x, z, r * 0.6, { path: 0.15, lots: false }) && !inBuilding(x, z, r * 0.5)) kit.heap(x, z, r, 0.4);
      };
      const at2 = (cx, cz, ry, lx, lz) => [cx + lx * Math.cos(ry) + lz * Math.sin(ry), cz - lx * Math.sin(ry) + lz * Math.cos(ry)];

      // 1. the smith's stall against the horseshoe shop's front, east of its door (its back to the wall)
      const d2 = BA?.doors?.house2;
      if (d2) {
        const wz = d2.z - 0.45; // the wall
        let sx = d2.x + 2.5;
        const sz = wz + 0.62;
        if (!inBuilding(sx, sz + 0.1, 0.4) && kit.free(sx, sz + 0.3, 0.5, { path: 0.3, lots: false })) {
          const b = kit.b(sx, sz);
          const y = H(sx, sz);
          smithStall(b, M, at(sx, y, sz, 0), 2.1, 1.1, 71);
          toolRack(b, M, at(sx - 0.25, y, wz + 0.16, 0), 1.3, 72);
          for (const ex of [-1, 1]) {
            kit.collide({ x: sx + ex * 1.0, z: sz - 0.55, r: 0.1 });
            kit.collide({ x: sx + ex * 1.0, z: sz + 0.55, r: 0.1 });
          }
          kit.collide({ x: sx, z: sz, hw: 0.9, hd: 0.3 });
          kit.pool({ x: sx, z: sz, rx: 1.25, rz: 0.7, box: true, lean: 0.25, strength: 0.7 });
          kit.drift(sx + 1.1, sz - 0.4, 0.3, { k: 0.8 });
          mark(sx, sz, 1.1);
          // the anvil on its stump out in front of the stall, a grindstone beside it
          const pa = find(sx + 0.3, sz + 1.35, 0.4, 0.4);
          if (pa) {
            anvilStump(kit.b(pa[0], pa[1]), M, at(pa[0], H(pa[0], pa[1]), pa[1], 0.35), 73);
            solid(pa[0], pa[1], 0.34, { k: 0.75 });
            mark(pa[0], pa[1], 0.4);
          }
          // a quench tub beside the anvil (black water, a skin of scale)
          const pt = find(sx + 1.25, sz + 2.0, 0.42, 0.4);
          if (pt) {
            tub(kit.b(pt[0], pt[1]), M, at(pt[0], H(pt[0], pt[1]), pt[1], 0.6), 0.85, 91);
            solid(pt[0], pt[1], 0.4, { k: 0.7 });
            mark(pt[0], pt[1], 0.42);
          }
          const pg = find(sx + 1.55, sz + 0.85, 0.45, 0.4);
          if (pg) {
            grindstone(kit.b(pg[0], pg[1]), M, at(pg[0], H(pg[0], pg[1]), pg[1], -0.5), 74);
            solid(pg[0], pg[1], 0.45, { box: [0.45, 0.3], ry: -0.5, k: 0.8 });
            mark(pg[0], pg[1], 0.45);
          }
        }
      }
      // 2. a water butt at the row stair's foot, against the corner of house1
      {
        const p = find(3.25, -1.4, 0.36, 0.25, 0.6);
        if (p) {
          waterButt(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], 0.35), 75);
          solid(p[0], p[1], 0.36, { k: 0.7 });
          mark(p[0], p[1], 0.4);
        }
      }
      // 3. the key shop's yard: a gantry with a chain block over a stack of iron bars, along house5's front north of
      // its door, and an ore basket and sacks off the hand cart
      {
        const d5 = BA?.doors?.house5;
        const gx = d5 ? d5.x - 0.95 : 16.2, gz = d5 ? d5.z + 2.35 : 5.3;
        const p = find(gx, gz, 0.85, 0.35, 0.8);
        if (p) {
          const ry = Math.PI / 2;
          const b = kit.b(p[0], p[1]);
          const y = H(p[0], p[1]);
          gantry(b, M, at(p[0], y, p[1], ry), 2.1, 2.6, 76);
          barStack(b, M, at(p[0], y, p[1], ry), 1.5, 3, 77);
          for (const e of [-1, 1]) {
            const [x, z] = at2(p[0], p[1], ry, e * 1.05, 0);
            kit.collide({ x, z, r: 0.14 });
          }
          kit.collide({ x: p[0], z: p[1], hw: 0.8, hd: 0.45, ry: -ry });
          kit.pool({ x: p[0], z: p[1], rx: 1.25, rz: 0.6, ry, box: true, lean: 0.2, strength: 0.75 });
          kit.drift(p[0], p[1] + 1.2, 0.35, { k: 0.8 });
          mark(p[0], p[1], 1.15);
        }
        const q = find(14.1, 2.2, 0.5, 0.35);
        if (q) {
          const b = kit.b(q[0], q[1]);
          sackPile(b, M, at(q[0], H(q[0], q[1]), q[1], 0.4), sack, 4, 78);
          basket(b, M, at(q[0] + 0.55, H(q[0], q[1]), q[1] + 0.45, 1.3), 'ore', 79);
          solid(q[0] + 0.2, q[1] + 0.15, 0.55, { k: 0.8 });
          mark(q[0] + 0.2, q[1] + 0.15, 0.6);
        }
      }
      // 4. the coal heap with its shovel and a barrow, in the square's south-east corner
      {
        const p = find(17.0, 8.4, 0.75, 0.35);
        if (p) {
          const b = kit.b(p[0], p[1]);
          const y = H(p[0], p[1]);
          heap(b, M, at(p[0], y, p[1], 0.8), 0.8, 0.5, M.coal, 80);
          shovel(b, M, at(p[0] - 0.42, y + 0.1, p[1] + 0.32, 0.9, 1, -0.5, 0.15));
          kit.collide({ x: p[0], z: p[1], r: 0.7 });
          kit.pool({ x: p[0], z: p[1], rx: 0.95, rz: 0.85, lean: 0.1, strength: 0.6 });
          out.coalHeaps.push({ x: p[0], y: y + 0.45, z: p[1], r: 0.8 });
          mark(p[0], p[1], 0.8);
          const w = find(p[0] - 1.3, p[1] - 0.6, 0.45, 0.35);
          if (w) {
            wheelbarrow(kit.b(w[0], w[1]), M, at(w[0], H(w[0], w[1]), w[1], 2.3), 'coal', 81);
            solid(w[0], w[1], 0.45, { k: 0.75 });
            mark(w[0], w[1], 0.5);
          }
        }
      }
      // 5. a frame of hanging cauldrons south of the lane (the soup the town shared at the brazier, long gone cold)
      {
        const p = find(5.8, 8.7, 1.0, 0.35);
        if (p) {
          const ry = 0.35;
          cauldronFrame(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], ry), 2.1, 82);
          for (const e of [-1, 1]) {
            const [x, z] = at2(p[0], p[1], ry, e * 1.05, 0);
            kit.collide({ x, z, hw: 0.1, hd: 0.45, ry: -ry });
          }
          kit.collide({ x: p[0], z: p[1], hw: 0.9, hd: 0.32, ry: -ry });
          kit.pool({ x: p[0], z: p[1], rx: 1.3, rz: 0.6, ry, box: true, lean: 0.2, strength: 0.75 });
          kit.drift(p[0] + 1.0, p[1] - 0.5, 0.35, { k: 0.8 });
          mark(p[0], p[1], 1.15);
        }
      }
      // 6. crates and barrels under the house fronts round the square
      {
        const p4 = byDoor('house4', 1.35, 0.3, 0.42);
        if (p4 && ok(p4[0], p4[1], 0.4, 0.2)) {
          crateHere(p4[0], p4[1], p4[2] + 0.15, 'ore', 83, 0.6, 0.48, 0.52, true);
          const q = find(p4[0] + 0.1, p4[1] + 0.75, 0.3, 0.2, 0.5);
          if (q) barrelHere(q[0], q[1], 0.95, 'lid', 85);
        }
        const p6 = byDoor('house6', -1.25, 0.3, 0.4);
        if (p6 && ok(p6[0], p6[1], 0.4, 0.2)) {
          crateHere(p6[0], p6[1], p6[2] - 0.2, null, 86, 0.56, 0.46, 0.5, true);
          const q = find(p6[0] - 0.2, p6[1] - 0.7, 0.3, 0.2, 0.5);
          if (q) barrelHere(q[0], q[1], 0.9, 'open', 88);
        }
        const p1 = byDoor('house1', -0.9, 0.25, 0.32);
        if (p1 && ok(p1[0], p1[1], 0.3, 0.2)) barrelHere(p1[0], p1[1], 0.9, 'tar', 89);
        const p3 = byDoor('house3', 1.25, 0.3, 0.36);
        if (p3 && ok(p3[0], p3[1], 0.35, 0.2)) crateHere(p3[0], p3[1], p3[2] + 0.3, 'coal', 90);
      }
      // 8. (look round 2, R2-P3: still sparse for the sprites' shot) more clusters along the plaza's edges, the
      // middle and the walk lines left open: crates with a bucket against the south-east house's side and sacks with an
      // ore basket at the row stair's foot (both in the sprites' frame), a barrow with a crate on the south edge, barrels
      // in the south-west corner, a quench tub and a sack pile on the east edge
      {
        const pa = find(12.7, 6.5, 0.45, 0.35, 0.6);
        if (pa) {
          crateHere(pa[0], pa[1], 0.12, 'coal', 401, 0.58, 0.46, 0.5, true);
          const q = find(pa[0] + 0.15, pa[1] + 0.75, 0.22, 0.25, 0.5);
          if (q) {
            bucket(kit.b(q[0], q[1]), M, at(q[0], H(q[0], q[1]), q[1], 0.6), 1.0, 'water', 402);
            solid(q[0], q[1], 0.18, { k: 0.5 });
            mark(q[0], q[1], 0.22);
          }
        }
        const pb = find(2.4, 9.7, 0.62, 0.35, 0.8);
        if (pb) {
          barrelHere(pb[0], pb[1], 0.95, 'lid', 403);
          const q = find(pb[0] + 0.62, pb[1] + 0.1, 0.3, 0.3, 0.4);
          if (q) barrelHere(q[0], q[1], 0.9, 'open', 404);
          const r2 = find(pb[0] + 0.25, pb[1] - 0.6, 0.3, 0.3, 0.4);
          if (r2) barrelHere(r2[0], r2[1], 0.85, 'tar', 405);
        }
        const pc = find(2.7, 1.0, 0.5, 0.35, 0.8);
        if (pc) {
          const b = kit.b(pc[0], pc[1]);
          sackPile(b, M, at(pc[0], H(pc[0], pc[1]), pc[1], -0.3), sack, 3, 406);
          basket(b, M, at(pc[0] + 0.62, H(pc[0], pc[1]), pc[1] + 0.2, 0.7), 'ore', 407);
          solid(pc[0] + 0.25, pc[1], 0.5, { k: 0.8 });
          mark(pc[0] + 0.25, pc[1], 0.6);
        }
        const pd = find(12.4, 10.2, 0.5, 0.35, 0.8);
        if (pd) {
          wheelbarrow(kit.b(pd[0], pd[1]), M, at(pd[0], H(pd[0], pd[1]), pd[1], 0.9), 'ore', 408);
          solid(pd[0], pd[1], 0.45, { k: 0.75 });
          mark(pd[0], pd[1], 0.5);
          const q = find(pd[0] + 0.9, pd[1] + 0.2, 0.32, 0.3, 0.5);
          if (q) crateHere(q[0], q[1], 0.3, null, 409, 0.5, 0.42, 0.46);
        }
        const pe = find(16.4, 4.0, 0.45, 0.35, 0.8);
        if (pe) {
          tub(kit.b(pe[0], pe[1]), M, at(pe[0], H(pe[0], pe[1]), pe[1], 1.1), 0.8, 410);
          solid(pe[0], pe[1], 0.38, { k: 0.7 });
          mark(pe[0], pe[1], 0.42);
          const q = find(pe[0] - 0.1, pe[1] - 0.8, 0.4, 0.3, 0.5);
          if (q) {
            sackPile(kit.b(q[0], q[1]), M, at(q[0], H(q[0], q[1]), q[1], 1.4), sack, 2, 411);
            solid(q[0], q[1], 0.35, { k: 0.7 });
            mark(q[0], q[1], 0.4);
          }
        }
      }
      out.anchors.square = placed.map(([x, z, r]) => ({ x: +x.toFixed(2), z: +z.toFixed(2), r }));
      // 7. ash swept into the corners and blown against the house walls
      for (const [x, z, r] of [[-0.1, -1.55, 0.55], [3.75, -1.6, 0.45], [11.3, -1.6, 0.5], [17.35, 1.85, 0.5], [17.3, 6.7, 0.55], [0.05, 6.0, 0.5], [0.2, 2.35, 0.45], [6.6, -1.55, 0.35], [18.4, 8.2, 0.45]]) corner(x, z, r);
    }
    // ---- the cart station: a coal heap (a soot sprite's hiding place), the golem's ore baskets, a crane over the
    // rails with its chain and hook, a lamp
    const st = S.cartStation;
    {
      const spots = S.sootSpots || [];
      const sp = spots.find(([x, z]) => Math.hypot(x - st.x, z - st.z) < 4.5) || [st.x + 1.8, st.z - 2.6];
      const [x, z] = sp;
      const g = heap(kit.b(x, z), M, at(x, H(x, z), z, 0.3), 0.95, 0.6, M.coal, 61);
      kit.collide({ x, z, r: 0.8 });
      kit.pool({ x, z, rx: 1.1, rz: 1.0, lean: 0.1, strength: 0.6 });
      out.coalHeaps.push({ x, y: H(x, z) + 0.55, z, r: 0.95 });
    }
    {
      // the baskets where the golem fetches them (folk-places' basketFrom: the station's south-east corner)
      const bx = st.x + 2.2, bz = st.z + 1.8;
      const p = spot(bx + 0.3, bz + 0.4, 0.5, { path: 0.3, lots: false });
      if (p) {
        const [x, z] = p;
        const b = kit.b(x, z);
        const y = H(x, z);
        basket(b, M, at(x, y, z, 0.2), 'ore', 63);
        basket(b, M, at(x + 0.55, y, z + 0.18, 1.1), 'ore', 64);
        basket(b, M, at(x + 0.2, y, z + 0.6, 2.0), 'coal', 65);
        basket(b, M, at(x + 0.28, y + 0.34, z + 0.25, 0.7), null, 66);
        solid(x + 0.25, z + 0.25, 0.55, { k: 0.8 });
      }
      out.anchors.baskets = p ? { x: p[0], y: H(p[0], p[1]), z: p[1] } : null;
    }
    {
      // a jib crane beside the rails past the station's canopy: a post, an arm over the line, a chain and hook (an
      // empty basket on it)
      const rails = L.RAILS;
      let k0 = 0;
      while (k0 < rails.pts.length - 2 && L.buildingAt(rails.pts[k0][0], rails.pts[k0][1], 1.2)) k0++;
      k0 = Math.min(rails.pts.length - 3, k0 + 1);
      const p0 = rails.pts[k0];
      const d = [rails.pts[k0 + 1][0] - rails.pts[k0 - 1][0], rails.pts[k0 + 1][1] - rails.pts[k0 - 1][1]];
      const dl = Math.hypot(d[0], d[1]);
      const nx = d[1] / dl, nz = -d[0] / dl; // to the north side of the line
      let cx = p0[0] + nx * 1.6, cz = p0[1] + nz * 1.6;
      if (!kit.free(cx, cz, 0.3, { path: 0.3 })) {
        cx = p0[0] - nx * 1.6;
        cz = p0[1] - nz * 1.6;
      }
      const y = H(cx, cz);
      const b = kit.b(cx, cz);
      const ry = Math.atan2(p0[0] - cx, p0[1] - cz); // local +z towards the line
      b.add(vary(box(0.5, 0.2, 0.5), -0.04), M.stone, at(cx, y - 0.06, cz, ry));
      b.add(litTop(box(0.18, 3.3, 0.18), 0.12), M.timber, at(cx, y, cz, ry));
      b.add(beam([cx, y + 2.2, cz], [cx + (p0[0] - cx) * 0.45, y + 3.08, cz + (p0[1] - cz) * 0.45], 0.12, 0.12), M.timber, null);
      const hw = at(cx, y, cz, ry);
      const hook = hoist(b, M, hw, 3.05, 1.5, 1.1, false, 67);
      const hp = new THREE.Vector3(...hook).applyMatrix4(hw);
      basket(b, M, at(hp.x, hp.y - 0.46, hp.z, 0.4), null, 68);
      kit.collide({ x: cx, z: cz, r: 0.24 });
      kit.pool({ x: cx, z: cz, rx: 0.35, rz: 0.32, lean: 0.2, strength: 0.7 });
      out.hoists.push({ x: hp.x, y: hp.y, z: hp.z, post: { x: cx, y, z: cz } });
    }
    // the station's lamp (a light: the cart waits here): hung from the canopy's south beam when the station stands
    // (buildings' anchors.station), else on a post by the platform's end
    {
      const sp = BA?.station;
      if (sp) {
        const c = Math.cos(sp.ry || 0), s2 = Math.sin(sp.ry || 0);
        const lx = sp.w / 2 - 0.75, lz = 0.25;
        const x = sp.x + lx * c + lz * s2, z = sp.z - lx * s2 + lz * c;
        lamps.add({ kind: 'hang', x, y: sp.y + 2.3, z, ry: sp.ry || 0, group: 'station', name: 'station', drop: 0.3, light: { radius: 3.6, intensity: 3.8 } });
      } else lampNear(st.x + 2.6, st.z + 1.9, st.x + 1.0, st.z + 0.2, 'station', 'station', { radius: 3.6, intensity: 3.8 }, 2.6);
    }
  }

  // ==== the Lava Lake's shore: mooring bollards with a chain at the causeway's shore end ============================
  {
    const cw = L.LAVA.causeway;
    const [a, b2] = [cw.pts[0], cw.pts[1]];
    const dx = b2[0] - a[0], dz = b2[1] - a[1], dl = Math.hypot(dx, dz);
    const nx = -dz / dl, nz = dx / dl;
    for (const sd of [-1, 1]) {
      const tops = [];
      for (const k of [-1.2, 0.2, 1.6]) {
        const x = a[0] + (dx / dl) * k + nx * sd * 1.05, z = a[1] + (dz / dl) * k + nz * sd * 1.05;
        if (Math.hypot(x - S.eggDuck.x, z - S.eggDuck.z) < 1.6 || Math.hypot(x - S.mural4.x, z - S.mural4.z) < 1.3) continue;
        const y = Math.max(H(x, z), cw.y - 0.02);
        const bb = kit.b(x, z);
        const top = bollard(bb, M, at(x, y, z, rng.float(0, 3)), 70 + tops.length);
        kit.collide({ x, z, r: 0.16 });
        tops.push([x, y + top - 0.04, z]);
      }
      for (let i = 0; i < tops.length - 1; i++) {
        const pts = sagPts(tops[i], tops[i + 1], 0.18, 6);
        chain(kit.b(tops[i][0], tops[i][2]), M, pts, 0.11, 75 + i);
        out.chains.push({ pts: pts.map(([x, y, z]) => ({ x, y, z })) });
      }
    }
  }

  // ==== the Quench Pools (y 7) =======================================================================================
  {
    const T = { x: 28, z: -10.6, ry: 0.35 };
    // railings along the terrace's drops (towards the square and the Bellows Works)
    const cands = [];
    for (let a = 60; a <= 250; a += 4) {
      const r = (a * Math.PI) / 180;
      const [x, z] = L.toWorld(T, Math.cos(r) * 9.8 * 0.9, Math.sin(r) * 7.4 * 0.9);
      const [x2, z2] = L.toWorld(T, Math.cos(r) * 9.8 * 1.1, Math.sin(r) * 7.4 * 1.1);
      const ol = Math.hypot(x2 - x, z2 - z);
      cands.push([x, z, (x2 - x) / ol, (z2 - z) / ol]);
    }
    dropRail(cands, { drop: 0.9 });
    // pipes from the hot spring's source along the back to the bath hut, raised on stone blocks, a valve on the way
    {
      const src = L.SPRING.source;
      const hut = S.bathHut;
      const c = Math.cos(hut.ry), s = Math.sin(hut.ry);
      // the hut's east wall, a metre back from its front
      const hx = hut.x + (hut.w / 2 + 0.3) * c + 0.4 * s, hz = hut.z - (hut.w / 2 + 0.3) * s + 0.4 * c;
      const a0 = [src.x - 0.5, src.z - 0.7];
      const mid = [(a0[0] + hx) / 2 + 0.4, (a0[1] + hz) / 2 - 0.2];
      const yA = H(a0[0], a0[1]) + 0.32, yM = H(mid[0], mid[1]) + 0.32, yB = H(hx, hz) + 0.32;
      const b = kit.b(mid[0], mid[1]);
      pipe(b, M, null, [[a0[0], yA + 0.5, a0[1]], [a0[0], yA, a0[1]], [mid[0], yM, mid[1]], [hx, yB, hz], [hx, yB + 0.9, hz]], 0.07, M.copper, 81);
      for (const [x, z] of [a0, mid, [(mid[0] + hx) / 2, (mid[1] + hz) / 2]]) {
        b.add(vary(box(0.26, 0.26, 0.26), -0.04), M.stone, at(x, H(x, z) - 0.02, z, rng.float(0, 1)));
      }
      valve(b, M, at((a0[0] + mid[0]) / 2, (yA + yM) / 2 + 0.03, (a0[1] + mid[1]) / 2), 1.1);
      kit.collide({ x: mid[0], z: mid[1], r: 0.3 });
      out.anchors.pipe = { a: { x: a0[0], y: yA, z: a0[1] }, b: { x: hx, y: yB, z: hz } };
    }
    // a hand pump on poolC's south rim, a standpipe with a big valve wheel by poolA's west rim
    {
      const pc = L.POOLS.find((p) => p.name === 'poolC');
      const p = spot(pc.x - 0.4, pc.z + pc.r + 0.9, 0.4, { path: 0.4 });
      if (p) {
        const ry = Math.atan2(pc.x - p[0], pc.z - p[1]);
        pump(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], ry));
        bucket(kit.b(p[0], p[1]), M, at(p[0] + Math.sin(ry) * 0.42, H(p[0], p[1]), p[1] + Math.cos(ry) * 0.42), 1, 'water', 83);
        solid(p[0], p[1], 0.34, { k: 0.7 });
      }
      const pa = L.POOLS.find((q) => q.name === 'poolA');
      const q = spot(pa.x - pa.r - 0.7, pa.z - 1.0, 0.35, { path: 0.45 });
      if (q) {
        const [x, z] = q;
        const y = H(x, z);
        const b = kit.b(x, z);
        pipe(b, M, null, [[x, y - 0.05, z], [x, y + 0.95, z], [x + 0.4, y + 0.95, z + 0.1]], 0.075, M.copperOld, 85);
        valve(b, M, at(x, y + 0.98, z, 0.4), 1.5);
        b.add(vary(box(0.32, 0.12, 0.32), -0.02), M.stone, at(x, y - 0.04, z));
        solid(x, z, 0.2, { k: 0.6 });
      }
    }
    // benches facing the pools, a wash tub and buckets, spare pipe lengths stacked by the hut's west side
    {
      const pa = L.POOLS.find((q) => q.name === 'poolA'), pb2 = L.POOLS.find((q) => q.name === 'poolB');
      const p = spot((pa.x + pb2.x) / 2 - 0.6, (pa.z + pb2.z) / 2 + 2.6, 0.8, { path: 0.4 });
      if (p) benchAt(p[0], p[1], Math.atan2((pa.x + pb2.x) / 2 - p[0], (pa.z + pb2.z) / 2 - p[1]), { name: 'pools', back: true });
      const t = spot(pa.x + 0.6, pa.z - pa.r - 1.0, 0.55, { path: 0.4 });
      if (t) {
        tub(kit.b(t[0], t[1]), M, at(t[0], H(t[0], t[1]), t[1], 0.5), 1, 87);
        bucket(kit.b(t[0], t[1]), M, at(t[0] + 0.62, H(t[0], t[1]), t[1] + 0.25, 2), 1, null, 88);
        solid(t[0], t[1], 0.5, { k: 0.7 });
      }
      const hut = S.bathHut;
      const c = Math.cos(hut.ry), s = Math.sin(hut.ry);
      const wx = hut.x - (hut.w / 2 + 0.7) * c - 0.2 * s, wz = hut.z + (hut.w / 2 + 0.7) * s - 0.2 * c;
      const q = spot(wx, wz, 0.6, { path: 0.4 });
      if (q) {
        const b = kit.b(q[0], q[1]);
        const y = H(q[0], q[1]);
        for (let i = 0; i < 5; i++) pipeLength(b, M, at(q[0] + rng.float(-0.05, 0.05), y + (i < 3 ? 0 : 0.15) + (i < 3 ? 0 : 0), q[1] - 0.22 + (i % 3) * 0.2 + (i >= 3 ? 0.1 : 0), hut.ry + Math.PI / 2 + rng.float(-0.06, 0.06)), rng.float(1.0, 1.5), 0.075);
        solid(q[0], q[1], 0.55, { box: [0.75, 0.4], ry: hut.ry + Math.PI / 2 });
      }
    }
    // the Quench Pools' lamps
    lampNear(25.4, -12.4, 26.6, -11.2, 'quench', 'pools-west', { radius: 3.8, intensity: 4.0 });
    lampNear(30.0, -3.9, 30.6, -5.2, 'quench', 'pools-north', null);
  }

  // ==== the Lantern Row (y 11 to 13): lamp posts along the street's front, a railing along the drop, benches looking
  // out over the town, small braziers either side of the guildhall's steps, barrels and crates by the guild houses ====
  const rowLamps = [];
  {
    const gh = S.guildhall;
    const ROW = { x: -2, z: -22, ry: gh.ry };
    const W = (lx, lz) => L.toWorld(ROW, lx, lz);
    // the lamps: on the street's south edge, their arms reaching back over it (the moths settle in these)
    const north = [-Math.sin(ROW.ry), -Math.cos(ROW.ry)];
    const armRy = Math.atan2(-north[1], north[0]);
    for (const lx of [16.0, 9.6, 0.3, -5.6, -11.6, -17.4]) {
      let [x, z] = W(lx, 3.35);
      if (!kit.free(x, z, 0.25, { path: 0.12 })) {
        const p = spot(x, z, 0.25, { path: 0.12, reach: 0.6 });
        if (!p) continue;
        [x, z] = p;
      }
      const lamp = lamps.add({ kind: 'post', x, z, ry: armRy, group: 'row', name: `row-${rowLamps.length}`, light: 'folk', h: 2.8 });
      kit.collide({ x, z, r: 0.2 });
      kit.pool({ x, z, rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
      kit.drift(x, z, 0.24, { k: 0.75 });
      rowLamps.push(lamp);
    }
    // the railing along the terrace's front drop
    const cands = [];
    for (let lx = -21; lx <= 20; lx += 0.5) {
      // the edge: the first lz past the street where the ground starts to fall
      let lz = 3.4;
      const [x0, z0] = W(lx, 1.8);
      const lv = H(x0, z0);
      while (lz < 6.4) {
        const [x, z] = W(lx, lz + 0.4);
        if (H(x, z) < lv - 0.35) break;
        lz += 0.2;
      }
      const [x, z] = W(lx, lz - 0.15);
      cands.push([x, z, Math.sin(ROW.ry), Math.cos(ROW.ry)]);
    }
    dropRail(cands, { drop: 0.7 });
    // benches between the lamps, facing out over the town (the sitter faces the default camera)
    for (const lx of [12.8, -8.6]) {
      const [x, z] = W(lx, 3.55);
      const p = spot(x, z, 0.8, { path: 0.1, reach: 0.5 });
      if (p) benchAt(p[0], p[1], ROW.ry, { name: 'row', back: true, len: 1.6 });
    }
    // barrels, crates, a wheelbarrow and buckets by the guild houses' doors (beside them, never in front)
    {
      const p9 = byDoor('house9', -1.25, 0.3, 0.36);
      if (p9) barrelAt(p9[0], p9[1], 0.95, 'lid', 91);
      const p12 = byDoor('house12', 1.3, 0.3, 0.5);
      if (p12) stackAt(p12[0], p12[1], p12[2], 93, { fill: 'ore' });
      const p10 = byDoor('house10', 1.2, 0.3, 0.36);
      if (p10) crateAt(p10[0], p10[1], p10[2] + 0.25, 'coal', 95);
      const p11 = byDoor('house11', -1.2, 0.3, 0.55);
      if (p11) {
        wheelbarrow(kit.b(p11[0], p11[1]), M, at(p11[0], H(p11[0], p11[1]), p11[1], p11[2] + 1.9), 'coal', 97);
        solid(p11[0], p11[1], 0.5, { k: 0.8 });
      }
      const pg = byDoor('guildhall', 2.3, 0.2, 0.3);
      if (pg) {
        bucket(kit.b(pg[0], pg[1]), M, at(pg[0], H(pg[0], pg[1]), pg[1], 0.7), 1.0, 'ash', 98);
        bucket(kit.b(pg[0], pg[1]), M, at(pg[0] + 0.3, H(pg[0], pg[1]), pg[1] - 0.15, 2.1), 0.9, null, 99);
        solid(pg[0] + 0.15, pg[1] - 0.07, 0.3, { k: 0.6 });
      }
    }
    out.anchors.row = { x: ROW.x, z: ROW.z, ry: ROW.ry };
  }

  // ==== the Old Mine (y 14): the adit's portal and timber sets, ore heaps with glints, the coal heap, tools, lanterns ==
  // (the front MINE.open metres of the tunnel are an open cut since Nov 24: no hood, no timber there, so the haft, the
  // beam, the parked carts and the lost lantern's wall read from az 45; the portal frames the roofed adit's mouth)
  {
    const MI = L.MINE;
    const dIn = [-MI.dir[0], -MI.dir[1]]; // into the mine
    const nx0 = -dIn[1], nz0 = dIn[0]; // across the tunnel, to its north side (the open cut's tall wall)
    const yF = MI.floorY;
    const open = MI.open ?? 0;
    const setAt = (along, portal = false, seed = 1) => {
      const cx = MI.mouth.x + dIn[0] * along, cz = MI.mouth.z + dIn[1] * along;
      const yaw = Math.atan2(nx0, nz0); // local +z across the tunnel
      const b = R.get('mine');
      const half = MI.hw - 0.22;
      const h = portal ? 3.0 : 2.75;
      for (const s of [-1, 1]) {
        const x = cx + nx0 * s * half, z = cz + nz0 * s * half;
        const g = H(x, z);
        b.add(litTop(box(0.26, h + 0.2 + (yF - g), 0.26), 0.1), rng.chance(0.2) ? M.charred : M.timber, at(x, g - 0.2, z, yaw, 1, rng.float(-0.03, 0.03), s * 0.05));
        kit.collide({ x, z, r: 0.18 });
      }
      b.add(litTop(boxC(0.3, 0.3, 2 * half + 0.5), 0.16), M.timber, at(cx, yF + h + 0.05, cz, yaw));
      if (portal) {
        // the portal: a heavier lintel and knee braces (no hood of planks: the rock over the adit is its roof)
        for (const s of [-1, 1]) b.add(beam([cx + nx0 * s * half, yF + h - 0.7, cz + nz0 * s * half], [cx + nx0 * s * (half - 0.6), yF + h - 0.05, cz + nz0 * s * (half - 0.6)], 0.14, 0.14), M.timber, null);
        b.add(litTop(boxC(0.2, 0.16, 2 * half + 0.7), 0.16), M.weathered, at(cx - dIn[0] * 0.18, yF + h + 0.27, cz - dIn[1] * 0.18, yaw));
      }
      return { x: cx, y: yF + h, z: cz, yaw };
    };
    const portal = setAt(open, true, 1);
    setAt(Math.max(open + 1.3, 6.3), false, 3);
    setAt(Math.max(open + 3.0, 8.0), false, 4);
    // lanterns hung from the portal's lintel: the lit one on the south side (towards the default camera), a dark one north
    {
      const x = portal.x - nx0 * 0.95 - dIn[0] * 0.05, z = portal.z - nz0 * 0.95 - dIn[1] * 0.05;
      lamps.add({ kind: 'hang', x, y: portal.y - 0.1, z, ry: portal.yaw, group: 'mine', name: 'mine-portal', drop: 0.18, light: { radius: 3.8, intensity: 4.0 } });
      const x2 = portal.x + nx0 * 1.0, z2 = portal.z + nz0 * 1.0;
      lamps.add({ kind: 'hang', x: x2, y: portal.y - 0.1, z: z2, ry: portal.yaw, group: 'mine', name: 'mine-portal-n', drop: 0.26 });
    }
    // pickaxes and a shovel leaning on the portal's south post (its front, on the open cut's floor)
    {
      const x = portal.x - nx0 * (MI.hw - 0.22) - dIn[0] * 0.3, z = portal.z - nz0 * (MI.hw - 0.22) - dIn[1] * 0.3;
      const y = H(x, z);
      const b = R.get('mine');
      pickaxe(b, M, at(x + nx0 * 0.1, y, z + nz0 * 0.1, portal.yaw, 1, 0.22, 0.05));
      pickaxe(b, M, at(x + nx0 * 0.05 - dIn[0] * 0.25, y, z + nz0 * 0.05 - dIn[1] * 0.25, portal.yaw + 0.4, 1, 0.26, -0.08));
      shovel(b, M, at(x - dIn[0] * 0.45, y, z - dIn[1] * 0.45, portal.yaw - 0.3, 1, 0.2, 0.0));
    }
    // the ore heaps (with glints) on the plan's spots (the second eased off the mural's rock), the coal heap
    {
      const h1 = S.oreHeap1, h2 = S.oreHeap2;
      const m3 = S.mural3;
      let x2 = h2.x, z2 = h2.z;
      if (Math.hypot(x2 - m3.x, z2 - m3.z) < 1.9) {
        const dx = h1.x - m3.x, dz = h1.z - m3.z + 1.2, dl = Math.hypot(dx, dz) || 1;
        x2 = m3.x + (dx / dl) * 1.9;
        z2 = m3.z + (dz / dl) * 1.9;
      }
      for (const [x, z, r, hh, seed] of [[h1.x, h1.z, h1.r, 0.95, 101], [x2, z2, h2.r * 0.85, 0.7, 103]]) {
        const y = H(x, z);
        const g = heap(kit.b(x, z), M, at(x, y, z, rng.float(0, TAU)), r, hh, M.ore, seed);
        for (const [gx, gy, gz] of g) out.glints.push([x + gx, y + gy, z + gz]);
        kit.collide({ x, z, r: r * 0.85 });
        kit.pool({ x, z, rx: r + 0.2, rz: r + 0.15, lean: 0.1, strength: 0.6 });
        out.oreHeaps.push({ x, y: y + hh, z, r });
      }
      const ch = S.coalHeap;
      const y = H(ch.x, ch.z);
      heap(kit.b(ch.x, ch.z), M, at(ch.x, y, ch.z, 0.6), ch.r, 0.85, M.coal, 105);
      kit.collide({ x: ch.x, z: ch.z, r: ch.r * 0.85 });
      kit.pool({ x: ch.x, z: ch.z, rx: ch.r + 0.2, rz: ch.r + 0.15, lean: 0.1, strength: 0.6 });
      out.coalHeaps.push({ x: ch.x, y: y + 0.85, z: ch.z, r: ch.r });
      // a coal shovel stuck in it
      shovel(kit.b(ch.x, ch.z), M, at(ch.x + 0.35, y + 0.35, ch.z + 0.2, 0.8, 1, 0.35, 0.1));
    }
    // a wheelbarrow of ore and a crate of ore by the heaps, baskets, sacks
    {
      const h1 = S.oreHeap1;
      const p = spot(h1.x + 1.9, h1.z + 0.6, 0.6, { path: 0.3 });
      if (p) {
        wheelbarrow(kit.b(p[0], p[1]), M, at(p[0], H(p[0], p[1]), p[1], -2.4), 'ore', 107);
        solid(p[0], p[1], 0.55, { k: 0.8 });
      }
      const q = spot(h1.x + 0.6, h1.z + 1.9, 0.45, { path: 0.3 });
      if (q) {
        basket(kit.b(q[0], q[1]), M, at(q[0], H(q[0], q[1]), q[1], 0.3), 'ore', 109);
        basket(kit.b(q[0], q[1]), M, at(q[0] + 0.52, H(q[0], q[1]), q[1] - 0.2, 1.3), null, 110);
        solid(q[0] + 0.25, q[1] - 0.1, 0.45, { k: 0.7 });
      }
    }
    // a slag pile by the smelter (its waste): beside or behind its stack from the default camera, never in front of it
    {
      const f = S.forge5;
      let best = null;
      const fy = H(f.x, f.z);
      for (let k = 0; k < 48 && !best; k++) {
        const a = (k / 16) * TAU + (k >= 16 ? 0.2 : 0), r = 3.4 + Math.floor(k / 16) * 0.8;
        const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        // (x + z) grows towards the az 45 camera: keep it no nearer the camera than the stack, or well to its side
        const depth = (x - f.x + (z - f.z)) * 0.707, side = Math.abs(x - f.x - (z - f.z)) * 0.707;
        if (depth > 0.6 && side < 3.4) continue;
        // on the terrace's floor (not up the wall behind it), level under it
        if (Math.abs(H(x, z) - fy) > 0.3 || Math.abs(H(x + 0.8, z) - H(x - 0.8, z)) > 0.3 || Math.abs(H(x, z + 0.8) - H(x, z - 0.8)) > 0.3) continue;
        if (kit.free(x, z, 0.9, { path: 0.4, lot: 0.4 })) best = [x, z];
      }
      if (best) {
        const [x, z] = best;
        slagPile(kit.b(x, z), M, at(x, H(x, z), z, 0.5), 0.95, 111);
        kit.collide({ x, z, r: 0.8 });
        kit.drift(x, z, 0.7, { k: 0.7 });
        out.anchors.slag = { x, y: H(x, z), z };
      }
    }
  }

  // ==== the Summit's lookout (y 34): a railing on its crater side, the brass telescope ===============================
  {
    const lo = S.lookout;
    const ox = Math.sin(lo.ry), oz = Math.cos(lo.ry);
    const ax = Math.cos(lo.ry), az = -Math.sin(lo.ry);
    const cands = [];
    for (let k = -2.4; k <= 2.4; k += 0.4) cands.push([lo.x + ox * 0.55 + ax * k, lo.z + oz * 0.55 + az * k, ox, oz]);
    dropRail(cands, { drop: 0.9 });
    const tx = lo.x - ox * 0.35 + ax * 0.9, tz = lo.z - oz * 0.35 + az * 0.9;
    if (kit.free(tx, tz, 0.4, { path: 0.0 }) || kit.gap(tx, tz) > -0.2) {
      telescope(R.get(R.at(tx, tz)), M, at(tx, H(tx, tz), tz, lo.ry));
      kit.collide({ x: tx, z: tz, r: 0.35 });
      kit.pool({ x: tx, z: tz, rx: 0.45, rz: 0.4, lean: 0.15, strength: 0.6 });
      out.anchors.telescope = { x: tx, y: H(tx, tz) + 1.2, z: tz };
    }
  }

  out.rowLamps = rowLamps;
  return out;
}
