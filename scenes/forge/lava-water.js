import * as THREE from 'three';
import { U, HEAT_GLSL, makeVaryingMaterial } from '../../engine/material.js';
import { ramp } from '../../engine/palette.js';
import { hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import { glslUniforms, glslCommon, lightN, stations } from './lava-surface.js';
import './lava-ramps.js';
import './terrain-ramps.js'; // (read only: the rims are cut from the paving's stone, fterrain.stone)

// The quench pools' hot water (the only water in the world) and the hot spring's run past the waterwheel into them:
// one mesh, one shader, after the Monastery's springs (scenes/monastery/water-pools.js): teal, dithered, a milky shelf
// round the rim where the stone lip (terrain's) shelves in, slow drifting milk, bubbles over two vents a pool and a boil
// at the spring's source, flow dashes down the run, rings (ripple), and it steams hard (lava-steam.js). By night a deep
// teal sheet with a faint glow of its own and a faint teal light over each pool.

const TAU = Math.PI * 2;
export const MAX_RIPS = 12;
const MAX_VENTS = 10;

export function buildWater({ ctx, L, H, scene, world, env, engine, steam }) {
  if (!L.POOLS?.length) return null;
  const pools = L.POOLS.map((p, i) => ({ ...p, i, heat: [1, 0.86, 0.93][i] ?? 0.9, place: 'quench' }));
  // (Lowlands) the Ashwood's warm pool at the end of the stream: natural, gentler (no kerb, less steam)
  const SW = L.STREAM;
  if (SW?.pool) pools.push({ name: 'ashwoodPool', x: SW.pool.x, z: SW.pool.z, r: SW.pool.r, y: SW.pool.y, depth: SW.pool.depth, i: pools.length, heat: 0.55, place: 'ashwood', natural: true });
  const N = 64;
  // each pool's shore per angle: out from the middle until the ground stands over the water
  for (const p of pools) {
    p.rs = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const a = (k / N) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      let r = p.r * 0.4;
      while (r < p.r * 1.6 && H(p.x + ca * r, p.z + sa * r) < p.y + 0.004) r += 0.03;
      p.rs[k] = r;
    }
  }
  // the runs: the hot spring's past the waterwheel (quench), the Ashwood's warm stream (a ribbon a little over its
  // bed, its edges tucked under the banks)
  const runs = [];
  if (L.SPRING) runs.push({ place: 'quench', pts: L.SPRING.pts, hw: 0.3, offs: [-0.42, -0.2, 0, 0.2, 0.42] });
  if (SW?.pts?.length > 1) runs.push({ place: 'ashwood', pts: SW.pts, hw: SW.hw ?? 0.55, offs: [-0.78, -0.4, 0, 0.4, 0.78] });
  for (const r of runs) r.st = stations(r.pts, 0.2);
  const ash = SW?.pts?.length > 1 ? streamPlan(L, H, SW, runs.find((r) => r.place === 'ashwood')) : null;
  // one geometry per place, so each is culled on its own
  const geoFor = (place) => {
    const pos = [], aW = [], idx = [];
    const vert = (x, y, z, shore, kind, s, d) => {
      pos.push(x, y, z);
      aW.push(shore, kind, s, d);
      return pos.length / 3 - 1;
    };
    const F = [0, 0.25, 0.5, 0.7, 0.84, 0.93, 1.0];
    for (const p of pools) {
      if (p.place !== place) continue;
      const pk = p.place === 'ashwood' ? 10 : 0;
      const c = vert(p.x, p.y, p.z, 9, pk, p.i, 0);
      const ring = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const rs = p.rs[k];
        const ids = [];
        for (let j = 1; j < F.length; j++) ids.push(vert(p.x + ca * rs * F[j], p.y, p.z + sa * rs * F[j], rs - rs * F[j], pk, p.i, 0));
        ids.push(vert(p.x + ca * (rs + 0.12), p.y, p.z + sa * (rs + 0.12), -0.12, pk, p.i, 0));
        ring.push(ids);
      }
      const R = ring[0].length;
      for (let k = 0; k < N; k++) {
        const A = ring[k], B = ring[(k + 1) % N];
        idx.push(c, B[0], A[0]);
        for (let j = 0; j < R - 1; j++) idx.push(A[j], B[j], A[j + 1], B[j], B[j + 1], A[j + 1]);
      }
    }
    // (look round 2, R2-L3) the Ashwood's stream, its banks, the ford's stepping stones and the pool's stone edge
    if (place === 'ashwood' && ash) {
      ash.emit(vert, idx);
    }
    for (const r of runs) {
      if (r.place !== place || r.place === 'ashwood') continue;
      let prev = null;
      for (const q of r.st) {
        const a = r.pts[q.seg], b = r.pts[q.seg + 1];
        const y = lerp(a[2], b[2], q.t);
        const nx = -q.dz, nz = q.dx;
        const row = [];
        for (const o of r.offs) row.push(vert(q.x + nx * o, y, q.z + nz * o, r.hw - Math.abs(o), 1, q.s, o));
        if (prev) for (let k = 0; k < row.length - 1; k++) idx.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
        prev = row;
      }
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(aW, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  };
  const S = L.SPRING;
  const st = runs.find((r) => r.place === 'quench')?.st || [];
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG(lightN()),
    uniforms: {
      ...U,
      uRampWater: { value: ramp('flava.water') },
      uRampMilk: { value: ramp('flava.milk') },
      uRampNight: { value: ramp('flava.waterNight') },
      uRampStream: { value: ramp('flava.stream') },
      uRampStreamNight: { value: ramp('flava.streamNight') },
      uRampWet: { value: ramp('flava.wetStone') },
      uRampMoss: { value: ramp('flava.moss') },
      uT: { value: 0 },
      uNightK: { value: 0 },
      uRip: { value: Array.from({ length: MAX_RIPS }, () => new THREE.Vector4(0, 0, -99, 0)) },
      uRipCount: { value: 0 },
      uVents: { value: Array.from({ length: MAX_VENTS }, () => new THREE.Vector4()) },
      uVentCount: { value: 0 },
    },
    side: THREE.DoubleSide,
  });
  mat.name = 'lava:water';
  const g = geoFor('quench');
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'lava:water';
  scene.add(mesh);
  const g2 = geoFor('ashwood');
  const mesh2 = g2 ? new THREE.Mesh(g2, mat) : null;
  if (mesh2) {
    mesh2.name = 'lava:waterAshwood';
    scene.add(mesh2);
  }
  const UN = mat.uniforms;
  // the vents: two a pool, and the spring's source (a boil)
  const vents = [];
  for (const p of pools) for (let j = 0; j < (p.natural ? 1 : 2); j++) {
    const a = hash2(p.i, j, 7701) * TAU, d = p.r * (0.15 + 0.3 * hash2(j, p.i, 7703));
    vents.push({ x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, y: p.y, r: 0.42, kind: 0, soft: !!p.natural });
  }
  if (S) vents.push({ x: S.pts[0][0], z: S.pts[0][1], y: S.pts[0][2], r: 0.4, kind: 1 });
  if (SW?.pts?.length) vents.push({ x: SW.pts[0][0], z: SW.pts[0][1], y: SW.pts[0][2], r: 0.45, kind: 1, soft: true });
  vents.slice(0, MAX_VENTS).forEach((v, i) => UN.uVents.value[i].set(v.x, v.z, v.r, v.kind));
  UN.uVentCount.value = Math.min(MAX_VENTS, vents.length);

  // ---- the rims: a kerb of cut stone blocks round each pool ----
  const rim = buildRims(pools.filter((p) => !p.natural), H, N);
  if (rim) scene.add(rim.mesh);

  // ---- steam: hard, off every pool, but in soft columns that rise 2 to 3 m from the vents, thin and drift with the
  // wind (never a flat crest lying on the water); only a few thin wisps off the open water ----
  const srcs = [];
  if (steam) {
    // (look round 2, R2-L5: soft puffs that lift off the water and thin from below, so nothing lies on it as surf)
    for (const p of pools) srcs.push(steam.add({ kind: 'pool', x: p.x, y: p.y + 0.18, z: p.z, r: p.r * 0.75, rate: 0.6 * p.heat * p.r * p.r * 0.5, size: 0.2, life: 0.75, tint: 0.5, cov: 0.45, up: 1.8, soft: true }));
    // the Ashwood's stream steams gently along its length, the hot spring a little more
    const sr = runs.find((r) => r.place === 'ashwood');
    if (sr) srcs.push(steam.add({ kind: 'line', pts: sr.st.filter((_, i) => i % 6 === 0).map((q) => [q.x, (ash ? ash.yAt(q.s) : lerp(sr.pts[q.seg][2], sr.pts[q.seg + 1][2], q.t)) + 0.08, q.z]), rate: 1.8, size: 0.24, life: 0.85, tint: 0.3, cov: 0.5, up: 1.4, soft: true }));
    for (const v of vents) srcs.push(steam.add({ kind: 'point', x: v.x, y: v.y + 0.12, z: v.z, spread: 0.3, rate: (v.kind ? 2.0 : 2.4) * (v.soft ? 0.5 : 1), size: 0.62, life: 1.1, tint: 0.45, cov: 0.6, up: 1.9, soft: true }));
    if (st.length > 2) srcs.push(steam.add({ kind: 'line', pts: st.filter((_, i) => i % 3 === 0).map((q) => [q.x, lerp(S.pts[q.seg][2], S.pts[q.seg + 1][2], q.t), q.z]), rate: 2.4, size: 0.24, life: 0.8, tint: 0.7, cov: 0.8 }));
  }

  // ---- queries, rings ----
  const levelAt = (x, z) => L.waterLevelAt(x, z);
  let ripN = 0;
  let now = 0;
  function ripple(x, z, s = 1) {
    if (levelAt(x, z) === null) return false;
    UN.uRip.value[ripN % MAX_RIPS].set(x, z, now, clamp(s, 0.1, 1.5));
    ripN++;
    UN.uRipCount.value = Math.min(MAX_RIPS, ripN);
    return true;
  }
  function steamAt(x, z) {
    let v = 0;
    for (const p of pools) v = Math.max(v, p.heat * (1 - smoothstep(p.r * 0.85, p.r + 1.4, Math.hypot(x - p.x, z - p.z))));
    return clamp(v);
  }
  // footfalls and the crabs' bathing ring the water
  world.on?.((type, d) => {
    if (type === 'step' && d && Number.isFinite(d.x) && (d.surface === 'water' || levelAt(d.x, d.z) !== null)) ripple(d.x, d.z, 0.7);
  });
  // a faint teal light over each pool by night
  const glows = engine?.addLight ? pools.map((p, i) => engine.addLight({ pos: new THREE.Vector3(p.x, p.y + 0.6, p.z), radius: 2.6 + p.r * 0.5, color: '#5cc4b4', intensity: 0.35, flicker: 0, night: true, seed: 31 + i })) : [];
  if (world.addZone) world.addZone({ kind: 'springs', pos: new THREE.Vector3(29.6, 6.9, -8.8), r: 9, gain: 0.6 });

  return {
    mesh,
    meshAshwood: mesh2,
    rims: rim?.mesh || null,
    pools: pools.map((p) => ({ name: p.name, x: p.x, y: p.y, z: p.z, r: p.r })),
    levelAt,
    ripple,
    steamAt,
    tris: (g.index.count + (g2 ? g2.index.count : 0)) / 3 + (rim?.tris || 0),
    update(dt, t, k) {
      now = t;
      UN.uT.value = t;
      UN.uNightK.value = k.night;
      for (const s of srcs) s.k = 1 + 0.3 * k.night;
      for (const l of glows) l.on = k.night > 0.3;
    },
  };
}

/**
 * The Ashwood's warm stream (look round 2, R2-L3): a ribbon whose width wanders 1 to 2.2 m, a draped bank strip on
 * each side (wet dark stones, mud, moss, its outer edge ragged into the ground), the ford where the track crosses (the
 * water carried over the track, continuous, shallow, with stepping stones standing out of it), wet stones along both
 * banks and a stone edge on one side of the pool. All in the Ashwood's water mesh (no new draw): aW.y is the kind,
 * 10 the pool, 11 + 0.9 * ford the stream's water, 12 a bank, 13 + 0.9 * wet a stone.
 */
function streamPlan(L, H, SW, run) {
  const st = run?.st || [];
  if (st.length < 3) return null;
  const y0At = (q) => lerp(SW.pts[q.seg][2], SW.pts[q.seg + 1][2], q.t);
  const len = st[st.length - 1].s;
  // the width: 1 to 2.2 m, wandering (seeded sines), narrower at the spring
  const hwAt = (s) => {
    const n = 0.5 + 0.3 * Math.sin(s * 0.47 + 1.3) + 0.2 * Math.sin(s * 1.21 + 4.1);
    return (0.5 + 0.6 * clamp(n)) * (0.75 + 0.25 * smoothstep(0, 3, s));
  };
  // the ford: where a path crosses (its half width plus a margin), the water carried over the track
  const rows = st.map((q) => {
    const hw = hwAt(q.s);
    const pa = L.pathAt ? L.pathAt(q.x, q.z) : null;
    const ford = pa ? 1 - smoothstep(pa.w + 0.15, pa.w + 0.9, pa.d) : 0;
    let y = y0At(q);
    if (ford > 0.001) {
      let mh = -Infinity;
      for (const o of [-1, -0.5, 0, 0.5, 1]) mh = Math.max(mh, H(q.x - q.dz * o * hw, q.z + q.dx * o * hw));
      y = Math.max(y, lerp(y, mh + 0.045, ford));
    }
    return { q, hw, ford, y, pa };
  });
  const yAt = (s) => {
    const i = Math.max(0, Math.min(rows.length - 1, Math.round(s / Math.max(1e-3, len / (rows.length - 1)))));
    return rows[i].y;
  };
  const OFF = [-1, -0.62, -0.28, 0, 0.28, 0.62, 1];
  const BANK = [0, 0.3, 0.7];
  // the stones: [x, z, r, top, wet, id]
  const stones = [];
  const rng = (i, k) => hash2(i, k, 7741);
  // stepping stones across the ford, along the track
  let fi = -1;
  rows.forEach((r, i) => { if (r.ford > 0.5 && (fi < 0 || r.ford > rows[fi].ford)) fi = i; });
  if (fi >= 0) {
    const r = rows[fi];
    const P = (L.PATHS || []).find((p) => p.name === r.pa.name);
    let dx = -r.q.dz, dz = r.q.dx;
    if (P && P.pts[r.pa.i + 1]) {
      const a = P.pts[r.pa.i], b = P.pts[r.pa.i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      dx = (b[0] - a[0]) / l; dz = (b[1] - a[1]) / l;
    }
    for (let k = -4; k <= 4; k++) {
      const x = r.q.x + dx * k * 0.5 + (rng(k, 1) - 0.5) * 0.12, z = r.q.z + dz * k * 0.5 + (rng(k, 2) - 0.5) * 0.12;
      // only in the water, never across the whole track's width (the middle of it is the one line of stones)
      const ex = (x - r.q.x) * -r.q.dz + (z - r.q.z) * r.q.dx;
      if (Math.abs(ex) > r.hw + 0.1) continue;
      stones.push([x, z, 0.2 + 0.07 * rng(k, 3), r.y + 0.03 + 0.05 * rng(k, 4), 1, stones.length]);
    }
  }
  // wet stones along both banks, now and then (never on the track)
  {
    let s = 1.2, k = 0;
    while (s < len - 1 && k < 80) {
      const r = rows[Math.min(rows.length - 1, Math.round((s / len) * (rows.length - 1)))];
      const side = rng(k, 5) < 0.5 ? -1 : 1;
      if (r.ford < 0.05) {
        const o = side * (r.hw + (rng(k, 6) - 0.35) * 0.3);
        const x = r.q.x - r.q.dz * o, z = r.q.z + r.q.dx * o;
        const g = Math.max(H(x, z), r.y);
        const rr = 0.12 + 0.18 * rng(k, 7) ** 1.5;
        stones.push([x, z, rr, g + 0.05 + rr * 0.45, Math.abs(o) < r.hw + 0.05 ? 1 : 0.4, stones.length]);
        // a pair now and then
        if (rng(k, 8) < 0.35) {
          const x2 = x + r.q.dx * (rr + 0.12), z2 = z + r.q.dz * (rr + 0.12);
          stones.push([x2, z2, rr * 0.6, Math.max(H(x2, z2), r.y) + 0.04 + rr * 0.25, 0.7, stones.length]);
        }
      }
      s += 0.8 + 1.1 * rng(k, 9);
      k++;
    }
  }
  // the pool: a stone edge along its north-west side
  if (SW.pool) {
    const P = SW.pool;
    const a0 = Math.atan2(-0.8, -0.6) - 1.0, a1 = a0 + 2.1;
    let a = a0, k = 0;
    // (on the pool's real shore: out from its middle until the ground stands over the water)
    const shoreR = (a) => {
      let r = P.r * 0.4;
      while (r < P.r * 1.6 && H(P.x + Math.cos(a) * r, P.z + Math.sin(a) * r) < P.y + 0.004) r += 0.03;
      return r;
    };
    while (a < a1 && k < 40) {
      const rr = 0.2 + 0.14 * rng(k, 11);
      const rad = shoreR(a) - 0.05 + 0.12 * rng(k, 12);
      const x = P.x + Math.cos(a) * rad, z = P.z + Math.sin(a) * rad;
      stones.push([x, z, rr, Math.max(H(x, z), P.y) + 0.08 + rr * 0.5, 0.8, stones.length]);
      a += (rr * 1.7 + 0.05) / Math.max(P.r, rad);
      k++;
    }
  }
  return {
    rows,
    stones,
    yAt,
    fordAt: fi >= 0 ? { x: rows[fi].q.x, z: rows[fi].q.z } : null,
    emit(vert, idx) {
      // the water
      let prev = null;
      for (const r of rows) {
        const { q, hw } = r;
        const nx = -q.dz, nz = q.dx;
        const row = OFF.map((f) => {
          const o = f * (hw + 0.05);
          return vert(q.x + nx * o, r.y, q.z + nz * o, hw - Math.abs(f * hw), 11 + 0.9 * clamp(r.ford), q.s, o);
        });
        if (prev) for (let k = 0; k < row.length - 1; k++) idx.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
        prev = row;
      }
      // the banks: draped on the ground from the water's edge out (over the water's own level at the edge)
      for (const side of [-1, 1]) {
        let pb = null;
        for (const r of rows) {
          const { q, hw } = r;
          const nx = -q.dz * side, nz = q.dx * side;
          const row = BANK.map((b, j) => {
            const o = hw + b;
            const x = q.x + nx * o, z = q.z + nz * o;
            const g = H(x, z);
            const y = (j === 0 ? Math.max(g, r.y) : j === 1 ? Math.max(g, r.y - 0.1) : g) + 0.05;
            return vert(x, y, z, b, 12, q.s, side);
          });
          if (pb) for (let k = 0; k < row.length - 1; k++) idx.push(pb[k], pb[k + 1], row[k], pb[k + 1], row[k + 1], row[k]);
          pb = row;
        }
      }
      // the stones: low irregular hexagonal lumps, bevelled tops
      for (const [x, z, r, top, wet, id] of stones) {
        const g = Math.min(H(x, z), top - 0.08);
        const ring = (rad, y) => {
          const out = [];
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + hash2(id, 13, 7743) * 1.2;
            const rk = rad * (0.82 + 0.3 * hash2(id, k, 7745));
            out.push(vert(x + Math.cos(a) * rk, y, z + Math.sin(a) * rk * 0.85, 0, 13 + 0.9 * wet, id, top));
          }
          return out;
        };
        const c = vert(x, top + 0.01, z, 0, 13 + 0.9 * wet, id, top);
        const r1 = ring(r * 0.7, top), r2 = ring(r, top - Math.min(0.07, r * 0.35)), r3 = ring(r * 1.04, g - 0.06);
        for (let k = 0; k < 6; k++) {
          const k1 = (k + 1) % 6;
          idx.push(c, r1[k1], r1[k]);
          idx.push(r1[k], r1[k1], r2[k], r1[k1], r2[k1], r2[k]);
          idx.push(r2[k], r2[k1], r3[k], r2[k1], r3[k1], r3[k]);
        }
      }
    },
  };
}

/**
 * The pools' rims: cut blocks of the paving's dark stone in a ring on each shore (the shore per angle, rs), mixed
 * sizes, a hair over the ground, their inner faces a little over the water, 2 to 3 tones apart (the vertex colour's
 * light shift), with gaps between them that the outline turns into 1 px joints. One mesh for all three pools.
 */
function buildRims(pools, H, N) {
  const pos = [], col = [];
  const TAU2 = Math.PI * 2;
  const quad = (a, b, c, d, l) => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(v[0], v[1], v[2]);
      col.push(0.5 + l, 0, 0);
    }
  };
  const shoreAt = (p, a) => {
    const f = ((a / TAU2) * N + N * 4) % N;
    const k0 = Math.floor(f), k1 = (k0 + 1) % N, u = f - k0;
    return p.rs[k0] * (1 - u) + p.rs[k1] * u;
  };
  for (const p of pools) {
    const circ = TAU2 * p.r;
    let a = hash2(p.i, 9, 7721) * TAU2;
    const a1 = a + TAU2;
    let n = 0;
    while (a < a1 - 0.05 && n < 80) {
      const h = hash2(p.i, n, 7723), h2 = hash2(n, p.i, 7725);
      const len = 0.34 + 0.26 * h;
      const da = Math.min(len / p.r, a1 - a);
      const gap = 0.035 / p.r;
      const b0 = a + gap * 0.5, b1 = a + da - gap * 0.5;
      // one in fourteen is missing or sunk (an old kerb, not a new one)
      const sunk = h2 < 0.07;
      const depth = 0.3 + 0.16 * hash2(p.i, n, 7727);
      const lift = sunk ? 0.02 : 0.1 + 0.06 * h2;
      const pts = [];
      for (const [aa, side] of [[b0, 0], [b1, 1]]) {
        const rIn = shoreAt(p, aa) - 0.07, rOut = rIn + depth;
        const ca = Math.cos(aa), sa = Math.sin(aa);
        const gi = H(p.x + ca * (rIn + 0.1), p.z + sa * (rIn + 0.1)), go = H(p.x + ca * rOut, p.z + sa * rOut);
        const top = Math.max(gi, go, p.y + 0.05) + lift;
        const bot = Math.min(gi, go, p.y) - 0.3;
        pts[side] = {
          it: [p.x + ca * rIn, top, p.z + sa * rIn], ot: [p.x + ca * rOut, top - 0.02, p.z + sa * rOut],
          ib: [p.x + ca * rIn, bot, p.z + sa * rIn], ob: [p.x + ca * rOut, bot, p.z + sa * rOut],
        };
      }
      const l = (hash2(n, p.i, 7729) - 0.5) * 0.16 - (sunk ? 0.06 : 0);
      const A = pts[0], B = pts[1];
      quad(A.it, B.it, B.ot, A.ot, l + 0.02);          // top
      quad(A.ib, B.ib, B.it, A.it, l - 0.04);          // the inner face, over the water
      quad(B.ob, A.ob, A.ot, B.ot, l);                 // the outer face
      quad(A.ob, A.ib, A.it, A.ot, l - 0.02);          // the ends
      quad(B.ib, B.ob, B.ot, B.it, l - 0.02);
      a += da;
      n++;
    }
    void circ;
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // (the faces are wound either way round: point every normal away from its block's middle side by side)
  const nrm = g.attributes.normal;
  for (let i = 0; i < nrm.count; i += 3) {
    const ax = pos[i * 3], az = pos[i * 3 + 2], bx = pos[i * 3 + 3], bz = pos[i * 3 + 5], cx = pos[i * 3 + 6], cz = pos[i * 3 + 8];
    const ay = pos[i * 3 + 1], by = pos[i * 3 + 4], cy = pos[i * 3 + 7];
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const ll = Math.hypot(nx, ny, nz) || 1;
    nx /= ll; ny /= ll; nz /= ll;
    for (let k = 0; k < 3; k++) nrm.setXYZ(i + k, nx, ny, nz);
  }
  g.computeBoundingSphere();
  const mat = makeVaryingMaterial({ ramp: 'fterrain.stone', grain: 0.5, mottle: 0.5, mottleScale: 2.2, speckle: 0.8, outline: 1, sunK: 0.6, skyK: 0.3, lift: 0.04, flat: true, doubleSide: true, snow: 1, heat: 0.2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'lava:poolRims';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return { mesh, tris: pos.length / 9 };
}

const VERT = /* glsl */ `
in vec4 aW;
out vec3 vWorld;
out vec4 vW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vW = aW;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = (nl) => /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${glslUniforms(nl)}
${HEAT_GLSL}
uniform float uRampWater;
uniform float uRampMilk;
uniform float uRampNight;
uniform float uRampStream;
uniform float uRampStreamNight;
uniform float uRampWet;
uniform float uRampMoss;
uniform float uT;
uniform float uNightK;
uniform vec4 uRip[${MAX_RIPS}];
uniform int uRipCount;
uniform vec4 uVents[${MAX_VENTS}];
uniform int uVentCount;
in vec3 vWorld;
in vec4 vW;
${glslCommon(nl)}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  vec2 P = vWorld.xz;
  float t = uT;
  float apx = 1.0 / max(uPPU, 1.0);
  float shore = vW.x;
  // the kind: 0 a pool, 1 the spring's run; the Ashwood's (look round 2, R2-L3) 10 its pool, 11 + 0.9 * ford its
  // stream, 12 a bank, 13 + 0.9 * wet a stone
  bool ash = vW.y > 9.5;
  float kk = ash ? vW.y - 10.0 : vW.y;
  float fordK = ash && kk > 0.5 && kk < 1.95 ? clamp((kk - 1.0) / 0.9, 0.0, 1.0) : 0.0;
  bool run = kk > 0.5 && kk < 1.95;
  float night = uNightK;
  if (kk > 1.95) {
    // ---- the Ashwood's banks and stones ----
    bool stone = kk > 2.95;
    vec3 Ns = vec3(0.0, 1.0, 0.0);
    if (stone) {
      Ns = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      if (dot(Ns, uCamDir) > 0.0) Ns = -Ns;
    }
    float sh = smoothstep(0.1, 0.9, shadowAt(vWorld, Ns, Ns));
    float litS = max(dot(Ns, uSunDir), 0.0) * sh * uSunAmt;
    vec3 lampC;
    float lampQ = lampsAt(vWorld, Ns, pix, lampC);
    vec3 c;
    if (stone) {
      float wet = clamp((kk - 3.0) / 0.9, 0.0, 1.0);
      float top = vW.w;
      // wet where the water reaches (the lower faces), a warm grey lit top; moss on the dry tops
      float wetH = 1.0 - smoothstep(top - 0.12, top - 0.02, vWorld.y);
      float tv = 1.8 + 3.2 * litS + 0.9 * Ns.y + 0.8 * (iNoise2(P * 9.0 + vW.z) - 0.5) - 1.1 * wet * wetH;
      float rmp = uRampWet;
      if (Ns.y > 0.7 && wet < 0.9 && iNoise2(P * 7.0 + vW.z * 3.1) > 0.58) { rmp = uRampMoss; tv += 0.4; }
      c = pal(rmp, ditherTone(tv, bay, 7.0));
    } else {
      // the bank: wet dark mud and stones by the water, drier out, moss in drifts, its outer edge ragged
      float o = shore;
      float n1 = iNoise2(P * 2.6 + 17.0);
      if (o > 0.38 + 0.3 * n1 - 0.14 * bay) discard;
      float wet = 1.0 - smoothstep(0.06, 0.34, o + (n1 - 0.5) * 0.18);
      // pebbles: small cells, each its own tone, dark gaps between
      vec2 gq = P * 6.5;
      vec2 ci = floor(gq);
      float best = 9.0, second = 9.0, cid = 0.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 cc = ci + vec2(float(i), float(j));
        vec2 pp = cc + 0.2 + 0.6 * iHash22(cc);
        float d = length(gq - pp);
        if (d < best) { second = best; best = d; cid = iHash(cc); } else if (d < second) second = d;
      }
      float gap = step(second - best, 0.12 + 0.1 * wet);
      float tv = 1.6 + 2.6 * litS + 1.4 * (cid - 0.5) - 1.0 * wet - 1.2 * gap + (1.0 - wet) * 0.6;
      float rmp = uRampWet;
      if (wet < 0.6 && iNoise2(P * 3.4 + 5.0) > 0.56 && gap < 0.5) { rmp = uRampMoss; tv += 0.3; }
      c = pal(rmp, ditherTone(tv, bay, 7.0));
    }
    c *= mix(uShadeTint, uSunTint, step(0.2, sh)) + lampC * lampQ * 0.9;
    vec3 vns = normalize((viewMatrix * vec4(Ns, 0.0)).xyz);
    oColor = vec4(c, 0.0);
    oNormal = vec4(vns * 0.5 + 0.5, stone ? 1.0 : 0.0);
    oNormal.a = isleHeatA(stone ? 1.0 : 0.0, 0.0);
    return;
  }
  vec3 N = vec3(0.0, 1.0, 0.0);
  float lit = smoothstep(0.1, 0.9, shadowAt(vWorld, N, N));
  float shade = (1.0 - lit) * step(0.02, uSunAmt);
  vec3 lampC;
  float lampQ = lampsAt(vWorld, N, pix, lampC);
  // depth in steps: a milky shelf round the rim, then a deeper teal middle
  float shelfW = 0.18 + 0.4 * smoothstep(0.3, 0.8, iNoise2(P * 0.8 + 3.0));
  float onShelf = run ? 1.0 : step(shore, shelfW);
  float dd = clamp((shore - shelfW) / 0.9, 0.0, 1.0);
  float tv = run ? 5.0 : onShelf > 0.5 ? 5.2 : 4.2 - 1.6 * dd;
  tv -= shade * 0.9 * (1.0 - night) + (1.0 - smoothstep(1.5 * apx, 3.0 * apx, shore)) * 0.6 + floor(uWeatherGrey * 1.6);
  tv -= (1.0 - onShelf) * step(shore, shelfW + 1.4 * apx) * 1.0; // the drop-off line
  float tone = ditherTone(tv, bay, 7.0);
  // the milk: slow soft patches of the mineral cloud turning in the water
  vec2 sw = vec2(sin(t * 0.05 + P.y * 0.6), cos(t * 0.043 + P.x * 0.6)) * 0.35;
  float milkN = iNoise(vec3((P + sw) * 1.2 + vec2(t * 0.025, -t * 0.018), t * 0.04)) * 0.5 + iNoise(vec3((P - sw) * 3.1, t * 0.07 + 3.0)) * 0.5;
  bool milk = milkN + (bayer4(pix + ivec2(2, 1)) - 0.5) * 0.05 > 0.56 + 0.12 * dd && !run;
  // marks a tone up: rings, bubbles over the vents, the run's flow dashes
  float mark = 0.0, churn = 0.0;
  for (int i = 0; i < ${MAX_RIPS}; i++) {
    if (i >= uRipCount) break;
    vec4 rp = uRip[i];
    float age = t - rp.z;
    if (age < 0.0 || age > 5.0) continue;
    float d = length(P - rp.xy);
    float fw = max(fwidth(d), 1e-4);
    float fade = (1.0 - age / 5.0) * rp.w;
    for (int j = 0; j < 2; j++) {
      float rr = 0.12 + (age - float(j) * 0.9) * 0.3;
      if (rr < 0.08) continue;
      mark = max(mark, step(abs(d - rr), 0.6 * fw + 0.002) * step(bay, fade * 1.3 - float(j) * 0.25));
    }
  }
  for (int i = 0; i < ${MAX_VENTS}; i++) {
    if (i >= uVentCount) break;
    vec4 v = uVents[i];
    float d = length(P - v.xy);
    if (d > v.z * 2.6) continue;
    vec2 gg = P * 4.5 + v.xy * 3.7;
    vec2 cell = floor(gg);
    vec2 loc = fract(gg) - 0.5;
    float h = iHash(cell + v.xy);
    float per = 1.1 + h * 1.8;
    float ph = fract(t / per + h * 7.0);
    vec2 c = (vec2(iHash(cell + 3.1), iHash(cell + 5.7)) - 0.5) * 0.5;
    float rr = length(loc - c) / 4.5;
    float rad = 0.012 + ph * 0.05;
    float on = step(h, 0.4 * (1.0 - smoothstep(v.z * 0.4, v.z * 1.2, d)));
    mark = max(mark, on * step(ph, 0.7) * step(abs(rr - rad), 0.55 * fwidth(rr) + 0.0015));
    churn = max(churn, (1.0 - smoothstep(v.z * (v.w > 0.5 ? 0.3 : 0.12), v.z * (v.w > 0.5 ? 0.6 : 0.3), d)) * step(0.55, iNoise(vec3(P * 7.0, t * 0.9))) * step(bay, 0.6));
  }
  if (run && !ash) {
    float s = vW.z, dl = vW.w;
    float lane = floor(dl / 0.12);
    float lcd = abs(dl - (lane + 0.5) * 0.12);
    float u = s - t * 0.7 * (0.8 + 0.4 * iHash(vec2(lane, 13.1)));
    float per = 0.5 + 0.6 * iHash(vec2(lane, 9.2));
    float inDash = step(fract(u / per) * per, 0.16) * step(0.4, iHash(vec2(lane, floor(u / per))));
    mark = max(mark, step(lcd, 0.55 * max(fwidth(dl), 1e-4)) * inDash);
    churn = max(churn, step(0.7, iNoise(vec3(s * 2.0 - t * 1.4, dl * 9.0, t * 0.5))) * 0.0);
  }
  vec3 col = milk ? pal(uRampMilk, tone) : pal(uRampWater, tone);
  float mt = min(tone + 1.0, 7.0);
  if (mark > 0.5 || churn > 0.5) col = pal(uRampMilk, mt);
  if (ash) {
    // the Ashwood's warm mineral water (look round 2, R2-L3): deep #2e5a5a in its middle to #4a8a86 in the shallows,
    // a milky edge of steam a pixel or two wide, riffles as 1 px pale lines across the flow (thick at the ford)
    float dpx = shore / apx;
    float deep = run ? smoothstep(0.05, 0.4, shore) : smoothstep(0.15, 1.0, shore);
    // (look round 3, R3-L3) a darker band along the bank that stands between the water and the sun (the bank's shade,
    // ragged), and in the pool's deep middle dark patches of sunk stones and weed, so it is no flat swimming pool
    vec2 dPx = dFdx(P), dPy = dFdy(P);
    float sdx = dFdx(shore), sdy = dFdy(shore);
    float det = dPx.x * dPy.y - dPy.x * dPx.y;
    vec2 sg = abs(det) > 1e-9 ? vec2(sdx * dPy.y - sdy * dPx.y, dPx.x * sdy - dPy.x * sdx) / det : vec2(0.0);
    vec2 sunH = normalize(uSunDir.xz + 1e-5);
    float toSun = length(sg) > 1e-4 ? dot(-normalize(sg), sunH) : 0.0;
    float bankW = 0.35 + 0.25 * iNoise2(P * 1.7 + 2.0);
    float bankShade = smoothstep(0.15, 0.55, toSun) * (1.0 - smoothstep(bankW * 0.6, bankW, shore)) * step(0.02, uSunAmt) * (1.0 - night);
    float sunk = run ? 0.0 : smoothstep(0.62, 0.7, iNoise2(P * 1.3 + 9.0)) * deep;
    float stv = 5.1 - 2.6 * deep + 1.3 * fordK - shade * 0.8 * (1.0 - night) - 1.3 * bankShade - 0.9 * sunk + (iNoise2(P * 2.3 + t * 0.05) - 0.5) * 0.8;
    float stone2 = ditherTone(stv, bay, 7.0);
    col = pal(uRampStream, min(stone2, 6.0));
    if (dpx < 1.6 + 1.2 * iNoise2(P * 5.0 + t * 0.3) && bay < 0.75) col = pal(uRampStream, 7.0);
    if (run) {
      float s = vW.z, dl = vW.w;
      float per = mix(1.3, 0.34, fordK);
      float u = s - t * 0.55 + 0.12 * sin(dl * 5.0 + s * 0.6);
      float li = floor(u / per);
      // (each riffle is a short dash a quarter of a metre or so across the flow, at its own place)
      float seg = floor(dl * 4.0 + 9.0 + 3.0 * iHash(vec2(li, 3.7)));
      float on = step(mix(0.72, 0.2, fordK), iHash(vec2(li, seg)));
      float lw = max(fwidth(u), 1e-4);
      if (on > 0.5 && fract(u / per) * per < lw * 1.05) col = pal(uRampStream, 7.0);
    }
    if (mark > 0.5 || churn > 0.5) col = pal(uRampStream, 7.0);
  }
  vec3 tint = mix(uShadeTint, uSunTint, step(0.15, lit * uSunAmt));
  col *= tint + lampC * lampQ * 0.9;
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), uWeatherGrey * 0.35);
  // night: a deep teal sheet a little lighter than the night round it (the warm water glows faintly)
  float glowA = 0.0;
  if (night > 0.001) {
    float nt = 2.6 + (milk ? 0.6 : 0.0) + (onShelf > 0.5 ? 0.5 : -0.6 * dd) + ((mark > 0.5 || churn > 0.5) ? 1.6 : 0.0) + lampQ * 1.6 + (bay - 0.5) * 0.9;
    vec3 nc = pal(ash ? uRampStreamNight : uRampNight, clamp(floor(nt), 0.0, 6.0)) * (vec3(0.95) + lampC * lampQ * 2.2);
    col = mix(col, nc, night);
    glowA = night * (ash ? 0.06 : 0.12) * step(4.0, nt);
  }
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, glowA);
  oNormal = vec4(vn * 0.5 + 0.5, -1.0);
  oNormal.a = isleHeatA(-1.0, 0.25);
}
`;
