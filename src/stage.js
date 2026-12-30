import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildCar } from './cars.js';

// Showroom behind the menus: one car to spin around, or the line-up on the big screen.
export class Stage {
  constructor(renderer) {
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#231a38'); this.scene.fog = new THREE.Fog('#231a38', 14, 46); this.camera = new THREE.PerspectiveCamera(32, 1, .1, 120);
    const pm = new THREE.PMREMGenerator(renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), .03).texture; this.scene.environmentIntensity = .62; pm.dispose();
    const key = new THREE.DirectionalLight('#fff3e2', 2.6); key.position.set(5, 9, 6); key.castShadow = true; key.shadow.mapSize.setScalar(1024); Object.assign(key.shadow.camera, { left: -13, right: 13, top: 9, bottom: -9, far: 30 }); key.shadow.bias = -.0008; key.shadow.normalBias = .03; const rim = new THREE.DirectionalLight('#9b6bff', 2.4); rim.position.set(-7, 4, -8); this.scene.add(key, rim);
    const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#33264f'; g.fillRect(0, 0, 512, 512); g.strokeStyle = 'rgba(190,150,255,.34)'; g.lineWidth = 5; const r = 512 / 8, hh = 512 / 4; // hexagon tiles, 4 x 4 repeat (an even number of columns, so the edges meet)
    for (let x = -1; x < 6; x++) for (let y = -1; y < 6; y++) { const cx = x * r * 2, cy = y * hh + (x % 2 ? hh / 2 : 0); g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.lineTo(cx + Math.cos(a) * r * 1.333 * .97, cy + Math.sin(a) * hh * .5774 * 1.7321 * .97 * .5 * 1.1547); } g.closePath(); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26); t.anisotropy = 8; const f = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: .32, metalness: .25 })); f.receiveShadow = true; this.scene.add(f);
    this.cars = new Map(); this.yaw = .65; this.spin = .22; this.free = null; this.tok = 0;
  }
  async sync(list) { // [{ id, car, color, name }]
    const tok = ++this.tok, want = new Map(list.map(e => [e.id, e])); for (const [id, c] of this.cars) if (!want.has(id)) { c.m.dispose(); this.cars.delete(id); }
    for (const e of list) { const c = this.cars.get(e.id); if (c && c.car === e.car) { if (c.color !== e.color) c.m.setColor(c.color = e.color); if (c.name !== e.name) c.m.setName(c.name = e.name); continue; }
      const m = await buildCar(e.car, e.color, e.name); if (tok !== this.tok) { m.dispose(); return; } const old = this.cars.get(e.id); old?.m.dispose(); this.cars.set(e.id, { ...e, m, in: 0 }); m.root.rotation.y = 0; this.scene.add(m.root); }
    this.layout(list.map(e => e.id));
  }
  layout(ids) { const n = ids.length; this.count = n; ids.forEach((id, i) => { const c = this.cars.get(id); if (!c) return; const row = Math.floor(i / 6), k = i % 6, inRow = Math.min(6, n - row * 6); c.x = n === 1 ? 0 : (k - (inRow - 1) / 2) * 3.1; c.z = n === 1 ? 0 : -row * 5.6 - Math.abs(k - (inRow - 1) / 2) * .5; c.ry = n === 1 ? null : 0; }); }
  drag(dx) { this.yaw += dx * .009; this.hold = 2.5; }
  update(dt, W, H, free) { // free = part of the canvas not covered by panels
    this.hold = Math.max(0, (this.hold || 0) - dt); if (!this.hold) this.yaw += dt * this.spin; for (const c of this.cars.values()) { c.in = Math.min(1, c.in + dt * 2.2); const e = 1 - (1 - c.in) ** 3; c.m.root.position.set(c.x, 0, c.z + (1 - e) * -9); c.m.root.rotation.y = c.ry === null ? this.yaw : c.ry + Math.PI + Math.sin(performance.now() / 2600 + c.x) * .16; }
    const cam = this.camera, F = free || { x: 0, y: 0, w: W, h: H }, tan = Math.tan(cam.fov * Math.PI / 360), n = this.count || 1, need = n === 1 ? 5.5 : Math.min(6, n) * 3.1 + 2, dist = Math.max(need * H / (2 * tan * F.w), 3.1 * H / (2 * tan * F.h)); this.d = this.d ? this.d + (dist - this.d) * Math.min(1, dt * 5) : dist;
    cam.position.set(0, n === 1 ? 1.1 + this.d * .13 : 1.6 + this.d * .16, this.d); cam.lookAt(0, .62, 0); cam.aspect = W / H; cam.setViewOffset(W, H, W / 2 - (F.x + F.w / 2), H / 2 - (F.y + F.h / 2), W, H);
  }
}
