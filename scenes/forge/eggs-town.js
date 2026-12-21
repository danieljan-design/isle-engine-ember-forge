import * as THREE from 'three';
import { at, cyl, boxC, blob } from '../../engine/geo.js';
import { EBuilder, ell, shade, ownMaterial, setShadow, ease, easeOut, step, bump, wobble, rnd, clamp, TAU, DEG, framePoint } from './eggs-kit.js';
import { Moment, smithNear } from './eggs-lake.js';

// The eggs round the town and the volcano: 6 the forge cat's roll, 7 the forge tune, 9 the hammer's crater, 10 the
// golden ember, 11 the midnight smoke ring, 12 the Old Smith's lost lantern. The cat, the ravens, the vent's ring and
// the smith's pot belong to other modules: each is called through optional chaining, with a small fallback here.

const V3 = THREE.Vector3;

// ======================================================================================================
// 6. The farm cat's cousin: pet the forge cat three times in a row and she rolls over, showing the flame-shaped
// orange patch on her belly (the folk's cat does the roll; this adds the warm sparkle and counts it).

export function catRoll(K) {
  const { L, scene, fx, world, M } = K;
  const S = L.SITES.eggCat || L.SITES.catStart || { x: 24.6, z: 16.2 };
  const folkCat = () => K.modules.folk?.cat || null;
  const st = { rollT: 99, fb: null };
  const m = Moment(4.6);
  world.on((type, d) => {
    if (type === 'cat' && d?.what === 'roll') {
      st.rollT = 0;
      if (!m.held) m.start();
      K.found('cat');
      K.emit('cat', 'chime', d);
    }
  });

  // ---- the fallback, only when the folk have no cat: a little black loaf of a cat that rolls over ----
  if (!folkCat()) {
    const b = new EBuilder();
    const furM = ownMaterial({ ramp: 'feggs.iron', ramp2: 'feggs.hot', grain: 0.2, outline: 0.9, eggId: 'cat' });
    b.add(ell(0.16, 0.12, 0.28, 0, 0.12, 0), furM, null, 0.05, 0);
    b.add(ell(0.11, 0.1, 0.1, 0, 0.2, 0.25), furM, null, 0.08, 0);
    for (const sd of [1, -1]) b.add(new THREE.ConeGeometry(0.04, 0.08, 4).translate(sd * 0.06, 0.32, 0.25), furM, null, 0.06, 0);
    b.add(new THREE.CylinderGeometry(0.025, 0.02, 0.3, 5).rotateX(1.2).translate(0, 0.1, -0.33), furM, null, 0.02, 0);
    // the flame on her belly (seen when she rolls)
    b.add(new THREE.ConeGeometry(0.08, 0.2, 5).rotateX(Math.PI / 2).translate(0, 0.005, 0.02).scale(1, 0.2, 1), furM, null, 0.3, 1);
    const g = b.make('eggs:cat-fallback');
    const gy = K.ground(S.x, S.z);
    g.position.set(S.x, gy, S.z);
    g.rotation.y = Math.PI / 4;
    scene.add(g);
    st.fb = { g, pets: 0, last: -99, gy };
    K.interact({ id: 'eggs.cat', pos: [S.x, gy + 0.2, S.z], r: 0.5, label: 'Pet the cat', onUse: () => {
      const f = st.fb;
      f.pets = K.t - f.last < 6 ? f.pets + 1 : 1;
      f.last = K.t;
      if (f.pets >= 3) {
        f.pets = 0;
        world.emit('cat', { what: 'roll', x: S.x, z: S.z, source: 'eggs' });
      }
    } });
  }
  const catPos = (out) => {
    const c = folkCat();
    if (c?.pos) return out.copy(c.pos);
    return out.set(S.x, K.ground(S.x, S.z), S.z);
  };
  const anchor = new V3();
  catPos(anchor);
  const tmp = new V3();

  return {
    n: 6,
    id: 'cat',
    name: "the farm cat's cousin",
    hint: 'The forge cat loves a good fuss. Don\'t stop at one pet.',
    where: 'the forge cat, asleep on the anvil of the forge lit last',
    how: 'Pet the forge cat (E) three times in a row: she rolls over and shows the flame-shaped orange patch on her belly.',
    get anchor() {
      return catPos(anchor);
    },
    get stand() {
      // beside her on screen, a step towards the camera
      const p = catPos(tmp);
      const a = K.rig.azimuth * DEG;
      return { x: p.x + Math.cos(a) * 0.85 + Math.sin(a) * 0.25, z: p.z - Math.sin(a) * 0.85 + Math.cos(a) * 0.25 };
    },
    get stands() {
      const p = catPos(tmp);
      const a = K.rig.azimuth * DEG;
      return [{ x: p.x - Math.cos(a) * 0.85 + Math.sin(a) * 0.25, z: p.z + Math.sin(a) * 0.85 + Math.cos(a) * 0.25 }];
    },
    root: st.fb?.g || null,
    m,
    setup: null,
    play() {
      const c = folkCat();
      const p = catPos(tmp);
      const s = smithNear(K, p.x, p.z, 3);
      if (s) K.act('pet', { at: { x: p.x, y: p.y + 0.3, z: p.z } }, p);
      if (c?.pet) {
        c.pet();
        c.pet();
        c.pet();
      } else world.emit('cat', { what: 'roll', x: p.x, z: p.z, source: 'eggs' });
    },
    at(t) {
      m.hold(t);
      st.rollT = t;
      const c = folkCat();
      c?.pose?.('roll', clamp(t / 4.5));
      const p = catPos(tmp);
      const s = smithNear(K, p.x, p.z, 3);
      if (s) {
        s.face?.(p.x, p.z);
        s.release?.();
      }
    },
    release() {
      m.stop();
      folkCat()?.pose?.(null);
    },
    update(dt) {
      m.step(dt);
      st.rollT += dt;
      const f = st.fb;
      if (f) {
        const k = m.on ? bump(0, 0.4, 3.8, 4.4, m.t) : 0;
        f.g.rotation.set(0, Math.PI / 4, Math.PI * k, 'YXZ');
        f.g.position.y = f.gy + 0.24 * k;
        f.g.visible = K.inView(S.x, S.z, 3);
      }
    },
    draw(t) {
      if (!m.on) return;
      const p = catPos(tmp);
      if (!K.inView(p.x, p.z, 3)) return;
      const u = m.t;
      const k = bump(0.4, 0.8, 3.6, 4.4, u);
      // warm flame-coloured sparkles lifting off her belly while she shows it
      for (let i = 0; i < 9; i++) {
        const ph = (u * 0.55 + i / 9) % 1;
        const a = rnd(i, 1, 71) * TAU;
        const r = 0.12 + 0.25 * ph;
        fx.spark(p.x + Math.cos(a) * r, p.y + 0.35 + ph * 0.7, p.z + Math.sin(a) * r, ph < 0.4 ? 2 : 1, ph < 0.4 ? 2 : 0, ph < 0.3 ? '#ffe2a0' : ph < 0.6 ? '#ffa040' : '#ff6a20', 1.2 * k * (1 - ph));
      }
    },
    restore() {},
    reset() {
      m.stop();
    },
  };
}

// ======================================================================================================
// 7. The forge tune: every forge's anvil rings its own note to the hammer slam (or a strike). Ring them in the order
// of the murals' forges, 1 to 5, and the town plays a little tune: golden notes leap off the anvils in time and the
// cinder ravens dance overhead.

export function forgeTune(K) {
  const { L, fx, world } = K;
  const FG = K.modules.forges || null;
  const placesF = FG?.forges || K.modules.folk?.places?.forges;
  const anvils = [1, 2, 3, 4, 5].map((n) => {
    const pf = placesF?.find?.((f) => (f.id ?? f.n) === n)?.anvil;
    const s = L.SITES[`forge${n}Anvil`] || L.FORGES?.[n - 1]?.anvil;
    const x = pf?.x ?? s?.x, z = pf?.z ?? s?.z;
    if (!Number.isFinite(x)) return null;
    const y = K.ground(x, z);
    return { n, x, z, y, top: pf?.top ?? y + 0.86 };
  });
  if (anvils.some((a) => !a)) return null;
  // the props' anvil tops, when they come
  const topOf = (a) => {
    const pf = K.modules.props?.anchors?.forges || K.modules.forges?.anchors?.forges;
    const f = Array.isArray(pf) ? pf.find((q) => (q.id ?? q.n) === a.n) : null;
    return f?.anvil?.top ?? f?.anvilTop ?? a.top;
  };
  const st = { p: 0, lastT: -999, rings: [], glintT: 0 };
  const m = Moment(9.5);
  const BEATS = [0, 0.42, 0.84, 1.26, 1.9, 2.32, 2.74, 3.6];
  const NOTES = [1, 3, 5, 4, 2, 3, 4, 1];
  let fin = anvils[4];
  let smithRef = null;
  const RING_LIFE = 1.5;

  function ring(a, ok, t0 = K.t) {
    st.rings.push({ n: a.n, t0, ok });
    if (st.rings.length > 24) st.rings.shift();
    K.modules.terrain?.cracks?.flare?.(a.x, a.z, 3.5, ok ? 0.7 : 0.35, 0.8);
  }
  function hit(a, how) {
    if (m.live()) return;
    const now = K.t;
    if (now - st.lastT > 240) st.p = 0;
    st.lastT = now;
    let ok = false;
    if (a.n === st.p + 1) {
      st.p = a.n;
      ok = true;
    } else if (a.n === 1) {
      st.p = 1;
      ok = true;
    } else st.p = 0;
    ring(a, ok);
    K.emit('tune', 'note', a, { note: a.n, ok, how });
    if (st.p === 5) {
      st.p = 0;
      play(K.smith, a);
    }
  }
  // the forges module rings the anvils and keeps the tune ('anvil' { n }, 'tune' { notes, done }): we show the notes
  // and play the town's tune on done. Without it, we listen for the slams ourselves.
  world.on((type, d) => {
    if (!FG) return;
    if (type === 'anvil' && d && d.n >= 1 && d.n <= 5 && d.by !== 'relight') {
      const a = anvils[d.n - 1];
      if (m.live()) return;
      const ok = d.n === st.p + 1 || d.n === 1;
      st.p = ok ? d.n : 0;
      st.lastT = K.t;
      if (d.by === 'slam' || d.by === 'call') ring(a, ok);
    } else if (type === 'tune' && d?.done) {
      st.p = 0;
      play(K.smith, anvils[4]);
    }
  });
  world.on((type, d) => {
    if (FG) return;
    if (type !== 'slam' && type !== 'strike') return;
    if (!d || !Number.isFinite(d.x)) return;
    if (type === 'strike' && d.tool === 'great') return;
    const reach = type === 'slam' ? 2.6 : 1.8;
    let best = null, bd = reach;
    for (const a of anvils) {
      const dd = Math.hypot(a.x - d.x, a.z - d.z);
      if (dd < bd) {
        bd = dd;
        best = a;
      }
    }
    if (best) hit(best, type);
  });

  function play(smith, a = anvils[4]) {
    fin = a;
    m.start();
    smithRef = smith && smithNear(K, a.x, a.z, 6) ? smith : smithNear(K, a.x, a.z, 6);
  }
  const anchor = new V3(anvils[4].x, anvils[4].top, anvils[4].z);
  const stand = { x: anvils[4].x + 1.1, z: anvils[4].z + 0.9 };

  return {
    n: 7,
    id: 'tune',
    name: 'the forge tune',
    hint: 'Every anvil in town has its own note. The murals tell the order.',
    where: 'the five forges\' anvils, struck in the murals\' order',
    how: 'Ring the anvils with the hammer slam (Space, close by) in forge order: the Gate Forge, the Bellows Works, the Quench Forge, the Lantern Foundry, the Smelter. The town plays a little tune and the ravens dance.',
    anchor,
    stand,
    m,
    anvils,
    get progress() {
      return st.p;
    },
    play(smith) {
      play(smith || K.smith, anvils[4]);
      // the last anvil rings as the tune starts (the forges' ring and sparks), not counted again
      FG?.anvil?.(5, 1, { tune: false, by: 'egg' });
    },
    at(t) {
      fin = anvils[4];
      m.hold(t);
      smithRef = smithNear(K, fin.x, fin.z, 6);
      if (t > 0.3) K.modules.life?.ravens?.dance?.({ x: fin.x, y: fin.y + 5.5, z: fin.z, r: 3.6, for: Math.max(1, 9 - t), instant: true });
      if (smithRef) {
        smithRef.face?.(fin.x, fin.z);
        if (t > 3.6 && t < 5.3) smithRef.pose?.('cheer', (t - 3.6) / 1.7);
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    update(dt) {
      m.step(dt);
      if (m.cross(0.05)) K.emit('tune', 'tune', fin, { notes: NOTES });
      BEATS.forEach((b, i) => {
        if (m.cross(b)) {
          const a = anvils[NOTES[i] - 1];
          ring(a, true, K.t);
          K.emit('tune', 'note', a, { note: NOTES[i], tune: true });
        }
      });
      if (m.cross(0.3)) K.modules.life?.ravens?.dance?.({ x: fin.x, y: fin.y + 5.5, z: fin.z, r: 3.6, for: 9 });
      if (m.cross(3.6)) {
        K.found('tune');
        if (smithRef) K.act('cheer', {});
      }
    },
    draw(t) {
      const now = K.t;
      // each anvil's ring: a ring of dots spreading out over the anvil, golden when it is the right note
      for (const r of st.rings) {
        const a = anvils[r.n - 1];
        const age = now - r.t0;
        if (age < 0 || age > RING_LIFE || !K.inView(a.x, a.z, 4)) continue;
        const f = age / RING_LIFE;
        const top = topOf(a);
        const rad = 0.25 + 1.6 * easeOut(f);
        const n = 18;
        const k = (1 - f) * (r.ok ? 1.4 : 0.8);
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * TAU;
          fx.spark(a.x + Math.cos(ang) * rad, top + 0.05 + 0.15 * f, a.z + Math.sin(ang) * rad, 1, 0, r.ok ? (f < 0.4 ? '#fff2b0' : '#ffc850') : '#ff8a3a', k);
        }
        if (r.ok) {
          // a note: three golden sparkles leaping up off the anvil's face
          for (let i = 0; i < 3; i++) {
            const a2 = age - i * 0.08;
            if (a2 < 0) continue;
            const y = top + 0.1 + 2.6 * a2 - 2.2 * a2 * a2;
            fx.spark(a.x + (i - 1) * 0.12 + Math.sin(a2 * 9 + i) * 0.05, y, a.z + (i - 1) * 0.05, i === 1 ? 3 : 2, 2, i === 1 ? '#fff6d0' : '#ffd060', 1.6 * (1 - f));
          }
        }
      }
      // the tune in progress: the anvils rung so far keep a slow golden glint
      if (st.p > 0 && !m.on) {
        for (let i = 0; i < st.p; i++) {
          const a = anvils[i];
          if (!K.inView(a.x, a.z, 3)) continue;
          const ph = (t * 0.7 + i * 0.37) % 1;
          if (ph < 0.25) fx.spark(a.x + 0.12, topOf(a) + 0.04, a.z, ph < 0.12 ? 3 : 1, 2, '#ffe28a', 1.4 * (1 - ph * 4));
        }
      }
      if (!m.on) return;
      // the finale: on every beat three golden notes leap off the last anvil, fanning left, up and right in turn
      const u = m.t;
      const top = topOf(fin);
      const a = K.rig.azimuth * DEG;
      const rx = Math.cos(a), rz = -Math.sin(a);
      BEATS.forEach((b, i) => {
        const age = u - b;
        if (age < 0 || age > 1.5) return;
        const f = age / 1.5;
        for (let j = 0; j < 3; j++) {
          const side = (j - 1) * 0.55 + (i % 2 ? 0.25 : -0.25);
          const vy = 2.2 + 0.5 * j % 2;
          const x = side * age * 1.1, y = top + 0.15 + vy * age - 2.0 * age * age;
          const big = j === 1;
          fx.spark(fin.x + rx * x, y, fin.z + rz * x, big ? (f < 0.5 ? 5 : 3) : 3, 2, big ? '#fff2b8' : '#ffd060', 0.95 * (1 - f));
          fx.spark(fin.x + rx * x, y, fin.z + rz * x, 1, 0, '#ffffff', 1.1 * (1 - f));
          // a short trail of gold below each note
          for (let k = 1; k < 3; k++) {
            const a2 = Math.max(0, age - k * 0.05);
            fx.spark(fin.x + rx * side * a2 * 1.1, top + 0.15 + vy * a2 - 2.0 * a2 * a2, fin.z + rz * side * a2 * 1.1, 1, 0, '#ffb43a', 1.0 * (1 - f) * (1 - k / 3));
          }
        }
      });
    },
    restore() {},
    reset() {
      m.stop();
      st.p = 0;
      st.rings.length = 0;
    },
  };
}

// ======================================================================================================
// 9. The hammer's crater: where the great hammer's head landed in the sneeze, a hammer-shaped dent in the rock by
// the gate, still faintly warm. E: a ghost anvil shows over it, a ghost hammer strikes it, and a faint ring echoes
// out across the crater.

export function hammerCrater(K) {
  const { L, scene, fx } = K;
  const E = L.SITES.eggCrater;
  if (!E) return null;
  const ry = E.ry ?? 0;
  const O = { x: E.x, y: K.ground(E.x, E.z), z: E.z };
  const W = (lx, ly, lz, out = new V3()) => framePoint(O, ry, lx, ly, lz, out);
  // the dent's shape (layout.js carves it): a head and a haft, k < 1 inside
  const shapeK = (lx, lz) => Math.min(Math.max(Math.abs(lx) / 0.75, Math.abs(lz - 0.45) / 0.32), Math.max(Math.abs(lx) / 0.14, Math.abs(lz + 0.35) / 0.62));
  // ---- the glow: a hammer of warm rock in the bottom of the dent (cells inside the shape, on the dent's floor) ----
  let glow = null;
  const glowMat = ownMaterial({ ramp: 'feggs.ember', ramp2: 'feggs.hot', grain: 0.4, mottle: 0.5, mottleScale: 6, outline: 0, snow: 0, wet: 0, speckle: 0.5, sunK: 0.25, skyK: 0.15, lift: 0.04, emissive: [0.9, 0.26, 0.06], emissiveDay: 0.25, emissiveNight: 0.85, glow: 0.55, shadowRecv: 0.3, eggId: 'crater', heat: 0.3 });
  {
    const pos = [], col = [];
    const C = 0.06;
    for (let lz = -1.0; lz < 0.8; lz += C) for (let lx = -0.8; lx < 0.8; lx += C) {
      const q = [[lx, lz], [lx + C, lz], [lx + C, lz + C], [lx, lz + C]];
      const kc = shapeK(lx + C / 2, lz + C / 2);
      if (kc > 0.8) continue;
      const v = q.map(([a, b]) => {
        const p = W(a, 0, b);
        p.y = L.height(p.x, p.z) + 0.012;
        return p;
      });
      // warmer at the heart of the head, cooler towards the rim
      const bl = clamp((0.8 - kc) / 0.5);
      for (const i of [0, 2, 1, 0, 3, 2]) {
        pos.push(v[i].x, v[i].y, v[i].z);
        col.push(0.5 + 0.1 * bl - 0.06, bl * 0.6, 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    glow = new THREE.Mesh(g, glowMat);
    glow.name = 'eggs:crater:glow';
    scene.add(glow);
  }
  // ---- (look round 1, EG1) the dent's edge drawn: a 1 px dark line just inside the hammer's outline and a pale lit
  // rim just outside it, so the shape reads as a hammer at its framing and at play zoom ----
  {
    // the outline of the head and the haft (the union of shapeK's two boxes), counter-clockwise in local x, z
    const P0 = [[-0.75, 0.77], [0.75, 0.77], [0.75, 0.13], [0.14, 0.13], [0.14, -0.97], [-0.14, -0.97], [-0.14, 0.13], [-0.75, 0.13]];
    const n = P0.length;
    const pos = [], col = [];
    // offset a vertex of the outline along its corner's bisector (d > 0 outward)
    const off = (i, d) => {
      const [x, z] = P0[i], [px, pz] = P0[(i + n - 1) % n], [nx, nz] = P0[(i + 1) % n];
      const e1 = [x - px, z - pz], e2 = [nx - x, nz - z];
      const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
      // outward normals (the polygon runs clockwise on screen: x right, z down)
      const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2];
      const bx = n1[0] + n2[0], bz = n1[1] + n2[1];
      const dot = (bx * n1[0] + bz * n1[1]) || 1;
      return [x + (bx / dot) * d, z + (bz / dot) * d];
    };
    // which way is out: the outline's area sign
    let area = 0;
    for (let i = 0; i < n; i++) area += P0[i][0] * P0[(i + 1) % n][1] - P0[(i + 1) % n][0] * P0[i][1];
    const sg = area > 0 ? -1 : 1;
    const band = (d0, d1, light, blend) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const q = [off(i, d0 * sg), off(j, d0 * sg), off(j, d1 * sg), off(i, d1 * sg)].map(([a, b]) => {
          const p = W(a, 0, b);
          p.y = L.height(p.x, p.z) + 0.016;
          return p;
        });
        for (const k of [0, 2, 1, 0, 3, 2]) {
          pos.push(q[k].x, q[k].y, q[k].z);
          col.push(0.5 + light, blend, 0);
        }
      }
    };
    band(-0.05, 0, -0.1, 1); // the dark line inside the edge
    band(0, 0.07, 0.12, 0); // the lit rim outside it
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const rimMat = ownMaterial({ ramp: 'feggs.rim', ramp2: 'feggs.coal', grain: 0.3, speckle: 0.3, outline: 0, snow: 0, wet: 0, sunK: 0.5, skyK: 0.3, lift: 0.06, shadowRecv: 0.4, doubleSide: true });
    const rim = new THREE.Mesh(g, rimMat);
    rim.name = 'eggs:crater:rim';
    rim.receiveShadow = true;
    glow.add?.(rim);
    if (!rim.parent) scene.add(rim);
  }
  const center = W(0, 0, 0.2);
  center.y = L.height(center.x, center.z);
  K.clearAround(center.x, center.z, 1.3);
  const headC = W(0, 0, 0.45);
  headC.y = L.height(headC.x, headC.z);
  const light = K.light({ pos: [headC.x, headC.y + 0.9, headC.z], radius: 4.5, color: '#ffe2a8', intensity: 0, flicker: 0 });
  const m = Moment(5.4);
  let smithRef = null;
  // the ghost anvil's outline (side on, in the view's plane): face, horn, waist, feet; sampled into dots
  const ANVIL = [[-0.42, 0.46], [0.22, 0.46], [0.36, 0.44], [0.55, 0.41], [0.34, 0.35], [0.18, 0.31], [0.1, 0.2], [0.13, 0.08], [0.24, 0.0], [-0.26, 0.0], [-0.14, 0.08], [-0.12, 0.2], [-0.2, 0.31], [-0.42, 0.33], [-0.42, 0.46]];
  const outline = [];
  for (let i = 0; i < ANVIL.length - 1; i++) {
    const [ax, ay] = ANVIL[i], [bx, by] = ANVIL[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.032));
    for (let j = 0; j < n; j++) outline.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
  }
  // its body: sparse dots inside the outline (a polygon test on a fine grid)
  const inside = (x, y) => {
    let c = false;
    for (let i = 0, j = ANVIL.length - 1; i < ANVIL.length; j = i++) {
      const [xi, yi] = ANVIL[i], [xj, yj] = ANVIL[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const fill = [];
  for (let y = 0.02; y < 0.46; y += 0.045) for (let x = -0.42; x < 0.56; x += 0.045) if (inside(x, y) && rnd(Math.round(x * 100), Math.round(y * 100), 86) < 0.45) fill.push([x, y]);
  // the ghost hammer (its own frame: the haft along -y from the hand at the origin, the head across its end)
  const HAMMER = [];
  for (let i = 0; i <= 12; i++) HAMMER.push([0, -i * 0.045, 0]);
  for (let i = -4; i <= 4; i++) for (const d of [-0.56, -0.62, -0.68]) HAMMER.push([i * 0.04, d, 1]);
  const STRIKE = 1.15;
  const ECHO = [STRIKE, 2.0, 2.85];
  const stand = W(1.25, 0, 1.25);
  const stands = [W(-1.25, 0, 1.2), W(1.4, 0, -0.3)];

  const it = K.interact({ id: 'eggs.crater', pos: [center.x, center.y + 0.2, center.z], r: 0.9, label: 'Touch the rock', promptH: 0.5, when: () => !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });
  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, center.x, center.z, 3.5);
    if (smithRef) K.act('pet', { at: { x: center.x, y: center.y + 0.05, z: center.z } }, center);
  }
  const tmp = new V3();

  return {
    n: 9,
    id: 'crater',
    name: "the hammer's crater",
    hint: 'Where did the great hammer\'s head land when the volcano sneezed? Look in the rock by the gate.',
    where: 'a hammer-shaped dent in the rock by the Breach Gate',
    how: 'Press E at the hammer-shaped dent in the rock near the gate: a ghost anvil rings and its echo rolls out across the crater.',
    anchor: center,
    stand,
    stands,
    root: glow,
    m,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, center.x, center.z, 3.5);
      if (smithRef) {
        smithRef.face?.(center.x, center.z);
        if (t < 2.4) smithRef.pose?.('pet', t / 2.4, { at: { x: center.x, y: center.y + 0.05, z: center.z } });
        else smithRef.release?.();
      }
    },
    release() {
      m.stop();
    },
    cull() {
      glow.visible = K.inView(E.x, E.z, 3);
    },
    update(dt, t) {
      m.step(dt);
      const vis = K.inView(E.x, E.z, 3);
      glow.visible = vis;
      // a slow warm breath in the dent, brighter when the ring sounds
      const u = m.on ? m.t : -1;
      const flash = m.on ? bump(STRIKE - 0.05, STRIKE, STRIKE + 0.1, STRIKE + 1.4, u) : 0;
      const k = 0.8 + 0.2 * Math.sin(t * 0.9) + 1.6 * flash;
      glowMat.uniforms.uEmissive.value.set(0.9 * k, 0.26 * k, 0.06 * k);
      light.on = vis && flash > 0.01;
      light.intensity = 2.2 * flash;
      for (let i = 0; i < ECHO.length; i++) if (m.cross(ECHO[i])) {
        K.emit('crater', 'ring', center, { echo: i });
        K.modules.terrain?.cracks?.flare?.(center.x, center.z, 6 + i * 3, 0.9 - i * 0.25, 1.2);
      }
      if (m.cross(STRIKE)) K.found('crater');
    },
    draw(t) {
      if (!m.on) {
        // embers in the dent: a faint pulse now and then
        if (!glow.visible) return;
        for (let i = 0; i < 4; i++) {
          const ph = (t * 0.3 + i * 0.27) % 1;
          if (ph > 0.3) continue;
          const lx = (rnd(i, Math.floor(t * 0.3 + i * 0.27), 81) - 0.5) * 1.0, lz = 0.3 + (rnd(Math.floor(t * 0.3 + i * 0.27), i, 82) - 0.5) * 0.4;
          const p = W(lx, 0, lz, tmp);
          fx.spark(p.x, L.height(p.x, p.z) + 0.05 + ph * 0.8, p.z, 1, 0, '#ff9a3a', 1.0 * (1 - ph / 0.3));
        }
        return;
      }
      const u = m.t;
      const v = K.rig;
      const a = v.azimuth * DEG;
      const rx = Math.cos(a), rz = -Math.sin(a);
      // the ghost anvil over the dent: the great anvil's spirit, an outline of pale gold dots and a sparse body, faded
      // in and out, its dots shimmering
      const gk = bump(0.55, 0.95, 2.3, 3.4, u);
      if (gk > 0) {
        const bob = 0.05 * Math.sin(u * 2.4);
        const S = 2.1;
        const base = headC.y + 0.25 + bob;
        const ox0 = -0.07;
        outline.forEach(([ox, oy], i) => {
          if (rnd(i, Math.floor(u * 10), 83) > 0.9) return;
          fx.spark(headC.x + rx * (ox + ox0) * S, base + oy * S, headC.z + rz * (ox + ox0) * S, 1, 0, i % 5 === 0 ? '#fff8e4' : '#ffe2a2', 0.8 * gk);
        });
        fill.forEach(([ox, oy], i) => {
          if (rnd(i, Math.floor(u * 7), 87) > 0.7) return;
          fx.spark(headC.x + rx * (ox + ox0) * S, base + oy * S, headC.z + rz * (ox + ox0) * S, 1, 0, '#c88a4a', 0.35 * gk);
        });
        // the ghost hammer: held high over the horn, then swung down onto the face
        const swing = ease((u - 0.7) / (STRIKE - 0.7));
        const ang = 2.3 * (1 - swing) + 0.1;
        const hx0 = 0.75, hy0 = 1.15; // the hand, up and to the right of the face (anvil units)
        const ca = Math.cos(ang), sa = Math.sin(ang);
        HAMMER.forEach(([hx, hy, head], i) => {
          // turned about the hand: at ang 0 the haft points down to the left onto the face
          const lx = hx0 + (hx * ca - hy * sa) * 1.0 - 0.0, ly = hy0 + (hx * sa + hy * ca);
          const x = (lx - 0.55 + ox0) * S * 0.62, y = (ly - 0.05) * S * 0.62;
          fx.spark(headC.x + rx * x, base + y, headC.z + rz * x, head ? 2 : 1, 0, head ? '#fff4d4' : '#ffd890', (head ? 0.9 : 0.7) * gk * (u < STRIKE + 0.8 ? 1 : 0.6));
        });
      }
      // the strike: a white flash of sparks off the face
      if (u > STRIKE && u < STRIKE + 0.7) {
        const f = (u - STRIKE) / 0.7;
        for (let i = 0; i < 16; i++) {
          const ang = rnd(i, 1, 84) * TAU;
          const vv = 1.2 + 1.5 * rnd(i, 2, 84);
          fx.spark(headC.x + Math.cos(ang) * vv * f, headC.y + 1.2 + (1.8 * rnd(i, 3, 84)) * f - 2.5 * f * f, headC.z + Math.sin(ang) * vv * f, f < 0.3 ? 2 : 1, f < 0.3 ? 2 : 0, f < 0.4 ? '#ffffff' : '#ffd070', 1.3 * (1 - f));
        }
      }
      // the rings: out across the ground, three of them, each wider and fainter
      ECHO.forEach((e0, i) => {
        const age = u - e0;
        const life = 1.6 + i * 0.4;
        if (age < 0 || age > life) return;
        const f = age / life;
        const R = (5 + i * 3) * easeOut(f) + 0.4;
        const n = Math.min(160, Math.round((TAU * R) / 0.42));
        const kk = (1 - f) * (1.3 - i * 0.3);
        for (let j = 0; j < n; j++) {
          const ang = (j / n) * TAU + i * 0.13;
          const x = center.x + Math.cos(ang) * R, z = center.z + Math.sin(ang) * R;
          if (rnd(j, i, 85) > 0.85) continue;
          fx.spark(x, L.height(x, z) + 0.08, z, 1, 0, f < 0.35 ? '#fff0c8' : '#ffc46a', kk);
        }
      });
    },
    restore() {},
    reset() {
      m.stop();
    },
  };
}

// ======================================================================================================
// 10. The golden ember: in the Fire blizzard only, now and then one golden spark drifts against the wind near the
// smith. Step into it and his ember pot glows gold for a minute.

export function goldenEmber(K) {
  const { L, fx, env, world } = K;
  const st = { e: null, cool: 14, storm: 0, caught: -99 };
  const m = Moment(3.2);
  const tmp = new V3(), tmp2 = new V3();
  const wind = (out) => {
    const w = K.modules.sky?.wind?.dir;
    if (w) out.set(w.x, 0, w.z);
    else out.set(env.wind?.x ?? 0.7, 0, env.wind?.y ?? 0.7);
    if (out.lengthSq() < 1e-6) out.set(0.7, 0, 0.7);
    return out.normalize();
  };
  const potOf = (s, out) => {
    const p = s?.potPos;
    if (p && Number.isFinite(p.x) && (p.x || p.z)) return out.copy(p);
    return out.set(s.pos.x, s.pos.y + 0.55, s.pos.z);
  };
  /** an ember: { x, y, z, born, seed, scripted } drifting upwind */
  function spawn(s, near = false) {
    const w = wind(tmp);
    const side = (rnd(Math.floor(K.t), 1, 91) - 0.5) * (near ? 0.4 : 3);
    const d = near ? 4.2 : 7.5;
    const x = s.pos.x + w.x * d - w.z * side, z = s.pos.z + w.z * d + w.x * side;
    st.e = { x, z, y: K.ground(x, z) + (near ? 0.55 : 1.4), born: K.t, seed: Math.floor(K.t * 7) % 97, near };
    K.emit('golden', 'glint', st.e);
  }
  function catchIt(s) {
    const e = st.e;
    st.e = null;
    st.caught = K.t;
    st.at = { x: e.x, y: e.y, z: e.z };
    m.start();
    s?.setPot?.('gold', 60);
    K.emit('golden', 'catch', st.at);
    K.found('golden');
  }

  return {
    n: 10,
    id: 'golden',
    name: 'the golden ember',
    hint: 'In the fire blizzard one little spark doesn\'t follow the wind. Catch it.',
    where: 'anywhere, near the smith, in the Fire blizzard',
    how: 'In the Fire blizzard, watch for a single golden spark drifting against the wind near the smith, and walk into it: the ember pot glows gold for a minute.',
    get anchor() {
      const s = K.smith;
      return s ? s.pos : null;
    },
    get stand() {
      const s = K.smith;
      return s ? { x: s.pos.x, z: s.pos.z } : null;
    },
    setup: { weather: 'storm', hour: 21 },
    free: false,
    m,
    play() {
      const s = K.smith;
      if (!s) return;
      spawn(s, true);
      st.e.scripted = true;
    },
    at(t) {
      const s = K.smith;
      if (!s) return;
      m.hold(Math.max(0, t - 2));
      if (t < 2) {
        // drifting in towards his pot
        const w = wind(tmp);
        const pot = potOf(s, tmp2);
        const f = t / 2;
        st.e = { x: pot.x + w.x * 2.6 * (1 - f), z: pot.z + w.z * 2.6 * (1 - f), y: pot.y + 0.4 * (1 - f) + 0.1 * Math.sin(t * 5), born: K.t - t, seed: 3, near: true, held: true };
        m.stop();
      } else {
        st.e = null;
        st.at = potOf(s, new V3());
        st.caught = K.t - (t - 2);
        s.setPot?.('gold', 60);
      }
    },
    release() {
      m.stop();
      if (st.e?.held) st.e = null;
    },
    update(dt) {
      m.step(dt);
      const s = K.actor || (st.e?.scripted ? K.smith : null);
      const blizz = (env.weather === 'storm' ? 1 : 0) * K.stormy();
      st.storm = blizz > 0.6 ? st.storm + dt : 0;
      const e = st.e;
      if (e && !e.held) {
        const w = wind(tmp);
        const age = K.t - e.born;
        // against the wind, slowly, weaving and bobbing
        const sp = e.near ? 0.9 : 0.55;
        e.x -= w.x * sp * dt + w.z * Math.cos(age * 1.7 + e.seed) * 0.35 * dt;
        e.z -= w.z * sp * dt - w.x * Math.cos(age * 1.7 + e.seed) * 0.35 * dt;
        const gy = K.ground(e.x, e.z);
        e.y += ((gy + 0.75 + 0.35 * Math.sin(age * 1.3 + e.seed)) - e.y) * Math.min(1, dt * 1.5);
        if (e.near && s && age > 0.6) {
          // a scripted one drifts in to his pot (as if he stepped into it)
          const pot = potOf(s, tmp2);
          const k = Math.min(1, dt * 0.9 * Math.min(1, (age - 0.6) / 1.2));
          e.x += (pot.x - e.x) * k;
          e.z += (pot.z - e.z) * k;
          e.y += (pot.y + 0.1 - e.y) * k;
        }
        if (s) {
          const pot = potOf(s, tmp2);
          const dPot = Math.hypot(pot.x - e.x, pot.z - e.z, (pot.y - e.y) * 0.5);
          const dBody = Math.hypot(s.pos.x - e.x, s.pos.z - e.z);
          if (dPot < 0.6 || (dBody < 0.45 && e.y < s.pos.y + 1.6)) catchIt(K.smith);
          else if (dBody > 16 || age > 45 || (!e.scripted && blizz < 0.3)) {
            st.e = null;
            st.cool = 20;
          }
        } else if (age > 45) st.e = null;
      }
      if (!st.e) st.cool -= dt;
      // a new one now and then while the blizzard blows and you play the smith
      if (!st.e && s && st.storm > 10 && st.cool <= 0) {
        st.cool = 25;
        spawn(s, false);
      }
    },
    draw(t) {
      const e = st.e;
      if (e && K.inView(e.x, e.z, 2)) {
        // the ember: a bright gold sparkle with a white heart, a tail of gold motes behind it (downwind)
        const w = wind(tmp);
        const tw = Math.sin(t * 14 + e.seed) > 0;
        fx.spark(e.x, e.y, e.z, tw ? 7 : 5, 2, '#ffe680', 2.0);
        fx.spark(e.x, e.y, e.z, 2, 0, '#fffbe6', 2.4);
        // a tail of gold motes behind it (downwind: it flies into the wind)
        for (let i = 1; i <= 9; i++) {
          const k = i * 0.12;
          fx.spark(e.x + w.x * k + Math.sin(t * 3 + i) * 0.04, e.y - 0.015 * i + Math.sin(t * 5 + i) * 0.04, e.z + w.z * k, i < 3 ? 2 : 1, 0, i < 4 ? '#ffe070' : '#f0b030', 1.7 * (1 - i / 10));
        }
      }
      // caught: a ring of gold sparkles bursts round the pot
      if (m.on) {
        const u = m.t;
        const s = K.smith;
        if (!s) return;
        const p = potOf(s, tmp2);
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * TAU;
          const age = u - (i % 3) * 0.08;
          if (age < 0 || age > 1.4) continue;
          const f = age / 1.4;
          const r = 0.15 + 0.9 * easeOut(f);
          fx.spark(p.x + Math.cos(ang) * r, p.y + 0.1 + 0.5 * f + Math.sin(ang * 2) * 0.1, p.z + Math.sin(ang) * r, i % 2 ? 1 : 2, i % 2 ? 0 : 2, f < 0.4 ? '#fff6c0' : '#ffd040', 1.8 * (1 - f));
        }
      }
    },
    restore() {},
    reset() {
      m.stop();
      st.e = null;
    },
  };
}

// ======================================================================================================
// 11. The midnight smoke ring: at midnight (00:00 to 00:15) the vent puffs one perfect smoke ring that floats up over
// the crater; having it on screen counts.

export function smokeRing(K) {
  const { L, fx, env } = K;
  const V = L.VENT || { x: -33.7, z: -44.7, top: 39.4, throatY: 36.6 };
  const vent = new V3(V.x, V.top, V.z);
  // The ring is drawn here: a pale torus of soft puffs (the sky's own ring puff melted into the plume's dark heaps and
  // did not read as a ring; useSky turns it back on). It leaves the throat, rises faster than the plume and drifts a
  // little upwind of it, widening, so it floats clear of the smoke, lit warm from below at night.
  const st = { night: false, seen: 0, t0: -99, useSky: false, wx: 0.7, wz: 0.7 };
  const LIFE = 24;
  const m = Moment(LIFE);
  const tmp = new V3();
  function puff() {
    st.seen = 0;
    st.t0 = K.t;
    const w = K.modules.sky?.wind?.dir;
    const wx = w ? w.x : env.wind?.x ?? 0.7, wz = w ? w.z : env.wind?.y ?? 0.7;
    const l = Math.hypot(wx, wz) || 1;
    st.wx = wx / l;
    st.wz = wz / l;
    if (st.useSky) K.modules.sky?.smokeRing?.();
    m.start();
    K.emit('smokering', 'puff', vent);
  }
  /** the ring's centre and radius at age a */
  function ringAt(a, out) {
    const up = 1.3 * a - 0.012 * a * a; // slows as it climbs
    const drift = -0.18 * a; // a little upwind of the bent plume
    out.set(V.x + st.wx * drift, V.top + 0.6 + up, V.z + st.wz * drift);
    return 1.5 + 3.2 * (1 - Math.exp(-a / 7));
  }

  return {
    n: 11,
    id: 'smokering',
    name: 'the midnight smoke ring',
    hint: 'At midnight the volcano blows something perfect. Keep an eye on the vent.',
    where: 'over the Summit Vent, at midnight',
    how: 'Be where you can see the vent at midnight (00:00 to 00:15): it puffs one perfect smoke ring. Seeing it counts.',
    anchor: vent,
    stand: L.SITES.lookout ? { x: L.SITES.lookout.x, z: L.SITES.lookout.z } : { x: V.x + 3, z: V.z + 8 },
    free: false,
    // (the free camera, so the frame holds on the vent and the air over it)
    view: { ppu: 12, mix: 1, dy: 4, follow: false },
    setup: { hour: 23.98, weather: 'clear' },
    m,
    get useSky() {
      return st.useSky;
    },
    set useSky(v) {
      st.useSky = !!v;
    },
    play() {
      puff();
    },
    at(t) {
      st.seen = 0;
      m.hold(t);
      st.t0 = K.t - t;
      const w = K.modules.sky?.wind?.dir;
      const wx = w ? w.x : 0.7, wz = w ? w.z : 0.7;
      const l = Math.hypot(wx, wz) || 1;
      st.wx = wx / l;
      st.wz = wz / l;
    },
    release() {
      m.stop();
    },
    update(dt) {
      m.step(dt);
      const h = env.hour;
      const win = h >= 0 && h < 0.25;
      if (win && !st.night) {
        st.night = true;
        puff();
      }
      if (h > 1 && h < 23) st.night = false;
      // seeing it: half a second of the ring on screen while it is fresh
      if (m.on && !m.held) {
        const a = K.t - st.t0;
        ringAt(a, tmp);
        if (a > 1 && a < LIFE - 4 && K.onScreen(tmp, 0.95, 0.95)) st.seen += dt;
        if (st.seen > 0.5 && K.found('smokering')) K.emit('smokering', 'chime', tmp);
      }
    },
    draw() {
      if (!m.on) return;
      const a = m.held ? m.t : K.t - st.t0;
      if (a < 0 || a > LIFE) return;
      const c = ringAt(a, tmp);
      const R = c;
      // in: out of the throat over the first second; out: thinning over the last five
      const k = a < 1 ? a : a > LIFE - 5 ? (LIFE - a) / 5 : 1;
      const n = 30;
      const glowK = K.night();
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU + a * 0.12;
        // the tube of the torus: each puff a little round and full, the near side a shade lighter
        const x = tmp.x + Math.cos(ang) * R, z = tmp.z + Math.sin(ang) * R;
        const wob = 0.12 * Math.sin(ang * 3 + a * 0.7);
        const size = (1.35 + 0.75 * (1 - Math.exp(-a / 6))) * (1 + 0.15 * Math.sin(ang * 5 + 1));
        const near = 0.5 + 0.5 * Math.cos(ang - K.rig.azimuth * DEG - Math.PI / 2);
        const warm = glowK * 0.35 * (1 - Math.min(1, a / 12));
        fx.puff(x, tmp.y + wob, z, size, near > 0.6 ? 0 : 1, k * (a < 0.4 ? 0.5 : 1), (i * 0.37) % 1, warm);
        // the tube's underside: a smaller, darker puff a little lower (the ring has a body, not a line)
        if (i % 2 === 0) fx.puff(x * 0.96 + tmp.x * 0.04, tmp.y + wob - size * 0.22, z * 0.96 + tmp.z * 0.04, size * 0.7, 1, k * 0.85, (i * 0.53) % 1, warm * 1.4);
      }
    },
    restore() {},
    reset() {
      m.stop();
      st.night = false;
    },
  };
}

// ======================================================================================================
// 12. The lost lantern: the Old Smith's own small lantern, hung on a nail in the Old Mine behind the ore carts. E: it
// lights, the smith takes it down and hangs it on his ember pot's chain (a second little light for the rest of the
// game).

export async function lostLantern(K) {
  const { L, scene, fx, M } = K;
  const MN = L.MINE;
  if (!MN) return null;
  const D = { x: MN.dir[0], z: MN.dir[1] }; // out of the mine
  const SIDE = { x: -D.z, z: D.x };
  // the north wall (the one the default view looks at): lat < 0
  const LAT = -(MN.hw - 0.12);
  const H = 1.45; // the nail's height over the floor (the lantern hangs above the carts' rims)
  // the deepest spot on that wall the default view (az 45) can see into: rays from the lantern towards the camera
  // against what is built round it (terrain's ground, vault, hood and columns; the props' portal, timber sets and carts;
  // the Smelter). Since the open cut (MINE.open, Nov 24) that is just short of the portal, behind the parked carts.
  const camDir = new V3(Math.sin(45 * DEG) * Math.cos(30 * DEG), Math.sin(30 * DEG), Math.cos(45 * DEG) * Math.cos(30 * DEG));
  const P = (s, lat, y) => ({ x: MN.mouth.x - D.x * s + SIDE.x * lat, z: MN.mouth.z - D.z * s + SIDE.z * lat, y: MN.floorY + y });
  const blockers = [];
  for (const g of scene.children) {
    if (!/^(terrain:(top|mine|columns)|props|forges)/.test(g.name || '')) continue;
    g.traverse((o) => (o.isMesh || o.isInstancedMesh) && blockers.push(o));
  }
  scene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  ray.far = 40;
  const o3 = new V3();
  function seen(p) {
    o3.set(p.x, p.y, p.z).addScaledVector(camDir, 0.12);
    ray.set(o3, camDir);
    return ray.intersectObjects(blockers, false).length === 0;
  }
  const want = L.SITES.eggLantern;
  const depthOf = (q) => -((q.x - MN.mouth.x) * D.x + (q.z - MN.mouth.z) * D.z);
  const planS = want ? depthOf(want) : 7.6;
  // the open cut ends at the portal: keep it out in the cut (the roofed adit is dark rock from the view), behind the
  // parked carts where it can
  const open = MN.open ?? 0;
  const carts = (K.modules.props?.anchors?.cart?.parked || []).filter((c) => !c.tipped && Number.isFinite(c.x)).map(depthOf);
  const behind = carts.length ? Math.max(...carts) + 0.1 : 0;
  let sIn = open > 0 ? Math.min(planS, open - 0.28) : planS;
  const tR = performance.now();
  // ?lantern=deep keeps the plan's spot
  if (K.ctx.params?.get?.('lantern') === 'deep') sIn = planS;
  else if (blockers.length) {
    const ok = (sq) => seen(P(sq, LAT + 0.1, H + 0.05)) && seen(P(sq, LAT + 0.1, H - 0.4)) && seen(P(sq - 0.12, LAT + 0.1, H - 0.2));
    while (sIn > 0.6 && !ok(sIn)) sIn -= 0.1;
  } else sIn = Math.min(sIn, 2.0);
  const behindCarts = carts.length > 0 && sIn >= behind - 0.2;
  const rayMs = performance.now() - tR;
  const NAIL = P(sIn, LAT, H);
  // the wall's face there: the floor's edge rises steeply, so the lantern hangs a hand off it
  const wallYaw = Math.atan2(SIDE.x, SIDE.z); // facing across the tunnel (towards the south wall)

  // ---- the lantern: a little iron frame, four amber panes, a cap, a ring; and the nail ----
  const glass = ownMaterial({ ramp: 'feggs.glass', ramp2: 'feggs.glass', grain: 0.15, snow: 0, wet: 0, outline: 0.5, sunK: 0.3, speckle: 0, emissive: [1.4, 0.8, 0.3], emissiveDay: 0, emissiveNight: 0, glow: 0.9, eggId: 'lantern' }, false);
  function lanternParts(b) {
    // (origin at the ring's top: it hangs down from there)
    const I = M.iron;
    b.add(boxC(0.16, 0.03, 0.16), I, at(0, -0.29, 0), 0.02, 0);
    for (const [px, pz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.add(boxC(0.022, 0.17, 0.022), I, at(px * 0.068, -0.19, pz * 0.068), 0.04, 0);
    b.add(new THREE.ConeGeometry(0.11, 0.08, 4).rotateY(Math.PI / 4).translate(0, -0.07, 0), I, null, 0.06, 0);
    b.add(new THREE.TorusGeometry(0.03, 0.009, 4, 8), I, at(0, -0.02, 0), 0.06, 0);
    b.add(boxC(0.12, 0.16, 0.12), glass, at(0, -0.19, 0));
    b.add(ell(0.025, 0.03, 0.025, 0, -0.205, 0), M.brass, null, 0.2, 0);
  }
  const lb = new EBuilder();
  lanternParts(lb);
  const lantern = lb.make('eggs:lantern');
  const LS = 1.45; // toy scale: about 0.45 m with its ring
  lantern.scale.setScalar(LS);
  scene.add(lantern);
  const held = lantern.clone();
  held.name = 'eggs:lantern:held';
  held.matrixAutoUpdate = false;
  held.visible = false;
  scene.add(held);
  // the nail, a few dusty cobweb threads and a little shelf of rock under it
  const nb = new EBuilder();
  nb.add(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4).rotateX(Math.PI / 2).translate(0, 0, -0.06), M.iron, at(NAIL.x, NAIL.y + 0.02, NAIL.z, wallYaw), 0.1, 0);
  nb.add(blob(0.14, { detail: 1, lump: 0.3, seed: 9, squash: 0.45, flatBottom: 0.2 }), M.stone, at(NAIL.x - SIDE.x * 0.02, MN.floorY + 0.02, NAIL.z - SIDE.z * 0.02), 0.02, 0);
  const nail = nb.make('eggs:lantern:nail');
  scene.add(nail);
  K.clearAround(NAIL.x, NAIL.z, 0.7);
  const HANG = new V3(NAIL.x + SIDE.x * 0.1, NAIL.y + 0.02, NAIL.z + SIDE.z * 0.1);
  lantern.position.copy(HANG);
  lantern.rotation.y = wallYaw;
  const lampAt = new V3(HANG.x, HANG.y - 0.19 * LS, HANG.z);
  const light = K.light({ pos: lampAt.clone(), radius: 3.4, color: '#ffd27a', intensity: 0, flicker: 'lantern' });

  const st = { lit: 0, taken: false };
  const m = Moment(4.8);
  let smithRef = null;
  const hm = new THREE.Matrix4(), off = new THREE.Matrix4(), heldS = new THREE.Matrix4().makeScale(1.1, 1.1, 1.1);
  const item = {
    kind: 'lantern',
    draw(mm, hero) {
      const bi = hero?.bones?.held;
      const bb = bi !== undefined ? hero.rig.bones[bi] : null;
      off.makeTranslation(bb ? bb.bx : 0, bb ? bb.by - 0.02 : 0, bb ? bb.bz + 0.03 : 0);
      held.matrix.copy(mm).multiply(off).multiply(heldS);
      held.matrixWorldNeedsUpdate = true;
      held.visible = true;
    },
  };
  // he stands south of the carts, across from it (or in front of it with no carts)
  const stand = carts.length ? P(sIn - 0.15, 0.15, 0) : { x: NAIL.x + SIDE.x * 0.85 + D.x * 0.35, z: NAIL.z + SIDE.z * 0.85 + D.z * 0.35 };
  const stands = [P(sIn - 0.4, -0.1, 0), P(sIn + 0.1, 0.4, 0), P(Math.max(0.5, behind - 1.6), -0.9, 0)];
  const B = { spark: 0.25, light: 0.62, pick: 1.25, take: 1.8, done: 4.35 };
  const it = K.interact({ id: 'eggs.lantern', pos: [lampAt.x, MN.floorY + 0.8, lampAt.z], r: 0.95, label: 'Light the lantern', promptH: 1.0, when: () => !st.taken && !m.live(), onUse: (actor) => play(K.isSmith(actor) ? actor : null) });

  function play(smith) {
    m.start();
    smithRef = smith || smithNear(K, NAIL.x, NAIL.z, 3.5);
    if (smithRef) K.act('reach', {}, lampAt);
  }
  function setTaken(on) {
    st.taken = on;
    lantern.visible = !on && K.inView(NAIL.x, NAIL.z, 3);
  }
  const tmp = new V3();

  return {
    n: 12,
    id: 'lantern',
    name: "the Old Smith's lantern",
    hint: 'The Old Smith never went down the mine without her lantern. Look in the Old Mine, behind the carts.',
    where: `the Old Mine's open cut, on a nail on the north wall ${sIn.toFixed(1)} m in from the mouth${behindCarts ? ', behind the parked carts' : ''}`,
    how: 'Walk into the Old Mine and press E at the little lantern on its nail: it lights, and the smith hangs it on his ember pot\'s chain.',
    anchor: lampAt,
    stand,
    stands,
    standY: MN.floorY,
    behindCarts,
    root: nail,
    roots: [lantern],
    m,
    depth: sIn,
    rayMs,
    play,
    at(t) {
      m.hold(t);
      smithRef = smithNear(K, NAIL.x, NAIL.z, 3.5);
      const s = smithRef;
      if (!s) return;
      s.face?.(lampAt.x, lampAt.z);
      s.setPot?.('lantern', t >= B.done ? true : false);
      if (t < 0.75) s.pose?.('reach', t / 0.75);
      else if (t >= B.pick && t < B.pick + 3.1) s.pose?.('pickup', (t - B.pick) / 3.1, { at: lampAt, item, keep: false });
      else s.release?.();
    },
    release() {
      m.stop();
    },
    cull() {
      const vis = K.inView(NAIL.x, NAIL.z, 3);
      nail.visible = vis;
      const u = m.on ? m.t : 99;
      lantern.visible = vis && !(st.taken || (m.on && smithRef && u >= B.take) || (m.on && !smithRef && u >= 1.4));
    },
    update(dt) {
      m.step(dt);
      const vis = K.inView(NAIL.x, NAIL.z, 3);
      nail.visible = vis;
      held.visible = false;
      const u = m.on ? m.t : 99;
      const taken = st.taken || (m.on && smithRef && u >= B.take) || (m.on && !smithRef && u >= 1.4);
      lantern.visible = vis && !taken;
      // lit from the spark on; burning on the wall until he takes it
      const lit = st.taken ? 0 : m.on ? ease((u - B.light) / 0.4) * (u < B.take || !smithRef ? 1 : 0) : st.lit;
      const fl = 0.85 + 0.15 * Math.sin(K.t * 23) * Math.sin(K.t * 7.1);
      // unlit, its dusty amber panes still catch a little of the lava's light, so it shows in the dark
      const dusty = taken ? 0 : 1 - lit;
      glass.uniforms.uEmissiveDay.value = 1.3 * lit * fl + 0.06 * dusty;
      glass.uniforms.uEmissiveNight.value = 0.5 * lit + 0.2 * dusty;
      light.on = vis && lit > 0.02;
      light.intensity = 2.4 * lit * fl;
      if (m.cross(B.light)) K.emit('lantern', 'light', lampAt);
      if (smithRef) {
        if (m.cross(B.pick)) K.act('pickup', { at: lampAt, item, keep: false }, lampAt);
        if (m.cross(B.done)) {
          smithRef.setPot?.('lantern', true);
          setTaken(true);
          K.emit('lantern', 'chime', lampAt);
          K.found('lantern');
        }
      } else if (m.cross(1.4)) {
        // no one to carry it: it hops onto the smith's chain wherever he is
        K.smith?.setPot?.('lantern', true);
        setTaken(true);
        K.emit('lantern', 'chime', lampAt);
        K.found('lantern');
      }
    },
    draw(t) {
      if (!nail.visible) return;
      const u = m.on ? m.t : -1;
      if (!m.on && !st.taken) {
        // waiting in the dark: a brass glint now and then, more often when the smith's pot is near
        const a = K.actor;
        const near = a && Math.hypot(a.pos.x - NAIL.x, a.pos.z - NAIL.z) < 6;
        const per = near ? 1.4 : 2.0, ph = t % per; // (EG1: a glint every 2 s)
        if (ph < 0.45) fx.spark(lampAt.x + 0.08, lampAt.y + 0.12, lampAt.z, ph < 0.2 ? 5 : 3, 2, '#ffe6a0', 1.5 * (1 - ph / 0.45));
        // dust motes in the dark round it
        for (let i = 0; i < 3; i++) {
          const ph2 = (t * 0.07 + i / 3) % 1;
          fx.drop(lampAt.x + Math.sin(t * 0.3 + i * 2) * 0.4, lampAt.y - 0.5 + ph2 * 1.2, lampAt.z + Math.cos(t * 0.25 + i) * 0.4, 1, 0, '#8a8070');
        }
        return;
      }
      if (!m.on) return;
      // a spark jumps from the ember pot into the lantern
      if (u > B.spark && u < B.light + 0.05) {
        const s = smithRef || K.smith;
        const from = s?.potMouth && (s.potMouth.x || s.potMouth.z) ? s.potMouth : new V3(lampAt.x + SIDE.x, lampAt.y - 0.3, lampAt.z + SIDE.z);
        const f = clamp((u - B.spark) / (B.light - B.spark));
        const x = from.x + (lampAt.x - from.x) * f, z = from.z + (lampAt.z - from.z) * f;
        const y = from.y + (lampAt.y - from.y) * f + 0.35 * Math.sin(f * Math.PI);
        fx.spark(x, y, z, 2, 2, '#ffe08a', 2);
        for (let i = 1; i < 4; i++) fx.spark(x - (lampAt.x - from.x) * 0.05 * i, y - 0.03 * i, z - (lampAt.z - from.z) * 0.05 * i, 1, 0, '#ff9a3a', 1.4 * (1 - i / 4));
      }
      // it catches: a puff of warm motes out of its panes
      if (u > B.light && u < B.light + 0.8) {
        const f = (u - B.light) / 0.8;
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * TAU;
          fx.spark(lampAt.x + Math.cos(ang) * 0.3 * f, lampAt.y + 0.05 + 0.3 * f, lampAt.z + Math.sin(ang) * 0.3 * f, 1, 0, '#ffd27a', 1.5 * (1 - f));
        }
      }
      // on his chain: a little ring of gold twinkles round the pot
      const done = smithRef ? B.done : 1.4;
      if (u > done && u < done + 1.0) {
        const s = K.smith;
        const p = s?.potPos && (s.potPos.x || s.potPos.z) ? s.potPos : null;
        if (p) {
          const f = (u - done) / 1.0;
          for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * TAU + f;
            fx.spark(p.x + Math.cos(ang) * (0.2 + 0.25 * f), p.y + 0.1 + 0.3 * f, p.z + Math.sin(ang) * (0.2 + 0.25 * f), i % 2 ? 1 : 2, i % 2 ? 0 : 2, '#ffe6a0', 1.6 * (1 - f));
          }
        }
      }
    },
    restore() {
      setTaken(true);
      K.smith?.setPot?.('lantern', true);
    },
    reset() {
      m.stop();
      setTaken(false);
      st.lit = 0;
      K.smith?.setPot?.('lantern', false);
    },
  };
}
