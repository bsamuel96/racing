import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, glowTexture } from './world.js';

// Collectables on the track. The layout comes from the race seed, so every phone and the big screen see the same ones.
export const MAX_UP = 10, RESPAWN = 7;
export const KINDS = {
  nitro: { label: 'Nitro +50%', color: '#22a7ff', apply: c => { c.nitro = Math.min(1, c.nitro + .5); } },
  turbo: { label: 'Turbo!', color: '#ffc800', apply: c => { c.turbo = 2.2; } },
  up: { label: 'Viteză +1', color: '#22dd66', apply: c => { c.up = Math.min(MAX_UP, c.up + 1); } },
  scut: { label: 'Scut 7 s', color: '#ff4fa3', apply: c => { c.shield = 7; } },
};

export function layout(t, seed) {
  const R = rng(seed + 311), out = [], room = t.half - 1.5, end = t.L - 110, n = Math.max(6, Math.round((end - 60) / 78)), line = s => t.line[Math.floor(s / t.ds) % t.n];
  for (let g = 0; g < n; g++) {
    const s = 60 + (end - 60) * (g + .5) / n + (R() - .5) * 16;
    if (g % 3 === 0) for (let i = 0; i < 3; i++) out.push({ kind: 'up', s: s + i * 9, lat: line(s + i * 9) * .8 }); // a trail along the racing line
    else if (g % 3 === 1) { const k = ['nitro', 'up', 'turbo'].sort(() => R() - .5); k.forEach((kind, i) => out.push({ kind, s, lat: (i - 1) * room * .72 })); } // pick one of three
    else { const sd = R() < .5 ? -1 : 1; out.push({ kind: R() < .6 ? 'scut' : 'turbo', s, lat: sd * room }, { kind: 'nitro', s: s + 12, lat: -sd * room * .8 }); } // worth a detour to the edge
  }
  return out;
}

const paint = (g, color) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
const slab = (pts, d, color) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); return paint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 1 }).translate(0, 0, -d / 2), color); };
const crest = k => [[0, .74], [.34, .6], [.6, .56], [.58, .02], [.36, -.42], [0, -.72], [-.36, -.42], [-.58, .02], [-.6, .56], [-.34, .6]].map(p => [p[0] * k, p[1] * k]);
const icons = {
  nitro: () => mergeGeometries([paint(new THREE.LatheGeometry([[0, -.72], [.26, -.7], [.32, -.6], [.32, .3], [.24, .48], [.11, .56], [.11, .68], [0, .68]].map(p => new THREE.Vector2(...p)), 18), '#1488ff'), paint(new THREE.CylinderGeometry(.335, .335, .3, 18, 1, true).translate(0, -.12, 0), '#ffffff'), paint(new THREE.CylinderGeometry(.17, .17, .1, 12).translate(0, .73, 0), '#ff3b30')]).rotateZ(-.35),
  turbo: () => slab([[.16, .8], [-.46, -.1], [-.06, -.1], [-.18, -.8], [.48, .16], [.08, .16], [.3, .8]], .2, '#ffc400'),
  up: () => mergeGeometries([.28, -.3].map(y => slab([[0, .46], [.56, -.04], [.56, -.36], [0, .12], [-.56, -.36], [-.56, -.04]].map(p => [p[0], p[1] + y]), .2, y > 0 ? '#5dff9b' : '#12c457'))),
  scut: () => mergeGeometries([slab(crest(1), .16, '#ff3f9b'), slab(crest(.62), .26, '#ffffff')]),
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
export class Pickups {
  constructor(t, seed, scene, night) {
    this.t = t; this.time = 0; this.trash = []; const keep = o => (this.trash.push(o), o); this.items = layout(t, seed).map((e, i) => ({ ...e, i, off: 0, size: 1, pos: t.point(e.s, e.lat).clone() }));
    const mat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .3, roughness: .28 })); mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * .55;'); };
    const inst = (geo, m, n) => { const o = new THREE.InstancedMesh(geo, m, n); o.frustumCulled = false; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(o); this.trash.push(o); return o; };
    this.icons = {}; for (const k of Object.keys(KINDS)) { const list = this.items.filter(e => e.kind === k); list.forEach((e, j) => { e.j = j; }); if (list.length) this.icons[k] = inst(keep(icons[k]()), mat, list.length); }
    // coloured light on the road, and a soft column so they can be seen from far away
    const add = o => keep(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, ...o }));
    const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 64); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = q; g.fillRect(0, 0, 4, 64);
    this.pool = inst(keep(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2)), add({ map: keep(glowTexture()), opacity: night ? .9 : .75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), this.items.length);
    this.beam = inst(keep(new THREE.CylinderGeometry(.75, .75, 3.6, 16, 1, true).translate(0, 1.8, 0)), add({ map: keep(new THREE.CanvasTexture(c)), opacity: night ? .3 : .24, side: THREE.DoubleSide }), this.items.length);
    const col = new THREE.Color(); this.items.forEach(e => { col.set(KINDS[e.kind].color); this.pool.setColorAt(e.i, col); this.beam.setColorAt(e.i, col); }); this.draw();
  }
  draw() {
    for (const e of this.items) {
      const k = e.size, a = this.time * 1.9 + e.i; _q.setFromAxisAngle(Y, a); this.icons[e.kind].setMatrixAt(e.j, _m.compose(_p.set(e.pos.x, e.pos.y + 1.15 + Math.sin(this.time * 2.4 + e.i) * .12, e.pos.z), _q, _s.setScalar(k * .95)));
      _q.identity(); _m.compose(_p.set(e.pos.x, e.pos.y + .06, e.pos.z), _q, _s.setScalar(k)); this.pool.setMatrixAt(e.i, _m); this.beam.setMatrixAt(e.i, _m);
    }
    for (const o of [...Object.values(this.icons), this.pool, this.beam]) o.instanceMatrix.needsUpdate = true;
  }
  // take(entry, item): called once for every item a car drives through
  update(dt, cars, take) {
    this.time += dt; const L = this.t.L;
    for (const e of this.items) { if (e.off > 0) { e.off -= dt; e.size = Math.max(0, e.size - dt * 9); } else e.size = Math.min(1, e.size + dt * 3); }
    if (cars) for (const c of cars) {
      const p = c.car, moved = Math.min(12, Math.max(0, p.total - (c.was ?? p.total))); c.was = p.total; // swept test: nothing is skipped at a low frame rate
      for (const e of this.items) { if (e.off > 0 || Math.abs(e.lat - p.lat) > 1.9) continue; const d = ((e.s - p.s) % L + L * 1.5) % L - L / 2; if (d < 2.4 && d > -(moved + .8)) { e.off = RESPAWN; take(c, e); } }
    }
    this.draw();
  }
  dispose() { for (const o of this.trash) { o.removeFromParent?.(); o.dispose(); } }
}
