import { defineRamp } from '../../engine/palette.js';

// Colour ramps for Ember Forge's plants (flora module), named `fflora.*` so they never clash with Homestead's
// `flora.*` or the Monastery's `mflora.*`. Dark and cool to light and warm. The volcano's plants are tough and few:
// charred black wood with ember cracks, dark ferns and moss (the only greens, muted), fire lilies in red-orange,
// amber mushrooms, ashy grass, rust and ochre lichen, dark red shrubs. They keep their colours in every mood.

const R = (name, def) => defineRamp(`fflora.${name}`, def);

// ---- charred trees --------------------------------------------------------------------------------
// char: violet-black, a step darker than the ash they stand in (so a tree reads as a silhouette), the lit ridges of
// the alligatored char a warm grey
R('char', ['#110d13', '#161219', '#1c171f', '#231c26', '#2a222d', '#332a36', '#3d3340', '#4a3f4a']);
// the burnt brown under the char (ramp2: the crack lines, the root flare, the hollow's lip)
R('charWarm', ['#180f11', '#201315', '#291818', '#331d1b', '#3e231f', '#4a2a23', '#563127']);
// the embers smouldering in the cracks: deep red to a warm yellow-orange at the hottest (never lemon)
R('ember', ['#5a1910', '#7a2411', '#9c3313', '#bb4617', '#d45d1d', '#e67a29', '#f09a3c', '#f6b552']);
// dry twigs (the crows' nests): a grey brown, lighter than the char
R('twig', ['#1d1617', '#271e1e', '#332724', '#40312b', '#4d3a32', '#5b4539', '#685040']);

// ---- ferns and moss -------------------------------------------------------------------------------
// hardy dark ferns: a deep green with a cool shade, the lit fronds a muted olive (never lime)
R('fern', ['#0f1513', '#131b17', '#18221b', '#1d2a1f', '#243324', '#2c3d29', '#36482f', '#425337']);
// old fronds and the frond backs: bronze and rust
R('fernRust', ['#1a1311', '#231915', '#2e2018', '#3a281c', '#473021', '#543926', '#61422c']);
// moss on the old flows by the quench pools: the damp's dark moss, a soft olive in the light
R('moss', ['#111611', '#151c14', '#1a2317', '#202b1a', '#28351e', '#304022', '#3a4b27', '#45562d']);
R('mossDamp', ['#0f1615', '#131c1a', '#17231f', '#1d2b25', '#23332a', '#2a3c30', '#334636']);

// ---- fire lilies ----------------------------------------------------------------------------------
// the petals: red-orange, deep at the base, lit tips a warm orange (muted, not neon)
R('lily', ['#2c0d14', '#421218', '#5a171c', '#741d1e', '#8e2420', '#a62e22', '#ba3c24', '#ca4c27']);
R('lilyDeep', ['#24090d', '#330c10', '#451215', '#591819', '#6d1f1c', '#80271f']);
// the glowing heart
R('lilyHeart', ['#7a2c10', '#9e4113', '#c05919', '#da7623', '#eb9632', '#f4b447', '#f8cb62']);
// stems and strap leaves: a dark olive green
R('lilyLeaf', ['#101511', '#151b15', '#1b2219', '#212a1c', '#283220', '#303b24', '#3a4429', '#444d2e']);

// ---- glowing mushrooms ----------------------------------------------------------------------------
// amber caps (they glow at night): brown-amber by day
R('cap', ['#26140c', '#371d0f', '#4b2812', '#613415', '#784219', '#8f521e', '#a46325', '#b7752d']);
// the gills under the caps: darker, warm
R('gill', ['#24170f', '#332013', '#432a17', '#54351c', '#654121', '#764d27']);
// the spots on the caps (pale cream-amber by day; they and the gills glow at night)
R('capSpot', ['#4a3424', '#684a2e', '#876338', '#a37b44', '#ba9052', '#cca463', '#dab775']);
// the stalks: a pale bone grey-tan
R('stalk', ['#29221f', '#382f2a', '#483d36', '#594c42', '#6a5b4f', '#7a6a5c', '#887766']);

// ---- ash grass (splat: ashy khaki, grey sage, pale tips, rust) -------------------------------------------
// drier and greyer than the Monastery's straw; a stroke darker than the lit ash they stand in, so a tuft reads
R('ashStraw', ['#1e1b1a', '#262220', '#302b27', '#3b342e', '#463e35', '#52483d', '#5d5245', '#685b4d']);
R('ashSage', ['#1b1c1a', '#232521', '#2c2e29', '#363931', '#41443a', '#4c4f43', '#575a4c', '#626455']);
R('ashPale', ['#2c2925', '#38342f', '#46413a', '#555046', '#645e52', '#736c5f', '#817a6b']);
R('ashRust', ['#241a17', '#2e211c', '#3a2920', '#473126', '#553b2c', '#634533', '#704f3a']);

// ---- shrubs ------------------------------------------------------------------------------------------
// hardy shrubs on the outer slopes, their leaves rust and dried blood (look round 1, FL2: the crimson read as coral and
// red cabbages; lit tops now a rust brown near #7a3a2a, the body #5a2a24, the shade a dark brown-plum)
R('redleaf', ['#170c0c', '#1f100e', '#291411', '#341914', '#3f1e17', '#4b241b', '#572a1f', '#633124']);
R('redleafDeep', ['#130b0c', '#1a0e0e', '#221211', '#2a1613', '#321a16', '#3a1f19']);
R('shrubWood', ['#18121a', '#211920', '#2b2026', '#36282c', '#413033', '#4c393a']);

// ---- lichen (on rocks and walls) -------------------------------------------------------------------------
R('lichenRust', ['#22150f', '#2e1a12', '#3c2015', '#4b2718', '#5a2f1b', '#68381f', '#744124']);
R('lichenOchre', ['#251d10', '#322713', '#413217', '#503e1b', '#5f4a20', '#6d5626', '#79602c']);

// ---- potted plants (windowsills in town) -------------------------------------------------------------------
R('pot', ['#2a1511', '#3b1c15', '#4e2519', '#622f1d', '#753a22', '#874527', '#96512d']);
R('potSoil', ['#140f10', '#1b1415', '#231a19', '#2c201d', '#352721']);

// ---- the Ashwood (Lowlands, Nov 30) -----------------------------------------------------------------------------
// the living trees' bark: charred (look round 2: about #1e1416 lit), thick and furrowed (fire-adapted), a warm brown at
// the root flare
R('awBark', ['#0e0a0c', '#141012', '#1a1315', '#21181a', '#291d1e', '#322322', '#3c2a27', '#46302b']);
R('awBarkRoot', ['#1b1210', '#251813', '#301f17', '#3c271b', '#482f20', '#553826', '#61412c']);
// the leaves (look round 2, R2-FL1: the crowns sat at the roofs' saturation): deep wine in the shade to a dusky
// crimson on the lit caps; the warm share (ramp2, per pad and per cluster) ember red, the clusters that catch the
// light. The orange is only the embers' (awEmber), in small points.
R('awLeaf', ['#18070d', '#220a11', '#2d0e15', '#391218', '#45161b', '#521a1e', '#5e1e22', '#6a2326']);
R('awLeafWarm', ['#2a0c0c', '#3a100e', '#4a1510', '#5a1a12', '#6a2014', '#7a2616', '#8a2c18', '#98321a']);
// the roots through the Old Lava Tube's roof: a dark brown, the young tips paler (ramp2)
R('awRoot', ['#1a1210', '#231814', '#2d1f18', '#38271d', '#443023', '#503929']);
R('awRootTip', ['#2c2119', '#3a2c21', '#4a392b', '#5b4735', '#6b5440', '#7a624b']);

export const FFLORA_RAMPS = true;
