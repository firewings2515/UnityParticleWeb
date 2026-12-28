import * as THREE from 'three';
import { MAX_MODEL_VERTICES, type BlendShape, type Clip, type Look, type ModelData, type ModelMesh, type ModelNode, type Track } from '../core/model';
import type { MeshData } from '../core/meshes';

// Three's own loaders read the file; this turns what they make of it into Unity's axes, as Unity's importer does: x is mirrored.

const EVERY = 1 / 60;
const flip = (m: THREE.Matrix4) => { const e = m.elements.slice(); for (const i of [1, 2, 3, 4, 8, 12]) e[i] = -e[i]; return new THREE.Matrix4().fromArray(e); };
/** Three rows of four. */
const rows = (m: THREE.Matrix4) => { const e = m.elements; return [0, 1, 2].flatMap(r => [e[r], e[r + 4], e[r + 8], e[r + 12]]); };
const original = (o: THREE.Object3D | THREE.Bone): string => String(o.userData.originalName ?? o.userData.name ?? o.name ?? '');

/** Reads an FBX or GLB file. Throws a message for the user. */
export async function loadModel(file: ArrayBuffer, name: string): Promise<ModelData> {
  const fbx = /\.fbx$/i.test(name), title = name.replace(/\.\w+$/, '');
  let scene: THREE.Object3D, clips: THREE.AnimationClip[], unit = 1;
  const files = new THREE.LoadingManager();
  let waiting = false, ready = () => {};
  const pictures = new Promise<void>(done => { ready = done; });
  files.onStart = () => { waiting = true; };
  files.onLoad = () => ready();
  // Only what is inside of the file is read; pictures beside it cannot be reached from here.
  files.setURLModifier(u => (/^(data|blob):/.test(u) ? u : 'data:,'));
  if (fbx) {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
    try { scene = new FBXLoader(files).parse(file, ''); } catch (e) { throw new Error(`無法讀取這個 FBX：${(e as Error).message}`); }
    if (waiting) await Promise.race([pictures, new Promise(done => setTimeout(done, 10000))]);
    clips = scene.animations; unit = (Number(scene.userData.unitScaleFactor) || 1) / 100;
  } else {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    try { const g = await new GLTFLoader(files).parseAsync(file, ''); scene = g.scene; clips = g.animations; } catch (e) { throw new Error(`無法讀取這個 GLB：${(e as Error).message}`); }
  }
  return rounded(await convert(scene, clips, title, unit, fbx));
}

/** As precise as Unity keeps numbers, so that a saved file is no different from the original. */
function rounded(m: ModelData): ModelData {
  const each = (v: number[]) => { for (let i = 0; i < v.length; i++) v[i] = +v[i].toPrecision(7); };
  for (const p of m.meshes) { each(p.mesh.positions); each(p.mesh.normals); each(p.mesh.uvs); if (p.mesh.colors) each(p.mesh.colors); if (p.skin) { each(p.skin.bind); each(p.skin.weights); } for (const s of p.shapes ?? []) { each(s.positions); each(s.normals); } }
  for (const c of m.clips) for (const k of c.tracks) { each(k.times); each(k.values); }
  return m;
}

export async function convert(scene: THREE.Object3D, clips: THREE.AnimationClip[], name: string, unit: number, fbx: boolean): Promise<ModelData> {
  const nodes: ModelNode[] = [], objects: THREE.Object3D[] = [], at = new Map<THREE.Object3D, number>();
  scene.updateMatrix();
  const add = (o: THREE.Object3D, parent: number) => {
    // For every further mesh that a bone moves, FBXLoader puts one more of the same bone around it.
    const id = (x: THREE.Object3D | null) => (x as { ID?: number } | null)?.ID;
    if (parent >= 0 && id(o) !== undefined && id(o) === id(o.parent)) { at.set(o, parent); for (const c of o.children) add(c, parent); return; }
    if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) return;
    // Whatever turns the whole file upright goes to the nodes at the top.
    if (parent < 0) { o.updateMatrix(); o.matrix.premultiply(scene.matrix).decompose(o.position, o.quaternion, o.scale); }
    const { position: p, quaternion: q, scale: s } = o, i = nodes.length;
    nodes.push({ name: original(o) || `Node ${i}`, parent, t: { x: -p.x * unit, y: p.y * unit, z: p.z * unit }, r: [q.x, -q.y, -q.z, q.w], s: { x: s.x, y: s.y, z: s.z } });
    objects.push(o); at.set(o, i);
    for (const c of o.children) add(c, i);
  };
  for (const c of [...scene.children]) add(c, -1);
  scene.updateMatrixWorld(true);

  const meshes: ModelMesh[] = [], maps = new Map<THREE.Texture, string>();
  for (const [i, o] of objects.entries()) {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) continue;
    meshes.push(await part(m, i, at, unit, fbx, maps, nodes));
  }
  if (!meshes.length) throw new Error('這個檔案裡沒有任何模型');
  joinPrimitives(meshes, nodes, objects);
  if (meshes.reduce((n, m) => n + m.mesh.positions.length / 3, 0) > MAX_MODEL_VERTICES) throw new Error(`模型超過 ${MAX_MODEL_VERTICES} 個頂點，請先簡化`);
  const byName = new Map(objects.map((o, i) => [o.name, i] as const).reverse()), byId = new Map(objects.map((o, i) => [o.uuid, i]));
  const top = nodes.map(n => n.parent < 0), turn = top.some(Boolean) ? scene.matrix : new THREE.Matrix4();
  const used = new Set<string>();
  return {
    name, nodes, meshes, clips: clips.map((c, k): Clip => {
      let title = c.name.includes('|') ? c.name.slice(c.name.lastIndexOf('|') + 1) : c.name;
      if (!title) title = `Clip ${k + 1}`;
      for (let n = 2, base = title; used.has(title); n++) title = `${base} ${n}`;
      used.add(title);
      return { name: title, length: c.duration, tracks: c.tracks.flatMap(t => (t.name.includes('.morphTargetInfluences') ? shapeTracks(t, byName, byId, meshes) : track(t, byName, byId, nodes, top, turn, unit))) };
    }),
  };
}

/** Weights of blend shapes: one of them in an FBX, all of a mesh together in a GLB. */
function shapeTracks(t: THREE.KeyframeTrack, byName: Map<string, number>, byId: Map<string, number>, meshes: ModelMesh[]): Track[] {
  const { nodeName, propertyIndex } = THREE.PropertyBinding.parseTrackName(t.name), node = byId.get(nodeName) ?? byName.get(nodeName), shapes = meshes.find(p => p.node === node)?.shapes;
  if (node === undefined || !shapes || !t.times.length) return [];
  const { times, values } = straight(t), wide = values.length / times.length;
  return (propertyIndex === undefined ? shapes.map((_, k) => k) : [Number(propertyIndex)]).flatMap((shape, k): Track[] => {
    if (!shapes[shape] || k >= wide) return [];
    const own = times.map((_, i) => values[i * wide + k] * 100), still = own.every(v => Math.abs(v - own[0]) < 1e-4);
    return [{ node, path: 'w', shape, times: still ? [0] : times, values: still ? [own[0]] : own }];
  });
}
/** Steps and splines become short straight lines. */
function straight(t: THREE.KeyframeTrack): { times: number[]; values: number[] } {
  const times = Array.from(t.times);
  if (t.getInterpolation() === THREE.InterpolateLinear) return { times, values: Array.from(t.values) };
  const run = (t as unknown as { createInterpolant(): { evaluate(time: number): ArrayLike<number> } }).createInterpolant(), end = times[times.length - 1], all = new Set(times);
  for (let k = Math.ceil(times[0] / EVERY); k * EVERY < end; k++) all.add(k * EVERY);
  const more = [...all].sort((a, b) => a - b);
  return { times: more, values: more.flatMap(x => Array.from(run.evaluate(x))) };
}

function track(t: THREE.KeyframeTrack, byName: Map<string, number>, byId: Map<string, number>, nodes: ModelNode[], top: boolean[], turn: THREE.Matrix4, unit: number): Track[] {
  const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name), node = byId.get(nodeName) ?? byName.get(nodeName);
  const path = ({ position: 't', quaternion: 'r', scale: 's' } as Record<string, 't' | 'r' | 's' | undefined>)[propertyName];
  if (node === undefined || !path || !t.times.length) return [];
  const size = path === 'r' ? 4 : 3, { times, values } = straight(t);
  const rotated = top[node] ? new THREE.Quaternion().setFromRotationMatrix(turn) : null;
  for (let k = 0; k < values.length; k += size) {
    if (path === 'r') {
      let q = new THREE.Quaternion(values[k], values[k + 1], values[k + 2], values[k + 3]).normalize();
      if (rotated) q = rotated.clone().multiply(q);
      const v = [q.x, -q.y, -q.z, q.w];
      // The short way round from the key before.
      if (k && v[0] * values[k - 4] + v[1] * values[k - 3] + v[2] * values[k - 2] + v[3] * values[k - 1] < 0) for (let i = 0; i < 4; i++) v[i] = -v[i];
      values.splice(k, 4, ...v);
    } else if (path === 't') {
      const p = new THREE.Vector3(values[k], values[k + 1], values[k + 2]);
      if (top[node]) p.applyMatrix4(turn);
      values.splice(k, 3, -p.x * unit, p.y * unit, p.z * unit);
    }
  }
  // What never moves away from the first key needs only that one.
  const still = values.every((v, k) => Math.abs(v - values[k % size]) < 1e-6);
  if (still) {
    const n = nodes[node], rest = path === 'r' ? n.r : [n[path].x, n[path].y, n[path].z];
    if (rest.every((v, k) => Math.abs(v - values[k]) < 1e-6)) return [];
    return [{ node, path, times: [0], values: values.slice(0, size) }];
  }
  return [{ node, path, times, values }];
}

async function part(m: THREE.SkinnedMesh, node: number, at: Map<THREE.Object3D, number>, unit: number, fbx: boolean, maps: Map<THREE.Texture, string>, nodes: ModelNode[]): Promise<ModelMesh> {
  const g = m.geometry, get = (n: string) => g.getAttribute(n) as THREE.BufferAttribute | undefined, p = get('position')!;
  if (!get('normal')) g.computeVertexNormals();
  const n = get('normal')!, uv = get('uv'), color = get('color'), joints = m.isSkinnedMesh ? get('skinIndex') : undefined, share = joints && get('skinWeight');
  const mesh: MeshData = { name: original(m), positions: [], normals: [], uvs: [], triangles: [] }, indices: number[] = [], weights: number[] = [], colors: number[] = [];
  const morphs = g.morphAttributes.position ?? [], turns = g.morphAttributes.normal ?? [], names = Object.entries(m.morphTargetDictionary ?? {}), moved: number[][] = morphs.map(() => []);
  const change = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, base: THREE.BufferAttribute, i: number, k: number) => (!a ? [0, 0, 0] : g.morphTargetsRelative ? [-a.getX(i) * k, a.getY(i) * k, a.getZ(i) * k] : [(base.getX(i) - a.getX(i)) * k, (a.getY(i) - base.getY(i)) * k, (a.getZ(i) - base.getZ(i)) * k]);
  // An FBX comes with three vertices for every triangle; those that are the same in everything become one.
  const known = new Map<string, number>(), made = new Int32Array(p.count).fill(-1), linear = new THREE.Color();
  const vertex = (i: number) => {
    if (made[i] >= 0) return made[i];
    const v = [-p.getX(i) * unit, p.getY(i) * unit, p.getZ(i) * unit, -n.getX(i), n.getY(i), n.getZ(i), uv ? uv.getX(i) : 0, uv ? (fbx ? uv.getY(i) : 1 - uv.getY(i)) : 0];
    const c = color ? [color.getX(i), color.getY(i), color.getZ(i), color.itemSize > 3 ? color.getW(i) : 1] : [], b = joints ? [joints.getX(i), joints.getY(i), joints.getZ(i), joints.getW(i)] : [], w = share ? [share.getX(i), share.getY(i), share.getZ(i), share.getW(i)] : [];
    const s = morphs.map((a, k) => [...change(a, p, i, unit), ...change(turns[k], n, i, 1)]);
    const key = [...v, ...c, ...b, ...w, ...s.flat()].map(x => x.toFixed(6)).join();
    let k = fbx ? known.get(key) : undefined;
    if (k === undefined) {
      k = mesh.positions.length / 3; known.set(key, k);
      mesh.positions.push(v[0], v[1], v[2]); mesh.normals.push(v[3], v[4], v[5]); mesh.uvs.push(v[6], v[7]);
      if (color) { linear.setRGB(c[0], c[1], c[2]); if (fbx) linear.convertLinearToSRGB(); colors.push(linear.r, linear.g, linear.b, c[3]); }
      const sum = w.reduce((a, x) => a + x, 0) || 1;
      s.forEach((x, k) => { for (const y of x) moved[k].push(y); });
      if (joints) { indices.push(...b); weights.push(...(w.some(x => x) ? w.map(x => x / sum) : [1, 0, 0, 0])); }
    }
    return made[i] = k;
  };
  const materials = ([] as THREE.Material[]).concat(m.material), count = g.index?.count ?? p.count, corner = (i: number) => vertex(g.index ? g.index.getX(i) : i);
  const groups = Array.isArray(m.material) && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }], starts: number[] = [], looks: Look[] = [];
  for (const which of [...new Set(groups.map(x => x.materialIndex ?? 0))].sort((a, b) => a - b)) {
    starts.push(mesh.triangles.length / 3);
    for (const x of groups) if ((x.materialIndex ?? 0) === which) for (let i = x.start; i + 2 < Math.min(count, x.start + x.count); i += 3) mesh.triangles.push(corner(i), corner(i + 2), corner(i + 1));
    looks.push(await look(materials[which] as THREE.MeshStandardMaterial | undefined, maps));
  }
  if (starts.length > 1) mesh.groups = starts;
  if (color) mesh.colors = colors;
  const out: ModelMesh = { name: mesh.name, node, mesh, looks };
  if (m.isSkinnedMesh && m.skeleton && joints) {
    const bones = m.skeleton.bones.map(b => at.get(b) ?? 0), bind = m.skeleton.boneInverses.flatMap(b => { const x = flip(b.clone().multiply(m.bindMatrix)), e = rows(x); for (const k of [3, 7, 11]) e[k] *= unit; return e; });
    out.skin = { bones, bind, root: rootOf(bones, nodes), indices, weights };
  }
  if (morphs.length) {
    // Unity shows these with a skinned renderer as well, only without bones.
    out.skin ??= { bones: [], bind: [], root: -1, indices: [], weights: [] };
    const soft = turns.length ? null : softNormals(mesh);
    out.shapes = moved.map((all, k): BlendShape => {
      const shape: BlendShape = { name: names.find(([, at]) => at === k)?.[0] ?? `Shape ${k + 1}`, weight: (m.morphTargetInfluences?.[k] ?? 0) * 100, vertices: [], positions: [], normals: [] };
      if (soft && fbx) { const to = soft(mesh.positions.map((x, i) => x + all[Math.floor(i / 3) * 6 + i % 3])), from = soft(mesh.positions); for (let i = 0; i < to.length; i++) all[Math.floor(i / 3) * 6 + 3 + i % 3] = to[i] - from[i]; }
      for (let i = 0; i < all.length; i += 6) if (all.slice(i, i + 6).some(x => Math.abs(x) > 1e-7)) { shape.vertices.push(i / 6); shape.positions.push(all[i], all[i + 1], all[i + 2]); shape.normals.push(all[i + 3], all[i + 4], all[i + 5]); }
      return shape;
    });
  }
  return out;
}

/** An FBX leaves out how the shapes turn the normals. Measured: Unity works them out anew for every shape, smooth wherever two polygons meet at 60 degrees or less, by the area of the polygons. */
function softNormals(mesh: MeshData): (positions: number[]) => number[] {
  const { triangles, positions } = mesh, places = new Map<string, number>(), count = positions.length / 3, place = Array.from({ length: count }, (_, i) => {
    const key = [0, 1, 2].map(k => positions[i * 3 + k].toFixed(6)).join();
    if (!places.has(key)) places.set(key, places.size);
    return places.get(key)!;
  });
  const cross = (p: number[], t: number, out: THREE.Vector3) => { const [a, b, c] = [0, 1, 2].map(k => triangles[t * 3 + k] * 3); return out.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]).cross(new THREE.Vector3(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2])); };
  // The loader cuts polygons up into triangles that follow each other; these belong together.
  const polygon: number[] = [], one = new THREE.Vector3(), other = new THREE.Vector3();
  for (let t = 0, n = -1; t * 3 < triangles.length; t++) {
    const shared = t ? [0, 1, 2].filter(k => triangles.slice(t * 3 - 3, t * 3).includes(triangles[t * 3 + k])).length : 0;
    if (shared !== 2 || cross(positions, t, one).normalize().dot(cross(positions, t - 1, other).normalize()) < 0.999) n++;
    polygon.push(n);
  }
  const around: Set<number>[] = Array.from({ length: places.size }, () => new Set());
  triangles.forEach((v, corner) => around[place[v]].add(polygon[Math.floor(corner / 3)]));
  return p => {
    const faces = Array.from({ length: (polygon.at(-1) ?? -1) + 1 }, () => new THREE.Vector3()), out = new Array<number>(count * 3).fill(0), sum = new THREE.Vector3();
    polygon.forEach((f, t) => faces[f].add(cross(p, t, one)));
    const size = faces.map(f => f.length());
    triangles.forEach((v, corner) => {
      const own = polygon[Math.floor(corner / 3)];
      sum.set(0, 0, 0);
      for (const f of around[place[v]]) if (faces[f].dot(faces[own]) >= (0.5 - 1e-6) * size[f] * size[own]) sum.add(faces[f]);
      sum.normalize();
      out[v * 3] += sum.x; out[v * 3 + 1] += sum.y; out[v * 3 + 2] += sum.z;
    });
    for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; for (let k = 0; k < 3; k++) out[i + k] /= l; }
    return out;
  };
}

/** Unity takes the bone that has all others below it. */
function rootOf(bones: number[], nodes: ModelNode[]): number {
  const depth = (i: number) => { let d = 0; for (let p = nodes[i].parent; p >= 0; p = nodes[p].parent) d++; return d; };
  return bones.length ? bones.reduce((best, b) => (depth(b) < depth(best) ? b : best)) : -1;
}

/** Parts of one glTF mesh with a material each are one mesh with submeshes in Unity. */
function joinPrimitives(meshes: ModelMesh[], nodes: ModelNode[], objects: THREE.Object3D[]) {
  for (let i = 0; i < meshes.length; i++) for (let k = i + 1; k < meshes.length; k++) {
    const a = meshes[i], b = meshes[k], parent = objects[a.node].parent;
    if (!parent || parent !== objects[b.node].parent || !(parent as THREE.Group).isGroup || !parent.userData.name && parent.name !== objects[a.node].name.replace(/_\d+$/, '') || JSON.stringify(a.skin?.bones) !== JSON.stringify(b.skin?.bones) || !a.mesh.colors !== !b.mesh.colors || JSON.stringify(a.shapes?.map(s => s.name)) !== JSON.stringify(b.shapes?.map(s => s.name))) continue;
    const { x, y, z } = nodes[b.node].t; // Primitives have no place of their own.
    if (x || y || z || parent.children.some(c => !(c as THREE.Mesh).isMesh)) continue;
    const from = a.mesh.positions.length / 3, first = a.mesh.triangles.length / 3, push = (to: number[], add: number[]) => { for (const v of add) to.push(v); };
    a.mesh.groups = [...(a.mesh.groups ?? [0]), ...(b.mesh.groups ?? [0]).map(g => g + first)];
    push(a.mesh.positions, b.mesh.positions); push(a.mesh.normals, b.mesh.normals); push(a.mesh.uvs, b.mesh.uvs); push(a.mesh.triangles, b.mesh.triangles.map(v => v + from));
    if (a.mesh.colors && b.mesh.colors) push(a.mesh.colors, b.mesh.colors);
    if (a.skin && b.skin) { push(a.skin.indices, b.skin.indices); push(a.skin.weights, b.skin.weights); }
    a.shapes?.forEach((s, k) => { const o = b.shapes![k]; push(s.vertices, o.vertices.map(v => v + from)); push(s.positions, o.positions); push(s.normals, o.normals); });
    a.looks.push(...b.looks); a.name = a.mesh.name = original(parent) || a.name;
    meshes.splice(k--, 1);
  }
}

const MAX_TEXTURE = 1024;
async function look(m: THREE.MeshStandardMaterial | undefined, maps: Map<THREE.Texture, string>): Promise<Look> {
  const c = (m?.color ?? new THREE.Color(1, 1, 1)).clone().convertLinearToSRGB(), map = m?.map;
  const out: Look = { color: { r: c.r, g: c.g, b: c.b, a: 1 }, map: '' };
  if (!map || typeof document === 'undefined') return out;
  if (!maps.has(map)) maps.set(map, await picture(map).catch(() => ''));
  out.map = maps.get(map)!;
  return out;
}
async function picture(map: THREE.Texture): Promise<string> {
  const image = map.image as (HTMLImageElement | ImageBitmap) | undefined;
  if (!image) return '';
  if (image instanceof HTMLImageElement) await image.decode();
  const k = Math.min(1, MAX_TEXTURE / Math.max(image.width, image.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(image.width * k)); c.height = Math.max(1, Math.round(image.height * k));
  c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
