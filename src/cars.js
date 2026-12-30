import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gltf, glowTexture } from './world.js';

// To add a car: drop the GLB in public/models/cars (wheels as 4 separate nodes named wheel-…, nose towards +Z) and add a line here.
// rear/front: plate position [height, z, tilt] in metres on the finished car.
// sx/sy: wider/lower than the model, ws: wheel size, liv: livery (1 twin stripes, 2 rally slashes, 3 black roof, 4 white doors, 5 centre stripe), kit: body parts, rim/ring: wheel colours.
export const CARS = [
  { id: 'concept', name: 'Vortex GT', kind: 'Supercar', len: 4.6, vmax: 64, acc: 13.5, grip: 21, w: 1 },
  { id: 'race', name: 'Formula R', kind: 'Monopost', len: 4.6, vmax: 62, acc: 14.2, grip: 22.8, paint: '13,1', liv: 5, sx: 1.1, sy: .9, rim: '#20222a', ring: '#ff3b30' },
  { id: 'race-future', name: 'Proto X', kind: 'Prototip', len: 4.7, vmax: 66, acc: 12.6, grip: 21.4, paint: '15,1', liv: 5, sx: 1.12, sy: .84, rim: '#e8ebf2', ring: '#19d3ff' },
  { id: 'sedan-sports', name: 'Coupe RS', kind: 'Sport', len: 4.4, vmax: 62.5, acc: 13.6, grip: 21.6, paint: '13,1', glass: ['13,2'], liv: 1, sx: 1, sy: .76, ws: .84, kit: ['lip', 'skirts', 'diffuser'], rim: '#d5dae4' },
  { id: 'hatchback-sports', name: 'Turbo Hatch', kind: 'Hot hatch', len: 4.2, vmax: 60, acc: 15, grip: 22.2, paint: '7,1', liv: 2, sx: 1.1, sy: .84, ws: .96, kit: ['lip', 'skirts', 'diffuser', 'wing'], rim: '#f4f4f0' },
  { id: 'suv-luxury', name: 'Imperial', kind: 'SUV', len: 4.6, vmax: 61, acc: 13.9, grip: 21.9, paint: '9,1', liv: 3, sx: .97, sy: .82, ws: .98, kit: ['lip', 'skirts', 'diffuser', 'rails'], rim: '#c9a45c' },
  { id: 'truck', name: 'Pickup V8', kind: 'Camionetă', len: 4.8, vmax: 60.5, acc: 14.6, grip: 21.5, paint: '7,1', liv: 1, sx: .97, sy: .84, ws: 1.04, kit: ['lip', 'skirts', 'bar'], rim: '#2a2c34' },
  { id: 'police', name: 'Interceptor', kind: 'Poliție', len: 4.7, vmax: 63.5, acc: 13.2, grip: 21.5, paint: '13,2', liv: 4, sx: 1, sy: .8, ws: .92, kit: ['lip', 'skirts', 'diffuser'], rim: '#d5dae4', plate: { front: [.55, 2.4] } },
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
    beam: add('#fff1cf', .55), shield: new THREE.SphereGeometry(1, 24, 16), shieldMat: new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying float r;void main(){vec4 q=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);r=1.-abs(dot(n,normalize(-q.xyz)));gl_Position=projectionMatrix*q;}', fragmentShader: 'varying float r;void main(){gl_FragColor=vec4(1.,.31,.72,pow(r,2.2)*.85+.05);\n#include <colorspace_fragment>\n}' }),
    flame: new THREE.ConeGeometry(.13, 1.1, 10, 1, true).translate(0, .55, 0).rotateX(-Math.PI / 2),
  };
}

// ---------- wheels, body kit and shader for the low-poly cars ----------
const tint = (g, color, kind = 0) => { if (g.index) g = g.toNonIndexed(); const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1)); g.deleteAttribute('uv'); return g; };
const lathe = (p, color, seg = 26) => tint(new THREE.LatheGeometry(p.map(q => new THREE.Vector2(q[0], q[1])), seg).rotateZ(-Math.PI / 2), color), block = (w, h, d, x, y, z, color, kind) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, kind);
const wheelCache = {}; let wheelMat = null;
function wheelGeo(rim, ring) { // radius 1, half width 1, outer face towards +x
  return wheelCache[rim + ring] ||= (() => {
    const dark = '#24262d', parts = [lathe([[.7, -.96], [.9, -1], [.98, -.8], [1, -.5], [1, .5], [.98, .8], [.9, 1], [.72, .96]], '#0b0b0d'), lathe([[.74, .97], [.7, 1.02], [.64, .98], [.62, .3], [0, .3]], dark), lathe([[0, -.7], [.72, -.9]], dark), lathe([[.755, .985], [.7, 1.05], [.655, 1]], rim), lathe([[.5, .34], [0, .36]], '#8b909b', 20), lathe([[.17, .7], [.15, .92], [0, .95]], rim, 12)];
    if (ring) parts.push(lathe([[.9, 1.005], [.8, 1.01]], ring));
    for (let i = 0; i < 5; i++) for (const o of [-.13, .13]) parts.push(tint(new THREE.BoxGeometry(.24, .56, .085).translate(.8, .4, 0).rotateX(i / 5 * Math.PI * 2 + o), rim));
    return mergeGeometries(parts);
  })();
}
// dark rubber stays matt, bright metal shines: read from the vertex colour
const getWheelMat = () => wheelMat ||= Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), { onBeforeCompile: s => { s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n float lum = smoothstep(.01, .12, max(vColor.r, max(vColor.g, vColor.b))); roughnessFactor = mix(.92, .3, lum); metalnessFactor = mix(0., .75, lum);'); } });
function bodyKit(list, W, L, tall, low, axles, R, deck) {
  const c = '#0d0e11', metal = '#aab0bb', p = [];
  if (list.includes('lip')) p.push(block(W * .8, .05, .34, 0, low + .015, L - .09, c));
  if (list.includes('skirts')) { const a = axles[0] - R * 1.12, b = axles[1] + R * 1.12; for (const x of [-1, 1]) p.push(block(.12, .08, a - b, x * W * .455, low + .05, (a + b) / 2, c)); }
  if (list.includes('diffuser')) { p.push(block(W * .62, .04, .34, 0, low + .05, -L + .02, c)); for (const x of [-.27, -.14, 0, .14, .27]) p.push(block(.025, .14, .3, x * W, low + .1, -L, c)); }
  if (list.length) for (const x of [-1, 1]) for (const q of [0, .15]) p.push(tint(new THREE.CylinderGeometry(.062, .062, .2, 12, 1, true).rotateX(Math.PI / 2).translate(x * (W * .33 - q), low + .13, -L - .06), metal), tint(new THREE.CircleGeometry(.055, 12).rotateY(Math.PI).translate(x * (W * .33 - q), low + .13, -L - .1), '#1a0c08'));
  if (list.includes('wing')) { const y = tall + .16, z = -L + .42; p.push(tint(new THREE.BoxGeometry(W * .86, .04, .36).rotateX(.14).translate(0, y, z), c)); for (const x of [-1, 1]) p.push(block(.03, .2, .42, x * W * .43, y, z, c), block(.05, .3, .08, x * W * .24, y - .13, z + .06, c)); }
  if (list.includes('rails')) for (const x of [-1, 1]) p.push(block(.05, .05, L * .95, x * W * .3, tall + .05, -L * .18, metal));
  if (list.includes('bar')) { const y = tall + .1; p.push(block(W * .5, .06, .1, 0, y - .06, deck.roofZ, c)); for (const x of [-.18, -.06, .06, .18]) p.push(tint(new THREE.CylinderGeometry(.095, .095, .1, 14).rotateX(Math.PI / 2).translate(x * W, y + .04, deck.roofZ), c), tint(new THREE.CircleGeometry(.078, 14).translate(x * W, y + .04, deck.roofZ + .055), '#fff3cf', 2)); }
  return p.length ? mergeGeometries(p) : null;
}
// kind per vertex: 1 paint, 2 headlight, 3 tail light, 4 glass, 5/6 police lights
function toyMaterial(low, liv) {
  const u = { uC: { value: new THREE.Vector3() }, uS: { value: new THREE.Vector3(1, 1, 1) }, uAcc: { value: new THREE.Color('#fff') }, uT: { value: 0 }, uB: { value: 0 } }, m = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: .3, roughness: .36, clearcoat: low ? 0 : 1, clearcoatRoughness: .08 }); m.u = u;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind;uniform vec3 uC,uS;varying float vK;varying vec3 vL,vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=kind;vL=(position-uC)*uS;vO=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vK;varying vec3 vL,vO;uniform vec3 uAcc;uniform float uT,uB;
      float band(float x,float a,float b){float f=fwidth(x)+.002;return smoothstep(a-f,a+f,x)*(1.-smoothstep(b-f,b+f,x));}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      int kd=int(vK+.5);vec3 on=normalize(vO);if(kd==1){float w=0.,x=abs(vL.x),top=step(abs(on.x),.6),d=vL.z+vL.y*.55;
        ${{ 1: 'w=band(x,.09,.3)*top;', 2: 'w=max(band(d,-.5,-.34),max(band(d,-.28,-.2),band(d,-.15,-.11)))*(1.-top)+band(x,-1.,.1)*top;', 3: '', 4: 'w=0.;if(abs(on.x)>.6)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86),band(vL.z,-.36,.34));', 5: 'w=(band(x,-1.,.12)+band(x,.17,.22))*top;' }[liv] || ''}
        diffuseColor.rgb=mix(diffuseColor.rgb,uAcc,clamp(w,0.,1.));${liv === 3 ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.012,.016),smoothstep(.27,.29,vL.y));' : ''}}`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n if(kd==4){roughnessFactor=.06;metalnessFactor=.7;}else if(kd==0){roughnessFactor=.55;metalnessFactor=.2;}')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if(kd==2)totalEmissiveRadiance+=vec3(1.,.95,.82)*1.5;else if(kd==3)totalEmissiveRadiance+=vec3(1.,.03,.05)*(.55+uB*2.);
      else if(kd==5)totalEmissiveRadiance+=vec3(1.,.02,.05)*(step(0.,sin(uT*11.))*3.+.1);else if(kd==6)totalEmissiveRadiance+=vec3(.05,.2,1.)*(step(sin(uT*11.),0.)*3.+.1);`);
  };
  m.customProgramCacheKey = () => 'toy' + liv + !!low; return m;
}

export function drawPlate(ctx, w, h, name) {
  const r = h * .14, b = w * .115; ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0c0c0e'; ctx.beginPath(); ctx.roundRect(0, 0, w, h, r * 1.3); ctx.fill();
  const m = h * .045; ctx.save(); ctx.beginPath(); ctx.roundRect(m, m, w - 2 * m, h - 2 * m, r); ctx.clip(); ctx.fillStyle = '#fbfbf7'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#0b3fa8'; ctx.fillRect(0, 0, b, h);
  ctx.fillStyle = '#ffd400'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; ctx.beginPath(); ctx.arc(b * .53 + Math.cos(a) * b * .27, h * .34 + Math.sin(a) * b * .27, b * .045, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = `700 ${h * .27}px "Barlow Condensed", sans-serif`; ctx.fillText('RO', b * .53, h * .86); ctx.restore();
  // centre the visible letters (not the font box) in the white area; names with Ș, Ț, Ă shrink a little so the marks stay on the plate
  const t = (name || 'PILOT').toLocaleUpperCase('ro'), room = w - b - h * .3; ctx.save(); ctx.font = `700 ${h * .92}px "Barlow Condensed", sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#101014';
  const k = ctx.measureText(t), L = -k.actualBoundingBoxLeft, R = k.actualBoundingBoxRight, up = k.actualBoundingBoxAscent, down = Math.max(0, k.actualBoundingBoxDescent), cap = ctx.measureText('H').actualBoundingBoxAscent;
  let q = Math.min(1.12, room / Math.max(1, R - L)); const v = Math.min(1, q * 1.35, h * .84 / (up + down)); q = Math.min(q, v * 1.15);
  const y = Math.max(h * .08 + up * v, Math.min(h * .92 - down * v, h / 2 + cap * v / 2)); ctx.translate((b + w - m) / 2, y); ctx.scale(q, v); ctx.fillText(t, -(L + R) / 2, 0); ctx.restore();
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
  } : null, toy = M ? null : keep(toyMaterial(opt.low, spec.liv));
  if (M) paintMats.push(M.paint);
  const box = new THREE.Box3(), holder = new THREE.Group();
  for (const o of meshes) {
    const w = names(o), geo = keep(o.geometry.clone()), m4 = o.matrixWorld.clone(); let piv = null;
    if (w) { let q = o; while (q && !/^wheel-/.test(q.name)) q = q.parent; piv = new THREE.Vector3().setFromMatrixPosition(q.matrixWorld); }
    for (const a of ['position', 'normal']) { const A = geo.attributes[a], f = new Float32Array(A.count * 3); for (let i = 0; i < A.count; i++) { f[i * 3] = A.getX(i); f[i * 3 + 1] = A.getY(i); f[i * 3 + 2] = A.getZ(i); } geo.setAttribute(a, new THREE.BufferAttribute(f, 3)); }
    if (piv) m4.premultiply(new THREE.Matrix4().makeTranslation(-piv.x, -piv.y, -piv.z)); geo.applyMatrix4(m4);
    let mat;
    if (M) mat = M[o.material.name] || M.dark; else {
      const U = geo.attributes.uv, c = new Float32Array(U.count * 3), mask = new Float32Array(U.count), kind = new Float32Array(U.count); mat = toy;
      for (let i = 0; i < U.count; i++) {
        const X = Math.min(pal.w - 1, U.getX(i) * pal.w | 0), Y = Math.min(pal.h - 1, U.getY(i) * pal.h | 0), key = (X >> 5) + ',' + (Y >> 7), q = (Y * pal.w + X) * 4; col.setRGB(pal.d[q] / 255, pal.d[q + 1] / 255, pal.d[q + 2] / 255, THREE.SRGBColorSpace);
        if (!w && key === spec.paint) { mask[i] = .72 + .28 * (1 - (Y & 127) / 127); kind[i] = 1; } else if (!w && (key === '1,3' || spec.glass?.includes(key) && geo.attributes.position.getY(i) > .75)) { col.set('#0b0f16'); kind[i] = 4; } else if (!w && key === '3,3') { col.set('#fff6dd'); kind[i] = 2; } else if (!w && key === '5,3') { col.set('#7a0a10'); kind[i] = geo.attributes.position.getY(i) > 1 ? 5 : 3; } else if (!w && key === '7,3') { col.set('#0d2a80'); kind[i] = 6; } else if (!w && key === '13,2') col.set('#17181d'); else if (!w && key === '7,2') col.set('#23252c'); else if (!w && key === '5,2') col.set('#121317');
        col.toArray(c, i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.setAttribute('kind', new THREE.BufferAttribute(kind, 1)); geo.deleteAttribute('uv'); if (!w) paintGeo.push([geo, mask]);
    }
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true;
    geo.computeBoundingBox(); if (w) { const g = wheels[w] ||= Object.assign(new THREE.Group(), { piv, b: new THREE.Box3() }); g.b.union(geo.boundingBox); if (M) g.add(mesh); } else holder.add(mesh);
    const b = geo.boundingBox.clone(); if (piv) b.translate(piv); box.union(b);
  }
  const s = spec.len / (box.max.z - box.min.z), cz = (box.max.z + box.min.z) / 2, sx = s * (spec.sx || 1), sy = s * (spec.sy || 1), ws = s * (spec.ws || 1); let lift = -box.min.y * s;
  if (!M) { const all = Object.values(wheels); lift = 0; for (const w of all) { const r = (w.b.max.y - w.b.min.y) / 2, hw = (w.b.max.x - w.b.min.x) / 2, o = new THREE.Mesh(wheelGeo(spec.rim, spec.ring), getWheelMat()); o.scale.set(Math.sign(w.piv.x) * hw, r, r); o.position.x = (w.b.max.x + w.b.min.x) / 2; o.castShadow = true; w.add(o); w.R = r * ws; lift += (w.R - w.piv.y * sy) / all.length; } const h = new THREE.Box3().setFromObject(holder), c = h.getCenter(new THREE.Vector3()), d = h.getSize(new THREE.Vector3()); toy.u.uC.value.copy(c); toy.u.uS.value.set(2 / d.x, 2 / d.y, 2 / d.z); }
  holder.scale.set(sx, sy, s); holder.position.set(0, lift, -cz * s); body.add(holder); root.add(body);
  const spin = []; let radius = .3;
  for (const [k, w] of Object.entries(wheels)) { const steer = new THREE.Group(); steer.position.set(w.piv.x * sx, w.R ?? (w.piv.y - box.min.y) * s, (w.piv.z - cz) * s); w.scale.set(sx, ws, ws); steer.add(w); root.add(steer); spin.push({ steer, w, front: k[0] === 'f' }); radius = steer.position.y || radius; }
  const width = (box.max.x - box.min.x) * sx, tall = M ? (box.max.y - box.min.y) * s : box.max.y * sy + lift, L = spec.len / 2;
  // plates: cast rays at the finished body to find where the bumper is
  root.updateMatrixWorld(true); const ray = new THREE.Raycaster(), pc = document.createElement('canvas'); pc.width = 512; pc.height = 118; const pt = keep(new THREE.CanvasTexture(pc)); pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8;
  const pm = keep(new THREE.MeshStandardMaterial({ map: pt, roughness: .45, transparent: true, emissive: '#ffffff', emissiveMap: pt, emissiveIntensity: .28 })), pw = spec.plate?.w || Math.min(1.2, width * .58), ph = pw * 118 / 512;
  const plates = []; for (const dir of [-1, 1]) {
    const fix = spec.plate?.[dir < 0 ? 'rear' : 'front']; let best = fix && { y: fix[0], z: fix[1], a: fix[2] || 0 };
    if (!best) { const hit = y => { let z = -1e9; for (const x of M ? [-pw * .42, 0, pw * .42] : [-pw * .42, -pw * .21, 0, pw * .21, pw * .42]) { ray.set(new THREE.Vector3(x, y, dir * 9), new THREE.Vector3(0, 0, -dir)); const h = ray.intersectObject(holder, true)[0]; if (h) z = Math.max(z, h.point.z * dir); } return z; };
      let sc = -1e9; for (let y = tall * .2; y < tall * .62; y += .04) { const a = hit(y - ph / 2), b = hit(y + ph / 2), c = hit(y); if (Math.min(a, b, c) < -100) continue; const v = Math.max(a, b, c) - Math.abs(a - b) * 1.5 - Math.abs(y - tall * .42) * .25; if (v > sc) { sc = v; best = { y, z: dir * (Math.max((a + b) / 2, c) + .02), a: Math.atan2(a - b, ph) }; } } }
    if (!best) continue; const p = new THREE.Mesh(S.plane, pm); p.scale.set(pw, ph, 1); p.rotation.order = 'YXZ'; p.rotation.set(-best.a, dir < 0 ? Math.PI : 0, 0); p.position.set(0, best.y, best.z); p.renderOrder = 1; body.add(p); plates.push(p); }
  if (spec.kit) { const hb = new THREE.Box3().setFromObject(holder), az = Object.values(wheels).map(w => (w.piv.z - cz) * s); let roofZ = 0, best = -1; for (let z = -L; z < L; z += .1) { ray.set(new THREE.Vector3(0, 9, z), new THREE.Vector3(0, -1, 0)); const h = ray.intersectObject(holder, true)[0]; if (h && h.point.y >= best - .005) { best = Math.max(best, h.point.y); roofZ = z; } }
    const kg = bodyKit(spec.kit, hb.max.x - hb.min.x, L, tall, hb.min.y, [Math.max(...az), Math.min(...az)], Object.values(wheels)[0].R, { roofZ: roofZ - .12 }); if (kg) { const k = new THREE.Mesh(keep(kg), toy); k.castShadow = true; body.add(k); } }
  // lights, shadow blob, neon under the car, nitro flames, shield
  const blob = new THREE.Mesh(S.plane, S.blob); blob.rotation.x = -Math.PI / 2; blob.scale.set(width * 1.75, spec.len * 1.3, 1); blob.position.y = .035; root.add(blob); const neon = keep(S.add('#ffffff', opt.night ? .75 : opt.low === undefined ? .6 : .3)); Object.assign(neon, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); const under = new THREE.Mesh(S.plane, neon); under.rotation.x = -Math.PI / 2; under.scale.set(width * 2.3, spec.len * 1.5, 1); under.position.y = .045; under.renderOrder = 1; root.add(under);
  const bubble = new THREE.Mesh(S.shield, S.shieldMat); bubble.scale.set(width * .72, tall * .95, spec.len * .62); bubble.position.y = tall * .4; bubble.visible = false; body.add(bubble);
  const tm = keep(S.add('#ff1a1a', .4)), hm = keep(S.add('#eaf3ff', opt.night ? .8 : .28)), flames = new THREE.Group(), fm = keep(new THREE.MeshBasicMaterial({ color: '#5ab8ff', transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), fi = keep(new THREE.MeshBasicMaterial({ color: '#d9c2ff', transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
  const ry = plates[0]?.position.y ?? tall * .4, rz = plates[0]?.position.z ?? -L, fy = plates[1]?.position.y ?? tall * .4, fz = plates[1]?.position.z ?? L;
  for (const x of [-1, 1]) {
    const t = new THREE.Mesh(S.plane, tm); t.scale.set(.95, .6, 1); t.position.set(x * width * .37, ry + .12, rz - .06); t.rotation.y = Math.PI; body.add(t);
    const h = new THREE.Mesh(S.plane, hm); h.scale.set(1.1, .8, 1); h.position.set(x * width * .36, fy + .1, fz + .05); body.add(h);
    for (const [m, q] of [[fm, 1], [fi, .55]]) { const f = new THREE.Mesh(S.flame, m); f.scale.setScalar(q); f.position.set(x * .3, Math.max(.22, ry - ph * .9), 0); flames.add(f); }
  }
  flames.visible = false; flames.position.z = rz; body.add(flames);
  if (opt.night) { const b = new THREE.Mesh(S.plane, S.beam); b.rotation.x = -Math.PI / 2; b.scale.set(6.5, 17, 1); b.position.set(0, .06, L + 7); root.add(b); }
  const car = {
    root, body, spec, width, tall, plate: plates[0], spinA: 0, roll: 0, pitch: 0,
    setColor(c) { col.set(c); const lum = col.r * .3 + col.g * .59 + col.b * .11, sat = Math.max(col.r, col.g, col.b) - Math.min(col.r, col.g, col.b); neon.color.set(sat < .08 ? '#8a4dff' : c).multiplyScalar(opt.night ? 4 : 2.2); toy?.u.uAcc.value.set(lum > .45 ? '#15161b' : '#f4f4f0'); for (const m of paintMats) m.color.copy(col); for (const [geo, mask] of paintGeo) { const A = geo.attributes.color; for (let i = 0; i < mask.length; i++) if (mask[i]) A.setXYZ(i, col.r * mask[i], col.g * mask[i], col.b * mask[i]); A.needsUpdate = true; } },
    setName(n) { drawPlate(pc.getContext('2d'), 512, 118, n); pt.needsUpdate = true; },
    // p: { x, y, z, h, vf, steer, brake, boost, slope, bank, tx, tz, slip }
    pose(p, dt) {
      const sh = Math.sin(p.h), ch = Math.cos(p.h), ft = sh * p.tx + ch * p.tz, fr = -sh * p.tz + ch * p.tx; root.position.set(p.x, p.y, p.z);
      const up = p.slope * ft - p.bank * fr, rt = p.slope * (-ch * p.tx + sh * p.tz) - p.bank * (ch * p.tz + sh * p.tx); root.rotation.set(-Math.atan(up), p.h, Math.atan(-rt));
      const acc = clampN((p.vf - (this.pv ?? p.vf)) / Math.max(dt, .004), 30); this.pv = p.vf; const e = Math.min(1, dt * 7);
      this.roll += (p.steer * Math.min(1, Math.abs(p.vf) / 28) * .055 - this.roll) * e; this.pitch += (-acc * .0016 - this.pitch) * e; body.rotation.set(this.pitch, 0, -this.roll); body.position.y = Math.abs(this.roll) * .25;
      this.spinA += p.vf * dt / radius; for (const w of spin) { w.w.rotation.x = this.spinA; if (w.front) w.steer.rotation.y = -p.steer * .42; }
      if (toy) { toy.u.uB.value = p.brake > .2 ? 1 : 0; toy.u.uT.value = performance.now() / 1000 % 1000; } bubble.visible = p.shield > 1.5 || p.shield > 0 && Math.sin(performance.now() / 60) > 0;
      tm.opacity = p.brake > .2 ? 1 : opt.night ? .5 : .16; flames.visible = p.boost > .1; if (flames.visible) flames.scale.set(1, 1, .7 + p.boost * .7 + Math.random() * .5);
    },
    dispose() { root.removeFromParent(); for (const o of trash) o.dispose(); },
  };
  car.setColor(color); car.setName(name); return car;
}
const clampN = (v, m) => Math.max(-m, Math.min(m, v));
export const preload = ids => Promise.all(ids.map(load));
