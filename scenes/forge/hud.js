import * as ENV from '../../engine/env.js';

// Ember Forge's HUD config (docs/forge/DESIGN.md sections 6, 7, 8 and 11b; the fields are ui/hud-config.js's,
// docs/ARCHITECTURE.md "Per-scene HUD config"; this file's own notes are docs/forge/hud.md). index.js loads it after
// the modules have built (its hudConfig hook, like the Monastery's) and returns it as the scene's `hud`; ui/hud.js
// lays it over the island's, so whatever is left out reads as on the island. Plain data and small functions: nothing
// here imports the HUD, so the scene builds the same with or without it.
//
//   forgeHud(ctx)   ctx: the scene's build context (ctx.layout, ctx.modules, ctx.controls, ctx.rig, ctx.world, ctx.app)
//
// The look: theme 'forge' puts hud-theme-forge on #ui (dark smoked glass over warm iron, ember and molten gold
// accents, chamfered plate corners with small rivets: ui/hud.css), and art 'forge' draws the panels' dot pictures as
// the volcano isle (ui/hud-art.js). Modes: 1 the smith, 2 the free camera. The weathers keep env's ids under the
// forge's names; the season slot is the volcano's mood. The place card names the place from L.placeAt (a fallback
// from DESIGN section 2's table until the plan is in) over "Dusk · The volcano is stirring". The vigil pill is the
// five forge flames (the quest's litCount()) and the great hammer's mark, its three pieces filling in as they are
// found (the quest's pieces()); both follow at once on the world events 'forge', 'hammer' and 'quest'. Picture cards
// are on (the murals and the hammer: hammerCard() below draws the hammer's). More adds See the whole volcano (O) and
// Reset the forges (the quest's reset()).

const WEATHER = ENV.FORGE_WEATHER_NAMES || { clear: 'Clear', cloudy: 'Smoke', rain: 'Ember rain', snow: 'Ash fall', fog: 'Steam', storm: 'Fire blizzard' };
const MOOD = ENV.FORGE_MOOD_NAMES || ['Stirring', 'Awake', 'Rumbling', 'Asleep'];
const WHOLE = { x: -4, y: 10, z: -10, ppu: 4.4 }; // the whole volcano island (BOUNDS about x -62..62, z -58..58)
/** the great hammer's three pieces, in the order the mark and the card draw them */
export const HAMMER_PIECES = ['head', 'haft', 'grip'];

// the plan's places (layout.js SITES), for the card if the plan has no placeAt: centre and a reach in metres
const PLACES = [
  ['The Breach Gate', 30, 26, 15],
  ['Cinder Square', 8, 5, 14],
  ['The Lava Lake', -18, 2, 13],
  ['The Quench Pools', 26, -10, 11],
  ['The Lantern Row', -2, -21, 14],
  ['The Old Mine', -38, -16, 11],
  ['The Great Forge', -10, -38, 11],
  ['The Summit Vent', -33.4, -38.6, 9],
];
function placeFallback(x, z) {
  let best = null;
  let bd = Infinity;
  for (const [name, px, pz, r] of PLACES) {
    const d = Math.hypot(x - px, z - pz) / r;
    if (d < bd) {
      bd = d;
      best = name;
    }
  }
  if (bd <= 1) return best;
  // past the crater's walls: the outside of the cone
  return Math.hypot(x + 4, z + 8) > 46 ? 'The Outer Slopes' : 'Ember Forge';
}

export function forgeHud(ctx = {}) {
  const world = ctx.world || null;
  const app = ctx.app || null;
  const rig = ctx.rig || null;
  const controls = () => ctx.controls || ctx.modules?.characters?.controls || app?.controls || null;
  const quest = () => ctx.modules?.quest || null;
  const L = () => ctx.layout || null;

  // a forge lit, a hammer piece found, the forges reset: the pill follows at once, not at the HUD's next half-second
  // read (the quest emits these; see docs/forge/hud.md)
  world?.on?.((type) => {
    if (type === 'forge' || type === 'hammer' || type === 'quest') app?.hud?.vigils?.();
  });

  /** O: the free camera eases out to the whole volcano island (1 or Tab comes back to the smith) */
  function wholeVolcano() {
    const c = controls();
    const r = rig || app?.rig;
    if (!c || !r) return;
    const view = quest()?.LOOK?.view || WHOLE;
    c.setMode('camera');
    r.goal.target.set(view.x, view.y, view.z);
    r.goal.ppu = view.ppu;
  }
  const more = [
    { id: 'whole', label: 'See the whole volcano', icon: 'volcanoIsle', key: 'O', code: 'KeyO', close: true, run: wholeVolcano },
    { id: 'reset', label: 'Reset the forges', icon: 'rekindle', close: true, run: () => quest()?.reset?.() },
  ];

  return {
    theme: 'forge',
    art: 'forge',
    modes: {
      tip: 'Explore as {1}{2}',
      foot: '{Tab} switches. {W}{A}{S}{D} to walk, {Shift} to run, {E} to relight a forge or use things.',
      list: [
        { id: 'smith', label: 'Smith', icon: 'smith', key: '1', line: 'The last ember, a hammer and a cold town', who: 'smith', moves: '{Space} Hammer slam · {Q} Blow on the ember pot · {E} Use' },
        { id: 'camera', label: 'Free camera', icon: 'camera', key: '2', line: 'Fly anywhere', who: 'free camera', moves: 'Drag to pan, click to use things' },
      ],
    },
    time: {
      // the forge's hours: smoky warm mornings, a hazy day, a blood-orange dusk, black nights (DESIGN section 6)
      list: [
        { id: 'dawn', label: 'Smoky dawn', icon: 'dawn', hour: 6.6 },
        { id: 'day', label: 'Hazy day', icon: 'sun', hour: 14.5 },
        { id: 'dusk', label: 'Ember dusk', icon: 'dusk', hour: 19.0 },
        { id: 'night', label: 'Night', icon: 'moon', hour: 22.5 },
      ],
    },
    // the six weathers under the forge's names, in DESIGN section 6's order (F steps through them, the Fire blizzard
    // last); env's ids stay
    weather: {
      label: 'Sky',
      winterRain: 'While the volcano sleeps the embers fall as <b>ash</b>',
      list: [
        { id: 'clear', label: WEATHER.clear, icon: 'hazeSun' },
        { id: 'cloudy', label: WEATHER.cloudy, icon: 'smoke' },
        { id: 'rain', label: WEATHER.rain, icon: 'emberRain' },
        { id: 'snow', label: WEATHER.snow, icon: 'ashFall' },
        { id: 'fog', label: WEATHER.fog, icon: 'steam' },
        { id: 'storm', label: WEATHER.storm, icon: 'fireBlizzard' },
      ],
      driftTo: {
        clear: [['clear', 2], ['cloudy', 3], ['fog', 1], ['rain', 1]],
        cloudy: [['clear', 3], ['rain', 2], ['snow', 2], ['cloudy', 1]],
        rain: [['cloudy', 2], ['storm', 1], ['clear', 1], ['rain', 1]],
        storm: [['rain', 2], ['snow', 2], ['cloudy', 1]],
        fog: [['clear', 2], ['cloudy', 2]],
        snow: [['cloudy', 2], ['clear', 1], ['snow', 2]],
      },
    },
    // the season slot is the volcano's mood, in env's order (0 Stirring, the default; 1 Awake; 2 Rumbling; 3 Asleep)
    season: {
      title: "The volcano's mood",
      tip: "The volcano's mood {Y}",
      picker: "The volcano's mood",
      foot: '{Y} steps the mood, {Shift} goes back.',
      list: [
        { id: '0', label: MOOD[0], icon: 'moodStirring' },
        { id: '1', label: MOOD[1], icon: 'moodAwake' },
        { id: '2', label: MOOD[2], icon: 'moodRumbling' },
        { id: '3', label: MOOD[3], icon: 'moodAsleep' },
      ],
    },
    // the place card: the place, and "Dusk · The volcano is stirring"
    place: {
      at: (x, z) => {
        const plan = L();
        return plan?.placeAt ? plan.placeAt(x, z) || placeFallback(x, z) : placeFallback(x, z);
      },
      far: 'Ember Forge',
      line: (s) => `${s.timeWord} · The volcano is ${String(s.seasonLabel || MOOD[0]).toLowerCase()}`,
    },
    eggs: { where: 'in the forge town', clue: 'Look around at different hours, in different weather and moods.' },
    sound: true, // the soundtrack (sound.js, when it comes): the bar's sound button and M
    glass: true, // the bright ash haze by day behind it
    quiet: ['KeyQ'], // blowing on the ember pot doesn't wake the bar
    help: {
      explore: [
        { keys: '{W}{A}{S}{D}', text: 'Walk or pan, arrows too' },
        { keys: '{Shift}', text: 'Run' },
        { keys: '{E}', text: 'Relight a forge or use things', modes: true },
        { keys: '{Space}', text: 'Hammer slam', modes: true },
        { keys: '{Q}', text: 'Blow on the ember pot', modes: true },
        { keys: '{1}{2}', text: 'Smith, free camera', modes: true },
        { keys: '{Tab}', text: 'Switch', modes: true },
        { keys: '{[}{]}', text: 'Turn the view' },
        { keys: '{+}{&minus;}', text: 'Zoom, or the mouse wheel' },
        { keys: '{O}', text: 'See the whole volcano' },
        { keys: '<em>drag</em><em>or</em><em>click</em>', text: 'Pan the camera, use things', modes: true },
      ],
      world: [
        { keys: '{T}', text: 'Next time of day' },
        { keys: '{F}', text: 'Next weather' },
        { keys: '{Y}', text: "The volcano's mood" },
        { keys: '{Shift}', text: 'Back with T, F or Y' },
        { keys: '{,}{.}', text: 'An hour back or forward' },
        { keys: '{L}', text: 'Let the day run' },
      ],
    },
    more,
    // the five forge flames beside the egg pill: how many forges burn (0 to 5; DESIGN section 7). Hidden until the
    // quest module is in (null)
    vigils: () => {
      const q = quest();
      const n = q?.litCount?.();
      return Number.isFinite(n) ? n : null;
    },
    vigilsOf: 5,
    vigilsIcon: 'forgeFlame',
    vigilsLabel: (n, of) => `Forges lit: ${n} of ${of}`,
    // the great hammer's mark after the flames: the pieces found ('head', 'haft', 'grip'), filling in one by one
    pieces: () => {
      const q = quest();
      if (!q?.pieces) return null;
      const p = q.pieces();
      return p === undefined ? null : p;
    },
    piecesOf: HAMMER_PIECES,
    piecesIcon: 'hammerPieces',
    piecesLabel: (have, of) => (have >= of ? 'The great hammer is whole again' : `Hammer pieces found: ${have} of ${of}`),
    // picture cards: the murals and the hammer (app.hud.card({ image, alt }) or world.emit('card', { image, alt }))
    cards: true,
  };
}

export default forgeHud;

// ---- the hammer's picture card ------------------------------------------------------------------------------------
// The quest shows it when a piece is picked up: world.emit('card', { image: hammerCard(['head'], { glint: 'head' }),
// alt: 'The great hammer: the head found' }). A wordless pixel picture of the Old Smith's great hammer on a dark stone
// slab: found pieces in full colour, missing ones as a faint outline, the newest one with a glint. Drawn at `px`
// screen pixels per art pixel (default 4: a 120 x 88 picture, 480 x 352 on screen).

const HC = {
  slab: ['#17121a', '#1d171d', '#241c22', '#2c2228'],
  line: '#0c080b',
  shadow: 'rgba(6, 3, 5, 0.55)',
  iron: ['#2b2733', '#3a3543', '#4d4756', '#655e6e', '#827a8a', '#a59dab', '#d3ccd8'],
  wood: ['#43261a', '#5e3722', '#7c4c2d', '#9a6439', '#b87e48'],
  leather: ['#2a1611', '#43231a', '#5f3323', '#7d462d'],
  brass: ['#6a4416', '#a06c24', '#d6a040', '#f4d27a'],
  ghost: 'rgba(240, 196, 150, 0.26)',
  ember: ['#ff8a3a', '#ffc56a', '#fff0c4'],
};

/** have: the pieces found (ids, an object of booleans or a count); o: { glint (the id just found), px, t (seconds) } */
export function hammerCard(have = [], o = {}) {
  const px = o.px || 4;
  const W = 120;
  const H = 88;
  const got = new Set(Array.isArray(have) ? have.map(String) : typeof have === 'object' && have ? HAMMER_PIECES.filter((k) => have[k]) : HAMMER_PIECES.slice(0, Math.max(0, Math.min(3, +have || 0))));
  const cv = document.createElement('canvas');
  cv.width = W * px;
  cv.height = H * px;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.scale(px, px);
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const bay = (x, y) => B[(x & 3) + (y & 3) * 4];
  const dot = (x, y, c) => {
    g.fillStyle = c;
    g.fillRect(x, y, 1, 1);
  };
  // the slab: dark stone, warmer in the middle, dithered, with a chiselled inner border
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot((x - W / 2) / (W * 0.6), (y - H / 2) / (H * 0.6));
      dot(x, y, HC.slab[Math.min(3, Math.floor(Math.max(0, 1 - d) * 3.2 + bay(x, y) * 0.9))]);
    }
  for (let x = 4; x < W - 4; x++) {
    dot(x, 4, HC.slab[3]);
    dot(x, H - 5, HC.line);
  }
  for (let y = 4; y < H - 4; y++) {
    dot(4, y, HC.slab[3]);
    dot(W - 5, y, HC.line);
  }
  // the parts as masks: which piece each pixel belongs to (0 head, 1 haft, 2 grip) and its shade (0..1, lit top left)
  const M = new Int8Array(W * H).fill(-1);
  const S = new Float32Array(W * H);
  const set = (x, y, k, v) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    M[y * W + x] = k;
    S[y * W + x] = v;
  };
  // the head: a heavy block with cut corners, a wedge peen on the left, a broad striking face on the right
  const hx0 = 40, hx1 = 82, hy0 = 13, hy1 = 33;
  for (let y = hy0 - 1; y <= hy1 + 1; y++)
    for (let x = 28; x <= 88; x++) {
      let inside = false;
      if (x >= hx0 && x <= hx1 && y >= hy0 && y <= hy1) {
        const c = Math.min(x - hx0, hx1 - x) + Math.min(y - hy0, hy1 - y);
        inside = c >= 2;
      } else if (x < hx0 && x >= 29) {
        const k = (hx0 - x) / (hx0 - 29); // the wedge narrows to a blade
        inside = y >= hy0 + 2 + k * 7 && y <= hy1 - 2 - k * 7;
      } else if (x > hx1 && x <= 87) inside = y >= hy0 - 1 + (x > 85 ? 1 : 0) && y <= hy1 + 1 - (x > 85 ? 1 : 0);
      if (!inside) continue;
      const v = 0.95 - ((y - hy0) / (hy1 - hy0)) * 0.75 - (x < hx0 ? 0.1 : 0) + (x > hx1 ? 0.12 : 0) - ((x - hx0) / (hx1 - hx0)) * 0.08;
      set(x, y, 0, v);
    }
  // the haft: a long wooden handle; the grip: wrapped leather with a brass cap
  for (let y = hy1 + 1; y <= 66; y++) for (let x = 58; x <= 65; x++) set(x, y, 1, 0.9 - ((x - 58) / 7) * 0.7);
  for (let y = 67; y <= 82; y++)
    for (let x = 57; x <= 66; x++) {
      if (y >= 81 && (x === 57 || x === 66)) continue;
      set(x, y, 2, 0.85 - ((x - 57) / 9) * 0.65);
    }
  // the shadow on the slab, then the outline round the pieces you have
  const own = (k) => k >= 0 && got.has(HAMMER_PIECES[k]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = M[y * W + x];
      if (own(k)) {
        const sx = x + 2;
        const sy = y + 3;
        if (sx < W - 5 && sy < H - 5 && !own(M[sy * W + sx])) dot(sx, sy, HC.shadow);
      }
    }
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (own(M[y * W + x])) continue;
      if (own(M[y * W + x - 1]) || own(M[y * W + x + 1]) || own(M[(y - 1) * W + x]) || own(M[(y + 1) * W + x])) dot(x, y, HC.line);
    }
  // the pieces: found ones in full, missing ones as a faint dotted outline
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = M[y * W + x];
      if (k < 0) continue;
      if (!own(k)) {
        const edge = M[y * W + x - 1] !== k || M[y * W + x + 1] !== k || M[(y - 1) * W + x] !== k || M[(y + 1) * W + x] !== k;
        if (edge && (x + y) % 2 === 0) dot(x, y, HC.ghost);
        continue;
      }
      const v = S[y * W + x];
      if (k === 0) {
        const edgeTop = M[(y - 1) * W + x] !== 0;
        const edgeBot = M[(y + 1) * W + x] !== 0;
        let t = Math.floor(v * 5.2 + bay(x, y) * 0.9);
        if (edgeTop) t = 6;
        else if (edgeBot) t = 0;
        else if (x > hx1 && x <= hx1 + 1) t = Math.max(0, t - 2); // the step to the face
        dot(x, y, HC.iron[Math.max(0, Math.min(6, t))]);
      } else if (k === 1) {
        const grain = (Math.floor(y / 3) + x * 3) % 7 === 0 ? -1 : 0;
        dot(x, y, HC.wood[Math.max(0, Math.min(4, Math.floor(v * 4.4 + bay(x, y) * 0.7) + grain))]);
      } else {
        if (y >= 80) {
          dot(x, y, HC.brass[Math.max(0, Math.min(3, y === 80 ? 3 : Math.floor(v * 3.2)))]);
          continue;
        }
        const wrap = (y * 2 - x + 200) % 5 < 2;
        dot(x, y, HC.leather[Math.max(0, Math.min(3, Math.floor(v * 3.4) + (wrap ? 1 : 0)))]);
      }
    }
  // the brass band where the haft goes into the head, and two rivets
  if (got.has('head')) {
    for (let y = hy0 + 2; y <= hy1 - 2; y++) {
      dot(57, y, HC.brass[1]);
      dot(66, y, HC.brass[1]);
    }
    for (const x of [50, 73]) {
      dot(x, 20, HC.brass[3]);
      dot(x, 21, HC.brass[1]);
    }
  }
  // the newest piece glints: a four-point star and a few sparks round it
  const at = { head: [84, 16], haft: [62, 46], grip: [63, 72] }[o.glint];
  if (at && got.has(o.glint)) {
    const [gx, gy] = at;
    dot(gx, gy, HC.ember[2]);
    for (let r = 1; r <= 4; r++) {
      const c = r < 2 ? HC.ember[1] : HC.ember[0];
      dot(gx + r, gy, c);
      dot(gx - r, gy, c);
      dot(gx, gy + r, c);
      dot(gx, gy - r, c);
    }
    for (const [dx, dy] of [[-7, 5], [6, -6], [8, 7], [-5, -7]]) dot(gx + dx, gy + dy, HC.ember[0]);
  }
  // all three: a warm glow round the whole hammer
  if (got.size === 3) {
    for (let y = 6; y < H - 6; y++)
      for (let x = 10; x < W - 10; x++) {
        if (M[y * W + x] >= 0) continue;
        const d = Math.hypot((x - 60) / 46, (y - 44) / 40);
        if (d < 1 && (1 - d) * 0.5 > bay(x, y) + 0.16) dot(x, y, 'rgba(255, 120, 40, 0.13)');
      }
  }
  return cv;
}
