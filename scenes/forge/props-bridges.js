import * as THREE from 'three';
import { Rng, clamp, vnoise } from '../../engine/noise.js';
import { A, at, box, boxC, cyl, cone, blob, rock, vary, beam, litTop, chain, sagPts, rivet } from './props-shapes.js';

// The two bridges (props; docs/forge/props.md "The bridges"). Their walkable decks are the plan's (L.BRIDGES, a
// surface index.js registers); these draw them, read from the plan at build so they follow it:
//
//   - the Gate Bridge (stone): a low segmental arch of dark dressed basalt over the gate river just outside the Breach
//     Gate: a paved deck exactly on the walkable surface, spandrel walls, ring stones round the arch on both faces
//     (a bigger keystone), parapets with a pale coping, newel blocks at the four ends (one carries the bridge's lamp),
//     the soffit under the arch scorched by years of lava light;
//   - the iron bridge over the gully on the ledge path to the Old Mine: two riveted plate girders (stiffeners, rivet
//     rows top and bottom), a deck of iron plates on cross beams, stone seats on the banks, iron posts along both sides
//     with a sagging chain rail between their tops (and a lower chain), rust in patches.
//
//   buildBridges(ctx, M, R, kit, lamps) -> { gate, iron } each { anchors, chains: [[{ x, y, z }, ...]], stats() }

const TAU = Math.PI * 2;

/** a frame along a bridge: u along it from a (0) to b (len), v across (+ to the right of the way from a to b) */
export function frameOf(B) {
  const len = B.len;
  const dx = (B.b.x - B.a.x) / len, dz = (B.b.z - B.a.z) / len;
  const nx = -dz, nz = dx;
  const ry = Math.atan2(dx, dz); // three.js rotation.y that turns local +z along the deck (local +x is -n... see AT)
  const W = (u, v) => [B.a.x + dx * u + nx * v, B.a.z + dz * u + nz * v];
  const deckY = (u) => {
    const t = clamp(u / len, 0, 1);
    return B.a.y + (B.b.y - B.a.y) * t + B.arch * 4 * t * (1 - t);
  };
  // a matrix at deck coords (u, v, y): local +z along the deck, local +x across (towards -v), turned then pitched
  const AT = (u, v, y, pitch = 0, roll = 0, s = 1, yaw = 0) => {
    const [x, z] = W(u, v);
    return at(x, y, z, ry + yaw, s, -pitch, roll);
  };
  const P3 = (u, v, y) => {
    const [x, z] = W(u, v);
    return [x, y, z];
  };
  return { len, dx, dz, nx, nz, ry, W, deckY, AT, P3 };
}

/** a strip of quads: fn(i, j) -> [x, y, z] for i 0..nu, j 0..nv (smooth normals) */
export function grid(nu, nv, fn, flip = false) {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.set(fn(i, j), (j * (nu + 1) + i) * 3);
  const idx = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildBridges(ctx, M, R, kit, lamps) {
  const L = ctx.layout;
  const out = {};
  const B = L.BRIDGE || {};
  if (B.gate) out.gate = gateBridge(ctx, M, R, kit, lamps, B.gate);
  if (B.iron) out.iron = ironBridge(ctx, M, R, kit, lamps, B.iron);
  return out;
}

// ---- the Gate Bridge ---------------------------------------------------------------------------------------------

export function gateBridge(ctx, M, R, kit, lamps, Bd, opt = {}) {
  const L = ctx.layout;
  const F = frameOf(Bd);
  const { len, W, deckY, AT, P3 } = F;
  const rng = new Rng(opt.seed ?? 7711);
  const b = R.get(R.at((Bd.a.x + Bd.b.x) / 2, (Bd.a.z + Bd.b.z) / 2));
  const hw = Bd.hw;
  const G = (u, v) => {
    const [x, z] = W(u, v);
    return kit.H(x, z);
  };
  const lavaY = (u) => {
    const [x, z] = W(u, 0);
    return L.lavaAt(x, z);
  };
  // the river's span under the deck: where lava runs within the deck's width (plus a margin for the banks)
  let u0 = null, u1 = null;
  for (let u = 0; u <= len; u += 0.05) {
    let wet = false;
    for (const v of [-hw, 0, hw]) {
      const [x, z] = W(u, v);
      if (L.lavaAt(x, z) !== null) wet = true;
    }
    if (wet) {
      if (u0 === null) u0 = u;
      u1 = u;
    }
  }
  if (u0 === null) {
    u0 = len * 0.2;
    u1 = len * 0.8;
  }
  u0 = Math.max(0.35, u0 - 0.28);
  u1 = Math.min(len - 0.35, u1 + 0.28);
  const span = u1 - u0;
  // the arch: a segmental curve from its springing (just over the lava at the banks) to its crown under the deck
  // (the river's surface under the span; the Gate Bridge's river sits at about -0.4, the harbour's at -12)
  let lava = -Infinity;
  for (let u = u0; u <= u1; u += 0.2) {
    const l = lavaY(u);
    if (l !== null) lava = Math.max(lava, l);
  }
  if (!Number.isFinite(lava)) lava = Math.min(deckY(0), deckY(len)) - 1.2;
  const spring = lava + 0.12;
  const crown = deckY((u0 + u1) / 2) - 0.3;
  const archY = (u) => {
    const t = clamp((u - u0) / span, 0, 1);
    return spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
  };
  const PT = 0.34; // parapet thickness
  const PH = 0.62; // parapet height over the deck
  const vOut = hw + PT; // the outer faces
  const ue0 = -0.55, ue1 = len + 0.55; // the masonry runs past the deck's ends onto the banks

  // ---- the deck: paving slabs on the walkable surface (rows across, each its own tone) ----
  {
    let u = ue0;
    let row = 0;
    while (u < ue1 - 0.05) {
      const w = Math.min(ue1 - u, rng.float(0.42, 0.6));
      const um = u + w / 2;
      const y0 = deckY(u), y1 = deckY(u + w);
      const pitch = Math.atan2(y1 - y0, w);
      // two or three slabs across a row, staggered
      const n = row % 2 ? 3 : 2;
      let v = -hw;
      for (let k = 0; k < n; k++) {
        const sw = (2 * hw) / n;
        const vm = v + sw / 2;
        b.add(vary(boxC(sw - 0.025, 0.12, w - 0.025), rng.float(-0.1, 0.06)), M.blocks, AT(um, vm, (y0 + y1) / 2 - 0.06, pitch, rng.float(-0.01, 0.01)));
        v += sw;
      }
      u += w;
      row++;
    }
    // a bed under the slabs (so nothing shows through their seams)
    b.add(grid(16, 1, (i, j) => P3(ue0 + ((ue1 - ue0) * i) / 16, (j ? -1 : 1) * (hw + 0.02), deckY(ue0 + ((ue1 - ue0) * i) / 16) - 0.1), true), M.stone);
  }

  // ---- the spandrel walls (both faces): from under the parapet down to the arch over the river, to the ground beyond ----
  const bottomAt = (u, v) => {
    if (u > u0 + 0.02 && u < u1 - 0.02) return archY(u);
    return Math.min(G(u, v), deckY(u) - 0.3) - 0.35;
  };
  for (const s of [-1, 1]) {
    const v = s * vOut;
    const n = 28;
    const geo = grid(n, 1, (i, j) => {
      const u = ue0 + ((ue1 - ue0) * i) / n;
      return P3(u, v, j ? deckY(u) + 0.01 : bottomAt(u, v));
    }, s > 0);
    b.add(vary(geo, -0.04), M.blocks);
  }
  // the ends of the masonry (closing the walls at the banks)
  for (const ue of [ue0, ue1]) {
    const geo = grid(4, 1, (i, j) => {
      const v = -vOut + (2 * vOut * i) / 4;
      return P3(ue, v, j ? deckY(ue) + 0.01 : Math.min(G(ue, v), deckY(ue) - 0.3) - 0.35);
    }, ue === ue0);
    b.add(geo, M.blocks);
  }
  // the soffit: the arch's underside across the bridge's width (scorched dark by the lava's years)
  {
    const n = 16;
    const geo = grid(n, 1, (i, j) => {
      const u = u0 + (span * i) / n;
      return P3(u, (j ? -1 : 1) * vOut, archY(u));
    });
    b.add(vary(geo, -0.2), M.stone);
  }
  // the ring stones round the arch on both faces (voussoirs, slightly proud, alternating tones), a big keystone
  {
    const n = 11;
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const ua = u0 + (span * i) / n, ub = u0 + (span * (i + 1)) / n;
        const um = (ua + ub) / 2;
        const ya = archY(ua), yb = archY(ub), ym = archY(um);
        const ang = Math.atan2(yb - ya, ub - ua);
        const key = i === Math.floor(n / 2);
        const h = key ? 0.42 : 0.3;
        b.add(vary(boxC(0.1, h, Math.hypot(ub - ua, yb - ya) - 0.03), i % 2 ? 0.06 : -0.02), M.stone, AT(um, s * (vOut + 0.03), ym + h / 2 - 0.04, ang));
      }
    }
  }
  // the springing blocks and the banks' footing stones (where the arch meets the bank, by the lava)
  for (const uE of [u0, u1]) {
    for (const s of [-1, 1]) {
      const y = spring - 0.25;
      b.add(vary(boxC(0.52, 0.5, 0.5), -0.06), M.stone, AT(uE, s * (vOut - 0.05), y));
    }
    for (let k = 0; k < 4; k++) b.add(rock(rng.float(0.14, 0.22), 7900 + k + Math.round(uE * 10), 0.6), M.stone, AT(uE + (uE === u0 ? -0.35 : 0.35) * rng.float(0.6, 1.2), rng.float(-1, 1) * (vOut + 0.3), spring - 0.15));
  }

  // ---- the parapets: low walls along both sides with a pale coping, newel blocks at the four ends ----
  const newels = [];
  for (const s of [-1, 1]) {
    const v = s * (hw + PT / 2);
    const n = 8;
    for (let i = 0; i < n; i++) {
      const ua = ue0 + 0.3 + ((ue1 - ue0 - 0.6) * i) / n, ub = ue0 + 0.3 + ((ue1 - ue0 - 0.6) * (i + 1)) / n;
      const um = (ua + ub) / 2;
      const ya = deckY(ua), yb = deckY(ub);
      const pitch = Math.atan2(yb - ya, ub - ua);
      const l = Math.hypot(ub - ua, yb - ya) + 0.02;
      b.add(vary(boxC(PT, PH, l), rng.float(-0.06, 0.02)), M.blocks, AT(um, v, (ya + yb) / 2 + PH / 2 - 0.02, pitch));
      b.add(litTop(boxC(PT + 0.08, 0.09, l + 0.01), 0.16, 0.02), M.stone, AT(um, v, (ya + yb) / 2 + PH + 0.025, pitch));
    }
    for (const ue of [ue0 + 0.1, ue1 - 0.1]) {
      const y = deckY(clamp(ue, 0, len));
      const top = y + PH + 0.32;
      b.add(vary(box(0.5, top - y + 0.4, 0.5), -0.02), M.blocks, AT(ue, s * (hw + PT / 2 + 0.04), y - 0.4));
      b.add(litTop(box(0.58, 0.09, 0.58), 0.16), M.stone, AT(ue, s * (hw + PT / 2 + 0.04), top));
      b.add(cone(0.36, 0.22, 4), M.stone, AT(ue, s * (hw + PT / 2 + 0.04), top + 0.09, 0, 0, 1, Math.PI / 4));
      const [x, z] = W(ue, s * (hw + PT / 2 + 0.04));
      newels.push({ x, y: top + 0.09, z, u: ue, s });
      kit.collide({ x, z, r: 0.34 });
    }
  }
  // soot on the parapets' river side and ash in the joints at the deck's edges
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const u = rng.float(0.3, len - 0.3);
    const [x, z] = W(u, s * (hw - 0.12));
    b.add(blob(rng.float(0.1, 0.18), { detail: 1, lump: 0.25, seed: 8000 + i, squash: 0.3 }), M.ash, at(x, deckY(u) + 0.01, z));
  }

  // ---- the lamp: a lamp post on the town end's east newel (the side the default camera sees) ----
  let lamp = null;
  {
    const nw = newels.filter((n) => n.u > len / 2).sort((a, b) => b.x + b.z - (a.x + a.z))[0];
    if (nw && lamps) lamp = lamps.add({ kind: 'post', x: nw.x, y: nw.y - 0.02, z: nw.z, ry: F.ry - Math.PI / 2 * nw.s, h: 1.55, group: opt.group ?? 'gate', name: opt.lamp ?? 'gate-bridge', light: opt.light === undefined ? { radius: 3.6, intensity: 3.8 } : opt.light });
  }

  // ---- colliders along the parapets (so the walker keeps to the deck) ----
  for (const s of [-1, 1]) {
    const [x, z] = W(len / 2, s * (hw + PT / 2));
    kit.collide({ x, z, hw: 0.12 + PT / 2 - 0.06, hd: (ue1 - ue0) / 2, ry: -F.ry });
  }
  kit.pool({ x: (Bd.a.x + Bd.b.x) / 2, z: (Bd.a.z + Bd.b.z) / 2, rx: vOut + 0.25, rz: len / 2 + 0.6, ry: F.ry, box: true, lean: 0.3, strength: 0.6, y: lava + 0.02 });
  // ash drifted against the newels' feet on the banks
  for (const n of newels) kit.drift(n.x, n.z, 0.3, { k: 0.8 });
  return {
    anchors: { a: { ...Bd.a }, b: { ...Bd.b }, newels, lamp: lamp ? lamp.glass : null, arch: { u0, u1, spring, crown } },
    chains: [],
    stats: () => ({ span: +span.toFixed(2) }),
  };
}

// ---- the iron bridge ---------------------------------------------------------------------------------------------

function ironBridge(ctx, M, R, kit, lamps, Bd) {
  const L = ctx.layout;
  const F = frameOf(Bd);
  const { len, W, deckY, AT, P3 } = F;
  const rng = new Rng(7733);
  const b = R.get('mine');
  const hw = Bd.hw;
  const vg = hw + 0.1; // the girders' webs
  const D = 0.55; // girder depth under the deck top
  const up = 0.2; // the girders' top flange over the deck (a kerb)
  const ue0 = -0.45, ue1 = len + 0.45;
  const G = (u, v) => {
    const [x, z] = W(u, v);
    return kit.H(x, z);
  };

  // ---- the girders: a web, top and bottom flanges, stiffeners, rivet rows ----
  for (const s of [-1, 1]) {
    const v = s * vg;
    const n = 10;
    for (let i = 0; i < n; i++) {
      const ua = ue0 + ((ue1 - ue0) * i) / n, ub = ue0 + ((ue1 - ue0) * (i + 1)) / n;
      const um = (ua + ub) / 2;
      const ya = deckY(ua), yb = deckY(ub);
      const pitch = Math.atan2(yb - ya, ub - ua);
      const l = Math.hypot(ub - ua, yb - ya) + 0.01;
      const ym = (ya + yb) / 2;
      const rust = rng.chance(0.35);
      b.add(vary(boxC(0.05, D + up, l), rng.float(-0.06, 0.03)), rust ? M.rust : M.iron, AT(um, v, ym + (up - D) / 2, pitch));
      b.add(litTop(boxC(0.2, 0.05, l), 0.22), M.iron, AT(um, v, ym + up, pitch));
      b.add(boxC(0.22, 0.05, l), M.iron, AT(um, v, ym - D, pitch));
      // rivets along the top and bottom flanges, outer face
      for (let k = 0; k < 4; k++) {
        const u = ua + ((k + 0.5) * (ub - ua)) / 4;
        for (const yy of [up - 0.07, -D + 0.07]) b.add(rivet(0.045), M.iron, AT(u, v + s * 0.035, deckY(u) + yy, 0, s * Math.PI / 2));
      }
    }
    // stiffeners every 0.7 m on the outer face
    for (let u = ue0 + 0.3; u < ue1 - 0.2; u += 0.7) {
      b.add(litTop(boxC(0.05, D + up - 0.08, 0.07), 0.2), M.iron, AT(u, v + s * 0.05, deckY(u) + (up - D) / 2));
    }
  }
  // ---- the deck: iron plates (rows across, a seam between) on cross beams ----
  {
    let u = ue0 + 0.05;
    while (u < ue1 - 0.08) {
      const w = Math.min(ue1 - 0.05 - u, 0.62);
      const um = u + w / 2;
      const y0 = deckY(u), y1 = deckY(u + w);
      b.add(vary(boxC(2 * vg - 0.06, 0.04, w - 0.02), rng.float(-0.06, 0.05)), rng.chance(0.25) ? M.rust : M.iron, AT(um, 0, (y0 + y1) / 2 - 0.02, Math.atan2(y1 - y0, w)));
      // a row of rivets along the plate's seam
      for (const v of [-0.5, 0, 0.5]) b.add(rivet(0.04), M.iron, AT(u + 0.03, v, deckY(u + 0.03) - 0.005));
      u += w;
    }
    for (let u = ue0 + 0.2; u < ue1; u += 0.9) b.add(boxC(2 * vg, 0.14, 0.1), M.iron, AT(u, 0, deckY(u) - 0.13));
    // diagonal bracing under the deck (seen from below the ledge)
    for (let k = 0; k < 3; k++) {
      const ua = ue0 + 0.3 + k * ((ue1 - ue0 - 0.6) / 3), ub = ua + (ue1 - ue0 - 0.6) / 3;
      b.add(beam(P3(ua, -vg, deckY(ua) - 0.3), P3(ub, vg, deckY(ub) - 0.3), 0.05, 0.05), M.rust, null);
      b.add(beam(P3(ua, vg, deckY(ua) - 0.3), P3(ub, -vg, deckY(ub) - 0.3), 0.05, 0.05), M.iron, null);
    }
  }
  // ---- the stone seats on the banks under the girders' ends ----
  for (const [ue, dir] of [[ue0 + 0.2, -1], [ue1 - 0.2, 1]]) {
    const yTop = deckY(clamp(ue, 0, len)) - D - 0.03;
    for (const s of [-1, 1]) {
      const g = G(ue, s * vg);
      const hgt = Math.max(0.3, yTop - g + 0.5);
      b.add(vary(box(0.7, hgt, 0.7), -0.04), M.blocks, AT(ue, s * vg, yTop - hgt));
    }
    b.add(vary(box(0.6, 0.3, 2 * vg + 0.5), 0.02), M.blocks, AT(ue - dir * 0.05, 0, yTop - 0.3, 0, 0, 1, Math.PI / 2));
    for (let k = 0; k < 4; k++) b.add(rock(rng.float(0.15, 0.25), 7950 + k + (dir > 0 ? 9 : 0), 0.6), M.stone, AT(ue + dir * rng.float(0.3, 0.7), rng.float(-1.3, 1.3), G(ue + dir * 0.5, 0) - 0.05));
  }

  // ---- posts and the chain rail ----
  const chains = [];
  const posts = [];
  for (const s of [-1, 1]) {
    const v = s * (vg + 0.02);
    const tops = [];
    const n = 5;
    for (let i = 0; i <= n; i++) {
      const u = ue0 + 0.12 + ((ue1 - ue0 - 0.24) * i) / n;
      const y = deckY(u) + up;
      const h = 0.95;
      b.add(litTop(box(0.08, h, 0.08), 0.2), i % 2 ? M.iron : M.rust, AT(u, v, y));
      b.add(blob(0.065, { detail: 0, seed: i + (s > 0 ? 10 : 0) }), M.iron, AT(u, v, y + h + 0.02));
      b.add(new THREE.TorusGeometry(0.05, 0.016, 3, 8), M.iron, AT(u, v, y + h - 0.06, 0, 0, 1, Math.PI / 2));
      // a gusset tying the post to the girder
      b.add(beam(P3(u, v, y + 0.4), P3(u, v + s * 0.22, y - 0.02), 0.04, 0.05), M.iron, null);
      const [x, z] = W(u, v);
      tops.push([x, y + h - 0.06, z]);
      posts.push({ x, y, z, top: y + h });
    }
    // the top chain, sagging between the posts, and a lower one
    for (let i = 0; i < tops.length - 1; i++) {
      const pts = sagPts(tops[i], tops[i + 1], 0.12, 6);
      chain(b, M, pts, 0.12, 800 + i * 3 + (s > 0 ? 50 : 0));
      chains.push(pts.map(([x, y, z]) => ({ x, y, z })));
      const lo = sagPts([tops[i][0], tops[i][1] - 0.45, tops[i][2]], [tops[i + 1][0], tops[i + 1][1] - 0.45, tops[i + 1][2]], 0.08, 5);
      chain(b, M, lo, 0.11, 900 + i * 3 + (s > 0 ? 50 : 0));
    }
    // colliders along the side (the walker keeps between the chains)
    const [x, z] = W(len / 2, s * (vg + 0.02));
    kit.collide({ x, z, hw: 0.06, hd: (ue1 - ue0) / 2 - 0.1, ry: -F.ry });
  }
  // ---- a lantern hanging from the mine end's south post (the ledge's lamp) ----
  let lamp = null;
  if (lamps) {
    const p = posts.filter((q) => Math.hypot(q.x - Bd.b.x, q.z - Bd.b.z) < 1.2).sort((a, c) => c.z - a.z)[0];
    if (p) {
      // a short arm off the post's top, out over the deck's end, the lantern under it
      const s = Math.sign((p.x - Bd.b.x) * F.nx + (p.z - Bd.b.z) * F.nz) || 1;
      const ax = p.x - F.nx * s * 0.42, az = p.z - F.nz * s * 0.42;
      b.add(beam([p.x, p.top + 0.08, p.z], [ax, p.top + 0.08, az], 0.045, 0.045), M.iron, null);
      b.add(box(0.05, 0.36, 0.05), M.iron, at(p.x, p.top - 0.05, p.z));
      lamp = lamps.add({ kind: 'hang', x: ax, y: p.top + 0.06, z: az, ry: F.ry, group: 'mine', name: 'iron-bridge', drop: 0.12, scale: 0.75, light: { radius: 3.3, intensity: 3.4 } });
    }
  }
  kit.pool({ x: (Bd.a.x + Bd.b.x) / 2, z: (Bd.a.z + Bd.b.z) / 2, rx: vg + 0.2, rz: len / 2 + 0.3, ry: F.ry, box: true, lean: 0.3, strength: 0.5 });
  return {
    anchors: { a: { ...Bd.a }, b: { ...Bd.b }, posts, lamp: lamp ? lamp.glass : null },
    chains,
    stats: () => ({ posts: posts.length }),
  };
}
