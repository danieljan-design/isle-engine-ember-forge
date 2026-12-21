import * as THREE from 'three';
import { Rng, vnoise, clamp, lerp, smoothstep } from '../../engine/noise.js';
import { Geo, tube, smoothPath, cluster, crownHeights, blade, gem } from '../homestead/flora-geo.js';

// Plant models for Ember Forge (flora module). Every builder returns Geos modelled around (0, 0, 0) on the ground,
// built once per variant and instanced many times. Chunky toy scale: a charred tree is 3 to 6.5 m, a fern about a
// metre across, a fire lily clump about knee high with flowers about 0.4 m across, mushroom caps up to 0.4 m.
//
//   charredTree(spec, seed) -> { bark, embers, glows, height, perches, nest }   a black, twisted dead tree with
//                              glowing cracks in the bark, a smouldering hollow and now and then a crows' nest
//   fern(seed, size)        -> Geo                                    a rosette of arching serrated fronds
//   lilyClump(seed, n, stages) -> { leaves, petals: Geo[], hearts: Geo[], heads }   fire lilies, the petals and the
//                              glowing hearts built once per opening stage (0 a closed bud .. 1 wide open); the
//                              leaves and stems on ramp2 (blend 1), so flora.js merges them into each stage's petals
//   mushrooms(seed, n, size) -> { caps, glow }                        a cluster of amber-capped mushrooms (the pale
//                              stalks, the gills and the spots on the caps in glow: they glow at night)
//   ashTuft(seed, lean)     -> Geo (splat: ashStraw, ashSage, ashPale, ashRust)
//   redShrub(seed, w, h)    -> { core, leaves }                       a squat mound of dark red leaf clusters
//   lichenPatch(seed, w)    -> Geo                                    flat rust and ochre crusts (lie on a face)
//   mossCushion(seed, w)    -> Geo                                    low lumpy moss cushions
//   pottedPlant(seed, kind) -> { pot, fern, red, lilyLeaf, petals, heart }   a windowsill pot (kind 0 fern, 1 red
//                              shrublet, 2 a fire lily)
//
// The geometry's colour attribute is the flora convention (flora-geo.js): x = tone shift + 0.5, y = ramp2 blend,
// z = crown height for the leaf cells.

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** a quad a, b, c, d (vertex ids) wound so its face points along n (single-sided materials) */
function quadN(g, a, b, c, d, nx, ny, nz) {
  const P = g.p;
  _a.set(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]);
  _b.set(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]);
  _c.crossVectors(_a, _b);
  if (_c.x * nx + _c.y * ny + _c.z * nz >= 0) g.quad(a, b, c, d);
  else g.quad(a, d, c, b);
}
function triN(g, a, b, c, nx, ny, nz) {
  const P = g.p;
  _a.set(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]);
  _b.set(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]);
  _c.crossVectors(_a, _b);
  if (_c.x * nx + _c.y * ny + _c.z * nz >= 0) g.tri(a, b, c);
  else g.tri(a, c, b);
}

// ---------------------------------------------------------------------------------------------------------------
// charred trees

/**
 * A charred dead tree. spec: { h (height), r (trunk radius), limbs (main limbs), lean, broken (a snapped top with
 * splinters instead of a crown of limbs), nest (a crows' nest of twigs in the crotch), hollow (a smouldering hollow
 * at the foot), cracks (glowing cracks up the trunk) }. The bark (the nest's twigs in its burnt ramp2) and the embers
 * are separate Geos (two materials) that share the instance transform and one sway, so the embers stay in their cracks.
 */
export function charredTree(spec, seed = 1) {
  const rng = new Rng(seed * 7717 + 3);
  const bark = new Geo();
  const embers = new Geo();
  const h = spec.h, r0 = spec.r;
  const la = rng.float(0, TAU), lean = spec.lean ?? 0.3;
  // the trunk: a twisting, leaning S
  const ctrl = [V(0, -0.45, 0), V(0, 0.05, 0)];
  {
    let x = 0, z = 0;
    const nC = 4;
    const top = spec.broken ? 0.97 : 0.86;
    for (let i = 1; i <= nC; i++) {
      const t = i / nC;
      const w = 0.14 + 0.24 * t;
      x += (Math.cos(la) * lean) / nC + rng.float(-w, w);
      z += (Math.sin(la) * lean) / nC + rng.float(-w, w);
      ctrl.push(V(x, h * t * top, z));
    }
  }
  const pts = smoothPath(ctrl, 3);
  const trunkTop = pts[pts.length - 1].y;
  const rAt = (y) => {
    const t = clamp(y / h);
    return r0 * lerp(1.0, spec.broken ? 0.75 : 0.56, Math.pow(t, 0.9)) * (1 + 0.4 * (1 - smoothstep(0, 0.18, t)));
  };
  const radii = pts.map((p) => rAt(Math.max(0, p.y)));
  // the bark: char with warm burnt streaks (ramp2) up the trunk
  tube(bark, pts, radii, { sides: 7, rough: 0.22, light: (t, j) => -0.03 + 0.05 * t + (j % 2 ? 0.03 : -0.02), blend: (t, j) => (j % 4 === 1 ? 0.3 : 0), cap: !spec.broken });
  /** the trunk's axis point and radius at height y (pts rise monotonically) */
  const axisAt = (y, out = V()) => {
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].y >= y || i === pts.length - 1) {
        const a = pts[i - 1], b = pts[i];
        const f = clamp((y - a.y) / Math.max(1e-4, b.y - a.y));
        return out.set(lerp(a.x, b.x, f), y, lerp(a.z, b.z, f));
      }
    }
    return out.copy(pts[pts.length - 1]);
  };
  // roots: a flare of four or five gnarled roots into the ash
  {
    const n = rng.int(4, 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng.float(-0.35, 0.35);
      const ca = Math.cos(a), sa = Math.sin(a);
      const L = r0 * rng.float(2.2, 3.4);
      tube(bark, [V(0, 0.4, 0), V(ca * r0 * 1.2, 0.1, sa * r0 * 1.2), V(ca * L, -0.08, sa * L)], [r0 * 0.7, r0 * 0.48, 0.075], { sides: 5, cap: true, light: -0.05, blend: 0.15 });
    }
  }
  // a snapped top: splinters
  if (spec.broken) {
    const top = pts[pts.length - 1];
    const rt = radii[radii.length - 1];
    for (let i = 0; i < 4; i++) {
      const a = rng.float(0, TAU);
      const b = V(top.x + Math.cos(a) * rt * 0.45, top.y - 0.03, top.z + Math.sin(a) * rt * 0.45);
      tube(bark, [b, V(b.x + Math.cos(a) * 0.05, top.y + rng.float(0.18, 0.5), b.z + Math.sin(a) * 0.05)], [rt * 0.5, 0.04], { sides: 4, cap: true, light: 0.05, blend: rng.chance(0.5) ? 0.8 : 0 });
    }
  }
  // the limbs: thick, crooked, reaching up and out (a dead crown), each with a stub or two
  const perches = [];
  const glows = []; // where the embers smoulder (sparks rise from there)
  const limbs = spec.limbs ?? 3;
  const ga = rng.float(0, TAU);
  let crown = 0;
  let nestAt = null;
  for (let i = 0; i < limbs; i++) {
    const tTop = spec.broken ? 0.82 : 0.97;
    const t = lerp(0.42, tTop, limbs > 1 ? i / (limbs - 1) : 1) + rng.float(-0.05, 0.05);
    const y0 = trunkTop * t;
    const p0 = axisAt(y0, V());
    const rb = rAt(y0) * rng.float(0.7, 0.84);
    const a = ga + i * 2.4 + rng.float(-0.4, 0.4);
    const len = h * rng.float(0.28, 0.38) * (spec.broken ? 0.75 : 1) * (1.15 - t * 0.35);
    const el = rng.float(0.45, 0.95); // rise above horizontal
    const dir = (az, e) => V(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e));
    const a1 = a + rng.float(-0.55, 0.55), a2 = a1 + rng.float(-0.6, 0.6);
    const p1 = p0.clone().addScaledVector(dir(a, el * 0.7), len * 0.4);
    const p2 = p1.clone().addScaledVector(dir(a1, el), len * 0.35);
    const droop = rng.chance(0.3);
    const p3 = p2.clone().addScaledVector(dir(a2, droop ? -0.25 : el * 1.25), len * 0.3);
    const lp = smoothPath([p0, p1, p2, p3], 3);
    const lr = lp.map((_, k) => lerp(rb, Math.max(0.1, rb * 0.42), Math.pow(k / (lp.length - 1), 0.9)));
    tube(bark, lp, lr, { sides: 5, rough: 0.18, light: (u) => 0.02 + 0.04 * u, blend: (u, j) => (j === 2 ? 0.25 : 0), cap: true });
    crown = Math.max(crown, Math.hypot(p3.x, p3.z), Math.hypot(p2.x, p2.z));
    // a perch on the limb (the ravens): where it runs fairly level
    perches.push([p2.x, p2.y + lr[Math.floor(lp.length * 0.66)] + 0.02, p2.z]);
    // stubs and twigs off the limb
    const ns = rng.int(1, 2);
    for (let k = 0; k < ns; k++) {
      const u = rng.float(0.45, 0.8);
      const q = lp[Math.floor(u * (lp.length - 1))];
      const b = a + rng.float(-1.4, 1.4);
      const sl = rng.float(0.28, 0.6);
      const qq = q.clone().addScaledVector(dir(b, rng.float(0.2, 1.0)), sl);
      tube(bark, [q, qq], [Math.max(0.1, lr[Math.floor(u * (lp.length - 1))] * 0.7), 0.08], { sides: 4, cap: true, light: 0.04 });
    }
    // a glowing knot in the fork now and then
    if (rng.chance(spec.knots ?? 0.4)) {
      const o = dir(a, 0);
      const rr = rAt(y0);
      gem(embers, p0.x + o.x * rr * 0.95, p0.y + 0.06, p0.z + o.z * rr * 0.95, 0.055, 0.07, 0.04, 0);
      glows.push([p0.x + o.x * rr, p0.y + 0.08, p0.z + o.z * rr]);
    }
    if (i === limbs - 1) nestAt = { p: p1.clone().lerp(p0, 0.35), r: rb };
  }
  // the glowing cracks up the trunk: thin seams of ember in the char, a strip proud of the bark
  const nCr = spec.cracks ?? 3;
  const ca0 = rng.float(0, TAU);
  for (let i = 0; i < nCr; i++) {
    const az0 = ca0 + (i / nCr) * TAU + rng.float(-0.5, 0.5);
    const yA = trunkTop * rng.float(0.06, 0.55);
    const len = rng.float(0.35, 0.75) * (0.7 + 0.3 * h / 5);
    const segs = 4;
    const wMax = rng.float(0.1, 0.13);
    const rows = [];
    for (let k = 0; k <= segs; k++) {
      const f = k / segs;
      const y = yA + len * f;
      const az = az0 + Math.sin(f * 3.1 + i) * 0.18;
      const c = axisAt(Math.min(y, trunkTop - 0.05), V());
      const rr = rAt(y) * 1.0 + 0.018;
      const nx = Math.cos(az), nz = Math.sin(az);
      const tx = -nz, tz = nx;
      const w = wMax * (0.35 + 0.65 * Math.sin(Math.PI * clamp(f * 0.9 + 0.05)));
      const cx = c.x + nx * rr, cz = c.z + nz * rr;
      rows.push([
        embers.v(cx - tx * w * 0.5, y, cz - tz * w * 0.5, nx, 0.1, nz, -0.08, 0),
        embers.v(cx + tx * w * 0.5, y, cz + tz * w * 0.5, nx, 0.1, nz, -0.08, 0),
        { nx, nz },
      ]);
    }
    for (let k = 0; k < segs; k++) {
      const [a, b, n] = rows[k], [d, c] = rows[k + 1];
      quadN(embers, a, b, c, d, n.nx, 0, n.nz);
    }
    {
      const c = axisAt(yA + len * 0.5, V()), rr = rAt(yA + len * 0.5) + 0.03;
      glows.push([c.x + Math.cos(az0) * rr, yA + len * 0.5, c.z + Math.sin(az0) * rr]);
    }
    // a warm burnt lip either side of the seam (bark, ramp2), so the glow sits in a crack
    for (const side of [-1, 1]) {
      const lip = [];
      for (let k = 0; k <= segs; k++) {
        const f = k / segs;
        const y = yA + len * f;
        const az = az0 + Math.sin(f * 3.1 + i) * 0.18 + side * 0.16;
        const c = axisAt(Math.min(y, trunkTop - 0.05), V());
        const rr = rAt(y) + 0.008;
        lip.push([c.x + Math.cos(az) * rr, y, c.z + Math.sin(az) * rr, Math.cos(az), Math.sin(az)]);
      }
      for (let k = 0; k < segs; k++) {
        const [x0, y0, z0, nx0, nz0] = lip[k], [x1, y1, z1] = lip[k + 1];
        const tx = -nz0 * side * 0.05, tz = nx0 * side * 0.05;
        const a = bark.v(x0, y0, z0, nx0, 0, nz0, -0.06, 1), b = bark.v(x0 + tx, y0, z0 + tz, nx0, 0, nz0, -0.06, 1);
        const c = bark.v(x1 + tx, y1, z1 + tz, nx0, 0, nz0, -0.06, 1), d = bark.v(x1, y1, z1, nx0, 0, nz0, -0.06, 1);
        quadN(bark, a, b, c, d, nx0, 0, nz0);
      }
    }
  }
  // small glowing spots in the bark (embers in the char's checks)
  const nSp = spec.spots ?? 2;
  for (let i = 0; i < nSp; i++) {
    const az = rng.float(0, TAU);
    const y = trunkTop * rng.float(0.12, 0.7);
    const c = axisAt(y, V());
    const rr = rAt(y) + 0.01;
    const px = c.x + Math.cos(az) * rr, pz = c.z + Math.sin(az) * rr;
    gem(embers, px, y, pz, 0.05, 0.06, 0.02, 0);
    glows.push([px, y, pz]);
  }
  // the smouldering hollow at the foot: a dark burnt lip round a bed of embers
  if (spec.hollow) {
    const az = rng.float(0, TAU);
    const y = rng.float(0.28, 0.42);
    const c = axisAt(y, V());
    const nx = Math.cos(az), nz = Math.sin(az), tx = -nz, tz = nx;
    const rr = rAt(y);
    const hw = Math.min(rr * 0.7, 0.2), hh = hw * 1.45;
    const ring = 9;
    const centre = embers.v(c.x + nx * (rr * 0.9 + 0.01), y, c.z + nz * (rr * 0.9 + 0.01), nx, 0, nz, 0.06, 0);
    const inner = [], outer = [], lipO = [];
    for (let k = 0; k < ring; k++) {
      const b = (k / ring) * TAU;
      const u = Math.cos(b), v = Math.sin(b);
      const sag = rr - Math.sqrt(Math.max(0, rr * rr - (u * hw) ** 2)); // the trunk curves away at the sides
      const dIn = rr - sag + 0.012;
      inner.push(embers.v(c.x + nx * dIn + tx * u * hw, y + v * hh, c.z + nz * dIn + tz * u * hw, nx, 0, nz, -0.1, 0));
      const dO = rr - sag * 1.2 + 0.03;
      outer.push(bark.v(c.x + nx * dO + tx * u * hw * 1.02, y + v * hh * 1.02, c.z + nz * dO + tz * u * hw * 1.02, nx * 0.6 + u * tx * 0.4, v * 0.4, nz * 0.6 + u * tz * 0.4, -0.08, 1));
      lipO.push(bark.v(c.x + nx * (rr - sag * 1.5 + 0.005) + tx * u * hw * 1.4, y + v * hh * 1.3, c.z + nz * (rr - sag * 1.5 + 0.005) + tz * u * hw * 1.4, nx * 0.5 + u * tx * 0.6, v * 0.5, nz * 0.5 + u * tz * 0.6, -0.02, 1));
    }
    glows.push([c.x + nx * (rr + 0.04), y, c.z + nz * (rr + 0.04)]);
    for (let k = 0; k < ring; k++) {
      const j = (k + 1) % ring;
      triN(embers, centre, inner[k], inner[j], nx, 0, nz);
      quadN(bark, outer[k], outer[j], lipO[j], lipO[k], nx, 0, nz);
    }
  }
  // the crows' nest: a bowl of dry twigs woven round the crotch of the top limb
  let nest = null;
  if (spec.nest && nestAt) {
    const c = nestAt.p;
    const R = rng.float(0.38, 0.46);
    const n = 14;
    for (let k = 0; k < n; k++) {
      const b = (k / n) * TAU + rng.float(-0.15, 0.15);
      const cb = Math.cos(b), sb = Math.sin(b);
      const tx = -sb, tz = cb;
      const L = rng.float(0.42, 0.62);
      const yy = c.y + rng.float(0.02, 0.16);
      const p0 = V(c.x + cb * R - tx * L * 0.5, yy + rng.float(-0.04, 0.04), c.z + sb * R - tz * L * 0.5);
      const p1 = V(c.x + cb * R * 1.06, yy + 0.03, c.z + sb * R * 1.06);
      const p2 = V(c.x + cb * R + tx * L * 0.5, yy + rng.float(-0.04, 0.06), c.z + sb * R + tz * L * 0.5);
      tube(bark, [p0, p1, p2], [0.05, 0.055, 0.042], { sides: 3, cap: true, light: rng.float(0.0, 0.1), blend: 1 });
    }
    // a few twig ends sticking out
    for (let k = 0; k < 4; k++) {
      const b = rng.float(0, TAU);
      const p0 = V(c.x + Math.cos(b) * R * 0.8, c.y + 0.1, c.z + Math.sin(b) * R * 0.8);
      tube(bark, [p0, V(c.x + Math.cos(b) * (R + 0.28), c.y + rng.float(0.1, 0.3), c.z + Math.sin(b) * (R + 0.28))], [0.045, 0.035], { sides: 3, cap: true, light: 0.1, blend: 1 });
    }
    // the bowl's dark heart
    cluster(bark, V(c.x, c.y + 0.05, c.z), R * 0.92, { squash: 0.42, lump: 0.25, seed: rng.float(0, 100), low: true, light: -0.02, blend: 1 });
    nest = [c.x, c.y + 0.2, c.z];
  }
  return { bark, embers, glows, height: Math.max(trunkTop, ...perches.map((p) => p[1])) + 0.2, perches, nest, crown: Math.max(crown, r0 * 2), r: r0 };
}

// ---------------------------------------------------------------------------------------------------------------
// ferns

/**
 * A hardy dark fern: 6 to 9 arching fronds from a heart, each a serrated strip (teeth either side) with a darker
 * midrib, curving over to the tip; now and then an old bronze frond lying lower (ramp2) and a fiddlehead or two at
 * the heart. size = frond length (metres). Double-sided material.
 */
export function fern(seed, size = 0.8) {
  const rng = new Rng(seed * 4241 + 9);
  const g = new Geo();
  const n = rng.int(6, 9);
  const a0 = rng.float(0, TAU);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU + rng.float(-0.28, 0.28);
    const old = rng.chance(0.2);
    const L = size * rng.float(0.72, 1.0) * (old ? 0.9 : 1);
    const el = old ? rng.float(0.35, 0.55) : rng.float(0.8, 1.1);
    frond(g, a, L, el, old ? 1 : 0, rng);
  }
  // fiddleheads: young fronds still curled at the heart
  const nf = rng.chance(0.6) ? rng.int(1, 2) : 0;
  for (let k = 0; k < nf; k++) {
    const a = rng.float(0, TAU);
    const hgt = size * rng.float(0.32, 0.42);
    const pts = [V(0, 0, 0), V(Math.cos(a) * 0.03, hgt * 0.6, Math.sin(a) * 0.03)];
    for (let j = 0; j <= 6; j++) {
      const b = (j / 6) * TAU * 0.85;
      const rr = 0.07 * (1 - j / 8);
      pts.push(V(Math.cos(a) * (0.03 + Math.sin(b) * rr), hgt + (1 - Math.cos(b)) * rr * 0.9, Math.sin(a) * (0.03 + Math.sin(b) * rr)));
    }
    tube(g, pts, pts.map((_, j) => lerp(0.035, 0.03, j / pts.length)), { sides: 3, cap: true, light: 0.03 });
  }
  return g;
}

/** one frond along azimuth a: length L, rising at el (radians over horizontal) and curving over */
function frond(g, a, L, el, blend, rng) {
  const segs = 7;
  const ca = Math.cos(a), sa = Math.sin(a);
  const sx = -sa, sz = ca; // across the frond (horizontal)
  const W = L * rng.float(0.17, 0.21);
  const bendT = el + rng.float(0.35, 0.65);
  let x = ca * 0.04, y = 0.02, z = sa * 0.04, ang = el;
  const step = L / segs;
  const rows = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const w = W * Math.pow(Math.sin(Math.PI * clamp(0.08 + t * 0.92)), 0.55) * (k === segs ? 0.15 : 1);
    // the frond's own up (square to the rachis, in its vertical plane), and the leaflets drooping either side
    const ux = -ca * Math.sin(ang), uy = Math.cos(ang), uz = -sa * Math.sin(ang);
    const droop = w * 0.38;
    const lt = -0.05 + 0.1 * t;
    const mid = g.v(x, y + 0.01, z, ux, uy, uz, lt - 0.05, blend);
    const l = g.v(x + sx * w - ux * droop, y - uy * droop, z + sz * w - uz * droop, ux + sx * 0.45, uy, uz + sz * 0.45, lt + 0.02, blend);
    const r = g.v(x - sx * w - ux * droop, y - uy * droop, z - sz * w - uz * droop, ux - sx * 0.45, uy, uz - sz * 0.45, lt + 0.02, blend);
    rows.push({ mid, l, r, x, y, z, w, ux, uy, uz, lt });
    x += ca * Math.cos(ang) * step;
    z += sa * Math.cos(ang) * step;
    y = Math.max(0.05, y + Math.sin(ang) * step);
    ang -= bendT / segs * 1.5;
  }
  for (let k = 0; k < segs; k++) {
    const A = rows[k], B = rows[k + 1];
    g.quad(A.l, A.mid, B.mid, B.l);
    g.quad(A.mid, A.r, B.r, B.mid);
    // the teeth: a leaflet tip either side between the rows, reaching out and back
    if (A.w > 0.02) {
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, mz = (A.z + B.z) / 2;
      const tw = (A.w + B.w) * 0.5 * 1.32;
      const d = tw * 0.42;
      for (const s of [1, -1]) {
        const tip = g.v(mx + s * sx * tw - A.ux * d, my - A.uy * d, mz + s * sz * tw - A.uz * d, A.ux + s * sx * 0.5, A.uy, A.uz + s * sz * 0.5, A.lt + 0.05, blend);
        g.tri(s > 0 ? A.l : A.r, s > 0 ? B.l : B.r, tip);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// fire lilies

/** the petals' angle off the flower's axis along a petal (u 0 base .. 1 tip) at opening o: a bud curls in, open recurves */
const petalAng = (o, u, inner) => {
  const base = lerp(0.38, inner ? 1.08 : 1.22, o);
  const bend = lerp(-0.78, inner ? 0.42 : 0.6, o);
  return base + bend * smoothstep(0.15, 1, u);
};

/**
 * A clump of fire lilies: n stems with a flower each, strap leaves at the foot. The leaves and stems are one Geo; the
 * petals and the glowing hearts are built for each opening stage (stages: [0, 0.25, ...], 0 a closed bud, 1 wide
 * open), so the clump can swap its flowers' geometry as the day goes (all from the same seed: the same heads).
 */
export function lilyClump(seed, n = 3, stages = [0, 0.25, 0.5, 0.75, 1], size = 1) {
  const rng = new Rng(seed * 6151 + 21);
  const leaves = new Geo();
  const heads = [];
  // strap leaves: arching ribbons from the foot
  const nl = rng.int(4, 6);
  for (let i = 0; i < nl; i++) {
    const a = rng.float(0, TAU);
    strap(leaves, a, rng.float(0.36, 0.52) * size, rng.float(0.08, 0.1) * size, rng.float(0.75, 1.1), rng.float(-0.06, 0.04) + (rng.chance(0.25) ? 0.04 : 0), 1);
  }
  // stems, each with a head
  const a0 = rng.float(0, TAU);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU + rng.float(-0.4, 0.4);
    const d = i === 0 && n > 2 ? rng.float(0, 0.04) : rng.float(0.12, 0.22) * size;
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d;
    const hS = rng.float(0.55, 0.8) * size * (i === 0 ? 1.08 : 1);
    const out = rng.float(0.14, 0.26);
    const top = V(bx + Math.cos(a) * out, hS, bz + Math.sin(a) * out);
    const mid = V(bx + Math.cos(a) * out * 0.35 + rng.float(-0.03, 0.03), hS * 0.55, bz + Math.sin(a) * out * 0.35 + rng.float(-0.03, 0.03));
    tube(leaves, [V(bx, -0.05, bz), mid, top], [0.05, 0.045, 0.04], { sides: 4, cap: false, light: -0.02, blend: 1 });
    // the flower's axis: up and a little out (it faces the light and the camera's side a bit)
    const D = V(Math.cos(a) * 0.38, 1, Math.sin(a) * 0.38).normalize();
    heads.push({ p: top, D, a: rng.float(0, TAU), s: rng.float(0.92, 1.1) * size, lt: rng.float(-0.04, 0.04) });
  }
  const petals = [], hearts = [];
  for (const o of stages) {
    const pg = new Geo(), hg = new Geo();
    for (const hd of heads) flower(pg, hg, hd, o);
    petals.push(pg);
    hearts.push(hg);
  }
  return { leaves, petals, hearts, heads: heads.map((h) => [h.p.x, h.p.y, h.p.z]) };
}

/** a strap leaf: a ribbon from the foot along azimuth a, rising at el and arching over */
function strap(g, a, L, w, el, lt, blend) {
  const ca = Math.cos(a), sa = Math.sin(a), sx = -sa, sz = ca;
  const segs = 4;
  let x = 0, y = 0, z = 0, ang = el;
  const rows = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const ww = w * (k === segs ? 0 : 1 - t * 0.55) * 0.5;
    const ux = -ca * Math.sin(ang), uy = Math.cos(ang), uz = -sa * Math.sin(ang);
    if (k === segs) rows.push([g.v(x, y, z, ux, uy, uz, lt + 0.06, blend)]);
    else rows.push([g.v(x + sx * ww, y, z + sz * ww, ux, uy, uz, lt + t * 0.06, blend), g.v(x - sx * ww, y, z - sz * ww, ux, uy, uz, lt + t * 0.06, blend)]);
    x += ca * Math.cos(ang) * (L / segs);
    z += sa * Math.cos(ang) * (L / segs);
    y = Math.max(0.03, y + Math.sin(ang) * (L / segs));
    ang -= (el + 0.5) / segs;
  }
  for (let k = 0; k < segs - 1; k++) g.quad(rows[k][0], rows[k][1], rows[k + 1][1], rows[k + 1][0]);
  g.tri(rows[segs - 1][0], rows[segs - 1][1], rows[segs][0]);
}

/** one lily flower at opening o: six petals in two whorls round the axis, and the glowing heart */
function flower(pg, hg, hd, o) {
  const { p, D, a: phi0, s } = hd;
  // a frame round the axis
  const ref = Math.abs(D.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0);
  const X = V().crossVectors(D, ref).normalize();
  const Z = V().crossVectors(X, D).normalize();
  const base = p.clone().addScaledVector(D, 0.015);
  for (let k = 0; k < 6; k++) {
    const inner = k % 2 === 1;
    const phi = phi0 + (k / 6) * TAU;
    const R = V().addScaledVector(X, Math.cos(phi)).addScaledVector(Z, Math.sin(phi));
    const S = V().crossVectors(D, R).normalize();
    const Lp = (inner ? 0.3 : 0.35) * s;
    const wp = (inner ? 0.12 : 0.14) * s * lerp(0.8, 1, o);
    const us = [0, 0.38, 0.72, 1];
    const ws = [0.22, 1, 0.78, 0];
    let pos = base.clone().addScaledVector(R, 0.012);
    const rows = [];
    for (let j = 0; j < us.length; j++) {
      const u = us[j];
      const th = petalAng(o, u, inner);
      // the inner face's normal (towards the axis and up)
      const n = V().addScaledVector(D, Math.sin(th)).addScaledVector(R, -Math.cos(th)).normalize();
      const lt = hd.lt + (u > 0.6 ? 0.07 : u > 0.3 ? 0.02 : -0.1) + (inner ? 0.02 : 0);
      const bl = 0;
      if (ws[j] === 0) rows.push([pg.v(pos.x, pos.y, pos.z, n.x, n.y, n.z, lt + 0.04, 0)]);
      else {
        const w = wp * ws[j] * 0.5;
        rows.push([pg.v(pos.x + S.x * w, pos.y + S.y * w, pos.z + S.z * w, n.x, n.y, n.z, lt, bl), pg.v(pos.x - S.x * w, pos.y - S.y * w, pos.z - S.z * w, n.x, n.y, n.z, lt, bl)]);
      }
      if (j < us.length - 1) {
        const du = us[j + 1] - u;
        const thm = petalAng(o, u + du * 0.5, inner);
        pos.addScaledVector(D, Math.cos(thm) * Lp * du).addScaledVector(R, Math.sin(thm) * Lp * du);
      }
    }
    for (let j = 0; j < rows.length - 2; j++) pg.quad(rows[j][0], rows[j][1], rows[j + 1][1], rows[j + 1][0]);
    const last = rows.length - 1;
    pg.tri(rows[last - 1][0], rows[last - 1][1], rows[last][0]);
  }
  // the heart: a glowing bead at the centre (peeking out of the bud's tip when closed), with three short anthers
  if (o < 0.15) {
    const tip = base.clone().addScaledVector(D, 0.285 * s);
    gem(hg, tip.x, tip.y, tip.z, 0.036 * s, 0.045 * s, 0, 0);
  } else {
    const c = base.clone().addScaledVector(D, 0.045 * s);
    const r = 0.08 * s * lerp(0.7, 1, o);
    gem(hg, c.x, c.y, c.z, r, r * 0.9, 0.04, 0);
    if (o > 0.6) {
      for (let k = 0; k < 3; k++) {
        const phi = phi0 + 0.5 + (k / 3) * TAU;
        const R = V().addScaledVector(X, Math.cos(phi)).addScaledVector(Z, Math.sin(phi));
        const q = c.clone().addScaledVector(D, 0.11 * s).addScaledVector(R, 0.075 * s);
        gem(hg, q.x, q.y, q.z, 0.036 * s, 0.036 * s, 0.08, 0);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// glowing mushrooms

/**
 * A cluster of n mushrooms with chunky amber caps (the caps glow at night: the material's), pale stalks. size scales
 * the whole cluster (the biggest cap about 0.36 m across at 1).
 */
export function mushrooms(seed, n = 4, size = 1) {
  const rng = new Rng(seed * 3907 + 13);
  const caps = new Geo();
  const glow = new Geo(); // the stalks, the gills and the spots on the caps: they glow at night
  const a0 = rng.float(0, TAU);
  for (let i = 0; i < n; i++) {
    const big = i === 0;
    const a = a0 + i * 2.2 + rng.float(-0.4, 0.4);
    const d = big ? rng.float(0, 0.05) : rng.float(0.26, 0.44) * size;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const k = big ? 1 : rng.float(0.45, 0.8);
    const hS = (0.44 * k + rng.float(-0.03, 0.03)) * size;
    const R = (0.27 * k + 0.05) * size * rng.float(0.92, 1.08);
    const lean = (big ? 0.05 : rng.float(0.08, 0.2)) * size;
    const top = V(x + Math.cos(a) * lean, hS, z + Math.sin(a) * lean);
    const mid = V(x + Math.cos(a) * lean * 0.4, hS * 0.5, z + Math.sin(a) * lean * 0.4);
    const rs = Math.max(0.045, R * 0.3);
    tube(glow, [V(x, -0.04, z), mid, top], [rs * 1.2, rs * 0.95, rs * 0.85], { sides: 5, cap: false, light: (t) => -0.16 + t * 0.06 });
    // the cap's axis leans with the stalk
    const ax = V(Math.cos(a) * lean * 1.4, 1, Math.sin(a) * lean * 1.4).normalize();
    const H = R * rng.float(0.55, 0.72), rot = rng.float(0, TAU);
    cap(caps, glow, top, ax, R, H, rot, rng.float(-0.04, 0.04));
    // spots on the cap: a few small pale studs on its upper half
    const ns = rng.int(3, 5);
    const ref = Math.abs(ax.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0);
    const X = V().crossVectors(ax, ref).normalize(), Z = V().crossVectors(X, ax).normalize();
    for (let k = 0; k < ns; k++) {
      const b = rot + rng.float(0, TAU), f = rng.float(0.25, 0.75);
      const hf = f < 0.58 ? lerp(1, 0.82, f / 0.58) : lerp(0.82, 0.42, (f - 0.58) / 0.34);
      const p = V().copy(top).addScaledVector(X, Math.cos(b) * R * f).addScaledVector(Z, Math.sin(b) * R * f).addScaledVector(ax, H * hf + 0.008);
      gem(glow, p.x, p.y, p.z, R * rng.float(0.12, 0.17), R * 0.07, 0.06, 0, true);
    }
  }
  return { caps, glow };
}

/** a domed cap at c along axis ax: radius R, height H; the gills under it on ramp2 */
function cap(g, gl, c, ax, R, H, rot, lt) {
  const ref = Math.abs(ax.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0);
  const X = V().crossVectors(ax, ref).normalize();
  const Z = V().crossVectors(X, ax).normalize();
  const sides = 9;
  const at = (r, h, b, out = V()) => out.copy(c).addScaledVector(X, Math.cos(b) * r).addScaledVector(Z, Math.sin(b) * r).addScaledVector(ax, h);
  const apexP = at(0, H, 0);
  const apex = g.v(apexP.x, apexP.y, apexP.z, ax.x, ax.y, ax.z, lt + 0.06, 0);
  // rings: shoulder, belly, rim, the lip tucked under, the gills' inner ring
  const prof = [[0.58, 0.82, 0.05, 0], [0.92, 0.42, 0.0, 0], [1.0, 0.1, -0.04, 0], [0.86, -0.02, -0.08, 1], [0.32, 0.02, -0.1, 1]];
  const rings = prof.map(([rf, hf, l, bl], j) => {
    const ring = [];
    // (look round 1, FL1: the gills stay in the caps' geo, a dark underside; only the stalks, the spots and a thin lit
    // rim glow)
    const G = g;
    for (let k = 0; k < sides; k++) {
      const b = rot + (k / sides) * TAU;
      const wob = 1 + (vnoise(Math.cos(b) * 2 + rot, Math.sin(b) * 2, 47) - 0.5) * 0.16;
      const p = at(R * rf * wob, H * hf, b);
      // normal: the dome's (out and up), the underside's down
      const n = j < 3 ? V().subVectors(p, c).addScaledVector(ax, -H * 0.2).normalize().addScaledVector(ax, 0.4).normalize() : V().copy(ax).negate().addScaledVector(V().subVectors(p, c).normalize(), 0.25).normalize();
      ring.push(G.v(p.x, p.y, p.z, n.x, n.y, n.z, lt + l, bl));
    }
    return ring;
  });
  // the lit rim: a thin band just proud of the cap's edge in the glow's geo (a 1 px line of ember at night)
  const band = [[1.025, 0.06], [1.0, 0.2]].map(([rf, hf]) => {
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const b = rot + (k / sides) * TAU;
      const wob = 1 + (vnoise(Math.cos(b) * 2 + rot, Math.sin(b) * 2, 47) - 0.5) * 0.16;
      const p = at(R * rf * wob, H * hf, b);
      const n = V().subVectors(p, c).normalize();
      ring.push(gl.v(p.x, p.y, p.z, n.x, n.y, n.z, lt + 0.08, 0));
    }
    return ring;
  });
  for (let k = 0; k < sides; k++) {
    const j = (k + 1) % sides;
    g.tri(apex, rings[0][j], rings[0][k]);
    g.quad(rings[0][k], rings[0][j], rings[1][j], rings[1][k]);
    g.quad(rings[1][k], rings[1][j], rings[2][j], rings[2][k]);
    g.quad(rings[2][k], rings[2][j], rings[3][j], rings[3][k]);
    g.quad(rings[3][k], rings[3][j], rings[4][j], rings[4][k]);
    gl.quad(band[0][k], band[0][j], band[1][j], band[1][k]);
  }
  const undP = at(0, 0, 0);
  const under = g.v(undP.x, undP.y, undP.z, -ax.x, -ax.y, -ax.z, lt - 0.12, 1);
  const last = rings[rings.length - 1];
  for (let k = 0; k < sides; k++) g.tri(under, last[(k + 1) % sides], last[k]);
}

// ---------------------------------------------------------------------------------------------------------------
// ash grass

/**
 * A tuft of tough ash grass: 8 to 13 ashy khaki and grey sage blades leaning downwind (towards angle lean in the
 * model's frame: instance these without rotation), now and then a pale seed stalk. Splat ramps: 0 ashStraw,
 * 1 ashSage, 2 ashPale, 3 ashRust.
 */
export function ashTuft(seed, lean = 0) {
  const rng = new Rng(seed * 4099 + 17);
  const g = new Geo();
  const n = rng.int(9, 14);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, TAU);
    const d = rng.float(0.0, 0.16);
    const r = rng.next();
    g.ramp(r < 0.48 ? 0 : r < 0.9 ? 1 : r < 0.94 ? 2 : 3);
    const ang = lean + rng.float(-0.9, 0.9);
    blade(g, Math.cos(a) * d, Math.sin(a) * d, rng.float(0.32, 0.6), 0.11, rng.float(0.1, 0.26), ang, rng.float(-0.05, 0.05));
  }
  const ns = rng.chance(0.5) ? rng.int(1, 2) : 0;
  for (let i = 0; i < ns; i++) {
    g.ramp(2);
    const ang = lean + rng.float(-0.5, 0.5);
    const h = rng.float(0.46, 0.6);
    const lx = Math.cos(ang) * 0.11, lz = Math.sin(ang) * 0.11;
    blade(g, 0, 0, h, 0.07, 0.11, ang, 0.04);
    gem(g, lx, h - 0.03, lz, 0.03, 0.07, 0.08);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// shrubs, lichen, moss

const moundN = (crown) => (x, y, z, out) => {
  out.set(x / (crown.rx * crown.rx), (y - crown.cy) / (crown.ry * crown.ry) + 0.08 / crown.ry, z / (crown.rz * crown.rz));
  return out.normalize();
};

/**
 * A hardy shrub with dark red leaves: a squat, lopsided mound of leaf clusters (lit as one mass, leaf cells), a few
 * crooked woody stems poking out of the top. w = half width, h = height.
 */
export function redShrub(seed, w = 0.8, h = 0.75) {
  const rng = new Rng(seed * 7919 + 41);
  const core = new Geo();
  const leaves = new Geo();
  const crown = { cy: h * 0.4, rx: w, rz: w * rng.float(0.78, 0.94), ry: h * 0.62 };
  const cn = moundN(crown);
  // the core: a lopsided mound of leaf clusters lit as one mass (leaf cells give the leaves)
  {
    const r = Math.min(0.34, w * 0.38);
    for (let i = 0; i < 2; i++) {
      const p = V(rng.float(-0.25, 0.25) * w, h - r * rng.float(0.75, 0.95), rng.float(-0.22, 0.22) * w);
      cluster(core, p, r * rng.float(1.05, 1.2), { axis: V(0, 1, 0), squash: 0.66, lump: 0.22, seed: rng.float(0, 100), canopyN: cn, k: 0.7, light: 0.03, blend: rng.chance(0.3) ? 1 : 0 });
    }
    const n = rng.int(6, 7);
    const a0 = rng.float(0, TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + rng.float(-0.3, 0.3);
      const d = rng.float(0.5, 0.7);
      const p = V(Math.cos(a) * w * d, h * rng.float(0.28, 0.52), Math.sin(a) * crown.rz * d);
      cluster(core, p, r * rng.float(0.9, 1.12), { axis: cn(p.x, p.y, p.z, V()), squash: 0.66, lump: 0.22, seed: rng.float(0, 100), canopyN: cn, k: 0.68, light: rng.float(-0.05, 0.02), blend: rng.chance(0.35) ? 1 : 0, low: true });
    }
    crownHeights(core);
  }
  // a few sprays of pointed leaves on the top and the shoulders (a ragged, leafy edge)
  const n = Math.round(10 + w * 6);
  const ga = Math.PI * (3 - Math.sqrt(5));
  const _n = V();
  for (let i = 0; i < n; i++) {
    const yy = 1 - ((i + 0.5) / n) * 0.95;
    const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
    const b = i * ga + rng.float(-0.3, 0.3);
    const px = Math.cos(b) * rr * crown.rx * 1.02;
    const pz = Math.sin(b) * rr * crown.rz * 1.02;
    const py = crown.cy + yy * crown.ry * 1.02;
    cn(px, py, pz, _n);
    const nx = _n.x, ny = _n.y, nz = _n.z;
    const tx0 = -nz, tz0 = nx;
    const tl = Math.hypot(tx0, tz0) || 1;
    const tx = tx0 / tl, tz = tz0 / tl;
    const bx = ny * tz, by = nz * tx - nx * tz, bz = -ny * tx;
    const lt = rng.float(0.0, 0.07);
    const bl = rng.chance(0.15) ? 1 : 0;
    const nl = 3;
    const rot = rng.float(0, TAU);
    for (let k = 0; k < nl; k++) {
      const c = rot + (k / nl) * TAU + rng.float(-0.3, 0.3);
      const ux = tx * Math.cos(c) + bx * Math.sin(c), uy = by * Math.sin(c), uz = tz * Math.cos(c) + bz * Math.sin(c);
      const L = rng.float(0.2, 0.27) * (0.75 + 0.25 * w), W = L * 0.55;
      const sx = ny * uz - nz * uy, sy = nz * ux - nx * uz, sz = nx * uy - ny * ux;
      const lift = 0.02;
      const base = leaves.v(px - ux * 0.06, py - uy * 0.06, pz - uz * 0.06, nx, ny, nz, lt - 0.03, bl);
      const m1 = leaves.v(px + ux * L * 0.45 + sx * W * 0.5 + nx * lift, py + uy * L * 0.45 + sy * W * 0.5 + ny * lift, pz + uz * L * 0.45 + sz * W * 0.5 + nz * lift, nx, ny, nz, lt, bl);
      const m2 = leaves.v(px + ux * L * 0.45 - sx * W * 0.5 + nx * lift, py + uy * L * 0.45 - sy * W * 0.5 + ny * lift, pz + uz * L * 0.45 - sz * W * 0.5 + nz * lift, nx, ny, nz, lt, bl);
      const tip = leaves.v(px + ux * L - nx * 0.03, py + uy * L - ny * 0.03, pz + uz * L - nz * 0.03, nx, ny, nz, lt + 0.05, bl);
      leaves.quad(base, m1, tip, m2);
    }
  }
  crownHeights(leaves);
  // dead stems through the top (the volcano's weather is hard on them)
  const ns = rng.int(2, 3);
  for (let i = 0; i < ns; i++) {
    const a = rng.float(0, TAU), d = rng.float(0.1, 0.4) * w;
    const b = V(Math.cos(a) * d, h * 0.5, Math.sin(a) * d);
    const t = V(Math.cos(a) * (d + rng.float(0.1, 0.25)), h + rng.float(0.12, 0.3), Math.sin(a) * (d + rng.float(0.1, 0.25)));
    tube(core, [b, b.clone().lerp(t, 0.5).add(V(rng.float(-0.05, 0.05), 0, rng.float(-0.05, 0.05))), t], [0.045, 0.038, 0.03], { sides: 3, cap: true, light: rng.float(-0.16, -0.1), blend: 1 });
  }
  // (look round 1, FL2) dark twigs poking out through the leafy rim on every side, so a shrub reads as a bush of
  // twigs and leaves, never a ball
  const nt = rng.int(4, 6);
  const t0 = rng.float(0, TAU);
  for (let i = 0; i < nt; i++) {
    const a = t0 + (i / nt) * TAU + rng.float(-0.4, 0.4);
    const y0 = h * rng.float(0.2, 0.45), y1 = y0 + h * rng.float(0.2, 0.45);
    const b = V(Math.cos(a) * w * 0.3, y0, Math.sin(a) * crown.rz * 0.3);
    const out = rng.float(1.08, 1.26);
    const t = V(Math.cos(a) * w * out, y1, Math.sin(a) * crown.rz * out);
    const m = b.clone().lerp(t, 0.55).add(V(rng.float(-0.06, 0.06), rng.float(0, 0.06), rng.float(-0.06, 0.06)));
    tube(core, [b, m, t], [0.032, 0.024, 0.014], { sides: 3, cap: true, light: rng.float(-0.2, -0.12), blend: 1 });
  }
  return { core, leaves, h, w };
}

/**
 * Lichen: three to six flat, lobed crusts in a loose patch, rust (ramp) and ochre (ramp2), lying a few millimetres
 * over a face (instance it turned to the face's normal). w = the patch's reach.
 */
export function lichenPatch(seed, w = 0.4) {
  const rng = new Rng(seed * 5153 + 29);
  const g = new Geo();
  const n = rng.int(3, 6);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, TAU), d = i === 0 ? 0 : w * rng.float(0.35, 0.95);
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    const rr = rng.float(0.09, 0.17) * (i === 0 ? 1.35 : 1) * (w / 0.4);
    const y = 0.02 + i * 0.006;
    const bl = rng.chance(0.3) ? 1 : 0;
    const lt = rng.float(-0.06, 0.03);
    const c = g.v(cx, y + 0.004, cz, 0, 1, 0, lt + 0.04, bl);
    const k = 8;
    const ring = [];
    const rot = rng.float(0, TAU);
    for (let j = 0; j < k; j++) {
      const b = rot + (j / k) * TAU;
      const lob = rr * (0.72 + 0.42 * vnoise(Math.cos(b) * 1.6 + i * 3.1, Math.sin(b) * 1.6 + seed, 53));
      ring.push(g.v(cx + Math.cos(b) * lob, y, cz + Math.sin(b) * lob, 0, 1, 0, lt - 0.04, bl));
    }
    for (let j = 0; j < k; j++) g.tri(c, ring[(j + 1) % k], ring[j]);
  }
  return g;
}

/** Moss: four to seven low lumpy cushions in a patch (moss, with a damp teal share on ramp2). */
export function mossCushion(seed, w = 0.45) {
  const rng = new Rng(seed * 6271 + 31);
  const g = new Geo();
  const n = rng.int(4, 7);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, TAU), d = i === 0 ? 0 : w * rng.float(0.35, 1.0);
    const r = rng.float(0.13, 0.22) * (i === 0 ? 1.35 : 1);
    cluster(g, V(Math.cos(a) * d, r * 0.22, Math.sin(a) * d), r, { squash: 0.5, lump: 0.3, seed: rng.float(0, 100), low: true, light: rng.float(-0.04, 0.05), blend: rng.chance(0.4) ? 1 : 0 });
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// potted plants

/**
 * A potted plant for a windowsill (someone cared): a terracotta pot with a rim and dark soil, and kind 0 a little
 * fern, 1 a red shrublet, 2 a fire lily in flower. Each part on its own Geo (pot, fern, red, lilyLeaf, petals, heart).
 */
export function pottedPlant(seed, kind = 0) {
  const rng = new Rng(seed * 2711 + 7);
  const pot = new Geo();
  const out = { pot, fern: null, red: null, lilyLeaf: null, petals: null, heart: null };
  // the pot: a tapered body, a rolled rim, the soil (ramp2)
  tube(pot, [V(0, 0, 0), V(0, 0.2, 0)], [0.1, 0.13], { sides: 8, cap: false, light: (t) => -0.04 + t * 0.04 });
  tube(pot, [V(0, 0.19, 0), V(0, 0.26, 0)], [0.15, 0.15], { sides: 8, cap: false, light: 0.05 });
  {
    const c = pot.v(0, 0.245, 0, 0, 1, 0, 0, 1);
    const ring = [];
    for (let k = 0; k < 8; k++) {
      const b = (k / 8) * TAU;
      ring.push(pot.v(Math.cos(b) * 0.14, 0.24, Math.sin(b) * 0.14, 0, 1, 0, -0.04, 1));
    }
    for (let k = 0; k < 8; k++) pot.tri(c, ring[(k + 1) % 8], ring[k]);
    // the rim's top
    const ringO = [];
    for (let k = 0; k < 8; k++) {
      const b = (k / 8) * TAU;
      ringO.push(pot.v(Math.cos(b) * 0.152, 0.262, Math.sin(b) * 0.152, 0, 1, 0, 0.06, 0));
    }
    for (let k = 0; k < 8; k++) pot.quad(ring[k], ring[(k + 1) % 8], ringO[(k + 1) % 8], ringO[k]);
  }
  if (kind === 0) {
    const f = fern(seed + 900, 0.32);
    out.fern = new Geo().add(f, new THREE.Matrix4().makeTranslation(0, 0.24, 0));
  } else if (kind === 1) {
    const s = redShrub(seed + 910, 0.2, 0.26);
    out.red = new Geo().add(s.core, new THREE.Matrix4().makeTranslation(0, 0.22, 0)).add(s.leaves, new THREE.Matrix4().makeTranslation(0, 0.22, 0));
  } else {
    const l = lilyClump(seed + 920, 1, [1], 0.7);
    const m = new THREE.Matrix4().makeTranslation(0, 0.24, 0);
    out.lilyLeaf = new Geo().add(l.leaves, m);
    out.petals = new Geo().add(l.petals[0], m);
    out.heart = new Geo().add(l.hearts[0], m);
  }
  return out;
}
