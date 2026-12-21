import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { WIND } from './terrain-surface.js';

// Two layers over the ground's own tiles (sharing their vertex buffers, so they follow the ground exactly):
//   - the paving: the triangles where the ground is paving (the square, the streets, the road, the landings, the
//     building pads, the Great Forge's floor) again, in the 'flagstones' pattern (one-pixel joints, a tone per slab,
//     a worn rim), so the town's ground reads as laid stone, not a grey wash
//   - the ash's drift ripples: a multiply decal on the open ash (like the Monastery's snow ripples): one-pixel line
//     pairs across the wind, a lighter crest on the sun's side and a darker trough, broken into dashes, in patches,
//     fading under ppu 7, fainter at night, softened by the ash fall

/** the paving: a mesh per ground tile over its paving triangles. Returns { group, tris } */
export function buildPaving(surfGroup, material) {
  const group = new THREE.Group();
  group.name = 'terrain:paving';
  let tris = 0;
  for (const tile of surfGroup.children) {
    const g0 = tile.geometry;
    const s1 = g0.attributes.aSplat, nrm = g0.attributes.normal;
    const src = g0.index.array;
    const idx = [];
    for (let t = 0; t < src.length; t += 3) {
      const a = src[t], b = src[t + 1], c = src[t + 2];
      // (only on ground you could lay a slab on: the cut faces beside the stairs keep the ground's plain stone)
      if (s1.getW(a) > 0.55 && s1.getW(b) > 0.55 && s1.getW(c) > 0.55 && nrm.getY(a) + nrm.getY(b) + nrm.getY(c) > 2.1) idx.push(a, b, c);
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', g0.attributes.position);
    g.setAttribute('normal', g0.attributes.normal);
    g.setAttribute('color', g0.attributes.color);
    g.setIndex(idx);
    g.boundingSphere = g0.boundingSphere;
    g.boundingBox = g0.boundingBox;
    const m = new THREE.Mesh(g, material);
    m.name = `terrain:paving:${tile.name}`;
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
    tris += idx.length / 3;
  }
  return { group, tris };
}

/**
 * (Lowlands) another layer over the ground's tiles, on the triangles `test(a, b, c, attrs)` keeps (a, b, c: vertex
 * indices; attrs: { s1, s2, nrm, pos }): the Obsidian Flats' glass sheets, the Ashwood's leaf litter. { group, tris }
 */
export function buildOverlay(surfGroup, material, name, test) {
  const group = new THREE.Group();
  group.name = `terrain:${name}`;
  let tris = 0;
  for (const tile of surfGroup.children) {
    const g0 = tile.geometry;
    const at = { s1: g0.attributes.aSplat, s2: g0.attributes.aSplat2, nrm: g0.attributes.normal, pos: g0.attributes.position };
    const src = g0.index.array;
    const idx = [];
    for (let t = 0; t < src.length; t += 3) if (test(src[t], src[t + 1], src[t + 2], at)) idx.push(src[t], src[t + 1], src[t + 2]);
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', g0.attributes.position);
    g.setAttribute('normal', g0.attributes.normal);
    g.setAttribute('color', g0.attributes.color);
    g.setIndex(idx);
    g.boundingSphere = g0.boundingSphere;
    g.boundingBox = g0.boundingBox;
    const m = new THREE.Mesh(g, material);
    m.name = `terrain:${name}:${tile.name}`;
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
    tris += idx.length / 3;
  }
  return { group, tris };
}

const VERT = /* glsl */ `
in float aOpen;
in float aDune;
out float vOpen;
out float vDune;
out vec3 vWorld;
void main() {
  vOpen = aOpen;
  vDune = aDune;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform float uNight;
uniform float uPPU;
uniform float uFresh;
uniform vec2 uWindDir;
in float vOpen;
in float vDune;
in vec3 vWorld;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  if (uPass > 0.5) discard;
  float k = vOpen * smoothstep(6.5, 9.5, uPPU) * (1.0 - uFresh);
  if (k < 0.08) discard;
  vec2 w = vWorld.xz;
  vec2 d = normalize(uWindDir);
  float u = dot(w, d), v = dot(w, vec2(-d.y, d.x));
  // (look round 2, R2-T1) the Flats' dunes: a ripple band everywhere on them, a one-pixel dark crest line every 0.6 to
  // 1 m and the lee side just downwind of it a tone darker, broken now and then
  if (vDune > 0.12) {
    float kd = smoothstep(0.12, 0.5, vDune) * k;
    float wobD = vn(w * 0.06 + 3.0) * 1.6 + vn(w * 0.4 - 7.0) * 0.15;
    float spD = 0.6 + 0.4 * vn(w * 0.05 + 5.0);
    float phD = (u + wobD) / spD;
    float fD = fract(phD);
    float fwD = max(fwidth(phD), 1e-4);
    float brk = vn(vec2(floor(phD) * 1.37, v * 0.22 + floor(phD) * 0.71));
    if (brk < 0.16) discard;
    float day = clamp(uSunAmt, 0.0, 1.0) * (1.0 - uNight);
    if (fD > 1.0 - fwD) { oColor = vec4(vec3(1.0 - (0.2 + 0.08 * day) * kd, 1.0 - (0.21 + 0.08 * day) * kd, 1.0 - (0.15 + 0.05 * day) * kd), 1.0); oNormal = vec4(1.0); return; }
    if (fD < 0.36) { float s2 = (0.07 + 0.04 * day) * kd; oColor = vec4(1.0 - s2, 1.0 - s2 * 1.05, 1.0 - s2 * 0.7, 1.0); oNormal = vec4(1.0); return; }
    if (fD > 1.0 - fwD * 2.0 && day > 0.2) { float s3 = 0.06 * kd * day; oColor = vec4(1.0 + s3, 1.0 + s3 * 0.85, 1.0 + s3 * 0.7, 1.0); oNormal = vec4(1.0); return; }
    discard;
  }
  float wob = vn(w * 0.07 + 3.0) * 1.0 + vn(w * 0.45 - 7.0) * 0.12;
  float sp = 0.55 + 0.2 * vn(w * 0.035 + 11.0);
  float ph = (u + wob) / sp;
  float row = floor(ph);
  float f = fract(ph);
  float fw = max(fwidth(ph), 1e-4);
  float dash = vn(vec2(row * 1.37, v * 0.5 + row * 0.71));
  float patchK = smoothstep(0.34, 0.54, vn(w * 0.09 - 2.0));
  if (dash < 0.42 || patchK * k < 0.1) discard;
  float sunUp = dot(uSunDir.xz, d) < 0.0 ? 1.0 : -1.0;
  bool before = f > 1.0 - fw;
  bool after = f < fw;
  if (!(before || after)) discard;
  bool lit = (before && sunUp > 0.0) || (after && sunUp < 0.0);
  float day = clamp(uSunAmt, 0.0, 1.0) * (1.0 - uNight);
  float s = k * patchK;
  // ash: the crest a touch lighter and warmer, the trough a violet shade
  vec3 col = lit ? vec3(1.0 + (0.1 + 0.08 * day) * s, 1.0 + (0.08 + 0.06 * day) * s, 1.0 + (0.06 + 0.05 * day) * s)
                 : vec3(1.0 - (0.16 + 0.06 * day) * s, 1.0 - (0.17 + 0.06 * day) * s, 1.0 - (0.11 + 0.04 * day) * s);
  oColor = vec4(col, 1.0);
  oNormal = vec4(1.0);
}
`;

/**
 * The ash ripples over the ground tiles. openAt(splat1 xyzw, splat2 xyzw, ny) -> 0..1 per vertex. Returns
 * { group, tris, update(dt, env) }.
 */
export function buildAshRipples(surfGroup, { openAt, duneAt = null } = {}) {
  const uFresh = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uPass: U.uPass, uSunDir: U.uSunDir, uSunAmt: U.uSunAmt, uNight: U.uNight, uPPU: U.uPPU, uFresh, uWindDir: { value: new THREE.Vector2(WIND.x, WIND.z) } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const group = new THREE.Group();
  group.name = 'terrain:ripples';
  let tris = 0;
  for (const tile of surfGroup.children) {
    const g0 = tile.geometry;
    const pos = g0.attributes.position, s1 = g0.attributes.aSplat, s2 = g0.attributes.aSplat2, nrm = g0.attributes.normal;
    const open = new Float32Array(pos.count);
    const dune = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      open[i] = openAt(s1.getX(i), s1.getY(i), s1.getZ(i), s1.getW(i), s2.getX(i), s2.getY(i), s2.getZ(i), s2.getW(i), nrm.getY(i));
      dune[i] = duneAt && open[i] > 0.05 ? duneAt(pos.getX(i), pos.getZ(i)) : 0;
    }
    const src = g0.index.array;
    const idx = [];
    for (let t = 0; t < src.length; t += 3) {
      const a = src[t], b = src[t + 1], c = src[t + 2];
      if (open[a] + open[b] + open[c] > 0.3) idx.push(a, b, c);
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pos);
    g.setAttribute('aOpen', new THREE.BufferAttribute(open, 1));
    g.setAttribute('aDune', new THREE.BufferAttribute(dune, 1));
    g.setIndex(idx);
    g.boundingSphere = g0.boundingSphere;
    g.boundingBox = g0.boundingBox;
    const m = new THREE.Mesh(g, mat);
    m.name = `terrain:ripples:${tile.name}`;
    m.renderOrder = -1;
    group.add(m);
    tris += idx.length / 3;
  }
  return {
    group,
    tris,
    update(dt, env) {
      // falling ash fills the ripples in (over about a minute); the storm's wind scours them flat too
      const w = env?.weather;
      const goal = w === 'snow' ? 0.75 : w === 'storm' ? 0.55 : w === 'rain' ? 0.2 : 0;
      uFresh.value += (goal - uFresh.value) * Math.min(1, dt / 30);
    },
  };
}
