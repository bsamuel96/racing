import * as THREE from 'three';
import { gltf, glowTexture } from './world.js';

// To add a car: drop the GLB in public/models/cars (wheels as 4 separate nodes named wheel-…, nose towards +Z) and add a line here.
// rear/front: plate position [height, z, tilt] in metres on the finished car.
export const CARS = [
  { id: 'concept', name: 'Vortex GT', kind: 'Supercar', len: 4.6, vmax: 64, acc: 13.5, grip: 21, w: 1 },
  { id: 'race', name: 'Formula R', kind: 'Monopost', len: 4.6, vmax: 62, acc: 14.2, grip: 22.8, paint: '13,1' },
  { id: 'race-future', name: 'Proto X', kind: 'Prototip', len: 4.7, vmax: 66, acc: 12.6, grip: 21.4, paint: '15,1' },
  { id: 'sedan-sports', name: 'Coupe RS', kind: 'Sport', len: 4.4, vmax: 62.5, acc: 13.6, grip: 21.6, paint: '13,1', glass: ['13,2'] },
  { id: 'hatchback-sports', name: 'Turbo Hatch', kind: 'Hot hatch', len: 4.2, vmax: 60, acc: 15, grip: 22.2, paint: '7,1' },
  { id: 'suv-luxury', name: 'Imperial', kind: 'SUV', len: 4.6, vmax: 61, acc: 13.9, grip: 21.9, paint: '9,1' },
  { id: 'truck', name: 'Pickup V8', kind: 'Camionetă', len: 4.8, vmax: 60.5, acc: 14.6, grip: 21.5, paint: '7,1' },
  { id: 'police', name: 'Interceptor', kind: 'Poliție', len: 4.7, vmax: 63.5, acc: 13.2, grip: 21.5, paint: '13,2' },
];
export const COLORS = ['#7b2ff7', '#e0231c', '#ff7a00', '#ffc800', '#1fa64a', '#1464e6', '#f1f1ee', '#17181c'];
export const carById = id => CARS.find(c => c.id === id) || CARS[0];

const cache = {}; let palette = null, shared = null;
const getPalette = () => palette ||= new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); ok({ w: i.width, h: i.height, d: g.getImageData(0, 0, i.width, i.height).data }); }; i.onerror = no; i.src = '/models/cars/palette.png'; });
const load = id => cache[id] ||= Promise.all([gltf.loadAsync(`/models/cars/${id}.glb`), getPalette()]).catch(e => { delete cache[id]; throw e; });

function sharedParts() {
  if (shared) return shared; const glow = glowTexture();
  const add = (color, o = 1) => new THREE.MeshBasicMaterial({ map: glow, color, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'); g.filter = 'blur(9px)'; g.fillStyle = '#000'; g.fillRect(15, 17, 34, 94);
  return shared = {
    plane: new THREE.PlaneGeometry(1, 1), glow, add, blob: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    beam: add('#fff1cf', .55), flame: new THREE.ConeGeometry(.13, 1.1, 10, 1, true).translate(0, .55, 0).rotateX(-Math.PI / 2),
  };
}

export function drawPlate(ctx, w, h, name) {
  const r = h * .14, b = w * .115; ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0c0c0e'; ctx.beginPath(); ctx.roundRect(0, 0, w, h, r * 1.3); ctx.fill();
  const m = h * .045; ctx.save(); ctx.beginPath(); ctx.roundRect(m, m, w - 2 * m, h - 2 * m, r); ctx.clip(); ctx.fillStyle = '#fbfbf7'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#0b3fa8'; ctx.fillRect(0, 0, b, h);
  ctx.fillStyle = '#ffd400'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; ctx.beginPath(); ctx.arc(b * .53 + Math.cos(a) * b * .27, h * .34 + Math.sin(a) * b * .27, b * .045, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = `700 ${h * .27}px "Barlow Condensed", sans-serif`; ctx.fillText('RO', b * .53, h * .86); ctx.restore();
  const t = (name || 'PILOT').toLocaleUpperCase('ro'), room = w - b - h * .3; let s = h * .92; ctx.font = `700 ${s}px "Barlow Condensed", sans-serif`; const tw = ctx.measureText(t).width; ctx.fillStyle = '#101014'; ctx.save(); ctx.translate(b + (w - b) / 2, h * .5); const q = Math.min(1.12, room / tw); ctx.scale(q, Math.min(1, q * 1.35)); ctx.fillText(t, 0, s * .34); ctx.restore();
}

export async function buildCar(id, color, name, opt = {}) {
  const spec = carById(id), [g, pal] = await load(spec.id), S = sharedParts(), trash = [], keep = o => (trash.push(o), o);
  const root = new THREE.Group(), body = new THREE.Group(), src = g.scene.clone(true); root.rotation.order = 'YXZ'; src.updateMatrixWorld(true);
  const wheels = {}; const names = o => { while (o) { const m = /^wheel-(front|back|rear)-?(left|right|l|r)$/.exec(o.name); if (m) return (m[1] === 'front' ? 'f' : 'b') + m[2][0]; o = o.parent; } };
  const paintMats = [], paintGeo = []; const col = new THREE.Color();
  // mark meshes, convert palette UVs to vertex colours
  const meshes = []; src.traverse(o => o.isMesh && meshes.push(o));
  const M = spec.id === 'concept' ? {
    paint: keep(new THREE.MeshPhysicalMaterial({ metalness: .45, roughness: .34, clearcoat: 1, clearcoatRoughness: .06 })), trim: keep(new THREE.MeshStandardMaterial({ color: '#17181d', metalness: .5, roughness: .4 })), glass: keep(new THREE.MeshStandardMaterial({ color: '#07090d', metalness: .85, roughness: .06 })),
    tail: keep(new THREE.MeshStandardMaterial({ color: '#4a0508', emissive: '#ff1420', emissiveIntensity: 1.1, roughness: .3 })), head: keep(new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf2ff', emissiveIntensity: 1.6 })), rim: keep(new THREE.MeshStandardMaterial({ color: '#9da2ac', metalness: .9, roughness: .3 })), dark: keep(new THREE.MeshStandardMaterial({ color: '#0d0d10', roughness: .8 })),
  } : null, toy = M ? null : keep(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: .15, roughness: .42, clearcoat: opt.low ? 0 : .8, clearcoatRoughness: .15 }));
  if (M) paintMats.push(M.paint);
  const box = new THREE.Box3(), holder = new THREE.Group();
  for (const o of meshes) {
    const w = names(o), geo = keep(o.geometry.clone()), m4 = o.matrixWorld.clone(); let piv = null;
    if (w) { let q = o; while (q && !/^wheel-/.test(q.name)) q = q.parent; piv = new THREE.Vector3().setFromMatrixPosition(q.matrixWorld); }
    for (const a of ['position', 'normal']) { const A = geo.attributes[a], f = new Float32Array(A.count * 3); for (let i = 0; i < A.count; i++) { f[i * 3] = A.getX(i); f[i * 3 + 1] = A.getY(i); f[i * 3 + 2] = A.getZ(i); } geo.setAttribute(a, new THREE.BufferAttribute(f, 3)); }
    if (piv) m4.premultiply(new THREE.Matrix4().makeTranslation(-piv.x, -piv.y, -piv.z)); geo.applyMatrix4(m4);
    let mat;
    if (M) mat = M[o.material.name] || M.dark; else {
      const U = geo.attributes.uv, c = new Float32Array(U.count * 3), mask = new Float32Array(U.count); mat = toy;
      for (let i = 0; i < U.count; i++) {
        const X = Math.min(pal.w - 1, U.getX(i) * pal.w | 0), Y = Math.min(pal.h - 1, U.getY(i) * pal.h | 0), key = (X >> 5) + ',' + (Y >> 7), q = (Y * pal.w + X) * 4; col.setRGB(pal.d[q] / 255, pal.d[q + 1] / 255, pal.d[q + 2] / 255, THREE.SRGBColorSpace);
        if (!w && key === spec.paint) { mask[i] = .72 + .28 * (1 - (Y & 127) / 127); } else if (!w && (key === '1,3' || spec.glass?.includes(key))) col.set('#10151d'); else if (!w && key === '7,2') col.set('#23252c'); else if (!w && key === '5,2') col.set('#121317');
        col.toArray(c, i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.deleteAttribute('uv'); if (!w) paintGeo.push([geo, mask]);
    }
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true;
    if (w) { (wheels[w] ||= Object.assign(new THREE.Group(), { piv })).add(mesh); } else holder.add(mesh);
    geo.computeBoundingBox(); const b = geo.boundingBox.clone(); if (piv) b.translate(piv); box.union(b);
  }
  const s = spec.len / (box.max.z - box.min.z), cz = (box.max.z + box.min.z) / 2; holder.scale.setScalar(s); holder.position.set(0, -box.min.y * s, -cz * s); body.add(holder); root.add(body);
  const spin = []; let radius = .3;
  for (const [k, w] of Object.entries(wheels)) { const steer = new THREE.Group(); steer.position.set(w.piv.x * s, (w.piv.y - box.min.y) * s, (w.piv.z - cz) * s); w.scale.setScalar(s); steer.add(w); root.add(steer); spin.push({ steer, w, front: k[0] === 'f' }); radius = steer.position.y || radius; }
  const width = (box.max.x - box.min.x) * s, tall = (box.max.y - box.min.y) * s, L = spec.len / 2;
  // plates: cast rays at the finished body to find where the bumper is
  root.updateMatrixWorld(true); const ray = new THREE.Raycaster(), pc = document.createElement('canvas'); pc.width = 512; pc.height = 118; const pt = keep(new THREE.CanvasTexture(pc)); pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8;
  const pm = keep(new THREE.MeshStandardMaterial({ map: pt, roughness: .45, transparent: true, emissive: '#ffffff', emissiveMap: pt, emissiveIntensity: .28 })), pw = spec.plate?.w || Math.min(1.2, width * .58), ph = pw * 118 / 512;
  const plates = []; for (const dir of [-1, 1]) {
    const fix = spec.plate?.[dir < 0 ? 'rear' : 'front']; let best = fix && { y: fix[0], z: fix[1], a: fix[2] || 0 };
    if (!best) { const hit = y => { let z = -1e9; for (const x of [-pw * .42, 0, pw * .42]) { ray.set(new THREE.Vector3(x, y, dir * 9), new THREE.Vector3(0, 0, -dir)); const h = ray.intersectObject(holder, true)[0]; if (h) z = Math.max(z, h.point.z * dir); } return z; };
      let sc = -1e9; for (let y = tall * .2; y < tall * .62; y += .04) { const a = hit(y - ph / 2), b = hit(y + ph / 2), c = hit(y); if (Math.min(a, b, c) < -100) continue; const v = Math.max(a, b, c) - Math.abs(a - b) * 1.5 - Math.abs(y - tall * .42) * .25; if (v > sc) { sc = v; best = { y, z: dir * (Math.max((a + b) / 2, c) + .02), a: Math.atan2(a - b, ph) }; } } }
    if (!best) continue; const p = new THREE.Mesh(S.plane, pm); p.scale.set(pw, ph, 1); p.rotation.order = 'YXZ'; p.rotation.set(-best.a, dir < 0 ? Math.PI : 0, 0); p.position.set(0, best.y, best.z); p.renderOrder = 1; body.add(p); plates.push(p); }
  // lights, shadow blob, nitro flames
  const blob = new THREE.Mesh(S.plane, S.blob); blob.rotation.x = -Math.PI / 2; blob.scale.set(width * 1.75, spec.len * 1.3, 1); blob.position.y = .035; root.add(blob);
  const tm = keep(S.add('#ff1a1a', .4)), hm = keep(S.add('#eaf3ff', opt.night ? .8 : .28)), flames = new THREE.Group(), fm = keep(new THREE.MeshBasicMaterial({ color: '#5ab8ff', transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), fi = keep(new THREE.MeshBasicMaterial({ color: '#d9c2ff', transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
  const ry = plates[0]?.position.y ?? tall * .4, rz = plates[0]?.position.z ?? -L, fy = plates[1]?.position.y ?? tall * .4, fz = plates[1]?.position.z ?? L;
  for (const x of [-1, 1]) {
    const t = new THREE.Mesh(S.plane, tm); t.scale.set(.95, .6, 1); t.position.set(x * width * .37, ry + .12, rz - .06); t.rotation.y = Math.PI; body.add(t);
    const h = new THREE.Mesh(S.plane, hm); h.scale.set(1.1, .8, 1); h.position.set(x * width * .36, fy + .1, fz + .05); body.add(h);
    for (const [m, q] of [[fm, 1], [fi, .55]]) { const f = new THREE.Mesh(S.flame, m); f.scale.setScalar(q); f.position.set(x * .3, Math.max(.22, ry - ph * .9), rz); flames.add(f); }
  }
  flames.visible = false; body.add(flames);
  if (opt.night) { const b = new THREE.Mesh(S.plane, S.beam); b.rotation.x = -Math.PI / 2; b.scale.set(6.5, 17, 1); b.position.set(0, .06, L + 7); root.add(b); }
  const car = {
    root, body, spec, width, tall, plate: plates[0], spinA: 0, roll: 0, pitch: 0,
    setColor(c) { col.set(c); for (const m of paintMats) m.color.copy(col); for (const [geo, mask] of paintGeo) { const A = geo.attributes.color; for (let i = 0; i < mask.length; i++) if (mask[i]) A.setXYZ(i, col.r * mask[i], col.g * mask[i], col.b * mask[i]); A.needsUpdate = true; } },
    setName(n) { drawPlate(pc.getContext('2d'), 512, 118, n); pt.needsUpdate = true; },
    // p: { x, y, z, h, vf, steer, brake, boost, slope, bank, tx, tz, slip }
    pose(p, dt) {
      const sh = Math.sin(p.h), ch = Math.cos(p.h), ft = sh * p.tx + ch * p.tz, fr = -sh * p.tz + ch * p.tx; root.position.set(p.x, p.y, p.z);
      const up = p.slope * ft - p.bank * fr, rt = p.slope * (-ch * p.tx + sh * p.tz) - p.bank * (ch * p.tz + sh * p.tx); root.rotation.set(-Math.atan(up), p.h, Math.atan(-rt));
      const acc = clampN((p.vf - (this.pv ?? p.vf)) / Math.max(dt, .004), 30); this.pv = p.vf; const e = Math.min(1, dt * 7);
      this.roll += (p.steer * Math.min(1, Math.abs(p.vf) / 28) * .055 - this.roll) * e; this.pitch += (-acc * .0016 - this.pitch) * e; body.rotation.set(this.pitch, 0, -this.roll); body.position.y = Math.abs(this.roll) * .25;
      this.spinA += p.vf * dt / radius; for (const w of spin) { w.w.rotation.x = this.spinA; if (w.front) w.steer.rotation.y = -p.steer * .42; }
      tm.opacity = p.brake > .2 ? 1 : opt.night ? .5 : .16; flames.visible = p.boost > .1; if (flames.visible) flames.scale.set(1, 1, .7 + p.boost * .7 + Math.random() * .5);
    },
    dispose() { root.removeFromParent(); for (const o of trash) o.dispose(); },
  };
  car.setColor(color); car.setName(name); return car;
}
const clampN = (v, m) => Math.max(-m, Math.min(m, v));
export const preload = ids => Promise.all(ids.map(load));
