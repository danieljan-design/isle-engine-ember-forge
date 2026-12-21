import * as THREE from 'three';
import { vary, cyl } from '../../engine/geo.js';
import { plate } from './buildings-kit.js';

// The shops' picture signs (DESIGN section 1: pictures only, no text): a round board of dark planks with an iron rim,
// hung on two short chains from a wrought-iron bracket that sticks out from the shop's front wall, square to it, so it
// shows from the street and from the side views. Each board carries its picture in brass on both faces: a horseshoe,
// a pot, a key, a lantern (its little window lit at night), an anvil, a bell, a boot. The shapes are flat plates
// about 0.5 m across, chunky enough to read at the play zoom (about 7 art pixels).

const S = (pts) => {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
};
const disc = (x, y, r, n = 12) => {
  const s = new THREE.Shape();
  s.absarc(x, y, r, 0, Math.PI * 2, false);
  return s;
};
const ring = (x, y, r0, r1) => {
  const s = disc(x, y, r1, 14);
  const h = new THREE.Path();
  h.absarc(x, y, r0, 0, Math.PI * 2, true);
  s.holes.push(h);
  return s;
};

/** the pictures: name -> [{ shape, mat: 'brass' | 'iron' | 'pane' }] (a pane piece is the lantern's lit window) */
export const PICTURES = {
  horseshoe() {
    // an open shoe drawn ends down, then turned ends up (the lucky way), with six nail holes
    const s = new THREE.Shape();
    const r1 = 0.24, r0 = 0.13, a0 = -0.95, a1 = Math.PI + 0.95;
    s.absarc(0, 0.02, r1, a0, a1, false);
    s.absarc(0, 0.02, r0, a1, a0, true);
    s.closePath();
    for (let i = 0; i < 6; i++) {
      const a = a0 + 0.35 + (i * (a1 - a0 - 0.7)) / 5;
      const h = new THREE.Path();
      h.absarc(Math.cos(a) * 0.185, 0.02 + Math.sin(a) * 0.185, 0.018, 0, Math.PI * 2, true);
      s.holes.push(h);
    }
    return [{ shape: s, mat: 'brass', rz: Math.PI }];
  },
  pot() {
    // a round-bellied cooking pot on three stubby feet, a rim and a bail handle
    const body = disc(0, -0.04, 0.2, 16);
    const rim = S([[-0.2, 0.1], [0.2, 0.1], [0.2, 0.15], [-0.2, 0.15]]);
    const feet = [-0.13, 0, 0.13].map((x) => S([[x - 0.035, -0.27], [x + 0.035, -0.27], [x + 0.03, -0.2], [x - 0.03, -0.2]]));
    const bail = new THREE.Shape();
    bail.absarc(0, 0.12, 0.2, 0.15, Math.PI - 0.15, false);
    bail.absarc(0, 0.12, 0.165, Math.PI - 0.15, 0.15, true);
    bail.closePath();
    return [{ shape: body, mat: 'brass' }, { shape: rim, mat: 'brass' }, ...feet.map((f) => ({ shape: f, mat: 'brass' })), { shape: bail, mat: 'brass' }];
  },
  key() {
    // a big old key: a round bow, a long shaft, a two-toothed bit
    const bow = ring(-0.17, 0.0, 0.055, 0.11);
    const shaft = S([[-0.07, -0.03], [0.24, -0.03], [0.24, 0.03], [-0.07, 0.03]]);
    const bit = S([[0.13, -0.03], [0.24, -0.03], [0.24, -0.15], [0.2, -0.15], [0.2, -0.1], [0.17, -0.1], [0.17, -0.15], [0.13, -0.15]]);
    return [{ shape: bow, mat: 'brass' }, { shape: shaft, mat: 'brass' }, { shape: bit, mat: 'brass' }];
  },
  lantern() {
    // a hanging lantern: a ring, a pointed cap, a body with a lit window, a base
    const ringS = ring(0, 0.24, 0.025, 0.05);
    const cap = S([[-0.14, 0.1], [0.14, 0.1], [0.05, 0.2], [-0.05, 0.2]]);
    const frame = S([[-0.12, -0.16], [0.12, -0.16], [0.12, 0.1], [-0.12, 0.1]]);
    const hole = new THREE.Path();
    hole.moveTo(-0.075, -0.12); hole.lineTo(-0.075, 0.065); hole.lineTo(0.075, 0.065); hole.lineTo(0.075, -0.12); hole.closePath();
    frame.holes.push(hole);
    const glass = S([[-0.076, -0.121], [0.076, -0.121], [0.076, 0.066], [-0.076, 0.066]]);
    const base = S([[-0.15, -0.22], [0.15, -0.22], [0.12, -0.16], [-0.12, -0.16]]);
    return [{ shape: ringS, mat: 'brass' }, { shape: cap, mat: 'brass' }, { shape: frame, mat: 'brass' }, { shape: glass, mat: 'pane', depth: 0.6 }, { shape: base, mat: 'brass' }];
  },
  anvil() {
    // an anvil's side: the horn to the left, the flat face, the heel, the waist and the wide foot
    const s = S([[-0.27, 0.1], [-0.12, 0.06], [-0.1, 0.13], [0.24, 0.13], [0.24, 0.05], [0.12, 0.04], [0.07, -0.08], [0.17, -0.18], [0.17, -0.22], [-0.17, -0.22], [-0.17, -0.18], [-0.07, -0.08], [-0.1, 0.02], [-0.2, 0.06]]);
    return [{ shape: s, mat: 'brass' }];
  },
  bell() {
    // a bell's outline: crown loop, shoulder, waist, the flared lip, a clapper below
    const pts = [];
    const prof = [[0.0, 0.2], [0.07, 0.19], [0.1, 0.15], [0.11, 0.06], [0.13, -0.04], [0.19, -0.13], [0.21, -0.16]];
    for (const [x, y] of prof) pts.push([x, y]);
    for (let i = prof.length - 1; i >= 0; i--) pts.push([-prof[i][0], prof[i][1]]);
    const body = S(pts);
    const loop = ring(0, 0.24, 0.02, 0.05);
    const clap = disc(0, -0.2, 0.04, 8);
    return [{ shape: body, mat: 'brass' }, { shape: loop, mat: 'brass' }, { shape: clap, mat: 'brass' }];
  },
  boot() {
    // a tall boot, toe to the right, a heel, a turned-down cuff
    const s = S([[-0.12, 0.22], [0.06, 0.22], [0.06, -0.04], [0.2, -0.1], [0.25, -0.16], [0.25, -0.21], [0.0, -0.21], [-0.02, -0.17], [-0.06, -0.17], [-0.06, -0.21], [-0.13, -0.21], [-0.12, -0.05]]);
    const cuff = S([[-0.15, 0.15], [0.09, 0.15], [0.09, 0.24], [-0.15, 0.24]]);
    return [{ shape: s, mat: 'brass' }, { shape: cuff, mat: 'brass' }];
  },
};

/**
 * A hanging shop sign (wall frame: wall surface at z = 0, outward +z): a bracket at height y sticking out `reach`
 * square from the wall at u, the board hung under it, square to the wall (its faces look along u). Registers the
 * lantern sign's window as a lit pane. Returns the board's centre in the frame.
 */
export function shopSign(p, M, C, { u, y, picture, reach = 1.2, r = 0.47, rng, building }) {
  const sc = r / 0.3; // the pictures are drawn for a 0.3 m board radius
  // the wall plate and the bracket: a bar out, a strut under it, a curl at its end
  p.cube(M.iron, u - 0.07, y - 0.5, 0.0, u + 0.07, y + 0.08, 0.04, 0.02);
  p.beam(M.iron, [u, y, 0.02], [u, y, reach], 0.08, 0.08, 0.04);
  p.beam(M.iron, [u, y - 0.46, 0.03], [u, y - 0.03, reach * 0.62], 0.06, 0.06, -0.02);
  p.add(vary(new THREE.TorusGeometry(0.09, 0.022, 4, 10).rotateY(Math.PI / 2), 0.02), M.iron, u, y + 0.06, reach - 0.04);
  p.add(vary(new THREE.TorusGeometry(0.07, 0.02, 4, 8).rotateY(Math.PI / 2), 0.0), M.iron, u, y - 0.2, reach * 0.36);
  // two short chains (two links each)
  const cz = [reach * 0.5 - r * 0.55, reach * 0.5 + r * 0.55 + 0.1];
  const bz = (cz[0] + cz[1]) / 2;
  const by = y - 0.24 - r;
  for (const z of cz) {
    for (let k = 0; k < 2; k++) p.add(vary(new THREE.TorusGeometry(0.035, 0.012, 3, 6).rotateY(k % 2 ? 0 : Math.PI / 2), 0.0), M.iron, u, y - 0.06 - k * 0.07, z);
  }
  // the board: a disc of dark planks across the frame's z (its faces look along u), an iron rim
  p.push(u, by, bz, Math.PI / 2);
  p.add(vary(new THREE.CylinderGeometry(r, r, 0.07, 16).rotateX(Math.PI / 2), rng ? rng.float(-0.04, 0.04) : 0), M.planks, 0, 0, 0);
  p.add(vary(new THREE.TorusGeometry(r, 0.028, 4, 18), 0.03), M.iron, 0, 0, 0);
  // the painted faces: oxblood, so the brass picture reads from the street
  for (const side of [-1, 1]) p.add(new THREE.CircleGeometry(r - 0.035, 16).rotateY(side < 0 ? Math.PI : 0), M.signPaint, 0, 0, side * 0.037);
  // the picture on both faces
  const parts = PICTURES[picture] ? PICTURES[picture]() : [];
  for (const side of [-1, 1]) {
    for (const q of parts) {
      const d = 0.03 * (q.depth || 1);
      const g = plate(q.shape, d, 8);
      if (q.rz) g.rotateZ(q.rz);
      g.scale(sc * 0.95, sc * 0.95, 1);
      if (side < 0) g.rotateY(Math.PI);
      if (q.mat === 'pane') {
        C.pane(p, { u: 0, y: -0.027 * sc, z: side * 0.036, w: 0.15 * sc, h: 0.18 * sc, light: 'amber', building, tag: 'sign', ry: side < 0 ? Math.PI : 0 });
        continue;
      }
      p.add(vary(g, q.mat === 'brass' ? 0.04 : 0.06), M[q.mat], 0, 0, side * (0.035 + d / 2));
    }
  }
  p.pop();
  return { u, y: by, z: bz };
}
