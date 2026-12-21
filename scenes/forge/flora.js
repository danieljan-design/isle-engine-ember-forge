import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';
import { Particles } from '../../engine/particles.js';
import { hexToLinear } from '../../engine/palette.js';
import { groundFor } from '../../engine/ground.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import './flora-ramps.js';
import { charredTree, fern, lilyClump, mushrooms, ashTuft, redShrub, lichenPatch, mossCushion, pottedPlant } from './flora-models.js';
import { Geo } from '../homestead/flora-geo.js';
import { ashwoodTree, ASHWOOD_SPECS, hangingRoots } from './flora-ashwood.js';
import { planFlora, Batch, baseHeight, WIND_DIR, compose, faceQuat } from './flora-place.js';

// Plants of Ember Forge (flora module, DESIGN.md section 5): sparse and tough life that makes the black volcano feel
// alive and cozy. Charred dead trees (black, twisted, embers smouldering in cracks of the bark and in a hollow at the
// foot, now and then a crows' nest of twigs), hardy dark ferns in the sheltered pockets, fire lilies by the lava (red-
// orange with a glowing heart, open by day, closed at night, swaying in the hot wind), glowing amber mushrooms in the
// Old Mine and the shady corners, ash grass on the slopes, rust and ochre lichen on the basalt, hardy dark red shrubs
// on the outer slopes, moss on the old flows by the quench pools' damp (and addPots for potted plants anyone wants on
// a sill or a step: the buildings draw their own window boxes). Everything is instanced and seeded; motion runs from
// the simulation time.
//
// It reacts to the weather (sways hard in the Fire blizzard, the embers fanned brighter, sparks streaming downwind;
// ash settles on leaves and branches in Ash fall through the engine's ash cover) and to the smith (his hammer slam
// sends a shiver through every plant near it, the trees let fall ash and sparks; walking through ferns, lilies and
// grass rustles them). Notes and the API: docs/forge/flora.md.
//
// Returns (ctx.modules.flora, also window.__forge.flora.api):
//   trees: [{ x, y, z, top, h, r, col, v, perches: [[x, y, z]], nest: [x, y, z] | null }]   charred trees
//   perches: [{ x, y, z, tree }]                    limb tops (ravens), every tree's
//   ferns, lilies, mushrooms, shrubs, moss: [{ x, y, z, r }]
//   lilyOpen() -> 0..1 how open the lilies are now; setLilies(k | null) holds them at k (null: the clock again)
//   shiver(x, z, r = 2.5, k = 1)                    a slam's shiver at (x, z) (any module can call it)
//   nearestTree(x, z, maxD) -> tree | null; clearGround(test(x, z)) hides the ground cover where test is true
//   addPots([{ x, y, z, ry, kind }]) potted plants (kind 0 fern, 1 red shrublet, 2 fire lily); returns how many
//   smoulder(k) the trees' embers glow (1 as built; the quest or capture can raise it), stats(), update(dt, t)

const TAU = Math.PI * 2;

// charred tree variants (r = the trunk's radius at the foot)
const TREE_SPECS = [
  { h: 3.3, r: 0.23, limbs: 2, lean: 0.35, cracks: 2, knots: 0.5 },
  { h: 4.1, r: 0.27, limbs: 3, lean: 0.3, cracks: 3, hollow: true, broken: true },
  { h: 4.8, r: 0.3, limbs: 3, lean: 0.45, cracks: 3, nest: true },
  { h: 5.6, r: 0.34, limbs: 4, lean: 0.4, cracks: 4, hollow: true },
  { h: 6.4, r: 0.38, limbs: 3, lean: 0.5, cracks: 5, hollow: true, broken: true, nest: true },
];
// lily clump variants: stems each, and when each opens (hours later or earlier than the rest), so a bank of lilies
// opens and closes in a ripple, not all at once
const LILY_N = [2, 3, 4, 5];
const LILY_OFS = [-0.4, -0.05, 0.25, 0.55];
const STAGES = [0, 0.25, 0.5, 0.75, 1];
const MUSH_SPECS = [[3, 0.9], [4, 1.05], [6, 0.95]];
const FERN_SIZES = [0.85, 1.0, 1.15];

export async function build(ctx) {
  const { scene, world, env, layout: L, rig } = ctx;
  const t0 = performance.now();
  const T = ctx.modules?.terrain || null;
  const H = T?.heightAt || L.height;

  // ---- materials ----
  // a tree's bark (its nest's twigs too) and its embers share one sway (same wind and windHeight), so the embers stay
  // in the cracks
  const treeSway = { wind: 0.05, windHeight: 7 };
  // a lily's leaves, petals and heart share one sway
  const lilySway = { wind: 0.16, windHeight: 0.62 };
  const shrubSway = { wind: 0.05, windHeight: 1.1 };
  const M = {
    bark: makeVaryingMaterial({ ramp: 'fflora.char', ramp2: 'fflora.charWarm', grain: 0.4, pattern: 'blocks', patternSize: [0.2, 0.13], patternAmt: 0.55, mottle: 0.2, mottleScale: 1.3, sunK: 0.55, skyK: 0.24, lift: 0.02, outline: 0.8, snow: 0.7, ...treeSway }),
    ember: makeVaryingMaterial({ ramp: 'fflora.ember', grain: 0.2, speckle: 0, ditherW: 0.3, sunK: 0.1, skyK: 0.05, lift: 0.42, emissive: [1.5, 0.52, 0.12], emissiveDay: 0.55, emissiveNight: 0.95, glow: 0.22, emissiveFlicker: { kind: 'brazier', amt: 0.4 }, outline: 0, snow: 0, wet: 0, ...treeSway }),
    fern: makeVaryingMaterial({ ramp: 'fflora.fern', ramp2: 'fflora.fernRust', doubleSide: true, grain: 0.35, mottle: 0.15, wrap: 0.4, sunK: 0.6, skyK: 0.3, lift: 0.03, wind: 0.08, windHeight: 0.8, flutter: 0.012, outline: 0.55, snow: 0.5, ditherW: 0.15 }),
    lily: makeVaryingMaterial({ ramp: 'fflora.lily', ramp2: 'fflora.lilyLeaf', doubleSide: true, grain: 0.25, speckle: 0.6, wrap: 0.35, sunK: 0.6, skyK: 0.3, lift: 0.05, outline: 0.5, snow: 0.3, ...lilySway }),
    heart: makeMaterial({ ramp: 'fflora.lilyHeart', grain: 0.1, speckle: 0, sunK: 0.2, skyK: 0.1, lift: 0.38, emissive: [1.5, 0.78, 0.22], emissiveDay: 0.22, emissiveNight: 1.0, glow: 0.65, emissiveFlicker: { kind: 'moth', amt: 0.15 }, outline: 0, snow: 0, wet: 0, ...lilySway }),
    cap: makeVaryingMaterial({ ramp: 'fflora.cap', ramp2: 'fflora.gill', grain: 0.3, mottle: 0.2, wrap: 0.3, sunK: 0.6, skyK: 0.3, lift: 0.04, outline: 0.6, snow: 0.6, emissive: [0.6, 0.26, 0.06], emissiveDay: 0.0, emissiveNight: 0.1, glow: 0, emissiveFlicker: { kind: 'breath', amt: 0.3 } }),
    // the gills and the spots: pale by day, glowing amber at night
    capGlow: makeVaryingMaterial({ ramp: 'fflora.capSpot', ramp2: 'fflora.gill', grain: 0.2, speckle: 0.5, wrap: 0.3, sunK: 0.5, skyK: 0.3, lift: 0.04, outline: 0.3, snow: 0.2, emissive: [1.25, 0.6, 0.16], emissiveDay: 0.0, emissiveNight: 1.0, glow: 0.28, emissiveFlicker: { kind: 'breath', amt: 0.3 } }),
    grass: makeVaryingMaterial({ splat: ['fflora.ashStraw', 'fflora.ashSage', 'fflora.ashPale', 'fflora.ashRust'], doubleSide: true, outline: 0, wind: 0.22, windHeight: 0.5, grain: 0.3, sunK: 0.4, skyK: 0.24, lift: -0.04, snow: 0 }),
    shrubCore: makeVaryingMaterial({ ramp: 'fflora.redleaf', ramp2: 'fflora.redleafDeep', doubleSide: true, grain: 0.35, mottle: 0.2, mottleScale: 1.2, wrap: 0.45, leafCut: 0.2, sunK: 0.62, skyK: 0.28, lift: 0.03, ditherW: 0.12, outline: 0.62, shadowRecv: 0.6, snow: 0.45, leafCells: { size: 0.24, tilt: 1.0, line: 0.36, var: 0.14, mix: 0.3, capLift: 0.1, lime: 0 }, ...shrubSway }),
    lichen: makeVaryingMaterial({ ramp: 'fflora.lichenRust', ramp2: 'fflora.lichenOchre', grain: 0.55, mottle: 0.3, mottleScale: 2, sunK: 0.42, skyK: 0.26, lift: -0.02, outline: 0, snow: 0.3, ditherW: 0.3 }),
    moss: makeVaryingMaterial({ ramp: 'fflora.moss', ramp2: 'fflora.mossDamp', grain: 0.45, mottle: 0.3, wrap: 0.4, sunK: 0.5, skyK: 0.3, lift: 0.03, outline: 0.35, snow: 0.4 }),
    // (Lowlands) the Ashwood's living trees: dark furrowed bark, ember-red crowns lit as one mass (leaf cells) that glow
    // softly at night, and the roots hanging through the Old Lava Tube's roof
    awBark: makeVaryingMaterial({ ramp: 'fflora.awBark', ramp2: 'fflora.awBarkRoot', grain: 0.45, pattern: 'streaks', patternSize: [0.16, 0.8], patternAmt: 0.6, sunK: 0.5, skyK: 0.22, lift: 0.0, outline: 0.8, snow: 0.6, wind: 0.035, windHeight: 9 }),
    // (look round 2, R2-FL1) the crowns no longer glow as a mass at night: they darken to wine (the lift in update())
    // and the glow sits in points of ember in their seams (awEmber); ragged rims
    // (look round 3, R3-FL1: the clusters read as faceted balls by day, one tone a facet) smaller leaf cells tilted
    // harder, so each cluster breaks into many lit tops and dark undersides; more ragged rims (leafCut) and a few cells
    // cut away at the silhouette (cut), so each cluster's edge has gaps
    awLeaf: makeVaryingMaterial({ ramp: 'fflora.awLeaf', ramp2: 'fflora.awLeafWarm', grain: 0.4, mottle: 0.25, mottleScale: 1.4, wrap: 0.45, leafCut: 0.5, wind: 0.035, windHeight: 9, sunK: 0.55, skyK: 0.26, lift: 0.0, ditherW: 0.14, outline: 0.75, shadowRecv: 0.7, snow: 0.5, leafCells: { size: 0.32, tilt: 1.15, line: 0.5, var: 0.22, mix: 0.12, cut: 0.18, capLift: 0.08, capTop: 1, mass: 1, lime: 0 } }),
    // the Ashwood's embers: cracks in the bark, points caught in the crowns' seams (a few orange flecks by day, the
    // crowns' glow at night), the fire scars and the snags' hollows; the trees' own sway so they stay put
    awEmber: makeVaryingMaterial({ ramp: 'fflora.ember', grain: 0.2, speckle: 0, ditherW: 0.3, sunK: 0.1, skyK: 0.05, lift: 0.3, emissive: [1.45, 0.5, 0.11], emissiveDay: 0.32, emissiveNight: 0.9, glow: 0.25, emissiveFlicker: { kind: 'brazier', amt: 0.45 }, outline: 0, snow: 0, wet: 0, wind: 0.035, windHeight: 9 }),
    awRoot: makeVaryingMaterial({ ramp: 'fflora.awRoot', ramp2: 'fflora.awRootTip', grain: 0.4, sunK: 0.45, skyK: 0.25, lift: 0.06, outline: 0.6, snow: 0 }),
    pot: makeVaryingMaterial({ ramp: 'fflora.pot', ramp2: 'fflora.potSoil', grain: 0.35, sunK: 0.55, skyK: 0.25, outline: 0.75, snow: 0.6 }),
  };
  const swayMats = {
    tree: [M.bark, M.ember, M.awBark, M.awLeaf, M.awEmber],
    small: [M.fern, M.lily, M.heart, M.grass],
    shrub: [M.shrubCore],
  };
  const windBase = new Map(Object.values(swayMats).flat().map((m) => [m, m.uniforms.uWindAmt?.value ?? 0]));
  const emberBase = { day: M.ember.uniforms.uEmissiveDay.value, night: M.ember.uniforms.uEmissiveNight.value };
  const awEmberBase = { day: M.awEmber.uniforms.uEmissiveDay.value, night: M.awEmber.uniforms.uEmissiveNight.value };
  const awLeafLift = M.awLeaf.uniforms.uLift.value;
  const capLift = M.cap.uniforms.uLift.value;
  const heartNight = M.heart.uniforms.uEmissiveNight.value;

  // ---- models ----
  const treeModels = TREE_SPECS.map((spec, v) => {
    const m = charredTree(spec, 31 + v * 11);
    return { m, bark: m.bark.build(), embers: m.embers.build(), h: m.height, crown: m.crown, r: m.r, tris: m.bark.tris + m.embers.tris };
  });
  const fernModels = FERN_SIZES.map((sz, v) => fern(200 + v, sz).build());
  // (a clump's leaves and stems ride in each stage's petal geometry, on the petals' ramp2: one draw for both)
  const lilyModels = LILY_N.map((n, v) => {
    const l = lilyClump(300 + v * 3, n, STAGES);
    return { petals: l.petals.map((g) => new Geo().add(l.leaves).add(g).build()), hearts: l.hearts.map((g) => g.build()), heads: l.heads, tris: l.leaves.tris + l.petals[4].tris + l.hearts[4].tris };
  });
  const mushModels = MUSH_SPECS.map(([n, sz], v) => {
    const m = mushrooms(400 + v, n, sz);
    return { caps: m.caps.build(), glow: m.glow.build() };
  });
  const tuftLean = Math.atan2(WIND_DIR.z, WIND_DIR.x);
  const tuftModels = [0, 1, 2].map((v) => ashTuft(500 + v, tuftLean).build());
  // (the leaf sprays ride in the mound's geometry: one draw per shrub variant)
  const shrubModels = [0, 1, 2].map((v) => {
    const s = redShrub(600 + v, [0.62, 0.74, 0.86][v], [0.6, 0.68, 0.76][v]); // (FL2: smaller)
    return { core: new Geo().add(s.core).add(s.leaves).build() };
  });
  const ashModels = ASHWOOD_SPECS.map((_, v) => {
    const t = ashwoodTree(v);
    return { bark: t.bark.build(), leaves: t.leaves.build(), embers: t.embers.build(), h: t.height, crown: t.crown, trunkR: t.trunkR, snag: t.snag, tris: t.bark.tris + t.leaves.tris + t.embers.tris, parts: [t.bark.tris, t.leaves.tris, t.embers.tris] };
  });
  const rootModels = [0, 1, 2].map((v) => hangingRoots(950 + v, [0.9, 1.3, 1.7][v]).build());
  const lichenModels = [0, 1].map((v) => lichenPatch(700 + v, [0.32, 0.46][v]).build());
  const mossModels = [0, 1].map((v) => mossCushion(800 + v, [0.4, 0.55][v]).build());

  // ---- the layout ----
  const lab = ctx.params?.get('flora') === 'lab';
  // the terrain's basalt columns and boulders: its own plans when it hands them over, else the same plans worked out
  // again from its planners (deterministic: the same columns and boulders it drew)
  let columns = T?.columns || null, boulders = T?.boulders || null;
  if (!lab && T && (!columns || !boulders)) {
    try {
      if (!columns) {
        const C = await import('./terrain-columns.js');
        columns = C.planColumns({ heightAt: H, weightsAt: (x, z) => T.groundWeights(x, z) }).items;
      }
      if (!boulders) {
        const R = await import('./terrain-rocks.js');
        boulders = R.planRocks({ heightAt: H }).boulders;
      }
    } catch (e) {
      console.warn('[flora] the terrain\'s columns and rocks could not be read; lichen grows on the ground only', e);
    }
  }
  const plan = lab ? labPlan(ctx, L) : planFlora(L, T, H, { trees: treeModels.map((t) => ({ crown: t.crown, h: t.h })), ashTrees: ashModels.map((t) => ({ crown: t.crown, h: t.h })), lilyVariants: LILY_N.length, columns, boulders });
  const tPlan = performance.now();

  // (perf, Nov 30) heavy sets (16k triangles and up) split into 30 m cells, with a whole mesh per set below ppu 5 (flora-place.js Batch);
  // the grass, lichen and moss hide when zoomed out anyway, so they need no whole
  const cellOpts = ctx.perfOff ? {} : { cell: 30, minTris: 16000, far: 5, noWhole: (tag) => /^(grass|lichen|moss)/.test(tag) };
  const treesB = new Batch('trees', cellOpts);
  const smallB = new Batch('small', cellOpts);
  const groundB = new Batch('ground', cellOpts);
  const ground = groundFor(ctx);
  const out = { trees: [], perches: [], ashTrees: [], ferns: [], lilies: [], mushrooms: [], shrubs: [], moss: [] };
  // (Lowlands) one mesh per model, material and lobe, so each lobe's plants are culled with their own bounds: a plan
  // item's tag takes its lobe (the heart's keep their old tags)
  const lt = (tag, p) => (p.lobe && p.lobe !== 'heart' ? `${tag}:${p.lobe}` : tag);
  // every plant that can shiver: { x, z, recs, amp, kind, cool, t, ... } (filled below, gridded for the slam)
  const plants = [];
  const plant = (x, z, recs, amp, kind) => {
    const p = { x, z, recs, amp, kind, cool: 0, t: -1, dx: 0, dz: 0, k: 0, ph: 0 };
    plants.push(p);
    return p;
  };

  // charred trees
  const glowPts = []; // world points where the embers smoulder: [x, y, z, tree index]
  for (const p of plan.trees) {
    const md = treeModels[p.v];
    const y = baseHeight(H, p.x, p.z, md.r * 1.6 * p.s) - 0.1;
    const item = { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light };
    const recs = [treesB.add(md.bark, M.bark, item, { tag: 'bark' }), treesB.add(md.embers, M.ember, { ...item, light: 0 }, { tag: 'embers', castShadow: false })];
    const col = clamp(md.r * p.s * 1.25 + 0.08, 0.25, 0.55);
    world.addCollider({ x: p.x, z: p.z, r: col });
    ground.add({ x: p.x, z: p.z, rx: 0.75 + md.r * 1.5, rz: 0.6 + md.r * 1.2, strength: 0.42, lean: 0.3 });
    const c = Math.cos(p.ry), s = Math.sin(p.ry);
    // model to world (three.js turn about y: x' = x cos + z sin, z' = -x sin + z cos)
    const W = ([mx, my, mz]) => [p.x + (mx * c + mz * s) * p.s, y + my * p.s, p.z + (-mx * s + mz * c) * p.s];
    const ti = out.trees.length;
    const perches = md.m.perches.map(W);
    const tree = { x: p.x, y, z: p.z, top: y + md.h * p.s, h: md.h * p.s, r: md.crown * p.s, col, v: p.v, perches, nest: md.m.nest ? W(md.m.nest) : null };
    out.trees.push(tree);
    for (const q of perches) out.perches.push({ x: q[0], y: q[1], z: q[2], tree: ti });
    for (const g of md.m.glows) glowPts.push([...W(g), ti]);
    const pl = plant(p.x, p.z, recs, 0.05, 'tree');
    pl.tree = tree;
  }
  // shrubs
  for (const p of plan.shrubs) {
    const md = shrubModels[p.v];
    const y = p.y ?? baseHeight(H, p.x, p.z, 0.5 * p.s) - 0.08;
    const item = { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light };
    const recs = [smallB.add(md.core, M.shrubCore, item, { tag: lt('shrub', p) })];
    if (!p.noCol) world.addCollider({ x: p.x, z: p.z, r: 0.42 * p.s });
    ground.add({ x: p.x, z: p.z, rx: 0.75 * p.s, rz: 0.62 * p.s, strength: 0.45, lean: 0.25 });
    out.shrubs.push({ x: p.x, y, z: p.z, r: 0.8 * p.s });
    plant(p.x, p.z, recs, 0.16, 'shrub');
  }
  // ferns
  for (const p of plan.ferns) {
    const y = p.y ?? baseHeight(H, p.x, p.z, 0.3 * p.s) - 0.03;
    const rec = smallB.add(fernModels[p.v], M.fern, { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light }, { tag: lt('fern', p), castShadow: false });
    out.ferns.push({ x: p.x, y, z: p.z, r: FERN_SIZES[p.v] * p.s });
    plant(p.x, p.z, [rec], 0.3, 'fern');
  }
  // fire lilies (the petals and hearts in meshes of their own per variant: they swap stage geometry as the day goes)
  for (const p of plan.lilies) {
    const md = lilyModels[p.v];
    const y = H(p.x, p.z) - 0.03;
    const item = { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light };
    const recs = [
      smallB.add(md.petals[2], M.lily, item, { tag: lt(`lilyPetals:${p.v}`, p), castShadow: false }),
      smallB.add(md.hearts[2], M.heart, { ...item, light: 0 }, { tag: lt(`lilyHearts:${p.v}`, p), castShadow: false }),
    ];
    out.lilies.push({ x: p.x, y, z: p.z, r: 0.35 * p.s, v: p.v });
    plant(p.x, p.z, recs, 0.4, 'lily');
  }
  // glowing mushrooms
  for (const p of plan.mushrooms) {
    const md = mushModels[p.v];
    const y = baseHeight(H, p.x, p.z, 0.15 * p.s) - 0.02;
    const item = { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light };
    const recs = [smallB.add(md.caps, M.cap, item, { tag: lt('caps', p), castShadow: false }), smallB.add(md.glow, M.capGlow, item, { tag: lt('capGlow', p), castShadow: false })];
    out.mushrooms.push({ x: p.x, y, z: p.z, r: 0.3 * p.s, mine: !!p.mine });
    plant(p.x, p.z, recs, 0.18, 'mushroom');
  }
  // a few small warm lights where the mushrooms crowd round the Old Mine (night only, low priority: the first to go
  // when the town's lamps need the slots)
  const mushLights = [];
  {
    const S = L.SITES;
    const mine = out.mushrooms.filter((m) => S.mine && Math.hypot(m.x - S.mine.x, m.z - S.mine.z) < 9);
    const picked = [];
    for (const m of mine) {
      if (picked.length >= 3) break;
      const crowd = mine.filter((q) => Math.hypot(q.x - m.x, q.z - m.z) < 2.2).length;
      if (crowd < 2 || picked.some((q) => Math.hypot(q.x - m.x, q.z - m.z) < 4)) continue;
      picked.push(m);
    }
    for (const m of picked) {
      const l = ctx.engine?.addLight?.({ pos: [m.x, m.y + 0.45, m.z], radius: 2.3, color: '#ffae5c', intensity: 1.5, flicker: 'breath', flickerAmt: 0.25, night: true, seed: m.x * 3.1 + m.z, priority: 0 });
      if (l) mushLights.push(l);
    }
  }
  // moss
  for (const p of plan.moss) {
    const y = H(p.x, p.z) - 0.04;
    groundB.add(mossModels[p.v], M.moss, { x: p.x, y, z: p.z, ry: p.ry, s: p.s, light: p.light }, { tag: lt('moss', p), castShadow: false });
    out.moss.push({ x: p.x, y, z: p.z, r: 0.45 * p.s });
  }
  // lichen, lying on the face it grows on
  for (const p of plan.lichen) {
    const y = p.y ?? H(p.x, p.z) + 0.005;
    groundB.add(lichenModels[p.v], M.lichen, { x: p.x, y, z: p.z, q: faceQuat(p.nx, p.ny, p.nz, p.ry), s: p.s, light: p.light }, { tag: lt('lichen', p), castShadow: false });
  }
  // ash grass (no turn: every tuft leans downwind)
  for (const p of plan.tufts) {
    const rec = groundB.add(tuftModels[p.v], M.grass, { x: p.x, y: p.y ?? H(p.x, p.z) - 0.03, z: p.z, ry: 0, s: p.s, light: p.light }, { tag: lt('grass', p), castShadow: false });
    plant(p.x, p.z, [rec], 0.45, 'grass');
  }

  // (Lowlands) the Ashwood's trees: bark and crown share the instance and one sway; a collider at the trunk, a soft
  // pool under the crown
  for (const p of plan.ashTrees || []) {
    const md = ashModels[p.v];
    const y = baseHeight(H, p.x, p.z, md.trunkR * 1.8 * p.s) - 0.12;
    const item = { x: p.x, y, z: p.z, ry: p.ry, s: p.s, sy: p.sy ?? 1, light: p.light };
    const recs = [
      treesB.add(md.bark, M.awBark, item, { tag: lt('awBark', p) }),
      treesB.add(md.leaves, M.awLeaf, item, { tag: lt('awLeaves', p) }),
      treesB.add(md.embers, M.awEmber, { ...item, light: 0 }, { tag: lt('awEmbers', p), castShadow: false }),
    ];
    const col = clamp(md.trunkR * p.s * 1.3, 0.3, 0.75);
    world.addCollider({ x: p.x, z: p.z, r: col });
    // (R2-FL1) the wood's floor darker under the crowns: a deeper pool under each tree, a wide soft one under its crown
    ground.add({ x: p.x, z: p.z, rx: 0.9 + md.trunkR * 2 * p.s, rz: 0.75 + md.trunkR * 1.7 * p.s, strength: 0.6, lean: 0.3 });
    ground.add({ x: p.x, z: p.z, rx: 0.8 + md.crown * 0.75 * p.s, rz: 0.7 + md.crown * 0.62 * p.s, strength: 0.4, lean: 0.9 });
    if (md.snag) {
      // the broken tree's dead snag beside it (model to world, as the charred trees' perches)
      const c = Math.cos(p.ry), sn = Math.sin(p.ry);
      const sx = p.x + (md.snag[0] * c + md.snag[1] * sn) * p.s, sz = p.z + (-md.snag[0] * sn + md.snag[1] * c) * p.s;
      world.addCollider({ x: sx, z: sz, r: clamp(0.3 * p.s, 0.25, 0.4) });
      ground.add({ x: sx, z: sz, rx: 0.75, rz: 0.6, strength: 0.45, lean: 0.3 });
    }
    out.ashTrees.push({ x: p.x, y, z: p.z, top: y + md.h * p.s * (p.sy ?? 1), h: md.h * p.s * (p.sy ?? 1), r: md.crown * p.s, col, v: p.v });
    plant(p.x, p.z, recs, 0.025, 'awtree');
  }
  // (Lowlands) roots hanging through the Old Lava Tube's roof (no shadows: they hang in the roof's own shade)
  for (const p of plan.roots || []) {
    treesB.add(rootModels[p.v], M.awRoot, { x: p.x, y: p.y, z: p.z, ry: p.ry, s: p.s, light: p.light }, { tag: lt('roots', p), castShadow: false });
  }

  treesB.build(scene);
  smallB.build(scene);
  groundB.build(scene);
  // the lily meshes per variant (their geometry swaps with the opening stage)
  const lilyMeshes = LILY_N.map((_, v) => ({ petals: smallB.byTag(`lilyPetals:${v}`), hearts: smallB.byTag(`lilyHearts:${v}`), stage: 2 }));
  const grassMeshes = groundB.byTag('grass');
  const lichenMeshes = groundB.byTag('lichen');
  const mossMeshes = groundB.byTag('moss');
  const groundCover = [...grassMeshes, ...smallB.byTag('fern'), ...smallB.byTag('lilyPetals'), ...smallB.byTag('lilyHearts'), ...smallB.byTag('caps'), ...smallB.byTag('capGlow'), ...mossMeshes];

  // the plants in a grid (4 m cells) for the slam and the smith's rustle
  const CELL = 4;
  const pgrid = new Map();
  for (const p of plants) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    if (!pgrid.has(k)) pgrid.set(k, []);
    pgrid.get(k).push(p);
  }
  const eachNear = (x, z, r, fn) => {
    const g0x = Math.floor((x - r) / CELL), g1x = Math.floor((x + r) / CELL);
    const g0z = Math.floor((z - r) / CELL), g1z = Math.floor((z + r) / CELL);
    for (let j = g0z; j <= g1z; j++) for (let i = g0x; i <= g1x; i++) {
      const list = pgrid.get(`${i},${j}`);
      if (list) for (const p of list) fn(p);
    }
  };

  // ---- potted plants (windowsills: buildings or props hand the spots over with addPots) ----
  const POT_CAP = 64;
  const potKinds = [0, 1, 2].map((k) => pottedPlant(900 + k, k));
  const potGeo = {
    pot: potKinds[0].pot.build(),
    fern: potKinds[0].fern.build(),
    red: potKinds[1].red.build(),
    lily: new Geo().add(potKinds[2].lilyLeaf).add(potKinds[2].petals).build(),
    heart: potKinds[2].heart.build(),
  };
  const potMesh = (geo, mat, name, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, POT_CAP);
    m.name = `flora:pots:${name}`;
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    if (shadow) m.layers.enable(LAYER_SHADOW);
    scene.add(m);
    return m;
  };
  const pots = {
    pot: potMesh(potGeo.pot, M.pot, 'pot'),
    fern: potMesh(potGeo.fern, M.fern, 'fern'),
    red: potMesh(potGeo.red, M.shrubCore, 'red'),
    lily: potMesh(potGeo.lily, M.lily, 'lily', false),
    heart: potMesh(potGeo.heart, M.heart, 'heart', false),
  };
  const potList = [];
  /** potted plants at the given spots ({ x, y, z, ry, kind 0 fern | 1 red | 2 lily, s }); returns how many were added */
  function addPots(list = []) {
    let n = 0;
    const push = (mesh, it) => {
      mesh.setMatrixAt(mesh.count, compose(it));
      mesh.count++;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = true;
    };
    for (const q of list) {
      if (!q || !Number.isFinite(q.x) || pots.pot.count >= POT_CAP) continue;
      const it = { x: q.x, y: q.y ?? H(q.x, q.z), z: q.z, ry: q.ry ?? 0, s: q.s ?? 1 };
      const kind = ((q.kind ?? potList.length) % 3 + 3) % 3;
      push(pots.pot, it);
      if (kind === 0) push(pots.fern, it);
      else if (kind === 1) push(pots.red, it);
      else {
        push(pots.lily, it);
        push(pots.heart, it);
      }
      potList.push({ ...it, kind });
      n++;
    }
    return n;
  }
  // ---- particles: sparks off the embers (glowing), ash shaken off (lit) ----
  const sparks = new Particles({ capacity: 420, lit: 0, name: 'flora:sparks' });
  sparks.points.renderOrder = 2;
  scene.add(sparks.points);
  const ash = new Particles({ capacity: 360, lit: 1, name: 'flora:ash' });
  ash.points.renderOrder = 2;
  scene.add(ash.points);
  const SPARK = [hexToLinear('#f6b552'), hexToLinear('#e67a29'), hexToLinear('#c24a18')];
  const LEAF = [hexToLinear('#6e1c18'), hexToLinear('#8a2a1a'), hexToLinear('#b03c1a')];
  const ASH = [hexToLinear('#6e6466'), hexToLinear('#584e52'), hexToLinear('#82786f')];
  const E = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, color: SPARK[0], glow: 0, gravity: 0, drag: 1, shape: 0 };
  const prng = new Rng(9101); // the particles' own stream (the layout never draws from it)
  const windNow = () => world.wind || ctx.modules?.sky?.wind || null;

  /** a spark or two rising off ember point g ([x, y, z]), carried by the wind */
  function sparkFrom(g, n, kick = 0) {
    const w = windNow();
    const ws = w ? w.strength(g[1]) : 0.3;
    const wx = w ? w.dir.x * ws : 0.2, wz = w ? w.dir.z * ws : 0.1;
    for (let i = 0; i < n; i++) {
      E.x = g[0] + prng.float(-0.06, 0.06);
      E.y = g[1] + prng.float(-0.05, 0.08);
      E.z = g[2] + prng.float(-0.06, 0.06);
      E.vx = wx * prng.float(0.6, 1.6) + prng.float(-0.15, 0.15) * (1 + kick);
      E.vz = wz * prng.float(0.6, 1.6) + prng.float(-0.15, 0.15) * (1 + kick);
      E.vy = prng.float(0.35, 0.9) * (1 + kick * 0.8);
      E.life = prng.float(0.9, 2.2);
      E.size = prng.chance(0.2) ? 2 : 1;
      E.color = SPARK[prng.int(0, 2)];
      E.glow = prng.float(1.2, 2.0);
      E.gravity = -0.12;
      E.drag = prng.float(0.5, 1.1);
      E.shape = 0;
      sparks.emit(E);
    }
  }
  /** a puff of ash off a shaken tree or shrub */
  function ashFrom(x, y, z, r, n) {
    const w = windNow();
    const wx = w ? w.dir.x * w.strength(y) : 0.2, wz = w ? w.dir.z * w.strength(y) : 0.1;
    for (let i = 0; i < n; i++) {
      const a = prng.float(0, TAU), rr = r * prng.float(0.2, 1);
      E.x = x + Math.cos(a) * rr;
      E.z = z + Math.sin(a) * rr;
      E.y = y + prng.float(-0.3, 0.3);
      E.vx = Math.cos(a) * prng.float(0.1, 0.5) + wx * prng.float(0.4, 1.0);
      E.vz = Math.sin(a) * prng.float(0.1, 0.5) + wz * prng.float(0.4, 1.0);
      E.vy = prng.float(-0.2, 0.4);
      E.life = prng.float(0.8, 1.7);
      E.size = prng.chance(0.25) ? 2 : 1;
      E.color = ASH[prng.int(0, 2)];
      E.glow = 0;
      E.gravity = prng.float(1.6, 2.8);
      E.drag = prng.float(1.4, 2.4);
      ash.emit(E);
    }
  }

  // ---- the shiver (a slam) and the rustle (the smith walking through) ----
  const active = [];
  function startShiver(p, dx, dz, k) {
    if (p.amp <= 0) return;
    const l = Math.hypot(dx, dz) || 1;
    p.dx = dx / l;
    p.dz = dz / l;
    p.k = Math.max(p.t >= 0 ? p.k * Math.exp(-2.6 * p.t) : 0, k);
    p.t = 0;
    p.ph = prng.float(0, 0.6);
    if (!p.on) {
      p.on = true;
      active.push(p);
    }
  }
  /** a shiver through every plant within reach of a slam at (x, z) (r: the slam's own radius, k its strength) */
  function shiver(x, z, r = 2.5, k = 1) {
    const R = Math.max(4, r * 3) * Math.min(1.5, Math.max(0.3, k));
    let n = 0;
    eachNear(x, z, R, (p) => {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d > R) return;
      const f = Math.pow(1 - d / R, 0.8) * k;
      startShiver(p, dx || 0.01, dz, f);
      n++;
      if (p.kind === 'tree' && f > 0.2) {
        const t = p.tree;
        ashFrom(t.x, t.y + t.h * 0.7, t.z, t.r * 0.8, Math.round(10 + 16 * f));
        const ti = out.trees.indexOf(t);
        for (const g of glowPts) if (g[3] === ti) sparkFrom(g, prng.int(2, 4), 1.4);
        world.emit?.('flora', { what: 'shake', x: t.x, y: t.y + t.h * 0.5, z: t.z, size: t.r, source: 'flora' });
      } else if (p.kind === 'shrub' && f > 0.35) ashFrom(p.x, H(p.x, p.z) + 0.6, p.z, 0.6, 4);
    });
    return n;
  }
  world.on?.((type, e) => {
    if (type === 'slam' && e && Number.isFinite(e.x)) shiver(e.x, e.z, e.r ?? 2.5, e.k ?? 1);
  });

  const clearGround = (test) => {
    let hidden = 0;
    for (const m of groundCover) {
      const a = m.instanceMatrix.array;
      let hit = false;
      for (let i = 0, o = 0; i < m.count; i++, o += 16) {
        if (a[o] === 0 && a[o + 5] === 0 && a[o + 10] === 0) continue;
        if (!test(a[o + 12], a[o + 14])) continue;
        for (let k = 0; k < 11; k++) a[o + k] = 0;
        hit = true;
        hidden++;
      }
      if (hit) m.instanceMatrix.needsUpdate = true;
    }
    // (their shiver would bring them back: drop them from the grid)
    for (const p of plants) {
      if (p.amp > 0 && p.kind !== 'tree' && p.kind !== 'shrub' && test(p.x, p.z)) p.amp = 0;
    }
    return hidden;
  };
  const nearestTree = (x, z, maxD = Infinity) => {
    let best = null, bd = maxD;
    for (const t of out.trees) {
      const d = Math.hypot(t.x - x, t.z - z) - t.col;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  };

  // ---- per frame ----
  let shown = '';
  let lilyHold = null;
  let lilyNow = 0.5;
  let smoulderK = 1;
  let sparkT = 0.5;
  let leafT = 1;
  const timing = { ms: 0, n: 0 };
  const lilyOpenAt = (h, v, storm) => {
    const o = LILY_OFS[v] ?? 0;
    const open = smoothstep(6.0 + o, 8.0 + o, h) * (1 - smoothstep(18.7 + o, 20.3 + o, h));
    return open * (1 - 0.7 * storm);
  };
  const actor = { x: 0, z: 0, on: false, moving: false, lx: 0, lz: 0 };

  function update(dt) {
    const tA = performance.now();
    dt = Math.min(dt, 0.1);
    const ppu = U.uPPU.value;
    // what shows at this zoom (only when something changes)
    const key = `${ppu >= 6.5}|${ppu >= 5}|${ppu >= 4.2}`;
    if (key !== shown) {
      shown = key;
      for (const m of grassMeshes) m.visible = ppu >= 6.5;
      for (const m of lichenMeshes) m.visible = ppu >= 5;
      for (const m of mossMeshes) m.visible = ppu >= 4.2;
    }
    // the sway: the shared wind's gusts and the Fire blizzard on top of the engine's wind (U.uWind)
    const w = windNow();
    const storm = clamp(Math.max(env.stormy ?? 0, w?.storm ?? 0));
    const gust = w?.gust ?? 0;
    const kTree = 1 + 0.7 * gust + 1.1 * storm;
    const kSmall = 1 + 0.5 * gust + 0.8 * storm;
    const kShrub = 1 + 0.6 * gust + 1.0 * storm;
    for (const m of swayMats.tree) m.uniforms.uWindAmt.value = windBase.get(m) * kTree;
    for (const m of swayMats.small) m.uniforms.uWindAmt.value = windBase.get(m) * kSmall;
    for (const m of swayMats.shrub) m.uniforms.uWindAmt.value = windBase.get(m) * kShrub;
    // the embers: fanned brighter in the Fire blizzard, a touch with the lava's heat
    const heat = env.forge?.heat ?? 0.5;
    const fan = smoulderK * (1 + 0.35 * storm + 0.3 * (heat - 0.5));
    M.ember.uniforms.uEmissiveDay.value = emberBase.day * fan;
    M.ember.uniforms.uEmissiveNight.value = emberBase.night * fan;
    M.awEmber.uniforms.uEmissiveDay.value = awEmberBase.day * fan;
    M.awEmber.uniforms.uEmissiveNight.value = awEmberBase.night * fan;
    // the mushrooms' caps light up from inside at night (a lift keeps their shading; the emissive is a small warm add)
    const night = U.uNight?.value ?? 0;
    M.cap.uniforms.uLift.value = capLift + 0.12 * night;
    M.capGlow.uniforms.uLift.value = capLift + 0.2 * night;
    // (R2-FL1) the Ashwood's crowns sink to deep wine at night, so their embers carry the glow
    M.awLeaf.uniforms.uLift.value = awLeafLift - 0.4 * night;

    // the lilies open by day and close at night (each variant a little earlier or later), half close in the blizzard
    const hour = env.hour ?? 12;
    let sum = 0;
    for (let v = 0; v < lilyMeshes.length; v++) {
      const o = lilyHold ?? lilyOpenAt(hour, v, storm);
      sum += o;
      const st = Math.round(clamp(o) * (STAGES.length - 1));
      const lm = lilyMeshes[v];
      if (st !== lm.stage) {
        lm.stage = st;
        for (const m of lm.petals) { m.geometry = lilyModels[v].petals[st]; m.computeBoundingSphere(); }
        for (const m of lm.hearts) { m.geometry = lilyModels[v].hearts[st]; m.computeBoundingSphere(); }
      }
    }
    lilyNow = sum / Math.max(1, lilyMeshes.length);
    // an open flower's heart glows softly at dusk; a closed bud's tip shines brighter at night (a little lantern)
    M.heart.uniforms.uEmissiveNight.value = heartNight * (1 - 0.5 * lilyNow);

    // the smith walking through the ferns, lilies and grass rustles them (once per brush)
    const pl = ctx.controls?.player || ctx.modules?.characters?.controls?.player || null;
    actor.on = !!pl?.pos;
    if (actor.on) {
      const mx = pl.pos.x - actor.lx, mz = pl.pos.z - actor.lz;
      actor.moving = mx * mx + mz * mz > 1e-5;
      actor.lx = pl.pos.x;
      actor.lz = pl.pos.z;
      if (actor.moving) {
        eachNear(pl.pos.x, pl.pos.z, 1.2, (p) => {
          if (p.kind === 'tree' || p.kind === 'awtree' || p.cool > 0) return;
          const dx = p.x - pl.pos.x, dz = p.z - pl.pos.z;
          const r = p.kind === 'grass' ? 0.45 : p.kind === 'shrub' ? 1.0 : 0.7;
          if (dx * dx + dz * dz > r * r) return;
          startShiver(p, dx || mx, dz || mz, 0.45);
          p.cool = 1.2;
        });
      }
    }
    // the shivers: a quick wobble away from the slam, dying out over about a second
    for (let i = active.length - 1; i >= 0; i--) {
      const p = active[i];
      p.t += dt;
      if (p.cool > 0) p.cool -= dt;
      const done = p.t > 1.6;
      const a = done ? 0 : p.amp * p.k * Math.exp(-2.6 * p.t) * Math.sin(p.t * 22 + p.ph) * Math.min(1, p.t * 30);
      for (const r of p.recs) {
        r.tx = p.dx * a;
        r.tz = p.dz * a;
        treesB.setMatrix(r);
      }
      if (done && p.cool <= 0) {
        p.on = false;
        p.t = -1;
        active.splice(i, 1);
      }
    }
    // the embers smoulder: now and then a spark or two off a tree near the view (more at night and in the wind, a
    // stream of them in the Fire blizzard)
    if (rig?.target && glowPts.length) {
      sparkT -= dt * (0.6 + 0.6 * (U.uNight?.value ?? 0) + 3.5 * storm + 0.8 * gust) * smoulderK;
      if (sparkT <= 0) {
        sparkT = prng.float(0.25, 0.9);
        const tx = rig.target.x, tz = rig.target.z;
        const R = 26 / Math.max(0.5, ppu / 13);
        let pick = null, seen = 0;
        for (const g of glowPts) {
          if (Math.abs(g[0] - tx) > R || Math.abs(g[2] - tz) > R) continue;
          seen++;
          if (prng.next() * seen < 1) pick = g;
        }
        if (pick) sparkFrom(pick, prng.int(1, storm > 0.5 ? 4 : 2), storm);
      }
    }
    // (Lowlands) now and then an ember-red leaf lets go of an Ashwood crown near the view and drifts down on the wind,
    // glowing softly at night (more in the wind, a flurry in the Fire blizzard)
    if (rig?.target && out.ashTrees.length) {
      leafT -= dt * (0.8 + 2.5 * storm + 1.2 * gust);
      if (leafT <= 0) {
        leafT = prng.float(0.35, 1.1);
        const tx = rig.target.x, tz = rig.target.z;
        const R = 24 / Math.max(0.5, ppu / 13);
        let pick = null, seen = 0;
        for (const t of out.ashTrees) {
          if (Math.abs(t.x - tx) > R || Math.abs(t.z - tz) > R) continue;
          seen++;
          if (prng.next() * seen < 1) pick = t;
        }
        if (pick) {
          const ws = w ? w.strength(pick.top) : 0.3;
          const a = prng.float(0, TAU), rr = pick.r * prng.float(0.3, 0.9);
          E.x = pick.x + Math.cos(a) * rr;
          E.z = pick.z + Math.sin(a) * rr;
          E.y = pick.top - pick.h * prng.float(0.15, 0.4);
          E.vx = (w ? w.dir.x * ws : 0.2) * prng.float(0.5, 1.2) + prng.float(-0.25, 0.25);
          E.vz = (w ? w.dir.z * ws : 0.1) * prng.float(0.5, 1.2) + prng.float(-0.25, 0.25);
          E.vy = prng.float(-0.25, 0.05);
          E.life = prng.float(4, 7);
          E.size = prng.chance(0.3) ? 2 : 1;
          E.color = LEAF[prng.int(0, 2)];
          E.glow = 0.9 * night;
          E.gravity = 0.06;
          E.drag = 0.9;
          E.shape = 0;
          sparks.emit(E);
        }
      }
    }
    sparks.update(dt);
    ash.update(dt);
    timing.ms += performance.now() - tA;
    timing.n++;
  }

  const allMeshes = () => [...treesB.meshes, ...smallB.meshes, ...groundB.meshes, ...Object.values(pots)];
  const stats = () => {
    let tris = 0, inst = 0;
    const meshes = allMeshes();
    for (const m of meshes) {
      const n = m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
      tris += n * m.count;
      inst += m.count;
    }
    return {
      trees: out.trees.length,
      ashTrees: out.ashTrees.length,
      roots: (plan.roots || []).length,
      ashTreeTris: ashModels.map((t) => t.tris),
      ashTreeParts: ashModels.map((t) => t.parts),
      byVariant: TREE_SPECS.map((_, v) => plan.trees.filter((p) => p.v === v).length),
      shrubs: out.shrubs.length,
      ferns: out.ferns.length,
      lilies: out.lilies.length,
      mushrooms: out.mushrooms.length,
      mineMushrooms: out.mushrooms.filter((m) => m.mine).length,
      moss: out.moss.length,
      lichen: plan.lichen.length,
      tufts: plan.tufts.length,
      pots: potList.length,
      instances: inst,
      meshes: meshes.length,
      drawCalls: meshes.filter((m) => m.visible && m.count > 0).length + 2,
      tris: Math.round(tris),
      treeTris: treeModels.map((t) => t.tris),
      lilyTris: lilyModels.map((t) => t.tris),
      updateMs: +(timing.ms / Math.max(1, timing.n)).toFixed(3),
    };
  };
  const st0 = stats();
  console.info(`[flora] ${st0.trees} trees ${JSON.stringify(st0.byVariant)}, ${st0.ashTrees} Ashwood trees, ${st0.roots} roots, ${st0.shrubs} shrubs, ${st0.ferns} ferns, ${st0.lilies} lily clumps, ${st0.mushrooms} mushroom clusters (${st0.mineMushrooms} in the mine), ${st0.moss} moss, ${st0.lichen} lichen, ${st0.tufts} tufts; ${st0.instances} instances, ${st0.meshes} meshes, ${Math.round(st0.tris / 1000)}k tris; plan ${Math.round(tPlan - t0)} ms, total ${Math.round(performance.now() - t0)} ms`);

  const api = {
    ...out,
    lilyOpen: () => lilyNow,
    setLilies: (k = null) => { lilyHold = k === null ? null : clamp(k); },
    shiver,
    nearestTree,
    clearGround,
    addPots,
    smoulder: (k = 1) => { smoulderK = Math.max(0, k); },
    stats,
    update,
  };
  if (ctx.forge) {
    ctx.forge.flora = {
      api,
      trees: out.trees,
      stats,
      shiver,
      setLilies: api.setLilies,
      lilyOpen: api.lilyOpen,
      smoulder: api.smoulder,
      addPots,
      /** sparks off the tree nearest (x, z) now (a capture's close-up) */
      sparkNear: (x, z, n = 6) => {
        const t = nearestTree(x, z);
        if (!t) return false;
        const i = out.trees.indexOf(t);
        for (const g of glowPts) if (g[3] === i) sparkFrom(g, Math.max(1, Math.round(n / 3)), 0.6);
        return true;
      },
      materials: M,
      meshes: allMeshes,
    };
  }
  return api;
}

/**
 * The look-development row (?flora=lab, with only=terrain,flora): one of everything on the Cinder Square's paving
 * (y about 3): the six charred trees, ferns, lily clumps, mushrooms, shrubs, moss, lichen and grass in rows.
 */
function labPlan(ctx, L) {
  const P = (x, z, v, extra = {}) => ({ x, z, v, ry: 0.4, s: 1, light: 0, ...extra });
  const x0 = 1.8;
  return {
    trees: [0, 1, 2, 3, 4].map((v) => P(x0 + v * 3, -0.3, v)),
    shrubs: [0, 1, 2].map((v) => P(x0 + v * 2.0, 3, v)),
    tufts: [0, 1, 2].map((v) => P(x0 + 10.5 + v * 0.8, 3, v)),
    ferns: [0, 1, 2].map((v) => P(x0 + v * 1.9, 6.6, v)),
    mushrooms: [0, 1, 2].map((v) => P(x0 + 8.4 + v * 1.3, 6.8, v)),
    lilies: [0, 1, 2, 3].map((v) => P(x0 + v * 1.4, 9, v)),
    moss: [0, 1].map((v) => P(x0 + 8.4 + v * 1.2, 8.9, v)),
    lichen: [0, 1].map((v) => P(x0 + 12 + v * 1.2, 8.9, v, { nx: 0, ny: 1, nz: 0 })),
  };
}
