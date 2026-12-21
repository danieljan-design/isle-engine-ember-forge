import * as THREE from 'three';
import { U } from '../../engine/material.js';
import * as L from './layout.js';

// Ash footprints (Ember Forge, DESIGN 5; copied from the Monastery's snow prints, scenes/monastery/terrain-prints.js,
// and turned to ash). The terrain registers `world.prints` at build; every walker calls it on its footfall:
//
//   world.prints.stamp({ x, z, ry, kind, side, scale? })   kind 'boot' (the smith) | 'golem' | 'tortoise' | 'goat' |
//                                                           'crab' | 'raven' | 'cat'
//                                                           ry: the heading (three.js rotation.y, toes along local +z)
//                                                           side: -1 left foot, 1 right (mirrors the print), 0 none
//   world.prints.clear()                                   all gone (the finale, a reset)
//   world.prints.count                                     how many are alive
//
// Prints are decals on ash only (the soft ground; never paving, rock, cinder, crust, iron, lava, water or the stairs),
// except under the ash fall's cover (env.snowCover over about 0.35), when the cinder, the old flows and the paving
// take them too. At most 600 alive (the oldest go first), one instanced draw: a multiply on the colour target like the
// engine's ground pools, so each reads as a small dent in whatever light the ash is in, a little violet in the shade,
// with a light lip of pushed-up ash on its sunny side. Each fades out over about 90 s (45 s in the ash fall or the ember
// rain, 25 s in the Fire blizzard, whose gusts take the older ones at once), dithered, and tilts with its slope.

const CAP = 600;
// half sizes (metres, across x along z) and a shape id per kind (look round 2, R2-T2: the dent a boot leaves is wider
// than the boot, about 5 x 10 art px at ppu 30 with a waisted heel; the yeti's about three times that with four toe
// dents: a giant's, half a metre wide and nearly a metre long, so it reads at a glance beside a boot)
export const PRINT_KINDS = {
  boot: { rx: 0.09, rz: 0.17, shape: 0 }, // the smith's big boots
  golem: { rx: 0.22, rz: 0.3, shape: 1 }, // the bellows golem's mitten feet: a broad pad and stubby toes
  tortoise: { rx: 0.36, rz: 0.4, shape: 1 }, // the Hearth Tortoise: round elephant feet with nails
  goat: { rx: 0.05, rz: 0.065, shape: 2 }, // a cloven hoof
  crab: { rx: 0.05, rz: 0.05, shape: 2 },
  raven: { rx: 0.07, rz: 0.08, shape: 3 },
  cat: { rx: 0.05, rz: 0.055, shape: 4 },
  slide: { rx: 0.34, rz: 0.55, shape: 5 },
};

const VERT = /* glsl */ `
in vec4 aPrint; // birth time, life (s), shape (+ 8 on firm ground), side
out vec2 vUv;
out vec4 vPrint;
out vec2 vSun; // the key light's ground direction in the print's own frame (for the sunny lip)
out vec2 vCam; // towards the camera along the ground, in the print's own frame (the night's near lip and far wall)
out float vAsp; // the print's length over its width (to turn uv into ground directions)
flat out float vLit; // the print's share of direct light (the shadow map at its middle, the sun's strength)
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform float uNight;
uniform float uPPU;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform float uWeatherGrey;
uniform float uFresh;
void main() {
  // uv.y runs against local z on the laid-down plane: flip it so +v is the toes (local +z)
  vUv = vec2(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  if (aPrint.w < 0.0) vUv.x = -vUv.x;
  vPrint = aPrint;
  mat3 m = mat3(instanceMatrix);
  vec3 ax = normalize(m[0]), az = normalize(m[2]);
  vAsp = length(m[2]) / max(length(m[0]), 1e-4) * clamp(19.0 / max(uPPU, 1.0), 1.0, 1.45) / clamp(25.0 / max(uPPU, 1.0), 1.0, 2.0);
  vec2 s = vec2(dot(uSunDir, ax), dot(uSunDir, az));
  vSun = length(s) > 1e-4 ? normalize(s) : vec2(0.0, 1.0);
  if (aPrint.w < 0.0) vSun.x = -vSun.x;
  // the camera's own +z (towards the viewer) on the ground: row 2 of the view's rotation
  vec3 cz = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec2 cv = vec2(dot(cz, ax), dot(cz, az));
  vCam = length(cv) > 1e-4 ? normalize(cv) : vec2(0.0, -1.0);
  if (aPrint.w < 0.0) vCam.x = -vCam.x;
  // zoomed out, a print grows (wider more than longer) so the trail stays a row of dots: a boot is still about 3 x 3
  // art px at ppu 13, however it lies to the view
  float zo = max(uPPU, 1.0);
  vec2 grow = vec2(clamp(25.0 / zo, 1.0, 2.0), clamp(19.0 / zo, 1.0, 1.45));
  // look round 4: the live prints' dent runs a little wider than the foot (the snow pushed aside), so seen from the
  // play view's height a fresh trail is dents, not hairline dashes, at ppu 22 to 30 (the zoomed-out growth tops it)
  grow.x = min(max(grow.x, 1.0 + 0.3 * uFresh), 2.0);
  grow.y = max(grow.y, 1.0 + 0.1 * uFresh);
  vAsp = length(m[2]) / max(length(m[0]), 1e-4) * grow.y / grow.x;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position.x * grow.x, position.y, position.z * grow.y, 1.0);
  // in the sun or not: four taps of the shadow map round the print's middle (one value per print, so a print never
  // splits along a shadow's edge)
  float lit = 1.0;
  if (uShadowOn > 0.5) {
    vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + vec3(0.0, 0.12, 0.0);
    vec4 sc = uShadowMatrix * vec4(c, 1.0);
    vec3 q = sc.xyz / sc.w;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) {
      vec2 tx = vec2(1.0) / vec2(textureSize(uShadowMap, 0));
      float sum = 0.0;
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(-1.5, -0.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(1.5, 0.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(-0.5, 1.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(0.5, -1.5)).r);
      lit = sum * 0.25;
    }
  }
  vLit = lit * smoothstep(0.15, 0.6, uSunAmt) * (1.0 - uNight) * (1.0 - smoothstep(0.2, 0.6, uWeatherGrey));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uTime;
uniform float uGust;
uniform float uNight;
uniform float uPPU;
uniform float uFresh; // 1: the live prints (world.prints); 0: a second system (the morning tracks keep round 2's look)
in vec2 vUv;
in vec4 vPrint;
in vec2 vSun;
in vec2 vCam;
in float vAsp;
flat in float vLit;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
// distance-like field: < 1 inside the print (uv in -1..1)
float ell(vec2 p, vec2 c, vec2 r) { return length((p - c) / r); }
float shape(vec2 p, int k) {
  if (k == 0) {
    // boot: a broad sole and a narrower heel, waisted between them
    float sole = ell(p, vec2(0.0, 0.3), vec2(0.96, 0.66));
    float heel = ell(p, vec2(0.0, -0.64), vec2(0.74, 0.34));
    return min(sole, heel);
  }
  if (k == 1) {
    // the golem's and the tortoise's: a broad round foot and four toe dents (nails)
    float f = ell(p, vec2(0.02, -0.24), vec2(0.8, 0.7));
    float t = min(min(ell(p, vec2(-0.6, 0.62), vec2(0.21, 0.23)), ell(p, vec2(-0.2, 0.8), vec2(0.2, 0.21))),
                  min(ell(p, vec2(0.22, 0.8), vec2(0.2, 0.21)), ell(p, vec2(0.62, 0.6), vec2(0.19, 0.21))));
    return min(f, t);
  }
  if (k == 2) {
    // a cloven hoof (yak, ibex): two halves
    return min(ell(p, vec2(-0.48, 0.0), vec2(0.46, 0.92)), ell(p, vec2(0.48, 0.0), vec2(0.46, 0.92)));
  }
  if (k == 3) {
    // a hare's hop: two long hind feet side by side ahead, two small fore feet behind
    float h = min(ell(p, vec2(-0.5, 0.42), vec2(0.36, 0.56)), ell(p, vec2(0.5, 0.42), vec2(0.36, 0.56)));
    float f = min(ell(p, vec2(-0.12, -0.42), vec2(0.24, 0.24)), ell(p, vec2(0.16, -0.78), vec2(0.22, 0.2)));
    return min(h, f);
  }
  if (k == 4) {
    // a cat's paw: a pad and four toes
    float pad = ell(p, vec2(0.0, -0.3), vec2(0.6, 0.5));
    float t = min(min(ell(p, vec2(-0.66, 0.36), vec2(0.26, 0.28)), ell(p, vec2(-0.22, 0.66), vec2(0.26, 0.28))),
                  min(ell(p, vec2(0.22, 0.66), vec2(0.26, 0.28)), ell(p, vec2(0.66, 0.36), vec2(0.26, 0.28))));
    return min(pad, t);
  }
  // (the slide's groove is its own trail mesh now: SLIDE_FRAG)
  return max(abs(p.x) / 0.86, abs(p.y) / 1.02);
}
// Look round 2 (R2-T2): the colour target is linear and the island's tone curve squeezes the whites (a lit snow
// value and 0.67 of it come out about one tone apart), so the dent's multiply is set by the light it lies in: in the
// sun the floor drops to about the snow's own shade (two tones), in shade and at night about one and a half. The
// floor leans blue-violet; a one-pixel darker lip inside the wall nearest the sun (its shadow), the far wall a little
// lighter (it faces the sun), and a one-pixel light rim outside on the sun's side (the pushed-up ash catching the light).
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  int code = int(vPrint.z + 0.5);
  bool packed = code >= 8;
  int k = packed ? code - 8 : code;
  // fading: dithered out over the last 40% of its life, at once (1.5 s) after a gust
  float age = uTime - vPrint.x;
  float life = vPrint.y;
  float f = 1.0 - smoothstep(0.6, 1.0, age / life);
  if (vPrint.x < uGust) f = min(f, 1.0 - smoothstep(uGust, uGust + 1.5, uTime));
  if (f <= 0.0 || bayer4(pix + ivec2(1, 2)) > f) discard;
  float d = shape(vUv, k);
  // one art pixel in the field's units (the scene target is at art resolution)
  float fw = clamp(fwidth(d), 0.02, 0.6);
  float lit = vLit;
  // which way out of the print this pixel lies, in the ground's own metres (the quad is longer than it is wide)
  vec2 n = normalize(vec2(vUv.x * vAsp, vUv.y) + 1e-4);
  float sunSide = dot(n, vSun);
  float soft = packed ? 0.3 : 0.0; // prints on a trodden path: shallower
  // look round 4 (night): the live prints at night are lit by lamps and lanterns, not one key light, so the dent is
  // drawn as seen: the far wall (away from the camera) in shadow, the near lip catching the light, the floor a good
  // tone and a half down in the snow's own night ramp (0.6 was lost in the moonlit snow's dither)
  float nk = uFresh * smoothstep(0.3, 0.8, uNight);
  float camSide = dot(n, vCam); // > 0: the near side
  if (d > 1.0) {
    // the rim: a band about one art pixel wide just outside the print
    if (d > 1.0 + 1.25 * fw) discard;
    if (nk > 0.5) {
      // at night: the near lip, pushed-up ash facing the viewer and the lamps
      if (camSide < 0.25) discard;
      float bn = 1.0 + 0.32 * (1.0 - soft);
      oColor = vec4(bn, bn, bn * 0.97, 1.0);
      oNormal = vec4(1.0);
      return;
    }
    if (sunSide < 0.2) discard;
    // pushed-up ash on the sun's side: lighter (in the sun it is the lit snow's top tone)
    float b = 1.0 + (0.18 + 0.36 * lit) * (1.0 - soft);
    oColor = vec4(b, b, b * 0.98, 1.0);
    oNormal = vec4(1.0);
    return;
  }
  // the floor (look round 4: the live prints a little deeper by day, so a fresh trail holds at ppu 30)
  // (the ash is dark already: a shallower multiply than the snow's keeps the dent a tone or two down, not black)
  float kf = mix(mix(0.72, 0.56, lit), mix(0.66, 0.5, lit), uFresh);
  if (uNight > 0.5) kf = mix(kf, mix(0.7, 0.52, uFresh), uNight);
  if (k == 1) kf *= 0.92; // the golem's and the tortoise's are deeper
  // zoomed out a print is a few pixels: one flat, deeper tone so the trail still reads as a row of dots
  float small = smoothstep(26.0, 12.0, uPPU);
  kf *= 1.0 - 0.28 * small;
  // the walls: the outline's last pixel or two inside
  float edge = step(1.0 - 1.15 * fw, d);
  float edge2 = step(1.0 - 2.1 * fw, d);
  // the wall nearest the sun is in its own shadow: a dark lip; the far wall faces the sun and is lighter
  float m = kf;
  float nearSun = smoothstep(-0.05, 0.4, sunSide);
  // at night the shaded wall is the far one: two pixels, a tone under the floor
  float farWall = smoothstep(0.05, -0.35, camSide);
  nearSun = mix(nearSun, farWall, nk);
  m *= 1.0 - max(edge * mix(0.14, 0.34, lit), edge2 * max(0.22 * lit, 0.3 * nk)) * nearSun;
  m = mix(m, 1.0, mix(0.4, 0.25, uFresh) * lit * (1.0 - small) * smoothstep(0.5, 0.85, d) * smoothstep(-0.2, -0.55, sunSide));
  // in shade, the wall is a ring a little darker all round
  m *= 1.0 - 0.12 * edge * (1.0 - lit) * (1.0 - nk);
  m = mix(m, 1.0, soft);
  // blue-violet: the red and green fall a little more than the blue
  // (the live prints lean a little less blue: a pale blue floor read as a smudge, not a dent)
  // ash: a warm grey dent with a violet lean in the shade (no snow blue)
  vec3 tint = vec3(m, m * 0.96, min(1.0, m * mix(1.08, 1.04, lit)));
  oColor = vec4(tint, 1.0);
  oNormal = vec4(1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// The toboggan's groove (look round 2 leftovers). Stamped as overlapping quads it multiplied itself three or four
// times over (a stamp every 0.32 m, each 1.1 m long) into a saturated violet band. Now it is one ribbon: each 'slide'
// stamp lays a joint (its left and right edges on the ground) and a segment from the last joint, so the groove never
// overlaps itself. Across it reads as a shallow trough in whatever light it lies in, the boots' rules a step softer:
// the floor's multiply set by the light (about one tone down in the sun, less in shade and at night), the wall nearest
// the sun in its own shadow (darker to a one-pixel lip), the far wall facing the sun and back up near the snow's own
// value, and a one-pixel light rim of pushed-up ash outside on the sun's side. Its start is rounded.

const SLIDE_CAP = 480; // segments (about 150 m of groove at a joint every 0.32 m)
const SLIDE_HW = 0.3; // the groove's half width (m); the ribbon runs 30% wider for the rim
const SLIDE_RIM = 1.3;

const SLIDE_VERT = /* glsl */ `
in vec4 aSlide; // birth time, life (s), u across (-1.3..1.3, the groove's lip at 1), metres from the trail's start
in vec4 aMid;   // the joint's middle (x, y, z), 1 on a trodden path
out float vU;
out float vAlong;
out vec2 vAge;
out float vSunU; // the key light's ground direction across the groove (+u)
out float vLit;
out float vPacked;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform float uNight;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform float uWeatherGrey;
void main() {
  vU = aSlide.z;
  vAlong = aSlide.w;
  vAge = aSlide.xy;
  vPacked = aMid.w;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 c = (modelMatrix * vec4(aMid.xyz, 1.0)).xyz;
  vec2 ac = wp.xz - c.xz;
  float al = length(ac);
  vec2 acr = al > 1e-4 ? ac / al * sign(aSlide.z) : vec2(1.0, 0.0);
  float sl = length(uSunDir.xz);
  vSunU = sl > 1e-4 ? dot(uSunDir.xz / sl, acr) : 0.0;
  // in the sun or not: four taps of the shadow map round the joint's middle (both edges of a joint agree)
  float lit = 1.0;
  if (uShadowOn > 0.5) {
    vec4 sc = uShadowMatrix * vec4(c + vec3(0.0, 0.12, 0.0), 1.0);
    vec3 q = sc.xyz / sc.w;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) {
      vec2 tx = vec2(1.0) / vec2(textureSize(uShadowMap, 0));
      float sum = 0.0;
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(-1.5, -0.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(1.5, 0.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(-0.5, 1.5)).r);
      sum += step(q.z - 0.0015, texture(uShadowMap, q.xy + tx * vec2(0.5, -1.5)).r);
      lit = sum * 0.25;
    }
  }
  vLit = lit * smoothstep(0.15, 0.6, uSunAmt) * (1.0 - uNight) * (1.0 - smoothstep(0.2, 0.6, uWeatherGrey));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SLIDE_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uTime;
uniform float uGust;
uniform float uNight;
in float vU;
in float vAlong;
in vec2 vAge;
in float vSunU;
in float vLit;
in float vPacked;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  // fading as the prints do: dithered out over the last 40% of its life, at once (1.5 s) after a gust
  float age = uTime - vAge.x;
  float f = 1.0 - smoothstep(0.6, 1.0, age / max(vAge.y, 1.0));
  if (vAge.x < uGust) f = min(f, 1.0 - smoothstep(uGust, uGust + 1.5, uTime));
  if (f <= 0.0 || bayer4(pix + ivec2(1, 2)) > f) discard;
  // across the groove (1 at its lip); the first 0.3 m narrows to a rounded start
  float cap = sqrt(clamp(vAlong / 0.3, 0.0, 1.0));
  float d = abs(vU) / max(cap, 0.05);
  float fw = clamp(fwidth(vU) / max(cap, 0.05), 0.02, 0.6);
  float lit = vLit;
  bool packed = vPacked > 0.5;
  // > 0: this half of the groove is the one nearest the sun
  float side = sign(vU) * vSunU;
  if (d > 1.0) {
    // the pushed-up ash along the lip on the sun's side, about one art pixel, catching the light
    if (d > 1.0 + 1.25 * fw || side < 0.2) discard;
    float b = 1.0 + (0.22 + 0.5 * lit) * (packed ? 0.55 : 0.8) * smoothstep(0.2, 0.5, side);
    oColor = vec4(b, b, b * 0.98, 1.0);
    oNormal = vec4(1.0);
    return;
  }
  // the floor: the boots' light-dependent multiply, shallower (a pack's broad groove, not a boot's dent)
  float kf = mix(0.62, 0.4, lit);
  if (uNight > 0.5) kf = mix(kf, 0.6, uNight);
  // (the island's tone curve is steep near white: 0.64 in the sun came out two tones down, about a boot's; this is one)
  kf = mix(kf, 1.0, packed ? 0.66 : 0.48);
  float m = kf;
  // the walls: the floor runs flat to about half way out, then rises to the lip
  float wall = smoothstep(0.5, 1.0, d);
  float edge = step(1.0 - 1.15 * fw, d);
  float nearSun = smoothstep(-0.05, 0.4, side);
  float farSun = smoothstep(0.05, -0.4, side);
  // the wall nearest the sun lies in its own shadow, deepening to a one-pixel dark lip
  m *= 1.0 - wall * nearSun * mix(0.06, 0.2, lit);
  m *= 1.0 - edge * nearSun * mix(0.12, 0.3, lit);
  // the far wall faces the sun: back up towards the snow's own value
  m = mix(m, 1.0, 0.65 * lit * wall * farSun);
  // with no sun across it (shade, night, the sun along the groove) the lip is a little darker all round
  m *= 1.0 - 0.1 * edge * (1.0 - lit * abs(vSunU));
  // leaning blue, less than the boots' small floors (a broad groove would read as a violet band)
  oColor = vec4(m, m * 0.985, min(1.0, m * 1.08 + 0.02), 1.0);
  oNormal = vec4(1.0);
}
`;

/** the groove's ribbon: a ring of segments, each from one joint to the next */
function buildSlideTrail(scene, { uTime, uGust }, heightAt) {
  const geom = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(SLIDE_CAP * 4 * 3), 3);
  const att = new THREE.BufferAttribute(new Float32Array(SLIDE_CAP * 4 * 4), 4);
  const mid = new THREE.BufferAttribute(new Float32Array(SLIDE_CAP * 4 * 4), 4);
  for (const a of [pos, att, mid]) a.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', pos);
  geom.setAttribute('aSlide', att);
  geom.setAttribute('aMid', mid);
  const idx = [];
  for (let k = 0; k < SLIDE_CAP; k++) {
    const a = k * 4;
    // vertices: the last joint's left, right, then this joint's left, right
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geom.setIndex(idx);
  geom.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SLIDE_VERT,
    fragmentShader: SLIDE_FRAG,
    uniforms: {
      uPass: U.uPass, uPixOrigin: U.uPixOrigin, uSunDir: U.uSunDir, uSunAmt: U.uSunAmt, uNight: U.uNight, uWeatherGrey: U.uWeatherGrey,
      uShadowMap: U.uShadowMap, uShadowMatrix: U.uShadowMatrix, uShadowOn: U.uShadowOn, uTime, uGust,
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'terrain:slideTrail';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  scene.add(mesh);

  let next = 0, alive = 0;
  let last = null; // the last joint: { x, z, t, along, l: [x, y, z], r: [x, y, z] }
  const joint = (x, z, dx, dz, t, along) => {
    // across: +u to the right of the heading
    const ax = dz * SLIDE_HW * SLIDE_RIM, az = -dx * SLIDE_HW * SLIDE_RIM;
    const lx = x - ax, lz = z - az, rx = x + ax, rz = z + az;
    return { x, z, y: heightAt(x, z) + 0.025, t, along, l: [lx, heightAt(lx, lz) + 0.025, lz], r: [rx, heightAt(rx, rz) + 0.025, rz] };
  };
  const put = (v, j, u, life, packed) => {
    pos.array.set(j[u < 0 ? 'l' : 'r'], v * 3);
    att.array.set([j.t, life, u, j.along], v * 4);
    mid.array.set([j.x, j.y, j.z, packed ? 1 : 0], v * 4);
  };
  const segment = (a, b, life, packed) => {
    const k = next;
    next = (next + 1) % SLIDE_CAP;
    if (alive < SLIDE_CAP) alive++;
    put(k * 4, a, -SLIDE_RIM, life, packed);
    put(k * 4 + 1, a, SLIDE_RIM, life, packed);
    put(k * 4 + 2, b, -SLIDE_RIM, life, packed);
    put(k * 4 + 3, b, SLIDE_RIM, life, packed);
    geom.setDrawRange(0, alive * 6);
    pos.needsUpdate = att.needsUpdate = mid.needsUpdate = true;
  };
  return {
    mesh,
    get count() {
      return alive;
    },
    /** a joint at (x, z) heading ry at time t; a new groove when the last joint is old, far or missing */
    stamp(x, z, ry, t, life, packed) {
      const d = last ? Math.hypot(x - last.x, z - last.z) : 0;
      if (last && t - last.t < 0.6 && d > 0.04 && d < 1.0) {
        const j = joint(x, z, (x - last.x) / d, (z - last.z) / d, t, last.along + d);
        segment(last, j, life, packed);
        last = j;
        return;
      }
      if (last && d <= 0.04 && t - last.t < 0.6) return;
      // a new groove: it starts 0.3 m back, where the sled was when it set off
      const hx = Math.sin(ry), hz = Math.cos(ry);
      const j0 = joint(x - hx * 0.3, z - hz * 0.3, hx, hz, t, 0);
      const j1 = joint(x, z, hx, hz, t, 0.3);
      segment(j0, j1, life, packed);
      last = j1;
    },
    /** the groove breaks here (off the ash) */
    cut() {
      last = null;
    },
    clear() {
      alive = 0;
      next = 0;
      last = null;
      geom.setDrawRange(0, 0);
    },
  };
}

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

/** make the footprint system and register it as world.prints. heightAt: the drawn ground's height; register: false
 *  leaves world.prints alone (a second instance of the system for someone else: life-tracks.js's morning tracks) */
export function buildPrints(ctx, { heightAt = L.height, register = true } = {}) {
  const { scene, world, env } = ctx;
  const geom = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const aPrint = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  aPrint.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('aPrint', aPrint);
  const uTime = { value: 0 };
  const uGust = { value: -1e9 };
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uPass: U.uPass, uPixOrigin: U.uPixOrigin, uSunDir: U.uSunDir, uSunAmt: U.uSunAmt, uNight: U.uNight, uPPU: U.uPPU, uWeatherGrey: U.uWeatherGrey,
      uShadowMap: U.uShadowMap, uShadowMatrix: U.uShadowMatrix, uShadowOn: U.uShadowOn, uTime, uGust,
      uFresh: { value: register ? 1 : 0 },
    },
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
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geom, mat, CAP);
  mesh.name = 'terrain:prints';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // with the ground pools, after the opaque world
  scene.add(mesh);

  const trail = buildSlideTrail(scene, { uTime, uGust }, heightAt);

  let next = 0; // ring buffer slot
  let alive = 0;
  let t = 0;
  let gustIn = 14;
  const lifeNow = () => {
    const w = env?.weather;
    return w === 'storm' ? 25 : w === 'snow' || w === 'rain' ? 45 : 90;
  };

  const prints = {
    kinds: Object.keys(PRINT_KINDS),
    cap: CAP,
    get count() {
      return alive;
    },
    /** the toboggan's groove: its segments alive */
    get slides() {
      return trail.count;
    },
    trail: trail.mesh,
    /** stamp one print; returns false where the ground takes none (not ash, unless the ash fall covers it) */
    stamp({ x, z, ry = 0, kind = 'boot', side = 0, scale = 1 } = {}) {
      const K = PRINT_KINDS[kind] || PRINT_KINDS.boot;
      const s = world.surfaceAt ? world.surfaceAt(x, z) : L.surfaceAt(x, z);
      const cover = (env?.snowCover ?? 0) > 0.35;
      const soft = s === 'ash' || (cover && (s === 'cinder' || s === 'crust' || s === 'stone'));
      const takes = soft && L.stairAt(x, z) === null && L.bridgeAt(x, z) === null && !world.onSurface?.(x, z);
      if (kind === 'slide') {
        // the toboggan's groove: a joint on its ribbon (it breaks off the ash)
        if (!takes) {
          trail.cut();
          return false;
        }
        trail.stamp(x, z, ry, t, lifeNow(), false);
        return true;
      }
      if (!takes) return false;
      const n = L.normalAt(x, z, 0.3);
      _y.set(n[0], n[1], n[2]);
      // local x across the foot, local z along it (three.js rotation.y), laid on the slope
      _z.set(Math.sin(ry), 0, Math.cos(ry));
      _z.addScaledVector(_y, -_z.dot(_y)).normalize();
      _x.crossVectors(_y, _z).normalize();
      const rx = K.rx * scale, rz = K.rz * scale;
      const y = heightAt(x, z) + 0.025;
      _m.set(_x.x * rx, _y.x, _z.x * rz, x, _x.y * rx, _y.y, _z.y * rz, y, _x.z * rx, _y.z, _z.z * rz, z, 0, 0, 0, 1);
      const i = next;
      next = (next + 1) % CAP;
      if (alive < CAP) alive++;
      _m.toArray(mesh.instanceMatrix.array, i * 16);
      const a = aPrint.array;
      a[i * 4] = t;
      // (on paving under the ash cover, or a trodden track's ash: a tone fainter)
      const firm = s !== 'ash' || L.pathAt(x, z).d < 1.0;
      a[i * 4 + 1] = lifeNow() * (firm ? 0.6 : 1);
      a[i * 4 + 2] = K.shape + (firm ? 8 : 0);
      a[i * 4 + 3] = side < 0 ? -1 : 1;
      mesh.count = alive;
      mesh.instanceMatrix.needsUpdate = true;
      aPrint.needsUpdate = true;
      return true;
    },
    clear() {
      alive = 0;
      next = 0;
      mesh.count = 0;
      trail.clear();
    },
    /** fresh ash: every print alive now fades out over 1.5 s */
    gust() {
      uGust.value = t;
    },
    update(dt) {
      t += dt;
      uTime.value = t;
      // the Fire blizzard's gusts take the older prints at once, every 10 to 20 s
      if (env?.weather === 'storm') {
        gustIn -= dt;
        if (gustIn <= 0) {
          uGust.value = t - 4; // prints younger than 4 s survive the gust
          gustIn = 10 + ((t * 7.31) % 10);
        }
      }
    },
    mesh,
  };
  if (register) world.prints = prints;
  return prints;
}
