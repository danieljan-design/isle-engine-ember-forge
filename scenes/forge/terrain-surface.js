import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { fbm, vnoise, ridged, hash2, smoothstep, clamp } from '../../engine/noise.js';
import * as L from './layout.js';

// The volcano's top surface: the plan's height grid as a mesh (0.5 m), split into tiles so the camera only draws what
// it sees, with eight ground layers painted per vertex: ash, cinder, old cooled flows (crust), paving (stone), basalt
// (rock), scree, the scorched banks by the lava (hot) and sulfur. The basalt gets columnar facets in its normals (a
// hexagonal cell per column, so the cliffs read as stacked columns), the flows ropes across their run, the ash soft
// drift ripples.

export const LAYERS = ['ash', 'cinder', 'crust', 'stone', 'rock', 'scree', 'hot', 'sulfur'];
export const GROUND_RAMPS = LAYERS.map((k) => `fterrain.${k}`);

// the prevailing wind (it carries the ash and the vent's smoke) comes from the north-west, down the cone
export const WIND = { x: 0.62, z: 0.78 };

/** project a point radially onto the rim (same parametrisation as layout.rimPoint) */
export function toRim(x, z) {
  // (Lowlands) points round the Glass Spire's islet go to its own rim
  // (look round 2, R2-T7: by the nearer rim, so a node off the main land by the chain bridge's landing is never pulled
  // across the gap to the islet: that drew a flat strip of ground in the air under the bridge)
  const m = L.rimPoint(Math.atan2(z - L.CENTRE.z, x - L.CENTRE.x));
  if (Math.abs(x - L.SPIRE.x) < 24 && Math.abs(z - L.SPIRE.z) < 24 && L.isletDist(x, z) > -8) {
    const i = L.isletPoint(Math.atan2(z - L.SPIRE.z, x - L.SPIRE.x));
    if (Math.hypot(i[0] - x, i[1] - z) < Math.hypot(m[0] - x, m[1] - z)) return i;
  }
  return m;
}

// the hot spots that grow sulfur: the vent's throat and rim, the gully's lava fall, the hot spring
const SULFUR = [
  { x: L.VENT.x, z: L.VENT.z, r: L.VENT.throat + 1.9 }, // (look round 1: a ring of crust on the throat's lip, not a yellow cap on the taller cone)
  { x: L.LAVA.falls[1].x, z: L.LAVA.falls[1].z, r: 2.4 },
  { x: L.SPRING.source.x, z: L.SPRING.source.z, r: 1.8 },
];
// the geysers' sinter aprons: pale, mineral (the scree layer), ragged
const GEYSER_MARKS = L.MOUTHS.filter((m) => m.kind === 'geyser').map((m) => ({ x: m.x, z: m.z, r: m.r * 1.2 }));
// the ember vents' scorched rings
const VENT_MARKS = L.MOUTHS.filter((m) => m.kind === 'vent').map((m) => ({ x: m.x, z: m.z, r: m.r * 1.15 }));
// (look round 2, R2-T6) the cliff behind the harbour's main fall: black basalt, a narrow scorched streak beside the lava
const MAIN_FALL = L.LAVA.falls.find((f) => f.name === 'main');

// ---- (look round 4) the summit cone, the harbour's drifts, the mine's spoil ------------------------------------------

/**
 * (R4-T2) the vent cone was a smooth wedge. Its slopes run 55 to 75 degrees, so on the 0.5 m grid anything laid along
 * its contours (the strata's ledges, a bench painted or cut in) smears down the fall line: the ledges are real blocks
 * instead (terrain-rocks.js planOutcrops, the cone's rings). Here: the cone's ground (bare basalt, four old flow
 * tongues of dark crust down from the lip, thin sulfur streaks under the throat on the faces the views see) and a lip
 * broken into notches. Returns null off the cone, else { k (the cone's share: 0 on the ways, the lava, the landings),
 * d, a, tongue, sulfur, notch (m the lip is cut down) }.
 */
const CONE_TONGUES = [[-24, 11.5, 0.9, 1.3], [31, 9.5, 0.75, 4.1], [97, 12, 1.0, 2.2], [151, 10.5, 0.85, 5.7]].map(([deg, len, w, seed]) => ({ a: (deg * Math.PI) / 180, len, w, seed }));
export function coneAt(x, z) {
  const V = L.VENT;
  const dx = x - V.x, dz = z - V.z;
  if (Math.abs(dx) > V.r + 4 || Math.abs(dz) > V.r + 4) return null;
  const d = Math.hypot(dx, dz);
  const rim = V.throat + 1.0;
  if (d > V.r + 4 || d < V.throat + 0.4) return null;
  const a = Math.atan2(dz, dx);
  // the lip: notches (two or three round the ring) and small teeth between them
  const lipK = smoothstep(V.throat + 0.4, rim - 0.2, d) * (1 - smoothstep(rim + 0.5, rim + 2.4, d));
  const nn = vnoise(Math.cos(a) * 1.9 + 5.3, Math.sin(a) * 1.9 - 2.1, 4101);
  const notch = lipK * (smoothstep(0.55, 0.78, nn) * 1.5 + 0.45 * vnoise(Math.cos(a) * 6.5 + 1, Math.sin(a) * 6.5 + 4, 4103));
  let k = 1 - smoothstep(V.r + 0.5, V.r + 4, d);
  if (d > rim + 0.6) {
    const p = L.pathAt(x, z);
    k *= smoothstep(p.w + 0.7, p.w + 1.9, p.d) * smoothstep(1.4, 3.0, L.lavaDist(x, z)) * smoothstep(30, 42, L.slopeAt(x, z));
    if (k > 0 && d > V.throat + 2.0 && L.reserved(x, z, 0.3)) k = 0;
  } else k *= smoothstep(rim - 0.3, rim + 0.6, d);
  // the old flow tongues: from the lip down, a little wider as they go, wandering, a ragged tip
  let tongue = 0;
  if (d > rim - 0.4) for (const t of CONE_TONGUES) {
    const along = d - rim;
    if (along > t.len) continue;
    let da = a - (t.a + 0.13 * Math.sin(along * 0.55 + t.seed) + 0.05 * Math.sin(along * 1.7 + t.seed * 2));
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const lat = Math.abs(da) * d + (vnoise(x * 1.3 + t.seed, z * 1.3, 4111) - 0.5) * 0.45;
    const w = t.w * (0.8 + 0.07 * along);
    tongue = Math.max(tongue, (1 - smoothstep(w - 0.3, w + 0.2, lat)) * (1 - smoothstep(t.len - 3, t.len, along + (vnoise(x * 0.8, z * 0.8 + t.seed, 4113) - 0.5) * 2)));
  }
  // sulfur: thin streaks running down from under the lip, on the south and east faces (the ones every view shows)
  const face = smoothstep(-0.35, 0.3, Math.cos(a - 0.9));
  const sulfur = face * smoothstep(0.66, 0.8, vnoise(a * 9.5 + 2, d * 0.3, 4115)) * smoothstep(rim + 0.2, rim + 0.9, d) * (1 - smoothstep(rim + 0.8, rim + 3.4, d + (vnoise(a * 9, 3, 4117) - 0.5) * 2.0));
  return { k, d, a, tongue, sulfur, notch };
}
/** (R4-T2) how far the drawn ground is cut under the plan's at the crater's lip (m): its notches and teeth */
export function coneCut(x, z, h0) {
  const c = coneAt(x, z);
  if (!c || c.notch <= 0) return 0;
  // (the throat's floor is never cut through)
  return Math.max(0, c.d < L.VENT.throat + 1.6 ? Math.min(c.notch, h0 - (L.VENT.throatY + 0.25)) : c.notch);
}

/** (R4-T3) the harbour lobe's open ash: 0..1 on a drift (a long low heap of ash lying across the wind) */
export function harbourDrift(x, z) {
  if (x < 50 || L.lobeAt(x, z) !== 'harbour') return 0;
  const u = x * WIND.x + z * WIND.z, v = z * WIND.x - x * WIND.z;
  let k = smoothstep(0.55, 0.68, vnoise(u * 0.17 + 3.7, v * 0.06 - 1.3, 4201) + (vnoise(u * 0.5, v * 0.3, 4203) - 0.5) * 0.16);
  if (k <= 0) return 0;
  const p = L.pathAt(x, z);
  k *= (1 - smoothstep(0.0, 0.3, L.zones.quay(x, z))) * smoothstep(1.6, 3.2, L.lavaDist(x, z)) * smoothstep(p.w + 0.3, p.w + 1.4, p.d) * (1 - smoothstep(12, 20, L.slopeAt(x, z)));
  return k;
}

/** (R4-T4) the Old Mine's spoil on the bare outer slope west of it: three fans of red-brown waste under old tips */
export const SPOIL = [{ x: -52.2, z: -13, len: 10.5, w: 1.0 }, { x: -53.2, z: -4, len: 12.5, w: 1.25 }, { x: -52.6, z: 3.6, len: 9, w: 0.9 }];
export function spoilAt(x, z) {
  if (x > -50 || x < -68 || z < -18 || z > 9) return 0;
  let best = 0;
  for (const f of SPOIL) {
    const n = L.normalAt(f.x - 3, f.z, 1.5);
    const hl = Math.hypot(n[0], n[2]) || 1;
    const dx = n[0] / hl, dz = n[2] / hl; // down the fall line
    const t = (x - f.x) * dx + (z - f.z) * dz, l = Math.abs((x - f.x) * -dz + (z - f.z) * dx);
    if (t < -0.6 || t > f.len + 1) continue;
    const w = f.w * (0.7 + t * 0.26);
    const rag = (vnoise(x * 0.9 + f.x, z * 0.9, 4301) - 0.5);
    best = Math.max(best, (1 - smoothstep(w * 0.55, w, l + rag * 0.8)) * smoothstep(-0.6, 0.6, t) * (1 - smoothstep(f.len * 0.55, f.len, t + rag * 3)));
  }
  return best;
}

/**
 * (look round 3, R3-T1) the strata on the big slopes: every steep outer slope (the heart's outer flanks, the joins, the
 * spur) is broken into basalt outcrops along its contours, a ledge every 4 to 6 m down the fall line, each a band of
 * rock (its face, column facets in the normals), a lit lip on top and a fan of scree under it; the outcrops come and go
 * in stretches. Never in the crater, on the ways, the lots, the lava's banks, the mouths or the spire's islet.
 * Returns null off them, else { k (the slope's share), face, lip, scree, shade (the band just under a face) } 0..1.
 */
export function strataAt(x, z, y = L.height(x, z), sl = L.slopeAt(x, z)) {
  const k0 = smoothstep(21, 29, sl);
  if (k0 <= 0) return null;
  if (L.craterDist(x, z) < 1.0) return null;
  if (L.inSpireBox(x, z)) return null;
  // (R4-T2) the vent cone carries its own benches (coneAt)
  if (Math.hypot(x - L.VENT.x, z - L.VENT.z) < L.VENT.r + 0.5) return null;
  const lv = L.lavaDist(x, z);
  if (lv < 1.6) return null;
  const p = L.pathAt(x, z);
  let k = k0 * smoothstep(p.w + 0.6, p.w + 1.8, p.d) * smoothstep(1.6, 3.2, lv);
  if (k <= 0 || L.reserved(x, z, 0.2)) return null;
  for (const m of L.MOUTHS) if (Math.abs(x - m.x) < 6 && Math.abs(z - m.z) < 6) k *= smoothstep(m.r * 1.3, m.r * 2.2, Math.hypot(x - m.x, z - m.z));
  if (k <= 0) return null;
  // the ledges' vertical spacing wanders (2.1 to 2.9 m: 4 to 6 m down a 30 to 40 degree slope), the contours warped
  const P = 2.5 + (fbm(x * 0.045 + 3, z * 0.045 - 9, 2, 3101) - 0.5) * 0.8;
  const ph = (y + (fbm(x * 0.085 - 2, z * 0.085 + 5, 2, 3103) - 0.5) * 2.6 + (vnoise(x * 0.42 + 4, z * 0.42, 3105) - 0.5) * 0.45) / P;
  const u = ph - Math.floor(ph);
  // the outcrops come and go: stretches 3 to 10 m along the contour, a ragged end
  const run = smoothstep(0.34, 0.52, vnoise(x * 0.15 + 11, z * 0.15 - 4, 3107) + (vnoise(x * 0.9, z * 0.9, 3109) - 0.5) * 0.18);
  const tall = 0.24 + 0.12 * vnoise(x * 0.3 - 6, z * 0.3 + 1, 3111); // the face's share of the step
  const face = smoothstep(1 - tall - 0.04, 1 - tall + 0.03, u) * run;
  const lip = (1 - smoothstep(0.0, 0.1, u)) * run;
  const shade = smoothstep(1 - tall - 0.18, 1 - tall - 0.04, u) * (1 - smoothstep(1 - tall - 0.04, 1 - tall + 0.02, u)) * run;
  const scree = smoothstep(1 - tall - 0.34, 1 - tall - 0.12, u) * (1 - smoothstep(1 - tall - 0.04, 1 - tall + 0.02, u)) * (0.45 + 0.55 * run);
  return { k, face, lip, scree, shade, u, run };
}

/**
 * Ground layer weights at (x, z): { ash, cinder, crust, stone, rock, scree, hot, sulfur } (sum 1).
 * Later layers paint over earlier ones.
 */
export function groundWeights(x, z, out = {}) {
  for (const k of LAYERS) out[k] = 0;
  const sl = L.slopeAt(x, z);
  const n1 = fbm(x * 0.21 + 3.1, z * 0.21 - 1.7, 3, 901); // ~5 m
  const n2 = fbm(x * 0.8 + 7.3, z * 0.8 + 2.9, 2, 907); // ~1 m
  const paint = (k, c) => {
    if (!(c > 0)) return;
    c = Math.min(1, c);
    for (const key of LAYERS) out[key] *= 1 - c;
    out[k] += c;
  };
  out.ash = 1;
  // cinder fields: the floor round the lava, the breach, the outer south, round the cinder cones
  // (look round 2, R2-T8: broken into speckled patches, never a flat band round the rivers)
  paint('cinder', smoothstep(0.35, 0.7, L.zones.cinder(x, z) + (n2 - 0.5) * 0.35) * (0.45 + 0.55 * smoothstep(0.3, 0.62, vnoise(x * 1.9 + 3, z * 1.9 - 1, 939))));
  // the old cooled flows: ropey crust (ragged edges)
  paint('crust', smoothstep(0.3, 0.6, L.flowWeight(x, z) + (n2 - 0.5) * 0.3));
  // scree at the feet of the cliffs (in patches) and on the steep ash under them
  paint('scree', smoothstep(0.45, 0.8, smoothstep(24, 34, sl) * (1 - smoothstep(42, 50, sl)) + (n1 - 0.5) * 0.5) * 0.85);
  // basalt: the cliffs and the crest's crags
  paint('rock', smoothstep(40, 50, sl + (n1 - 0.5) * 14 + (n2 - 0.5) * 6));
  // (look round 3, R3-T1) the big slopes' strata: an outcrop's face basalt, a fan of scree under it
  {
    const s = strataAt(x, z, L.height(x, z), sl);
    if (s) {
      paint('scree', s.scree * s.k * 0.9);
      paint('rock', smoothstep(0.3, 0.6, s.face + (n2 - 0.5) * 0.3) * s.k);
    }
  }
  // (look round 4, R4-T2) the vent cone: bare basalt, the old flow tongues, thin sulfur streaks under the lip
  {
    const c = coneAt(x, z);
    if (c) {
      paint('rock', c.k * 0.9);
      paint('crust', smoothstep(0.35, 0.6, c.tongue + (n2 - 0.5) * 0.2) * 0.92);
      paint('sulfur', c.sulfur * 0.5 * smoothstep(0.35, 0.6, n2 + 0.1));
    }
  }
  // (R4-T4) the mine's spoil fans down the outer slope: red-brown waste, grey rubble through it
  {
    const sp = spoilAt(x, z);
    if (sp > 0) {
      paint('scree', sp * 0.7);
      paint('cinder', sp * smoothstep(0.3, 0.6, vnoise(x * 1.7 + 2, z * 1.7 - 5, 4303)) * 0.9);
    }
  }
  // sulfur round the hot spots, in specks and crusts
  {
    let s = 0;
    for (const p of SULFUR) s = Math.max(s, 1 - smoothstep(p.r * 0.5, p.r, Math.hypot(x - p.x, z - p.z) + (n2 - 0.5) * 1.2));
    paint('sulfur', s * smoothstep(0.35, 0.55, n2 + 0.15));
  }
  // (Lowlands) the lobes' grounds, grey box: obsidian glass (the dark crust layer, under terrain's glass sheets), the
  // Ashwood's leaf litter (the red-brown cinder layer, under its own litter), the quays' stone
  {
    const lw = L.zones.lowland(x, z);
    if (lw > 0) {
      if (L.inSpireBox(x, z)) {
        let clear = 1 - smoothstep(0.2, 0.5, L.flowWeight(x, z));
        paint('crust', smoothstep(0.35, 0.6, L.zones.obsidian(x, z) + (n2 - 0.5) * 0.3) * lw * clear);
      } else {
        // (look round 2, R2-T1) the dark crust only under the glass sheets as drawn (terrain-glass.js), so no dithered
        // stair shows past their rounded edges
        const g = L.glassAt(x, z);
        paint('crust', smoothstep(0.5, 0.62, g) * lw);
        // the open ash of the Flats: scoria gravel in clusters (the cinder layer, broken up), drifts of paler ash
        // (look round 4, R4-T3: the harbour lobe's open ash takes the same treatment, a little denser on its smaller
        // ground; its drifts stay clean ash)
        const lobe = L.lobeAt(x, z);
        if ((lobe === 'flats' || lobe === 'harbour') && g < 0.45) {
          const hb = lobe === 'harbour';
          const cl = smoothstep(hb ? 0.64 : 0.72, 0.86, vnoise(x * 0.42 + 3, z * 0.42 - 1, 941)) * smoothstep(0.4, 0.75, vnoise(x * 2.1, z * 2.1, 943));
          paint('cinder', cl * 0.6 * lw);
          paint('scree', smoothstep(hb ? 0.6 : 0.7, 0.85, vnoise(x * 0.23 - 5, z * 0.23 + 2, 945)) * 0.55 * lw * (1 - L.zones.dunes(x, z)) * (hb ? 1 - harbourDrift(x, z) : 1));
        }
      }
      // (look round 2, R2-T4) the litter's red-brown only on gentle ground, its edge ragged: no salmon band at the foot
      // of the heart's slope (the litter's own layer, terrain-paving.js, covers the gentle part)
      paint('cinder', smoothstep(0.45, 0.75, L.zones.litter(x, z) + (n2 - 0.5) * 0.3) * 0.85 * lw * (1 - smoothstep(-3.5, -1, L.heartDist(x, z) + (n1 - 0.5) * 3)) * (1 - smoothstep(18, 26, sl)));
      paint('stone', L.zones.quay(x, z));
    }
  }
  // (look round 2, R2-T2) the geysers: the sinter itself is terrain-glass.js's terraced overlay; round it a wet dark
  // ring (the scree's dark end, broken), never an octagon
  for (const g of GEYSER_MARKS) {
    const a = Math.atan2(z - g.z, x - g.x);
    const d = Math.hypot(x - g.x, z - g.z) + (n2 - 0.5) * 1.2 + (vnoise(Math.cos(a) * 1.8 + g.x, Math.sin(a) * 1.8, 947) - 0.5) * 1.6;
    if (d < g.r * 1.25) paint('scree', (1 - smoothstep(g.r * 0.7, g.r * 1.25, d)) * 0.8 * (0.6 + 0.4 * vnoise(x * 1.6, z * 1.6, 949)));
  }
  // the ember vents' mouths: dark scoria on the cone, the scorch fading out unevenly in patches (no outline)
  for (const v of VENT_MARKS) {
    const a = Math.atan2(z - v.z, x - v.x);
    const lob = (vnoise(Math.cos(a) * 1.7 + v.x, Math.sin(a) * 1.7 + v.z, 951) - 0.5) * 2.4;
    const d = Math.hypot(x - v.x, z - v.z) + (n2 - 0.5) * 1.1 + lob;
    if (d < v.r * 1.9) {
      paint('cinder', (1 - smoothstep(v.r * 0.55, v.r * 1.7, d)) * 0.85 * smoothstep(0.25, 0.6, vnoise(x * 1.3 - 2, z * 1.3 + 7, 953) + (1 - smoothstep(0, v.r * 0.8, d)) * 0.5));
      // (look round 3, R3-T5) the rust apron fades out over a metre and more in ragged patches (a wide soft weight the
      // splat's dither breaks up), never a polygon's straight edge where the weight went 0 to 1 in one triangle
      const hp = smoothstep(0.3, 0.7, vnoise(x * 2.6 + 5, z * 2.6 - 3, 957));
      paint('hot', (1 - smoothstep(v.r * 0.2, v.r * (0.75 + 0.5 * hp), d)) * (0.55 + 0.35 * hp));
    }
  }
  // the scorched banks: a rim of rust-brown rock along every lava edge, fading out over a metre or two
  {
    const d = L.lavaDist(x, z);
    // (look round 1, T6: under 0.6 m wide, ragged, speckled with the cinder through it)
    if (d < 1.2) paint('hot', (1 - smoothstep(0.05 + n2 * 0.2, 0.32 + n1 * 0.3, d)) * (0.7 + 0.25 * smoothstep(0.3, 0.6, vnoise(x * 4.3, z * 4.3, 911))));
  }
  // (look round 2, R2-T6) the main fall's cliff: black basalt with dark crust drips down it, the rust only a narrow
  // scorched streak each side of the falling lava
  if (MAIN_FALL && Math.abs(x - MAIN_FALL.x) < 14 && Math.abs(z - MAIN_FALL.z) < 14) {
    const F = MAIN_FALL;
    const lat = (x - F.x) * -F.nz + (z - F.z) * F.nx, out = (x - F.x) * F.nx + (z - F.z) * F.nz;
    // (the face drops into the lagoon's basin: steep ground counts however near the lava it is in plan)
    if (out > -2.5 && out < 12 && (L.lagoonDist(x, z) > 1.0 || sl > 32)) {
      const k = (1 - smoothstep(8, 11, Math.abs(lat) + (n1 - 0.5) * 3)) * smoothstep(22, 34, sl);
      if (k > 0) {
        paint('rock', k);
        const drip = smoothstep(0.62, 0.78, vnoise(lat * 1.6 + 3, out * 0.22 + (n2 - 0.5) * 0.4, 955));
        paint('crust', drip * k * 0.85);
        const sd = Math.abs(Math.abs(lat) - F.w * 0.5 - 0.45);
        paint('hot', (1 - smoothstep(0.2, 0.55, sd + (n2 - 0.5) * 0.3)) * k * 0.9);
      }
    }
  }
  // (look round 2, R2-T3) the Old Lava Tube's floor: dark basalt (the trodden track down its middle is the paths')
  {
    const q = L.nearestOnPolyline(L.TUBE.pts, x, z);
    if (q.d < L.TUBE.hw + 1.2) paint('crust', (1 - smoothstep(L.TUBE.hw - 0.2, L.TUBE.hw + 1.0, q.d)) * 0.9);
    // (look round 4, R4-T1) rubble fallen off the tube's roof down both flanks, in patches (where the baked shade used
    // to lie as soft dark blotches)
    else if (q.d < L.TUBE.hw + 4.6) paint('scree', smoothstep(0.4, 0.6, vnoise(x * 0.55 + 9, z * 0.55 - 2, 4305) + (n2 - 0.5) * 0.25) * (1 - smoothstep(L.TUBE.hw + 2.0, L.TUBE.hw + 4.6, q.d)) * 0.8);
  }
  // paving: the square, the building pads, the Great Forge's terrace in front of the door, the summit's lookout
  {
    let st = 0;
    if (L.rectDist(L.SITES.plaza, x, z) < 0.6) st = 1 - smoothstep(-0.4, 0.5, L.rectDist(L.SITES.plaza, x, z) + (n2 - 0.5) * 0.4);
    for (const l of L.LOTS) {
      const d = L.rectDist(l, x, z);
      if (d < 1.2) st = Math.max(st, 1 - smoothstep(0.1, 0.9, d - 0.3 + (n2 - 0.5) * 0.5));
    }
    {
      const F = L.GREAT_FORGE.face;
      const [lx, lz] = L.toLocal(F, x, z);
      if (Math.abs(lx) < 9 && lz > 0 && lz < 7) st = Math.max(st, (1 - smoothstep(6, 9, Math.abs(lx))) * (1 - smoothstep(4.5, 7, lz + (n2 - 0.5) * 1.2)));
    }
    if (st > 0) paint('stone', st);
    // the Great Forge's cliff: bare basalt, the face the great door is set in
    {
      const F = L.GREAT_FORGE.face;
      const [lx, lz] = L.toLocal(F, x, z);
      if (Math.abs(lx) < F.w / 2 + 2 && lz < 0.4 && lz > -6) paint('rock', (1 - smoothstep(F.w / 2 - 0.5, F.w / 2 + 2, Math.abs(lx))) * smoothstep(0.4, -0.2, lz));
    }
  }
  // paths on top of everything: paving on the road, streets, stairs' landings and the causeway; trodden scree on tracks
  const p = L.pathAt(x, z);
  if (p.d < p.w + 1 && !p.onBridge) {
    const edge = (n2 - 0.5) * 0.36 + (vnoise(x * 2.3, z * 2.3, 917) - 0.5) * 0.18;
    const k = 1 - smoothstep(p.w * 0.6, p.w + 0.2, p.d + edge);
    if (p.kind === 'track') paint('scree', k * 0.8);
    else paint('stone', k);
  }
  // (look round 2, R2-T5) the Glass Spire: black glass everywhere off the ledge's tread (the ledge's cut banks too)
  if (Math.abs(x - L.SPIRE.x) < 10 && Math.abs(z - L.SPIRE.z) < 10 && Math.hypot(x - L.SPIRE.x, z - L.SPIRE.z) < L.SPIRE.coneR + 0.3) {
    // (the spiral's turns stack over each other in plan on the steep spike: a tread only at the path's own level)
    const tread = p.name === 'spiral' && Math.abs(L.height(x, z) - p.y) < 0.5 ? 1 - smoothstep(p.w * 0.85, p.w + 0.1, p.d) : 0;
    const top = 1 - smoothstep(L.SPIRE.platform - 0.4, L.SPIRE.platform + 0.2, Math.hypot(x - L.SPIRE.x, z - L.SPIRE.z));
    paint('crust', (1 - Math.max(tread, top)) * smoothstep(20, 35, sl));
  }
  // the causeway's deck and the islet (look round 1, T5): built stone, no scorched bank on them (the islet's edge
  // ragged, its rough blocks are terrain-paths.js's)
  if (Math.abs(x + 13) < 8 && Math.abs(z - 2) < 5) {
    const c = L.causewayIn(x, z) + (n2 - 0.5) * 0.35 + (vnoise(x * 3.1, z * 3.1, 919) - 0.5) * 0.2;
    if (c > -0.15) paint('stone', smoothstep(-0.15, 0.2, c));
  }
  // the rails' bed: trodden gravel
  {
    const q = L.nearestOnPolyline(L.RAILS.pts, x, z);
    if (q.d < 1.6) paint('scree', (1 - smoothstep(0.7, 1.4, q.d + (n2 - 0.5) * 0.3)) * 0.85);
  }
  return out;
}

/** the dominant ground kind at (x, z) */
export function groundKind(x, z) {
  const w = groundWeights(x, z);
  let best = 'ash';
  for (const k of LAYERS) if (w[k] > w[best]) best = k;
  return best;
}

// ---- normals: columns on basalt, ropes on the flows, soft ripples on ash --------------------------

/** the hexagonal column cell holding (x, z): its centre and a hash, columns about `size` m across */
export function columnCell(x, z, size = 0.9) {
  // axial hex grid
  const q = (x * Math.sqrt(3) / 3 - z / 3) / size;
  const r = (z * 2 / 3) / size;
  let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
  const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry - (-q - r));
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy <= dz) rz = -rx - ry;
  const cx = size * Math.sqrt(3) * (rx + rz / 2), cz = size * 1.5 * rz;
  return { cx, cz, i: rx, j: rz, h: hash2(rx, rz, 919) };
}

/**
 * (look round 2, R2-T5) the Glass Spire's facets: its faces split into conchoidal planes about 1.6 m across (a
 * voronoi in angle and height), each tilted its own way. Returns null off the spike, else { h (0..1 the cell's hash),
 * tx, tz (the tilt) }
 */
export function spireFacet(x, z, y) {
  const S = L.SPIRE;
  const d = Math.hypot(x - S.x, z - S.z);
  if (d > S.coneR + 0.6 || d < S.platform - 0.2 || Math.abs(x - S.x) > 22) return null;
  const a = Math.atan2(z - S.z, x - S.x);
  const u = a * 4.2, v = (y - S.foot) * 0.62;
  const iu = Math.floor(u), iv = Math.floor(v);
  let best = 9, bh = 0, bi = 0, bj = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const ci = iu + i, cj = iv + j;
    const wi = ((ci % 26) + 26) % 26;
    const ox = ci + 0.15 + hash2(wi, cj, 2143) * 0.7, oy = cj + 0.15 + hash2(wi, cj, 2145) * 0.7;
    const dd = (u - ox) ** 2 + (v - oy) ** 2;
    if (dd < best) { best = dd; bi = wi; bj = cj; }
  }
  bh = hash2(bi, bj, 2147);
  return { h: bh, tx: (hash2(bi, bj, 2149) - 0.5) * 0.9, tz: (hash2(bi, bj, 2151) - 0.5) * 0.9, ty: (bh - 0.5) * 0.4 };
}

/** (look round 3, R3-T1) the slopes' facet cell holding (x, z): a jittered grid about 1.6 m, nearest point wins */
export function slopeCell(x, z, size = 1.6) {
  const fx = x / size, fz = z / size;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  let best = 9, bi = 0, bj = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const ci = ix + i, cj = iz + j;
    const ox = ci + 0.12 + hash2(ci, cj, 3121) * 0.76, oz = cj + 0.12 + hash2(ci, cj, 3123) * 0.76;
    const d = (fx - ox) ** 2 + (fz - oz) ** 2;
    if (d < best) { best = d; bi = ci; bj = cj; }
  }
  return { cx: (bi + 0.12 + hash2(bi, bj, 3121) * 0.76) * size, cz: (bj + 0.12 + hash2(bi, bj, 3123) * 0.76) * size, h: hash2(bi, bj, 3125), h2: hash2(bi, bj, 3127), h3: hash2(bi, bj, 3129) };
}

/** (look round 3, R3-T1) how much the outer slopes' facets apply at (x, z): 0 on flat ground, the crater, the ways */
export function slopeFacetK(x, z, sl = L.slopeAt(x, z)) {
  const fk = smoothstep(14, 24, sl);
  if (fk <= 0 || L.craterDist(x, z) <= 0.5 || L.inSpireBox(x, z)) return 0;
  const p = L.pathAt(x, z);
  return fk * smoothstep(p.w + 0.2, p.w + 1.0, p.d);
}

const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
/** the plan's normal bent into column facets where there is basalt, ropes on the flows, ripples on the ash */
export function groundNormal(x, z, w, out = new THREE.Vector3()) {
  const n = L.normalAt(x, z, 0.5);
  out.set(n[0], n[1], n[2]);
  // (look round 2, R2-T5) the spire's faces in flat tilted planes (the ledge's bench keeps the plan's normal)
  if (Math.abs(x - L.SPIRE.x) < 9 && Math.abs(z - L.SPIRE.z) < 9 && out.y < 0.8) {
    const f = spireFacet(x, z, L.height(x, z));
    if (f) {
      out.x += f.tx; out.z += f.tz; out.y += f.ty;
      return out.normalize();
    }
  }
  // (look round 3, R3-T1) the big outer slopes in flat facets: each irregular cell about 1.6 m across takes one tilted
  // plane (the slope's own normal at the cell's centre, turned a little its own way), so the light on a slope steps
  // from facet to facet like broken rock instead of rolling smoothly over the lumps (which, dithered, read as airbrush)
  const facetK = slopeFacetK(x, z);
  if (facetK > 0) {
    const c = slopeCell(x, z);
    const cn = L.normalAt(c.cx, c.cz, 1.0);
    _t.set(cn[0] + (c.h - 0.5) * 0.5, cn[1] + (c.h2 - 0.5) * 0.16, cn[2] + (c.h3 - 0.5) * 0.5).normalize();
    out.lerp(_t, facetK * 0.9).normalize();
  }
  // (look round 3, R3-T1) the strata: an outcrop's face turned out over the fall line (steeper), its lip and the tread
  // over it laid back (lit), so each ledge reads as a step in the light, not a smudge
  {
    const s = strataAt(x, z);
    if (s) {
      const hl = Math.hypot(out.x, out.z) || 1;
      const dx = out.x / hl, dz = out.z / hl;
      const f = s.face * s.k, l = s.lip * s.k;
      out.x += dx * (0.75 * f - 0.35 * l);
      out.z += dz * (0.75 * f - 0.35 * l);
      out.y += 0.25 * l - 0.15 * f;
      out.normalize();
    }
  }
  // (look round 3: on the outer slopes' facets the hexagon's small facets are mostly left out: sampled on the 0.5 m
  // grid they shimmered into a murk; the columns themselves stand on the inner walls)
  const rockW = clamp(w.rock * 1.3 + w.scree * 0.35) * (1 - 0.75 * facetK);
  if (rockW > 0.02) {
    // a column's face: the normal leans towards the facet of the hexagon this point sits on (out from the column's
    // centre, snapped to one of six directions), so a cliff reads as a row of upright prisms, each lit a tone apart
    const c = columnCell(x, z, 0.85 + 0.25 * fbm(x * 0.05, z * 0.05, 2, 921));
    let ax = x - c.cx, az = z - c.cz;
    const a = Math.round(Math.atan2(az, ax) / (Math.PI / 3)) * (Math.PI / 3) + Math.PI / 6;
    ax = Math.cos(a); az = Math.sin(a);
    _n.copy(out);
    _n.x += ax * 0.42 + (c.h - 0.5) * 0.25;
    _n.z += az * 0.42;
    // the columns' tops step: on gentler rock each column's top tilts a little its own way
    _n.y += (hash2(c.i, c.j, 923) - 0.5) * 0.2;
    _n.normalize();
    out.lerp(_n, rockW).normalize();
  }
  // ropes across the flows' run (pahoehoe): a short wave, its crests curving downstream
  if (w.crust > 0.05) {
    const u = x * 0.7 + z * 0.7 + fbm(x * 0.18, z * 0.18 + 4, 2, 925) * 4.0;
    const s = Math.sin(u * 5.2) + 0.4 * Math.sin(u * 10.4 + 1);
    out.x += s * 0.12 * w.crust;
    out.z += s * 0.12 * w.crust;
    out.normalize();
  }
  // soft drift ripples on open ash, across the wind, and broad hummocks
  const ashW = clamp(w.ash + w.cinder * 0.6) * (1 - smoothstep(16, 30, L.slopeAt(x, z)));
  if (ashW > 0.02) {
    const u = x * WIND.x + z * WIND.z;
    const wob = (fbm(x * 0.11 + 2, z * 0.11 - 6, 2, 927) - 0.5) * 6;
    const ph = (u + wob) * (Math.PI * 2 / 1.4);
    const s = Math.sin(ph) + 0.35 * Math.sin(ph * 2 + 0.8);
    const amp = 0.05 * ashW * smoothstep(0.35, 0.6, vnoise(x * 0.07 + 4, z * 0.07, 929) + 0.15);
    out.x += WIND.x * s * amp;
    out.z += WIND.z * s * amp;
    const e = 0.4;
    const H = (px, pz) => fbm(px * 0.22 + 5, pz * 0.22 - 3, 2, 931) + 0.35 * vnoise(px * 0.6 - 2, pz * 0.6 + 9, 933);
    const gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    out.x -= gx * 0.9 * ashW;
    out.z -= gz * 0.9 * ashW;
    out.normalize();
  }
  return out;
}

// ---- mesh -----------------------------------------------------------------------------------------

/**
 * The ground takes more of its light from the sky (skyK) and less from its flat lift (as the Monastery's), so the
 * night ground sits darker while flat ground by day is unchanged; `comp` puts the sky light slopes lose back through
 * the vertex light channel.
 */
export const GROUND_SKY = { skyK: 0.8, lift: -0.36, comp: 0.5 * (0.8 - 0.2) };

export const GRID = { x0: L.BOUNDS.x0, z0: L.BOUNDS.z0, step: 0.5, nx: 0, nz: 0 };
GRID.nx = Math.round((L.BOUNDS.x1 - GRID.x0) / GRID.step) + 1;
GRID.nz = Math.round((L.BOUNDS.z1 - GRID.z0) / GRID.step) + 1;

/**
 * Build the top surface. Returns { group, heights, inside, meshHeight(x, z), weightsAt(i, j), tris }. `cut(x, z, h)`
 * lowers the drawn ground under the plan's by that much (unused for now).
 */
export function buildSurface(material, { tile = 64, aoAt = null, cut = null } = {}) {
  const { x0, z0, step, nx, nz } = GRID;
  const N = nx * nz;
  const pos = new Float32Array(N * 3);
  const nrm = new Float32Array(N * 3);
  const sp1 = new Float32Array(N * 4);
  const sp2 = new Float32Array(N * 4);
  const col = new Float32Array(N * 3);
  const inside = new Uint8Array(N);
  const hgt = new Float32Array(N);
  const w = {};
  const v = new THREE.Vector3();
  const need = new Uint8Array(N);
  const far = new Uint8Array(N); // (perf) out on a lobe, away from the heart and the spire: may be drawn coarser
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (L.edgeDist(x0 + i * step, z0 + j * step) > 0) inside[j * nx + i] = 1;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!inside[j * nx + i]) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < nz) need[jj * nx + ii] = 1;
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!need[k]) continue;
      let x = x0 + i * step;
      let z = z0 + j * step;
      if (!inside[k]) [x, z] = toRim(x, z);
      else if (L.heartDist(x, z) < -12 && Math.abs(x - L.SPIRE.x) > 24 && L.edgeDist(x, z) > 2.5) far[k] = 1;
      const h0 = L.height(x, z);
      const c = cut && inside[k] ? cut(x, z, h0) : 0;
      const y = h0 - c;
      hgt[k] = y;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      groundWeights(x, z, w);
      sp1[k * 4] = w.ash; sp1[k * 4 + 1] = w.cinder; sp1[k * 4 + 2] = w.crust; sp1[k * 4 + 3] = w.stone;
      sp2[k * 4] = w.rock; sp2[k * 4 + 1] = w.scree; sp2[k * 4 + 2] = w.hot; sp2[k * 4 + 3] = w.sulfur;
      groundNormal(x, z, w, v);
      nrm[k * 3] = v.x; nrm[k * 3 + 1] = v.y; nrm[k * 3 + 2] = v.z;
      const ao = aoAt ? aoAt(x, z, y, w) : 0;
      col[k * 3] = 0.5 + ao + GROUND_SKY.comp * (1 - v.y) * (1 - 0.35 * clamp(w.rock * 1.3));
      // (look round 3, R3-T1) the slopes' tone changes as dithered steps (terrain.js's ground shader reads it: a narrow
      // ordered seam between tones instead of the flat ground's wide noise dither, which airbrushed the big slopes)
      // (look round 4, R4-T1: and wherever the baked shade is more than about half a tone, so on gentle ground it
      // meets the open ash in a stepped seam and never as a soft dark smudge)
      col[k * 3 + 2] = Math.max(smoothstep(15, 24, L.slopeAt(x, z)), L.joinBand(x, z) > 0 ? 1 : 0, smoothstep(0.06, 0.09, Math.abs(ao)));
    }
  }

  const group = new THREE.Group();
  group.name = 'terrain:top';
  let tris = 0;
  for (let tj = 0; tj < nz - 1; tj += tile) {
    for (let ti = 0; ti < nx - 1; ti += tile) {
      const i1 = Math.min(nx - 1, ti + tile), j1 = Math.min(nz - 1, tj + tile);
      const tw = i1 - ti + 1, th = j1 - tj + 1;
      const idx = [];
      const cellQuad = (i, j) => {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        if (!(inside[a] || inside[b] || inside[c] || inside[d])) return;
        const la = (j - tj) * tw + (i - ti);
        idx.push(la, la + tw, la + 1, la + 1, la + tw, la + tw + 1);
      };
      // (perf, Nov 30) flat lobe ground in 1 m quads instead of four 0.5 m ones, where the skipped vertices lie within
      // 5 cm of the big quad and carry the same ground (no layer edge, no path, no bank in it)
      const coarse = (i, j) => {
        if (i + 2 > i1 || j + 2 > j1) return false;
        for (let b2 = 0; b2 <= 2; b2++) for (let a2 = 0; a2 <= 2; a2++) if (!far[(j + b2) * nx + i + a2]) return false;
        const k00 = j * nx + i, k20 = k00 + 2, k02 = k00 + 2 * nx, k22 = k02 + 2;
        const h = (k) => hgt[k];
        for (let b2 = 0; b2 <= 2; b2++) for (let a2 = 0; a2 <= 2; a2++) {
          if ((a2 === 0 || a2 === 2) && (b2 === 0 || b2 === 2)) continue;
          const u = a2 / 2, t = b2 / 2;
          // the big quad's two triangles split like the small ones (a, c, b / b, c, d): lower left and upper right
          const lin = u + t <= 1 ? h(k00) + (h(k20) - h(k00)) * u + (h(k02) - h(k00)) * t : h(k22) + (h(k02) - h(k22)) * (1 - u) + (h(k20) - h(k22)) * (1 - t);
          const k = (j + b2) * nx + i + a2;
          if (Math.abs(hgt[k] - lin) > 0.05) return false;
          for (let q = 0; q < 4; q++) if (Math.abs(sp1[k * 4 + q] - sp1[k00 * 4 + q]) > 0.12 || Math.abs(sp2[k * 4 + q] - sp2[k00 * 4 + q]) > 0.12) return false;
        }
        return true;
      };
      for (let j = tj; j < j1; j += 2) for (let i = ti; i < i1; i += 2) {
        if (coarse(i, j)) {
          const la = (j - tj) * tw + (i - ti);
          idx.push(la, la + 2 * tw, la + 2, la + 2, la + 2 * tw, la + 2 * tw + 2);
          continue;
        }
        cellQuad(i, j);
        if (i + 1 < i1) cellQuad(i + 1, j);
        if (j + 1 < j1) cellQuad(i, j + 1);
        if (i + 1 < i1 && j + 1 < j1) cellQuad(i + 1, j + 1);
      }
      if (!idx.length) continue;
      tris += idx.length / 3;
      const tp = new Float32Array(tw * th * 3), tn = new Float32Array(tw * th * 3);
      const t1 = new Float32Array(tw * th * 4), t2 = new Float32Array(tw * th * 4), tc = new Float32Array(tw * th * 3);
      for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
        const k = (tj + j) * nx + ti + i, l = j * tw + i;
        tp.set(pos.subarray(k * 3, k * 3 + 3), l * 3);
        tn.set(nrm.subarray(k * 3, k * 3 + 3), l * 3);
        t1.set(sp1.subarray(k * 4, k * 4 + 4), l * 4);
        t2.set(sp2.subarray(k * 4, k * 4 + 4), l * 4);
        tc.set(col.subarray(k * 3, k * 3 + 3), l * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(tp, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(tn, 3));
      g.setAttribute('aSplat', new THREE.BufferAttribute(t1, 4));
      g.setAttribute('aSplat2', new THREE.BufferAttribute(t2, 4));
      g.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      g.setIndex(idx);
      // (perf, Nov 30) bounds from the vertices the tile draws: its unused ones sit at the origin, and with the lobes
      // far out every tile's sphere reached the town, so none was ever culled
      {
        const box = new THREE.Box3(), pv = new THREE.Vector3();
        for (const v of idx) box.expandByPoint(pv.set(tp[v * 3], tp[v * 3 + 1], tp[v * 3 + 2]));
        g.boundingBox = box;
        g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      }
      const m = new THREE.Mesh(g, material);
      m.name = `terrain:top:${ti}:${tj}`;
      m.layers.enable(LAYER_SHADOW);
      group.add(m);
    }
  }

  /** exact height of the drawn surface (same triangles as the mesh); falls back to the plan near the rim */
  function meshHeight(x, z) {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return L.height(x, z);
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    if (!(inside[a] && inside[b] && inside[c] && inside[d])) return L.height(x, z);
    const u = fx - i, t = fz - j;
    if (u + t <= 1) return hgt[a] + (hgt[b] - hgt[a]) * u + (hgt[c] - hgt[a]) * t;
    return hgt[d] + (hgt[c] - hgt[d]) * (1 - u) + (hgt[b] - hgt[d]) * (1 - t);
  }
  /** the drawn surface's normal at a grid node (for decals that lie on it) */
  function nodeNormal(i, j, out = [0, 1, 0]) {
    const k = clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1);
    out[0] = nrm[k * 3]; out[1] = nrm[k * 3 + 1]; out[2] = nrm[k * 3 + 2];
    return out;
  }

  return { group, meshHeight, nodeNormal, inside, heights: hgt, splat1: sp1, splat2: sp2, tris };
}
