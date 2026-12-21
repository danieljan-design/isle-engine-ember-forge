import * as L from './layout.js';
import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { Builder, merge, instances } from '../../engine/geo.js';

// Props (Ember Forge): colour ramps, materials and the merging helpers the props-*.js builders share. Ramps are named
// `fprops.*` so they never clash with Homestead's `props.*` or the Monastery's `mprops.*`. Materials come in pairs
// (two ramps with the same light rules in one varying material, picked by the vertex colour's blend: iron and rust,
// timber and greyed boards, coal and ore...), so the merged regions stay at a handful of draw calls each.
//
// The town went cold years ago: every solid material carries a cover of settled ash dust on its upward faces (the
// crypt's moss cover with a dust ramp in every season), soot comes as darker tones (vary), rust as the pair's second
// ramp. The engine's ash cover (Ash fall, the Asleep mood) lies on top of that by itself (snow: 1).

let defined = false;
export function defineRamps() {
  if (defined) return;
  defined = true;
  // ---- wood: soot-dark timber, ash-greyed boards, charred black ----
  defineRamp('fprops.timber', ['#1a1316', '#251a1b', '#332320', '#432d27', '#54382f', '#664538']);
  defineRamp('fprops.weathered', ['#1c191d', '#262125', '#322b2f', '#3e363a', '#4b4245', '#594f51']);
  defineRamp('fprops.charred', ['#130f12', '#1a1417', '#221a1c', '#2c2122', '#382a29', '#463431']);
  // ---- metal: black iron with a cool sheen, rust, brass and copper (valves, kettles, lamp caps), verdigris ----
  defineRamp('fprops.iron', ['#121117', '#19181f', '#222029', '#2c2a34', '#383540', '#47434f']);
  defineRamp('fprops.rust', ['#1d1012', '#2b1614', '#3e1f17', '#53291b', '#683420', '#7c4128']);
  defineRamp('fprops.brass', ['#24190f', '#392815', '#523a1b', '#6c4e22', '#86632c', '#9c7838']);
  defineRamp('fprops.copper', ['#22120f', '#361b14', '#4f2619', '#6a331f', '#834228', '#985233']);
  defineRamp('fprops.verdigris', ['#141f1d', '#1b2a27', '#233733', '#2d4640', '#38564e', '#46675d']);
  // ---- stone: dressed basalt blocks (a step over the terrain's paving), rust-red brick ----
  defineRamp('fprops.stone', ['#1b171e', '#241f27', '#2e2831', '#39323c', '#453d48', '#524955', '#5f5562']);
  defineRamp('fprops.brick', ['#211214', '#2f1819', '#40201e', '#522823', '#643229', '#733d31']);
  // ---- heaps: coal (violet-black with a sheen), ore (red-brown haematite), slag (glassy), cold ash ----
  defineRamp('fprops.coal', ['#0f0d12', '#15121a', '#1c1822', '#241f2b', '#2e2836', '#3b3444']);
  defineRamp('fprops.ore', ['#1c1013', '#2a1615', '#3a1d19', '#4c261d', '#5e3022', '#713c29']);
  defineRamp('fprops.slag', ['#131117', '#1a1720', '#221f2a', '#2b2735', '#353042', '#423c50']);
  defineRamp('fprops.cold', ['#2b2729', '#373134', '#433c3f', '#50484b', '#5d5457', '#6a6063']);
  // ---- soft things ----
  defineRamp('fprops.leather', ['#21140f', '#301c14', '#432619', '#57311f', '#6a3c26', '#7b482e']);
  defineRamp('fprops.cloth', ['#241f1e', '#332b29', '#433936', '#544843', '#645750', '#73655c']);
  defineRamp('fprops.rope', ['#221a16', '#32261f', '#45352a', '#584535', '#6a5440']);
  defineRamp('fprops.clay', ['#27120f', '#3a1a14', '#50231a', '#672e20', '#7d3a27', '#904730']);
  // ---- faded paint on the picture signs (a red and an ochre) ----
  defineRamp('fprops.paintRed', ['#28100f', '#3b1614', '#521d18', '#69261d', '#7e3123', '#913d2b']);
  defineRamp('fprops.paintOchre', ['#2c1e0f', '#432d14', '#5d3f1a', '#775220', '#8e6428', '#a17533']);
  // ---- ash: the dust settled on every top (a pale warm grey), the drifts at the feet of things (the terrain's ash) ----
  defineRamp('fprops.dust', ['#2a2428', '#342d31', '#3f373b', '#4b4246', '#574d50', '#63585a', '#6f6466']);
  defineRamp('fprops.ash', ['#1d181d', '#252025', '#2e282d', '#383136', '#433b40', '#4f454a', '#5b5055', '#675b5f']);
  // cobwebs of ash: a pale grey
  defineRamp('fprops.web', ['#3a3437', '#4a4346', '#5b5356', '#6b6366', '#7a7174']);
  // ---- lamp glass (sooty and dark when cold, amber when lit), coals, flames ----
  defineRamp('fprops.glass', ['#1d1917', '#2e2520', '#4b3826', '#7a582f', '#b07f3c', '#e0aa55']);
  // the coals that glow when a brazier is lit: black-red when cold (their emissive brings the orange up when lit)
  defineRamp('fprops.ember', ['#140f13', '#1d1316', '#2a1717', '#3d1c15', '#562514']);
  // the ore's glints and the brass shine (a pale gold)
  defineRamp('fprops.glint', ['#4a3a1c', '#7d6430', '#b8964a', '#e4c470', '#fff0b8']);
}

// the settled ash dust on upward faces (every season: the cover's moss and its winter frost are both the dust)
const DUST = { ramp: 'fprops.dust', frost: 'fprops.dust', amount: 0.36, frostAmount: 0.36, up: [0.55, 0.85], scale: 1.7, cracks: 0.5, light: 0.04, edge: 0.2 };
export const DUST_COVER = DUST;

let mats = null;
/** All prop materials (cached; identical option objects share one material). */
export function propMats() {
  if (mats) return mats;
  defineRamps();
  const P2 = (o) => makeVaryingMaterial({ cover: DUST, ...o });
  // paired materials: two ramps with the same light rules, the blend picks one per vertex
  const pairs = {
    wood: P2({ ramp: 'fprops.timber', ramp2: 'fprops.weathered', grain: 0.4, pattern: 'streaks', patternSize: [0.26, 0.9], patternAmt: 0.32, sunK: 0.52, skyK: 0.22 }),
    boards: P2({ ramp: 'fprops.weathered', ramp2: 'fprops.timber', grain: 0.35, pattern: 'planks', patternSize: [2.0, 0.16], patternAmt: 0.7 }),
    burnt: P2({ ramp: 'fprops.charred', ramp2: 'fprops.timber', grain: 0.5, mottle: 0.35, mottleScale: 4, sunK: 0.48, skyK: 0.2 }),
    metal: P2({ ramp: 'fprops.iron', ramp2: 'fprops.rust', grain: 0.28, mottle: 0.25, mottleScale: 5, sunK: 0.62, skyK: 0.24, lift: 0.02 }),
    bright: P2({ ramp: 'fprops.brass', ramp2: 'fprops.copper', grain: 0.24, sunK: 0.66, skyK: 0.24, lift: 0.03 }),
    green: P2({ ramp: 'fprops.verdigris', ramp2: 'fprops.copper', grain: 0.34, mottle: 0.4, mottleScale: 6, sunK: 0.58, skyK: 0.24 }),
    stone: P2({ ramp: 'fprops.stone', ramp2: 'fprops.brick', grain: 0.45, mottle: 0.4, mottleScale: 3, flat: true, sunK: 0.55, skyK: 0.24 }),
    blocks: P2({ ramp: 'fprops.stone', ramp2: 'fprops.brick', grain: 0.4, mottle: 0.3, mottleScale: 2.5, pattern: 'blocks', patternSize: [0.62, 0.34], patternAmt: 0.75, sunK: 0.55, skyK: 0.24 }),
    heap: P2({ ramp: 'fprops.coal', ramp2: 'fprops.ore', grain: 0.6, mottle: 0.35, mottleScale: 5, flat: true, sunK: 0.66, skyK: 0.24, lift: 0.02, outline: 0.7 }),
    slag: P2({ ramp: 'fprops.slag', ramp2: 'fprops.cold', grain: 0.55, mottle: 0.4, mottleScale: 4, flat: true, sunK: 0.6, skyK: 0.22, outline: 0.7 }),
    soft: P2({ ramp: 'fprops.leather', ramp2: 'fprops.cloth', grain: 0.5, mottle: 0.3, mottleScale: 5, wrap: 0.12, outline: 0.7 }),
    rope: P2({ ramp: 'fprops.rope', ramp2: 'fprops.iron', grain: 0.25, outline: 0.65 }),
    clay: P2({ ramp: 'fprops.clay', ramp2: 'fprops.cloth', grain: 0.32, sunK: 0.55, skyK: 0.22 }),
    paint: P2({ ramp: 'fprops.paintRed', ramp2: 'fprops.paintOchre', grain: 0.36, mottle: 0.3, mottleScale: 6, sunK: 0.55, skyK: 0.22 }),
  };
  const V = (real, blend, light = 0) => ({ isVirtual: true, real, blend, light, userData: real.userData });
  mats = {
    timber: V(pairs.wood, 0), weathered: V(pairs.wood, 1),
    board: V(pairs.boards, 0), boardDark: V(pairs.boards, 1),
    charred: V(pairs.burnt, 0), burntTimber: V(pairs.burnt, 1),
    iron: V(pairs.metal, 0), rust: V(pairs.metal, 1),
    brass: V(pairs.bright, 0), copper: V(pairs.bright, 1),
    verdigris: V(pairs.green, 0), copperOld: V(pairs.green, 1),
    stone: V(pairs.stone, 0), brick: V(pairs.stone, 1),
    blocks: V(pairs.blocks, 0), bricks: V(pairs.blocks, 1),
    coal: V(pairs.heap, 0), ore: V(pairs.heap, 1),
    slag: V(pairs.slag, 0), cold: V(pairs.slag, 1),
    leather: V(pairs.soft, 0), cloth: V(pairs.soft, 1),
    rope: V(pairs.rope, 0), chain: V(pairs.rope, 1),
    clay: V(pairs.clay, 0), sack: V(pairs.clay, 1),
    red: V(pairs.paint, 0), ochre: V(pairs.paint, 1),
    // lamp glass in three states (one instanced draw each): dark (cold), lit (amber, any hour: low by day), weak (a
    // guttering lamp someone kept: dimmer, flickering). Look round 1 (P1): the glass feeds the glow at 0.35, not 0.95,
    // so a lamp is a bright core of a few pixels and its light is the pool on the ground, never a soft ball
    glassDark: makeMaterial({ ramp: 'fprops.glass', grain: 0.2, snow: 0, wet: 0, outline: 0.6, lift: -0.12, sunK: 0.3, speckle: 0.4 }),
    glassLit: makeMaterial({ ramp: 'fprops.glass', grain: 0.15, snow: 0, wet: 0, outline: 0.6, lift: 0.12, sunK: 0.3, speckle: 0, emissive: [1.75, 0.98, 0.4], emissiveNight: 1, emissiveDay: 0.4, glow: 0.35, emissiveFlicker: 'lantern' }),
    glassWeak: makeMaterial({ ramp: 'fprops.glass', grain: 0.15, snow: 0, wet: 0, outline: 0.6, lift: 0.04, sunK: 0.3, speckle: 0, emissive: [1.6, 0.78, 0.28], emissiveNight: 1.0, emissiveDay: 0.26, glow: 0.3, emissiveFlicker: { kind: 'candle', amt: 0.3 } }),
    // cold grey ash and black coals in a brazier (no dust cover: it is ash already)
    ash: makeMaterial({ ramp: 'fprops.cold', grain: 0.5, mottle: 0.5, mottleScale: 6, flat: true, sunK: 0.5, skyK: 0.24, outline: 0.5 }),
    // drifts of ash at the feet of things: lit like the terrain's ash ground, no outline to speak of
    drift: makeMaterial({ ramp: 'fprops.ash', grain: 0.32, mottle: 0.55, mottleScale: 0.6, ditherW: 1.0, ditherNoise: 1.0, speckle: 0.6, outline: 0.2, wrap: 0.3, sunK: 0.46, skyK: 0.3, lampK: 1.1, snow: 1, lift: 0.02 }),
    // cobwebs of ash (thin pale sheets in corners, double sided, no outline)
    web: makeMaterial({ ramp: 'fprops.web', grain: 0.5, pattern: 'streaks', patternSize: [0.05, 0.3], patternAmt: 0.9, doubleSide: true, outline: 0.15, snow: 0, sunK: 0.35, skyK: 0.3, speckle: 0.3 }),
  };
  mats.pairs = pairs;
  return mats;
}

/** a hot material of its own (its heat set at runtime): coals, a flame bowl. key keeps it unshared */
export function hotMaterial(key, o = {}) {
  defineRamps();
  return makeMaterial({ ramp: 'fprops.ember', grain: 0.2, snow: 0, wet: 0, emissive: [1.4, 0.42, 0.1], emissiveDay: 0.6, emissiveNight: 1, glow: 1.4, outline: 0.35, lift: 0.18, sunK: 0.2, lampK: 0.3, heat: 0, heatId: key, ...o });
}

/** a Builder that understands the virtual (paired) materials above */
export class PBuilder extends Builder {
  add(geom, material, matrix = null) {
    if (material && material.isVirtual) {
      const g = geom.index ? geom.toNonIndexed() : geom.clone();
      const n = g.attributes.position.count;
      const src = g.attributes.color;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        c[i * 3] = (src ? src.getX(i) : 0.5) + material.light;
        c[i * 3 + 1] = material.blend;
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      return super.add(g, material.real, matrix);
    }
    return super.add(geom, material, matrix);
  }
}

/**
 * Static props merged per material into one mesh set per area of the crater (a close view culls the rest): gate (the
 * breach, the road, the Gate Bridge), square (Cinder Square, the station), lake (the causeway, the rails' low
 * trestle), quench (the Quench Pools), row (the Lantern Row), mine (the Old Mine, the iron bridge, the rails' top).
 */
export class Regions {
  constructor() {
    this.map = new Map();
  }
  get(name) {
    if (!this.map.has(name)) this.map.set(name, new PBuilder());
    return this.map.get(name);
  }
  /** the region for a world position */
  at(x, z) {
    // (the Lowlands, DESIGN 12) each lobe its own merge, so a view of one culls the others and the crater; the chain
    // bridge and anything off the main ring by the spire goes with the spire
    if (L.heartDist(x, z) < 0) {
      const lb = L.lobeAt(x, z);
      if (lb && lb !== 'heart') return lb;
      return x < -95 ? 'spire' : 'lowland';
    }
    if (x < -22) return 'mine';
    if (z < -17) return 'row';
    if (x > 17 && z < 6) return 'quench';
    if (x > 17) return 'gate';
    if (x < -9) return 'lake';
    return 'square';
  }
  build(scene) {
    const out = {};
    for (const [name, b] of this.map) {
      const g = b.build({ name: `fprops:${name}` });
      scene.add(g);
      out[name] = g;
    }
    return out;
  }
}

/** Collect parts with a builder, then merge per material into a Map(material -> geometry) for instancing. */
export function proto(fn) {
  const b = new PBuilder();
  fn(b);
  const out = new Map();
  for (const [mat, list] of b.parts) out.set(mat, merge(list, mat.vertexColors));
  return out;
}

/** Instanced copies of a multi-material proto. items: [{ x, y, z, ry, s, rx, rz, light }] */
export function placeProto(parent, pr, items, { name = 'proto', castShadow = true } = {}) {
  const meshes = [];
  if (!items.length) return meshes;
  for (const [mat, geo] of pr) {
    const m = instances(geo, mat, items, { castShadow, name: `${name}:${mat.userData.isle?.ramp || 'mat'}` });
    parent.add(m);
    meshes.push(m);
  }
  return meshes;
}

/** Linear colour from a hex (particles; precompute, no per-frame allocation) */
export function lin(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  const f = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [f((v >> 16) & 255), f((v >> 8) & 255), f(v & 255)];
}
