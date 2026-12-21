import * as THREE from 'three';
import { U, HEAT_GLSL } from '../../engine/material.js';
import { hexToLinear } from '../../engine/palette.js';
import { vnoise, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';

// The glowing cracks (DESIGN 5): thin seams of orange in the rock and the ash that pulse slowly, brighter at night and
// in the Fire blizzard, and the glowing seams between some of the beds in the rim's cross-section. Each crack is a
// ribbon laid on the drawn ground (L.CRACKS), each seam a ribbon along the wall (terrain-edge.js's bed boundaries); one
// shader for both, one draw each:
//   - across the ribbon: a one-pixel charred lip, then the seam: deep red at its edges, orange inside, a yellow-orange
//     core only at a pulse's peak; at least one art pixel wide at any zoom
//   - along it: a slow wave of brightness travelling down the crack (speed and strength from the lava heat,
//     U.uLavaHeat, and a kick after each eruption, U.uLavaPulse: docs/forge/notes/engine-ready.md), stepped into three
//     levels with an ordered dither so it stays pixel art
//   - by day a dim red seam; at night and in the storm a bright one that feeds the glow (the bloom's rings) and writes
//     a little heat for the shimmer (0.25 at full glow)
// The hammer-slam hook (DESIGN 3): cracks.flare(x, z, r, k) brightens the cracks near a point for a moment.
//
// (Nov 29, look round 1, T4) At night they read as 4 to 8 px saturated orange worms. Now a seam is about 2 art px
// with a one-pixel charred lip (a third of the width it was), its heat steps run from #8a2412 to #e0601e (the old
// yellow core is gone), it is a touch dimmer at night, and only the hottest third of a seam feeds the glow.

const VERT = /* glsl */ `
in vec4 aCrack; // across (-1..1), along (metres), strength (0..1), seed
in vec3 aNrm;
in vec4 aAcross; // the across direction (x, z, unit), the ground's rise per metre across, the width (art px at its widest)
out vec4 vCrack;
out vec3 vWorld;
out vec3 vN;
uniform float uPPU;
void main() {
  vCrack = aCrack;
  // the seam's width is set in art pixels (a fine line at every zoom: about 4 px across with its lip), held between
  // 3 and 14 cm in the world; position is the centreline, each edge pushed out across it and up the ground's slope
  float hw = clamp(aAcross.w / max(uPPU, 1.0), 0.03, 0.14) * aCrack.x;
  vec3 p = position + vec3(aAcross.x * hw, aAcross.z * hw, aAcross.y * hw);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * aNrm);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform float uTime;
uniform float uNight;
uniform float uPPU;
uniform vec2 uPixOrigin;
uniform float uLavaHeat;
uniform float uLavaPulse;
uniform float uStorm;
uniform float uDay;
uniform vec3 uCol[5];
uniform vec4 uFlare[4]; // x, z, r, k: the hammer slam's brightening
in vec4 vCrack;
in vec3 vWorld;
in vec3 vN;
${HEAT_GLSL}
float bayer4(ivec2 p) {
  int i = (p.x & 3) + ((p.y & 3) << 2);
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(b[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float u = abs(vCrack.x);
  float s = vCrack.y;
  float k = vCrack.z;
  // the pulse: a slow wave down the crack, its speed and depth from the lava heat, an eruption's kick on top
  float sp = mix(0.35, 1.3, uLavaHeat);
  float wave = 0.5 + 0.5 * sin(s * 0.55 - uTime * sp + vCrack.w * 6.283);
  wave = wave * wave;
  float breathe = 0.5 + 0.5 * sin(uTime * sp * 0.37 + vCrack.w * 11.0);
  float flare = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 f = uFlare[i];
    if (f.w > 0.0) flare = max(flare, f.w * (1.0 - smoothstep(f.z * 0.4, f.z, length(vWorld.xz - f.xy))));
  }
  // how bright: dim by day, strong at night and in the storm
  float base = mix(0.32, 1.0, max(uNight, uStorm * 0.85)) * mix(0.75, 1.25, uLavaHeat);
  float b = k * base * (0.45 + 0.4 * wave + 0.15 * breathe) + uLavaPulse * 0.45 * k + flare;
  b = clamp(b, 0.0, 1.4);
  // the seam's profile across: the core narrows as it dims; outside it the charred lip
  float coreW = mix(0.5, 0.62, clamp(b, 0.0, 1.0));
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float d = bayer4(pix);
  vec3 col;
  float glow = 0.0;
  if (u > coreW) {
    // the lip: dark, a hint of red near the seam at night
    float lip = smoothstep(1.0, coreW, u);
    col = mix(uCol[0], uCol[1], lip * clamp(b * 0.8, 0.0, 1.0) * step(d, 0.5 + 0.3 * b));
    if (u > 0.98) discard;
  } else {
    // three steps of heat inside the seam (dithered seams between them): red, orange, the yellow-orange core
    float t = clamp(b * (1.0 - u / coreW * 0.55), 0.0, 1.0);
    float lv = t * 3.0 + (d - 0.5) * 0.7;
    if (lv < 1.0) col = uCol[1];
    else if (lv < 2.0) col = uCol[2];
    else if (lv < 2.75) col = uCol[3];
    else col = uCol[4];
    // emissive: brighter than the lit ground at night, a tone over it by day
    col *= mix(1.0, 1.55, clamp(uNight + uStorm * 0.7, 0.0, 1.0)) * mix(0.9, 1.1, t);
    // only the hottest third glows
    glow = clamp(smoothstep(0.62, 0.9, t) * (0.12 + 0.5 * max(uNight, uStorm * 0.8)) + flare * 0.5, 0.0, 0.8) * uDay;
  }
  oColor = vec4(col, glow);
  vec3 vn = normalize((viewMatrix * vec4(normalize(vN), 0.0)).xyz);
  float heat = u < coreW ? 0.25 * clamp(b, 0.0, 1.0) * max(uNight, uStorm) : 0.0;
  oNormal = vec4(vn * 0.5 + 0.5, isleHeatA(0.0, heat));
}
`;

const COLS = ['#1a0f12', '#5a1a10', '#8a2412', '#b8401a', '#e0601e'];

function crackMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uPass: U.uPass, uTime: U.uTime, uNight: U.uNight, uPPU: U.uPPU, uPixOrigin: U.uPixOrigin,
      uLavaHeat: U.uLavaHeat, uLavaPulse: U.uLavaPulse, uHeatOn: U.uHeatOn,
      uStorm: { value: 0 }, uDay: { value: 1 },
      uCol: { value: COLS.map((h) => new THREE.Vector3(...hexToLinear(h))) },
      uFlare: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 0)) },
    },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/**
 * The ground's cracks: a ribbon per crack laid on the drawn ground. heightAt: the mesh's height; normalAt(x, z) -> [nx,
 * ny, nz]. Returns { mesh, tris, segments }.
 */
export function buildGroundCracks(mat, { heightAt = L.height, normalAt = (x, z) => L.normalAt(x, z) } = {}) {
  // (perf, Nov 30) one mesh per 40 m cell (by each crack's middle point), so the camera culls them
  const CELL = 40;
  const cells = new Map();
  const cellOf = (c) => { const m = c.pts[Math.floor(c.pts.length / 2)]; return `${Math.floor(m[0] / CELL)}:${Math.floor(m[1] / CELL)}`; };
  const add = (ci, c) => {
    const k = cellOf(c);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push([ci, c]);
  };
  for (const [ci, c0] of L.CRACKS.entries()) {
    let c = c0;
    if (c.pts.length < 2) continue;
    // (look round 3, R3-T7) the plan lays a crack out from the rivers' banks every 1.7 m, 2 to 5 m long: drawn, a comb
    // of whiskers. Two in three are left out, the rest cut to hairlines (most under a metre, a few to 1.7 m), some with
    // a short branch, so the banks crack unevenly
    if (/^c\d+$/.test(c.name) && L.lavaDist(c.pts[0][0], c.pts[0][1]) < 1.2) {
      const h = hash2(ci, 7, 3301);
      if (h > 0.34) continue;
      const n = Math.min(c.pts.length, h < 0.07 ? 5 : 2 + (Math.floor(h * 97) % 2));
      c = { ...c, pts: c.pts.slice(0, n), w: c.w * 0.8, glow: c.glow * 0.85 };
      if (h < 0.16 && c.pts.length >= 2) {
        const [x0, z0] = c.pts[0], [x1, z1] = c.pts[1];
        const a = Math.atan2(z1 - z0, x1 - x0) + (h < 0.08 ? 0.6 : -0.6);
        add(ci, { ...c, name: `${c.name}_br`, pts: [[x1, z1], [x1 + Math.cos(a) * 0.3, z1 + Math.sin(a) * 0.3], [x1 + Math.cos(a + 0.2) * 0.55, z1 + Math.sin(a + 0.2) * 0.55]] });
      }
    }
    for (const piece of fracture(ci, c)) add(ci, piece);
  }
  const group = new THREE.Group();
  group.name = 'terrain:cracks';
  let tris = 0, segs = 0;
  for (const [key, list] of cells) {
    const r = crackCellMesh(mat, list, heightAt, normalAt);
    r.mesh.name = `terrain:cracks:${key}`;
    group.add(r.mesh);
    tris += r.tris;
    segs += r.segments;
  }
  return { mesh: group, tris, segments: segs };
}
/**
 * (look round 4, R4-T5) a crack on open ground read as a red stick lying on the ash: straight, single, one even red.
 * Drawn, each is now kinked (its points pushed a hand's width from side to side), broken into two or three runs with
 * a dead gap between them, each run stepped a little sideways (en echelon, as ground splits), about half throw a short
 * branch off a kink, and the runs differ in heat (the one nearest the crack's root the hottest). The plan (L.CRACKS)
 * is untouched: the hammer's flare and the eggs read it as before. Returns the pieces to draw.
 */
function fracture(ci, c) {
  const P = c.pts, n = P.length;
  if (n < 3) return [c];
  const egg = L.SITES.eggMarshmallow;
  const whole = n < 6 || (egg && P.some(([x, z]) => Math.hypot(x - egg.x, z - egg.z) < 1.4));
  // kinks: every inner point off the line, alternating with a little chance
  const K = P.map(([x, z], i) => {
    if (i === 0 || i === n - 1) return [x, z];
    const [ax, az] = P[i - 1], [bx, bz] = P[i + 1];
    const tl = Math.hypot(bx - ax, bz - az) || 1;
    const off = (hash2(i, ci, 4401) - 0.5) * 0.24 + (i % 2 ? 0.05 : -0.05);
    return [x - ((bz - az) / tl) * off, z + ((bx - ax) / tl) * off];
  });
  if (whole) return [{ ...c, pts: K }];
  const cuts = n >= 12 ? 2 : 1;
  const b1 = Math.round(n * (cuts === 2 ? 0.26 + 0.14 * hash2(ci, 1, 4403) : 0.38 + 0.24 * hash2(ci, 1, 4403)));
  const b2 = cuts === 2 ? Math.round(n * (0.62 + 0.14 * hash2(ci, 2, 4403))) : n;
  const runs = [[0, b1], [b1 + 1, b2], [b2 + 1, n]].filter(([a, b]) => b - a >= 2);
  const out = [];
  runs.forEach(([a, b], r) => {
    // each run after the first steps sideways, one way then the other
    const [ax, az] = K[a], [bx, bz] = K[b - 1];
    const tl = Math.hypot(bx - ax, bz - az) || 1;
    const sh = r === 0 ? 0 : (r % 2 ? 1 : -1) * (0.14 + 0.1 * hash2(ci, r, 4405));
    const pts = K.slice(a, b).map(([x, z]) => [x - ((bz - az) / tl) * sh, z + ((bx - ax) / tl) * sh]);
    const glow = Math.min(1, c.glow * (r === 0 ? 1.1 : 0.62 + 0.4 * hash2(ci, r, 4407)));
    out.push({ ...c, name: r ? `${c.name}_f${r}` : c.name, pts, glow, w: c.w * (r === 0 ? 1 : 0.85) });
    // a short branch off a kink near the run's middle, on about half the runs that are long enough
    if (pts.length >= 5 && hash2(ci, r, 4409) < 0.5) {
      const m = Math.floor(pts.length * (0.35 + 0.3 * hash2(ci, r, 4411)));
      const [mx, mz] = pts[m], [px, pz] = pts[m - 1];
      const ang = Math.atan2(mz - pz, mx - px) + (hash2(ci, r, 4413) < 0.5 ? 0.6 : -0.6);
      const ln = 0.32 + 0.4 * hash2(ci, r, 4415);
      out.push({ ...c, name: `${c.name}_b${r}`, w: c.w * 0.8, glow: glow * 0.8, pts: [[mx, mz], [mx + Math.cos(ang) * ln * 0.5, mz + Math.sin(ang) * ln * 0.5], [mx + Math.cos(ang + 0.25) * ln, mz + Math.sin(ang + 0.25) * ln]] });
    }
  });
  return out.length ? out : [{ ...c, pts: K }];
}
function crackCellMesh(mat, list, heightAt, normalAt) {
  const pos = [], att = [], nrm = [], idx = [], acr = [];
  let segs = 0;
  for (const [ci, c] of list) {
    const P = c.pts;
    if (P.length < 2) continue;
    // resample finer (0.21 m) so the ribbon follows the ground
    const fine = [];
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.21));
      for (let k = 0; k < n; k++) fine.push([ax + (bx - ax) * (k / n), az + (bz - az) * (k / n)]);
    }
    fine.push(P[P.length - 1]);
    const seed = hash2(ci, 3, 1301);
    let s = 0;
    const total = fine.length;
    const base = pos.length / 3;
    for (let i = 0; i < total; i++) {
      const [x, z] = fine[i];
      if (i > 0) s += Math.hypot(x - fine[i - 1][0], z - fine[i - 1][1]);
      const a = fine[Math.max(0, i - 1)], b = fine[Math.min(total - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      // the seam's width: wider in the middle of the crack, tapering at both ends, breathing along it
      // a steady width in art pixels with a little jitter (a lens-shaped bulge reads as a leaf, not a crack), pinched
      // at the very ends; the ground's rise across it so the widened edges stay on the slope
      const end = Math.min(i, total - 1 - i);
      const taper = smoothstep(0, 2.5, end);
      const wpx = (1.45 + 0.35 * vnoise(s * 1.7 + seed * 9, 2, 1303) + (c.w - 0.07) * 6) * (0.6 + 0.4 * taper);
      const n = normalAt(x, z);
      const ax = -tz, az = tx;
      const rise = (heightAt(x + ax * 0.2, z + az * 0.2) - heightAt(x - ax * 0.2, z - az * 0.2)) / 0.4;
      const y = heightAt(x, z) + 0.025;
      for (const side of [-1, 1]) {
        pos.push(x, y, z);
        att.push(side, s, c.glow * (0.55 + 0.45 * taper), seed);
        nrm.push(n[0], n[1], n[2]);
        acr.push(ax, az, rise, wpx);
      }
      if (i > 0) {
        const v = base + i * 2;
        idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
        segs++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCrack', new THREE.Float32BufferAttribute(att, 4));
  g.setAttribute('aNrm', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aAcross', new THREE.Float32BufferAttribute(acr, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = true;
  return { mesh, tris: idx.length / 3, segments: segs };
}

/**
 * The rim's glowing seams: along some of the bed boundaries in the wall (wall.seams), in broken lengths. Returns
 * { mesh, tris }.
 */
export function buildRimSeams(mat, wall) {
  const N = wall.cols.length;
  // group the boundary samples by bed (lay) and column
  const byLay = new Map();
  for (const sm of wall.seams) {
    if (hash2(sm.lay, 17, 1311) > 0.42) continue; // about two beds in five glow
    if (!byLay.has(sm.lay)) byLay.set(sm.lay, new Map());
    const m = byLay.get(sm.lay);
    if (!m.has(sm.i) || m.get(sm.i).d > sm.d) m.set(sm.i, sm);
  }
  const pos = [], att = [], nrm = [], idx = [], acr = [];
  for (const [lay, m] of byLay) {
    // runs of neighbouring columns (the wall's samples are every third column at most), broken by a mask round the rim
    const cols = [...m.keys()].sort((a, b) => a - b);
    let run = [];
    const flush = () => {
      if (run.length >= 3) {
        const seed = hash2(lay, run[0], 1313);
        const base = pos.length / 3;
        let s = 0;
        run.forEach((sm, i) => {
          if (i > 0) s += Math.hypot(sm.x - run[i - 1].x, sm.z - run[i - 1].z);
          const c = wall.cols[sm.i];
          const taper = smoothstep(0, 3, Math.min(i, run.length - 1 - i));
          const wpx = (1.8 + 0.8 * vnoise(s * 1.3 + seed * 7, 1, 1315)) * (0.55 + 0.45 * taper);
          for (const side of [-1, 1]) {
            pos.push(sm.x + c.nx * 0.05, sm.y, sm.z + c.nz * 0.05);
            att.push(side, s, 0.85 * (0.5 + 0.5 * taper), seed);
            nrm.push(c.nx, 0, c.nz);
            acr.push(0, 0, 1, wpx); // across is straight up the wall
          }
          if (i > 0) {
            const v = base + i * 2;
            idx.push(v - 2, v, v - 1, v - 1, v, v + 1);
          }
        });
      }
      run = [];
    };
    for (const i of cols) {
      const sm = m.get(i);
      const lastI = run.length ? run[run.length - 1].i : -99;
      const masked = vnoise((sm.a / (Math.PI * 2)) * 40 + lay * 3.1, lay, 1317) < 0.42;
      if (masked || (run.length && (i - lastI > 4 || Math.abs(sm.y - run[run.length - 1].y) > 0.6))) flush();
      if (!masked) run.push(sm);
    }
    flush();
  }
  void N;
  // (perf, Nov 30) split into about 12 pieces by where each run lies, so the camera culls them
  const mesh = new THREE.Group();
  mesh.name = 'terrain:rimSeams';
  const SECT = 12, byS = new Map();
  for (let t = 0; t < idx.length; t += 6) {
    const v = idx[t];
    const a = Math.atan2(pos[v * 3 + 2] - L.CENTRE.z, pos[v * 3] - L.CENTRE.x);
    const k = Math.floor(((a / (Math.PI * 2)) + 1) % 1 * SECT);
    if (!byS.has(k)) byS.set(k, []);
    byS.get(k).push(...idx.slice(t, t + 6));
  }
  for (const [k, ix] of byS) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCrack', new THREE.Float32BufferAttribute(att, 4));
    g.setAttribute('aNrm', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('aAcross', new THREE.Float32BufferAttribute(acr, 4));
    g.setIndex(ix);
    // the bounds of this piece's own vertices
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const v of ix) box.expandByPoint(p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]));
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mat);
    m.name = `terrain:rimSeams:${k}`;
    mesh.add(m);
  }
  return { mesh, tris: idx.length / 3 };
}

/**
 * Everything glowing in the terrain. Returns { group, tris, update(dt, env), flare(x, z, r, k), material }.
 */
export function buildCracks(ctx, { heightAt, normalAt, wall }) {
  const mat = crackMaterial();
  const group = new THREE.Group();
  group.name = 'terrain:glow';
  const ground = buildGroundCracks(mat, { heightAt, normalAt });
  group.add(ground.mesh);
  let tris = ground.tris;
  if (wall) {
    const seams = buildRimSeams(mat, wall);
    group.add(seams.mesh);
    tris += seams.tris;
  }
  const flares = [];
  const F = mat.uniforms.uFlare.value;
  return {
    group,
    tris,
    material: mat,
    /** a hammer slam (or anything) brightens the cracks within r of (x, z) by k, fading over `life` seconds */
    flare(x, z, r = 4, k = 1, life = 1.4) {
      flares.push({ x, z, r, k, life, t: 0 });
      if (flares.length > 4) flares.shift();
    },
    update(dt, env) {
      const st = env?.stormy ?? 0;
      mat.uniforms.uStorm.value = st;
      for (let i = flares.length - 1; i >= 0; i--) {
        const f = flares[i];
        f.t += dt;
        if (f.t > f.life) flares.splice(i, 1);
      }
      for (let i = 0; i < 4; i++) {
        const f = flares[i];
        if (f) F[i].set(f.x, f.z, f.r, f.k * (1 - smoothstep(f.life * 0.25, f.life, f.t)) * smoothstep(0, 0.08, f.t));
        else F[i].w = 0;
      }
    },
  };
}

export { clamp, lerp };
