// Per-scene HUD config: the wording, the modes and the world panels the HUD shows. ui/hud.js lays a scene's own
// config (its build() returns it as `hud`; scenes/crypt/hud.js makes the Crypt's) over ISLAND, the island's, so a
// scene only says what differs. ISLAND is also what a scene without one gets (Homestead and the labs), so the island's
// HUD reads and works exactly as it always has. docs/ARCHITECTURE.md "Per-scene HUD config" lists every field.
//
// Text can carry key caps as {Key} ({Tab}, {W}, {[}, {&minus;}) and <b> or <em>; the HUD turns {Key} into a cap.
// A section that is an object is merged field by field (a scene can give modes.list alone); anything else replaces.

export const ISLAND = {
  /** who you play: the Explore as panel, its bar button and the note when you switch (the keys are the scene's) */
  modes: {
    title: 'Explore as',
    tip: 'Explore as {1}{2}{3}',
    foot: '{Tab} switches. {W}{A}{S}{D} to move, {Shift} to run, {E} to use things.',
    // id: the controls' mode; icon: ui/hud-icons.js; key: its cap; line: the tile's line. Optional: who (the
    // switch note's word, else the label in lower case), moves (the mode line and the switch note's tag)
    list: [
      { id: 'farmer', label: 'Farmer', icon: 'farmer', key: '1', line: 'Walk the farm' },
      { id: 'cat', label: 'Cat', icon: 'cat', key: '2', line: 'Small, quick, jumps' },
      { id: 'camera', label: 'Free camera', icon: 'camera', key: '3', line: 'Fly anywhere', who: 'free camera' },
    ],
  },
  /** the time and weather panel (and its bar button) */
  sky: {
    title: 'Weather and time',
    tip: 'Weather and time {T}{F}',
    foot: '{T} and {F} step through these, {Shift} goes back. {,} {.} move the clock an hour.',
  },
  time: {
    label: 'Time', // the column's label (the clock sits beside it)
    picker: 'Time of day',
    run: 'Run the day', // the switch
    running: 'The day is <b>running</b>',
    paused: 'The day is <b>paused</b>',
    say: (T) => `<b>${T.label}</b>`, // the note when T steps the time
    list: [
      { id: 'dawn', label: 'Dawn', icon: 'dawn', hour: 6.5 },
      { id: 'day', label: 'Day', icon: 'sun', hour: 15.5 },
      { id: 'dusk', label: 'Dusk', icon: 'dusk', hour: 19.0 },
      { id: 'night', label: 'Night', icon: 'moon', hour: 22.0 },
    ],
  },
  weather: {
    label: 'Sky',
    picker: 'Weather',
    drift: 'Drift on its own', // the switch
    winterRain: 'In winter the rain falls as <b>snow</b>',
    // id: env's weather; icon: ui/hud-icons.js. Optional: art (Nov 15), the weather the Sky panel's picture draws for
    // it (the Snow Monastery's heavy blizzard, env 'whiteout', draws as 'storm')
    list: [
      { id: 'clear', label: 'Clear', icon: 'sun' },
      { id: 'cloudy', label: 'Cloudy', icon: 'cloud' },
      { id: 'rain', label: 'Rain', icon: 'rain' },
      { id: 'storm', label: 'Storm', icon: 'storm' },
      { id: 'fog', label: 'Fog', icon: 'fog' },
      { id: 'snow', label: 'Snow', icon: 'snow' },
    ],
    // what the weather may turn into when it drifts on its own (rain becomes snow in winter by itself)
    driftTo: {
      clear: [['clear', 2], ['cloudy', 3], ['fog', 1]],
      cloudy: [['clear', 3], ['rain', 3], ['fog', 1], ['cloudy', 1]],
      rain: [['cloudy', 3], ['storm', 1], ['clear', 1], ['rain', 1]],
      storm: [['rain', 3], ['cloudy', 1]],
      fog: [['clear', 2], ['cloudy', 2]],
      snow: [['cloudy', 2], ['clear', 1], ['snow', 2]],
    },
  },
  season: {
    title: 'Time of year',
    tip: 'Time of year {Y}',
    picker: 'Season',
    foot: '{Y} steps the season, {Shift} goes back.',
    list: [
      { id: '0', label: 'Spring', icon: 'spring' },
      { id: '1', label: 'Summer', icon: 'summer' },
      { id: '2', label: 'Autumn', icon: 'autumn' },
      { id: '3', label: 'Winter', icon: 'winter' },
    ],
  },
  /**
   * the place card, top left. at(x, z): the name where you are (null: the plan's areas, ui/hud-places.js); far: the
   * name under farPpu (null: '<scene> Isle'); line(s): the second line, from s = { x, z, far, hour, period,
   * periodLabel, timeWord, season, seasonLabel, day }
   */
  place: {
    at: null,
    far: null,
    farPpu: 6.5,
    line: (s) => `${s.seasonLabel} · Day ${s.day} · ${s.timeWord}`,
  },
  /** the Easter egg list */
  eggs: { where: 'on the island', clue: 'Look around at different hours and in different weather.' },
  /** the scene has sound (the bar's sound button, M and its help row) */
  sound: true,
  /** the glass gets stronger over bright snow, fog and open sky (false: the world behind it is always dark) */
  glass: true,
  /** keys that don't wake the bar, beside WASD, the arrows, Shift, Space and E */
  quiet: [],
  /** the help overlay's rows: { keys, text }, modes: true for rows that need a scene with modes */
  help: {
    explore: [
      { keys: '{W}{A}{S}{D}', text: 'Move or pan, arrows too' },
      { keys: '{Shift}', text: 'Run' },
      { keys: '{E}', text: 'Use what is next to you', modes: true },
      { keys: '{Space}', text: 'Jump, as the cat', modes: true },
      { keys: '{1}{2}{3}', text: 'Farmer, cat, free camera', modes: true },
      { keys: '{Tab}', text: 'Next mode', modes: true },
      { keys: '{[}{]}', text: 'Turn the view' },
      { keys: '{+}{&minus;}', text: 'Zoom, or the mouse wheel' },
      { keys: '<em>drag</em><em>or</em><em>click</em>', text: 'Pan the camera, use things', modes: true },
    ],
    world: [
      { keys: '{T}', text: 'Next time of day' },
      { keys: '{F}', text: 'Next weather' },
      { keys: '{Y}', text: 'Next season' },
      { keys: '{Shift}', text: 'Back with T, F or Y' },
      { keys: '{,}{.}', text: 'An hour back or forward' },
      { keys: '{L}', text: 'Let the day run' },
    ],
    ui: [
      { keys: '{H}', text: 'This help' },
      { keys: '{M}', text: 'Sound on or off' },
      { keys: '{P}', text: 'Save a PNG' },
      { keys: '{U}', text: 'Hide the interface' },
      { keys: '{Esc}', text: 'Close' },
    ],
  },
  /**
   * More menu rows after the picture, keys and hide rows: { id, label, icon, key?, code? (a KeyboardEvent code that
   * runs it), group? (rows of one group are a choice: a rule above the group, a check on the one that is on),
   * on?() (is it the one chosen now), run(), close? (close the menu after) }
   */
  more: [],
  /**
   * the vigil flames beside the egg pill: () => how many of `vigilsOf` burn, or null to keep them hidden. Undefined
   * (the island): no vigil flames at all.
   */
  vigils: undefined,
  vigilsOf: 4,
  /** (Nov 14, for the Snow Monastery's five bells) the pill's icon (ui/hud-icons.js) and its spoken label */
  vigilsIcon: 'flame',
  vigilsLabel: (n, of) => `Vigils burning: ${n} of ${of}`,
  /** picture cards (wordless pictures over the world: hud.card(o) or world event 'card'); false: none */
  cards: false,
  /**
   * (Nov 24, Ember Forge) a look of the scene's own: the HUD puts `hud-theme-<theme>` on #ui and ui/hud.css dresses
   * it under that class (the forge's dark smoked glass and ember accents). null: the island's frosted glass.
   */
  theme: null,
  /** (Nov 24) the panels' dot pictures' motif (ui/hud-art.js): null the island's windmill isle, 'forge' the volcano */
  art: null,
  /**
   * (Nov 24, Ember Forge's great hammer) a mark in the vigil pill, after the flames, whose parts fill as you find them:
   * pieces() returns the ids found (an array, or an object of booleans, or a count filled in piecesOf's order), or
   * null to hide the mark. piecesOf: the parts' ids, as the icon's data-part groups name them (ui/hud-icons.js).
   * Undefined (every scene but the forge): no mark at all.
   */
  pieces: undefined,
  piecesOf: [],
  piecesIcon: 'hammerPieces',
  piecesLabel: (have, of) => `Pieces found: ${have} of ${of}`,
};

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** the HUD config for this scene: its own (app.sceneApi.hud) laid over ISLAND, one level deep */
export function hudConfig(app) {
  const own = app?.sceneApi?.hud;
  if (!plain(own)) return ISLAND;
  const out = { ...ISLAND };
  for (const [k, v] of Object.entries(own)) {
    if (v === undefined) continue;
    out[k] = plain(v) && plain(ISLAND[k]) ? { ...ISLAND[k], ...v } : v;
  }
  return out;
}
