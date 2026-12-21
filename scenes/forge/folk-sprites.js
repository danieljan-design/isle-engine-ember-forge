import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { RAMP, TAU, clamp, lerp, sstep, angDiff, turnTo, headingTo, FolkBank, Dots, PoolShadows, lin, inView, hash1 } from './folk-kit.js';

// Soot sprites (DESIGN.md section 4): a dozen fuzzy balls of soot with two ember-orange eyes and no mouth, about a third
// of a metre, bouncy. Until the first forge burns they hide in chimneys, coal heaps and the cold forges, peeking out
// now and then (eyes over a chimney's rim, out of a coal heap's side). When a forge is lit they pop out (a burst of
// soot, a hop out in an arc, a bounce) and gather round the nearest lit forge, hopping about, warming themselves; up
// to five follow the smith in a bouncing line; the hammer slam makes them squeak (a jump straight up, puffed out,
// eyes wide); his blow on the ember pot draws them close; in the fire blizzard they huddle in a pile; in the finale
// they dance in a ring.
//
// Drawn as instanced parts (one InstancedMesh: a fuzzy body and six tufts round its rim each) and the eyes as glowing
// pixel dots (always at least two art pixels apart, so they read at play zoom).

const N = 12;
const R0 = 0.225; // body radius (look round 1: 0.45 m across, so a sprite reads at play zoom)
const LINE_MAX = 5;
const EYE = [lin('#ffb050'), lin('#ffd890'), lin('#f07a24'), lin('#a8441a')];
const FUZZ = [lin('#16121b'), lin('#1f1925'), lin('#2a2231'), lin('#120e16')];
// the halo on the lit (upper) side of the fuzz: a light soot grey, so a sprite reads on dark paving and dark rock
const HALO = [lin('#7c7386'), lin('#6a6174'), lin('#8a8194'), lin('#5c5466')];
const GAP = 0.8; // metres between sprites in the smith's line

export function buildSprites(K, places) {
  const { world, rig, cond, fx, smith } = K;
  const bank = new FolkBank(K.scene);
  const body = bank.ref('sprites', ['soot', 'ink'], 'fuzz', { cap: N * 7, opts: { grain: 0.3, speckle: 0.5, sunK: 0.5, skyK: 0.3, wrap: 0.3, outline: 0.62, lift: 0.04, lampK: 1.3, shadowRecv: 0.6 } });
  const eyes = new Dots(K.scene, N * 2 + 4, { lit: 0, name: 'folk:sprites:eyes' });
  // the fuzz: a ring of soot pixels round each silhouette, shimmering (they read as a soft ball, not a pebble)
  const fuzz = new Dots(K.scene, N * 18, { lit: 1, name: 'folk:sprites:fuzz' });
  const pools = new PoolShadows(K.ctx, N, { strength: 0.65, lean: 0.03 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const homes = places.spriteHomes.length ? places.spriteHomes : [{ x: 0, y: 0, z: 0, kind: 'coal', forge: 1 }];
  const forges = places.forges;
  const H = (x, z) => world.standHeight(x, z);

  // the tufts round each body (local offsets, unit radius), the same for all but turned per sprite
  const TUFTS = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    const y = [0.35, -0.2, 0.55, -0.05, 0.25, -0.3][i];
    TUFTS.push([Math.cos(a) * 0.78, y, Math.sin(a) * 0.78, 0.42 + 0.08 * (i % 3)]);
  }

  const S = [];
  for (let i = 0; i < N; i++) {
    const home = homes[i % homes.length];
    const rng = new Rng(4001 + i * 31);
    S.push({
      i, rng, home,
      x: home.x, z: home.z, y: home.y, h: rng.float(0, TAU),
      state: 'hidden', t: 0,
      // a hop in flight: from (fx, fy, fz) to (tx, ty, tz) over dur seconds, up to height hh
      hop: null,
      squash: 0, puff: 0, spin: 0, wide: 0,
      blinkT: rng.float(1, 4), blink: 0,
      peek: 0, peekT: rng.float(2, 9), peekDur: 0, look: 0,
      next: rng.float(0.5, 2), // seconds to the next idle move
      spot: null, // where it hangs about (a lit forge's ring)
      line: -1, // place in the smith's line (-1 none)
      scale: rng.float(0.9, 1.1),
      popDelay: 0, fromHome: false,
    });
  }

  // the smith's trail (for the line): points every 0.3 m, newest first
  const trail = [];
  let trailLen = 0;
  let lineOn = 0; // sprites in the line
  let joinCool = 0;

  const st = { awake: false, finale: null, huddle: 0, forcedHuddle: null };

  /** the nearest lit forge to (x, z) */
  function nearestLit(x, z) {
    let best = null, bd = Infinity;
    for (const f of forges) {
      if (!K.lit.has(f.id)) continue;
      const d = Math.hypot(f.x - x, f.z - z);
      if (d < bd) (bd = d), (best = f);
    }
    return best;
  }
  /**
   * a spot for sprite s round a forge: in a half ring round its anvil on the side away from the forge (where the warmth
   * spills out of the hearth and the smith works), 0.9 to 1.9 m out, pushed off any collider
   */
  const _mv = { x: 0, z: 0 };
  function gatherAt(f) {
    // at a real hearth's mouth (the forges module gives it): round its open side, out from the hearth; else round the
    // anvil, on the side away from the forge
    if (f.mouth && f.hearth) {
      const d = Math.hypot(f.mouth.x - f.hearth.x, f.mouth.z - f.hearth.z);
      const out = d > 0.05 ? headingTo(f.mouth.x - f.hearth.x, f.mouth.z - f.hearth.z) : headingTo(f.anvil.x - f.x, f.anvil.z - f.z);
      return { x: f.mouth.x + Math.sin(out) * 0.35, z: f.mouth.z + Math.cos(out) * 0.35, out };
    }
    const ax = f.anvil.x, az = f.anvil.z;
    return { x: ax, z: az, out: headingTo(ax - f.x, az - f.z) };
  }
  function spotAt(f, s) {
    const g = gatherAt(f);
    const a = g.out + (((s.i * 0.618) % 1) - 0.5) * 2.6;
    const r = 0.7 + ((s.i * 0.37) % 1) * 1.0;
    let x = g.x + Math.sin(a) * r, z = g.z + Math.cos(a) * r;
    // keep the anvil clear (the cat sleeps on it, the smith strikes it)
    const adx = x - f.anvil.x, adz = z - f.anvil.z, ad = Math.hypot(adx, adz);
    if (f.mouth && ad < 0.85) {
      const k = 0.85 / Math.max(ad, 0.05);
      x = f.anvil.x + (ad > 0.05 ? adx : Math.sin(a)) * k;
      z = f.anvil.z + (ad > 0.05 ? adz : Math.cos(a)) * k;
    }
    const o = world.move(x, z, x, z, 0.22, _mv);
    x = o.x;
    z = o.z;
    return { x, z, f, a };
  }
  function hopTo(s, tx, tz, hh = 0.35, speed = 1.6, ty = null) {
    const d = Math.hypot(tx - s.x, tz - s.z);
    const dur = clamp(0.28 + d / speed, 0.28, 1.4);
    s.hop = { fx: s.x, fy: s.y, fz: s.z, tx, tz, ty: ty ?? H(tx, tz), hh: hh + d * 0.08, t: 0, dur };
    s.h = d > 0.05 ? headingTo(tx - s.x, tz - s.z) : s.h;
  }
  const emit = (what, s, extra = {}) => world.emit('sprite', { what, i: s.i, x: s.x, z: s.z, source: 'folk', ...extra });

  /** pop out of hiding (forge lit): a burst of soot from the home, a hop out in an arc to its spot */
  function popOut(s, delay = 0) {
    s.state = 'pop';
    s.t = -delay;
    s.fromHome = true;
  }
  function wakeAll(forgeId) {
    const first = !st.awake;
    st.awake = true;
    let k = 0;
    for (const s of S) {
      if (s.state === 'hidden' || s.state === 'peek') {
        const near = s.home.forge === forgeId || first;
        if (near && inView(rig, s.home.x, s.home.z, 6)) popOut(s, 0.25 + k++ * 0.32);
        else {
          // out of view: simply out already, at its spot
          s.state = 'idle';
          s.spot = null;
          const f = nearestLit(s.home.x, s.home.z);
          if (f) {
            s.spot = spotAt(f, s);
            s.x = s.spot.x;
            s.z = s.spot.z;
            s.y = H(s.x, s.z);
          }
        }
      } else if (s.state === 'idle' && s.line < 0) {
        // a new forge nearer its home: it moves over (hops there over time)
        const f = nearestLit(s.home.x, s.home.z);
        if (f && (!s.spot || s.spot.f !== f)) s.spot = spotAt(f, s);
      }
    }
  }
  function hideAll() {
    st.awake = false;
    lineOn = 0;
    trail.length = 0;
    for (const s of S) {
      s.state = 'hidden';
      s.hop = null;
      s.line = -1;
      s.spot = null;
      s.x = s.home.x;
      s.z = s.home.z;
      s.y = s.home.y;
      s.peek = 0;
    }
  }

  // reactions to the smith
  smith.on((kind, d) => {
    if (!st.awake) {
      // a slam near a hiding place: the eyes pop up over the rim to look
      if (kind === 'slam') for (const s of S) if (Math.hypot(s.home.x - smith.pos.x, s.home.z - smith.pos.z) < 10) (s.peekT = 0.2 + s.i * 0.05), (s.peekDur = 0);
      return;
    }
    for (const s of S) {
      const dd = Math.hypot(s.x - smith.pos.x, s.z - smith.pos.z);
      if (kind === 'slam' && dd < 9 && (s.state === 'idle' || s.state === 'line')) {
        // the squeak: straight up, puffed out, eyes wide
        s.squeakT = 0.05 + (s.i % 4) * 0.07;
      } else if (kind === 'blow' && !(d && d.idle) && dd < 8 && (s.state === 'idle' || s.state === 'line')) {
        s.drawn = 3.5; // come close for a few seconds
      }
    }
  });

  /**
   * a trail straight back from the smith (sliding round whatever is in the way) and n sprites on it, in their places;
   * those already in the line keep theirs
   */
  function layTrail() {
    const back = smith.heading + Math.PI;
    trail.length = 0;
    let x = smith.pos.x, z = smith.pos.z;
    trail.push({ x, z });
    for (let j = 1; j < 40; j++) {
      const o = world.move(x, z, x + Math.sin(back) * 0.3, z + Math.cos(back) * 0.3, 0.2, _mv);
      x = o.x;
      z = o.z;
      trail.push({ x, z });
    }
    trailLen = trail.length;
  }
  function layLine(n) {
    renumber();
    layTrail();
    let k = lineOn;
    for (const s of S) {
      if (k >= n) break;
      if (s.state === 'line') continue;
      s.state = 'line';
      s.line = k++;
    }
    lineOn = k;
    for (const s of S) {
      if (s.state !== 'line') continue;
      s.hop = null;
      s.peek = 0;
      trailPoint(1.0 + s.line * GAP, _t);
      s.x = _t.x;
      s.z = _t.z;
      s.y = H(s.x, s.z);
      s.h = smith.heading;
      s.next = 0.2 + s.line * 0.07;
    }
  }

  function update(dt) {
    // he was moved (a teleport): the line comes with him, in its places behind him
    if (smith.jumped && lineOn > 0) layLine(lineOn);
    // the smith's trail
    if (smith.has) {
      const p = smith.pos;
      if (!trail.length || Math.hypot(trail[0].x - p.x, trail[0].z - p.z) > 0.3) {
        trail.unshift({ x: p.x, z: p.z });
        if (trail.length > 40) trail.pop();
      }
    }
    trailLen = trail.length;
    joinCool -= dt;
    st.huddle += ((st.forcedHuddle ?? (cond.blizzard > 0.5 ? 1 : 0)) - st.huddle) * Math.min(1, dt * 1.5);
    for (const s of S) step(s, dt);
  }

  function trailPoint(dist, out) {
    let acc = 0;
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (acc + d >= dist) {
        const t = (dist - acc) / (d || 1);
        out.x = lerp(a.x, b.x, t);
        out.z = lerp(a.z, b.z, t);
        return out;
      }
      acc += d;
    }
    const l = trail[trail.length - 1] || smith.pos;
    out.x = l.x;
    out.z = l.z;
    return out;
  }
  const _t = { x: 0, z: 0 };

  function step(s, dt) {
    s.t += dt;
    s.squash = Math.max(0, s.squash - dt * 4);
    s.puff = Math.max(0, s.puff - dt * 1.6);
    s.wide = Math.max(0, s.wide - dt);
    if (s.spin > 0 && st.finale === null) s.spin = Math.max(0, s.spin - dt * 1.8);
    s.blinkT -= dt;
    if (s.blinkT < 0) {
      s.blink = 0.13;
      s.blinkT = s.rng.float(1.8, 5);
    }
    s.blink = Math.max(0, s.blink - dt);
    if (s.drawn) s.drawn = Math.max(0, s.drawn - dt);
    // the hop in flight
    if (s.hop) {
      const hp = s.hop;
      hp.t += dt;
      const k = clamp(hp.t / hp.dur);
      s.x = lerp(hp.fx, hp.tx, k);
      s.z = lerp(hp.fz, hp.tz, k);
      s.y = lerp(hp.fy, hp.ty, k) + 4 * hp.hh * k * (1 - k);
      if (k >= 1) {
        s.hop = null;
        s.squash = 1;
        s.y = hp.ty;
        if (hp.big && inView(rig, s.x, s.z, 4)) fx.soot(s.x, s.y, s.z, 4, 0.15);
      }
    }
    // the squeak
    if (s.squeakT !== undefined && s.squeakT !== null) {
      s.squeakT -= dt;
      if (s.squeakT <= 0) {
        s.squeakT = null;
        if (!s.hop) {
          hopTo(s, s.x + Math.sin(s.h + Math.PI) * 0.15, s.z + Math.cos(s.h + Math.PI) * 0.15, 0.55, 1.0);
          s.hop.dur = 0.55;
        }
        s.puff = 1;
        s.wide = 1.2;
        emit('squeak', s);
      }
    }

    // the finale's ring dance overrides everything
    if (st.finale !== null) {
      danceAt(s, st.finale);
      return;
    }
    if (s.state === 'hidden' || s.state === 'peek') {
      s.x = s.home.x;
      s.z = s.home.z;
      // peeking: up over the rim (a chimney) or out of the heap (coal, a cold hearth) for a few seconds
      s.peekT -= dt;
      if (s.peekT < 0 && s.peekDur <= 0) {
        s.peekDur = s.rng.float(1.6, 3.4);
        s.state = 'peek';
        s.look = s.rng.float(-1, 1);
      }
      if (s.peekDur > 0) {
        s.peekDur -= dt;
        const into = s.peekDur;
        s.peek = Math.min(1, s.peek + dt * 3) * (into > 0.35 ? 1 : into / 0.35);
        s.look = Math.sin(s.t * 1.7 + s.i) * 0.9;
        if (s.peekDur <= 0) {
          s.state = 'hidden';
          s.peek = 0;
          s.peekT = s.rng.float(5, 14);
          if (smith.has && smith.dist(s.home.x, s.home.z) < 8) s.peekT *= 0.5;
        }
      }
      s.y = s.home.y;
      return;
    }
    if (s.state === 'pop') {
      if (s.t < 0) return;
      if (!s.hop && s.fromHome) {
        // out: a burst of soot from the home, then the hop to the spot
        s.fromHome = false;
        const f = nearestLit(s.home.x, s.home.z) || forges[0];
        s.spot = spotAt(f, s);
        if (inView(rig, s.home.x, s.home.z, 4)) {
          fx.soot(s.home.x, s.home.y + 0.1, s.home.z, 7, 0.18);
          fx.smoke(s.home.x, s.home.y + 0.1, s.home.z, 2, 0.7, null, K.COL.SOOT);
        }
        s.x = s.home.x;
        s.z = s.home.z;
        s.y = s.home.y;
        // a chimney: a big arc down to the ground; a heap or a hearth: a hop out
        const big = s.home.kind === 'chimney';
        const a = s.rng.float(0, TAU), r = big ? s.rng.float(1.6, 2.6) : s.rng.float(0.8, 1.4);
        const tx = big ? s.spot.x : s.home.x + Math.sin(a) * r, tz = big ? s.spot.z : s.home.z + Math.cos(a) * r;
        hopTo(s, tx, tz, big ? 1.2 : 0.7, big ? 2.6 : 1.8);
        s.hop.big = true;
        s.puff = 0.8;
        s.wide = 1;
        emit('pop', s);
        return;
      }
      if (!s.hop) {
        s.state = 'idle';
        s.next = s.rng.float(0.3, 1.0);
      }
      return;
    }
    if (s.state === 'idle' || s.state === 'line') think(s, dt);
  }

  function think(s, dt) {
    if (s.hop) return;
    s.next -= dt;
    const near = smith.has ? smith.dist(s.x, s.z) : Infinity;
    // the fire blizzard: huddle in a pile in the lee of their forge
    if (st.huddle > 0.5 && s.state !== 'line') {
      huddle(s, dt);
      return;
    }
    if (s.state === 'line') {
      // follow the smith's trail at our place in the line; leave when he has stood still a long while
      if (smith.still > 22 || !smith.has) {
        s.state = 'idle';
        s.line = -1;
        lineOn--;
        renumber();
        return;
      }
      trailPoint(1.0 + s.line * GAP, _t);
      const d = Math.hypot(_t.x - s.x, _t.z - s.z);
      if (d > 0.22 && s.next <= 0) {
        const k = Math.min(1, 0.55 / d);
        hopTo(s, lerp(s.x, _t.x, d > 0.6 ? Math.min(1, 0.8 / d) : 1), lerp(s.z, _t.z, d > 0.6 ? Math.min(1, 0.8 / d) : 1), 0.34 + (s.i % 3) * 0.06, 2.4);
        s.next = 0.02 + (s.i % 2) * 0.05 + (1 - k) * 0;
      } else if (d <= 0.22) {
        // waiting: face him, a little bounce in place now and then
        s.h = turnTo(s.h, headingTo(smith.pos.x - s.x, smith.pos.z - s.z), dt * 5);
        if (s.next <= 0) {
          hopTo(s, s.x, s.z, 0.12, 1);
          s.next = s.rng.float(0.8, 2.2);
        }
      }
      return;
    }
    // idle: at the spot round its forge
    const f = nearestLit(s.home.x, s.home.z);
    if (!s.spot || (f && s.spot.f !== f)) s.spot = f ? spotAt(f, s) : { x: s.home.x, z: s.home.z };
    // join the smith's line when he walks by (one at a time)
    if (near < 5 && smith.speed > 0.6 && lineOn < LINE_MAX && joinCool <= 0 && trailLen > 4) {
      s.state = 'line';
      s.line = lineOn++;
      joinCool = 0.8;
      s.next = 0;
      emit('join', s);
      return;
    }
    // drawn to the pot (his blow): hop up close round him
    if (s.drawn > 0 && near < 9) {
      if (s.next <= 0) {
        const a = (s.i / N) * TAU;
        hopTo(s, smith.pos.x + Math.sin(a) * 0.9, smith.pos.z + Math.cos(a) * 0.9, 0.3, 2.4);
        s.next = 0.1;
      }
      return;
    }
    if (s.next > 0) return;
    const dx = s.spot.x - s.x, dz = s.spot.z - s.z, d = Math.hypot(dx, dz);
    if (d > 1.0) {
      // back towards the spot in hops
      const k = Math.min(1, 0.7 / d);
      hopTo(s, s.x + dx * k, s.z + dz * k, 0.28, 2);
      s.next = s.rng.float(0.05, 0.3);
      return;
    }
    // a little idle life: a hop about, a double hop, a spin, a look at the smith or the fire, a sit
    const r = s.rng.next();
    const night = cond.night;
    if (r < 0.35) {
      const a = s.rng.float(0, TAU), rr = s.rng.float(0.2, 0.6);
      hopTo(s, s.spot.x + Math.sin(a) * rr * 0.8 + (s.x - s.spot.x) * 0.3, s.spot.z + Math.cos(a) * rr * 0.8 + (s.z - s.spot.z) * 0.3, s.rng.float(0.15, 0.35), 1.6);
      s.next = s.rng.float(0.6, night ? 3.5 : 2.0);
    } else if (r < 0.5) {
      hopTo(s, s.x, s.z, 0.45, 1);
      s.spin = 1;
      s.next = s.rng.float(0.8, 2);
    } else if (r < 0.7 && near < 12) {
      s.h = headingTo(smith.pos.x - s.x, smith.pos.z - s.z);
      s.next = s.rng.float(1.2, 3);
    } else if (r < 0.82) {
      // sit facing the fire, swaying
      const fh = s.spot.f ? s.spot.f : s.home;
      s.h = headingTo(fh.x - s.x, fh.z - s.z);
      s.next = s.rng.float(1.5, night ? 6 : 3.5);
    } else {
      // look out at the world (the way the camera looks in from, more or less: they are curious)
      s.h = headingTo(-rig.forward.x, -rig.forward.z) + s.rng.float(-0.9, 0.9);
      s.next = s.rng.float(1.5, 4);
    }
  }
  function renumber() {
    let k = 0;
    for (const s of S) if (s.state === 'line') s.line = k++;
    lineOn = k;
  }
  function huddle(s, dt) {
    const f = (s.spot && s.spot.f) || nearestLit(s.home.x, s.home.z) || forges[0];
    // the pile: four on the ground, three on them, one on top (by index within the forge's group), in the hearth's lee
    const grp = S.filter((o) => o.state !== 'line' && ((o.spot && o.spot.f) || null) === f);
    const k = Math.max(0, grp.indexOf(s));
    // the pile: by the anvil, out of the forge's way, a little round to the lee
    const gq = gatherAt(f);
    const lee = headingTo(-cond.windX, -cond.windZ);
    const hd = gq.out + clamp(angDiff(gq.out, lee), -0.9, 0.9);
    let cx = gq.x + Math.sin(hd) * 1.1, cz = gq.z + Math.cos(hd) * 1.1;
    const mo = world.move(cx, cz, cx, cz, 0.4, _mv);
    cx = mo.x;
    cz = mo.z;
    const layer = k < 4 ? 0 : k < 7 ? 1 : 2;
    const j = layer === 0 ? k : layer === 1 ? k - 4 : 0;
    const n = layer === 0 ? 4 : layer === 1 ? 3 : 1;
    const a = (j / n) * TAU + layer * 0.5;
    const rr = layer === 0 ? 0.28 : layer === 1 ? 0.17 : 0;
    const tx = cx + Math.cos(a) * rr, tz = cz + Math.sin(a) * rr;
    const ty = H(cx, cz) + layer * 0.24;
    if (Math.hypot(tx - s.x, tz - s.z) > 0.05 || Math.abs(s.y - ty) > 0.05) {
      if (s.next <= 0) {
        hopTo(s, tx, tz, 0.3, 2.2, ty);
        s.next = 0.1;
      }
    } else {
      s.h = headingTo(smith.has ? smith.pos.x - s.x : 1, smith.has ? smith.pos.z - s.z : 1);
      s.y = ty;
    }
  }

  // ---- the finale: a ring round the Great Forge (or the smith), bouncing on the beat, turning, each spinning in turn
  function danceAt(s, T) {
    const c = st.centre || places.greatForge;
    const r = (c.r ?? 2.3) + 0.15 * Math.sin(T * 0.8);
    const a = (s.i / N) * TAU + T * 0.55;
    s.hop = null;
    s.x = c.x + Math.cos(a) * r;
    s.z = c.z + Math.sin(a) * r;
    const beat = (T * 2 + (s.i % 2) * 0.5) % 1;
    const gy = H(s.x, s.z);
    s.y = gy + 0.32 * Math.sin(beat * Math.PI) * sstep(0, 1.5, T);
    s.squash = beat < 0.12 ? 1 - beat / 0.12 : 0;
    s.h = a + Math.PI; // facing in
    s.spin = ((Math.floor(T / 1.5) % N) === s.i) ? 1 : 0;
    s.state = 'dance';
  }

  // ---- drawing
  function draw() {
    bank.begin();
    eyes.begin();
    fuzz.begin();
    pools.begin();
    const tick = Math.floor(K.time * 7);
    const Rt = rig.right, Up = rig.up;
    const ppu = rig.ppu;
    // (look round 1: 2 x 2 art pixels from play zoom up, 3 close)
    const eyePx = ppu < 11 ? 1 : ppu < 32 ? 2 : 3;
    const minSep = 1.6 / Math.max(1, ppu); // half the eyes' gap: a clear art pixel between two 2 px eyes
    const cam = rig.forward;
    for (const s of S) {
      if (!inView(rig, s.x, s.z, 3)) continue;
      const hidden = s.state === 'hidden' || (s.state === 'pop' && s.t < 0);
      if (s.state === 'pop' && s.t < 0) s.peek = Math.min(1, 0.6 + 0.4 * Math.sin(K.time * 9 + s.i));
      if (hidden && s.peek <= 0.01) continue;
      // body squash and stretch: squashed on landing, stretched in the air, puffed when it squeaks
      const air = s.hop ? Math.sin(clamp(s.hop.t / s.hop.dur) * Math.PI) : 0;
      // (look round 1: a deeper squash and a longer stretch, so the bounce reads at play zoom)
      const sq = s.squash * 0.4 - air * 0.2;
      const pf = 1 + 0.3 * s.puff;
      const r = R0 * s.scale * pf;
      const sy = (1 - sq) * r, sxz = (1 + sq * 0.6) * r;
      let y = s.y + sy * 0.95;
      // peeking: only the top shows over the rim (a chimney) or out of the heap's side
      if (s.state === 'peek' || hidden) {
        // (popping soon: up over the rim, jittering)
        const k = s.peek;
        y = s.home.y + (s.home.kind === 'chimney' ? -0.3 + 0.36 * k : -0.25 + 0.3 * k);
        if (k < 0.05) continue;
      }
      const spin = s.spin > 0 ? (1 - s.spin) * TAU : 0;
      const h = s.h + s.look * 0.6 + spin;
      const sway = Math.sin(K.time * 2.1 + s.i * 1.7) * 0.06;
      e.set(0, h, sway);
      q.setFromEuler(e);
      m4.compose(v.set(s.x, y, s.z), q, sc.set(sxz, sy, sxz));
      body.set.push(m4, 0.02 * Math.sin(s.i * 3.1), 0);
      // the tufts: soft lumps round the rim, quivering
      for (let k = 0; k < TUFTS.length; k++) {
        const [tx, ty, tz, ts] = TUFTS[k];
        const qv = 1 + 0.08 * Math.sin(K.time * 6 + k * 1.3 + s.i);
        const ch = Math.cos(h), shh = Math.sin(h);
        const lx = tx * sxz * qv, lz = tz * sxz * qv;
        m4.compose(v.set(s.x + lx * ch + lz * shh, y + ty * sy, s.z - lx * shh + lz * ch), q, sc.set(sxz * ts, sy * ts, sxz * ts));
        body.set.push(m4, -0.03 + 0.03 * (k % 2), k % 3 === 0 ? 1 : 0);
      }
      // the eyes: on the front, a little up, the face turned part way to the viewer (look round 1: side on, the two
      // eyes sat on the rim and the line walking across the screen showed none); only when that side faces the camera
      const cl = Math.max(1e-3, Math.hypot(cam.x, cam.z));
      let fxv = Math.sin(h) * 0.6 - (cam.x / cl) * 0.4, fzv = Math.cos(h) * 0.6 - (cam.z / cl) * 0.4;
      const fl = Math.hypot(fxv, fzv) || 1;
      fxv /= fl;
      fzv /= fl;
      const facing = -(fxv * cam.x + fzv * cam.z) / cl;
      if (facing > -0.15 && s.blink <= 0) {
        const sep = Math.max(r * 0.46, minSep);
        const rx = fzv, rz = -fxv;
        const ey = y + r * 0.22;
        const out = r * 0.86;
        const wide = s.wide > 0 ? 1 : 0;
        const px = eyePx + (wide && eyePx < 3 ? 1 : 0);
        const dim = cond.night && cond.between(0.5, 5) && s.state === 'idle' ? 0.55 : 1;
        // pull the dots a little towards the camera so the fuzz never hides them
        const pull = r * 0.35;
        for (const side of [1, -1]) {
          const ex = s.x + fxv * out + rx * sep * side - cam.x * pull;
          const ez = s.z + fzv * out + rz * sep * side - cam.z * pull;
          eyes.add(ex, ey - cam.y * pull, ez, px, 0, s.puff > 0.5 ? EYE[1] : EYE[0], 1.3 * dim);
        }
      }
      // the fuzz ring (screen-aligned, just in front of the body)
      {
        const nF = 16;
        const pull = r * 0.85;
        const cx = s.x - cam.x * pull, cy = y - cam.y * pull, cz = s.z - cam.z * pull;
        const fpx = ppu < 30 ? 1 : 2;
        for (let k = 0; k < nF; k++) {
          const j = hash1(tick * 131 + s.i * 17 + k * 7);
          if (s.state === 'peek' && k > nF / 2) continue; // only the top half shows over a rim
          const a = ((k + j * 0.6) / nF) * TAU + (s.state === 'peek' ? 0 : 0);
          const ang = s.state === 'peek' ? (k / (nF / 2)) * Math.PI : a;
          const rr = r * (k % 2 ? 1.02 : 0.92) * (s.state === 'peek' ? 1 : 1) + (0.4 + j * 1.3) / ppu;
          const ca = Math.cos(ang) * (1 + sq * 0.6), sa = Math.sin(ang) * (1 - sq);
          // the upper half (the lit side) a light soot-grey halo, the lower half dark fuzz
          const lit = Math.sin(ang) > 0.15 && s.state !== 'peek';
          fuzz.add(cx + (Rt.x * ca + Up.x * sa) * rr, cy + (Rt.y * ca + Up.y * sa) * rr, cz + (Rt.z * ca + Up.z * sa) * rr, fpx, 0, lit ? HALO[(k + tick) & 3] : FUZZ[(k + tick) & 3]);
        }
      }
      pools.add(s.x, H(s.x, s.z), s.z, 0.21 * s.scale, 0.17 * s.scale, 0, s.hop ? 0.5 : 1);
    }
    bank.end();
    eyes.end();
    fuzz.end();
    pools.end();
  }

  hideAll();
  const api = {
    list: S,
    st,
    get line() {
      return S.filter((s) => s.state === 'line').length;
    },
    wake: (id) => wakeAll(id),
    hideAll,
    /** every sprite out now, at its spot round the nearest lit forge (a still) */
    outNow() {
      for (const s of S) {
        s.state = 'idle';
        s.hop = null;
        const f = nearestLit(s.home.x, s.home.z) || forges[0];
        s.spot = spotAt(f, s);
        s.x = s.spot.x + Math.sin(s.i * 2.4) * 0.3;
        s.z = s.spot.z + Math.cos(s.i * 2.4) * 0.3;
        s.y = H(s.x, s.z);
        s.h = s.i % 3 === 0 ? headingTo(f.x - s.x, f.z - s.z) : headingTo(-rig.forward.x, -rig.forward.z) + Math.sin(s.i * 1.7) * 0.8;
      }
      st.awake = true;
    },
    /**
     * n sprites in the smith's line now, laid along a trail behind him (a still; also the line he already has comes
     * along when he is moved). Reads the smith afresh, so it works straight after a place() (look round 2, R2-FK5).
     */
    lineUp(n = 5) {
      smith.sync();
      st.awake = true;
      layLine(Math.min(n, LINE_MAX));
    },
    squeak() {
      for (const s of S) if (s.state === 'idle' || s.state === 'line') s.squeakT = 0.02 + (s.i % 4) * 0.06;
    },
    /** the finale's ring at time T (null ends it); centre { x, z } (default the Great Forge) */
    dance(T, centre = null) {
      st.finale = T;
      st.centre = centre;
      if (T !== null) st.awake = true;
    },
    huddle(on) {
      st.forcedHuddle = on === null || on === undefined ? null : on ? 1 : 0;
    },
    /** peek now (all hidden ones), for a still: k 0..1 how far out */
    peekAll(k = 1) {
      for (const s of S) {
        if (s.state !== 'hidden' && s.state !== 'peek') continue;
        s.state = 'peek';
        s.peek = k;
        s.peekDur = 3;
        s.look = Math.sin(s.i * 1.3) * 0.8;
      }
    },
  };
  return { api, update, draw };
}
