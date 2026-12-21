import * as THREE from 'three';
import { makeMaterial, U } from '../../engine/material.js';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { prim as homePrim, PartSet, RigDef, Pose as PartPose, Dots, PoolShadows, Conditions as HomeConditions, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob } from '../homestead/life-kit.js';
import { hornGeometry, Track, inView } from '../monastery/life-kit.js';

// Ember Forge's wildlife kit (life-*.js). Built on the island's life kit (scenes/homestead/life-kit.js) and the
// Monastery's (scenes/monastery/life-kit.js), both imported read only: the instanced part sets (PartSet, RigDef and
// its Pose), the pixel dots, the ground pools, the horn tube and the polyline Track. What is the forge's own lives
// here: the ramps (forge.life.*), the part-set bank with its own ramp pairs and glowing materials, the hour and
// weather gates (the fire blizzard, dusk, the moths' hours), the sparks (one glowing particle set for the module),
// the smith watch (his position, speed, his slam and his blow on the ember pot) and the lava helpers.

export { PartSet, RigDef, PartPose, Dots, PoolShadows, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob, Track, inView };
export const lin = (hex) => hexToLinear(hex);
export const sstep = (a, b, v) => smooth((v - a) / (b - a));

// ---------------------------------------------------------------------------------------------
// ramps (dark and cool to light and warm). Only forge.life.* names. Black is never pure black here: the darkest
// basalt is about #15111a with a violet-blue shade (DESIGN section 11)

const R = (name, tones) => defineRamp(`forge.life.${name}`, tones);
export const RAMP = (name) => `forge.life.${name}`;
let rampsDone = false;
export function defineForgeLifeRamps() {
  if (rampsDone) return;
  rampsDone = true;
  // the salamanders: a soft violet-black hide with a faint sheen on the lit top
  // (look round 4, R4-C1) the top four tones a step lighter and the material's lift up (0.02 to 0.1): the back reads as
  // a violet line on the black rock in shade and by night (was #241c2d, #2e2439, #3a2e48, #493a59)
  R('hide', ['#100c15', '#15111b', '#1c1623', '#2a2136', '#382d48', '#483a5c', '#5b4b72']);
  // (look round 1, LI1) their belly and flanks: a warm brown under the black back (#5a3a34 lit), so the lizard's
  // outline reads on the dark rock
  // (look round 4, finisher) warmer and two tones lighter at the top (was #1f1416 .. #66443c): the flanks read as an
  // ember-lit rim round the black back, so he parts from dark rock by day and at night
  R('belly', ['#24161a', '#341d1b', '#48261d', '#5e3220', '#774024', '#904f29', '#aa602f']);
  // glowing spots, the swimming tail, the leapers' seams: deep red to a warm yellow-orange, never white
  R('ember', ['#4a1406', '#7a2209', '#a8360f', '#d45318', '#ec7a2a', '#f6a446', '#fbc768']);
  // the leapers' cooled-rock scales: warm dark grey-brown with a little rust
  // (pale ash-grey cooled rock, like pumice: it reads against both the lava's dark crust plates and its bright seams)
  R('crust', ['#3b3239', '#4b4148', '#5d5259', '#70646a', '#84777c', '#998b8e', '#ad9fa0']);
  // the cinder ravens: sooty blue-black, the top tones a violet sheen
  // (the lit top tones a glossy blue-violet sheen, as a raven's feathers in the sun, so a perched one reads on the
  // black basalt by day; in shade and at night it stays black)
  R('raven', ['#0f0d13', '#141218', '#19161f', '#201c29', '#2a2538', '#373050', '#4a426a', '#5d5682']);
  R('beak', ['#17161a', '#201e23', '#2b282e', '#38343a', '#47424a']);
  // the rock goats: a black coat with rust on the legs, the belly and a blaze down the face; pale curled horns
  // (look round 4, R4-C1) the coat's top four tones a step lighter, lift 0.04 to 0.1: by night only the horns showed
  // (was #312733, #3d313e, #4b3c4a, #5b4a57)
  R('goat', ['#17121a', '#1e1820', '#271f29', '#372c3a', '#473948', '#594858', '#6d5a69']);
  R('rust', ['#2b140f', '#3e1c14', '#53261a', '#6a3120', '#813e27', '#964d31', '#a95f3e']);
  R('horn', ['#261f1c', '#352c27', '#463b33', '#584b40', '#6b5c4e', '#7e6d5c', '#907e6a']);
  R('hoof', ['#121014', '#19161b', '#211d23', '#2a252c']);
  R('ink', ['#100e14', '#16131b', '#1d1922', '#25202a']);
  // the ravens' ember-red eyes
  R('redEye', ['#3a0806', '#6a0e08', '#9a160c', '#c42412', '#e43a1a', '#f45a2a']);
  // the flare wyrms: a charcoal-red hide (the lit back a warm ember-brown), the ember wings are the glowing ramp
  R('wyrm', ['#1a1014', '#24141a', '#311a1f', '#42201f', '#562a24', '#6e382a', '#874832']);
  // the lava striders: a glossy blue-black insect with a violet sheen
  // (a pale ash-violet, like the leapers' cooled rock: the lagoon's crust is dark, its seams bright)
  // (look round 2, LI1) paler still, ash-violet over the whole ramp, so the body reads against the crust's dark
  // plates and its bright seams alike, the 1 px outline round it
  R('strider', ['#3e3848', '#504860', '#655c78', '#7c7290', '#958ba8', '#aea5be', '#c6bfd2']);
  // the nest: charred twigs and bits of iron
  R('twig', ['#17110f', '#211814', '#2c201a', '#3a2b21', '#4a372a', '#5c4634']);
}

// ---------------------------------------------------------------------------------------------
// materials. Creatures are soft shapes (outline weight under 0.8). No ash cover on any of them (snow: 0: the ash
// fall's cover is the island's snow cover recoloured, and it would grey every back)

export const MAT = {
  base: { grain: 0.3, sunK: 0.56, skyK: 0.22, wrap: 0.18, snow: 0, wet: 0.2, outline: 0.74, ditherW: 0.2, lampK: 1.1 },
  // (a glossy black: the lit back catches a blue-violet sheen, so it reads on the black basalt by day)
  [RAMP('hide')]: { grain: 0.3, mottle: 0.2, mottleScale: 4, wrap: 0.05, speckle: 0.45, lift: 0.1, sunK: 0.6, skyK: 0.2, outline: 0.95 },
  [RAMP('belly')]: { grain: 0.3, mottle: 0.25, mottleScale: 5, wrap: 0.2, speckle: 0.5, lift: 0.16, sunK: 0.6, skyK: 0.25, outline: 0.95 },
  [RAMP('crust')]: { grain: 0.5, mottle: 0.4, mottleScale: 6, wrap: 0.1, speckle: 0.8, lift: 0.06, sunK: 0.62, outline: 1.0 },
  [RAMP('raven')]: { grain: 0.26, lift: 0.03, sunK: 0.78, skyK: 0.2, wrap: 0.05, speckle: 0.4, outline: 0.95 },
  [RAMP('goat')]: { grain: 0.4, mottle: 0.35, mottleScale: 6, wrap: 0.16, speckle: 0.7, lift: 0.1, sunK: 0.62, outline: 0.9 },
  [RAMP('horn')]: { grain: 0.24, lift: 0.04, sunK: 0.6, outline: 0.9 },
  [RAMP('wyrm')]: { grain: 0.3, mottle: 0.3, mottleScale: 5, wrap: 0.1, speckle: 0.6, lift: 0.04, sunK: 0.66, outline: 0.95 },
  [RAMP('strider')]: { grain: 0.2, lift: 0.05, sunK: 0.8, skyK: 0.2, wrap: 0.05, speckle: 0.3, outline: 1.0 },
  [RAMP('twig')]: { grain: 0.5, mottle: 0.4, mottleScale: 3, speckle: 0.6, outline: 0.8 },
};

/**
 * a glowing material (emissive + glow ring): the spots, the tails, the leapers' seams, the ravens' eyes. The engine
 * scales emissive by day + night x lamps (1 at night), and the glow ring with it: keep `night` small, or a small
 * creature blooms into one round blob after dark (the composite's glow rings grow with the strength)
 */
export function glowMaterial(ramp, emissive, { day = 0.55, night = 0.75, glow = 0.7, lift = 0.3, outline = 0.3 } = {}) {
  return makeMaterial({
    ramp,
    grain: 0.15,
    speckle: 0,
    sunK: 0.18,
    skyK: 0.12,
    wrap: 0.3,
    lift,
    snow: 0,
    outline,
    emissive,
    emissiveDay: day,
    emissiveNight: night,
    glow,
    shadowRecv: 0,
  });
}

// ---------------------------------------------------------------------------------------------
// primitives: the island kit's ('ell', 'ball', 'box', 'wing', 'disc') plus the goats' curled horn and a fin

const PRIM = {};
function mirrorX(g0) {
  const g = g0.clone();
  g.scale(-1, 1, 1);
  if (g.index) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const t = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = t;
    }
  }
  g.computeVertexNormals();
  return g;
}
export function prim(name) {
  if (PRIM[name]) return PRIM[name];
  let g;
  // a ram's curl: up and back from the root (origin), round behind the ear and forward again under it (+x out to the
  // goat's left, +z forward)
  if (name === 'curl') g = hornGeometry([[0, 0, 0], [0.16, 0.26, -0.1], [0.36, 0.3, -0.34], [0.48, 0.06, -0.44], [0.46, -0.16, -0.28], [0.38, -0.14, -0.08]], 0.17, 0.05, 6, 16);
  else if (name === 'curlR') g = mirrorX(prim('curl'));
  // a fin: a thin plate, root along z at x = 0, the tip out at x = 1
  else if (name === 'fin') {
    const s = new THREE.Shape();
    s.moveTo(0, -0.5);
    s.lineTo(0.7, -0.35);
    s.lineTo(1.0, 0.1);
    s.lineTo(0.55, 0.45);
    s.lineTo(0, 0.5);
    s.lineTo(0, -0.5);
    g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false });
    g.translate(0, 0, -0.08);
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
  } else return homePrim(name);
  g.computeBoundingSphere();
  PRIM[name] = g;
  return g;
}

// ---------------------------------------------------------------------------------------------
// the part-set bank: one InstancedMesh per (group, ramp pair, primitive), like the island's. A group is one kind of
// creature (so an off-screen one costs nothing: its sets hold no instances and are hidden)

const PAIRS = {
  lava: [[RAMP('hide'), RAMP('ink')]],
  fish: [[RAMP('crust'), RAMP('hide')]],
  birds: [[RAMP('raven'), RAMP('beak')], [RAMP('twig'), RAMP('raven')]],
  goats: [[RAMP('goat'), RAMP('rust')], [RAMP('horn'), RAMP('hoof')]],
  wyrms: [[RAMP('wyrm'), RAMP('horn')]],
  striders: [[RAMP('strider'), RAMP('ink')]],
};
const GROUP_SHADOW = { goats: true, lava: true };

export class SetBank {
  constructor(scene) {
    this.scene = scene;
    this.sets = new Map();
    this.list = [];
  }
  /** { set, blend } for a ramp in a group: blend 1 picks the pair's second ramp */
  ref(group, ramp, primName = 'ell', { cap = 160 } = {}) {
    const pair = (PAIRS[group] || []).find((p) => p[0] === ramp || p[1] === ramp) || [ramp, ramp];
    const blend = pair[0] !== pair[1] && pair[1] === ramp ? 1 : 0;
    const key = `${group}|${pair[0]}|${pair[1]}|${primName}`;
    let s = this.sets.get(key);
    if (!s) {
      const mat = makeMaterial({ ramp: pair[0], ramp2: pair[1], ...MAT.base, ...(MAT[pair[0]] || {}) });
      const short = (r) => r.replace('forge.life.', '');
      s = new PartSet(this.scene, prim(primName), mat, cap, { shadow: !!GROUP_SHADOW[group], name: `life:${group}:${short(pair[0])}+${short(pair[1])}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend, group, ramp };
  }
  /** a set with its own material (the glowing parts) */
  own(group, name, material, primName = 'ell', { cap = 120 } = {}) {
    const key = `${group}|own:${name}|${primName}`;
    let s = this.sets.get(key);
    if (!s) {
      s = new PartSet(this.scene, prim(primName), material, cap, { shadow: false, name: `life:${group}:${name}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend: 0, group, ramp: name };
  }
  begin() {
    for (const s of this.list) s.begin();
  }
  end() {
    for (const s of this.list) s.end();
  }
}

// ---------------------------------------------------------------------------------------------
// conditions: the island's hour, weather and season gates, plus the volcano's own

export class Conditions extends HomeConditions {
  update(dt) {
    super.update(dt);
    const env = this.env;
    const w = env.weights;
    /** the fire blizzard (env's storm), 0..1 eased */
    this.blizzard = clamp(env.stormy ?? w.storm ?? 0);
    /** ember rain (env's rain) and ash fall (env's snow), 0..1 eased */
    this.embers = clamp(w.rain || 0);
    this.ashFall = clamp(w.snow || 0);
    this.steam = clamp(w.fog || 0);
    this.smoke = clamp(w.cloudy || 0);
    this.windX = env.wind.x;
    this.windZ = env.wind.y;
    this.windK = env.windStrength;
    /** the blood-orange dusk (the moths come up, the ravens go to their roost) */
    this.dusk = this.between(17.6, 20.4);
    /** the moths' night: from dusk to the first light (each moth has its own minutes either side) */
    this.mothNight = this.between(18.3, 5.4);
    /** the volcano's mood (the season slot): 0 Stirring (spring) .. 3 Asleep (winter) */
    this.mood = env.seasonIndex;
  }
}

// ---------------------------------------------------------------------------------------------
// sparks: one glowing particle set for the whole module (lava splashes, drips off the leapers, the salamanders'
// wakes, a sizzle where a salamander climbs out). Unlit, so they keep their own warm colours at night

export const SPARK = ['#fbc768', '#f6a446', '#ec7a2a', '#d45318'].map((c) => lin(c));
const ASH = [lin('#3a3236'), lin('#4a4044'), lin('#2c2529')];
export class Sparks {
  constructor(scene, cap = 700) {
    this.p = new Particles({ capacity: cap, lit: 0, name: 'life:sparks' });
    scene.add(this.p.points);
    this.ash = new Particles({ capacity: 260, lit: 1, name: 'life:ash' });
    scene.add(this.ash.points);
    this.r = 0x51a7c3d;
  }
  rand() {
    // a small xorshift: sparks are only looks, they never feed back into the creatures' choices
    let x = this.r;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.r = x >>> 0;
    return this.r / 4294967296;
  }
  rnd(a, b) {
    return a + (b - a) * this.rand();
  }
  /** a burst of n sparks from (x, y, z): up `up` m/s, out `out` m/s, along (dx, dz) a little */
  burst(x, y, z, n = 8, up = 2.2, out = 0.9, dx = 0, dz = 0, life = 0.8) {
    for (let i = 0; i < n; i++) {
      const a = this.rand() * TAU;
      const o = out * (0.35 + 0.65 * this.rand());
      this.p.emit({
        x: x + this.rnd(-0.05, 0.05), y: y + 0.03, z: z + this.rnd(-0.05, 0.05),
        vx: Math.cos(a) * o + dx, vy: up * (0.55 + 0.6 * this.rand()), vz: Math.sin(a) * o + dz,
        gravity: 5.5, drag: 0.6, life: life * (0.6 + 0.6 * this.rand()), size: 1, color: SPARK[(i + (this.rand() * 2) | 0) % 3], glow: 0.55,
      });
    }
  }
  /** one dripping spark falling from (x, y, z) */
  drip(x, y, z, vx = 0, vz = 0) {
    this.p.emit({ x, y, z, vx: vx * 0.3 + this.rnd(-0.12, 0.12), vy: this.rnd(-0.2, 0.25), vz: vz * 0.3 + this.rnd(-0.12, 0.12), gravity: 4.2, drag: 0.8, life: this.rnd(0.35, 0.7), size: 1, color: SPARK[(this.rand() * 3) | 0], glow: 0.5 });
  }
  /** (look round 1, LI2) a splash ring: n sparks thrown out flat from (x, y, z) at `speed` m/s, a widening ring of
   * dots on the lava that reads at play zoom */
  ring(x, y, z, n = 12, speed = 1.6, life = 0.5) {
    const a0 = this.rand() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + this.rnd(-0.12, 0.12);
      const v = speed * this.rnd(0.85, 1.1);
      this.p.emit({ x, y: y + 0.04, z, vx: Math.cos(a) * v, vy: this.rnd(0.15, 0.4), vz: Math.sin(a) * v, gravity: 1.2, drag: 2.4, life: life * this.rnd(0.8, 1.15), size: 1, color: SPARK[i % 2], glow: 0.4 });
    }
  }
  /** (LI2) a trail spark left hanging where a leaper just was: it barely falls and fades in a few frames */
  trail(x, y, z) {
    this.p.emit({ x: x + this.rnd(-0.02, 0.02), y, z: z + this.rnd(-0.02, 0.02), vx: 0, vy: this.rnd(-0.05, 0.05), vz: 0, gravity: 0.6, drag: 3, life: this.rnd(0.22, 0.32), size: 1, color: SPARK[(this.rand() * 2) | 0], glow: 0.45 });
  }
  /** (look round 2, LI2) a wyrm's trail spark: hangs where it was dropped, sinks a little, fades over 0.5 to 0.8 s
   * (age: seconds it has already lived, for a scrubbed still) */
  streak(x, y, z, age = 0) {
    const life = this.rnd(0.55, 0.8) - age;
    if (life <= 0.02) return;
    this.p.emit({ x: x + this.rnd(-0.04, 0.04), y: y - age * 0.25, z: z + this.rnd(-0.04, 0.04), vx: 0, vy: this.rnd(-0.3, -0.15), vz: 0, gravity: 0.3, drag: 2, life, size: 1, color: SPARK[(this.rand() * 3) | 0], glow: 0.5 });
  }
  /** a slow glowing mote left behind on the lava (a wake), lying low and fading */
  mote(x, y, z) {
    this.p.emit({ x: x + this.rnd(-0.04, 0.04), y: y + 0.02, z: z + this.rnd(-0.04, 0.04), vx: this.rnd(-0.05, 0.05), vy: this.rnd(0.02, 0.12), vz: this.rnd(-0.05, 0.05), gravity: 0, drag: 2.0, life: this.rnd(0.5, 1.1), size: 1, color: SPARK[1 + ((this.rand() * 3) | 0)], glow: 0.45 });
  }
  /** a puff of ash kicked up by hooves or a landing */
  dust(x, y, z, n = 3, spread = 0.12, up = 0.5) {
    for (let i = 0; i < n; i++) {
      this.ash.emit({ x: x + this.rnd(-spread, spread), y: y + 0.04, z: z + this.rnd(-spread, spread), vx: this.rnd(-0.35, 0.35), vy: this.rnd(0.25, 0.6) * up, vz: this.rnd(-0.35, 0.35), gravity: 0.9, drag: 2.2, life: this.rnd(0.4, 0.8), size: 1, color: ASH[i % 3] });
    }
  }
  update(dt) {
    this.p.update(dt);
    this.ash.update(dt);
  }
}

// ---------------------------------------------------------------------------------------------
// footprints (terrain owns them: world.prints.stamp, when it exists, on ash only)

export function stamp(K, x, z, ry, kind, side = 0, scale = 1) {
  const pr = K.world.prints;
  if (!pr || typeof pr.stamp !== 'function') return;
  if (K.world.surfaceAt && K.world.surfaceAt(x, z) !== 'ash') return;
  try {
    pr.stamp({ x, z, ry, kind, side, scale });
  } catch (e) {
    if (!K.printsWarned) console.warn('[life] world.prints.stamp threw:', e);
    K.printsWarned = true;
  }
}
/** soft ground (ash or cinder) where a landing kicks up a little dust */
export function dustAt(K, x, z) {
  const s = K.world.surfaceAt ? K.world.surfaceAt(x, z) : 'ash';
  return s === 'ash' || s === 'cinder';
}

// ---------------------------------------------------------------------------------------------
// the smith: ctx.controls.player or world.actor, his speed, and his two big moves as world events:
// 'slam' (Space, the hammer on the ground: a ring of sparks and a clang) and 'blow' (Q, a breath on the ember pot).
// Either event may carry { x, y, z }; without them the actor's own position is used.

export class SmithWatch {
  constructor(K) {
    this.K = K;
    this.pos = new THREE.Vector3();
    this.last = new THREE.Vector3();
    this.has = false;
    this.speed = 0;
    this.still = 0;
    this.slams = []; // { x, z, t } the last few slams (systems read and react in their own update)
    this.blows = [];
    this.time = 0;
    this.listeners = [];
    K.world.on((type, data) => {
      if (type !== 'slam' && type !== 'blow') return;
      if (data && data.source === 'life') return;
      const a = this.actor();
      const x = Number.isFinite(data?.x) ? data.x : a ? a.pos.x : NaN;
      const z = Number.isFinite(data?.z) ? data.z : a ? a.pos.z : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const y = Number.isFinite(data?.y) ? data.y : K.world.heightAt(x, z);
      const k = Number.isFinite(data?.strength) ? data.strength : Number.isFinite(data?.k) ? data.k : 1;
      // (a blow carries the pot's mouth as px, pz: that is where the moths go)
      const ev = { type, x, y, z, k, px: Number.isFinite(data?.px) ? data.px : x, pz: Number.isFinite(data?.pz) ? data.pz : z, t: this.time };
      for (const f of this.listeners) f(ev);
    });
  }
  /** fn({ type: 'slam' | 'blow', x, y, z, k, t }) for every slam and blow */
  on(fn) {
    this.listeners.push(fn);
  }
  actor() {
    const K = this.K;
    const a = K.world.actor || K.ctx.controls?.player || null;
    return a && a.pos ? a : null;
  }
  update(dt) {
    this.time += dt;
    const a = this.actor();
    if (!a) {
      this.has = false;
      this.speed = 0;
      this.still = 0;
      return;
    }
    const p = a.pos;
    if (!this.has) {
      this.last.set(p.x, p.y ?? 0, p.z);
      this.has = true;
    }
    const d = Math.hypot(p.x - this.last.x, p.z - this.last.z);
    const sp = d / Math.max(dt, 1e-4);
    this.speed += (sp - this.speed) * Math.min(1, dt * 8);
    this.last.set(p.x, p.y ?? 0, p.z);
    this.pos.set(p.x, p.y ?? this.K.world.heightAt(p.x, p.z), p.z);
    this.still = this.speed < 0.12 ? this.still + dt : 0;
  }
  dist(x, z) {
    return this.has ? Math.hypot(this.pos.x - x, this.pos.z - z) : Infinity;
  }
  /** the ember pot's light (the smith's, at his hand), else a point about a metre up at him */
  potPos(out) {
    const a = this.actor();
    const l = a?.pot?.light || a?.potLight || a?.light;
    if (l?.pos) return out.copy(l.pos);
    if (a?.pot?.pos) return out.copy(a.pot.pos);
    return out.set(this.pos.x, this.pos.y + 0.75, this.pos.z);
  }
}

// ---------------------------------------------------------------------------------------------
// the view: the camera's axes from its azimuth and elevation now (rig.right and rig.up are written at render, so
// after a cut the first frame would otherwise lay sprites out edge-on)

export function viewAxes(rig, view) {
  view.ppu = rig.ppu;
  if (!Number.isFinite(rig.azimuth) || !Number.isFinite(rig.elevation)) {
    view.right.copy(rig.right);
    view.up.copy(rig.up);
    return view;
  }
  const a = (rig.azimuth * Math.PI) / 180, e = (rig.elevation * Math.PI) / 180;
  const sa = Math.sin(a), ca = Math.cos(a), se = Math.sin(e), ce = Math.cos(e);
  view.right.set(ca, 0, -sa);
  view.up.set(-sa * se, ce, -ca * se);
  view.fwd = view.fwd || new THREE.Vector3();
  view.fwd.set(-sa * ce, -se, -ca * ce);
  return view;
}
export const makeView = () => ({ ppu: 1, right: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() });

/** a sprite glyph from rows of characters: each char is a colour index in `keys` ('.' empty); the anchor is `anchor` */
export function glyph(rows, keys, anchor) {
  let ox = 0, oy = 0;
  rows.some((r, j) => {
    const i = r.indexOf(anchor);
    if (i < 0) return false;
    ox = i;
    oy = j;
    return true;
  });
  const pts = [];
  rows.forEach((r, j) => {
    for (let i = 0; i < r.length; i++) {
      const c = r[i] === anchor ? keys[0] : r[i];
      const k = keys.indexOf(c);
      if (k >= 0) pts.push(i - ox, oy - j, k);
    }
  });
  return pts;
}

/** a sprite with per-colour glow: pts as glyph(), cols linear colours, glows the glow per colour index */
export function spriteGlow(dots, x, y, z, pts, cols, glows, view, mirror = 1) {
  const k = 1 / Math.max(1, view.ppu);
  const r = view.right, u = view.up;
  for (let i = 0; i < pts.length; i += 3) {
    const dx = pts[i] * k * mirror, dy = pts[i + 1] * k;
    const c = pts[i + 2];
    dots.add(x + r.x * dx + u.x * dy, y + r.y * dx + u.y * dy, z + r.z * dx + u.z * dy, 1, 0, cols[c], glows ? glows[c] : 0);
  }
}

export { U, makeMaterial };
