import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, headingTo, angDiff, Dots, lin, hash1 } from './folk-kit.js';

// The Old Smith's ghost (DESIGN.md sections 4 and 7, the finale only): a broad old woman in a long apron, her hair in
// a bun, sleeves rolled, a great hammer on her right shoulder, made of embers and smoke. She is a cloud of glowing
// pixel embers sampled over her figure (about 1700 points, the side facing the camera drawn), hot gold at her heart
// and edges cooling to deep red, a wisp of smoke round her feet. Her beat (show(t), about 6.5 s): the sparks gather
// out of the air and she forms; she looks at the smith; she nods, slowly; she drifts up, coming apart into rising
// sparks. Deterministic in t, so a capture scrubs it.

// (look round 1, FK3: her nod goes down in half a second and is held 1.5 s, so it reads on video; she is gone by 7.4 s,
// inside the finale's 20 s from folk FINALE.ghost 12.5)
const BEATS = { form: 1.4, look: 2.4, nod: 3.1, nodDown: 3.6, nodHold: 5.1, nodEnd: 5.5, rise: 5.6, gone: 7.4 };
const N = 2600;
// she is a big woman: the figure below is modelled at about 1.9 m; look round 1 draws her at 1.45 (about 2.8 m to the
// crown, broad), so she reads on video beside the smith (at least 80 px tall at ppu 21)
const SIZE = 1.45;
const HOT = [lin('#ffe6a6'), lin('#ffcf72'), lin('#ffaa44')];
const MID = [lin('#f88a30'), lin('#e8661e'), lin('#d0501a')];
const COOL = [lin('#a83414'), lin('#7c2410'), lin('#5c1c12')];
const SMOKE = [lin('#5a4650'), lin('#6e5a60'), lin('#4a3a44')];
// (look round 1, FK3) her body: a cool pale smoke-cream (#f3dcb8 at the core), dithered down to a soft warm grey on the
// shade side and towards the hem, so she separates from the orange furnace; an ember edge (#ff9a4a) round her
// silhouette; the apron a touch paler, her hair an ash grey
const BODY = [lin('#fbead0'), lin('#f3dcb8'), lin('#e2c6a2'), lin('#c9aa8c'), lin('#a88c78')];
const EDGE = [lin('#ff9a4a'), lin('#ffb45e'), lin('#f07e34')];
const HAIR = [lin('#d8ccc0'), lin('#b8aca4'), lin('#968a88')];

/** sample points over the figure (bind: feet at y 0, facing +z, her right hand on -x); each { p, n, bone, kind } */
function sampleFigure(seed) {
  const rng = new Rng(seed);
  const pts = [];
  const add = (p, n, bone, kind) => pts.push({ p, n, bone, kind, r: rng.next(), ph: rng.float(0, TAU) });
  const ell = (cx, cy, cz, rx, ry, rz, count, bone, kind, cut = null) => {
    for (let i = 0; i < count; i++) {
      const u = rng.float(-1, 1), a = rng.float(0, TAU);
      const s = Math.sqrt(1 - u * u);
      const n = new THREE.Vector3(s * Math.cos(a), u, s * Math.sin(a));
      const p = new THREE.Vector3(cx + n.x * rx, cy + n.y * ry, cz + n.z * rz);
      if (cut && !cut(p)) continue;
      add(p, new THREE.Vector3(n.x / rx, n.y / ry, n.z / rz).normalize(), bone, kind);
    }
  };
  const tube = (a, b, r0, r1, count, bone, kind) => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b);
    const d = Bv.clone().sub(A);
    const L = d.length();
    d.normalize();
    const u = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const e1 = new THREE.Vector3().crossVectors(d, u).normalize(), e2 = new THREE.Vector3().crossVectors(d, e1);
    for (let i = 0; i < count; i++) {
      const t = rng.next(), a2 = rng.float(0, TAU);
      const r = lerp(r0, r1, t);
      const n = e1.clone().multiplyScalar(Math.cos(a2)).addScaledVector(e2, Math.sin(a2));
      add(A.clone().addScaledVector(d, t * L).addScaledVector(n, r), n, bone, kind);
    }
    return L;
  };
  // the skirt: a wide bell from the waist to the hem, a little flare and sway
  for (let i = 0; i < 720; i++) {
    const t = rng.next(), a = rng.float(0, TAU);
    const y = lerp(1.02, 0.04, t);
    const r = lerp(0.34, 0.5, t ** 0.8) * (1 + 0.04 * Math.sin(a * 5 + t * 3));
    const n = new THREE.Vector3(Math.sin(a), 0.18, Math.cos(a)).normalize();
    add(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r * 0.9), n, 'body', 'skirt');
  }
  // the apron: a panel over the skirt's front, a bib up over the chest, ties at the waist
  for (let i = 0; i < 380; i++) {
    const t = rng.next(), s = rng.float(-1, 1);
    const y = lerp(1.08, 0.2, t);
    const r = lerp(0.36, 0.5, t ** 0.8);
    const a = s * lerp(0.75, 0.62, t);
    add(new THREE.Vector3(Math.sin(a) * (r + 0.035), y, Math.cos(a) * (r + 0.035) * 0.9), new THREE.Vector3(Math.sin(a), 0.1, Math.cos(a)).normalize(), 'body', 'apron');
  }
  for (let i = 0; i < 90; i++) {
    const t = rng.next(), s = rng.float(-0.17, 0.17);
    add(new THREE.Vector3(s, lerp(1.08, 1.45, t), 0.27 + 0.04 * Math.sin(t * 2)), new THREE.Vector3(0, 0, 1), 'body', 'apron');
  }
  // the torso: broad shoulders and a deep chest
  ell(0, 1.34, 0, 0.37, 0.34, 0.27, 460, 'body', 'body');
  ell(0, 1.12, 0, 0.36, 0.14, 0.27, 80, 'body', 'skirt');
  // the head on a short neck, the bun on top at the back, a strong jaw
  ell(0, 1.66, 0.02, 0.09, 0.08, 0.09, 24, 'body', 'body');
  ell(0, 1.86, 0.04, 0.18, 0.2, 0.18, 240, 'head', 'face');
  ell(0, 2.08, -0.08, 0.11, 0.09, 0.11, 90, 'head', 'hair');
  ell(0, 1.95, -0.03, 0.185, 0.12, 0.175, 90, 'head', 'hair', (p) => p.y > 1.92);
  // her left arm: hand on her hip, the elbow out (rolled sleeve, a broad forearm)
  tube([0.34, 1.56, 0], [0.5, 1.24, -0.04], 0.085, 0.08, 70, 'body', 'body');
  tube([0.5, 1.24, -0.04], [0.33, 1.06, 0.12], 0.075, 0.065, 55, 'body', 'skin');
  ell(0.3, 1.05, 0.14, 0.06, 0.06, 0.06, 14, 'body', 'skin');
  // her right arm: up and across to hold the hammer's haft over her shoulder
  tube([-0.34, 1.56, 0], [-0.42, 1.28, 0.16], 0.085, 0.08, 70, 'arm', 'body');
  tube([-0.42, 1.28, 0.16], [-0.24, 1.5, 0.27], 0.075, 0.065, 55, 'arm', 'skin');
  ell(-0.22, 1.53, 0.28, 0.065, 0.065, 0.065, 16, 'arm', 'skin');
  // the great hammer: a long haft from her hand up over her right shoulder and behind, a big head with a face each end
  // (look round 1: a stouter haft, so the hammer on her shoulder reads as a hammer at ppu 21)
  tube([-0.18, 1.42, 0.36], [-0.36, 2.05, -0.55], 0.055, 0.05, 150, 'arm', 'haft');
  {
    const c = new THREE.Vector3(-0.38, 2.12, -0.62);
    for (let i = 0; i < 160; i++) {
      // a box 0.5 long (across the haft) x 0.24 x 0.24, with its faces
      const f = rng.int(0, 5), u = rng.float(-1, 1), v = rng.float(-1, 1);
      const hx = 0.27, hy = 0.13, hz = 0.13;
      let p, n;
      if (f === 0) (p = [hx, u * hy, v * hz]), (n = [1, 0, 0]);
      else if (f === 1) (p = [-hx, u * hy, v * hz]), (n = [-1, 0, 0]);
      else if (f === 2) (p = [u * hx, hy, v * hz]), (n = [0, 1, 0]);
      else if (f === 3) (p = [u * hx, -hy, v * hz]), (n = [0, -1, 0]);
      else if (f === 4) (p = [u * hx, v * hy, hz]), (n = [0, 0, 1]);
      else (p = [u * hx, v * hy, -hz]), (n = [0, 0, -1]);
      add(new THREE.Vector3(c.x + p[0], c.y + p[1], c.z + p[2]), new THREE.Vector3(...n), 'arm', 'iron');
    }
  }
  return pts;
}

export function buildGhost(K, places) {
  const { rig, fx, smith, world } = K;
  const pts = sampleFigure(9913);
  const dots = new Dots(K.scene, N, { lit: 0, name: 'folk:ghost' });
  const wisps = new Dots(K.scene, 220, { lit: 0, name: 'folk:ghost:wisps' });
  const st = { t: null, x: places.ghost.x, z: places.ghost.z, y: places.ghost.y, h: 0, face: null, k: 0, lastT: null };
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const qHead = new THREE.Quaternion(), qArm = new THREE.Quaternion(), qRoot = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const NECK = new THREE.Vector3(0, 1.66, 0), SHOULDER = new THREE.Vector3(-0.34, 1.56, 0);
  const light = K.ctx.engine.addLight({ pos: new THREE.Vector3(st.x, st.y + 1.3, st.z), radius: 4.2, color: '#ffa850', intensity: 0, flicker: 'breath', night: false, on: false, seed: 77 });

  /** her beat at time t (seconds since she began to form; null hides her) */
  function show(t, o = {}) {
    if (o.x !== undefined) {
      st.x = o.x;
      st.z = o.z;
      st.y = o.y ?? world.standHeight(o.x, o.z);
    }
    if (o.face) st.face = o.face;
    if (t !== null && st.t === null) world.emit('ghost', { what: 'appear', x: st.x, z: st.z, source: 'folk' });
    if (t !== null && st.t !== null && st.t < BEATS.nod && t >= BEATS.nod) world.emit('ghost', { what: 'nod', x: st.x, z: st.z, source: 'folk' });
    if (t !== null && st.t !== null && st.t < BEATS.rise && t >= BEATS.rise) world.emit('ghost', { what: 'rise', x: st.x, z: st.z, source: 'folk' });
    st.t = t;
  }

  function update(dt) {
    if (st.t === null || st.t > BEATS.gone + 0.5) {
      light.on = false;
      return;
    }
    const t = st.t;
    // sparks gathering in while she forms, rising off her as she drifts up, smoke wisps round her feet
    if (t < BEATS.form && fx.rand() < dt * 30) {
      const a = fx.rand() * TAU, r = fx.rnd(0.8, 1.8);
      fx.ember(st.x + Math.cos(a) * r, st.y + fx.rnd(0.2, 3.2), st.z + Math.sin(a) * r, 0.2, 0.8);
    }
    if (t > BEATS.rise && t < BEATS.gone && fx.rand() < dt * 45) {
      const rise = (t - BEATS.rise) * 0.9;
      fx.ember(st.x + fx.rnd(-0.4, 0.4), st.y + rise + fx.rnd(0.3, 2.2), st.z + fx.rnd(-0.4, 0.4), 1.6, 1.8);
    }
    if (t < BEATS.rise && fx.rand() < dt * 6) fx.smoke(st.x + fx.rnd(-0.4, 0.4), st.y + 0.05, st.z + fx.rnd(-0.4, 0.4), 1, 0.7, null, [SMOKE[0], SMOKE[1]]);
    const k = presence(t);
    light.on = k > 0.02;
    light.intensity = 3.2 * k;
    light.pos.set(st.x, st.y + 1.8 + Math.max(0, t - BEATS.rise) * 0.9, st.z);
  }
  /** how much of her shows (0..1) */
  function presence(t) {
    return sstep(0, BEATS.form, t) * (1 - sstep(BEATS.rise + 0.6, BEATS.gone, t));
  }

  function draw() {
    dots.begin();
    wisps.begin();
    const t = st.t;
    if (t === null || t > BEATS.gone + 0.2) {
      dots.end();
      wisps.end();
      return;
    }
    // facing: the smith (else the camera), turned to him over the look beat
    const fx0 = st.face ? st.face.x : smith.has ? smith.pos.x : st.x - rig.forward.x;
    const fz0 = st.face ? st.face.z : smith.has ? smith.pos.z : st.z - rig.forward.z;
    const toFace = headingTo(fx0 - st.x, fz0 - st.z);
    const toCam = headingTo(-rig.forward.x, -rig.forward.z);
    const look = sstep(BEATS.form - 0.3, BEATS.look, t);
    const h = toCam + angDiff(toCam, toFace) * look;
    // the nod: the head dips and comes back up, slow and kind
    const nod = 0.42 * (sstep(BEATS.nod, BEATS.nodDown, t) - sstep(BEATS.nodHold, BEATS.nodEnd, t));
    e.set(nod, 0, 0);
    qHead.setFromEuler(e);
    e.set(0, 0, 0.04 * Math.sin(t * 1.3));
    qArm.setFromEuler(e);
    e.set(0, h, 0);
    qRoot.setFromEuler(e);
    const rise = Math.max(0, t - BEATS.rise);
    const F = rig.forward;
    // the light on her: from the upper left of the screen, a little towards the camera
    const Lx0 = -rig.right.x * 0.6 + rig.up.x * 0.6 - F.x * 0.5, Ly0 = -rig.right.y * 0.6 + rig.up.y * 0.6 - F.y * 0.5, Lz0 = -rig.right.z * 0.6 + rig.up.z * 0.6 - F.z * 0.5;
    const Ll = Math.hypot(Lx0, Ly0, Lz0) || 1;
    const Lx = Lx0 / Ll, Ly = Ly0 / Ll, Lz = Lz0 / Ll;
    const ppu = rig.ppu;
    const px = ppu >= 18 ? 2 : 1;
    const form = clamp(t / BEATS.form);
    const leave = sstep(BEATS.rise, BEATS.gone, t);
    const tick = Math.floor(t * 12);
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      // forming: each ember arrives at its own moment (q.r), spiralling in from a little way off; leaving: each goes
      // at its own moment, from the feet up, rising faster than she does
      const arrive = sstep(q.r * 0.75, q.r * 0.75 + 0.25, form);
      if (arrive <= 0.001) continue;
      const goAt = clamp(q.p.y / 2.3) * 0.55 + q.r * 0.4;
      const gone = sstep(goAt, goAt + 0.2, leave);
      if (gone >= 0.999) continue;
      v.copy(q.p);
      n.copy(q.n);
      if (q.bone === 'head') {
        v.sub(NECK).applyQuaternion(qHead).add(NECK);
        n.applyQuaternion(qHead);
      } else if (q.bone === 'arm') {
        v.sub(SHOULDER).applyQuaternion(qArm).add(SHOULDER);
      }
      v.multiplyScalar(SIZE).applyQuaternion(qRoot);
      n.applyQuaternion(qRoot);
      // only the side facing the camera (with a little wrap, so her edges stay full)
      const facing = -(n.x * F.x + n.y * F.y + n.z * F.z);
      if (facing < -0.25) continue;
      // in from the side as she forms; up and out as she goes (embers drifting, wavering)
      const inK = 1 - arrive;
      const wob = Math.sin(t * 3 + q.ph);
      let x = st.x + v.x + Math.cos(q.ph) * inK * 1.2;
      let y = st.y + v.y + inK * (0.6 + q.r) + rise * 0.9 + gone * (1.2 + q.r * 2.2) + 0.015 * wob;
      let z = st.z + v.z + Math.sin(q.ph) * inK * 1.2;
      x += gone * Math.cos(q.ph) * 0.5;
      z += gone * Math.sin(q.ph) * 0.5;
      // the colour: a bright ember rim round her silhouette (the shape reads), a smouldering red inside lit from the
      // upper left of the screen and darker to the hem, ember specks flickering in it; the apron a shade warmer, the
      // hammer's iron glowing hot. Only the rim and the specks glow (no bloom blob)
      const fl = hash1(tick * 131 + i * 7);
      const rim = facing < 0.14;
      const lit = n.x * Lx + n.y * Ly + n.z * Lz;
      let c, g = 0;
      if (q.kind === 'iron') {
        c = rim || fl > 0.6 ? HOT[1] : MID[0];
        g = 0.3;
      } else if (q.kind === 'haft') {
        // the haft: dark hot iron, glowing towards the head
        const up = clamp((q.p.y - 1.42) / 0.63);
        c = up > 0.7 ? MID[1] : up > 0.35 ? COOL[0] : COOL[1];
        g = 0.12 + 0.2 * up;
      } else if (rim) {
        if (fl < 0.3) continue; // a ragged, flickering edge
        c = fl > 0.85 ? HOT[0] : EDGE[i % 3];
        g = 0.28;
      } else if (fl > 0.94) {
        // ember specks flickering in her
        c = EDGE[i % 3];
        g = 0.2;
      } else if (q.kind === 'hair') {
        c = HAIR[Math.max(0, Math.min(2, Math.round(1 - lit + (fl - 0.5))))];
      } else {
        // the cream inside, lit from the upper left, dithered between two tones (a 2 x 2 checker of the dots' order)
        // (the apron a clear darker panel over the pale dress, so her shape reads)
        let k = 1.1 - lit * 1.3 + (q.p.y < 0.45 ? 0.8 : 0) + (q.kind === 'apron' ? 1.7 : 0) - (q.kind === 'face' ? 0.5 : 0);
        k = Math.max(0, Math.min(4, Math.floor(k + ((i + tick) & 1) * 0.5 + (fl - 0.5) * 0.4)));
        c = BODY[k];
        g = 0.06;
      }
      if (gone > 0.4) {
        c = gone > 0.7 ? COOL[i % 3] : MID[i % 3];
        g = 0.4;
      }
      dots.add(x - F.x * 0.02, y - F.y * 0.02, z - F.z * 0.02, gone > 0.5 ? 1 : px, gone > 0.6 ? 1 : 0, c, g * (1 - 0.5 * gone));
    }
    // smoke wisps hanging round her (lit grey-violet pixels, drifting)
    const pres = presence(t);
    for (let i = 0; i < 70 * pres; i++) {
      const a = (i / 70) * TAU + t * 0.4 + Math.sin(i * 1.7);
      const r = (0.45 + 0.2 * Math.sin(i * 2.3 + t)) * SIZE / 1.1;
      const y = st.y + 0.1 + ((i * 0.031 + t * 0.25) % 1) * 2.2 * SIZE / 1.1 + rise * 0.9;
      wisps.add(st.x + Math.cos(a) * r, y, st.z + Math.sin(a) * r, 1, 0, SMOKE[i % 3], 0.15);
    }
    dots.end();
    wisps.end();
  }

  const api = {
    st,
    BEATS,
    show,
    hide: () => show(null),
    get length() {
      return BEATS.gone;
    },
  };
  return { api, update, draw };
}
