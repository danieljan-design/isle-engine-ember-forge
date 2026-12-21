import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { A, at, box, boxC, cyl, cone, blob, rock as rockFull, vary, flat, lathe, beam, pole } from '../homestead/props-shapes.js';

// The forges' shared shapes (scenes/forge/forges*.js): the anvil on its stump, the firepot and its coal bed, hoods,
// chimneys, the bellows (its static half here, its moving parts as protos), quench tubs, tool racks, coal bins and the
// small things a smithy keeps. Each adder takes a builder (forges-mat.js FBuilder), the materials and a parent matrix
// P (+y up, the front +z unless noted). Sizes in metres at the island's chunky toy scale (the smith is 1.4 m); thin
// parts stay at least about 4 cm so they hold up at play zoom. Homestead's helpers (A, beam, pole, lathe...) are
// imported read only.

export const TAU = Math.PI * 2;
export { A, at, box, boxC, cyl, cone, blob, vary, flat, lathe, beam, pole };

/**
 * a lump (coal, ore, a stone): a faceted blob. Small ones (under 14 cm) are the plain icosahedron (20 faces: at play
 * zoom a lump is a few pixels), bigger ones the island's rock (80 faces). Cached by seed and size class.
 */
const LUMPS = new Map();
export function rock(r, seed = 0, squash = 0.7) {
  if (r >= 0.14) return rockFull(r, seed, squash);
  const key = `${seed % 23}|${squash}`;
  if (!LUMPS.has(key)) LUMPS.set(key, flat(blob(1, { detail: 0, lump: 0.28, seed: seed % 23, squash, flatBottom: 0.3 })));
  return LUMPS.get(key).clone().scale(r, r, r);
}

/** split a closed cylinder (side, top, bottom groups) into one geometry per group */
export function splitGroups(geo) {
  const idx = geo.index.array;
  return geo.groups.map((g) => {
    const ng = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) ng.setAttribute(k, geo.attributes[k]);
    ng.setIndex(Array.from(idx.slice(g.start, g.start + g.count)));
    return ng.toNonIndexed();
  });
}

/** the same surface seen from inside (winding and normals flipped): the inner wall of a tub, a pot, a hood */
export function inside(g) {
  const n = g.index ? g.toNonIndexed() : g.clone();
  const p = n.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, x, y, z);
  }
  n.computeVertexNormals();
  return n;
}

/**
 * A frustum (a tapered box) from a w0 x d0 rectangle at y 0 to w1 x d1 at y h, the top shifted by (ox, oz). Flat
 * faces; open: 'top' | 'bottom' | 'both' | null leaves those caps off (a hood is open at both ends).
 */
export function frustum(w0, d0, w1, d1, h, ox = 0, oz = 0, open = null) {
  const b = [[-w0 / 2, 0, -d0 / 2], [w0 / 2, 0, -d0 / 2], [w0 / 2, 0, d0 / 2], [-w0 / 2, 0, d0 / 2]];
  const t = [[-w1 / 2 + ox, h, -d1 / 2 + oz], [w1 / 2 + ox, h, -d1 / 2 + oz], [w1 / 2 + ox, h, d1 / 2 + oz], [-w1 / 2 + ox, h, d1 / 2 + oz]];
  const pos = [];
  const quad = (a, b2, c, d) => pos.push(...a, ...b2, ...c, ...a, ...c, ...d);
  quad(b[3], b[2], t[2], t[3]); // front (+z)
  quad(b[1], b[0], t[0], t[1]); // back
  quad(b[2], b[1], t[1], t[2]); // right (+x)
  quad(b[0], b[3], t[3], t[0]); // left
  if (open !== 'top' && open !== 'both') quad(t[3], t[2], t[1], t[0]);
  if (open !== 'bottom' && open !== 'both') quad(b[0], b[1], b[2], b[3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** a tone per face for a merged look of separate stones, staves or plates: vary(g, light) with a seeded light */
const lit = (g, l) => vary(g, l);

// ---- the anvil and its stump ---------------------------------------------------------------------------------

/** a tree stump (the anvil's block): bark round, end grain on top; returns its top (local y) */
export function stump(b, M, P, r = 0.25, h = 0.44, seed = 1) {
  const rng = new Rng(seed);
  const [side, top] = splitGroups(new THREE.CylinderGeometry(r * 0.97, r * 1.06, h, 9, 1, false));
  b.add(vary(side.translate(0, h / 2, 0), rng.float(-0.04, 0.04)), M.bark, P);
  b.add(vary(top.translate(0, h / 2, 0), 0.06), M.grain, P);
  // root flares
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + rng.float(0, 0.8);
    b.add(cone(r * 0.32, 0.2, 4).rotateX(Math.PI).translate(0, 0.2, 0).rotateZ(0.95), M.bark, A(P, Math.cos(a) * r * 0.74, -0.04, Math.sin(a) * r * 0.74, -a));
  }
  // an iron band round its top (it holds the anvil's spikes)
  b.add(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.045, 9, 1, true), M.iron, A(P, 0, h - 0.06, 0));
  return h;
}

/**
 * An anvil (the London pattern, toy scale): long axis along local x, the horn to +x, the heel to -x, its face on top.
 * s scales it. Returns the face's height over its base (local y).
 */
export function anvil(b, M, P, s = 1) {
  const S = (x, y, z, ry = 0) => A(P, x * s, y * s, z * s, ry, s);
  b.add(boxC(0.42, 0.075, 0.3), M.iron, S(0, 0.0375, 0)); // the base
  b.add(frustum(0.4, 0.28, 0.24, 0.15, 0.09), M.iron, S(0, 0.075, 0)); // the feet's taper into the waist
  b.add(boxC(0.22, 0.07, 0.15), M.iron, S(0, 0.2, 0)); // the waist
  b.add(frustum(0.24, 0.15, 0.46, 0.2, 0.06), M.iron, S(0, 0.235, 0)); // flaring into the body
  b.add(boxC(0.48, 0.05, 0.2), M.iron, S(0, 0.32, 0)); // the body
  b.add(boxC(0.49, 0.028, 0.21), M.steel, S(-0.005, 0.359, 0)); // the steel face
  // the horn: a cone to +x, upturned a touch, its root as tall as the body
  b.add(new THREE.ConeGeometry(0.085, 0.26, 8).rotateZ(-Math.PI / 2 + 0.06).translate(0.13, 0, 0), M.iron, S(0.24, 0.34, 0));
  b.add(boxC(0.05, 0.09, 0.15), M.iron, S(0.245, 0.33, 0)); // the horn's root (the step)
  // the heel past the face
  b.add(boxC(0.12, 0.05, 0.16), M.iron, S(-0.29, 0.335, 0));
  // the hardy hole (a dark square on the face) and a pritchel
  b.add(boxC(0.03, 0.01, 0.03), M.soot, S(-0.2, 0.372, 0.03));
  return 0.373 * s;
}

// ---- the hearth: firepot, coal bed, hood, chimney --------------------------------------------------------------

/**
 * A raised hearth: a block of brick or stone (w x d, h tall) with a stone top slab and a firepot (an iron trough
 * w * 0.55 x d * 0.5) sunk in it, filled with grey ash and dead coals. Returns { top, bed: [{ x, y, z, r }] } in
 * the hearth's local frame (the coal lumps' places: the lit coals sit on them).
 */
export function hearth(b, M, P, { w = 1.1, d = 0.9, h = 0.78, brick = true, seed = 7, potW = 0.6, potD = 0.44, round = false } = {}) {
  const rng = new Rng(seed);
  // the body: rows of blocks (merged as one box with the blocks or bricks pattern) and a plinth
  b.add(boxC(w + 0.08, 0.12, d + 0.08), M.stone, A(P, 0, 0.06, 0));
  b.add(box(w, h - 0.16, d), brick ? M.bricks : M.blocks, A(P, 0, 0.1, 0));
  // the top slab, a lip all round
  b.add(boxC(w + 0.1, 0.08, d + 0.1), M.stone, A(P, 0, h - 0.04, 0));
  // the firepot: an iron trough (or a round pot) sunk in the slab, its rim proud of it
  const top = h + 0.02;
  if (round) {
    b.add(new THREE.CylinderGeometry(potW / 2 + 0.04, potW / 2, 0.07, 12, 1, true), M.iron, A(P, 0, top + 0.005, 0));
    b.add(inside(new THREE.CylinderGeometry(potW / 2, potW / 2 - 0.05, 0.1, 12, 1, true)), M.iron, A(P, 0, top - 0.03, 0));
  } else {
    for (const [x, z, sw, sd] of [[0, potD / 2 + 0.02, potW + 0.08, 0.04], [0, -potD / 2 - 0.02, potW + 0.08, 0.04], [potW / 2 + 0.02, 0, 0.04, potD], [-potW / 2 - 0.02, 0, 0.04, potD]]) {
      b.add(boxC(sw, 0.07, sd), M.iron, A(P, x, top + 0.005, z));
    }
  }
  // the bed: grey ash and the dead coals on it
  const bed = [];
  b.add(round ? new THREE.CylinderGeometry(potW / 2 - 0.01, potW / 2 - 0.01, 0.03, 12) : boxC(potW, 0.03, potD), M.ash, A(P, 0, top - 0.005, 0));
  const n = Math.round((potW * potD) / 0.012);
  for (let i = 0; i < n; i++) {
    let x, z;
    if (round) {
      const a = rng.float(0, TAU), r = Math.sqrt(rng.next()) * (potW / 2 - 0.06);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } else {
      x = rng.float(-potW / 2 + 0.05, potW / 2 - 0.05);
      z = rng.float(-potD / 2 + 0.05, potD / 2 - 0.05);
    }
    const r = rng.float(0.035, 0.06);
    // a heap: higher towards the middle
    const mid = 1 - Math.min(1, Math.hypot(x / (potW / 2), z / (potD / 2)));
    const y = top + 0.01 + mid * 0.05;
    b.add(rock(r, seed * 31 + i, 0.75), rng.next() < 0.75 ? M.coal : M.ash, A(P, x, y, z, rng.float(0, TAU)));
    bed.push({ x, y, z, r, mid });
  }
  // a little ash spilled over the slab's front
  for (let i = 0; i < 4; i++) b.add(blob(rng.float(0.05, 0.09), { detail: 0, seed: seed + i, squash: 0.35 }), M.ash, A(P, rng.float(-w * 0.35, w * 0.35), h + 0.005, d / 2 + rng.float(-0.06, 0.02)));
  return { top, bed };
}

/**
 * A sheet-iron hood over a hearth: a tapered box from a w x d mouth (its bottom at y0) up to the chimney's
 * cw x cd throat at y1, leaning back by lean (the throat towards -z), rivet strips along its edges and a soot
 * stain inside. Open at both ends (it reads as a hood from below and above).
 */
export function hood(b, M, P, { w = 1.2, d = 1.0, y0 = 1.55, y1 = 2.45, cw = 0.42, cd = 0.42, lean = 0.2, mat = 'iron' } = {}) {
  const h = y1 - y0;
  const g = frustum(w, d, cw, cd, h, 0, -lean, 'both');
  b.add(g, M[mat], A(P, 0, y0, 0));
  b.add(inside(frustum(w - 0.04, d - 0.04, cw - 0.04, cd - 0.04, h, 0, -lean, 'both')), M.soot, A(P, 0, y0, 0));
  // a rolled rim at the mouth and a band at the throat
  for (const [x, z, sw, sd] of [[0, d / 2, w + 0.04, 0.05], [0, -d / 2, w + 0.04, 0.05], [w / 2, 0, 0.05, d], [-w / 2, 0, 0.05, d]]) b.add(boxC(sw, 0.06, sd), M.rust, A(P, x, y0 + 0.02, z));
  b.add(boxC(cw + 0.06, 0.08, cd + 0.06), M.iron, A(P, 0, y1 - 0.04, -lean));
  // two riveted seams up the front
  for (const sx of [-0.28, 0.28]) {
    const x0 = sx * w, x1 = sx * cw;
    b.add(beam([x0, y0 + 0.05, d / 2 + 0.005], [x1, y1 - 0.06, cd / 2 - lean + 0.005], 0.035, 0.03), M.rust, P);
  }
}

/**
 * A chimney from y0 up to y1: brick (square, a corbelled cap and a little iron cowl) or an iron pipe (round, a
 * conical rain cap on legs). Returns its mouth (local [x, y, z]).
 */
export function chimney(b, M, P, { x = 0, z = 0, y0 = 2.4, y1 = 4.6, w = 0.46, kind = 'brick' } = {}) {
  const h = y1 - y0;
  if (kind === 'pipe') {
    const r = w / 2;
    b.add(new THREE.CylinderGeometry(r, r, h, 10, 1, true), M.iron, A(P, x, y0 + h / 2, z));
    for (const yy of [y0 + h * 0.3, y0 + h * 0.7]) b.add(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.05, 10, 1, true), M.rust, A(P, x, yy, z));
    // the cap on four little legs
    b.add(cone(r * 1.9, 0.18, 10), M.rust, A(P, x, y1 + 0.16, z));
    for (let i = 0; i < 4; i++) {
      const a = i * (TAU / 4) + 0.4;
      b.add(boxC(0.025, 0.18, 0.025), M.iron, A(P, x + Math.cos(a) * r * 0.9, y1 + 0.08, z + Math.sin(a) * r * 0.9));
    }
    return [x, y1 + 0.05, z];
  }
  const body = kind === 'stone' ? M.blocks : M.bricks;
  b.add(box(w, h, w), body, A(P, x, y0, z));
  // a corbelled cap: two courses out, a stone slab
  b.add(boxC(w + 0.1, 0.1, w + 0.1), body, A(P, x, y1 - 0.18, z));
  b.add(boxC(w + 0.16, 0.08, w + 0.16), M.stone, A(P, x, y1 - 0.06, z));
  // the pot: a short iron cowl
  b.add(new THREE.CylinderGeometry(w * 0.26, w * 0.3, 0.22, 8, 1, true), M.iron, A(P, x, y1 + 0.09, z));
  b.add(new THREE.CylinderGeometry(w * 0.31, w * 0.31, 0.04, 8, 1, true), M.rust, A(P, x, y1 + 0.2, z));
  return [x, y1 + 0.22, z];
}

// ---- the bellows ---------------------------------------------------------------------------------------------
// A pair of teardrop boards with pleated leather between them, the nozzle at the narrow end (local -x) into the
// fire, the wide end (+x) worked by a lever: a pole on a post at the nozzle end runs back over the bellows to a
// handle past the wide end, with a hanging link to the top board. Pulling the handle down (k 1) presses the top board
// down: the blast. Everything is in the bellows' frame: the hinge at the origin (the bottom board's top), +x along
// it. The static half (bottom board, nozzle, frame and post) goes into the forge's own merge; the top board, the
// leather and the lever are protos, posed every frame (forges.js).

export const BELLOWS = {
  len: 1.0, // board length (hinge to the wide end)
  open: 0.3, // the top board's angle open (radians)
  shut: 0.07, // pressed down
  pivot: [-0.06, 0.98, 0], // the lever's pivot over the nozzle end
  leverOpen: 0.22, // the lever's angle (up past the pivot) with the bellows open
  leverShut: -0.08,
  lever: 1.62, // the lever's length from the pivot to the handle
  link: 0.84, // where along the lever the link hangs
};

function boardShape(w0 = 0.09, w1 = 0.29) {
  const s = new THREE.Shape();
  const L = BELLOWS.len;
  s.moveTo(0.02, -w0);
  s.bezierCurveTo(0.35, -w0 - 0.02, 0.55, -w1, 0.78, -w1);
  s.bezierCurveTo(0.95, -w1, L, -w1 * 0.55, L, 0);
  s.bezierCurveTo(L, w1 * 0.55, 0.95, w1, 0.78, w1);
  s.bezierCurveTo(0.55, w1, 0.35, w0 + 0.02, 0.02, w0);
  s.lineTo(0.02, -w0);
  return s;
}
let BOARD = null;
/** a board: the teardrop in x-z, 0.045 thick, its top at y 0 */
function boardGeo() {
  if (!BOARD) {
    const g = new THREE.ExtrudeGeometry(boardShape(), { depth: 0.045, bevelEnabled: false, curveSegments: 6 });
    g.rotateX(Math.PI / 2); // the shape's y becomes -z... extrude along +y after the turn
    g.translate(0, 0, 0);
    BOARD = g;
  }
  return BOARD.clone();
}
/** points round the board's edge (x, z) */
function boardEdge(n = 26) {
  return boardShape().getSpacedPoints(n).map((p) => [p.x, p.y]);
}

/** the bellows' static half: the bottom board, the nozzle, the trestle under it (fh high), the lever's post */
export function bellowsBase(b, M, P, { fh = 0.5, post = true } = {}) {
  // the trestle: two A-legs and a rail
  for (const x of [0.18, 0.78]) {
    for (const sz of [-1, 1]) b.add(beam([x, -fh, sz * 0.26], [x, -0.05, sz * 0.12], 0.06, 0.06), M.timber, P);
    b.add(boxC(0.07, 0.06, 0.34), M.timber, A(P, x, -0.06, 0));
  }
  if (fh > 0.2) b.add(beam([0.18, -fh * 0.55, 0], [0.78, -fh * 0.55, 0], 0.05, 0.05), M.timber, P);
  // the bottom board (top at the hinge's y 0) and its brass studs
  b.add(boardGeo(), M.board, P);
  // the nozzle: an iron cone from the narrow end into the fire, a brass collar
  b.add(new THREE.CylinderGeometry(0.03, 0.065, 0.34, 8).rotateZ(Math.PI / 2), M.iron, A(P, -0.15, 0.02, 0));
  b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 8).rotateZ(Math.PI / 2), M.brass, A(P, 0.03, 0.02, 0));
  // the lever's post beside the nozzle end, up to the pivot
  if (post) {
    const [px, py] = BELLOWS.pivot;
    b.add(box(0.09, py + fh + 0.06, 0.09), M.timber, A(P, px, -fh, -0.2));
    b.add(boxC(0.05, 0.05, 0.24), M.iron, A(P, px, py, -0.1)); // the pivot pin
  }
}

/** the top board (moving): its hinge at the origin, the board at y 0.. (rotated about z by the opening) */
export function bellowsTop(b, M) {
  b.add(boardGeo(), M.board, at(0, 0.045, 0));
  // a batten across it and the iron eye the link hooks into
  b.add(boxC(0.06, 0.035, 0.46), M.timber, at(0.62, 0.06, 0));
  b.add(new THREE.TorusGeometry(0.035, 0.012, 4, 8), M.iron, at(BELLOWS.link, 0.09, 0, 0, 1, 0, Math.PI / 2));
  // a grab handle at the wide end (the golem works the giant one by it): a short post and a crossbar
  b.add(boxC(0.05, 0.13, 0.05), M.iron, at(0.95, 0.12, 0));
  b.add(boxC(0.05, 0.05, 0.26), M.leather, at(0.95, 0.19, 0));
}

/** the leather (scaled in y with the opening): a pleated skirt round the edge, from the bottom board up to the top */
export function bellowsLeather() {
  const edge = boardEdge(30);
  const tanOpen = Math.tan(BELLOWS.open);
  const rows = 6; // pleats: in, out, in...
  const pos = [];
  const col = [];
  const ring = (j) => {
    const v = j / rows;
    const out = j === 0 || j === rows ? 0 : j % 2 ? 0.035 : 0.008; // bulging folds
    return edge.map(([x, z]) => {
      const h = Math.max(0.004, (x - 0.01) * tanOpen);
      const len = Math.hypot(x - 0.5, z) || 1;
      const nx = (x - 0.5) / len, nz = z / len;
      return [x + nx * out * Math.min(1, x * 3), v * h, z + nz * out * Math.min(1, x * 3), j % 2 ? 0.06 : -0.06];
    });
  };
  const R = [];
  for (let j = 0; j <= rows; j++) R.push(ring(j));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < edge.length - 1; i++) {
      const a = R[j][i], b2 = R[j][i + 1], c = R[j + 1][i + 1], d = R[j + 1][i];
      // outward winding (the edge runs anticlockwise seen from above: keep the faces outward)
      for (const p of [a, c, b2, a, d, c]) {
        pos.push(p[0], p[1], p[2]);
        col.push(0.5 + (p === a || p === b2 ? R[j][0][3] : R[j + 1][0][3]), 0, 0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** the lever (moving): a pole from the pivot (origin) out along +x, the hanging link and the handle's crossbar */
export function bellowsLever(b, M) {
  const L = BELLOWS.lever;
  b.add(boxC(L + 0.1, 0.06, 0.06), M.timber, at(L / 2 - 0.02, 0, 0));
  // the link down to the top board's eye
  const lk = BELLOWS.link - BELLOWS.pivot[0];
  b.add(boxC(0.025, 0.8, 0.025), M.iron, at(lk, -0.4, 0));
  // the handle: a crossbar (wrapped in leather) at the end
  b.add(boxC(0.06, 0.06, 0.34), M.leather, at(L, 0, 0));
  b.add(boxC(0.07, 0.065, 0.06), M.iron, at(L, 0, 0));
}

// ---- quench tubs ---------------------------------------------------------------------------------------------

/**
 * A quench tub: a half barrel of staves with two iron hoops (kind 'barrel'), or a big riveted copper vat on a
 * stone ring (kind 'vat'). Water at wy under the rim. Returns { r, top, water } (local).
 */
export function quenchTub(b, M, P, { r = 0.38, h = 0.5, kind = 'barrel', seed = 3 } = {}) {
  const rng = new Rng(seed);
  const n = kind === 'vat' ? 16 : 12;
  if (kind === 'vat') {
    // the stone ring it sits in, then the copper drum, riveted bands, a rolled rim
    b.add(new THREE.CylinderGeometry(r + 0.12, r + 0.16, 0.22, n, 1), M.stone, A(P, 0, 0.11, 0));
    b.add(new THREE.CylinderGeometry(r, r * 0.97, h, n, 1, true), M.copper, A(P, 0, h / 2 + 0.05, 0));
    b.add(inside(new THREE.CylinderGeometry(r - 0.03, r * 0.97 - 0.03, h, n, 1, true)), M.copper, A(P, 0, h / 2 + 0.05, 0));
    for (const yy of [0.2, h * 0.62 + 0.05]) b.add(new THREE.CylinderGeometry(r + 0.015, r + 0.015, 0.05, n, 1, true), M.iron, A(P, 0, yy, 0));
    b.add(new THREE.TorusGeometry(r - 0.01, 0.03, 4, n).rotateX(Math.PI / 2), M.copper, A(P, 0, h + 0.05, 0));
    const top = h + 0.05;
    b.add(new THREE.CircleGeometry(r - 0.03, n).rotateX(-Math.PI / 2), M.water, A(P, 0, top - 0.1, 0));
    return { r, top, water: top - 0.1 };
  }
  // staves: separate boards in two tones, a little proud of each other
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const sw = (TAU * r) / n + 0.01;
    b.add(vary(boxC(sw, h + (i % 3 === 0 ? 0.03 : 0), 0.045), rng.float(-0.06, 0.06)), M.plank, A(P, Math.sin(a) * r, h / 2, Math.cos(a) * r, a));
  }
  b.add(inside(new THREE.CylinderGeometry(r - 0.02, r - 0.02, h - 0.04, n, 1, true)), M.board, A(P, 0, h / 2, 0));
  for (const yy of [h * 0.22, h * 0.78]) b.add(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.045, n, 1, true), M.rust, A(P, 0, yy, 0));
  b.add(new THREE.CircleGeometry(r - 0.02, n).rotateX(-Math.PI / 2), M.water, A(P, 0, h - 0.09, 0));
  return { r, top: h, water: h - 0.09 };
}

// ---- tools ---------------------------------------------------------------------------------------------------

/** a hammer: its handle along local -y from the head at the origin (head along x) */
export function hammer(b, M, P, s = 1) {
  b.add(boxC(0.15 * s, 0.06 * s, 0.06 * s), M.iron, P);
  b.add(boxC(0.02 * s, 0.065 * s, 0.065 * s), M.steel, A(P, 0.075 * s, 0, 0));
  b.add(boxC(0.04 * s, 0.36 * s, 0.04 * s), M.timber, A(P, 0, -0.2 * s, 0));
}
/** a pair of tongs, hanging jaws down: two long reins from a rivet at the origin */
export function tongs(b, M, P, s = 1) {
  for (const sd of [-1, 1]) {
    b.add(beam([0, 0, 0], [sd * 0.05 * s, 0.38 * s, 0], 0.03, 0.025), M.iron, P);
    b.add(beam([0, 0, 0], [sd * 0.035 * s, -0.12 * s, 0], 0.035, 0.03), M.iron, P);
  }
  b.add(boxC(0.04, 0.04, 0.04), M.rust, P);
}

/**
 * A tool rack: a board (len long) on two pegs off a wall at its back (local -z), or on two posts (stand: true),
 * hung with hammers, tongs and a file or two. y is the board's height.
 */
export function toolRack(b, M, P, { len = 1.1, y = 1.35, stand = false, seed = 5 } = {}) {
  const rng = new Rng(seed);
  if (stand) {
    for (const x of [-len / 2 + 0.06, len / 2 - 0.06]) {
      b.add(box(0.08, y + 0.12, 0.08), M.timber, A(P, x, 0, 0));
      b.add(boxC(0.3, 0.06, 0.08), M.timber, A(P, x, 0.03, 0)); // a foot
    }
  }
  b.add(boxC(len, 0.14, 0.05), M.timber, A(P, 0, y, stand ? 0 : 0.03));
  // pegs and what hangs on them
  const kinds = ['hammer', 'tongs', 'hammer', 'file', 'tongs', 'hammer'];
  const k = Math.max(3, Math.floor(len / 0.19));
  for (let i = 0; i < k; i++) {
    const x = -len / 2 + 0.12 + (i * (len - 0.24)) / Math.max(1, k - 1);
    const z = stand ? 0.05 : 0.08;
    b.add(boxC(0.025, 0.025, 0.09), M.iron, A(P, x, y - 0.02, z));
    const kind = kinds[(i + seed) % kinds.length];
    if (kind === 'hammer') hammer(b, M, A(P, x, y - 0.06, z + 0.02, 0, rng.float(0.85, 1.1)));
    else if (kind === 'tongs') tongs(b, M, A(P, x, y - 0.5, z + 0.02, 0, 1, 0, rng.float(-0.06, 0.06)));
    else b.add(boxC(0.035, 0.34, 0.02), M.steel, A(P, x, y - 0.24, z + 0.02));
  }
}

/** a coal bin: a box of planks (w x d, h high) heaped with coal, a shovel stuck in it */
export function coalBin(b, M, P, { w = 0.9, d = 0.55, h = 0.48, seed = 9, shovel = true } = {}) {
  const rng = new Rng(seed);
  b.add(boxC(w, 0.05, d), M.plankDark, A(P, 0, 0.025, 0));
  for (const [x, z, sw, sd] of [[0, d / 2, w, 0.04], [0, -d / 2, w, 0.04], [w / 2, 0, 0.04, d], [-w / 2, 0, 0.04, d]]) b.add(boxC(sw, h, sd), M.plank, A(P, x, h / 2, z));
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) b.add(boxC(0.06, h + 0.04, 0.06), M.timber, A(P, x, (h + 0.04) / 2, z));
  // the heap: lumps of coal mounding up over the rim
  const n = Math.round(w * d * 70);
  for (let i = 0; i < n; i++) {
    const x = rng.float(-w / 2 + 0.06, w / 2 - 0.06), z = rng.float(-d / 2 + 0.06, d / 2 - 0.06);
    const mid = 1 - Math.max(Math.abs(x) / (w / 2), Math.abs(z) / (d / 2));
    b.add(rock(rng.float(0.05, 0.085), seed * 13 + i, 0.8), M.coal, A(P, x, h - 0.08 + mid * 0.16 + rng.float(-0.02, 0.03), z, rng.float(0, TAU)));
  }
  if (shovel) {
    const a = [w * 0.18, h + 0.05, 0.02], t = [w * 0.42, h + 0.75, -0.06];
    b.add(pole(a, t, 0.022, 5), M.timber, P);
    b.add(boxC(0.18, 0.02, 0.22), M.iron, A(P, w * 0.14, h + 0.0, 0.03, 0, 1, -0.5, 0.3));
    b.add(boxC(0.12, 0.04, 0.04), M.timber, A(P, t[0], t[1], t[2]));
  }
}

/** a heap of something on the ground (coal, ore, ash): lumps in a mound r across */
export function heap(b, M, P, { r = 0.6, h = 0.4, n = 26, mat = 'coal', mat2 = null, seed = 11, size = [0.06, 0.12] } = {}) {
  const rng = new Rng(seed);
  b.add(blob(r * 0.85, { detail: 1, seed: seed, squash: h / r, flatBottom: 0.05 }), M[mat], P);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, TAU), d = Math.sqrt(rng.next()) * r * 0.9;
    const y = Math.max(0, (1 - (d / r) ** 2)) * h * 0.95;
    b.add(rock(rng.float(size[0], size[1]), seed * 17 + i, 0.75), mat2 && rng.next() < 0.35 ? M[mat2] : M[mat], A(P, Math.cos(a) * d, y, Math.sin(a) * d, rng.float(0, TAU)));
  }
}

/** a grindstone on its wooden frame, crank to +z */
export function grindstone(b, M, P) {
  for (const sz of [-1, 1]) {
    b.add(beam([-0.3, 0, sz * 0.14], [-0.06, 0.62, sz * 0.12], 0.06, 0.06), M.timber, P);
    b.add(beam([0.3, 0, sz * 0.14], [0.06, 0.62, sz * 0.12], 0.06, 0.06), M.timber, P);
  }
  b.add(boxC(0.62, 0.06, 0.06), M.timber, A(P, 0, 0.26, -0.14));
  b.add(boxC(0.62, 0.06, 0.06), M.timber, A(P, 0, 0.26, 0.14));
  b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14).rotateX(Math.PI / 2), M.stone, A(P, 0, 0.66, 0));
  b.add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6).rotateX(Math.PI / 2), M.iron, A(P, 0, 0.66, 0.02));
  b.add(boxC(0.04, 0.16, 0.04), M.iron, A(P, 0, 0.6, 0.27));
  b.add(boxC(0.04, 0.04, 0.12), M.timber, A(P, 0, 0.53, 0.32));
  // a trough of water under the stone
  b.add(boxC(0.4, 0.12, 0.16), M.plank, A(P, 0, 0.3, 0));
}

/** a stack of iron bars on two blocks */
export function ironBars(b, M, P, { len = 0.9, n = 7, seed = 13 } = {}) {
  const rng = new Rng(seed);
  for (const x of [-len * 0.32, len * 0.32]) b.add(boxC(0.12, 0.08, 0.3), M.timber, A(P, x, 0.04, 0));
  let row = 0, k = 0;
  while (k < n) {
    const inRow = Math.max(1, 4 - row);
    for (let i = 0; i < inRow && k < n; i++, k++) {
      b.add(boxC(len + rng.float(-0.08, 0.08), 0.045, 0.045), rng.next() < 0.5 ? M.iron : M.rust, A(P, rng.float(-0.03, 0.03), 0.1 + row * 0.045, (i - (inRow - 1) / 2) * 0.055, rng.float(-0.04, 0.04)));
    }
    row++;
  }
}

/** a bucket (iron, a rope handle), its water at the top */
export function bucket(b, M, P, s = 1) {
  b.add(lathe([[0, 0], [0.12 * s, 0], [0.15 * s, 0.26 * s], [0.16 * s, 0.27 * s], [0.0, 0.27 * s]].map(([r, y]) => [r, y]), 9), M.iron, P);
  b.add(new THREE.CircleGeometry(0.14 * s, 9).rotateX(-Math.PI / 2), M.water, A(P, 0, 0.24 * s, 0));
  b.add(new THREE.TorusGeometry(0.15 * s, 0.012, 4, 10, Math.PI), M.iron, A(P, 0, 0.27 * s, 0, 0.4));
}

/** a horseshoe (lying flat, open end +x): a picture, not a letter */
export function horseshoe(b, M, P, s = 1) {
  b.add(new THREE.TorusGeometry(0.07 * s, 0.018 * s, 4, 10, Math.PI * 1.45).rotateX(-Math.PI / 2).rotateY(-Math.PI * 0.23), M.iron, P);
}

/** an iron ring stand of hammers by the anvil (a stand with three hammers dropped in it) */
export function hammerStand(b, M, P) {
  b.add(box(0.06, 0.6, 0.06), M.iron, A(P, 0, 0, 0));
  b.add(new THREE.TorusGeometry(0.11, 0.018, 4, 10).rotateX(Math.PI / 2), M.iron, A(P, 0, 0.55, 0));
  b.add(boxC(0.3, 0.04, 0.3), M.iron, A(P, 0, 0.02, 0));
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1;
    hammer(b, M, A(P, Math.cos(a) * 0.07, 0.72, Math.sin(a) * 0.07, a, 1, Math.sin(a) * 0.15, Math.cos(a) * 0.15));
  }
}
