import * as THREE from 'three';
import { U, MAX_LIGHTS, LIGHT_CAP_MAX, setLightCap as setMaterialLightCap, setCutCap, flickerAt } from './material.js';
import { FULLSCREEN_VERT, GLOW_FRAG, BLUR_FRAG, DOWN_FRAG, COMPOSITE_FRAG, UPSCALE_FRAG, HEAT_DOWN_FRAG, HEAT_SMEAR_FRAG, FORGE_HEAT_U } from './shaders.js';
import { hexToLinear } from './palette.js';

/** Objects on this layer cast shadows (obj.layers.enable(LAYER_SHADOW)). */
export const LAYER_SHADOW = 1;

export const defaultLook = () => ({
  pixelSize: 2, // CSS pixels per art pixel
  outline: 1.0, // outline strength (env's post.ink scales it: lighter at night)
  outlineMul: [0.62, 0.62, 0.68], // an outline pixel is this share of the surface's own colour (linear)
  inkFloor: [0.0103, 0.0194, 0.0194], // ...but never darker than this (linear, about sRGB #1a2626)
  outlineSoft: [0.8, 0.3], // weights under x are soft (foliage: no line on the sunlit rim); hard edges lose y there
  edgeWorld: 0.22, // depth jump (metres) that counts as an outline
  highlight: 0.1,
  glow: 1.0,
  glowSteps: [5, 0.35, 0.65, 2], // glow rings: levels (square-root steps), dithered seam lo..hi, first level drawn
  fogSteps: [6, 0.4, 0.6], // distance fog and mist: levels, dithered seam lo..hi (fraction of a level)
  // height mist (round F): full below mistHeight + mistRamp[0], gone above mistHeight + mistRamp[1] (metres); on the
  // island it is a thin continuous share of the fog colour, at most mistCap fog levels (half a step), never a flat
  // level with a contour edge over a hollow; the cloud sea keeps the full mist in the steps
  mistRamp: [-18, 6],
  mistCap: 0.5,
  tone: { toe: 0.42, shoulder: 0.5, range: 0.5, amount: 1 }, // island tone curve (toe colour and knee from env); range 0.5: white reaches about lum 0.75 (sheep tops, snow, straw)
  contrast: 1.0,
  saturation: 1.0,
  vignette: 0.1,
  levels: 0,
  dither: 0.6,
  shadowSize: 2048,
  waterFog: 0.3, // share of the distance fog on water pixels (the water flag, outline weight < 0)
  waterMist: 0, // share of the height mist on water pixels, as one flat level (0 = none)
});

/**
 * Isle renderer:
 *   1. shadow depth from the sun (or moon), fitted to the view and snapped to texels
 *   2. the world at art resolution into colour + glow, normals + outline weight, depth (MRT)
 *   3. glow blur at half and quarter size
 *   4. composite at art resolution: sky, outlines, crease light, mist and fog, glow rings, grade, island tone curve
 *   5. nearest-neighbour upscale to the canvas with the camera's sub-pixel shift
 */
export class IsleEngine {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }));
    r.setPixelRatio(1);
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    this.look = defaultLook();
    this.margin = 2;
    this.out = { w: 2, h: 2, ps: 2, cssW: 1, cssH: 1 };
    this.low = { w: 2, h: 2 };
    this.lights = [];
    this.stats = { ms: 0, calls: 0, tris: 0, lights: 0 };
    this._projV = new THREE.Vector3(); // scratch for project()
    // the crypt's light path (setLightCap): off until a scene asks, so Homestead keeps its 24 nearest lights
    this.lightCap = MAX_LIGHTS;
    // (Ember Forge, look round 2) a softer limit under the baked cap (null: the cap itself): the scene can bake a
    // larger cap once at build and raise the limit for a moment (the finale's wide frame) with no recompile; lights
    // over the limit fade out as when ranked out
    this.lightLimit = null;
    this.lightFade = 0.4; // seconds a light takes to fade in or out when its rank moves it in or out of the cap
    this._lx = false;
    this._slots = null; // the shader's light slots (a light keeps its slot while it is shown)
    this._cand = []; // scratch: this frame's visible lights, best first (grows with addLight, never per frame)
    this._ls = { t: 0, cx: 0, cz: 0, ppu: 1, snap: true }; // last frame (for fades and camera cuts)
    this._bubble = null; // the see-through bubble (setBubble)

    this.shadowCam = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 700);
    this.shadowCam.layers.set(LAYER_SHADOW);
    this._shadowBias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

    this._quadScene = new THREE.Scene();
    this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this._quad = new THREE.Mesh(tri);
    this._quad.frustumCulled = false;
    this._quadScene.add(this._quad);

    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    const v2 = () => ({ value: new THREE.Vector2() });
    const v3 = () => ({ value: new THREE.Vector3() });
    this.mGlow = mk(GLOW_FRAG, { tColor: { value: null }, uSrc: v2() });
    this.mBlur = mk(BLUR_FRAG, { tSrc: { value: null }, uDir: v2(), uSize: v2() });
    this.mDown = mk(DOWN_FRAG, { tSrc: { value: null }, uSize: v2() });
    this.mComposite = mk(COMPOSITE_FRAG, {
      tColor: { value: null }, tNormal: { value: null }, tDepth: { value: null }, tGlowA: { value: null }, tGlowB: { value: null },
      uRes: v2(), uPixOrigin: v2(), uDepthRange: { value: 1 }, uEdgeWorld: { value: 0.3 }, uOutline: { value: 0.8 },
      uOutlineMul: v3(), uInkFloor: v3(), uOutlineSoft: v2(), uSunView: v3(), uHighlight: { value: 0.1 }, uGlow: { value: 1 },
      uGlowQ: { value: new THREE.Vector4() },
      uSkyTop: v3(), uSkyMid: v3(), uSkyBottom: v3(), uStars: { value: 0 }, uTime: { value: 0 },
      uFogColor: v3(), uFog: { value: 0 }, uFogNear: { value: 0 }, uFogFar: { value: 1 }, uFogStep: v3(), uVeil: { value: 0 },
      uMist: { value: 0 }, uMistHeight: { value: 4 }, uMistRamp: v2(), uMistCap: { value: 0.08 },
      uWaterFog: { value: 0.3 }, uWaterMist: { value: 0 },
      uInvViewProj: { value: new THREE.Matrix4() }, uFlash: { value: 0 }, uContrast: { value: 1 }, uSaturation: { value: 1 },
      uGrade: { value: new THREE.Vector3(1, 1, 1) }, uTone: { value: new THREE.Vector4() }, uToeColor: v3(),
      uVignette: { value: 0 }, uLevels: { value: 0 }, uDither: { value: 0.6 },
      uMoon: { value: 0 }, uMoonPos: { value: new THREE.Vector2(0.8, 0.82) },
    });
    this._toeDefault = new THREE.Vector3(0.067, 0.122, 0.114);
    this.mUpscale = mk(UPSCALE_FRAG, { tPix: { value: null }, uPixel: { value: 2 }, uShift: v2(), uLow: v2() });
    this._dummy = new THREE.DataTexture(new Float32Array([1, 1, 1, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    this._dummy.needsUpdate = true;
    U.uShadowMap.value = this._dummy;
    this._allocShadow();
  }

  // ---- sizing --------------------------------------------------------------------------------

  /** Size the output to the canvas' CSS box at the device pixel ratio. */
  fitCanvas(cssW, cssH, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    const ps = Math.max(1, Math.round(this.look.pixelSize * dpr));
    this.setOutput(Math.round(cssW * dpr), Math.round(cssH * dpr), ps, cssW, cssH);
  }

  /** Output w x h device pixels, ps device pixels per art pixel. */
  setOutput(w, h, ps, cssW = w, cssH = h) {
    const same = this.out.w === w && this.out.h === h && this.out.ps === ps;
    this.out = { w, h, ps, cssW, cssH };
    if (same && this.rtScene) return;
    this.renderer.setSize(w, h, false);
    const m = this.margin;
    const lw = Math.ceil(w / ps) + m * 2;
    const lh = Math.ceil(h / ps) + m * 2;
    this.low = { w: lw + (lw & 1), h: lh + (lh & 1) };
    this._alloc();
  }

  _alloc() {
    const { w, h } = this.low;
    [this.rtScene, this.rtGlowA, this.rtGlowT, this.rtGlowB, this.rtGlowT2, this.rtPix].forEach((t) => t && t.dispose());
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { ...near, count: 2, type: THREE.HalfFloatType, depthBuffer: true, depthTexture });
    const lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: false };
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    this.rtGlowA = new THREE.WebGLRenderTarget(hw, hh, lin);
    this.rtGlowT = new THREE.WebGLRenderTarget(hw, hh, lin);
    this.rtGlowB = new THREE.WebGLRenderTarget(qw, qh, lin);
    this.rtGlowT2 = new THREE.WebGLRenderTarget(qw, qh, lin);
    this.rtPix = new THREE.WebGLRenderTarget(w, h, { ...near, depthBuffer: false });
  }

  // ---- (Ember Forge) the heat passes: off until the forge composite turns them on ------------------------------------

  /**
   * The heat passes (world four): after the glow, two half-res passes turn the heat mask the hot surfaces write
   * (engine/material.js HEAT_GLSL) into the hot air over them, which the forge composite's shimmer reads (tHeat).
   * shaders.js installForgeComposite calls setHeat(true); nothing else does, so every other scene renders as before.
   */
  setHeat(on) {
    if (!on) {
      if (this._heat) {
        this._heat.a.dispose();
        this._heat.b.dispose();
      }
      this._heat = null;
      return;
    }
    if (this._heat) return;
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this._heat = {
      a: null,
      b: null,
      w: 0,
      h: 0,
      mDown: mk(HEAT_DOWN_FRAG, { tNormal: { value: null }, tDepth: { value: null }, uSrc: { value: new THREE.Vector2() }, uDepthRange: { value: 1 }, uDist: { value: 300 } }),
      mSmear: mk(HEAT_SMEAR_FRAG, { tHeat: { value: null }, uSize: { value: new THREE.Vector2() }, uPPU: { value: 12 }, uDepthRange: { value: 1 }, uDist: { value: 300 }, uInvViewProj: { value: new THREE.Matrix4() }, ...FORGE_HEAT_U }),
      ms: 0,
    };
    this._allocHeat();
  }

  _allocHeat() {
    const H = this._heat;
    if (!H) return;
    const w = Math.max(1, this.low.w >> 1), h = Math.max(1, this.low.h >> 1);
    if (H.a && H.w === w && H.h === h) return;
    H.a?.dispose();
    H.b?.dispose();
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: false };
    H.a = new THREE.WebGLRenderTarget(w, h, near);
    H.b = new THREE.WebGLRenderTarget(w, h, { ...near, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    H.w = w;
    H.h = h;
  }

  _heatPass(rig, cam) {
    const H = this._heat;
    this._allocHeat();
    const { w, h } = this.low;
    const range = cam.far - cam.near;
    const d = H.mDown.uniforms;
    d.tNormal.value = this.rtScene.textures[1];
    d.tDepth.value = this.rtScene.depthTexture;
    d.uSrc.value.set(w, h);
    d.uDepthRange.value = range;
    d.uDist.value = rig.dist;
    this._pass(H.mDown, H.a);
    const s = H.mSmear.uniforms;
    s.tHeat.value = H.a.texture;
    s.uSize.value.set(H.w, H.h);
    s.uPPU.value = rig.ppu;
    s.uDepthRange.value = range;
    s.uDist.value = rig.dist;
    s.uInvViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    this._pass(H.mSmear, H.b);
  }

  _allocShadow() {
    const s = this.look.shadowSize;
    if (this.rtShadow && this.rtShadow.width === s) return;
    this.rtShadow && this.rtShadow.dispose();
    const dt = new THREE.DepthTexture(s, s, THREE.FloatType);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.rtShadow = new THREE.WebGLRenderTarget(s, s, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, depthTexture: dt, generateMipmaps: false });
    U.uShadowTexel.value.set(1 / s, 1 / s);
  }

  // ---- lights ----------------------------------------------------------------------------------

  /**
   * addLight({ pos: Vector3, radius: 4, color: '#ffb35c', intensity: 1, flicker: 0.2, night: true })
   * Returns the light; change .pos / .intensity / .on whenever you like.
   * Crypt options (Nov 8): flicker may name a kind ('candle', 'torch', 'brazier', 'lantern', 'moth', 'breath') with
   * flickerAmt (default the kind's own); priority (2 the hero you play, 1 the other two, default 0); bounds { min:
   * [x, y, z], max: [x, y, z], soft: 0.3 } (or a Box3) keeps the light in its room; seed (default random) sets the
   * flicker's phase (material.js flickerSeed(x, z) gives the one a flame instance at x, z flickers with). Priority and
   * bounds act on the setLightCap path only.
   */
  addLight(o) {
    const l = {
      pos: o.pos instanceof THREE.Vector3 ? o.pos : new THREE.Vector3(...(o.pos || [0, 0, 0])),
      radius: o.radius ?? 4,
      color: hexToLinear(o.color || '#ffb35c'),
      intensity: o.intensity ?? 1,
      flicker: o.flicker ?? 0,
      night: o.night ?? true,
      on: o.on ?? true,
      seed: o.seed ?? Math.random() * 100,
    };
    if (o.flickerAmt !== undefined) l.flickerAmt = o.flickerAmt;
    if (o.priority !== undefined) l.priority = o.priority;
    if (o.bounds) this.setLightBounds(l, o.bounds);
    this.lights.push(l);
    this._cand.push(null);
    return l;
  }
  removeLight(l) {
    const i = this.lights.indexOf(l);
    if (i >= 0) this.lights.splice(i, 1);
    if (this._slots && l._slot >= 0) {
      if (this._slots[l._slot] === l) this._slots[l._slot] = null;
      l._slot = -1;
      l._fade = 0;
    }
  }

  /**
   * Keep a light inside a box, so torchlight stops at the walls of its room: { min: [x, y, z], max: [x, y, z], soft }
   * or a THREE.Box3 (soft: how far past the box the light fades out, metres, default 0.3); null frees it. Set the box
   * a hair outside the room's inner wall faces so they stay lit. Acts on the setLightCap path only.
   * Also takes an array [x0, y0, z0, x1, y1, z1, soft?] (Crypt's layout.js roomBox() and LIGHTS[i].box).
   */
  setLightBounds(l, b) {
    if (!b) {
      l.bounds = null;
      return l;
    }
    if (Array.isArray(b)) b = { min: [b[0], b[1], b[2]], max: [b[3], b[4], b[5]], soft: b[6] };
    const v = (p) => (p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2]));
    l.bounds = { min: v(b.min), max: v(b.max), soft: b.soft ?? 0.3 };
    return l;
  }

  /**
   * The crypt's light system. Homestead never calls this and keeps its 24 nearest lights exactly as before.
   * After setLightCap(n) (1..64; the crypt uses 48) every material runs an n-light loop with light bounds, and each
   * frame the engine picks lights without allocating: those whose pool (clipped to its box) reaches the view rectangle,
   * ranked by priority (light.priority: the hero you play 2, the other two 1, the rest 0), then by how near their pool
   * comes to the view's centre. A light keeps its shader slot while shown; one that rises into the cap or drops out of
   * it while on screen fades over lightFade (0.4 s), so pools never pop. Lights that go off or leave the view go at
   * once (nothing on screen changes), lights that come into view come at once. Flicker kinds work on both paths.
   */
  setLightCap(n = 48) {
    const cap = setMaterialLightCap(n);
    this.lightCap = cap;
    if (!this._slots) this._slots = new Array(LIGHT_CAP_MAX).fill(null);
    this._lx = true;
    this._ls.snap = true;
    return cap;
  }
  /** land every light fade at once on the next frame (after a scripted cut the engine can't see) */
  snapLights() {
    this._ls.snap = true;
  }
  /** the section caps' shared look (material.js setCutCap): { ramp, lampK, lift, sunK, skyK, grain } */
  setCutCap(o) {
    setCutCap(o);
  }

  /**
   * How far the facing cut has dropped a wall whose outer side faces (outX, outZ), at the last frame's camera:
   * 0 standing .. 1 down to its stub. For what the shaders can't hide on their own: the lights, flames and particles
   * hung on a cut wall.
   */
  cutAmount(outX, outZ) {
    const d = U.uCamDir.value;
    const ax = d.x + 1e-5;
    const l = Math.hypot(ax, d.z) || 1;
    const f = -(outX * ax + outZ * d.z) / l;
    const c = U.uCut.value;
    const x = Math.min(1, Math.max(0, (f - c.y) / (c.z - c.y)));
    return c.x * x * x * (3 - 2 * x);
  }

  /**
   * The see-through bubble round the played hero, for materials made with bubble: true (columns, the reredos, the
   * bell, the arches): what stands nearer the camera than the hero, above the hero's feet, inside a circle round the
   * hero on screen is cut away with a dithered rim, and the cut shows as solid stone. target: a Vector3 at the hero's
   * feet, followed every frame (pass the hero's own pos), or null to close it (it eases shut).
   * Options: r (radius, m, 2.2), lift (the centre above the feet, 0.9), floor (the cut starts this far above the feet,
   * 0.3), margin (only what stands more than this much nearer the camera than the hero, on the ground, 0.45), rim (the dithered rim, m;
   * 0 = two art pixels), ease (seconds to open or close, 0.25; 0 = at once), open (true: above its centre the hole
   * runs up to the top of the screen as a band as wide as the circle, so nothing floats over the hero and a column in
   * front comes out as a stump; false: a round hole).
   */
  setBubble(target, o = {}) {
    const B = this._bubble || (this._bubble = { target: null, pos: new THREE.Vector3(), amt: 0, t: null, r: 2.2, lift: 0.9, floor: 0.3, margin: 0.45, rim: 0, ease: 0.25, open: true });
    B.target = target || null;
    for (const k of ['r', 'lift', 'floor', 'margin', 'rim', 'ease', 'open']) if (o[k] !== undefined) B[k] = o[k];
    return B;
  }

  _updateBubble(t, ppu) {
    const B = this._bubble;
    const dt = B.t === null ? 1 : t - B.t;
    B.t = t;
    const goal = B.target ? 1 : 0;
    if (!(B.ease > 0) || !(dt >= 0 && dt <= 0.5)) B.amt = goal;
    else B.amt += Math.max(-dt / B.ease, Math.min(dt / B.ease, goal - B.amt));
    if (B.target) B.pos.copy(B.target);
    if (B.amt <= 0) {
      U.uBubble.value.w = 0;
      U.uBubbleK.value.x = 0;
      return;
    }
    const a = B.amt * B.amt * (3 - 2 * B.amt);
    U.uBubble.value.set(B.pos.x, B.pos.y + B.lift, B.pos.z, B.r);
    U.uBubbleK.value.set(a, B.pos.y + B.floor, B.margin, B.rim > 0 ? B.rim : 2 / ppu);
    U.uBubbleO.value.x = B.open ? 1 : 0;
  }

  // the crypt's light picking (setLightCap): see there. No allocation: scratch lists live on the engine and per-light
  // state on the lights (_slot, _fade, _vis, _want, _k, _rank)
  _updateLightsX(rig, t) {
    const cap = this.lightCap;
    const lim = this.lightLimit > 0 ? Math.min(cap, this.lightLimit) : cap;
    const lights = this.lights;
    const lamps = U.uLamps.value;
    const ppu = rig.ppu;
    const hw = this.low.w / 2 / ppu;
    const hh = this.low.h / 2 / ppu;
    const c = rig._snapped;
    const R = rig.right;
    const V = rig.up;
    const rx = Math.abs(R.x), ry = Math.abs(R.y), rz = Math.abs(R.z);
    const vx = Math.abs(V.x), vy = Math.abs(V.y), vz = Math.abs(V.z);
    // fade steps follow the time since the last frame; a camera cut, a time jump or snapLights() lands them at once
    const S = this._ls;
    const dt = t - S.t;
    const jump = Math.hypot(c.x - S.cx, c.z - S.cz) > 0.25 * Math.min(hw, hh) || Math.abs(Math.log(ppu / S.ppu)) > 0.2;
    const snap = S.snap || jump || !(dt >= 0 && dt <= 0.5) || !(this.lightFade > 0);
    const step = snap ? 1 : dt / this.lightFade;
    S.t = t;
    S.cx = c.x;
    S.cz = c.z;
    S.ppu = ppu;
    S.snap = false;

    // 1. candidates: on, bright enough, and their pool (clipped to their box) reaches the view rectangle
    const cand = this._cand;
    let n = 0;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (l._slot === undefined) {
        l._slot = -1;
        l._fade = 0;
        l._vis = false;
      }
      l._was = l._vis;
      l._vis = false;
      l._want = false;
      if (!l.on) continue;
      let k = l.intensity * (l.night ? lamps : 1);
      if (k < 0.01) continue;
      // (Ember Forge, look round 1, E2) far out, small lights (lamps, lanterns) are carried by their glass's emissive
      // alone, so the cap is never the limit there: engine.farLights = { ppu, radius } (off unless a scene sets it)
      const fl = this.farLights;
      if (fl && ppu < fl.ppu && l.radius < fl.radius) {
        k *= Math.max(0, (ppu - fl.ppu + 0.6) / 0.6);
        if (k < 0.01) continue;
      }
      const f = l.flicker;
      if (typeof f === 'string') k *= flickerAt(f, t, l.seed, l.flickerAmt);
      else if (f > 0) k *= 1 - f * (0.5 + 0.5 * Math.sin(t * 13.1 + l.seed) * Math.sin(t * 7.3 + l.seed * 2.1));
      const p = l.pos;
      const r = l.radius;
      const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
      const sx = dx * R.x + dy * R.y + dz * R.z; // the light on the view plane (metres from the view's centre)
      const sy = dx * V.x + dy * V.y + dz * V.z;
      let mx = sx, my = sy, ox = r, oy = r;
      const b = l.bounds;
      if (b) {
        // its reach clipped to its box (plus the feather), as a box on the view plane
        const s = b.soft;
        const x0 = Math.max(p.x - r, b.min.x - s), x1 = Math.min(p.x + r, b.max.x + s);
        const y0 = Math.max(p.y - r, b.min.y - s), y1 = Math.min(p.y + r, b.max.y + s);
        const z0 = Math.max(p.z - r, b.min.z - s), z1 = Math.min(p.z + r, b.max.z + s);
        if (x0 > x1 || y0 > y1 || z0 > z1) continue;
        const ex = (x1 - x0) / 2, ey = (y1 - y0) / 2, ez = (z1 - z0) / 2;
        const qx = (x0 + x1) / 2 - c.x, qy = (y0 + y1) / 2 - c.y, qz = (z0 + z1) / 2 - c.z;
        mx = qx * R.x + qy * R.y + qz * R.z;
        my = qx * V.x + qy * V.y + qz * V.z;
        ox = ex * rx + ey * ry + ez * rz;
        oy = ex * vx + ey * vy + ez * vz;
      }
      if (Math.abs(mx) - ox > hw || Math.abs(my) - oy > hh) continue;
      l._k = k;
      l._vis = true;
      l._rank = (l.priority || 0) * 1e6 - Math.max(0, Math.hypot(sx, sy) - r);
      cand[n++] = l;
    }
    // 2. best first (insertion sort: stable, allocation-free, a few dozen lights)
    for (let i = 1; i < n; i++) {
      const l = cand[i];
      let j = i - 1;
      while (j >= 0 && cand[j]._rank < l._rank) {
        cand[j + 1] = cand[j];
        j--;
      }
      cand[j + 1] = l;
    }
    const want = Math.min(lim, n);
    for (let i = 0; i < want; i++) cand[i]._want = true;

    // 3. lights in a slot: freed at once when off or out of view, fading out when ranked out, fading in when wanted
    const slots = this._slots;
    for (let s = 0; s < slots.length; s++) {
      const l = slots[s];
      if (!l) continue;
      if (s >= cap || !l._vis) {
        slots[s] = null;
        l._slot = -1;
        l._fade = 0;
        continue;
      }
      if (l._want && s >= lim) {
        // (the limit came down: a light still wanted moves to a free slot under it, keeping its fade, if there is one)
        let f = 0;
        while (f < lim && slots[f]) f++;
        if (f < lim) {
          slots[f] = l;
          slots[s] = null;
          l._slot = f;
          l._fade = Math.min(1, l._fade + step);
          continue;
        }
      }
      if (l._want && s < lim) l._fade = Math.min(1, l._fade + step);
      else if ((l._fade -= step) <= 0) {
        slots[s] = null;
        l._slot = -1;
        l._fade = 0;
      }
    }
    // 4. wanted lights without a slot take a free one: at once if they just came into view or on (their pool was
    //    not on screen), else fading in. With none free they wait for one to fade out, except a light with priority,
    //    which takes the slot of the weakest light below its priority
    let free = 0;
    for (let i = 0; i < want; i++) {
      const l = cand[i];
      if (l._slot >= 0) continue;
      while (free < lim && slots[free]) free++;
      let s = free < lim ? free : -1;
      const pr = l.priority || 0;
      if (s < 0 && pr > 0) {
        let worst = Infinity;
        for (let q = 0; q < lim; q++) {
          const o = slots[q];
          if ((o.priority || 0) < pr && o._rank < worst) {
            worst = o._rank;
            s = q;
          }
        }
        if (s >= 0) {
          slots[s]._slot = -1;
          slots[s]._fade = 0;
        }
      }
      if (s < 0) continue;
      slots[s] = l;
      l._slot = s;
      l._fade = snap || !l._was ? 1 : step;
    }
    // 5. upload: a slot keeps its place in the arrays, so the shader sums lights in the same order every frame;
    //    empty slots get radius 0 (skipped at once)
    const P = U.uLightPos.value, C = U.uLightCol.value, B0 = U.uLightBoxMin.value, B1 = U.uLightBoxMax.value;
    let count = 0;
    let shown = 0;
    for (let s = 0; s < cap; s++) {
      const l = slots[s];
      if (!l) {
        P[s].set(0, -1e4, 0, 0);
        C[s].set(0, 0, 0, 0);
        B1[s].w = 0;
        continue;
      }
      const e = l._fade * l._fade * (3 - 2 * l._fade);
      P[s].set(l.pos.x, l.pos.y, l.pos.z, l.radius);
      C[s].set(l.color[0], l.color[1], l.color[2], l._k * e);
      const b = l.bounds;
      if (b) {
        B0[s].set(b.min.x, b.min.y, b.min.z, b.soft);
        B1[s].set(b.max.x, b.max.y, b.max.z, 1);
      } else B1[s].w = 0;
      count = s + 1;
      shown++;
    }
    U.uLightCount.value = count;
    this.stats.lights = shown;
    this.stats.lightsVisible = n;
  }

  _updateLights(center, viewR, t) {
    const lamps = U.uLamps.value;
    const picked = [];
    for (const l of this.lights) {
      if (!l.on) continue;
      let k = l.intensity * (l.night ? lamps : 1);
      if (k < 0.01) continue;
      if (l.flicker > 0) k *= 1 - l.flicker * (0.5 + 0.5 * Math.sin(t * 13.1 + l.seed) * Math.sin(t * 7.3 + l.seed * 2.1));
      else if (typeof l.flicker === 'string') k *= flickerAt(l.flicker, t, l.seed, l.flickerAmt);
      const d = Math.hypot(l.pos.x - center.x, l.pos.z - center.z) - l.radius;
      if (d > viewR) continue;
      picked.push({ l, k, d });
    }
    picked.sort((a, b) => a.d - b.d);
    const n = Math.min(MAX_LIGHTS, picked.length);
    for (let i = 0; i < n; i++) {
      const { l, k } = picked[i];
      U.uLightPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.radius);
      U.uLightCol.value[i].set(l.color[0], l.color[1], l.color[2], k);
    }
    U.uLightCount.value = n;
    this.stats.lights = n;
  }

  // ---- frame -----------------------------------------------------------------------------------

  _pass(material, target) {
    this._quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this._quadScene, this._quadCam);
  }

  _fitShadow(rig) {
    const cam = this.shadowCam;
    const sun = U.uSunDir.value;
    const { w, h } = this.low;
    const hw = w / 2 / rig.ppu;
    const hh = h / 2 / rig.ppu / Math.sin((rig.elevation * Math.PI) / 180);
    const R = Math.min(260, Math.hypot(hw, hh) + 4);
    const c = rig._snapped;
    cam.position.copy(c).addScaledVector(sun, 320);
    cam.up.set(0, 1, 0);
    if (Math.abs(sun.y) > 0.999) cam.up.set(0, 0, -1);
    cam.lookAt(c);
    cam.updateMatrixWorld(true);
    // snap the centre to whole shadow texels so shadows don't crawl as the camera moves
    const texel = (2 * R) / this.look.shadowSize;
    const inv = cam.matrixWorldInverse;
    const p = c.clone().applyMatrix4(inv);
    const sx = Math.round(p.x / texel) * texel - p.x;
    const sy = Math.round(p.y / texel) * texel - p.y;
    cam.left = -R + sx;
    cam.right = R + sx;
    cam.top = R + sy;
    cam.bottom = -R + sy;
    cam.near = 1;
    cam.far = 700;
    cam.updateProjectionMatrix();
    U.uShadowMatrix.value.multiplyMatrices(this._shadowBias, cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    return R;
  }

  /**
   * (Ember Forge perf, Nov 30) Shadow caster culling, opt-in: engine.shadowCull = { floor: -50 }. A caster only matters
   * when its shadow can land on something in view, so every caster's bounding sphere is swept away from the sun (along
   * -sunDir) down to y = floor (nothing in the world sits lower), grown by margin, and tested against the view's frustum; one whose swept
   * sphere misses the view entirely leaves the shadow pass for this frame (its shadow layer is off for the one render).
   * With shadowCull.ground (a grid of the lowest ground height) the sweep also stops where the sphere goes wholly
   * under the ground: past that point only rock lies along the ray, and the rock casts that shade itself.
   * Conservative: every shadow texel a visible pixel samples is drawn exactly as before. Objects with frustumCulled
   * false (bounds not trusted) and objects without geometry bounds always cast. Returns the culled objects.
   */
  _cullCasters(scene, cam) {
    const C = (this._cull ||= { fr: new THREE.Frustum(), m: new THREE.Matrix4(), s: new THREE.Sphere(), list: [], casters: null, n: -1 });
    const floor = this.shadowCull.floor ?? -60;
    const margin = this.shadowCull.margin ?? 1.5; // metres: the soft kernel's reach and the normal offset
    scene.updateMatrixWorld();
    cam.updateMatrixWorld();
    C.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    C.fr.setFromProjectionMatrix(C.m);
    const planes = C.fr.planes;
    const sun = U.uSunDir.value;
    const sy = Math.max(0.05, sun.y);
    // optional ground grid { at(x, z) -> lowest ground y near there (-Infinity off the land), step }: see test()
    const G = this.shadowCull.ground || null;
    const gMargin = this.shadowCull.groundMargin ?? 1.0;
    const gStep = G ? G.step : 1;
    const hs = Math.max(0.1, Math.hypot(sun.x, sun.z));
    const out = C.list;
    out.length = 0;
    const s = C.s;
    const test = (o) => {
      if (!o.layers.isEnabled(LAYER_SHADOW) || o.frustumCulled === false) return;
      if (!(o.isMesh || o.isPoints || o.isLine)) return;
      if (o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh) {
        if (o.boundingSphere === null) o.computeBoundingSphere();
        s.copy(o.boundingSphere);
      } else {
        const g = o.geometry;
        if (!g) return;
        if (g.boundingSphere === null) g.computeBoundingSphere();
        s.copy(g.boundingSphere);
      }
      s.applyMatrix4(o.matrixWorld);
      const rad = s.radius + margin;
      if (!(s.radius >= 0) || !isFinite(rad)) return;
      const ax = s.center.x, ay = s.center.y, az = s.center.z;
      let len = Math.min(700, Math.max(0, (ay + rad - floor) / sy));
      // with a ground grid: the shadow ends where the swept sphere goes wholly under the ground (the rock in between
      // casts that shade itself); a caster already under the ground (a tunnel's) keeps the whole ray
      if (G && len > 0) {
        const gm = G.at(ax, az);
        if (ay + rad >= gm - gMargin) {
          const dt = gStep / hs;
          for (let t = dt; t < len; t += dt) {
            if (ay - sun.y * t + rad < G.at(ax - sun.x * t, az - sun.z * t) - gMargin) {
              len = t;
              break;
            }
          }
        }
      }
      const bx = ax - sun.x * len, by = ay - sun.y * len, bz = az - sun.z * len;
      // clip the segment a..b to the frustum grown by the radius (Cyrus-Beck)
      let t0 = 0, t1 = 1;
      for (let i = 0; i < 6; i++) {
        const p = planes[i], n = p.normal;
        const da = n.x * ax + n.y * ay + n.z * az + p.constant + rad;
        const db = n.x * bx + n.y * by + n.z * bz + p.constant + rad;
        if (da < 0 && db < 0) {
          t0 = 2;
          break;
        }
        if (da < 0) t0 = Math.max(t0, da / (da - db));
        else if (db < 0) t1 = Math.min(t1, da / (da - db));
        if (t0 > t1) break;
      }
      if (t0 > t1) {
        o.layers.disable(LAYER_SHADOW);
        out.push(o);
      }
    };
    scene.traverseVisible(test);
    return out;
  }

  /** Render one frame of scene through the camera rig, with env.post settings. */
  render(scene, rig, post = {}, time = 0) {
    const t0 = performance.now();
    const r = this.renderer;
    const L = this.look;
    const { w, h } = this.low;
    rig.apply(w, h, this.margin);
    const cam = rig.camera;

    U.uTime.value = time;
    U.uPPU.value = rig.ppu;
    U.uPixOrigin.value.copy(rig.pixOrigin);
    U.uCamDir.value.copy(rig.forward);

    const viewR = Math.hypot(w / rig.ppu, h / rig.ppu / Math.sin((rig.elevation * Math.PI) / 180)) * 0.6;
    if (this._lx) this._updateLightsX(rig, time);
    else this._updateLights(rig._snapped, viewR, time);
    if (this._bubble) this._updateBubble(time, rig.ppu);

    // 1. shadows
    this._allocShadow();
    if (L.shadowSize > 0) {
      this._fitShadow(rig);
      U.uPass.value = 1;
      // never sample the depth texture we are drawing into
      U.uShadowMap.value = this._dummy;
      r.setRenderTarget(this.rtShadow);
      r.setClearColor(0x000000, 1);
      r.clear(true, true, false);
      const culled = this.shadowCull ? this._cullCasters(scene, cam) : null;
      r.render(scene, this.shadowCam);
      if (culled) for (const o of culled) o.layers.enable(LAYER_SHADOW);
      this.stats.shadowCalls = r.info.render.calls;
      this.stats.shadowTris = r.info.render.triangles;
      this.stats.shadowCulled = culled ? culled.length : 0;
      U.uPass.value = 0;
      U.uShadowMap.value = this.rtShadow.depthTexture;
      U.uShadowOn.value = 1;
    } else U.uShadowOn.value = 0;

    // 2. world
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(scene, cam);
    this.stats.calls = r.info.render.calls;
    this.stats.tris = r.info.render.triangles;

    // 3. glow
    this.mGlow.uniforms.tColor.value = this.rtScene.textures[0];
    this.mGlow.uniforms.uSrc.value.set(w, h);
    this._pass(this.mGlow, this.rtGlowA);
    const blur = (src, tmp, sw, sh) => {
      this.mBlur.uniforms.uSize.value.set(sw, sh);
      this.mBlur.uniforms.tSrc.value = src.texture;
      this.mBlur.uniforms.uDir.value.set(1, 0);
      this._pass(this.mBlur, tmp);
      this.mBlur.uniforms.tSrc.value = tmp.texture;
      this.mBlur.uniforms.uDir.value.set(0, 1);
      this._pass(this.mBlur, src);
    };
    blur(this.rtGlowA, this.rtGlowT, this.rtGlowA.width, this.rtGlowA.height);
    this.mDown.uniforms.tSrc.value = this.rtGlowA.texture;
    this.mDown.uniforms.uSize.value.set(this.rtGlowB.width, this.rtGlowB.height);
    this._pass(this.mDown, this.rtGlowB);
    blur(this.rtGlowB, this.rtGlowT2, this.rtGlowB.width, this.rtGlowB.height);

    // 3b. (Ember Forge) the heat passes, only while the forge composite is on
    const cu = this.mComposite.uniforms;
    if (this._heat) {
      this._heatPass(rig, cam);
      if (cu.tHeat) cu.tHeat.value = this._heat.b.texture;
    }
    if (cu.viewMatrixF) cu.viewMatrixF.value.copy(cam.matrixWorldInverse);

    // 4. composite
    cu.tColor.value = this.rtScene.textures[0];
    cu.tNormal.value = this.rtScene.textures[1];
    cu.tDepth.value = this.rtScene.depthTexture;
    cu.tGlowA.value = this.rtGlowA.texture;
    cu.tGlowB.value = this.rtGlowB.texture;
    cu.uRes.value.set(w, h);
    cu.uPixOrigin.value.copy(rig.pixOrigin);
    cu.uDepthRange.value = cam.far - cam.near;
    cu.uEdgeWorld.value = L.edgeWorld;
    cu.uOutline.value = L.outline * (post.ink ?? 1);
    cu.uOutlineMul.value.set(...L.outlineMul);
    cu.uInkFloor.value.set(...L.inkFloor);
    cu.uOutlineSoft.value.set(...L.outlineSoft);
    // the key light in view space, for the light-aware outlines
    cu.uSunView.value.copy(U.uSunDir.value).transformDirection(cam.matrixWorldInverse);
    cu.uHighlight.value = L.highlight;
    cu.uGlow.value = L.glow;
    const gs = L.glowSteps;
    if (gs) cu.uGlowQ.value.set(gs[0], gs[1], gs[2], gs[3]);
    else cu.uGlowQ.value.set(0, 0, 0, 0);
    cu.uTime.value = time;
    if (post.skyTop) cu.uSkyTop.value.copy(post.skyTop);
    if (post.skyMid) cu.uSkyMid.value.copy(post.skyMid);
    if (post.skyBottom) cu.uSkyBottom.value.copy(post.skyBottom);
    cu.uStars.value = post.stars ?? 0;
    if (post.fogColor) cu.uFogColor.value.copy(post.fogColor);
    cu.uFog.value = post.fog ?? 0;
    // fog grows with distance from the camera's focus plane, in metres along the view
    cu.uFogNear.value = rig.dist - 20;
    cu.uFogFar.value = rig.dist + 160;
    cu.uFogStep.value.set(...L.fogSteps);
    cu.uVeil.value = post.veil ?? 0;
    cu.uMist.value = post.mist ?? 0;
    cu.uMistHeight.value = post.mistHeight ?? 4;
    cu.uMistRamp.value.set(L.mistRamp[0], L.mistRamp[1]);
    cu.uMistCap.value = L.mistCap / L.fogSteps[0];
    cu.uWaterFog.value = L.waterFog;
    cu.uWaterMist.value = L.waterMist;
    cu.uInvViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    cu.uFlash.value = post.flash ?? 0;
    cu.uContrast.value = L.contrast;
    cu.uSaturation.value = L.saturation * (post.saturation ?? 1);
    if (post.grade) cu.uGrade.value.copy(post.grade);
    const T = L.tone;
    cu.uTone.value.set(T.toe, post.knee ?? T.shoulder, T.range, T.amount);
    cu.uToeColor.value.copy(post.toe || this._toeDefault);
    cu.uVignette.value = L.vignette;
    cu.uLevels.value = L.levels;
    cu.uDither.value = L.dither;
    cu.uMoon.value = post.moon ?? 0;
    if (post.moonPos) cu.uMoonPos.value.copy(post.moonPos);
    this._pass(this.mComposite, this.rtPix);

    // 5. upscale to the canvas
    const uu = this.mUpscale.uniforms;
    uu.tPix.value = this.rtPix.texture;
    uu.uPixel.value = this.out.ps;
    uu.uShift.value.copy(rig.shift);
    uu.uLow.value.set(w, h);
    r.setRenderTarget(null);
    r.setViewport(0, 0, this.out.w, this.out.h);
    this._pass(this.mUpscale, null);
    this.stats.ms = performance.now() - t0;
  }

  // ---- helpers for the HUD and clicking ---------------------------------------------------------

  /**
   * World point -> CSS pixel (top-left origin) on the canvas: { x, y, z } (z = NDC depth).
   * Pass `out` (any object) to have it filled and returned instead: then nothing is allocated, so it
   * is safe to call every frame. p can be a Vector3 or any { x, y, z }.
   */
  project(p, rig, out) {
    const v = this._projV.set(p.x, p.y, p.z).project(rig.camera);
    const lx = (v.x * 0.5 + 0.5) * this.low.w - rig.shift.x;
    const ly = (v.y * 0.5 + 0.5) * this.low.h - rig.shift.y;
    const k = this.out.ps * (this.out.cssW / this.out.w);
    const o = out || {};
    o.x = lx * k;
    o.y = this.out.cssH - ly * k;
    o.z = v.z;
    return o;
  }

  /** CSS pixel -> world ray. */
  ray(cssX, cssY, rig) {
    const k = this.out.ps * (this.out.cssW / this.out.w);
    const lx = cssX / k + rig.shift.x;
    const ly = (this.out.cssH - cssY) / k + rig.shift.y;
    const ndc = new THREE.Vector2((lx / this.low.w) * 2 - 1, (ly / this.low.h) * 2 - 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, rig.camera);
    return rc;
  }
}
