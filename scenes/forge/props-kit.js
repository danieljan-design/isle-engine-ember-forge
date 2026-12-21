import { groundFor } from '../../engine/ground.js';
import { instances, blob } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';

// The props' placing kit (Ember Forge): heights (the terrain's drawn mesh when it is there), the region builders,
// colliders, contact pools, drifts of ash at the feet of things (the Monastery's snow drifts, in ash: the town has
// stood cold for years), and the clearances (paths, stairs, lots, lava and the story's sites kept clear). One per build.

// the prevailing wind (env's forge profile, windDir -0.62 rad: towards the north-east); drifts tail downwind
const WIND = { x: Math.cos(-0.62), z: Math.sin(-0.62), ry: 0.62 };

export function makeKit(ctx, M, R) {
  const { world, layout: L } = ctx;
  const pools = groundFor(ctx);
  const drifts = [];
  const rng = new Rng(4713);
  const Hg = ctx.modules?.terrain?.heightAt || L.height;
  const colliders = [];
  const kit = {
    L, M, R, WIND, colliders,
    /** the ground as drawn (terrain's mesh), else the plan's */
    H: (x, z) => Hg(x, z),
    /** the region builder for a point */
    b: (x, z) => R.get(R.at(x, z)),
    collide(c) {
      colliders.push(c);
      return world.addCollider(c);
    },
    pool(o) {
      return pools.add(o);
    },
    /** metres from (x, z) to the nearest path's edge (negative on a path) */
    gap(x, z) {
      const p = L.pathAt(x, z);
      return p.d - p.w;
    },
    /** nudge (x, z) away from the nearest path until it is at least `clear` metres off its edge */
    clear(x, z, clear = 1) {
      for (let i = 0; i < 16; i++) {
        const p = L.pathAt(x, z);
        const g = p.d - p.w;
        if (g >= clear) break;
        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
        x += (dx / d) * (clear - g + 0.02);
        z += (dz / d) * (clear - g + 0.02);
      }
      return [x, z];
    },
    /**
     * is (x, z) free for a free-standing prop of radius r: off the paths and stairs by `path` m, off the lots (unless
     * `lots` is false), off lava, the pools and the story's sites (the plan's reserved() minus its path and lot terms,
     * which this checks itself with its own margins)
     */
    free(x, z, r = 0.4, o = {}) {
      const path = o.path ?? 0.6;
      if (L.edgeDist(x, z) < 1.2 + r) return false;
      const p = L.pathAt(x, z);
      if (p.d - p.w < path + r) return false;
      if (L.stairAt(x, z) !== null) return false;
      if (o.lots !== false && L.buildingAt(x, z, r + (o.lot ?? 0.25))) return false;
      if (L.lavaDist(x, z) < 0.7 + r) return false;
      if (L.lakeDist(x, z) < 1.08) return false;
      if (L.poolAt(x, z).d < 1.25) return false;
      if (L.bridgeAt(x, z) !== null) return false;
      const S = L.SITES;
      for (const k of ['forge1Anvil', 'forge2Anvil', 'forge3Anvil', 'forge4Anvil', 'forge5Anvil', 'eggSnowman', 'eggMitten', 'eggMarshmallow', 'eggCrater', 'eggDuck', 'eggDream', 'eggSauna', 'eggLantern', 'catStart', 'ghost', 'greatAnvil', 'hoist', 'tortoiseRest']) {
        const s = S[k];
        if (s && Math.hypot(x - s.x, z - s.z) < 1.4 + r) return false;
      }
      for (const m of L.MURALS) if (Math.hypot(x - m.x, z - m.z) < 1.3 + r) return false;
      if (Math.hypot(x - S.brazier.x, z - S.brazier.z) < 1.9 + r && !o.brazier) return false;
      return true;
    },
    /**
     * a drift of ash at the foot of something of radius r at (x, z): a long tail downwind and a small heap on the
     * windward side, never on a stair, lava or water. o: { k (size), lee (false: no tail), side (false: none) }
     */
    drift(x, z, r = 0.4, o = {}) {
      const k = o.k ?? 1;
      const put = (px, pz, sx, sy, sz, ry) => {
        if (L.stairAt(px, pz) !== null) return;
        if (!o.onPath && kit.gap(px, pz) < 0.1 + sx * 0.35) return;
        if (L.lavaDist(px, pz) < 0.5 || L.waterDepthAt(px, pz) > 0.01 || L.poolAt(px, pz).d < 1.2) return;
        drifts.push({ x: px, y: kit.H(px, pz) - sy * 0.25, z: pz, ry, s: [sx, sy, sz], light: rng.float(-0.05, 0.04) });
      };
      if (o.lee !== false) {
        const sx = (0.42 + r * 0.8) * k;
        const d = r * 0.6 + sx * 0.72;
        put(x + WIND.x * d, z + WIND.z * d, sx, (0.08 + r * 0.12) * k, (0.24 + r * 0.5) * k, WIND.ry + rng.float(-0.18, 0.18));
      }
      if (o.side !== false) {
        const sx = (0.2 + r * 0.3) * k;
        const d = r * 0.6 + sx * 0.6;
        put(x - WIND.x * d + rng.float(-0.08, 0.08), z - WIND.z * d + rng.float(-0.08, 0.08), sx, (0.06 + r * 0.08) * k, (0.26 + r * 0.5) * k, WIND.ry + Math.PI + rng.float(-0.3, 0.3));
      }
    },
    /** a free-standing heap of ash (swept into a corner, blown against a wall): r metres */
    heap(x, z, r = 0.5, flat = 0.45) {
      drifts.push({ x, y: kit.H(x, z) - r * 0.1, z, ry: rng.float(0, 3), s: [r, r * flat, r * 0.85], light: rng.float(-0.04, 0.04) });
    },
    buildDrifts(scene) {
      if (!drifts.length) return null;
      // a wind-tail: a blob whose -x end (against the thing) stands tallest and whose +x end thins out downwind
      const geo = blob(1, { detail: 2, lump: 0.16, seed: 5, squash: 1 });
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        const t = (x + 1) / 2;
        p.setY(i, Math.max(y, -0.15) * (1 - 0.72 * t * t));
      }
      geo.computeVertexNormals();
      const m = instances(geo, M.drift, drifts, { name: 'fprops:drifts', castShadow: false });
      scene.add(m);
      return m;
    },
    get driftCount() {
      return drifts.length;
    },
  };
  return kit;
}

export const DRIFT_WIND = WIND;
