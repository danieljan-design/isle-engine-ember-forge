import * as THREE from 'three';
import { instances } from '../../engine/geo.js';
import { Rng, hash2, lerp } from '../../engine/noise.js';
import * as L from './layout.js';
import { cellInstances } from './terrain-lowlands.js';

// Cut stone stairs (the plan's TREADS: every route segment steeper than L.STAIR_GRADE) and the low walls beside them
// where they climb. Each tread is a chunky block of worn dark stone standing on the ramp the plan graded under it, its
// top at the tread's walking height, the nose rounded by feet; the walls are rough blocks of mixed length whose tops
// follow the flight's pitch.
//
// (Nov 29, look round 1) T7: the walls read as white picket fences (pale upright slabs): now they are rough basalt
// (fterrain.stairWall), never paler than the treads, their tops wander, a block in seven is missing. T5: the
// causeway out to the tortoise's islet read as a pink plastic tray: now it is built, a kerb of big dark basalt blocks
// along both edges down to the lava (the deck between is the ground's paving, worn pale only down the middle), and the
// islet is ringed with rough blocks of the same stone (planCauseway / buildCauseway).

/** a tread block: top at y 0, 1 m wide (x), 1 m deep (z, +z up the flight), 1 m tall, its corners a little uneven */
function treadGeo(seed) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 2).translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // a worn dip down the middle of the top (feet), a rounded nose, corners that wobble so no two blocks match
    let dy = 0, dz = 0;
    if (y > -0.01) {
      if (z < -0.49) { dy = -0.05; dz = 0.035; }
      if (Math.abs(x) < 0.2) dy -= 0.018;
    }
    const j = hash2(Math.round(x * 6) + seed, Math.round(z * 4) - seed, 1101 + seed) - 0.5;
    p.setXYZ(i, x * (1 + j * 0.04), y + (y > -0.01 ? j * 0.03 + dy : 0), z + dz);
  }
  g.computeVertexNormals();
  return g;
}

/** a wall block: a rough cut stone, 1 m long (x), its top at y 0 and 1 m deep below it, 1 m thick (z), bevelled */
export function wallBlockGeo(seed) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 2).translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (a) => hash2(Math.round(x * 6) + a * 13 + seed, Math.round(y * 6) * 7 + Math.round(z * 6), 1141 + a) - 0.5;
    let nx = x + k(1) * 0.05, ny = y + k(2) * 0.04, nz = z + k(3) * 0.06;
    if (y > -0.01) {
      if (Math.abs(x) > 0.45) { nx *= 0.94; ny -= 0.06; }
      if (Math.abs(z) > 0.45) { nz *= 0.88; ny -= 0.05; }
    }
    p.setXYZ(i, nx, ny, nz);
  }
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

/**
 * Plan the stair meshes: treads, and low walls of rough blocks along each flight's side where the ground falls away
 * beside it. Returns { treads, walls, wallSegs: [{ a, b }] (for colliders) }
 */
export function planStairs(seed = 91) {
  const rng = new Rng(seed);
  const treads = [];
  const walls = [];
  const wallSegs = [];
  for (const f of L.STAIRS) {
    for (const t of f.treads) {
      const depth = t.rise + 0.3 + rng.float(0, 0.1);
      treads.push({ x: t.x, y: t.y, z: t.z, ry: t.ry, s: [t.hw * 2, depth, t.hd * 2 + 0.03], light: rng.float(-0.06, 0.05), flight: f.name });
    }
    const dx = Math.sin(f.ry), dz = Math.cos(f.ry); // up the flight
    for (const side of [-1, 1]) {
      const px = dz * side, pz = -dx * side; // across the flight
      const off = f.w + 0.34;
      let run = [];
      const flush = () => {
        if (run.length >= 3) {
          wallSegs.push({ a: run[0], b: run[run.length - 1], side });
          const a = run[0], b = run[run.length - 1];
          const len = Math.hypot(b.x - a.x, b.z - a.z) + 0.4;
          const ux = (b.x - a.x) / Math.max(1e-6, len - 0.4), uz = (b.z - a.z) / Math.max(1e-6, len - 0.4);
          const yAt = (s) => lerp(a.y, b.y, Math.min(1, Math.max(0, (s - 0.2) / Math.max(1e-6, len - 0.4))));
          let s = 0;
          while (s < len - 0.15) {
            const l = Math.min(len - s, rng.next() < 0.45 ? rng.float(0.45, 0.72) : rng.float(0.8, 1.1));
            const cs = s + l / 2;
            // a block in seven missing (never the first or the last of a run)
            if (s > 0.3 && s + l < len - 0.3 && rng.next() < 0.14) { s += l; continue; }
            const x = a.x - ux * 0.2 + ux * cs + px * rng.float(-0.03, 0.03), z = a.z - uz * 0.2 + uz * cs + pz * rng.float(-0.03, 0.03);
            const top = yAt(cs) - 0.06 + rng.float(-0.12, 0.05);
            const ground = Math.min(L.height(x, z), L.height(x + px * 0.3, z + pz * 0.3));
            const hgt = Math.max(0.5, top - ground + 0.35);
            const ry = Math.atan2(-uz, ux);
            const climb = Math.atan2(b.y - a.y, len - 0.4);
            walls.push({ x, y: top, z, ry: ry + rng.float(-0.08, 0.08), rz: climb + rng.float(-0.04, 0.04), s: [l - 0.04, hgt, rng.float(0.36, 0.55)], light: rng.float(-0.1, 0.02), k: rng.int(0, 1) });
            s += l;
          }
        }
        run = [];
      };
      const P = L.PATHS.find((p) => p.name === f.path);
      const nearOther = (x, z) => {
        for (let i = 0; i < P.pts.length - 1; i++) {
          if (i === f.seg) continue;
          if (L.nearestOnPolyline([P.pts[i], P.pts[i + 1]], x, z).d < P.w + 0.75) return true;
        }
        // never inside a building lot (the house's own wall is the stair's side there)
        return L.buildingAt(x, z, 0.3) !== null;
      };
      for (const t of f.treads) {
        const wx = t.x + px * off, wz = t.z + pz * off;
        const g = L.height(wx + px * 0.9, wz + pz * 0.9);
        const drop = t.y - g;
        if (drop > 0.22 && L.edgeDist(wx, wz) > 1 && !nearOther(wx, wz)) {
          run.push({ x: wx, y: t.y + 0.42, z: wz, ry: f.ry + Math.PI / 2 });
        } else flush();
      }
      flush();
    }
  }
  return { treads, walls, wallSegs };
}

/** the stair meshes: one instanced draw for the treads, two for the wall blocks */
export function buildStairs(plan, M) {
  const g = new THREE.Group();
  g.name = 'terrain:stairs';
  if (plan.treads.length) g.add(cellInstances(treadGeo(3), M.stair, plan.treads, { name: 'terrain:treads' }, 60));
  for (const k of [0, 1]) {
    const items = plan.walls.filter((w) => w.k === k);
    if (items.length) g.add(cellInstances(wallBlockGeo(7 + k * 5), M.stairWall, items, { name: `terrain:stairWalls${k}` }, 60));
  }
  return g;
}

/**
 * The causeway's kerbs and the islet's rough edge (look round 1, T5). Returns { kerbs: [{ x, y, z, ry, s, light }],
 * edge: [...] } (instances of wallBlockGeo: top at y, s = [length, depth below the top, thickness]).
 */
export function planCauseway(seed = 97) {
  const rng = new Rng(seed);
  const C = L.LAVA.causeway, I = L.LAVA.islet;
  const kerbs = [], edge = [];
  const pts = C.pts;
  const lavaY = L.LAVA.lake.y;
  const isletD = (x, z) => Math.hypot(x - I.x, (z - I.z) / 0.85) / I.r;
  // along both edges: blocks 0.5 to 0.7 m long (a big one now and then), their outer face at the deck's edge, down to
  // under the lava; they stop where the islet begins and a little short of the shore
  const len = L.polylineLength(pts);
  for (const side of [-1, 1]) {
    let s = 0.5;
    while (s < len) {
      const l = rng.next() < 0.2 ? rng.float(0.75, 0.9) : rng.float(0.5, 0.7);
      const cs = s + l / 2;
      if (cs > len - 0.2) break;
      const p0 = L.pointAlong(pts, Math.max(0, cs - 0.05)), p1 = L.pointAlong(pts, Math.min(len, cs + 0.05));
      let tx = p1[0] - p0[0], tz = p1[1] - p0[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const nx = -tz * side, nz = tx * side;
      const th = rng.float(0.42, 0.56);
      const p = L.pointAlong(pts, cs);
      const off = C.hw - th / 2 + 0.06;
      const x = p[0] + nx * off, z = p[1] + nz * off;
      if (isletD(x, z) < 1.05) { s += l; continue; }
      if (L.lakeDist(x, z) > 1.04) { s += l; continue; }
      const top = C.y + 0.07 + rng.float(-0.03, 0.03);
      kerbs.push({ x, y: top, z, ry: Math.atan2(-tz, tx) + rng.float(-0.04, 0.04), s: [l - 0.045, top - (lavaY - 0.35), th], light: rng.float(-0.12, -0.02) });
      s += l;
    }
  }
  // the islet's rim: rough blocks round its edge (none where the causeway joins it), half in the lava
  const join = Math.atan2(pts[pts.length - 1][1] - I.z, pts[pts.length - 1][0] - I.x);
  const n = 15;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rng.float(-0.12, 0.12);
    let da = Math.abs(a - join) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    if (da < 0.55) continue;
    const r = I.r * rng.float(0.9, 1.02);
    const x = I.x + Math.cos(a) * r, z = I.z + Math.sin(a) * r * 0.85;
    const l = rng.float(0.5, 0.95);
    const top = I.y + rng.float(-0.12, 0.06);
    edge.push({ x, y: top, z, ry: -a + Math.PI / 2 + rng.float(-0.4, 0.4), s: [l, top - (lavaY - 0.35), rng.float(0.45, 0.7)], light: rng.float(-0.08, 0.04) });
  }
  return { kerbs, edge };
}

/** the causeway's kerbs and the islet's edge: two instanced draws */
export function buildCauseway(plan, M) {
  const g = new THREE.Group();
  g.name = 'terrain:causeway';
  if (plan.kerbs.length) g.add(instances(wallBlockGeo(17), M.stairWall, plan.kerbs, { name: 'terrain:causewayKerbs' }));
  if (plan.edge.length) g.add(instances(wallBlockGeo(23), M.stairWall, plan.edge, { name: 'terrain:isletEdge' }));
  return g;
}
