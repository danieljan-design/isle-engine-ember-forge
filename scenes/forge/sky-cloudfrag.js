import { SKY_GLSL, SKY_SHADOW_GLSL } from '../homestead/sky-glsl.js';

// The forge's cloud shaders: the Monastery's dithered pixel-art heaps (scenes/monastery/sky-cloudfrag.js, copied here
// and changed; the Monastery keeps its own), on the cloud sea, the ring clouds and the vent's smoke plume. Added for
// the forge (all of it off while its uniforms are 0):
//   - glow points (uFgGlowP / uFgGlowC, up to 8): a warm light worked out per pixel from the lobe's world point, in
//     flat steps with narrow dithered seams: the cloud sea glowing orange where the lava falls pour into it, the
//     plume's foot over the vent's throat, an eruption's burst lighting the plume and the clouds near it;
//   - the underlight (uFgUnder): the lava's red glow on the bellies of the clouds over and near the island at night;
//   - the flash's colour (uFgFlashC): the volcanic lightning is violet-white.
// What follows is the Monastery's description of the heaps.
//
// Look round 1 lit every lobe as its own ball with a lit crescent along its rim: on discs of a few sizes that read as
// flat vector discs with crisp pale crescents (critic, round 2). Now:
//   - every lobe's outline is lumpy: a ring of rounded bumps with pinched cusps between them (cauliflower), each lobe
//     its own count, phase and depth of bumps, the depth held to a few art pixels whatever the lobe's size on screen;
//     the sea's floor puffs get many shallow bumps, so no lobe is ever a clean circle, and none a giant one;
//   - three or four tones a heap with ordered-dither seams between them: the body; the lobe's side away from the light
//     a tone down and its belly two down where it lies in the heap's own shade and near the heap's base, so the
//     bellies dither down into the sea floor; the lit tops a tone up as broken patches (a 2-octave noise in the lobe's
//     own frame, so they come and go along the top and never run round the rim as one crescent), sunlit cores a second
//     tone up here and there;
//   - the seams wobble with the same noise, so no tone boundary traces a clean arc;
//   - a cloud condensing or evaporating erodes from its rim inwards (a smaller lumpy cloud), never a sparse dot field
//     floating in clear sky (R2-S4).

export const CLOUD_VERT = /* glsl */ `
in vec4 aLobe;   // centre xyz, radius
in vec4 aCloud;  // cloud centre xyz (the soft mass the lobes sit on), flat base y
in vec4 aInfo;   // x alpha, y tone shift, z grey (0 white, 1 rain, 2 storm), w cloud height
in vec4 aShape;  // mass ellipsoid radii: x horizontal, y vertical (0 = no mass); z 1 = flat sea floor, else -(lobe id + 1); w drifts (sea) / low cloud ramp
#ifdef SEA
in vec4 aAnim;   // phase, bob (m), swell (fraction), speed (rad/s)
// (look round 3) the heap a big lobe splits into in close views (sky-clouds.js splitSea): xyz a child's offset from its
// parent (in the parent's radii), w > 0 the parent's radius when split (a fraction), w < 0 a child's radius (-w of the
// parent's; under -1 a floor puff's child, -w - 1), 0 neither
in vec4 aSplit;
uniform vec2 uDrift;
uniform float uSeaR;
uniform float uSeaS;
uniform float uSeaSwell;
uniform float uSplit; // 0 the whole-peak view (no split) .. 1 play zoom
#endif
uniform float uTime;
uniform float uPPU;
out vec2 vQ;
flat out vec4 vLobe;
flat out vec4 vCloud;
flat out vec4 vInfo;
flat out vec4 vShape;
flat out float vDepthK;
flat out vec2 vSeed; // x a stable seed per lobe (0..1), y how far out towards the sea's horizon (0..1)
void main() {
  vec4 lobe = aLobe;
  vec4 cl = aCloud;
  vSeed = vec2(fract(max(-aShape.z - 1.0, 0.0) * 0.618034 + 0.13), 0.0);
#ifdef SEA
  float ph = aAnim.x + uTime * aAnim.w;
  vec2 xz = mod(lobe.xz + uDrift * aShape.w + uSeaS, 2.0 * uSeaS) - uSeaS;
  cl.xz += xz - lobe.xz;
  lobe.xz = xz;
  float far = smoothstep(uSeaR * 0.7, uSeaR * 0.98, length(xz));
  lobe.y += sin(ph) * aAnim.y * uSeaSwell - far * 40.0;
  cl.yw -= far * 40.0;
  lobe.w *= (1.0 + sin(ph * 1.37 + 1.7) * aAnim.z * uSeaSwell) * (1.0 - 0.7 * far);
  // (look round 2) the floor's broad puffs (19 to 26 m) shrink further towards the horizon, where nothing stands in
  // front of them: one of them against the sky read as a giant flat circle (critic R2-S1); there the horizon is a row
  // of smaller lumps instead
  if (aShape.z > 0.5) lobe.w *= 1.0 - 0.55 * smoothstep(0.0, 0.6, far);
  if (length(xz) > uSeaR * 0.98) lobe.w = 0.0;
  // (look round 3, R3-S1) a big lobe splits into a heap as the view zooms in, and only where it is big on screen (from
  // about 28 px round, fully by 52): the lobe shrinks to a core and its children grow out of it. A floor puff's
  // children shrink towards the horizon as the puff does. Not split, the children are culled (w 0)
  float kidFloor = 0.0;
  if (aSplit.w < -1.0) {
    lobe.w *= 1.0 - 0.55 * smoothstep(0.0, 0.6, far);
    kidFloor = 1.0;
  }
  if (aSplit.w != 0.0) {
    float sk = uSplit * smoothstep(28.0, 52.0, lobe.w * uPPU);
    if (aSplit.w > 0.0) lobe.w *= mix(1.0, aSplit.w, sk);
    else {
      lobe.xyz += aSplit.xyz * lobe.w;
      lobe.w *= (kidFloor > 0.5 ? -aSplit.w - 1.0 : -aSplit.w) * sk;
    }
  }
  // (the sea's lobes are seeded by their own random phase, bob and speed: the floor puffs carry no id; y the horizon,
  // plus 2 on a floor puff's child)
  vSeed = vec2(fract(aAnim.x * 0.7310 + aAnim.y * 3.917 + aAnim.w * 41.3), far + 2.0 * kidFloor);
#endif
  vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 Up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = lobe.xyz + (R * position.x + Up * position.y) * lobe.w;
  vQ = position.xy;
  vLobe = lobe;
  vCloud = cl;
  vInfo = aInfo;
  vShape = aShape;
  vDepthK = -projectionMatrix[2][2] * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (lobe.w < 0.02 || aInfo.x < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform sampler2D uPalette;
uniform float uSeason;
uniform vec3 uSunDir;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform vec2 uPixOrigin;
uniform float uPPU;
uniform float uPass;
uniform vec4 uRamps;   // day, grey, storm, night
uniform float uRampLow; // the day ramp of the low clouds over the island (aShape.w = 1 on island clouds)
uniform float uNight;  // 0 day .. 1 night
uniform float uNightLift; // 0 .. 1: night clouds lit like snow (winter)
uniform vec3 uGain;
uniform vec3 uSeaGain; // the cloud sea's own gain (sky.js: held about a tone lower at dawn)
uniform float uFlash;
uniform float uSunset;
uniform float uOutlineW;
uniform float uMass;
uniform float uShadowK;
uniform vec4 uTone;    // body tone, highlight gain, shade drop, (unused)
uniform vec4 uShape;   // x (unused), y sky light share in the broad light
uniform vec4 uShade;   // light below which: y the heap's shade (x unused); height above the base below which: w the belly
uniform vec4 uHl;      // (x, y unused) z the highlight light's pull towards the viewer, w its pull up
uniform float uSea;
uniform float uTime;
uniform vec4 uMod;     // x (on), y how much of a lobe's lit side catches a patch, z the belly's depth (tones), w seam
// (the forge) glow points: xyz where, w reach (m); colour (linear) and strength
uniform int uFgGlowN;
uniform vec4 uFgGlowP[8];
uniform vec4 uFgGlowC[8];
// the lava's underlight: x strength, yz the island's centre (xz), w its reach (m); its colour (linear)
uniform vec4 uFgUnder;
uniform vec3 uFgUnderC;
uniform vec3 uFgFlashC;
#ifdef SEA
uniform vec4 uSeaClip; // (the forge: two runs of) the columns (low-res px) where the sea can show past the island (sky.js); none elsewhere
#endif
in vec2 vQ;
flat in vec4 vLobe;
flat in vec4 vCloud;
flat in vec4 vInfo;
flat in vec4 vShape;
flat in float vDepthK;
flat in vec2 vSeed;
${SKY_GLSL}
${SKY_SHADOW_GLSL}
// a cloud tone in the hour's light: the day ramp (the low clouds' own), greyed by the weather (grey 0 white, 1 rain,
// 2 storm), lit by the sun or shade tint, and the moonlit night ramp mixed in at night
vec3 cloudCol(float tone, int season, float grey) {
  vec3 cDay = skPal(uSea < 0.5 && vShape.w > 0.5 ? uRampLow : uRamps.x, tone, season);
  if (grey > 0.001) {
    vec3 cG = skPal(uRamps.y, tone, season);
    vec3 cS = skPal(uRamps.z, tone, season);
    cDay = grey < 1.0 ? mix(cDay, cG, grey) : mix(cG, cS, clamp(grey - 1.0, 0.0, 1.0));
  }
  vec3 col = cDay * mix(vec3(1.0), tone >= uTone.x ? uSunTint : uShadeTint, 0.65 + 0.35 * uSunset);
  if (uNight > 0.001) {
    vec3 cN = skPal(uRamps.w, tone, season) * (1.0 - 0.18 * clamp(grey - 0.6, 0.0, 1.2));
    if (uNightLift > 0.001) cN = mix(cN, cDay * uSunTint * 1.08, uNightLift);
    col = mix(col, cN, uNight);
  }
  return col;
}
void main() {
  if (uPass > 0.5) discard;
#ifdef SEA
  if ((gl_FragCoord.x < uSeaClip.x || gl_FragCoord.x > uSeaClip.y) && (gl_FragCoord.x < uSeaClip.z || gl_FragCoord.x > uSeaClip.w)) discard;
#endif
  float d2 = dot(vQ, vQ);
  if (d2 > 1.0) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = skBayer(pix);
  float rad = sqrt(d2);
  float r = vLobe.w;
  float rpx = max(r * uPPU, 1.0);
  bool flatLayer = vShape.z > 0.5;
  float seed = vSeed.x;

  // ---- the lumpy outline: a ring of rounded bumps with pinched cusps between them, the count, phase and depth of the
  // bumps this lobe's own; the angle is warped so the bumps differ in width. The cusps are a few art pixels deep (at
  // most 16 on a heap, 12 on the floor) whatever the lobe's size on screen ----
  float ang = atan(vQ.y, vQ.x);
  float nb0 = flatLayer ? 14.0 + floor(seed * 9.0) : 6.0 + floor(fract(seed * 7.31) * 5.0);
  // (a lobe very big on screen gets more bumps, each about 40 to 60 px along its rim, so its outline never runs as one
  // long clean arc)
  float nb = max(nb0, floor(rpx * 6.2832 / (44.0 + 16.0 * seed)));
  float ph = seed * 18.85;
  float warp = 0.8 * sin(ang * 2.0 + ph) + 0.45 * sin(ang * 3.0 - ph * 1.3);
  float aw = ang * nb * 0.5 + ph + warp;
  // ((look round 3) the cusps a little rounder (0.62, was a square root) and at most 9 art px deep (was 16): with the
  // sea's big lobes split into billows a deep square-root cusp read as a thin dark slit cut into the billow behind)
  float cusp = 1.0 - pow(abs(sin(aw)), 0.62);
  float bv = skNoise(vec3(cos(ang) * 2.2 + seed * 9.0, sin(ang) * 2.2, seed * 5.0));
  float A = (flatLayer ? 0.11 : 0.2) * (0.35 + 0.9 * bv);
  A = clamp(A, 1.5 / rpx, (flatLayer ? 8.0 : 9.0) / rpx);
  // and smaller bumps on the big ones (a lobe big on screen gets a cauliflower edge, not long clean arcs)
  float aw2 = ang * floor(nb * 2.7 + 2.0) * 0.5 + ph * 2.3 + 0.6 * sin(ang * 5.0 + ph);
  float cusp2 = 1.0 - pow(abs(sin(aw2)), 0.62);
  float A2 = clamp(0.07 * (0.4 + 0.8 * bv), 0.0, 4.0 / rpx) * smoothstep(18.0, 50.0, rpx);
  float rimR = 1.0 - A * cusp - A2 * cusp2;
  if (rad > rimR) discard;
  float rn = rad / rimR; // 0 at the centre .. 1 on the lumpy rim

  // condensing or evaporating: the lobe erodes from its rim inwards (lumpy), no sparse dissolve
  if (vInfo.x < 0.999) {
    float e = rn + (skNoise(vec3(vQ * 3.1, seed * 11.0)) - 0.5) * 0.45;
    if (e > vInfo.x * 1.3 - 0.05) discard;
  }

  vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 Up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 B = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float nz = sqrt(1.0 - d2);
  vec3 Q = vLobe.xyz + (R * vQ.x + Up * vQ.y) * r;
  vec3 Ns = R * vQ.x + Up * vQ.y + B * nz;
  float s = r * nz;
  float sDepth = s;
  vec3 Nm = Ns;
  bool outside = true;
  if (vShape.x > 0.0) {
    vec3 inv = vec3(1.0 / vShape.x, 1.0 / vShape.y, 1.0 / vShape.x);
    vec3 p = (Q - vCloud.xyz) * inv;
    vec3 d = B * inv;
    float a = dot(d, d), b = dot(p, d), c = dot(p, p) - 1.0;
    float disc = b * b - a * c;
    float s2 = disc > 0.0 ? (-b + sqrt(disc)) / a : -b / a;
    if (disc > 0.0) outside = false;
    Nm = normalize((Q + B * s2 - vCloud.xyz) * inv * inv);
    s = max(s, s2);
    sDepth = s2 + dot(vLobe.xyz - vCloud.xyz, B) * 0.015 + 0.02;
  } else if (flatLayer) {
    s = (vCloud.y - Q.y) / max(B.y, 0.05);
    sDepth = s;
    Nm = vec3(0.0, 1.0, 0.0);
    outside = false;
  } else if (uSea > 0.5) {
    Nm = normalize(mix(Ns, vec3(0.0, 1.0, 0.0), uMass));
  }
  vec3 P = Q + B * s;
  if (P.y < vCloud.w) discard; // flat underside

  float hgt = clamp((P.y - vCloud.w) / max(vInfo.w, 0.5), 0.0, 1.0);
  // the island's shadow on the sea, looked up a little out along the lobe's normal (round edges round every lobe)
  vec3 Ps = P;
  // ((look round 3) on a billow the lookup also wobbles with a 4 m noise, so the island's shadow edge across a heap
  // of small billows is lumpy instead of one long smooth line)
  if (uSea > 0.5) Ps = flatLayer ? P + vec3(skNoise(vec3(P.xz * 0.08, 1.5)) - 0.5, 0.0, skNoise(vec3(P.xz * 0.08, 4.5)) - 0.5) * 5.0
    : P + Ns * max(r, 3.5) * 0.55 + vec3(skNoise(vec3(P.xz * 0.25, 2.5)) - 0.5, 0.0, skNoise(vec3(P.xz * 0.25, 6.5)) - 0.5) * 3.5;
  float sh = uShadowK > 0.0 ? (1.0 - skShadow(Ps)) * uShadowK : 0.0;
  // the heap's broad light (its mass), the side away from the sun and the underside darker
  float lm = clamp(dot(Nm, uSunDir) * 0.5 + 0.5, 0.0, 1.0) * (1.0 - uShape.y) + (Nm.y * 0.5 + 0.5) * uShape.y;
  lm *= 1.0 - 0.45 * sh;
  float base = uTone.x + floor(vInfo.y + 0.5);
  float t = base;
  // the light on screen (pulled towards the viewer and up, as Homestead's highlights)
  vec3 Lh = normalize(uSunDir + B * uHl.z + vec3(0.0, uHl.w, 0.0));
  vec2 ls = normalize(vec2(dot(Lh, R), dot(Lh, Up)) + vec2(1e-4));
  float sw = uMod.w;
  if (flatLayer) {
    // the sea floor: soft brighter and darker drifts, whole tones with a narrow dithered seam between them
    float n = skFbm(P.xz * 0.018 + vec2(uTime * 0.004, 0.0));
    float dn = (n - 0.5) * 2.4;
    float db = floor(dn);
    float fsw = clamp(fwidth(dn) * 1.25, 0.004, 0.08);
    t = base + db + step(bay, smoothstep(0.5 - fsw, 0.5 + fsw, dn - db));
    // the island's shadow a tone down
    t -= step(0.35, sh);
    // towards the horizon the floor pales into the haze (up to a tone), so the far puffs that stand against the sky
    // read as distant cloud, not as dark shapes. (look round 3, R3-S1) Whole tones with a narrow dithered seam that
    // runs across the puff (its base paler than its top, wobbled): a share of a tone dithered evenly over a whole puff
    // printed a sparse regular dot grid on the far bank (critic: crop-dotcloud-hollow)
    float hz = vSeed.y * 1.3 - vQ.y * 0.3 + (skNoise(vec3(vQ * 2.6, seed * 9.0)) - 0.5) * 0.25;
    t += floor(hz) + step(bay, smoothstep(0.42, 0.58, fract(hz)));
    sw = 0.0;
  } else {
    // the lobe's own light: where this pixel sits on it, from its shade side (-1) towards the light (1), wobbled by a
    // two-octave noise in the lobe's own frame (so the seams never trace a clean arc); the wobble is smaller on a lobe
    // big on screen (close views at the rim), where the lobe's own shape carries the form
    float n1 = skNoise(vec3(vQ * 2.2, seed * 13.0));
    float n2 = skNoise(vec3(vQ * 5.3 + 3.7, seed * 7.0 + 2.0));
    // (a third octave about a metre across, in the lobe's own metres: on a big lobe close up it breaks the seams into
    // small bulges; far out it is a pixel or two)
    float n4 = skNoise(vec3(vQ * r * 0.85 + 5.3, seed * 3.0 + 7.0));
    float nk = mix(1.0, 0.5, smoothstep(30.0, 110.0, rpx));
    float side = dot(vQ, ls) * (0.6 + 0.4 * rn) + ((n1 - 0.5) * 0.42 + (n2 - 0.5) * 0.2) * nk + (n4 - 0.5) * 0.2;
    // the heap's own shade: the mass's side away from the light, its base, the island's shadow
    float massSh = smoothstep(uShade.y + 0.1, uShade.y - 0.1, lm + (n1 - 0.5) * 0.12);
    float belly = 1.0 - smoothstep(uShade.w * 0.4, uShade.w * 2.2, hgt + (n2 - 0.5) * 0.08);
    float shadow = smoothstep(0.2, 0.45, sh);
    // a tone down on the lobe's side away from the light; a second where that side lies in the heap's shade or
    // near its base (the belly dithers down into the sea floor)
    float lobeSh = smoothstep(-0.05, -0.4, side);
    t -= lobeSh;
    t -= max(massSh, belly) * (0.6 + 0.4 * lobeSh) * (uMod.z - 1.0);
    t -= shadow;
    // the lit tops, a tone up, broken: a cap inside the lumpy rim on the side towards the light, one per rim bump (the
    // cusps between the bumps cut it, and it thins and thickens with the noise), so a heap's top is a row of small lit
    // billows, never one crescent; and a few small patches inside the lobe on its lit side. Fewer on the heap's lower
    // lobes and in its shade, none in the island's shadow; a sunlit core a second tone up here and there
    float n3 = skNoise(vec3(vQ * 3.4 + 9.1, seed * 5.0 + 4.0));
    float dirL = dot(vQ, ls) / max(rad, 1e-3);
    // (the cap follows the lumpy rim, so it is scalloped: one per rim bump, about a third of the bumps carry none, so a
    // long top is a row of separate lit caps, never one band. (look round 3) Per rim bump, deepest in the bump's
    // middle and thin at its notches, with a short crease running in from each notch that tapers out inside the cap:
    // a break per big bump (the few big cusps) cut a straight radial slit, a few px wide and the cap's depth long, where
    // the outline had no notch)
    float sb = 1.0 - cusp; // 0 at a notch of the rim .. 1 mid-bump
    float bh = skHash(vec2(floor(aw / 3.14159) + 0.5, seed * 31.0 + 1.3));
    // (a broad cap: about a quarter of the lobe deep, at most about 26 px, its inner edge wandering with the noise so
    // it is thick in places and gone in others, never a thin even stroke)
    float capPx = clamp(rpx * 0.26, 3.0, 26.0) * (0.55 + 0.45 * bh) * (0.45 + 0.55 * sqrt(sb));
    float capIn = 1.0 - capPx / rpx - ((n1 - 0.5) * 0.5 + (n4 - 0.5) * 0.3) * min(capPx / rpx * 2.2, 0.5);
    float capT = clamp((rn - capIn) / max(1.0 - capIn, 1e-3), 0.0, 1.0);
    float crease = step(sb + (n4 - 0.5) * 0.12, 0.3 * smoothstep(0.45, 1.0, capT));
    float cap = step(capIn, rn) * smoothstep(0.05, 0.35, dirL + (n1 - 0.5) * 0.4) * (1.0 - crease) * step(0.3, bh);
    // ((look round 3) in the island's shadow the sea's billows keep the caps on about two in five of their bumps (the
    // sky's light on their tops), so a shadowed heap still reads as billows instead of one flat field a tone down)
    float lit = cap * (1.0 - massSh) * (1.0 - shadow * (1.0 - step(0.6, bh) * uSea)) * smoothstep(0.3, 0.55, lm);
    t += lit * uTone.y;
    // soft seams between billows: where a lobe's rim lies over the heap behind it (inside the heap's silhouette) and
    // catches no cap, a band about 2 px wide goes half a tone down (a checker), so each billow keeps its outline and
    // the caps sit on billows instead of floating; none on lobes small on screen
    float seamK = smoothstep(16.0, 40.0, rpx) * (outside ? 0.0 : 1.0);
    if (seamK > 0.0 && cap < 0.5 && rn > 1.0 - 2.2 / rpx) t -= 0.5 * seamK;
    // (a sunlit core a second tone up in the outer part of some caps, towards the light)
    t += cap * step(1.0 - capPx * 0.45 / rpx, rn) * step(0.45, dirL) * step(0.6, n3 * 0.55 + n4 * 0.45) * (1.0 - massSh) * (1.0 - shadow) * uTone.y;
    // (look round 3, R3-S1) a lobe big on screen (from about 80 px round: close views) carries billows of its own
    // across its face, so no lobe reads as a flat fill with smooth inner arcs: round billows about 2.6 m across
    // (jittered cells), the ones lower on screen (nearer) laid over the ones above them, so the seams are rows of
    // scalloped arcs, each billow with a lit cap a tone up along its rim towards the light and a narrow shade crescent
    // a tone down on its other side; none in the lobe's own rim band (its rim bumps carry the edge), fewer in the
    // island's shadow and the heap's shade
    float subK = smoothstep(80.0, 120.0, rpx) * step(rn, 0.9 - 6.0 / rpx);
    if (subK > 0.0 && cap < 0.5) {
      vec2 m = vQ * r / 2.6;
      vec2 ci = floor(m);
      float pb = -1e9;
      vec2 nb2 = vec2(0.0);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = ci + vec2(float(i), float(j));
        float hs = skHash(c + seed * 17.0);
        vec2 o = c + 0.5 + (vec2(hs, skHash(c.yx + seed * 5.0 + 1.7)) - 0.5) * 0.7;
        float rr = 0.62 + 0.3 * skHash(c + 3.1 + seed);
        vec2 dd = (m - o) / rr;
        // (the billow's rim wobbles a little, so its arc is lumpy)
        float a2 = atan(dd.y, dd.x);
        float rim2 = 1.0 - 0.06 * (1.0 - abs(sin(a2 * 3.5 + hs * 6.3)));
        float pr = -o.y + hs * 0.35;
        if (dot(dd, dd) < rim2 * rim2 && pr > pb) { pb = pr; nb2 = dd; }
      }
      if (pb > -1e8) {
        float nl2 = dot(nb2, ls) + (n4 - 0.5) * 0.25;
        float ln = length(nb2);
        float subCap = step(0.3, nl2 + (n1 - 0.5) * 0.2) * step(0.42, ln) * (1.0 - shadow * 0.6) * (1.0 - massSh * 0.5);
        float subSh = step(nl2, -0.45) * step(0.84, ln);
        t += subK * (subCap - subSh);
      }
    }
    // tiny lobes far off keep it simple: two tones
    if (rpx < 5.0) t = base - step(side, -0.2) - step(0.5, massSh);
    // (look round 3) a floor puff's billows pale into the haze towards the horizon as the puff does (whole tones, a
    // narrow seam across each billow, its foot paler than its top), so the far bank is a soft modelled heap
    if (vSeed.y > 1.5) {
      float hz = (vSeed.y - 2.0) * 1.3 - vQ.y * 0.3 + (n1 - 0.5) * 0.25;
      t += floor(hz) + step(bay, smoothstep(0.42, 0.58, fract(hz)));
    }
  }
  t = clamp(t, 0.0, 5.0);
  // ordered-dither seams between the tones (uMod.w their half width in tone units)
  float tf = fract(t);
  float tone = min(floor(t) + step(bay, smoothstep(0.5 - sw, 0.5 + sw, tf)), 5.0);
  if (sw <= 0.0) tone = floor(t + 0.5);
  if (flatLayer) tone = clamp(t, 0.0, 5.0);
  float hl = step(base + 0.5, tone);

  int season = skSeason();
  float grey = vInfo.z;
  vec3 col = cloudCol(tone, season, grey);
  col *= uGain;
  if (uSea > 0.5) col *= uSeaGain;
  col += uFlash * uFgFlashC * (0.35 + 0.65 * lm);
  // (the forge) the glow points and the underlight, in flat steps with narrow dithered seams
  float gk = 0.0;
  vec3 gc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uFgGlowN) break;
    vec4 G = uFgGlowP[i];
    float dd = length(P - G.xyz) + (skNoise(vec3(P.xz * 0.12, float(i) * 3.7)) - 0.5) * G.w * 0.3;
    float k = clamp(1.0 - dd / max(G.w, 0.1), 0.0, 1.0);
    // (the billows turned towards the glow catch it, the far sides keep their own shade: a lit heap, not a flat disc)
    float fc = dot(normalize(mix(Ns, Nm, 0.4)), normalize(G.xyz - P + vec3(0.0, 0.001, 0.0)));
    k = k * k * uFgGlowC[i].w * clamp(0.25 + 0.9 * fc, 0.0, 1.0);
    if (k > gk) { gk = k; gc = uFgGlowC[i].rgb; }
  }
  float glv = 0.0;
  if (gk > 0.01) {
    float gx = min(gk, 1.0) * 3.0;
    glv = (floor(gx) + step(bay, smoothstep(0.38, 0.62, fract(gx)))) / 3.0;
    col += gc * glv * (0.55 + 0.45 * lm);
  }
  // (not on the cloud sea: the island's lava is above it, the sea's bellies face away from it)
  if (uFgUnder.x > 0.002 && uSea < 0.5) {
    float rr = length(P.xz - uFgUnder.yz) / max(uFgUnder.w, 1.0);
    float uk = uFgUnder.x * clamp(1.0 - rr * rr, 0.0, 1.0) * clamp(0.5 - Nm.y * 0.9 - hgt * 0.45 + (skNoise(vec3(P.xz * 0.2, 9.1)) - 0.5) * 0.3, 0.0, 1.0);
    float ux = min(uk, 1.0) * 2.0;
    col += uFgUnderC * (floor(ux) + step(bay, smoothstep(0.38, 0.62, fract(ux)))) / 2.0;
  }
  // warm highlights at sunrise and sunset
  float shadeK = step(tone, base - 0.5);
  float warm = uSunset * (0.35 + 0.4 * hl) * (1.0 - shadeK * 0.7) * (1.0 - clamp(grey, 0.0, 1.0));
  col += vec3(1.0, 0.46, 0.2) * warm * 0.14;

  // the written depth flattens towards the cloud's centre plane as the zoom goes out (Homestead, round F)
  float flatK = mix(0.03, 1.0, smoothstep(3.0, 11.5, uPPU));
  if (!flatLayer && vShape.x > 0.0) {
    float c0 = dot(vCloud.xyz - vLobe.xyz, B);
    sDepth = c0 + (sDepth - c0) * flatK;
  }
  // ((look round 4, R4-S2) on the sea each billow is one depth, its centre's: where two lobes' curved fronts (or two
  // heaps' mass ellipsoids) met at the same depth they cut each other along a plane, which on screen is a long straight
  // edge across the billows at ppu 20 to 30 (critic: crop-sky-disc-hermit). Now the nearer lobe lies wholly over the
  // one behind it, so every seam is the front lobe's own lumpy rim. The same on the ring clouds. The sea lies well
  // under the island's lowest point and the ring clouds well out past the rim, so the island stays in front of them;
  // the floor's flat puffs and the whole-peak view (under ppu 7) are as before)
  if (!flatLayer && (uSea > 0.5 || vShape.w < 0.5)) sDepth *= 1.0 - smoothstep(7.0, 9.0, uPPU);
  if (flatLayer) sDepth -= (1.0 - flatK) * 60.0;
  gl_FragDepth = gl_FragCoord.z - vDepthK * sDepth;
  // the composite's light-aware outline: one of two normals (facing the light or square to it), never a gradient
  vec3 N = flatLayer ? Nm : normalize(mix(Ns, Nm, 0.5));
  vec3 Lw = normalize(uSunDir);
  float nl = dot(N, Lw);
  vec3 Nq = nl > 0.15 ? Lw : normalize(N - Lw * nl + vec3(1e-4, 0.0, 0.0));
  vec3 vn = normalize(vec3(dot(Nq, R), dot(Nq, Up), dot(Nq, B)));
  oColor = vec4(col, warm * 0.12 + uFlash * 0.25 + glv * 0.16);
  // the sea and the ring clouds write the sea's flag (outline weight 2 + w); no outline inside a heap, only round it
  float ow = (uSea > 0.5 || vShape.w < 0.5) ? 2.4 : uOutlineW;
  if (!outside && ow > 2.0) ow = 2.0;
  oNormal = vec4(vn * 0.5 + 0.5, ow);
}
`;
