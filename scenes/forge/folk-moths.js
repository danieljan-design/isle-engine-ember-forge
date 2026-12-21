import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { TAU, clamp, lerp, sstep, Dots, lin, inView, hash1 } from './folk-kit.js';

// Lantern moths (DESIGN.md section 4): a swarm of soft moths whose bodies glow amber. Asleep in the guildhall's eaves
// (a cluster of dim, slowly breathing glows, wings folded) until forge 4 is lit; then they wake one by one, flutter
// out in a spiral and fly the Lantern Row, settling into its iron lamps, three or four to a lamp, to light them (a
// real light comes on in each lamp as its moths arrive; world event 'lamps' { i, on } for the props' glass). By night
// a few leave the lamps to trail the smith's ember pot, circling it. In the fire blizzard they shelter in the lamps.
//
// Pixel sprites: a glowing body dot and two pale wing pixels that flap (bigger sprites close up). One draw for the
// glows, one for the wings.

const N = 24;
const TRAIL = 6;
const BODY = [lin('#ffcf6a'), lin('#ffe2a0'), lin('#f0a03a')];
const WING = [lin('#e6d2a8'), lin('#cdb68e'), lin('#f4e6c4')];

export function buildMoths(K, places) {
  const { world, rig, cond, smith, engine } = { ...K, engine: K.ctx.engine };
  const glows = new Dots(K.scene, N * 3, { lit: 0, name: 'folk:moths:glow' });
  const wings = new Dots(K.scene, N * 8, { lit: 1, name: 'folk:moths:wings' });
  const eaves = places.eaves.length ? places.eaves : [{ x: 0, y: 4, z: 0 }];
  const lamps = places.lamps;
  // one light per lamp, off until its moths arrive (night lights: they pool on the street after dark)
  const lights = lamps.map((l, i) => engine.addLight({ pos: new THREE.Vector3(l.x, l.y, l.z), radius: 3.6, color: '#ffbe62', intensity: 0, flicker: 'moth', night: true, on: false, seed: 300 + i }));
  const lampK = lamps.map(() => 0); // how lit each lamp is (moths in it, eased)
  const M = [];
  for (let i = 0; i < N; i++) {
    const rng = new Rng(7300 + i * 13);
    const home = eaves[i % eaves.length];
    const hx = home.x + rng.float(-0.35, 0.35), hy = home.y + rng.float(-0.15, 0.05), hz = home.z + rng.float(-0.35, 0.35);
    M.push({
      i, rng, home: { x: hx, y: hy, z: hz },
      lamp: lamps.length ? i % lamps.length : -1,
      trail: i < TRAIL,
      x: hx, y: hy, z: hz, vx: 0, vy: 0, vz: 0,
      state: 'sleep', t: 0, wakeAt: 0, glow: 0.25, flap: rng.float(0, TAU), seed: rng.float(0, 100),
    });
  }
  const st = { awake: false, t: 0, finale: null };
  const tmp = new THREE.Vector3();

  function lampSpot(m, out) {
    const l = lamps[m.lamp];
    // on and round the lamp's head (a lamp's glass is solid to the renderer, so they sit on it, not in it): a slow
    // close flutter round its sides, now and then one settling on its cap
    const k = m.i % 4;
    const a = K.time * (0.5 + k * 0.12) + m.seed;
    const r = 0.27 + 0.05 * Math.sin(K.time * 1.9 + m.seed);
    out.set(l.x + Math.cos(a) * r, l.y + (k === 3 ? 0.3 : -0.05 + 0.14 * Math.sin(a * 1.6 + k)), l.z + Math.sin(a) * r);
    if (k === 3) out.set(l.x + Math.cos(m.seed) * 0.08, l.y + 0.3, l.z + Math.sin(m.seed) * 0.08);
    return out;
  }
  function trailSpot(m, out) {
    const p = smith.pot;
    const k = m.i % TRAIL;
    const a = K.time * (0.9 + k * 0.13) + (k / TRAIL) * TAU;
    const r = 0.55 + 0.25 * Math.sin(K.time * 0.7 + k);
    out.set(p.x + Math.cos(a) * r, p.y + 0.35 + 0.25 * Math.sin(K.time * 1.3 + k * 1.7), p.z + Math.sin(a) * r);
    return out;
  }
  function wakeAll(moment = true) {
    st.awake = true;
    st.t = 0;
    M.forEach((m, k) => {
      m.state = moment ? 'stir' : 'lamp';
      m.wakeAt = moment ? 0.3 + k * 0.22 : 0;
      if (!moment && m.lamp >= 0) {
        lampSpot(m, tmp);
        m.x = tmp.x;
        m.y = tmp.y;
        m.z = tmp.z;
        m.glow = 1;
      }
    });
    if (!moment) lampK.fill(1);
  }
  function sleepAll() {
    st.awake = false;
    lampK.fill(0);
    for (const m of M) {
      m.state = 'sleep';
      m.x = m.home.x;
      m.y = m.home.y;
      m.z = m.home.z;
      m.vx = m.vy = m.vz = 0;
      m.glow = 0.25;
    }
  }

  /** steer towards (tx, ty, tz) with a flutter; k how eager */
  function steer(m, tx, ty, tz, dt, k = 1, maxV = 2.2) {
    const s = m.seed, t = K.time;
    const fx = Math.sin(t * 3.1 + s) * 0.9 + Math.sin(t * 7.3 + s * 2) * 0.4;
    const fy = Math.sin(t * 4.3 + s * 1.3) * 0.7;
    const fz = Math.cos(t * 2.7 + s) * 0.9 + Math.cos(t * 6.1 + s * 3) * 0.4;
    const ax = (tx - m.x) * 2.4 * k + fx, ay = (ty - m.y) * 2.4 * k + fy, az = (tz - m.z) * 2.4 * k + fz;
    m.vx = (m.vx + ax * dt) * (1 - 1.6 * dt);
    m.vy = (m.vy + ay * dt) * (1 - 1.6 * dt);
    m.vz = (m.vz + az * dt) * (1 - 1.6 * dt);
    const v = Math.hypot(m.vx, m.vy, m.vz);
    if (v > maxV) {
      m.vx *= maxV / v;
      m.vy *= maxV / v;
      m.vz *= maxV / v;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.z += m.vz * dt;
  }

  function update(dt) {
    st.t += dt;
    const shelter = cond.blizzard > 0.5;
    const night = cond.night || cond.between(19, 6.2);
    const counts = lamps.map(() => 0);
    for (const m of M) {
      m.t += dt;
      m.flap += dt * (m.state === 'sleep' ? 0 : 22 + (m.i % 4) * 3);
      if (m.state === 'sleep') {
        // asleep: a dim breathing glow in the eaves
        m.glow = 0.22 + 0.1 * Math.sin(K.time * 0.8 + m.seed);
        continue;
      }
      if (m.state === 'stir') {
        if (st.t < m.wakeAt) continue;
        m.glow = Math.min(1, m.glow + dt * 1.5);
        if (m.glow >= 1) {
          m.state = 'out';
          m.t = 0;
          world.emit('moth', { what: 'wake', i: m.i, x: m.x, z: m.z, source: 'folk' });
        }
        continue;
      }
      if (m.state === 'out') {
        // a spiral out and up from the eaves, then off to its lamp
        const a = m.t * 3 + m.seed;
        steer(m, m.home.x + Math.cos(a) * (0.6 + m.t * 0.4), m.home.y + 0.4 + m.t * 0.3, m.home.z + Math.sin(a) * (0.6 + m.t * 0.4), dt, 1.2);
        if (m.t > 2.2) m.state = 'lamp';
        continue;
      }
      // awake: in the lamp, trailing the pot at night (the trail moths), sheltering in the lamp in the blizzard
      let goal = 'lamp';
      if (m.trail && night && smith.has && !shelter && st.finale === null) goal = 'trail';
      if (m.lamp < 0) goal = smith.has ? 'trail' : 'home';
      if (goal === 'trail') trailSpot(m, tmp);
      else if (goal === 'lamp') lampSpot(m, tmp);
      else tmp.set(m.home.x, m.home.y, m.home.z);
      const d = Math.hypot(tmp.x - m.x, tmp.y - m.y, tmp.z - m.z);
      steer(m, tmp.x, tmp.y, tmp.z, dt, d < 0.3 ? 2.2 : 1, goal === 'trail' ? 3.5 : 2.2);
      if (goal === 'lamp' && d < 0.35) counts[m.lamp]++;
      m.glow = 1;
    }
    // the lamps: lit as their moths arrive (two or more), the light eased
    for (let i = 0; i < lamps.length; i++) {
      const want = counts[i] >= 2 || (st.finale !== null && st.litBy && st.litBy[i]) ? 1 : 0;
      const was = lampK[i] > 0.5;
      lampK[i] += (want - lampK[i]) * Math.min(1, dt * 2);
      const on = lampK[i] > 0.5;
      if (on !== was) world.emit('lamps', { i: lamps[i].i ?? i, on, x: lamps[i].x, y: lamps[i].y, z: lamps[i].z, source: 'folk' });
      const L = lights[i];
      L.on = lampK[i] > 0.02;
      L.intensity = 4.4 * lampK[i];
    }
  }

  function draw() {
    glows.begin();
    wings.begin();
    const ppu = rig.ppu;
    const big = ppu >= 22;
    const k = 1 / Math.max(1, ppu);
    const R = rig.right, U = rig.up, F = rig.forward;
    for (const m of M) {
      if (!inView(rig, m.x, m.z, 2)) continue;
      // pull a little towards the camera (a lamp's glass or an eave never hides a moth on its near side)
      const px = m.x - F.x * 0.05, py = m.y - F.y * 0.05, pz = m.z - F.z * 0.05;
      const g = m.glow;
      glows.add(px, py, pz, big ? 2 : 1, 0, BODY[m.i % 3], 1.3 * g);
      if (m.state === 'sleep' || m.state === 'stir') continue;
      // wings: one pixel (two close up) each side, up or level on the beat
      const up = Math.sin(m.flap) > 0 ? 1 : 0;
      const wx = big ? 2 : 1.5, wy = up ? 1 : 0;
      for (const s of [1, -1]) {
        wings.add(px + (R.x * s * wx + U.x * wy) * k, py + (R.y * s * wx + U.y * wy) * k, pz + (R.z * s * wx + U.z * wy) * k, 1, 0, WING[(m.i + (s > 0 ? 0 : 1)) % 3]);
        if (big) wings.add(px + (R.x * s * (wx + 1) + U.x * (wy + up)) * k, py + (R.y * s * (wx + 1) + U.y * (wy + up)) * k, pz + (R.z * s * (wx + 1) + U.z * (wy + up)) * k, 1, 0, WING[2]);
      }
    }
    glows.end();
    wings.end();
  }

  sleepAll();
  const api = {
    list: M,
    st,
    lampK,
    lights,
    wake: () => wakeAll(true),
    /** every moth in its lamp now, the lamps lit (a still) */
    litNow: () => wakeAll(false),
    sleepAll,
    /** the finale: the lamps light in a wave along the row over [t0, t1] seconds (moths flying in), t the finale's time */
    finale(t, t0 = 4, t1 = 12) {
      st.finale = t;
      if (t === null) return;
      if (!st.awake) wakeAll(true);
      st.litBy = lamps.map((l, i) => t >= t0 + ((t1 - t0) * i) / Math.max(1, lamps.length - 1));
    },
  };
  return { api, update, draw };
}
