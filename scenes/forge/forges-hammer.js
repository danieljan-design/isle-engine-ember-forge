import * as THREE from 'three';
import { groundFor } from '../../engine/ground.js';
import { clamp, smoothstep } from '../../engine/noise.js';
import { U } from '../../engine/material.js';
import { PAL } from './forges-fx.js';
import { FBuilder } from './forges-mat.js';
import { TAU, A, at, box, boxC, cyl, rock, vary, beam, pole } from './forges-kit.js';

// The Old Smith's great hammer (DESIGN.md section 7): its three pieces where the sneeze threw them, each with a glint,
// and the whole hammer once it is reforged.
//   head  on the sleeping Hearth Tortoise's shell (it rides his breathing: folk.tortoise's state)
//   haft  standing on a flat stone in the Old Mine, holding up a sagging roof beam (take it: the beam drops, dust)
//   grip  in the cinder ravens' nest at the Summit Vent (life's nest, its seat)
// hammerPiece(name) -> { name, taken, pos, take(), restore(), glint(k) }; take() hides it (and drops the beam for
// the haft) and emits world 'hammer' { piece, what: 'take', x, y, z }. greatHammer(o) builds the reforged hammer as a
// mesh the characters module can parent to the smith's fist (the same proportions as his own: GREAT in
// characters-model.js).

// the carried hammer's proportions (bind metres, characters-model.js GREAT): the fist 0.2 under the pommel, the head
// 0.66 under the fist, the head's block 1.75 x 1.9 x hr wide, tall and `head` long (along z)
export const GREAT = { pommel: 0.2, len: 0.66, head: 0.34, hr: 0.085 };
// the pieces lying in the world are drawn a size up (1.6x the carried hammer at the smith's scale) so they read
const PIECE = 1.6 * 1.05;

/** the reforged great hammer's parts into a builder, its origin at the grip (the fist), the haft down -y */
function hammerParts(b, M, P, s = 1, which = 'all') {
  const G = GREAT;
  const hr = G.hr * s, hl = G.head * s;
  const gh = -G.len * s;
  if (which === 'all' || which === 'haft') {
    b.add(new THREE.CylinderGeometry(0.026 * s, 0.03 * s, (G.len + G.pommel) * s - 0.06 * s, 7), M.oak, A(P, 0, (gh + G.pommel * s) / 2 + 0.02 * s, 0));
    // a brass ferrule where the haft meets the head
    b.add(new THREE.CylinderGeometry(0.036 * s, 0.036 * s, 0.05 * s, 7), M.brass, A(P, 0, gh + hr + 0.03 * s, 0));
  }
  if (which === 'all' || which === 'grip') {
    // the grip: leather wrapped, two bands, a brass pommel knob
    b.add(new THREE.CylinderGeometry(0.034 * s, 0.034 * s, 0.24 * s, 7), M.grip, A(P, 0, 0.02 * s, 0));
    for (const y of [-0.08, 0.1]) b.add(new THREE.CylinderGeometry(0.038 * s, 0.038 * s, 0.03 * s, 7), M.leather, A(P, 0, y * s, 0));
    b.add(new THREE.SphereGeometry(0.045 * s, 7, 5), M.brass, A(P, 0, G.pommel * s, 0));
  }
  if (which === 'all' || which === 'head') {
    // the head: a banded iron block, brass bands, steel faces at both ends
    b.add(boxC(hr * 1.75, hr * 1.9, hl), M.iron, A(P, 0, gh, 0));
    for (const bz of [-0.115, 0.115]) b.add(boxC(hr * 1.95, hr * 2.08, 0.03 * s), M.brass, A(P, 0, gh, bz * s));
    for (const fz of [-1, 1]) b.add(boxC(hr * 1.5, hr * 1.6, 0.014 * s), M.steel, A(P, 0, gh, fz * (hl / 2 + 0.004 * s)));
  }
}

export function buildHammer(ctx, M, fx) {
  const { scene, world, layout: L } = ctx;
  const ground = groundFor(ctx);
  const S = { t: 0 };
  const _m = new THREE.Matrix4();

  const make = (fn, name) => {
    const b = new FBuilder();
    fn(b);
    const g = b.build({ name: `forges:hammer:${name}` });
    g.matrixAutoUpdate = false;
    scene.add(g);
    return g;
  };

  // ---- the head on the tortoise's shell: lying on its side on the shell's upper slope, by the little vent ----
  const head = make((b) => hammerParts(b, M, at(0, GREAT.len * PIECE, 0), PIECE, 'head'), 'head');
  // ---- the haft holding up the beam in the mine ----
  const H = L.HAMMER.find((h) => h.piece === 'haft');
  const MI = L.MINE;
  const wx = -MI.dir[1], wz = MI.dir[0]; // across the tunnel (towards the south side)
  const fy = MI.floorY;
  const hl = (GREAT.len + GREAT.pommel) * PIECE; // the haft's length standing
  const stoneH = 0.22;
  const haft = make((b) => {
    hammerParts(b, M, at(0, GREAT.len * PIECE + stoneH, 0), PIECE, 'haft');
  }, 'haft');
  _m.makeTranslation(H.x, fy, H.z);
  haft.matrix.copy(_m);
  // its flat stone, and the beam: a roof timber across the tunnel from a post on its north side, down onto the haft
  const beamTop = fy + stoneH + hl + 0.02;
  const postTop = fy + 2.75;
  const nX = H.x - wx * 1.75, nZ = H.z - wz * 1.75; // the north post
  const tip = [H.x + wx * 0.45, H.z + wz * 0.45];
  const len = Math.hypot(tip[0] - nX, tip[1] - nZ);
  const beamYaw = Math.atan2(-(tip[1] - nZ), tip[0] - nX);
  const drop0 = Math.atan2(postTop - beamTop, 1.75); // the sag (radians down from the post)
  const fixed = make((b) => {
    b.add(vary(rock(0.34, 911, 0.45), -0.05), M.stone, at(H.x, fy - 0.02, H.z, 0.4, [1.1, 1.0, 0.9]));
    b.add(boxC(0.5, stoneH, 0.42), M.stone, at(H.x, fy + stoneH / 2, H.z, 0.3));
    b.add(box(0.24, 2.75, 0.24), M.timber, at(nX, fy, nZ, beamYaw));
    b.add(boxC(0.36, 0.1, 0.36), M.timber, at(nX, postTop - 0.05, nZ, beamYaw));
    // the broken post's stump on the south side the haft stands in for, its splinters
    const sX = H.x + wx * 1.75, sZ = H.z + wz * 1.75;
    b.add(box(0.24, 0.55, 0.24), M.timber, at(sX, fy, sZ, beamYaw));
    b.add(boxC(0.1, 0.3, 0.06), M.board, at(sX + 0.05, fy + 0.65, sZ, beamYaw, 1, 0.3, 0.2));
    // the post's broken top lying on the floor
    b.add(boxC(0.22, 0.22, 1.9), M.timber, at(sX + MI.dir[0] * 1.1, fy + 0.11, sZ + MI.dir[1] * 1.1, beamYaw + 0.4));
  }, 'beamFixed');
  fixed.matrix.identity();
  const beamMesh = make((b) => {
    b.add(boxC(len + 0.25, 0.24, 0.26), M.timber, at((len + 0.25) / 2 - 0.12, -0.12, 0));
    b.add(boxC(0.08, 0.27, 0.29), M.iron, at(len * 0.5, -0.12, 0));
  }, 'beam');
  const beamPivot = new THREE.Matrix4().compose(new THREE.Vector3(nX, postTop, nZ), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, beamYaw, 0)), new THREE.Vector3(1, 1, 1));
  function setBeam(drop) {
    _m.copy(beamPivot).multiply(new THREE.Matrix4().makeRotationZ(-drop));
    beamMesh.matrix.copy(_m);
    beamMesh.matrixWorldNeedsUpdate = true;
  }
  setBeam(drop0);
  const dropEnd = Math.atan2(postTop - (fy + 0.15), len * 0.95);
  world.addCollider({ x: nX, z: nZ, r: 0.2 });
  const haftCol = { x: H.x, z: H.z, r: 0.28 };
  world.addCollider(haftCol);
  ground.add({ x: H.x, z: H.z, rx: 0.4, rz: 0.35, strength: 0.7 });

  // ---- the grip in the ravens' nest ----
  const G0 = L.HAMMER.find((h) => h.piece === 'grip');
  const grip = make((b) => hammerParts(b, M, at(0, 0, 0), PIECE, 'grip'), 'grip');

  // (look round 3, R3-Q1) the grip read as a few dark pixels on the summit path by night: the cinder ravens' nest
  // keeps a few embers, so at night a small warm pool lies round it (a light of 1.8 m) and the brass pommel catches
  // their light in a 2 to 3 px warm sparkle every couple of seconds (quest's glint hint still comes on top)
  const NEST_GLOW = { radius: 1.8, color: '#ff8a3c', night: 2.4, every: 2.2 };
  const nestLight = ctx.engine?.addLight?.({ pos: [0, -99, 0], radius: NEST_GLOW.radius, color: NEST_GLOW.color, intensity: 0, flicker: 'breath', night: true, on: false, seed: 83 }) || null;
  const nightK = () => U.uLamps?.value ?? 0;

  const pieces = {};
  const mkPiece = (name, mesh) => {
    const p = {
      name, mesh, taken: false, takenAt: null, glintK: 1, pos: [0, 0, 0],
      /** pick it up: it goes (the haft: the beam drops); world 'hammer' { piece, what: 'take' } */
      take(o = {}) {
        if (p.taken) return false;
        p.taken = true;
        p.takenAt = o.at ?? S.t;
        mesh.visible = false;
        world.emit('hammer', { piece: name, what: 'take', x: p.pos[0], y: p.pos[1], z: p.pos[2], source: 'forges' });
        return true;
      },
      /** put it back where it was (the reset) */
      restore() {
        p.taken = false;
        p.takenAt = null;
        mesh.visible = true;
        return true;
      },
      /** its glint's strength 0..1 (default 1) */
      glint(k = 1) {
        p.glintK = clamp(+k || 0);
        return p.glintK;
      },
    };
    pieces[name] = p;
    return p;
  };
  mkPiece('head', head);
  mkPiece('haft', haft);
  mkPiece('grip', grip);
  pieces.haft.pos = [H.x, fy + stoneH + hl * 0.7, H.z];

  // the head's place on the shell: the tortoise's frame (folk) or the plan's spot
  const T0 = L.SITES.tortoise;
  // (folk-tortoise.js PROFILE: on the dome's upper slope beside the little volcano, on the side the default view
  // sees; its long axis round the shell, tipped out with the slope)
  // (look round 1, Q2: the sleeping tortoise lies with his chin on the islet's shore; the head moved to his front right
  // shoulder, the side of the shell nearest the islet, so it is within reach of its walkable edge.
  // folk.tortoise.hammerSpot() reads this piece's position back)
  const HEAD = { side: -1.15, up: 1.9, back: 2.35, yaw: 0.5, roll: 0.6 };
  function placeHead() {
    const tt = ctx.modules.folk?.tortoise?.st;
    const x0 = tt ? tt.x : T0.x, z0 = tt ? tt.z : T0.z, y0 = tt ? tt.y : (L.LAVA?.lake?.y ?? 0.4) - 1.12;
    const h = tt ? tt.h : T0.ry;
    const c = Math.cos(h), s = Math.sin(h);
    // the tortoise's local (side, back) to world: forward is (sin h, cos h)
    const lx = HEAD.side, lz = HEAD.back;
    const x = x0 + lx * c + lz * s, z = z0 - lx * s + lz * c;
    const y = y0 + HEAD.up;
    _m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h + HEAD.yaw, HEAD.roll, 'YXZ')), new THREE.Vector3(1, 1, 1));
    head.matrix.copy(_m);
    head.matrixWorldNeedsUpdate = true;
    pieces.head.pos[0] = x;
    pieces.head.pos[1] = y + 0.12;
    pieces.head.pos[2] = z;
  }
  function placeGrip() {
    const nest = ctx.modules.life?.ravens?.nest?.pos || null;
    const x = nest ? nest.x : G0.x, z = nest ? nest.z : G0.z;
    const y = nest ? nest.y + 0.02 : L.height(G0.x, G0.z) + 0.22;
    // poking up out of the nest's rim on the side the default view sees, its pommel up and out
    _m.compose(new THREE.Vector3(x + 0.2, y + 0.06, z + 0.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.75, Math.PI / 4, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    grip.matrix.copy(_m);
    grip.matrixWorldNeedsUpdate = true;
    pieces.grip.pos[0] = x + 0.32;
    pieces.grip.pos[1] = y + 0.3;
    pieces.grip.pos[2] = z + 0.32;
  }

  const api = {
    pieces,
    GREAT,
    piece: (name) => pieces[name] || null,
    get count() {
      return ['head', 'haft', 'grip'].filter((n) => pieces[n].taken).length;
    },
    anchors: ['head', 'haft', 'grip'].map((n) => ({ piece: n, get x() { return pieces[n].pos[0]; }, get y() { return pieces[n].pos[1]; }, get z() { return pieces[n].pos[2]; }, get taken() { return pieces[n].taken; } })),
    /**
     * the reforged great hammer, a new mesh (a THREE.Group of merged parts) with its origin at the grip (the fist),
     * the pommel up +y, the haft down -y to the head (its long axis along z): characters-model.js's GREAT proportions
     * in bind metres; o.scale (default 1.05, the smith's SCALE) to world metres
     */
    greatHammer(o = {}) {
      const b = new FBuilder();
      hammerParts(b, M, null, o.scale ?? 1.05, 'all');
      const g = b.build({ name: 'forges:greatHammer', castShadow: o.castShadow ?? true });
      return g;
    },
    reset() {
      for (const n of ['head', 'haft', 'grip']) pieces[n].restore();
      setBeam(drop0);
      haftCol.r = 0.28;
    },
    update(dt, t) {
      S.t = t;
      if (nestLight) {
        const gp = pieces.grip, nk = nightK();
        nestLight.on = !gp.taken && nk > 0.2;
        if (nestLight.on) {
          nestLight.pos.set(gp.pos[0] - 0.2, gp.pos[1] - 0.05, gp.pos[2] - 0.2);
          nestLight.intensity = NEST_GLOW.night * nk;
        }
      }
      if (!pieces.head.taken) placeHead();
      if (!pieces.grip.taken) placeGrip();
      // the beam: on the haft, or dropping (a quick fall about the north post, a bounce, then still)
      const ht = pieces.haft.takenAt;
      if (pieces.haft.taken && ht !== null) {
        const a = t - ht;
        const k = a < 0 ? 0 : a < 0.42 ? (a / 0.42) ** 2 : 1 - Math.abs(Math.sin((a - 0.42) * 14)) * Math.exp(-(a - 0.42) * 7) * 0.08;
        setBeam(drop0 + (dropEnd - drop0) * k);
        haftCol.r = 0;
      }
    },
    draw(F, t) {
      for (const n of ['head', 'haft', 'grip']) {
        const p = pieces[n];
        if (p.taken || p.glintK <= 0) continue;
        F.glint(p.pos[0], p.pos[1], p.pos[2], t, n === 'head' ? 11 : n === 'haft' ? 23 : 37, p.glintK, n === 'haft' ? 3.1 : 2.6);
      }
      // (R3-Q1) the nest's embers and the pommel's warm sparkle by night
      const gp = pieces.grip, nk = nightK();
      if (!gp.taken && nk > 0.2) {
        const nx = gp.pos[0] - 0.32, ny = gp.pos[1] - 0.26, nz = gp.pos[2] - 0.32;
        F.embers(nx, ny, nz, 0.45, 0.7 * nk, t, 41);
        const ph = (t / NEST_GLOW.every + 0.37) % 1;
        if (ph < 0.22) {
          const b = Math.sin((ph / 0.22) * Math.PI);
          const sz = b > 0.55 ? 3 : 2;
          F.spark(gp.pos[0], gp.pos[1], gp.pos[2], sz, 2, b > 0.7 ? PAL.gold : PAL.spark2, (0.9 + 0.5 * b) * nk, (0.8 + 1.6 * b) * nk);
        } else F.spark(gp.pos[0], gp.pos[1], gp.pos[2], 1, 0, PAL.spark2, 0.55 * nk, 0.4 * nk);
      }
      // the beam's dust as it lands
      const ht = pieces.haft.takenAt;
      if (pieces.haft.taken && ht !== null && t - ht < 3.2) {
        const lx = nX + wx * len * 0.95, lz = nZ + wz * len * 0.95;
        F.dust(t, ht + 0.42, lx, fy, lz, { n: 46, r: 1.4, seed: 7 });
        F.dust(t, ht + 0.42, H.x, fy, H.z, { n: 20, r: 0.9, seed: 9 });
      }
    },
  };
  placeHead();
  placeGrip();
  return api;
}
