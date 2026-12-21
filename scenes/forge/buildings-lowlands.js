import * as THREE from 'three';
import { makeMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { vary, cyl, cone, boxC } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import { DEG, gableRoof, gableEnd, quoins, townWindow, townDoor, pipe, soot, roofSoot } from './buildings-kit.js';

// The Lowlands' buildings (DESIGN section 12; notes in docs/forge/buildings.md "The Lowlands"), on the plan's
// LOWLAND_LOTS: the harbour warehouse (black basalt and riveted iron, a gable to the quays with big plank doors, a
// loft door and a hoist beam over them), the little lighthouse on the river mouth's north point (a stout tapering
// basalt tower, a gallery with an iron rail, an iron lantern room with a cold lamp the eggs builder relights) and the
// woodcutter's hut in the Ashwood, gone quiet (plank walls on a stone base, a steep tile roof, a cold stone chimney,
// dark windows). Same kit and rules as the town: buildings-kit.js parts, the collector C, local frames with the
// origin at the lot's centre on its pad and +z the front.

let lampMat = null;
/** the lighthouse's lamp: dark brass glass when cold, a hot white-gold when lit (its strength set by setLit) */
function lighthouseLamp() {
  if (lampMat) return lampMat;
  defineRamp('fbld.lamp', ['#2a1d14', '#3d2a18', '#5a3d1e', '#7d5726', '#a6762f', '#d09a3e', '#f0c868']);
  lampMat = makeMaterial({ ramp: 'fbld.lamp', grain: 0.12, emissive: [1.7, 1.15, 0.55], emissiveDay: 0, emissiveNight: 0, glow: 0, snow: 0, wet: 0, sunK: 0.4, skyK: 0.35, speckle: 0.2, outline: 0.4 });
  return lampMat;
}

// ---------------------------------------------------------------------------------------------
// the harbour warehouse

export function buildWarehouse(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'warehouse';
  const HW = lot.w / 2, HD = lot.d / 2; // 5 x 3
  const FOOT = 0.3, TOP = 5.0;
  C.begin(name);
  // ---- the plinth and the body: basalt ashlar, brick quoins, a brick string course, a sooty iron-banded base ----
  const base = Math.min(p.ground(-HW, -HD), p.ground(HW, -HD), p.ground(-HW, HD), p.ground(HW, HD), 0) - 0.5;
  p.cube(M.rubble, -HW - 0.12, base, -HD - 0.12, HW + 0.12, FOOT, HD + 0.12, -0.03);
  p.cube(M.stone, -HW - 0.15, FOOT - 0.07, -HD - 0.15, HW + 0.15, FOOT, HD + 0.15, 0.04);
  p.cube(M.basalt, -HW, FOOT, -HD, HW, TOP, HD, 0.0);
  p.cube(M.brick, -HW - 0.05, 2.9, -HD - 0.05, HW + 0.05, 3.08, HD + 0.05, 0.03);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) quoins(p, M.brick, { x: sx * HW, z: sz * HD, sx, sz, y0: FOOT, y1: TOP, rng });
  // ---- the roof: iron, the gable to the quays (ridge along z), 34 degrees ----
  const thick = 0.18, pitch = 34 * DEG, t = Math.tan(pitch);
  const RH = HD + 0.35, RD = HW + 0.35;
  const yE = TOP + 0.05 + thick - t * (RD - HW);
  p.push(0, 0, 0, Math.PI / 2);
  const roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: 'iron', thick, rng, blend: 0.2 });
  C.ridge(p, roof.ridgeA, roof.ridgeB);
  C.eaves(p, roof.R, thick);
  p.pop();
  const roofAt = (x, z) => roof.R.f(-z, x);
  const apex = TOP + 0.05 + t * HW;
  // the gables: basalt carried up, a round vent light in the back one
  for (const [zz, ry, side] of [[HD, 0, 'front'], [-HD, Math.PI, 'back']]) {
    p.push(0, 0, zz, ry);
    C.wall(`${side}G`);
    gableEnd(p, M.basalt, { ...roof.R, hd: RD, yE }, HW, TOP - 0.02, thick, 0.16, 0.0);
    if (side === 'back') townWindow(p, M, C, { u: 0, y0: TOP + 0.55, w: 0.7, h: 0.7, kind: 'round', panes: [2, 2], rng, building: name, light: 'cream', tag: 'attic' });
    p.pop();
  }
  // ---- the front: the big plank doors under a brick arch, a loft door over them, the hoist beam at the apex ----
  p.push(0, 0, HD, 0);
  C.wall('front0');
  townDoor(p, M, C, { u: 0, y0: FOOT, w: 3.0, h: 3.0, kind: 'arch', rng, step: false, building: name, studs: true, hingeSide: -1 });
  // the two leaves' meeting stile and a drop bar across them
  p.cube(M.iron, -0.04, FOOT + 0.05, 0.066, 0.04, FOOT + 2.95, 0.085, -0.02);
  p.cube(M.iron, -0.9, FOOT + 1.45, 0.07, 0.9, FOOT + 1.55, 0.1, 0.02, 0.4);
  for (const sx of [-1, 1]) p.cube(M.iron, sx * 0.95 - 0.05, FOOT + 1.4, 0.06, sx * 0.95 + 0.05, FOOT + 1.6, 0.12, 0.02);
  C.door(p, name, 0, FOOT, 0.6, { w: 3.0, h: 3.0 });
  // a sill of worn stone across the doorway (walkable) and cart ruts' wear: a pale threshold
  p.cube(M.stone, -1.7, FOOT - 0.08, -0.02, 1.7, FOOT + 0.02, 0.42, 0.06);
  C.surfaceRect(p, { x0: -1.7, x1: 1.7, z0: 0, z1: 0.42, y: FOOT + 0.02 });
  C.wall('front1');
  townDoor(p, M, C, { u: 0, y0: TOP - 0.55, w: 1.2, h: 1.25, kind: 'frame', rng, step: false, building: name, hingeSide: 1 });
  p.cube(M.planks, -0.62, TOP - 0.62, 0.0, 0.62, TOP - 0.52, 0.34, -0.04);
  // the hoist beam out of the gable over the loft door: a pulley, a chain and a hook (the props hang a load on none)
  const hy = apex - 0.55;
  p.cube(M.timber, -0.12, hy - 0.12, -0.3, 0.12, hy + 0.12, 1.35, -0.03);
  p.cube(M.iron, -0.14, hy - 0.14, 1.1, 0.14, hy + 0.14, 1.16, 0.02);
  p.add(vary(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 10).rotateZ(Math.PI / 2), 0.02), M.iron, 0, hy - 0.26, 1.2);
  p.cube(M.iron, -0.025, hy - 0.26, 1.18, 0.025, hy - 0.04, 1.22, 0.0);
  for (let i = 0; i < 9; i++) {
    const y = hy - 0.4 - i * 0.16;
    p.add(vary(new THREE.TorusGeometry(0.045, 0.016, 3, 6).scale(1, 1.5, 1), i % 3 ? 0 : -0.1), M.iron, 0, y, 1.21, i % 2 ? Math.PI / 2 : 0);
  }
  const hookY = hy - 0.4 - 9 * 0.16;
  p.add(vary(new THREE.TorusGeometry(0.09, 0.025, 3, 8, Math.PI * 1.4).rotateZ(Math.PI * 0.8), 0.02), M.iron, 0, hookY - 0.06, 1.21, Math.PI / 2);
  C.hook(p, 'warehouseHoist', 0, hookY - 0.12, 1.21, { building: name, beam: [0, hy + 0.12, 1.3] });
  C.perch(p, [0, hy + 0.14, 1.25]);
  // small windows either side of the doors, high, with iron bars; a lamp's light at the door
  for (const s of [-1, 1]) townWindow(p, M, C, { u: s * 3.3, y0: 2.0, w: 0.62, h: 0.82, kind: 'arch', panes: [2, 3], rng, building: name, light: 'cream', shutters: s > 0, sootK: 0.3 });
  C.light(p, 0, FOOT + 3.4, 0.7, { radius: 4.4, intensity: 1.8, faces: ['front0', 'front1'] });
  p.pop();
  // ---- the sides and the back: small barred windows high up, a wall stovepipe on the east side ----
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    C.wall(sx > 0 ? 'right0' : 'left0');
    for (const u of [-1.6, 1.6]) townWindow(p, M, C, { u, y0: 2.2, w: 0.55, h: 0.7, kind: 'arch', panes: [2, 2], rng, building: name, light: rng.next() < 0.5 ? 'cream' : 'amber', sootK: rng.next() < 0.4 ? 0.5 : 0 });
    p.pop();
  }
  {
    const px = HW + 0.32, pz = -1.0;
    const top = roofAt(HW, pz) + 1.1;
    pipe(p, M, C, { x: px, z: pz, y0: 1.6, top, r: 0.09, hat: 'cowl', rng, building: name, ry: 1.1 });
    p.push(HW, 0, 0, Math.PI / 2);
    p.beam(M.iron, [1.0, 1.65, 0.0], [1.0, 1.65, 0.32], 0.18, 0.18, 0.02);
    soot(p, M, { u: 1.0, y: 1.9, w: 0.5, hgt: 1.4, rng });
    p.pop();
    roofSoot(p, M, roofAt, { x: HW - 0.35, z: pz, r: 0.36, seed: seed + 3, bounds: [-HW - 0.3, HW + 0.3, -HD - 0.3, HD + 0.3] });
  }
  p.push(0, 0, -HD, Math.PI);
  C.wall('back0');
  for (const u of [-2.6, 0, 2.6]) townWindow(p, M, C, { u, y0: 2.2, w: 0.55, h: 0.7, kind: 'arch', panes: [2, 2], rng, building: name, light: 'cream' });
  p.pop();
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: FOOT, eaveY: TOP, ridgeY: roof.top });
  C.collider(p, { x: 0, z: 0, hw: HW + 0.14, hd: HD + 0.14 });
  C.pool(p, { x: 0, z: 0, rx: HW + 0.6, rz: HD + 0.6, box: true, lean: 0.3 });
  return { hook: hookY };
}

// ---------------------------------------------------------------------------------------------
// the lighthouse

/**
 * A stout tapering tower of basalt rubble (about 6.6 m) on a square plinth, two brick bands, a door at its foot with
 * a stone step, slit windows up the shaft, a corbelled gallery with an iron rail, the lantern room (an iron octagon of
 * mullions round glass) with the lamp at 7.5 m (the plan's lighthouseLamp), an iron cap with a vent ball. Returns the
 * lamp's frame point and its own material (the module lights it).
 */
export function buildLighthouse(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'lighthouse';
  C.begin(name);
  const LAMP = 7.5, R0 = 1.62, R1 = 1.12, TOP = 6.55;
  const rAt = (y) => R0 + (R1 - R0) * Math.min(1, Math.max(0, y / TOP));
  const base = Math.min(p.ground(-1.9, -1.9), p.ground(1.9, -1.9), p.ground(-1.9, 1.9), p.ground(1.9, 1.9), 0) - 0.5;
  // the plinth: a square of dressed stone, stepped
  p.cube(M.rubble, -1.95, base, -1.95, 1.95, 0.32, 1.95, -0.04);
  p.cube(M.stone, -2.0, 0.25, -2.0, 2.0, 0.36, 2.0, 0.05);
  C.surfaceRect(p, { x0: -2.0, x1: 2.0, z0: -2.0, z1: 2.0, y: 0.36 });
  // the shaft: a tapering drum of rubble in short lifts (so the taper reads in steps of coursing)
  const lifts = 6;
  for (let i = 0; i < lifts; i++) {
    const y0 = 0.36 + ((TOP - 0.36) * i) / lifts, y1 = 0.36 + ((TOP - 0.36) * (i + 1)) / lifts;
    p.add(vary(new THREE.CylinderGeometry(rAt(y1), rAt(y0), y1 - y0, 14, 1), rng.float(-0.04, 0.03)), M.rubble, 0, (y0 + y1) / 2, 0);
  }
  for (const y of [2.3, 4.5]) p.add(vary(new THREE.CylinderGeometry(rAt(y) + 0.06, rAt(y) + 0.06, 0.18, 14, 1), 0.02), M.brick, 0, y, 0);
  // soot and salt streaks down the leeward side (darker rubble strips)
  for (let k = 0; k < 4; k++) {
    const a = -0.9 + k * 0.45 + rng.float(-0.1, 0.1);
    const y0 = rng.float(3.2, 5.6), h = rng.float(1.0, 2.4);
    const r = rAt(y0 - h / 2) + 0.012;
    p.add(vary(boxC(0.22, h, 0.03), -0.25), M.rubble, Math.sin(a) * r, y0 - h / 2, Math.cos(a) * r, a);
  }
  // the door at the foot (front, +z), in a stone surround standing proud of the drum
  p.cube(M.stone, -0.72, 0.36, R0 - 0.35, 0.72, 2.55, R0 + 0.2, 0.04);
  p.push(0, 0, R0 + 0.2, 0);
  C.wall('front0');
  townDoor(p, M, C, { u: 0, y0: 0.36, w: 0.86, h: 1.85, kind: 'arch', rng, step: true, building: name, studs: true });
  C.door(p, name, 0, 0.36, 0.55, { w: 0.86, h: 1.85 });
  p.pop();
  // slit windows up the shaft, turning round it (the stair inside)
  for (const [a, y] of [[0.9, 2.8], [-0.6, 4.0], [2.4, 5.0], [0.2, 5.6]]) {
    const r = rAt(y + 0.3);
    p.push(Math.sin(a) * r, 0, Math.cos(a) * r, a);
    C.wall(`slit${a}`);
    townWindow(p, M, C, { u: 0, y0: y, w: 0.3, h: 0.62, kind: 'round', panes: [1, 2], rng, building: name, light: 'amber', sill: true });
    p.pop();
  }
  // ---- the gallery: corbels, a stone deck, an iron rail round it ----
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    p.add(vary(boxC(0.22, 0.3, 0.34), -0.02), M.stone, Math.sin(a) * (R1 + 0.12), TOP - 0.16, Math.cos(a) * (R1 + 0.12), a);
  }
  p.add(vary(new THREE.CylinderGeometry(R1 + 0.42, R1 + 0.32, 0.18, 16, 1), 0.06), M.stone, 0, TOP + 0.08, 0);
  const GR = R1 + 0.36;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    p.cube(M.iron, Math.sin(a) * GR - 0.025, TOP + 0.17, Math.cos(a) * GR - 0.025, Math.sin(a) * GR + 0.025, TOP + 1.05, Math.cos(a) * GR + 0.025, 0.02);
  }
  p.add(vary(new THREE.TorusGeometry(GR, 0.035, 4, 24).rotateX(Math.PI / 2), 0.04), M.iron, 0, TOP + 1.05, 0);
  p.add(vary(new THREE.TorusGeometry(GR, 0.022, 3, 24).rotateX(Math.PI / 2), -0.02), M.iron, 0, TOP + 0.62, 0);
  C.rail(p, { a: [-GR, TOP + 1.05, 0], b: [GR, TOP + 1.05, 0] });
  // ---- the lantern room: a low iron base, eight mullions, the glass, the lamp ----
  const LR = 0.86, LB = TOP + 0.26, LT = LAMP + 0.85;
  p.add(vary(new THREE.CylinderGeometry(LR + 0.04, LR + 0.08, 0.55, 8, 1), -0.04), M.ironRoof, 0, LB + 0.27, 0, Math.PI / 8);
  p.add(new THREE.CylinderGeometry(LR - 0.02, LR - 0.02, LT - LB - 0.55, 8, 1, true), M.glass, 0, (LB + 0.55 + LT) / 2, 0, Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    p.cube(M.iron, Math.sin(a) * LR - 0.04, LB + 0.5, Math.cos(a) * LR - 0.04, Math.sin(a) * LR + 0.04, LT, Math.cos(a) * LR + 0.04, 0.03);
  }
  p.add(vary(new THREE.TorusGeometry(LR, 0.04, 3, 8).rotateX(Math.PI / 2), 0.04), M.iron, 0, LB + 0.55, 0, Math.PI / 8);
  p.add(vary(new THREE.TorusGeometry(LR, 0.05, 3, 8).rotateX(Math.PI / 2), 0.02), M.iron, 0, LT, 0, Math.PI / 8);
  // the lamp: a brass stand and its lens (its own material: dark brass glass when cold)
  const lamp = lighthouseLamp();
  p.add(vary(cyl(0.08, 0.12, LAMP - 0.3 - (LB + 0.55), 8), 0.02), M.brass, 0, LB + 0.55, 0);
  p.add(new THREE.CylinderGeometry(0.3, 0.26, 0.5, 10, 1), lamp, 0, LAMP, 0);
  p.add(new THREE.CylinderGeometry(0.2, 0.3, 0.12, 10, 1), M.brass, 0, LAMP + 0.31, 0);
  p.add(new THREE.CylinderGeometry(0.26, 0.18, 0.1, 10, 1), M.brass, 0, LAMP - 0.3, 0);
  // ---- the cap: an iron roof of eight facets, a vent ball, a spike ----
  p.add(vary(new THREE.ConeGeometry(LR + 0.2, 0.7, 8, 1), 0.03), M.ironRoof, 0, LT + 0.38, 0, Math.PI / 8);
  p.add(vary(new THREE.SphereGeometry(0.16, 8, 6), 0.04), M.iron, 0, LT + 0.82, 0);
  p.add(vary(cyl(0.025, 0.025, 0.5, 6), 0.02), M.iron, 0, LT + 0.9, 0);
  C.perch(p, [0, LT + 1.42, 0]);
  C.hook(p, 'lighthouseLamp', 0, LAMP, 0, { building: name, r: 0.3, gallery: TOP + 0.17, galleryR: GR });
  C.light(p, 0, 2.4, R0 + 0.7, { radius: 3.6, intensity: 1.4, faces: ['front0'] });
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: 0.36, eaveY: LT, ridgeY: LT + 0.8 });
  C.collider(p, { x: 0, z: 0, r: R0 + 0.1 });
  C.pool(p, { x: 0, z: 0, rx: 2.2, rz: 2.2, lean: 0.3 });
  return { lamp, lampY: LAMP };
}

// ---------------------------------------------------------------------------------------------
// the woodcutter's hut (gone quiet)

/**
 * A small plank hut on a rubble base under a steep tile roof (ridge along x), a cold rubble chimney on its east gable
 * (no ember, no smoke: nobody lives here now), a plank door with a latch, two small windows (dark: the module keeps
 * them so unless the story lights them), a lean-to woodstore roof on the west side (the props stack the logs).
 */
export function buildHut(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'woodcutter';
  C.begin(name);
  const HW = 2.1, HD = 1.6;
  const FOOT = 0.4, TOP = 2.55;
  const base = Math.min(p.ground(-HW, -HD), p.ground(HW, -HD), p.ground(-HW, HD), p.ground(HW, HD), 0) - 0.4;
  p.cube(M.rubble, -HW - 0.1, base, -HD - 0.1, HW + 0.1, FOOT, HD + 0.1, -0.02);
  // plank walls (horizontal boards) between dark corner posts and a sill beam
  p.cube(M.planks, -HW, FOOT, -HD, HW, TOP, HD, -0.02);
  p.cube(M.timber, -HW - 0.05, FOOT - 0.02, -HD - 0.05, HW + 0.05, FOOT + 0.12, HD + 0.05, -0.04);
  p.cube(M.timber, -HW - 0.05, TOP - 0.12, -HD - 0.05, HW + 0.05, TOP + 0.02, HD + 0.05, -0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cube(M.timber, sx * HW - 0.08, FOOT, sz * HD - 0.08, sx * HW + 0.08, TOP, sz * HD + 0.08, -0.04);
  // the roof: tiles, steep, ridge along x, a sag in the middle (one pitch's tiles slipped: a few missing as dark gaps)
  const thick = 0.14, pitch = 52 * DEG, t = Math.tan(pitch);
  const RH = HW + 0.35, RD = HD + 0.38;
  const yE = TOP + 0.05 + thick - t * (RD - HD);
  const roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: 'tiles', thick, rng });
  C.ridge(p, roof.ridgeA, roof.ridgeB);
  C.eaves(p, roof.R, thick);
  for (let k = 0; k < 5; k++) {
    const x = rng.float(-RH + 0.4, RH - 0.4), zz = rng.float(0.5, RD - 0.4);
    const y = roof.R.f(x, zz) + 0.012;
    p.add(boxC(0.3, 0.02, 0.2), M.soot, x, y, zz, 0, pitch);
  }
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    gableEnd(p, M.planks, roof.R, HD, TOP - 0.02, thick, 0.12, -0.02);
    p.pop();
  }
  // the door (front, +z) and a window beside it; a window on the back
  p.push(0, 0, HD, 0);
  C.wall('front0');
  townDoor(p, M, C, { u: -0.55, y0: FOOT, w: 0.82, h: 1.8, kind: 'frame', rng, step: true, building: name, hingeSide: 1 });
  C.door(p, name, -0.55, FOOT, 0.5, { w: 0.82, h: 1.8 });
  townWindow(p, M, C, { u: 1.15, y0: FOOT + 0.95, w: 0.55, h: 0.55, kind: 'frame', panes: [2, 2], rng, building: name, light: 'amber', shutters: true });
  p.pop();
  p.push(0, 0, -HD, Math.PI);
  C.wall('back0');
  townWindow(p, M, C, { u: 0.4, y0: FOOT + 0.95, w: 0.5, h: 0.5, kind: 'frame', panes: [2, 2], rng, building: name, light: 'amber' });
  p.pop();
  // the cold chimney on the east gable: rubble, a stone cap, one clay pot, a skin of ash on its top (no ember)
  {
    const x = HW + 0.3, z = -0.2, top = roof.R.yR + 0.7;
    p.cube(M.rubble, x - 0.32, base + 0.2, z - 0.38, x + 0.32, top - 0.15, z + 0.38, -0.03);
    p.cube(M.stone, x - 0.38, top - 0.15, z - 0.44, x + 0.38, top, z + 0.44, 0.06);
    p.add(vary(cyl(0.12, 0.14, 0.34, 8), -0.04), M.clay, x, top, z);
    p.add(vary(cyl(0.1, 0.1, 0.02, 8), 0.1), M.stone, x, top + 0.33, z);
    C.collider(p, { x, z, hw: 0.36, hd: 0.42 });
  }
  // the woodstore: a lean-to roof of planks on two posts against the west wall
  {
    const x0 = -HW - 1.2, y1 = TOP - 0.2, y0 = 1.75;
    for (const z of [-HD + 0.15, HD - 0.15]) p.cube(M.timber, x0 - 0.06, base + 0.3, z - 0.06, x0 + 0.06, y0, z + 0.06, -0.03);
    const len = Math.hypot(HW - (-x0) + 0.15, y1 - y0);
    const ang = Math.atan2(y1 - y0, -HW - x0);
    for (let k = 0; k < 7; k++) {
      const z = -HD + 0.05 + ((2 * HD - 0.1) * (k + 0.5)) / 7;
      p.add(vary(boxC(len + 0.3, 0.04, (2 * HD - 0.1) / 7 - 0.02), rng.float(-0.08, 0.04)), M.planks, (x0 - HW) / 2, (y0 + y1) / 2 + 0.05, z, 0, 0, ang);
    }
    C.hook(p, 'woodstore', x0 + 0.6, 0, 0, { building: name, w: 2 * HD - 0.4, d: 1.0 });
  }
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: FOOT, eaveY: TOP, ridgeY: roof.top });
  C.collider(p, { x: 0, z: 0, hw: HW + 0.12, hd: HD + 0.12 });
  C.pool(p, { x: 0, z: 0, rx: HW + 0.5, rz: HD + 0.5, box: true, lean: 0.25 });
  void cone;
}
