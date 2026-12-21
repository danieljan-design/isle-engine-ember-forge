import { defineRamp } from '../../engine/palette.js';

// The forge sky's colour ramps (dark + cool to light + warm). The clouds keep Homestead's six-tone layout (0-1
// underside and rim, 2 shade, 3 body, 4 lit dots, 5 sunlit tops) so they blend between day, Smoke, the Fire blizzard
// and night without their shading moving. The cloud sea is smoky and warm (a mauve ash grey under the haze), never
// white: the black island and its glow read against it.

// (look round 4: lighter and cleaner by day, cream tops over a lilac shade; was #4a3c43 .. #c5b1a7)
defineRamp('fg.sky.cloud', ['#4b4252', '#61576b', '#7f7488', '#a4969e', '#c9b8b0', '#e4d5c5']);
// the clouds at the island's level: about a tone and a half under the far ones
defineRamp('fg.sky.cloudLow', ['#41384a', '#544a5e', '#6c6277', '#877b8b', '#a4969b', '#beafaa']);
// Smoke: a dark, dull lid
defineRamp('fg.sky.cloudGrey', ['#2b2326', '#382e31', '#483c3e', '#5a4d4e', '#6f6060', '#857373']);
// the Fire blizzard: red-black ash cloud, its tops lit a dull ember red
defineRamp('fg.sky.cloudStorm', ['#1c0c0c', '#28110f', '#381813', '#4b2018', '#662c1d', '#863b23']);
// night: near black with a violet cast (the lava's red underlight is added in the shader)
// (look round 4: two steps up and blue, so the island has an edge against the sea; was #0e090d .. #49303a)
defineRamp('fg.sky.cloudNight', ['#16131f', '#1d1a2a', '#262337', '#312e46', '#3f3b57', '#504c69']);

// the vent's smoke plume: dark warm smoke (day), darker in Smoke, red-black in the Fire blizzard, night
defineRamp('fg.sky.smoke', ['#1f191c', '#2a2226', '#372d31', '#463a3d', '#57494b', '#6a5a5a']);
defineRamp('fg.sky.smokeGrey', ['#1a1518', '#231c1f', '#2e2528', '#3b3033', '#4a3d3f', '#5a4b4c']);
defineRamp('fg.sky.smokeStorm', ['#160909', '#200d0c', '#2c120f', '#3b1813', '#502119', '#6b2c1f']);
defineRamp('fg.sky.smokeNight', ['#0d080b', '#130c10', '#1a1116', '#22171d', '#2e1f26', '#3c2830']);
// steam (the quench pools, the lava's vapour in Steam): pale warm grey
defineRamp('fg.sky.steamCloud', ['#5b5254', '#71676a', '#8a8082', '#a39a9a', '#bbb2af', '#cfc6c0']);

// what flies: grey ash flakes, embers (dark red to yellow as they burn), the Fire blizzard's soot streaks, sparks,
// steam wisps, the volcanic bolt, a lava bomb cooling (white-hot to black crust)
defineRamp('fg.sky.ash', ['#221d1f', '#3a3335', '#5f5756', '#988c85', '#b8ada4']);
defineRamp('fg.sky.ember', ['#5e160b', '#8f240d', '#c43e12', '#ec6a1a', '#ffa23c', '#ffd27a']);
defineRamp('fg.sky.soot', ['#140e10', '#1d1416', '#281c1e', '#352628']);
defineRamp('fg.sky.spark', ['#ff8a2e', '#ffb44c', '#ffdc8a', '#fff2c8']);
defineRamp('fg.sky.steam', ['#7c7476', '#9a9293', '#b6aead', '#cec7c3']);
defineRamp('fg.sky.bolt', ['#6a4ac0', '#a58ae8', '#dcd0ff', '#f8f4ff']);
defineRamp('fg.sky.bomb', ['#1d1213', '#3a1712', '#6e1d0e', '#b2330f', '#ea6a1a', '#ffb24a']);
// the vent's throat (the glowing disc in the cone's mouth)
defineRamp('fg.sky.throat', ['#5a120a', '#8a1e0b', '#bb340e', '#e45a16', '#f78c2a', '#ffbd55']);
