import * as THREE from 'three';
import { paletteTexture, ramp, rampTones, defineRamp, hasRamp } from './palette.js';

// One material type for the whole world. A surface is a colour ramp plus a few knobs; the shader
// works out a light level (sun, sky, shadow, lamps, texture) and picks a ramp tone with an ordered
// dither, so every surface comes out as clean pixel art with hand-picked colours.
//
// Shared uniforms (U) are written once a frame by the engine and the environment, so time of day,
// season, weather, wind and lamps reach every material at once.

export const MAX_LIGHTS = 24; // Homestead's light count (and every scene's until it calls engine.setLightCap)
/** the most lights a scene can ask for with engine.setLightCap (the crypt asks for 48) */
export const LIGHT_CAP_MAX = 64;

export const U = {
  uTime: { value: 0 },
  uPass: { value: 0 }, // 0 main, 1 shadow depth
  uPalette: { value: paletteTexture },
  uSeason: { value: 1 }, // 0 spring .. 3 winter, fractions blend (wraps)
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.45).normalize() },
  uSunAmt: { value: 1 }, // how much the sun (or moon) lights things
  uSunTint: { value: new THREE.Vector3(1, 1, 1) },
  uShadeTint: { value: new THREE.Vector3(1, 1, 1) },
  uSkyAmt: { value: 1 },
  uShadowMap: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
  uShadowSoft: { value: 1.6 },
  uShadowSoftPx: { value: 5.5 }, // soft-shadow kernel radius in art pixels (penumbra band about 9 px)
  uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, -999, 0, 1)) },
  uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
  uLightCount: { value: 0 },
  uLamps: { value: 0 }, // 0 day .. 1 night (windows and lanterns)
  uSnow: { value: 0 }, // snow cover on top surfaces
  uNight: { value: 0 }, // 0 day .. 1 night by the clock (env; a stormy afternoon is not night)
  // snow at night (round F): x tones lower, y share of the surface's world mottle kept, z share of the speckle
  // siblings' strength kept, w a further dimming (lamp pools keep their tones)
  uSnowNight: { value: new THREE.Vector4(1.5, 0.3, 0.7, 0.88) },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uWeatherDark: { value: 1 }, // the weather's darkening of the light: 1 clear, 0.92 cloudy / fog / snow, 0.8 rain, 0.66 storm (env; at night half as much)
  uWeatherGrey: { value: 0 }, // the weather's greying of the light: 0 clear, 0.25 cloudy, 0.4-0.45 snow / fog, 0.55 rain, 0.7 storm (env)
  uWind: { value: new THREE.Vector4(0.8, 0.6, 0.35, 0) }, // xy direction, z strength, w gust phase
  uPPU: { value: 20 }, // art pixels per world unit (zoom)
  uPixOrigin: { value: new THREE.Vector2() }, // integer pixel offset, keeps dither and grain locked to the world
  uCloudShadow: { value: 0.35 },
  uCloudOffset: { value: new THREE.Vector2() },
  uCloudScale: { value: 0.022 },
  uCamDir: { value: new THREE.Vector3(0, -0.5, -0.86) }, // direction the camera looks
  // lamp pools on the ground reach this much further along the view's depth (round E): the 30 degree tilt squashes a
  // round pool into a flat 2:1 ellipse on screen, while the references' lamp fields read round (1 = off)
  uLampStretch: { value: 1.3 },
  // (Ember Forge look round 4, R4-L3) the lamp pools' look. As it stands (the defaults) a pool adds its lamp's colour
  // on top of the full night tint in four even dithered steps, which on pale stone under a blue moon comes out salmon
  // pink in hard rings. uLampLook: x how fast the pool's own warm fill takes the cool light's place (the share is
  // lampQ times this, capped at 1; 0 = off, the light stacks as before), y the steps per unit of light on a square
  // root scale (the outer rings small, the inner ones larger: a soft falloff; 0 = the four even steps), z the core's
  // gain on the ground, w a ring's gain. uLampWarmC: the warm fill's colour (times the tint's luminance). Only the
  // forge profile changes them (env.setProfile), so no other world moves.
  uLampLook: { value: new THREE.Vector4(0, 0, 2.625, 1.35) },
  // (Ember Forge look round 4, R4-L1) the key light's gain on what these materials draw (the land, buildings, props,
  // characters, foliage): a multiply on the sun tint where a face is lit. The clouds, the lava's crust, the water and
  // the smoke read uSunTint themselves and do not take it, so the forge's dark ash and basalt can be exposed for the
  // sun without the cloud sea burning out. x the gain (1 everywhere but in the forge's hours, env.js FORGE_KEYS
  // `gain`), y the share of it that strongly coloured surfaces keep (1 = all of it): at the gain that lifts grey ash
  // to a pale sunlit stone, the orange tile roofs clipped to a neon slab and outshone the lava
  uLitGain: { value: new THREE.Vector2(1, 1) },
  uLampWarmC: { value: new THREE.Vector3(0.95, 0.68, 0.34) },
  // how many ramp tones a full pool lifts the surface (2.4 as it always was: a pool's heart sits flat on the top tone;
  // the forge takes less, so paving joints and plank lines still show inside a pool)
  uLampTone: { value: 2.4 },
  // ---- crypt options (Nov 8, engine A; docs/ARCHITECTURE.md "Crypt light and surfaces"). Only materials that opt in
  // read these, so Homestead's shaders never see them.
  // light bounds (engine.setLightCap path): per light slot, the box's min corner + feather (m, outside the box) and
  // max corner + 1 when the light is bounded (0 = no box)
  uLightBoxMin: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(-1e5, -1e5, -1e5, 0)) },
  uLightBoxMax: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(1e5, 1e5, 1e5, 0)) },
  // facing cut: x on (0..1), y..z the band of facing (outer side towards the camera, -1..1) over which a wall drops
  uCut: { value: new THREE.Vector4(1, 0.1, 0.4, 0) },
  // section caps (the cut tops of walls and of things in the bubble): x ramp, y its tones, z lampK; look: x lift,
  // y sunK, z skyK, w grain (set with setCutCap; the default ramp is crypt.cut.cap, defined on first use)
  uCapRamp: { value: new THREE.Vector4(0, 2, 1, 0) },
  uCapLook: { value: new THREE.Vector4(-0.02, 0.12, 0.42, 0.06) },
  // the see-through bubble: xyz its centre (the played hero's chest), w radius (0 = off); K: x amount 0..1, y the
  // floor line (only what is above it is cut), z depth margin (m in front of the centre), w the dithered rim (m)
  uBubble: { value: new THREE.Vector4(0, 0, 0, 0) },
  uBubbleK: { value: new THREE.Vector4(0, -1e4, 0.6, 0.12) },
  // x 1 = the hole is open to the top of the screen (a slot as wide as the circle above its centre, so nothing is
  // left floating over the hero: a column comes out as a stump), 0 = a round hole
  uBubbleO: { value: new THREE.Vector4(1, 0, 0, 0) },
  // cover (moss and frost): x moss amount multiplier, y frost multiplier, z extra frost in any season (the Frost
  // air), w unused
  uCover: { value: new THREE.Vector4(1, 1, 0, 0) },
  // ---- Ember Forge options (Nov 24, world four; docs/forge/notes/engine-ready.md). Only materials and shaders that opt
  // in read these, so the other scenes never see them. env's forge profile writes them.
  // the lava heat: how hot the volcano runs now (0..1, about 0.5 a normal day), and a kick after each eruption
  uLavaHeat: { value: 0.5 },
  uLavaPulse: { value: 0 },
  // 1 while the forge composite decodes the heat mask (env's forge profile): materials with `heat` write it then
  uHeatOn: { value: 0 },
  // (look round 1) the lava's red bounce on what stands near it (walls, column faces), read only by materials built
  // with the forge's ISLE_FGLAVA define (setForgeLava, the forge profile): a map of the lava round the island (r the
  // distance to the nearest lava over uFgLavaK.w m, g its height, b..a the direction to it), its bounds (x0, z0, 1/w,
  // 1/d), the strength (x 0..1, y reach m, z height reach m, w the map's distance range m) and the colour (linear)
  uFgLava: { value: null },
  uFgLavaB: { value: new THREE.Vector4(0, 0, 0, 0) },
  uFgLavaK: { value: new THREE.Vector4(0, 7, 6, 10) },
  uFgLavaC: { value: new THREE.Vector3(0.5, 0.12, 0.04) },
  // (look round 2, R2-S1) the warm bounce round the Lowlands' ember vents and hot pools, read with the lava's under
  // ISLE_FGLAVA: a map (r the pool's strength 0..1 with its falloff baked in, g the ground's height like the lava map,
  // b 0 an ember vent .. 1 a hot pool), its bounds (x0, z0, 1/w, 1/d), the strength (x 0..1, y the height it reaches
  // over the ground, m) and the two colours (linear): vent, hot pool. x 0 (the default) skips it
  uFgWarm: { value: null },
  uFgWarmB: { value: new THREE.Vector4(0, 0, 0, 0) },
  uFgWarmK: { value: new THREE.Vector4(0, 2.5, 0, 0) },
  uFgWarmC: { value: new THREE.Vector3(0.42, 0.12, 0.03) },
  uFgWarmD: { value: new THREE.Vector3(0.22, 0.13, 0.06) },
  // (look round 4, finisher) the lit town's fill: rgb its amber (added at full strength), w the least share a lit
  // texel takes (so the fill ends in a dithered edge of clear amber, never a wide dim brown wash)
  uFgTownC: { value: new THREE.Vector4(1.0, 0.56, 0.16, 0.34) },
  // x: how far up a roof or any other up-facing face the fill reaches (m; walls take uFgWarmK.w), y: the fill's steps,
  // z: how fast the cool tint under it turns warm, w: the amber's gain
  uFgTownK: { value: new THREE.Vector4(1.3, 5, 1.6, 0.8) },
  // tone steps the fill lifts the surface under it at full strength
  uFgTownTone: { value: 0 },
  // a fire's core in the town's fill (scenes/forge/sky-town.js): x: the map's blue at a town texel with no core (1 = no
  // cores, the blue is the amber's gain as before), y: the core's amber gain, z: its flicker now, w: its tone lift
  uFgTownF: { value: new THREE.Vector4(1, 0, 0, 0) },
};

/**
 * (Ember Forge) The heat mask in custom shaders: put HEAT_GLSL in the fragment shader, share `uHeatOn: U.uHeatOn`,
 * and end with `oNormal.a = isleHeatA(oNormal.a, h);` (h 0..1). It packs the outline weight w (0..1, or below 0 the
 * water flag) and the heat into the normal target's alpha: 4 + q + (w < 0 ? 0.75 : w * 0.5), q = round(h * 8) in 1..8.
 * No heat (or the forge composite off) keeps w as it was; the sea flag (w over 1.5) is never coded.
 */
export const HEAT_GLSL = /* glsl */ `
uniform float uHeatOn;
float isleHeatA(float w, float h) {
  float q = floor(clamp(h, 0.0, 1.0) * 8.0 + 0.5);
  if (q < 0.5 || uHeatOn < 0.5 || w > 1.5) return w;
  return 4.0 + q + (w < 0.0 ? 0.75 : clamp(w, 0.0, 1.0) * 0.5);
}
`;
/** the JS twin of isleHeatA (for tests and tools) */
export function heatAlpha(w, h) {
  const q = Math.floor(Math.min(1, Math.max(0, h)) * 8 + 0.5);
  if (q < 0.5 || w > 1.5) return w;
  return 4 + q + (w < 0 ? 0.75 : Math.min(1, Math.max(0, w)) * 0.5);
}

const COMMON = /* glsl */ `
uniform float uTime;
uniform float uPass;
uniform vec4 uWind;
uniform float uPPU;
float iHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float iHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float iNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(iHash3(i), iHash3(i + vec3(1, 0, 0)), f.x), mix(iHash3(i + vec3(0, 1, 0)), iHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(iHash3(i + vec3(0, 0, 1)), iHash3(i + vec3(1, 0, 1)), f.x), mix(iHash3(i + vec3(0, 1, 1)), iHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float iNoise2(vec2 p) { return iNoise(vec3(p, 0.5)); }
float iFbm(vec2 p) { return iNoise2(p) * 0.55 + iNoise2(p * 2.07 + 3.1) * 0.3 + iNoise2(p * 4.3 + 7.7) * 0.15; }
`;

// ---- flicker kinds (crypt, Nov 8): one set of curves for engine lights (core.js, on the CPU) and for emissive
// instances (the material option emissiveFlicker, in the vertex shader), so a flame and its light can breathe
// together. Integer hashes in both, so the GPU and the CPU agree.
/** flicker kind -> id in the shaders */
export const FLICKER_ID = { candle: 1, torch: 2, brazier: 3, lantern: 4, moth: 5, breath: 6 };
/** each kind's default amount (DESIGN.md section 11: candle 0.08, torch 0.15, brazier 0.25, lanterns 0.1) */
export const FLICKER_AMT = { candle: 0.08, torch: 0.15, brazier: 0.25, lantern: 0.1, moth: 0.06, breath: 0.2 };
export const FLICKER_GLSL = /* glsl */ `
uint isleFH(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float isleFR(float i) { return float(isleFH(uint(max(i, 0.0)))) * (1.0 / 4294967296.0); }
float isleFN(float x) { float i = floor(x); float f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(isleFR(i), isleFR(i + 1.0), f); }
// the seed of a flame at world (x, z): the same as flickerSeed(x, z) in JS
float isleFSeed(vec2 xz) {
  ivec2 q = ivec2(floor(xz * 4.0)) + 32768;
  return float(isleFH(uint(q.x) * 73856093u ^ uint(q.y) * 19349663u)) * (100.0 / 4294967296.0);
}
// a light's multiplier (1 = steady) for flicker kind k (FLICKER_ID) at time t, seed s, amount a
float isleFlicker(float k, float t, float s, float a) {
  if (k < 1.5) { // candle: a quick small shiver, now and then a short gutter
    float g = max(0.0, isleFN(t * 0.37 + s * 2.7) - 0.8) * 5.0;
    return 1.0 - a * (0.6 * isleFN(t * 7.3 + s) + 0.4 * isleFN(t * 17.1 + s * 1.3)) - a * 2.5 * g * isleFN(t * 23.0 + s * 0.7);
  }
  if (k < 2.5) return 1.0 - a * (0.5 * isleFN(t * 9.7 + s) + 0.3 * isleFN(t * 21.3 + s * 1.7) + 0.2 * isleFN(t * 2.3 + s * 3.1)); // torch: lively
  if (k < 3.5) return 1.0 - a * (0.5 * isleFN(t * 2.9 + s) + 0.3 * isleFN(t * 7.7 + s * 1.9) + 0.2 * isleFN(t * 19.3 + s * 2.3)); // brazier: a slow heave and a crackle
  if (k < 4.5) return 1.0 - a * isleFN(t * 5.3 + s) * (0.5 + 0.5 * isleFN(t * 1.1 + s * 2.1)); // lantern: steady, a little shiver
  if (k < 5.5) return 1.0 - a * (0.6 * (0.5 + 0.5 * sin(t * 1.7 + s)) + 0.4 * isleFN(t * 3.1 + s)); // moth: a gentle breath
  return 1.0 - a * (0.5 + 0.5 * sin(t * 0.9 + s)); // breath: slow (the deep glow, the founder's lantern)
}
`;
const fHash = (x) => {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
};
const fRand = (i) => fHash(Math.max(0, i)) / 4294967296;
function fNoise(x) {
  const i = Math.floor(x);
  let f = x - i;
  f = f * f * (3 - 2 * f);
  const a = fRand(i);
  return a + (fRand(i + 1) - a) * f;
}
/** the seed of a flame at world (x, z), as the shaders work it out for an emissiveFlicker instance standing there */
export function flickerSeed(x, z) {
  const qx = Math.floor(x * 4) + 32768;
  const qz = Math.floor(z * 4) + 32768;
  return (fHash((Math.imul(qx, 73856093) ^ Math.imul(qz, 19349663)) >>> 0) / 4294967296) * 100;
}
/** a light's intensity multiplier (1 = steady) for a flicker kind ('candle', 'torch', ...) at time t, seed s, amount a */
export function flickerAt(kind, t, s, a = FLICKER_AMT[kind] ?? 0.1) {
  const k = FLICKER_ID[kind] ?? 0;
  if (k === 1) {
    const g = Math.max(0, fNoise(t * 0.37 + s * 2.7) - 0.8) * 5;
    return 1 - a * (0.6 * fNoise(t * 7.3 + s) + 0.4 * fNoise(t * 17.1 + s * 1.3)) - a * 2.5 * g * fNoise(t * 23 + s * 0.7);
  }
  if (k === 2) return 1 - a * (0.5 * fNoise(t * 9.7 + s) + 0.3 * fNoise(t * 21.3 + s * 1.7) + 0.2 * fNoise(t * 2.3 + s * 3.1));
  if (k === 3) return 1 - a * (0.5 * fNoise(t * 2.9 + s) + 0.3 * fNoise(t * 7.7 + s * 1.9) + 0.2 * fNoise(t * 19.3 + s * 2.3));
  if (k === 4) return 1 - a * fNoise(t * 5.3 + s) * (0.5 + 0.5 * fNoise(t * 1.1 + s * 2.1));
  if (k === 5) return 1 - a * (0.6 * (0.5 + 0.5 * Math.sin(t * 1.7 + s)) + 0.4 * fNoise(t * 3.1 + s));
  if (k === 6) return 1 - a * (0.5 + 0.5 * Math.sin(t * 0.9 + s));
  return 1;
}

const VERT = /* glsl */ `
${COMMON}
uniform float uWindAmt;
uniform float uWindHeight;
uniform float uWindFlutter;
out vec3 vWorld;
out vec3 vNormalW;
out vec3 vLocal;
out vec3 vLocalN;
out vec2 vUv;
out vec3 vVar;
#ifdef ISLE_SPLAT
in vec4 aSplat;
out vec4 vSplat;
#endif
#ifdef ISLE_SPLAT2
in vec4 aSplat2;
out vec4 vSplat2;
#endif
#ifdef ISLE_WATER
in float aDepth;
in vec2 aFlow;
out float vDepth;
out vec2 vFlow;
#endif
#ifdef ISLE_CUT
// the facing cut: aCut = (outward x, outward z, the stub's height, the wall's top or -1 to hide when cut); geo.js
// cutWall() writes it, an untagged vertex (0, 0, 0, 0) is never cut
in vec4 aCut;
uniform vec4 uCut;
uniform vec3 uCamDir;
out float vCutCap;
#endif
#ifdef ISLE_EFLICK
uniform vec2 uEFlick; // x flicker kind (FLICKER_ID), y amount
out float vEFlick;
${FLICKER_GLSL}
#endif

void main() {
  vec3 pos = position;
  vec3 nrm = normal;
  vLocal = pos;
  vLocalN = nrm;
  vUv = uv;
  vec4 wp = vec4(pos, 1.0);
  vec3 root = vec3(0.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  // the inverse transpose, so unevenly scaled instances keep true normals (Nov 14, monastery look round 1; before it
  // they shaded as if steeper). Uniformly scaled instances are unchanged.
  nrm = transpose(inverse(mat3(instanceMatrix))) * nrm;
  root = instanceMatrix[3].xyz;
#endif
  root = (modelMatrix * vec4(root, 1.0)).xyz;
  wp = modelMatrix * wp;
  vec3 nW = normalize(mat3(modelMatrix) * nrm);
#ifdef ISLE_WIND
  {
    float h = clamp((wp.y - root.y) / uWindHeight, 0.0, 1.5);
    float ph = dot(root.xz, vec2(0.37, 0.61));
    float gust = 0.55 + 0.45 * sin(uTime * 0.63 + ph * 0.11) * sin(uTime * 0.27 + ph * 0.047 + 1.3);
    float wave = sin(uTime * 1.9 + ph) * 0.55 + sin(uTime * 3.3 + ph * 1.7) * 0.25;
    float flutter = sin(uTime * 9.0 + dot(wp.xyz, vec3(3.1, 2.3, 2.7))) * uWindFlutter;
    float bend = uWindAmt * h * h * uWind.z * (gust + wave * 0.4) + flutter * h * uWind.z;
    wp.xz += normalize(uWind.xy + 1e-4) * bend;
    wp.y -= abs(bend) * 0.2 * h;
  }
#endif
#ifdef ISLE_CUT
  vCutCap = 0.0;
  if (dot(aCut.xy, aCut.xy) > 0.25) {
    // a wall whose outer side turns towards the camera drops to its stub: every vertex above the cut height is
    // clamped onto it, so the wall comes out as a real stub whose top (the clamped faces) is the section cap. During
    // a turn the cut slides down from the wall's top. Things hung on the wall (aCut.w = -1) vanish once it is cut.
    vec2 toCam = -normalize(uCamDir.xz + vec2(1e-5, 0.0));
    float k = uCut.x * smoothstep(uCut.y, uCut.z, dot(aCut.xy, toCam));
    if (k > 0.0) {
      if (aCut.w < -0.5) {
        if (k > 0.5) {
          vWorld = wp.xyz;
          vNormalW = nW;
          vVar = vec3(0.5, 0.0, 0.0);
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
      } else {
        float hc = mix(aCut.w > aCut.z ? aCut.w : aCut.z + 8.0, aCut.z, k);
        if (wp.y > hc) {
          wp.y = hc;
          vCutCap = 1.0;
        }
      }
    }
  }
#endif
  vWorld = wp.xyz;
  vNormalW = nW;
  vVar = vec3(0.5, 0.0, 0.0);
#ifdef USE_COLOR
  vVar = color.rgb;
#endif
#ifdef USE_INSTANCING_COLOR
  // per-instance variation adds to per-vertex variation
  vVar.x += instanceColor.x - 0.5;
  vVar.y = max(vVar.y, instanceColor.y);
  vVar.z = max(vVar.z, instanceColor.z);
#endif
#ifdef ISLE_SPLAT
  vSplat = aSplat;
#endif
#ifdef ISLE_SPLAT2
  vSplat2 = aSplat2;
#endif
#ifdef ISLE_WATER
  vDepth = aDepth;
  vFlow = aFlow;
#endif
#ifdef ISLE_EFLICK
  {
    // per-instance emissive flicker: each instance (or mesh) gets its own phase from where it stands; merged flames
    // can carry a seed offset in the colour's z (makeVaryingMaterial)
    vec3 fr = root;
#ifdef USE_COLOR
    fr.x += color.z * 37.0;
#endif
    vEFlick = isleFlicker(uEFlick.x, uTime, isleFSeed(fr.xz), uEFlick.y);
  }
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
${COMMON}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;

uniform sampler2D uPalette;
uniform float uSeason;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform float uSkyAmt;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
uniform float uShadowSoft;
uniform float uShadowSoftPx;
uniform vec4 uLightPos[ISLE_NLIGHTS];
uniform vec4 uLightCol[ISLE_NLIGHTS];
uniform int uLightCount;
#ifdef ISLE_LIGHTX
uniform vec4 uLightBoxMin[ISLE_NLIGHTS];
uniform vec4 uLightBoxMax[ISLE_NLIGHTS];
#endif
uniform float uLamps;
uniform float uSnow;
uniform float uNight;
uniform vec4 uSnowNight;
uniform float uWet;
uniform float uRain;
uniform vec2 uPixOrigin;
uniform float uCloudShadow;
uniform vec2 uCloudOffset;
uniform float uCloudScale;
uniform vec3 uCamDir;
uniform float uLampStretch;
uniform vec4 uLampLook;
uniform vec2 uLitGain;
uniform float uLampTone;
uniform vec3 uLampWarmC;

uniform float uRamp;
uniform float uRamp2;
uniform float uTones;
uniform float uTones2;
uniform float uLift;
uniform float uSunK;
uniform float uSkyK;
uniform float uWrap;
uniform float uGrain;
uniform float uMottle;
uniform float uMottleScale;
uniform float uDitherW;
#ifdef ISLE_DNOISE
uniform float uDitherNoise;
#endif
uniform float uOutlineW;
uniform vec3 uEmissive;
uniform float uEmissiveDay;
uniform float uEmissiveNight;
uniform float uGlow;
uniform float uSnowAffect;
uniform float uWetAffect;
uniform float uLeafCut;
uniform float uPattern;
uniform vec2 uPatternSize;
uniform float uPatternAmt;
uniform float uShadowRecv;
uniform float uLampK;
#ifdef ISLE_FADEY
uniform vec4 uFadeY; // the vertical dissolve (fadeY): x whole above, y gone below; z gone above, w whole again below (feet)
#endif
#ifdef ISLE_SECTION
uniform vec4 uCapRamp;
uniform vec4 uCapLook;
uniform vec2 uCapOwn; // the material's own cap ramp and tones (x -1 = the shared one)
#endif
#ifdef ISLE_CUT
in float vCutCap;
#endif
#ifdef ISLE_BUBBLE
uniform vec4 uBubble;
uniform vec4 uBubbleK;
uniform vec4 uBubbleO;
uniform mat4 projectionMatrix;
#endif
#ifdef ISLE_COVER
uniform vec4 uCover;
uniform vec4 uCoverRamps; // x moss ramp, y its tones, z frost ramp, w its tones
uniform vec4 uCoverAmt; // x moss amount, y frost amount (winter), z..w the up-facing band (normal y)
uniform vec4 uCoverOpt; // x patch scale (1/m), y how much the pattern's seams hold it, z light shift, w dithered edge
#endif
#ifdef ISLE_EFLICK
in float vEFlick;
#endif
#ifdef ISLE_FGLAVA
// (Ember Forge, look round 1) the lava's red bounce (U.uFgLava*, setForgeLava)
uniform sampler2D uFgLava;
uniform vec4 uFgLavaB;
uniform vec4 uFgLavaK;
uniform vec3 uFgLavaC;
uniform sampler2D uFgWarm;
uniform vec4 uFgWarmB;
uniform vec4 uFgWarmK;
uniform vec3 uFgWarmC;
uniform vec3 uFgWarmD;
uniform vec4 uFgTownC;
uniform vec4 uFgTownK;
uniform float uFgTownTone;
uniform vec4 uFgTownF;
#endif
#ifdef ISLE_GLINT
// (Ember Forge, the Lowlands) glossy glass: sparse specks of the key light and the lava's red (glint 0..1)
uniform float uGlint;
#endif
#ifdef ISLE_HEAT
// (Ember Forge) the heat mask: this surface's heat, how much of it follows the lava heat
uniform float uHeat;
uniform float uHeatLava;
uniform float uLavaHeat;
HEAT_GLSL_TEXT
#endif
#ifdef ISLE_SPECK
uniform float uSpeckle;
// speckle poles: luminance-normalised linear colours the siblings lean towards (same value, other hue)
const vec3 SP_LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 SP_KHAKI = vec3(1.117, 1.008, 0.570); // khaki, sRGB #a39c78 (warm pole for greens, greys, creams)
const vec3 SP_TAN = vec3(1.555, 0.896, 0.390); // tan, sRGB #ab855a (warm pole for terracotta, wood, soil)
const vec3 SP_COOL = vec3(0.671, 1.081, 1.165); // teal grey, sRGB #7f9ea3
const vec3 SP_LILAC = vec3(1.025, 0.963, 1.297); // pale lilac, sRGB #b4afc8 (cool pole on snow)
// cheap 2D value noise for the speckle field (4 hashes)
float spNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iHash(i), iHash(i + vec2(1.0, 0.0)), f.x), mix(iHash(i + vec2(0.0, 1.0)), iHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
#endif
#ifdef ISLE_SPLAT
uniform vec4 uSplatRamps;
uniform vec4 uSplatTones;
in vec4 vSplat;
#endif
#ifdef ISLE_SPLAT2
uniform vec4 uSplatRamps2;
uniform vec4 uSplatTones2;
in vec4 vSplat2;
#endif
#ifdef ISLE_SPLATJIT
uniform float uSplatDither;
uniform float uSplatRag;
uniform float uSplatRagScale;
#endif
#ifdef ISLE_WATER
uniform float uDeepAt;
uniform float uFlowSpeed;
in float vDepth;
in vec2 vFlow;
#endif

in vec3 vWorld;
in vec3 vNormalW;
in vec3 vLocal;
in vec3 vLocalN;
in vec2 vUv;
in vec3 vVar;

float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}

vec3 pal(float r, float tone, float season) {
  return texelFetch(uPalette, ivec2(int(tone), int(r) * 4 + int(season)), 0).rgb;
}

const vec2 POISSON[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));

// Soft cast shadows: the 12 taps spread over a disc of uShadowSoftPx art pixels (so the penumbra is the same
// width on screen at every zoom), never narrower than the old uShadowSoft texels. n = normal for the offset,
// ng = the surface's own plane: each tap compares against that plane's depth at the tap (receiver-plane bias),
// so a wide kernel doesn't shade its own ground at low sun. Returns the lit fraction.
float shadowAt(vec3 wp, vec3 n, vec3 ng) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + n * 0.06, 1.0);
  vec3 s = sc.xyz / sc.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  // rows of the orthographic shadow matrix: uv axes (a = uv per metre) and depth (b = depth per metre)
  vec3 r0 = vec3(uShadowMatrix[0][0], uShadowMatrix[1][0], uShadowMatrix[2][0]);
  vec3 r1 = vec3(uShadowMatrix[0][1], uShadowMatrix[1][1], uShadowMatrix[2][1]);
  vec3 r2 = vec3(uShadowMatrix[0][2], uShadowMatrix[1][2], uShadowMatrix[2][2]);
  float ia = inversesqrt(dot(r0, r0));
  float b = length(r2);
  float rad = max(uShadowSoftPx / (uPPU * ia), uShadowTexel.x * uShadowSoft);
  // depth slope of the receiving plane (metres of depth per metre across), capped for faces within 5 degrees of
  // the light direction (grazing walls and low-sun ground keep the right slope, so they don't speckle themselves)
  float ndl = max(-dot(ng, r2) / b, 0.08);
  vec2 gm = vec2(dot(ng, r0), dot(ng, r1)) * ia / ndl;
  gm *= min(1.0, 12.0 / max(length(gm), 1e-4));
  vec2 g = gm * b * ia;
  float bias = 0.0009;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = POISSON[i] * rad;
    sum += step(s.z + dot(g, o) - bias, texture(uShadowMap, s.xy + o).r);
  }
  return sum / 12.0;
}

// texture patterns in object space, metres; return a light offset in tones
float pattern(vec2 p, float kind) {
  float px = 1.0 / uPPU; // one art pixel in metres
  vec2 sz = uPatternSize;
  if (kind < 0.5) return 0.0;
  if (kind < 1.5) {
    // planks: horizontal boards, staggered seams, a dark line between boards
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float len = sz.x * (0.7 + 0.6 * iHash(vec2(row, 3.0)));
    float off = iHash(vec2(row, 7.0)) * len;
    float col = floor((p.x + off) / len);
    float fx = p.x + off - col * len;
    float seam = step(fy, px * 0.9) + step(fx, px * 0.9) * 0.8;
    float v = (iHash(vec2(row, col)) - 0.5) * 0.9;
    return v - seam * 1.6;
  }
  if (kind < 2.5) {
    // tiles / shingles: staggered rows, overlap shadow under each row, per-tile variation
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float off = mod(row, 2.0) * 0.5 * sz.x;
    float col = floor((p.x + off) / sz.x);
    float fx = p.x + off - col * sz.x;
    float h = iHash(vec2(row * 1.7, col));
    float under = step(fy, px * 1.2);
    float gap = step(fx, px * 0.8) * 0.6;
    float blot = iFbm(p * 0.9) - 0.5;
    return (h - 0.5) * 1.1 + blot * 1.4 - under * 1.4 - gap;
  }
  if (kind < 3.5) {
    // stones (rough voronoi): cells with dark mortar
    vec2 g = p / sz.x;
    vec2 i0 = floor(g);
    float d1 = 9.0, d2 = 9.0; vec2 best = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i0 + vec2(x, y);
      vec2 o = c + vec2(iHash(c), iHash(c + 17.3)) * 0.8 + 0.1;
      float d = length(g - o);
      if (d < d1) { d2 = d1; d1 = d; best = c; } else if (d < d2) { d2 = d; }
    }
    float edge = (d2 - d1) * sz.x * uPPU; // pixels to the cell border
    float mortar = 1.0 - step(1.1, edge);
    return (iHash(best) - 0.5) * 1.3 - mortar * 1.8 + (1.0 - smoothstep(0.0, 4.0, edge)) * -0.3;
  }
  if (kind < 4.5) {
    // log rows: rounded horizontal logs, light on top, dark underneath
    float row = floor(p.y / sz.y);
    float fy = (p.y - row * sz.y) / sz.y;
    float round_ = sin(fy * 3.14159);
    float gap = step(fy * sz.y, px * 1.1);
    return (round_ - 0.6) * 1.4 + (fy - 0.5) * 0.8 - gap * 1.6 + (iHash(vec2(row, floor(p.x / 0.7))) - 0.5) * 0.5;
  }
  if (kind < 5.5) {
    // thatch / straw / bark: vertical streaks
    float s = iNoise(vec3(p.x * 9.0 / sz.x, p.y * 1.3 / sz.y, 0.0));
    float s2 = iHash(vec2(floor(p.x * uPPU), floor(p.y * uPPU * 0.25)));
    return (s - 0.5) * 1.6 + (s2 - 0.5) * 0.8;
  }
  if (kind < 6.5) {
    // bricks
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float off = mod(row, 2.0) * 0.5 * sz.x;
    float col = floor((p.x + off) / sz.x);
    float fx = p.x + off - col * sz.x;
    float m = max(step(fy, px), step(fx, px));
    return (iHash(vec2(row, col)) - 0.5) * 0.9 - m * 1.7;
  }
  if (kind < 7.5) {
    // blocks: coarse cells, each its own tone, rows shifted (blocky dither of soil and stone cross-sections);
    // a few cells carry a one-pixel crack along their top
    vec2 g = p / sz;
    float row = floor(g.y);
    vec2 c = vec2(floor(g.x + iHash(vec2(row, 2.0)) * 7.0), row);
    float h = iHash(c * 1.37 + 5.1);
    float h2 = iHash(c * 2.11 + 9.7);
    float fy = (row + 1.0 - g.y) * sz.y * uPPU;
    return (h - 0.5) * 1.25 - step(fy, 1.0) * step(0.8, h2) * 1.1;
  }
#ifdef ISLE_PATTERN2
  if (kind < 8.5) {
    // flagstones (crypt floors): rows of rectangular slabs about patternSize, every row a different height and every
    // joint shifted, so no two slabs match; a one-pixel seam, a tone per slab, a worn darker rim one pixel inside the
    // seam, and a hairline crack across about one slab in six
    float gy = p.y / sz.y;
    float r0 = floor(gy);
    float row = gy < r0 + (iHash(vec2(r0, 41.0)) - 0.5) * 0.5 ? r0 - 1.0 : r0;
    float ya = row + (iHash(vec2(row, 41.0)) - 0.5) * 0.5;
    float yb = row + 1.0 + (iHash(vec2(row + 1.0, 41.0)) - 0.5) * 0.5;
    if (gy >= yb) { row += 1.0; ya = yb; yb = row + 1.0 + (iHash(vec2(row + 1.0, 41.0)) - 0.5) * 0.5; }
    float len = sz.x * (0.8 + 0.45 * iHash(vec2(row, 3.0)));
    float off = iHash(vec2(row, 7.0)) * len;
    float gx = (p.x + off) / len;
    float c0 = floor(gx);
    float col = gx < c0 + (iHash(vec2(row * 1.31 + c0, 11.0)) - 0.5) * 0.6 ? c0 - 1.0 : c0;
    float xa = col + (iHash(vec2(row * 1.31 + col, 11.0)) - 0.5) * 0.6;
    float xb = col + 1.0 + (iHash(vec2(row * 1.31 + col + 1.0, 11.0)) - 0.5) * 0.6;
    if (gx >= xb) { col += 1.0; xa = xb; xb = col + 1.0 + (iHash(vec2(row * 1.31 + col + 1.0, 11.0)) - 0.5) * 0.6; }
    float ex = min(gx - xa, xb - gx) * len;
    float ey = min(gy - ya, yb - gy) * sz.y;
    float e = min(ex, ey);
    float seam = step(e, px * 0.95);
    float rim = step(e, px * 2.0) * (1.0 - seam);
    vec2 id = vec2(row, col);
    float h = iHash(id * 1.37 + 2.9);
    float crack = 0.0;
    if (iHash(id * 2.11 + 5.3) > 0.83) {
      vec2 cc = vec2((xa + xb) * 0.5 * len - off, (ya + yb) * 0.5 * sz.y);
      float a = iHash(id * 3.7 + 1.1) * 3.14159;
      vec2 q = p - cc;
      float along = dot(q, vec2(cos(a), sin(a)));
      float wob = (iNoise(vec3(along * 3.1, id * 0.7)) - 0.5) * 0.12;
      crack = step(abs(dot(q, vec2(-sin(a), cos(a))) + wob), px * 0.55) * step(abs(along), min(xb - xa, 1.6) * len * 0.42);
    }
    return (h - 0.5) * 1.1 - seam * 1.8 - rim * 0.3 - crack * 1.2;
  }
  if (kind < 9.5) {
    // mosaic of fish scales: rows of round scales patternSize.x wide, each row patternSize.y above the last and
    // laid over it; a one-pixel dark arc round each scale, rows alternating two tones, the outer rim of each scale a
    // touch darker (for the Drowned Crypt's floor; keep patternSize.y about half of x)
    float R = sz.x * 0.5;
    float top = floor((p.y + R) / sz.y);
    float d = -1.0, rowS = 0.0, kS = 0.0;
    for (int i = 0; i < 8; i++) {
      float r = top - float(i);
      if (r * sz.y < p.y - R) break;
      float sh = mod(r, 2.0) * 0.5;
      float k = floor(p.x / sz.x - sh + 0.5);
      float dd = length(p - vec2((k + sh) * sz.x, r * sz.y));
      if (dd < R) { d = dd; rowS = r; kS = k; break; }
    }
    // the arcs soften as the rows close up on screen (a row under about 4 px reads as a net, not as scales)
    float lineK = mix(0.45, 1.6, smoothstep(5.0, 9.0, sz.y * uPPU));
    if (d < 0.0) return -lineK;
    float line = step(R - d, px * 0.95);
    float h = iHash(vec2(rowS, kS) * 1.73 + 4.1);
    return (mod(rowS, 2.0) - 0.5) * 0.8 + (h - 0.5) * 0.35 - smoothstep(0.55, 0.95, d / R) * 0.35 - line * lineK;
  }
#endif
  return 0.0;
}

#ifdef ISLE_CELLS
// leaf cells (option leafCells): the canopy surface is split into world-space cells (3D Voronoi, one cell =
// one leaf cluster); each cell is shaded as a small dome (lit top, dark underside) with a dark crescent along
// its lower rim, some cells use ramp2, and in spring some carry blossom pixels.
uniform float uCellSize;
uniform float uCellTilt;
uniform float uCellLine;
uniform float uCellVar;
uniform float uCellMix;
uniform float uCellCut;
uniform float uCellBloom;
uniform float uBloomRamp;
uniform float uCellCapLift;
uniform float uCellCapTop;
uniform float uCellMass;
uniform float uCellLime;
vec3 fcHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// nearest two feature points of a jittered 3D grid: x = d1, y = d2, z/w = cell hashes; off = p - centre
vec4 fcVoronoi(vec3 p, out vec3 off) {
  vec3 i0 = floor(p);
  vec3 f = p - i0;
  float d1 = 9.0, d2 = 9.0;
  vec3 best = vec3(0.0), bo = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(float(x), float(y), float(z));
    vec3 o = c + fcHash3(i0 + c) * 0.8 + 0.1 - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; best = i0 + c; bo = o; }
    else if (d < d2) { d2 = d; }
  }
  off = -bo;
  vec3 h = fcHash3(best + 7.31);
  return vec4(sqrt(d1), sqrt(d2), h.x, h.y);
}
#endif

#ifdef ISLE_SECTION
// Section caps (cutaway, crypt): the clamped top of a wall the facing cut dropped, and the inside of a thing the
// bubble cut open, are drawn as solid stone: one cold cap ramp (uCapRamp, or the material's own capRamp), flat light
// from the sky and the key, the lamps' banded pools, no cast shadows, an ordered dither between tones. It leaves the
// material's own look out, so the coplanar tops of different parts (a wall and its cap slab, clamped onto the same
// plane) come out identical and never fight.
void sectionShade(vec3 P, vec3 Nc, ivec2 pix) {
  float diff = clamp(dot(Nc, uSunDir), 0.0, 1.0);
  float sky = (0.5 + 0.5 * Nc.y) * uSkyAmt;
  float lv = 0.16 + uCapLook.z * sky + uCapLook.y * diff * uSunAmt + uCapLook.x;
  vec3 lampCol = vec3(0.0);
  float lampI = 0.0;
  vec2 camF = normalize(uCamDir.xz + vec2(1e-5, 0.0));
  float lampSq = smoothstep(0.55, 0.85, Nc.y) * (1.0 - 1.0 / (uLampStretch * uLampStretch));
  for (int i = 0; i < ISLE_NLIGHTS; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - P;
    float r = uLightPos[i].w;
    float dd = dot(L, L);
    float ad = dot(L.xz, camF);
    float de2 = dd - ad * ad * lampSq;
    if (de2 < r * r) {
      float att = 1.0 - sqrt(de2) / r;
      att *= att;
#ifdef ISLE_LIGHTX
      vec4 bx = uLightBoxMax[i];
      if (bx.w > 0.5) {
        vec4 bn = uLightBoxMin[i];
        vec3 o3 = max(bn.xyz - P, P - bx.xyz);
        att *= clamp(1.0 - max(max(o3.x, o3.y), o3.z) / max(bn.w, 1e-3), 0.0, 1.0);
      }
#endif
      float d = sqrt(dd);
      float nl = clamp(dot(Nc, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
  float lampQ;
  if (uLampLook.y > 0.5) {
    float lq = floor(sqrt(clamp(lampI * uCapRamp.z, 0.0, 1.5)) * uLampLook.y + bayer4(pix + 2)) / uLampLook.y;
    lampQ = min(lq * lq, 1.5);
  } else lampQ = floor(clamp(lampI * uCapRamp.z, 0.0, 1.5) * 4.0 + bayer4(pix + 2)) / 4.0;
  bool own = uCapOwn.x >= 0.0;
  float rampI = own ? uCapOwn.x : uCapRamp.x;
  float tones = own ? uCapOwn.y : uCapRamp.y;
  float grain = iHash(vec2(pix) * 1.0001 + 0.37) - 0.5;
  float t = clamp(clamp(lv, 0.0, 1.0) * (tones - 1.0) + grain * uCapLook.w + lampQ * uLampTone, 0.0, tones - 1.0);
  float base = floor(t);
  float tone = min(base + step(bayer4(pix), smoothstep(0.42, 0.58, t - base)), tones - 1.0);
  vec3 col = pal(rampI, tone, floor(mod(uSeason, 4.0)));
  float litG = uLitGain.x;
  if (uLitGain.y < 0.999) {
    float gmx = max(col.r, max(col.g, col.b)), gmn = min(col.r, min(col.g, col.b));
    litG = 1.0 + (litG - 1.0) * mix(1.0, uLitGain.y, smoothstep(0.35, 0.85, (gmx - gmn) / max(gmx, 1e-4)));
  }
  vec3 tint = mix(uShadeTint, uSunTint * litG, step(0.15, diff * step(0.02, uSunAmt)));
  vec3 lampC = lampI > 1e-4 ? lampCol / lampI : vec3(0.0);
  if (uLampLook.x > 0.0) tint = mix(tint, dot(tint, vec3(0.2126, 0.7152, 0.0722)) * uLampWarmC, clamp(lampQ * uLampLook.x, 0.0, 1.0));
  col *= tint + lampC * lampQ * uLampLook.w;
  oColor = vec4(col, 0.0);
  oNormal = vec4(normalize((viewMatrix * vec4(Nc, 0.0)).xyz) * 0.5 + 0.5, 1.0);
}
#endif

void main() {
  vec3 N = normalize(vNormalW);
#ifdef ISLE_FLAT
  {
    vec3 fn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    N = dot(fn, uCamDir) > 0.0 ? -fn : fn;
  }
#endif
#ifdef ISLE_DOUBLE
  if (!gl_FrontFacing) N = -N;
#endif
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  vec3 NG = N; // the surface's own normal (leaf cells tilt N below)
#ifdef ISLE_FADEY
  {
    // the vertical dissolve (crypt, Nov 9: the chasm's piers fade into the void under the keel and stand again in the
    // mist): below uFadeY.x the surface drops out in an ordered dither, broken by world noise so the band reads ragged,
    // until nothing is left by uFadeY.y; if uFadeY.z > uFadeY.w it comes back below uFadeY.z, whole by uFadeY.w. What
    // shows through is the composite's own void, so it fades to the void's colour wherever the frame puts it
    float a = smoothstep(uFadeY.y, uFadeY.x, vWorld.y);
    if (uFadeY.z > uFadeY.w) a = max(a, 1.0 - smoothstep(uFadeY.w, uFadeY.z, vWorld.y));
    if (a < 0.999 && a < bayer4(pix + ivec2(3, 1)) * 0.82 + iNoise(vWorld * 1.7) * 0.16 + 0.01) discard;
  }
#endif
#ifdef ISLE_BUBBLE
  // a bubble section is drawn at its own depth (below), so every other fragment writes its own
  gl_FragDepth = gl_FragCoord.z;
#endif
#ifdef ISLE_SECTION
  if (uPass < 0.5) {
#ifdef ISLE_CUT
    // the facing cut's clamped top is the section cap
    if (vCutCap > 0.999) {
      sectionShade(vWorld, vec3(0.0, 1.0, 0.0), pix);
      return;
    }
#endif
#ifdef ISLE_BUBBLE
    {
      // the see-through bubble round the played hero (uBubble): what stands in front of the hero (nearer the camera
      // on the ground by more than uBubbleK.z: a vertical cut through the hero, square to the view), above the floor
      // line (uBubbleK.y) and inside the circle round the hero on screen (open to the top of the screen with
      // uBubbleO.x) is cut away, with a dithered rim. In an orthographic view every fragment of a screen pixel has
      // the same offset from the hero's view line, so front and back faces agree on the circle and its dither. Back
      // faces (the material is double-sided) show only through the hole, as the cut thing's solid section where the
      // view line leaves it: flat at the floor line (a stump's top) or the upright cut face. Elsewhere they drop.
      if (uBubble.w > 0.0 && uBubbleK.x > 0.0) {
        vec3 d = vWorld - uBubble.xyz;
        vec3 pe = d - uCamDir * dot(d, uCamDir); // the offset on the view plane (the screen)
        float rp = length(pe);
        if (uBubbleO.x > 0.5) {
          // open to the top of the screen: above the centre the hole runs up as a band as wide as the circle
          vec3 upS = normalize(vec3(0.0, 1.0, 0.0) - uCamDir * uCamDir.y);
          float u = dot(pe, upS);
          if (u > 0.0) rp = length(pe - upS * u);
        }
        float hl = length(uCamDir.xz);
        vec2 toCam = -uCamDir.xz / max(hl, 1e-4);
        float fr = dot(d.xz, toCam); // metres in front of the hero, on the ground
        bool inside = (uBubble.w * uBubbleK.x - rp) / max(uBubbleK.w, 1e-3) > bayer4(pix + ivec2(1, 2));
        bool above = vWorld.y > uBubbleK.y;
        if (inside && above && fr > uBubbleK.z) discard;
        if (inside && !gl_FrontFacing) {
          // walking back towards the camera, the view line leaves the solid where the last of the two conditions
          // comes true: up through the floor line, or forward through the upright cut
          float tF = max(0.0, (uBubbleK.y - vWorld.y) / -uCamDir.y);
          float tP = max(0.0, (uBubbleK.z - fr) / max(hl, 1e-4));
          float tS = max(tF, tP);
          vec3 P = vWorld - uCamDir * tS;
          if (tF >= tP) sectionShade(P, vec3(0.0, 1.0, 0.0), pix);
          else sectionShade(P, vec3(toCam.x, 0.0, toCam.y), pix);
          // depth (engine check, Nov 8): the back face's own, pulled at most 0.1 m towards the camera (never past the
          // section). Enough to cover a floor flush with the thing's foot (the floor under a column), and the thing's
          // own front face still wins wherever it stands: a column behind the hero is not cut, and its back faces
          // must not paint a section over it (at the section's depth they did, in front of the hero)
          vec4 cp = projectionMatrix * viewMatrix * vec4(vWorld - uCamDir * min(tS, 0.1), 1.0);
          gl_FragDepth = clamp(cp.z / cp.w * 0.5 + 0.5, 0.0, 1.0);
          return;
        }
      }
      if (!gl_FrontFacing) discard;
    }
#endif
  }
#endif

#ifdef ISLE_LEAF
  {
    // ragged leafy rims: drop pixels near the silhouette, more where the noise says so
    vec3 V = uPass > 0.5 ? -uSunDir : uCamDir;
    float facing = abs(dot(N, V));
    float h = uPass > 0.5 ? iHash3(floor(vWorld * 7.0)) : iHash(vec2(pix) + 0.5);
    float clump = iNoise(vWorld * 3.1);
    if (facing < uLeafCut * (0.45 + 0.9 * h) * (0.6 + 0.8 * clump)) discard;
  }
#endif
  if (uPass > 0.5) {
    oColor = vec4(0.0);
    oNormal = vec4(0.0);
    return;
  }

#ifdef ISLE_CELLS
  // ---- leaf cells ----
  vec3 N0 = N;
  float cellLv = 0.0;
  float cellAlt = 0.0;
  float cellBloom = 0.0;
  float cellCap = 0.0;
  float cellUp = 0.0;
  float cellShade = 0.0;
  float cellKeep = 0.0;
  float cellPocket = 0.0;
  {
    vec3 off;
    // cells about as tall as wide on screen (the 30 degree view squashes the crown's top faces), on a cell grid
    // turned off the world axes so the clusters never line up in rows along the crown
    vec3 cs = vec3(1.2, 1.05, 1.2) * uCellSize;
    const mat3 CELL_R = mat3(0.866, 0.2115, -0.453, 0.0, 0.906, 0.423, 0.5, -0.366, 0.785);
    vec4 cv = fcVoronoi(CELL_R * (vWorld / cs), off);
    off = (transpose(CELL_R) * off) * (cs / uCellSize);
    vec3 T = off - N * dot(off, N);
    float tl = length(T);
    // flat-topped clusters: the middle of a cell keeps the crown's normal, its rim rolls off
    N = normalize(N + T * uCellTilt * smoothstep(0.2, 0.65, tl));
    float edgePx = (cv.y - cv.x) * 0.5 * uCellSize * uPPU;
    // leafy rims at close zoom (round F): from about ppu 15 the edge of each cluster's gap turns ragged, 1-2 px leaf
    // tips from world-locked noise plus 2x2-pixel notches (edgeR, the gap only); below it nothing changes
    float rag = smoothstep(14.5, 17.5, uPPU);
    float leafN = 0.0;
    float edgeR = edgePx;
    if (rag > 0.0) {
      leafN = iNoise(vWorld * 7.0) - 0.5;
      edgeR += (leafN * 3.5 + (iHash(vec2(pix >> 1) * 0.83 + 1.7) - 0.5) * 2.5) * rag;
    }
    // "lower" = towards the bottom of the screen and away from the light (the light comes from the upper left)
    vec3 camR = normalize(cross(uCamDir, vec3(0.0, 1.0, 0.0)));
    vec3 scrDown = -cross(camR, uCamDir);
    vec3 dn = normalize(scrDown - uSunDir * 0.35);
    // cut: whole clusters near the silhouette drop out, so the crown's edge scallops at the cluster scale
    // (main pass only; the shadow keeps the full shape)
    if (uCellCut > 0.0 && abs(dot(N0, uCamDir)) < uCellCut * (0.4 + 0.8 * fract(cv.z * 3.17))) discard;
    float along = dot(T, dn);
    float side = along / max(tl, 1e-4);
    float lower = smoothstep(-0.05, 0.45, side) * smoothstep(0.05, 0.25, tl);
    // a gap along the lower rim of each cluster only (no hairline on top), 1-3 px, some clusters deeper
    // the crown's own light sets the gap: about one tone on the sunny half, two on the shade half, where the
    // gaps also widen into dark pockets under the clusters
    float massL = smoothstep(0.5, 0.85, dot(N0, uSunDir) * 0.5 + 0.5);
    float lineK = 0.5 + fract(cv.z * 7.13);
    // the sunny half keeps a real gap too, 2-5 px wide; the shade half's gaps are deeper and widen into dark
    // pockets. Round D: by day the crown is khaki caps over dark gaps (the reference's): the sunny half's gap
    // drops about two tones under its cap, the shade half's about three, and the edge is crisp (one pixel of
    // dither, not a ramp of mid greens). dayK fades this out at night, which keeps round C's matched night crowns.
    float dayK = smoothstep(0.36, 0.8, uSunAmt);
    // the crown's upward faces are foreshortened by the 30 degree view, so their gaps get wider in the world
    float upW = mix(1.0, 1.0 + 0.6 * dayK, smoothstep(0.4, 0.95, N0.y));
    // mass (round E): by day the crown is lit as one mass, like the reference's. Its lower third and the side turned
    // from the light sit in the crown's own shade (shadeK): there the gaps widen and deepen into dark pockets and the
    // caps compress towards mid green (after the light level, below), while the sunny half keeps khaki caps over
    // narrower gaps. 0 (pines) keeps round D's shading. Round F: the lower part is measured by the vertex's height in
    // the whole crown (flora writes it to vVar.z; 0 = none), so the crown's bottom sits in shade right across, sunny
    // side included, instead of following each cluster's own dome.
    float crownH = vVar.z > 0.05 ? (vVar.z - 0.55) / 0.45 : 1.0;
    float lowShade = max(smoothstep(0.75, 0.4, N0.y), smoothstep(0.55, 0.15, crownH));
    float sideShade = 1.0 - smoothstep(0.1, 0.55, dot(N0, uSunDir));
    float shadeK = uCellMass * dayK * max(lowShade, sideShade);
    // the dark pockets gather in the crown's lower part, less on its far side (the reference's crowns darken from the
    // bottom up more than from the side)
    float pocketK = uCellMass * dayK * mix(lowShade, max(lowShade, sideShade), 0.15);
    cellShade = shadeK;
    float w = (1.0 + 2.0 * lineK) * lower * mix(1.8, mix(1.3, mix(0.95, 0.7, uCellMass), dayK), massL) * upW * (1.0 + 0.8 * shadeK);
    float rim = (1.0 - smoothstep(mix(w * 0.6, w - 0.5, dayK), w + mix(0.6, 0.5, dayK), edgeR)) * step(0.05, lower);
    // (round F: by day the gaps on the sunny, unshaded part of the crown are a quarter shallower, so it reads lighter)
    cellLv = -rim * uCellLine * (1.0 + 0.4 * shadeK) * mix(1.0 + 0.3 * dayK, (0.62 + 0.2 * dayK) * mix(1.0, 0.75, dayK * (1.0 - shadeK)), massL) * (0.35 + 0.65 * lower) + (cv.w - 0.5) * uCellVar;
    // and at close zoom a few darker leaf flecks break up the big flat caps
    if (rag > 0.0) cellLv -= step(iHash3(floor(vWorld * 11.0)), 0.025 * rag) * step(2.5, edgePx) * (1.0 - rim) * uCellLine * mix(1.2, 0.75, massL);
    // on the shade half the lower part of each cluster turns from the light a little more (by day more again:
    // the dark pockets under the clusters)
    cellLv -= lower * (1.0 - rim) * (0.06 + 0.08 * dayK) * (1.0 - massL);
    // by day each cluster lifts towards the khaki cap tone, most on its upper, light-facing part, on the sunny half
    // only (round E: the shade half no longer lifts), so caps sit right over their gaps with few mid greens
    cellLv += (1.0 - rim) * (1.0 - 0.6 * lower) * massL * dayK * uCellCapLift;
    // the crown's underside and lower third sit in its own shade
    cellLv -= smoothstep(0.05, -0.6, N0.y) * 0.12 + shadeK * 0.05 * (1.0 - rim);
    cellAlt = step(cv.z, uCellMix);
    // lime on the sunny half: the lit flanks of most clusters, beside the khaki cap and clear of the gap (the
    // reference's lime flecks at cap edges); spring and summer only, it fades out cluster by cluster as autumn
    // comes (autumn crowns keep their own olive share). None in the crown's own shade.
    float limeK = uCellLime * (1.0 - smoothstep(1.2, 1.8, mod(uSeason, 4.0)));
    float flank = step(-0.55, side) * step(side, 0.35) * step(0.28, tl) * step(1.0, edgePx);
    float limeB = flank * step(rim, 0.3) * step(0.5, massL) * step(fract(cv.z * 3.71), limeK) * step(shadeK, 0.5);
    cellAlt = max(cellAlt, limeB);
    cellLv += limeB * 0.16; // the flank catches the light: bright lime at the cap's value, not mid green
    // the lit cap: the part of each cluster facing the light, on the sunny part of the crown only
    // (sparse highlight dots on its top tone, below)
    cellCap = step(0.4, -side) * step(0.25, tl) * (1.0 - rim) * step(0.65, massL);
    // the upper half of about a third of the clusters on the sunny half: the brightest caps, where capTop's highlight
    // goes (round E: only these, the reference's few pale caps; round F: none in the crown's own shade)
    cellUp = step(side, 0.15) * (1.0 - rim) * step(0.55, massL) * step(fract(cv.z * 5.37), 0.35) * step(shadeK, 0.5);
    // round F: a few clusters in the crown's own shade keep a lit cap (the reference's odd pale cap among the dark
    // pockets): their upper part lifts and skips the shade's compression
    float keepM = step(fract(cv.z * 4.19), 0.2) * step(side, -0.35);
    cellKeep = uCellMass * shadeK * keepM * (1.0 - rim);
    cellLv += cellKeep * 0.2;
    // and only the top of each other cluster there keeps a mid-green cap: its middle and lower part sink into the
    // dark pocket (the reference's small caps on a dark field; applied after the compression, below)
    cellPocket = pocketK * (1.0 - rim) * smoothstep(-0.55, -0.05, side) * smoothstep(0.05, 0.2, tl) * (1.0 - keepM);
    // spring blossom (round F): small 2-4 px clumps, picked on a 2x2 art-pixel grid, on the upper, light-facing part
    // of a share of the clusters (uCellBloom), so they read as blossom rather than 1 px static: a lit tone on top, a
    // shade tone under it (cellBloom 2 = lit, 1 = shade; the colour goes on below, a step lower where the crown is in
    // shade)
    if (uCellBloom > 0.0) {
      vec2 bq = vec2(pix >> 1);
      float hb = iHash(bq * 0.7071 + 3.17);
      float hs = fract(hb * 7.31 + cv.w);
      bool bTop = (pix.y & 1) == 1;
      bool bLeft = (pix.x & 1) == 0;
      float on = step(fract(cv.z * 13.71), uCellBloom) * step(along, 0.0) * step(-0.5, along) * step(0.75, edgePx) * step(rim, 0.05) * step(hb, 0.65);
      // shapes: a lit pair, a lit pair over one shade pixel, a full 2x2 (lit over shade), a lit-over-shade column
      float bp = hs < 0.2 ? (bTop ? 2.0 : 0.0)
               : hs < 0.45 ? (bTop ? 2.0 : (bLeft == (hs < 0.32) ? 1.0 : 0.0))
               : hs < 0.65 ? (bTop ? 2.0 : 1.0)
               : ((bLeft == (hs < 0.82)) ? (bTop ? 2.0 : 1.0) : 0.0);
      cellBloom = on * bp;
    }
  }
#endif

  // ---- light level, in [0, 1] ----
  float ndl = dot(N, uSunDir);
  float diff = clamp((ndl + uWrap) / (1.0 + uWrap), 0.0, 1.0);
  // cast shadows: a soft kernel, then three levels (shaded, half, lit) with an ordered dither across the soft band,
  // so a penumbra is a band of checker-dithered steps in the surface's own tones and the light tint dithers with it
  float shF = ndl + uWrap > 0.0 ? shadowAt(vWorld, N, NG) : 1.0; // faces turned from the light skip the taps
  float sh = mix(1.0, floor(smoothstep(0.1, 0.9, shF) * 2.0 + bayer4(pix + ivec2(3, 1))) * 0.5, uShadowRecv);
  // drifting cloud shadows
  float cl = iFbm(vWorld.xz * uCloudScale + uCloudOffset);
  float cloudK = 1.0 - uCloudShadow * smoothstep(0.52, 0.62, cl);
  sh *= cloudK;
  float sun = diff * sh * uSunAmt;
  float sky = (0.5 + 0.5 * N.y) * uSkyAmt;
  float lv = 0.16 + uSkyK * sky + uSunK * sun + uLift + (vVar.x - 0.5);
#ifdef ISLE_CELLS
  lv += cellLv;
  // mass (round E): in the crown's own shade the bright caps compress (dark ones keep their level); round F: towards
  // the grey-green tone 2 (the reference's #364c36 mid greens in shade, not tone 3's yellow-green), except the few
  // caps that stay lit, and the body of each cluster below its cap sinks into the dark pocket (cellPocket)
  lv -= cellShade * (1.0 - cellKeep) * max(0.0, lv - 0.36) * 0.85 + cellPocket * 0.3;
#endif

  // point lights: lanterns, windows, fire, fireflies. On the ground (upward faces) the falloff counts the offset along
  // the view's depth only 1 / uLampStretch as much (round E), so a pool reaches further towards and away from the
  // camera and reads round on screen like the references' broad lamp fields, not as a flat ellipse. Walls are as
  // before. Outside a light's reach no square root is taken.
  vec3 lampCol = vec3(0.0);
  float lampI = 0.0;
  vec2 camF = normalize(uCamDir.xz + vec2(1e-5, 0.0));
  float lampSq = smoothstep(0.55, 0.85, N.y) * (1.0 - 1.0 / (uLampStretch * uLampStretch));
#ifndef ISLE_LIGHTX
  for (int i = 0; i < ISLE_NLIGHTS; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - vWorld;
    float r = uLightPos[i].w;
    float dd = dot(L, L);
    float ad = dot(L.xz, camF);
    float de2 = dd - ad * ad * lampSq;
    if (de2 < r * r) {
      float att = 1.0 - sqrt(de2) / r;
      att *= att;
      float d = sqrt(dd);
      float nl = clamp(dot(N, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
#else
  // the crypt's light loop (engine.setLightCap): as above over the scene's cap, plus each light's optional box
  // (uLightBoxMin / Max): past the box the light falls to nothing over the box's feather, so torchlight stops at the
  // walls of its room
  for (int i = 0; i < ISLE_NLIGHTS; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - vWorld;
    float r = uLightPos[i].w;
    float dd = dot(L, L);
    float ad = dot(L.xz, camF);
    float de2 = dd - ad * ad * lampSq;
    if (de2 < r * r) {
      float att = 1.0 - sqrt(de2) / r;
      att *= att;
      vec4 bx = uLightBoxMax[i];
      if (bx.w > 0.5) {
        vec4 bn = uLightBoxMin[i];
        vec3 o3 = max(bn.xyz - vWorld, vWorld - bx.xyz);
        att *= clamp(1.0 - max(max(o3.x, o3.y), o3.z) / max(bn.w, 1e-3), 0.0, 1.0);
      }
      float d = sqrt(dd);
      float nl = clamp(dot(N, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
#endif
  lampI *= uLampK;
  // banded, dithered pools: four even steps, or (uLampLook.y, the forge) that many steps a unit on a square root scale,
  // so the outer rings are small steps over the night and the pool falls off softly
  float lampQ;
  if (uLampLook.y > 0.5) {
    float lq = floor(sqrt(clamp(lampI, 0.0, 1.5)) * uLampLook.y + bayer4(pix + 2)) / uLampLook.y;
    lampQ = min(lq * lq, 1.5);
  } else lampQ = floor(clamp(lampI, 0.0, 1.5) * 4.0 + bayer4(pix + 2)) / 4.0;

  // (look round 4, finisher) the warm map (vents, hot pools, the lit town's fill) is read here, before the tone is
  // picked, so the town's fill can lift the tone under it (fgTone) the way a lamp does
  vec3 fgWarmAdd = vec3(0.0);
  float fgTown = 0.0;
  float fgTone = 0.0;
#if defined(ISLE_FGLAVA) && !defined(ISLE_HEAT) && !defined(ISLE_WATER)
  // (look round 2, R2-S1) the warm bounce round the ember vents and hot pools: the ground and what stands on it within
  // about 4 m of a vent's glowing pit (3 m of a hot pool), in three dithered steps like a lamp's pool, strongest at night
  if (uFgWarmK.x > 0.001) {
    vec2 wu = (vWorld.xz - uFgWarmB.xy) * uFgWarmB.zw;
    if (wu.x > 0.0 && wu.y > 0.0 && wu.x < 1.0 && wu.y < 1.0) {
      vec4 wt = texture(uFgWarm, wu);
      if (wt.r > 0.004) {
        float above = vWorld.y - (wt.g * 80.0 - 20.0);
        // (look round 4, R4-L5) a texel with alpha 0 is the lit town's warm fill (scenes/forge/sky.js): its own gain
        // (uFgWarmK.z) and reach up the walls (uFgWarmK.w), an amber between the vents' and the lamps' times its blue, and it
        // warms the tint under it as a lamp's pool does (fgTown, below)
        float twn = 1.0 - wt.a;
        // (finisher) the fill hugs the ground and climbs the walls (uFgWarmK.w m, fading); a roof or any other up-facing
        // face more than uFgTownK.x m over the street keeps the moon, so warm streets sit under cool roofs
        float riseT = mix(uFgWarmK.w, uFgTownK.x, smoothstep(0.22, 0.5, N.y));
        float k = wt.r * mix(uFgWarmK.x, uFgWarmK.z, twn) * (1.0 - smoothstep(0.3, mix(uFgWarmK.y, riseT, twn), above)) * step(-1.2, above) * (mix(0.6, 0.85, twn) + mix(0.4, 0.15, twn) * clamp(N.y, 0.0, 1.0));
        float stp = mix(3.0, uFgTownK.y, step(0.5, twn));
        float kq = floor(clamp(k, 0.0, 1.0) * stp + bayer4(pix + ivec2(3, 1))) / stp;
        // a lit town texel starts at uFgTownC.w of the amber: the falloff is uFgTownK.y dithered bands of clear amber
        float kt = step(0.01, kq) * mix(uFgTownC.w, 1.0, kq) * twn;
        // (the light fix) a fire's core: the blue over uFgTownF.x, in dithered steps, is a brighter heart round a forge
        // or a brazier (more amber, a lighter tone) that flickers; on a street with no core the amber is as it was
        float core = clamp((wt.b - uFgTownF.x) / max(1e-3, 1.0 - uFgTownF.x), 0.0, 1.0) * step(0.5, twn);
        float cq = floor(core * 6.0 + bayer4(pix + ivec2(1, 2))) / 6.0;
        float amb = min(wt.b, uFgTownF.x) / uFgTownF.x * (1.0 + cq * (uFgTownF.y + uFgTownF.z));
        fgWarmAdd = mix(mix(uFgWarmC, uFgWarmD, wt.b), vec3(0.0), twn) * kq + uFgTownC.rgb * (kt * amb * uFgTownK.w);
        fgTown = clamp(kt * uFgTownK.z, 0.0, 1.0);
        // and it lifts the ground's tone as a lamp's pool does, so a moon-shadowed street under it is lit paving,
        // not a dark tone tinted brown
        fgTone = kt * uFgTownTone * (1.0 + uFgTownF.w * cq);
      }
    }
  }
#endif

  // ---- texture: per-pixel grain, world patches, patterns ----
  float grain = iHash(vec2(pix) * 1.0001 + 0.37) - 0.5;
  float mott = uMottle > 0.0 ? iFbm(vWorld.xz * uMottleScale + vWorld.y * uMottleScale * 0.7) - 0.5 : 0.0;
  float pat = 0.0;
#ifdef ISLE_PATTERN
  {
    vec3 an = abs(vLocalN);
    vec2 pp = an.y > max(an.x, an.z) ? vLocal.xz : (an.x > an.z ? vLocal.zy : vLocal.xy);
    pat = pattern(pp, uPattern) * uPatternAmt;
  }
#endif

  // ---- which ramp ----
  float rampI = uRamp;
  float tones = uTones;
#ifdef ISLE_SPLAT
  {
    float jn = iFbm(vWorld.xz * 0.45) - 0.5;
    float jb = bayer4(pix + 1) - 0.5;
    vec4 w = vSplat + vec4(jn, -jn * 0.7, jn * 0.5, -jn * 0.3) * 0.35 + jb * 0.12;
#ifdef ISLE_SPLATJIT
    // per-layer ordered dither and ragged world noise, so layer borders break up into dithered clumps
    vec3 rp = vWorld * uSplatRagScale;
    w += (vec4(bayer4(pix + ivec2(1, 0)), bayer4(pix + ivec2(2, 3)), bayer4(pix + ivec2(3, 1)), bayer4(pix + ivec2(0, 2))) - 0.5) * uSplatDither;
    w += (vec4(iNoise(rp), iNoise(rp + 17.1), iNoise(rp + 31.7), iNoise(rp + 47.3)) - 0.5) * uSplatRag;
#endif
    rampI = uSplatRamps.x; tones = uSplatTones.x; float m = w.x;
    if (w.y > m) { m = w.y; rampI = uSplatRamps.y; tones = uSplatTones.y; }
    if (w.z > m) { m = w.z; rampI = uSplatRamps.z; tones = uSplatTones.z; }
    if (w.w > m) { m = w.w; rampI = uSplatRamps.w; tones = uSplatTones.w; }
#ifdef ISLE_SPLAT2
    {
      // second set of four layers (aSplat2), same rules
      vec4 w2 = vSplat2 + vec4(-jn * 0.5, jn * 0.6, -jn * 0.4, jn * 0.8) * 0.35 + jb * 0.12;
#ifdef ISLE_SPLATJIT
      w2 += (vec4(bayer4(pix + ivec2(1, 3)), bayer4(pix + ivec2(3, 2)), bayer4(pix + ivec2(2, 0)), bayer4(pix + ivec2(0, 1))) - 0.5) * uSplatDither;
      w2 += (vec4(iNoise(rp + 61.3), iNoise(rp + 73.9), iNoise(rp + 89.1), iNoise(rp + 97.7)) - 0.5) * uSplatRag;
#endif
      if (w2.x > m) { m = w2.x; rampI = uSplatRamps2.x; tones = uSplatTones2.x; }
      if (w2.y > m) { m = w2.y; rampI = uSplatRamps2.y; tones = uSplatTones2.y; }
      if (w2.z > m) { m = w2.z; rampI = uSplatRamps2.z; tones = uSplatTones2.z; }
      if (w2.w > m) { m = w2.w; rampI = uSplatRamps2.w; tones = uSplatTones2.w; }
    }
#endif
  }
#else
  if (vVar.y > 0.001) {
    float jn = iFbm(vWorld.xz * 0.7 + 11.0);
    if (vVar.y + (jn - 0.5) * 0.3 + (bayer4(pix) - 0.5) * 0.1 > 0.5) { rampI = uRamp2; tones = uTones2; }
  }
#endif
#ifdef ISLE_CELLS
  if (cellAlt > 0.5) { rampI = uRamp2; tones = uTones2; }
#endif
#ifdef ISLE_COVER
  {
    // cover (crypt): moss on upward faces from spring to autumn, frost in winter (and wherever uCover.z asks for it,
    // the Frost air), in ragged world patches that take the pattern's seams first, with a dithered edge; it swaps the
    // ramp (same light level) and shifts the light a little
    float s0c = floor(mod(uSeason, 4.0));
    float sbc = fract(uSeason);
    float seasonC = s0c;
    if (sbc > 0.001 && sbc > iFbm(vWorld.xz * 0.06 + 31.0) * 0.9 + 0.05) seasonC = mod(s0c + 1.0, 4.0);
    float upC = smoothstep(uCoverAmt.z, uCoverAmt.w, N.y);
    if (upC > 0.0) {
      bool winterC = seasonC > 2.5;
      float seamC = clamp(-pat - 0.8, 0.0, 1.0);
      float c = upC * (iFbm(vWorld.xz * uCoverOpt.x + vWorld.y * 0.31 + 5.7) + seamC * uCoverOpt.y);
      c += (bayer4(pix + ivec2(2, 0)) - 0.5) * uCoverOpt.w;
      // frost: the material's own share (frostAmount, scaled by uCover.y) in winter, and in any season as far as
      // uCover.z (0..1) asks: the crypt profile sets it from the Frost air. A material with frostAmount 0 never frosts
      float frost = uCoverAmt.y * uCover.y * max(winterC ? 1.0 : 0.0, uCover.z);
      float moss = winterC ? 0.0 : uCoverAmt.x * uCover.x;
      if (frost > 0.0 && c > 1.0 - frost) { rampI = uCoverRamps.z; tones = uCoverRamps.w; lv += uCoverOpt.z; }
      else if (moss > 0.0 && c > 1.0 - moss) { rampI = uCoverRamps.x; tones = uCoverRamps.y; lv += uCoverOpt.z; }
    }
  }
#endif

  // water: depth sets the tone, flowing ripples, foam on the shore
  float foam = 0.0;
#ifdef ISLE_WATER
  {
    float dk = clamp(vDepth / uDeepAt, 0.0, 1.0);
    lv = 0.92 - dk * 0.62 + (sun - 0.5 * uSunAmt) * 0.25;
    vec2 fl = vFlow;
    float sp = length(fl);
    vec2 dir = sp > 1e-3 ? fl / sp : vec2(1.0, 0.0);
    vec2 q = vec2(dot(vWorld.xz, dir), dot(vWorld.xz, vec2(-dir.y, dir.x)));
    float ripple = iNoise(vec3(q.x * 1.3 - uTime * (0.35 + sp * uFlowSpeed), q.y * 3.2, uTime * 0.15));
    lv += (step(0.68, ripple) * 0.11 - step(ripple, 0.28) * 0.07);
    float shore = 0.14 + 0.05 * sin(uTime * 1.3 + vWorld.x * 1.9 + vWorld.z * 1.4);
    foam = 1.0 - smoothstep(shore * 0.55, shore, vDepth);
    float glint = step(0.996, iHash(vec2(pix / 2) + floor(uTime * 3.0))) * sun;
    lv += glint * 0.6;
    // rain rings
    vec2 cell = floor(vWorld.xz * 1.7);
    vec2 loc = fract(vWorld.xz * 1.7) - 0.5;
    float sd = iHash(cell + 3.1);
    float tt = fract(uTime * 0.9 + sd);
    float rr = abs(length(loc - (vec2(iHash(cell + 5.0), iHash(cell + 8.0)) - 0.5) * 0.4) - tt * 0.42);
    foam = max(foam, (1.0 - smoothstep(0.0, 0.045, rr)) * (1.0 - tt) * step(sd, uRain * 1.1) * uRain);
  }
#endif

  // wet surfaces darken a little
  lv -= uWet * uWetAffect * 0.07;

  float t = clamp(lv, 0.0, 1.0) * (tones - 1.0);
#ifdef ISLE_SPECK
  // the close-tone speckle carries the surface texture, so value grain and mottle are calmer
  float spk = min(uSpeckle, 1.0);
  t += grain * uGrain * (1.0 - 0.45 * spk) + mott * uMottle * (1.0 - 0.3 * spk) + pat + lampQ * uLampTone + fgTone;
#else
  t += grain * uGrain + mott * uMottle + pat + lampQ * uLampTone + fgTone;
#endif
  t = clamp(t, 0.0, tones - 1.0);
  float base = floor(t);
  float f = t - base;
  float fs = smoothstep(0.5 - uDitherW, 0.5 + uDitherW, f);
#ifdef ISLE_DNOISE
  // break the ordered dither's regular grid with world-locked per-pixel noise (organic ground speckle)
  float dth = mix(bayer4(pix), iHash(vec2(pix) * 0.7071 + 13.17), uDitherNoise);
  float tone = min(base + step(dth, fs), tones - 1.0);
#else
  float tone = min(base + step(bayer4(pix), fs), tones - 1.0);
#endif

  // season (fractions spread across the island as patches, so changes sweep in)
  float s0 = floor(mod(uSeason, 4.0));
  float sb = fract(uSeason);
  float season = s0;
  if (sb > 0.001 && sb > iFbm(vWorld.xz * 0.06 + 31.0) * 0.9 + 0.05) season = mod(s0 + 1.0, 4.0);

  vec3 col = pal(rampI, tone, season);
  vec3 spSrc = vec3(rampI, tone, season); // ramp, tone, season of col (the speckle's next tone comes from it)
  float spSnow = 0.0; // snow cover: lilac and cream siblings, evenly spread
#ifdef ISLE_CELLS
  if (uCellCapTop > 0.5) {
    // capTop (round D): the light tops out at the khaki cap tone, so a sunlit crown top never turns into a pale field
    // with a checker. Round E: the top tone shows only on the brightest caps (cellUp), as the reference's pale caps:
    // solid with sparse darker dots at their heart, 25% dots towards their edge; every other cap stays khaki
    if (tone > tones - 2.5) {
      float ct = tones - 2.0;
      if (cellUp > 0.5 && t > tones - 1.7) {
        // (round F: from about ppu 15 the dots go, pixel by pixel: big close-up caps read solid instead of as a checker)
        bool ev = ((pix.x | pix.y) & 1) == 0 && iHash(vec2(pix) * 0.61 + 2.3) >= smoothstep(14.5, 17.5, uPPU);
        ct = t > tones - 1.45 ? (ev ? tones - 2.0 : tones - 1.0) : (ev ? tones - 1.0 : tones - 2.0);
      }
      col = pal(rampI, ct, season);
      spSrc = vec3(rampI, ct, season);
    }
  } else if (cellCap > 0.5 && tone > tones - 2.5 && tone < tones - 1.5 && ((pix.x | pix.y) & 1) == 0) {
    // lit caps: the second-lightest tone gets sparse 25% dots of the top tone (the pale khaki highlight)
    col = pal(rampI, tone + 1.0, season);
    spSrc = vec3(rampI, tone + 1.0, season);
  }
  if (cellBloom > 0.5 && season < 0.5) {
    // spring blossom (round F): two tones of the bloom ramp, one step lower where the crown is in shade
    float bt = cellBloom - 1.0 + step(0.45 * (tones - 1.0), t);
    col = pal(uBloomRamp, bt, 0.0);
    spSrc = vec3(uBloomRamp, bt, 0.0);
  }
#endif

  // snow cover on upward faces
#ifndef ISLE_WATER
  if (uSnow > 0.001 && uSnowAffect > 0.0) {
    float up = smoothstep(0.25, 0.8, N.y);
    float sn2 = iFbm(vWorld.xz * 1.3) * 0.5 + iHash(vec2(pix)) * 0.15;
    if (up * uSnow * uSnowAffect > 0.18 + sn2 * 0.55) {
      // full sun lands on tone 4 (the top tone shows only through the speckle), shaded sides fall to the blue tones.
      // Round F: moonlit snow sat at twice a night's level with camouflage blotches, so at night (uNight) it lands
      // uSnowNight.x tones lower and keeps only uSnowNight.y of the surface's world mottle; lamp pools keep their
      // tones (the drop fades out across a pool's outer ring)
      float mT = mott * uMottle;
#ifdef ISLE_SPECK
      mT *= 1.0 - 0.3 * spk;
#endif
      float tS = t - mT * (1.0 - uSnowNight.y) * uNight;
      float drop = uSnowNight.x * uNight * (1.0 - clamp(lampQ * 2.0, 0.0, 1.0));
      float st = clamp(clamp(tS / max(tones - 1.0, 1.0), 0.0, 1.0) * 5.0 - drop, 0.0, 4.0);
      float sb2 = floor(st);
      // (a narrower dithered seam between snow tones at night: flatter moonlit fields, less checker)
      float seamN = 0.2 - 0.1 * uNight;
      float stone = min(sb2 + step(bayer4(pix), smoothstep(0.5 - seamN, 0.5 + seamN, st - sb2)), 4.0);
      // a further uSnowNight.w dimming at night keeps the moon's shadows (a deeper drop would flatten them on tone 0)
      col = pal(${'SNOW_RAMP'}, stone, season) * mix(1.0, uSnowNight.w, uNight * (1.0 - clamp(lampQ * 2.0, 0.0, 1.0)));
      spSrc = vec3(${'SNOW_RAMP'}, stone, season);
      spSnow = 1.0;
    }
  }
#endif
#ifdef ISLE_WATER
  if (foam > 0.45 + (bayer4(pix) - 0.5) * 0.3) {
    float ft = clamp(1.0 + sun * 2.0 + grain, 0.0, 3.0);
    col = pal(${'FOAM_RAMP'}, floor(ft), season);
  }
#endif

#ifdef ISLE_SPECK
  {
    // close-tone speckle: per art pixel a stable, world-locked pick among siblings of the tone at about its value
    // that differ in hue: teal (cool), olive (warm, greyer, a touch darker), the tone itself, a touch lighter, and
    // a light khaki at the next tone's value (no lift past the top tone). Ragged 1-3 px clumps and checker
    // patches, dark siblings next to dark, light next to light. Lit pixels lean light and warm (about 5% teal, 15% olive, 48% tone, 18% lighter,
    // 14% khaki), shaded ones cool; the material's mottle shifts the mix in big soft patches.
    float litC = diff * mix(1.0, shF, uShadowRecv) * cloudK;
    // a soft field over ~7 px patches, broken into ordered-dither checkers where it crosses a sibling boundary
    float sn = 0.5 + (spNoise(vec2(pix) * 0.15) - 0.5) * 0.8 + (bayer4(pix + ivec2(2, 1)) - 0.5) * 0.34 + (iHash(vec2(pix) * 0.917 + 4.1) - 0.5) * 0.16;
    // Round F, snow at night: the mottle shifts the mix only uSnowNight.y as much, the snow's extra contrast (1.5x by
    // day) goes and the siblings keep uSnowNight.z of their strength, so moonlit snow is calm, not camouflage blotches
    float spNightK = uNight * spSnow;
    sn += (smoothstep(0.1, 0.6, litC) - 0.5) * 0.2 * (1.0 - spSnow) + mott * 0.3 * mix(1.0, uSnowNight.y, spNightK);
    sn = mix(sn, 0.5 + (sn - 0.5) * mix(1.5, 1.0, uNight), spSnow);
    float spS = uSpeckle * mix(1.0, uSnowNight.z, spNightK);
    float y = max(dot(col, SP_LUMA), 1e-5);
    float k = min(spS, 1.0);
    // warm hues (terracotta, wood, soil) lean to tan and barely cool; the rest to khaki; siblings keep most chroma
    float wh = clamp((col.r - col.g) / max(col.r + col.g + col.b, 1e-5) * 3.0, 0.0, 1.0);
    vec3 warm = mix(SP_KHAKI, SP_TAN, wh) * y;
    vec3 chroma = col - vec3(y);
    if (sn < 0.26) col = mix(col, mix(SP_COOL, SP_LILAC, spSnow) * y, (0.32 + 0.4 * spSnow) * spS * (1.0 - 0.75 * wh));
    else if (sn < 0.42) col = (mix(col, warm, 0.4 * spS) + chroma * (0.06 * spS)) * (1.0 - 0.15 * k);
    else if (sn > 0.84) {
      float yn = dot(pal(spSrc.x, min(spSrc.y + 1.0, 7.0), spSrc.z), SP_LUMA);
      col = (mix(col, warm, 0.5 * spS) + chroma * (0.075 * spS)) * (1.0 + (max(yn / y, 1.0) - 1.0) * k);
    } else if (sn > 0.7) col *= 1.0 + 0.12 * k;
  }
#endif

  // light colour: warm sun on lit faces, cooler sky in shade; lamps warm things up at night.
  // The switch sits at 0.15 of full sun: under the camera-relative key light the lit walls people see (facing the
  // screen's lower left) get only 0.2-0.5 of it, and low-sun ground 0.1-0.3, so a higher switch turned them cool.
  float litMask = step(0.15, sun / max(uSunAmt, 1e-3) * step(0.02, uSunAmt));
  float litG = uLitGain.x;
  if (uLitGain.y < 0.999) {
    float gmx = max(col.r, max(col.g, col.b)), gmn = min(col.r, min(col.g, col.b));
    litG = 1.0 + (litG - 1.0) * mix(1.0, uLitGain.y, smoothstep(0.35, 0.85, (gmx - gmn) / max(gmx, 1e-4)));
  }
  vec3 tint = mix(uShadeTint, uSunTint * litG, litMask);
  vec3 lampC = lampI > 1e-4 ? lampCol / max(lampI / uLampK, 1e-4) : vec3(0.0);
  // lamp light goes on after the night tint (round D): the outer rings add the lamp's colour to the moonlit tint as
  // before; on the ground (upward faces) the core band (lampQ over 1: the 1.25 and 1.5 steps) takes one brighter
  // light level and the pixel's own ramp tone flat (no speckle siblings), so a lantern pool's core is one pale lit
  // tone like the references' (#aab359 on the lawn), while walls, the rings and the rest of the frame stay as they were
  float lampCore = clamp((lampQ - 1.0) * 4.0, 0.0, 1.0) * smoothstep(0.55, 0.85, N.y);
#ifndef ISLE_WATER
  if (lampCore > 0.0) col = mix(col, pal(spSrc.x, spSrc.y, spSrc.z), lampCore);
#endif
  vec3 fgBounce = vec3(0.0);
#if defined(ISLE_FGLAVA) && !defined(ISLE_HEAT) && !defined(ISLE_WATER)
  // (Ember Forge, look round 1) the lava's red light on what stands within reach of it and not far above it: walls
  // and column faces turned to it most, the ground beside it less; three banded, dithered steps like a lamp's pool
  if (uFgLavaK.x > 0.001) {
    vec2 lu = (vWorld.xz - uFgLavaB.xy) * uFgLavaB.zw;
    if (lu.x > 0.0 && lu.y > 0.0 && lu.x < 1.0 && lu.y < 1.0) {
      vec4 lt = texture(uFgLava, lu);
      float dl = lt.r * uFgLavaK.w;
      float above = vWorld.y - (lt.g * 80.0 - 20.0);
      // (the ground takes it only in a narrow band at the lava's edge, so a bank or an islet is never washed red)
      float upF = smoothstep(0.6, 0.9, N.y);
      float k = (1.0 - smoothstep(0.0, uFgLavaK.y * mix(1.0, 0.22, upF), dl)) * (1.0 - smoothstep(0.25 * uFgLavaK.z, uFgLavaK.z, above)) * step(-1.5, above);
      vec2 dd = lt.ba * 2.0 - 1.0;
      vec3 ld = normalize(vec3(dd.x, 0.3, dd.y) + vec3(0.0, 1e-3, 0.0));
      k *= clamp(dot(N, ld) * 0.75 + 0.25, 0.0, 1.0) * uFgLavaK.x * mix(1.0, 0.3, upF);
      float kq = floor(clamp(k, 0.0, 1.0) * 3.0 + bayer4(pix + ivec2(1, 2))) / 3.0;
      fgBounce = uFgLavaC * kq;
    }
  }
  // (the vents', hot pools' and lit town's warm fill is sampled up by the lamps, see fgWarmAdd)
  fgBounce += fgWarmAdd;
#endif
  // (Ember Forge look round 4, R4-L3) in a pool the lamp takes the cool light's place instead of stacking on it
  // (uLampLook.x): the tint eases to a warm fill of its own luminance, so moonlit paving under a lamp is amber, not pink
  vec3 tintL = tint;
  if (uLampLook.x > 0.0) tintL = mix(tint, dot(tint, vec3(0.2126, 0.7152, 0.0722)) * uLampWarmC, clamp(lampQ * uLampLook.x + fgTown, 0.0, 1.0));
  // (finisher) under the town's fill the warm tint leans to amber (less green and blue than a lamp's own pool)
  tintL *= mix(vec3(1.0), vec3(1.1, 0.82, 0.5), fgTown);
  col *= tintL + lampC * mix(lampQ * uLampLook.w, uLampLook.z, lampCore) + fgBounce;

#ifdef ISLE_GLINT
  {
    // (Ember Forge, the Lowlands) obsidian: glossy black glass. Where the key light's mirror direction comes near the
    // camera, a sparse share of world-locked art pixels catch it as bright specks (the moon's cool white at night),
    // denser at the highlight's heart; within the lava's (and the vents') reach they catch its orange too.
    // (look round 2) Weighted to night: from about 19 h to 5.5 h (uNight), next to nothing by day; at most about one
    // speck in 3 m2 away from the highlight (the share scales with the zoom), each flickering on its own beat. At night
    // the glass also carries a broad soft reflection of the moonlit haze: slow world-locked bands (the sky's clouds in
    // the glass, drifting with them) a dithered step over the glass's own tone, on faces turned up to the camera
    vec3 Vw = normalize(-uCamDir);
    float nightW = mix(0.03, 1.0, smoothstep(0.0, 0.35, uNight));
    float nh = max(dot(N, normalize(uSunDir + Vw)), 0.0);
    float spec = pow(nh, 18.0) * step(0.02, uSunAmt) * sh;
    float hsh = iHash(vec2(pix) * 0.913 + 7.7);
    float tw = step(0.42, fract(uTime * (0.35 + 0.9 * iHash(vec2(pix) * 0.371 + 1.9)) + hsh * 17.0));
    float base = clamp(0.33 / max(uPPU * uPPU, 1.0), 0.0006, 0.004);
    float gk = uGlint * nightW * (base + 0.3 * spec * spec + 0.06 * spec);
    if (hsh > 1.0 - gk && tw > 0.5) col = max(col, uSunTint * (0.5 + 0.6 * spec) + lampC * lampQ * 0.8);
    float gl = uGlint * clamp(length(fgBounce) * 3.0, 0.0, 1.0) * 0.12 * mix(0.25, 1.0, nightW);
    if (hsh < gl && tw > 0.5) col = max(col, fgBounce * 3.2 + vec3(0.06, 0.02, 0.0));
    float up = smoothstep(0.55, 0.9, N.y);
    if (nightW > 0.05 && up > 0.0) {
      vec2 cq = vWorld.xz * 0.06 + uCloudOffset * 2.2;
      float band = iNoise(vec3(cq.x + 0.35 * cq.y, cq.y * 0.45, 3.7)) * 0.7 + iNoise(vec3(vWorld.xz * 0.21, 9.1)) * 0.3;
      float rk = smoothstep(0.42, 0.7, band) * up * uGlint * nightW * (0.55 + 0.45 * sh);
      float rq = floor(clamp(rk, 0.0, 1.0) * 2.0 + bayer4(pix + ivec2(2, 3)) * 0.98) / 2.0;
      col += uSunTint * uSunAmt * vec3(0.05, 0.05, 0.075) * rq;
    }
  }
#endif
  // emissive (windows, lanterns, embers)
  float em = uEmissiveDay + uEmissiveNight * uLamps;
#ifdef ISLE_EFLICK
  em *= vEFlick;
#endif
  col += uEmissive * em;
  float glow = uGlow * em;

#ifdef ISLE_CELLS
  vec3 vn = normalize((viewMatrix * vec4(N0, 0.0)).xyz);
#else
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
#endif
  oColor = vec4(col, glow);
  oNormal = vec4(vn * 0.5 + 0.5, uOutlineW);
#ifdef ISLE_HEAT
  oNormal.a = isleHeatA(uOutlineW, uHeat * mix(1.0, clamp(0.3 + 1.4 * uLavaHeat, 0.0, 1.5), uHeatLava));
#endif
}
`;

const PATTERNS = { none: 0, planks: 1, tiles: 2, stones: 3, logs: 4, streaks: 5, bricks: 6, blocks: 7, flagstones: 8, mosaic: 9 };

const DEFAULTS = {
  ramp: 'stone',
  ramp2: null,
  lift: 0, // shifts the light level (+ brighter)
  sunK: 0.5, // how much direct sun adds
  skyK: 0.2, // how much the sky dome adds (tops brighter than sides)
  wrap: 0.0, // soft light wrap (foliage)
  grain: 0.55, // per-pixel speckle, in tones
  mottle: 0.0, // world-space patches, in tones
  mottleScale: 0.8,
  ditherW: 0.2, // width of the dithered band between tones (0 = hard bands)
  ditherNoise: 0, // 0 = ordered (Bayer) dither, towards 1 = noise dither (breaks the regular grid)
  speckle: 1, // close-tone hue speckle (0 = off, 1 = the reference look, up to 2 = stronger); off on water
  outline: 1.0, // outline weight in the composite (0 = never outlined)
  emissive: null,
  emissiveDay: 0,
  emissiveNight: 0,
  glow: 0,
  snow: 1, // takes snow
  wet: 1,
  leafCut: 0, // ragged leafy rims (0 = off)
  pattern: 'none',
  patternSize: [0.9, 0.2],
  patternAmt: 1,
  shadowRecv: 1,
  lampK: 1,
  wind: 0, // sway amount
  windHeight: 1, // height over which sway grows
  flutter: 0,
  flat: false, // faceted (face normals)
  doubleSide: false,
  splat: null, // ['grass', 'dirt', 'rock', 'snow'] with an aSplat attribute
  splat2: null, // four more ramps with an aSplat2 attribute (needs splat)
  splatDither: 0, // per-layer ordered dither on splat borders (weight units, 0 = off)
  splatRag: 0, // per-layer ragged world noise on splat borders (weight units, 0 = off)
  splatRagScale: 2.6, // ragged noise frequency (1 / metres)
  water: false,
  deepAt: 1.6,
  flowSpeed: 0.6,
  // leaf-cell canopy shading (foliage): null = off, or { size (m), tilt, line, var, mix, cut, bloom, bloomRamp, capLift, capTop, mass, lime }
  leafCells: null,
};
// capLift: by day the light-facing part of each cluster on the crown's sunny half lifts by this much (light level);
// capTop: 1 = khaki caps over dark gaps, the top tone only on the brightest caps (no pale checker fields);
// mass (round E, 0..1): by day the crown's lower third and the side turned from the light sit in its own shade
// (wider, deeper gaps, caps compressed towards mid green; also narrows the sunny half's gaps). Round F: the lower part
// also comes from the vertex colour's z (the vertex's height in its whole crown, 0.55 + 0.45 h; 0 = none), and a few
// shaded caps stay lit while the rest sink into dark pockets;
// lime: share of clusters with a lime flank on the sunny half (spring and summer)
const CELL_DEFAULTS = { size: 0.42, tilt: 1.6, line: 0.34, var: 0.08, mix: 0.4, cut: 0, bloom: 0, bloomRamp: 'white', capLift: 0, capTop: 0, mass: 0, lime: 0.5 };

// ---- crypt options (Nov 8, engine A). None of them is in DEFAULTS: a material that doesn't name them is built exactly
// as before (Homestead's shaders are unchanged). docs/ARCHITECTURE.md "Crypt light and surfaces".
//   cut: true           the facing cut (geometry tagged with geo.js cutWall(); untagged parts are never cut)
//   bubble: true        cut open by the see-through bubble round the played hero (engine.setBubble); double-sided
//   capRamp: 'name'     this material's own section cap ramp (default: the shared one, setCutCap; keep it shared for
//                       parts whose cut tops meet on one plane, or they fight)
//   cover: { ramp, frost, amount, frostAmount, up, scale, cracks, light, edge }   moss and frost (COVER_DEFAULTS)
//   pattern: 'flagstones' | 'mosaic'               crypt floors (patternSize: a slab, or a scale's width and row step)
//   emissiveFlicker: 'candle' | 'torch' | ... | { kind, amt }   per-instance flicker of the emissive and its glow
//   fadeY: [whole, gone, goneAbove?, wholeBelow?]   world heights: a vertical dither dissolve into whatever is behind
//                       (the crypt's chasm piers under the keel; the last two bring the foot back, Nov 9)
// cover: ramp = the moss (its seasons), frost = the winter ramp (default: ramp), amount = moss share of the upward
// faces, frostAmount = frost share in winter, up = the band of normal y over which faces count as upward, scale =
// patch size (1 / m), cracks = how much the pattern's seams hold moss first, light = light shift on covered pixels,
// edge = the dithered edge's width
const COVER_DEFAULTS = { ramp: 'stone', frost: null, amount: 0.45, frostAmount: 0.6, up: [0.5, 0.85], scale: 1.1, cracks: 0.55, light: 0.02, edge: 0.18 };

// the light cap baked into the shaders (engine.setLightCap). Until a scene asks, materials keep Homestead's 24-light
// loop exactly (lightEx false); after it, every material (made before or after) runs the crypt's loop over `lightCap`.
let lightCap = MAX_LIGHTS;
let lightEx = false;

const fragText = () =>
  FRAG.replaceAll('SNOW_RAMP', `${ramp('snow')}.0`).replaceAll('FOAM_RAMP', `${ramp('foam')}.0`).replaceAll('ISLE_NLIGHTS', String(lightCap)).replace('HEAT_GLSL_TEXT', HEAT_GLSL);

const cache = new Map();

/**
 * The crypt's light cap (engine.setLightCap calls this): grows the shared light arrays to n (1..64), bakes an n-light
 * loop with light bounds into every material (cached ones are recompiled) and returns n.
 */
export function setLightCap(n) {
  const cap = Math.max(1, Math.min(LIGHT_CAP_MAX, Math.round(n)));
  const grow = (arr, make) => {
    while (arr.length < cap) arr.push(make());
  };
  grow(U.uLightPos.value, () => new THREE.Vector4(0, -999, 0, 1));
  grow(U.uLightCol.value, () => new THREE.Vector4());
  grow(U.uLightBoxMin.value, () => new THREE.Vector4(-1e5, -1e5, -1e5, 0));
  grow(U.uLightBoxMax.value, () => new THREE.Vector4(1e5, 1e5, 1e5, 0));
  if (lightEx && cap === lightCap) return cap;
  lightCap = cap;
  lightEx = true;
  for (const m of cache.values()) {
    m.fragmentShader = fragText();
    m.defines = { ...m.defines, ISLE_LIGHTX: '' };
    m.needsUpdate = true;
  }
  return cap;
}
// (Ember Forge, look round 1) the lava's red bounce: off until the forge profile turns it on (env.setProfile('forge')),
// so the other scenes' materials keep their exact programs; on, every material (made before or after) gets the
// ISLE_FGLAVA define and reads U.uFgLava* (the sky module fills the map)
let forgeLava = false;
/** (Ember Forge) turn the lava's red bounce define on or off for every material (env's forge profile calls it) */
export function setForgeLava(on) {
  on = !!on;
  if (on === forgeLava) return;
  forgeLava = on;
  // (a 1 x 1 stand-in until the sky module bakes the real map: no lava anywhere)
  if (on && !U.uFgLava.value) {
    const t = new THREE.DataTexture(new Uint8Array([255, 0, 128, 128]), 1, 1);
    t.needsUpdate = true;
    U.uFgLava.value = t;
  }
  if (on && !U.uFgWarm.value) {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    t.needsUpdate = true;
    U.uFgWarm.value = t;
  }
  for (const m of cache.values()) {
    const d = { ...m.defines };
    if (on) d.ISLE_FGLAVA = '';
    else delete d.ISLE_FGLAVA;
    m.defines = d;
    m.needsUpdate = true;
  }
}

/** the cap the shaders run (0 = Homestead's fixed 24 without the crypt's light path) */
export const lightCapNow = () => (lightEx ? lightCap : 0);

// the shared section cap ramp: cold slate-teal like the section drawing's wall tops (DESIGN.md section 12: cap
// #33596a, lip #4e8b8a), defined the first time a material asks for cuts, so Homestead's palette never changes
let capRampSet = false;
function ensureCapRamp() {
  if (capRampSet) return;
  capRampSet = true;
  if (!hasRamp('crypt.cut.cap')) defineRamp('crypt.cut.cap', ['#141e26', '#1a2730', '#21323c', '#2a414b', '#33515b', '#3f646b', '#4e7a7c']);
  U.uCapRamp.value.x = ramp('crypt.cut.cap');
  U.uCapRamp.value.y = rampTones('crypt.cut.cap');
}
/**
 * The section caps' shared look: setCutCap({ ramp: 'crypt.stone.cap', lampK: 1, lift: -0.02, sunK: 0.12, skyK: 0.42,
 * grain: 0.06 }). Missing keys keep their value.
 */
export function setCutCap(o = {}) {
  ensureCapRamp();
  if (o.ramp) U.uCapRamp.value.set(ramp(o.ramp), rampTones(o.ramp), U.uCapRamp.value.z, 0);
  if (o.lampK !== undefined) U.uCapRamp.value.z = o.lampK;
  const L = U.uCapLook.value;
  L.set(o.lift ?? L.x, o.sunK ?? L.y, o.skyK ?? L.z, o.grain ?? L.w);
}

/**
 * makeMaterial({ ramp: 'roofTile', pattern: 'tiles', patternSize: [0.32, 0.24], grain: 0.5, ... })
 * Materials with the same options are shared.
 */
export function makeMaterial(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const key = JSON.stringify(o);
  if (cache.has(key)) return cache.get(key);

  const defines = {};
  if (o.wind > 0 || o.flutter > 0) defines.ISLE_WIND = '';
  if (o.leafCut > 0) defines.ISLE_LEAF = '';
  if (o.pattern !== 'none') defines.ISLE_PATTERN = '';
  if (o.flat) defines.ISLE_FLAT = '';
  if (o.doubleSide) defines.ISLE_DOUBLE = '';
  if (o.splat) defines.ISLE_SPLAT = '';
  if (o.splat && o.splat2) defines.ISLE_SPLAT2 = '';
  if (o.splat && (o.splatDither > 0 || o.splatRag > 0)) defines.ISLE_SPLATJIT = '';
  if (o.ditherNoise > 0) defines.ISLE_DNOISE = '';
  if (o.water) defines.ISLE_WATER = '';
  if (o.leafCells) defines.ISLE_CELLS = '';
  if (o.speckle > 0 && !o.water) defines.ISLE_SPECK = '';
  // crypt options (off unless named; see COVER_DEFAULTS above)
  if (o.cut) defines.ISLE_CUT = '';
  if (o.bubble) defines.ISLE_BUBBLE = '';
  if (o.cut || o.bubble) defines.ISLE_SECTION = '';
  if (o.cover) defines.ISLE_COVER = '';
  if (PATTERNS[o.pattern] >= 8) defines.ISLE_PATTERN2 = '';
  if (o.emissiveFlicker) defines.ISLE_EFLICK = '';
  if (o.fadeY) defines.ISLE_FADEY = '';
  // (Ember Forge) the heat mask: `heat` 0..1, `heatLava` 0..1 (off unless named)
  if (o.heat !== undefined && o.heat !== null) defines.ISLE_HEAT = '';
  // (Ember Forge, the Lowlands) glossy glass specks: `glint` 0..1 (off unless named)
  if (o.glint > 0) defines.ISLE_GLINT = '';
  if (lightEx) defines.ISLE_LIGHTX = '';
  if (forgeLava) defines.ISLE_FGLAVA = '';

  const own = {
    uRamp: { value: ramp(o.ramp) },
    uRamp2: { value: ramp(o.ramp2 || o.ramp) },
    uTones: { value: rampTones(o.ramp) },
    uTones2: { value: rampTones(o.ramp2 || o.ramp) },
    uLift: { value: o.lift },
    uSunK: { value: o.sunK },
    uSkyK: { value: o.skyK },
    uWrap: { value: o.wrap },
    uGrain: { value: o.grain },
    uMottle: { value: o.mottle },
    uMottleScale: { value: o.mottleScale },
    uDitherW: { value: o.ditherW },
    uDitherNoise: { value: o.ditherNoise },
    uSpeckle: { value: o.speckle },
    uOutlineW: { value: o.outline },
    uEmissive: { value: new THREE.Vector3(...(o.emissive || [0, 0, 0])) },
    uEmissiveDay: { value: o.emissiveDay },
    uEmissiveNight: { value: o.emissiveNight },
    uGlow: { value: o.glow },
    uSnowAffect: { value: o.snow },
    uWetAffect: { value: o.wet },
    uLeafCut: { value: o.leafCut },
    uPattern: { value: PATTERNS[o.pattern] ?? 0 },
    uPatternSize: { value: new THREE.Vector2(...o.patternSize) },
    uPatternAmt: { value: o.patternAmt },
    uShadowRecv: { value: o.shadowRecv },
    uLampK: { value: o.lampK },
    uWindAmt: { value: o.wind },
    uWindHeight: { value: o.windHeight },
    uWindFlutter: { value: o.flutter },
    uDeepAt: { value: o.deepAt },
    uFlowSpeed: { value: o.flowSpeed },
  };
  if (o.splat) {
    const s = [...o.splat, o.splat[0], o.splat[0], o.splat[0]].slice(0, 4);
    own.uSplatRamps = { value: new THREE.Vector4(...s.map((n) => ramp(n))) };
    own.uSplatTones = { value: new THREE.Vector4(...s.map((n) => rampTones(n))) };
    if (o.splat2) {
      const s2 = [...o.splat2, o.splat2[0], o.splat2[0], o.splat2[0]].slice(0, 4);
      own.uSplatRamps2 = { value: new THREE.Vector4(...s2.map((n) => ramp(n))) };
      own.uSplatTones2 = { value: new THREE.Vector4(...s2.map((n) => rampTones(n))) };
    }
    own.uSplatDither = { value: o.splatDither };
    own.uSplatRag = { value: o.splatRag };
    own.uSplatRagScale = { value: o.splatRagScale };
  }
  if (o.leafCells) {
    const c = { ...CELL_DEFAULTS, ...o.leafCells };
    own.uCellSize = { value: c.size };
    own.uCellTilt = { value: c.tilt };
    own.uCellLine = { value: c.line };
    own.uCellVar = { value: c.var };
    own.uCellMix = { value: c.mix };
    own.uCellCut = { value: c.cut };
    own.uCellBloom = { value: c.bloom };
    own.uBloomRamp = { value: ramp(c.bloomRamp) };
    own.uCellCapLift = { value: c.capLift };
    own.uCellCapTop = { value: c.capTop };
    own.uCellMass = { value: c.mass };
    own.uCellLime = { value: c.lime };
  }
  if (o.cut || o.bubble) {
    ensureCapRamp();
    own.uCapOwn = { value: new THREE.Vector2(o.capRamp ? ramp(o.capRamp) : -1, o.capRamp ? rampTones(o.capRamp) : 0) };
  }
  if (o.cover) {
    const c = { ...COVER_DEFAULTS, ...o.cover };
    const frost = c.frost || c.ramp;
    own.uCoverRamps = { value: new THREE.Vector4(ramp(c.ramp), rampTones(c.ramp), ramp(frost), rampTones(frost)) };
    own.uCoverAmt = { value: new THREE.Vector4(c.amount, c.frostAmount, c.up[0], c.up[1]) };
    own.uCoverOpt = { value: new THREE.Vector4(c.scale, c.cracks, c.light, c.edge) };
  }
  if (o.fadeY) {
    const [y0, y1, y2 = -1e5, y3 = -1e5] = o.fadeY;
    own.uFadeY = { value: new THREE.Vector4(y0, y1, y2, y3) };
  }
  if (o.emissiveFlicker) {
    const f = typeof o.emissiveFlicker === 'string' ? { kind: o.emissiveFlicker } : o.emissiveFlicker;
    own.uEFlick = { value: new THREE.Vector2(FLICKER_ID[f.kind] ?? 1, f.amt ?? FLICKER_AMT[f.kind] ?? 0.1) };
  }
  if (defines.ISLE_GLINT !== undefined) own.uGlint = { value: o.glint };
  if (defines.ISLE_HEAT !== undefined) {
    own.uHeat = { value: o.heat };
    own.uHeatLava = { value: o.heatLava ?? 0 };
  }

  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragText(),
    uniforms: { ...U, ...own },
    defines,
    side: o.doubleSide || o.bubble ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: false,
  });
  // untagged geometry under a cut material reads aCut as (0, 0, 0, 0): never cut (not whatever the attribute slot held)
  if (o.cut) m.defaultAttributeValues = { ...m.defaultAttributeValues, aCut: [0, 0, 0, 0] };
  m.userData.isle = o;
  cache.set(key, m);
  return m;
}

/** Same as makeMaterial but turns on per-vertex variation (geometry 'color' attribute: x light shift, y ramp2 blend). */
export function makeVaryingMaterial(opts = {}) {
  const m = makeMaterial({ ...opts, __varying: true });
  m.vertexColors = true;
  return m;
}
