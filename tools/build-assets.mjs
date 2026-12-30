// Turns the downloaded CC0/CC-BY packs into the small files the game ships.
// Usage: node build-assets.mjs <downloads dir> <public dir>
import fs from 'fs'; import path from 'path'; import sharp from 'sharp';
import { NodeIO, Document, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, weld, flatten, join, simplify, quantize, reorder, transformPrimitive, clearNodeTransform } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
const [dl, pub] = process.argv.slice(2);
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const compress = async (doc, out) => {
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize());
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(out, doc); console.log(path.basename(out), (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
};

// ---- Kenney cars: keep body + 4 wheels, geometry only (the palette texture is shared)
const carDir = path.join(dl, 'x_car/Models/GLB format');
const CARS = ['race', 'race-future', 'sedan-sports', 'hatchback-sports', 'suv-luxury', 'truck', 'police'];
fs.copyFileSync(path.join(carDir, 'Textures/colormap.png'), path.join(pub, 'models/cars/palette.png'));
for (const c of CARS) {
  const doc = await io.read(path.join(carDir, c + '.glb'));
  // bake KHR_texture_transform into the UVs, then drop the texture
  for (const m of doc.getRoot().listMaterials()) {
    const tr = m.getBaseColorTextureInfo()?.getExtension('KHR_texture_transform');
    if (tr) console.log(c, 'uv transform', tr.getOffset(), tr.getScale());
    m.setBaseColorTexture(null);
  }
  await doc.transform(dedup(), weld(), prune({ keepAttributes: true }));
  await compress(doc, path.join(pub, 'models/cars', c + '.glb'));
}

// ---- Concept car: exterior only, 6 materials, 4 wheel nodes
{
  const doc = await io.read(path.join(dl, 'concept.glb')); const root = doc.getRoot();
  const KEEP = [[/^Paint 1/, 'paint'], [/^Paint 2/, 'trim'], [/^(Glass|Mirror)/, 'glass'], [/^(Brakelight|Signallight)/, 'tail'], [/^Headlight/, 'head'], [/^(Rim|Disc|Hardware)/, 'rim'], [/./, 'dark']];
  const mats = {}; for (const n of ['paint', 'trim', 'glass', 'tail', 'head', 'rim', 'dark']) mats[n] = doc.createMaterial(n);
  const drop = /^Interior|Wiper|BrakePad|License|Gasket|HoodInterior|HoodUnder|Pedal|Engine/;
  const nodes = root.listNodes(); const wheels = nodes.filter(n => /^Wheel(Front|Rear)[LR]$/.test(n.getName()));
  for (const n of nodes) if (drop.test(n.getName())) { n.setMesh(null); }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const old = p.getMaterial()?.getName() || 'dark'; p.setMaterial(mats[KEEP.find(k => k[0].test(old))[1]]);
    for (const s of p.listSemantics()) if (!/POSITION|NORMAL/.test(s)) p.setAttribute(s, null);
    p.setExtension('KHR_materials_variants', null);
  }
  for (const e of root.listExtensionsUsed()) e.dispose();
  const scene = root.listScenes()[0]; const out = doc.createNode('car'); scene.addChild(out);
  const bake = (n, inv) => n.traverse(c => { const m = c.getMesh(); if (!m) return; });
  // world-space bake into body + wheel groups
  const mul = (a, b) => { const o = Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  const isWheelChild = new Map(); for (const w of wheels) w.traverse(c => isWheelChild.set(c, w));
  const groups = new Map(); const add = (name, piv) => { const n = doc.createNode(name).setTranslation(piv); const m = doc.createMesh(name); n.setMesh(m); out.addChild(n); return { n, m, piv }; };
  const all = []; root.listNodes().forEach(n => { if (n.getMesh() && n !== out) all.push([n, n.getWorldMatrix(), n.getMesh()]); });
  groups.set(null, add('body', [0, 0, 0]));
  for (const w of wheels) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const v = [0, 0, 0];
    for (const [n, M, mesh] of all) if (isWheelChild.get(n) === w) for (const p of mesh.listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { const q = M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + M[12 + k]; lo[k] = Math.min(lo[k], q); hi[k] = Math.max(hi[k], q); } } }
    const c = lo.map((l, k) => (l + hi[k]) / 2); groups.set(w, add(w.getName().replace('Wheel', 'wheel-').toLowerCase(), c)); console.log(w.getName(), c.map(x => x.toFixed(2)), hi.map((h, k) => (h - lo[k]).toFixed(2)));
  }
  for (const [n, M, mesh] of all) {
    const g = groups.get(isWheelChild.get(n) || null); const T = [...M]; for (let k = 0; k < 3; k++) T[12 + k] -= g.piv[k];
    for (const p of mesh.listPrimitives()) { const q = p.clone(); for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone()); transformPrimitive(q, T); g.m.addPrimitive(q); }
    n.setMesh(null);
  }
  for (const c of scene.listChildren()) if (c !== out) scene.removeChild(c);
  await doc.transform(prune({ propertyTypes: [PropertyType.NODE, PropertyType.MESH, PropertyType.PRIMITIVE, PropertyType.ACCESSOR, PropertyType.TEXTURE], keepLeaves: false }), dedup({ propertyTypes: [PropertyType.ACCESSOR] }), join({ keepNamed: true }), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.22, error: 0.0035 }), prune());
  let t = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { t += p.getIndices().getCount() / 3; } console.log('concept tris', t, 'prims', root.listMeshes().map(m => m.getName() + ':' + m.listPrimitives().map(p => p.getMaterial().getName())).join(' | '));
  await compress(doc, path.join(pub, 'models/cars/concept.glb'));
}

// ---- Scenery: every prop becomes one vertex-coloured mesh (one material for everything)
const N = 'x_nature/Models/GLTF format/', C = 'x_city/Models/GLB format/', R = 'x_racing/Models/glTF format/';
const PROPS = { };
for (const f of ['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineRoundA', 'tree_pineRoundC', 'tree_pineDefaultA', 'tree_oak', 'tree_default', 'tree_fat', 'tree_detailed', 'tree_palmDetailedTall', 'tree_palmDetailedShort', 'tree_palmBend', 'cactus_tall', 'cactus_short', 'rock_largeA', 'rock_largeC', 'rock_largeE', 'rock_tallA', 'rock_tallC', 'rock_tallH', 'rock_smallB', 'rock_smallE', 'stone_largeB', 'stone_tallD', 'plant_bush', 'plant_bushLarge', 'plant_bushDetailed', 'grass_large', 'flower_redA', 'flower_yellowB', 'flower_purpleA', 'log', 'stump_old', 'tent_detailedOpen']) PROPS[f] = N + f + '.glb';
for (const f of 'abcdefghijklmn') PROPS['building-' + f] = C + `building-${f}.glb`;
for (const f of 'abcde') PROPS['building-skyscraper-' + f] = C + `building-skyscraper-${f}.glb`;
for (const f of ['grandStandCovered', 'grandStand', 'billboard', 'overheadRoundColored', 'overheadLights', 'lightColored', 'lightRedDouble', 'flagCheckers', 'pitsGarage', 'pitsOffice', 'tentLong', 'pylon', 'barrierRed', 'barrierWhite']) PROPS[f] = R + f + '.gltf';
const pack = new Document(); const buf = pack.createBuffer(); const ps = pack.createScene(); const pm = pack.createMaterial('prop');
const lin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
for (const [name, file] of Object.entries(PROPS)) {
  const doc = await io.read(path.join(dl, file)); const pos = [], nor = [], col = []; const v = [0, 0, 0], u = [0, 0];
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue; const M = n.getWorldMatrix();
    for (const p of n.getMesh().listPrimitives()) {
      const mat = p.getMaterial(); const base = mat ? mat.getBaseColorFactor() : [1, 1, 1, 1]; const tex = mat?.getBaseColorTexture(); let px = null; const tt = mat?.getBaseColorTextureInfo()?.getExtension('KHR_texture_transform');
      if (tex) px = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const P = p.getAttribute('POSITION'), Nn = p.getAttribute('NORMAL'), U = p.getAttribute('TEXCOORD_0'), I = p.getIndices(); const cnt = I ? I.getCount() : P.getCount();
      for (let k = 0; k < cnt; k++) {
        const i = I ? I.getScalar(k) : k; P.getElement(i, v); for (let a = 0; a < 3; a++) pos.push(M[a] * v[0] + M[4 + a] * v[1] + M[8 + a] * v[2] + M[12 + a]);
        Nn.getElement(i, v); const nn = [0, 1, 2].map(a => M[a] * v[0] + M[4 + a] * v[1] + M[8 + a] * v[2]); const l = Math.hypot(...nn) || 1; nor.push(...nn.map(x => x / l));
        let c = base.slice(0, 3), glow = 1;
        if (px && U) {
          U.getElement(i, u); if (tt) { const s = tt.getScale(), o = tt.getOffset(); u[0] = u[0] * s[0] + o[0]; u[1] = u[1] * s[1] + o[1]; }
          const X = Math.min(px.info.width - 1, Math.max(0, Math.floor(u[0] * px.info.width))), Y = Math.min(px.info.height - 1, Math.max(0, Math.floor(u[1] * px.info.height))); const o = (Y * px.info.width + X) * 4;
          const s = [px.data[o] / 255, px.data[o + 1] / 255, px.data[o + 2] / 255]; c = s.map((x, a) => lin(x) * base[a]);
          if (name.startsWith('building') && X >= 256 && X < 384 && Y >= 128 && Y < 256) glow = 0; // window swatches -> alpha 0 marks "lit at night"
        }
        if (/glass|light|lamp/i.test(mat?.getName() || '') && !name.startsWith('building')) glow = 0;
        col.push(...c, glow);
      }
    }
  }
  const acc = (arr, type) => pack.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const prim = pack.createPrimitive().setMaterial(pm).setAttribute('POSITION', acc(new Float32Array(pos), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(nor), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(col), 'VEC4'));
  ps.addChild(pack.createNode(name).setMesh(pack.createMesh(name).addPrimitive(prim)));
}
await pack.transform(weld()); await compress(pack, path.join(pub, 'models/props.glb'));

// ---- Ground textures
const T = { asphalt: ['asphalt_02', 1024, 80], grass: ['leafy_grass', 512, 70], sand: ['sand_01', 512, 72], snow: ['snow_02', 512, 72], concrete: ['concrete_floor_02', 512, 72] };
for (const [o, [f, s, q]] of Object.entries(T)) { const p = path.join(dl, 'tex', f + '.jpg'); if (fs.existsSync(p) && fs.statSync(p).size > 5000) { const r = await sharp(p).resize(s).webp({ quality: q }).toFile(path.join(pub, 'tex', o + '.webp')); console.log(o, r.size >> 10, 'KB', (await sharp(p).stats()).channels.slice(0, 3).map(c => c.mean | 0)); } else console.log('MISSING', f); }
await sharp(path.join(dl, 'tex/asphalt_nor.jpg')).resize(512).webp({ quality: 80 }).toFile(path.join(pub, 'tex/asphalt_n.webp'));
