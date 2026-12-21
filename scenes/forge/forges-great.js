import * as THREE from 'three';
import { U, makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { Rng, smoothstep, clamp, lerp } from '../../engine/noise.js';
import { groundFor } from '../../engine/ground.js';
import { FBuilder, hotMats, defineRamps } from './forges-mat.js';
import { TAU, A, at, box, boxC, cyl, cone, blob, rock, vary, beam, pole, inside, anvil, bellowsBase, BELLOWS, heap } from './forges-kit.js';
import { h3 } from './forges-fx.js';

// The Great Forge (DESIGN.md sections 7 and 10): carved into the crater's north wall under the summit. A huge round
// iron furnace door in a ring of great voussoirs on the cliff face (riveted, hinged on its west side, a glowing ring
// round its rim when the furnace is hot), two giant leather bellows on the terrace either side of it worked by rocking
// arms with stone counterweights, the cart-sized great anvil, chains swagged across the face and a timber hoist with a
// chain and hook. Cold and dark until the finale.
//
//   finale(t)    its part of the finale as a pure function of t seconds (FIN): the ring glows in three heartbeats,
//                a roar, the door shudders and swings open, light floods the north wall (a big real light), the
//                furnace roars with flames and a fountain of sparks, the bellows arms start to pump. finale(null) ends a
//                preview (past FIN.open the forge stays open and lit; before it, it goes back).
//   reforge(t)   the hammer reforged at the great anvil, t seconds into the smith's 'reforge' act (his strokes at
//                0.92, 2.02 and 3.12 s): the three pieces glowing on the anvil, a burst of sparks at each stroke, the
//                pieces closing up, a flash on the third as they join, the whole hammer cooling; gone at REFORGE.lift
//                (he lifts his own). reforge(null) clears it.
//   open(on)     jump: open and roaring (a saved game after the finale) or shut and cold.

export const FIN = {
  beats: [0.4, 1.4, 2.4], // the ring's three heartbeats of glow
  roar: 3.0, // the roar; the door shudders
  open: 3.6, // the door starts to swing
  opened: 7.2, // fully open (a little bounce at the end)
  pump: 4.4, // the bellows arms start
  lit: 7.5, // counts as lit (events)
  end: 20, // the finale's part ends (the forge stays open)
  angle: 1.85, // the door's open angle (radians, about 106 degrees)
};
export const REFORGE = { hits: [0.92, 2.02, 3.12], join: 3.12, lift: 3.45, end: 5.2 };
// (look round 4, R4-L3: yellower, was #ff8a3c; by day `day` of its strength, so the forecourt is not washed peach)
const BIG = { radius: 17, color: '#ffb860', intensity: 4.6, day: 0.35 };
const DOOR_R = 3.38;

export function buildGreat(ctx, M, fx, shared = null) {
  defineRamps();
  const { scene, engine, world, layout: L } = ctx;
  const G = L.GREAT_FORGE;
  const F = G.face;
  const y0 = G.floorY;
  const c = Math.cos(F.ry), s = Math.sin(F.ry);
  const P = at(F.x, y0, F.z, F.ry); // the face's frame: x along the cliff, +z out over the terrace, y from the floor
  const Q = (lx, ly, lz, ry = 0, sc = 1, rx = 0, rz = 0) => A(P, lx, ly, lz, ry, sc, rx, rz);
  const W = (lx, ly, lz) => [F.x + lx * c + lz * s, y0 + ly, F.z - lx * s + lz * c];
  const xzW = (lx, lz) => ({ x: F.x + lx * c + lz * s, z: F.z - lx * s + lz * c });
  const ground = groundFor(ctx);
  const hot = hotMats('great');
  const b = shared || new FBuilder();
  const rng = new Rng(606);
  const DY = G.door.y - y0; // the door's centre over the floor (3.6)
  // the cliff's face slopes from lz -0.5 (at the door's top) to +0.4 (its foot): the whole door stands proud of it
  const ZF = 1.3; // the door's front face (local z)

  // ---- the portal (look round 1, F1): a carved round arch of two orders (15 great voussoirs and a proud keystone
  // with a hammer cut in it, an outer order of 19 set back), the spandrels and the flanking walls in courses of dressed
  // blocks, two stepped buttresses, a moulded cornice on dentils, three receding courses over it and the flue stack ----
  const ring = (n, r0, r1, z0, z1, light, keyAt = -1, keyR = 0, keyZ = 0) => {
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (i / n) * TAU + Math.PI / n;
      // stones wholly under the terrace floor are left out
      if (DY + Math.sin(a0) * r1 < -0.25) continue;
      const key = i === keyAt;
      const g = voussoir(r0, key ? keyR : r1, a0 - Math.PI / n + 0.014, a0 + Math.PI / n - 0.014, (key ? keyZ : z1) - z0);
      // the tops of the stones a tone up, the flanks and the bed mid, every third stone a little darker
      const up = Math.sin(a0);
      b.add(vary(g, light + (i % 3 === 1 ? -0.05 : 0) + up * 0.04 + (key ? 0.05 : 0), 0), M.stone, Q(0, DY, z0));
    }
  };
  // (look round 4, R4-P1: door, frame and basalt were one violet-grey by day. The dressed arch two tones over the
  // cliff (the lights were 0.1 and 0.02), the reveal a tone down so the ring has a cut shadow, the leaf's raised band
  // brass and its straps rust, below)
  ring(15, DOOR_R + 0.08, DOOR_R + 0.92, 0.2, 1.45, 0.3, 7, DOOR_R + 1.55, 1.72);
  ring(19, DOOR_R + 0.92, DOOR_R + 1.62, 0.2, 1.08, 0.16);
  // the hammer cut in the keystone's face: tilted well off upright, a head with a striking face and a peen
  {
    const kz = 1.72, ky = DY + DOOR_R + 1.18, tilt = 0.55;
    const Ph = Q(0, ky, kz, 0, 1, 0, tilt);
    b.add(vary(boxC(0.13, 0.62, 0.06), 0.1, 0), M.stone, A(Ph, 0, -0.12, 0.03));
    b.add(vary(boxC(0.5, 0.2, 0.08), 0.12, 0), M.stone, A(Ph, 0.03, 0.26, 0.04));
    b.add(vary(boxC(0.1, 0.26, 0.09), 0.14, 0), M.stone, A(Ph, 0.27, 0.26, 0.045));
  }
  // the reveal (a short drum the door sits in)
  b.add(vary(inside(new THREE.CylinderGeometry(DOOR_R + 0.08, DOOR_R + 0.08, 0.5, 36, 1, true).rotateX(Math.PI / 2)), -0.22, 0), M.stone, Q(0, DY, 1.2));
  // the spandrels and the walls either side: courses of dressed blocks, each course its own tone, set back behind the
  // arch (it stands 0.5 m proud of them)
  const OUT = DOOR_R + 1.62;
  const course = (x0, x1, y0, y1, z0, z1, l) => { if (x1 - x0 > 0.05) b.add(vary(boxC(x1 - x0, y1 - y0, z1 - z0), l, 0), M.blocks, Q((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); };
  const tops = { near: 0, far: 0 };
  for (let k = 0, y = 0; y < 9.1; k++) {
    const y1 = Math.min(9.1, y + (k % 2 ? 0.62 : 0.7));
    // how far the arch reaches out along this course (its widest point in the band)
    const dmin = y <= DY && DY <= y1 ? 0 : Math.min(Math.abs(y - DY), Math.abs(y1 - DY));
    const xi = Math.sqrt(Math.max(0, OUT * OUT - dmin * dmin));
    const l = (k % 3) * 0.04 - 0.11;
    // between the arch and the buttresses
    if (xi < 4.7) for (const sd of [-1, 1]) course(sd < 0 ? -4.7 : xi - 0.1, sd < 0 ? -xi + 0.1 : 4.7, y, y1, 0.2, 0.95, l);
    // the walls beyond the buttresses, stepping down outward (murals 6 and 7 sit in them)
    if (y1 <= 9.1) {
      for (const sd of [-1, 1]) course(sd < 0 ? -8.7 : 5.9, sd < 0 ? -5.9 : 8.7, y, y1, 0.15, 0.9, l + 0.01);
      tops.near = y1;
    }
    if (y1 <= 7.4) {
      for (const sd of [-1, 1]) course(sd < 0 ? -10.8 : 8.7, sd < 0 ? -8.7 : 10.8, y, y1, 0.1, 0.85, l - 0.01);
      tops.far = y1;
    }
    y = y1;
  }
  // the copings on the side walls
  for (const sd of [-1, 1]) {
    b.add(vary(boxC(2.95, 0.18, 0.98), 0.08, 0), M.stone, Q(sd * 7.3, tops.near + 0.09, 0.56));
    b.add(vary(boxC(2.2, 0.18, 0.93), 0.08, 0), M.stone, Q(sd * 9.75, tops.far + 0.09, 0.5));
  }
  // the buttresses: a plinth, a tall shaft with a sunk panel, a sloped set-off, a narrower upper shaft, a capital
  for (const sd of [-1, 1]) {
    const x = sd * 5.3;
    b.add(vary(boxC(1.55, 0.9, 2.45), 0.0, 0), M.blocks, Q(x, 0.45, 1.38));
    b.add(vary(boxC(1.65, 0.14, 2.55), 0.08, 0), M.stone, Q(x, 0.95, 1.38));
    b.add(vary(boxC(1.22, 4.25, 2.1), -0.02, 0), M.blocks, Q(x, 3.15, 1.25));
    b.add(vary(boxC(0.62, 3.1, 0.06), -0.12, 0), M.stone, Q(x, 3.2, 2.31));
    b.add(vary(boxC(0.74, 0.1, 0.1), 0.06, 0), M.stone, Q(x, 4.78, 2.33));
    // the set-off: a sloped weathering back from the lower shaft's face to the upper one's
    b.add(vary(wedge(1.22, 0.55, 0.55), 0.06, 0), M.stone, Q(x, 5.275, 2.03));
    b.add(vary(boxC(1.04, 3.4, 1.55), -0.03, 0), M.blocks, Q(x, 7.0, 0.98));
    b.add(vary(boxC(1.36, 0.42, 1.85), 0.07, 0), M.stone, Q(x, 8.9, 1.05));
    // an iron ring under the capital with a short chain and a hook hanging from it
    b.add(new THREE.TorusGeometry(0.2, 0.05, 5, 10), M.iron, Q(x, 8.35, 1.8));
    for (let i = 0; i < 7; i++) b.add(new THREE.TorusGeometry(0.09, 0.03, 4, 6), M.iron, Q(x, 8.05 - i * 0.16, 1.82, i % 2 ? Math.PI / 2 : 0));
    b.add(new THREE.TorusGeometry(0.15, 0.045, 5, 10, Math.PI * 1.3), M.iron, Q(x, 6.9, 1.82, 0, 1, 0, Math.PI * 0.85));
  }
  // the cornice: a frieze course, dentils under a projecting corona, a cap; it spans the buttresses
  b.add(vary(boxC(12.4, 0.5, 1.15), -0.02, 0), M.blocks, Q(0, 9.35, 0.78));
  for (let i = 0; i < 25; i++) b.add(vary(boxC(0.24, 0.2, 0.3), 0.04 + (i % 2) * 0.02, 0), M.stone, Q(-6.0 + i * 0.5, 9.7, 1.36));
  b.add(vary(boxC(13.0, 0.36, 1.75), 0.06, 0), M.stone, Q(0, 9.98, 0.9));
  b.add(vary(boxC(13.2, 0.14, 1.85), 0.12, 0), M.stone, Q(0, 10.23, 0.88));
  // three courses over it, each set back and narrower, into the cliff
  for (let k = 0; k < 3; k++) b.add(vary(boxC(11.6 - k * 1.6, 0.62, 2.6 - k * 0.45), -0.02 + k * 0.03, 0), M.blocks, Q(0, 10.6 + k * 0.62, 0.0 - k * 0.22));
  // the flue stack the furnace breathes out of: dressed blocks, a band, a cap and its sooty mouth
  b.add(vary(boxC(2.3, 3.4, 1.6), -0.04, 0), M.blocks, Q(0, 12.0, -0.1));
  b.add(vary(boxC(2.5, 0.16, 1.8), 0.06, 0), M.stone, Q(0, 12.6, -0.1));
  b.add(vary(boxC(2.6, 0.24, 1.9), 0.1, 0), M.stone, Q(0, 13.8, -0.1));
  b.add(boxC(1.6, 0.06, 0.9), M.soot, Q(0, 13.95, -0.1));
  // the stone threshold and its step
  b.add(vary(boxC(5.2, 0.24, 1.9), 0.04, 0), M.stone, Q(0, 0.12, 1.25));
  b.add(vary(boxC(3.8, 0.16, 0.7), 0.08, 0), M.stone, Q(0, 0.32, 2.35));
  // the masonry can't be walked into
  world.addCollider({ ...xzW(0, 1.1), hw: 10.8, hd: 1.05, ry: -F.ry });
  for (const sd of [-1, 1]) world.addCollider({ ...xzW(sd * 5.3, 1.45), hw: 0.85, hd: 1.3, ry: -F.ry });

  // ---- the furnace (F2): a deep throat in three stepped rings darkening inwards, a coal bed along its foot ----
  // (its own glowing materials, driven by the finale: the steps' faces and walls deep red to orange, the back near
  // black-red, the coals a hot yellow)
  // (no lamp light on them: the big light would wash every step to one tone; their glow is their own)
  // (look round 4, R4-L4: the order turned round. The heart is the hottest pixel in the world, a white-yellow, the
  // middle step a yellow-orange, the outer step orange at the rim; they were deep reds, darkest at the back, and the
  // open mouth read as a dull brick disc beside the lava. THROAT below is each step's emissive, glow and lift when
  // fully lit, from the back disc outwards; the mottle stays on the outer two only)
  const THROAT = { emissive: [[1.7, 1.08, 0.34], [1.6, 0.66, 0.13], [1.2, 0.32, 0.05]], glow: [0.75, 0.5, 0.3], lift: [0.22, 0.12, 0], mottle: [0.45, 0.5, 0.7], day: 0.9, night: 0.68 };
  const throat = [0, 1, 2].map((i) => makeMaterial({
    ramp: 'fforges.furnace', grain: i ? 0.5 : 0.15, mottle: THROAT.mottle[i], mottleScale: 3 + i, snow: 0, wet: 0, outline: i ? 1 : 0, lift: -0.5, sunK: 0.04, skyK: 0.04, lampK: 0,
    emissive: THROAT.emissive[i], emissiveDay: 0, emissiveNight: 0, glow: THROAT.glow[i], emissiveFlicker: 'brazier', heat: 0, heatId: `great:throat${i}`, speckle: i ? 0.3 : 0,
  }));
  const steps = [[DOOR_R + 0.08, 3.0, 1.0], [3.0, 2.55, 0.74], [2.55, 2.1, 0.5]];
  // the open leaf's hot edge (R2-F1): the outer step's glow, with a per-vertex tone so its outer line runs hotter
  const edgeHot = makeVaryingMaterial({
    ramp: 'fforges.furnace', grain: 0.2, mottle: 0.3, mottleScale: 6, snow: 0, wet: 0, outline: 0, lift: -0.5, sunK: 0.04, skyK: 0.04, lampK: 0,
    emissive: [0.4, 0.045, 0.008], emissiveDay: 0, emissiveNight: 0, glow: 0.18, emissiveFlicker: 'brazier', heat: 0, heatId: 'great:edge', speckle: 0,
  });
  steps.forEach(([r0, r1, z], i) => {
    const m = throat[2 - i];
    b.add(new THREE.RingGeometry(r1, r0, 40, 1), m, Q(0, DY, z));
    b.add(inside(new THREE.CylinderGeometry(r1, r1, 0.26, 40, 1, true).rotateX(Math.PI / 2)), m, Q(0, DY, z - 0.13));
  });
  b.add(new THREE.CircleGeometry(2.12, 36), throat[0], Q(0, DY, 0.37));
  // the furnace's floor: a shelf along the throat's foot the coals heap on
  b.add(boxC(4.6, 0.3, 0.75), M.soot, Q(0, 0.5, 0.85));
  const bed = [];
  for (let i = 0; i < 46; i++) {
    const x = rng.float(-2.4, 2.4), z = rng.float(0.55, 1.15);
    const lift = (1 - (x / 2.6) ** 2) * 0.5;
    const y = 0.62 + lift * rng.float(0.3, 1);
    const r = rng.float(0.1, 0.19);
    b.add(rock(r, 700 + i, 0.75), M.coal, Q(x, y, z, rng.float(0, TAU)));
    const w = W(x, y, z);
    bed.push({ x: w[0], y: w[1], z: w[2], r, th: Math.abs(x) / 2.6 + rng.float(-0.1, 0.1) });
  }
  bed.sort((p, q) => p.th - q.th);
  // the hot seam: a band in the gap round the shut door's rim (it beats in the finale's first seconds, then fades as
  // the door opens: the throat's own steps take over)
  const seam = makeMaterial({
    ramp: 'fforges.ember', grain: 0.35, mottle: 0.4, mottleScale: 10, snow: 0, wet: 0, outline: 0, lift: 0.18, sunK: 0.15, skyK: 0.1, lampK: 0,
    emissive: [1.7, 0.52, 0.12], emissiveDay: 0, emissiveNight: 0, glow: 1.1, emissiveFlicker: 'brazier', heat: 0, heatId: 'great:seam', speckle: 0.6,
  });
  b.add(new THREE.RingGeometry(DOOR_R - 0.14, DOOR_R + 0.07, 44), seam, Q(0, DY, 1.02));
  // cold ash spilled out under the door over the threshold and the terrace, dead coals in it
  for (let i = 0; i < 9; i++) {
    const x = rng.float(-2.6, 2.6), z = rng.float(2.0, 3.6) + Math.abs(x) * -0.25;
    b.add(vary(blob(rng.float(0.35, 0.7), { detail: 1, seed: 300 + i, squash: 0.18, flatBottom: 0.2 }), rng.float(-0.04, 0.06), 0), M.ash, Q(x, 0.02, z, rng.float(0, TAU), [1.6, 1, 1]));
  }
  for (let i = 0; i < 18; i++) b.add(rock(rng.float(0.05, 0.1), 760 + i, 0.7), M.coal, Q(rng.float(-2.2, 2.2), 0.06, rng.float(1.9, 3.8), rng.float(0, TAU)));

  // ---- the great anvil: cart-sized, on a low stone pad ----
  const an = L.SITES.greatAnvil;
  const [ax, az] = L.toLocal(F, an.x, an.z);
  const AS = 2.6;
  b.add(boxC(2.6, 0.18, 1.6), M.blocks, Q(ax, 0.09, az));
  const aTop = anvil(b, M, Q(ax, 0.18, az, 0.12), AS) + 0.18;
  const anvilW = W(ax, aTop, az);
  world.addCollider({ x: an.x, z: an.z, hw: 1.3, hd: 0.8, ry: -(F.ry + 0.12) });
  ground.add({ x: an.x, z: an.z, rx: 1.45, rz: 0.95, ry: F.ry, box: true, lean: 0.3, strength: 0.85 });

  // ---- the two giant bellows, their nozzles into the buttresses' flanks, worked by rocking arms on tall A-frames ----
  // (look round 1: the frames 5.4 m and chunky so they read at play zoom; set 2 m further out for the buttresses)
  const BS = 3.0;
  const bellows = [];
  const arms = [];
  const FT = 5.4; // the frames' top
  for (const sd of [-1, 1]) {
    const hx = sd * 6.6, hz = 2.25; // the hinge (nozzle end) against the buttress
    const r = sd < 0 ? Math.PI : 0; // the wide end out away from the door
    const gy = 0.55;
    b.add(vary(boxC(3.6, 0.5, 2.0), 0.02, 0), M.blocks, Q(hx + sd * 1.55, 0.25, hz));
    b.add(vary(boxC(3.75, 0.1, 2.12), 0.08, 0), M.stone, Q(hx + sd * 1.55, 0.53, hz));
    const Pb = Q(hx, gy, hz, r, BS);
    bellowsBase(b, M, Pb, { fh: 0, post: false });
    // the nozzle's iron collar where it goes into the buttress
    b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 10).rotateZ(Math.PI / 2), M.iron, Q(hx - sd * 0.62, gy + 0.06, hz));
    const base = Q(hx, gy, hz, r);
    bellows.push({ base, s: BS, lever: null, comp: 0, hinge: W(hx, gy, hz) });
    // the A-frame over the bellows' middle: two raking legs a side on stone pads, a cross tie, the bearing on top
    const fx0 = hx + sd * 1.7;
    for (const zz of [-1.0, 1.0]) {
      for (const lx of [-1.05, 1.05]) {
        b.add(beam([fx0 + lx, 0.45, hz + zz * 1.2], [fx0, FT - 0.05, hz + zz * 0.28], 0.26, 0.26), M.timber, P);
        b.add(vary(boxC(0.46, 0.12, 0.46), 0.04, 0), M.stone, Q(fx0 + lx, 0.5, hz + zz * 1.2));
      }
      b.add(boxC(1.3, 0.16, 0.18), M.timber, Q(fx0, FT * 0.48, hz + zz * 0.78));
    }
    b.add(boxC(0.3, 0.3, 0.95), M.timber, Q(fx0, FT, hz));
    b.add(boxC(0.34, 0.06, 1.0), M.iron, Q(fx0, FT + 0.16, hz));
    b.add(pole([fx0, FT, hz - 0.6], [fx0, FT, hz + 0.6], 0.07, 6), M.iron, P);
    // the arm: a beam rocking on the frame's top, chained to the top board at its outer end, a stone weight inward
    const ab = new FBuilder();
    const AL = 1.45;
    ab.add(boxC(AL * 2, 0.3, 0.3), M.timber, at(0, 0, 0));
    for (const e of [-1, 1]) ab.add(boxC(0.12, 0.36, 0.36), M.iron, at(e * AL, 0, 0));
    // the chain down to the top board (outer end) and the counterweight (inner end)
    for (let i = 0; i < 20; i++) ab.add(new THREE.TorusGeometry(0.08, 0.028, 4, 6), M.iron, at(sd * AL, -0.15 - i * 0.2, 0, i % 2 ? Math.PI / 2 : 0));
    for (let i = 0; i < 4; i++) ab.add(new THREE.TorusGeometry(0.08, 0.028, 4, 6), M.iron, at(-sd * AL, -0.15 - i * 0.2, 0, i % 2 ? Math.PI / 2 : 0));
    ab.add(vary(boxC(0.85, 0.72, 0.85), 0.02, 0), M.stone, at(-sd * AL, -1.3, 0));
    ab.add(boxC(0.92, 0.1, 0.92), M.iron, at(-sd * AL, -0.93, 0));
    const ag = ab.build({ name: `forges:great:arm${sd < 0 ? 'W' : 'E'}` });
    ag.matrixAutoUpdate = false;
    scene.add(ag);
    arms.push({ g: ag, base: Q(fx0, FT, hz), sd });
    const [wx, wz] = [W(hx + sd * 1.55, 0, hz)[0], W(hx + sd * 1.55, 0, hz)[2]];
    world.addCollider({ x: wx, z: wz, hw: 1.85, hd: 1.25, ry: -F.ry });
    ground.add({ x: wx, z: wz, rx: 2.1, rz: 1.35, ry: F.ry, box: true, lean: 0.3, strength: 0.75 });
  }

  // ---- the hoist: a tall post with a jib reaching over towards the anvil, a pulley, the chain and its hook ----
  // (the plan's spot stood in front of the door from az 45: it is set beside the east bellows instead)
  const [hx, hz] = [8.35, 4.7];
  const hw = W(hx, 0, hz);
  const ho = { x: hw[0], z: hw[2] };
  b.add(boxC(1.0, 0.3, 1.0), M.blocks, Q(hx, 0.15, hz));
  b.add(box(0.3, 5.6, 0.3), M.timber, Q(hx, 0.2, hz));
  b.add(boxC(3.6, 0.26, 0.26), M.timber, Q(hx - 1.6, 5.5, hz));
  b.add(beam([hx, 3.6, hz], [hx - 1.7, 5.4, hz], 0.18, 0.18), M.timber, P);
  b.add(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12).rotateX(Math.PI / 2), M.iron, Q(hx - 3.25, 5.3, hz));
  b.add(boxC(0.06, 0.4, 0.2), M.iron, Q(hx - 3.25, 5.45, hz));
  for (let i = 0; i < 16; i++) b.add(new THREE.TorusGeometry(0.065, 0.022, 4, 6), M.iron, Q(hx - 3.5, 5.15 - i * 0.16, hz, i % 2 ? Math.PI / 2 : 0));
  b.add(new THREE.TorusGeometry(0.16, 0.05, 5, 10, Math.PI * 1.3), M.iron, Q(hx - 3.5, 2.45, hz, 0, 1, 0, Math.PI * 0.85));
  // the windlass at the post's foot: a drum, two cranks, the chain wound on it
  for (const sd of [-0.45, 0.45]) b.add(box(0.12, 1.0, 0.12), M.timber, Q(hx + 0.55, 0.2, hz + sd));
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.8, 10).rotateX(Math.PI / 2), M.timber, Q(hx + 0.55, 1.0, hz));
  b.add(new THREE.CylinderGeometry(0.21, 0.21, 0.5, 10, 1, true).rotateX(Math.PI / 2), M.iron, Q(hx + 0.55, 1.0, hz));
  for (const sd of [-0.52, 0.52]) b.add(boxC(0.05, 0.4, 0.05), M.iron, Q(hx + 0.55, 0.85, hz + sd));
  world.addCollider({ x: ho.x, z: ho.z, r: 0.45 });
  ground.add({ x: ho.x, z: ho.z, rx: 0.8, rz: 0.7, lean: 0.4, strength: 0.7 });
  // a coal heap at the terrace's west end, past the west bellows
  heap(b, M, Q(-10.0, 0, 4.5), { r: 1.0, h: 0.65, n: 36, mat: 'coal', seed: 71, size: [0.08, 0.15] });

  if (!shared) scene.add(b.build({ name: 'forges:great', renderOrder: -1 }));

  // ---- the door: a riveted iron disc hinged on its west side (its own group, swung by the finale) ----
  // (look round 1, F1: iron in four tones: a heavy rust rim, soot and iron panels between eight straps, steel rivets
  // in rows, a raised band, the boss and a big ring handle; its back dark iron on braces with a hot rim that glows
  // with the furnace, so the open leaf reads as iron, never a pale disc)
  const db = new FBuilder();
  const dr = DOOR_R - 0.12; // a hand's gap to the ring: the hot seam shows through it
  const D = (x, y, z, ry = 0, sc = 1, rx = 0, rz = 0) => at(dr + x, y, z, ry, sc, rx, rz);
  // (look round 2, R2-F1: a leaf 0.3 m thick: its edge in two tones, the front half the rim's rust, the back half dark
  // iron; the front face at z 0.13 as before, the back at -0.17)
  db.add(new THREE.CircleGeometry(dr, 40), M.iron, D(0, 0, 0.13));
  db.add(vary(new THREE.CylinderGeometry(dr, dr, 0.13, 40, 1, true).rotateX(Math.PI / 2), 0.07), M.rust, D(0, 0, 0.065));
  db.add(vary(new THREE.CylinderGeometry(dr, dr, 0.17, 40, 1, true).rotateX(Math.PI / 2), -0.04), M.iron, D(0, 0, -0.085));
  // the panels between the straps: soot and iron in turn, a little proud of the plate
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * TAU + 0.2;
    db.add(new THREE.RingGeometry(0.85, dr - 0.3, 6, 1, a0 + 0.06, TAU / 8 - 0.12), i % 2 ? M.soot : M.iron, D(0, 0, 0.14));
  }
  // the rim: a heavy rounded rust band round the edge, a ring of rivets on it
  db.add(new THREE.TorusGeometry(dr - 0.14, 0.13, 6, 44), M.rust, D(0, 0, 0.12));
  // the raised band at two thirds, iron, with its rivets
  db.add(new THREE.TorusGeometry(dr * 0.6, 0.09, 5, 36), M.brass, D(0, 0, 0.15));
  // eight radial straps, each with three rivets along it
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.2;
    db.add(boxC(dr - 0.95, 0.24, 0.1), i % 2 ? M.iron : M.rust, D(Math.cos(a) * (0.62 + (dr - 0.95) / 2), Math.sin(a) * (0.62 + (dr - 0.95) / 2), 0.19, 0, 1, 0, a));
    for (const rr of [1.15, 1.95, 2.65]) db.add(new THREE.SphereGeometry(0.06, 5, 3), M.steel, D(Math.cos(a) * rr, Math.sin(a) * rr, 0.25));
  }
  for (const [rr, n, z] of [[dr - 0.14, 44, 0.26], [dr * 0.6, 28, 0.24]]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      db.add(new THREE.SphereGeometry(0.06, 5, 3), M.steel, D(Math.cos(a) * rr, Math.sin(a) * rr, z));
    }
  }
  // the boss, a grille in it (the peep at the fire), a brass collar
  db.add(new THREE.CylinderGeometry(0.72, 0.84, 0.3, 18).rotateX(Math.PI / 2), M.iron, D(0, 0, 0.27));
  db.add(new THREE.TorusGeometry(0.8, 0.05, 4, 20), M.brass, D(0, 0, 0.2));
  for (let i = -2; i <= 2; i++) db.add(boxC(0.08, 0.72 - Math.abs(i) * 0.1, 0.06), M.soot, D(i * 0.2, 0, 0.43));
  // the great ring handle on a lug east of the boss: steel, thick enough to read
  db.add(boxC(0.24, 0.36, 0.26), M.iron, D(1.4, 0.12, 0.3));
  db.add(new THREE.TorusGeometry(0.58, 0.11, 6, 16), M.steel, D(1.4, -0.48, 0.42, 0, 1, 0.35, 0));
  // three hinge straps from the hinge side across the face, their pins in the hinge barrels
  for (const yy of [-2.0, 0, 2.0]) {
    const half = Math.sqrt(Math.max(0.1, dr * dr - yy * yy));
    db.add(boxC(half * 1.25, 0.36, 0.1), M.rust, D(-half + (half * 1.25) / 2 - 0.05, yy, 0.2));
    db.add(new THREE.CylinderGeometry(0.17, 0.17, 0.52, 10), M.iron, D(-half - 0.05, yy, 0.0));
    for (const t of [0.25, 0.6, 0.95]) db.add(new THREE.SphereGeometry(0.06, 5, 3), M.steel, D(-half + half * 1.25 * t, yy, 0.27));
  }
  // the back (look round 2, R2-F1: the open leaf is the biggest shape in the finale's close, so it reads as an iron
  // leaf, not a disc): a dark plate in soot and iron sectors, eight radial ribs (none upright or level: never a cross)
  // meeting at a hub, a raised flange near the rim and a band at two thirds, rivet rows on all of them that catch the
  // furnace light, the hinge straps wrapping round the edge onto the back, and the hot edge only on the fire side: a
  // two-tone line along the hinge half of the rim (the side by the throat when it is open), fading to nothing
  const BZ = -0.17; // the back face
  const RIB = (k) => Math.PI / 8 + (k * TAU) / 8;
  db.add(vary(new THREE.CircleGeometry(dr, 40).rotateY(Math.PI), -0.16), M.iron, D(0, 0, BZ));
  for (let k = 0; k < 8; k++) {
    // the plates between the bands, a hair proud, a little apart in tone (a ring built on the back is mirrored, so
    // its angles run the other way round)
    const a0 = Math.PI - RIB(k + 1);
    db.add(vary(new THREE.RingGeometry(1.2, dr - 0.3, 5, 1, a0 + 0.03, TAU / 8 - 0.06).rotateY(Math.PI), [-0.16, -0.13, -0.18, -0.14, -0.17, -0.12, -0.18, -0.14][k]), M.iron, D(0, 0, BZ - 0.006));
  }
  // the flange round the rim: a square-section ring, a lit upper face and a dark lower one
  db.add(vary(new THREE.TorusGeometry(dr - 0.2, 0.1, 4, 48).scale(1, 1, 0.8), 0.02), M.iron, D(0, 0, BZ));
  // the boss plate in the middle: a round plate a little proud, a ring of rivets round its edge, a square nut
  db.add(vary(new THREE.CylinderGeometry(1.2, 1.24, 0.06, 24).rotateX(-Math.PI / 2), -0.04), M.iron, D(0, 0, BZ - 0.03));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.1;
    db.add(new THREE.SphereGeometry(0.05, 4, 2), M.steel, D(Math.cos(a) * 1.06, Math.sin(a) * 1.06, BZ - 0.07));
  }
  db.add(vary(boxC(0.34, 0.34, 0.1), -0.08), M.steel, D(0, 0, BZ - 0.1, 0, 1, 0, 0.6));
  // the radial bands: riveted stiffeners from the boss plate out to the flange, widening to the rim (no spokes meet
  // at a hub: a wheel is the wrong read), a tone up so they catch the light
  for (let k = 0; k < 8; k++) {
    const a = RIB(k);
    const r0 = 1.22, r1 = dr - 0.24, L = r1 - r0;
    const band = new THREE.BoxGeometry(L, 0.34, 0.09);
    const pp = band.attributes.position;
    for (let i = 0; i < pp.count; i++) if (pp.getX(i) < 0) pp.setY(i, pp.getY(i) * 0.6);
    band.computeVertexNormals();
    db.add(vary(band, 0.06), M.iron, D(Math.cos(a) * (r0 + L / 2), Math.sin(a) * (r0 + L / 2), BZ - 0.045, 0, 1, 0, a));
    for (const rr of [1.5, 2.0, 2.5]) db.add(new THREE.SphereGeometry(0.055, 4, 2), M.steel, D(Math.cos(a) * rr, Math.sin(a) * rr, BZ - 0.095));
  }
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU + 0.07;
    db.add(new THREE.SphereGeometry(0.055, 4, 2), M.steel, D(Math.cos(a) * (dr - 0.2), Math.sin(a) * (dr - 0.2), BZ - 0.07));
  }
  // the hinge straps wrap round the edge onto the back: rust in two tones (a lit top), a rounded end, rivets
  for (const yy of [-2.0, 0, 2.0]) {
    const half = Math.sqrt(Math.max(0.1, dr * dr - yy * yy));
    const len = Math.min(half * 1.05, half - 0.8);
    db.add(vary(boxC(0.09, 0.36, 0.42), -0.08), M.rust, D(-half - 0.02, yy, -0.04));
    db.add(vary(boxC(len, 0.34, 0.07), -0.06), M.rust, D(-half + len / 2 - 0.05, yy, BZ - 0.1));
    db.add(vary(boxC(len, 0.05, 0.075), -0.16), M.rust, D(-half + len / 2 - 0.05, yy - 0.15, BZ - 0.1));
    db.add(vary(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10).rotateX(Math.PI / 2), -0.06), M.rust, D(-half + len - 0.05, yy, BZ - 0.1));
    for (const t of [0.2, 0.55, 0.9]) db.add(new THREE.SphereGeometry(0.06, 4, 2), M.steel, D(-half - 0.05 + len * t, yy, BZ - 0.15));
  }
  // the hot edge: two thin bands on the back along its rim, an outer hot orange line and an inner deep red one, on
  // the hinge half only and tapering to nothing towards the free edge (its own glowing material, driven with the
  // throat)
  {
    const pos = [], col = [];
    const N = 36, span = 1.75; // half the arc (radians) either side of the hinge
    const band = (rIn, rOut, tone, k) => {
      for (let i = 0; i < N; i++) {
        const u0 = -1 + (2 * i) / N, u1 = -1 + (2 * (i + 1)) / N;
        const f0 = Math.cos((u0 * Math.PI) / 2), f1 = Math.cos((u1 * Math.PI) / 2); // 1 at the hinge, 0 at the ends
        const a0 = Math.PI + u0 * span, a1 = Math.PI + u1 * span;
        const w0 = (rOut - rIn) * Math.min(1, f0 * 1.6), w1 = (rOut - rIn) * Math.min(1, f1 * 1.6);
        const o0 = rIn + (rOut - rIn - w0) * k, o1 = rIn + (rOut - rIn - w1) * k;
        const P = (r, a) => [Math.cos(a) * r, Math.sin(a) * r, 0];
        const q = [P(o0, a0), P(o0 + w0, a0), P(o1 + w1, a1), P(o1, a1)];
        // facing the back (-z): wound clockwise as seen from the front
        for (const j of [0, 2, 1, 0, 3, 2]) pos.push(...q[j]);
        for (const j of [0, 2, 1, 0, 3, 2]) col.push(0.5 + tone * (j === 0 || j === 1 ? f0 : f1), 0, 0);
      }
    };
    band(dr - 0.065, dr - 0.008, 0.6, 1); // the outer line, at the very rim
    band(dr - 0.125, dr - 0.065, 0.12, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    db.add(g, edgeHot, D(0, 0, BZ - 0.004));
  }
  const door = db.build({ name: 'forges:great:door' });
  door.matrixAutoUpdate = false;
  scene.add(door);
  // the door's hinge: its west edge at the ring
  const hinge = Q(-dr, DY, ZF - 0.13);
  const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
  function setDoor(angle, shake = 0) {
    _m.copy(hinge).multiply(_r.makeRotationY(-angle));
    if (shake) _m.multiply(_r.makeTranslation(shake * 0.04, 0, shake * 0.02));
    door.matrix.copy(_m);
    door.matrixWorldNeedsUpdate = true;
  }

  // ---- the lit coals in the furnace (its own glowing material) ----
  const coalMesh = new THREE.InstancedMesh(rock(1, 79, 0.8), hot.coals, bed.length);
  coalMesh.name = 'forges:great:coals';
  for (let i = 0; i < bed.length; i++) {
    const p = bed[i];
    coalMesh.setMatrixAt(i, at(p.x, p.y + 0.01, p.z, i * 1.3, [p.r * 1.12, p.r * 0.95, p.r * 1.12]));
  }
  coalMesh.computeBoundingSphere();
  scene.add(coalMesh);

  // ---- the reforge's pieces on the anvil: head, haft and grip, glowing; and the whole hammer once joined ----
  const hotIron = makeMaterial({ ramp: 'fforges.ember', grain: 0.3, snow: 0, wet: 0, outline: 0.6, lift: 0.1, sunK: 0.2, emissive: [1.2, 0.42, 0.1], emissiveDay: 1, emissiveNight: 0.3, glow: 0.55, heat: 0.4, heatId: 'reforge', speckle: 0.4 });
  const pb = (fn, name) => {
    const bb = new FBuilder();
    fn(bb);
    const gg = bb.build({ name: `forges:great:reforge:${name}` });
    gg.matrixAutoUpdate = false;
    gg.visible = false;
    scene.add(gg);
    return gg;
  };
  const RF = {
    head: pb((bb) => {
      bb.add(boxC(0.62, 0.3, 0.3), hotIron, null);
      for (const sx of [-0.2, 0.2]) bb.add(boxC(0.06, 0.32, 0.32), hotIron, at(sx, 0, 0));
    }, 'head'),
    haft: pb((bb) => bb.add(boxC(0.07, 0.07, 1.1), hotIron, null), 'haft'),
    grip: pb((bb) => {
      bb.add(boxC(0.09, 0.09, 0.36), hotIron, null);
      bb.add(new THREE.SphereGeometry(0.07, 6, 4), hotIron, at(0, 0, -0.21));
    }, 'grip'),
  };
  const aFrame = Q(ax, aTop - 0.002, az, 0.12);
  function placePiece(gg, x, z, ry, lift = 0) {
    gg.matrix.copy(aFrame).multiply(_r.makeTranslation(x, 0.05 + lift, z)).multiply(new THREE.Matrix4().makeRotationY(ry));
    gg.matrixWorldNeedsUpdate = true;
  }

  // ---- lights: the big one that floods the north wall, and the reforge's flash ----
  const big = engine.addLight({ pos: W(0, DY - 0.6, 3.0), radius: BIG.radius, color: BIG.color, intensity: 0, flicker: 'brazier', flickerAmt: 0.18, night: false, on: false, seed: 61, priority: 1 });
  const RAKE = { radius: 8.5, color: '#ffb864', intensity: 2.6 };
  const rake = engine.addLight({ pos: W(0, 0.5, 6.2), radius: RAKE.radius, color: RAKE.color, intensity: 0, flicker: 'brazier', flickerAmt: 0.14, night: false, on: false, seed: 63 });
  const flash = engine.addLight({ pos: [anvilW[0], anvilW[1] + 0.6, anvilW[2]], radius: 9, color: '#ffd890', intensity: 0, night: false, on: false, seed: 62 });

  // ---- state ----
  const st = { mode: 'cold', fin: null, rf: null, lift: null, open: 0, heat: 0, roar: 0, pumpK: 0, pumpT: 0, flashK: 0, done: false, lastT: -1, t: 0, strokes: [] };
  const vis = { open: 0, ring: 0, inside: 0, light: 0, flames: 0, sparks: 0, pump: 0, pumpT: 0, shake: 0 };

  /** the finale's look at time T (pure) */
  function finAt(T, o) {
    // the ring: three heartbeats up to a steady glow, then the furnace inside once the door opens
    let ring = 0;
    FIN.beats.forEach((b0, i) => {
      if (T >= b0) ring = Math.max(ring, (0.25 + 0.2 * i) + 0.35 * Math.exp(-(T - b0) * 2.5));
    });
    ring = Math.min(1, ring + smoothstep(FIN.roar - 0.4, FIN.open, T) * 0.3);
    const k = smoothstep(FIN.open, FIN.opened, T);
    // the swing: an ease with a little bounce settling at the end
    const ease = k < 1 ? 1 - Math.pow(1 - k, 3) : 1;
    const bounce = T > FIN.opened - 0.6 ? Math.sin((T - FIN.opened + 0.6) * 9) * Math.exp(-(T - FIN.opened + 0.6) * 4) * 0.05 : 0;
    o.open = clamp(ease + bounce, 0, 1.06);
    o.ring = ring;
    o.inside = Math.max(ring * 0.6, smoothstep(FIN.open, FIN.open + 1.6, T));
    o.light = Math.max(ring * 0.25, smoothstep(FIN.open, FIN.open + 2.4, T));
    o.flames = smoothstep(FIN.open + 0.4, FIN.open + 2.0, T) * (1 + 0.5 * Math.exp(-Math.max(0, T - FIN.open - 1.2) * 0.8));
    o.sparks = smoothstep(FIN.open + 0.5, FIN.open + 2.2, T);
    o.pump = smoothstep(FIN.pump, FIN.pump + 1, T);
    o.pumpT = Math.max(0, T - FIN.pump) / 2.2;
    o.shake = T > FIN.roar && T < FIN.open + 0.3 ? Math.sin(T * 60) * (1 - (T - FIN.roar) / (FIN.open + 0.3 - FIN.roar)) : 0;
    o.roar = T >= FIN.roar ? Math.exp(-(T - FIN.roar) * 0.7) : 0;
    return o;
  }
  function litLook(o) {
    o.open = 1;
    o.ring = 1;
    o.inside = 1;
    o.light = 1;
    o.flames = 1;
    o.sparks = 1;
    o.pump = 0.7;
    o.pumpT = st.t / 3;
    o.shake = 0;
    o.roar = 0;
    return o;
  }
  function coldLook(o) {
    o.open = o.ring = o.inside = o.light = o.flames = o.sparks = o.pump = o.shake = o.roar = 0;
    o.pumpT = 0;
    return o;
  }

  const api = {
    FIN,
    REFORGE,
    vis,
    lights: 3,
    bellows,
    bed,
    anchors: {
      door: (() => { const p = W(0, DY, ZF + 0.2); return { x: p[0], y: p[1], z: p[2], r: DOOR_R }; })(),
      front: (() => { const p = W(0, 0, 3.2); return { x: p[0], y: p[1], z: p[2] }; })(),
      anvil: { x: anvilW[0], y: y0, z: anvilW[2], ry: F.ry + 0.12, top: anvilW[1] },
      bellows: bellows.map((B) => ({ x: B.hinge[0], y: B.hinge[1], z: B.hinge[2] })),
      hoist: { x: ho.x, y: y0, z: ho.z, hook: W(hx - 3.5, 2.45, hz) },
      ghost: { ...L.SITES.ghost, y: y0 },
      rest: { ...L.SITES.tortoiseRest, y: y0 },
    },
    /** the finale's part at t seconds (pure; call it every frame of the finale). finale(null) ends a preview */
    finale(t, o = {}) {
      if (t === null || t === undefined) {
        const was = st.fin;
        st.fin = null;
        if (was !== null && was >= FIN.open) api.open(true);
        else if (was !== null) api.open(st.done);
        return null;
      }
      st.fin = Math.max(0, t);
      if (st.fin >= FIN.lit) st.done = true;
      return FIN.end;
    },
    /** the reforge at t seconds into the smith's act (pure); reforge(null) clears it */
    reforge(t, o = {}) {
      st.rf = t === null || t === undefined ? null : Math.max(0, t);
      // o.lift: when the joined hammer leaves the anvil (the smith takes it); default REFORGE.lift
      if (o && Number.isFinite(o.lift)) st.lift = o.lift;
      else if (st.rf === null) st.lift = null;
      return REFORGE.end;
    },
    /** jump: open and roaring (true) or shut and cold (false) */
    open(on = true) {
      st.mode = on ? 'lit' : 'cold';
      st.done = !!on;
      st.fin = null;
      return st.mode;
    },
    reset() {
      st.mode = 'cold';
      st.fin = null;
      st.rf = null;
      st.lift = null;
      st.done = false;
      st.strokes.length = 0;
    },
    state: () => ({ mode: st.mode, finale: st.fin, reforge: st.rf, done: st.done, vis: { ...vis } }),
    /** (look round 4) how lit the furnace is right now, 0..1 (the sky's town fill reads it every frame) */
    get light() {
      return vis.light;
    },
    /** a strike on the great anvil (the smith's 'strike' event near it): a ring */
    strike(e) {
      if (Math.hypot(e.x - anvilW[0], e.z - anvilW[2]) > 2.2) return;
      st.strokes.push(st.t);
      if (st.strokes.length > 4) st.strokes.shift();
      world.emit('anvil', { n: 6, note: 'C4', hz: 261.63, x: anvilW[0], y: anvilW[1], z: anvilW[2], k: 1, source: 'forges', by: 'strike' });
    },
    slam(e) {
      if (Math.hypot(e.x - anvilW[0], e.z - anvilW[2]) > 3.2) return;
      st.strokes.push(st.t);
      if (st.strokes.length > 4) st.strokes.shift();
      world.emit('anvil', { n: 6, note: 'C4', hz: 261.63, x: anvilW[0], y: anvilW[1], z: anvilW[2], k: 0.8, source: 'forges', by: 'slam' });
    },
    update(dt, t) {
      st.t = t;
      if (st.fin !== null) {
        finAt(st.fin, vis);
        // the finale's moments (events for sound and the folk), crossing forward only
        const was = st.lastT;
        const cross = (b) => was >= 0 && was < b && st.fin >= b;
        FIN.beats.forEach((b0, i) => cross(b0) && world.emit('greatForge', { what: 'glow', k: i + 1, source: 'forges' }));
        if (cross(FIN.roar)) world.emit('greatForge', { what: 'roar', source: 'forges' });
        if (cross(FIN.open)) world.emit('greatForge', { what: 'open', source: 'forges' });
        if (cross(FIN.lit)) world.emit('greatForge', { what: 'lit', source: 'forges' });
        st.lastT = st.fin;
      } else {
        st.lastT = -1;
        if (st.mode === 'lit') litLook(vis);
        else coldLook(vis);
      }
      setDoor(vis.open * FIN.angle, vis.shake);
      // the hot materials, the coals' glow, the light
      const pumpK = vis.pump * (0.5 - 0.5 * Math.cos(vis.pumpT * TAU));
      const hk = Math.max(vis.ring * 0.9, vis.inside) * (1 + 0.25 * pumpK + 0.3 * vis.roar);
      hot.drive(hk, vis.inside);
      const sk = vis.ring * (1 - 0.9 * Math.min(1, vis.open)) * (1 + 0.3 * vis.roar);
      seam.uniforms.uEmissiveDay.value = 0.55 * sk;
      seam.uniforms.uEmissiveNight.value = 0.35 * sk;
      seam.uniforms.uLift.value = -0.4 + 0.5 * Math.min(1, sk);
      seam.uniforms.uHeat.value = 0.5 * sk;
      // the furnace's back: a deep glowing red with the ramp's own mottle showing (not a flat yellow disc), so the
      // coals and the flames in front of it read
      // the throat's three steps (outer to inner) and its back: each its own glow, so the depth reads in tones
      // (the walls lit from the coals, darkening inwards), never one flat disc
      const tk = Math.max(vis.inside, vis.ring * 0.35) * (1 + 0.2 * pumpK + 0.25 * vis.roar);
      throat.forEach((m, i) => {
        const u = m.uniforms;
        // (R4-L4) cold they sit in the ramp's two darkest tones; lit, the back climbs to its top
        const t1 = Math.min(1, tk);
        u.uEmissiveDay.value = THROAT.day * tk;
        u.uEmissiveNight.value = (THROAT.night - THROAT.day) * tk;
        u.uLift.value = -0.5 + (0.5 + THROAT.lift[i]) * t1;
        u.uHeat.value = 0.35 * vis.inside;
      });
      edgeHot.uniforms.uEmissiveDay.value = 0.95 * tk * vis.open;
      edgeHot.uniforms.uEmissiveNight.value = 0.25 * tk * vis.open;
      edgeHot.uniforms.uLift.value = -0.75 + 0.45 * Math.min(1, tk * vis.open);
      big.on = vis.light > 0.01;
      const dayK = lerp(BIG.day, 1, clamp(U.uLamps.value * 1.6));
      big.intensity = BIG.intensity * vis.light * (1 + 0.15 * pumpK + 0.25 * vis.roar) * dayK;
      big.radius = BIG.radius * (0.45 + 0.55 * vis.light);
      // the rake: a low light out over the terrace in front of the mouth, so the floor takes a long pool (a fan)
      rake.on = vis.light > 0.01;
      rake.intensity = RAKE.intensity * vis.light * (1 + 0.2 * pumpK) * dayK;
      // the bellows: the arms rock and press the boards (the west and east in turn)
      bellows.forEach((B, i) => {
        const ph = vis.pumpT + i * 0.5;
        B.comp = vis.pump * (0.5 - 0.5 * Math.cos(ph * TAU));
      });
      arms.forEach((A0, i) => {
        const comp = bellows[i].comp;
        _m.copy(A0.base).multiply(_r.makeRotationZ(A0.sd * lerp(0.16, -0.12, comp)));
        A0.g.matrix.copy(_m);
        A0.g.matrixWorldNeedsUpdate = true;
      });
      // the reforge
      const T = st.rf;
      const show = T !== null && T < (st.lift ?? REFORGE.lift);
      for (const k of ['head', 'haft', 'grip']) RF[k].visible = show;
      if (show) {
        let n = 0;
        for (const h of REFORGE.hits) if (T >= h) n++;
        const gap = [0.5, 0.32, 0.16, 0][n];
        const jump = REFORGE.hits.reduce((a, h) => a + (T >= h && T < h + 0.25 ? Math.sin(((T - h) / 0.25) * Math.PI) * 0.05 : 0), 0);
        placePiece(RF.head, -0.05 - gap * 0.6, 0, 0, jump);
        placePiece(RF.haft, 0.55 + gap * 0.4, 0, Math.PI / 2, jump * 0.5);
        placePiece(RF.grip, 1.18 + gap * 1.0, 0, Math.PI / 2, jump * 0.7);
        // glowing hot, brightest at each stroke, white-gold at the join, cooling after
        const sinceJoin = T - REFORGE.join;
        const e = sinceJoin >= 0 ? 1.1 * Math.exp(-sinceJoin * 1.2) + 0.35 : 0.5 + REFORGE.hits.reduce((a, h) => a + (T >= h ? 0.35 * Math.exp(-(T - h) * 3) : 0), 0);
        hotIron.uniforms.uEmissiveDay.value = e;
        hotIron.uniforms.uEmissiveNight.value = e * 0.2;
      }
      const fl = T !== null ? Math.max(...REFORGE.hits.map((h, i) => (T >= h ? (i === 2 ? 1 : 0.35) * Math.exp(-(T - h) * (i === 2 ? 2.2 : 5)) : 0))) : 0;
      flash.on = fl > 0.01;
      flash.intensity = 6 * fl;
    },
    draw(F, t) {
      const v = vis;
      const door = api.anchors.door;
      // the seam of the shut door glowing: sparks seeping round the ring
      if (v.ring > 0.05 && v.open < 0.2) {
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * TAU + Math.floor(t * 6) * 0.37;
          if (h3(i, Math.floor(t * 8), 3) > 0.25 + 0.6 * v.ring) continue;
          const p = W(Math.cos(a) * (DOOR_R + 0.02), DY + Math.sin(a) * (DOOR_R + 0.02), ZF + 0.05);
          F.spark(p[0], p[1], p[2], 1, 0, h3(i, 2, 7) > 0.5 ? [1.0, 0.55, 0.15] : [1.0, 0.75, 0.35], 1.0 * v.ring, 1.2 * v.ring);
        }
      }
      // the roar: smoke bursting out round the rim in a billow
      if (v.roar > 0.05 && st.fin !== null) {
        const T = st.fin;
        for (let i = 0; i < 70; i++) {
          const a = h3(i, 1, 1) * TAU;
          const age = T - FIN.roar - h3(i, 1, 2) * 0.5;
          if (age < 0 || age > 2.6) continue;
          const rr = DOOR_R + 0.1 + age * (0.4 + 0.6 * h3(i, 1, 3));
          const p = W(Math.cos(a) * rr, DY + Math.sin(a) * rr + age * 0.9, ZF + 0.2 + age * (0.6 + 0.8 * h3(i, 1, 4)));
          F.puff(p[0], p[1], p[2], F.px(0.22 + age * 0.22), age < 0.7 ? [0.1, 0.08, 0.075] : [0.17, 0.15, 0.14], 1);
        }
      }
      if (v.flames > 0.02) {
        // the furnace roaring in the open mouth: a row of fires over the coals, a fountain of sparks
        const Tq = st.fin ?? t;
        for (let i = -3; i <= 3; i++) {
          const x = i * 0.72;
          const p = W(x, 0.72 + (1 - (x / 2.6) ** 2) * 0.42, 0.9);
          F.hearthFire(p[0], p[1], p[2], 8, 13 - Math.abs(i) * 2.2, v.flames * (0.9 + 0.2 * h3(i, 3, 3)), Tq, 40 + i * 3.7);
        }
        const m = W(0, DY - 2.4, 1.2);
        F.risingEmbers(m[0], m[1], m[2], 3.2, Math.min(1, v.sparks), Tq, 91, 40);
        // sparks thrown out of the mouth and up the cliff on the bellows' strokes
        F.risingEmbers(m[0], m[1] + 1.2, m[2] + 0.8, 2.2, v.pump * 0.6, Tq + 0.37, 93, 25);
        { const fl = W(0, 14.1, -0.1); F.chimneySmoke(fl[0], fl[1], fl[2], v.light * 0.9, Tq, 97, { rate: 7, life: 7, rise: 0.9, size: 0.3, grow: 0.6, warm: 1 }); }
        // sparks lifting off the top of the arch and up the face
        { const tp = W(0, DY + DOOR_R - 0.4, ZF + 0.35); F.risingEmbers(tp[0], tp[1], tp[2], 1.6, v.sparks * 0.7, Tq + 0.71, 95, 18); }
      }
      // the reforge's sparks: a burst at every stroke, a gold ring at the join
      if (st.rf !== null) {
        const T = st.rf;
        const a = anvilW;
        REFORGE.hits.forEach((h, i) => F.burst(T, h, a[0], a[1] + 0.06, a[2], { n: i === 2 ? 60 : 34, speed: i === 2 ? 3.4 : 2.6, up: 0.55, life: 0.9, seed: 300 + i, gold: i === 2 }));
        if (T >= REFORGE.join && T < REFORGE.join + 1.2) {
          const age = T - REFORGE.join;
          for (let i = 0; i < 28; i++) {
            const ang = (i / 28) * TAU;
            const rr = 0.3 + age * 2.6;
            F.spark(a[0] + Math.cos(ang) * rr, a[1] + 0.05 + age * 0.4, a[2] + Math.sin(ang) * rr, 2, 2, [1, 0.88, 0.5], 1.3 * (1 - age / 1.2), 2.2 * (1 - age / 1.2));
          }
        }
      }
      // recent strikes on the great anvil (outside the reforge): a ring of sparks
      for (const s0 of st.strokes) F.burst(t, s0, anvilW[0], anvilW[1] + 0.05, anvilW[2], { n: 30, speed: 2.6, up: 0.6, life: 0.8, seed: Math.floor(s0 * 17) % 991 });
    },
  };
  // its coals: shown with the furnace's glow (the material carries it), always there
  setDoor(0);
  return api;
}

/** a voussoir: an arch stone between radii r0 and r1, angles a0..a1, depth d (along z from 0) */
function voussoir(r0, r1, a0, a1, d) {
  const n = 3;
  const pos = [];
  const P = (r, a, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
  const quad = (p, q, r, s) => pos.push(...p, ...q, ...r, ...p, ...r, ...s);
  for (let i = 0; i < n; i++) {
    const aa = a0 + ((a1 - a0) * i) / n, ab = a0 + ((a1 - a0) * (i + 1)) / n;
    quad(P(r0, aa, d), P(r1, aa, d), P(r1, ab, d), P(r0, ab, d)); // front
    quad(P(r1, aa, 0), P(r0, aa, 0), P(r0, ab, 0), P(r1, ab, 0)); // back
    quad(P(r1, aa, d), P(r1, aa, 0), P(r1, ab, 0), P(r1, ab, d)); // outer
    quad(P(r0, aa, 0), P(r0, aa, d), P(r0, ab, d), P(r0, ab, 0)); // inner
  }
  quad(P(r0, a0, 0), P(r1, a0, 0), P(r1, a0, d), P(r0, a0, d));
  quad(P(r1, a1, 0), P(r0, a1, 0), P(r0, a1, d), P(r1, a1, d));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** a wedge: w wide (x), h tall, d deep; its back face full height at z -d/2, sloping down to its front edge at the foot */
function wedge(w, h, d) {
  const x0 = -w / 2, x1 = w / 2, zb = -d / 2, zf = d / 2;
  const P = [
    [x0, 0, zb], [x1, 0, zb], [x1, 0, zf], [x0, 0, zf], // foot
    [x0, h, zb], [x1, h, zb], // top edge at the back
  ];
  const tri = [];
  const q = (a, b2, c2, d2) => tri.push(a, b2, c2, a, c2, d2);
  q(3, 2, 5, 4); // the slope
  q(0, 4, 5, 1); // the back
  tri.push(0, 3, 4, 1, 5, 2); // the two ends
  q(0, 1, 2, 3); // the foot
  const pos = [];
  for (const i of tri) pos.push(...P[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
