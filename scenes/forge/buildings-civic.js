import * as THREE from 'three';
import { vary, cyl, cone, boxC } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import * as L from './layout.js';
import {
  DEG, wallAt, gableRoof, gableEnd, quoins, townWindow, townDoor, stack, pipe, soot, brickArch, plant, windowBox, roofSoot,
} from './buildings-kit.js';
import { frameWall } from './buildings-houses.js';

// The town's bigger buildings (DESIGN section 5): the guildhall on the Lantern Row (the biggest: a long hall under a
// steep tile roof, a central cross gable over the great door with a round rose window of amber glass lit from inside at
// night, a louvred cupola, carved eave brackets where the lantern moths sleep), the Bellows Works' tall shed (forge 2's
// building: an open front and a clear bay for the forges builder's giant bellows and hearth, a raised louvred ridge
// for the smoke, a tall brick stack at the back), the steam baths' hut at the Quench Pools (its open doorway is the
// skeleton's sauna spot, steam rolling out of it) and the cart station's canopy over the rails' lower end.
//
// Local frames: origin at the site's centre on its pad, +z the front.

// ---------------------------------------------------------------------------------------------
// the guildhall

export function buildGuildhall(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'guildhall';
  const HW = lot.w / 2, HD = lot.d / 2; // 5 x 3.5
  const FOOT = 0.45, Y1 = 4.0, TOP = 7.0;
  const FX = 2.4, FZ = HD + 0.24, FTOP = 7.6; // the frontispiece: half width, its front, its eave
  C.begin(name);

  // ---- plinth, steps -------------------------------------------------------------------------------
  const base = Math.min(p.ground(-HW, -HD), p.ground(HW, -HD), p.ground(-HW, HD), p.ground(HW, HD), 0) - 0.6;
  p.cube(M.rubble, -HW - 0.1, base, -HD - 0.1, HW + 0.1, FOOT - 0.07, HD + 0.1, -0.03);
  p.cube(M.rubble, -FX - 0.1, base, HD, FX + 0.1, FOOT - 0.07, FZ + 0.1, -0.03);
  p.cube(M.stone, -HW - 0.13, FOOT - 0.08, -HD - 0.13, HW + 0.13, FOOT, HD + 0.13, 0.05);
  p.cube(M.stone, -FX - 0.13, FOOT - 0.08, HD, FX + 0.13, FOOT, FZ + 0.13, 0.05);
  // two broad steps up to the great door
  const steps = [[FOOT * 0.66, FZ + 0.13, FZ + 0.43], [FOOT * 0.33, FZ + 0.43, FZ + 0.73]];
  for (const [y, z0, z1] of steps) p.cube(M.stone, -1.45, base + 0.4, z0, 1.45, y, z1, rng.float(0.0, 0.08));
  C.surfaceRect(p, { x0: -1.45, x1: 1.45, z0: FZ + 0.13, z1: FZ + 0.43, y: FOOT * 0.66 });
  C.surfaceRect(p, { x0: -1.45, x1: 1.45, z0: FZ + 0.43, z1: FZ + 0.73, y: FOOT * 0.33 });

  // ---- the hall's body: basalt, a string course, brick pilasters ----------------------------------------
  p.cube(M.basalt, -HW, FOOT, -HD, HW, TOP, HD, 0.0);
  p.cube(M.basalt, -FX, FOOT, HD - 0.02, FX, FTOP, FZ, 0.02);
  p.cube(M.brick, -HW - 0.06, Y1 - 0.1, -HD - 0.06, HW + 0.06, Y1 + 0.1, HD + 0.06, 0.04);
  p.cube(M.brick, -FX - 0.06, Y1 - 0.1, HD, FX + 0.06, Y1 + 0.1, FZ + 0.06, 0.04);
  // pilasters: the corners, the frontispiece's edges, the middles of the long sides and back
  const pil = (x, z, nx, nz, y0, y1, wdt = 0.46) => {
    // a strip of brick, proud of the wall, on a face whose normal is (nx, nz)
    const hx = nx ? 0.09 : wdt / 2, hz = nz ? 0.09 : wdt / 2;
    p.cube(M.brick, x - hx + nx * 0.05, y0, z - hz + nz * 0.05, x + hx + nx * 0.05, y1, z + hz + nz * 0.05, rng.float(-0.03, 0.03));
  };
  for (const sx of [-1, 1]) {
    pil(sx * (HW - 0.23), HD, 0, 1, FOOT, TOP - 0.1);
    pil(sx * (HW - 0.23), -HD, 0, -1, FOOT, TOP - 0.1);
    pil(sx * HW, HD - 0.23, sx, 0, FOOT, TOP - 0.1);
    pil(sx * HW, -HD + 0.23, sx, 0, FOOT, TOP - 0.1);
    pil(sx * (FX - 0.22), FZ, 0, 1, FOOT, FTOP - 0.1);
    pil(sx * FX, HD + 0.2, sx, 0, FOOT, FTOP - 0.1, 0.32);
  }
  pil(0, -HD, 0, -1, FOOT, TOP - 0.1, 0.4);

  // ---- the front: the great door, windows each side, a pair over the door ------------------------------
  p.push(0, 0, FZ, 0);
  C.wall('front0');
  const door = townDoor(p, M, C, { u: 0, y0: FOOT, w: 1.6, h: 2.5, kind: 'arch', rng, fanlight: true, step: false, building: name, studs: true, light: 'amber' });
  C.door(p, name, 0, FOOT, 0.85, { w: 1.6, h: 2.5 });
  // the leaves' meeting line and a second ring pull
  p.cube(M.iron, -0.025, FOOT + 0.05, 0.065, 0.025, FOOT + 2.45, 0.08, -0.02);
  C.wall('front1');
  for (const u of [-0.8, 0.8]) townWindow(p, M, C, { u, y0: Y1 + 0.55, w: 0.62, h: 1.45, kind: 'arch', panes: [2, 3], rng, building: name, light: 'amber', curtains: true });
  p.pop();
  for (const s of [-1, 1]) {
    p.push(0, 0, HD, 0);
    C.wall('front0');
    townWindow(p, M, C, { u: s * 3.7, y0: FOOT + 1.0, w: 1.0, h: 1.9, kind: 'arch', panes: [2, 3], rng, building: name, light: 'cream', box: false, sootK: 0 });
    C.wall('front1');
    townWindow(p, M, C, { u: s * 3.7, y0: Y1 + 0.55, w: 0.95, h: 1.55, kind: 'arch', panes: [2, 3], rng, building: name, light: s > 0 ? 'amber' : 'cream', box: true, curtains: true });
    p.pop();
  }
  // ---- the sides and the back -----------------------------------------------------------------------
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    for (const [i, y0, h] of [[0, FOOT + 1.0, 1.7], [1, Y1 + 0.55, 1.45]]) {
      C.wall(`${sx > 0 ? 'right' : 'left'}${i}`);
      // (the stacks stand on the walls' back halves, at z -1.6)
      for (const u of sx > 0 ? [-1.85, 0.05] : [1.85, -0.05]) {
        townWindow(p, M, C, { u, y0, w: 0.82, h, kind: 'arch', panes: [2, 3], rng, building: name, light: rng.next() < 0.5 ? 'cream' : 'amber', sootK: rng.next() < 0.3 ? 0.6 : 0 });
      }
    }
    p.pop();
  }
  p.push(0, 0, -HD, Math.PI);
  for (const [i, y0, h] of [[0, FOOT + 1.0, 1.6], [1, Y1 + 0.55, 1.4]]) {
    C.wall(`back${i}`);
    for (const u of [-3.1, -1.2, 1.2, 3.1]) townWindow(p, M, C, { u, y0, w: 0.72, h, kind: 'arch', panes: [2, 3], rng, building: name, light: rng.next() < 0.6 ? 'cream' : 'fire', sootK: rng.next() < 0.25 ? 0.5 : 0 });
  }
  p.pop();

  // ---- the main roof (ridge along x), eave brackets, the moths' eaves ----------------------------------------
  const thick = 0.2, pitch = 53 * DEG, t = Math.tan(pitch);
  const RD = HD + 0.5, RH = HW + 0.42;
  const yE = TOP + 0.05 + thick - t * (RD - HD);
  // the wall plate
  p.cube(M.timber, -HW - 0.05, TOP - 0.16, -HD - 0.05, HW + 0.05, TOP + 0.05, HD + 0.05, -0.02);
  // half hipped (look round 1, B2: from az 30 to 45 the great anvil's sightline crosses the roof's east end; the half
  // hips take the ridge's ends down about 0.7 m there, and with the east stack lower and the cupola west of the cross
  // gable the anvil and the ghost's spot clear the roofline in the finale's close)
  const yR0 = yE + t * RD;
  const roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: 'tiles', thick, rng, jerkin: { y: yR0 - 1.75, pitch: 58 * DEG } });
  C.ridge(p, roof.ridgeA, roof.ridgeB);
  C.eaves(p, roof.R, thick);
  // carved brackets under both eaves (rafter feet on a curved bracket), the moths sleep between the back ones
  const moth = [];
  for (const sz of [-1, 1]) {
    const n = 15;
    for (let k = 0; k <= n; k++) {
      const x = -HW + 0.2 + ((2 * HW - 0.4) * k) / n;
      if (sz > 0 && Math.abs(x) < FX + 0.2) continue;
      // the rafter's foot under the slab (the slab's underside falls t per metre out from the wall plate), and a
      // curved bracket under it back to the wall
      const under = (zo) => TOP + 0.05 - t * zo - 0.05;
      p.beam(M.timber, [x, under(0) - 0.06, sz * (HD - 0.05)], [x, under(0.44) - 0.06, sz * (HD + 0.44)], 0.12, 0.13, 0.0);
      p.beam(M.timber, [x, TOP - 0.85, sz * HD], [x, under(0.3) - 0.12, sz * (HD + 0.3)], 0.1, 0.11, -0.04);
      if (sz < 0 && k < n) moth.push([x + (2 * HW - 0.4) / n / 2, under(0.24) - 0.16, -HD - 0.24]);
    }
  }
  // gable ends east and west (basalt), a small round light in each, a stack on each (the west one clear of the
  // front corner, where mural 5 stands)
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    C.wall(sx > 0 ? 'rightG' : 'leftG');
    gableEnd(p, M.basalt, roof.R, HD, TOP - 0.02, thick, 0.2, 0.0);
    townWindow(p, M, C, { u: sx > 0 ? -0.9 : 0.9, y0: TOP + 0.6, w: 0.6, h: 0.7, kind: 'round', panes: [2, 2], rng, building: name, light: 'cream', tag: 'attic' });
    p.pop();
  }
  // (the east stack stops lower: it stood in the great anvil's sightline from az 45, look round 1, B2)
  for (const sx of [-1, 1]) {
    const x = sx * (HW + 0.24), z = -1.6;
    const chimTop = roof.R.yR + (sx > 0 ? -0.35 : 1.05);
    p.cube(M.rubble, x - 0.3, FOOT - 0.4, z - 0.5, x + 0.3, FOOT + 1.0, z + 0.5, -0.02);
    stack(p, M, C, { x, z, y0: FOOT + 1.0, top: chimTop, w: 0.5, d: 0.9, pots: 2, rng, building: name });
    C.collider(p, { x, z, hw: 0.34, hd: 0.55 });
  }

  // ---- the cross gable over the door: the rose window ----------------------------------------------------
  {
    const cp = 58 * DEG, ct = Math.tan(cp);
    const cRD = FX + 0.34;
    const cyE = FTOP + 0.05 + thick - ct * (cRD - FX);
    const cyR = cyE + ct * cRD;
    // the length back to where its ridge meets the main slope
    const zMeet = Math.max(0, RD - (cyR - yE) / t);
    const front = FZ + 0.4;
    const cRH = (front - zMeet) / 2;
    p.cube(M.timber, -FX - 0.04, FTOP - 0.14, HD - 0.4, FX + 0.04, FTOP + 0.04, FZ + 0.04, -0.02);
    // its side walls carried up from the main eave to the cross eave
    for (const sx of [-1, 1]) p.cube(M.basalt, sx * FX - (sx > 0 ? 0.3 : 0), TOP - 0.2, zMeet, sx * FX + (sx < 0 ? 0.3 : 0), FTOP, FZ, 0.0);
    p.push(0, 0, (front + zMeet) / 2, Math.PI / 2);
    const cr = gableRoof(p, M, { hw: cRH, hd: cRD, yE: cyE, pitch: cp, kind: 'tiles', thick, rng });
    C.ridge(p, cr.ridgeA, cr.ridgeB);
    p.pop();
    p.push(0, 0, FZ, 0);
    C.wall('rose');
    gableEnd(p, M.basalt, cr.R, FX, FTOP - 0.02, thick, 0.2, 0.02);
    // the rose window: a ring of brick voussoirs, amber glass, a wheel of stone spokes and two rings, a boss
    const RY = FTOP + 1.25, RR = 1.08;
    const n = 18;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      p.add(vary(boxC(0.42, 0.26, 0.16), rng.float(-0.06, 0.05) + (k % 3 === 0 ? 0.05 : 0)), k % 3 === 0 ? M.stone : M.brick, Math.cos(a) * (RR + 0.13), RY + Math.sin(a) * (RR + 0.13), 0.1, 0, 0, a + Math.PI / 2);
    }
    p.add(new THREE.CircleGeometry(RR, 24), M.rose, 0, RY, 0.11);
    p.add(vary(new THREE.TorusGeometry(RR, 0.06, 4, 24), 0.04), M.stone, 0, RY, 0.14);
    p.add(vary(new THREE.TorusGeometry(RR * 0.56, 0.05, 4, 20), 0.04), M.stone, 0, RY, 0.15);
    p.add(vary(new THREE.TorusGeometry(RR * 0.26, 0.05, 4, 14), 0.06), M.stone, 0, RY, 0.16);
    p.add(vary(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10).rotateX(Math.PI / 2), 0.08), M.stone, 0, RY, 0.17);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const r0 = RR * 0.26, r1 = RR;
      p.add(vary(boxC(r1 - r0, 0.07, 0.07), 0.03), M.stone, Math.cos(a) * (r0 + r1) / 2, RY + Math.sin(a) * (r0 + r1) / 2, 0.15, 0, 0, a);
      // a short spoke between each pair in the outer ring
      const b = a + Math.PI / 8;
      p.add(vary(boxC(r1 - RR * 0.56, 0.05, 0.06), 0.02), M.stone, Math.cos(b) * (RR * 0.56 + r1) / 2, RY + Math.sin(b) * (RR * 0.56 + r1) / 2, 0.15, 0, 0, b);
    }
    C.rose(p, { x: 0, y: RY, z: 0.12, r: RR });
    C.light(p, 0, RY - 0.6, 1.0, { radius: 3.6, intensity: 1.5, color: '#ffae55', faces: ['rose'] });
    // a hood mould over the ring and a little stone sill under it
    p.cube(M.stone, -0.8, RY - RR - 0.36, 0.0, 0.8, RY - RR - 0.26, 0.24, 0.06);
    p.pop();
  }

  // ---- the cupola on the main ridge (west of the cross gable: east of it, its spire stood in the great anvil's
  // sightline from az 30 to 40, look round 1, B2): a louvred timber lantern under an iron spire ----
  {
    const cx = -2.75, y = roof.R.yR - 0.3;
    p.cube(M.timber, cx - 0.55, y - 0.4, -0.55, cx + 0.55, y + 0.95, 0.55, -0.02);
    for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      for (let i = 0; i < 4; i++) {
        const yy = y + 0.12 + i * 0.2;
        if (nz) p.cube(M.planks, cx - 0.45, yy, nz * 0.55 - 0.02, cx + 0.45, yy + 0.08, nz * 0.55 + nz * 0.06, -0.06);
        else p.cube(M.planks, cx + nx * 0.55 - 0.02 * nx, yy, -0.45, cx + nx * 0.55 + nx * 0.06, yy + 0.08, 0.45, -0.06);
      }
    }
    p.cube(M.timber, cx - 0.68, y + 0.92, -0.68, cx + 0.68, y + 1.04, 0.68, 0.02);
    const sp = new THREE.ConeGeometry(0.72, 1.3, 4, 1).rotateY(Math.PI / 4);
    p.add(vary(sp, 0.02, 0.3), M.ironRoof, cx, y + 1.04 + 0.65, 0);
    p.add(vary(cyl(0.03, 0.03, 0.55, 6), 0.02), M.iron, cx, y + 1.65, 0);
    p.add(vary(new THREE.SphereGeometry(0.08, 8, 6), 0.06), M.brass, cx, y + 2.05, 0);
    C.perch(p, [cx, y + 2.15, 0]);
  }

  // ---- night lights: the door, the east side ------------------------------------------------------------
  p.push(0, 0, FZ, 0);
  C.wall('front0');
  C.light(p, 0, FOOT + 1.4, 1.0, { radius: 4.6, intensity: 2.0, faces: ['front0'] });
  p.pop();
  p.push(HW, 0, 0, Math.PI / 2);
  C.wall('right0');
  C.light(p, 0, FOOT + 1.6, 0.6, { radius: 3.4, intensity: 1.4, faces: ['right0', 'right1'] });
  p.pop();

  C.hook(p, 'mothEaves', 0, TOP + 0.05 - t * 0.24 - 0.21, -HD - 0.24, { building: name, points: moth.map((q) => q.slice()) });
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: FOOT, eaveY: TOP, ridgeY: roof.top, front: FZ });
  C.collider(p, { x: 0, z: 0, hw: HW + 0.12, hd: HD + 0.12 });
  C.collider(p, { x: 0, z: (HD + FZ) / 2, hw: FX + 0.15, hd: (FZ - HD) / 2 });
  C.pool(p, { x: 0, z: 0.2, rx: HW + 0.6, rz: HD + 0.9, box: true, lean: 0.3 });
  return { moth, door };
}

// ---------------------------------------------------------------------------------------------
// the Bellows Works (forge 2's tall shed)

export function buildWorks(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'bellowsWorks';
  const HW = lot.w / 2, HD = lot.d / 2; // 4 x 3.2
  const LOW = 3.0, TOP = 6.0, T = 0.32; // the basalt base's top, the eave, the walls' thickness
  C.begin(name);
  const base = Math.min(p.ground(-HW, -HD), p.ground(HW, -HD), p.ground(-HW, HD), p.ground(HW, HD), 0) - 0.5;
  // ---- the walls: basalt below, a timber frame with brick nogging above. The back and the east side are closed (mural
  // 2 stands against the east wall); the west side is closed at the back and open from the middle to the front
  // corner over a knee wall, between posts under a lintel, so az 315 looks into the bay past the hearth ------------------
  const PW = 0.3, LY = 5.36; // the corner posts' size, the openings' top (right up under the wall plate)
  const ZF = HD - PW; // the corner posts' back face
  const SIDE = { [-1]: { closed: [-HD, -0.9], open: [-0.9, ZF] }, [1]: { closed: [-HD, ZF], open: null } };
  const solid = (x0, x1, z0, z1, top = TOP) => {
    p.cube(M.rubble, x0 - 0.06, base, z0 - 0.06, x1 + 0.06, 0.32, z1 + 0.06, -0.03);
    p.cube(M.basalt, x0, 0.3, z0, x1, Math.min(LOW, top), z1, rng.float(-0.03, 0.03));
    if (top > LOW) {
      p.cube(M.brick, x0, LOW, z0, x1, top, z1, 0.0);
      p.cube(M.brick, x0 - 0.05, LOW - 0.08, z0 - 0.05, x1 + 0.05, LOW + 0.1, z1 + 0.05, 0.04);
    }
  };
  solid(-HW, HW, -HD, -HD + T);
  for (const sx of [-1, 1]) {
    const [c0, c1] = SIDE[sx].closed;
    const x0 = sx > 0 ? HW - T : -HW, x1 = sx > 0 ? HW : -HW + T;
    solid(x0, x1, c0, c1);
    p.cube(M.sootBrick, sx * (HW - T), 0.06, c0 + T, sx * (HW - T) - sx * 0.012, TOP, c1, -0.02);
    if (!SIDE[sx].open) continue;
    const [o0, o1] = SIDE[sx].open;
    // the open bay: a knee wall with a stone coping, posts at its ends and middle, a lintel on iron brackets
    solid(x0, x1, o0, o1, 0.92);
    p.cube(M.stone, x0 - 0.05, 0.92, o0, x1 + 0.05, 1.0, o1, 0.06);
    for (const z of o1 - o0 > 2 ? [o0 + 0.11, (o0 + o1) / 2] : [o0 + 0.11]) p.cube(M.timber, x0 + 0.04, 1.0, z - 0.11, x1 - 0.04, LY, z + 0.11, rng.float(-0.04, 0.03));
    p.cube(M.timber, x0 - 0.02, LY, o0 - 0.05, x1 + 0.02, TOP - 0.12, o1, -0.03);
    for (const z of [o0 + 0.11]) p.beam(M.iron, [sx * (HW + 0.02), LY - 0.6, z], [sx * (HW + 0.02), LY - 0.02, z + 0.6], 0.07, 0.07, 0.0);
    p.cube(M.sootBrick, sx * (HW - T), 0.06, o0, sx * (HW - T) - sx * 0.012, 0.92, o1, -0.04);
  }
  // the back wall's inner face: brick blackened by the forge's smoke (long dark ramps, so the forge's light lands as a
  // graded warm pool, not a flat lit wall)
  p.cube(M.sootBrick, -HW + T, 0.06, -HD + T - 0.01, HW - T, TOP, -HD + T + 0.006, 0.0);
  // quoins on the basalt corners
  for (const [sx, sz] of [[-1, -1], [1, -1]]) quoins(p, M.brick, { x: sx * HW, z: sz * HD, sx, sz, y0: 0.32, y1: LOW - 0.1, rng });
  // ---- the open front: two brick piers, a heavy timber lintel on iron brackets, the gable over it ---------------
  // the front corners: a stout timber post on a basalt block each, an iron knee brace into the lintels, so the bay
  // opens round both front corners
  for (const sx of [-1, 1]) {
    const xa = sx > 0 ? HW - PW : -HW, xb = sx > 0 ? HW : -HW + PW;
    p.cube(M.rubble, xa - 0.08, base, ZF - 0.08, xb + 0.08, 0.62, HD + 0.08, -0.02);
    p.cube(M.stone, xa - 0.1, 0.62, ZF - 0.1, xb + 0.1, 0.7, HD + 0.1, 0.06);
    p.cube(M.timber, xa, 0.7, ZF, xb, TOP - 0.12, HD, rng.float(-0.03, 0.02));
    p.beam(M.iron, [sx * (HW - PW / 2), LY - 0.7, ZF], [sx * (HW - PW / 2), LY - 0.02, ZF - 0.7], 0.07, 0.07, 0.0);
  }
  // (the opening runs right up under the wall plate, so the default view sees into the bay over the square)
  p.cube(M.timber, -HW + 0.1, LY, HD - 0.4, HW - 0.1, TOP - 0.12, HD + 0.06, -0.03);
  for (const sx of [-1, 1]) {
    p.beam(M.iron, [sx * (HW - PW), LY - 0.7, HD - 0.12], [sx * (HW - PW - 0.7), LY - 0.02, HD - 0.12], 0.08, 0.08, 0.0);
    for (const fx of [0.6, 1.8, 3.0]) p.add(vary(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 6).rotateX(Math.PI / 2), 0.06), M.iron, sx * (HW - fx), LY + 0.24, HD + 0.07);
  }
  // the floor inside: worn flags of basalt, darker towards the back where the soot falls
  p.cube(M.rubble, -HW + T, 0.0, -HD + T, HW - T, 0.06, HD, -0.1);
  p.cube(M.soot, -HW + T + 0.2, 0.061, -HD + T, HW - T - 0.2, 0.066, -HD + T + 1.2, 0.0);

  // ---- the inside: sooty posts and trusses, chains hanging from the tie beams, the smith's tools on the back wall ----
  for (const sx of [-1, 1]) {
    for (const z of [-HD + T + 0.12, -0.6, 1.6].filter((z) => z < SIDE[sx].closed[1] - 0.1)) p.cube(M.sootTimber, sx * (HW - T) - sx * 0.2, 0.06, z - 0.11, sx * (HW - T) - sx * 0.012, TOP - 0.1, z + 0.11, rng.float(-0.05, 0.03));
    p.cube(M.sootTimber, sx * (HW - T) - sx * 0.22, TOP - 0.3, -HD + T, sx * (HW - T) - sx * 0.012, TOP - 0.1, HD - 0.4, -0.02);
  }
  {
    const pitchW = 38 * DEG, tw = Math.tan(pitchW);
    for (const z of [-0.6, 1.6]) {
      // a tie beam across, a king post to the ridge, two raking struts
      p.cube(M.sootTimber, -HW + T, TOP - 0.34, z - 0.12, HW - T, TOP - 0.08, z + 0.12, -0.02);
      p.cube(M.sootTimber, -0.09, TOP - 0.08, z - 0.09, 0.09, TOP + tw * HD * 0.95, z + 0.09, 0.0);
      for (const sx of [-1, 1]) p.beam(M.sootTimber, [sx * (HW - T - 0.3), TOP - 0.1, z], [sx * 0.1, TOP + tw * HD * 0.8, z], 0.16, 0.12, -0.03);
    }
    // two chains from the tie beams, a hook at each end
    for (const [x, z, n] of [[-2.3, -0.6, 13], [2.5, 1.6, 9]]) {
      for (let k = 0; k < n; k++) {
        const g = new THREE.TorusGeometry(0.055, 0.016, 3, 6);
        if (k % 2) g.rotateY(Math.PI / 2);
        p.add(vary(g, k % 2 ? -0.02 : 0.03, 0.3), M.iron, x, TOP - 0.42 - k * 0.1, z);
      }
      p.add(vary(new THREE.TorusGeometry(0.09, 0.025, 4, 8, Math.PI * 1.3).rotateZ(Math.PI * 0.85), 0.04), M.iron, x, TOP - 0.52 - n * 0.1, z);
    }
  }
  // the back wall: a soot plume over the flue up into the roof, a rack of hammers and tongs, a coil of chain on a peg
  p.push(0, 0, -HD + T + 0.008, 0);
  soot(p, M, { u: 0, y: 2.95, w: 2.2, hgt: 3.0, z: 0.004, rng });
  p.cube(M.sootTimber, 0.95, 1.95, 0.0, 3.2, 2.08, 0.09, 0.02);
  for (const [u, kind] of [[1.15, 'tongs'], [1.5, 'hammer'], [1.85, 'tongs'], [2.2, 'hammer'], [2.55, 'hammer'], [2.9, 'tongs']]) {
    p.cube(M.iron, u - 0.02, 2.0, 0.06, u + 0.02, 2.12, 0.14, 0.04);
    if (kind === 'hammer') {
      p.cube(M.sootTimber, u - 0.03, 1.38, 0.1, u + 0.03, 2.0, 0.15, 0.06);
      p.cube(M.iron, u - 0.1, 1.3, 0.08, u + 0.1, 1.44, 0.17, 0.05, 0.2);
    } else {
      for (const s2 of [-1, 1]) p.beam(M.iron, [u, 2.0, 0.12], [u + s2 * 0.07, 1.3, 0.12], 0.035, 0.035, 0.03);
      p.cube(M.iron, u - 0.05, 1.98, 0.1, u + 0.05, 2.03, 0.15, 0.05);
    }
  }
  p.cube(M.sootTimber, -2.3, 2.3, 0.0, -2.18, 2.42, 0.2, 0.0);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const g = new THREE.TorusGeometry(0.05, 0.015, 3, 6);
    if (k % 2) g.rotateY(Math.PI / 2);
    p.add(vary(g, 0.0, 0.4), M.iron, -2.24 + Math.cos(a) * 0.2, 2.1 + Math.sin(a) * 0.24, 0.18);
  }
  p.pop();

  // ---- clerestory windows high on the sides and the back (lit by the forge inside at night) --------------------
  for (const sx of [-1, 1]) {
    const [c0, c1] = SIDE[sx].closed, zc = (c0 + c1) / 2;
    p.push(sx * HW, 0, zc, (sx * Math.PI) / 2);
    C.wall(sx > 0 ? 'right1' : 'left1');
    const open = [];
    // (a window at the closed run's back; the east wall's middle stays plain from outside: mural 2 stands against it)
    const zw = sx > 0 ? -2.0 : -2.05;
    const u = sx > 0 ? zc - zw : zw - zc;
    townWindow(p, M, C, { u, y0: LOW + 0.75, w: 0.72, h: 1.0, kind: 'frame', panes: [3, 2], rng, sill: true, building: name, light: 'fire', tag: 'works' });
    open.push([u - 0.5, u + 0.5]);
    frameWall(p, M, { Ln: c1 - c0, y0: LOW + 0.1, y1: TOP, open, rng, braces: true });
    p.pop();
  }
  p.push(0, 0, -HD, Math.PI);
  C.wall('back1');
  {
    const open = [];
    for (const u of [-2.4, 2.4]) {
      townWindow(p, M, C, { u, y0: LOW + 0.75, w: 0.72, h: 1.0, kind: 'frame', panes: [3, 2], rng, sill: true, building: name, light: 'fire', tag: 'works' });
      open.push([u - 0.5, u + 0.5]);
    }
    open.push([-0.75, 0.75]);
    frameWall(p, M, { Ln: 2 * HW, y0: LOW + 0.1, y1: TOP, open, rng, braces: true });
  }
  p.pop();

  // ---- the roof: iron, a raised louvred ridge (a monitor) to let the smoke out -----------------------------------
  const thick = 0.18, pitch = 38 * DEG, t = Math.tan(pitch);
  const RD = HD + 0.5, RH = HW + 0.45;
  const yE = TOP + 0.05 + thick - t * (RD - HD);
  p.cube(M.timber, -HW - 0.04, TOP - 0.14, -HD - 0.04, HW + 0.04, TOP + 0.04, HD + 0.04, -0.02);
  const roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: 'iron', thick, rng, ridgeCap: false, blend: 0.15 });
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    gableEnd(p, M.brick, roof.R, HD, TOP - 0.02, thick, 0.2, 0.0);
    // a timber frame on the gable: a collar, a king post
    const apex = TOP + 0.05 + t * HD;
    p.cube(M.timber, -HD * 0.55, TOP + 0.9, 0.1, HD * 0.55, TOP + 1.04, 0.19, 0.02);
    p.cube(M.timber, -0.07, TOP, 0.1, 0.07, apex - 0.1, 0.19, -0.02);
    p.cube(M.timber, -HD, TOP - 0.02, 0.1, HD, TOP + 0.14, 0.2, 0.0);
    p.pop();
  }
  {
    // the monitor: a long box on the ridge with louvre boards on both long sides, its own low iron roof
    const y0 = roof.R.yR - 0.35, mw = 2.6, md = 0.62, mh = 0.72;
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 3; i++) p.cube(M.planks, -mw, y0 + 0.12 + i * 0.2, sz * md - 0.03, mw, y0 + 0.2 + i * 0.2, sz * md + 0.05 * sz, -0.05);
      for (const x of [-mw, -mw / 3, mw / 3, mw]) p.cube(M.timber, x - 0.07, y0 - 0.2, sz * md - 0.07, x + 0.07, y0 + mh, sz * md + 0.07, -0.02);
    }
    p.cube(M.interior, -mw, y0 - 0.1, -md + 0.02, mw, y0 + mh - 0.02, md - 0.02);
    const mr = gableRoof(p, M, { hw: mw + 0.25, hd: md + 0.3, yE: y0 + mh + 0.05, pitch: 30 * DEG, kind: 'iron', thick: 0.1, rng, ridgeCap: false, blend: 0.2 });
    C.ridge(p, mr.ridgeA, mr.ridgeB);
    C.hook(p, 'worksVent', 0, y0 + mh * 0.5, 0, { building: name, len: 2 * mw });
    // soot down both slopes under the monitor's louvres, where the forge's smoke spills on the iron (look round 1, B1)
    let ss = 41;
    for (const sz of [-1, 1]) {
      for (let x = -mw + 0.5; x <= mw - 0.4; x += 1.1) roofSoot(p, M, roof.R.f, { x, z: sz * (md + 0.3), r: 0.34, seed: ss++, bounds: [-RH, RH, -RD, RD] });
    }
  }
  C.eaves(p, roof.R, thick);

  // ---- the stack at the back (the hearth's flue): tall brick, the soot sprites' home ---------------------------
  const sx0 = 0, sz0 = -HD - 0.3;
  const stTop = roof.R.yR + 1.7;
  p.cube(M.rubble, sx0 - 0.62, base, sz0 - 0.4, sx0 + 0.62, 1.0, sz0 + 0.3, -0.02);
  p.cube(M.stone, sx0 - 0.66, 1.0, sz0 - 0.44, sx0 + 0.66, 1.08, sz0 + 0.34, 0.05);
  stack(p, M, C, { x: sx0, z: sz0, y0: 1.08, top: stTop, w: 1.0, d: 0.62, pots: 2, rng, building: name, brick: true, potH: 0.5 });
  C.collider(p, { x: sx0, z: sz0, hw: 0.68, hd: 0.45 });
  roofSoot(p, M, roof.R.f, { x: sx0, z: -HD + 0.35, r: 0.62, seed: 57, bounds: [-RH, RH, -RD, RD] });
  // the flue's mouth on the back wall's inside (the hearth's hood goes under it: the forges builder's)
  p.cube(M.soot, sx0 - 0.55, 2.3, -HD + T + 0.002, sx0 + 0.55, 3.0, -HD + T + 0.02);
  p.cube(M.soot, sx0 - 0.35, 2.4, -HD + T + 0.004, sx0 + 0.35, 2.9, -HD + T + 0.025, -0.04);
  C.hook(p, 'worksFlue', sx0, 2.65, -HD + T + 0.05, { building: name, w: 0.7 });
  // a wall pipe on the west side (the office stove)
  pipe(p, M, C, { x: -HW - 0.32, z: -2.85, y0: 2.2, top: TOP + 1.3, r: 0.085, hat: 'cone', rng, building: name });
  p.push(-HW, 0, 0, -Math.PI / 2);
  p.beam(M.iron, [-2.85, 2.25, 0], [-2.85, 2.25, 0.32], 0.17, 0.17, 0.02);
  soot(p, M, { u: -2.85, y: 2.5, w: 0.5, hgt: 1.2, rng });
  p.pop();

  // the clear bay inside (for the giant bellows and the hearth) and the anchors
  C.hook(p, 'worksBay', 0, 0.06, -0.2, { building: name, w: 2 * (HW - T) - 0.1, d: 2 * HD - T - 0.2, h: LY, open: { u0: -HW + PW, u1: HW - PW, top: LY }, sides: { west: SIDE[-1].open, sill: 1.0 } });
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: 0.06, eaveY: TOP, ridgeY: roof.top, front: HD });
  // colliders: the three walls and the piers (the front stays open)
  C.collider(p, { x: 0, z: -HD + T / 2, hw: HW, hd: T / 2 + 0.05 });
  for (const sx of [-1, 1]) {
    C.collider(p, { x: sx * (HW - T / 2), z: (-HD + ZF) / 2, hw: T / 2 + 0.05, hd: (ZF + HD) / 2 });
    C.collider(p, { x: sx * (HW - PW / 2), z: (ZF + HD) / 2, hw: PW / 2 + 0.05, hd: (HD - ZF) / 2 + 0.03 });
  }
  C.pool(p, { x: 0, z: -0.3, rx: HW + 0.5, rz: HD + 0.5, box: true, lean: 0.3, strength: 0.8 });
  // (no light of ours here: the forge's own fire lights the bay, the clerestory windows glow)
  return { roof };
}

// ---------------------------------------------------------------------------------------------
// the steam baths' hut at the Quench Pools

export function buildBathHut(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'bathHut';
  const HW = lot.w / 2, HD = lot.d / 2; // 2.2 x 1.8
  const FOOT = 0.32, TOP = 2.55;
  C.begin(name);
  const base = Math.min(p.ground(-HW, -HD), p.ground(HW, -HD), p.ground(-HW, HD), p.ground(HW, HD), 0) - 0.5;
  p.cube(M.rubble, -HW - 0.1, base, -HD - 0.1, HW + 0.1, FOOT - 0.06, HD + 0.1, -0.03);
  p.cube(M.stone, -HW - 0.13, FOOT - 0.07, -HD - 0.13, HW + 0.13, FOOT, HD + 0.13, 0.05);
  // plank walls (horizontal boards) on corner posts
  p.cube(M.planks, -HW, FOOT, -HD, HW, TOP, HD, 0.02);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) p.cube(M.timber, sx * HW - 0.09, FOOT, sz * HD - 0.09, sx * HW + 0.09, TOP, sz * HD + 0.09, -0.02);
  p.cube(M.timber, -HW - 0.06, TOP - 0.16, -HD - 0.06, HW + 0.06, TOP + 0.02, HD + 0.06, -0.03);
  // ---- the front: the open doorway (its leaf swung back against the wall), a towel on a peg, a small window ----
  const DW = 0.95, DH = 1.85, du = 0.05;
  p.push(0, 0, HD, 0);
  C.wall('front0');
  // the doorway: dark warm inside, a bench at the back, the frame
  p.cube(M.interior, du - DW / 2, FOOT, -0.4, du + DW / 2, FOOT + DH, 0.02);
  p.cube(M.planks, du - DW / 2, FOOT + 0.42, -0.36, du + DW / 2, FOOT + 0.48, -0.08, -0.12);
  for (const s of [-1, 1]) p.cube(M.timber, du + s * (DW / 2) - (s < 0 ? 0.1 : 0), FOOT, -0.02, du + s * (DW / 2) + (s > 0 ? 0.1 : 0), FOOT + DH + 0.1, 0.08, 0.02);
  p.cube(M.timber, du - DW / 2 - 0.16, FOOT + DH, -0.02, du + DW / 2 + 0.16, FOOT + DH + 0.14, 0.09, -0.02);
  // the threshold: a broad stone step the skeleton sits on
  p.cube(M.stone, du - DW / 2 - 0.12, -0.1, 0.0, du + DW / 2 + 0.12, FOOT + 0.02, 0.42, 0.06);
  C.hook(p, 'sauna', du, FOOT + 0.02, 0.12, { building: name, w: DW, d: 0.42, seat: FOOT + 0.02 });
  C.door(p, name, du, FOOT, 0.5, { w: DW, h: DH, open: true });
  // the leaf, swung out and back flat against the wall to the left of the doorway
  for (let i = 0; i < 4; i++) {
    const u0 = du - DW / 2 - 0.12 - DW + (DW * i) / 4, u1 = u0 + DW / 4;
    p.cube(M.planks, u0 + 0.005, FOOT + 0.02, 0.09, u1 - 0.005, FOOT + DH - 0.04, 0.14, rng.float(-0.05, 0.05));
  }
  for (const fy of [0.2, 0.8]) p.cube(M.iron, du - DW / 2 - 1.0, FOOT + DH * fy - 0.035, 0.14, du - DW / 2 - 0.12, FOOT + DH * fy + 0.035, 0.16, 0.02);
  // a towel on a peg right of the door (cloth), and a bucket under it
  p.cube(M.timber, du + DW / 2 + 0.3, FOOT + 1.55, 0.0, du + DW / 2 + 0.36, FOOT + 1.61, 0.16, 0.04);
  p.cube(M.curtain, du + DW / 2 + 0.18, FOOT + 0.95, 0.06, du + DW / 2 + 0.5, FOOT + 1.6, 0.1, 0.2);
  p.cube(M.curtain, du + DW / 2 + 0.18, FOOT + 1.0, 0.1, du + DW / 2 + 0.5, FOOT + 1.06, 0.11, -0.1);
  p.add(vary(cyl(0.17, 0.14, 0.3, 8), 0.02), M.planks, du + DW / 2 + 0.35, FOOT, 0.3);
  p.add(vary(new THREE.TorusGeometry(0.17, 0.015, 3, 10, Math.PI).rotateY(Math.PI / 2), 0.02), M.iron, du + DW / 2 + 0.35, FOOT + 0.3, 0.3);
  townWindow(p, M, C, { u: -1.45, y0: FOOT + 1.0, w: 0.5, h: 0.5, kind: 'frame', panes: [2, 2], rng, building: name, light: 'fire', box: false });
  p.pop();
  // the sides and back: a small window each side
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    C.wall(sx > 0 ? 'right0' : 'left0');
    if (sx > 0) townWindow(p, M, C, { u: 0, y0: FOOT + 1.0, w: 0.48, h: 0.5, kind: 'frame', panes: [2, 2], rng, building: name, light: 'fire' });
    p.pop();
  }
  // ---- the roof: iron, steep, a louvred steam vent on the ridge and a stovepipe --------------------------------
  const thick = 0.14, pitch = 50 * DEG, t = Math.tan(pitch);
  const RH = HW + 0.35, RD = HD + 0.42;
  const yE = TOP + 0.05 + thick - t * (RD - HD);
  const roof = gableRoof(p, M, { hw: RH, hd: RD, yE, pitch, kind: 'iron', thick, rng, blend: 0.3 });
  C.ridge(p, roof.ridgeA, roof.ridgeB);
  C.eaves(p, roof.R, thick);
  for (const sx of [-1, 1]) {
    p.push(sx * HW, 0, 0, (sx * Math.PI) / 2);
    gableEnd(p, M.planks, roof.R, HD, TOP - 0.02, thick, 0.12, 0.02);
    p.pop();
  }
  const vx = -0.7, vy = roof.R.yR - 0.25;
  p.cube(M.timber, vx - 0.36, vy, -0.3, vx + 0.36, vy + 0.55, 0.3, -0.02);
  for (const sz of [-1, 1]) for (let i = 0; i < 2; i++) p.cube(M.planks, vx - 0.32, vy + 0.14 + i * 0.18, sz * 0.3 - 0.02, vx + 0.32, vy + 0.22 + i * 0.18, sz * 0.36, -0.06);
  p.push(vx, 0, 0, 0);
  gableRoof(p, M, { hw: 0.5, hd: 0.45, yE: vy + 0.6, pitch: 35 * DEG, kind: 'iron', thick: 0.06, rng, ridgeCap: false });
  p.pop();
  const steam = [{ x: vx, y: vy + 0.45, z: 0 }];
  pipe(p, M, C, { x: 1.1, z: -0.7, y0: TOP - 0.3, top: roof.R.f(1.1, -0.7) + 1.0, roofY: roof.R.f(1.1, -0.7), r: 0.09, hat: 'cone', rng, building: name });
  roofSoot(p, M, roof.R.f, { x: 1.1, z: -0.7, r: 0.34, seed: 77, bounds: [-RH, RH, -RD, RD] });
  // steam out of the top of the doorway
  steam.push({ x: du, y: FOOT + DH - 0.1, z: HD + 0.1, door: true });
  C.steam(p, steam);
  // night light at the doorway (warm, a little flicker: the stove inside)
  p.push(0, 0, HD, 0);
  C.wall('front0');
  C.light(p, du, FOOT + 1.0, 0.7, { radius: 3.2, intensity: 1.8, color: '#ffae5a', flicker: 'brazier', faces: ['front0'], always: true });
  p.pop();
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: FOOT, eaveY: TOP, ridgeY: roof.top, front: HD });
  C.collider(p, { x: 0, z: -0.1, hw: HW + 0.12, hd: HD + 0.02 });
  C.pool(p, { x: 0, z: 0, rx: HW + 0.5, rz: HD + 0.6, box: true, lean: 0.3 });
}

// ---------------------------------------------------------------------------------------------
// the cart station (the rails' lower end; the rails, the buffer and the carts are the props builder's)

export function buildStation(p, M, C, lot, seed) {
  const rng = new Rng(seed);
  const name = 'cartStation';
  const HW = lot.w / 2, HD = lot.d / 2; // 2.6 x 1.7
  C.begin(name);
  // the rails in this frame, to keep everything clear of the carts (about 0.65 m either side of the line)
  const rail = L.RAILS.pts.slice(0, 16).map(([x, z]) => L.toLocal(lot, x, z));
  const railD = (x, z) => {
    let d = Infinity;
    for (let i = 1; i < rail.length; i++) {
      const [ax, az] = rail[i - 1], [bx, bz] = rail[i];
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
      const tt = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
      d = Math.min(d, Math.hypot(x - ax - vx * tt, z - az - vz * tt));
    }
    // past the rails' end (the buffer) there is room
    return x > rail[0][0] + 0.4 ? Infinity : d;
  };
  // ---- the platform along the south side: a stone kerb, flags, a bench ----------------------------------------
  const PZ0 = 0.72, PZ1 = HD, PY = 0.36;
  const base = Math.min(p.ground(-HW, PZ0), p.ground(HW, PZ1), 0) - 0.4;
  p.cube(M.rubble, -HW, base, PZ0, HW, PY - 0.06, PZ1, -0.03);
  p.cube(M.stone, -HW - 0.04, PY - 0.08, PZ0 - 0.04, HW + 0.04, PY, PZ1 + 0.02, 0.02);
  // steps down at the west end
  p.cube(M.stone, -HW - 0.45, base + 0.3, PZ0 + 0.1, -HW, PY * 0.5, PZ1 - 0.1, 0.04);
  C.surfaceRect(p, { x0: -HW, x1: HW, z0: PZ0, z1: PZ1, y: PY });
  C.surfaceRect(p, { x0: -HW - 0.45, x1: -HW, z0: PZ0 + 0.1, z1: PZ1 - 0.1, y: PY * 0.5 });
  // a bench against the platform's back rail
  p.cube(M.planks, -1.6, PY + 0.4, PZ1 - 0.5, -0.3, PY + 0.46, PZ1 - 0.18, 0.04);
  p.cube(M.planks, -1.6, PY + 0.55, PZ1 - 0.2, -0.3, PY + 0.85, PZ1 - 0.14, 0.0);
  for (const x of [-1.5, -0.4]) p.cube(M.iron, x - 0.03, PY, PZ1 - 0.48, x + 0.03, PY + 0.85, PZ1 - 0.16, -0.02);
  // ---- the canopy: iron posts along the platform's south edge, a lean-to iron roof out over the rails -------------
  const yS = PY + 2.55, yN = PY + 3.05; // eave heights south and north
  const zS = PZ1 + 0.25, zN = -HD - 0.35;
  const posts = [-2.3, -0.1, 2.1].map((x) => [x, PZ1 - 0.22]);
  // the north posts only where the carts don't pass (east of the buffer)
  for (const x of [2.35]) if (railD(x, -HD + 0.2) > 0.75) posts.push([x, -HD + 0.2]);
  for (const [x, z] of posts) {
    p.cube(M.stone, x - 0.16, PY - 0.02, z - 0.16, x + 0.16, PY + 0.14, z + 0.16, 0.05);
    const yt = z > 0 ? yS - 0.05 : yN - 0.05;
    p.add(vary(cyl(0.07, 0.08, yt - PY - 0.14, 8), 0.02), M.iron, x, PY + 0.14, z);
    p.add(vary(cyl(0.12, 0.09, 0.12, 8), 0.04), M.iron, x, yt - 0.1, z);
    C.collider(p, { x, z, r: 0.18 });
  }
  // the beams: one along the south posts, one along the north edge, rafters between, iron braces from the south posts
  p.cube(M.timber, -HW - 0.2, yS - 0.24, PZ1 - 0.32, HW + 0.2, yS, PZ1 - 0.12, -0.02);
  p.cube(M.timber, -HW - 0.2, yN - 0.24, -HD + 0.1, HW + 0.2, yN, -HD + 0.3, -0.02);
  for (const x of [-2.3, -0.1, 2.1]) p.beam(M.iron, [x, yS - 0.6, PZ1 - 0.22], [x, yN - 0.2, -HD + 0.2], 0.08, 0.08, -0.02);
  for (let k = 0; k <= 6; k++) {
    const x = -HW - 0.1 + ((2 * HW + 0.2) * k) / 6;
    p.beam(M.timber, [x, yS + 0.02, zS], [x, yN + 0.02, zN], 0.09, 0.12, -0.04);
  }
  // the roof sheet (a tilted slab), its seams, a fascia along the low (south) edge
  {
    const len = Math.hypot(zS - zN, yS - yN);
    const a = Math.atan2(yN - yS, zS - zN);
    p.add(vary(boxC(2 * HW + 0.5, 0.08, len), 0.02, 0.2), M.ironRoof, 0, (yS + yN) / 2 + 0.12, (zS + zN) / 2, 0, a);
    for (let k = 1; k < 8; k++) {
      const x = -HW - 0.25 + ((2 * HW + 0.5) * k) / 8;
      p.beam(M.iron, [x, yS + 0.18, zS], [x, yN + 0.18, zN], 0.06, 0.05, 0.02);
    }
    p.cube(M.timber, -HW - 0.27, yS - 0.06, zS - 0.02, HW + 0.27, yS + 0.18, zS + 0.06, -0.02);
    C.ridge(p, [-HW, yN + 0.2, zN + 0.1], [HW, yN + 0.2, zN + 0.1]);
  }
  // a stovepipe through the canopy at the east end (the keeper's little stove under it)
  p.add(vary(boxC(0.5, 0.6, 0.45), 0.0), M.iron, 2.25, PY + 0.3, PZ1 - 0.55);
  pipe(p, M, C, { x: 2.25, z: PZ1 - 0.55, y0: PY + 0.6, top: yS + 0.9, roofY: yS + 0.12, r: 0.07, hat: 'cone', rng, building: name });
  C.hook(p, 'stationPlatform', 0, PY, (PZ0 + PZ1) / 2, { building: name, w: 2 * HW, d: PZ1 - PZ0 });
  C.footprint(p, name, { w: lot.w, d: lot.d, floorY: PY, eaveY: yS, ridgeY: yN + 0.2, front: HD });
  C.pool(p, { x: 0, z: -0.3, rx: HW + 0.4, rz: HD + 0.5, box: true, lean: 0.3, strength: 0.55 });
}
