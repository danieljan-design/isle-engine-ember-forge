import * as THREE from 'three';

// Ember Forge perf (Nov 30, docs/forge/perf.md): split big static meshes into culling cells, and merge them back for
// far zooms, without changing a pixel.
//
//   splitMesh(mesh, { cell: 24, far: 5 })      a static merged Mesh -> a Group of cell meshes that share the source's
//                                              buffers (one geometry, its triangles sorted by cell, each cell a
//                                              drawRange with its own bounds) plus the whole mesh, drawn instead of
//                                              the cells below ppu `far` (0: never)
//   splitInstanced(mesh, { cell: 24, far: 5 }) a static InstancedMesh -> a Group of one InstancedMesh per cell plus
//                                              the whole mesh for far zooms
//   splitGroup(group, opts)                    every Mesh / InstancedMesh child (recursively) of a group, in place
//   lodSwitch(ppu)                             every split's cells or whole mesh for this zoom (call once a frame
//                                              before the render; index.js post() does it)
//   proxy(...)                                 helpers for shadow-only stand-ins: see shadowProxy()
//
// The cells keep the source's material, layers, render order, name (plus :c<i>), frustumCulled and userData, so the
// draws are the same triangles in the same order. Splitting is only for meshes nothing rewrites after the build.

const _reg = [];
let _far = null;

const cellKey = (x, z, c) => `${Math.floor(x / c)}:${Math.floor(z / c)}`;

function copyLook(dst, src, suffix) {
  dst.name = `${src.name}${suffix}`;
  dst.layers.mask = src.layers.mask;
  dst.renderOrder = src.renderOrder;
  dst.frustumCulled = src.frustumCulled;
  dst.castShadow = src.castShadow;
  dst.receiveShadow = src.receiveShadow;
  dst.userData = { ...src.userData };
  dst.onBeforeRender = src.onBeforeRender;
  dst.position.copy(src.position);
  dst.quaternion.copy(src.quaternion);
  dst.scale.copy(src.scale);
  dst.matrixAutoUpdate = src.matrixAutoUpdate;
  dst.updateMatrix();
}

export function register(group, cells, whole, far) {
  const rec = { group, cells, whole, far };
  _reg.push(rec);
  const isFar = _far !== null && far > 0 && _far;
  for (const c of cells) c.visible = !isFar;
  whole.visible = !!isFar;
  return rec;
}

/** Show each split's cells or its whole mesh for this zoom (cheap: only when the zoom crosses a split's switch). */
export function lodSwitch(ppu) {
  for (const r of _reg) {
    const far = r.far > 0 && ppu < r.far;
    if (far === r._far) continue;
    r._far = far;
    for (const c of r.cells) c.visible = !far;
    r.whole.visible = far;
  }
}

/** how many splits, cells */
export function cellStats() {
  return { splits: _reg.length, cells: _reg.reduce((s, r) => s + r.cells.length, 0) };
}

/**
 * Split a static Mesh by its triangles' centres into square cells (world x/z, `cell` metres). Returns a Group
 * standing where the mesh stood (the mesh is removed from its parent and the group added in its place), or the mesh
 * itself when it is too small to split (`minTris`) or lands in one cell.
 */
export function splitMesh(mesh, { cell = 24, far = 0, minTris = 600 } = {}) {
  const g0 = mesh.geometry;
  if (!g0 || mesh.isInstancedMesh || mesh.isSkinnedMesh || g0.morphAttributes?.position) return mesh;
  const index = g0.index;
  const pos = g0.attributes.position;
  const nTri = (index ? index.count : pos.count) / 3;
  if (nTri < minTris || g0.groups.length > 1) return mesh;
  mesh.updateMatrixWorld(true);
  const mw = mesh.matrixWorld;
  const v = new THREE.Vector3();
  const keys = new Array(nTri);
  const buckets = new Map();
  for (let t = 0; t < nTri; t++) {
    let cx = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      const i = index ? index.getX(t * 3 + k) : t * 3 + k;
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      cx += v.x;
      cz += v.z;
    }
    const key = cellKey(cx / 3, cz / 3, cell);
    keys[t] = key;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }
  if (buckets.size < 2) return mesh;
  // one geometry, its triangles in cell order (non-indexed sources: the attributes reordered; indexed: the index)
  const geo = new THREE.BufferGeometry();
  const order = [];
  const ranges = [];
  for (const list of buckets.values()) {
    ranges.push({ start: order.length * 3, count: list.length * 3 });
    for (const t of list) order.push(t);
  }
  if (index) {
    const IA = index.array.constructor;
    const ia = new IA(index.count);
    let o = 0;
    for (const t of order) for (let k = 0; k < 3; k++) ia[o++] = index.getX(t * 3 + k);
    geo.setIndex(new THREE.BufferAttribute(ia, 1));
    for (const [name, a] of Object.entries(g0.attributes)) geo.setAttribute(name, a);
  } else {
    for (const [name, a] of Object.entries(g0.attributes)) {
      if (a.isInterleavedBufferAttribute) return mesh;
      const n = a.itemSize;
      const arr = new a.array.constructor(a.array.length);
      let o = 0;
      for (const t of order) {
        const s = t * 3 * n;
        for (let q = 0; q < 3 * n; q++) arr[o++] = a.array[s + q];
      }
      const na = new THREE.BufferAttribute(arr, n, a.normalized);
      na.usage = a.usage;
      geo.setAttribute(name, na);
    }
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const group = new THREE.Group();
  copyLook(group, mesh, '');
  group.layers.mask = mesh.layers.mask;
  group.userData = { ...mesh.userData, cellsOf: mesh.name };
  // the cells and the whole mesh carry no transform of their own (the group has the mesh's)
  const cells = [];
  const box = new THREE.Box3();
  const ip = new THREE.Vector3();
  ranges.forEach((r, i) => {
    const cg = new THREE.BufferGeometry();
    if (geo.index) cg.setIndex(geo.index);
    for (const [name, a] of Object.entries(geo.attributes)) cg.setAttribute(name, a);
    cg.setDrawRange(r.start, r.count);
    box.makeEmpty();
    const P = geo.attributes.position;
    for (let k = r.start; k < r.start + r.count; k++) box.expandByPoint(ip.fromBufferAttribute(P, geo.index ? geo.index.getX(k) : k));
    cg.boundingBox = box.clone();
    cg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(cg, mesh.material);
    copyLook(m, mesh, `:c${i}`);
    m.position.set(0, 0, 0);
    m.quaternion.identity();
    m.scale.set(1, 1, 1);
    m.updateMatrix();
    cells.push(m);
    group.add(m);
  });
  const whole = new THREE.Mesh(geo, mesh.material);
  copyLook(whole, mesh, ':whole');
  whole.position.set(0, 0, 0);
  whole.quaternion.identity();
  whole.scale.set(1, 1, 1);
  whole.updateMatrix();
  group.add(whole);
  const parent = mesh.parent;
  if (parent) {
    const at = parent.children.indexOf(mesh);
    parent.remove(mesh);
    parent.add(group);
    // keep the draw order among siblings
    parent.children.splice(parent.children.indexOf(group), 1);
    parent.children.splice(at, 0, group);
  }
  register(group, cells, whole, far);
  return group;
}

/** Split a static InstancedMesh into one InstancedMesh per cell (instances by their position). */
export function splitInstanced(mesh, { cell = 24, far = 0, minCount = 8 } = {}) {
  if (!mesh.isInstancedMesh || mesh.count < minCount) return mesh;
  const n = mesh.count;
  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  mesh.updateMatrixWorld(true);
  const buckets = new Map();
  for (let i = 0; i < n; i++) {
    mesh.getMatrixAt(i, m4);
    v.setFromMatrixPosition(m4).applyMatrix4(mesh.matrixWorld);
    const key = cellKey(v.x, v.z, cell);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  }
  if (buckets.size < 2) return mesh;
  const geo = mesh.geometry;
  const instAttrs = Object.entries(geo.attributes).filter(([, a]) => a.isInstancedBufferAttribute);
  const group = new THREE.Group();
  copyLook(group, mesh, '');
  group.userData = { ...mesh.userData, cellsOf: mesh.name };
  const cells = [];
  let ci = 0;
  for (const list of buckets.values()) {
    let g = geo;
    if (instAttrs.length) {
      g = new THREE.BufferGeometry();
      if (geo.index) g.setIndex(geo.index);
      for (const [name, a] of Object.entries(geo.attributes)) {
        if (!a.isInstancedBufferAttribute) {
          g.setAttribute(name, a);
          continue;
        }
        const arr = new a.array.constructor(list.length * a.itemSize);
        list.forEach((i, k) => {
          for (let q = 0; q < a.itemSize; q++) arr[k * a.itemSize + q] = a.array[i * a.itemSize + q];
        });
        g.setAttribute(name, new THREE.InstancedBufferAttribute(arr, a.itemSize, a.normalized));
      }
      g.boundingSphere = geo.boundingSphere;
      g.boundingBox = geo.boundingBox;
    }
    const m = new THREE.InstancedMesh(g, mesh.material, list.length);
    const c = new THREE.Color();
    list.forEach((i, k) => {
      mesh.getMatrixAt(i, m4);
      m.setMatrixAt(k, m4);
      if (mesh.instanceColor) {
        mesh.getColorAt(i, c);
        m.setColorAt(k, c);
      }
    });
    m.count = list.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    copyLook(m, mesh, `:c${ci++}`);
    m.position.set(0, 0, 0);
    m.quaternion.identity();
    m.scale.set(1, 1, 1);
    m.updateMatrix();
    m.computeBoundingSphere();
    cells.push(m);
    group.add(m);
  }
  const parent = mesh.parent;
  const at = parent ? parent.children.indexOf(mesh) : -1;
  if (parent) parent.remove(mesh);
  mesh.name = `${mesh.name}:whole`;
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
  mesh.updateMatrix();
  group.add(mesh);
  if (parent) {
    parent.add(group);
    parent.children.splice(parent.children.indexOf(group), 1);
    parent.children.splice(at, 0, group);
  }
  register(group, cells, mesh, far);
  return group;
}

/**
 * Split every static Mesh / InstancedMesh under a group (recursively). `test(mesh)` can refuse one (return false).
 * Returns { meshes, cells } counts.
 */
export function splitGroup(root, opts = {}) {
  const list = [];
  root.traverse((o) => {
    if (o === root) return;
    if ((o.isMesh || o.isInstancedMesh) && !o.isSkinnedMesh && !o.isPoints && !o.isLine) list.push(o);
  });
  let meshes = 0, cells = 0;
  for (const m of list) {
    if (opts.test && !opts.test(m)) continue;
    if (m.userData.cellsOf || m.parent?.userData?.cellsOf) continue;
    const r = m.isInstancedMesh ? splitInstanced(m, opts) : splitMesh(m, opts);
    if (r !== m) {
      meshes++;
      cells += r.children.length - 1;
    }
  }
  return { meshes, cells };
}

/**
 * The other way round: a group whose children are already cells (meshes or instanced meshes of one material each,
 * standing in the group's frame) gets a whole mesh per material for far zooms. Plain meshes are concatenated into
 * one geometry and every cell becomes a drawRange of it (no memory is duplicated); instanced cells of one geometry
 * get one InstancedMesh holding all their instances. Cells that move, are hidden by their module, or are not plain
 * (skinned, points, lines, morphs, groups) are left alone. Returns how many wholes were made.
 */
export function mergeCells(group, { far = 5, minCells = 3 } = {}) {
  group.updateMatrixWorld(true);
  const plain = new Map();
  const inst = new Map();
  for (const c of group.children) {
    if (!c.visible || c.isSkinnedMesh || c.isPoints || c.isLine || c.children.length || !c.isMesh) continue;
    if (!c.matrix.equals(new THREE.Matrix4()) && !c.isInstancedMesh) {
      // a cell placed by its own transform: bake it into the merged geometry below
    }
    const g = c.geometry;
    if (!g || g.morphAttributes?.position || g.groups.length > 1) continue;
    if (c.isInstancedMesh) {
      if (Object.values(g.attributes).some((a) => a.isInstancedBufferAttribute)) continue;
      const k = `${c.material.uuid}|${g.uuid}|${c.layers.mask}|${c.renderOrder}|${!!c.instanceColor}`;
      if (!inst.has(k)) inst.set(k, []);
      inst.get(k).push(c);
    } else {
      const sig = Object.keys(g.attributes).sort().map((n) => `${n}${g.attributes[n].itemSize}`).join(',');
      const k = `${c.material.uuid}|${sig}|${!!g.index}|${c.layers.mask}|${c.renderOrder}`;
      if (!plain.has(k)) plain.set(k, []);
      plain.get(k).push(c);
    }
  }
  let made = 0;
  for (const list of plain.values()) {
    if (list.length < minCells) continue;
    // concatenate (each cell's own transform baked in, so the merged geometry sits in the group's frame)
    const names = Object.keys(list[0].geometry.attributes);
    const counts = list.map((c) => c.geometry.attributes.position.count);
    const total = counts.reduce((a, b) => a + b, 0);
    const indexed = !!list[0].geometry.index;
    const geo = new THREE.BufferGeometry();
    const arrays = {};
    for (const n of names) {
      const a = list[0].geometry.attributes[n];
      if (a.isInterleavedBufferAttribute) return made;
      arrays[n] = new a.array.constructor(total * a.itemSize);
    }
    let icount = 0;
    if (indexed) for (const c of list) icount += c.geometry.index.count;
    const idx = indexed ? new (total > 65535 ? Uint32Array : Uint16Array)(icount) : null;
    let vo = 0, io = 0;
    const ranges = [];
    const nm = new THREE.Matrix3();
    const v = new THREE.Vector3();
    for (let ci = 0; ci < list.length; ci++) {
      const c = list[ci];
      const g = c.geometry;
      const n = counts[ci];
      const baked = !c.matrix.equals(new THREE.Matrix4());
      if (baked) nm.getNormalMatrix(c.matrix);
      for (const name of names) {
        const a = g.attributes[name];
        const dst = arrays[name];
        const sz = a.itemSize;
        if (baked && name === 'position') {
          for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(a, i).applyMatrix4(c.matrix);
            dst[(vo + i) * 3] = v.x; dst[(vo + i) * 3 + 1] = v.y; dst[(vo + i) * 3 + 2] = v.z;
          }
        } else if (baked && name === 'normal') {
          for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(a, i).applyMatrix3(nm).normalize();
            dst[(vo + i) * 3] = v.x; dst[(vo + i) * 3 + 1] = v.y; dst[(vo + i) * 3 + 2] = v.z;
          }
        } else dst.set(a.array.subarray(0, n * sz), vo * sz);
      }
      if (indexed) {
        const ia = g.index.array;
        const s0 = g.drawRange.start, cnt = Math.min(g.index.count - s0, g.drawRange.count);
        ranges.push({ start: io, count: cnt });
        for (let i = s0; i < s0 + cnt; i++) idx[io++] = ia[i] + vo;
      } else {
        const s0 = g.drawRange.start, cnt = Math.min(n - s0, g.drawRange.count);
        ranges.push({ start: vo + s0, count: cnt });
      }
      vo += n;
    }
    for (const name of names) {
      const a = list[0].geometry.attributes[name];
      geo.setAttribute(name, new THREE.BufferAttribute(arrays[name], a.itemSize, a.normalized));
    }
    if (indexed) geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    // every cell becomes a range of the merged geometry, keeping its own bounds (now in the group's frame)
    const sph = new THREE.Sphere();
    list.forEach((c, i) => {
      const old = c.geometry;
      if (old.boundingSphere === null) old.computeBoundingSphere();
      sph.copy(old.boundingSphere).applyMatrix4(c.matrix);
      const cg = new THREE.BufferGeometry();
      if (indexed) cg.setIndex(geo.index);
      for (const n of names) cg.setAttribute(n, geo.attributes[n]);
      cg.setDrawRange(ranges[i].start, ranges[i].count);
      cg.boundingSphere = sph.clone();
      c.geometry = cg;
      c.position.set(0, 0, 0);
      c.quaternion.identity();
      c.scale.set(1, 1, 1);
      c.updateMatrix();
      old.dispose();
    });
    const whole = new THREE.Mesh(geo, list[0].material);
    copyLook(whole, list[0], ':whole');
    whole.position.set(0, 0, 0);
    whole.quaternion.identity();
    whole.scale.set(1, 1, 1);
    whole.updateMatrix();
    group.add(whole);
    register(group, list, whole, far);
    made++;
  }
  for (const list of inst.values()) {
    if (list.length < minCells) continue;
    const total = list.reduce((s, c) => s + c.count, 0);
    const whole = new THREE.InstancedMesh(list[0].geometry, list[0].material, total);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let k = 0;
    for (const c of list) {
      for (let i = 0; i < c.count; i++, k++) {
        c.getMatrixAt(i, m4);
        whole.setMatrixAt(k, m4.premultiply(c.matrix));
        if (c.instanceColor) {
          c.getColorAt(i, col);
          whole.setColorAt(k, col);
        }
      }
    }
    whole.count = total;
    whole.instanceMatrix.needsUpdate = true;
    if (whole.instanceColor) whole.instanceColor.needsUpdate = true;
    copyLook(whole, list[0], ':whole');
    whole.position.set(0, 0, 0);
    whole.quaternion.identity();
    whole.scale.set(1, 1, 1);
    whole.updateMatrix();
    whole.computeBoundingSphere();
    group.add(whole);
    register(group, list, whole, far);
    made++;
  }
  return made;
}

const SHADOW_UNSAFE = ['ISLE_WIND', 'ISLE_LEAF', 'ISLE_CUT', 'ISLE_BUBBLE', 'ISLE_SECTION', 'ISLE_FADEY'];
/** an engine material whose shadow-pass depth depends on nothing but the triangles (no sway, cut, leaf rims, fades) */
export function shadowPlain(mat) {
  if (!mat || Array.isArray(mat) || !mat.userData?.isle || !mat.isShaderMaterial) return false;
  const d = mat.defines || {};
  return !SHADOW_UNSAFE.some((k) => k in d);
}

/**
 * Shadow merge: in the shadow pass a plain engine material only writes depth, so every static shadow caster under
 * `group` with such a material (whatever its colours and ramps) can cast from one position-only mesh per cell and
 * face side instead of one draw per material. The merged meshes are added to the group (so hiding the group hides
 * their shadow too) on the shadow layer only, and the sources leave the shadow layer. Only for groups whose meshes
 * never move, hide or change after the build. Instanced meshes are expanded (static ones only). Returns
 * { sources, draws, tris }.
 */
export function shadowMergeGroup(group, { cell = 32, layer = 1, maxInstTris = 20000 } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const srcs = [];
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const m = new THREE.Matrix4(), mi = new THREE.Matrix4();
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  group.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.layers.isEnabled(layer) || o.frustumCulled === false) return;
    if (/:whole$/.test(o.name)) return;
    for (let p = o; p && p !== group; p = p.parent) if (!p.visible) return;
    if (!shadowPlain(o.material)) return;
    const g = o.geometry;
    if (!g?.attributes?.position || g.morphAttributes?.position) return;
    const idx = g.index;
    const total = idx ? idx.count : g.attributes.position.count;
    const s0 = g.drawRange.start, cnt = Math.min(total - s0, g.drawRange.count);
    const n = o.isInstancedMesh ? o.count : 1;
    if (o.isInstancedMesh && (cnt / 3) * n > maxInstTris) return;
    const side = o.material.side;
    for (let k = 0; k < n; k++) {
      m.multiplyMatrices(inv, o.matrixWorld);
      if (o.isInstancedMesh) {
        o.getMatrixAt(k, mi);
        m.multiply(mi);
      }
      const P = g.attributes.position;
      for (let t = s0; t < s0 + cnt; t += 3) {
        let cx = 0, cz = 0;
        for (let q = 0; q < 3; q++) {
          tri[q].fromBufferAttribute(P, idx ? idx.getX(t + q) : t + q).applyMatrix4(m);
          w.copy(tri[q]).applyMatrix4(group.matrixWorld);
          cx += w.x;
          cz += w.z;
        }
        const key = `${side}|${Math.floor(cx / 3 / cell)}:${Math.floor(cz / 3 / cell)}`;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = { side, mat: o.material, pos: [] }));
        for (let q = 0; q < 3; q++) b.pos.push(tri[q].x, tri[q].y, tri[q].z);
      }
    }
    srcs.push(o);
  });
  let draws = 0, tris = 0;
  for (const [key, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.name = `${group.name}:shadow:${key}`;
    mesh.layers.set(layer);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    draws++;
    tris += b.pos.length / 9;
  }
  for (const o of srcs) o.layers.disable(layer);
  return { sources: srcs.length, draws, tris };
}
