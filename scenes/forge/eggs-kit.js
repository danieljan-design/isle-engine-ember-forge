import * as THREE from 'three';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { Particles } from '../../engine/particles.js';
import { Builder, vary, at } from '../../engine/geo.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { hash2, clamp, smoothstep } from '../../engine/noise.js';

// The Easter eggs' shared kit (scenes/forge/eggs*.js, docs/forge/eggs.md): ramps (`feggs.*`), materials, a builder
// that writes per-vertex tone and blend, the immediate-mode effects (glowing sparks, lit drops, soft dithered puffs:
// every one of them written fresh each frame from a moment's own clock, so any moment can be scrubbed to any second
// and a capture repeats exactly), the found list (localStorage 'isle.forge.eggs'), the smith's helpers and
// interactables. Copied from Homestead's eggs-kit.js where the island's was right, changed for the forge.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export { clamp, smoothstep };
export const ease = (t) => {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
};
export const easeOut = (t) => {
  const u = clamp(t);
  return 1 - (1 - u) * (1 - u);
};
/** 0 before a, 1 after b, eased between */
export const step = (a, b, t) => ease((t - a) / (b - a));
/** a bump: up over a..b, held to c, down over c..d */
export const bump = (a, b, c, d, t) => (t <= a || t >= d ? 0 : t < b ? ease((t - a) / (b - a)) : t <= c ? 1 : ease((d - t) / (d - c)));
/** a damped wobble after time 0 (amplitude 1 at 0, decaying), frequency f Hz, damping k */
export const wobble = (t, f = 3, k = 4) => (t < 0 ? 0 : Math.sin(t * f * TAU) * Math.exp(-t * k));
/** stable random 0..1 from integers */
export const rnd = (i, j = 0, s = 0) => hash2(i | 0, j | 0, (s | 0) + 9127);

// ---- ramps ----------------------------------------------------------------------------------------------------
let rampsDone = false;
export function defineEggRamps() {
  if (rampsDone) return;
  rampsDone = true;
  // cast iron (the duck, the lantern's frame): dark violet-grey, never black; and iron hot where it meets the lava
  defineRamp('feggs.iron', ['#141218', '#1d1a22', '#28242e', '#34303b', '#433e4b', '#58525f', '#716b79']);
  defineRamp('feggs.hot', ['#3a0f0a', '#6b1d0c', '#a2330f', '#d45618', '#f3842a', '#ffb24e']);
  defineRamp('feggs.brass', ['#2a1d0d', '#43300f', '#624616', '#835f20', '#a17a2e', '#bb9443', '#cfab5c']);
  // wood: dark smoked timber (posts, the bench, the bucket) and a pale peeled stick
  defineRamp('feggs.wood', ['#1b1312', '#2a1c16', '#3b2a1f', '#4e3828', '#624733', '#76573f']);
  defineRamp('feggs.twig', ['#2a2015', '#463521', '#66512f', '#8a7140', '#a88d55', '#bba36a']);
  // the marshmallow: soft cream, toasting to a golden brown (the blend runs it from one to the other)
  defineRamp('feggs.mallow', ['#6a5e52', '#9a8c7c', '#c2b6a4', '#dcd3c3', '#ece6da']);
  defineRamp('feggs.toast', ['#3a1e0c', '#6a3814', '#9a5a1e', '#c4842e', '#e0aa4a', '#f0c870']);
  defineRamp('feggs.bag', ['#3a3026', '#5a4a3a', '#7a6852', '#9a876c', '#b6a487']);
  // the Monastery's snow (the core snow ramp is ash here), coal, a carrot
  defineRamp('feggs.snow', ['#3d4659', '#56637a', '#77859c', '#9eaabd', '#c0cad7', '#d8dde5']);
  defineRamp('feggs.coal', ['#141216', '#1c1a1f', '#25222a', '#2f2b34']);
  // (look round 1, EG1) the hammer crater's lit rim: broken pale rock round the dent's edge
  defineRamp('feggs.rim', ['#3a3236', '#4a4145', '#5c5256', '#6e6467', '#807679', '#92888a']);
  defineRamp('feggs.carrot', ['#4a1c0c', '#7a2e10', '#b04a16', '#d86a20', '#f08c34']);
  // the mountaineer's scarf (mon.hero.cream / mon.hero.teal, copied)
  defineRamp('feggs.cream', ['#4f4a46', '#7a7268', '#a39886', '#c6b9a1', '#ddd1b8', '#ebe2cc']);
  defineRamp('feggs.teal', ['#0f2b2c', '#174442', '#215e5a', '#2e7972', '#43958a', '#62ae9f']);
  // meltwater on the dark rock
  defineRamp('feggs.puddle', ['#121a20', '#18242c', '#203038', '#2a3d45', '#385058']);
  // the sauna towel: off-white with a faded red stripe
  defineRamp('feggs.towel', ['#4a4644', '#77716a', '#a29a8e', '#c7bfb1', '#ddd6c8', '#ebe5d9']);
  defineRamp('feggs.stripe', ['#3a1414', '#5c1e1c', '#842a26', '#a63a30', '#c25040']);
  // the yeti's fur (the Monastery's yetiFur / yetiDeep, copied) and his turnip (life-turnips.js, copied)
  defineRamp('feggs.fur', ['#3b3840', '#4c4850', '#605a61', '#787177', '#928a8c', '#aca4a1', '#c4bdb4', '#d8d2c6']);
  defineRamp('feggs.furDeep', ['#28252c', '#34303a', '#423d47', '#514b55', '#615a63', '#716a71']);
  defineRamp('feggs.turnip', ['#2c1a2b', '#462644', '#62385c', '#835474', '#a37d93', '#c0a9b2', '#d8cbc8']);
  defineRamp('feggs.leaf', ['#16211c', '#1f2f26', '#2a3f31', '#374f3c', '#466049', '#587157']);
  defineRamp('feggs.rope', ['#2e2418', '#4a3a26', '#6a5636', '#8a7349', '#a28c5e']);
  defineRamp('feggs.sock', ['#2e1a14', '#4a2a1e', '#6a3c28', '#8a5034', '#a46642']);
  // lantern glass (amber) and the warm glow in the hammer's dent
  defineRamp('feggs.glass', ['#2a1c14', '#45301c', '#6e4c25', '#9c6e33', '#c79448', '#e3b766']);
  defineRamp('feggs.ember', ['#1a0e0c', '#2e120c', '#52190c', '#86280e', '#b83f14', '#e46a1f']);
  // the hut's door step and the bench: dark basalt slab
  defineRamp('feggs.stone', ['#19151c', '#221d25', '#2b252f', '#36303a', '#423b46', '#4f4753']);
}

// ---- materials ------------------------------------------------------------------------------------------------
const SOLID = { grain: 0.32, sunK: 0.55, skyK: 0.22, outline: 1 };
let mats = null;
export function eggMats() {
  if (mats) return mats;
  defineEggRamps();
  const V = (o) => makeVaryingMaterial({ ...SOLID, ...o });
  mats = {
    // iron + hot iron (the duck's waterline), brass + wood
    iron: V({ ramp: 'feggs.iron', ramp2: 'feggs.hot', grain: 0.22, sunK: 0.62, skyK: 0.26, snow: 0, lift: 0.04 }),
    brass: V({ ramp: 'feggs.brass', ramp2: 'feggs.wood', grain: 0.22, sunK: 0.62 }),
    wood: V({ ramp: 'feggs.wood', ramp2: 'feggs.twig', grain: 0.4, pattern: 'streaks', patternSize: [0.2, 0.7], patternAmt: 0.25 }),
    // snow + coal, carrot + twig, scarf cream + teal (no ash cover on the snowman: he is the snow)
    snow: V({ ramp: 'feggs.snow', ramp2: 'feggs.coal', grain: 0.2, sunK: 0.5, skyK: 0.34, wrap: 0.2, snow: 0, wet: 0, lift: 0.04, outline: 0.9 }),
    carrot: V({ ramp: 'feggs.carrot', ramp2: 'feggs.twig', grain: 0.25, snow: 0, outline: 0.85 }),
    scarf: V({ ramp: 'feggs.cream', ramp2: 'feggs.teal', grain: 0.3, snow: 0, outline: 0.8, wrap: 0.15 }),
    // towel + stripe, fur + deep fur, turnip + leaf, rope + sock
    towel: V({ ramp: 'feggs.towel', ramp2: 'feggs.stripe', grain: 0.3, snow: 0, outline: 0.75, wrap: 0.2, lift: 0.03 }),
    fur: V({ ramp: 'feggs.fur', ramp2: 'feggs.furDeep', grain: 0.18, speckle: 0.38, sunK: 0.62, skyK: 0.2, wrap: 0.1, outline: 0.8, snow: 0, lift: 0.03 }),
    turnip: V({ ramp: 'feggs.turnip', ramp2: 'feggs.leaf', grain: 0.25, outline: 0.85, snow: 0 }),
    rope: V({ ramp: 'feggs.rope', ramp2: 'feggs.sock', grain: 0.35, outline: 0.8, snow: 0 }),
    stone: V({ ramp: 'feggs.stone', ramp2: 'feggs.wood', grain: 0.45, mottle: 0.3, mottleScale: 3, outline: 0.7 }),
    bag: V({ ramp: 'feggs.bag', ramp2: 'feggs.mallow', grain: 0.4, outline: 0.8, snow: 0 }),
    // a flat dark wet patch (meltwater, drips under the mitten): no outline, a faint sheen
    puddle: makeMaterial({ ramp: 'feggs.puddle', grain: 0.12, mottle: 0.25, mottleScale: 4, speckle: 0, sunK: 0.3, skyK: 0.55, wrap: 0.5, outline: 0, snow: 0, wet: 0, lift: 0.06, shadowRecv: 0.6 }),
  };
  return mats;
}

/** a material of its own (its uniforms can be driven without touching any other): o.eggId keeps it apart */
export function ownMaterial(o, varying = true) {
  defineEggRamps();
  return varying ? makeVaryingMaterial({ ...SOLID, ...o }) : makeMaterial({ ...SOLID, ...o });
}

/** a Builder whose geometry carries per-vertex tone and blend (for the varying materials) */
export class EBuilder extends Builder {
  add(geom, material, matrix = null, light = 0, blend = 0) {
    let g = geom;
    if (material?.vertexColors) {
      if (geom.attributes.color) {
        g = geom.index ? geom.toNonIndexed() : geom.clone();
        if (light) {
          const c = g.attributes.color;
          for (let i = 0; i < c.count; i++) c.setX(i, c.getX(i) + light);
        }
      } else g = vary(geom.index ? geom.toNonIndexed() : geom.clone(), light, blend);
    }
    return super.add(g, material, matrix);
  }
  make(name, { castShadow = true } = {}) {
    return this.build({ name, castShadow });
  }
}

/** shading per vertex: light(x, y, z) and blend(x, y, z) written into a non-indexed copy's colour */
export function shade(geom, light = 0, blend = 0) {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    c[i * 3] = 0.5 + (typeof light === 'function' ? light(x, y, z) : light);
    c[i * 3 + 1] = typeof blend === 'function' ? blend(x, y, z) : blend;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export function setShadow(o, on) {
  o.traverse((m) => {
    if (m.isMesh || m.isInstancedMesh) {
      if (on) m.layers.enable(LAYER_SHADOW);
      else m.layers.disable(LAYER_SHADOW);
    }
  });
}

/** an ellipsoid at (x, y, z) */
export const ell = (rx, ry, rz, x = 0, y = 0, z = 0, ws = 10, hs = 7) => new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z);

/** count the triangles and meshes under o (visible ones) */
export function countTris(o) {
  let tris = 0, calls = 0;
  o.traverse((m) => {
    if (!m.isMesh || !m.visible) return;
    let p = m;
    while (p) {
      if (!p.visible) return;
      p = p.parent;
    }
    calls++;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { tris: Math.round(tris), calls };
}

// ---- colours ------------------------------------------------------------------------------------------------------
const colCache = new Map();
export function lin(hex) {
  let c = colCache.get(hex);
  if (!c) {
    c = hexToLinear(hex);
    colCache.set(hex, c);
  }
  return c;
}

// ---- immediate-mode effects -----------------------------------------------------------------------------------
// The puffs: the Monastery's steam puff (scenes/monastery/water-steam.js, copied and cut down): a soft lumpy dot
// sized in metres, three zones (a lit crescent towards the key light, a body, the shade side), a world-locked dither
// for its coverage, so a puff thins out through 75, 50 and 25 % instead of popping off. Colour per puff: tone (0
// light .. 1 the shade tones, plus the seed in the fraction), coverage, and a warm tint (0..1: steam lit by lava).
const PUFF_VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
out vec3 vData;
out float vN;
uniform float uScale;
void main() {
  vData = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  vN = clamp(floor(aSize * uScale + 0.5), 1.0, 48.0);
  gl_PointSize = vN;
}
`;
const PUFF_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
in vec3 vData;
in float vN;
uniform vec3 uLight;
uniform vec3 uBody;
uniform vec3 uShade;
uniform vec3 uWarm;
uniform vec3 uSmoke;
uniform vec2 uPixOrigin;
uniform float uPass;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float n = vN;
  vec2 px = floor(gl_PointCoord * n);
  float tf = floor(vData.x + 0.001);
  float seed = (vData.x - tf) / 0.49;
  vec2 q = (px + 0.5) / n - 0.5;
  q.y *= 1.2;
  float a = atan(q.y, q.x);
  float lump = 0.36 + 0.14 * sin(a * 3.0 + seed * 31.0) + 0.07 * sin(a * 5.0 + seed * 17.0);
  float rr = length(q);
  if (n > 3.5 && rr > lump) discard;
  if (n > 2.5 && n < 3.5 && abs(px.x - 1.0) > 0.5 && abs(px.y - 1.0) > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float cov = vData.y * (n > 5.5 ? mix(1.0, 0.5, step(lump * 0.72, rr)) : 1.0);
  if (bayer4(pix) >= cov) discard;
  float dl = dot(q, vec2(-0.6, -0.8)) / max(lump, 0.2);
  float zone = 1.0;
  if (n > 3.5) zone = dl > 0.38 && rr > lump * 0.5 ? 0.0 : dl < -0.1 ? 2.0 : 1.0;
  else if (n > 2.5) zone = dl < 0.0 ? 2.0 : 1.0;
  if (tf > 0.5 && tf < 1.5) zone = max(zone, 1.0);
  vec3 c = zone < 0.5 ? uLight : zone < 1.5 ? uBody : uShade;
  // tf 2: smoke (grey-brown, darker)
  if (tf > 1.5) c = mix(uSmoke, uSmoke * 0.7, step(1.5, zone));
  c = mix(c, uWarm * (1.0 - 0.25 * zone), vData.z);
  oColor = vec4(c, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const PUFF_PAL = {
  day: { light: [0.86, 0.87, 0.88], body: [0.71, 0.72, 0.76], shade: [0.5, 0.5, 0.58], warm: [0.95, 0.62, 0.42], smoke: [0.36, 0.33, 0.33] },
  night: { light: [0.42, 0.4, 0.44], body: [0.34, 0.32, 0.37], shade: [0.25, 0.24, 0.29], warm: [0.86, 0.42, 0.24], smoke: [0.17, 0.15, 0.17] },
};

/**
 * Every effect the eggs draw, written fresh each frame (immediate mode): call begin(), then spark / drop / puff for
 * whatever is alive now, then end(). Nothing here keeps state, so a moment scrubbed to any second draws the same.
 *   spark(x, y, z, size, shape, hex | linear, glow)   glowing, unlit (sparks, flames, glints, the ghost's dots)
 *   drop(x, y, z, size, shape, hex | linear)           lit by the hour (water drops, crumbs, dust)
 *   puff(x, y, z, size (m), kind 0 steam | 1 dim steam | 2 smoke, cov 0..1, seed 0..1, warm 0..1)
 */
export class Fx {
  constructor(scene) {
    this.glow = new Particles({ capacity: 1400, lit: 0, name: 'eggs:glow' });
    this.lit = new Particles({ capacity: 500, lit: 1, name: 'eggs:lit' });
    this.puffs = new Particles({ capacity: 360, lit: 0, name: 'eggs:puffs' });
    this.uni = {
      uScale: { value: 13 },
      uLight: { value: new THREE.Vector3() },
      uBody: { value: new THREE.Vector3() },
      uShade: { value: new THREE.Vector3() },
      uWarm: { value: new THREE.Vector3() },
      uSmoke: { value: new THREE.Vector3() },
      uPixOrigin: U.uPixOrigin,
      uPass: U.uPass,
    };
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, uniforms: this.uni });
    mat.name = 'eggs:puffs';
    this.puffs.material.dispose();
    this.puffs.material = mat;
    this.puffs.points.material = mat;
    scene.add(this.glow.points, this.lit.points, this.puffs.points);
    this.ng = this.nl = this.np = 0;
    this._v = new THREE.Vector3();
  }
  begin() {
    this.ng = this.nl = this.np = 0;
  }
  spark(x, y, z, size, shape, col, glow = 1) {
    if (this.ng >= this.glow.capacity) return;
    const c = typeof col === 'string' ? lin(col) : col;
    this.glow.write(this.ng++, x, y, z, size, shape, c[0], c[1], c[2], glow);
  }
  drop(x, y, z, size, shape, col) {
    if (this.nl >= this.lit.capacity) return;
    const c = typeof col === 'string' ? lin(col) : col;
    this.lit.write(this.nl++, x, y, z, size, shape, c[0], c[1], c[2], 0);
  }
  puff(x, y, z, size, kind = 0, cov = 1, seed = 0, warm = 0) {
    if (this.np >= this.puffs.capacity || cov <= 0.02 || size <= 0) return;
    this.puffs.write(this.np++, x, y, z, size, 0, kind + (seed % 1) * 0.49, clamp(cov), clamp(warm), 0);
  }
  end() {
    this.glow.setCount(this.ng);
    this.lit.setCount(this.nl);
    this.puffs.setCount(this.np);
  }
  /** the puffs' colours for the hour and weather (call once a frame) */
  tint(night) {
    const grey = U.uWeatherGrey.value, dark = U.uWeatherDark.value;
    const keys = ['light', 'body', 'shade', 'warm', 'smoke'];
    const names = ['uLight', 'uBody', 'uShade', 'uWarm', 'uSmoke'];
    for (let k = 0; k < keys.length; k++) {
      const a = PUFF_PAL.day[keys[k]], b = PUFF_PAL.night[keys[k]];
      const o = this._v;
      for (let j = 0; j < 3; j++) o.setComponent(j, a[j] + (b[j] - a[j]) * night);
      if (k < 3) {
        const l = (o.x + o.y + o.z) / 3;
        o.lerp(new THREE.Vector3(l, l, l), Math.min(1, grey * 0.6)).multiplyScalar(0.65 + 0.35 * dark);
      }
      this.uni[names[k]].value.set(toLin(o.x), toLin(o.y), toLin(o.z));
    }
    this.uni.uScale.value = U.uPPU.value;
  }
}

// ---- the kit --------------------------------------------------------------------------------------------------
const STORE = 'isle.forge.eggs';

export function makeKit(ctx) {
  const { engine, rig, env, world, scene, layout: L, params } = ctx;
  const modules = ctx.modules || {};
  const fx = new Fx(scene);
  const M = eggMats();
  const tmpP = { x: 0, y: 0, z: 0 };
  const _v = new THREE.Vector3();
  // ?eggs=none starts with nothing found and saves nothing; ?eggs=all with all twelve found (stills, captures)
  const mode = params?.get?.('eggs') || null;
  let saved = [];
  if (mode !== 'none' && mode !== 'all') {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || '[]');
      saved = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      saved = [];
    }
  }
  const save = () => {
    if (mode === 'none' || mode === 'all') return;
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch {
      // private mode or storage full: the counter just won't survive a reload
    }
  };
  const its = [];
  const K = {
    ctx, engine, rig, env, world, scene, L, modules, fx, M, mode,
    t: 0,
    /** the smith (the characters module's hero) or null */
    get smith() {
      return modules.characters?.smith || null;
    },
    get controls() {
      return modules.characters?.controls || ctx.app?.controls || null;
    },
    /** the smith when you play him (null in the free camera) */
    get actor() {
      const a = world.actor;
      return a && a.pos ? a : null;
    },
    hour: () => env.hour,
    /** the clock's night (the lava and the town carry the light) */
    isNight: () => env.hour >= 20 || env.hour < 5,
    night: () => clamp(1 - smoothstep(5.0, 6.6, env.hour) + smoothstep(18.6, 20.2, env.hour)),
    stormy: () => env.stormy ?? env.weights?.storm ?? 0,
    ground: (x, z) => (modules.terrain?.heightAt ? modules.terrain.heightAt(x, z) : L.height(x, z)),
    stand: (x, z) => world.standHeight(x, z),

    found(id) {
      if (!world.findEgg(id)) return false;
      if (!saved.includes(id)) saved.push(id);
      save();
      return true;
    },
    isFound: (id) => !!world.eggs.get(id)?.found,
    restore(ids) {
      const list = mode === 'all' ? [...world.eggs.keys()] : ids || saved;
      for (const id of list) {
        const e = world.eggs.get(id);
        if (e) e.found = true;
      }
    },
    resetSaved() {
      saved = [];
      save();
      for (const e of world.eggs.values()) e.found = false;
    },
    savedList: () => saved.slice(),

    /** world event 'eggs' { id, kind, x, y, z } for the sound module (kind: squeak, roast, fire, puff, drip, plop...) */
    emit(id, kind, p, extra) {
      world.emit('eggs', { id, kind, x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0, source: 'eggs', ...(extra || {}) });
    },
    /** is (x, z) roughly in the camera's view (margin metres) */
    inView(x, z, margin = 4) {
      const r = (900 / Math.max(2, rig.ppu)) * 0.5 + margin;
      return Math.abs(x - rig.target.x) < r * 1.3 && Math.abs(z - rig.target.z) < r * 1.3;
    },
    /** is the point on screen (inside the central fx, fy share of the canvas) */
    onScreen(p, fx2 = 1, fy2 = 1) {
      const s = engine.project(p, rig, tmpP);
      if (!(s.z > -1 && s.z < 1)) return false;
      const W = engine.out.cssW, H = engine.out.cssH;
      return Math.abs(s.x - W / 2) < (W / 2) * fx2 && Math.abs(s.y - H / 2) < (H / 2) * fy2;
    },
    /** ground distance from the played smith to (x, z); Infinity in the free camera */
    near(x, z) {
      const a = K.actor;
      return a ? Math.hypot(a.pos.x - x, a.pos.z - z) : Infinity;
    },
    /** the smith is the one acting (E pressed by him, not a click in the free camera) */
    isSmith: (actor) => !!actor && actor.kind === 'smith',
    /** the smith turns to (x, z) and plays an action (optional chaining all the way: a missing hook does nothing) */
    act(name, opts = {}, face = null) {
      const s = K.smith;
      if (!s) return false;
      if (face) s.face?.(face.x, face.z);
      try {
        return s.act?.(name, opts) ?? false;
      } catch (e) {
        console.error(`[eggs] smith.act('${name}') failed:`, e);
        return false;
      }
    },
    /**
     * a free spot to stand near: the first of `cands` ([{ x, z }]) that is walkable, level with `ref` (within 0.45 m),
     * clear of colliders, pools and lava; else the nearest such spot on rings round ref
     */
    standNear(cands, ref, refY = null) {
      const ry = refY ?? world.standHeight(ref.x, ref.z);
      const ok = (x, z) => {
        if (!world.walkable(x, z)) return false;
        if (Math.abs(world.standHeight(x, z) - ry) > 0.45) return false;
        if (L.lavaAt?.(x, z) !== null && L.lavaAt?.(x, z) !== undefined) return false;
        if (L.poolAt && L.poolAt(x, z).d < 0.25) return false;
        for (const c of world.colliders) {
          if (c.enabled === false) continue;
          if (c.r !== undefined) {
            if (Math.hypot(x - c.x, z - c.z) < c.r + 0.35) return false;
          } else {
            const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
            const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
            if (Math.abs(lx) < c.hw + 0.35 && Math.abs(lz) < c.hd + 0.35) return false;
          }
        }
        return true;
      };
      for (const c of cands || []) if (c && ok(c.x, c.z)) return { x: c.x, z: c.z };
      // beside it on screen first (left, right), then in front, then behind (az 45: screen right is +x -z)
      const az = rig.azimuth * DEG;
      const RX = Math.cos(az), RZ = -Math.sin(az), FX = Math.sin(az), FZ = Math.cos(az);
      const dirs = [[-1, 0.3], [1, 0.3], [-0.7, 0.8], [0.7, 0.8], [-1, -0.4], [1, -0.4], [0, 1], [0, -1]];
      for (let r = 0.9; r < 3.2; r += 0.35) for (const [u, v] of dirs) {
        const l = Math.hypot(u, v);
        const x = ref.x + ((RX * u + FX * v) / l) * r, z = ref.z + ((RZ * u + FZ * v) / l) * r;
        if (ok(x, z)) return { x, z };
      }
      return cands?.[0] || { x: ref.x, z: ref.z };
    },
    /** hide flora's ground cover (tufts, ferns, lilies) within r of (x, z): an egg's props stand clear of it */
    clearAround(x, z, r) {
      try {
        modules.flora?.clearGround?.((px, pz) => Math.hypot(px - x, pz - z) < r);
      } catch {
        // flora's own business; nothing to clear
      }
    },
    /** an interactable: { id, pos, r, label, icon, when(), onUse(actor) }; enabled only while when() says so */
    interact(o) {
      const it = world.addInteractable({
        id: o.id,
        pos: o.pos,
        r: o.r ?? 0.6,
        label: o.label || 'Look',
        icon: o.icon || 'hand',
        promptH: o.promptH,
        promptY: o.promptY,
        selfGesture: true,
        onInteract(actor) {
          if (o.when && !o.when()) return;
          o.onUse?.(actor);
        },
      });
      it._eggs = { when: o.when || null };
      its.push(it);
      return it;
    },
    /** a point light that starts off */
    light(o) {
      return engine.addLight({ radius: 2.5, color: '#ffc46a', intensity: 1, flicker: 0, night: false, on: false, ...o, pos: o.pos instanceof THREE.Vector3 ? o.pos : new THREE.Vector3(...(o.pos || [0, -50, 0])) });
    },
    tick(dt) {
      K.t += dt;
      for (const it of its) it.enabled = it._eggs.when ? !!it._eggs.when() : true;
    },
    v: _v,
  };
  return K;
}

/** world point on a local frame: origin o, yaw theta (three.js rotation.y) */
export function framePoint(o, theta, lx, ly, lz, out = new THREE.Vector3()) {
  const c = Math.cos(theta), s = Math.sin(theta);
  return out.set(o.x + lx * c + lz * s, o.y + ly, o.z - lx * s + lz * c);
}

export { at, U };
