import { mergeCells, shadowMergeGroup } from '../../engine/cells.js';

// Ember Forge's speed pass (Nov 30, docs/forge/perf.md): run once after every module is built (index.js), never with
// ?perf=0. Only meshes nothing rewrites after the build are touched; every change draws the same triangles with the
// same materials, so the picture does not change.
//
// 1. Far-zoom merges: a module's culling cells (the terrain's 32 to 44 m tiles, sectors and instanced cells) are
//    exactly right at play zoom, but zoomed out over the whole land every cell is in view and each costs a draw. Below
//    ppu FAR the cells give way to one whole mesh per material (engine/cells.js mergeCells: the cells become ranges of
//    one shared geometry, no memory is duplicated).
// 2. Shadow merges: in the shadow pass a plain material only writes depth, so the static groups (the props' area
//    merges, the buildings' clusters) cast from one position-only mesh per 32 m cell instead of one draw per material
//    (engine/cells.js shadowMergeGroup). Same triangles, same depth.

export const FAR = 5;

/** every object under root (root included) with at least `min` mesh children gets its far merges */
function mergeDeep(root, opts, out) {
  const stack = [root];
  while (stack.length) {
    const o = stack.pop();
    let meshes = 0;
    for (const c of o.children) {
      if (c.isMesh && !c.children.length) meshes++;
      else stack.push(c);
      if (c.isMesh && c.children.length) stack.push(c);
    }
    if (meshes >= (opts.minCells ?? 3)) out.n += mergeCells(o, opts);
  }
}

export function perfPass(ctx) {
  const { scene } = ctx;
  const out = { n: 0 };
  const of = (name) => scene.children.filter((o) => o.userData.module === name);
  for (const o of of('terrain')) {
    // the prints and the slide trail rewrite their buffers every frame
    if (/prints|slideTrail/.test(o.name)) continue;
    mergeDeep(o, { far: FAR }, out);
  }
  // the columns' far stand-in: below ppu 5 (a column about 4 art pixels across, its 0.1 m joints under half a pixel)
  // the whole-land meshes draw the plain prism the shadow pass uses (16 triangles a column instead of 66 to 210)
  for (const o of of('terrain')) {
    if (o.name !== 'terrain:columns') continue;
    const sh = {};
    for (const c of o.children) { const m = /^terrain:columns:(\d+):.*:shadow$/.exec(c.name); if (m) sh[m[1]] = c.geometry; }
    for (const c of o.children) { const m = /^terrain:columns:(\d+):[^:]+:[^:]+:whole$/.exec(c.name); if (m && sh[m[1]]) c.geometry = sh[m[1]]; }
  }

  // shadow merges of the static groups
  out.shadow = [];
  for (const o of of('props')) if (/^fprops:(gate|square|lake|quench|row|mine|harbour|flats|ashwood|spire|lowland|spur|tube)$/.test(o.name)) out.shadow.push([o.name, shadowMergeGroup(o)]);
  for (const o of of('buildings')) if (o.isGroup && /^buildings:(town|row|harbour|quench|ashwood|flats|lowlands)$/.test(o.name)) out.shadow.push([o.name, shadowMergeGroup(o)]);
  return out;
}
