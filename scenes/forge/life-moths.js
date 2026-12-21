import * as THREE from 'three';
import { Dots, TAU, clamp, lerp, smooth, wob, lin, inView, glyph, viewAxes, makeView } from './life-kit.js';

// The ash moths (DESIGN.md section 4): a few dozen small grey moths. At dusk they flutter up out of the ash and make
// for the lights; all night they reel round every light in view in loose, erratic loops, bumping the glass now and
// then; at first light they drop back into the ash. The lights are the engine's own (engine.lights: every light that
// is on, in view and big enough, the smith's ember pot among them) plus any lamp anchors a module gives. A breath on
// the pot ('blow') draws the near ones in round it for a few seconds; a slam scatters them a moment. In the fire
// blizzard they stay down in the ash; in ember rain only half come out.
//
// Drawn as pixel sprites in one particle draw: a grey moth, paler and warmer the nearer it is to its light (it is
// lit by it), its wings open and shut fast (a three-pixel bar and a dot; a small moth shape close up).

const N = 64;
const PER = 6; // moths at most round one light
const MAXLIGHTS = 11;
const DARK = lin('#2f2a2d');
const GREY = lin('#7d746e');
const PALE = lin('#f2e6cf');
// 'o' is the body (the anchor), 'w' the wings (the lit part), 'b' more body
const KEYS = ['b', 'w'];
const G = (rows) => glyph(rows, KEYS, 'o');
const SPR = {
  // ppu under 10: one pixel; 10 to 20: a bar and a dot; 20 up: a little moth
  tiny: { open: G(['w']), shut: G(['w']) },
  small: { open: G(['wow']), shut: G(['w', 'o']) },
  large: { open: G(['ww.ww', 'wwoww', '.w.w.']), shut: G(['.w.', '.o.', '.b.']) },
};

export function buildMoths(K, places) {
  const { rng, cond, rig, smith } = K;
  const engine = K.ctx.engine;
  const dots = new Dots(K.scene, N * 8 + 360, { lit: 0, name: 'life:moths' });
  const view = makeView();
  const moths = Array.from({ length: N }, (_, i) => ({
    i,
    x: 0, y: -999, z: 0,
    pos: new THREE.Vector3(),
    L: null, // the light it reels round: { pos, radius, color, ... } (an engine light, or an anchor)
    state: 'down', // down | rise | orbit | drop
    t: 0, T: 1,
    from: null,
    a: rng.float(0, TAU), spin: rng.next() < 0.5 ? -1 : 1, r0: rng.float(0.28, 0.8), hy: rng.float(-0.25, 0.4),
    seed: rng.float(0, 80), flap: rng.float(0, TAU), flapHz: rng.float(11, 16),
    bump: 0, startle: 0, swirl: 0,
    // its own minutes either side of the night (hours): out from 18.3 + early, home by 5.4 - late
    early: rng.float(0, 0.9), late: rng.float(0, 0.6),
    shy: rng.next(), // in ember rain only the bolder half come out
    col: [0, 0, 0],
    body: [0, 0, 0],
  }));
  // lamp anchors from the modules, as light-like points (no colour: a warm default)
  const anchors = places.lamps.map((p) => ({ pos: new THREE.Vector3(p.x, p.y, p.z), radius: 3, color: lin('#ffb35c'), intensity: 1, on: true, anchor: true }));
  let lights = [];
  let lightT = 0;
  let pot = null; // the smith's pot light while a breath draws them (seconds left)
  let potT = 0;
  const _pp = new THREE.Vector3();
  const potLight = { pos: new THREE.Vector3(), radius: 4, color: lin('#ffb35c'), intensity: 1.5, on: true, pot: true };

  const outFor = (m) => {
    const h = cond.hour;
    const a = 18.3 + m.early, b = 5.4 - m.late;
    const night = h >= a || h < b;
    if (!night) return false;
    if (cond.blizzard > 0.45) return false;
    if (cond.embers > 0.5 && m.shy > 0.5) return false;
    return true;
  };

  /** the lights in view this moment, best first (near the view's middle, bright, warm) */
  function gather() {
    const list = [];
    const tx = rig.target.x, tz = rig.target.z;
    for (const l of engine.lights) {
      if (l.on === false || !(l.intensity > 0.25) || !(l.radius >= 1.2) || l.noMoths) continue;
      const p = l.pos;
      if (!inView(rig, p.x, p.z, 1)) continue;
      // (the big lava and forge glow lights sit low and wide: moths keep to lamps, windows and the pot)
      if (l.radius > 9) continue;
      list.push({ l, d: Math.hypot(p.x - tx, p.z - tz) - (l.priority === 2 ? 6 : 0) });
    }
    for (const l of anchors) if (inView(rig, l.pos.x, l.pos.z, 1)) list.push({ l, d: Math.hypot(l.pos.x - tx, l.pos.z - tz) + 2 });
    list.sort((a, b) => a.d - b.d);
    // anchors right by an engine light are the same lamp
    const out = [];
    for (const { l } of list) {
      if (out.length >= MAXLIGHTS) break;
      if (out.some((o) => o.pos.distanceToSquared(l.pos) < 0.8)) continue;
      out.push(l);
    }
    return out;
  }

  function count(l) {
    let n = 0;
    for (const m of moths) if (m.L === l && m.state !== 'down') n++;
    return n;
  }
  /** a ground spot to come up from (and drop back to): the ash a few metres from the light, round it */
  function groundBy(l, m, out) {
    const a = m.seed * 2.3;
    const r = 2.5 + (m.seed % 1.5);
    out.x = l.pos.x + Math.cos(a) * r;
    out.z = l.pos.z + Math.sin(a) * r;
    out.y = K.world.heightAt(out.x, out.z) + 0.05;
    return out;
  }
  function orbitAt(m, time, out) {
    const l = m.L;
    const c = l.pos;
    const near = m.swirl > 0 ? 0.55 : 1;
    const r = (m.r0 * near * (1 + 0.35 * wob(time * 0.9, m.seed)) + m.startle * 1.8) * (1 - 0.75 * smooth(m.bump));
    out.x = c.x + Math.cos(m.a) * r;
    out.z = c.z + Math.sin(m.a) * r;
    out.y = c.y + (m.hy + Math.sin(time * 1.7 + m.seed) * 0.28 + wob(time * 1.3, m.seed + 5) * 0.18) * near + m.startle * 0.6;
    // never into the ground under a low light
    const g = K.world.heightAt(out.x, out.z) + 0.2;
    if (out.y < g) out.y = g;
    return out;
  }

  const _g = {}, _o = {};
  function assign(m, l, instant, time) {
    m.L = l;
    if (instant) {
      m.state = 'orbit';
      orbitAt(m, time, _o);
      m.x = _o.x;
      m.y = _o.y;
      m.z = _o.z;
      return;
    }
    // up out of the ash beside it, in a fluttering climb
    groundBy(l, m, _g);
    m.from = { x: _g.x, y: _g.y, z: _g.z };
    m.x = _g.x;
    m.y = _g.y;
    m.z = _g.z;
    m.state = 'rise';
    m.t = 0;
    m.T = rng.float(2.2, 3.6);
  }

  smith.on((ev) => {
    if (ev.type === 'blow') {
      potT = 6;
      smith.potPos(potLight.pos);
      pot = potLight;
      // the near ones come in round the pot; at night, with too few about, more come up out of the ash round him
      let n = 0;
      for (const m of moths) {
        if (m.state === 'down' || !m.L) continue;
        if (m.L.pos.distanceTo(potLight.pos) < 10 && n < 9) {
          m.L = potLight;
          m.swirl = 6;
          m.state = 'orbit';
          n++;
        }
      }
      for (const m of moths) {
        if (n >= 7) break;
        if (m.state !== 'down' || !outFor(m)) continue;
        assign(m, potLight, false, time);
        m.T = rng.float(1.0, 1.8);
        m.swirl = 6;
        n++;
      }
    } else if (ev.type === 'slam') {
      for (const m of moths) if (m.state !== 'down' && Math.hypot(m.x - ev.x, m.z - ev.z) < 11) m.startle = 1;
    }
  });

  // ---- the ash fields (the plan's ashMothFields, out on the slopes): at dusk the moths come up out of the ash there,
  // nine to a field, and reel low over it in the last light; as night comes on they settle back into it (the ones
  // at the lamps are the town's). Only a field in view is posed; all from the clock, so a capture repeats.
  const FIELD_N = 9;
  const FIELD = { a: 17.8, b: 20.7 }; // hours
  const FIELD_COL = lin('#a89e92'), FIELD_BODY = lin('#544c47');
  const fields = (places.mothFields || []).map((f, i) => ({
    x: f.x, z: f.z, y: f.y ?? K.world.heightAt(f.x, f.z), i,
    moths: Array.from({ length: FIELD_N }, () => ({
      a: rng.float(0, TAU), r: rng.float(0.5, 3.4), h: rng.float(0.25, 1.5), sp: rng.float(0.9, 1.9) * (rng.next() < 0.5 ? -1 : 1),
      early: rng.float(0, 0.6), late: rng.float(0, 0.5), seed: rng.float(0, 50), flapHz: rng.float(10, 15), shy: rng.next(),
      x: 0, y: 0, z: 0, k: 0,
    })),
  }));
  function fieldUpdate(time) {
    const h = cond.hour;
    for (const f of fields) {
      if (!inView(rig, f.x, f.z, 6)) continue;
      for (const m of f.moths) {
        // up out of the ash over a quarter hour from its own minute; back down by the end of the evening
        const up = clamp((h - (FIELD.a + m.early)) / 0.25), down = clamp((FIELD.b - m.late - h) / 0.3);
        let k = h >= FIELD.a && h < FIELD.b + 0.5 ? Math.min(up, down) : 0;
        if (cond.blizzard > 0.45 || (cond.embers > 0.5 && m.shy > 0.5)) k = 0;
        m.k = k;
        if (k <= 0.01) continue;
        const a = m.a + time * m.sp * 0.45 + wob(time * 0.5, m.seed) * 0.8;
        const r = m.r * (0.8 + 0.3 * wob(time * 0.3, m.seed + 2));
        m.x = f.x + Math.cos(a) * r;
        m.z = f.z + Math.sin(a) * r;
        m.y = K.world.heightAt(m.x, m.z) + 0.05 + smooth(k) * (m.h + Math.sin(time * 2.1 + m.seed) * 0.25 + wob(time * 1.1, m.seed + 4) * 0.2);
      }
    }
  }

  let time = 0;
  let snapNext = true;
  function update(dt) {
    time += dt;
    if (cond.jump) snapNext = true;
    fieldUpdate(time);
    lightT -= dt;
    if (potT > 0) {
      potT -= dt;
      smith.potPos(potLight.pos);
      if (potT <= 0) pot = null;
    }
    if (lightT < 0 || snapNext) {
      lightT = 0.5;
      const was = new Set(lights);
      lights = gather();
      if (pot && !lights.includes(pot)) lights.unshift(pot);
      // moths whose light left: free (dropped from view, they just go); fill each light up to PER
      for (const m of moths) if (m.L && m.L !== pot && !lights.includes(m.L)) {
        m.L = null;
        m.state = 'down';
      }
      for (const l of lights) {
        if (l === pot) continue;
        let n = count(l);
        const fresh = !was.has(l);
        for (const m of moths) {
          if (n >= PER) break;
          if (m.L || !outFor(m)) continue;
          // a light that came into view (a pan, a cut) has its moths there at once; at dusk they come up one by one
          assign(m, l, snapNext || fresh, time);
          n++;
        }
      }
      snapNext = false;
    }
    for (const m of moths) {
      m.t += dt;
      if (m.startle > 0) m.startle = Math.max(0, m.startle - dt * 0.8);
      if (m.swirl > 0) {
        m.swirl -= dt;
        if (m.swirl <= 0 && m.L === potLight) {
          m.L = null;
          m.state = 'down';
        }
      }
      if (m.state === 'down') {
        m.y = -999;
        continue;
      }
      if (!outFor(m) && m.state !== 'drop') {
        // home: down into the ash
        m.state = 'drop';
        m.from = { x: m.x, y: m.y, z: m.z };
        m.t = 0;
        m.T = rng.float(1.6, 2.6);
      }
      // the loop: fast and fitful, a bump against the light now and then
      const w = (2.4 + 1.6 * wob(time * 0.6, m.seed)) * (m.swirl > 0 ? 1.9 : 1);
      m.a += m.spin * w * dt;
      if (rng.next() < dt / 3.5) m.spin = -m.spin;
      if (m.bump > 0) m.bump = Math.max(0, m.bump - dt * 3);
      else if (rng.next() < dt / 2.8) m.bump = 1;
      if (m.state === 'rise') {
        orbitAt(m, time, _o);
        const u = clamp(m.t / m.T);
        const s = smooth(u);
        m.x = lerp(m.from.x, _o.x, s) + Math.sin(time * 5 + m.seed) * 0.15 * (1 - u);
        m.z = lerp(m.from.z, _o.z, s) + Math.cos(time * 4.3 + m.seed) * 0.15 * (1 - u);
        m.y = lerp(m.from.y, _o.y, Math.sqrt(u)) + Math.sin(time * 7 + m.seed) * 0.08;
        if (u >= 1) m.state = 'orbit';
      } else if (m.state === 'orbit') {
        orbitAt(m, time, _o);
        const k = Math.min(1, dt * (m.swirl > 0 ? 6 : 9));
        m.x += (_o.x - m.x) * k;
        m.y += (_o.y - m.y) * k;
        m.z += (_o.z - m.z) * k;
      } else if (m.state === 'drop') {
        const u = clamp(m.t / m.T);
        const gx = m.from.x + Math.cos(m.seed) * 2, gz = m.from.z + Math.sin(m.seed) * 2;
        const gy = K.world.heightAt(gx, gz);
        m.x = lerp(m.from.x, gx, u);
        m.z = lerp(m.from.z, gz, u);
        m.y = lerp(m.from.y, gy, u * u);
        if (u >= 1) {
          m.state = 'down';
          m.L = null;
        }
      }
      m.pos.set(m.x, m.y, m.z);
    }
  }

  function draw() {
    dots.begin();
    viewAxes(rig, view);
    const sz = rig.ppu < 10 ? 'tiny' : rig.ppu < 20 ? 'small' : 'large';
    const set = SPR[sz];
    const k = 1 / Math.max(1, rig.ppu);
    const r = view.right, u = view.up;
    for (const m of moths) {
      if (m.state === 'down' || !m.L) continue;
      // lit by its light: pale and warm right by it, grey further out, dark out in the night
      const d = Math.hypot(m.x - m.L.pos.x, m.y - m.L.pos.y, m.z - m.L.pos.z);
      const lit = clamp(1 - d / Math.max(2.2, (m.L.radius || 3) * 0.7));
      const c = m.L.color || PALE;
      const w = Math.sqrt(lit);
      for (let j = 0; j < 3; j++) {
        const pale = PALE[j] * 0.6 + Math.min(1.2, c[j]) * 0.4;
        m.col[j] = w > 0 ? lerp(GREY[j], pale, w) : GREY[j];
        if (lit <= 0) m.col[j] = lerp(DARK[j], GREY[j], 0.5);
      }
      // in front of the lamp's glass (between it and the view, within its glow on screen): a dark silhouette
      const ox = m.x - m.L.pos.x, oy = m.y - m.L.pos.y, oz = m.z - m.L.pos.z;
      const along = ox * view.fwd.x + oy * view.fwd.y + oz * view.fwd.z;
      const sx = ox - along * view.fwd.x, sy = oy - along * view.fwd.y, sz = oz - along * view.fwd.z;
      if (along < 0 && sx * sx + sy * sy + sz * sz < 0.22 * 0.22 && !m.L.pot) for (let j = 0; j < 3; j++) m.col[j] = DARK[j] * 0.7;
      const body = m.body;
      body[0] = m.col[0] * 0.62;
      body[1] = m.col[1] * 0.6;
      body[2] = m.col[2] * 0.6;
      const open = Math.sin(time * m.flapHz + m.flap) > -0.1;
      const pts = open ? set.open : set.shut;
      for (let i = 0; i < pts.length; i += 3) {
        const dx = pts[i] * k, dy = pts[i + 1] * k;
        // (a whisper of glow on the lit wings: the composite keeps a glowing pixel's brightness, so a moth in a
        // lamp's light stays a pale speck after dark instead of sinking into the night grade)
        dots.add(m.x + r.x * dx + u.x * dy, m.y + r.y * dx + u.y * dy, m.z + r.z * dx + u.z * dy, 1, 0, pts[i + 2] === 0 ? body : m.col, pts[i + 2] === 0 ? 0 : 0.12 * w);
      }
    }
    // the fields' moths at dusk: a pale grey against the dark ash
    for (const f of fields) {
      if (!inView(rig, f.x, f.z, 6)) continue;
      for (const m of f.moths) {
        if (m.k <= 0.01) continue;
        const open = Math.sin(time * m.flapHz + m.seed) > -0.1;
        const pts = open ? set.open : set.shut;
        for (let i = 0; i < pts.length; i += 3) {
          const dx = pts[i] * k, dy = pts[i + 1] * k;
          dots.add(m.x + r.x * dx + u.x * dy, m.y + r.y * dx + u.y * dy, m.z + r.z * dx + u.z * dy, 1, 0, pts[i + 2] === 0 ? FIELD_BODY : FIELD_COL, 0);
        }
      }
    }
    dots.end();
  }

  return {
    update,
    draw,
    list: moths,
    get lights() {
      return lights;
    },
    /** draw the moths in round a point (a light-like { x, y, z } for `for` seconds, 6): a capture of the blow */
    swirl(x, y, z, o = {}) {
      potLight.pos.set(x, y, z);
      pot = potLight;
      potT = o.for ?? 6;
      let n = 0;
      for (const m of moths) {
        if (n >= (o.n ?? 9)) break;
        if (m.state === 'down' && !o.all) continue;
        m.L = potLight;
        m.swirl = potT;
        if (m.state === 'down') assign(m, potLight, true, time);
        m.state = 'orbit';
        n++;
      }
      return n;
    },
    /** how many are out now (at the lamps; `fieldsOut`: over the ash fields at dusk) */
    get out() {
      return moths.filter((m) => m.state !== 'down').length;
    },
    get fieldsOut() {
      return fields.reduce((n, f) => n + f.moths.filter((m) => m.k > 0.01).length, 0);
    },
    fields,
    creatures: () => moths.filter((m) => m.state !== 'down').map((m) => ({ id: `moth${m.i}`, kind: 'moth', pos: m.pos, state: m.state })),
  };
}
