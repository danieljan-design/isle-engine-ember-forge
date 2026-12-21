import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { Builder, instances } from '../../engine/geo.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The forges' colour ramps and materials (scenes/forge/forges*.js). Ramps are named `fforges.*` (the forge's module
// prefix, like terrain's `fterrain.*`). The plain surfaces come in families (up to eight ramps with the same light
// rules in one material, picked per vertex) and the patterned ones in pairs, so each site merges into a handful of
// draws, as the Monastery's props do. Black is never pure black (the darkest tones carry the basalt's violet shade); the hot things (coals,
// the door's ring, the furnace) are their own materials so their glow can be driven per forge.

let defined = false;
export function defineRamps() {
  if (defined) return;
  defined = true;
  // ---- iron: dark blue-violet wrought iron, a rust brown for old sheet and hoops ----
  defineRamp('fforges.iron', ['#121017', '#1a171f', '#232029', '#2d2934', '#38333f', '#45404d', '#544e5c']);
  defineRamp('fforges.rust', ['#1d1110', '#2b1713', '#3b1f17', '#4c281c', '#5e3222', '#703d29', '#804932']);
  // a worked steel face (the anvil's top, a hammer's face, a tool's edge): paler, a cold sheen
  defineRamp('fforges.steel', ['#1f1d24', '#2c2a33', '#3b3944', '#4c4a56', '#5f5d69', '#73717c', '#86838d']);
  // ---- timber: dark smoked beams and posts, weathered boards ----
  defineRamp('fforges.timber', ['#1b1312', '#261a17', '#33221d', '#412b23', '#4f352a', '#5e4032']);
  defineRamp('fforges.board', ['#211a18', '#2d231f', '#3a2d27', '#48382f', '#574339', '#664f43']);
  // stumps: bark and the cut top's end grain
  defineRamp('fforges.bark', ['#1a1312', '#241a17', '#30221d', '#3d2b24', '#4a352c', '#584035']);
  defineRamp('fforges.grain', ['#33241b', '#4a3424', '#62452f', '#7a573b', '#906947', '#a27b55']);
  // ---- masonry: dressed basalt blocks and the town's rust-red brick ----
  defineRamp('fforges.stone', ['#19151c', '#221d25', '#2b252f', '#36303a', '#423b46', '#4f4753', '#5d5461']);
  defineRamp('fforges.brick', ['#261313', '#351917', '#46201c', '#572822', '#683128', '#793b2f', '#894638']);
  // ---- leather and brass (bellows, grips, straps, fittings) ----
  defineRamp('fforges.leather', ['#21140e', '#301c13', '#422618', '#55311e', '#683d25', '#7a4a2e']);
  defineRamp('fforges.brass', ['#2a1d0d', '#43300f', '#624616', '#835f20', '#a17a2e', '#bb9443', '#cfab5c']);
  // ---- copper (the quench vat, the foundry's crucible stand) and the foundry's casting sand ----
  defineRamp('fforges.copper', ['#261210', '#3c1c16', '#57281d', '#733527', '#8e4632', '#a65a40', '#b9704f']);
  defineRamp('fforges.sand', ['#1c1613', '#251d19', '#30261f', '#3c3027', '#483a2f', '#554438']);
  // ---- the hearth: grey ash, dead coals, and the coals alight ----
  defineRamp('fforges.ash', ['#242025', '#2e292f', '#39333a', '#453f46', '#524b52', '#605860', '#6e666d']);
  defineRamp('fforges.coal', ['#100d12', '#171319', '#1e1a21', '#27222a', '#312b34', '#3c353f']);
  defineRamp('fforges.ember', ['#2a0e0a', '#521609', '#86260c', '#bb4112', '#e46a1f', '#fb9a37', '#ffc46a']);
  // the inside of a lit furnace (the Great Forge's mouth, the smelter's arch): deep red to a hot yellow core
  // (its lowest tones are soot: a cold furnace's mouth is black, not red)
  defineRamp('fforges.furnace', ['#171215', '#2a1514', '#4d1a0c', '#86290e', '#bf4614', '#e66d20', '#fba040', '#ffd27e']);
  // ---- the quench water (dark, warm-tinted, steaming) and lantern glass (amber) ----
  defineRamp('fforges.water', ['#0d1719', '#122023', '#182a2d', '#1f3538', '#284244', '#335050']);
  defineRamp('fforges.glass', ['#2a1c14', '#45301c', '#6e4c25', '#9c6e33', '#c79448', '#e3b766']);
  // ---- the murals: a paler worn tuff so the carving reads (raised parts lighter, the ground cut back darker) ----
  defineRamp('fforges.relief', ['#1e1a1f', '#29242a', '#343036', '#413c43', '#4f4951', '#5d565f', '#6c646d', '#7a727a']);
  defineRamp('fforges.reliefDark', ['#151217', '#1c181e', '#241f26', '#2c272f', '#363039', '#403a44']);
  // the murals' faded paint (a carved relief once painted, worn back to a hint of colour): terracotta and bone,
  // slate and soot
  defineRamp('fforges.paintRed', ['#2a1915', '#3c231c', '#513025', '#673e2f', '#7c4d3a', '#8f5d46']);
  defineRamp('fforges.paintCream', ['#3a332f', '#4f4640', '#685c53', '#827366', '#9a897a', '#ad9d8c']);
  defineRamp('fforges.paintSlate', ['#1e1c25', '#292731', '#35333f', '#42404e', '#504e5e', '#5f5d6e']);
  defineRamp('fforges.paintDark', ['#131116', '#1a171d', '#221f26', '#2b2730', '#35303a']);
  // ---- the hammer pieces: old iron with brass bands, a dark oak haft, a leather grip ----
  defineRamp('fforges.oak', ['#21160f', '#301f14', '#412a1a', '#533621', '#664329', '#785033']);
  // ---- ore (glinting) and soot on the hoods ----
  defineRamp('fforges.ore', ['#17131a', '#211b24', '#2d2530', '#3a303c', '#4a3d47', '#5d4b4f', '#7a5f52']);
  defineRamp('fforges.soot', ['#0f0d11', '#151217', '#1b181e', '#221e25', '#2a252d']);
  // roofs: red-orange clay tiles (the foundry), riveted iron sheet (the Gate and Quench forges)
  // (look round 4, finisher) pulled to the houses' roof ramp (buildings-kit.js tiles): the old top tones (#964a30,
  // #a8593a) rendered hotter than the lava under the new day light and stood out from the pulled house roofs
  defineRamp('fforges.tile', ['#2c1311', '#3d1814', '#52201a', '#66281d', '#783223', '#853a2a', '#904633']);
  defineRamp('fforges.sheet', ['#17151b', '#201d24', '#2a262f', '#35303a', '#413b46', '#4e4753']);
}

let mats = null;
/**
 * The shared static materials (cached). Virtual materials go through FBuilder, which writes what picks their ramp into
 * the vertices, so many of them merge into one draw:
 *   a family ({ isVirtual, real, slot, light }): one material over up to eight ramps (the engine's splat: a one-hot
 *     aSplat / aSplat2 per vertex picks the ramp), for the plain surfaces that share their light rules
 *   a pair ({ isVirtual, real, blend, light }): two ramps with the same pattern (the colour's blend picks one)
 * Look round 1 (F4): the 27 static materials came down to 9 per site, each site its own culled group.
 */
// the families: the ramps each one carries (the slot is the index), its look and whether it casts shadows
const FAMILIES = {
  // iron, rust, worked steel, brass, leather, copper and the soot on the hoods: the smithy's metal and fittings
  metal: { ramps: ['fforges.iron', 'fforges.rust', 'fforges.steel', 'fforges.brass', 'fforges.leather', 'fforges.copper', 'fforges.soot'], o: { grain: 0.32, mottle: 0.26, mottleScale: 5, sunK: 0.56, skyK: 0.23 } },
  // dressed basalt, brick, bark and end grain, the foundry's casting sand
  earth: { ramps: ['fforges.stone', 'fforges.brick', 'fforges.bark', 'fforges.grain', 'fforges.sand'], o: { grain: 0.44, mottle: 0.34, mottleScale: 3.5, sunK: 0.55, skyK: 0.24 } },
  // the hearths' ash, the coal and the ore in heaps: small lumps, softly outlined, out of the shadow pass
  rubble: { ramps: ['fforges.ash', 'fforges.coal', 'fforges.ore'], o: { grain: 0.6, mottle: 0.4, mottleScale: 9, snow: 0.4, wet: 0, sunK: 0.5, skyK: 0.24, outline: 0.55 }, noShadow: true },
  // smoked timber, boards, the hammer's oak and its leather grip: one grain of streaks
  streak: { ramps: ['fforges.timber', 'fforges.board', 'fforges.oak', 'fforges.leather'], o: { grain: 0.42, pattern: 'streaks', patternSize: [0.22, 0.8], patternAmt: 0.28, sunK: 0.52, skyK: 0.22 } },
  // the murals: the worn tuff, its cut-back dark, the faded paint (terracotta and bone, slate and soot)
  mural: { ramps: ['fforges.relief', 'fforges.reliefDark', 'fforges.paintRed', 'fforges.paintCream', 'fforges.paintSlate', 'fforges.paintDark'], o: { grain: 0.4, mottle: 0.4, mottleScale: 4.5, sunK: 0.62, skyK: 0.26, flat: true, snow: 0.35 } },
};
const famCache = {};
/** a family's material (cached): the engine's splat over its ramps, with the per-vertex light shift */
export function family(name) {
  if (famCache[name]) return famCache[name];
  defineRamps();
  const F = FAMILIES[name];
  const r = F.ramps;
  const m = makeVaryingMaterial({ ramp: r[0], splat: r.slice(0, 4), ...(r.length > 4 ? { splat2: r.slice(4, 8) } : {}), ...F.o, forgeFamily: name });
  m.userData.forgeFamily = { name, n: r.length, noShadow: !!F.noShadow };
  famCache[name] = m;
  return m;
}
/** a virtual material in a family: slot (or slots [a, b] picked per vertex by the geometry's own colour blend) */
export function inFamily(name, slot, light = 0, perVertex = false) {
  const real = family(name);
  const slots = Array.isArray(slot) ? slot : [slot, slot];
  return { isVirtual: true, real, slots, light, perVertex, userData: real.userData };
}

export function forgeMats() {
  if (mats) return mats;
  defineRamps();
  const P2 = (o) => makeVaryingMaterial(o);
  // the patterned surfaces keep their own pattern: one pair each
  const pairs = {
    blocks: P2({ ramp: 'fforges.stone', ramp2: 'fforges.stone', grain: 0.4, pattern: 'blocks', patternSize: [0.52, 0.3], patternAmt: 0.75, mottle: 0.3, mottleScale: 3, sunK: 0.55, skyK: 0.24 }),
    bricks: P2({ ramp: 'fforges.brick', ramp2: 'fforges.brick', grain: 0.38, pattern: 'bricks', patternSize: [0.3, 0.13], patternAmt: 0.8, mottle: 0.3, mottleScale: 2.5, sunK: 0.55, skyK: 0.22 }),
    planks: P2({ ramp: 'fforges.board', ramp2: 'fforges.timber', grain: 0.36, pattern: 'planks', patternSize: [2.0, 0.17], patternAmt: 0.7, sunK: 0.5, skyK: 0.22 }),
    roof: P2({ ramp: 'fforges.tile', ramp2: 'fforges.sheet', grain: 0.4, pattern: 'tiles', patternSize: [0.3, 0.22], patternAmt: 0.8, mottle: 0.45, mottleScale: 2.5, sunK: 0.55, skyK: 0.26 }),
    sheets: P2({ ramp: 'fforges.sheet', ramp2: 'fforges.rust', grain: 0.35, pattern: 'planks', patternSize: [1.2, 0.62], patternAmt: 0.75, mottle: 0.5, mottleScale: 2, sunK: 0.55, skyK: 0.26 }),
  };
  const V = (real, blend, light = 0) => ({ isVirtual: true, real, blend, light, userData: real.userData });
  const f = inFamily;
  mats = {
    iron: f('metal', 0), rust: f('metal', 1), steel: f('metal', 2), brass: f('metal', 3), leather: f('metal', 4), brassL: f('metal', 3), copper: f('metal', 5), soot: f('metal', 6),
    stone: f('earth', 0), brick: f('earth', 1), bark: f('earth', 2), grain: f('earth', 3), sand: f('earth', 4),
    ash: f('rubble', 0), coal: f('rubble', 1), ore: f('rubble', 2),
    timber: f('streak', 0), board: f('streak', 1), oak: f('streak', 2), grip: f('streak', 3),
    blocks: V(pairs.blocks, 0),
    bricks: V(pairs.bricks, 0),
    plank: V(pairs.planks, 0), plankDark: V(pairs.planks, 1),
    tile: V(pairs.roof, 0),
    sheet: V(pairs.sheets, 0), sheetRust: V(pairs.sheets, 1),
    // the quench water: flat, dark, a little shine; no snow or ash cover on it
    water: makeMaterial({ ramp: 'fforges.water', grain: 0.15, mottle: 0.3, mottleScale: 3, sunK: 0.35, skyK: 0.45, speckle: 0, snow: 0, wet: 0, outline: 0.3, lift: 0.04 }),
    // lantern glass in the foundry's rack: a dim amber that warms at night
    glass: makeMaterial({ ramp: 'fforges.glass', grain: 0.15, snow: 0, wet: 0, outline: 0.6, lift: 0.02, sunK: 0.3, speckle: 0, emissive: [0.9, 0.55, 0.22], emissiveNight: 0.35, emissiveDay: 0.0, glow: 0.3 }),
  };
  mats.pairs = pairs;
  return mats;
}

/**
 * A forge's own hot materials (one set per forge, so each one's glow is driven on its own): the coals alight and
 * the glow inside its mouth. `id` keeps them apart in the material cache. drive(level, flare) sets them.
 */
export function hotMats(id) {
  defineRamps();
  const coals = makeMaterial({
    ramp: 'fforges.ember', grain: 0.35, mottle: 0.4, mottleScale: 10, snow: 0, wet: 0, outline: 0.35, lift: 0.18, sunK: 0.15, skyK: 0.1,
    emissive: [1.7, 0.52, 0.12], emissiveDay: 0, emissiveNight: 0, glow: 1.25, emissiveFlicker: 'brazier', heat: 0, heatId: id, speckle: 0.6,
  });
  const mouth = makeMaterial({
    ramp: 'fforges.furnace', grain: 0.4, mottle: 0.6, mottleScale: 4, snow: 0, wet: 0, outline: 0, lift: 0.1, sunK: 0.05, skyK: 0.05,
    // (look round 4, R4-L4: a hot yellow core in a lit hearth, was [1.5, 0.45, 0.1] at 0.7)
    emissive: [2.0, 0.95, 0.3], emissiveDay: 0, emissiveNight: 0, glow: 1.0, emissiveFlicker: 'brazier', heat: 0, heatId: id + ':mouth', speckle: 0,
  });
  return {
    coals,
    mouth,
    /** k 0..1 how alight (0 cold), heat 0..1, flare 0..1 (a pull on the bellows, the strike: the hood's lip and the
     *  mouth flare up over the coals; R2-F3) */
    drive(k, heat = k, flare = 0) {
      const e = Math.max(0, k);
      coals.uniforms.uEmissiveDay.value = 0.55 * e;
      coals.uniforms.uEmissiveNight.value = 0.35 * e;
      coals.uniforms.uLift.value = -0.12 + 0.3 * Math.min(1, e);
      coals.uniforms.uHeat.value = 0.75 * Math.min(1, heat);
      const f = 1 + 1.1 * flare;
      mouth.uniforms.uEmissiveDay.value = 0.9 * e * f;
      mouth.uniforms.uEmissiveNight.value = 0.1 * e * f;
      mouth.uniforms.uLift.value = -0.35 + 0.45 * Math.min(1, e);
      mouth.uniforms.uHeat.value = 0.6 * Math.min(1, heat);
    },
  };
}

/** every geometry of a merge with the same attributes: position, normal, uv, color, and aSplat(2) where the family has them */
function normalize(g, keys) {
  const n = g.index ? g.toNonIndexed() : g;
  if (!n.attributes.normal) n.computeVertexNormals();
  const count = n.attributes.position.count;
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  if (keys.color && !n.attributes.color) {
    const c = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c[i * 3] = 0.5;
    n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  }
  for (const k of ['aSplat', 'aSplat2']) if (keys[k] && !n.attributes[k]) n.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(count * 4), 4));
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k) && !keys[k]) n.deleteAttribute(k);
  return n;
}
/** merge a material's parts (keeps the families' aSplat attributes, which the engine's merge drops) */
export function fmerge(list, mat) {
  const src = list.filter(Boolean);
  const keys = { color: !!mat.vertexColors, aSplat: src.some((g) => g.attributes.aSplat), aSplat2: src.some((g) => g.attributes.aSplat2) };
  const l = src.map((g) => normalize(g, keys));
  return l.length ? mergeGeometries(l, false) : new THREE.BufferGeometry();
}

/** a Builder that understands the virtual materials above (families and pairs) */
export class FBuilder extends Builder {
  add(geom, material, matrix = null) {
    if (material && material.isVirtual) {
      const g = geom.index ? geom.toNonIndexed() : geom.clone();
      const n = g.attributes.position.count;
      const src = g.attributes.color;
      const c = new Float32Array(n * 3);
      if (material.slots) {
        const fam = material.real.userData.forgeFamily;
        const s1 = new Float32Array(n * 4);
        const s2 = fam.n > 4 ? new Float32Array(n * 4) : null;
        for (let i = 0; i < n; i++) {
          c[i * 3] = (src ? src.getX(i) : 0.5) + material.light;
          c[i * 3 + 2] = src ? src.getZ(i) : 0;
          const slot = material.slots[material.perVertex && src && src.getY(i) > 0.5 ? 1 : 0];
          if (slot < 4) s1[i * 4 + slot] = 1;
          else s2[i * 4 + slot - 4] = 1;
        }
        g.setAttribute('aSplat', new THREE.Float32BufferAttribute(s1, 4));
        if (s2) g.setAttribute('aSplat2', new THREE.Float32BufferAttribute(s2, 4));
      } else {
        for (let i = 0; i < n; i++) {
          c[i * 3] = (src ? src.getX(i) : 0.5) + material.light;
          c[i * 3 + 1] = material.blend;
          c[i * 3 + 2] = src ? src.getZ(i) : 0;
        }
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      return super.add(g, material.real, matrix);
    }
    return super.add(geom, material, matrix);
  }
  /**
   * one mesh per material in a group; o.castShadow (default true; the rubble family never casts), o.renderOrder (the
   * big static sites draw before the ground they stand on, so it is not shaded under them)
   */
  build({ name = 'part', castShadow = true, renderOrder = 0 } = {}) {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(fmerge(list, mat), mat);
      const fam = mat.userData.forgeFamily;
      mesh.name = `${name}:${fam ? fam.name : mat.userData.isle?.ramp || 'mat'}`;
      if (castShadow && !fam?.noShadow) mesh.layers.enable(LAYER_SHADOW);
      mesh.renderOrder = renderOrder;
      mesh.geometry.computeBoundingSphere();
      group.add(mesh);
    }
    return group;
  }
}

/** collect parts with a builder, then merge per material into Map(material -> geometry) for instancing */
export function proto(fn) {
  const b = new FBuilder();
  fn(b);
  const out = new Map();
  for (const [mat, list] of b.parts) out.set(mat, fmerge(list, mat));
  return out;
}

/** instanced copies of a multi-material proto: one InstancedMesh per material; items [{ x, y, z, ry, s }] */
export function placeProto(parent, pr, items, { name = 'proto', castShadow = true } = {}) {
  const meshes = [];
  for (const [mat, geo] of pr) {
    const m = instances(geo, mat, items.length ? items : [{ x: 0, y: -999, z: 0, s: 0 }], { castShadow, name: `${name}:${mat.userData.isle?.ramp || 'mat'}` });
    parent.add(m);
    meshes.push(m);
  }
  return meshes;
}

/** linear colour from a hex (particles; precompute, no per-frame allocation) */
export const lin = (hex) => hexToLinear(hex);
