import * as THREE from 'three';
import { PACE } from '../crypt/hero-kit.js';

// Ember Forge's controls (app.js uses them instead of its plain free camera; the HUD reads mode, setMode, player and
// nearest). Adapted from the Monastery's (scenes/monastery/characters-controls.js, read only) for the smith:
//   1  the smith        2  the free camera        Tab  switch
//   WASD / arrows  walk (screen relative), pan in camera mode        Shift  run (pan faster)
//   E  use what is in front of him        Space  the hammer slam        Q  blow on the ember pot
//   [ ]  turn the view 90 degrees through 45, 135, 225 and 315        wheel, + -  zoom
//   camera mode: drag pans, a click uses things
// Modes: 'smith' | 'camera'. setMode also takes 'hero', 'player', 'farmer' (the island HUD's tile) and 'mountaineer'
// as the smith. The follow camera is the Crypt's and the Monastery's: it looks ahead of the walk by the same share of
// the frame at any zoom and eases its height, so it rides up the stairs without bobbing; the slam jolts it a hair.

const DEG = Math.PI / 180;
export const PLAY_PPU = 13;
const MOVE_KEYS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const ACTION_KEYS = { KeyE: 'interact', Space: 'signature', KeyQ: 'second' };
const TURNS = [45, 135, 225, 315];
const HERO_NAMES = new Set(['smith', 'hero', 'player', 'farmer', 'mountaineer']);
// the slam's jolt: the view drops this far (metres, about one art pixel at play zoom) and eases back
const JOLT = 0.1;

function typing(e) {
  const t = e.target;
  return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
}

export function makeControls(ctx, hero, opts = {}) {
  const { engine, rig, world, params } = ctx;
  const keys = new Set();
  const listeners = new Set();
  const zoom = { smith: opts.playPpu ?? PLAY_PPU, camera: null };
  const lead = new THREE.Vector3();
  const goalLead = new THREE.Vector3();
  const camY = { v: 0 };
  const queue = []; // key presses and releases since the last step: [name, down]
  let app = null;
  let scripted = null;
  let auto = null;
  let drag = null;

  const controls = {
    mode: 'smith',
    player: hero,
    nearest: null,
    hero,
    /** things that walk after the smith (the soot sprites, the cat): { kind, pos, update(dt, leader), draw?(), setLeader?(hero) } */
    followers: [],
    /** capture: true stops the follow camera moving the view while he is played (a locked-off shot) */
    camHold: false,

    setMode(name) {
      const h = HERO_NAMES.has(name) ? hero : null;
      if (!h && name !== 'camera') return;
      const next = h ? 'smith' : 'camera';
      const prev = controls.mode;
      controls.mode = next;
      controls.player = h;
      world.actor = h;
      hero.setActive(!!h);
      hero.input(0, 0, false);
      hero.lights.forEach((l) => (l.priority = h ? 2 : 1));
      scripted = null;
      auto = null;
      queue.length = 0;
      for (const f of controls.followers) f.setLeader?.(h);
      if (h) {
        if (zoom.smith) rig.goal.ppu = zoom.smith;
        lead.set(0, 0, 0);
        camY.v = h.pos.y;
        rig.goal.target.set(h.pos.x, camY.v + h.size.focus, h.pos.z);
        rig.ease.target = 4.5; // the camera glides over to him
      } else {
        if (zoom.camera && prev !== next) rig.goal.ppu = zoom.camera;
        rig.ease.target = 6;
      }
      if (prev !== next) for (const fn of listeners) fn(next, prev);
    },
    onModeChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    addFollower(f) {
      controls.followers.push(f);
      f.setLeader?.(controls.player);
      return f;
    },
    /** call update or draw on every follower; one that throws is logged and dropped */
    eachFollower(name, dt, leader) {
      const list = controls.followers;
      for (let i = list.length - 1; i >= 0; i--) {
        const f = list[i];
        try {
          f[name]?.(dt, leader);
        } catch (e) {
          console.error(`[forge] follower "${f.kind}" threw in ${name}() and was dropped:`, e);
          list.splice(i, 1);
          if (f.group) f.group.visible = false;
        }
      }
    },

    init(a) {
      app = a;
      const canvas = engine.canvas;
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', () => {
        for (const code of keys) if (ACTION_KEYS[code]) queue.push([ACTION_KEYS[code], false]);
        keys.clear();
        app.keys?.clear?.();
      });
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', () => (drag = null));
      const p = params || new URLSearchParams(location.search);
      if (p.has('pace')) {
        const v = parseFloat(p.get('pace'));
        if (v > 0) PACE.k = v;
      }
      if (p.has('ppu')) zoom.smith = parseFloat(p.get('ppu'));
      const m = p.get('mode');
      if (m && (HERO_NAMES.has(m) || m === 'camera')) controls.setMode(m);
      else if (p.has('x') || p.has('z')) controls.setMode('camera');
      else controls.setMode('smith');
      if (controls.mode !== 'camera') rig.cut();
    },

    update(dt) {
      const a = rig.azimuth * DEG;
      const fx = -Math.sin(a), fz = -Math.cos(a); // screen-up on the ground
      const rx = Math.cos(a), rz = -Math.sin(a); // screen-right on the ground
      let ix = 0, iy = 0;
      for (const k of keys) {
        const d = MOVE_KEYS[k];
        if (d) {
          ix += d[0];
          iy += d[1];
        }
      }
      ix = Math.sign(ix);
      iy = Math.sign(iy);
      const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
      let wx = fx * iy + rx * ix;
      let wz = fz * iy + rz * ix;
      let run = shift;
      const l = Math.hypot(wx, wz);
      if (l > 1) {
        wx /= l;
        wz /= l;
      }
      const h = controls.player;
      if (l > 0) auto = null;
      if (scripted) {
        const s = Math.hypot(scripted.dx, scripted.dz) || 1;
        wx = scripted.dx / s;
        wz = scripted.dz / s;
        run = scripted.run;
        scripted.t -= dt;
        if (scripted.t <= 0) scripted = null;
      } else if (auto && h) {
        const dx = auto.x - h.pos.x, dz = auto.z - h.pos.z;
        const d = Math.hypot(dx, dz);
        auto.t -= dt;
        if (d <= auto.stop || auto.t <= 0) {
          const f = auto.then;
          auto = null;
          f?.();
          wx = wz = 0;
        } else {
          const k = Math.min(1, (d - auto.stop) / 0.25 + 0.35);
          wx = (dx / d) * k;
          wz = (dz / d) * k;
          run = false;
        }
      }
      if (h) h.input(wx, wz, run);
      else hero.input(0, 0, false);
      for (const [name, down] of queue) press(h, name, down);
      queue.length = 0;

      hero.update(dt);
      controls.eachFollower('update', dt, h);
      // what E would use (he looks at it), and what the HUD's E prompt shows for it (promptFor: hidden for a moment, or
      // anchored beside the thing instead of over it)
      const near = h ? pick(h) : null;
      controls.nearest = h ? promptFor(near, h) : null;
      if (hero.lookAt) hero.lookAt(near ? near.pos : null);

      // the camera follows him (or what he says to watch), looking ahead of the walk
      if (h && controls.camHold) {
        // a locked-off shot
        hero.jolt = 0;
      } else if (h) {
        const watch = h.camAt?.() || null;
        const p = watch || h.pos;
        const zk = 20 / Math.max(8, rig.ppu);
        if (watch) goalLead.set(0, 0, 0);
        else goalLead.set(h.vel?.x ?? 0, 0, h.vel?.z ?? 0).multiplyScalar(0.42 * zk);
        if (goalLead.length() > 1.4 * zk) goalLead.setLength(1.4 * zk);
        lead.lerp(goalLead, 1 - Math.exp(-dt * 1.4));
        const air = h.mover?.air;
        const standY = watch ? watch.y - h.size.focus * 0.5 : air ? camY.v : h.pos.y;
        camY.v += (standY - camY.v) * (1 - Math.exp(-dt * 3.5));
        rig.goal.target.set(p.x + lead.x, camY.v + h.size.focus, p.z + lead.z);
        // the slam's jolt: the view drops a hair and the rig eases it back
        if (h.jolt > 0) {
          rig.target.y -= JOLT * h.jolt;
          h.jolt = 0;
        }
      } else if (ix || iy) {
        const sp = (60 / rig.ppu) * dt * (shift ? 2.5 : 1);
        const g = rig.goal.target;
        g.x += (fx * iy + rx * ix) * sp;
        g.z += (fz * iy + rz * ix) * sp;
        const b = world.bounds;
        g.x = Math.min(b.x1, Math.max(b.x0, g.x));
        g.z = Math.min(b.z1, Math.max(b.z0, g.z));
        g.y += ((ctx.layout?.viewHeightAt || world.heightAt)(g.x, g.z) - g.y) * (1 - Math.exp(-dt * 3));
      }
      if (!h) hero.jolt = 0;
    },

    /** a key for him, as if pressed (down) or released: 'interact' | 'signature' | 'second' */
    key(name, down = true) {
      queue.push([name, !!down]);
      return true;
    },
    /** scripted walk for tests: world direction (dx, dz) for `seconds` of simulation time */
    debugWalk(dx, dz, seconds = 1, run = false) {
      scripted = { dx, dz, t: seconds, run };
      return true;
    },
    /** walk him to (x, z), then call then() (other modules: walk over to a bench before sitting) */
    approach(x, z, stop = 0.3, then = null, t = 2.5) {
      auto = { x, z, stop, then, t };
      return true;
    },
    teleport(x, z, yaw) {
      hero.place(x, z, yaw ?? hero.facing);
      if (controls.player) {
        camY.v = hero.pos.y;
        lead.set(0, 0, 0);
        rig.goal.target.set(x, camY.v + hero.size.focus, z);
        rig.cut();
      }
      return true;
    },
    use: () => press(controls.player, 'interact', true),
  };

  function pick(h) {
    const own = h.pick?.();
    if (own === false) return null;
    if (own) return own;
    return world.nearestInteractable(h.pos, 0.9 + h.size.radius * 2);
  }

  // ---- the E prompt (the Monastery's look round 3, R3-B1) ----
  // The HUD draws its E pill centred over `controls.nearest` (its pos and promptY / promptH). Two interactable options
  // change that here, never what E does:
  //   promptHidden(hero) -> true    no pill now
  //   promptSide: { at: [x, y, z], half, gap }   the pill beside the thing instead of over it
  const promptViews = new Map();
  const _pa = new THREE.Vector3();
  const _pp = { x: 0, y: 0, z: 0 };
  let promptLast = null;
  function promptFor(it, h) {
    const was = promptLast;
    promptLast = null;
    if (!it) return null;
    if (typeof it.promptHidden === 'function' && it.promptHidden(h)) return null;
    promptLast = it;
    const side = it.promptSide;
    if (!side) return it;
    let v = promptViews.get(it);
    if (!v) {
      v = { side: 0, view: { id: it.id, label: it.label, icon: it.icon, pos: new THREE.Vector3(), promptY: 0, promptH: 0, of: it } };
      promptViews.set(it, v);
    }
    v.view.label = it.label;
    const at = side.at || [it.pos.x, (it.promptY ?? it.pos.y + 1.15) - 0.2, it.pos.z];
    _pa.set(at[0], at[1], at[2]);
    const p = engine.project(_pa, rig, _pp);
    const el = app?.hud?.el?.prompt;
    const pw = el?.offsetWidth || 190, ph = el?.offsetHeight || 40;
    const W = engine.canvas.clientWidth || window.innerWidth;
    const k = Math.max(1, rig.ppu * engine.look.pixelSize); // css px per metre on screen
    const off = pw / 2 + (side.gap ?? 14) + (side.half ?? 0.25) * k;
    if (was !== it || !v.side) {
      v.side = p.x >= W / 2 ? 1 : -1;
      if (p.x + v.side * (off + pw / 2) > W - 12 || p.x + v.side * (off + pw / 2) < 12) v.side = -v.side;
    }
    const r = rig.right, u = rig.up;
    const dx = (v.side * off) / k, dy = -(ph / 2 + 6) / k;
    v.view.pos.set(_pa.x + r.x * dx + u.x * dy, _pa.y + r.y * dx + u.y * dy, _pa.z + r.z * dx + u.z * dy);
    v.view.promptY = v.view.pos.y;
    return v.view;
  }

  /** a key reaches him: his own handling first (onKey), else the default for that key */
  function press(h, name, down) {
    if (!h) return;
    const target = name === 'interact' && down ? pick(h) : null;
    if (h.key(name, down, target) === true || !down) return;
    if (name !== 'interact') {
      h.setAction(name);
      return;
    }
    if (!target) {
      h.setAction('interact');
      return;
    }
    h.face(target.pos.x, target.pos.z);
    if (!target.selfGesture) h.setAction('interact', { target: target.id });
    try {
      target.onInteract?.(h, world);
    } catch (e) {
      console.error(`[forge] interactable "${target.id}" failed:`, e);
    }
    world.emit('interact', { kind: h.kind, id: target.id });
  }

  // ---- input ----
  function onKeyDown(e) {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const had = keys.has(e.code);
    keys.add(e.code);
    app?.keys?.add?.(e.code);
    const act = ACTION_KEYS[e.code];
    if (act) {
      if (e.code === 'Space') e.preventDefault();
      if (!e.repeat && !had) queue.push([act, true]);
      return;
    }
    switch (e.code) {
      case 'Digit1':
      case 'Numpad1':
        controls.setMode('smith');
        break;
      case 'Digit2':
      case 'Numpad2':
        controls.setMode('camera');
        break;
      case 'Tab':
        e.preventDefault();
        controls.setMode(controls.mode === 'camera' ? 'smith' : 'camera');
        break;
      case 'BracketLeft':
      case 'BracketRight': {
        // all four turns; from in between, the nearest one first
        const a = ((rig.goal.azimuth % 360) + 360) % 360;
        const dist = (t) => Math.min(Math.abs(a - t), 360 - Math.abs(a - t));
        const here = TURNS.reduce((b, t) => (dist(t) < dist(b) ? t : b), TURNS[0]);
        const step = e.code === 'BracketRight' ? 1 : TURNS.length - 1;
        rig.goal.azimuth = dist(here) > 1 ? here : TURNS[(TURNS.indexOf(here) + step) % TURNS.length];
        break;
      }
      case 'Equal':
      case 'NumpadAdd':
        zoomBy(1.15);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        zoomBy(1 / 1.15);
        break;
      default:
        if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  }
  function onKeyUp(e) {
    keys.delete(e.code);
    app?.keys?.delete?.(e.code);
    const act = ACTION_KEYS[e.code];
    if (act) queue.push([act, false]);
  }
  function zoomBy(k) {
    const min = controls.mode === 'camera' ? 3 : 8;
    rig.goal.ppu = Math.min(46, Math.max(min, rig.goal.ppu * k));
    zoom[controls.mode] = rig.goal.ppu;
  }
  function onWheel(e) {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0015));
  }
  function onPointerDown(e) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false };
    try {
      engine.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // synthetic or released pointers can't be captured; dragging still works
    }
  }
  function onPointerMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) drag.moved = true;
    if (controls.mode !== 'camera' || !drag.moved) return;
    const k = engine.look.pixelSize / rig.ppu;
    const s = Math.sin(rig.elevation * DEG);
    const a = rig.azimuth * DEG;
    const g = rig.goal.target;
    g.x += -dx * k * Math.cos(a) + ((dy * k) / s) * -Math.sin(a);
    g.z += -dx * k * -Math.sin(a) + ((dy * k) / s) * -Math.cos(a);
    rig.target.x = g.x;
    rig.target.z = g.z;
  }
  function onPointerUp(e) {
    const d = drag;
    drag = null;
    if (!d || d.moved || performance.now() - d.t > 600) return;
    if (controls.mode === 'camera') clickPick(e.clientX, e.clientY);
  }
  /** free camera: click something to use it */
  function clickPick(cx, cy) {
    const r = engine.canvas.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    let best = null, bd = Infinity;
    for (const it of world.interactables) {
      if (it.enabled === false) continue;
      const p = engine.project(it.pos, rig);
      if (p.z > 1 || p.z < -1) continue;
      const lim = Math.max(26, (it.r ?? 1) * rig.ppu * engine.look.pixelSize * 0.8);
      const d = Math.hypot(p.x - x, p.y - y) / lim;
      if (d < 1 && d < bd) {
        bd = d;
        best = it;
      }
    }
    if (!best) return;
    try {
      best.onInteract?.({ kind: 'camera', pos: best.pos.clone() }, world);
    } catch (err) {
      console.error(`[forge] interactable "${best.id}" failed:`, err);
    }
    world.emit('interact', { kind: 'camera', id: best.id });
  }

  return controls;
}
