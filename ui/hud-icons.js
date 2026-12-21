// Line icons for the HUD: smooth round-capped strokes on a 24 x 24 grid, drawn for the Isle Engine.
// icon(name, size) returns inline SVG that takes its colour from CSS (currentColor).

const D = {
  // ---- who you play ---------------------------------------------------------------------------
  farmer:
    '<path d="M7.6 13.2c0-2.6.4-5 1.6-5.9.9-.7 1.8-.4 2.8-.4s1.9-.3 2.8.4c1.2.9 1.6 3.3 1.6 5.9"/><path d="M7.7 11.5c1.4.4 2.8.6 4.3.6s2.9-.2 4.3-.6"/>' +
    '<path d="M7.6 12.6c-3.1.4-5.1 1.2-5.1 2.1 0 1.4 4.3 2.6 9.5 2.6s9.5-1.2 9.5-2.6c0-.9-2-1.7-5.1-2.1"/>',
  cat:
    '<path d="M5.3 10.2 4.8 4.6l4.4 2.6a8.4 8.4 0 0 1 5.6 0l4.4-2.6-.5 5.6c.6 1 .9 2.1.9 3.3 0 3.8-3.5 6.7-7.6 6.7s-7.6-2.9-7.6-6.7c0-1.2.3-2.3.9-3.3Z"/>' +
    '<path d="M9.3 12.9v.8M14.7 12.9v.8"/><path d="M11.2 15.8h1.6l-.8.9Z"/>',
  camera:
    '<path d="M4 8.6V6.2C4 5 5 4 6.2 4h2.4M15.4 4h2.4C19 4 20 5 20 6.2v2.4M20 15.4v2.4c0 1.2-1 2.2-2.2 2.2h-2.4M8.6 20H6.2C5 20 4 19 4 17.8v-2.4"/>' +
    '<circle cx="12" cy="12" r="3.1"/>',
  // the Crypt's three (scenes/crypt/hud.js): the skeleton's round skull with its candle stub, the wizard's floppy
  // hat with his moth, the knight's open helm with the visor up and a short plume
  skeleton:
    '<path d="M8.2 18.5c-1.9-1-3.1-2.8-3.1-4.9 0-3.3 3.1-5.8 6.9-5.8s6.9 2.5 6.9 5.8c0 2.1-1.2 3.9-3.1 4.9v1.7c0 .7-.6 1.3-1.3 1.3H9.5c-.7 0-1.3-.6-1.3-1.3Z"/>' +
    '<path d="M9.4 12.6a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2ZM14.6 12.6a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2Z" fill="currentColor"/>' +
    '<path d="M10.9 19.1v2.4M13.1 19.1v2.4"/><path d="M10.6 7.8V5.9c0-.3.3-.6.6-.6h1.6c.3 0 .6.3.6.6v1.9"/>' +
    '<path d="M12 1.4c.8.9 1.2 1.6 1.2 2.2 0 .6-.5 1.1-1.2 1.1s-1.2-.5-1.2-1.1c0-.6.4-1.3 1.2-2.2Z"/>',
  wizard:
    '<path d="M3.2 18.4c0-1.1 3.9-2 8.8-2s8.8.9 8.8 2-3.9 1.8-8.8 1.8-8.8-.7-8.8-1.8Z"/>' +
    '<path d="M7.3 16.9c.9-4.4 2.4-8.6 4.9-11.6 1.3-1.6 3.4-1.8 4.8-.6.9.8 1.3 1.9 1.3 3.1"/><path d="M16.6 16.9c-.4-3.4-1-6.6-1.9-9.4"/>' +
    '<path d="M7.6 14.6c2.9.7 5.9.7 8.8 0"/>' +
    '<path d="M5.2 7 2.4 5.3c-.4-.2-.9.1-.9.5l.3 2c.1.4.5.7.9.6ZM5.2 7l2.8-1.7c.4-.2.9.1.9.5l-.3 2c-.1.4-.5.7-.9.6Z" fill="currentColor" stroke-width="1"/>' +
    '<path d="M4.6 4.6 3.9 3.4M5.8 4.6l.7-1.2" stroke-width="1.2"/>',
  knight:
    '<path d="M5.6 12.2C5.6 8.6 8.5 5.8 12 5.8s6.4 2.8 6.4 6.4"/>' +
    '<path d="M5 11.6h14c.5 0 .8.4.8.8v.7c0 .5-.4.8-.8.8H5c-.5 0-.8-.4-.8-.8v-.7c0-.5.4-.8.8-.8Z"/>' +
    '<path d="M5.9 14v3.4c0 1.6 1 3 2.5 3.6.5.2 1-.2 1-.7V14M18.1 14v3.4c0 1.6-1 3-2.5 3.6-.5.2-1-.2-1-.7V14"/>' +
    '<path d="M12 5.8c-.2-2 .9-3.6 3.4-4.2-.1 1.2.2 2.2.9 3"/>',

  // ---- sky --------------------------------------------------------------------------------------
  sun:
    '<circle cx="12" cy="12" r="3.9"/>' +
    '<path d="M12 2.9v2M12 19.1v2M2.9 12h2M19.1 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M19.2 14.9A7.6 7.6 0 0 1 9.1 4.8a7.6 7.6 0 1 0 10.1 10.1Z"/><path d="M17.3 3.6v2.6M16 4.9h2.6"/>',
  dawn:
    '<path d="M3 18.2h18"/><path d="M7.6 18.2a4.4 4.4 0 0 1 8.8 0"/>' +
    '<path d="M12 10.1v1.6M6.4 12.6l1.1 1.1M17.6 12.6l-1.1 1.1"/><path d="M10.2 5.6 12 3.8l1.8 1.8"/>',
  dusk:
    '<path d="M3 18.2h18"/><path d="M7.6 18.2a4.4 4.4 0 0 1 8.8 0"/>' +
    '<path d="M12 10.1v1.6M6.4 12.6l1.1 1.1M17.6 12.6l-1.1 1.1"/><path d="M10.2 4 12 5.8 13.8 4"/>',
  cloud: '<path d="M7.3 18.4h9.5a4.1 4.1 0 0 0 .4-8.2 5.5 5.5 0 0 0-10.6 1.4 3.4 3.4 0 0 0 .7 6.8Z"/>',
  rain:
    '<path d="M7.3 15.2h9.5a3.8 3.8 0 0 0 .4-7.6 5.3 5.3 0 0 0-10.2 1.3 3.2 3.2 0 0 0 .3 6.3Z"/>' +
    '<path d="M8.6 18.2 7.8 20M12.4 18.2l-.8 1.8M16.2 18.2l-.8 1.8"/>',
  storm:
    '<path d="M7.3 15.2h9.5a3.8 3.8 0 0 0 .4-7.6 5.3 5.3 0 0 0-10.2 1.3 3.2 3.2 0 0 0 .3 6.3Z"/>' +
    '<path d="m12.6 16.4-1.9 2.6h2.6l-1.9 2.6"/>',
  fog: '<path d="M4 8.5h11M8 12h12M4 15.5h9.5M15.5 15.5H20M6 19h8"/>',
  snow:
    '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M4.4 16.4l15.2-8.8"/>' +
    '<path d="M9.9 4.6 12 6.3l2.1-1.7M9.9 19.4l2.1-1.7 2.1 1.7M4.6 10.3l2.6-.4-.9-2.5M19.4 13.7l-2.6.4.9 2.5M6.3 16.6l.9-2.5-2.6-.4M17.7 7.4l-.9 2.5 2.6.4"/>',

  // ---- seasons ----------------------------------------------------------------------------------
  spring:
    '<path d="M12 20.4v-7.2"/><path d="M12 14c0-3.5-2.4-5.6-6.3-5.6 0 3.5 2.4 5.6 6.3 5.6Z"/>' +
    '<path d="M12 12.2c0-3.3 2.2-5.4 6.2-5.4 0 3.3-2.2 5.4-6.2 5.4Z"/><path d="M8 20.4h8"/>',
  summer:
    '<circle cx="12" cy="9.7" r="5.4"/><path d="M12 15.1v5.3M12 17.3l2.1-1.9M8.4 20.4h7.2"/>',
  autumn:
    '<path d="M18.9 5.1C12.6 4.5 6.9 7.3 6 13.2c-.4 2.3.3 4.1 1.5 5.3 1.2 1.2 3 1.9 5.3 1.5 5.9-.9 8.7-6.6 6.1-14.9Z"/>' +
    '<path d="M4.6 19.4 14.9 9.1M10.4 13.6l-.4-3M12.7 11.3l2.8.3"/>',
  winter:
    '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M4.4 16.4l15.2-8.8"/>' +
    '<path d="M9.9 4.6 12 6.3l2.1-1.7M9.9 19.4l2.1-1.7 2.1 1.7M4.6 10.3l2.6-.4-.9-2.5M19.4 13.7l-2.6.4.9 2.5M6.3 16.6l.9-2.5-2.6-.4M17.7 7.4l-.9 2.5 2.6.4"/>',

  // ---- tools ------------------------------------------------------------------------------------
  soundOn:
    '<path d="M4.6 9.4h2.9l4.4-3.7v12.6l-4.4-3.7H4.6c-.6 0-1.1-.5-1.1-1.1V10.5c0-.6.5-1.1 1.1-1.1Z"/>' +
    '<path d="M15.4 9.3a3.9 3.9 0 0 1 0 5.4M17.9 6.9a7.3 7.3 0 0 1 0 10.2"/>',
  soundOff:
    '<path d="M4.6 9.4h2.9l4.4-3.7v12.6l-4.4-3.7H4.6c-.6 0-1.1-.5-1.1-1.1V10.5c0-.6.5-1.1 1.1-1.1Z"/>' +
    '<path d="m15.8 9.9 4.2 4.2M20 9.9l-4.2 4.2"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/>',
  picture: '<rect x="3.5" y="5" width="17" height="14" rx="2.6"/><path d="m3.9 16.8 4.5-4.5 3.4 3.4 2.6-2.6 5.6 5.6"/><circle cx="15.5" cy="9.3" r="1.4"/>',
  keys:
    '<rect x="2.9" y="6.4" width="18.2" height="11.2" rx="2.4"/>' +
    '<path d="M6.6 9.9h.01M9.5 9.9h.01M12.4 9.9h.01M15.3 9.9h.01M17.6 9.9h.01M6.6 12.4h.01M17.6 12.4h.01" stroke-width="2"/><path d="M9 14.3h6"/>',
  hide:
    '<path d="M3 12s3.3-5.8 9-5.8c1.4 0 2.6.3 3.7.8M21 12s-3.3 5.8-9 5.8c-1.4 0-2.6-.3-3.7-.8"/>' +
    '<path d="M9.9 14.1a3 3 0 0 1 4.2-4.2"/><path d="m4.6 19.4 14.8-14.8"/>',
  show: '<path d="M3 12s3.3-5.8 9-5.8 9 5.8 9 5.8-3.3 5.8-9 5.8S3 12 3 12Z"/><circle cx="12" cy="12" r="2.9"/>',
  egg:
    '<path d="M12 3.2c-3 0-5.8 5-5.8 9.3 0 3.9 2.6 7.1 5.8 7.1s5.8-3.2 5.8-7.1c0-4.3-2.8-9.3-5.8-9.3Z"/><path d="m6.4 11.6 1.9 1.5 1.9-1.5 1.8 1.5 1.9-1.5 1.9 1.5 1.8-1.5"/>',
  // the Crypt's More items: what the crypt shows (all lit, as you left it, all dark) and the whole crypt from afar
  allLit:
    '<path d="M9.8 20.6v-7.4c0-.6.4-1 1-1h2.4c.6 0 1 .4 1 1v7.4"/><path d="M7.4 20.6h9.2"/>' +
    '<path d="M12 4.6c1.2 1.3 1.8 2.4 1.8 3.3 0 1-.8 1.8-1.8 1.8s-1.8-.8-1.8-1.8c0-.9.6-2 1.8-3.3Z"/>' +
    '<path d="M5.8 8.2h1.6M16.6 8.2h1.6M7.4 3.9l1.1 1.1M16.6 3.9l-1.1 1.1"/>',
  asLeft:
    '<path d="M9.8 20.6v-7.4c0-.6.4-1 1-1h2.4c.6 0 1 .4 1 1v7.4"/><path d="M7.4 20.6h9.2"/>' +
    '<path d="M12 4.6c1.2 1.3 1.8 2.4 1.8 3.3 0 1-.8 1.8-1.8 1.8s-1.8-.8-1.8-1.8c0-.9.6-2 1.8-3.3Z"/>',
  allDark:
    '<path d="M9.8 20.6v-7.4c0-.6.4-1 1-1h2.4c.6 0 1 .4 1 1v7.4"/><path d="M7.4 20.6h9.2"/>' +
    '<path d="M12 10.2c-1.1-.8-1.1-1.9 0-2.7s1.1-1.9 0-2.7"/>',
  whole:
    '<path d="M12 10.4 19.4 14.4 12 18.4 4.6 14.4Z"/><path d="M4.6 14.4 12 21.2l7.4-6.8"/>' +
    '<path d="M12 10.4V3M6.6 13.3 9.2 3.4M17.4 13.3 14.8 3.4"/>',
  // a vigil flame (beside the Crypt's egg pill: filled while that vigil burns)
  flame: '<path d="M12 2.6c3.4 3.6 5.2 6.8 5.2 9.6 0 3.3-2.3 5.9-5.2 5.9s-5.2-2.6-5.2-5.9c0-2.8 1.8-6 5.2-9.6Z"/>',
  // (added Nov 14 for the Snow Monastery, scenes/monastery/hud.js; nothing else uses them) a small temple bell with its
  // clapper (the five-bell pill, filled once rung; More's Reset the bells), and the mountaineer's knitted hat
  bell:
    '<path d="M12 3.4c.9 0 1.6.7 1.6 1.6v.6c2.4.8 3.8 3 3.8 5.8v3.1c0 1 .6 1.9 1.6 2.4v1H5v-1c1-.5 1.6-1.4 1.6-2.4v-3.1c0-2.8 1.4-5 3.8-5.8V5c0-.9.7-1.6 1.6-1.6Z"/>' +
    '<path d="M10.1 19.6a1.9 1.9 0 0 0 3.8 0Z"/>',
  // (Nov 15, the Snow Monastery's Heavy blizzard) wind lines curling off with snow driving between them
  blizzard:
    '<path d="M3 8.4h10.6a2.6 2.6 0 1 0-2.6-2.6"/><path d="M3 12.4h14.4a2.6 2.6 0 1 1-2.6 2.6"/><path d="M3 16.4h6.2"/>' +
    '<path d="M6.2 20.2h.01M12 19.6h.01M18.6 8.8h.01M20.6 12.4h.01M15.8 20.6h.01" stroke-width="2.2"/>',
  mountaineer:
    '<path d="M6.2 13.4c0-4 2.6-7 5.8-7s5.8 3 5.8 7"/><circle cx="12" cy="4.4" r="1.8"/>' +
    '<path d="M5.4 13.4h13.2c.4 0 .7.3.7.7v1.5c0 .4-.3.7-.7.7H5.4c-.4 0-.7-.3-.7-.7v-1.5c0-.4.3-.7.7-.7Z"/>' +
    '<path d="M6.6 16.3v2.6c0 .6.5 1.1 1.1 1.1M17.4 16.3v2.6c0 .6-.5 1.1-1.1 1.1"/>',

  // ---- Ember Forge (added Nov 24 for world four, scenes/forge/hud.js; nothing else uses them) --------
  // the little smith: a round head, the soot-dark bandana with its knot, the brass goggles pushed up on the forehead
  smith:
    '<path d="M6.3 13.9c0-3.3 2.6-5.9 5.7-5.9s5.7 2.6 5.7 5.9-2.6 6.3-5.7 6.3-5.7-3-5.7-6.3Z"/>' +
    '<path d="M6.5 12.2h11"/><path d="M17.5 12.2l2.6-1.5M17.5 12.4l2.3 1.9"/>' +
    '<circle cx="9.7" cy="8.6" r="1.9"/><circle cx="14.3" cy="8.6" r="1.9"/><path d="M11.6 8.6h.8"/>' +
    '<path d="M9.9 15.4h.01M14.1 15.4h.01" stroke-width="2.1"/>',
  // the ember pot on its chain: a round iron pot with holes, the bail handle, a link of chain
  emberPot:
    '<circle cx="12" cy="3.3" r="1.2"/><path d="M12 4.5v2"/><path d="M7.2 12c0-3.1 2.1-5.5 4.8-5.5s4.8 2.4 4.8 5.5"/>' +
    '<path d="M5.6 12h12.8"/><path d="M6.3 12c.1 4.4 2.6 8.1 5.7 8.1s5.6-3.7 5.7-8.1"/>' +
    '<path d="M9.3 15.2h.01M12 16.8h.01M14.7 15.2h.01" stroke-width="2.2"/>',
  // a forge flame (the five beside the egg pill, filled as each forge is lit): an outer flame with a lick and a heart
  forgeFlame:
    '<path d="M12.6 2.6c.4 2.4 2.2 3.8 3.6 5.4 1.3 1.5 2 3.2 2 5 0 3.6-2.7 6.4-6.2 6.4s-6.2-2.8-6.2-6.4c0-2.3 1.1-4.2 2.6-5.5.2 1.5.9 2.5 1.9 3-.3-3 .5-5.6 2.3-7.9Z"/>' +
    '<path class="hud-ico-in" d="M12 11.6c1.4 1.3 2.2 2.6 2.2 3.8 0 1.4-1 2.4-2.2 2.4s-2.2-1-2.2-2.4c0-1.2.8-2.5 2.2-3.8Z"/>' +
    '<path d="M7.8 21.6h8.4"/>',
  // the smith's hammer, on the slant
  hammer:
    '<path d="M10.4 6.5 13.5 3.4l7.1 7.1-3.1 3.1Z"/><path d="M13.2 10.8 4.2 19.8c-.5.5-.5 1.2 0 1.6.4.4 1.1.4 1.6 0l9-9"/>',
  // the great hammer's three pieces, upright, each its own part (data-part) so the HUD can fill them one by one
  hammerPieces:
    '<g class="hud-hp" data-part="head"><path d="M5 5.4 16.6 4.6h1.8c.6 0 1 .4 1 1v4.2c0 .6-.4 1-1 1h-1.8L5 10c-.5 0-.9-.5-.9-1V6.4c0-.5.4-1 .9-1Z"/></g>' +
    '<g class="hud-hp" data-part="haft"><path d="M10.7 10.9h2.6v5h-2.6Z"/></g>' +
    '<g class="hud-hp" data-part="grip"><path d="M10.4 15.9h3.2v4.4c0 .9-.7 1.6-1.6 1.6s-1.6-.7-1.6-1.6Z"/><path class="hud-hp-line" d="M10.8 17.7l2.4-.9M10.8 19.7l2.4-.9" stroke-width="1.1"/></g>',
  // Reset the forges: a turn of the arrow round a small flame
  rekindle:
    '<path d="M19.3 12.6a7.3 7.3 0 1 1-2.4-6"/><path d="M17.6 3.2l-.6 3.5 3.5.6"/>' +
    '<path d="M12 8.4c1.5 1.6 2.3 3 2.3 4.2 0 1.4-1 2.5-2.3 2.5s-2.3-1.1-2.3-2.5c0-1.2.8-2.6 2.3-4.2Z"/>',
  // See the whole volcano: the cone, its crater, on its floating rock with a jagged underside, a thread of smoke
  volcanoIsle:
    '<path d="M2.8 15.2h18.4l-2.6 2.6-1.4-.4-1.8 2.2-1.6-.6L12 21.6l-1.8-2.6-1.6.6-1.8-2.2-1.4.4Z"/>' +
    '<path d="M5.8 15.2 9.9 7.6l1.2 1 .9-.8.9.8 1.2-1 4.1 7.6"/><path d="M12.4 5.4c-.9-.8-.9-1.6 0-2.4"/>',
  // the volcano's four moods (the season slot): one cone with its crater, more going on each step up
  moodAsleep:
    '<path d="M3.4 19.8h17.2"/><path d="M4.8 19.8 9.9 9.4l1.2 1.1.9-.9.9.9 1.2-1.1 5.1 10.4"/>' +
    '<path d="M12.4 7.6c-1.1-.7-1.1-1.5 0-2.2s1.1-1.5 0-2.2" stroke-width="1.3"/>',
  moodStirring:
    '<path d="M3.4 19.8h17.2"/><path d="M4.8 19.8 9.9 9.4l1.2 1.1.9-.9.9.9 1.2-1.1 5.1 10.4"/>' +
    '<path d="M9.2 7.2c-1 0-1.8-.7-1.8-1.5s.8-1.5 1.7-1.5c.3-.9 1.2-1.6 2.2-1.6 1.2 0 2.1.8 2.4 1.8 1 0 1.8.6 1.8 1.4s-.8 1.4-1.7 1.4Z"/>',
  moodAwake:
    '<path d="M3.4 19.8h17.2"/><path d="M4.8 19.8 9.9 9.4l1.2 1.1.9-.9.9.9 1.2-1.1 5.1 10.4"/>' +
    '<path d="M12 7.6V4.2M9.4 8 7.6 5.4M14.6 8l1.8-2.6"/><path d="M5.8 6.6h.01M18.2 6.6h.01M12 1.8h.01" stroke-width="2"/>' +
    '<path d="M12 11.8c.5 1.2-.5 2 0 3.3s-.5 2.2 0 3.6" stroke-width="1.3"/>',
  moodRumbling:
    '<path d="M3.4 19.8h17.2"/><path d="M4.8 19.8 9.9 9.4l1.2 1.1.9-.9.9.9 1.2-1.1 5.1 10.4"/>' +
    '<path d="M2 11.4l1.4 1.2L2 13.8M22 11.4l-1.4 1.2 1.4 1.2"/>' +
    '<path d="M9.2 7.4c-1 0-1.7-.6-1.7-1.4s.7-1.4 1.6-1.4c.3-.8 1-1.3 1.9-1.3M14.8 7.4c1 0 1.7-.6 1.7-1.4s-.7-1.4-1.6-1.4c-.3-.8-1-1.3-1.9-1.3"/>',
  // the forge's six weathers (env's ids under the forge's names: engine/env.js FORGE_WEATHER_NAMES)
  // Clear: a pale sun in the ash haze
  hazeSun:
    '<circle cx="12" cy="10.4" r="4"/><path d="M12 2.6v1.8M5.4 5.2l1.3 1.3M18.6 5.2l-1.3 1.3M3.6 10.4h1.8M18.6 10.4h1.8"/>' +
    '<path d="M3.6 17.2h16.8M7 20.6h10"/>',
  // Smoke: a lid of smoke fed by a chimney
  smoke:
    '<path d="M6.8 13.2h9.6a3.6 3.6 0 0 0 .4-7.2 4.9 4.9 0 0 0-9.4 1.2 3 3 0 0 0-.6 6Z"/>' +
    '<path d="M15 21.2v-3.4h2.8v3.4"/><path d="M16.4 16.4c-.9-.6-.9-1.4 0-2"/>',
  // Ember rain: sparks drifting down out of the smoke
  emberRain:
    '<path d="M7.3 14.4h9.5a3.8 3.8 0 0 0 .4-7.6 5.3 5.3 0 0 0-10.2 1.3 3.2 3.2 0 0 0 .3 6.3Z"/>' +
    '<path d="M8.4 17.4v2.4M7.2 18.6h2.4M15.6 17v2.4M14.4 18.2h2.4M12 20v2M11 21h2" stroke-width="1.3"/>',
  // Ash fall: soft flakes of ash
  ashFall:
    '<path d="M7.3 14.4h9.5a3.8 3.8 0 0 0 .4-7.6 5.3 5.3 0 0 0-10.2 1.3 3.2 3.2 0 0 0 .3 6.3Z"/>' +
    '<path d="M8.2 17.6h.01M12.4 18.2h.01M16.2 17.4h.01M10 21.2h.01M14.6 21.4h.01" stroke-width="2.3"/>',
  // Steam: vapour rising off a hot pool
  steam:
    '<path d="M3.4 20.4h17.2"/>' +
    '<path d="M7.6 17.2c-1.3-1.2-1.3-2.4 0-3.6s1.3-2.4 0-3.6M12 17.2c-1.3-1.2-1.3-2.4 0-3.6s1.3-2.4 0-3.6s-1.3-2.4 0-3.6M16.4 17.2c-1.3-1.2-1.3-2.4 0-3.6s1.3-2.4 0-3.6"/>',
  // the Fire blizzard: the gale curling off with a flame and sparks driven along it
  fireBlizzard:
    '<path d="M2.8 9.6h8.8a2.4 2.4 0 1 0-2.4-2.4"/><path d="M2.8 13.6h12.2a2.6 2.6 0 1 1-2.6 2.6"/><path d="M2.8 17.6h4.6"/>' +
    '<path d="M14.6 9c2.4-.1 4.6-1.2 6.4-3.2-.3 2.6-1.3 4.6-2.8 5.6-1.3.9-3 .8-3.8-.2-.6-.8-.5-1.7.2-2.2Z"/>' +
    '<path d="M9.8 20.6h.01M17.6 19.8h.01M20.4 14.6h.01" stroke-width="2.2"/>',

  // ---- small parts ------------------------------------------------------------------------------
  close: '<path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4"/>',
  prev: '<path d="M14.4 6.2 8.6 12l5.8 5.8"/>',
  next: '<path d="M9.6 6.2 15.4 12l-5.8 5.8"/>',
  down: '<path d="M6.6 9.6 12 15l5.4-5.4"/>',
  up: '<path d="M6.6 14.4 12 9l5.4 5.4"/>',
  check: '<path d="m5.6 12.6 4.1 4.1 8.7-9.3"/>',
  play: '<path d="M8.4 6v12l9.4-6Z"/>',
  pause: '<path d="M9 6.4v11.2M15 6.4v11.2"/>',
};

export const ICON_NAMES = Object.keys(D);

const cache = new Map();

/** inline SVG for a named icon, `size` CSS px square (stroke scales with it) */
export function icon(name, size = 20, stroke = 1.6) {
  const key = `${name}:${size}:${stroke}`;
  if (cache.has(key)) return cache.get(key);
  const body = D[name];
  if (!body) return '';
  const svg =
    `<svg class="hud-ico hud-ico-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
    `stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  cache.set(key, svg);
  return svg;
}

/** a key cap chip for text: kbd('E') */
export function kbd(k, cls = '') {
  return `<span class="hud-kbd ${cls}">${k}</span>`;
}
