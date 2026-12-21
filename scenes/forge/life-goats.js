import * as THREE from 'three';
import { RigDef, PartPose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, RAMP, stamp, dustAt, inView } from './life-kit.js';

// The rock goats (DESIGN.md section 4, a call): three small black-and-rust mountain goats with curled horns on the
// outer slopes and the rim. Two leap between ledges (a crouch, an arc, a landing with a puff of ash), stand and look
// out, nibble the hardy plants; the old ram stands on his rock against the sky in profile, head high, turning it now
// and then. They watch the smith inside 11 m and bound off to a further ledge inside 5 m; a slam sends all three off
// (the ram down off his rock a while) and turns every head; a breath on the pot makes them look. At night they lie
// down on their ledges; in the fire blizzard they go to the ledges out of the wind and lie low. Instanced parts on a
// small rig, like the Monastery's ibex.

function goatRig(bank, ram) {
  const def = new RigDef();
  const coat = bank.ref('goats', RAMP('goat'), 'ell');
  const rust = bank.ref('goats', RAMP('rust'), 'ell');
  const leg = bank.ref('goats', RAMP('goat'), 'box');
  const legR = bank.ref('goats', RAMP('rust'), 'box');
  const hoof = bank.ref('goats', RAMP('hoof'), 'box');
  const horn = bank.ref('goats', RAMP('horn'), 'curl');
  const hornR = bank.ref('goats', RAMP('horn'), 'curlR');
  const ink = bank.ref('goats', RAMP('hoof'), 'ell');
  const lx = 0.1, fz = 0.27, bz = -0.26, top = 0.36;
  for (const [n, x, z] of [['legFL', lx, fz], ['legFR', -lx, fz], ['legBL', lx, bz], ['legBR', -lx, bz]]) {
    def.bone(n, null, [x, top, z]);
    def.part(n, leg, [x, top * 0.72, z], [0.075, top * 0.58, 0.085], [0, 0, 0], 'legs', -0.12);
    def.part(n, legR, [x, top * 0.3, z + 0.005], [0.065, top * 0.42, 0.075], [0, 0, 0], 'legs', 0.0); // rust stockings
    def.part(n, hoof, [x, 0.025, z + 0.01], [0.07, 0.05, 0.085], [0, 0, 0], 'legs');
  }
  def.bone('body', null, [0, 0.5, 0]);
  def.bone('head', 'body', [0, 0.7, 0.34]);
  def.bone('tail', 'body', [0, 0.6, -0.38]);
  def.part('body', coat, [0, 0.52, -0.03], [0.17, 0.18, 0.37]);
  def.part('body', coat, [0, 0.57, 0.2], [0.175, 0.2, 0.18], [0.15, 0, 0], null, 0.05); // shoulders (the lit hump)
  def.part('body', coat, [0, 0.55, -0.27], [0.16, 0.17, 0.14], [0, 0, 0], null, -0.02); // rump
  def.part('body', rust, [0, 0.42, -0.02], [0.125, 0.08, 0.28]); // a rust belly
  def.part('body', rust, [0.12, 0.5, -0.26], [0.06, 0.1, 0.1], [0, 0, 0], null, -0.03); // rust on the haunches
  def.part('body', rust, [-0.12, 0.5, -0.26], [0.06, 0.1, 0.1], [0, 0, 0], null, -0.03);
  def.part('body', coat, [0, 0.69, 0.36], [0.085, 0.15, 0.1], [-0.5, 0, 0]); // neck
  def.part('tail', coat, [0, 0.63, -0.41], [0.04, 0.07, 0.04], [0.6, 0, 0], null, -0.05);
  // the head: a short face with a rust blaze and muzzle, a little beard, ears, and the curled horns
  def.part('head', coat, [0, 0.82, 0.48], [0.08, 0.085, 0.14], [0.55, 0, 0]);
  def.part('head', rust, [0, 0.85, 0.53], [0.03, 0.03, 0.11], [0.55, 0, 0], null, 0.02); // the blaze
  def.part('head', rust, [0, 0.74, 0.585], [0.052, 0.05, 0.06], [0.55, 0, 0], null, -0.02); // muzzle
  def.part('head', ink, [0.066, 0.86, 0.5], [0.02, 0.022, 0.018]);
  def.part('head', ink, [-0.066, 0.86, 0.5], [0.02, 0.022, 0.018]);
  def.part('head', coat, [0, 0.67, 0.6], [0.028, 0.07, 0.028], [0.25, 0, 0], null, -0.08); // beard
  def.part('head', coat, [0.1, 0.88, 0.43], [0.055, 0.022, 0.032], [0, 0.4, -0.5]);
  def.part('head', coat, [-0.1, 0.88, 0.43], [0.055, 0.022, 0.032], [0, -0.4, 0.5]);
  // the curl: round behind the ear and forward under it (the ram's a full curl, the young ones' half of one)
  const hs = ram ? 0.3 : 0.2;
  def.part('head', horn, [0.05, 0.9, 0.45], [hs, hs, hs], [0, 0.15, 0]);
  def.part('head', hornR, [-0.05, 0.9, 0.45], [hs, hs, hs], [0, -0.15, 0]);
  return def;
}

export function buildGoats(K, places, o = {}) {
  const { world, rng, cond, bank, smith, sparks } = K;
  const ledges = places.ledges;
  if (!ledges.length && !places.sky) return null;
  const sky = places.sky || { ...ledges[0], ry: Math.PI / 4 };
  const defs = { ram: goatRig(bank, true), kid: goatRig(bank, false) };
  const ledgeY = (c) => (Number.isFinite(c.y) ? c.y : world.standHeight(c.x, c.z));
  // each kid's home ledge: the plan's (places.goatHomes: the first ledge round each goat spot; the ram has the middle
  // one, the kids the others), else spread over the ledges
  const homes = places.goatHomes || [];
  const homeOf = (i) => (homes.length >= 3 ? homes[i === 1 ? 0 : 2] : (i * 3) % Math.max(1, ledges.length));
  // the ram's ledges: the nearest to his rock (where he goes off it, from a slam or for the fire blizzard)
  const ramLedge = () => {
    let best = 0, bd = Infinity;
    ledges.forEach((c, j) => {
      const d = Math.hypot(c.x - sky.x, c.z - sky.z);
      if (d > 0.8 && d < bd && !taken(j, ram)) {
        bd = d;
        best = j;
      }
    });
    return best;
  };
  const herd = Array.from({ length: o.n ?? 3 }, (_, i) => i).map((i) => {
    const ram = i === 0;
    const j = ram ? -1 : homeOf(i);
    const c = ram ? sky : ledges[j] || sky;
    return {
      i, ram,
      x: c.x, y: ledgeY(c), z: c.z, h: ram ? sky.ry ?? 0.8 : rng.float(0, TAU),
      ledge: j, home: j,
      pose: new PartPose(ram ? defs.ram : defs.kid), pos: new THREE.Vector3(),
      state: 'stand', t: rng.float(0, 4), dur: rng.float(3, 8),
      jump: null, crouch: 0, graze: 0, lie: 0, look: 0, lookGoal: 0, lookT: 0,
      offRock: 0, // the ram: seconds left off his rock (after a slam)
      scale: ram ? 1.42 : rng.float(1.16, 1.24),
      light: rng.float(-0.03, 0.03),
      seed: rng.float(0, 50),
    };
  });
  const ram = herd[0];
  const resting = () => cond.night || cond.blizzard > 0.5;
  const taken = (j, me) => herd.some((o) => o !== me && (o.ledge === j || (o.jump && o.jump.to === j)));
  // the ledges out of the wind (the fire blizzard): the ones whose uphill side faces the wind (a rough lee)
  const lee = (j) => {
    const c = ledges[j];
    const up = world.standHeight(c.x - cond.windX * 2, c.z - cond.windZ * 2) - ledgeY(c);
    return up;
  };

  function snap() {
    for (const b of herd) {
      b.jump = null;
      b.crouch = 0;
      b.offRock = 0;
      if (!b.ram) {
        let j = b.home;
        if (cond.blizzard > 0.5 && ledges.length > 2) {
          // the most sheltered free ledge
          const order = ledges.map((_, k) => k).sort((a, c) => lee(c) - lee(a));
          j = order.find((k) => !taken(k, b)) ?? j;
        }
        b.ledge = j;
        const c = ledges[j] || sky;
        b.x = c.x;
        b.z = c.z;
        b.y = ledgeY(c);
      } else {
        const c = cond.blizzard > 0.5 && ledges.length ? ledges[ramLedge()] : sky;
        b.x = c.x;
        b.z = c.z;
        b.y = ledgeY(c);
      }
      b.lie = resting() ? 1 : 0;
      b.state = resting() ? 'rest' : 'stand';
      b.t = 0;
    }
  }
  snap();

  /** to a free ledge 1.8 to 6.5 m off (away from `from` when given), preferring level or up */
  function leap(b, from = null) {
    const opts = [];
    for (let j = 0; j < ledges.length; j++) {
      if (j === b.ledge || taken(j, b)) continue;
      const c = ledges[j];
      const d = Math.hypot(c.x - b.x, c.z - b.z);
      const dy = ledgeY(c) - b.y;
      if (d < 1.6 || d > 6.5 || Math.abs(dy) > 3.2) continue;
      let w = 1 / (1 + Math.abs(d - 3.6)) + (dy > 0 ? 0.3 : 0);
      if (from) {
        const away = Math.hypot(c.x - from.x, c.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z);
        if (away < 0.5) continue;
        w += away * 0.3;
      }
      opts.push({ j, w });
    }
    if (!opts.length) return false;
    let r = rng.next() * opts.reduce((a, o) => a + o.w, 0), pick = opts[0];
    for (const o of opts) if ((r -= o.w) <= 0) {
      pick = o;
      break;
    }
    return jumpTo(b, pick.j, ledges[pick.j]);
  }
  function jumpTo(b, j, c) {
    b.jump = { to: j, ax: b.x, ay: b.y, az: b.z, bx: c.x, by: ledgeY(c), bz: c.z, t: -0.32, T: 0.5 + Math.hypot(c.x - b.x, c.z - b.z) * 0.065 };
    b.ledge = -1;
    b.state = 'jump';
    return true;
  }

  smith.on(onEvent);
  // the vent's rumble before a cough (the sky's 'rumble' world event): every head turns to the vent a while
  const vent = places.vent || null;
  let ventLook = 0;
  world.on?.((type) => {
    if (type === 'rumble' && vent) ventLook = 4.5;
  });
  function onEvent(ev) {
    for (const b of herd) {
      const d = Math.hypot(ev.x - b.x, ev.z - b.z);
      if (ev.type === 'slam' && d < 20 * ev.k) {
        b.lookT = 4;
        if (resting()) continue;
        if (b.ram && d < 14 && ledges.length) {
          // off his rock to the nearest free ledge away from the noise; back up in a while
          const opts = ledges.map((c, j) => ({ c, j, d: Math.hypot(c.x - b.x, c.z - b.z) })).filter((o) => o.d < 8 && !taken(o.j, b)).sort((p, q) => p.d - q.d);
          if (opts.length) {
            jumpTo(b, opts[0].j, opts[0].c);
            b.offRock = rng.float(22, 32);
          }
        } else if (!b.ram && d < 16 && b.state !== 'jump') leap(b, ev);
      } else if (ev.type === 'blow' && d < 11) b.lookT = 3;
    }
  }

  function land(b) {
    const j = b.jump;
    b.ledge = j.to;
    b.jump = null;
    b.state = 'land';
    b.t = 0;
    b.crouch = 0.7;
    const c = Math.cos(b.h), s = Math.sin(b.h);
    for (const side of [1, -1]) stamp(K, b.x + side * 0.1 * c + 0.25 * s, b.z - side * 0.1 * s + 0.25 * c, b.h, 'goat', side);
    if (dustAt(K, b.x, b.z) && inView(K.rig, b.x, b.z)) sparks.dust(b.x, b.y, b.z, 4, 0.22, 1);
    K.emit('step', b.pos, { kind: 'goat' });
  }

  function update(dt, time) {
    if (cond.jump) snap();
    if (ventLook > 0) ventLook -= dt;
    for (const b of herd) {
      b.t += dt;
      b.lookGoal = 0;
      if (b.lookT > 0) b.lookT -= dt;
      const d = smith.dist(b.x, b.z);
      const look = (smith.has && (b.lookT > 0 || d < 11)) || ventLook > 0;
      let toSmith = smith.has ? clamp(angDiff(b.h, headingTo(smith.pos.x - b.x, smith.pos.z - b.z)), -1.1, 1.1) : 0;
      // (a rumble: they look at the vent instead)
      if (ventLook > 0 && vent) {
        toSmith = clamp(angDiff(b.h, headingTo(vent.x - b.x, vent.z - b.z)), -1.1, 1.1);
        b.lookT = Math.max(b.lookT, 0.2);
      }
      if (b.state === 'jump') {
        const j = b.jump;
        j.t += dt;
        if (j.t < 0) {
          b.crouch = Math.min(1, b.crouch + dt * 5);
          b.h = turnTo(b.h, headingTo(j.bx - b.x, j.bz - b.z), dt * 7);
        } else {
          b.crouch = Math.max(0, b.crouch - dt * 8);
          const u = clamp(j.t / j.T);
          b.x = lerp(j.ax, j.bx, u);
          b.z = lerp(j.az, j.bz, u);
          b.y = lerp(j.ay, j.by, u) + Math.sin(u * Math.PI) * (0.55 + Math.hypot(j.bx - j.ax, j.bz - j.az) * 0.12);
          if (u >= 1) {
            if (j.to === -2) {
              // the ram back up on his rock
              b.jump = null;
              b.ledge = -1;
              b.state = 'land';
              b.t = 0;
              b.crouch = 0.6;
              K.emit('step', b.pos, { kind: 'goat' });
            } else land(b);
          }
        }
      } else if (b.ram && b.ledge < 0) {
        // on the rock against the sky: still, head high, the odd slow turn of the head
        b.x = sky.x;
        b.z = sky.z;
        b.y = ledgeY(sky);
        b.h = turnTo(b.h, sky.ry ?? 0.8, dt * 0.5);
        b.crouch = Math.max(0, b.crouch - dt * 2);
        b.lookGoal = Math.sin(time * 0.11 + b.seed) * 0.5 * smooth(Math.abs(Math.sin(time * 0.05)) * 1.6);
        if (look) b.lookGoal = toSmith * 0.7;
        b.lie += ((resting() ? 1 : 0) - b.lie) * Math.min(1, dt * 0.6);
        if (cond.blizzard > 0.5 && ledges.length) {
          // down off the skyline, to shelter
          const j = ramLedge();
          jumpTo(b, j, ledges[j]);
          b.offRock = 1e9;
        }
      } else {
        const c = ledges[b.ledge] || sky;
        b.x += (c.x - b.x) * Math.min(1, dt * 4);
        b.z += (c.z - b.z) * Math.min(1, dt * 4);
        b.y = ledgeY(c);
        b.crouch = Math.max(0, b.crouch - dt * 2);
        if (b.ram && b.offRock > 0) b.offRock = cond.blizzard > 0.5 ? Math.max(b.offRock, 4) : Math.min(b.offRock, 10) - dt;
        if (resting()) {
          b.lie += (1 - b.lie) * Math.min(1, dt * 0.7);
          b.graze += (0 - b.graze) * Math.min(1, dt);
          if (cond.blizzard > 0.5) b.h = turnTo(b.h, Math.atan2(-cond.windX, -cond.windZ) + Math.PI, dt * 0.8); // rump to the wind
          if (look && cond.blizzard < 0.5) b.lookGoal = toSmith * 0.8;
        } else {
          b.lie += (0 - b.lie) * Math.min(1, dt * 1.2);
          if (b.state === 'land' && b.t > 0.4) {
            b.state = 'stand';
            b.t = 0;
            b.dur = rng.float(3, 9);
          }
          if (b.ram && b.offRock <= 0 && b.state !== 'jump') {
            // back up on the rock
            b.jump = { to: -2, ax: b.x, ay: b.y, az: b.z, bx: sky.x, by: ledgeY(sky), bz: sky.z, t: -0.35, T: 0.55 + Math.hypot(sky.x - b.x, sky.z - b.z) * 0.065 };
            b.ledge = -1;
            b.state = 'jump';
            continue;
          }
          if (b.state === 'stand' || b.state === 'graze') {
            b.graze += ((b.state === 'graze' ? 1 : 0) - b.graze) * Math.min(1, dt * 2);
            if (b.state === 'stand') b.lookGoal = Math.sin(time * 0.3 + b.seed) * 0.7;
            if (b.t > b.dur) {
              b.t = 0;
              const r = rng.next();
              if (!b.ram && r < 0.45 && b.graze < 0.2 && leap(b)) {
                /* leaping */
              } else if (r < 0.75) {
                b.state = b.state === 'graze' ? 'stand' : 'graze';
                b.dur = rng.float(3, 8);
              } else {
                b.h += rng.float(-1.2, 1.2);
                b.dur = rng.float(2, 5);
              }
            }
            if (look) {
              b.lookGoal = toSmith;
              b.graze = Math.min(b.graze, 0.3);
            }
            if (smith.has && d < 5 && b.state !== 'jump' && !b.ram) leap(b, smith.pos);
          }
        }
      }
      b.look += (b.lookGoal - b.look) * Math.min(1, dt * 2);
      b.pos.set(b.x, b.y, b.z);
    }
  }

  function draw(time) {
    for (const b of herd) {
      if (!inView(K.rig, b.x, b.z, 6)) continue;
      const P = b.pose;
      P.reset();
      const B = (n) => P.b(n);
      const cr = smooth(b.crouch);
      const air = b.jump && b.jump.t >= 0 ? clamp(b.jump.t / b.jump.T) : -1;
      if (air >= 0) {
        const s = Math.sin(air * Math.PI);
        P.rx[B('legFL')] = -1.1 * s;
        P.rx[B('legFR')] = -1.0 * s;
        P.rx[B('legBL')] = 0.95 * s;
        P.rx[B('legBR')] = 0.85 * s;
        P.rx[B('body')] = (air - 0.5) * 0.5;
        P.rx[B('head')] = -0.3 * s;
      } else {
        for (const n of ['legFL', 'legFR', 'legBL', 'legBR']) P.sy[B(n)] = 1 - 0.3 * cr;
        P.oy[B('body')] = -0.12 * cr;
        P.rx[B('body')] = 0.05 * cr;
      }
      const g = smooth(b.graze);
      P.rx[B('head')] += g * 0.95 - (b.ram && b.ledge < 0 ? 0.28 : 0.06) * (1 - g) + Math.sin(time * 0.6 + b.seed) * 0.03;
      P.oy[B('head')] = -g * 0.1;
      // nibbling: the jaw works as the head bobs
      if (g > 0.6) P.rx[B('head')] += Math.sin(time * 9 + b.seed) * 0.05;
      P.ry[B('head')] = b.look * (1 - g * 0.6);
      P.rx[B('tail')] = Math.sin(time * 5 + b.seed) * 0.25 - 0.2;
      const lie = smooth(b.lie);
      if (lie > 0.01) {
        P.oy[B('body')] -= 0.25 * lie;
        P.show('legs', lie < 0.5);
        for (const n of ['legFL', 'legFR', 'legBL', 'legBR']) P.sy[B(n)] = 1 - lie * 0.75;
        P.rx[B('head')] = lerp(P.rx[B('head')], cond.blizzard > 0.5 ? 0.35 : -0.08, lie);
        P.oy[B('head')] -= 0.06 * lie;
      } else P.show('legs', true);
      P.setRoot(b.x, b.y, b.z, b.h, 0, 0, b.scale);
      P.emit(b.light, 0);
      if (air < 0) K.shadows.add(b.x, b.y, b.z, 0.24 * b.scale, 0.48 * b.scale, b.h, 1, 0.14);
      else {
        const gy = world.standHeight(b.x, b.z);
        K.shadows.add(b.x, gy, b.z, 0.24 * b.scale, 0.45 * b.scale, b.h, clamp(1 - (b.y - gy) / 3), 0.14);
      }
    }
  }

  return {
    update,
    draw,
    snap,
    list: herd,
    ram,
    /** every goat off to a further ledge now (a test), as from a slam at (x, z) (no world event: nothing else hears) */
    flee(x = ram.x, z = ram.z) {
      onEvent({ type: 'slam', x, z, y: world.heightAt(x, z), k: 1 });
      return true;
    },
    creatures: () => herd.map((b) => ({ id: (o.tag || '') + (b.ram ? 'goatRam' : `goat${b.i}`), kind: 'goat', pos: b.pos, state: b.jump ? 'leap' : b.lie > 0.5 ? 'lying' : b.state })),
  };
}
