// Post passes. The world renders at the art resolution (one texel = one art pixel); these passes add
// the sky, outlines, glow, fog and grade there, then the upscale blows it up with crisp nearest sampling.
//
// The crypt composite (world two, Crypt; end of this file): installCryptComposite(engine) swaps the composite for
// a variant built from the same source at its "// @crypt-..." comment markers (comments only, so the island's
// program is unchanged): a stepped void instead of the sky, the skeleton's night sight, and the deferred volumes and
// water of engine/volumes.js and engine/clearwater.js, worked out per art pixel from the depth buffer.
import * as THREE from 'three';
import { U } from './material.js';

export const FULLSCREEN_VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// half-res pass: keep only what glows (colour x glow alpha)
export const GLOW_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uSrc;
void main() {
  ivec2 m = ivec2(uSrc) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec4 s = texelFetch(tColor, min(p + ivec2(x, y), m), 0);
    c += s.rgb * clamp(s.a, 0.0, 4.0);
  }
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

export const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uDir;
uniform vec2 uSize;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 px = uDir / uSize;
  vec3 c = texture2D(tSrc, uv).rgb * 0.2270270270;
  c += texture2D(tSrc, uv + px * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, uv - px * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, uv + px * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSrc, uv - px * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

export const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uSize;
void main() { gl_FragColor = vec4(texture2D(tSrc, gl_FragCoord.xy / uSize).rgb, 1.0); }
`;

export const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tGlowA;
uniform sampler2D tGlowB;
uniform vec2 uRes;
uniform vec2 uPixOrigin;
uniform float uDepthRange;
uniform float uEdgeWorld;
uniform float uOutline;
uniform vec3 uOutlineMul;
uniform vec3 uInkFloor;
uniform vec2 uOutlineSoft;
uniform vec3 uSunView;
uniform float uHighlight;
uniform float uGlow;
uniform vec4 uGlowQ;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyBottom;
uniform float uStars;
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogStep;
uniform float uVeil;
uniform float uMist;
uniform float uMistHeight;
uniform vec2 uMistRamp;
uniform float uMistCap;
uniform float uWaterFog;
uniform float uWaterMist;
uniform mat4 uInvViewProj;
uniform float uFlash;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uGrade;
uniform vec4 uTone;
uniform vec3 uToeColor;
uniform float uVignette;
uniform float uLevels;
uniform float uDither;
uniform float uMoon;
uniform vec2 uMoonPos;
// @crypt-decl

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float bayer(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
// flat steps with a narrow dithered seam: x in level units; most of each level is one flat value and only the
// fraction between lo and hi dithers (with Bayer) into the next, so gradients read as painted one-tone steps
float stepSeam(float x, float lo, float hi, ivec2 wp) {
  float b = floor(x);
  return b + step(bayer(wp), smoothstep(lo, hi, x - b));
}
// the same with a seam about as wide on screen whatever the gradient (fog and mist): hw is the seam's half width in
// level units round mid, taken from how fast x changes per pixel, so a slow gradient over a big area (dawn mist on
// a flat floor, fog across a crown) steps cleanly instead of printing a wide 50 % checker near a level's middle
float stepSeamW(float x, float mid, float hw, ivec2 wp) {
  float b = floor(x);
  return b + step(bayer(wp), smoothstep(mid - hw, mid + hw, x - b));
}
float depthAt(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uRes) - 1), 0).r; }
vec4 normalAt(ivec2 p) { vec4 n = texelFetch(tNormal, clamp(p, ivec2(0), ivec2(uRes) - 1), 0); return vec4(n.xyz * 2.0 - 1.0, n.a); }

vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

vec3 skyColor(vec2 uv, ivec2 wp) {
  float y = uv.y;
  vec3 c = y > 0.5 ? mix(uSkyMid, uSkyTop, smoothstep(0.5, 1.0, y)) : mix(uSkyBottom, uSkyMid, smoothstep(0.0, 0.5, y));
  // dithered banding so the gradient reads as pixel art
  float b = bayer(wp);
  c += (b - 0.5) * 0.018;
  // stars
  vec2 sp = vec2(wp);
  float h = h2(floor(sp));
  if (h > 0.9965 && uStars > 0.0) {
    float tw = 0.6 + 0.4 * sin(uTime * (1.1 + fract(h * 97.0) * 2.7) + h * 400.0);
    c += vec3(0.75, 0.8, 1.0) * uStars * tw * (0.4 + 0.6 * smoothstep(0.25, 0.8, y));
  }
  // moon
  if (uMoon > 0.0) {
    vec2 mp = uMoonPos * uRes;
    float r = max(4.0, uRes.y * 0.022);
    float d = length(vec2(gl_FragCoord.xy) - mp);
    if (d < r) {
      float crater = step(0.72, h2(floor((gl_FragCoord.xy - mp) / 2.0) + 13.0)) * step(d, r - 1.5);
      c = mix(c, vec3(1.0, 0.96, 0.84) * (1.2 - crater * 0.22 - smoothstep(r - 2.0, r, d) * 0.15), uMoon);
    } else {
      c += vec3(0.4, 0.45, 0.7) * uMoon * 0.22 * exp(-(d - r) / (r * 1.1));
    }
  }
  return c;
}
// @crypt-fns

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 wp = p + ivec2(uPixOrigin);
  vec2 uv = (vec2(p) + 0.5) / uRes;
  vec4 sc = texelFetch(tColor, p, 0);
  float d = depthAt(p);
  bool bg = d >= 0.99999;
  // water flag: a negative outline weight marks a water pixel (no outline, no height mist, a little fog);
  // sea flag: an outline weight of 2 + w marks the cloud sea (outline weight w, no distance fog, no tone curve)
  bool water = false;
  bool seaF = false;
  float emis = 0.0; // glow alpha of the surface itself (windows, lamps, fire, fireflies)
  vec3 c;
  if (bg) {
    // @crypt-void-begin
    c = skyColor(uv, wp);
    // @crypt-void-end
  } else {
    c = sc.rgb;
    emis = sc.a;
    vec4 n = normalAt(p);
    water = n.a < 0.0;
    seaF = n.a > 1.5;
    float w = seaF ? n.a - 2.0 : max(n.a, 0.0);
    if (w > 0.01 && uOutline > 0.0) {
      // outline: this pixel is in front of a much farther neighbour -> darken it
      float thr = uEdgeWorld / uDepthRange;
      float e = 0.0;
      e = max(e, step(thr, depthAt(p + ivec2(1, 0)) - d));
      e = max(e, step(thr, depthAt(p - ivec2(1, 0)) - d));
      e = max(e, step(thr, depthAt(p + ivec2(0, 1)) - d));
      e = max(e, step(thr, depthAt(p - ivec2(0, 1)) - d));
      if (e > 0.0) {
        // selective and light: the sunlit rim of soft things (outline weight under uOutlineSoft.x: foliage, fleece)
        // keeps no line, hard things keep most of theirs, and the line is a darker shade of the surface itself,
        // never below the ink floor (so shade-side edges stay readable instead of going black)
        float k = uOutline * min(w * 1.4, 1.0);
        float lit = smoothstep(0.05, 0.5, dot(n.xyz, uSunView));
        float soft = 1.0 - smoothstep(uOutlineSoft.x, uOutlineSoft.x + 0.12, w);
        k *= 1.0 - lit * mix(uOutlineSoft.y, 1.0, soft);
        vec3 ink = max(c * uOutlineMul, min(c, uInkFloor));
        c = mix(c, ink, k);
      } else if (w > 0.75 && uHighlight > 0.0) {
        // crisp light on convex creases (roof ridges, eaves, plank edges)
        vec4 nu = normalAt(p + ivec2(0, 1));
        vec4 nl = normalAt(p - ivec2(1, 0));
        float crease = max(1.0 - dot(n.xyz, nu.xyz), 1.0 - dot(n.xyz, nl.xyz));
        float closer = step(depthAt(p + ivec2(0, 1)) - d, 0.0005) * step(depthAt(p - ivec2(1, 0)) - d, 0.0005);
        c *= 1.0 + uHighlight * step(0.35, crease) * closer;
      }
    }
  }

  // reconstruct the world position for height mist and distance fog
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 wpos = uInvViewProj * ndc;
  wpos /= wpos.w;
  // @crypt-volumes
  // the cloud sea under the island gets no distance fog and keeps its own tones (no tone curve), so the
  // whole-island view shows it clean; the weather's height mist still veils it. Pixels with the sea flag are sea
  // outright, wherever their (flattened) depth puts them; the rest fall back to world height (sea fully below
  // y -46, island above -40). No height alone can tell them apart: a heap's flattened depth reads as high as
  // y -40.7 in the overview, and other pixels (outline weight 0) reach down to -47. sea = 1 on the island, 0 on the
  // cloud sea and the sky
  float sea = (bg || seaF) ? 0.0 : smoothstep(-46.0, -40.0, wpos.y);
  // distance fog and height mist in fog levels, worked out for every pixel (outside the branches below, so the
  // screen gradient fwidth() takes of it is defined everywhere)
  float fd = clamp((d * uDepthRange - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  // height mist over a broad band of heights (look.mistRamp: full from uMistHeight - 18 down, none from
  // uMistHeight + 6 up), so it changes over 24 m of height, never along a 1-2 m dip.
  // Round F: over the cloud sea (sea = 0) the mist comes in as fog levels, without its noise, so it lies as one flat
  // level (fog weather keeps the island floating in fog, no seam wandering across the sea); on the island it is a thin
  // continuous share of the fog colour (like the veil, at most look.mistCap = half a level), so it never draws a level
  // of its own. Stepped, it traced every hollow's height contour: a flat plateau with a crisp seam (a pale ellipse by
  // the hives in fog, a grey sheet over the low woods in rain and storm)
  float mistH = uMist * (1.0 - smoothstep(uMistHeight + uMistRamp.x, uMistHeight + uMistRamp.y, wpos.y));
  float mist = mistH * (0.75 + 0.5 * n2(wpos.xz * 0.06 + uTime * 0.02));
  float fogX = clamp(uFog * fd * sea + mistH * (1.0 - sea), 0.0, 0.92) * uFogStep.x;
  float mistV = min(mist * sea, uMistCap);
  float fogW = fwidth(fogX);
  if (!bg) {
    float q;
    if (water) {
      // water keeps its own two-tone dither readable: a share of the distance fog (look.waterFog) and of
      // the mist without its noise (look.waterMist, default none), in flat undithered steps, so no second
      // checker lands on top of it and a still pond takes one even level
      q = floor(clamp(uFog * fd * sea * uWaterFog + mistH * uWaterMist, 0.0, 0.92) * 6.0 + 0.5) / 6.0;
    } else {
      // distance fog and mist in flat steps with a narrow dithered seam between them: no regular dot screen,
      // and below about half a step (clear days at close range) nothing at all. The seam is about 2.5 px wide
      // on screen (from the gradient), never wider than look.fogSteps' lo..hi: a slow gradient over a big area
      // (dawn mist on the woods floor, fog across a crown) steps cleanly instead of printing a 50 % checker
      float hw = clamp(fogW * 1.25, 0.002, 0.5 * (uFogStep.z - uFogStep.y));
      q = stepSeamW(fogX, 0.5 * (uFogStep.y + uFogStep.z), hw, wp + 3) / uFogStep.x;
    }
    // fog weather: a flat veil over everything, trees included (one even level, nothing to dither), and the island's
    // continuous height mist with it (water keeps its own: look.waterMist, above)
    float v = 1.0 - (1.0 - uVeil) * (1.0 - (water ? 0.0 : mistV));
    q = v + (1.0 - v) * q;
    c = mix(c, uFogColor, q);
  }

  // glow (windows, lanterns, fire, fireflies) as discrete rings: the blurred glow's strength is cut into a few
  // levels (square-root steps) with a dithered seam between rings; levels under uGlowQ.w are dropped, so the
  // faint outer haze is gone and the outermost ring starts with a dithered edge instead of a smooth halo
  vec3 g = uGlow * (texture2D(tGlowA, uv).rgb + texture2D(tGlowB, uv).rgb * 0.8);
  float gl = max(g.r, max(g.g, g.b));
  if (uGlowQ.x > 0.5) {
    float k = stepSeam(sqrt(gl) * uGlowQ.x, uGlowQ.y, uGlowQ.z, wp + 1);
    float gq = k < uGlowQ.w - 0.5 ? 0.0 : k / uGlowQ.x;
    g *= gq * gq / max(gl, 1e-5);
    gl = gq * gq;
  }
  c += g;
  c += uFlash * (bg ? vec3(0.8, 0.85, 1.0) : vec3(0.3, 0.32, 0.4));

  c = toSRGB(clamp(c, 0.0, 4.0));
  c = min(c, vec3(1.0));
  c *= uGrade;
  float l = dot(c, LUMA);
  c = mix(vec3(l), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  vec2 q = uv - 0.5;
  q.x *= uRes.x / uRes.y;
  c *= 1.0 - uVignette * smoothstep(0.5, 1.1, length(q));
  c = clamp(c, 0.0, 1.0);

  // tone curve for the island (not the sky or the cloud sea): lift the blacks towards a teal floor, fading out
  // by the toe knee, and ease the whites above the shoulder knee; lights and their glow keep their punch
  if (uTone.w > 0.0 && sea > 0.0) {
    float L0 = dot(c, LUMA);
    float t = max(0.0, 1.0 - L0 / uTone.x);
    vec3 cT = c + uToeColor * (t * t);
    float L1 = dot(cT, LUMA);
    float over = max(0.0, L1 - uTone.y);
    float Ls = min(L1, uTone.y) + over / (1.0 + over / uTone.z);
    float keep = clamp(max(emis * 4.0, gl * 8.0), 0.0, 1.0);
    vec3 cS = cT * mix(Ls / max(L1, 1e-4), 1.0, keep);
    c = mix(c, clamp(cS, 0.0, 1.0), uTone.w * sea);
  }
  // @crypt-post
  if (uLevels > 1.5) {
    float L = uLevels - 1.0;
    c = floor(c * L + 0.5 + (bayer(wp) - 0.5) * uDither) / L;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

// Nearest-neighbour blow-up with a sub-pixel shift, so the camera glides smoothly while the art
// stays locked to whole pixels.
export const UPSCALE_FRAG = /* glsl */ `
uniform sampler2D tPix;
uniform float uPixel;
uniform vec2 uShift;
uniform vec2 uLow;
void main() {
  vec2 o = gl_FragCoord.xy / uPixel + uShift;
  ivec2 p = clamp(ivec2(floor(o)), ivec2(0), ivec2(uLow) - 1);
  gl_FragColor = vec4(texelFetch(tPix, p, 0).rgb, 1.0);
}
`;

// ---- the crypt composite (world two, Crypt; docs/ARCHITECTURE.md "Crypt environment, volumes and clear water") ----
//
// installCryptComposite(engine) (env.setProfile('crypt') calls it) rebuilds the composite from COMPOSITE_FRAG with the
// chunks below put in at its "// @crypt-..." markers, adds the uniforms in CRYPT_U, and runs the cryptHook() packers
// (volumes, water) just before the composite draws. Everything here is worked out per art pixel from the depth
// buffer, so every volume is depth-tested exactly (a wall in front hides a beam, the floor cuts a halo, the part of a
// leg under the water is tinted and the part above is not) and needs no geometry of its own. Off until installed: the
// island never compiles any of it.

export const CRYPT_LIMITS = { beams: 16, halos: 16, mist: 6, caustics: 4, water: 6, ripples: 16 };
const L_ = CRYPT_LIMITS;
const vec3U = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
const vec4U = (n) => ({ value: Array.from({ length: n }, () => new THREE.Vector4()) });

/** Uniforms of the crypt composite, shared by reference: env.js, volumes.js and clearwater.js write their values. */
export const CRYPT_U = {
  // the void (sRGB): the hour above's glow at the top of the frame, navy in the middle, the deep's warmth at the bottom
  uVoidTop: vec3U(0.078, 0.11, 0.18),
  uVoidMid: vec3U(0.059, 0.078, 0.125),
  uVoidBot: vec3U(0.082, 0.067, 0.1),
  uVoidBands: { value: 7 },
  // night sight (the skeleton): 0..1, and the cool grey the darks lean towards (a tint of luminance about 1)
  uNightSight: { value: 0 },
  uNightCool: vec3U(0.86, 1.0, 1.2),
  // the key light now: linear colour x strength, the direction towards it, the lightning share
  uKeyCol: vec3U(),
  uKeyDir: vec3U(0, 1, 0),
  uCrFlash: { value: 0 },
  uCrAir: { value: new THREE.Vector4() }, // the air now, for the beams: Grey, Mist, Frost (weights 0..1), unused
  // volumes (engine/volumes.js)
  uBeamN: { value: 0 },
  uBeamA: vec4U(L_.beams), // hole centre x, hole y, hole centre z, floor y
  uBeamB: vec4U(L_.beams), // cos, sin of the hole's turn, half sizes rx, rz
  uBeamC: vec4U(L_.beams), // strength, top fade (share of the height), pool reach (radii), pool strength
  uBeamGain: { value: new THREE.Vector4(0.05, 0.22, 0.02, 0.0) }, // beam level, pool lift, pool add, the cool cast where a beam lands
  // light through dust (light polish, Nov 9): the share of the height over which a beam fades towards the floor, what is
  // left of it at the floor, how much the drifting dust clumps break it up (0 = an even shaft), dust clumps per metre
  uBeamShape: { value: new THREE.Vector4(0.55, 0.22, 0.5, 2.0) },
  uHaloN: { value: 0 },
  uHaloP: vec4U(L_.halos), // centre xyz, radius
  uHaloC: vec4U(L_.halos), // linear colour per level, strength
  uMistN: { value: 0 },
  uMistA: vec4U(L_.mist), // x0, z0, x1, z1
  uMistB: vec4U(L_.mist), // y0, y1, density per metre of view path, levels
  uMistC: vec4U(L_.mist), // veil colour per level (linear), lift of the colour below per level
  uMistD: vec4U(L_.mist), // noise scale, drift x, drift z, edge (m)
  uCausN: { value: 0 },
  uCausA: vec4U(L_.caustics), // x0, y0, z0, x1
  uCausB: vec4U(L_.caustics), // y1, z1, strength, pattern scale
  uCausC: vec4U(L_.caustics), // linear colour, key light only (1) or everywhere (0)
  // water (engine/clearwater.js)
  uWaterN: { value: 0 },
  uWatA: vec4U(L_.water), // centre x, z, half sizes x, z
  uWatB: vec4U(L_.water), // cos, sin of the turn, surface y, shape (0 box, 1 ellipse)
  uWatC: vec4U(L_.water), // absorption r, g, b per metre of view path, depth step (m of view path)
  uWatD: vec4U(L_.water), // deep colour (linear), caustics
  uWatE: vec4U(L_.water), // sparkle, gloss bands, rings, streaks
  uWatF: vec4U(L_.water), // wet band height (m), wet band multiplier, contact line, caustic scale
  uWatG: vec4U(L_.water), // ice rim width now (m, winter above), unused x3
  uRippleN: { value: 0 },
  uRipple: vec4U(L_.ripples), // x, z, radius now, strength now
  uRippleW: { value: new Float32Array(L_.ripples) }, // which water it is on
};

const CRYPT_DECL = /* glsl */ `
#define ISLE_CRYPT 1
#define CR_BEAMS ${L_.beams}
#define CR_HALOS ${L_.halos}
#define CR_MIST ${L_.mist}
#define CR_CAUS ${L_.caustics}
#define CR_WATER ${L_.water}
#define CR_RIPPLES ${L_.ripples}
#define CR_LIGHTS CR_LIGHTS_N
uniform vec3 uVoidTop;
uniform vec3 uVoidMid;
uniform vec3 uVoidBot;
uniform float uVoidBands;
uniform float uNightSight;
uniform vec3 uNightCool;
uniform vec3 uKeyCol;
uniform vec3 uKeyDir;
uniform float uCrFlash;
uniform vec4 uCrAir;
uniform vec3 uCamW;
uniform float uPPUw;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec4 uLightPos[CR_LIGHTS];
uniform vec4 uLightCol[CR_LIGHTS];
uniform vec4 uLightBoxMin[CR_LIGHTS];
uniform vec4 uLightBoxMax[CR_LIGHTS];
uniform int uLightCount;
uniform int uBeamN;
uniform vec4 uBeamA[CR_BEAMS];
uniform vec4 uBeamB[CR_BEAMS];
uniform vec4 uBeamC[CR_BEAMS];
uniform vec4 uBeamGain;
uniform vec4 uBeamShape;
uniform int uHaloN;
uniform vec4 uHaloP[CR_HALOS];
uniform vec4 uHaloC[CR_HALOS];
uniform int uMistN;
uniform vec4 uMistA[CR_MIST];
uniform vec4 uMistB[CR_MIST];
uniform vec4 uMistC[CR_MIST];
uniform vec4 uMistD[CR_MIST];
uniform int uCausN;
uniform vec4 uCausA[CR_CAUS];
uniform vec4 uCausB[CR_CAUS];
uniform vec4 uCausC[CR_CAUS];
uniform int uWaterN;
uniform vec4 uWatA[CR_WATER];
uniform vec4 uWatB[CR_WATER];
uniform vec4 uWatC[CR_WATER];
uniform vec4 uWatD[CR_WATER];
uniform vec4 uWatE[CR_WATER];
uniform vec4 uWatF[CR_WATER];
uniform vec4 uWatG[CR_WATER];
uniform int uRippleN;
uniform vec4 uRipple[CR_RIPPLES];
uniform float uRippleW[CR_RIPPLES];
`;

const CRYPT_FNS = /* glsl */ `
const vec3 CR_CAUSTIC = vec3(0.1441, 0.6376, 0.2542); // #6ad18a, the drowned crypt's caustic lines (DESIGN.md 11)
vec3 crLin(vec3 s) { return mix(s / 12.92, pow((s + 0.055) / 1.055, vec3(2.4)), step(0.04045, s)); }
// a dither threshold: the Bayer grid broken by world-locked noise, so seams never print a regular dot screen
float crDither(ivec2 q) { return mix(bayer(q), h2(vec2(q) * 0.7071 + 11.31), 0.45); }
// flat steps (x in levels) with a narrow dithered seam of half width hw round the middle of each level
float crStep(float x, ivec2 q, float hw) {
  float b = floor(x);
  return b + step(crDither(q), smoothstep(0.5 - hw, 0.5 + hw, x - b));
}
float crFbm(vec2 p) { return n2(p) * 0.62 + n2(p * 2.13 + vec2(3.7, 1.9)) * 0.38; }

// the void: a vertical gradient in flat sRGB bands with narrow seams (never black, no smooth ramp)
vec3 crVoid(vec2 uv, ivec2 q) {
  float n = max(uVoidBands, 1.0);
  float k = clamp(crStep(clamp(uv.y, 0.0, 1.0) * n, q, 0.07) / n, 0.0, 1.0);
  vec3 s = k < 0.45 ? mix(uVoidBot, uVoidMid, smoothstep(0.0, 0.45, k)) : mix(uVoidMid, uVoidTop, smoothstep(0.45, 1.0, k));
  return crLin(s);
}

// does the key light reach P (4 taps of the shadow map; 1 = lit)
float crKeyVis(vec3 P, float bias) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 s4 = uShadowMatrix * vec4(P, 1.0);
  vec3 s = s4.xyz / s4.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  vec2 tx = 1.0 / vec2(textureSize(uShadowMap, 0));
  float v = step(s.z - bias, texture(uShadowMap, s.xy + tx * vec2(-0.6, -0.6)).r);
  v += step(s.z - bias, texture(uShadowMap, s.xy + tx * vec2(0.6, -0.6)).r);
  v += step(s.z - bias, texture(uShadowMap, s.xy + tx * vec2(-0.6, 0.6)).r);
  v += step(s.z - bias, texture(uShadowMap, s.xy + tx * vec2(0.6, 0.6)).r);
  return v * 0.25;
}

// caustic web: two drifting noise fields, a thin line where they meet (small = on the line)
float crCaustic(vec3 P, float scale) {
  vec2 p = P.xz * scale + vec2(P.y * scale * 0.73, -P.y * scale * 0.41);
  float t = uTime;
  float a = n2(p + vec2(t * 0.31, t * 0.19));
  float b = n2(p * 1.29 + vec2(-t * 0.23, t * 0.29) + vec2(7.3, 2.1));
  return abs(a - b);
}

// ---- water: what lies under the surface (P below it), seen through the surface at Q ----
vec3 crUnder(vec3 c, vec3 P, vec3 Q, vec3 V, vec3 nW, float s, int i, float w, float edge, vec2 F2, vec2 R2, ivec2 q) {
  vec4 C = uWatC[i];
  vec4 D = uWatD[i];
  vec4 E = uWatE[i];
  vec4 F = uWatF[i];
  // the view path through the water in flat steps: each step tints a little deeper
  float sq = crStep(s / max(C.w, 1e-3), q + ivec2(5, 2), 0.06) * C.w;
  vec3 tr = exp(-C.rgb * sq);
  vec3 col = c * tr + D.rgb * (1.0 - tr);
  // the surface's own light: a pale tint of the water lit by the key light (rings, glints, the contact line)
  vec3 hl = D.rgb * 2.6 + uKeyCol * 0.16 + vec3(0.006, 0.01, 0.01);
  // caustic lines on whatever lies under the water, where the key light reaches it (the slot shaft), faint elsewhere
  if (D.w > 0.0) {
    float kv = crKeyVis(P + uKeyDir * 0.05, 0.0005);
    float k = D.w * (kv + 0.1);
    if (k > 0.02) {
      float cl = crCaustic(P, F.w);
      float line = 1.0 - step(0.05, cl);
      col += (CR_CAUSTIC * (0.03 + 0.22 * dot(uKeyCol, vec3(0.33)))) * line * k * tr.g;
    }
  }
  // gloss bands: thin bright dashes drifting along the surface, over what lies under it
  if (E.y > 0.0) {
    vec2 g = vec2(dot(Q.xz, R2), dot(Q.xz, F2));
    float gn = n2(vec2(g.x * 0.8, g.y * 4.2) + vec2(uTime * 0.11, uTime * 0.035));
    float gb = step(1.0 - E.y * 0.5, gn);
    col = col * (1.0 + 0.3 * gb) + hl * (0.22 * gb);
  }
  // the contact line where something stands out of the water (a pixel or so under the surface, steep faces only)
  float lineH = 1.2 / (uPPUw * 0.866);
  if (F.z > 0.0 && P.y > w - lineH && abs(nW.y) < 0.6) col = col * (1.0 + 0.25 * F.z) + hl * (0.5 * F.z);
  // ripple rings, one pixel wide, two per ripple
  if (E.z > 0.0 && uRippleN > 0) {
    float ring = 0.0;
    for (int r = 0; r < CR_RIPPLES; r++) {
      if (r >= uRippleN) break;
      if (abs(uRippleW[r] - float(i)) > 0.5) continue;
      vec4 R = uRipple[r];
      vec2 e = Q.xz - R.xy;
      float dl = length(e);
      if (dl > R.z + 0.6) continue;
      vec2 en = e / max(dl, 1e-4);
      float ca = dot(en, R2), cf = dot(en, F2);
      float pxm = uPPUw * sqrt(ca * ca + 0.25 * cf * cf); // art pixels per metre along e on screen
      float d1 = abs(dl - R.z) * pxm;
      float d2 = abs(dl - R.z * 0.6) * pxm;
      ring = max(ring, R.w * max(1.0 - step(0.62, d1), 0.55 * (1.0 - step(0.62, d2))));
    }
    // solid lines in two steps (a dithered 1 px line would read as loose dots): strong, then faint as it fades
    ring *= E.z;
    if (ring > 0.12) col = col * 1.12 + hl * (ring > 0.4 ? 0.7 : 0.35);
  }
  // glints: a few soft twinkles, mostly where the key light falls on the surface
  if (E.x > 0.0) {
    float kv = crKeyVis(Q, 0.0002);
    float sd = h2(vec2(q) * 0.37 + 3.1);
    float tw = floor(uTime * (1.1 + sd * 1.6) + sd * 9.0);
    float sp = step(1.0 - E.x * (0.012 + 0.988 * kv), h2(vec2(q) * 1.13 + tw * 13.7));
    col = mix(col, hl * 1.8 + uKeyCol * 0.12, sp);
  }
  // winter above: a rim of ice along the edge, pale and flat, its inner edge ragged
  float ice = uWatG[i].x;
  if (ice > 0.0) {
    float ie = edge - ice * (0.75 + 0.5 * n2(Q.xz * 2.3));
    if (ie < 0.0) return mix(col, hl * 2.2 + vec3(0.045, 0.058, 0.07), ie < -0.08 ? 0.78 : 0.5);
  }
  // the lights' streaks: each flame's mirror image smeared into a dashed vertical streak on the surface
  if (E.w > 0.0) {
    vec3 st = vec3(0.0);
    for (int l = 0; l < CR_LIGHTS; l++) {
      if (l >= uLightCount) break;
      vec4 Lp = uLightPos[l];
      float hh = Lp.y - w;
      if (hh <= 0.02 || hh > 8.0) continue;
      // a light kept in its room (engine A's light bounds) streaks only on water inside its box (engine check, Nov 8)
      vec4 Lb = uLightBoxMax[l];
      if (Lb.w > 0.5) {
        vec4 La = uLightBoxMin[l];
        vec3 o3 = max(La.xyz - Q, Q - Lb.xyz);
        if (max(max(o3.x, o3.y), o3.z) > La.w) continue;
      }
      vec2 Qs = Lp.xz + V.xz * (hh / V.y); // where the view ray through the mirror image (w - hh) crosses the surface
      vec2 e = Q.xz - Qs;
      float ac = abs(dot(e, R2)) * uPPUw;
      float al = dot(e, F2) * uPPUw * 0.5;
      float len = 3.0 + hh * uPPUw * 0.32;
      if (ac > 1.6 || al > len * 0.3 || al < -len) continue;
      float fall = 1.0 - (al < 0.0 ? -al / len : al / (len * 0.3));
      float wid = 1.0 - step(0.5 + 1.1 * fall, ac);
      float dash = step(0.38, fract(al * 0.21 + uTime * 0.55 + float(l) * 0.37));
      st += uLightCol[l].rgb * (uLightCol[l].w * fall * wid * dash);
    }
    float sl = dot(st, vec3(0.2126, 0.7152, 0.0722));
    if (sl > 0.0) {
      float lv = crStep(min(sl * E.w * 2.0, 2.0), q + ivec2(4, 1), 0.08) * 0.5;
      col += st / max(sl, 1e-4) * (lv * 0.15);
    }
  }
  return col;
}

vec3 crWater(vec3 c, vec3 P, vec3 O, vec3 V, vec3 nW, float tP, ivec2 q) {
  vec2 F2 = normalize(V.xz + vec2(1e-6, 0.0));
  vec2 R2 = vec2(-F2.y, F2.x);
  for (int i = 0; i < CR_WATER; i++) {
    if (i >= uWaterN) break;
    vec4 A = uWatA[i];
    vec4 B = uWatB[i];
    float w = B.z;
    if (P.y < w) {
      float tq = (w - O.y) / V.y;
      vec3 Q = O + V * tq;
      vec2 d = Q.xz - A.xy;
      vec2 u = vec2(B.x * d.x - B.y * d.y, B.y * d.x + B.x * d.y) / A.zw;
      bool inside = B.w < 0.5 ? (abs(u.x) < 1.0 && abs(u.y) < 1.0) : dot(u, u) < 1.0;
      if (!inside) continue;
      // how far Q is inside the footprint's edge (metres; for the ice rim)
      vec2 l = u * A.zw;
      float edge = B.w < 0.5 ? min(A.z - abs(l.x), A.w - abs(l.y)) : (1.0 - length(u)) * min(A.z, A.w);
      return crUnder(c, P, Q, V, nW, tP - tq, i, w, edge, F2, R2, q);
    }
    vec4 F = uWatF[i];
    if (F.x > 0.0 && P.y < w + F.x && abs(nW.y) < 0.6) {
      // the wet band: walls, columns and rims just above the water line, darker, its top edge dithered
      vec2 d = P.xz - A.xy;
      vec2 l = vec2(B.x * d.x - B.y * d.y, B.y * d.x + B.x * d.y);
      bool near = B.w < 0.5 ? max(abs(l.x) - A.z, abs(l.y) - A.w) < 0.45 : length(l / (A.zw + 0.45)) < 1.0;
      float k = (P.y - w) / F.x;
      if (near && (k < 0.7 || crDither(q + 7) > (k - 0.7) * 3.3)) c *= F.y;
    }
  }
  return c;
}

// caustic patches: water light dancing on any surface inside a box (columns and walls round the water)
vec3 crCausBoxes(vec3 c, vec3 P, ivec2 q) {
  for (int i = 0; i < CR_CAUS; i++) {
    if (i >= uCausN) break;
    vec4 A = uCausA[i];
    vec4 B = uCausB[i];
    vec4 C = uCausC[i];
    if (P.x < A.x || P.x > A.w || P.y < A.y || P.y > B.x || P.z < A.z || P.z > B.y) continue;
    float k = B.z * (1.0 - smoothstep(0.5, 1.0, (P.y - A.y) / max(B.x - A.y, 1e-3)));
    if (C.w > 0.5) k *= crKeyVis(P + uKeyDir * 0.05, 0.0005);
    if (k < 0.02) continue;
    float line = 1.0 - step(0.045, crCaustic(P, B.w));
    c += C.rgb * (line * k);
  }
  return c;
}

// beams: cold light falling through holes in the vaults, oblique cylinders along the key light. Look round 1 (E1): a
// beam has no silhouette. Across its width it is full only in its middle third and thins to nothing at the rim, it is
// broken into three or four streaks of unequal width that run its length, it dissolves towards the floor (the pool
// carries the brightness, so the bell, the Vigil Tree or a tomb under it stays readable), and it is the palette's
// shaft teal at the key light's strength, never the moon's lavender. Its levels are joined by wide dithered seams
// (crDither: no regular dot screen), so it reads as light in dust, not as a pane of glass. Then the stepped pool
// round where each lands
const vec3 CR_SHAFT = vec3(0.659, 1.089, 1.125); // #6a8688 (DESIGN.md 12, cold light: shaft), linear, luminance 1
vec3 crBeams(vec3 c, vec3 P, vec3 O, vec3 V, float tP, bool bg, ivec2 q) {
  vec3 D = -normalize(uKeyDir);
  if (D.y > -0.05) return c;
  vec2 sD = D.xz / D.y;
  float I = 0.0, pool = 0.0, cool = 0.0, ring = 0.0, boxK = 0.0;
  for (int i = 0; i < CR_BEAMS; i++) {
    if (i >= uBeamN) break;
    vec4 A = uBeamA[i];
    vec4 B = uBeamB[i];
    vec4 C = uBeamC[i];
    float yT = A.y, yB = A.w;
    vec2 q0 = O.xz - sD * (O.y - yT) - A.xz;
    vec2 qw = V.xz - sD * V.y;
    q0 = vec2(B.x * q0.x - B.y * q0.y, B.y * q0.x + B.x * q0.y) / B.zw;
    qw = vec2(B.x * qw.x - B.y * qw.y, B.y * qw.x + B.x * qw.y) / B.zw;
    float a = dot(qw, qw), b = dot(q0, qw), cc = dot(q0, q0) - 1.0;
    float disc = b * b - a * cc;
    if (disc > 0.0) {
      float sq = sqrt(disc);
      float s0 = max((-b - sq) / a, (yT - O.y) / V.y);
      float s1 = min(min((-b + sq) / a, (yB - O.y) / V.y), tP);
      if (s1 > s0) {
        float u = (s1 - s0) * sqrt(a) * 0.5; // the chord's share of the widest one (through the beam's axis)
        float tm = 0.5 * (s0 + s1);
        float ym = O.y + V.y * tm;
        // across the beam as the view sees it, -1 to 1 from rim to rim: the ray's signed distance from the beam's axis
        // in hole radii. It is the same all the way down the beam, so what is drawn from it runs the beam's length
        float sx = (q0.x * qw.y - q0.y * qw.x) / sqrt(a);
        // no silhouette: full in the middle third, thinning to nothing at the rim
        float env = 1.0 - smoothstep(0.3, 0.97, abs(sx));
        // three or four streaks of unequal width (a slow one-dimensional noise across the beam, a finer one over it),
        // drifting very slowly as the dust moves
        float fi = float(i);
        float sn = n2(vec2(sx * 1.7 + fi * 3.7, fi * 1.9 + uTime * 0.013)) * 0.64 + n2(vec2(sx * 4.6 - fi * 2.3, 7.1 + fi + uTime * 0.021)) * 0.36;
        float streak = mix(0.22, 1.2, smoothstep(0.36, 0.6, sn));
        // it fades out under the vault and down towards the floor (uBeamShape.x of the height, to .y): the fade's mean
        // along the segment (its two ends and its middle)
        float hgt = max(yT - yB, 1e-3);
        float fy = 1.0 / max(C.y * hgt, 1e-3);
        vec3 ys = vec3(O.y + V.y * s0, ym, O.y + V.y * s1);
        vec3 fh = smoothstep(0.0, 1.0, clamp((yT - ys) * fy, 0.0, 1.0));
        fh *= mix(vec3(uBeamShape.y), vec3(1.0), smoothstep(0.0, 1.0, clamp((ys - yB) / max(uBeamShape.x * hgt, 1e-3), 0.0, 1.0)));
        float fade = (fh.x + 4.0 * fh.y + fh.z) / 6.0;
        // light caught in dust: world-fixed clumps drifting slowly down the shaft thin it out and thicken it
        vec3 Pm = O + V * tm;
        vec3 dp = vec3(Pm.x, Pm.y + uTime * 0.07, Pm.z) * uBeamShape.w + fi * 7.3;
        float dn = (n2(dp.xy) + n2(dp.zy + vec2(5.3, 2.9))) * 0.3 + (n2(dp.xy * 2.7 + vec2(3.1, 1.7)) + n2(dp.zy * 2.7 - vec2(1.3, 4.1))) * 0.2;
        float dust = mix(1.0, smoothstep(0.2, 0.8, dn) * 1.6, uBeamShape.z);
        // (the chord itself, not a saturated one: a beam cut short by what stands in it, the bell, veils it less)
        I += u * env * fade * streak * dust * C.x * 1.8;
      }
    }
    if (C.w > 0.0 && !bg && abs(P.y - yB) < 0.4) {
      vec2 pp = P.xz - sD * (P.y - yT) - A.xz;
      pp = vec2(B.x * pp.x - B.y * pp.y, B.y * pp.x + B.x * pp.y) / B.zw;
      // (crypt look round 2: a beam packed with a negative pool reach lands as its hole's rectangle, not the ellipse
      // inside it: the Sanctum's slots, volumes.js beam option box. Every other beam has a reach of 0 or more and
      // takes the round test exactly as before)
      float reach = abs(C.z);
      float r = C.z < 0.0 ? max(abs(pp.x), abs(pp.y)) : length(pp);
      if (r < reach) {
        if (C.z < 0.0) boxK = 1.0;
        // (inside the hole's own patch the key light does the lifting: no pool there, only the cool cast below)
        if (r >= 1.0) pool = max(pool, C.w * (1.0 - (r - 1.0) / max(reach - 1.0, 1e-3)));
        if (r < 1.0) cool = max(cool, C.w);
        else ring = max(ring, C.w * (1.0 - (r - 1.0) / max(reach - 1.0, 1e-3)));
      }
    }
  }
  float fl = 1.0 + uCrFlash * 4.0;
  // shaft teal at the key light's strength (a fifth of the hour's own hue stays: dawn and dusk still warm it a little)
  float keyY = dot(uKeyCol, vec3(0.2126, 0.7152, 0.0722));
  vec3 shaft = mix(CR_SHAFT * keyY, uKeyCol, 0.2);
  // the air (look round 1, X1): in Grey the shafts go grey, in Frost ice-pale and a little stronger, in Mist they
  // spread in the damp (stronger)
  shaft = mix(shaft, vec3(keyY * 0.92), uCrAir.x * 0.8);
  shaft = mix(shaft, vec3(0.9, 1.0, 1.14) * (keyY * 1.2), uCrAir.z * 0.7) * (1.0 + 0.35 * uCrAir.y);
  if (I > 0.0) {
    // three levels with wide dithered seams: the falloff across the beam and along it is dither, never an edge
    float lv = crStep(min(I, 1.0) * 3.0, q + ivec2(1, 3), 0.42);
    c += shaft * ((lv / 3.0) * uBeamGain.x * fl);
  }
  if (pool > 0.0) {
    float lv = crStep(pool * 3.0, q + ivec2(2, 1), 0.16) / 3.0;
    c += c * (lv * uBeamGain.y * fl) + shaft * (lv * uBeamGain.z * fl);
  }
  // cold light on warm stone: where a beam lands (its patch and, less, its ring) the colour leans to shaft teal at its
  // own brightness (uBeamGain.w x the beam's pool strength, by the key light's strength). On cold stone it changes nothing
  // to speak of; on a candle-lit floor (the Sanctum's dais under its three slots) the patch reads cold
  if (cool + ring > 0.0 && uBeamGain.w > 0.0) {
    // (the patch flat, the ring round it falling off in two dithered steps; a beam's pool strength scales both)
    float kc = max(cool, crStep(min(ring, 1.0) * 2.0, q + ivec2(3, 2), 0.2) * 0.3 * max(ring, 0.6));
    // (a box beam's patch, the Sanctum's slots on the lit cream dais: a deeper teal a tone over the floor, not a pale
    // blue-white; with boxK 0, every other beam, the numbers are the old ones)
    kc = min(kc * uBeamGain.w * clamp(keyY * 7.0, 0.0, 1.0), mix(0.85, 0.94, boxK));
    float yc = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, mix(CR_SHAFT, vec3(0.42, 1.12, 1.22), boxK) * (yc * mix(1.08, 0.62, boxK)), kc);
  }
  return c;
}

// halos: warm air round flames, spheres whose chord (cut by whatever the pixel shows) steps into rings
vec3 crHalos(vec3 c, vec3 O, vec3 V, float tP, ivec2 q) {
  for (int i = 0; i < CR_HALOS; i++) {
    if (i >= uHaloN) break;
    vec4 H = uHaloP[i];
    vec3 oc = H.xyz - O;
    float b = dot(oc, V);
    float d2 = dot(oc, oc) - b * b;
    float r2 = H.w * H.w;
    if (d2 >= r2) continue;
    float h = sqrt(r2 - d2);
    float t1 = min(b + h, tP);
    float t0 = b - h;
    if (t1 <= t0) continue;
    // the chord's share of the diameter, its edge broken a little by world-locked noise (no compass circles)
    float u = (t1 - t0) / (2.0 * H.w) + (n2(vec2(q) * 0.21 + float(i) * 7.1) - 0.5) * 0.05;
    vec4 K = uHaloC[i];
    float lv = crStep(max(u, 0.0) * max(u, 0.0) * K.w * 1.7, q + ivec2(i * 3 + 1, i), 0.08);
    c += K.rgb * lv;
  }
  return c;
}

// mist: flat sheets (slabs between two heights over a rectangle), drifting noise, a few flat levels; each level lifts
// the colour below (lift) and adds the mist's own colour (veil), so it shows over the void as well as over stone
vec3 crMist(vec3 c, vec3 O, vec3 V, float tP, ivec2 q) {
  for (int i = 0; i < CR_MIST; i++) {
    if (i >= uMistN) break;
    vec4 A = uMistA[i];
    vec4 B = uMistB[i];
    float s0 = (B.y - O.y) / V.y;
    float s1 = min((B.x - O.y) / V.y, tP);
    if (s1 <= s0) continue;
    vec3 M = O + V * (0.5 * (s0 + s1));
    vec4 Dm = uMistD[i];
    float edge = min(min(M.x - A.x, A.z - M.x), min(M.z - A.y, A.w - M.z));
    if (edge <= 0.0) continue;
    float n = crFbm(M.xz * Dm.x + Dm.yz);
    // banks with clear air between them, ragged towards the sheet's edge
    float cov = smoothstep(0.38, 0.72, n + 0.12 * (n2(M.xz * Dm.x * 3.7 - Dm.yz * 1.6) - 0.5));
    float dens = (s1 - s0) * B.z * cov * smoothstep(0.0, Dm.w, edge - (1.0 - n) * Dm.w * 0.8);
    float lv = crStep(min(dens, 1.0) * B.w, q + ivec2(i * 5 + 1, i * 2 + 3), 0.06);
    if (lv < 0.5) continue;
    vec4 C = uMistC[i];
    c = c * (1.0 + lv * C.w) + C.rgb * lv;
  }
  return c;
}

vec3 crVolumes(vec3 c, vec3 P, float d, bool bg, ivec2 q, vec3 nV) {
  vec3 V = normalize(uCamW);
  float tP = d * uDepthRange; // from the near plane to what the pixel shows (the far plane for the void)
  vec3 O = P - V * tP;
  if (!bg) {
    // the surface's normal in the world (from the view-space normal target)
    vec3 rt = normalize(cross(V, vec3(0.0, 1.0, 0.0)));
    vec3 nW = normalize(rt * nV.x + cross(rt, V) * nV.y - V * nV.z);
    if (uWaterN > 0) c = crWater(c, P, O, V, nW, tP, q);
    if (uCausN > 0) c = crCausBoxes(c, P, q);
  }
  if (uBeamN > 0) c = crBeams(c, P, O, V, tP, bg, q);
  if (uHaloN > 0) c = crHalos(c, O, V, tP, q);
  if (uMistN > 0) c = crMist(c, O, V, tP, q);
  return c;
}
`;

// the void replaces the sky (plus anything drawn over it without depth, which is nothing in the island's scenes)
const CRYPT_VOID = /* glsl */ `c = crVoid(uv, wp) + sc.rgb;
    emis = sc.a;`;

const CRYPT_VOLUMES = /* glsl */ `c = crVolumes(c, wpos.xyz, d, bg, wp, bg ? vec3(0.0, 0.0, 1.0) : normalAt(p).xyz);`;

// night sight (the skeleton, DESIGN.md section 6): the darks lean to a cool grey of their own value and lift a little;
// warm pools and flames keep their colour
const CRYPT_POST = /* glsl */ `if (uNightSight > 0.001) {
    float Ln = dot(c, LUMA);
    float dk = 1.0 - smoothstep(0.08, 0.36, Ln);
    vec3 g = Ln * uNightCool + uNightCool * 0.03;
    c = mix(c, clamp(g, 0.0, 1.0), uNightSight * dk * 0.42);
  }`;

/** the crypt variant of a composite source (throws if a marker is missing) */
export function cryptComposite(src, nLights) {
  const put = (s, marker, chunk) => {
    if (!s.includes(marker)) throw new Error(`crypt composite: marker "${marker}" missing in the composite`);
    return s.replace(marker, () => chunk);
  };
  let s = put(src, '// @crypt-decl', CRYPT_DECL.replace('CR_LIGHTS_N', String(nLights)));
  s = put(s, '// @crypt-fns', CRYPT_FNS);
  if (!/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/.test(s)) throw new Error('crypt composite: void markers missing');
  s = s.replace(/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/, () => CRYPT_VOID);
  s = put(s, '// @crypt-volumes', CRYPT_VOLUMES);
  s = put(s, '// @crypt-post', CRYPT_POST);
  // the vignette in flat steps too (a smooth one prints faint contour bands over the dark void)
  s = s.replace('c *= 1.0 - uVignette * smoothstep(0.5, 1.1, length(q));', 'c *= 1.0 - uVignette * crStep(smoothstep(0.5, 1.1, length(q)) * 3.0, wp + ivec2(6, 3), 0.08) / 3.0;');
  return s;
}

const HOOKS = new Set();
/** fn(engine) runs every frame just before the crypt composite draws (volumes and water pack their uniforms there) */
export function cryptHook(fn) {
  HOOKS.add(fn);
  return () => HOOKS.delete(fn);
}

/**
 * Swap engine's composite for the crypt variant (idempotent). Returns true when it is on. The island never calls it.
 * The light, shadow, camera and zoom uniforms are shared from material.js's U by reference.
 */
export function installCryptComposite(engine) {
  const m = engine?.mComposite;
  if (!m) return false;
  if (m.userData.cryptOn) return true;
  if (m.userData.src0 === undefined) m.userData.src0 = m.fragmentShader;
  m.userData.cryptN = U.uLightPos.value.length;
  m.fragmentShader = cryptComposite(m.userData.src0, m.userData.cryptN);
  Object.assign(m.uniforms, CRYPT_U, {
    uCamW: U.uCamDir, uPPUw: U.uPPU, uShadowMap: U.uShadowMap, uShadowMatrix: U.uShadowMatrix, uShadowOn: U.uShadowOn,
    uLightPos: U.uLightPos, uLightCol: U.uLightCol, uLightCount: U.uLightCount,
    uLightBoxMin: U.uLightBoxMin, uLightBoxMax: U.uLightBoxMax,
  });
  m.onBeforeRender = () => {
    // the light arrays grew (engine.setLightCap): rebuild with the new size, so the streaks see every light
    if (U.uLightPos.value.length !== m.userData.cryptN) {
      m.userData.cryptN = U.uLightPos.value.length;
      m.fragmentShader = cryptComposite(m.userData.src0, m.userData.cryptN);
      m.needsUpdate = true;
    }
    for (const f of HOOKS) f(engine);
  };
  m.needsUpdate = true;
  m.userData.cryptOn = true;
  return true;
}

/** Back to the plain composite (for a scene that leaves the crypt profile). */
export function uninstallCryptComposite(engine) {
  const m = engine?.mComposite;
  if (!m || !m.userData.cryptOn) return;
  m.fragmentShader = m.userData.src0;
  delete m.onBeforeRender; // back to the prototype's no-op
  m.needsUpdate = true;
  m.userData.cryptOn = false;
}

// ---- the mountain composite (world three, the Snow Monastery; docs/monastery/sky.md) -------------------------------
//
// installMountainComposite(engine) (env.setProfile('mountain') calls it) rebuilds the composite from COMPOSITE_FRAG with
// the chunks below put in at the same "// @crypt-..." markers the crypt uses (the two never run together): the aurora
// over the sky, and on what the pixel shows (worked out from the depth buffer, before the fog) the alpenglow band, the
// aurora's light on the snow and the cloud sea, the cloud layer on the slopes and the blizzard's gusts. Every part is
// off while its strength uniform is 0, and the island and the crypt never compile any of it. The sky module
// (scenes/monastery/sky.js) writes MOUNTAIN_U every frame.

/** Uniforms of the mountain composite, shared by reference (the monastery's sky module writes them). */
export const MOUNTAIN_U = {
  // the aurora: x strength 0..1, y time (s), z the curtains' sideways offset (art px), w its light on the snow and sea
  uMtAur: { value: new THREE.Vector4() },
  uMtAurA: vec3U(0.02, 0.2, 0.1), // the curtains' green (linear, x the gain), at their lower hem
  uMtAurB: vec3U(0.12, 0.05, 0.22), // ...violet towards their top
  uMtAurC: vec3U(0.2, 0.42, 0.26), // ...the pale core on the brightest hem
  uMtAurT: vec3U(0.86, 1.18, 1.05), // the aurora's light on surfaces: a multiply at full strength
  // (look round 2) its bands on the ground: x their frequency (1 the whole-peak view's 44 m bands, about 3.4 at play
  // zoom), y their drift (bands a second), z the light's floor between the bands (0..1), w the violet bands' strength
  uMtAurG: { value: new THREE.Vector4(1, 0.03, 0.35, 1) },
  // (look round 3, R3-B2) where the curtains hang: x the lowest hem's height on the screen (0..1 up from the bottom;
  // 0.79, the finale's whole view eases it to 0.70), y extra height for every curtain (screen, 0)
  uMtAurH: { value: new THREE.Vector2(0.79, 0) },
  // alpenglow: x strength, y the line's height (world y: lit above, shade below), z its seam's half width (m), w wobble (m)
  uMtAlp: { value: new THREE.Vector4(0, 0, 0.5, 1.5) },
  uMtAlpW: vec3U(1.22, 0.95, 0.84), // above the line: a gold-pink multiply on what faces the light
  uMtAlpC: vec3U(0.76, 0.85, 1.06), // below it: the blue shade multiply
  // the cloud layer on the slopes: x strength (0..1), y its top (world y), z the band (m: the billows' height and the
  // depth over which it thickens to its last level), w its drift (m)
  uMtCloud: { value: new THREE.Vector4(0, 0, 6, 0) },
  uMtCloudCol: vec3U(0.5, 0.55, 0.62), // its colour (linear)
  uMtCloudD: { value: new THREE.Vector4(1, 0, 0.035, 0.24) }, // drift direction x, z, billow scale (1/m), share per level
  uMtCloudT: { value: new THREE.Vector4(-200, 0.06, 6, 0) }, // x the layer's floor (world y), y its lit rim and hollows, z the fade under the floor (m)
  // the blizzard's gusts: x strength 0..1, y z the wind's direction (xz), w how far the squalls have drifted (m)
  uMtGust: { value: new THREE.Vector4(0, 1, 0, 0) },
  // the blizzard's whiteout by distance (look round 1): x strength 0..1, y the clear radius round the camera target
  // (m), z the radius where it is full, w its share of the fog colour at full
  uMtWhite: { value: new THREE.Vector4(0, 9, 40, 0.7) },
  // the camera target (xyz) and w how much more a metre behind it counts than a metre beside it
  uMtWhiteT: { value: new THREE.Vector4(0, 0, 0, 0.35) },
  // the camera's view direction (world, into the screen), w the squalls' share of the fog colour per level (0.15)
  uMtWhiteF: { value: new THREE.Vector4(0, -0.5, -0.866, 0.15) },
  // the heavy blizzard (Nov 15, env 'whiteout'): x its share 0..1 (the lamp's clearing, the cloud sea swallowed), y the
  // gust fronts' strength (levels of the fog colour at a front's head), z how far the fronts have drifted (m), w their
  // spacing (m). Off while x and y are 0
  uMtHeavy: { value: new THREE.Vector4(0, 0, 0, 120) },
  // the mountaineer's lamp in the heavy blizzard: xyz where it hangs, w the radius of the clearing round it (m, 0 off):
  // the whiteout, the squalls and the fronts thin out there so the few metres round him stay readable
  uMtLamp: { value: new THREE.Vector4(0, 0, 0, 0) },
  // the gust fronts' colour (linear): driven snow, paler than the storm's air, so a front reads as a wall sweeping past
  uMtFrontC: vec3U(0.3, 0.33, 0.4),
  // (look round 2, the yeti on the rim) a second clearing, round the yeti in either blizzard: xyz his middle (world),
  // w its radius (m, 0 off). The whiteout, the squalls and the gust fronts thin to (1 - uMtYetiK) of their strength
  // inside it (uMtYetiK about 0.5, eased in and out by the sky module), with the lamp's dithered edge, so his shape
  // reads as a darker figure through the storm instead of sinking into it at the default view's 20 m
  uMtYeti: { value: new THREE.Vector4(0, 0, 0, 0) },
  uMtYetiK: { value: 0 },
  // (look round 3, R3-S2) the gust fronts drawn as driven sheets of streaks: xy the snow's direction on screen (art px,
  // y up, a unit vector: the wind's plus the fall, as the blizzard's streaks fly), z how far the sheets have travelled
  // along it (art px, wrapped), w their strength (1 by day, less at night)
  uMtFrontS: { value: new THREE.Vector4(1, 0, 0, 1) },
  // (look round 3, R3-S4) by day in the heavy blizzard, how far the lamp's clearing turns neutral beyond a small warm
  // pool at the mountaineer's feet (0 off): its warm light on the storm's blue snow read as a pink-lilac wedge
  uMtLampN: { value: 0 },
  // (look round 4, R4-S1) the clear daytime sky over the peak: x strength (0 off: the engine's gradient as before), y the
  // cloud bank's top on the screen (0..1 up from the bottom), z the bands' span over it (screen 0..1), w the high
  // streaks' strength. Four flat tones with dithered seams from a pale lilac haze at the bank up to a muted steel
  // (uMtSkyH, uMtSkyC, uMtSkyB, uMtSkyA, linear), and a few long thin streaks (uMtSkyS) high up
  uMtSky: { value: new THREE.Vector4(0, 0.6, 0.4, 0) },
  uMtSkyA: vec3U(0.11, 0.15, 0.31),
  uMtSkyB: vec3U(0.17, 0.22, 0.4),
  uMtSkyC: vec3U(0.25, 0.3, 0.49),
  uMtSkyH: vec3U(0.4, 0.38, 0.57),
  uMtSkyS: vec3U(0.33, 0.38, 0.56),
};

/** The heavy blizzard's gust fronts at (x, z), 0..1: the JS twin of the composite's mtFront (wind direction wx, wz,
 *  drift and spacing in m). A front is a wall of snow across the wind with a sharp head downwind and a long tail upwind,
 *  bent and broken along its length; the gaps between fronts are clear. */
export function mountainFront(x, z, wx, wz, drift, spacing = 120) {
  const al = x * wx + z * wz - drift;
  const ac = -x * wz + z * wx;
  const u = (al + 9 * Math.sin(ac * 0.031 + 0.4) + 4 * Math.sin(ac * 0.083 + 2.3)) / spacing;
  const f = u - Math.floor(u);
  const ss = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return ss(0.6, 0.9, f) * (1 - ss(0.94, 1, f)) * ss(-0.6, 0.3, Math.sin(ac * 0.037 + 1.9) + 0.5 * Math.sin(ac * 0.11));
}

/** (look round 3) mountainFront met where the view ray through (x, y, z) crosses the level h, as the composite's
 *  mtFrontWall meets it (h: the camera target's height + 2). fx, fz: the view direction's level part (the camera's
 *  forward x cos(elevation)), sinE: the elevation's sine; the rest as mountainFront. */
export function mountainFrontAir(x, y, z, h, fx, fz, sinE, wx, wz, drift, spacing = 120) {
  const t = (h - y) / Math.max(sinE, 0.2);
  return mountainFront(x - fx * t, z - fz * t, wx, wz, drift, spacing);
}

/** The blizzard's squalls at (x, z), 0..1: the JS twin of the composite's mtSquall (wind direction wx, wz, drift m).
 *  The drift wraps every SQUALL_WRAP metres. */
export const SQUALL_WRAP = (2 * Math.PI) / 0.2;
export function mountainSquall(x, z, wx, wz, drift) {
  const al = x * wx + z * wz - drift;
  const ac = -x * wz + z * wx;
  const u = al * 0.2 + 1.4 * Math.sin(ac * 0.043 + 0.7) + 0.7 * Math.sin(ac * 0.11 + 2.1);
  const front = (0.5 + 0.5 * Math.sin(u)) * (0.62 + 0.38 * Math.sin(ac * 0.061 + 1.3));
  const t = Math.min(1, Math.max(0, (front - 0.3) / 0.55));
  return t * t * (3 - 2 * t);
}

const MOUNTAIN_DECL = /* glsl */ `
#define ISLE_MOUNTAIN 1
uniform vec4 uMtAur;
uniform vec3 uMtAurA;
uniform vec3 uMtAurB;
uniform vec3 uMtAurC;
uniform vec3 uMtAurT;
uniform vec4 uMtAurG;
uniform vec2 uMtAurH;
uniform vec4 uMtAlp;
uniform vec3 uMtAlpW;
uniform vec3 uMtAlpC;
uniform vec4 uMtCloud;
uniform vec3 uMtCloudCol;
uniform vec4 uMtCloudD;
uniform vec4 uMtCloudT;
uniform vec4 uMtGust;
uniform vec4 uMtWhite;
uniform vec4 uMtWhiteT;
uniform vec4 uMtWhiteF;
uniform vec4 uMtHeavy;
uniform vec4 uMtLamp;
uniform vec3 uMtFrontC;
uniform vec4 uMtYeti;
uniform float uMtYetiK;
uniform vec4 uMtFrontS;
uniform float uMtLampN;
uniform vec4 uMtSky;
uniform vec3 uMtSkyA;
uniform vec3 uMtSkyB;
uniform vec3 uMtSkyC;
uniform vec3 uMtSkyH;
uniform vec3 uMtSkyS;
`;

const MOUNTAIN_FNS = /* glsl */ `
float mtFbm(vec2 p) { return n2(p) * 0.55 + n2(p * 2.07 + vec2(3.1, 1.7)) * 0.3 + n2(p * 4.3 + vec2(7.7, 2.3)) * 0.15; }
// a dither threshold: Bayer broken by world-locked noise (no regular dot screen on the seams)
float mtDither(ivec2 q) { return mix(bayer(q), h2(vec2(q) * 0.7071 + 5.17), 0.35); }
// the blizzard's squalls at a world point, 0 (a gap) .. 1 (a squall's core): fronts across the wind, bent and broken
// along their length, drifting downwind (uMtGust.yz the wind, w the drift). mountainSquall() is its twin in JS
float mtSquall(vec2 xz) {
  vec2 w = uMtGust.yz;
  float al = dot(xz, w) - uMtGust.w;
  float ac = dot(xz, vec2(-w.y, w.x));
  float u = al * 0.2 + 1.4 * sin(ac * 0.043 + 0.7) + 0.7 * sin(ac * 0.11 + 2.1);
  float front = (0.5 + 0.5 * sin(u)) * (0.62 + 0.38 * sin(ac * 0.061 + 1.3));
  return smoothstep(0.3, 0.85, front);
}
// the heavy blizzard's gust fronts, 0..1: walls of snow across the wind, a sharp head downwind and a long tail upwind,
// bent and broken along their length, drifting downwind (uMtHeavy.z, spacing uMtHeavy.w). mountainFront() is its twin
float mtFront(vec2 xz) {
  vec2 w = uMtGust.yz;
  float al = dot(xz, w) - uMtHeavy.z;
  float ac = dot(xz, vec2(-w.y, w.x));
  float f = fract((al + 9.0 * sin(ac * 0.031 + 0.4) + 4.0 * sin(ac * 0.083 + 2.3)) / uMtHeavy.w);
  return smoothstep(0.6, 0.9, f) * (1.0 - smoothstep(0.94, 1.0, f)) * smoothstep(-0.6, 0.3, sin(ac * 0.037 + 1.9) + 0.5 * sin(ac * 0.11));
}
// a front stands as a wall in the air (F the view direction into the screen), so it reads as a sheet crossing the
// screen rather than a patch painted on the ground
// ((look round 3, R3-S2) the wall is met in the air: on the view ray where it crosses the level 2 m over the camera
// target, whatever the ground under the pixel does, so a front's shape on screen is a clean band sweeping across, not
// the cliffs' and the stair's shapes (met on the ground, its levels broke into round blotches over them). The particles
// crowd into the fronts at the same point of their own ray: mountainFrontAir in JS)
float mtFrontWall(vec3 P, vec3 F) {
  float s = max(-F.y, 0.2);
  vec3 B = P - F * ((uMtWhiteT.y + 2.0 - P.y) / s);
  return mtFront(B.xz);
}
// (look round 3, R3-S2) a gust front drawn as driven snow, not as flat levels (their dithered seams read as round
// blotches of pale checker over the cliffs): one-pixel streaks along the snow's direction on screen (uMtFrontS.xy),
// every line of pixels along it cut into segments of its own length (4 to 15 px), a segment lit when its hash is under
// the front's density, so a front is a sheet of streaks, nearly solid at its head and thinning to a few behind it,
// travelling with the snow (uMtFrontS.z). The density is broken into long thin streamers along the snow's direction
// (about 5 px across and 250 px along, drifting with it), so a front never gathers into round patches. The lines run
// along the major axis (one pixel a column or a row, a clean pixel-art line at any slant); q is world-locked, so a
// camera pan does not swim them. fs: the front's strength 0..1 (its head 1)
float mtSheet(ivec2 q, float fs) {
  vec2 d = uMtFrontS.xy;
  vec2 p = vec2(q);
  bool xm = abs(d.x) >= abs(d.y);
  float s = xm ? d.y / d.x : d.x / d.y;
  float maj = xm ? p.x : p.y;
  float row = floor((xm ? p.y : p.x) - maj * s + 0.5);
  float u = maj * (xm ? sign(d.x) : sign(d.y)) * sqrt(1.0 + s * s) - uMtFrontS.z;
  float st = smoothstep(0.25, 0.7, n2(vec2(row * 0.2, u * 0.004)));
  float dens = smoothstep(0.03, 0.85, fs * mix(0.35, 1.0, st)) * 0.62;
  float rh = h2(vec2(row, 7.0));
  float len = 4.0 + floor(rh * 12.0);
  float seg = floor((u + rh * 211.0) / len);
  return step(h2(vec2(row + 311.0, seg)), dens);
}
// flat levels (x in levels) with a narrow dithered seam of half width hw round the middle of each
float mtStep(float x, ivec2 q, float hw) {
  float b = floor(x);
  return b + step(mtDither(q), smoothstep(0.5 - hw, 0.5 + hw, x - b));
}
// the same with the seam about 2.5 px wide on screen: fw is fwidth(x), taken where the control flow is uniform
float mtStepW(float x, ivec2 q, float fw) {
  return mtStep(x, q, clamp(fw * 1.25, 0.002, 0.12));
}

// The aurora: three curtains hanging in the upper sky, each a wavy lower hem (bright, a few pixels deep) with the
// light fading up from it, broken into vertical rays that slide slowly along it, with folds and gaps so it is never
// one band across the sky. Green at the hem, violet towards the top, a pale green core on the brightest hem. Stepped
// into three flat levels with narrow dithered seams, added over the sky (stars and moon stay). Sideways the curtains
// are world-locked like the stars (they pan with the view); their height is the screen's.
vec3 mtAurora(vec3 c, vec2 uv, ivec2 q) {
  float k = uMtAur.x;
  if (k < 0.002) return c;
  float t = uMtAur.y;
  float x = float(q.x) + uMtAur.z;
  float y = uv.y;
  float I = 0.0;
  float core = 0.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    // (the hems sit high: the cloud sea's far horizon fills the frame up to about 0.8 to 0.88 in the whole-peak views,
    // so the curtains rise from behind it to the top of the frame; uMtAurH.x the lowest one, 0.79, lower in the
    // finale's whole view)
    // (the hem folds: a long slow wave, a shorter one, and small kinks that travel along it)
    float b = uMtAurH.x + fi * 0.055 + 0.03 * sin(x * 0.0105 + t * 0.06 + fi * 2.1) + 0.018 * sin(x * 0.0043 - t * 0.035 + fi * 1.3)
      + 0.008 * sin(x * 0.031 + t * 0.21 + fi * 4.0) + 0.012 * (n2(vec2(x * 0.017 + t * 0.04, fi * 3.7)) - 0.5);
    float H = 0.15 + 0.05 * fi + uMtAurH.y;
    float h = y - b;
    if (h < -0.006 || h > H) continue;
    float hn = clamp(h / H, 0.0, 1.0);
    // broad rays of light (and a finer grain over them), each reaching its own height: the top is ragged, not a wall
    float ray = n2(vec2(x * 0.026 + t * 0.12 + fi * 17.0, fi * 5.3 + t * 0.02)) * 0.75 + n2(vec2(x * 0.11 - t * 0.2, fi * 2.1)) * 0.25;
    float reach = 0.45 + 0.75 * ray;
    float fall = clamp(1.0 - hn / reach, 0.0, 1.0);
    fall *= fall;
    float hem = 1.0 - smoothstep(0.0, 0.018, abs(h));
    float span = smoothstep(0.36, 0.62, n2(vec2(x * 0.0038 - t * 0.012 + fi * 4.1, fi * 9.7)));
    float e = (fall * (0.45 + 0.55 * ray) + hem * 0.5) * span * (1.0 - 0.18 * fi);
    I += e;
    acc += mix(uMtAurA, uMtAurB, smoothstep(0.2, 0.85, hn)) * e;
    core = max(core, hem * span * ray);
  }
  if (I < 0.001) return c;
  vec3 col = acc / I;
  float lv = mtStep(min(I * k, 1.0) * 3.0, q + ivec2(3, 1), 0.14);
  if (core * k > 0.5 && lv > 2.5) col = uMtAurC;
  return c + col * (lv / 3.0);
}

// (look round 4, R4-S1) The clear daytime sky: the engine's smooth gradient read as a flat saturated cyan-blue filling a
// third to half of a close view at the upper places. Here it is four flat tones stepped up from the cloud bank's top
// (uMtSky.y on the screen) over uMtSky.z of the screen: a pale lilac haze along the bank, then three muted steel blues,
// each seam a narrow ordered dither that wanders a little sideways (world-locked, so it pans with the view). High up a
// few long thin streaks (cirrus), a pixel or two thick and a few hundred long, tapering at both ends into dither,
// drifting slowly. Mixed in by uMtSky.x (the sky module fades it out towards dawn, dusk, night and grey weather, so
// those are exactly as before)
vec3 mtSky(vec3 c, vec2 uv, ivec2 q) {
  float k = uMtSky.x;
  if (k < 0.002) return c;
  float s = (uv.y - uMtSky.y) / max(uMtSky.z, 0.02);
  float lpx = 3.0 / max(uMtSky.z * uRes.y, 8.0); // levels per pixel
  float x = clamp(s, 0.0, 1.0) * 3.0 + 0.25 + (n2(vec2(float(q.x) * 0.0061, 3.7)) - 0.5) * 0.3 + (n2(vec2(float(q.x) * 0.023, 9.1)) - 0.5) * 0.08;
  float lv = mtStep(clamp(x, 0.0, 3.49), q + ivec2(1, 2), clamp(lpx * 2.0, 0.01, 0.3));
  vec3 t = lv < 0.5 ? uMtSkyH : lv < 1.5 ? uMtSkyC : lv < 2.5 ? uMtSkyB : uMtSkyA;
  // the streaks: rows along a slight slant, a streak in some rows, cut into long runs
  float w = uMtSky.w;
  if (w > 0.002 && s > 0.18) {
    vec2 p = vec2(q);
    float u = p.x * 0.988 + p.y * 0.156 + uTime * 1.2;
    float v = p.y * 0.988 - p.x * 0.156;
    float row = floor(v / 38.0);
    float rh = h2(vec2(row, 17.0));
    if (rh > 0.58) {
      float v0 = row * 38.0 + 8.0 + fract(rh * 13.7) * 22.0 + 2.5 * sin(u * 0.0051 + rh * 40.0);
      float L = 220.0 + 300.0 * fract(rh * 7.31);
      float cu = (u + rh * 911.0) / (L * 2.4);
      float f = fract(cu) * 2.4;
      float on = step(h2(vec2(floor(cu), row + 3.0)), 0.62) * step(f, 1.0);
      float taper = smoothstep(0.0, 0.3, f) * (1.0 - smoothstep(0.62, 1.0, f));
      float thick = 0.45 + 0.75 * taper * fract(rh * 3.9 + 0.3);
      float inS = on * step(abs(v - v0), thick) * step(mtDither(q), taper * 1.7);
      t = mix(t, uMtSkyS, inS * step(h2(vec2(q) * 0.37 + 2.1), smoothstep(0.18, 0.32, s)) * min(w, 1.0));
    }
  }
  return mix(c, t, k);
}

// What the pixel shows, before the fog: the alpenglow band (dusk and dawn: gold-pink above a line that climbs or sinks
// with the hour, blue shade below it), the aurora's light on up-facing snow and on the cloud sea, the cloud layer
// on the slopes (its billowy top rises and falls; under it the view runs through cloud, thicker the deeper the point
// lies), and the blizzard's squalls (streaky banks of whiteout drifting downwind).
vec3 mtSurface(vec3 c, vec3 P, bool bg, bool water, bool seaF, float emis, vec4 nv, ivec2 q) {
  // the blizzard's squalls and its whiteout by distance, in level units, worked out before any per-pixel branch: their
  // seams take their width from fwidth (about 2.5 px on screen whatever the gradient), so a slow gradient over a big
  // area steps cleanly instead of printing a wide 50 % checker
  float gx = 0.0, gw = 0.0, wx = 0.0, ww = 0.0;
  // the cloud layer's depth in levels the same way (look round 1: its seams printed wide checkers over the landing in
  // sleet and snowfall)
  float cx = 0.0, cfw = 0.0, cDIn = 1.0, cBill = 0.5;
  if (uMtCloud.x > 0.002) {
    cBill = mtFbm((P.xz - uMtCloudD.xy * uMtCloud.w) * uMtCloudD.z);
    float top = uMtCloud.y + (cBill - 0.5) * uMtCloud.z;
    cDIn = (top - P.y) / max(uMtCloud.z, 0.1);
    // a thin layer has a floor (world y uMtCloudT.x): it lies in the hollows, it does not wrap the rim's cliffs
    float under = uMtCloudT.x - P.y;
    cx = (cDIn > 0.0 && under < uMtCloudT.z) ? min(cDIn * 2.0, 1.0) * 3.0 * uMtCloud.x * (1.0 - smoothstep(0.0, uMtCloudT.z, under)) : 0.0;
    // ((look round 4) a thin layer lies on the ground only: where the underside's cliffs cross its few metres of height
    // (on the north side, where the rim stands high) it drew a flat pale band right round them, in the dawn turn from
    // az 45 to 180. Faces turned from the sky (a world-up normal is (0, 0.866, 0.5) in view space) take none of it)
    if (uMtCloudT.x > -100.0) cx *= smoothstep(0.55, 0.8, dot(nv.xyz, vec3(0.0, 0.866, 0.5)));
    cfw = fwidth(cx);
  }
  // the heavy blizzard (uMtHeavy): its gust fronts in level units, and the clearing round the mountaineer's lamp
  float fx = 0.0, lampK = 1.0;
  if (uMtLamp.w > 0.01 && uMtHeavy.x > 0.002) {
    // (a dithered edge, so the clearing is never a clean disc)
    float dl = length(P - uMtLamp.xyz) + (n2(P.xz * 0.9) - 0.5) * 0.6;
    lampK = 1.0 - uMtHeavy.x * (1.0 - smoothstep(0.5 * uMtLamp.w, uMtLamp.w, dl));
  }
  // (look round 2) the storm thins round the yeti in either blizzard (uMtYeti), the same dithered edge as the lamp's:
  // the whiteout, the squalls and the fronts at (1 - uMtYetiK) inside, so he reads as a darker figure on the rim
  // (yIn: how far inside it the pixel is, 0..1; the Blizzard's whiteout steps there in flat levels, see below). Its
  // radius is uMtYeti.w across and two thirds more up and down, so his whole 2.6 m lies in its even middle (a round
  // one left his head and feet in its edge, a level lighter than his body)
  float yetiK = 1.0, yIn = 0.0;
  if (uMtYeti.w > 0.01 && uMtYetiK > 0.002) {
    float dy = length((P - uMtYeti.xyz) * vec3(1.0, 0.6, 1.0)) + (n2(P.xz * 0.9 + 4.1) - 0.5) * 0.6;
    yIn = 1.0 - smoothstep(0.5 * uMtYeti.w, uMtYeti.w, dy);
    yetiK = 1.0 - uMtYetiK * yIn;
    yIn *= min(uMtYetiK * 4.0, 1.0);
  }
  if (uMtGust.x > 0.002) {
    float sq = mtSquall(P.xz);
    gx = sq * 2.0 * uMtGust.x;
    if (uMtHeavy.y > 0.002) {
      float fr = mtFrontWall(P, uMtWhiteF.xyz);
      fx = fr * uMtHeavy.y * mix(0.3, 1.0, lampK) * yetiK;
      sq = max(sq, fr);
    }
    gx *= mix(0.25, 1.0, lampK) * yetiK;
    gw = fwidth(gx);
    if (uMtWhite.x > 0.002) {
      // clear round the camera target, so the play field reads, thickening outwards (faster behind the target than in
      // front of it); the squalls close in on the clear ring and the gaps between them open it out, so the edge is
      // never a clean circle
      vec3 d = P - uMtWhiteT.xyz;
      float r = length(d) + uMtWhiteT.w * dot(d, uMtWhiteF.xyz);
      // ((look round 2) in the Blizzard a finer wobble as well, so no stretch of the clear ring's edge runs smooth)
      float k = smoothstep(uMtWhite.y, uMtWhite.z, r * (0.82 + 0.45 * sq) + (n2(P.xz * 0.21) - 0.5) * 3.0 + (n2(P.xz * 0.83 + 2.9) - 0.5) * 2.2 * (1.0 - uMtHeavy.x));
      wx = uMtWhite.x * k * uMtWhite.w * 5.0 * lampK * yetiK;
      ww = fwidth(wx);
    }
  }
  if (bg) return c;
  // the heavy blizzard swallows the cloud sea below: one flat level of the storm's air over it
  if (seaF && uMtHeavy.x > 0.002) c = mix(c, uFogColor, 0.88 * uMtHeavy.x);
  vec3 N = nv.xyz;
  // (a world-up normal is (0, 0.866, 0.5) in view space at the camera's 30 degree tilt)
  float up = clamp(dot(N, vec3(0.0, 0.866, 0.5)), 0.0, 1.0);
  bool lamp = emis > 0.08;
  if (uMtLampN > 0.002 && uMtLamp.w > 0.01 && !lamp && !water) {
    // (look round 3, R3-S4) by day in the heavy blizzard the lamp's warm light on the storm's blue snow round him read
    // as a pink-lilac wedge. What has a magenta cast (red and blue both over green: lamp-lit snow, never the granite, a
    // flag or his coat) changes hue at its own value: inside a small pool at his feet (about 1.3 m, a dithered edge) it
    // warms to a lamp-lit cream, beyond it, out to about the lamp's reach, it takes the storm air's hue, so the clearing
    // reads neutral (the storm thinned, lit) round a small warm pool
    float dg = length(P.xz - uMtLamp.xz) + (n2(P.xz * 1.3 + 7.7) - 0.5) * 0.6;
    float m = smoothstep(0.0, 0.03 * max(c.g, 0.05), min(c.r, c.b) - c.g) * uMtLampN;
    if (m > 0.0) {
      vec3 lw = vec3(0.2126, 0.7152, 0.0722);
      float l = dot(c, lw);
      float kOut = step(mtDither(q + ivec2(3, 8)), smoothstep(1.1, 2.2, dg));
      float reach = 1.0 - smoothstep(uMtLamp.w * 0.75, uMtLamp.w * 1.2, dg);
      c = mix(c, uFogColor * (l / max(dot(uFogColor, lw), 1e-3)), m * kOut * reach);
      c = mix(c, vec3(1.16, 1.0, 0.8) * (l / 1.0196), m * (1.0 - kOut) * 0.7);
    }
  }
  if (uMtAlp.x > 0.002 && !seaF && !water && !lamp) {
    float yl = uMtAlp.y + (n2(P.xz * 0.06 + 3.7) - 0.5) * 2.0 * uMtAlp.w;
    float a = step(mtDither(q + ivec2(2, 5)), smoothstep(yl - uMtAlp.z, yl + uMtAlp.z, P.y));
    float lit = smoothstep(-0.05, 0.45, dot(N, uSunView));
    vec3 warm = mix(vec3(1.0), uMtAlpW, 0.45 + 0.55 * lit);
    c *= mix(vec3(1.0), mix(uMtAlpC, warm, a), uMtAlp.x);
  }
  if (uMtAur.w > 0.002 && !lamp) {
    // the curtains' light on up-facing snow and on the cloud sea: broad bands of green (violet in a few) rolling slowly
    // across the ground, as the curtains overhead ripple; one or two flat steps with dithered seams.
    // (look round 2, R2-S3) Close views took no light (bands 44 m across, too subtle on the night's snow): the bands
    // narrow as the view zooms in (uMtAurG.x, about 13 m at play zoom, so a close frame holds one or two), drift
    // faster (uMtAurG.y) and swell and fade slowly along their length, and the top light reaches about a tone; only
    // while the aurora is well open (over about 0.3)
    float t = uMtAur.y;
    float wv = (P.z * 0.045 + P.x * 0.012) * uMtAurG.x + 2.4 * mtFbm(P.xz * 0.011 * uMtAurG.x + vec2(t * 0.006, -t * 0.004)) + t * uMtAurG.y;
    float band = 0.5 + 0.5 * sin(wv * 3.1416);
    float swell = 0.6 + 0.4 * sin(P.x * 0.03 - t * 0.09 + 2.0 * mtFbm(P.xz * 0.014 + 3.1));
    float g = uMtAur.w * (uMtAurG.z + (1.0 - uMtAurG.z) * smoothstep(0.3, 0.85, band) * swell) * smoothstep(0.22, 0.4, uMtAur.x) * (seaF ? 1.0 : up);
    float lv = mtStep(g * 2.0, q + ivec2(9, 4), 0.12) * 0.5;
    vec3 vio = mix(vec3(1.0), vec3(uMtAurT.y * 0.96, uMtAurT.x * 1.02, uMtAurT.y * 1.06), uMtAurG.w);
    vec3 tint = mix(uMtAurT, vio, smoothstep(0.55, 0.75, n2(P.xz * 0.008 * uMtAurG.x + 7.1 + t * 0.003)));
    c *= mix(vec3(1.0), tint, lv);
  }
  if (uMtCloud.x > 0.002 && cx > 0.0) {
    float lv = mtStepW(cx, q + ivec2(4, 7), cfw);
    // the billows' tops catch the light (a lighter rim just under the top), their hollows a little darker
    vec3 cc = uMtCloudCol * (1.0 + uMtCloudT.y * (step(cDIn, 0.09) - 0.5 * step(cBill, 0.42)));
    c = mix(c, cc, min(lv * uMtCloudD.w, 0.92));
  }
  if (uMtGust.x > 0.002) {
    // squalls: fronts of denser snow across the wind, drifting downwind with gaps between them (the sky module thickens
    // its streaks in the same fronts, mountainSquall), a share of the fog colour per level (uMtWhiteF.w)
    float lv = mtStepW(gx, q + ivec2(6, 2), gw);
    c = mix(c, uFogColor, lv * uMtWhiteF.w);
  }
  if (uMtWhite.x > 0.002) {
    // the whiteout by distance (by day at play zoom): five flat levels of a fifth each. (look round 2, R2-S2) In the
    // Blizzard each level goes in as a full ordered dither from the one under it, so the veil grows out of the clear
    // ring as a fine grain instead of stepping up along a curved band (it read as a lens round the camera); the Heavy
    // blizzard keeps its narrow seams (its look, Nov 15)
    float wv = lamp ? wx * 0.5 : wx;
    float lvN = mtStepW(wv, q + ivec2(5, 3), lamp ? ww * 0.5 : ww);
    float lvD = mtStep(wv, q + ivec2(5, 3), 0.5);
    // (round the yeti, uMtYeti, it steps in flat levels as in the Heavy blizzard: a half-level grain on his dark fur
    // read as a checker over him, not as a figure)
    float lv = mix(lvD, lvN, max(uMtHeavy.x, yIn));
    c = mix(c, uFogColor, lv * 0.2);
  }
  if (uMtHeavy.y > 0.002 && uMtGust.x > 0.002 && fx > 0.01) {
    // the heavy blizzard's gust fronts: walls of driven snow sweeping across, near and far (over the whiteout).
    // (look round 3, R3-S2) Drawn as sheets of pale streaks along the wind (mtSheet), dense and bright at a front's head,
    // thinning behind, broken into long thin streamers; a pixel of a streak takes up to 0.36 of the front's colour, as
    // the flat levels did at a front's head, so the storm keeps its values
    float fs = clamp(fx / 2.4, 0.0, 1.0);
    c = mix(c, uMtFrontC, mtSheet(q, fs) * (0.18 + 0.18 * fs) * uMtFrontS.w * (lamp || seaF ? 0.5 : 1.0));
  }
  return c;
}
`;

const MOUNTAIN_SKY = /* glsl */ `c = mtAurora(mtSky(skyColor(uv, wp), uv, wp), uv, wp);`;
const MOUNTAIN_SURF = /* glsl */ `c = mtSurface(c, wpos.xyz, bg, water, seaF, emis, bg ? vec4(0.0, 0.0, 1.0, 0.0) : normalAt(p), wp);`;

/** the mountain variant of a composite source (throws if a marker is missing) */
export function mountainComposite(src) {
  const put = (s, marker, chunk) => {
    if (!s.includes(marker)) throw new Error(`mountain composite: marker "${marker}" missing in the composite`);
    return s.replace(marker, () => chunk);
  };
  let s = put(src, '// @crypt-decl', MOUNTAIN_DECL);
  s = put(s, '// @crypt-fns', MOUNTAIN_FNS);
  if (!/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/.test(s)) throw new Error('mountain composite: sky markers missing');
  s = s.replace(/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/, () => MOUNTAIN_SKY);
  s = put(s, '// @crypt-volumes', MOUNTAIN_SURF);
  return s;
}

/** Swap engine's composite for the mountain variant (idempotent). Returns true when it is on. Homestead never calls it. */
export function installMountainComposite(engine) {
  const m = engine?.mComposite;
  if (!m) return false;
  if (m.userData.mountainOn) return true;
  if (m.userData.cryptOn) uninstallCryptComposite(engine);
  if (m.userData.src0 === undefined) m.userData.src0 = m.fragmentShader;
  m.fragmentShader = mountainComposite(m.userData.src0);
  Object.assign(m.uniforms, MOUNTAIN_U);
  m.needsUpdate = true;
  m.userData.mountainOn = true;
  return true;
}

/** Back to the plain composite (for a scene that leaves the mountain profile). */
export function uninstallMountainComposite(engine) {
  const m = engine?.mComposite;
  if (!m || !m.userData.mountainOn) return;
  m.fragmentShader = m.userData.src0;
  m.needsUpdate = true;
  m.userData.mountainOn = false;
}

// ---- the forge composite (world four, Ember Forge; docs/forge/notes/engine-ready.md, docs/forge/sky.md) ------------
//
// installForgeComposite(engine) (env.setProfile('forge') calls it) builds the mountain composite above and puts the
// forge's own parts in: the heat mask decoded from the normal target's alpha (engine/material.js HEAT_GLSL), the heat
// shimmer (rows of art pixels shifted by whole pixels in slow rising bands where the heat passes say the air is hot,
// only over what lies behind that air), the hazy sky's pale sun disc, and up to four stepped lights worked out per
// pixel (an eruption's burst, a volcanic bolt). It also turns on the engine's heat passes (core.js setHeat). Off until
// installed: Homestead, the Crypt and the Monastery never compile any of it. The forge's sky module writes FORGE_U.

/** Up to this many analytic heat columns (the air over a chimney mouth, the vent's throat): engine-ready.md (a). */
export const FORGE_HEAT_COLUMNS = 16;

/** The heat passes' own uniforms (core.js draws them; the sky module's heat.column() writes the columns). */
export const FORGE_HEAT_U = {
  uColN: { value: 0 },
  uColA: { value: Array.from({ length: FORGE_HEAT_COLUMNS }, () => new THREE.Vector4()) }, // base x, y, z, radius
  uColB: { value: Array.from({ length: FORGE_HEAT_COLUMNS }, () => new THREE.Vector4()) }, // height, strength, unused x2
  // x how high the air over a surface of heat 1 shimmers (m), y the same at heat 0 (m), z unused, w unused
  uHeatReach: { value: new THREE.Vector4(3.2, 0.6, 0, 0) },
};

/** Uniforms of the forge composite, shared by reference (the forge's sky module writes them). */
export const FORGE_U = {
  tHeat: { value: null }, // the heat passes' result (half res: x heat 0..1, y the hot air's depth, m from the focus)
  // the shimmer: x strength (0 off), y speed, z how many rows move (2: at full heat the third of the rows nearest each
  // wave's crest move one pixel), w the camera's focus distance (rig.dist)
  uFgShim: { value: new THREE.Vector4(0, 1, 1.4, 300) },
  // the hazy day's sun: xy where (0..1 of the screen), z radius (art px), w strength (0 off)
  uFgSun: { value: new THREE.Vector4(0.2, 0.82, 6, 0) },
  uFgSunC: vec3U(1.0, 0.92, 0.78), // its colour (linear)
  // stepped lights in the air (an eruption's burst, a bolt): xyz where, w reach (m, 0 off); colour (linear) x strength
  uFgLitP: vec4U(4),
  uFgLitC: vec4U(4),
  // the smoke lid (the Smoke weather): drifting dithered banks of smoke at a height over the crater, met along the view
  // ray in front of what lies under them, and their shadows on the ground. uFgLid: x strength (0 off), y the lid's
  // height (world y), zw how far it has drifted (m, xz)
  uFgLid: { value: new THREE.Vector4(0, 46, 0, 0) },
  uFgLidC: vec3U(0.04, 0.03, 0.026), // the banks' colour (linear)
  // x the banks' cover (their body's alpha; the thin edge takes 0.55 of it), y the shadow's darkening per level (two
  // levels), z the field's scale (1/m), w how much the banks thin in the middle of the screen (where the smith is), 0..1
  uFgLidS: { value: new THREE.Vector4(0.16, 0.16, 0.024, 0.45) },
  uFgLidL: vec3U(0.4, 0.8, 0.45), // towards the key light (the shadows)
  // where the lid lies: xy the island's centre (xz), z full within this radius (m), w gone past this one
  uFgLidO: { value: new THREE.Vector4(0, 0, 70, 120) },
  // (look round 1) the glow's size follows the zoom: x the blurred glow's share (1 at play zoom, 0 far out, where a
  // tight 3 x 3 glow of the art pixels themselves stands in: a lamp is a point with a 1 px halo), y that tight glow's
  // gain, z the glow weight under which a neighbour lends no halo (small emitters far out), w the wide (quarter
  // res) halo's share
  uFgGlow: { value: new THREE.Vector4(1, 1, 0, 1) },
  // (look round 1) x: how much of the storm's air covers the cloud sea in the Fire blizzard (the mountain's heavy
  // blizzard swallows it at 0.88; far out the forge lets its dark ash heaps show through); y: the storm's air over
  // the sky's pixels, while the sea is not drawn (the Fire blizzard at play zoom)
  uFgSea: { value: new THREE.Vector4(0.88, 0, 0, 0) },
  // (look round 2, R2-S4) the clear day's ash haze (fgHaze, in place of the mountain's four flat bands): x strength
  // (0 off), y the cloud bank's top on the screen (0..1), z the span it climbs over (share of the screen), w the
  // streaks (0..1). Colours: the mountain's uMtSkyH, C, B, A and S
  uFgHaze: { value: new THREE.Vector4(0, 0.6, 0.4, 0) },
  // (look round 1, S2) Smoke's lid, more: x how much the gaps between the shadows lift (sunlit, a share), y how much
  // darker a bank's belly is than its body (far out), z how much lighter its lit top (the side turned to the light)
  uFgLidG: { value: new THREE.Vector4(0, 0, 0, 0) },
  // (look round 1, S4) Steam: heaps and wisps of vapour in the crater, met along the view ray (fgSteam). uFgSteam: x
  // strength (0 off), y the heaps' top (world y), z the layer's floor (world y), w how far it has drifted (m);
  // uFgSteamD: xy the drift's direction (xz), z the billows' scale (1/m), w the most it covers (0..1); colours (linear):
  // the lit tops, the body, the underside (the lava's red at night)
  uFgSteam: { value: new THREE.Vector4(0, 6, -2, 0) },
  uFgSteamD: { value: new THREE.Vector4(1, 0, 0.06, 0.6) },
  uFgSteamC: vec3U(0.5, 0.47, 0.45),
  uFgSteamB: vec3U(0.36, 0.33, 0.32),
  uFgSteamU: vec3U(0.3, 0.12, 0.08),
  // (the Lowlands) the low-ground map the steam lies on: r the local low ground's height ((y + 60) / 120), g on the
  // land (0 off it); its bounds (x0, z0, 1/w, 1/d). Off (z 0) until the sky bakes it
  uFgFloor: { value: null },
  uFgFloorB: { value: new THREE.Vector4(0, 0, 0, 0) },
  // the lava map (shared with the materials' red bounce: engine/material.js U.uFgLava*): the steam thickens over lava
  uFgLava: U.uFgLava,
  uFgLavaB: U.uFgLavaB,
  // (look round 4, R4-W1, R4-W3) the glowing air: a small linear colour added to every pixel before the grade (rgb),
  // on the sky and the cloud sea in full, on the land at the share w. env's forge profile writes it: an eruption's
  // pulse lights the sky and the sea orange, the Fire blizzard's burning air keeps a night frame off black
  uFgAir: { value: new THREE.Vector4(0, 0, 0, 0.5) },
  // (look round 4, R4-L2) how much of the dusk rim light's multiply (the mountain's alpenglow line, uMtAlp) the forge
  // takes: at 1 its red-orange above the line and its violet below it laid one rust tone over the hours' own light
  uFgAlp: { value: 1 },
};

export const FORGE_DECL = /* glsl */ `
#define ISLE_FORGE 1
uniform vec4 uFgGlow;
uniform vec4 uFgAir;
uniform float uFgAlp;
uniform vec4 uFgSea;
uniform vec4 uFgHaze;
uniform vec4 uFgLidG;
uniform vec4 uFgSteam;
uniform vec4 uFgSteamD;
uniform vec3 uFgSteamC;
uniform vec3 uFgSteamB;
uniform vec3 uFgSteamU;
uniform sampler2D uFgLava;
uniform vec4 uFgLavaB;
uniform sampler2D uFgFloor;
uniform vec4 uFgFloorB;
uniform sampler2D tHeat;
uniform vec4 uFgShim;
uniform vec4 uFgSun;
uniform vec3 uFgSunC;
uniform vec4 uFgLitP[4];
uniform vec4 uFgLitC[4];
uniform vec4 uFgLid;
uniform vec3 uFgLidC;
uniform vec4 uFgLidS;
uniform vec3 uFgLidL;
uniform vec4 uFgLidO;
`;

export const FORGE_FNS = /* glsl */ `
// the heat shimmer: where the heat passes say the air in front of this pixel is hot, the pixel takes its colour from
// one (two where it is hot) art pixel to the side. The shift is the same along a stretch of a row and follows a wave
// that rises slowly up the screen, broken along the row by noise, so rows of art pixels slide by whole pixels in bands
// (never a blur). Weak heat moves only a sparse share of the stretches, so the mask's edge dithers out
ivec2 fgShimmer(ivec2 p) {
  if (uFgShim.x < 0.002) return p;
  vec2 uvh = (vec2(p) + 0.5) / uRes;
  vec4 hs = texture2D(tHeat, uvh);
  float H = hs.r * uFgShim.x;
  if (H < 0.03) return p;
  float dz = depthAt(p);
  float Dp = dz >= 0.99999 ? 1e4 : dz * uDepthRange - uFgShim.w;
  // (the hot air lies behind what this pixel shows: the smith, a post in front of the lake)
  if (hs.g > Dp + 0.35) return p;
  ivec2 wq = p + ivec2(uPixOrigin);
  float y = float(wq.y);
  float t = uTime * uFgShim.y;
  float ph = y * 0.43 - t * 2.2 + 2.8 * n2(vec2(float(wq.x) * 0.043, y * 0.05 - t * 0.3));
  float wv = sin(ph);
  // (gentle, Nov 24 tune over the lava module's lake: a row moves one pixel only near its wave's crest, all of them the
  // same way, so neighbouring bands are never two pixels apart; at full heat about a third of the rows are moved, at
  // half heat about one in eight. Towards the edge of the hot air the threshold is broken per stretch of a row, so
  // weak heat moves a sparse, dithered share of them)
  float seg = floor((float(wq.x) + h2(vec2(y, 3.0)) * 40.0) / (9.0 + 10.0 * h2(vec2(y, 7.0))));
  float d = h2(vec2(y * 1.37 + 0.5, seg)) - 0.5;
  float edge = 0.8 * (1.0 - smoothstep(0.3, 0.75, H));
  float s = clamp(floor(max(wv, 0.0) * min(H, 1.0) * uFgShim.z + d * edge), 0.0, 1.0);
  return p + ivec2(int(s), 0);
}
// the hazy day's sun: a pale disc with a stepped rim of haze, no craters
// (look round 2, R2-S4) the clear day's ash haze: the mountain's sky stepped up from the cloud bank in seven tones (its
// four and the halfway tones between them) instead of four, each seam a wide ordered dither, the layers rising and
// sinking in slow broad swells (world-locked, so they pan with the view) so no seam runs flat across the frame; high
// up the same few long thin streaks
vec3 fgHaze(vec3 c, vec2 uv, ivec2 q) {
  float k = uFgHaze.x;
  if (k < 0.002) return c;
  vec2 p = vec2(q);
  float s = (uv.y - uFgHaze.y) / max(uFgHaze.z, 0.02);
  float bw = (n2(p * vec2(0.0042, 0.0105) + vec2(uTime * 0.006, 1.3)) - 0.5) * 0.36 + (n2(p * vec2(0.012, 0.031) + vec2(4.1, uTime * 0.004)) - 0.5) * 0.12;
  float x = clamp(s + bw * smoothstep(-0.05, 0.3, s), 0.0, 1.0) * 6.0 + 0.2;
  float lv = mtStep(clamp(x, 0.0, 6.49), q + ivec2(1, 2), 0.32);
  vec3 t = lv < 0.5 ? uMtSkyH : lv < 1.5 ? mix(uMtSkyH, uMtSkyC, 0.5) : lv < 2.5 ? uMtSkyC : lv < 3.5 ? mix(uMtSkyC, uMtSkyB, 0.5) : lv < 4.5 ? uMtSkyB : lv < 5.5 ? mix(uMtSkyB, uMtSkyA, 0.5) : uMtSkyA;
  float w = uFgHaze.w;
  if (w > 0.002 && s > 0.22) {
    // (Ember Forge look round 3, R3-S2) the high streaks read as ruler-straight scratches or contrails behind the spire: now short
    // soft wisps that lie along the haze's own swells (their coordinate across is the warped band coordinate x, so they
    // rise and sink with the bands), each a ragged blob about 40 to 100 px long and a band's quarter tall, drawn as an
    // ordered dither (never over 55 % coverage) half way from the band's tone to the streak tone, drifting slowly
    // (look round 4, R4-W5) across, they follow the band coordinate unclamped and only a quarter of its swell: clamped,
    // it stood still over the top of the sky and the wisps became ruler-straight vertical bars there, and at the full
    // swell they stood upright (a hook) where the swell turned. Now they lie within about 20 degrees of level
    float wv = (s + 0.25 * bw * smoothstep(-0.05, 0.3, s)) * 20.4 + 0.68;
    float wn = n2(vec2(p.x * 0.016 + uTime * 0.012 + 7.3, wv)) * 0.7 + n2(vec2(p.x * 0.045 - uTime * 0.02, wv * 2.3 + 3.1)) * 0.3;
    float wisp = smoothstep(0.68, 0.82, wn) * smoothstep(0.22, 0.4, s);
    float inS = step(mtDither(q), wisp * 0.55);
    t = mix(t, mix(t, uMtSkyS, 0.55), inS * min(w, 1.0));
  }
  return mix(c, t, k);
}
vec3 fgSky(vec3 c, vec2 uv, ivec2 q) {
  c = fgHaze(c, uv, q);
  if (uFgSun.w > 0.002) {
    float dsun = length(vec2(gl_FragCoord.xy) - uFgSun.xy * uRes);
    float r = uFgSun.z;
    if (dsun < r) c = mix(c, uFgSunC, uFgSun.w);
    else {
      float hz = mtStep(clamp(1.0 - (dsun - r) / (r * 2.2), 0.0, 1.0) * 2.0, q + ivec2(4, 9), 0.2);
      c = mix(c, uFgSunC, uFgSun.w * hz * 0.11);
    }
  }
  // (look round 1) in the Fire blizzard at play zoom the cloud sea is not drawn (the storm's air swallowed it): the
  // storm's air stands where it showed (uFgSea.y)
  if (uFgSea.y > 0.001) c = mix(c, uFogColor, uFgSea.y);
  return c;
}
// (look round 4, finisher) Smoke and Steam as pixel-art volumes. Both were soft fbm sheets blended at a low alpha (a
// brown fog card, a white blob). Now each is two layers of heaped banks at two heights, so they slide against each
// other and against the ground as the view or the wind moves; a bank is broad fbm carrying round lobes (a cell field),
// cut at a level so its edge is scalloped like the cloud sea's puffs; each pixel takes one of three flat tones (the
// side turned up the screen and to the light lit, the heart the body tone, the near underside shaded) at a flat cover,
// with narrow dithered seams, and the gaps between banks are clear.
vec3 fgH3(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}
// round lobes: 1 at a lobe's heart, 0 about its radius out
float fgLobes(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec3 r = fgH3(i + g);
    d = min(d, length(g + r.xy - f) / (0.6 + 0.4 * r.z));
  }
  return clamp(1.0 - d, 0.0, 1.0);
}
// a bank's height at a point (bank units): broad banks carrying big and small heaps
float fgHeap(vec2 p) {
  return n2(p) * 0.62 + n2(p * 2.07 + vec2(3.1, 1.7)) * 0.38 + 0.24 * fgLobes(p * 2.6) + 0.09 * fgLobes(p * 6.1 + 3.7);
}
// the way a heap is shaded (a step in bank units): up the screen, leaning to the key light
vec2 fgHeapUp(vec3 F, vec3 L) {
  return normalize(normalize(F.xz + vec2(1e-4)) + 0.55 * normalize(L.xz + vec2(1e-4)) + vec2(1e-3)) * 0.13;
}
// one pixel of a bank: h its height over the cut, hu the same a step up the screen. x: tone (0 shade, 1 body, 2 lit),
// y: cover level (0 the thin edge, 1 the body)
vec2 fgHeapTone(float h, float hu, ivec2 q) {
  float dl = h - max(hu, -0.05);
  float lit = step(mtDither(q + ivec2(1, 4)), smoothstep(0.016, 0.03, dl));
  float shd = step(mtDither(q + ivec2(6, 2)), smoothstep(-0.012, -0.03, dl)) * (1.0 - lit);
  return vec2(1.0 + lit - shd, step(mtDither(q + ivec2(3, 6)), smoothstep(0.012, 0.04, h)));
}
// the smoke lid's height over its cut at a point (xz) of a layer: only over and round the island
float fgLidField(vec2 xz, vec2 drift, float sc, float thr) {
  float o = 1.0 - smoothstep(uFgLidO.z, uFgLidO.w, length(xz - uFgLidO.xy));
  return fgHeap((xz - drift) * sc) - thr - (1.0 - o) * 0.7;
}
// the Smoke weather: two layers of smoke banks over the crater (uFgLid.y and uFgLidG.w m under it), met along the view
// ray in front of whatever lies under them, and the upper layer's shadow on the ground (met along the key light) in two
// dithered steps with sunlit gaps between
vec3 fgSmoke(vec3 c, vec3 P, bool bg, bool water, bool seaF, float emis, vec2 uv, ivec2 q) {
  if (uFgLid.x < 0.002) return c;
  vec3 F = uMtWhiteF.xyz;
  vec3 L = normalize(uFgLidL);
  float amt = clamp(uFgLid.x, 0.0, 1.0);
  // (the banks grow out of nothing as the weather comes in: the cut sinks)
  float thr = mix(0.98, 0.83, amt);
  vec2 sc2 = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float mid = mix(1.0 - uFgLidS.w, 1.0, smoothstep(0.06, 0.3, length(sc2)));
  float scA = uFgLidS.z, scB = uFgLidS.z * 1.45;
  if (!bg && !seaF) {
    vec3 Ps = P + L * ((uFgLid.y - P.y) / max(L.y, 0.15));
    float hs = P.y < uFgLid.y ? fgLidField(Ps.xz, uFgLid.zw, scA, thr) : -1.0;
    float lv = hs > 0.0 ? mtStep(clamp(hs * 9.0 + 0.5, 0.0, 2.0), q + ivec2(7, 1), 0.3) : 0.0;
    c *= 1.0 - lv * uFgLidS.y * (emis > 0.08 ? 0.3 : 1.0);
    float o = 1.0 - smoothstep(uFgLidO.z, uFgLidO.w, length(P.xz - uFgLidO.xy));
    if (uFgLidG.x > 0.0 && lv < 0.5) c *= 1.0 + uFgLidG.x * o * step(mtDither(q + ivec2(2, 3)), smoothstep(-0.02, -0.1, hs));
  }
  vec2 upD = fgHeapUp(F, L);
  vec3 tS = uFgLidC * 0.42 * vec3(0.9, 0.95, 1.16), tB = uFgLidC * 1.15, tL = uFgLidC * (2.3 + uFgLidG.z) + vec3(0.03, 0.02, 0.006) * uFgLidG.z;
  for (int i = 0; i < 2; i++) {
    // (the lower, smaller, slower layer first: the upper one passes over it)
    float yL = i == 0 ? uFgLid.y - uFgLidG.w : uFgLid.y;
    float under = bg ? 1.0 : 1.0 - smoothstep(yL - 3.0, yL, P.y);
    if (under < 0.01) continue;
    vec3 Pl = P + F * ((yL - P.y) / min(F.y, -0.05));
    vec2 dr = i == 0 ? uFgLid.zw * 0.55 + vec2(37.0, 11.0) : uFgLid.zw;
    float sc = i == 0 ? scB : scA;
    float th = i == 0 ? thr + 0.03 : thr;
    float h = fgLidField(Pl.xz, dr, sc, th);
    if (h <= 0.0) continue;
    float hu = fgLidField(Pl.xz + upD / sc, dr, sc, th);
    vec2 tn = fgHeapTone(h, hu, q + ivec2(i * 5, i * 3));
    vec3 bc = tn.x > 1.5 ? tL : tn.x > 0.5 ? tB : tS;
    // (the lower layer lies in the upper one's shade)
    if (i == 0) bc *= 1.0 - uFgLidG.y;
    float k = mix(0.55, 1.0, tn.y) * uFgLidS.x * smoothstep(0.0, 0.25, amt) * mid * (emis > 0.08 ? 0.6 : 1.0);
    c = mix(c, bc, k * step(mtDither(q + ivec2(4, 7)), under));
  }
  return c;
}
// (look round 1, S4) Steam: heaps of vapour lying in the crater, thickest over the lava, met along the view ray in
// front of what the pixel shows (five steps through the layer), so its top is a billowing edge seen from above, never
// a contour traced round every roof and wall at one height. Its cover is cut into flat levels with a narrow dithered
// seam and held under uFgSteamD.w; lights and the lava glow through it (they take half); the tops a lighter tone
float fgSteamNear(vec2 xz) {
  vec2 lu = (xz - uFgLavaB.xy) * uFgLavaB.zw;
  if (uFgLavaB.z <= 0.0 || lu.x <= 0.0 || lu.y <= 0.0 || lu.x >= 1.0 || lu.y >= 1.0) return 0.0;
  return 1.0 - smoothstep(0.15, 0.9, texture2D(uFgLava, lu).r);
}
// (the Lowlands) the low ground under xz: x its height, y on the land (0 off it); without the map, a flat floor at
// uFgSteam.z inside the lid's radius
vec2 fgFloor(vec2 xz) {
  if (uFgFloorB.z <= 0.0) return vec2(uFgSteam.z, 1.0 - smoothstep(uFgLidO.z * 0.75, uFgLidO.z, length(xz - uFgLidO.xy)));
  vec2 lu = (xz - uFgFloorB.xy) * uFgFloorB.zw;
  if (lu.x <= 0.0 || lu.y <= 0.0 || lu.x >= 1.0 || lu.y >= 1.0) return vec2(-60.0, 0.0);
  vec4 f = texture2D(uFgFloor, lu);
  return vec2(f.r * 120.0 - 60.0, f.g);
}
vec3 fgSteam(vec3 c, vec3 P, bool bg, bool water, bool seaF, float emis, ivec2 q) {
  if (uFgSteam.x < 0.002 || seaF || bg) return c;
  vec3 F = uMtWhiteF.xyz;
  float up = max(-F.y, 0.2);
  // (the layers follow the low ground: the crater's floor, and the Lowlands' lobes below it)
  vec2 fl0 = fgFloor(P.xz);
  if (fl0.y < 0.01) return c;
  float amt = clamp(uFgSteam.x, 0.0, 1.0);
  vec2 upD = fgHeapUp(F, normalize(uFgLidL));
  vec2 dr = uFgSteamD.xy * uFgSteam.w;
  // (look round 4, finisher) two layers of heaped vapour (see fgSmoke): a low one lying on the ground and a higher one
  // drifting over it faster, each bank three flat tones (lit top, body, shaded underside; over the lava the underside
  // takes the lava's glow), what stands above a layer (roofs, walls, the cliffs) rising out of it
  vec3 tL = uFgSteamC, tB = mix(uFgSteamB, uFgSteamC, 0.55), tS = uFgSteamB * vec3(0.9, 0.94, 1.08);
  for (int i = 0; i < 2; i++) {
    float lift = i == 0 ? uFgSteam.y * 0.4 : uFgSteam.y;
    float t = (fl0.x + lift - P.y) / up;
    if (t <= 0.0) continue;
    vec3 X = P - F * t;
    vec2 fl = fgFloor(X.xz);
    if (fl.y < 0.01) continue;
    // (the layer over the ground it is met at, not the ground under the pixel: one step is enough)
    t = (fl.x + lift - P.y) / up;
    if (t <= 0.0) continue;
    X = P - F * t;
    float near = fgSteamNear(X.xz);
    float sc = uFgSteamD.z * (i == 0 ? 1.0 : 0.72);
    vec2 sp = (X.xz - dr * (i == 0 ? 0.55 : 1.0)) * sc + (i == 0 ? vec2(11.3, 4.7) : vec2(0.0));
    // (thickest over the lava; the banks grow out of nothing as the weather comes in)
    float th = mix(1.0, mix(i == 0 ? 0.74 : 0.8, i == 0 ? 0.56 : 0.66, near), amt) + (1.0 - fl.y) * 0.7;
    float h = fgHeap(sp) - th;
    if (h <= 0.0) continue;
    float hu = fgHeap(sp + upD) - th;
    vec2 tn = fgHeapTone(h, hu, q + ivec2(i * 5, i * 3));
    vec3 sc3 = tn.x > 1.5 ? tL : tn.x > 0.5 ? tB : mix(tS, uFgSteamU, near * 0.6);
    if (i == 0) sc3 *= 0.9;
    // (where the layer meets the ground it thins out in a dithered seam, never a hard contour round a wall)
    float join = step(mtDither(q + ivec2(4, 7)), smoothstep(0.0, 1.6, t * up));
    float k = mix(0.5, 1.0, tn.y) * min(uFgSteamD.w + 0.12, 1.0) * smoothstep(0.0, 0.25, amt) * (emis > 0.08 || water ? 0.5 : 1.0);
    c = mix(c, sc3, k * join);
  }
  return c;
}
// (look round 1) the glow by zoom: the blurred glow (half and quarter res) at play zoom, and far out a tight glow of
// this pixel's 3 x 3 neighbourhood instead (centre, sides, corners), so a lamp's halo is a pixel wide at ppu 4, not a
// disc of the same screen size at every zoom; neighbours glowing under uFgGlow.z lend none
vec3 fgGlow(vec2 uv, ivec2 p) {
  vec3 gb = uFgGlow.x > 0.001 ? texture2D(tGlowA, uv).rgb + texture2D(tGlowB, uv).rgb * 0.8 * uFgGlow.w : vec3(0.0);
  if (uFgGlow.x > 0.999) return gb;
  vec3 gt = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 s = texelFetch(tColor, clamp(p + ivec2(x, y), ivec2(0), ivec2(uRes) - 1), 0);
    float a = clamp(s.a, 0.0, 4.0);
    bool mid = x == 0 && y == 0;
    if (!mid && a < uFgGlow.z) continue;
    gt += s.rgb * a * (mid ? 0.35 : (x == 0 || y == 0) ? 0.16 : 0.05);
  }
  return mix(gt * uFgGlow.y, gb, uFgGlow.x);
}
// up to four lights in the air worked out per pixel, in flat steps: an eruption's burst lights the crater's walls in
// two or three bands of its warm colour, a volcanic bolt the rim in violet-white
vec3 fgSurface(vec3 c, vec3 P, bool bg, bool water, bool seaF, vec4 nv, ivec2 q) {
  if (bg) return c;
  vec3 add = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 L = uFgLitP[i];
    if (L.w < 0.01) continue;
    vec3 dv = L.xyz - P;
    float dl = length(dv) + (n2(P.xz * 0.35 + float(i) * 3.1) - 0.5) * 1.6;
    float k = clamp(1.0 - dl / L.w, 0.0, 1.0);
    if (k <= 0.0) continue;
    // (facing: the burst lights what is turned to it; the sea and water take it flat)
    vec3 Nw = normalize((vec4(nv.xyz, 0.0) * viewMatrixF).xyz);
    float f = seaF || water ? 0.7 : clamp(dot(Nw, dv / max(length(dv), 1e-3)) * 0.7 + 0.45, 0.0, 1.0);
    float lv = mtStep(k * k * f * uFgLitC[i].w * 3.0, q + ivec2(2 + i, 7), 0.12) / 3.0;
    add += uFgLitC[i].rgb * lv;
  }
  return c * (1.0 + add) + add * 0.035;
}
`;

const FORGE_SKY = /* glsl */ `c = fgSky(mtSky(skyColor(uv, wp), uv, wp), uv, wp);`;
const FORGE_SURF = /* glsl */ `c = mtSurface(c, wpos.xyz, bg, water, seaF, emis, bg ? vec4(0.0, 0.0, 1.0, 0.0) : normalAt(p), wp);
  c = fgSmoke(c, wpos.xyz, bg, water, seaF, emis, uv, wp);
  c = fgSteam(c, wpos.xyz, bg, water, seaF, emis, wp);
  c = fgSurface(c, wpos.xyz, bg, water, seaF, bg ? vec4(0.0, 0.0, 1.0, 0.0) : normalAt(p), wp);`;

/** the forge variant of a composite source: the mountain composite's parts plus the forge's (throws if a marker is missing) */
export function forgeComposite(src) {
  const put = (s, marker, chunk) => {
    if (!s.includes(marker)) throw new Error(`forge composite: "${marker.slice(0, 40)}" missing in the composite`);
    return s.replace(marker, () => chunk);
  };
  let s = put(src, '// @crypt-decl', MOUNTAIN_DECL + FORGE_DECL);
  // (fgSurface turns view-space normals back to world space with the view matrix, passed in by the engine)
  // (look round 4) the dusk rim light at the forge's own share (uFgAlp)
  const ALP = 'mix(uMtAlpC, warm, a), uMtAlp.x)';
  if (!MOUNTAIN_FNS.includes(ALP)) throw new Error('forge composite: the rim light line is missing in the mountain functions');
  s = put(s, '// @crypt-fns', 'uniform mat4 viewMatrixF;\n' + MOUNTAIN_FNS.replace(ALP, () => 'mix(uMtAlpC, warm, a), uMtAlp.x * uFgAlp)') + FORGE_FNS);
  if (!/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/.test(s)) throw new Error('forge composite: sky markers missing');
  s = s.replace(/\/\/ @crypt-void-begin[\s\S]*?\/\/ @crypt-void-end/, () => FORGE_SKY);
  s = put(s, '// @crypt-volumes', FORGE_SURF);
  // the shimmer moves the whole pixel: everything this pixel reads (colour, normal, depth, glow, sky) comes from there
  s = put(s, 'ivec2 p = ivec2(gl_FragCoord.xy);\n  ivec2 wp = p + ivec2(uPixOrigin);', 'ivec2 p = fgShimmer(ivec2(gl_FragCoord.xy));\n  ivec2 wp = p + ivec2(uPixOrigin);');
  // the heat mask is decoded before the water and sea flags are read (an alpha of 3.5 and up carries heat)
  s = put(s, '    water = n.a < 0.0;\n    seaF = n.a > 1.5;\n    float w = seaF ? n.a - 2.0 : max(n.a, 0.0);',
    '    float na = n.a;\n    if (na > 3.5) { float he = na - 4.0; float hf = he - floor(he); na = hf > 0.6 ? -1.0 : hf * 2.0; }\n    water = na < 0.0;\n    seaF = na > 1.5;\n    float w = seaF ? na - 2.0 : max(na, 0.0);');
  // the glow's size follows the zoom (fgGlow)
  s = put(s, 'vec3 g = uGlow * (texture2D(tGlowA, uv).rgb + texture2D(tGlowB, uv).rgb * 0.8);', 'vec3 g = uGlow * fgGlow(uv, p);');
  // the Fire blizzard's share of the storm's air over the cloud sea (uFgSea.x)
  s = put(s, 'if (seaF && uMtHeavy.x > 0.002) c = mix(c, uFogColor, 0.88 * uMtHeavy.x);', 'if (seaF && uMtHeavy.x > 0.002) c = mix(c, uFogColor, uFgSea.x * uMtHeavy.x);');
  // (look round 4) the glowing air (uFgAir), before the flash and the grade
  s = put(s, 'c += uFlash * (bg ? vec3(0.8, 0.85, 1.0) : vec3(0.3, 0.32, 0.4));', 'c += uFgAir.rgb * ((bg || seaF) ? 1.0 : uFgAir.w);\n  c += uFlash * (bg ? vec3(0.8, 0.85, 1.0) : vec3(0.3, 0.32, 0.4));');
  return s;
}

/** Swap engine's composite for the forge variant (idempotent) and turn on the heat passes. Returns true when it is on. */
export function installForgeComposite(engine) {
  const m = engine?.mComposite;
  if (!m) return false;
  if (m.userData.forgeOn) return true;
  if (m.userData.cryptOn) uninstallCryptComposite(engine);
  if (m.userData.src0 === undefined) m.userData.src0 = m.fragmentShader;
  m.fragmentShader = forgeComposite(m.userData.src0);
  Object.assign(m.uniforms, MOUNTAIN_U, FORGE_U, { viewMatrixF: { value: new THREE.Matrix4() } });
  m.needsUpdate = true;
  // (the mountain flag too: the forge composite is the mountain's plus the forge's parts, so installMountainComposite
  // leaves it as it is and uninstallMountainComposite takes it off)
  m.userData.forgeOn = true;
  m.userData.mountainOn = true;
  engine.setHeat?.(true);
  U.uHeatOn.value = 1;
  return true;
}

/** Back to the plain composite (a scene leaving the forge profile): the heat passes off as well. */
export function uninstallForgeComposite(engine) {
  const m = engine?.mComposite;
  U.uHeatOn.value = 0;
  if (!m || !m.userData.forgeOn) return;
  m.fragmentShader = m.userData.src0;
  m.needsUpdate = true;
  m.userData.forgeOn = false;
  m.userData.mountainOn = false;
  engine.setHeat?.(false);
}

// ---- the heat passes (core.js runs them when setHeat(true); the forge composite reads their result as tHeat) ----
// A: half res, each texel the hottest of its 2 x 2 art pixels (the heat mask decoded from the normal target's alpha)
// and that pixel's depth (m from the focus plane, so a half float keeps it to a few cm).
export const HEAT_DOWN_FRAG = /* glsl */ `
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uSrc;
uniform float uDepthRange;
uniform float uDist;
void main() {
  ivec2 m = ivec2(uSrc) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  float h = 0.0;
  float dm = 1e4;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec2 q = min(p + ivec2(x, y), m);
    float a = texelFetch(tNormal, q, 0).a;
    if (a > 3.5) {
      float hh = floor(a - 4.0) / 8.0;
      h = max(h, hh);
      dm = min(dm, texelFetch(tDepth, q, 0).r * uDepthRange - uDist);
    }
  }
  gl_FragColor = vec4(h, dm, 0.0, 1.0);
}
`;
// B: the hot air rising over each hot texel (up the screen: world up always is), as high as its heat says and fading
// as it rises, nearest first (its depth goes with it, half a metre nearer the camera per metre up), plus the heat
// columns met along each texel's view ray. Out: x heat, y the hot air's depth.
export const HEAT_SMEAR_FRAG = /* glsl */ `
uniform sampler2D tHeat;
uniform vec2 uSize;
uniform float uPPU;
uniform float uDepthRange;
uniform float uDist;
uniform mat4 uInvViewProj;
uniform vec4 uHeatReach;
uniform int uColN;
uniform vec4 uColA[${FORGE_HEAT_COLUMNS}];
uniform vec4 uColB[${FORGE_HEAT_COLUMNS}];
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  // half-res px per metre of height on screen (the camera's 30 degree tilt: cos 30)
  float pxm = uPPU * 0.866 * 0.5;
  float reach = uHeatReach.x * pxm;
  float st = max(1.0, reach / 22.0);
  float best = 0.0;
  float bestD = 1e4;
  for (int k = 0; k < 23; k++) {
    float off = float(k) * st;
    if (off > reach + 0.5) break;
    ivec2 q = p - ivec2(0, int(off + 0.5));
    if (q.y < 0) break;
    vec4 s = texelFetch(tHeat, q, 0);
    if (s.r <= 0.0) continue;
    float hgt = off / pxm;
    float hmax = mix(uHeatReach.y, uHeatReach.x, s.r);
    float f = 1.0 - hgt / hmax;
    if (f <= 0.0) continue;
    // (the surface itself wobbles at 60 %: the air a little over it carries the full shimmer)
    float hv = s.r * (0.3 + 0.7 * f) * mix(0.6, 1.0, smoothstep(0.0, 0.6, hgt));
    if (hv > best) { best = hv; bestD = s.g - hgt * 0.5; }
  }
  if (uColN > 0) {
    vec2 uv = (vec2(p) + 0.5) / uSize;
    vec4 a = uInvViewProj * vec4(uv * 2.0 - 1.0, -1.0, 1.0);
    vec4 b = uInvViewProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
    vec3 A = a.xyz / a.w;
    vec3 Dv = b.xyz / b.w - A;
    for (int i = 0; i < ${FORGE_HEAT_COLUMNS}; i++) {
      if (i >= uColN) break;
      vec4 C = uColA[i];
      vec4 E = uColB[i];
      if (E.y <= 0.0 || C.w <= 0.0) continue;
      // the ray's closest approach to the column's axis (in xz)
      vec2 o = A.xz - C.xz;
      vec2 dd = Dv.xz;
      float t = -dot(o, dd) / max(dot(dd, dd), 1e-6);
      vec3 P = A + Dv * t;
      float r = length(P.xz - C.xz) / C.w;
      float y = (P.y - C.y) / max(E.x, 0.1);
      if (r >= 1.0 || y < 0.0 || y > 1.0) continue;
      float hv = E.y * (1.0 - r * r) * (0.3 + 0.7 * (1.0 - y));
      if (hv > best) { best = hv; bestD = t * uDepthRange - uDist; }
    }
  }
  gl_FragColor = vec4(best, bestD, 0.0, 1.0);
}
`;
