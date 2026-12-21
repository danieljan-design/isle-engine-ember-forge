import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { Builder, at, boxC, vary, cyl, cone } from '../../engine/geo.js';
import { vnoise, Rng } from '../../engine/noise.js';
import * as L from './layout.js';

// The forge town's buildings kit (docs/forge/buildings.md): colour ramps (all `fbld.`), materials and the modelling
// helpers every building file shares. Copied from the Monastery's kit (scenes/monastery/buildings-kit.js: the Part,
// the roof shape and slab, the gable infill) and changed for the forge: black basalt ashlar with rust-red brick trims,
// dark timber frames with brick nogging, steep clay tile or riveted iron roofs, small warm windows with brick arches,
// plank doors with iron strap hinges, stone stacks with clay pots and iron stovepipes, iron balconies and stairs,
// window boxes, soot streaks.
//
// Frames: every helper draws in the Part's current frame. A wall frame has the wall surface at z = 0, outward +z,
// u (x) along the wall, y up from the building's floor (the pad). A roof is built in a frame whose ridge runs along x.

// ---------------------------------------------------------------------------------------------
// colour ramps (dark and cool to light and warm; black is never pure black: the darkest basalt is violet-blue)

const R = (name, def) => defineRamp(`fbld.${name}`, def);

// black basalt ashlar: violet-black, the lit face lands on a warm grey, never brighter than the ash ground
R('basalt', ['#15111a', '#1c1721', '#241e2a', '#2e2734', '#3a313e', '#463c49', '#544853', '#62555e']);
// the same basalt rough (plinths, stacks, piers): a touch warmer and lighter at the top
R('rubble', ['#17121a', '#1f1920', '#29212a', '#342b33', '#41363e', '#4f434a', '#5e5156', '#6d5f62']);
// rust-red brick trims: quoins, arches, string courses, nogging, chimney bands
R('brick', ['#2a1312', '#3b1915', '#4f2018', '#64291c', '#7a3321', '#8e3f27', '#a14d30', '#b25d3b']);
// the daub between the timbers of the framed storeys: a soot-darkened warm grey lime, a step lighter than the basalt
R('daub', ['#1f1a20', '#29232a', '#342d34', '#40383f', '#4c434a', '#594f55', '#665b60', '#72666a']);
// dressed grey tuff: sills, steps, keystones, copings (a warm grey, so the black walls have a light accent)
R('stone', ['#2a2529', '#383236', '#474043', '#584f50', '#6a605e', '#7d716c', '#8f827a']);
// dark timber: frames, posts, bargeboards, doors
R('timber', ['#170f11', '#1f1416', '#29191a', '#341f1e', '#402623', '#4d2e29', '#5a3730']);
// red-orange clay tiles, kept a little dusty (the lava owns the bright oranges)
R('tiles', ['#2c1311', '#3d1814', '#4f1e17', '#60251b', '#702d20', '#7d3526', '#883d2c', '#904633']);
// riveted dark iron sheet (ramp2: rust in patches)
R('ironRoof', ['#141419', '#1b1b21', '#23232a', '#2c2c34', '#37363e', '#433f47', '#504a51']);
R('rust', ['#25130f', '#371b12', '#4c2416', '#622f1b', '#783b21', '#8b4828']);
// black iron fittings: rails, brackets, pipes, straps
R('iron', ['#111115', '#18181d', '#202026', '#2a2930', '#35333a', '#423e45']);
// brass: the signs' pictures, knobs, the rose window's ring
R('brass', ['#33230f', '#4f3714', '#6f4f1b', '#8f6824', '#ad8231', '#c69c43', '#d8b45a']);
// window glass with no lamp behind it
R('glass', ['#110f16', '#18151d', '#211c26', '#2b2530']);
// lit panes (by day dark warm glass; the light is the emissive, at night)
R('paneCream', ['#21181a', '#2e2220', '#3d2d26', '#4c3a2e']);
R('paneAmber', ['#22161a', '#30201e', '#422a22', '#53352a']);
R('rose', ['#3a1e12', '#552c16', '#753e1c', '#965424', '#b46c30', '#c8843c']);
// curtains (dusty red and ochre cloth, lit from behind at night)
R('curtain', ['#2c1414', '#421b18', '#5a251d', '#723024', '#86402c']);
// the shop signs' painted faces (oxblood)
R('signPaint', ['#26100f', '#371615', '#4b1d1b', '#5f2521', '#742e27', '#86382e']);
// the Bellows Works' inside: brick and timber blackened by years of forge smoke (long dark ramps, so the forge's light
// lands as a graded warm pool, never a flat lit wall)
R('sootBrick', ['#0f0a0b', '#170f10', '#221615', '#2e1d19', '#3b241e', '#4b2d24', '#5e3828', '#70432e']);
R('sootTimber', ['#0b0809', '#100c0d', '#161112', '#1d1616', '#251b1a', '#2e211e', '#382723']);
// soot streaks above windows and pipes
R('soot', ['#0e0b0f', '#141015', '#1a151b', '#211b21']);
// clay: chimney pots, flower pots
R('clay', ['#2f1712', '#45211a', '#5e2c20', '#783a28', '#8f4a31', '#a35b3c']);
// window-box leaves (dark olive, the volcano's hardy plants) and their flowers (fire-lily reds)
R('leaf', ['#151a12', '#1d2416', '#262e1b', '#303a20', '#3c4627', '#4a542e']);
R('bloom', ['#4a140f', '#6e1d12', '#952915', '#b83b19', '#d0541f', '#e0712c']);
// the chimney mouths' embers
R('ember', ['#2c0c08', '#4e140a', '#7a220d', '#a43812', '#c8531a', '#e07428']);
// the dark inside seen through the bath hut's doorway and the works' open front
R('interior', ['#120d10', '#181114', '#1f1618', '#281c1d']);

// ---------------------------------------------------------------------------------------------
// materials (shared option objects come out of the material cache)

export function makeKit() {
  const M = {};
  const mk = (k, o) => (M[k] = makeMaterial(o));
  const mv = (k, o) => (M[k] = makeVaryingMaterial(o));
  mv('basalt', { ramp: 'fbld.basalt', grain: 0.4, mottle: 0.4, mottleScale: 1.4, pattern: 'bricks', patternSize: [0.7, 0.34], patternAmt: 0.6, sunK: 0.6, skyK: 0.24, lift: 0.03 });
  mv('rubble', { ramp: 'fbld.rubble', grain: 0.45, mottle: 0.45, mottleScale: 1.3, pattern: 'stones', patternSize: [0.42, 0.42], patternAmt: 0.62, sunK: 0.58, skyK: 0.22, lift: 0.02 });
  mv('brick', { ramp: 'fbld.brick', grain: 0.35, mottle: 0.4, mottleScale: 1.8, pattern: 'bricks', patternSize: [0.42, 0.19], patternAmt: 0.5, sunK: 0.55, skyK: 0.2, lift: 0.0 });
  mv('daub', { ramp: 'fbld.daub', grain: 0.45, mottle: 0.55, mottleScale: 1.6, sunK: 0.55, skyK: 0.22, lift: 0.02 });
  mv('sootBrick', { ramp: 'fbld.sootBrick', grain: 0.4, mottle: 0.6, mottleScale: 1.1, pattern: 'bricks', patternSize: [0.42, 0.19], patternAmt: 0.45, sunK: 0.35, skyK: 0.14, lift: -0.06, lampK: 0.85, snow: 0 });
  mv('sootTimber', { ramp: 'fbld.sootTimber', grain: 0.36, mottle: 0.4, mottleScale: 2.0, pattern: 'streaks', patternSize: [0.22, 1.2], patternAmt: 0.3, sunK: 0.4, skyK: 0.15, lift: 0.0, lampK: 0.75, snow: 0 });
  mv('stone', { ramp: 'fbld.stone', grain: 0.35, mottle: 0.35, mottleScale: 2.2, sunK: 0.55, skyK: 0.25, lift: 0.02 });
  mv('timber', { ramp: 'fbld.timber', grain: 0.36, mottle: 0.3, mottleScale: 2.0, pattern: 'streaks', patternSize: [0.22, 1.2], patternAmt: 0.22, lift: 0.05 });
  mv('planks', { ramp: 'fbld.timber', grain: 0.36, mottle: 0.3, mottleScale: 1.6, pattern: 'planks', patternSize: [1.6, 0.22], patternAmt: 0.5, lift: 0.06 });
  mv('tiles', { ramp: 'fbld.tiles', grain: 0.4, mottle: 0.5, mottleScale: 1.5, pattern: 'tiles', patternSize: [0.32, 0.21], patternAmt: 0.5, sunK: 0.5, skyK: 0.24, lift: 0.0 });
  mv('ironRoof', { ramp: 'fbld.ironRoof', ramp2: 'fbld.rust', grain: 0.3, mottle: 0.45, mottleScale: 1.2, pattern: 'tiles', patternSize: [0.9, 0.62], patternAmt: 0.32, sunK: 0.55, skyK: 0.28, lift: 0.04 });
  mv('iron', { ramp: 'fbld.iron', ramp2: 'fbld.rust', grain: 0.22, sunK: 0.6, skyK: 0.28, lift: 0.05, snow: 0.5 });
  mk('brass', { ramp: 'fbld.brass', grain: 0.2, sunK: 0.75, skyK: 0.32, lift: 0.08, snow: 0, speckle: 0.6, outline: 0.9 });
  mk('signPaint', { ramp: 'fbld.signPaint', grain: 0.3, mottle: 0.3, mottleScale: 4.0, sunK: 0.55, skyK: 0.3, lift: 0.04, snow: 0, speckle: 0.6 });
  mk('glass', { ramp: 'fbld.glass', grain: 0.12, snow: 0, wet: 0, sunK: 0.25, skyK: 0.32, speckle: 0, outline: 0.6, lift: 0.02 });
  // lit panes: dark warm glass by day, a warm light at night (one instanced draw each, so a window turns on and off by
  // itself: buildings.js). No outline on the pane: the frame and the mullions carry it
  mk('paneCream', { ramp: 'fbld.paneCream', grain: 0.1, emissive: [1.0, 0.54, 0.19], emissiveDay: 0.06, emissiveNight: 1.0, glow: 0.2, snow: 0, wet: 0, sunK: 0.25, skyK: 0.3, speckle: 0, outline: 0 });
  mk('paneAmber', { ramp: 'fbld.paneAmber', grain: 0.1, emissive: [1.04, 0.41, 0.1], emissiveDay: 0.06, emissiveNight: 1.0, glow: 0.2, snow: 0, wet: 0, sunK: 0.25, skyK: 0.3, speckle: 0, outline: 0 });
  // a hearth's firelight behind the glass: the amber, flickering slowly
  mk('paneFire', { ramp: 'fbld.paneAmber', grain: 0.1, emissive: [1.08, 0.36, 0.08], emissiveDay: 0.06, emissiveNight: 1.0, glow: 0.18, snow: 0, wet: 0, sunK: 0.25, skyK: 0.3, speckle: 0, outline: 0, emissiveFlicker: { kind: 'brazier', amt: 0.22 } });
  // the guildhall's rose window: amber glass, lit from inside at night (its night strength is set per frame)
  mk('rose', { ramp: 'fbld.rose', grain: 0.15, emissive: [1.3, 0.66, 0.2], emissiveDay: 0.12, emissiveNight: 1.0, glow: 0.42, snow: 0, wet: 0, sunK: 0.35, skyK: 0.35, speckle: 0.3, outline: 0 });
  mk('curtain', { ramp: 'fbld.curtain', grain: 0.22, emissive: [0.5, 0.26, 0.12], emissiveDay: 0.03, emissiveNight: 0.55, glow: 0.04, snow: 0, wet: 0, lift: 0.04, speckle: 0.5, outline: 0.3 });
  mk('soot', { ramp: 'fbld.soot', grain: 0.3, snow: 0, wet: 0, speckle: 0.3, outline: 0, lift: -0.02, sunK: 0.4, skyK: 0.2 });
  mv('clay', { ramp: 'fbld.clay', grain: 0.3, mottle: 0.3, mottleScale: 3.0, sunK: 0.6, skyK: 0.25, lift: 0.03 });
  mv('leaf', { ramp: 'fbld.leaf', ramp2: 'fbld.bloom', grain: 0.4, sunK: 0.55, skyK: 0.3, lift: 0.06, outline: 0.6, snow: 0.4 });
  // chimney mouths: a dull ember glow in the pot, a little heat for the shimmer (the town's warmth scales it)
  mk('ember', { ramp: 'fbld.ember', grain: 0.2, emissive: [1.25, 0.46, 0.13], emissiveDay: 0.3, emissiveNight: 0.9, glow: 0.3, snow: 0, wet: 0, speckle: 0, outline: 0.3, heat: 0.32, heatId: 'fbld-chimney', emissiveFlicker: { kind: 'brazier', amt: 0.3 } });
  mk('interior', { ramp: 'fbld.interior', grain: 0.3, emissive: [0.4, 0.17, 0.06], emissiveDay: 0.0, emissiveNight: 0.2, glow: 0.0, snow: 0, wet: 0, outline: 0.2, shadowRecv: 0.3, speckle: 0.2, lift: -0.04 });
  return M;
}

/** 0 by day .. 1 at night, eased over dusk and dawn like the engine's light keys */
export function nightAmount(h) {
  const s = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return h >= 12 ? s(18.4, 20.2, h) : 1 - s(4.8, 6.2, h);
}

// ---------------------------------------------------------------------------------------------
// Part: a transform-stack wrapper around Builder (the Monastery's, copied)

export class Part {
  constructor(name = 'part') {
    this.name = name;
    this.b = new Builder();
    this.m = new THREE.Matrix4();
    this.st = [];
  }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    this.st.push(this.m.clone());
    this.m.multiply(at(x, y, z, ry, s, rx, rz));
    return this;
  }
  pop() {
    this.m = this.st.pop();
    return this;
  }
  add(g, mat, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    this.b.add(g, mat, this.m.clone().multiply(at(x, y, z, ry, s, rx, rz)));
    return this;
  }
  /** axis-aligned box between two corners (current frame); light = tone shift, blend = towards ramp2 */
  cube(mat, x0, y0, z0, x1, y1, z1, light, blend = 0) {
    let g = boxC(Math.abs(x1 - x0) || 1e-3, Math.abs(y1 - y0) || 1e-3, Math.abs(z1 - z0) || 1e-3);
    if (light !== undefined || blend) g = vary(g, light || 0, blend);
    return this.add(g, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  /** square-section beam from a to b; w across, h up */
  beam(mat, a, b, w = 0.15, h = w, light, roll = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const hor = Math.hypot(dx, dz);
    const yaw = hor < 1e-6 ? 0 : Math.atan2(dx, dz);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, dy / len)));
    let g = boxC(w, h, len);
    if (light !== undefined) g = vary(g, light);
    return this.add(g, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, yaw, pitch, roll);
  }
  world(x, y, z) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.m);
  }
  dir(x, y, z) {
    return new THREE.Vector3(x, y, z).transformDirection(this.m);
  }
  /** ground height under the frame's local (x, z), in the frame's y */
  ground(x, z) {
    const w = this.world(x, 0, z);
    return L.height(w.x, w.z) - this.m.elements[13];
  }
  build(opts = {}) {
    return this.b.build({ name: this.name, ...opts });
  }
}

/** run fn in a wall frame at (x, z) turned ry (wall surface at z = 0, outward +z) */
export const wallAt = (p, x, z, ry, fn) => {
  p.push(x, 0, z, ry);
  const r = fn();
  p.pop();
  return r;
};

// ---------------------------------------------------------------------------------------------
// raw geometry

/** fan a planar polygon into tris (flat list of [x, y, z]), each turned to face `out` */
export function polyTo(tris, pts, out) {
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[0], b = pts[i], c = pts[i + 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-7) continue;
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) tris.push(a, c, b);
    else tris.push(a, b, c);
  }
}
export function triGeom(tris) {
  const pos = new Float32Array(tris.length * 3);
  tris.forEach((p, i) => pos.set(p, i * 3));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** a gable-end infill wall in the x-y plane (depth along z): base -w/2..w/2 at y0, eaves at yE, apex at yA */
export function gableInfill(w, y0, yE, yA, depth) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, y0);
  s.lineTo(w / 2, y0);
  s.lineTo(w / 2, yE);
  s.lineTo(0, yA);
  s.lineTo(-w / 2, yE);
  s.lineTo(-w / 2, y0);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}
/** a flat shape (THREE.Shape) extruded `depth` along z, centred on z = 0 */
export function plate(shape, depth, curve = 6) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: curve });
  g.translate(0, 0, -depth / 2);
  return g;
}

// ---------------------------------------------------------------------------------------------
// roofs (the Monastery's shape and slab, plus the forge's ridge tiles, bargeboards and iron seams)

export const DEG = Math.PI / 180;
/** the iron roofs' tone between their pitches (look round 1, B1) */
export const IRON_TONE = 0.06;

/**
 * A roof's shape in its frame (ridge along x): kind 'gable' | 'hip'; the eave outline's half sizes hw x hd, the top
 * surface's height at the eave yE, pitch (radians). f(x, z) is the top surface's height.
 */
export function roofShape({ kind = 'gable', hw, hd, yE, pitch, jerkin = null }) {
  const t = Math.tan(pitch);
  const yR = yE + t * hd;
  if (kind === 'jerkin') {
    // a half-hipped gable (look round 1, B2: the guildhall): the gables rise to yJ, then a small steep hip of pitch jp
    // takes the ridge's ends down, so the roof's top is lower and shorter at both ends
    const yJ = jerkin.y, tH = Math.tan(jerkin.pitch);
    const rl = Math.max(0, hw - (yR - yJ) / tH);
    const zJ = hd - (yJ - yE) / t;
    const f = (x, z) => Math.min(yE + t * (hd - Math.abs(z)), yJ + tH * (hw - Math.abs(x)));
    return { kind, hw, hd, yE, yR, rl, t, f, pitch, yJ, zJ, tH };
  }
  const rl = kind === 'gable' ? hw : Math.max(0, hw - hd);
  const f = (x, z) => yE + t * (kind === 'gable' ? hd - Math.abs(z) : Math.min(hw - Math.abs(x), hd - Math.abs(z)));
  return { kind, hw, hd, yE, yR, rl, t, f, pitch };
}

/**
 * the roof slab: exact planar faces, a fascia of `thick` round the outline and the soffit under it. tone (look round
 * 1, B1, the iron roofs): each top face gets a light shift of +-tone by which way it faces in the world (the faces
 * turned west and south, the default view's lit side, a tone up; the others a tone down), so the two pitches never
 * read as one flat field
 */
export function roofSlab(p, mat, R, { thick = 0.2, light = 0, blend = 0, tone = 0 } = {}) {
  const { hw, hd, yE, yR, rl, kind } = R;
  const tris = [];
  const A = [-hw, yE, hd], B = [hw, yE, hd], A2 = [-hw, yE, -hd], B2 = [hw, yE, -hd];
  const R1 = [-rl, yR, 0], R2 = [rl, yR, 0];
  const dn = (q) => [q[0], q[1] - thick, q[2]];
  let tops = [[[A, B, R2, R1], [0, 1, 1]], [[B2, A2, R1, R2], [0, 1, -1]]];
  if (kind === 'hip') tops.push([[B, B2, R2], [1, 1, 0]], [[A2, A, R1], [-1, 1, 0]]);
  // the half hip: the long slopes stop at the hips' feet on the rakes; a small hip at each end
  const { yJ, zJ } = R;
  const Aj = [-hw, yJ, zJ], Bj = [hw, yJ, zJ], A2j = [-hw, yJ, -zJ], B2j = [hw, yJ, -zJ];
  if (kind === 'jerkin') tops = [[[A, B, Bj, R2, R1, Aj], [0, 1, 1]], [[B2, A2, A2j, R1, R2, B2j], [0, 1, -1]], [[Bj, B2j, R2], [1, 1, 0]], [[A2j, Aj, R1], [-1, 1, 0]]];
  for (const [pts, o] of tops) {
    if (tone) {
      const own = [];
      polyTo(own, pts, o);
      const n = p.dir(o[0], 0, o[2]);
      const k = n.x * -0.8 + n.z * 0.6;
      if (own.length) p.add(vary(triGeom(own), light + (k >= 0 ? tone : -tone), blend), mat);
    } else polyTo(tris, pts, o);
    polyTo(tris, pts.map(dn), [-o[0], -o[1], -o[2]]);
  }
  const side = (a, b, o) => polyTo(tris, [a, b, dn(b), dn(a)], o);
  side(A, B, [0, 0, 1]);
  side(B2, A2, [0, 0, -1]);
  if (kind === 'gable') {
    side(A, R1, [-1, 0, 0]);
    side(R1, A2, [-1, 0, 0]);
    side(B, R2, [1, 0, 0]);
    side(R2, B2, [1, 0, 0]);
  } else if (kind === 'jerkin') {
    side(A, Aj, [-1, 0, 0]);
    side(Aj, A2j, [-1, 0, 0]);
    side(A2j, A2, [-1, 0, 0]);
    side(B, Bj, [1, 0, 0]);
    side(Bj, B2j, [1, 0, 0]);
    side(B2j, B2, [1, 0, 0]);
  } else {
    side(B, B2, [1, 0, 0]);
    side(A2, A, [-1, 0, 0]);
  }
  p.add(vary(triGeom(tris), light, blend), mat);
}

/**
 * The iron roofs' finish (look round 1, B1: they read as flat grey-green slabs by day). On a gable or hipped roof in
 * its frame (Rf from roofShape): every standing seam a lit rib with a dark line beside it (each about one art pixel
 * at ppu 13), rust streaks running down from the ridge (or the hips) and from the seams' fixings, and a few rust
 * patches round the fixings. Its own seeded random (never the building's: the windows' rhythm rides on that one).
 */
export function ironDress(p, M, Rf, { seams = 0.62, seed = 1, ridgeGap = 0.12 } = {}) {
  const { hw, hd, rl, kind } = Rf;
  const cs = Math.cos(Rf.pitch), sn = Math.sin(Rf.pitch);
  const rng = new Rng(seed);
  const groups = new Map(); // `${light}|${blend}` -> tris
  const put = (light, blend) => {
    const k = `${light.toFixed(3)}|${blend}`;
    if (!groups.has(k)) groups.set(k, []);
    return groups.get(k);
  };
  // a flat strip on the roof's top from plan point a to b ([x, z]), half widths wa and wb, lifted along n
  const strip = (tris, a, b, wa, wb, n, lift) => {
    let px = -(b[1] - a[1]), pz = b[0] - a[0];
    const l = Math.hypot(px, pz) || 1;
    px /= l;
    pz /= l;
    const P = (x, z) => [x + n[0] * lift, Rf.f(x, z) + n[1] * lift, z + n[2] * lift];
    polyTo(tris, [P(a[0] - px * wa, a[1] - pz * wa), P(a[0] + px * wa, a[1] + pz * wa), P(b[0] + px * wb, b[1] + pz * wb), P(b[0] - px * wb, b[1] - pz * wb)], n);
  };
  // the facets: two long slopes (sz) and, hipped, two ends (sx). Each: its normal, and for a position c along it (x
  // on a long slope, z on an end) the plan points at its top (ridge or hip) and at its eave, or null where it has none
  const facets = [];
  for (const sz of [-1, 1]) {
    facets.push({
      n: [0, cs, sz * sn], lo: -hw, hi: hw, along: [1, 0],
      span(c) {
        const zt = kind === 'gable' ? ridgeGap * cs : Math.max(ridgeGap * cs, hd - (hw - Math.abs(c)) + 0.03);
        return hd - zt < 0.25 ? null : [[c, sz * zt], [c, sz * hd]];
      },
    });
  }
  if (kind !== 'gable') {
    for (const sx of [-1, 1]) {
      facets.push({
        n: [sx * sn, cs, 0], lo: -hd, hi: hd, along: [0, 1],
        span(c) {
          const xt = rl + Math.abs(c) + 0.03;
          return hw - xt < 0.25 ? null : [[sx * xt, c], [sx * hw, c]];
        },
      });
    }
  }
  const darkT = put(-0.3, 0);
  for (const F of facets) {
    const n = F.n;
    // standing seams: a lit rib proud of the sheet and a dark line on its far side (the pair reads at ppu 13)
    const cnt = Math.max(2, Math.round((F.hi - F.lo) / seams));
    for (let i = 1; i < cnt; i++) {
      const c = F.lo + ((F.hi - F.lo) * i) / cnt;
      const sp = F.span(c);
      if (!sp) continue;
      const [a, b] = sp;
      const up = (q, k) => [q[0] + n[0] * k, Rf.f(q[0], q[1]) + n[1] * k, q[1] + n[2] * k];
      p.beam(M.ironRoof, up(a, 0.03), up(b, 0.03), 0.06, 0.055, 0.2);
      const o = 0.065;
      strip(darkT, [a[0] + F.along[0] * o, a[1] + F.along[1] * o], [b[0] + F.along[0] * o, b[1] + F.along[1] * o], 0.032, 0.032, n, 0.008);
      // a fixing that has bled rust down the sheet beside the seam
      if (rng.next() < 0.3) {
        const u0 = rng.float(0.1, 0.6), len = rng.float(0.18, 0.55);
        const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u1 = Math.min(0.97, u0 + len / Math.max(0.3, L0));
        const side = rng.next() < 0.5 ? -1 : 1;
        const ox = F.along[0] * side * 0.13, oz = F.along[1] * side * 0.13;
        const A0 = [a[0] + (b[0] - a[0]) * u0 + ox, a[1] + (b[1] - a[1]) * u0 + oz];
        const B0 = [a[0] + (b[0] - a[0]) * u1 + ox, a[1] + (b[1] - a[1]) * u1 + oz];
        strip(put(rng.next() < 0.5 ? -0.1 : -0.16, 1), A0, B0, rng.float(0.03, 0.05), 0.01, n, 0.011);
      }
    }
    // rust streaks down from the ridge or the hips, where the cap's fixings and the laps hold the wet
    const nS = Math.max(1, Math.round((F.hi - F.lo) / 1.05));
    for (let i = 0; i < nS; i++) {
      const c = rng.float(F.lo + 0.15, F.hi - 0.15);
      const sp = F.span(c);
      if (!sp) continue;
      const [a, b] = sp;
      const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u1 = Math.min(0.9, rng.float(0.2, 0.75) * (rng.next() < 0.25 ? 1.25 : 1));
      const B0 = [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1];
      strip(put(rng.next() < 0.6 ? -0.14 : -0.07, 1), a, B0, rng.float(0.04, 0.09), rng.float(0.01, 0.025), n, 0.012);
      if (L0 > 1.2 && rng.next() < 0.5) {
        // a fainter tail past it, in the sheet's own dark (dirt the rain carried on)
        const u2 = Math.min(0.97, u1 + rng.float(0.1, 0.25));
        strip(put(-0.16, 0), B0, [a[0] + (b[0] - a[0]) * u2, a[1] + (b[1] - a[1]) * u2], 0.02, 0.008, n, 0.01);
      }
    }
  }
  for (const [k, tris] of groups) {
    if (!tris.length) continue;
    const [light, blend] = k.split('|').map(Number);
    p.add(vary(triGeom(tris), light, blend), M.ironRoof);
  }
}

/**
 * Soot on a roof round a chimney or a stovepipe (look round 1, B1): a ragged dark fan on the roof's top round (x, z),
 * reaching further downhill than up. f(x, z) is the roof's top height in the same frame; it should be one plane
 * across the patch. seed: the patch's own random.
 */
export function roofSoot(p, M, f, { x, z, r = 0.45, seed = 1, k = 1, bounds = null }) {
  const rng = new Rng(seed);
  const e = 0.05;
  let gx = (f(x + e, z) - f(x - e, z)) / (2 * e), gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
  const gl = Math.hypot(gx, gz) || 1;
  const dx = -gx / gl, dz = -gz / gl; // downhill in plan
  const n = new THREE.Vector3(-gx, 1, -gz).normalize();
  const P = (px, pz, lift) => {
    if (bounds) {
      px = Math.max(bounds[0], Math.min(bounds[1], px));
      pz = Math.max(bounds[2], Math.min(bounds[3], pz));
    }
    return [px + n.x * lift, f(px, pz) + n.y * lift, pz + n.z * lift];
  };
  const ring = (rr, lift) => {
    const pts = [];
    const N = 11;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // along the fall (ca against the downhill direction) the patch reaches 1.8 x as far down as up
      const down = ca * dx + sa * dz;
      const reach = rr * (down > 0 ? 1 + 0.8 * down : 1 + 0.25 * down) * rng.float(0.75, 1.15);
      pts.push(P(x + ca * reach, z + sa * reach, lift));
    }
    return pts;
  };
  const out = [n.x, n.y, n.z];
  const t1 = [], t2 = [];
  polyTo(t1, ring(r * k, 0.009), out);
  polyTo(t2, ring(r * k * 0.55, 0.012), out);
  // the outer ring the iron's own darkest tones, the soot itself only in the middle (a black fan reads as a hole)
  p.add(vary(triGeom(t1), -0.26), M.ironRoof);
  p.add(vary(triGeom(t2), 0.02), M.soot);
}

/**
 * A finished gable roof in its frame (ridge along x): the slab (tiles or iron), dark timber bargeboards up both
 * gables, a fascia board along the eaves, and for tiles a row of half-round ridge tiles, for iron standing seams down
 * both slopes and a ridge cap. Returns the shape plus the ridge's ends and top.
 */
export function gableRoof(p, M, { hw, hd, yE, pitch, kind = 'tiles', thick = 0.18, rng, seams = 0.62, ridgeCap = true, blend = 0, hip = false, jerkin = null }) {
  if (hip) return hipRoof(p, M, { hw, hd, yE, pitch, kind, thick, rng, seams, blend });
  const Rf = roofShape({ kind: jerkin ? 'jerkin' : 'gable', hw, hd, yE, pitch, jerkin });
  const mat = kind === 'iron' ? M.ironRoof : M.tiles;
  roofSlab(p, mat, Rf, { thick, light: rng ? rng.float(-0.04, 0.04) : 0, blend, tone: kind === 'iron' ? IRON_TONE : 0 });
  const t = Rf.t, cs = Math.cos(pitch), sn = Math.sin(pitch);
  // bargeboards: a dark board under each rake, standing a little proud of the slab's edge (a half hip's stop at the
  // hip's foot, a fascia board along the hip's eave and caps up its two hips)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const a = [sx * (hw + 0.03), yE - thick * 0.55, sz * hd];
      const b = jerkin ? [sx * (hw + 0.03), Rf.yJ - thick * 0.55, sz * Rf.zJ] : [sx * (hw + 0.03), Rf.yR - thick * 0.55, 0];
      p.beam(M.timber, a, b, 0.07, thick + 0.12, -0.02);
      if (jerkin) p.beam(kind === 'iron' ? M.iron : M.clay, [sx * hw, Rf.yJ + 0.04, sz * Rf.zJ], [sx * Rf.rl, Rf.yR + 0.04, 0], 0.17, 0.11, rng ? rng.float(-0.05, 0.03) : 0);
    }
    if (jerkin) p.cube(M.timber, sx * hw - 0.035, Rf.yJ - thick - 0.14, -Rf.zJ, sx * hw + 0.035, Rf.yJ - thick + 0.02, Rf.zJ, -0.04);
  }
  // fascia boards along both eaves, under the slab's edge
  for (const sz of [-1, 1]) p.cube(M.timber, -hw, yE - thick - 0.14, sz * hd - 0.035, hw, yE - thick + 0.02, sz * hd + 0.035, -0.04);
  if (kind === 'tiles') {
    // half-round ridge tiles in short lengths, each a little lifted at its lower end
    if (ridgeCap) {
      const rw = jerkin ? Rf.rl : hw;
      const n = Math.max(2, Math.round((2 * rw) / 0.42));
      for (let i = 0; i < n; i++) {
        const x0 = -rw + (2 * rw * i) / n, x1 = -rw + (2 * rw * (i + 1)) / n;
        const g = new THREE.CylinderGeometry(0.12, 0.12, x1 - x0 + 0.02, 6, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
        p.add(vary(g, rng ? rng.float(-0.06, 0.05) : 0), M.clay, (x0 + x1) / 2, Rf.yR - 0.02, 0);
      }
    }
  } else {
    // standing seams down both slopes (a lit rib and a dark line), rust streaks from the ridge and the fixings
    // (look round 1, B1), and a ridge cap of two boards
    ironDress(p, M, Rf, { seams, seed: Math.round(hw * 131 + hd * 71 + yE * 17) });
    // the ridge cap: two boards lying on the slopes either side of the ridge
    if (ridgeCap) for (const sz of [-1, 1]) {
      p.add(vary(boxC(2 * hw + 0.06, 0.05, 0.3), 0.02), M.iron, 0, Rf.yR - 0.13 * sn + 0.045, sz * 0.13 * cs, 0, sz * pitch);
    }
  }
  const re = jerkin ? Rf.rl - 0.1 : hw - 0.25;
  return { R: Rf, ridgeA: [-re, Rf.yR + 0.06, 0], ridgeB: [re, Rf.yR + 0.06, 0], top: Rf.yR + 0.12, t, sn };
}

/**
 * A hipped roof in its frame (ridge along x, hw >= hd): the slab, fascia boards on all four sides, and caps down the
 * ridge and the four hips (clay for tiles, iron for iron, standing seams on the iron's two long slopes).
 */
export function hipRoof(p, M, { hw, hd, yE, pitch, kind = 'tiles', thick = 0.18, rng, seams = 0.62, blend = 0 }) {
  const Rf = roofShape({ kind: 'hip', hw: Math.max(hw, hd), hd, yE, pitch });
  const mat = kind === 'iron' ? M.ironRoof : M.tiles;
  roofSlab(p, mat, Rf, { thick, light: rng ? rng.float(-0.04, 0.04) : 0, blend, tone: kind === 'iron' ? IRON_TONE : 0 });
  const cap = kind === 'iron' ? M.iron : M.clay;
  const { rl, yR } = Rf;
  for (const sz of [-1, 1]) p.cube(M.timber, -Rf.hw, yE - thick - 0.14, sz * hd - 0.035, Rf.hw, yE - thick + 0.02, sz * hd + 0.035, -0.04);
  for (const sx of [-1, 1]) p.cube(M.timber, sx * Rf.hw - 0.035, yE - thick - 0.14, -hd, sx * Rf.hw + 0.035, yE - thick + 0.02, hd, -0.04);
  if (rl > 0.05) p.beam(cap, [-rl, yR + 0.04, 0], [rl, yR + 0.04, 0], 0.2, 0.12, 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.beam(cap, [sx * Rf.hw, yE + 0.04, sz * hd], [sx * rl, yR + 0.04, 0], 0.17, 0.11, 0.0);
  // the seams on all four slopes, the rust (look round 1, B1: the long slopes alone had seams)
  if (kind === 'iron') ironDress(p, M, Rf, { seams, seed: Math.round(hw * 131 + hd * 71 + yE * 17) + 5 });
  return { R: Rf, ridgeA: [-Math.max(rl, 0.2), yR + 0.06, 0], ridgeB: [Math.max(rl, 0.2), yR + 0.06, 0], top: yR + 0.12, t: Rf.t, sn: Math.sin(pitch) };
}

/** the gable infill under a gable roof (wall frame at the gable end, outward +z), up to the roof's soffit */
export function gableEnd(p, mat, R, half, y0, thick, depth, light = 0) {
  const soff = R.yE - thick;
  const yE = soff + R.t * (R.hd - half) - 0.02, yA = soff + R.t * R.hd - 0.02;
  if (R.kind === 'jerkin') {
    // up to the half hip's eave: the gable's top cut off flat under it
    const yT = R.yJ - thick - 0.02, xT = Math.max(0.05, half - (yT - yE) / R.t);
    const s = new THREE.Shape();
    s.moveTo(-half, y0);
    s.lineTo(half, y0);
    s.lineTo(half, yE);
    s.lineTo(xT, yT);
    s.lineTo(-xT, yT);
    s.lineTo(-half, yE);
    s.lineTo(-half, y0);
    p.add(vary(plate(s, depth, 1), light), mat);
    return;
  }
  p.add(vary(gableInfill(2 * half, y0, yE, yA, depth), light), mat);
}

// ---------------------------------------------------------------------------------------------
// trims

/**
 * Brick quoins up a vertical corner of a box: the corner at (x, z), sx and sz the signs of its faces' normals; blocks
 * alternate long and short on the two faces, a little proud.
 */
export function quoins(p, mat, { x, z, sx, sz, y0, y1, step = 0.38, rng, proud = 0.04 }) {
  let k = 0;
  for (let y = y0; y < y1 - 0.1; y += step, k++) {
    const yy = Math.min(y1, y + step - 0.05);
    const l1 = k % 2 ? 0.52 : 0.3, l2 = k % 2 ? 0.3 : 0.52;
    const l = rng ? rng.float(-0.06, 0.06) : 0;
    p.cube(mat, x - sx * 0.02, y, z - sz * l1, x + sx * proud, yy, z + sz * proud, l);
    p.cube(mat, x - sx * l2, y, z - sz * 0.02, x + sx * proud, yy, z + sz * proud, l);
  }
}

/** a brick string course round a box (half sizes hw, hd at height y, `h` tall, proud `out`) */
export function course(p, mat, { hw, hd, y, h = 0.16, out = 0.05, light = 0.02, sides = [1, 1, 1, 1] }) {
  const [f, r, b, l] = sides;
  if (f) p.cube(mat, -hw - out, y, hd - 0.02, hw + out, y + h, hd + out, light);
  if (b) p.cube(mat, -hw - out, y, -hd - out, hw + out, y + h, -hd + 0.02, light);
  if (r) p.cube(mat, hw - 0.02, y, -hd - out, hw + out, y + h, hd + out, light);
  if (l) p.cube(mat, -hw - out, y, -hd - out, -hw + 0.02, y + h, hd + out, light);
}

/** a segmental arch of bricks over an opening (wall frame): span w at the springing height y, rise, ring depth h */
export function brickArch(p, M, { u, y, w, rise = 0.14, h = 0.22, out = 0.1, n = 5, rng, key = true }) {
  const half = w / 2 + 0.1;
  // the arc through (-half, y), (0, y + rise), (half, y)
  const Rr = (half * half + rise * rise) / (2 * rise);
  const cy = y + rise - Rr;
  const a0 = Math.asin(half / Rr);
  for (let i = 0; i < n; i++) {
    const a = -a0 + ((i + 0.5) * 2 * a0) / n;
    const len = (2 * a0 * (Rr + h / 2)) / n + 0.012;
    const x = u + Math.sin(a) * (Rr + h / 2), yy = cy + Math.cos(a) * (Rr + h / 2);
    const mid = i === (n - 1) / 2 && key;
    p.add(vary(boxC(len, mid ? h + 0.06 : h, out + (mid ? 0.03 : 0)), (rng ? rng.float(-0.06, 0.05) : 0) + (mid ? 0.06 : 0)), mid ? M.stone : M.brick, x, yy + (mid ? 0.02 : 0), out / 2, 0, 0, -a);
  }
  return y + rise + h;
}

/** soot above an opening (wall frame): a tapering dark smudge rising from y, in steps so it reads as a dither */
export function soot(p, M, { u, y, w = 0.5, hgt = 0.8, z = 0.012, rng }) {
  const steps = [[1, 0.3], [0.68, 0.28], [0.4, 0.22], [0.2, 0.2]];
  let yy = y;
  const off = rng ? rng.float(-0.06, 0.06) : 0;
  for (const [k, hh] of steps) {
    const ww = w * k, h = (hgt * hh) / 1.0;
    p.cube(M.soot, u + off * (1 - k) - ww / 2, yy, -0.005, u + off * (1 - k) + ww / 2, yy + h, z, 0);
    yy += h;
  }
}

/** an iron strap hinge across a leaf (wall frame): from the hinge side x0 towards x1 at height y */
export function strapHinge(p, M, { x0, x1, y, z, h = 0.07 }) {
  p.cube(M.iron, Math.min(x0, x1), y - h / 2, z, Math.max(x0, x1), y + h / 2, z + 0.025, 0.02);
  // a round end and a pintle knuckle
  p.add(vary(new THREE.CylinderGeometry(h * 0.85, h * 0.85, 0.025, 8).rotateX(Math.PI / 2), 0.02), M.iron, x1, y, z + 0.012);
  p.add(vary(new THREE.CylinderGeometry(0.03, 0.03, h * 1.8, 6), -0.02), M.iron, x0, y, z + 0.02);
}

// ---------------------------------------------------------------------------------------------
// windows and doors (wall frames)

/**
 * A small town window: a brick surround with a segmental arch and a keystone ('arch', basalt walls), or a timber
 * frame ('frame', timber-framed storeys), dark glass, a timber frame and glazing bars, a stone sill; optional iron
 * shutters folded back, curtains, a window box with potted plants, soot above. The warm pane is the collector's (lit
 * on its own: C.pane). Returns { u, y (glass centre), z, w, h, top, sillY }.
 */
export function townWindow(p, M, C, o) {
  const { u, y0, w = 0.62, h = 0.86, kind = 'arch', panes = [2, 2], rng, sill = true, box = false, sootK = 0, shutters = false, curtains = false, light = 'cream', building, tag = '', heading = null } = o;
  const z0 = kind === 'frame' ? 0.0 : 0.0;
  // the opening's dark glass
  p.cube(M.glass, u - w / 2, y0, -0.02, u + w / 2, y0 + h, 0.04);
  let top = y0 + h;
  if (kind === 'arch') {
    // brick jambs proud of the wall: the reveal
    for (const s of [-1, 1]) p.cube(M.brick, u + s * (w / 2) - (s < 0 ? 0.13 : 0), y0 - 0.02, -0.01, u + s * (w / 2) + (s > 0 ? 0.13 : 0), y0 + h, 0.1, rng ? rng.float(-0.05, 0.05) : 0);
    top = brickArch(p, M, { u, y: y0 + h, w, rise: 0.1 + w * 0.06, h: 0.2, out: 0.1, n: 5, rng });
  } else if (kind === 'round') {
    // a small round-topped (attic) light under a brick ring: the opening squared, a half disc over it
    for (const s of [-1, 1]) p.cube(M.brick, u + s * (w / 2) - (s < 0 ? 0.12 : 0), y0 - 0.02, -0.01, u + s * (w / 2) + (s > 0 ? 0.12 : 0), y0 + h, 0.1, 0.02);
    top = brickArch(p, M, { u, y: y0 + h, w, rise: w / 2 + 0.06, h: 0.18, out: 0.1, n: 5, rng, key: false });
  } else {
    // a timber frame round the window, its head and sill beams run a little past it
    for (const s of [-1, 1]) p.cube(M.timber, u + s * (w / 2) - (s < 0 ? 0.11 : 0), y0 - 0.06, -0.01, u + s * (w / 2) + (s > 0 ? 0.11 : 0), y0 + h + 0.06, 0.09, 0.02);
    p.cube(M.timber, u - w / 2 - 0.2, y0 + h, -0.01, u + w / 2 + 0.2, y0 + h + 0.13, 0.1, -0.02);
    top = y0 + h + 0.13;
  }
  // the glazing frame and bars
  const fz0 = 0.02, fz1 = 0.085, fw = 0.06;
  p.cube(M.timber, u - w / 2, y0, fz0, u - w / 2 + fw, y0 + h, fz1, 0.04);
  p.cube(M.timber, u + w / 2 - fw, y0, fz0, u + w / 2, y0 + h, fz1, 0.04);
  p.cube(M.timber, u - w / 2, y0 + h - fw, fz0, u + w / 2, y0 + h, fz1, 0.06);
  p.cube(M.timber, u - w / 2, y0, fz0, u + w / 2, y0 + fw, fz1, 0.02);
  const [nx, ny] = panes;
  for (let i = 1; i < nx; i++) p.cube(M.timber, u - w / 2 + (w * i) / nx - 0.035, y0, 0.05, u - w / 2 + (w * i) / nx + 0.035, y0 + h, 0.088, 0.06);
  for (let j = 1; j < ny; j++) p.cube(M.timber, u - w / 2, y0 + (h * j) / ny - 0.035, 0.05, u + w / 2, y0 + (h * j) / ny + 0.035, 0.088, 0.06);
  if (curtains) {
    const cw = Math.max(0.1, w * 0.2);
    p.cube(M.curtain, u - w / 2 + fw * 0.5, y0 + h * 0.12, 0.052, u - w / 2 + fw * 0.5 + cw, y0 + h - fw, 0.058);
    p.cube(M.curtain, u + w / 2 - fw * 0.5 - cw * 0.8, y0 + h * 0.3, 0.052, u + w / 2 - fw * 0.5, y0 + h - fw, 0.058);
  }
  // the warm pane, in front of the dark glass and behind the bars (the collector lights it on its own)
  const win = C.pane(p, { u, y: y0 + h / 2, z: 0.047, w: w - 0.02, h: h - 0.02, light, building, tag, heading });
  let sillY = y0;
  if (sill) {
    const sw = w / 2 + 0.14;
    p.cube(M.stone, u - sw, y0 - 0.1, -0.01, u + sw, y0 + 0.01, 0.17, rng ? rng.float(0.0, 0.08) : 0.04);
    sillY = y0 + 0.01;
  }
  if (shutters) {
    // iron shutters folded back flat against the wall, two straps each
    for (const s of [-1, 1]) {
      const a = u + s * (w / 2 + 0.16), b = a + s * (w / 2 + 0.02);
      const x0 = Math.min(a, b), x1 = Math.max(a, b);
      p.cube(M.iron, x0, y0 - 0.03, 0.0, x1, y0 + h + 0.03, 0.045, rng ? rng.float(-0.03, 0.05) : 0, 0.35);
      for (const fy of [0.2, 0.8]) p.cube(M.iron, x0 + 0.04, y0 + h * fy - 0.03, 0.045, x1 - 0.04, y0 + h * fy + 0.03, 0.065, -0.04);
    }
  }
  if (box) windowBox(p, M, { u, y: y0 - 0.12, len: w + 0.34, rng, seed: u * 7.1 + y0 * 3.3 });
  if (sootK > 0) soot(p, M, { u, y: top + 0.02, w: w * 0.9, hgt: 0.55 + 0.5 * sootK, rng });
  if (win) win.sillY = sillY;
  return { u, y: y0 + h / 2, z: 0.047, w, h, top, sillY, win };
}

/**
 * A window box under a sill (wall frame): a timber box on two iron brackets with soil and two to four small clay pots
 * of dark leaves, some with fire-lily red flowers. y is the box's top.
 */
export function windowBox(p, M, { u, y, len = 0.9, depth = 0.24, rng, seed = 1 }) {
  const x0 = u - len / 2, x1 = u + len / 2;
  p.cube(M.planks, x0, y - 0.2, 0.0, x1, y, depth, -0.02);
  p.cube(M.timber, x0 - 0.02, y - 0.04, 0.0, x1 + 0.02, y, depth + 0.02, 0.06);
  for (const s of [x0 + 0.1, x1 - 0.1]) p.beam(M.iron, [s, y - 0.42, 0.0], [s, y - 0.2, depth * 0.85], 0.05, 0.05, -0.02);
  const n = 2 + Math.floor(vnoise(seed, 3.1, 801) * 2.99);
  for (let i = 0; i < n; i++) {
    const px = x0 + ((i + 0.5) * len) / n + (vnoise(seed + i * 1.7, 2.2, 803) - 0.5) * 0.08;
    const pz = depth * 0.5;
    const ph = 0.13 + vnoise(seed + i, 5.3, 805) * 0.05;
    p.add(vary(cyl(0.085, 0.065, ph, 6), (vnoise(seed + i * 3, 1, 807) - 0.5) * 0.12), M.clay, px, y - 0.02, pz);
    plant(p, M, { x: px, y: y - 0.02 + ph, z: pz, seed: seed * 1.3 + i * 5.7 });
  }
}

/** a small potted plant's top at (x, y, z): a few dark leaf blades, sometimes a red flower or two */
export function plant(p, M, { x, y, z, seed = 1, s = 1 }) {
  const kind = vnoise(seed * 1.9, 4.4, 811);
  const nLeaves = 3 + Math.floor(vnoise(seed, 7.7, 813) * 3);
  for (let k = 0; k < nLeaves; k++) {
    const a = (k / nLeaves) * Math.PI * 2 + seed;
    const lean = 0.35 + 0.3 * vnoise(seed + k, 2.2, 815);
    const len = (0.17 + 0.1 * vnoise(seed + k * 2, 9.1, 817)) * s;
    const g = boxC(0.05 * s, len, 0.035 * s).translate(0, len / 2, 0);
    p.add(vary(g, (vnoise(seed + k, 3.3, 819) - 0.5) * 0.25 + 0.04), M.leaf, x, y, z, a, lean * Math.cos(a) * 0.9, lean * Math.sin(a) * 0.9);
  }
  if (kind > 0.45) {
    const nf = kind > 0.75 ? 2 : 1;
    for (let k = 0; k < nf; k++) {
      const a = seed * 2.3 + k * 2.4;
      const fx = x + Math.cos(a) * 0.05, fz = z + Math.sin(a) * 0.05;
      p.add(vary(boxC(0.012 * s + 0.02, 0.2 * s, 0.02), 0.0), M.leaf, fx, y + 0.1 * s, fz);
      p.add(vary(new THREE.ConeGeometry(0.055 * s, 0.09 * s, 5, 1).rotateX(Math.PI), 0.1, 1), M.leaf, fx, y + 0.22 * s, fz, a);
    }
  } else {
    // a round succulent heart
    p.add(vary(new THREE.IcosahedronGeometry(0.06 * s, 0), 0.08), M.leaf, x, y + 0.04, z, seed);
  }
}

/**
 * A plank door (wall frame) on the floor at y0: a brick arch surround or a timber frame, vertical boards, two iron
 * strap hinges, a ring pull, a stone step, and optionally a fanlight (a small lit pane over it) and a cat flap. Closed.
 * Returns { u, y0, w, h, top, flap? }.
 */
export function townDoor(p, M, C, o) {
  const { u, y0, w = 0.95, h = 1.95, kind = 'arch', rng, fanlight = false, flap = false, step = true, hingeSide = -1, building, light = 'cream', paint = null, studs = false } = o;
  const leaf = paint ? M[paint] || M.planks : M.planks;
  // the opening's dark reveal behind the leaf
  p.cube(M.interior, u - w / 2, y0, -0.02, u + w / 2, y0 + h + (fanlight ? 0.42 : 0), 0.015);
  let top = y0 + h;
  if (kind === 'arch') {
    for (const s of [-1, 1]) p.cube(M.brick, u + s * (w / 2) - (s < 0 ? 0.16 : 0), y0, -0.01, u + s * (w / 2) + (s > 0 ? 0.16 : 0), y0 + h + (fanlight ? 0.42 : 0), 0.12, rng ? rng.float(-0.04, 0.04) : 0);
    top = brickArch(p, M, { u, y: y0 + h + (fanlight ? 0.42 : 0), w: w + 0.04, rise: 0.16, h: 0.22, out: 0.12, n: 7, rng });
  } else {
    for (const s of [-1, 1]) p.cube(M.timber, u + s * (w / 2) - (s < 0 ? 0.13 : 0), y0, -0.01, u + s * (w / 2) + (s > 0 ? 0.13 : 0), y0 + h + (fanlight ? 0.42 : 0) + 0.04, 0.1, 0.02);
    p.cube(M.timber, u - w / 2 - 0.24, y0 + h + (fanlight ? 0.42 : 0), -0.01, u + w / 2 + 0.24, y0 + h + (fanlight ? 0.42 : 0) + 0.16, 0.12, -0.02);
    top = y0 + h + (fanlight ? 0.42 : 0) + 0.16;
  }
  // boards
  const nb = Math.max(3, Math.round(w / 0.24));
  for (let i = 0; i < nb; i++) {
    const b0 = u - w / 2 + (w * i) / nb, b1 = u - w / 2 + (w * (i + 1)) / nb;
    p.cube(leaf, b0 + 0.006, y0 + 0.01, 0.015, b1 - 0.006, y0 + h, 0.065, (rng ? rng.float(-0.05, 0.05) : 0) + (i % 2 ? -0.03 : 0.02));
  }
  // ledges across, iron strap hinges from the hinge side, a ring pull by the other edge
  const hx = u + hingeSide * (w / 2 - 0.02), ex = u - hingeSide * (w / 2 - 0.22);
  for (const fy of [0.2, 0.8]) strapHinge(p, M, { x0: hx, x1: u - hingeSide * (w * 0.12), y: y0 + h * fy, z: 0.065 });
  p.add(vary(new THREE.TorusGeometry(0.07, 0.02, 4, 8), 0.04), M.iron, ex, y0 + h * 0.5, 0.09);
  p.cube(M.iron, ex - 0.03, y0 + h * 0.5 + 0.04, 0.065, ex + 0.03, y0 + h * 0.5 + 0.1, 0.085, 0.02);
  if (studs) {
    for (const fy of [0.35, 0.65]) for (let i = 0; i < nb; i++) {
      const su = u - w / 2 + ((i + 0.5) * w) / nb;
      p.cube(M.iron, su - 0.03, y0 + h * fy - 0.03, 0.065, su + 0.03, y0 + h * fy + 0.03, 0.09, 0.05);
    }
  }
  let flapAt = null;
  if (flap) {
    // the cat flap: a small iron-framed square low in the leaf, its flap a shade darker and hung from a pin
    const fu = u - hingeSide * 0.08;
    p.cube(M.iron, fu - 0.16, y0 + 0.08, 0.065, fu + 0.16, y0 + 0.4, 0.08, -0.02);
    p.cube(M.planks, fu - 0.12, y0 + 0.12, 0.07, fu + 0.12, y0 + 0.36, 0.09, -0.16);
    p.cube(M.iron, fu - 0.13, y0 + 0.35, 0.08, fu + 0.13, y0 + 0.38, 0.1, 0.06);
    flapAt = { u: fu, y: y0 + 0.08 };
  }
  if (fanlight) {
    const fw = w - 0.14;
    p.cube(M.glass, u - fw / 2, y0 + h + 0.06, -0.01, u + fw / 2, y0 + h + 0.36, 0.04);
    p.cube(M.timber, u - w / 2, y0 + h, 0.015, u + w / 2, y0 + h + 0.07, 0.08, 0.04);
    for (let i = 1; i < 3; i++) p.cube(M.timber, u - fw / 2 + (fw * i) / 3 - 0.03, y0 + h + 0.06, 0.04, u - fw / 2 + (fw * i) / 3 + 0.03, y0 + h + 0.36, 0.085, 0.06);
    C.pane(p, { u, y: y0 + h + 0.21, z: 0.045, w: fw - 0.02, h: 0.28, light, building, tag: 'fan' });
  }
  if (step) {
    p.cube(M.stone, u - w / 2 - 0.18, -0.12, -0.02, u + w / 2 + 0.18, y0 - 0.005, 0.44, rng ? rng.float(0.0, 0.08) : 0.04);
    if (y0 > 0.24) p.cube(M.stone, u - w / 2 - 0.26, -0.12, 0.3, u + w / 2 + 0.26, y0 * 0.5, 0.74, rng ? rng.float(-0.02, 0.06) : 0.02);
  }
  return { u, y0, w, h, top, flap: flapAt };
}

// ---------------------------------------------------------------------------------------------
// chimneys

/**
 * A basalt chimney stack (building frame) from y0 up to `top`: rubble with a brick band and a corbelled brick cap,
 * one or two clay pots, an ember glow in each pot's mouth, soot down the stack under the cap. Registers each pot's
 * mouth with the collector. Returns the pots' tops.
 */
export function stack(p, M, C, { x, z, y0, top, w = 0.72, d = 0.62, pots = 1, rng, building, brick = false, potH = 0.42 }) {
  const mat = brick ? M.brick : M.rubble;
  p.cube(mat, x - w / 2, y0, z - d / 2, x + w / 2, top - 0.42, z + d / 2, rng ? rng.float(-0.04, 0.04) : 0);
  // a brick band, then the corbelled cap
  p.cube(M.brick, x - w / 2 - 0.02, top - 0.42, z - d / 2 - 0.02, x + w / 2 + 0.02, top - 0.2, z + d / 2 + 0.02, 0.02);
  p.cube(M.brick, x - w / 2 - 0.08, top - 0.2, z - d / 2 - 0.08, x + w / 2 + 0.08, top - 0.08, z + d / 2 + 0.08, 0.06);
  p.cube(M.stone, x - w / 2 - 0.05, top - 0.08, z - d / 2 - 0.05, x + w / 2 + 0.05, top, z + d / 2 + 0.05, 0.08);
  // soot under the cap on the two faces the default view sees
  for (const [nx, nz] of [[0, 1], [1, 0]]) {
    const len = nx ? d : w;
    p.push(x + nx * (w / 2), 0, z + nz * (d / 2), nx ? Math.PI / 2 : 0);
    soot(p, M, { u: 0, y: top - 0.42 - 0.75, w: len * 0.75, hgt: 0.6, rng });
    p.pop();
  }
  const out = [];
  const offs = pots === 2 ? [-w * 0.24, w * 0.24] : [0];
  offs.forEach((dx, i) => {
    const ph = potH * (rng ? rng.float(0.85, 1.15) : 1);
    const px = x + dx;
    p.add(vary(cyl(0.12, 0.15, ph, 8), rng ? rng.float(-0.06, 0.06) : 0), M.clay, px, top, z);
    p.add(vary(cyl(0.15, 0.13, 0.07, 8), 0.06), M.clay, px, top + ph - 0.04, z);
    // the ember glow just inside the mouth
    p.add(new THREE.CircleGeometry(0.1, 8).rotateX(-Math.PI / 2), M.ember, px, top + ph - 0.03, z);
    out.push(C.chimney(p, { x: px, y: top + ph + 0.03, z, r: 0.12, kind: 'stack', building, w: 0.3 }));
  });
  return out;
}

/**
 * An iron stovepipe (building frame) from y0 (through a roof at `roofY`, with a collar) up to `top`, with a hat: a
 * cone on four legs ('cone'), a cowl turned to one side ('cowl'), or a plain top ('open'). Registers its mouth.
 */
export function pipe(p, M, C, { x, z, y0, top, roofY = null, r = 0.09, hat = 'cone', rng, building, ry = 0 }) {
  p.add(vary(cyl(r, r, top - y0, 8), rng ? rng.float(-0.04, 0.04) : 0, rng ? rng.float(0, 0.5) : 0), M.iron, x, y0, z);
  // joints every metre or so
  for (let y = y0 + 0.9; y < top - 0.3; y += 1.0) p.add(vary(cyl(r + 0.022, r + 0.022, 0.06, 8), 0.04), M.iron, x, y, z);
  if (roofY !== null) p.add(vary(cyl(r + 0.08, r + 0.14, 0.14, 8), -0.02, 0.6), M.iron, x, roofY - 0.04, z);
  let mouth = top;
  if (hat === 'cone') {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      p.cube(M.iron, x + Math.cos(a) * r * 0.8 - 0.015, top, z + Math.sin(a) * r * 0.8 - 0.015, x + Math.cos(a) * r * 0.8 + 0.015, top + 0.14, z + Math.sin(a) * r * 0.8 + 0.015);
    }
    p.add(vary(cone(r * 2.3, 0.2, 8), 0.04), M.iron, x, top + 0.12, z);
    mouth = top + 0.06;
  } else if (hat === 'cowl') {
    // a cowl: a short elbow and a hood turned away from the wind
    p.push(x, top, z, ry);
    p.add(vary(cyl(r, r, 0.18, 8), 0.02), M.iron, 0, 0, 0);
    p.beam(M.iron, [0, 0.16, 0], [0, 0.26, 0.16], r * 2, r * 2, 0.02);
    p.add(vary(new THREE.CylinderGeometry(r * 1.25, r * 1.25, 0.12, 8).rotateX(Math.PI / 2), 0.05), M.iron, 0, 0.3, 0.24);
    p.pop();
    mouth = top + 0.3;
  } else {
    p.add(vary(cyl(r + 0.03, r + 0.01, 0.08, 8), 0.04), M.iron, x, top - 0.04, z);
  }
  if (hat !== 'cowl') p.add(new THREE.CircleGeometry(r * 0.8, 8).rotateX(-Math.PI / 2), M.ember, x, top - 0.01, z);
  return C.chimney(p, { x, y: mouth, z, r, kind: 'pipe', building, w: 0.6 });
}

// ---------------------------------------------------------------------------------------------
// iron balconies and outside stairs (wall frames)

/** an iron balcony (wall frame): a deck from u0 to u1 at y (its top), `depth` out, on brackets, with a railing */
export function balcony(p, M, { u0, u1, y, depth = 0.7, rng, rail = 0.95 }) {
  p.cube(M.iron, u0, y - 0.07, 0, u1, y, depth, 0.02, 0.2);
  p.cube(M.planks, u0 + 0.03, y - 0.01, 0.02, u1 - 0.03, y + 0.01, depth - 0.03, -0.02);
  // brackets: a beam out under the deck and a strut back to the wall
  const nb = Math.max(2, Math.round((u1 - u0) / 1.1) + 1);
  for (let i = 0; i < nb; i++) {
    const u = u0 + 0.08 + ((u1 - u0 - 0.16) * i) / (nb - 1);
    p.beam(M.iron, [u, y - 0.1, 0], [u, y - 0.1, depth - 0.05], 0.07, 0.07, 0.0);
    p.beam(M.iron, [u, y - 0.62, 0.02], [u, y - 0.1, depth * 0.8], 0.06, 0.06, -0.02);
  }
  // the railing: a top rail, a lower rail and bars, on the three open sides
  const rails = [
    [[u0, depth - 0.04], [u1, depth - 0.04]],
    [[u0 + 0.03, 0.02], [u0 + 0.03, depth - 0.04]],
    [[u1 - 0.03, 0.02], [u1 - 0.03, depth - 0.04]],
  ];
  for (const [[a0, b0], [a1, b1]] of rails) {
    p.beam(M.iron, [a0, y + rail, b0], [a1, y + rail, b1], 0.075, 0.06, 0.06);
    p.beam(M.iron, [a0, y + 0.14, b0], [a1, y + 0.14, b1], 0.055, 0.05, 0.0);
    const len = Math.hypot(a1 - a0, b1 - b0);
    const n = Math.max(2, Math.round(len / 0.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const bx = a0 + (a1 - a0) * t, bz = b0 + (b1 - b0) * t;
      p.cube(M.iron, bx - 0.025, y, bz - 0.025, bx + 0.025, y + rail, bz + 0.025, i % 2 ? -0.02 : 0.03);
    }
    // a little scroll at the middle of the front rail
    if (a1 - a0 > 1) p.add(vary(new THREE.TorusGeometry(0.11, 0.025, 4, 8), 0.04), M.iron, (a0 + a1) / 2, y + rail * 0.55, b0 + 0.01);
  }
}

/**
 * An outside stair along a wall (wall frame): from u0 on the ground up to a landing at height y1 ending at u1 (the
 * stair climbs towards u1), `width` out from the wall, stone (a solid stepped mass) or iron (treads on a stringer, a
 * rail). Returns the landing { u, y, z, w } and the stair's footprint in the frame { x0, x1, z0, z1 }.
 */
export function outsideStair(p, M, { u0, u1, y1, width = 0.85, kind = 'stone', rng, landing = 1.0 }) {
  const dir = Math.sign(u1 - u0) || 1;
  const run = Math.abs(u1 - u0) - landing;
  const n = Math.max(3, Math.round(y1 / 0.2));
  const rise = y1 / n, tread = run / (n - 1);
  const uL0 = u1 - dir * landing; // the landing's near edge
  if (kind === 'stone') {
    for (let i = 0; i < n - 1; i++) {
      const ua = u0 + dir * i * tread, ub = ua + dir * tread;
      p.cube(M.rubble, Math.min(ua, ub), -0.1, 0, Math.max(ua, ub) + (dir > 0 ? 0.01 : -0.01) * 0, (i + 1) * rise, width, rng ? rng.float(-0.04, 0.04) : 0);
      p.cube(M.stone, Math.min(ua, ub) - 0.01, (i + 1) * rise - 0.06, -0.005, Math.max(ua, ub) + 0.01, (i + 1) * rise + 0.01, width + 0.03, rng ? rng.float(0.0, 0.08) : 0.04);
    }
    p.cube(M.rubble, Math.min(uL0, u1), -0.1, 0, Math.max(uL0, u1), y1, width, -0.02);
    p.cube(M.stone, Math.min(uL0, u1) - 0.02, y1 - 0.07, -0.005, Math.max(uL0, u1) + 0.02, y1 + 0.02, width + 0.04, 0.06);
    // a low parapet on the open side
    p.beam(M.stone, [u0, 0.42, width - 0.06], [uL0, y1 + 0.42, width - 0.06], 0.12, 0.14, 0.02);
    p.cube(M.stone, Math.min(uL0, u1), y1, width - 0.12, Math.max(uL0, u1), y1 + 0.42, width, 0.02);
  } else {
    // iron: a stringer on each side, treads, a post at each end and a hand rail
    for (const zz of [0.04, width - 0.04]) p.beam(M.iron, [u0, -0.02, zz], [uL0, y1 - 0.08, zz], 0.06, 0.2, 0.0);
    for (let i = 0; i < n - 1; i++) {
      const uc = u0 + dir * (i + 0.5) * tread;
      p.cube(M.planks, uc - tread * 0.48, (i + 1) * rise - 0.05, 0.02, uc + tread * 0.48, (i + 1) * rise, width - 0.02, rng ? rng.float(-0.04, 0.04) : 0);
    }
    p.cube(M.iron, Math.min(uL0, u1), y1 - 0.08, 0, Math.max(uL0, u1), y1, width, 0.02, 0.3);
    p.cube(M.planks, Math.min(uL0, u1) + 0.02, y1 - 0.01, 0.02, Math.max(uL0, u1) - 0.02, y1 + 0.01, width - 0.02, -0.03);
    // the landing's legs and braces
    for (const uu of [uL0, u1 - dir * 0.05]) {
      p.cube(M.iron, uu - 0.035, 0, width - 0.08, uu + 0.035, y1 - 0.08, width - 0.01, -0.02);
    }
    p.beam(M.iron, [uL0, 0.2, width - 0.05], [u1 - dir * 0.05, y1 - 0.2, width - 0.05], 0.05, 0.05, -0.04);
    // hand rail up the stair and round the landing
    p.beam(M.iron, [u0, 0.95, width - 0.03], [uL0, y1 + 0.95, width - 0.03], 0.06, 0.06, 0.06);
    p.beam(M.iron, [uL0, y1 + 0.95, width - 0.03], [u1, y1 + 0.95, width - 0.03], 0.06, 0.06, 0.06);
    const nb = Math.max(2, Math.round(Math.abs(u1 - u0) / 0.45));
    for (let i = 0; i <= nb; i++) {
      const t = i / nb;
      const uu = u0 + (u1 - u0) * t;
      const yy = Math.min(y1, ((Math.abs(uu - u0)) / Math.max(0.01, run)) * y1);
      p.cube(M.iron, uu - 0.022, yy, width - 0.05, uu + 0.022, yy + 0.95, width - 0.01, 0.02);
    }
  }
  return { landing: { u: (uL0 + u1) / 2, y: y1, z: width / 2, w: landing }, foot: { x0: Math.min(u0, u1), x1: Math.max(u0, u1), z0: 0, z1: width } };
}
