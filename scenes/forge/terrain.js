import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { instances } from '../../engine/geo.js';
import { Rng, fbm, ridged, vnoise, smoothstep, clamp } from '../../engine/noise.js';
import './terrain-ramps.js';
import * as L from './layout.js';
import { buildSurface, GROUND_RAMPS, GROUND_SKY, groundWeights, groundKind, WIND, spireFacet, strataAt, slopeFacetK, slopeCell, coneAt, coneCut, harbourDrift, spoilAt, SPOIL } from './terrain-surface.js';
import { buildWall, buildSpikes, tubeMouths, TIP_Y, TIP, RING_ISLET } from './terrain-edge.js';
import { planStairs, buildStairs, planCauseway, buildCauseway, wallBlockGeo } from './terrain-paths.js';
import { buildTubeRoof, planQuayKerbs, cellInstances, buildMouths, tubeShadeAt, planLanding } from './terrain-lowlands.js';
import { planColumns, buildColumns } from './terrain-columns.js';
import { buildCracks } from './terrain-cracks.js';
import { planRocks, buildRocks, rockGeo, planOutcrops, buildOutcrops } from './terrain-rocks.js';
import { buildMine, caveDark } from './terrain-mine.js';
import { buildPaving, buildAshRipples, buildOverlay } from './terrain-paving.js';
import { buildPrints } from './terrain-prints.js';
import { buildGlass, buildSinter, buildSpireShards, buildSpireFaces, buildGlassSeams } from './terrain-glass.js';

// Terrain (Ember Forge): the volcano's top surface (ash, cinder fields, old cooled flows, paving, basalt cliffs, scree,
// the scorched banks by the lava, sulfur), its rim (an ash lip over the cross-section of the cone's beds) and the
// tiered rock underside hanging into the cloud sea, the cut stone stairs with their low walls.
//
// Returns (ctx.modules.terrain, also window.__forge.terrain):
//   rim: { cols: [{ a, x, y, z, nx, nz }], at(angle) -> column, offsetAt(angle, depth) }
//   underside: { tipY, tip: [x, y, z] }
//   stairs: [{ x, y, z, ry, hw, hd }] (the plan's treads), groundKind(x, z), groundWeights(x, z), heightAt (mesh)

export const GROUND_OPTS = {
  splat: GROUND_RAMPS.slice(0, 4),
  splat2: GROUND_RAMPS.slice(4, 8),
  splatDither: 0.36,
  splatRag: 0.6,
  splatRagScale: 2.4,
  grain: 0.34,
  mottle: 0.9,
  mottleScale: 0.3,
  ditherW: 1.0,
  ditherNoise: 1.0,
  speckle: 0.55,
  outline: 0.16,
  wrap: 0.25,
  sunK: 0.5,
  lampK: 1.1,
  skyK: GROUND_SKY.skyK,
  lift: GROUND_SKY.lift,
  snow: 0, // the ground carries its own ash (the splat); the ash fall's cover is for roofs, rocks and stairs
};

/**
 * (look round 3, R3-T1) the ground's slopes step their tones: the vertex colour's third channel (terrain-surface.js:
 * 1 on slopes over about 20 degrees and on the joins, 0 on flat ground) narrows the dither between two tones to an
 * ordered seam a couple of pixels wide. Flat ground keeps its wide, noisy dither (the Flats' ash, the town); on the big
 * slopes that same dither turned every soft change of light into an airbrushed blotch. Patched in at compile time, so
 * the engine's light cap rewrite (setLightCap) keeps it.
 */
function steppedGround(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('float fs = smoothstep(0.5 - uDitherW, 0.5 + uDitherW, f);', 'float dwS = mix(uDitherW, 0.16, clamp(vVar.z, 0.0, 1.0));\n  float fs = smoothstep(0.5 - dwS, 0.5 + dwS, f);')
      .replace('iHash(vec2(pix) * 0.7071 + 13.17), uDitherNoise);', 'iHash(vec2(pix) * 0.7071 + 13.17), uDitherNoise * (1.0 - 0.8 * clamp(vVar.z, 0.0, 1.0)));')
      // (and the per-pixel grain a third as strong there: it sprayed the seams)
      .replace('t += grain * uGrain * (1.0 - 0.45 * spk)', 't += grain * uGrain * (1.0 - 0.45 * spk) * (1.0 - 0.65 * clamp(vVar.z, 0.0, 1.0))');
  };
  m.customProgramCacheKey = () => 'fterrain-stepped-ground';
  return m;
}

export async function build(ctx) {
  const { scene, world } = ctx;
  const t0 = performance.now();
  const M = {
    // (the tag only keeps this material out of the engine's cache, so the patch touches nothing else)
    ground: steppedGround(makeVaryingMaterial({ ...GROUND_OPTS, tag: 'fterrain.ground' })),
    wall: makeVaryingMaterial({
      splat: ['fterrain.wallAsh', 'fterrain.wallBasalt', 'fterrain.wallScoria', 'fterrain.wallTuff'], splatDither: 0.3, splatRag: 0.3, splatRagScale: 4.4,
      pattern: 'blocks', patternSize: [1.4, 0.8], patternAmt: 0.8, grain: 0.36, mottle: 0.4, mottleScale: 1.2, ditherW: 0.25,
      snow: 0, outline: 0.55, sunK: 0.5, skyK: 0.24, lift: 0.04, ditherNoise: 0.25, speckle: 0.6,
    }),
    under: makeVaryingMaterial({ ramp: 'fterrain.under', pattern: 'blocks', patternSize: [2.0, 1.3], patternAmt: 1.3, grain: 0.34, mottle: 0.5, mottleScale: 0.12, flat: true, snow: 0, outline: 0.55, sunK: 0.5, skyK: 0.3, lift: 0.08 }),
    // (look round 3, R3-T4) the underside's tiers carry the wall's beds down (the root basalt), flat-faced as before
    underBeds: makeVaryingMaterial({ splat: ['fterrain.wallAsh', 'fterrain.wallBasalt', 'fterrain.wallScoria', 'fterrain.wallTuff'], splatDither: 0.3, splatRag: 0.3, splatRagScale: 4.4, pattern: 'blocks', patternSize: [2.0, 1.3], patternAmt: 1.3, grain: 0.34, mottle: 0.5, mottleScale: 0.12, flat: true, snow: 0, outline: 0.55, sunK: 0.55, skyK: 0.35, lift: 0.15, ditherW: 0.3 }),
    // (R3-T4) the knobbly spurs under the lobes: rough basalt a step over the underside's shade, so their lumps read
    knob: makeVaryingMaterial({ ramp: 'fterrain.wallBasalt', grain: 0.36, mottle: 0.5, mottleScale: 0.6, flat: true, snow: 0, outline: 0.6, sunK: 0.6, skyK: 0.4, lift: 0.16, ditherW: 0.3 }),
    // (look round 1, T7: the treads and the walls take the ground's sky rule, so at night they sink with the paving
    // instead of standing out as the frame's palest thing)
    stair: makeVaryingMaterial({ ramp: 'fterrain.stair', grain: 0.34, mottle: 0.4, mottleScale: 1.6, outline: 0.7, sunK: 0.55, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.2, ditherW: 0.3, speckle: 0.8, snow: 0.6 }),
    // the basalt columns: the cliffs' rock ramp, faceted, a cool violet in the shade; the ash cover lies on their tops
    column: makeVaryingMaterial({ ramp: 'fterrain.column', grain: 0.4, mottle: 0.5, mottleScale: 0.9, outline: 0.5, sunK: 0.7, skyK: 0.24, lift: 0.04, ditherW: 0.35, ditherNoise: 0.5, speckle: 0.75, snow: 0.55 }),
    // loose rock: boulders and slabs in the basalt, old lava bombs a touch rustier, cinders and pebbles (red-brown on
    // the cinder fields through ramp2)
    boulder: makeVaryingMaterial({ ramp: 'fterrain.boulder', ramp2: 'fterrain.lichen', grain: 0.42, mottle: 0.6, mottleScale: 1.6, outline: 0.6, sunK: 0.62, skyK: 0.26, lift: 0.04, ditherW: 0.35, ditherNoise: 0.5, speckle: 0.7, snow: 0.5 }),
    bomb: makeVaryingMaterial({ ramp: 'fterrain.boulder', ramp2: 'fterrain.cinder', grain: 0.5, mottle: 0.7, mottleScale: 2.4, outline: 0.55, sunK: 0.62, skyK: 0.26, lift: 0.03, ditherW: 0.4, ditherNoise: 0.6, speckle: 0.9, snow: 0.5 }),
    slab: makeVaryingMaterial({ ramp: 'fterrain.column', grain: 0.36, mottle: 0.5, mottleScale: 1.2, outline: 0.55, sunK: 0.66, skyK: 0.26, lift: 0.05, ditherW: 0.3, ditherNoise: 0.5, speckle: 0.7, snow: 0.55 }),
    stone: makeVaryingMaterial({ ramp: 'fterrain.boulder', ramp2: 'fterrain.cinder', grain: 0.3, mottle: 0.3, outline: 0.3, sunK: 0.6, skyK: 0.3, lift: 0.04, speckle: 0.5, snow: 0.3 }),
    // the town's paving (the square, streets, road, pads): flagstones with one-pixel joints on the ground's light rules
    paving: makeVaryingMaterial({ ramp: 'fterrain.stone', pattern: 'flagstones', patternSize: [0.85, 0.6], patternAmt: 1.0, grain: 0.32, mottle: 0.55, mottleScale: 0.35, ditherW: 0.5, ditherNoise: 0.6, speckle: 0.55, outline: 0.12, wrap: 0.25, sunK: 0.5, lampK: 1.1, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift + 0.02, snow: 0.8 }),
    // the Old Mine: the vault's inside (deep warm-dark) and the hood's rock (the cliffs' basalt in courses)
    mineIn: makeVaryingMaterial({ ramp: 'fterrain.mine', grain: 0.35, mottle: 0.5, mottleScale: 0.9, outline: 0.35, sunK: 0.3, skyK: 0.3, lift: -0.02, ditherW: 0.3, speckle: 0.4, snow: 0 }),
    hood: makeVaryingMaterial({ ramp: 'fterrain.column', grain: 0.42, mottle: 0.45, mottleScale: 0.8, outline: 0.6, sunK: 0.62, skyK: 0.26, lift: 0.04, ditherW: 0.3, ditherNoise: 0.45, speckle: 0.6, snow: 0.6 }),
    // the old lava tubes that still hold a little heat: a glowing ember deep in the hole (heat for the shimmer)
    tubeGlow: makeMaterial({ ramp: 'fterrain.hot', emissive: [1.5, 0.42, 0.1], emissiveDay: 0.35, emissiveNight: 1.0, glow: 0.9, emissiveFlicker: 'breath', heat: 0.35, heatLava: 1, snow: 0, outline: 0, sunK: 0, skyK: 0.1, lift: 0.2, speckle: 0 }),
    tubeDark: makeMaterial({ ramp: 'fterrain.under', snow: 0, outline: 0, sunK: 0, skyK: 0.05, lift: -0.1, speckle: 0, grain: 0.2 }),
    // (Lowlands) the Obsidian Flats' glass sheets: plates of black glass with one-pixel cracks, catching the sky and
    // the lava's light (high sun and lamp response, little speckle); the Ashwood's litter: dark soil, leaves in patches
    obsidian: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.glassSheen', pattern: 'stones', patternSize: [3.0, 2.4], patternAmt: 0.35, grain: 0.14, mottle: 0.7, mottleScale: 0.12, ditherW: 0.4, ditherNoise: 0.4, speckle: 0.3, outline: 0.2, wrap: 0.05, sunK: 0.6, lampK: 1.8, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.2, snow: 0.6, glint: 0.8 }),
    litter: makeVaryingMaterial({ ramp: 'fterrain.litter', ramp2: 'fterrain.cinder', grain: 0.5, mottle: 1.0, mottleScale: 0.55, ditherW: 0.6, ditherNoise: 0.8, speckle: 0.95, outline: 0.1, wrap: 0.25, sunK: 0.5, lampK: 1.1, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.02, snow: 0.7 }),
    sinter: makeVaryingMaterial({ ramp: 'fterrain.sinter', grain: 0.4, mottle: 0.6, mottleScale: 1.4, outline: 0.5, sunK: 0.6, skyK: 0.26, lift: 0.0, ditherW: 0.35, ditherNoise: 0.5, speckle: 0.7, snow: 0.4 }),
    // (look round 2, R2-T1) the Flats' glass sheets: black glass under the ash's shade, a broad sky sheen blended in
    // per vertex (glassSheen), plates split by one-pixel cracks (stones, a low tone spread), the glint the night's
    // only (update() weights it by the hour)
    // (look round 3, R3-T6: no 'stones' pattern, whose straight plate edges read as slate tiles: the seams are
    // buildGlassSeams' kinked, broken walks; the sky band through the brighter glassSky ramp)
    glass: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.glassSky', grain: 0.1, mottle: 0.35, mottleScale: 0.1, ditherW: 0.35, ditherNoise: 0.35, speckle: 0.15, outline: 0.3, wrap: 0.05, sunK: 0.55, lampK: 1.8, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.24, snow: 0.6, glint: 0.8 }),
    // (look round 3, R3-T6) the glass's seams: a dark line, a little warmer than the glass so it reads by day
    glassSeam: makeVaryingMaterial({ ramp: 'fterrain.obsidian', grain: 0.05, mottle: 0, outline: 0, speckle: 0, sunK: 0.2, skyK: 0.3, lift: -0.25, snow: 0, wrap: 0.1 }),
    // (R2-T2) a vent's pit lip glowing round its dark hole; a geyser's pool of dark mineral water
    ventLip: makeMaterial({ ramp: 'fterrain.hot', emissive: [1.6, 0.5, 0.12], emissiveDay: 0.45, emissiveNight: 1.0, glow: 0.35, emissiveFlicker: 'breath', heat: 0.3, heatLava: 1, snow: 0, outline: 0, sunK: 0, skyK: 0.1, lift: 0.25, speckle: 0, doubleSide: true }),
    pool: makeMaterial({ ramp: 'fterrain.glassSheen', grain: 0.12, mottle: 0.3, outline: 0, sunK: 0.35, skyK: 0.7, lift: 0.02, speckle: 0, snow: 0 }),
    // (R2-T3) roots hanging through the tube's skylights: dark, a little warm
    root: makeVaryingMaterial({ ramp: 'fterrain.litter', grain: 0.3, mottle: 0.3, outline: 0.6, sunK: 0.5, skyK: 0.3, lift: 0.02, speckle: 0.4, snow: 0 }),
    // (R2-T5) the spire's shards: black glass in flat conchoidal facets, a cool sky face (ramp2) or a warm lava edge
    shard: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.glassSheen', grain: 0.08, mottle: 0.2, mottleScale: 0.3, ditherW: 0.3, ditherNoise: 0.3, speckle: 0.1, outline: 0.6, wrap: 0.05, sunK: 0.75, lampK: 1.8, skyK: 0.35, lift: -0.02, snow: 0.3, glint: 0.8 }),
    // (look round 3, R3-T2) the spire's faces: flat glass facets, black, a cool sky face (#3a3850) or a warm lava edge
    spireSky: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.spireSky', grain: 0.06, mottle: 0.15, mottleScale: 0.3, ditherW: 0.2, ditherNoise: 0.2, speckle: 0.1, outline: 0.35, wrap: 0.05, sunK: 0.7, lampK: 1.8, skyK: 0.4, lift: -0.06, snow: 0.3, glint: 0.8 }),
    spireLava: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.spireLava', grain: 0.06, mottle: 0.15, mottleScale: 0.3, ditherW: 0.2, ditherNoise: 0.2, speckle: 0.1, outline: 0.35, wrap: 0.05, sunK: 0.7, lampK: 1.8, skyK: 0.4, lift: -0.02, snow: 0.3, glint: 0.8 }),
    shardWarm: makeVaryingMaterial({ ramp: 'fterrain.obsidian', ramp2: 'fterrain.glassWarm', grain: 0.08, mottle: 0.2, mottleScale: 0.3, ditherW: 0.3, ditherNoise: 0.3, speckle: 0.1, outline: 0.6, wrap: 0.05, sunK: 0.75, lampK: 1.8, skyK: 0.35, lift: -0.02, snow: 0.3, glint: 0.8 }),
    // (R2-T2) the geysers' sinter terraces: bone and cream, stained ochre to rust down the run-off side (ramp2)
    sinterSheet: makeVaryingMaterial({ ramp: 'fterrain.sinter', ramp2: 'fterrain.sinterStain', grain: 0.25, mottle: 0.25, mottleScale: 1.2, ditherW: 0.4, ditherNoise: 0.5, speckle: 0.4, outline: 0.35, wrap: 0.2, sunK: 0.55, lampK: 1.2, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.17, snow: 0.5 }),
    stairWall: makeVaryingMaterial({ ramp: 'fterrain.stairWall', grain: 0.4, mottle: 0.5, mottleScale: 1.3, outline: 0.75, sunK: 0.6, skyK: GROUND_SKY.skyK, lift: GROUND_SKY.lift - 0.06, ditherW: 0.3, ditherNoise: 0.5, speckle: 0.8, snow: 0.6 }),
  };

  // ---- ground ----
  const aoAt = (x, z, y, w) => {
    let ao = 0;
    let avg = 0;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      avg += L.height(x + Math.cos(a) * 1.6, z + Math.sin(a) * 1.6);
    }
    const cav = avg / 6 - y;
    ao -= clamp(cav * 0.16, 0, 0.1);
    ao += clamp(-cav * 0.04, 0, 0.03);
    // trodden path edges
    const p = L.pathAt(x, z);
    if (p.d < p.w + 0.6) ao -= 0.035 * (1 - smoothstep(0.15, 0.5, Math.abs(p.d - p.w)));
    // broad light and shade swathes across the ash (look round 3, R3-T1: faint on the big slopes, where they read as
    // soft blotches; the slopes' facets and strata carry the change there)
    const flatK = 1 - 0.75 * smoothstep(15, 24, L.slopeAt(x, z));
    ao += (fbm(x * 0.07 + 11, z * 0.07 - 4, 3, 1171) - 0.5) * 0.1 * (1 - w.rock) * flatK;
    ao = clamp(ao, -0.2, 0.04);
    // (look round 2) the Lowlands' ground
    if (Math.abs(x - L.SPIRE.x) < 9 && Math.abs(z - L.SPIRE.z) < 9) {
      // R2-T5: the spire's facets each a tone of its own (black, a cool face, a lighter edge)
      const f = spireFacet(x, z, y);
      if (f && L.slopeAt(x, z) > 38) ao += f.h < 0.35 ? -0.06 : f.h < 0.75 ? 0.0 : 0.08;
    }
    {
      const jb = L.joinBand(x, z);
      if (jb > 0) {
        // R2-T9: the slope down from the heart two tones under the lobes' ground, its top edge lit, so each lobe
        // reads as a terrace below the heart from the whole land's zoom
        // (look round 3: a tone and a half, not two: the strata and the facets carry it now, and a two-tone drop read
        // as one dark wedge from afar)
        // (and only on its steep ground: on the gentle parts, the spur's root, the band's shade read as a smudge)
        ao -= 0.19 * (smoothstep(0.04, 0.25, jb) > 0.5 ? 1 : 0.35) * (1 - smoothstep(0.86, 0.95, jb)) * smoothstep(16, 26, L.slopeAt(x, z));
        ao += 0.08 * smoothstep(0.9, 0.96, jb);
      }
      const lw = L.zones.lowland(x, z);
      if (lw > 0 && Math.abs(x - L.SPIRE.x) > 22) {
        // R2-T1: the ash just outside a glass sheet's lip a step darker (its shadow and the crack between)
        const gs = L.glassAt(x, z);
        if (gs > 0.3 && gs < 0.5) ao -= 0.1 * smoothstep(0.3, 0.46, gs);
        // R2-T1: the open ash in three or four tones (broad swathes, mid patches), the lee side of the dunes and drifts
        // a tone darker (the ground falling away downwind)
        const open = clamp(w.ash + w.cinder * 0.5) * (1 - w.rock);
        ao += ((fbm(x * 0.12 - 3, z * 0.12 + 7, 3, 2131) - 0.5) * 0.2 + (vnoise(x * 0.45 + 1, z * 0.45 - 4, 2133) - 0.5) * 0.07) * open * lw * flatK;
        const e = 0.6;
        const dh = L.height(x + WIND.x * e, z + WIND.z * e) - L.height(x - WIND.x * e, z - WIND.z * e);
        ao -= clamp(-dh * 0.3, 0, 0.11) * open * lw;
        ao += clamp(dh * 0.12, 0, 0.04) * open * lw;
        // (look round 4, R4-T3) the harbour's drifts: the heap a touch lighter, a tone of shade along its lee edge
        if (x > 50) {
          const hd = harbourDrift(x, z);
          const up = harbourDrift(x - WIND.x * 0.9, z - WIND.z * 0.9);
          if (hd > 0 || up > 0) ao += 0.05 * hd - 0.12 * clamp(up - hd, 0, 1);
        }
      }
    }
    // (look round 4, R4-T2) the vent cone: the old flow tongues a tone down, the lip's notches in shade
    // (R4-T4) the mine's spoil fans a little lighter than the slope they lie on
    let coneK = 0;
    {
      const c = coneAt(x, z);
      if (c) {
        coneK = c.k;
        ao -= c.tongue * 0.11 + clamp(c.notch * 0.05, 0, 0.06);
      }
      const sp = spoilAt(x, z);
      if (sp > 0) ao += 0.07 * sp;
    }
    // (look round 3, R3-T1) the slopes' strata: each outcrop's lip a step lit, the scree just under its face in its
    // shadow; and each facet of the outer slopes a tone of its own (flat patches like broken rock, never a soft roll)
    {
      const s = strataAt(x, z, y);
      if (s) ao += (s.lip * 0.06 - s.shade * 0.1 - s.face * 0.02) * s.k;
      const fk = slopeFacetK(x, z);
      if (fk > 0) {
        const c = slopeCell(x, z);
        ao += (c.h2 < 0.3 ? -0.06 : c.h2 > 0.78 ? 0.05 : 0) * fk;
      }
    }
    // basalt: dark joints between the columns and the gullies down the faces
    const rk = clamp(w.rock * 1.25 + w.scree * 0.3);
    if (rk > 0.01) {
      const gully = smoothstep(0.5, 0.78, fbm(x * 0.2 + 2, z * 0.2 + 9, 2, 1183));
      const crack = smoothstep(0.6, 0.86, ridged(x * 0.55 + 7, z * 0.55 - 3, 2, 1181));
      // (look round 3, R3-T1: on the outer slopes' facets the soft gullies and cracks go: stacked with the cavity and
      // the strata they sank the slopes four tones into big dark blotches; the facets and the outcrops break them now)
      const soft = 1 - 0.85 * slopeFacetK(x, z);
      ao += (-0.04 - (gully * 0.12 + crack * 0.14) * soft - clamp(cav * 0.05, 0, 0.08)) * rk;
    }
    // the causeway: worn pale down its walking line, darker towards the kerbs
    if (Math.abs(x + 13) < 7 && Math.abs(z - 2.3) < 4) {
      const q = L.nearestOnPolyline(L.LAVA.causeway.pts, x, z);
      if (q.d < L.LAVA.causeway.hw + 0.2) ao += 0.05 * (1 - smoothstep(0.12, 0.42, q.d)) - 0.05 * smoothstep(0.5, 0.9, q.d);
    }
    // (look round 2, R2-T3) the Old Lava Tube's floor goes dark under its roof, the day falling in at the skylights
    if (Math.abs(x + 28) < 22 && Math.abs(z - 69) < 15) {
      const sh = tubeShadeAt(x, z);
      if (sh < 1) ao -= (1 - sh) * 0.3;
    }
    // the Old Mine's floor goes dark towards the back
    const cd = caveDark(x, z);
    if (cd > 0) ao -= cd * 0.45;
    // (look round 3, R3-T1) never more than about two tones of shade on the open outer slopes
    {
      const fk = slopeFacetK(x, z);
      if (fk > 0 && cd <= 0) ao = Math.max(ao, -0.22 * fk - 0.5 * (1 - fk));
    }
    // (look round 4, R4-T1) gentle open ground (under about 15 degrees) holds at most two thirds of a tone of baked
    // shade: the spur and the ground round the tube lay under soft dark patches, the cavity term and the join band's
    // shade spread by the flat ground's wide dither. The tube's floor, the mine and the glass sheets' lips keep theirs.
    if (ao < -0.09 && cd <= 0 && coneK <= 0) {
      const gentle = 1 - smoothstep(12, 18, L.slopeAt(x, z));
      const kept = Math.abs(x + 28) < 22 && Math.abs(z - 69) < 15 && tubeShadeAt(x, z) < 1;
      const gs = L.zones.lowland(x, z) > 0 ? L.glassAt(x, z) : 0;
      if (gentle > 0 && !kept && !(gs > 0.3 && gs < 0.5)) ao = Math.max(ao, -0.09 - (1 - gentle) * 0.2);
    }
    return ao;
  };
  M.paving.polygonOffset = true;
  M.paving.polygonOffsetFactor = -1;
  M.paving.polygonOffsetUnits = -1;
  // (look round 4, R4-T2) the crater lip's notches are cut into the drawn ground (the plan's heights are untouched)
  const surf = buildSurface(M.ground, { aoAt, cut: coneCut });
  scene.add(surf.group);
  // the paving's flagstones over the ground's paving triangles, the ash's drift ripples over its open ash
  const paving = buildPaving(surf.group, M.paving);
  scene.add(paving.group);
  const ripples = buildAshRipples(surf.group, {
    openAt: (ash, cin, cr, st, rk, sc, hot, su, ny) => clamp(ash + cin * 0.5 - (st + rk + cr + hot) * 2) * smoothstep(0.86, 0.95, ny),
    // (look round 2, R2-T1) the Flats' dunes carry a full ripple band
    // (look round 4, R4-T3: and the harbour lobe's drifts)
    duneAt: (x, z) => Math.max(L.zones.dunes(x, z) * 1.2, x > 50 ? harbourDrift(x, z) * 1.1 : 0),
  });
  scene.add(ripples.group);
  // (Lowlands) the glass sheets over the Flats' (and the spire's) obsidian, the litter over the Ashwood's floor: the
  // ground's dark crust and red-brown layers off the heart
  for (const M2 of [M.obsidian, M.litter, M.glass, M.sinterSheet]) { M2.polygonOffset = true; M2.polygonOffsetFactor = -1; M2.polygonOffsetUnits = -1; }
  const offHeart = (a, b, c, at) => L.heartDist(at.pos.getX(a), at.pos.getZ(a)) < -1 && L.heartDist(at.pos.getX(c), at.pos.getZ(c)) < -1;
  // (look round 2, R2-T1) the Flats' glass: flow lobes along L.glassAt's contour, a hand proud (terrain-glass.js)
  const glass = buildGlass(M.glass, surf.meshHeight);
  scene.add(glass.group);
  // (look round 3, R3-T6) the glass's seams
  M.glassSeam.polygonOffset = true; M.glassSeam.polygonOffsetFactor = -2; M.glassSeam.polygonOffsetUnits = -2;
  const seams = buildGlassSeams(M.glassSeam, surf.meshHeight);
  scene.add(seams.group);
  // (R2-T2) the geysers' sinter terraces
  const sinter = buildSinter(M.sinterSheet, surf.meshHeight);
  scene.add(sinter.group);
  // the Glass Spire's faces are glass too (any slope, on the islet)
  // (look round 2, R2-T5: also every steep triangle of the spike whatever its corners' paint: between the ledge's turns
  // the face is a single triangle from one tread to the next, and its corners say 'stone')
  // (look round 3, R3-T2: the same triangles, now flat facets in three tones, terrain-glass.js buildSpireFaces)
  for (const M2 of [M.spireSky, M.spireLava]) { M2.polygonOffset = true; M2.polygonOffsetFactor = -1; M2.polygonOffsetUnits = -1; }
  const spireGlass = buildSpireFaces(surf.group, M, (a, b, c, at) => {
    if (Math.abs(at.pos.getX(a) - L.SPIRE.x) > 22 || Math.abs(at.pos.getZ(a) - L.SPIRE.z) > 22) return false;
    const ys = [a, b, c].map((v) => at.pos.getY(v));
    const steepTri = Math.max(...ys) - Math.min(...ys) > 0.9 && Math.hypot(at.pos.getX(a) - L.SPIRE.x, at.pos.getZ(a) - L.SPIRE.z) < L.SPIRE.coneR + 0.5;
    return steepTri || (at.s1.getZ(a) > 0.45 && at.s1.getZ(b) > 0.45 && at.s1.getZ(c) > 0.45 && at.nrm.getY(a) + at.nrm.getY(b) + at.nrm.getY(c) <= 2.55);
  }, spireFacet);
  scene.add(spireGlass.group);
  // (R2-T5) the spire's shards: the broken horns over the platform, big shards off its faces, small ones by the ledge
  const shards = buildSpireShards(M, surf.meshHeight, new Rng(2141));
  scene.add(shards.group);
  for (const c of shards.colliders) world.addCollider(c);
  const litter = buildOverlay(surf.group, M.litter, 'litter', (a, b, c, at) => at.s1.getY(a) > 0.45 && at.s1.getY(b) > 0.45 && at.s1.getY(c) > 0.45 && offHeart(a, b, c, at) && at.nrm.getY(a) > 0.7);
  scene.add(litter.group);
  const tSurf = performance.now();

  // ---- rim, underside ----
  // (Lowlands) the main land's ring is about half as long again (the lobes): 1500 columns; the spire's islet its own
  const wall = buildWall(M, { columns: 1500, meshHeight: surf.meshHeight });
  scene.add(wall.group);
  const rng = new Rng(4343);
  // (look round 3, R3-T4) 160 short knobbly spurs under the lobes, after the spikes (their draw left as it was)
  scene.add(buildSpikes(wall.under, M, rng, 96, 160));
  const isletWall = buildWall(M, { columns: 180, meshHeight: surf.meshHeight, ring: RING_ISLET });
  scene.add(isletWall.group);
  scene.add(buildSpikes(isletWall.under, M, new Rng(4347), 10));
  // the lava tubes' mouths: a dark disc deep in each, a glowing one in about two in five
  const tubes = tubeMouths(wall);
  {
    const disc = new THREE.CircleGeometry(1, 10);
    for (const glow of [0, 1]) {
      const list = tubes.filter((t) => t.glow === glow).map((t) => ({ x: t.x, y: t.y, z: t.z, ry: Math.atan2(t.nx, t.nz), s: t.r * (glow ? 0.7 : 0.92) }));
      if (list.length) scene.add(cellInstances(disc, glow ? M.tubeGlow : M.tubeDark, list, { name: `terrain:tubes${glow}`, castShadow: false }, 50));
    }
  }
  const tEdge = performance.now();

  // ---- stairs ----
  const stairPlan = planStairs(91);
  scene.add(buildStairs(stairPlan, M));
  world.addSurface(L.stairAt);
  for (const s of stairPlan.wallSegs) {
    const cx = (s.a.x + s.b.x) / 2, cz = (s.a.z + s.b.z) / 2;
    const len = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
    // box colliders rotate the other way to three.js (see layout.js): the wall runs along the flight
    world.addCollider({ x: cx, z: cz, hw: len / 2 + 0.05, hd: 0.2, ry: -(s.a.ry) });
  }

  // ---- the causeway's kerbs and the islet's rough edge (terrain-paths.js) ----
  scene.add(buildCauseway(planCauseway(97), M));

  // ---- the Lowlands: the Old Lava Tube's roof (with skylights), the quays' kerbs (terrain-lowlands.js) ----
  const tubeRoof = buildTubeRoof(M);
  scene.add(tubeRoof.group);
  {
    const kerbs = planQuayKerbs(131);
    if (kerbs.length) scene.add(cellInstances(wallBlockGeo(29), M.stairWall, kerbs, { name: 'terrain:quayKerbs' }));
  }

  // ---- (look round 2, R2-T7) the chain bridge's anchor ledge on the Ashwood's rim ----
  {
    const blocks = planLanding(surf.meshHeight);
    if (blocks.length) scene.add(cellInstances(wallBlockGeo(31), M.stairWall, blocks, { name: 'terrain:landing' }, 60));
    for (const b of blocks) if (b.big) world.addCollider({ x: b.x, z: b.z, r: b.s[0] * 0.45 });
  }

  // ---- (look round 2) the Ashwood stream's ford: flat stepping stones across it, awash (L.FORD) ----
  {
    const F = L.FORD;
    const r2 = new Rng(2153);
    const list = [];
    for (const t of [-1.25, -0.6, 0.05, 0.7, 1.3]) {
      const j = r2.float(-0.25, 0.25);
      const x = F.x + F.dir[0] * t - F.dir[1] * j, z = F.z + F.dir[1] * t + F.dir[0] * j;
      const sz = r2.float(0.34, 0.48);
      list.push({ x, y: F.y + 0.03 - sz * 0.22, z, ry: r2.float(0, Math.PI * 2), s: [sz, sz * 0.32, sz * r2.float(0.8, 1.1)], light: r2.float(-0.04, 0.04) });
    }
    scene.add(cellInstances(rockGeo(73, 1, 0.9), M.boulder, list, { name: 'terrain:fordStones', castShadow: false }, 60));
  }

  // ---- the geysers' and the ember vents' mouths (terrain-lowlands.js) ----
  const mouths = buildMouths(M, surf.meshHeight, rockGeo(71, 1, 0.9));
  scene.add(mouths.group);

  // ---- the basalt columns (terrain-columns.js) ----
  const colPlan = planColumns({ heightAt: surf.meshHeight, weightsAt: (x, z) => groundWeights(x, z) });
  const cols = buildColumns(colPlan, M, { shadowProxy: !ctx.perfOff && !ctx.perfSkip?.has('proxy') });
  scene.add(cols.group);
  for (const it of colPlan.items) if (it.proud > 0.5) world.addCollider({ x: it.x, z: it.z, r: it.r * 0.9 });
  const tCols = performance.now();

  // ---- the Old Mine's vault and hood (terrain-mine.js) ----
  const mine = buildMine(M, { heightAt: surf.meshHeight });
  scene.add(mine.group);
  for (const c of mine.colliders) world.addCollider(c);

  // ---- loose rock (terrain-rocks.js) ----
  const rockPlan = planRocks({ heightAt: surf.meshHeight });
  const rocks = buildRocks(rockPlan, M);
  scene.add(rocks.group);
  for (const c of rockPlan.colliders) world.addCollider(c);
  // (look round 3, R3-T1) the outcrops along the big slopes' strata
  const outPlan = planOutcrops({ heightAt: surf.meshHeight, strataAt, coneAt, spoil: SPOIL, spoilAt });
  const outcrops = buildOutcrops(outPlan, M, wallBlockGeo(37));
  scene.add(outcrops.group);
  for (const c of outPlan.colliders) world.addCollider(c);

  // ---- the glowing cracks and the rim's seams (terrain-cracks.js) ----
  const cracks = buildCracks(ctx, { heightAt: surf.meshHeight, normalAt: (x, z) => L.normalAt(x, z), wall });
  scene.add(cracks.group);

  // ---- ash footprints: world.prints (terrain-prints.js) ----
  const prints = buildPrints(ctx, { heightAt: surf.meshHeight });

  const tris = surf.tris + glass.tris + sinter.tris + litter.tris + isletWall.tris + tubeRoof.tris + wall.tris + L.TREADS.length * 64 + stairPlan.walls.length * 84 + cols.tris + cracks.tris + rocks.tris + mine.tris + paving.tris + ripples.tris + outcrops.tris;
  console.info(`[terrain] surface ${Math.round(tSurf - t0)} ms, edge ${Math.round(tEdge - tSurf)} ms, columns ${Math.round(tCols - tEdge)} ms, total ${Math.round(performance.now() - t0)} ms; ${L.TREADS.length} treads, ${stairPlan.walls.length} wall blocks, ${cols.count} columns (${Math.round(cols.tris / 1000)}k tris, ${cols.draws} draws), ${rockPlan.boulders.length} boulders, ${rockPlan.bombs.length} bombs, ${rockPlan.slabs.length} slabs, ${rockPlan.stones.length} stones, ${outPlan.blocks.length} outcrops, about ${Math.round(tris / 1000)}k triangles`);

  const api = {
    rim: {
      cols: wall.cols.map((c) => ({ a: c.a, x: c.x, y: c.y, z: c.z, nx: c.nx, nz: c.nz })),
      at: (a) => wall.cols[((Math.round((a / (Math.PI * 2)) * wall.cols.length) % wall.cols.length) + wall.cols.length) % wall.cols.length],
      offsetAt: wall.offsetAt,
      ledges: wall.ledges,
    },
    underside: { tipY: TIP_Y, tip: [TIP.x, TIP_Y, TIP.z] },
    /** the old lava tubes' mouths in the rim's wall: [{ x, y, z, nx, nz, r, glow }] */
    tubes,
    stairs: L.TREADS.map(({ x, y, z, ry, hw, hd }) => ({ x, y, z, ry, hw, hd })),
    groundKind,
    groundWeights: (x, z) => groundWeights(x, z),
    heightAt: surf.meshHeight,
    /** the geysers' and ember vents' mouths: [{ kind 'geyser' | 'vent', x, y (rim), z, r (pit radius), floor (pit bottom y), big }] */
    mouths: mouths.mouths,
    /** the proud basalt columns' tops (crags on the crest and a few tall ones on the faces): ravens and goats perch here */
    perches: colPlan.tops,
    /** the glowing cracks: L.CRACKS drawn; flare(x, z, r, k, life) brightens those near a point (the hammer slam) */
    cracks: { list: L.CRACKS, flare: cracks.flare },
    /** boulders and bombs: [{ x, y, z, r }] (sit, perch, hide behind) */
    rocks: rockPlan.boulders.concat(rockPlan.bombs).map((b) => ({ x: b.x, y: b.y, z: b.z, r: Math.max(b.s[0], b.s[2]) })),
    prints,
    update(dt) {
      // (look round 2) the obsidian's glint is the night's and the dusk's (19 h to 5.5 h): by day nothing sparkles
      {
        const h = ctx.env?.hour ?? 12;
        const nw = h >= 12 ? smoothstep(18.8, 19.6, h) : 1 - smoothstep(5.0, 5.6, h);
        if (M.glass.uniforms.uGlint) M.glass.uniforms.uGlint.value = 0.22 * nw;
        if (M.obsidian.uniforms.uGlint) M.obsidian.uniforms.uGlint.value = 0.3 * nw;
        for (const m of [M.shard, M.shardWarm, M.spireSky, M.spireLava]) if (m.uniforms.uGlint) m.uniforms.uGlint.value = 0.35 * nw;
      }
      prints.update(dt);
      cracks.update(dt, ctx.env);
      ripples.update(dt, ctx.env);
      if (rocks.stones) rocks.stones.visible = U.uPPU.value > 6;
      // the ripples fade out under ppu 7 in their shader: don't draw them at all when zoomed further out
      ripples.group.visible = U.uPPU.value > 6.4;
    },
  };
  if (ctx.forge) ctx.forge.terrain = api;
  return api;
}
