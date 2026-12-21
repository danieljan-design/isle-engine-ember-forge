import * as THREE from 'three';
import { U, HEAT_GLSL, makeMaterial } from '../../engine/material.js';
import { ramp } from '../../engine/palette.js';
import { Rng, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import { glslUniforms, glslCommon, lightN } from './lava-surface.js';
import './lava-ramps.js';

// The three lava falls (docs/forge/lava.md):
//   main       the gate river off the south-east rim: a glowing column down the rim's beds, then falling free into
//              the cloud sea, a cloud of steam where it meets the clouds (the sky glows the sea under it), light on
//              the underside
//   northWest  the outer chute off the north-west rim, the same, longer and narrower
//   gully      out of the old lava tube in the north-west inner wall: a dark mouth with a glowing throat, a tongue of
//              lava over its lip and down the cliff into the gully's pool, sparks and steam where it lands
// One material for all three (kind in the attributes): ropes of molten lava running down, dark skins of crust carried
// with them, a cooler edge, breaking into strands and drops as it falls free.

const BOTTOM = -51.5; // the cloud sea's billows (sky-clouds.js: floor -58, tops about -51.5)
const GEO = 1.4; // the rim falls' sheet width over the column's own (the column swells, tears and glows inside it)
// (look round 2, R2-L2) the north-west fall's sheet is wider still: from afar its column swells and pinches hard and
// tears into strands that fan apart, and the wind carries it off in a curve as it falls (DRIFT m sideways at the foot)
const GEO_NW = 2.2;
const DRIFT_NW = 11;
// (look round 3, R3-L2) the harbour's rim fall takes the same treatment (it read as a pipe from afar): the wide
// sheet, the hard swell and pinch in its own rhythm, a drift of its own, the strands at its foot
const DRIFT_HB = 7.5;

/** a curtain off the rim at the river's lip: { geometry, grid (positions per column), rows, nc, len, bottom } */
function rimCurtain(L, T, H, lip, spec) {
  // (Lowlands) the main fall hangs from the heart's own edge and pours down its slope into the lagoon: its ring is the
  // heart's and the ground (H) keeps it clear; the others hang from the land's rim and its wall (T.rim.offsetAt)
  const heart = spec.ring === 'heart';
  const ptAt = heart ? L.heartPoint : L.rimPoint, nAt = heart ? L.heartNormal : L.rimNormal;
  const C = L.CENTRE;
  const a0 = Math.atan2(lip.z - C.z, lip.x - C.x);
  const r0 = Math.hypot(lip.x - C.x, lip.z - C.z);
  // the sheet is drawn wider than the column (GEO): the column swells and pinches inside it, and by night a dithered
  // glow shows round it
  const geo = spec.geo ?? GEO;
  const w = spec.w * geo;
  const drift = spec.drift ?? 0;
  const nc = Math.max(6, Math.ceil(w / 0.16) + 1);
  const top = lip.y;
  const len = top - (spec.bottom ?? BOTTOM);
  const vs = [-0.45, -0.15, 0, 0.1, 0.25, 0.45, 0.75, 1.15, 1.7, 2.4, 3.3, 4.4, 5.8, 7.4];
  while (vs[vs.length - 1] < len) vs.push(Math.min(len, vs[vs.length - 1] + (vs[vs.length - 1] < 20 ? 1.6 : 2.6)));
  const nr = vs.length;
  const pos = new Float32Array(nc * nr * 3), att = new Float32Array(nc * nr * 4);
  const dA = (Math.PI * 2) / 900;
  for (let j = 0; j < nc; j++) {
    const um = (j / (nc - 1)) * w;
    const lat = um - w / 2;
    const aLip = a0 + lat / r0;
    let a = aLip;
    let [rx, rz] = ptAt(a);
    let [nx, nz] = nAt(a);
    const col = !heart && T?.rim?.at ? T.rim.at(a) : null;
    const cTop = col ? col.y : H(rx - nx * 0.3, rz - nz * 0.3);
    // (down the heart's slope: out along the normal until the ground is under this height, never back in)
    let og = 0;
    const offGround = (y) => {
      while (og < 24 && H(rx + nx * og, rz + nz * og) > y - 0.12) og += 0.08;
      return og;
    };
    const off = (d) => {
      if (heart) return offGround(cTop - d);
      if (!T?.rim?.offsetAt) return 0;
      return Math.max(T.rim.offsetAt(a - dA, d), T.rim.offsetAt(a, d), T.rim.offsetAt(a + dA, d));
    };
    let o = -0.5;
    for (let i = 0; i < nr; i++) {
      const v = vs[i];
      // (the wind carries a drifting fall off sideways in a curve: the rim point, its normal and the wall it must
      // clear move with it)
      const dv = drift && v > 0 ? drift * Math.pow(Math.min(1, v / len), 1.35) + 1.1 * Math.sin(v * 0.11) * smoothstep(4, 20, v) : 0;
      if (drift) {
        a = aLip + dv / r0;
        [rx, rz] = ptAt(a);
        [nx, nz] = nAt(a);
      }
      let y, oo;
      if (v <= 0) {
        // on the river behind the lip, a hair over it
        oo = v * 1.2;
        y = top + 0.015;
      } else {
        y = top - v;
        const d = cTop - y;
        // the lava leaves the lip with a little speed: it arcs out, never back into the wall
        const arc = 0.35 * Math.sqrt(v) + 0.012 * v;
        const wall = d > 0.05 ? Math.max(off(d), off(Math.max(0.05, d - 0.4)), off(d + 0.4)) + spec.margin : 0;
        o = Math.max(o, wall, arc);
        oo = o;
      }
      // narrowing as it falls (it speeds up and thins); a drifting fall fans out again where it tears into strands
      const narrow = (1 - 0.4 * smoothstep(3, 38, v)) * (drift ? 1 + 0.9 * smoothstep(0.5 * len, len, v) : 1);
      const lx = -nz * lat * (narrow - 1), lz = nx * lat * (narrow - 1); // pull towards the middle
      // a rounded column, not a flat sheet: its middle bulges out, so it has body seen from the side too
      const bulge = v > 0 ? spec.w * narrow * 0.42 * Math.sqrt(Math.max(0, 1 - (2 * lat / w) ** 2)) * smoothstep(0.2, 2.5, v) : 0;
      const k = (j * nr + i) * 3;
      pos[k] = rx + nx * (oo + bulge) + lx;
      pos[k + 1] = y;
      pos[k + 2] = rz + nz * (oo + bulge) + lz;
      const q = (j * nr + i) * 4;
      att[q] = um; att[q + 1] = v; att[q + 2] = spec.kind; att[q + 3] = w;
    }
  }
  const idx = [];
  for (let j = 0; j < nc - 1; j++) for (let i = 0; i < nr - 1; i++) {
    const a = j * nr + i, b = (j + 1) * nr + i;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aFall', new THREE.BufferAttribute(att, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const at = (j, i) => {
    const k = (j * nr + i) * 3;
    return [pos[k], pos[k + 1], pos[k + 2]];
  };
  const mid = Math.floor(nc / 2);
  return { geometry: g, nc, nr, vs, len, at, bottom: at(mid, nr - 1), normal: nAt(a0), a0, tris: idx.length / 3 };
}

/** the gully's tongue: from inside the tube over its lip and down the cliff to the pool */
function gullyTongue(L, H, f, pool) {
  const t = f.tube;
  const nl = Math.hypot(f.nx, f.nz);
  const nx = f.nx / nl, nz = f.nz / nl;
  // the wall's face at the tube's height: march out along the normal until the ground falls under the tube's middle
  let oFace = -3;
  while (oFace < 3 && H(t.x + nx * oFace, t.z + nz * oFace) > t.y) oFace += 0.05;
  const mouth = { x: t.x + nx * oFace, y: t.y, z: t.z + nz * oFace };
  const floorY = t.y - t.r * 0.62;
  const w = 1.15;
  // the path: inside the tube, the lip, then down the cliff (just off its face) to the pool's surface
  const path = [];
  path.push({ x: mouth.x - nx * 0.9, y: floorY + 0.06, z: mouth.z - nz * 0.9, o: -0.9 });
  path.push({ x: mouth.x - nx * 0.3, y: floorY + 0.05, z: mouth.z - nz * 0.3, o: -0.3 });
  path.push({ x: mouth.x + nx * 0.12, y: floorY, z: mouth.z + nz * 0.12, o: 0.12 });
  let o = 0.12;
  const yTop = floorY, yBot = pool.y + 0.02;
  const nRows = Math.ceil((yTop - yBot) / 0.35);
  for (let i = 1; i <= nRows; i++) {
    const y = yTop - ((yTop - yBot) * i) / nRows;
    // stay clear of the cliff
    let ow = o;
    while (ow < 4 && H(mouth.x + nx * ow, mouth.z + nz * ow) > y - 0.12) ow += 0.04;
    o = Math.max(o + 0.03, ow + 0.14);
    path.push({ x: mouth.x + nx * o, y, z: mouth.z + nz * o, o });
  }
  // and a little way onto the pool
  const last = path[path.length - 1];
  path.push({ x: last.x + nx * 0.5, y: yBot, z: last.z + nz * 0.5, o: last.o + 0.5 });
  const pos = [], att = [], idx = [];
  let v = 0;
  const lx = -nz, lz = nx;
  path.forEach((p, i) => {
    if (i > 0) v += Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y, p.z - path[i - 1].z);
    const ww = w * (1 - 0.25 * smoothstep(0, 5, v)) * (i < 2 ? 0.85 : 1);
    for (const s of [-1, -0.5, 0, 0.5, 1]) {
      pos.push(p.x + lx * s * ww * 0.5, p.y, p.z + lz * s * ww * 0.5);
      att.push((s + 1) * 0.5 * w, v - 0.9, 2, w);
    }
    if (i > 0) {
      const a = (i - 1) * 5, b = i * 5;
      for (let k = 0; k < 4; k++) idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFall', new THREE.Float32BufferAttribute(att, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return { geometry: g, mouth, nx, nz, path, land: { x: last.x + nx * 0.25, y: yBot, z: last.z + nz * 0.25 }, tris: idx.length / 3 };
}

// ---------------------------------------------------------------------------------------------
// the falls' shader

const VERT = /* glsl */ `
in vec4 aFall;
out vec3 vWorld;
out vec3 vN;
out vec4 vF;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vF = aFall;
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
uniform float uRampFall;
uniform float uRampCrust;
uniform float uT;
uniform vec4 uK;   // heat, night, surge, pulse
uniform vec4 uLen; // x the main fall's length, y the north-west fall's, z the harbour fall's (m)
in vec3 vWorld;
in vec3 vN;
in vec4 vF;
${glslCommon(nl)}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  float u = vF.x, v = vF.y, kind = vF.z, W = vF.w;
  float heat = uK.x, night = uK.y, surge = uK.z, pulse = uK.w;
  float t = uT;
  float uw = max(fwidth(u), 1e-4);   // metres of u in one art pixel
  bool tongue = kind > 1.5 && kind < 2.5;
  // the time-of-travel down the fall (it speeds up as it drops): the pattern runs in it
  float s0 = tongue ? 0.55 : 0.7, g = tongue ? 2.2 : 1.6;
  float vv = max(v, 0.0);
  float tau = (sqrt(s0 * s0 + 2.0 * g * vv) - s0) / g + min(v, 0.0) / s0;
  float rate = 1.0 + 0.9 * surge;
  float ph = tau - t * rate;
  float flen = kind < 0.5 ? uLen.x : kind > 2.5 ? uLen.z : uLen.y;
  // the last stretch, falling free, tears into strands (the main fall lands whole in the lagoon: it never tears)
  float low = tongue || kind < 0.5 ? 0.0 : smoothstep(0.55 * flen, flen, v);
  // the column inside its sheet: it swells and pinches down the fall with the flow, its middle wanders a little
  // (round 3, R3-L2: the harbour's fall, kind 3, is drawn as the north-west one, in its own rhythm)
  bool nw = (kind > 0.5 && kind < 1.5) || kind > 2.5;
  float nwS = kind > 2.5 ? 31.0 : 0.0;
  float geoK = nw ? ${GEO_NW.toFixed(2)} : ${GEO.toFixed(2)};
  float R0 = W * 0.5 * (tongue ? 1.0 : 1.0 / geoK);
  float swell = tongue ? 1.0 : 0.66 + 0.6 * iNoise2(vec2(ph * 1.05, kind * 5.0 + 1.0)) + 0.2 * (iNoise2(vec2(ph * 3.1, kind * 2.0)) - 0.5);
  // (the north-west fall, look round 2 R2-L2: it swells and pinches hard in long slow lumps, so it reads from the whole
  // island, never a ruler line)
  if (nw) swell = 0.3 + 1.45 * smoothstep(0.2, 0.8, iNoise2(vec2(ph * 0.42, 17.0 + nwS))) + 0.25 * (iNoise2(vec2(ph * 1.3, 4.0 + nwS)) - 0.5);
  float wob = tongue ? 0.0 : (iNoise2(vec2(ph * 0.8, kind * 3.0 + 7.0)) - 0.5) * 0.4 * R0;
  float uc = u - W * 0.5 - wob;
  float dc = abs(uc);
  float side = uc < 0.0 ? 0.0 : 1.0;
  // ragged edges: tears that ripple down with the flow, and a pixel jag
  float rag = (iNoise2(vec2(ph * 2.8, side * 7.0 + kind * 3.0)) - 0.5) * 0.36 * R0 + (iNoise2(vec2(ph * 9.0, side * 5.0 + kind)) - 0.5) * 2.5 * uw + (bay - 0.5) * 1.2 * uw;
  float hw = clamp(R0 * swell + rag, 2.0 * uw, geoK * R0 - abs(wob) - 1.5 * uw);
  if (tongue) hw = W * 0.5 - max(0.0, rag) - 0.02;
  // ---- outside the column: by night a dithered glow 2 to 4 px round it, by day nothing ----
  if (dc > hw) {
    float gpx = (dc - hw) / uw;
    float reach = 2.0 + 2.0 * iNoise2(vec2(ph * 1.7, side * 3.0 + 11.0));
    float k = night * (0.35 + 0.4 * heat) * (1.0 - gpx / reach) * (1.0 - 0.6 * low);
    if (tongue || gpx > reach || bay > k) discard;
    oColor = vec4(pal(uRampFall, gpx < 1.5 ? 2.0 : 1.0), 0.25 * night);
    oNormal = vec4(0.5, 0.5, 1.0, 0.3);
    oNormal.a = isleHeatA(0.3, 0.5);
    return;
  }
  float edge = clamp((hw - dc) / max(hw, 0.05), 0.0, 1.0);
  // the ropes: bands down the fall, each its own width and brightness, twisting slowly
  float bw = max(0.1, 1.6 * uw);
  float uu = u + 0.35 * R0 * (iNoise2(vec2(ph * 0.5, 3.0)) - 0.5);
  float band = floor(uu / bw + 0.6 * iNoise2(vec2(ph * 0.6, uu * 0.7)));
  float bh = iHash(vec2(band, kind * 13.0 + 1.0));
  // (the north-west fall tears into a few strands that fan apart, each at least two art pixels wide with a gap of a
  // pixel or more between, so the tearing reads from the whole island; the strands break into drops at the very end)
  if (nw && low > 0.01) {
    float nS = 3.0;
    float sc = clamp(uc / max(hw, 1e-3) * 0.5 + 0.5, 0.0, 1.0) * nS;
    float kb = floor(sc + 0.5);
    float bd = abs(sc - kb);
    float gapW = clamp(low * (0.4 + 0.4 * iNoise2(vec2(kb * 3.1 + nwS, ph * 0.6))), 0.0, 0.8);
    if (kb > 0.5 && kb < nS - 0.5 && bd < gapW * 0.5 && gapW * hw * 2.0 / nS / uw > 0.8) discard;
    if (iNoise2(vec2(floor(sc) * 5.0 + 1.0 + nwS, ph * 2.0)) < low * low * 0.75 - 0.15) discard;
  }
  // falling free its last stretch tears into strands: the edges first, then the whole column, with drops between
  if (low > 0.01) {
    float strand = iNoise2(vec2(band * 1.7 + bh * 9.0, ph * (1.4 + 2.0 * low)));
    if (strand < low * 0.95 - 0.12 + 0.45 * (1.0 - edge) * low) discard;
  }
  float rope = iNoise2(vec2(band * 0.9 + bh * 5.0, ph * (1.1 + bh) * (bw / 0.11)));
  // dark skins of crust riding down in the column, torn and stretched
  float skN = iNoise2(vec2(uu * 2.6 / (bw / 0.11) + bh, ph * 0.9 + 4.0)) * 0.75 + iNoise2(vec2(uu * 7.0, ph * 2.6)) * 0.25;
  float skin = smoothstep(0.6, 0.66, skN) * (0.6 + 0.4 * step(0.4, bh)) * step(0.0, v);
  float core = smoothstep(0.0, 0.7, edge);
  // 3 to 4 tones: deep red edges, the orange body, hot ropes and a pale gold streak in the hottest
  float tv = 2.1 + 2.3 * core + 3.0 * (rope - 0.5) + (heat - 0.5) * 1.6 + surge * 0.8 + pulse * 0.5;
  tv += 1.4 * smoothstep(0.74, 0.8, rope) * core;
  // the lip: where the lava rolls over the edge it is brightest (torn open)
  tv += 0.9 * (1.0 - smoothstep(0.0, 1.2, abs(v - 0.15)));
  vec3 col;
  float glowA;
  if (skin > 0.5 && edge > 0.15) {
    // a skin of crust riding down: dark, its edge a dull red
    float tc = 1.2 + (bay - 0.5) + 1.2 * max(uSunDir.y, 0.0) * uSunAmt * (1.0 - night);
    col = pal(uRampCrust, ditherTone(tc, bay, 7.0));
    if (skin < 0.64) col = pal(uRampFall, 2.0);
    glowA = 0.0;
  } else {
    // the cooler edge of the column: a pixel or two of deep red
    float epx = (hw - dc) / uw;
    if (epx < 1.0) tv = min(tv, 2.0);
    else if (epx < 2.0) tv = min(tv, 3.4);
    float tone = ditherTone(tv, bay, 7.0);
    if (tone >= 7.0 && (rope < 0.76 || core < 0.6)) tone = 6.0;
    col = pal(uRampFall, tone);
    glowA = smoothstep(3.5, 6.5, tone) * (0.35 + 0.35 * night) * (0.7 + 0.6 * heat);
  }
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, glowA);
  oNormal = vec4(vn * 0.5 + 0.5, 0.3);
  oNormal.a = isleHeatA(0.3, clamp(0.9 * clamp(0.3 + 1.4 * uLavaHeat, 0.0, 1.5), 0.0, 1.0));
}
`;

function makeFallMaterial() {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG(lightN()),
    uniforms: { ...U, uRampFall: { value: ramp('flava.fall') }, uRampCrust: { value: ramp('flava.crust') }, uT: { value: 0 }, uK: { value: new THREE.Vector4(0.5, 0, 0, 0) }, uLen: { value: new THREE.Vector4(50, 70, 0, 0) } },
    side: THREE.DoubleSide,
  });
  m.name = 'lava:falls';
  return m;
}

// ---------------------------------------------------------------------------------------------

export function buildFalls({ L, H, T, plan, scene, engine, fx, steam }) {
  const mat = makeFallMaterial();
  const group = new THREE.Group();
  group.name = 'lava:falls';
  const rng = new Rng(7601);
  const falls = [];
  const lights = [];
  const zones = [];
  const anchors = {};
  let tris = 0;
  const light = (x, y, z, radius, base, day = 0.3) => {
    if (!engine?.addLight) return null;
    const l = engine.addLight({ pos: new THREE.Vector3(x, y, z), radius, color: '#ff5a1e', intensity: base, night: false, flicker: 'breath', flickerAmt: 0.12, seed: hash2(Math.round(x), Math.round(z), 7611) * 100 });
    lights.push({ l, base, day });
    return l;
  };

  // ---- the two falls off the rim ----
  const KIND = { main: 0, northWest: 1, harbour: 3 };
  for (const f of L.LAVA.falls) {
    if (f.name === 'gully') continue;
    const rv = plan.rivers.find((r) => r.name === f.river);
    const lip = rv?.lip || { x: f.x, z: f.z, y: f.top };
    const kind = KIND[f.name] ?? 1;
    const w = Math.min(f.w, (lip.hw || 1.4) * 2 + (kind === 0 ? 0.3 : 0.2));
    // (Lowlands) the main fall pours from the heart's edge down its slope into the lagoon; the others leave the land
    const toLagoon = f.name === 'main' && L.LAVA.lagoon && Math.abs((f.bottom ?? -99) - L.LAVA.lagoon.y) < 0.5;
    // (a fall off the land always reaches the cloud sea's tops: the plan's bottoms over them, the harbour's -46 and the
    // north-west's -28, would leave the column hanging in the air)
    const bottom = toLagoon ? f.bottom : Math.min(f.bottom ?? BOTTOM, BOTTOM);
    const c = rimCurtain(L, T, H, lip, { w, kind, margin: 0.22, ring: toLagoon ? 'heart' : 'rim', bottom: toLagoon ? bottom - 0.25 : bottom, ...(kind === 1 ? { geo: GEO_NW, drift: DRIFT_NW } : kind === 3 ? { geo: GEO_NW, drift: DRIFT_HB } : {}) });
    const mesh = new THREE.Mesh(c.geometry, mat);
    mesh.name = `lava:fall:${f.name}`;
    group.add(mesh);
    tris += c.tris;
    const [nx, nz] = c.normal;
    const b = c.bottom;
    if (toLagoon) {
      // the foot in the lagoon: a churn of steam and smoke, sparks thrown off where it lands (update), light on the
      // slope and the quays round it
      steam?.add({ kind: 'point', x: b[0], y: bottom + 0.2, z: b[2], spread: 1.4, rate: 3.2, size: 1.1, life: 1.4, tint: 0.85, ember: true, cov: 0.9, up: 1.8 });
      steam?.add({ kind: 'point', x: b[0], y: bottom + 0.1, z: b[2], spread: 2.6, rate: 1.6, size: 0.5, life: 0.9, tint: 1, ember: true, cov: 0.8, up: 1.2 });
      light(b[0], bottom + 1.6, b[2], 9, 1.3, 0.3);
    } else {
      // where it meets the clouds: a big heap boiling up round the foot (it reads from the whole island), a skirt
      // rolling out over the cloud tops, a veil climbing the last stretch of the column
      const big = kind === 3 ? 0.9 : 0.8;
      steam?.add({ kind: 'point', x: b[0] + nx * 0.8, y: bottom + 1.0, z: b[2] + nz * 0.8, spread: 3.4 * big, rate: 4.5 * big, size: 4.6 * big, life: 1.9, tint: 0.8, ember: true, cov: 1, up: 2.6 });
      steam?.add({ kind: 'point', x: b[0] + nx * 0.6, y: bottom + 0.2, z: b[2] + nz * 0.6, spread: 7 * big, rate: 2.6 * big, size: 3.2 * big, life: 1.7, tint: 0.9, ember: true, cov: 1, up: 0.9 });
      steam?.add({ kind: 'point', x: b[0] + nx * 0.4, y: bottom + 6, z: b[2] + nz * 0.4, spread: 1.8, rate: 3, size: 1.2, life: 1.8, tint: 0.55, ember: true, cov: 0.7, up: 2.6 });
    }
    // a wisp off the lip
    steam?.add({ kind: 'point', x: lip.x + nx * 0.4, y: lip.y + 0.1, z: lip.z + nz * 0.4, spread: 0.6, rate: 1.4, size: 0.3, life: 0.8, tint: 0.9, ember: true, cov: 0.75 });
    // light on the rim's beds (or the heart's slope) beside it, and on the lip
    light(lip.x + nx * 2.4, lip.y - Math.min(6.5, c.len * 0.45), lip.z + nz * 2.4, 11, 1.3, 0.25);
    light(lip.x + nx * 1.2, lip.y + 1.2, lip.z + nz * 1.2, 6, 1.0, 0.3);
    zones.push({ kind: 'lavafall', x: lip.x, y: lip.y - 4, z: lip.z, r: 12, gain: 0.5 });
    if (kind === 0) mat.uniforms.uLen.value.x = c.len;
    else if (kind === 3) mat.uniforms.uLen.value.z = c.len;
    else mat.uniforms.uLen.value.y = c.len;
    const F = { name: f.name, c, lip, nx, nz, w, mesh, acc: 0, foot: toLagoon ? { x: b[0], y: bottom, z: b[2] } : null };
    falls.push(F);
    anchors[f.name] = { lip: { x: lip.x, y: lip.y, z: lip.z }, bottom: { x: b[0], y: b[1], z: b[2] }, nx, nz, w, len: c.len, lagoon: !!toLagoon };
  }

  // ---- the gully fall: the tube, its throat, the tongue down the cliff ----
  const gf = L.LAVA.falls.find((f) => f.name === 'gully');
  const gr = plan.rivers.find((r) => r.name === 'gully');
  let gully = null;
  if (gf?.tube && gr) {
    const p0 = gr.st[Math.min(3, gr.st.length - 1)];
    const tg = gullyTongue(L, H, gf, { x: p0.x, y: gr.st[0].y, z: p0.z });
    const mesh = new THREE.Mesh(tg.geometry, mat);
    mesh.name = 'lava:fall:gully';
    group.add(mesh);
    tris += tg.tris;
    // the tube's mouth: a ring of dark rock set into the cliff, its inside dark rock lit from the lava, a glowing throat
    const t = gf.tube;
    const rockMat = makeMaterial({ ramp: 'flava.tube', grain: 0.5, mottle: 0.6, mottleScale: 1.4, outline: 0.6, sunK: 0.55, skyK: 0.3, lift: 0.04, lampK: 1.2, doubleSide: true, snow: 0, heat: 0.35 });
    const throatMat = makeMaterial({ ramp: 'flava.molten', grain: 0.4, mottle: 0.8, mottleScale: 2.0, speckle: 0, outline: 0, sunK: 0.05, skyK: 0, lift: 0.5, emissive: [1.1, 0.34, 0.08], emissiveDay: 0.9, emissiveNight: 0.7, glow: 0.8, snow: 0, heat: 1, heatLava: 1 });
    const dir = new THREE.Vector3(tg.nx, 0, tg.nz);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r * 1.08, 1.6, 18, 1, true), rockMat);
    tube.quaternion.copy(q);
    tube.position.set(tg.mouth.x - tg.nx * 0.55, t.y, tg.mouth.z - tg.nz * 0.55);
    tube.name = 'lava:tube';
    group.add(tube);
    const lipRing = new THREE.Mesh(new THREE.TorusGeometry(t.r + 0.06, 0.2, 7, 18), rockMat);
    lipRing.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
    lipRing.position.set(tg.mouth.x + tg.nx * 0.18, t.y, tg.mouth.z + tg.nz * 0.18);
    lipRing.name = 'lava:tubeLip';
    group.add(lipRing);
    const throat = new THREE.Mesh(new THREE.CircleGeometry(t.r * 1.02, 18), throatMat);
    throat.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
    throat.position.set(tg.mouth.x - tg.nx * 0.4, t.y, tg.mouth.z - tg.nz * 0.4);
    throat.name = 'lava:tubeThroat';
    group.add(throat);
    tris += 18 * 2 + 18 * 7 * 2 + 18;
    steam?.add({ kind: 'point', x: tg.land.x, y: tg.land.y + 0.05, z: tg.land.z, spread: 0.45, rate: 2.2, size: 0.38, life: 1.0, tint: 1, ember: true, cov: 0.85 });
    steam?.add({ kind: 'point', x: tg.mouth.x + tg.nx * 0.3, y: t.y + t.r * 0.3, z: tg.mouth.z + tg.nz * 0.3, spread: 0.3, rate: 0.8, size: 0.28, life: 0.8, tint: 0.9, ember: true, cov: 0.7 });
    light(tg.mouth.x + tg.nx * 1.4, t.y - 0.6, tg.mouth.z + tg.nz * 1.4, 6, 1.1, 0.3);
    zones.push({ kind: 'lavafall', x: tg.land.x, y: tg.land.y + 1, z: tg.land.z, r: 8, gain: 0.45 });
    gully = { tg, acc: 0, accS: 0 };
    anchors.gully = { tube: { x: tg.mouth.x, y: t.y, z: tg.mouth.z, r: t.r }, land: { ...tg.land }, nx: tg.nx, nz: tg.nz };
  }
  scene.add(group);

  // ---- drips off the falls' edges and the strands' ends, sparks where the gully lands ----
  return {
    group,
    anchors,
    lights,
    zones,
    tris,
    update(dt, t, k) {
      mat.uniforms.uT.value = t;
      mat.uniforms.uK.value.set(k.heat, k.night, k.surge, k.pulse);
      if (!fx || k.jump) return;
      for (const F of falls) {
        // the lip: a spray of sparks and drips thrown off where the lava rolls over the edge
        F.accL = (F.accL || 0) + dt * (10 + 10 * k.surge) * (0.6 + 0.6 * k.heat);
        while (F.accL >= 1) {
          F.accL -= 1;
          const lx = -F.nz, lz = F.nx;
          const o = rng.float(-0.5, 0.5) * F.w;
          const x = F.lip.x + lx * o + F.nx * 0.25, z = F.lip.z + lz * o + F.nz * 0.25;
          if (rng.chance(0.55)) fx.spit(x, F.lip.y + 0.05, z, rng.float(0.1, 0.24));
          else fx.drip(x, F.lip.y, z, F.nx * rng.float(0.8, 2.4) + lx * rng.float(-0.5, 0.5), rng.float(0.4, 2.2), F.nz * rng.float(0.8, 2.4) + lz * rng.float(-0.5, 0.5), rng.chance(0.35) ? 2 : 1, rng.float(1.0, 2.0));
        }
        // the foot in the lagoon: sparks and blobs thrown up where it lands
        if (F.foot) {
          F.accF = (F.accF || 0) + dt * (7 + 6 * k.surge);
          while (F.accF >= 1) {
            F.accF -= 1;
            fx.spit(F.foot.x + rng.float(-0.9, 0.9), F.foot.y + 0.05, F.foot.z + rng.float(-0.9, 0.9), rng.float(0.15, 0.32));
          }
        }
        F.acc += dt * (9 + 8 * k.surge);
        while (F.acc >= 1) {
          F.acc -= 1;
          const c = F.c;
          const j = rng.chance(0.5) ? (rng.chance(0.5) ? 0 : c.nc - 1) : rng.int(0, c.nc - 1);
          const i = rng.int(4, c.nr - 2);
          const p = c.at(j, i), p2 = c.at(j, i + 1);
          const f = rng.next();
          fx.drip(lerp(p[0], p2[0], f), lerp(p[1], p2[1], f), lerp(p[2], p2[2], f), F.nx * rng.float(0.3, 1.1) + rng.float(-0.3, 0.3), -rng.float(0.5, 2), F.nz * rng.float(0.3, 1.1) + rng.float(-0.3, 0.3), rng.chance(0.3) ? 2 : 1, rng.float(1.2, 2.4));
        }
      }
      if (gully) {
        gully.acc += dt * 5;
        while (gully.acc >= 1) {
          gully.acc -= 1;
          const L0 = gully.tg.land;
          fx.spit(L0.x + rng.float(-0.4, 0.4), L0.y + 0.05, L0.z + rng.float(-0.4, 0.4), rng.float(0.12, 0.3));
        }
        gully.accS += dt * 3;
        while (gully.accS >= 1) {
          gully.accS -= 1;
          const P = gully.tg.path[rng.int(3, gully.tg.path.length - 2)];
          fx.drip(P.x + rng.float(-0.5, 0.5), P.y, P.z + rng.float(-0.5, 0.5), gully.tg.nx * rng.float(0.2, 0.8), -rng.float(0.2, 1), gully.tg.nz * rng.float(0.2, 0.8), 1, rng.float(0.5, 1));
        }
      }
    },
  };
}

export { clamp };
