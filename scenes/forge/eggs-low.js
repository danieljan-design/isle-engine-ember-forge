import * as THREE from 'three';
import { defineRamp } from '../../engine/palette.js';
import { at, cyl, boxC, blob } from '../../engine/geo.js';
import { U } from '../../engine/material.js';
import { EBuilder, ell, shade, ownMaterial, setShadow, ease, easeOut, bump, wobble, rnd, clamp, TAU, DEG, framePoint, lin } from './eggs-kit.js';
import { Moment, smithNear } from './eggs-lake.js';

// The Lowlands' six eggs (DESIGN 12, docs/forge/eggs.md): 13 the geyser hat, 14 the obsidian mirror, 15 the
// cinderling birthday, 16 the message in a bottle, 17 the lighthouse, 18 the wyrm egg. The geysers, the cinderlings,
// the lighthouse and the wyrms belong to other modules (lava, folk, buildings, life): each is called through optional
// chaining, with a small stand-in of our own drawn until they are there.

const V3 = THREE.Vector3;

let rampsDone = false;
function lowRamps() {
  if (rampsDone) return;
  rampsDone = true;
  // polished obsidian: near black violet with a cool sheen
  defineRamp('feggs.obsidian', ['#0f0c14', '#17121e', '#211a2a', '#2c2338', '#3a2f4a', '#4d3f5e', '#6a5a80']);
  // (look round 3, R3-EG1) the mirror's face: the day sky in black glass, near black at the foot to a cool steel lilac
  // at the top (it read as a purple card in the violet obsidian ramp), the top tone for the lit bevel
  defineRamp('feggs.mirror', ['#0e0c13', '#1a1823', '#282636', '#38384b', '#4c4e64', '#666a80', '#878aa0', '#b4b6c6']);
  // a geyser's mineral rim (pale sinter) and the cinderlings' cooling crust
  defineRamp('feggs.sinter', ['#3a3430', '#575049', '#7a7064', '#9c9080', '#bcb09c', '#d4c8b2']);
  defineRamp('feggs.crust', ['#141016', '#1e181f', '#2a2128', '#382b32', '#46363c', '#56444a']);
  // the bottle's green glass, the wheat inside it, a hen's feather
  defineRamp('feggs.bottle', ['#0e2018', '#163424', '#1f4a32', '#2c6442', '#3f8056', '#5a9e6e']);
  defineRamp('feggs.wheat', ['#5a4418', '#8a6a24', '#b8902e', '#d8b44a', '#ecd47a']);
  // the birthday candle's wax (a rosy pink) and the lighthouse's red bands
  defineRamp('feggs.wax', ['#4a2026', '#76384a', '#a25a64', '#c88080', '#e4a4a0']);
  defineRamp('feggs.band', ['#2e1210', '#4a1c16', '#6a281e', '#8a3626', '#a84630', '#c05a3c']);
  // the wyrm's egg (a warm shell lit from inside) and the hatchling's hide
  defineRamp('feggs.wyrmEgg', ['#3a1a12', '#6a2c16', '#9a4a1e', '#c8702c', '#e8a04a', '#f8d07a']);
  defineRamp('feggs.wyrm', ['#1a0e10', '#2e1414', '#4a1c18', '#6e2a1c', '#93401f', '#b5582a']);
  // the far ship on the cloud sea: a dark hull (ribs, fins, the gondola), and (look round 2, EG1) a weathered canvas
  // envelope in a longer ramp, so its lit top, body and shade side read as three tones over the cloud sea
  defineRamp('feggs.ship', ['#141018', '#1c1622', '#262030', '#322a3e', '#3e3550']);
  defineRamp('feggs.sail', ['#2c2530', '#3e3440', '#544652', '#6c5a64', '#86727a', '#a28c8e', '#bca6a0']);
}

const lowMats = (() => {
  let m = null;
  return () => {
    if (m) return m;
    lowRamps();
    m = {
      obsidian: ownMaterial({ ramp: 'feggs.obsidian', ramp2: 'feggs.crust', grain: 0.08, speckle: 0.15, sunK: 0.42, skyK: 0.22, wrap: 0.0, outline: 0.9, snow: 0, lift: -0.05, lampK: 0.5, eggId: 'obsidian' }),
      // (R3-EG1) the mirror's slab: the face's tone is its reflection (per vertex), so the sun moves it little
      mirror: ownMaterial({ ramp: 'feggs.mirror', ramp2: 'feggs.crust', grain: 0.05, speckle: 0.1, sunK: 0.18, skyK: 0.1, wrap: 0.0, outline: 0.9, snow: 0, lift: -0.02, lampK: 0.5, eggId: 'mirror' }),
      sinter: ownMaterial({ ramp: 'feggs.sinter', ramp2: 'feggs.crust', grain: 0.5, mottle: 0.4, mottleScale: 6, outline: 0.6, snow: 0 }),
      crust: ownMaterial({ ramp: 'feggs.crust', ramp2: 'feggs.sinter', grain: 0.45, mottle: 0.3, mottleScale: 5, outline: 0.85, snow: 0 }),
      bottle: ownMaterial({ ramp: 'feggs.bottle', ramp2: 'feggs.wood', grain: 0.12, speckle: 0.2, sunK: 0.7, skyK: 0.4, outline: 0.7, snow: 0, lift: 0.05 }),
      wheat: ownMaterial({ ramp: 'feggs.wheat', ramp2: 'feggs.cream', grain: 0.3, outline: 0.4, snow: 0, lift: 0.08 }),
      wax: ownMaterial({ ramp: 'feggs.wax', ramp2: 'feggs.cream', grain: 0.15, outline: 0.6, snow: 0, lift: 0.08 }),
      tower: ownMaterial({ ramp: 'feggs.cream', ramp2: 'feggs.band', grain: 0.35, mottle: 0.3, mottleScale: 3, outline: 1, snow: 0, pattern: 'blocks', patternSize: [0.5, 0.3], patternAmt: 0.5 }),
      shipHull: ownMaterial({ ramp: 'feggs.ship', ramp2: 'feggs.sail', grain: 0.2, outline: 0.8, snow: 0, sunK: 0.4, skyK: 0.45 }),
      wyrm: ownMaterial({ ramp: 'feggs.wyrm', ramp2: 'feggs.hot', grain: 0.25, outline: 0.9, snow: 0, lift: 0.04 }),
    };
    return m;
  };
})();

/** an egg-shaped geometry: radius r, taller by `tall`, pointed a little at the top */
function eggGeo(r, tall = 1.3, seg = 12) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 3));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / r;
    const k = 1 - 0.16 * Math.max(0, y);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * tall, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
/** a geometry that glows by its own material, its emissive driven per frame */
function glowMat(id, ramp, emissive, o = {}) {
  lowRamps();
  return ownMaterial({ ramp, ramp2: ramp, grain: 0.25, outline: 0.3, snow: 0, wet: 0, speckle: 0.3, sunK: 0.2, skyK: 0.15, lift: 0.08, emissive, emissiveDay: 0.4, emissiveNight: 0.9, glow: 0.8, eggId: id, ...o });
}

// ======================================================================================================
// 13. The geyser ride: stand in the Obsidian Flats' biggest geyser when it blows. In the 'hat' version (the smith's rig
// has the 'bandana' tag now; ?geyser13=hat) his bandana flies off high and floats back onto his head; in the ride (the
// default, look round 2) the jet lifts the smith himself
// on its top, holds him up there bobbing, and lets him drift down again as it falls (the geyser ride). The geyser is
// the lava module's (lava.geyser(): its rhythm, its jet, world 'geyser' { big, phase }); a small one of ours stands in
// when it is missing.

// (look round 2: both versions rendered side by side at ppu 24. The ride reads as a clip: the smith on the jet's top,
// bobbing, drifting down. In the hat version he stands inside the jet's column, hidden, and the bandana is a few dark
// pixels in the spray. So the ride is the default; ?geyser13=hat or egg(13).mode = 'hat' plays the hat)
const GEYSER13_DEFAULT = 'ride';
export function geyserHat(K) {
  const { L, scene, fx, world } = K;
  const S = L.SITES.eggGeyser || L.SITES.geyserBig;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const LG = () => {
    const f = K.modules.lava?.geyser;
    if (typeof f !== 'function') return null;
    try {
      return f() || null;
    } catch {
      return null;
    }
  };
  const g0 = LG();
  const vx = g0?.x ?? S.x, vz = g0?.z ?? S.z;
  // the mouth: terrain's pit and the lava's pool in it; he stands in the pool (a walkable disc at its level)
  const mouth = (K.modules.terrain?.mouths || []).find?.((q) => q.kind === 'geyser' && Math.hypot(q.x - vx, q.z - vz) < 1) || null;
  const top = g0?.y ?? (mouth ? mouth.floor + 0.14 : K.ground(vx, vz) + 0.4);
  const pitR = mouth?.r ?? 0.7;
  world.addSurface((x, z) => (Math.hypot(x - vx, z - vz) < pitR + 0.05 ? top : null));
  const vent = new V3(vx, top, vz);
  // our own stand-in (only without the lava's geysers): a sinter rim and a jet of puffs
  let rim = null;
  if (!g0) {
    const b = new EBuilder();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      b.add(blob(0.22, { detail: 1, lump: 0.35, seed: 40 + i, squash: 0.55, flatBottom: 0.3 }), M.sinter, at(vx + Math.cos(a) * (pitR + 0.15), K.ground(vx + Math.cos(a) * (pitR + 0.15), vz + Math.sin(a) * (pitR + 0.15)), vz + Math.sin(a) * (pitR + 0.15)), 0.02 * (i % 3), 0);
    }
    rim = b.make('eggs:geyser:rim');
    scene.add(rim);
  }
  K.clearAround(vx, vz, 1.4);
  const smith = () => K.smith;
  // (look round 2, R2-C1: the smith's rig carries the 'bandana' tag now.) Two versions: 'hat' (the bandana flies off
  // and floats back onto his head) and 'ride' (the jet lifts him). ?geyser13=ride|hat or egg(13).mode picks one;
  // the hat needs the tag (without it the ride plays)
  const q13 = K.ctx?.params?.get?.('geyser13');
  let mode = q13 === 'ride' || q13 === 'hat' ? q13 : GEYSER13_DEFAULT;
  const hatTag = () => mode === 'hat' && !!smith()?.rig?.hasTag?.('bandana');
  const OWN = { per: 38, lead: 2.0, blow: 5.0 };
  const st = { burstT: -99, armed: false, rideOn: false, lift: 0, lastLand: -99 };
  const m = Moment(9);
  // the jet's height now (the lava's, or ours)
  function jetH() {
    const g = LG();
    if (g) return g.state?.h ?? 0;
    const a = K.t - st.burstT;
    return a < 0 || a > OWN.blow ? 0 : 6.5 * ease(a / 0.5) * (1 - ease((a - OWN.blow + 1.4) / 1.4));
  }
  // the bandana that flies (only with the tag): a soot cap and two tails
  const hb = new EBuilder();
  hb.add(ell(0.13, 0.07, 0.14, 0, 0, 0, 10, 6), M.crust, null, -0.05, 0);
  for (const sd of [1, -1]) hb.add(boxC(0.04, 0.16, 0.015).translate(0, -0.08, 0), M.crust, at(sd * 0.03, -0.02, -0.12, 0, 1, 0.4, sd * 0.3), -0.02, 0);
  const hat = hb.make('eggs:geyser:bandana');
  hat.visible = false;
  scene.add(hat);
  const onIt = (s) => s && Math.hypot(s.pos.x - vx, s.pos.z - vz) < pitR + 0.35;
  // the burst (the lava's event, or ours)
  function burst() {
    st.burstT = K.t;
    const s = smith();
    if ((st.armed || onIt(s)) && !m.live()) {
      st.armed = false;
      m.start();
      if (hatTag()) s?.rig?.show?.('bandana', false);
      K.emit('geyser', 'whoosh', vent);
    }
  }
  world.on((type, d) => {
    if (type === 'geyser' && d?.big && d.phase === 'burst') burst();
  });
  const rideFn = (out) => {
    out.x = vx;
    out.z = vz;
    out.y = top + st.lift;
    return out;
  };
  const tmp = new V3();

  return {
    n: 13,
    id: 'geyser',
    get name() {
      return hatTag() ? 'the geyser hat' : 'the geyser ride';
    },
    /** 'hat' | 'ride' (look round 2) */
    get mode() {
      return hatTag() ? 'hat' : 'ride';
    },
    set mode(v) {
      if (v === 'hat' || v === 'ride') mode = v;
    },
    hint: 'The biggest geyser on the glass flats has a sense of humour. Stand right in it and wait.',
    where: 'the biggest geyser on the Obsidian Flats',
    how: 'Stand in the big geyser\'s pool on the Obsidian Flats until it blows (about a minute apart): the jet lifts the smith high on its top and lets him float back down.',
    anchor: vent,
    stand: { x: vx, z: vz },
    free: false,
    view: { ppu: 24, dy: 3.4, follow: false }, // (R2-EG4: ppu 24, the smith on the jet about 20 px)
    root: rim,
    roots: [hat],
    m,
    /** trigger: the geyser erupts now (the lava's lead-in first, about 3.6 s, then the jet) and the smith rides it */
    play() {
      st.armed = true;
      const g = LG();
      if (g?.erupt) g.erupt();
      else burst();
    },
    at(t) {
      m.hold(t);
    },
    release() {
      m.stop();
      if (st.rideOn) {
        st.rideOn = false;
        st.lift = 0;
        smith()?.ride?.(null);
      }
      if (hatTag()) smith()?.rig?.show?.('bandana', true);
    },
    cull() {
      if (rim) rim.visible = K.inView(vx, vz, 3);
    },
    update(dt, t) {
      m.step(dt);
      if (!LG() && t % OWN.per < dt) burst();
      const s = smith();
      if (!m.on || !s) {
        if (st.rideOn) {
          st.rideOn = false;
          st.lift = 0;
          s?.ride?.(null);
        }
        return;
      }
      const u = m.t;
      if (hatTag()) {
        if (m.cross(4.4)) {
          s.rig?.show?.('bandana', true);
          K.emit('geyser', 'land', vent);
          K.found('geyser');
        }
        return;
      }
      // the ride: he rides the jet's top up, bobs on it, then drifts down slower than it falls
      const h = jetH();
      const want = Math.max(0, h - 0.5);
      if (want > st.lift) st.lift += (want - st.lift) * Math.min(1, dt * 5);
      else st.lift = Math.max(want, st.lift - dt * 1.6);
      const bob = h > 2 ? 0.08 * Math.sin(u * 7) : 0;
      const lift0 = st.lift;
      st.lift = lift0 + bob;
      if (!st.rideOn && st.lift > 0.05) {
        st.rideOn = true;
        s.ride?.(rideFn);
      }
      if (st.rideOn && u > 2 && lift0 < 0.02) {
        st.rideOn = false;
        st.lift = 0;
        s.ride?.(null);
        K.emit('geyser', 'land', vent);
        K.found('geyser');
        st.lastLand = K.t;
        m.stop();
      }
      st.lift = lift0;
    },
    draw(t) {
      if (!K.inView(vx, vz, 4)) return;
      const a = K.t - st.burstT;
      if (!LG()) {
        const H = jetH();
        if (H > 0.2) {
          for (let i = 0; i < 22; i++) {
            const f = (a * 2.2 + i / 22) % 1;
            const w = 0.18 + 0.45 * f;
            fx.puff(vx + Math.sin(i * 2.1 + a * 3) * w * 0.5, top + 0.2 + f * H, vz + Math.cos(i * 1.7 + a * 3) * w * 0.4, 0.3 + 0.55 * f, f > 0.75 ? 1 : 0, f < 0.85 ? 1 : 0.5, (i * 0.37) % 1, 0);
          }
        } else {
          const ph = (t * 0.35) % 1;
          fx.puff(vx, top + 0.15 + ph * 1.4, vz, 0.15 + 0.25 * ph, 0, 0.6 * (1 - ph), 0.3, 0);
        }
      }
      // the landing: a splash of hot water round him
      const la = K.t - st.lastLand;
      if (la >= 0 && la < 0.7) {
        const f = la / 0.7;
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * TAU;
          fx.drop(vx + Math.cos(ang) * (0.2 + 0.8 * f), top + 0.05 + 0.5 * f - 0.9 * f * f, vz + Math.sin(ang) * (0.2 + 0.8 * f), 1, 0, '#d6e6ee');
        }
      }
      if (!m.on || !hatTag()) return;
      // the bandana: up to 6 m, a slow tumble, rocking down like a leaf onto his head
      const u = m.t;
      const s = smith();
      const hp = tmp.set(s?.pos.x ?? vx, (s?.pos.y ?? top) + 1.47, s?.pos.z ?? vz);
      const up = u < 1.0 ? easeOut(u / 1.0) : 1 - ease((u - 1.0) / 3.4);
      const sw = Math.sin(u * 3.1) * 0.5 * bump(0.9, 1.3, 3.6, 4.4, u);
      hat.visible = u < 4.4;
      hat.position.set(hp.x + sw * 0.7, hp.y + 6.0 * up, hp.z - sw * 0.7);
      hat.rotation.set(0.4 * Math.sin(u * 4), u * 3 * (1 - ease((u - 3.4) / 1.0)), sw * 0.6, 'YXZ');
    },
    restore() {},
    reset() {
      m.stop();
      hat.visible = false;
    },
  };
}

// ======================================================================================================
// 14. The obsidian mirror: a polished slab of black glass on the Flats. At night, stand before it a moment and the
// reflection is not the smith: the Old Smith herself, in pale light, her hammer on her shoulder, and she waves.

export function obsidianMirror(K) {
  const { L, scene, fx } = K;
  const S = L.SITES.eggMirror || L.SITES.mirror;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const ry = S.ry ?? 0.79;
  const gy = K.ground(S.x, S.z);
  const O = { x: S.x, y: gy, z: S.z };
  // (look round 2, EG2: the slab leans back in its cairn by LEAN; every point on its face goes through WL)
  const LEAN = 0.11;
  const W0 = (lx, ly, lz, out = new V3()) => framePoint(O, ry, lx, ly, lz, out);
  const W = (lx, ly, lz, out = new V3()) => W0(lx, ly * Math.cos(LEAN) + lz * Math.sin(LEAN), lz * Math.cos(LEAN) - ly * Math.sin(LEAN), out);
  const SW = 1.4, SH = 2.15, FACE = 0.14;
  // the slab: a tall polished face leaning in a low cairn of rough black rock (look round 2, EG2: by day it read as a
  // dark box with crenellations). The face carries the sky's reflection, dark at the foot to a cool sky tone near the
  // top with a lighter diagonal sheen; a lit bevel down both edges; the broken top one jagged diagonal; rough back
  const b = new EBuilder();
  const slabG = new THREE.BoxGeometry(SW, SH, 0.26, 10, 14, 1);
  {
    const p = slabG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      // the break: high on the left, down to the right, a jagged run. (look round 3, R3-EG1: the whole column scales
      // down to it; moving only the top row folded the face's upper rows over the break, so the top read flat)
      const u = (x + SW / 2) / SW;
      const top = SH / 2 - 0.62 * u - 0.07 * Math.abs(Math.sin(u * 23.0)) + 0.05 * Math.sin(u * 9.0);
      p.setY(i, -SH / 2 + ((y + SH / 2) * (top + SH / 2)) / SH);
    }
    slabG.computeVertexNormals();
  }
  slabG.translate(0, SH / 2 + 0.12, 0);
  // (look round 3, R3-EG1) the reflection in three clear steps foot to top (a stepped ramp of offsets, so the shader's
  // dither lays them as bands, not one flat card), the sheen across it, and a separate lit bevel strip down each long
  // edge (the box's edge vertices alone smeared it over a segment)
  const faceTone = (x, y, z) => {
    if (z < 0.12) return -0.12 + 0.04 * Math.sin(x * 9 + y * 7); // the rough back and edges
    const v = (y - 0.12) / SH;
    const sky = -0.18 + 0.62 * Math.min(1, Math.max(0, (v - 0.12) / 0.78)) ** 1.1;
    const sheen = 0.08 * Math.max(0, 1 - Math.abs(x * 0.9 + (v - 0.55) * 1.6) / 0.18);
    return sky + sheen;
  };
  b.add(shade(slabG, faceTone, (x, y, z) => (z > 0.1 ? 0 : 1)).rotateX(-LEAN), M.mirror, at(S.x, gy, S.z, ry));
  for (const sx of [-1, 1]) {
    // the bevel: a strip 4 cm wide standing a hair proud of the face, from the cairn to under the break
    const topY = SH / 2 - (sx < 0 ? 0.0 : 0.62) - 0.04;
    const bh = topY + SH / 2 - 0.1;
    const bev = new THREE.BoxGeometry(0.045, bh, 0.03).translate(sx * (SW / 2 - 0.022), 0.12 + 0.1 + bh / 2, 0.135);
    b.add(shade(bev, (x, y) => 0.6 + 0.1 * Math.min(1, Math.max(0, (y - 0.2) / SH)), 0).rotateX(-LEAN), M.mirror, at(S.x, gy, S.z, ry));
  }
  for (let i = 0; i < 7; i++) {
    const lx = -0.9 + i * 0.3, lz = (i % 2 ? -0.18 : 0.08);
    const p = W(lx, 0, lz);
    b.add(blob(0.24, { detail: 1, lump: 0.35, seed: 60 + i, squash: 0.6, flatBottom: 0.3 }), M.crust, at(p.x, gy, p.z), 0.03 * (i % 3), 0);
  }
  const slab = b.make('eggs:mirror');
  scene.add(slab);
  K.clearAround(S.x, S.z, 1.6);
  const faceC = W(0, 0.12 + SH * 0.5, FACE);
  const light = K.light({ pos: W(0, 1.0, 1.6), radius: 2.6, color: '#c8b8ff', intensity: 0 });

  // the Old Smith's figure in figure units (metres, x right, y up from her feet): a broad old woman in an apron, her
  // hair in a bun, the great hammer on her right shoulder; the left arm waves (drawn per frame)
  const FIG = []; // [x, y, kind]: 0 the outline, 1 gold (the hammer), 2 the body's fill (dim)
  const BODY = [[-0.4, 0], [0.4, 0], [0.34, 0.5], [0.29, 0.66], [0.33, 0.95], [0.36, 1.14], [0.22, 1.22], [0.09, 1.27], [-0.09, 1.27], [-0.22, 1.22], [-0.36, 1.14], [-0.33, 0.95], [-0.29, 0.66], [-0.34, 0.5]];
  const inPoly = (P2, x, y) => {
    let c = false;
    for (let i = 0, j = P2.length - 1; i < P2.length; j = i++) {
      const [xi, yi] = P2[i], [xj, yj] = P2[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const seg = (ax, ay, bx, by, kind = 0, step = 0.04) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 0; i < n; i++) FIG.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, kind]);
  };
  for (let i = 0; i < BODY.length; i++) seg(...BODY[i], ...BODY[(i + 1) % BODY.length]);
  for (let i = 0; i < 20; i++) FIG.push([Math.cos((i / 20) * TAU) * 0.15, 1.43 + Math.sin((i / 20) * TAU) * 0.16, 0]); // head
  for (let i = 0; i < 10; i++) FIG.push([0.05 + Math.cos((i / 10) * TAU) * 0.065, 1.63 + Math.sin((i / 10) * TAU) * 0.06, 0]); // bun
  seg(-0.24, 0.98, 0.24, 0.98, 0, 0.06); // the apron's bib top
  // the fill (a sparse checker of dim dots: she reads as a figure of light, not a line drawing)
  for (let y = 0.04; y < 1.6; y += 0.05) for (let x = -0.4; x < 0.4; x += 0.05) {
    const inHead = Math.hypot(x / 0.15, (y - 1.43) / 0.16) < 0.9;
    if ((inPoly(BODY, x, y) || inHead) && (Math.round(x / 0.05) + Math.round(y / 0.05)) % 2 === 0) FIG.push([x, y, 2]);
  }
  // the great hammer on her right shoulder (screen left): the haft up and back, the head across its end
  seg(-0.3, 1.08, -0.62, 1.7, 1, 0.04);
  for (let i = -3; i <= 3; i++) for (let j = 0; j < 3; j++) FIG.push([-0.62 + i * 0.045 * 0.88 + j * 0.03, 1.7 + i * 0.045 * 0.47 - j * 0.05 + 0.03, 1]);
  seg(-0.36, 1.12, -0.3, 1.08, 0); // her hand on it
  const m = Moment(7.6);
  const st = { still: 0, night: -1, smithAt: null };
  const stand = W(0.95, 0, 1.35);
  const it = K.interact({ id: 'eggs.mirror', pos: [faceC.x, gy + 0.8, faceC.z], r: 0.9, label: 'Look', promptH: 2.4, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  function play(smith) {
    m.start();
    st.night = 1;
    const s = smith || smithNear(K, S.x, S.z, 3.5);
    if (s) K.act('look', { yaw: 0, pitch: -0.15 }, faceC);
    K.emit('mirror', 'shimmer', faceC);
  }
  const P = (fx2, fy, out) => W(fx2, 0.14 + fy, FACE + 0.04, out);
  const tmp = new V3();

  return {
    n: 14,
    id: 'mirror',
    name: 'the obsidian mirror',
    hint: 'At night the polished slab on the glass flats shows more than your own face.',
    where: 'the polished obsidian slab on the Obsidian Flats',
    how: 'At night (20:00 to 05:00) stand still in front of the obsidian slab for a moment (or press E): the reflection is the Old Smith, and she waves.',
    anchor: faceC,
    stand,
    stands: [W(-0.95, 0, 1.35), W(0, 0, 1.6)],
    setup: { hour: 22 },
    view: { ppu: 24, mix: 0.7, follow: false, dy: 0.3 },
    root: slab,
    m,
    play,
    at(t) {
      m.hold(t);
      const s = smithNear(K, S.x, S.z, 3.5);
      if (s) s.face?.(faceC.x, faceC.z);
    },
    release() {
      m.stop();
    },
    cull() {
      slab.visible = K.inView(S.x, S.z, 3);
    },
    update(dt) {
      m.step(dt);
      const k = m.on ? bump(0.6, 1.6, 6.2, 7.4, m.t) : 0;
      light.on = k > 0.02 && slab.visible;
      light.intensity = 0.9 * k;
      if (m.cross(3.0)) {
        K.emit('mirror', 'wave', faceC);
        K.found('mirror');
      }
      // at night, the smith still in front of it for 1.2 s (once a night)
      const a = K.actor;
      if (!K.isNight()) st.night = -1;
      if (!a || m.on || !K.isNight() || st.night === 1) {
        st.still = 0;
        return;
      }
      const lz = (a.pos.x - S.x) * Math.sin(ry) + (a.pos.z - S.z) * Math.cos(ry);
      const lx = (a.pos.x - S.x) * Math.cos(ry) - (a.pos.z - S.z) * Math.sin(ry);
      const moving = (a.vel ? Math.hypot(a.vel.x, a.vel.z) : 0) > 0.25;
      if (lz > 0.4 && lz < 2.6 && Math.abs(lx) < 1.3 && !moving) st.still += dt;
      else st.still = 0;
      if (st.still > 1.2) play(a);
    },
    draw(t) {
      if (!slab.visible) return;
      // a faint sheen sliding down the glass now and then
      const ph = t % 9;
      if (ph < 1.4) {
        const f = ph / 1.4;
        for (let i = 0; i < 6; i++) {
          const p = P(-0.55 + i * 0.22, SH - 0.2 - f * (SH - 0.3) + i * 0.08, tmp);
          // (R3-EG1: in the face's own sky tone, so the sheen slides as a glint, not a row of white flecks)
          fx.spark(p.x, p.y, p.z, 1, 0, '#878aa0', 0.3 * (1 - f));
        }
      }
      if (!m.on) return;
      const u = m.t;
      // the shimmer: ripples of lilac dots over the face
      const sh = bump(0, 0.3, 1.2, 1.8, u);
      if (sh > 0) {
        for (let i = 0; i < 40; i++) {
          const x = (rnd(i, 1, 141) - 0.5) * (SW - 0.2), y = 0.1 + rnd(i, 2, 141) * (SH - 0.2);
          const r = Math.hypot(x, y - SH / 2);
          if (Math.sin(r * 12 - u * 9) < 0.6) continue;
          const p = P(x, y, tmp);
          fx.spark(p.x, p.y, p.z, 1, 0, '#b8a8e8', 0.7 * sh);
        }
      }
      // the Old Smith: fades in, waves three times, fades
      const k = bump(1.0, 1.9, 5.8, 7.2, u);
      if (k <= 0) return;
      const SC = 1.12, oy = 0.08;
      const bob = 0.02 * Math.sin(u * 1.7);
      FIG.forEach(([x, y, kind], i) => {
        if (rnd(i, Math.floor(u * 9), 142) > (kind === 2 ? 0.8 : 0.93)) return;
        const p = P(x * SC, oy + y * SC + bob, tmp);
        if (kind === 2) fx.spark(p.x, p.y, p.z, 1, 0, '#9c8cc8', 0.3 * k);
        else fx.spark(p.x, p.y, p.z, 1, 0, kind ? '#ffd27a' : i % 6 === 0 ? '#ffffff' : '#e2d6ff', (kind ? 0.85 : 0.7) * k);
      });
      // the waving arm (her left, screen right): up from the shoulder, the forearm swinging
      const wave = bump(2.2, 2.6, 5.2, 5.8, u);
      const sx = 0.34, sy = 1.12;
      const ex = sx + 0.18 + 0.02 * (1 - wave), ey = sy + 0.06 + 0.22 * wave;
      const ang = Math.PI / 2 - 0.2 + (0.55 * Math.sin((u - 2.2) * 7)) * wave + (1 - wave) * -2.4;
      const hx = ex + Math.cos(ang) * 0.3, hy = ey + Math.sin(ang) * 0.3;
      for (let i = 0; i <= 5; i++) {
        const p = P((sx + ((ex - sx) * i) / 5) * SC, oy + (sy + ((ey - sy) * i) / 5) * SC + bob, tmp);
        fx.spark(p.x, p.y, p.z, 1, 0, '#e2d6ff', 0.75 * k);
      }
      for (let i = 0; i <= 6; i++) {
        const p = P((ex + ((hx - ex) * i) / 6) * SC, oy + (ey + ((hy - ey) * i) / 6) * SC + bob, tmp);
        fx.spark(p.x, p.y, p.z, i === 6 ? 2 : 1, i === 6 ? 2 : 0, i === 6 ? '#ffffff' : '#e2d6ff', 0.85 * k);
      }
      // two warm eyes
      for (const sd of [-1, 1]) {
        const p = P(sd * 0.055 * SC, oy + 1.44 * SC + bob, tmp);
        fx.spark(p.x, p.y, p.z, 1, 0, '#ffc870', 1.3 * k);
      }
    },
    restore() {},
    reset() {
      m.stop();
      st.night = -1;
    },
  };
}

// ======================================================================================================
// 15. The cinderling birthday: late at night a band of cinderlings sits in a ring round a lava bomb with one candle
// stuck in it. Blow on the ember pot (Q) beside them and they all light up, a little fountain of sparks pops.

export function cinderBirthday(K) {
  const { L, scene, fx, world } = K;
  const S = L.SITES.eggBirthday;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const gy = K.ground(S.x, S.z);
  const bombMat = glowMat('bomb', 'feggs.ember', [0.9, 0.28, 0.06], { emissiveDay: 0.3, emissiveNight: 0.8, glow: 0.6, ramp2: 'feggs.crust' });
  // the bomb: a lumpy dark rock with glowing cracks, the candle on top
  const b = new EBuilder();
  b.add(shade(blob(0.42, { detail: 2, lump: 0.22, seed: 77, squash: 0.78, flatBottom: 0.35 }), 0.02, 0), M.crust, at(S.x, gy + 0.18, S.z));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    b.add(boxC(0.05, 0.03, 0.34).rotateX(0.3).translate(0, 0, 0.1), bombMat, at(S.x + Math.cos(a) * 0.3, gy + 0.32 + (i % 2) * 0.12, S.z + Math.sin(a) * 0.3, -a + Math.PI / 2, 1, 0.5, 0.2), 0.1, 0);
  }
  const CT = new V3(S.x + 0.05, gy + 0.5, S.z + 0.04);
  // the candle: a pink wax stick with cream stripes, a dark wick
  for (let i = 0; i < 5; i++) b.add(cyl(0.028, 0.028, 0.05, 8).translate(0, i * 0.05, 0), M.wax, at(CT.x, CT.y, CT.z), 0.02, i % 2);
  b.add(cyl(0.006, 0.006, 0.04, 4), M.crust, at(CT.x, CT.y + 0.25, CT.z), -0.2, 0);
  const bomb = b.make('eggs:birthday');
  scene.add(bomb);
  K.clearAround(S.x, S.z, 2.2);
  const wick = new V3(CT.x, CT.y + 0.3, CT.z);
  // (R2-EG3: the pool at about half its radius, 1.1 m, so the band round the bomb reads against the dark ash)
  const candleLight = K.light({ pos: wick.clone(), radius: 1.1, color: '#ffc870', intensity: 0, flicker: 'candle' });

  // the band (ours, while the folk have no cinderlings): five knee-high lumps of cooling magma in a ring
  const folkC = () => K.modules.folk?.cinderlings || null;
  const eyeMat = glowMat('cinder-eyes', 'feggs.hot', [1.6, 0.6, 0.15], { emissiveDay: 0.6, emissiveNight: 1.0, glow: 1.0 });
  const N = 5;
  const band = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.5;
    const cb = new EBuilder();
    const s = 0.85 + 0.25 * rnd(i, 1, 151);
    cb.add(shade(blob(0.2, { detail: 1, lump: 0.28, seed: 90 + i, squash: 0.85, flatBottom: 0.4 }), (x, y) => 0.04 + 0.1 * y * 4, 0), M.crust, at(0, 0.17, 0));
    for (const sd of [1, -1]) {
      cb.add(boxC(0.05, 0.05, 0.03), eyeMat, at(sd * 0.065, 0.24, 0.17), 0.1, 0);
      cb.add(cyl(0.04, 0.05, 0.08, 5), M.crust, at(sd * 0.09, 0, 0.02), -0.04, 0);
    }
    cb.add(boxC(0.1, 0.025, 0.03), eyeMat, at(0, 0.15, 0.18), 0.05, 0);
    for (let j = 0; j < 3; j++) cb.add(boxC(0.02, 0.08, 0.02), eyeMat, at((j - 1) * 0.08, 0.3, -0.05 + j * 0.03, 0, 1, 0.3, 0.5 * (j - 1)), 0, 0);
    const g = cb.make(`eggs:cinderling${i}`);
    g.scale.setScalar(s * 1.25);
    g.visible = false;
    scene.add(g);
    band.push({ g, a, s, x: S.x + Math.cos(a) * 1.15, z: S.z + Math.sin(a) * 1.15 });
  }
  const m = Moment(8);
  const st = { night: -1, gathered: false, gatherT: -99, lit: 0, called: false, partyNight: -1 };
  // (look round 2, R2-EG3: the folk's band walks in from its vent, about 10 s; played or held sooner than that, it
  // sits there at once (folk's gather instant), so the moment always has its ring round the bomb)
  function gatherNow(instant = false) {
    if (st.gathered && !(instant && K.t - st.gatherT < 12)) return;
    if (!st.gathered) st.gatherT = K.t;
    st.gathered = true;
    const c = folkC();
    if (c?.gather) {
      try {
        c.out?.(true);
        c.gather(S.x, S.z, { ring: true, r: 0.95, instant });
      } catch {
        // (theirs, not ours)
      }
    }
  }
  function play(smith) {
    gatherNow(true);
    m.start();
    st.partyNight = 1;
    const s = smith || smithNear(K, S.x, S.z, 4);
    if (s) {
      s.face?.(S.x, S.z);
      K.act('blow', {});
    }
    folkC()?.flare?.(5);
    K.emit('birthday', 'blow', wick);
  }
  // Q beside them while they sit: the party
  world.on((type, d) => {
    if (type !== 'blow' || m.live() || !st.gathered || st.partyNight === 1) return;
    const s = K.actor || K.smith;
    if (!s || Math.hypot(s.pos.x - S.x, s.pos.z - S.z) > 3.6) return;
    play(s);
  });
  const isParty = () => K.isNight() && K.hour() >= 21 || K.hour() < 4;
  const tmp = new V3();
  const stand = { x: S.x + 1.25, z: S.z - 0.9 };

  return {
    n: 15,
    id: 'birthday',
    name: 'the cinderling birthday',
    hint: 'Late at night the cinderlings throw a little party on the glass flats. Help them with the candle.',
    where: 'a lava bomb on the Obsidian Flats, late at night',
    how: 'Late at night (21:00 to 04:00) a band of cinderlings sits round a lava bomb with one candle; stand beside them and blow on the ember pot (Q): they all light up.',
    anchor: new V3(S.x, gy + 0.4, S.z),
    stand,
    stands: [{ x: S.x - 0.9, z: S.z + 1.25 }, { x: S.x + 1.9, z: S.z }],
    setup: { hour: 22 },
    view: { ppu: 34, mix: 0.85, follow: false }, // (R2-EG3: the bomb and its band in the middle; R3-EG2: ppu 34, tighter)
    root: bomb,
    roots: band.map((c) => c.g),
    m,
    play,
    at(t) {
      gatherNow(true);
      m.hold(t);
      const s = smithNear(K, S.x, S.z, 4);
      if (s) {
        s.face?.(S.x, S.z);
        if (t < 1.3) s.pose?.('blow', t / 1.3);
        else s.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(S.x, S.z, 3);
      bomb.visible = vis;
      const ours = !folkC() && (st.gathered || m.on);
      for (const c of band) c.g.visible = vis && ours;
    },
    update(dt, t) {
      m.step(dt);
      // the gathering: every night from 21:00 (ours sit there till 04:00; the folk's band does as they like)
      const party = isParty();
      if (party && !st.gathered) gatherNow();
      if (!party && st.gathered && !m.on) {
        st.gathered = false;
        st.partyNight = -1;
        folkC()?.out?.(null);
      }
      const lit = m.on ? ease((m.t - 0.5) / 0.6) * (1 - ease((m.t - 7.2) / 0.8)) : 0;
      st.lit = lit;
      eyeMat.uniforms.uEmissive.value.set(1.6 * (1 + 2.2 * lit), 0.6 * (1 + 2.2 * lit), 0.15 * (1 + 2 * lit));
      candleLight.on = bomb.visible && (st.gathered || m.on);
      // (look round 3, R3-EG2: the pool's peak lower, it washed the ring out to one pale disc)
      candleLight.intensity = 0.6 + 0.6 * bump(0.2, 0.4, 1.0, 1.6, m.on ? m.t : -1) + 0.35 * lit;
      // the band sits and sways; they hop as they light up
      for (let i = 0; i < band.length; i++) {
        const c = band[i];
        const hop = m.on ? Math.max(0, Math.sin(clamp((m.t - 0.5 - i * 0.15) / 0.45) * Math.PI)) * 0.25 + 0.08 * Math.max(0, Math.sin((m.t - 1.6) * 8 + i)) * bump(1.6, 2, 6, 7, m.t) : 0;
        c.g.position.set(c.x, K.ground(c.x, c.z) + hop, c.z);
        c.g.rotation.set(0, Math.atan2(S.x - c.x, S.z - c.z), 0.08 * Math.sin(t * 1.3 + i), 'YXZ');
      }
      if (m.cross(1.1)) {
        K.emit('birthday', 'pop', wick);
        K.found('birthday');
      }
    },
    draw(t) {
      if (!bomb.visible) return;
      // the candle's flame (lit while they sit), a fat flare as he blows
      if (st.gathered || m.on) {
        const fl = 1 + 1.5 * bump(0.2, 0.4, 1.0, 1.6, m.on ? m.t : -1);
        const wob = Math.sin(t * 19) * 0.01;
        fx.spark(wick.x + wob, wick.y + 0.02, wick.z, fl > 1.5 ? 3 : 2, 0, '#fff1b0', 1.6);
        fx.spark(wick.x + wob, wick.y + 0.07 * fl, wick.z, 1, 0, '#ffb240', 1.4);
      }
      // ours: their eyes in the dark, little flames on their heads once lit
      if (!folkC() && st.lit > 0) {
        band.forEach((c, i) => {
          const y = c.g.position.y + 0.48 * c.s * 1.25;
          for (let j = 0; j < 3; j++) {
            const ph = (t * 2.3 + j / 3 + i * 0.2) % 1;
            fx.spark(c.x + (j - 1) * 0.04, y + ph * 0.18, c.z, ph < 0.4 ? 2 : 1, 0, ph < 0.35 ? '#fff0b0' : '#ff8a2e', 1.4 * st.lit * (1 - ph));
          }
        });
      }
      if (!m.on) return;
      const u = m.t;
      // the party popper: a fountain of coloured sparks up out of the candle
      if (u > 1.1 && u < 2.8) {
        const a = u - 1.1;
        for (let i = 0; i < 26; i++) {
          const ang = rnd(i, 1, 152) * TAU;
          const v = 0.5 + 0.8 * rnd(i, 2, 152);
          const vy = 2.6 + 1.4 * rnd(i, 3, 152);
          const y = wick.y + vy * a - 2.6 * a * a;
          if (y < gy) continue;
          const col = ['#ffe08a', '#ff8a3a', '#ffd0f0', '#fff6d8'][i % 4];
          fx.spark(wick.x + Math.cos(ang) * v * a, y, wick.z + Math.sin(ang) * v * a, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 0, col, 1.5 * (1 - a / 1.7));
        }
      }
    },
    restore() {},
    reset() {
      m.stop();
      st.partyNight = -1;
    },
  };
}

// ======================================================================================================
// 16. The message in a bottle (a Homestead nod): washed up at the end of the long quay, a green bottle with a tiny
// wheat sheaf inside. E: the smith picks it up and uncorks it: the cork pops, a farm hen's cluck (world event, for
// the sound) and one small hen's feather drifts out and down.

export function bottle(K) {
  const { L, scene, fx, world } = K;
  const S = L.SITES.eggBottle;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const gy = K.ground(S.x, S.z);
  // the bottle (its own frame: lying along x, the neck to +x), the sheaf inside, the cork
  const bb = new EBuilder();
  bb.add(shade(cyl(0.075, 0.075, 0.24, 10).rotateZ(-Math.PI / 2).translate(-0.12, 0, 0), (x, y) => 0.1 * Math.sign(y) + 0.02, 0), M.bottle);
  bb.add(new THREE.CylinderGeometry(0.03, 0.075, 0.08, 10).rotateZ(-Math.PI / 2).translate(0.16, 0, 0), M.bottle, null, 0.04, 0);
  bb.add(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 8).rotateZ(-Math.PI / 2).translate(0.215, 0, 0), M.bottle, null, 0.08, 0);
  for (let i = 0; i < 7; i++) bb.add(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 3).rotateZ(-Math.PI / 2 + (i - 3) * 0.06).translate(-0.12, (i - 3) * 0.008, (i % 2 ? 0.01 : -0.01)), M.wheat, null, 0.05, 0);
  for (let i = 0; i < 4; i++) bb.add(ell(0.018, 0.012, 0.012, -0.02 + (i % 2) * 0.01, (i - 1.5) * 0.012, 0), M.wheat, null, 0.12, 0);
  bb.add(cyl(0.035, 0.035, 0.015, 6).rotateZ(-Math.PI / 2).translate(-0.12, 0, 0), M.wheat, null, -0.1, 1);
  const bottleG = bb.make('eggs:bottle');
  const BS = 1.8; // toy scale (about 0.55 m long): it has to read on the quay at play zoom
  bottleG.scale.setScalar(BS);
  const corkB = new EBuilder();
  corkB.add(cyl(0.028, 0.033, 0.06, 7).rotateZ(-Math.PI / 2).translate(0.0, 0, 0), M.bag, null, 0.02, 0);
  const cork = corkB.make('eggs:bottle:cork');
  cork.scale.setScalar(BS);
  scene.add(bottleG, cork);
  const held = bottleG.clone();
  held.name = 'eggs:bottle:held';
  held.matrixAutoUpdate = false;
  held.visible = false;
  const heldCork = cork.clone();
  heldCork.name = 'eggs:bottle:held-cork';
  heldCork.matrixAutoUpdate = false;
  heldCork.visible = false;
  scene.add(held, heldCork);
  K.clearAround(S.x, S.z, 0.6);
  const yaw = 0.9;
  const REST = { x: S.x, y: gy + 0.075 * BS, z: S.z };
  const CORK0 = framePoint({ x: REST.x, y: REST.y, z: REST.z }, yaw, 0.25 * BS, 0, 0);
  const off = new THREE.Matrix4(), rot = new THREE.Matrix4().makeRotationZ(Math.PI / 2).multiply(new THREE.Matrix4().makeScale(1.5, 1.5, 1.5)), corkOff = new THREE.Matrix4().makeTranslation(0.25, 0, 0);
  const st = { taken: false, open: false, inHand: false, handM: new THREE.Matrix4(), neck: new V3() };
  const item = {
    kind: 'bottle',
    draw(mm, hero) {
      const bi = hero?.bones?.held;
      const b0 = bi !== undefined ? hero.rig.bones[bi] : null;
      off.makeTranslation(b0 ? b0.bx : 0, b0 ? b0.by + 0.02 : 0, b0 ? b0.bz + 0.03 : 0);
      held.matrix.copy(mm).multiply(off).multiply(rot);
      held.matrixWorldNeedsUpdate = true;
      held.visible = true;
      st.handM.copy(held.matrix);
      st.inHand = true;
      st.neck.set(0.25, 0, 0).applyMatrix4(held.matrix);
      heldCork.matrix.copy(held.matrix).multiply(corkOff);
      heldCork.matrixWorldNeedsUpdate = true;
      heldCork.visible = !st.open;
    },
  };
  const m = Moment(5.4);
  let smithRef = null;
  const B = { take: 0.55, pop: 1.35, put: 3.0 };
  const anchor = new V3(REST.x, REST.y, REST.z);
  const stand = { x: S.x + Math.sin(yaw + 1.2) * 0.8, z: S.z + Math.cos(yaw + 1.2) * 0.8 };
  K.interact({ id: 'eggs.bottle', pos: [S.x, gy + 0.2, S.z], r: 0.6, label: 'Pick up', promptH: 0.6, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  function play(smith) {
    m.start();
    st.open = false;
    smithRef = smith || smithNear(K, S.x, S.z, 3);
    if (smithRef) K.act('pickup', { at: anchor, item, keep: false }, anchor);
  }
  const popFrom = new V3();
  const tmp = new V3();

  return {
    n: 16,
    id: 'bottle',
    name: 'a message in a bottle',
    hint: 'Something washed up at the end of the long quay, all the way from a green island.',
    where: 'the long quay\'s lagoon end, at the Lava Harbour',
    how: 'Press E at the green bottle on the quay: the smith picks it up and uncorks it; a hen clucks and a feather drifts out.',
    anchor,
    stand,
    view: { ppu: 30, mix: 0.7, dy: 0.25, follow: false }, // (R2-EG3: ppu 30, the bottle held high in the middle)
    root: bottleG,
    roots: [cork, held, heldCork],
    m,
    play,
    at(t) {
      m.hold(t);
      st.open = t >= B.pop;
      smithRef = smithNear(K, S.x, S.z, 3);
      if (smithRef) {
        smithRef.face?.(S.x, S.z);
        if (t < 3.1) smithRef.pose?.('pickup', t / 3.1, { at: anchor, item, keep: false });
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(S.x, S.z, 3);
      const away = m.on && smithRef && m.t >= B.take && m.t < B.put + 0.1;
      bottleG.visible = vis && !away;
    },
    update(dt) {
      m.step(dt);
      if (!st.inHand) {
        held.visible = false;
        heldCork.visible = false;
      }
      st.inHand = false;
      // lying on its side (unopened); stood up once it has been opened
      if (st.taken) {
        bottleG.position.set(REST.x, gy + 0.25 * BS, REST.z);
        bottleG.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
      } else {
        bottleG.position.set(REST.x, REST.y, REST.z);
        bottleG.rotation.set(0, yaw, 0, 'YXZ');
      }
      if (m.cross(B.pop)) {
        st.open = true;
        popFrom.copy(smithRef && st.neck.lengthSq() > 0 ? st.neck : CORK0);
        K.emit('bottle', 'pop', popFrom);
        K.emit('bottle', 'cluck', popFrom);
        world.emit('cluck', { x: popFrom.x, y: popFrom.y, z: popFrom.z, source: 'eggs' });
        K.found('bottle');
      }
      if (m.cross(m.dur - 0.05)) st.taken = true;
      // the cork: in the bottle, flying, or lying beside it
      const u = m.on ? m.t : 99;
      if (!st.open || (m.on && u < B.pop)) {
        cork.visible = !(m.on && smithRef && u >= B.take) && !st.taken && bottleG.visible;
        cork.position.copy(CORK0);
        cork.rotation.set(0, yaw, 0, 'YXZ');
      } else {
        const a = u - B.pop;
        const land = framePoint({ x: REST.x, y: gy, z: REST.z }, yaw, 0.3, 0.02, 0.35);
        if (m.on && a < 0.9) {
          const f = a / 0.9;
          cork.position.set(popFrom.x + (land.x - popFrom.x) * f, popFrom.y + 1.4 * a - 3.3 * a * a + (land.y - popFrom.y) * f * (a > 0.45 ? 1 : 0), popFrom.z + (land.z - popFrom.z) * f);
          cork.rotation.set(a * 14, yaw, a * 9, 'YXZ');
        } else {
          cork.position.copy(land);
          cork.rotation.set(0, yaw + 0.8, Math.PI / 2, 'YXZ');
        }
        cork.visible = K.inView(S.x, S.z, 3);
      }
    },
    draw(t) {
      if (!K.inView(S.x, S.z, 3)) return;
      // a glint on the glass now and then
      const ph = t % 3.3;
      if (ph < 0.3 && !(m.on && smithRef)) fx.spark(REST.x - 0.02, REST.y + 0.07, REST.z, ph < 0.15 ? 3 : 1, 2, '#e8ffe0', 1.0 * (1 - ph / 0.3));
      if (!m.on) return;
      const u = m.t;
      const a = u - B.pop;
      if (a < 0) return;
      // the pop: a puff of straw dust and gold chaff
      if (a < 0.7) {
        for (let i = 0; i < 9; i++) {
          const ang = rnd(i, 1, 161) * TAU;
          fx.spark(popFrom.x + Math.cos(ang) * a * 0.5, popFrom.y + 0.6 * a - a * a, popFrom.z + Math.sin(ang) * a * 0.5, 1, 0, i % 2 ? '#ecd47a' : '#fff6d8', 1.1 * (1 - a / 0.7));
        }
      }
      // the feather: out of the neck, up a little, then rocking down like a leaf (white with a brown tip)
      const fa = Math.min(a, 4.0);
      const fall = Math.max(0, fa - 0.5);
      const fy = popFrom.y + 0.55 * easeOut(Math.min(1, fa / 0.5)) - 0.33 * fall;
      if (fy > gy + 0.02) {
        const sw = Math.sin(fa * 3.4) * 0.3;
        const x = popFrom.x + sw * 0.7 + fall * 0.08, z = popFrom.z - sw * 0.4 + fall * 0.05;
        const dir = Math.cos(fa * 3.4) * 0.05;
        for (let i = 0; i < 5; i++) fx.drop(x + i * 0.04 * Math.cos(dir), fy + i * 0.018 - Math.abs(sw) * 0.03 * i, z - i * 0.018, 2, 0, i === 4 ? '#8a6a4a' : '#f0ece4');
      }
    },
    restore() {
      st.taken = true;
      st.open = true;
    },
    reset() {
      m.stop();
      st.taken = false;
      st.open = false;
    },
  };
}

// ======================================================================================================
// 17. The lighthouse: the harbour's little lighthouse has a cold lamp. E at its door: the smith tips his ember in, a
// spark climbs the tower, the lamp lights and its beam sweeps out over the cloud sea; far out, a ship's silhouette on
// the clouds answers once with a light. It stays lit.

export function lighthouse(K) {
  const { L, scene, fx } = K;
  const S = L.SITES.eggLighthouse || L.SITES.lighthouse;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const lot = L.SITES.lighthouse || { x: S.x, z: S.z, ry: 0.4, y: K.ground(S.x, S.z) };
  const ry = lot.ry ?? 0.4;
  const gy = lot.y ?? K.ground(S.x, S.z);
  const LH = () => (K.modules.buildings?.lighthouse?.setLit ? K.modules.buildings.lighthouse : null);
  const lampY = L.SITES.lighthouseLamp?.y ?? gy + 7.5;
  const lamp = new V3(S.x, lampY, S.z);
  const O = { x: S.x, y: gy, z: S.z };
  // our tower (only while buildings has none): a round tower in cream and red bands, a gallery, a lamp room, a cap
  const ours = !LH();
  const lampGlass = glowMat('lighthouse-glass', 'feggs.glass', [1.6, 1.0, 0.4], { emissiveDay: 0, emissiveNight: 0, glow: 1.2, outline: 0.5 });
  let tower = null;
  if (ours) {
    const b = new EBuilder();
    const H = lampY - gy - 0.9;
    const N = 6;
    for (let i = 0; i < N; i++) {
      const y0 = (H * i) / N, y1 = (H * (i + 1)) / N;
      const r0 = 1.35 - 0.45 * (y0 / H), r1 = 1.35 - 0.45 * (y1 / H);
      b.add(shade(new THREE.CylinderGeometry(r1, r0, y1 - y0, 14, 1).translate(0, (y0 + y1) / 2, 0), (x, y, z) => 0.03 * Math.sin(Math.atan2(z, x) * 7), i % 2), M.tower, at(O.x, gy, O.z, ry));
    }
    // the door, the windows (dark), the gallery, the lamp room's posts and glass, the cap and its vent ball
    b.add(boxC(0.7, 1.3, 0.2).translate(0, 0.65, 1.28), M.crust, at(O.x, gy, O.z, ry), -0.1, 0);
    for (const y of [2.6, 4.6]) b.add(boxC(0.3, 0.42, 0.2).translate(0, y, 1.15 - 0.45 * (y / H)), M.crust, at(O.x, gy, O.z, ry), -0.15, 0);
    b.add(cyl(1.15, 1.15, 0.14, 14).translate(0, H, 0), M.crust, at(O.x, gy, O.z, ry), 0.05, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      b.add(boxC(0.04, 0.4, 0.04).translate(Math.cos(a) * 1.08, H + 0.27, Math.sin(a) * 1.08), M.crust, at(O.x, gy, O.z, ry), 0, 0);
    }
    b.add(new THREE.TorusGeometry(1.08, 0.025, 3, 18).rotateX(Math.PI / 2).translate(0, H + 0.46, 0), M.crust, at(O.x, gy, O.z, ry), 0, 0);
    b.add(cyl(0.6, 0.6, 0.85, 10).translate(0, H + 0.1, 0), lampGlass, at(O.x, gy, O.z, ry));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      b.add(boxC(0.06, 0.9, 0.06).translate(Math.cos(a) * 0.62, H + 0.55, Math.sin(a) * 0.62), M.crust, at(O.x, gy, O.z, ry), -0.05, 0);
    }
    b.add(new THREE.ConeGeometry(0.85, 0.7, 10).translate(0, H + 1.3, 0), M.tower, at(O.x, gy, O.z, ry), -0.02, 1);
    b.add(ell(0.12, 0.12, 0.12, 0, H + 1.72, 0), M.crust, at(O.x, gy, O.z, ry), 0.1, 0);
    tower = b.make('eggs:lighthouse');
    scene.add(tower);
    K.ctx.world.addCollider({ x: O.x, z: O.z, r: 1.4 });
    lamp.y = gy + H + 0.5;
  } else {
    const lp = LH().lamp;
    if (lp) lamp.set(lp.x, lp.y, lp.z);
  }
  const dr = LH()?.door;
  const door = dr ? new V3(dr.x, (dr.y ?? gy) + 0.9, dr.z) : framePoint(O, ry, 0, 0.9, 1.45);
  const lampLight = K.light({ pos: lamp.clone(), radius: 7, color: '#ffe0a0', intensity: 0, flicker: 'lantern' });
  // the far ship: an old airship out over the cloud sea to the east-north-east, lower than the lamp (a long pale
  // envelope with ribs, fins, a dark gondola with a lamp at its bow), drifting a little
  const ship = new V3(lamp.x + 19, lamp.y - 7.5, lamp.z - 12);
  // (look round 2, EG1: side on to the default view (az 45: yaw 45 degrees), the envelope in three tones (a lit top,
  // the body, a dark underside) with gore seams and dark ribs, big cross tail fins, a dark gondola under it)
  const shipYaw = Math.PI / 4;
  const sb = new EBuilder();
  const env = (x, y, z) => {
    const a = Math.atan2(y - 2.2, z);
    const top = y > 2.2 + 0.62 ? 0.2 : y < 2.2 - 0.45 ? -0.24 : 0.0;
    return top - 0.07 * Math.pow(Math.abs(Math.sin(a * 5)), 12) + 0.04 * Math.sign(Math.sin(x * 1.9));
  };
  sb.add(shade(ell(3.4, 1.15, 1.15, 0, 2.2, 0, 20, 12), env, 1), M.shipHull);
  for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) sb.add(new THREE.TorusGeometry(1.15 * Math.sqrt(Math.max(0.1, 1 - (x / 3.4) ** 2)) + 0.012, 0.045, 3, 18).rotateY(Math.PI / 2).translate(x, 2.2, 0), M.shipHull, null, 0.02, 0);
  // the tail fins: a horizontal pair and a vertical pair, swept, dark with a lighter edge
  const fin = () => {
    const g = new THREE.BufferGeometry();
    const v = [0, 0, 0, -1.5, 0, 0, -1.25, 0.95, 0, 0, 0, 0, -1.25, 0.95, 0, -0.35, 0.3, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  };
  for (const rx of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    const f = fin().rotateX(rx).translate(-2.55, 2.2, 0);
    sb.add(shade(f, (x) => 0.06 + 0.1 * Math.max(0, -x - 3.6), 0), M.shipHull);
    // (the back face: the same plate wound the other way, so the fin shows from both sides)
    const back = f.clone();
    const pos = back.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      const ax = pos.getX(i + 1), ay = pos.getY(i + 1), az = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, ax, ay, az);
    }
    back.computeVertexNormals();
    sb.add(shade(back, 0.02, 0), M.shipHull);
  }
  // the gondola: a dark cabin slung under the middle, its struts, a little prop at the back
  sb.add(shade(boxC(1.7, 0.5, 0.6).translate(0.3, 0.75, 0), (x, y) => 0.08 * (y - 0.75) + 0.04, 0), M.shipHull);
  sb.add(shade(boxC(1.8, 0.08, 0.66).translate(0.3, 1.02, 0), 0.08, 0), M.shipHull);
  for (const x of [-0.4, 0.3, 1.0]) sb.add(cyl(0.025, 0.025, 0.7, 3).translate(x, 1.3, 0), M.shipHull, null, -0.04, 0);
  sb.add(boxC(0.05, 0.55, 0.05).translate(-0.65, 0.75, 0), M.shipHull, null, 0, 0);
  const shipG = sb.make('eggs:ship');
  // the beam's wedge: a flat fan from the lamp along local +x, dropping a little, widening (one small mesh, drawn by
  // a dithered shader that writes like the puffs: world-locked Bayer coverage, unlit, no shadow)
  const BEAM = { len: 30, w0: 0.22, spread: 0.1, drop: 0.16 };
  const beamGeo = (() => {
    const NS = 24, pos = [], uv = [], idx = [];
    for (let i = 0; i <= NS; i++) {
      const f = i / NS, d = f * BEAM.len, w = BEAM.w0 + d * BEAM.spread;
      for (const v of [-1, 0, 1]) {
        pos.push(d, -d * BEAM.drop, v * w);
        uv.push(f, v);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < 2; j++) {
      const a = i * 3 + j, b = a + 3;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  })();
  const beamMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: { uK: { value: 0 }, uCore: { value: new V3(...lin('#fff0c8')) }, uEdge: { value: new V3(...lin('#d8c294')) }, uPixOrigin: U.uPixOrigin, uPass: U.uPass },
    vertexShader: /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
in vec2 vUv;
uniform float uK;
uniform vec3 uCore;
uniform vec3 uEdge;
uniform vec2 uPixOrigin;
uniform float uPass;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float u = vUv.x, v = abs(vUv.y);
  float along = pow(1.0 - u, 1.4) * smoothstep(0.0, 0.03, u);
  float across = 1.0 - smoothstep(0.45, 1.0, v);
  float cov = uK * along * across * 0.62;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (bayer4(pix) >= cov) discard;
  oColor = vec4(v < 0.38 && cov > 0.22 ? uCore : uEdge, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}`,
  });
  beamMat.name = 'eggs:beam';
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.name = 'eggs:lighthouse:beam';
  beam.visible = false;
  beam.frustumCulled = false;
  setShadow(beam, false);
  scene.add(beam);
  shipG.position.copy(ship);
  shipG.rotation.y = shipYaw;
  setShadow(shipG, false);
  scene.add(shipG);
  // (the answer: a lamp at the envelope's nose)
  const mast = new V3(ship.x + Math.cos(shipYaw) * 3.5, ship.y + 2.2, ship.z - Math.sin(shipYaw) * 3.5);
  const shipLight = K.light({ pos: mast.clone().add(new V3(0, 0.4, 0)), radius: 4.5, color: '#fff0c0', intensity: 0 });
  const shipBearing = Math.atan2(ship.z - lamp.z, ship.x - lamp.x);
  const m = Moment(9);
  const st = { lit: false, beam0: 0 };
  let smithRef = null;
  const B = { tip: 0.95, climb: 1.05, lamp: 2.6, pass: 5.4, answer: [5.9, 6.7] };
  const W2 = 0.55; // the beam's turn, radians a second
  function setLit(on) {
    st.lit = on;
    LH()?.setLit?.(on);
  }
  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, door.x, door.z, 4);
    if (smithRef) K.act('tip', { at: door }, door);
    // the beam passes the ship's bearing at B.pass
    st.beam0 = shipBearing - W2 * (B.pass - B.lamp);
  }
  const stand = dr && Number.isFinite(dr.ry) ? { x: dr.x + Math.sin(dr.ry) * 0.9 + Math.cos(dr.ry) * 0.35, z: dr.z + Math.cos(dr.ry) * 0.9 - Math.sin(dr.ry) * 0.35 } : framePoint(O, ry, 0.35, 0, 2.3);
  K.interact({ id: 'eggs.lighthouse', pos: [door.x, gy + 0.6, door.z], r: 0.8, label: 'Light the lamp', promptH: 1.6, when: () => !m.live() && !st.lit, onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  const tmp = new V3();

  return {
    n: 17,
    id: 'lighthouse',
    name: 'the harbour lighthouse',
    hint: 'The harbour\'s lighthouse went cold years ago. Your ember could fix that.',
    where: 'the lighthouse at the Lava Harbour\'s river mouth',
    how: 'Press E at the lighthouse door: the smith gives it his ember, the lamp lights and sweeps the cloud sea, and a far ship answers with a light.',
    anchor: door,
    stand,
    setup: { hour: 21 },
    // framed between the tower and the airship
    get view() {
      const s2 = stand;
      return { ppu: 13, follow: false, dx: (lamp.x + ship.x) / 2 - s2.x, dz: (lamp.z + ship.z) / 2 - s2.z, dy: (lamp.y + ship.y) / 2 - gy - 0.8 };
    },
    root: tower,
    roots: [shipG, beam],
    m,
    play,
    at(t) {
      m.hold(t);
      st.beam0 = shipBearing - W2 * (B.pass - B.lamp);
      setLit(t >= B.lamp);
      smithRef = smithNear(K, door.x, door.z, 4);
      if (smithRef) {
        smithRef.face?.(door.x, door.z);
        if (t < 2.7) smithRef.pose?.('tip', t / 2.7, { at: door });
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      if (tower) tower.visible = K.inView(S.x, S.z, 5);
      shipG.visible = K.inView(ship.x, ship.z, 10);
      // it drifts and bobs a little
      const tt = K.t;
      shipG.position.set(ship.x + 0.6 * Math.sin(tt * 0.05), ship.y + 0.25 * Math.sin(tt * 0.4), ship.z);
      shipG.rotation.set(0.03 * Math.sin(tt * 0.3), shipYaw, 0.02 * Math.sin(tt * 0.37), 'YXZ');
    },
    update(dt, t) {
      m.step(dt);
      if (m.cross(B.lamp)) {
        setLit(true);
        K.emit('lighthouse', 'light', lamp);
      }
      for (const a of B.answer) if (m.cross(a)) K.emit('lighthouse', 'answer', mast);
      const ans = m.on ? Math.max(...B.answer.map((a) => bump(a, a + 0.08, a + 0.35, a + 0.5, m.t))) : 0;
      shipLight.on = ans > 0.02;
      shipLight.intensity = 3 * ans;
      if (m.cross(B.answer[0])) K.found('lighthouse');
      const k = st.lit ? (m.on ? ease((m.t - B.lamp) / 0.5) : 1) : 0;
      const night = 0.3 + 0.7 * K.night();
      lampGlass.uniforms.uEmissiveDay.value = 1.1 * k;
      lampGlass.uniforms.uEmissiveNight.value = 0.6 * k;
      // (the buildings' lighthouse lights its own lamp and light through setLit)
      lampLight.on = !LH() && k > 0.02 && K.inView(S.x, S.z, 8);
      lampLight.intensity = 2.6 * k * night;
    },
    draw(t) {
      if (!K.inView(S.x, S.z, 30)) return;
      const u = m.on ? m.t : 99;
      // the ember climbing the tower in a spiral
      if (m.on && u > B.climb && u < B.lamp) {
        const f = (u - B.climb) / (B.lamp - B.climb);
        const a = f * TAU * 2.2;
        const r = 1.4 - 0.5 * f;
        const y = gy + 0.9 + (lamp.y - gy - 0.9) * f;
        for (let i = 0; i < 5; i++) {
          const aa = a - i * 0.18, yy = y - i * 0.12;
          fx.spark(S.x + Math.cos(aa) * r, yy, S.z + Math.sin(aa) * r, i ? 1 : 2, i ? 0 : 2, i ? '#ff9a3a' : '#fff0b0', 1.6 * (1 - i / 5));
        }
      }
      // the beam (look round 2, EG1): a soft dithered wedge of light widening from the lamp, a bright core and a dimmer
      // edge, turning over the cloud sea (night and dusk; faint by day), with motes of dust drifting inside it
      beam.visible = st.lit;
      if (st.lit) {
        const ang = st.beam0 + W2 * ((m.on ? u : K.t) - B.lamp);
        const dk = 0.35 + 0.65 * K.night();
        const fade = m.on ? ease((u - B.lamp) / 0.4) : 1;
        beam.position.copy(lamp);
        beam.rotation.set(0, -ang, 0);
        beamMat.uniforms.uK.value = dk * fade;
        for (let i = 0; i < 26; i++) {
          const f = (rnd(i, 1, 171) * 0.9 + 0.06 + t * 0.01 * (0.5 + rnd(i, 2, 171))) % 1;
          const v = (rnd(i, 3, 171) * 2 - 1) * 0.8 + 0.08 * Math.sin(t * 0.7 + i);
          const d = f * BEAM.len;
          const w = BEAM.w0 + d * BEAM.spread;
          const x = lamp.x + Math.cos(ang) * d - Math.sin(ang) * v * w, z = lamp.z + Math.sin(ang) * d + Math.cos(ang) * v * w;
          const y = lamp.y - d * BEAM.drop + 0.15 * Math.sin(t * 0.9 + i * 2.1);
          fx.spark(x, y, z, 1, 0, f < 0.35 ? '#fff4d0' : '#ffe0a0', 1.1 * dk * fade * (1 - f * 0.8));
        }
        fx.spark(lamp.x, lamp.y, lamp.z, 4, 2, '#fff8e0', 1.6);
      }
      // the ship answers: a lamp at its masthead blinks twice
      for (const a of B.answer) {
        if (!m.on) break;
        const k = bump(a, a + 0.08, a + 0.35, a + 0.5, u);
        if (k > 0) {
          fx.spark(mast.x, mast.y, mast.z, 7, 2, '#fff2c0', 2.4 * k);
          fx.spark(mast.x, mast.y, mast.z, 3, 0, '#ffffff', 2.6 * k);
        }
      }
      // its gondola's three lit windows on the side to the camera and the nose lamp (look round 2, EG1)
      if (shipG.visible) {
        shipG.updateMatrixWorld();
        const nk = 0.35 + 0.65 * K.night();
        for (const x of [-0.15, 0.3, 0.75]) {
          tmp.set(x, 0.8, 0.32).applyMatrix4(shipG.matrixWorld);
          fx.spark(tmp.x, tmp.y, tmp.z, 2, 0, '#ffc870', 1.3 * nk);
        }
        tmp.set(3.42, 2.2, 0).applyMatrix4(shipG.matrixWorld);
        fx.spark(tmp.x, tmp.y, tmp.z, 2, 2, '#fff0c0', 1.2 * nk);
      }
    },
    restore() {
      setLit(true);
      st.beam0 = shipBearing;
    },
    reset() {
      m.stop();
      setLit(false);
    },
  };
}

// ======================================================================================================
// 18. The wyrm egg: a glowing egg in the nest on top of the Glass Spire. Pet it: it rocks, cracks and hatches a tiny
// flare wyrm that follows the smith about for a while, then flies home to the nest.

export function wyrmEgg(K) {
  const { L, scene, fx } = K;
  const S = L.SITES.eggWyrm || L.SITES.wyrmNest;
  if (!S) return null;
  const M = { ...K.M, ...lowMats() };
  const gy = S.y ?? K.ground(S.x, S.z);
  // the nest: a ring of twigs and obsidian shards on the platform (a little to the camera's side of its middle)
  const N0 = { x: S.x + 0.3, z: S.z + 0.3 };
  N0.y = K.ground(N0.x, N0.z);
  const b = new EBuilder();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    b.add(cyl(0.03, 0.035, 0.6, 4).rotateZ(Math.PI / 2).rotateY(a + 0.5 + rnd(i, 1, 171)), M.wood, at(N0.x + Math.cos(a) * 0.36, N0.y + 0.08 + (i % 3) * 0.05, N0.z + Math.sin(a) * 0.36), 0.04 * (i % 3), 1);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.2;
    b.add(new THREE.ConeGeometry(0.07, 0.3, 4).rotateZ(0.5), M.obsidian, at(N0.x + Math.cos(a) * 0.48, N0.y + 0.1, N0.z + Math.sin(a) * 0.48, a, 1, 0, Math.PI / 2 - 0.4), 0.05, 0);
  }
  const nest = b.make('eggs:wyrm:nest');
  scene.add(nest);
  K.clearAround(N0.x, N0.z, 0.9);
  // the egg (its glow driven per frame) and the two shell halves after
  const eggMat = glowMat('wyrm-egg', 'feggs.wyrmEgg', [1.2, 0.5, 0.12], { emissiveDay: 0.35, emissiveNight: 0.9, glow: 0.7, outline: 0.7 });
  const eb = new EBuilder();
  eb.add(shade(eggGeo(0.16, 1.3), (x, y) => 0.08 * y * 5, 0), eggMat);
  const egg = eb.make('eggs:wyrm:egg');
  const EGG = new V3(N0.x, N0.y + 0.22, N0.z);
  egg.position.copy(EGG);
  scene.add(egg);
  const hb = new EBuilder();
  const lower = eggGeo(0.16, 1.3);
  hb.add(lower, eggMat, at(0, 0, 0, 0, [1, 0.5, 1]));
  const shellLow = hb.make('eggs:wyrm:shell');
  shellLow.position.copy(EGG).add(new V3(0, -0.07, 0));
  shellLow.visible = false;
  const tb = new EBuilder();
  tb.add(eggGeo(0.12, 0.9), eggMat);
  const shellTop = tb.make('eggs:wyrm:cap');
  shellTop.visible = false;
  scene.add(shellLow, shellTop);

  // the hatchling (ours, while life has none): a cat-small fire lizard, a glowing belly and tail tip, ember wings
  const lifeW = () => K.modules.life?.wyrms?.hatchling || null;
  const wingMat = glowMat('wyrm-wing', 'feggs.hot', [0.9, 0.3, 0.06], { emissiveDay: 0.15, emissiveNight: 0.6, glow: 0.25, outline: 0.7, sunK: 0.5, skyK: 0.3 });
  const wb = new EBuilder();
  wb.add(shade(ell(0.08, 0.075, 0.16, 0, 0, 0, 10, 7), (x, y) => 0.06 * Math.sign(y), (x, y) => (y < -0.03 ? 1 : 0)), M.wyrm);
  wb.add(ell(0.065, 0.06, 0.075, 0, 0.06, 0.16, 9, 6), M.wyrm, null, 0.06, 0);
  wb.add(new THREE.ConeGeometry(0.035, 0.08, 5).rotateX(Math.PI / 2).translate(0, 0.05, 0.25), M.wyrm, null, 0.04, 0);
  for (const sd of [1, -1]) {
    wb.add(ell(0.018, 0.018, 0.012, sd * 0.04, 0.08, 0.215), wingMat, null, 0.3, 0);
    wb.add(new THREE.ConeGeometry(0.015, 0.06, 3).rotateX(-0.6).translate(sd * 0.035, 0.13, 0.12), M.wyrm, null, 0.04, 0);
    wb.add(cyl(0.018, 0.02, 0.07, 4).translate(sd * 0.06, -0.09, 0.05), M.wyrm, null, -0.04, 0);
  }
  wb.add(new THREE.ConeGeometry(0.045, 0.32, 5).rotateX(-Math.PI / 2).translate(0, 0.0, -0.3), M.wyrm, null, 0, 0);
  wb.add(ell(0.03, 0.03, 0.03, 0, 0.0, -0.46), wingMat, null, 0.3, 0);
  const body = wb.make('eggs:wyrm:body');
  const wings = [1, -1].map((sd) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.06, sd * 0.32, 0.06, -0.04, sd * 0.24, 0, -0.14, 0, 0, 0.06, sd * 0.24, 0, -0.14, 0, 0, -0.08], 3));
    g.computeVertexNormals();
    const w = new EBuilder();
    w.add(shade(g, 0.1, 0), wingMat);
    w.add(shade(g.clone().scale(1, -1, 1), 0.05, 0), wingMat);
    const piv = new THREE.Group();
    piv.add(w.make(`eggs:wyrm:wing${sd}`));
    piv.position.set(sd * 0.04, 0.05, 0.03);
    return piv;
  });
  const wyrm = new THREE.Group();
  wyrm.name = 'eggs:wyrm';
  wyrm.add(body, ...wings);
  wyrm.scale.setScalar(1.8);
  wyrm.visible = false;
  scene.add(wyrm);
  const m = Moment(6.2);
  const st = { mode: 'egg', follow: 0, pos: new V3(), vel: new V3(), yaw: 0, home: 0 };
  const FOLLOW = 75;
  let smithRef = null;
  const B = { rock: [0.3, 0.9, 1.5], crack: 1.8, hatch: 2.4 };
  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, N0.x, N0.z, 3);
    if (smithRef) K.act('pet', { at: { x: EGG.x, y: EGG.y, z: EGG.z } }, EGG);
    K.emit('wyrm', 'rock', EGG);
  }
  const stand = { x: N0.x + 0.72, z: N0.z - 0.62 };
  K.interact({ id: 'eggs.wyrm', pos: [EGG.x, EGG.y, EGG.z], r: 0.7, label: 'Pet the egg', promptH: 0.6, when: () => st.mode === 'egg' && !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  const tmp = new V3(), tmp2 = new V3();
  function placeWyrm(dt, t) {
    const s = K.smith;
    if (st.mode === 'follow' && s) {
      // a little behind his shoulder, bobbing, catching up in loops
      const f = s.facing ?? 0;
      const tx = s.pos.x - Math.sin(f) * 0.6 + Math.cos(f) * 0.55 + Math.sin(t * 1.3) * 0.25;
      const tz = s.pos.z - Math.cos(f) * 0.6 - Math.sin(f) * 0.55 + Math.cos(t * 1.1) * 0.25;
      const ty = s.pos.y + 1.75 + 0.15 * Math.sin(t * 2.4);
      tmp.set(tx, ty, tz).sub(st.pos);
      const d = tmp.length();
      st.vel.lerp(tmp.multiplyScalar(Math.min(3.2, 1.6 + d)), Math.min(1, dt * 2.5));
      st.pos.addScaledVector(st.vel, dt);
      if (st.vel.lengthSq() > 0.02) st.yaw = Math.atan2(st.vel.x, st.vel.z);
      st.follow -= dt;
      if (st.follow <= 0 || d > 25) {
        st.mode = 'home';
        st.home = 0;
        K.emit('wyrm', 'away', st.pos);
      }
    } else if (st.mode === 'home') {
      // up and away towards the spire, then (out of sight) back in the nest, curled up
      st.home += dt;
      st.pos.y += dt * 2.5;
      st.pos.x += (N0.x - st.pos.x) * dt * 0.2;
      st.pos.z += (N0.z - st.pos.z) * dt * 0.2;
      if (st.home > 5) st.mode = 'nest';
    }
    if (st.mode === 'nest') {
      st.pos.set(N0.x, N0.y + 0.14, N0.z);
      st.yaw = 0.8;
    }
  }

  return {
    n: 18,
    id: 'wyrm',
    name: 'the wyrm egg',
    hint: 'High on the Glass Spire, something in the nest is warm to the touch.',
    where: 'the nest on top of the Glass Spire',
    how: 'Climb the Glass Spire and pet the glowing egg in the nest (E): it hatches a tiny flare wyrm that follows the smith for a while.',
    anchor: EGG,
    stand,
    standY: gy,
    // (R2-EG3: ppu 28, framed on the nest and pulled down so the platform's edge is in frame, not a dot under sky)
    view: { ppu: 28, mix: 0.85, dy: -0.9, follow: false },
    stands: [{ x: N0.x - 0.62, z: N0.z + 0.72 }],
    root: nest,
    roots: [egg, shellLow, shellTop, wyrm],
    m,
    play,
    at(t) {
      m.hold(t);
      if (t >= B.hatch) {
        st.mode = 'hatch';
      } else st.mode = 'egg';
      smithRef = smithNear(K, N0.x, N0.z, 3);
      if (smithRef) {
        smithRef.face?.(EGG.x, EGG.z);
        if (t < 2.4) smithRef.pose?.('pet', t / 2.4, { at: { x: EGG.x, y: EGG.y, z: EGG.z } });
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(N0.x, N0.z, 4);
      nest.visible = vis;
    },
    update(dt, t) {
      m.step(dt);
      const u = m.on ? m.t : -1;
      // the egg: breathing glow; rocks three times; cracks (brighter); bursts
      const rock = B.rock.reduce((acc, r) => acc + 0.35 * wobble(u - r, 3.5, 6), 0);
      const vis = K.inView(N0.x, N0.z, 4);
      const hatched = st.mode !== 'egg' && !(m.on && u < B.hatch);
      egg.visible = vis && !hatched;
      egg.rotation.set(0, 0, rock);
      const glowK = 0.8 + 0.2 * Math.sin(t * 1.6) + (m.on ? 1.4 * bump(B.crack - 0.2, B.crack, B.hatch, B.hatch + 0.4, u) : 0);
      eggMat.uniforms.uEmissive.value.set(1.2 * glowK, 0.5 * glowK, 0.12 * glowK);
      shellLow.visible = vis && hatched;
      shellTop.visible = vis && hatched;
      if (hatched) {
        const a = m.on ? u - B.hatch : 9;
        shellTop.position.set(EGG.x + 0.25 * Math.min(1, a / 0.6), EGG.y + 0.1 + Math.max(0, 0.9 * a - 1.6 * a * a), EGG.z + 0.2 * Math.min(1, a / 0.6));
        shellTop.rotation.set(Math.min(1, a / 0.6) * 2.4, 0, 0.6);
        if (a > 0.6) shellTop.position.y = N0.y + 0.08;
      }
      if (m.cross(B.crack)) K.emit('wyrm', 'crack', EGG);
      if (m.cross(B.hatch)) {
        K.emit('wyrm', 'hatch', EGG);
        K.found('wyrm');
        st.mode = 'hatch';
        st.pos.copy(EGG);
        st.vel.set(0, 0, 0);
      }
      // the hatchling: shakes off, hops, flutters up, then follows
      // the hatchling (ours for the clip): pops up out of the shell onto the rim, shakes itself, flutters up and
      // round the smith once, and lands at his feet; then life's hatchling takes over (it follows him on foot), or
      // ours follows him in the air
      if (st.mode === 'hatch') {
        const a = m.on ? u - B.hatch : 99;
        const s = K.smith;
        if (a < 1.2) {
          st.pos.set(EGG.x, EGG.y + 0.12 + Math.max(0, Math.sin(clamp(a / 0.45) * Math.PI)) * 0.25, EGG.z);
          st.yaw = (s ? Math.atan2(s.pos.x - EGG.x, s.pos.z - EGG.z) : 0.8) + 0.4 * Math.sin(a * 14) * (a > 0.5 ? 1 : 0);
        } else if (a < 3.6 && s) {
          // a loop round his head
          const f = (a - 1.2) / 2.4;
          const ang = Math.atan2(EGG.x - s.pos.x, EGG.z - s.pos.z) + f * TAU;
          const r = 0.9 - 0.2 * f;
          const y = s.pos.y + 0.3 + 1.6 * Math.sin(Math.min(1, f * 1.6) * Math.PI * 0.5) - 1.6 * ease((f - 0.75) / 0.25);
          st.pos.set(s.pos.x + Math.sin(ang) * r, y, s.pos.z + Math.cos(ang) * r);
          st.yaw = ang + Math.PI / 2;
        } else if (!m.held) {
          const lw = lifeW();
          let handed = false;
          if (lw && s) {
            try {
              lw(st.pos.x, s.pos.y, st.pos.z, { for: FOLLOW });
              handed = true;
            } catch {
              handed = false;
            }
          }
          st.mode = handed ? 'life' : 'follow';
          st.follow = FOLLOW;
        }
      }
      placeWyrm(dt, t);
      wyrm.visible = (st.mode === 'hatch' || st.mode === 'follow' || st.mode === 'home' || st.mode === 'nest') && K.inView(st.pos.x, st.pos.z, 4) && !(st.mode === 'home' && st.home > 4);
      wyrm.position.copy(st.pos);
      wyrm.rotation.set(st.mode === 'nest' ? 0 : -0.15, st.yaw, 0, 'YXZ');
      const flap = st.mode === 'nest' ? 0.1 : st.mode === 'hatch' && (m.on ? u - B.hatch : 0) < 1.0 ? 0.6 * Math.sin(t * 20) * 0.5 : Math.sin(t * 16);
      wings[0].rotation.z = 0.3 + 0.9 * flap * (st.mode === 'nest' ? 0 : 1) - (st.mode === 'nest' ? 1.0 : 0);
      wings[1].rotation.z = -wings[0].rotation.z;
    },
    draw(t) {
      if (!K.inView(N0.x, N0.z, 30)) return;
      const u = m.on ? m.t : -1;
      // a slow ember now and then off the egg
      if (st.mode === 'egg') {
        const ph = (t * 0.4) % 1;
        if (ph < 0.5) fx.spark(EGG.x + Math.sin(t) * 0.08, EGG.y + 0.2 + ph * 0.6, EGG.z, 1, 0, '#ffb24e', 1.0 * (1 - ph * 2));
      }
      // the crack: hairline seams of light over the shell
      if (m.on && u > B.crack && u < B.hatch) {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU;
          fx.spark(EGG.x + Math.cos(a) * 0.15, EGG.y + 0.05 + 0.05 * Math.sin(a * 3), EGG.z + Math.sin(a) * 0.15, 1, 0, '#fff0b0', 1.5);
        }
      }
      // the hatch: a burst of sparks
      if (m.on && u > B.hatch && u < B.hatch + 0.9) {
        const a = u - B.hatch;
        for (let i = 0; i < 22; i++) {
          const ang = rnd(i, 1, 181) * TAU;
          const v = 0.6 + 0.9 * rnd(i, 2, 181);
          fx.spark(EGG.x + Math.cos(ang) * v * a, EGG.y + 0.1 + 1.8 * a - 2.2 * a * a, EGG.z + Math.sin(ang) * v * a, i % 4 ? 1 : 2, i % 4 ? 0 : 2, i % 2 ? '#ffd060' : '#ff8a2e', 1.6 * (1 - a / 0.9));
        }
      }
      // the hatchling's trail of sparks while it flies
      if (wyrm.visible && st.mode !== 'nest') {
        for (let i = 0; i < 4; i++) {
          const ph = (t * 3 + i / 4) % 1;
          tmp2.set(st.pos.x - Math.sin(st.yaw) * (0.5 + ph * 0.4), st.pos.y - ph * 0.3, st.pos.z - Math.cos(st.yaw) * (0.5 + ph * 0.4));
          fx.spark(tmp2.x, tmp2.y, tmp2.z, 1, 0, ph < 0.3 ? '#ffd060' : '#ff6a20', 1.2 * (1 - ph));
        }
      }
    },
    restore() {
      st.mode = 'nest';
    },
    reset() {
      m.stop();
      st.mode = 'egg';
    },
  };
}
