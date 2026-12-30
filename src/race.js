import * as THREE from 'three';
import { TRACKS, buildTrack, angle } from './track.js';
import { Car, Bot, collide } from './physics.js';
import { ENVS, buildWorld, rng, glowTexture } from './world.js';
import { CARS, COLORS, buildCar, carById, preload } from './cars.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { Pickups, KINDS } from './pickups.js';

const BOT_NAMES = ['VLAD', 'IOANA', 'RADU', 'MIHAI', 'ELENA', 'ANDREI', 'TUDOR', 'DARIA', 'SORIN', 'BIANCA'];
export const LEVELS = { usor: .84, mediu: .93, greu: 1.0 };
export const botRoster = (seed, n) => { const r = rng(seed + 77), names = [...BOT_NAMES].sort(() => r() - .5); return Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: names[i], car: CARS[r() * CARS.length | 0].id, color: COLORS[(r() * 97 + i * 3 | 0) % COLORS.length], kind: 'bot' })); };
export const fmt = ms => { if (!Number.isFinite(ms)) return '–'; const m = Math.floor(ms / 60000), s = ms / 1000 - m * 60; return m + ':' + s.toFixed(2).padStart(5, '0'); };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, _v = new THREE.Vector3(), _p = new THREE.Vector3(), out = {}, sf = {};

export class Race {
  // o: { mode: 'solo' | 'net' | 'tv', track, env, laps, seed, level, entries: [{ id, name, car, color, kind: 'me' | 'bot' | 'remote' }], quality, clock(), send(), on(event, data) }
  constructor(o) { Object.assign(this, o); this.list = []; this.fin = new Map(); this.acc = 0; this.netT = 0; this.best = Infinity; this.lapStart = 0; this.lapSeen = 0; this.count = 9; this.camera = new THREE.PerspectiveCamera(62, 1, .2, 2200); this.camH = 0; this.shake = 0; this.shot = null; this.alive = true; }
  async load(renderer, progress = () => {}) {
    const def = TRACKS.find(t => t.id === this.track) || TRACKS[0], env = ENVS.find(e => e.id === this.env) || ENVS[0]; const t = this.t = buildTrack(def); this.def = def;
    await preload([...new Set(this.entries.map(e => e.car))]); progress(.35); this.world = await buildWorld(renderer, t, env, this.seed, this.quality); this.items = new Pickups(t, this.seed, this.world.scene, env.night); progress(.8);
    let slot = 0; for (const e of this.entries) await this.add(e, slot++);
    this.me = this.list.find(c => c.kind === 'me'); if (this.me) this.camH = this.me.car.h; this.fx(); this.camera.far = 2200;
    this.follow(1, true); this.resize?.(); renderer.compile(this.world.scene, this.camera); progress(1);
  }
  async add(e, slot) {
    const spec = carById(e.car), car = new Car(this.t, spec), model = await buildCar(e.car, e.color, e.name, { night: this.world.env.night, low: this.quality < 1 }); car.place(slot); car.fixed = e.kind === 'remote'; const c = { ...e, car, model, slot, snaps: [] };
    if (e.kind === 'bot') c.bot = new Bot(car, (LEVELS[this.level] || .93) * (1 - slot * .006), slot + 1); if (e.kind !== 'me') c.tag = this.tag(e); this.world.scene.add(model.root); model.pose(car, .016); this.list.push(c); return c;
  }
  tag(e) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.font = '700 40px "Barlow Condensed", sans-serif'; const w = Math.min(236, g.measureText(e.name.toUpperCase()).width + 44); g.fillStyle = 'rgba(16,14,22,.78)'; g.beginPath(); g.roundRect(128 - w / 2, 6, w, 52, 10); g.fill(); g.fillStyle = e.color; g.fillRect(128 - w / 2 + 9, 16, 7, 32); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(e.name.toUpperCase(), 134, 46, 205);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: this.mode !== 'tv', depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false })); const k = this.mode === 'tv' ? .05 : .062; s.scale.set(k * 4, k, 1); this.world.scene.add(s); return s;
  }
  remove(id) { const i = this.list.findIndex(c => c.id === id); if (i < 0) return; const [c] = this.list.splice(i, 1); this.dropModel(c); }
  dropModel(c) { c.model.dispose(); if (c.tag) { c.tag.removeFromParent(); c.tag.material.map.dispose(); c.tag.material.dispose(); } }

  fx() { // skid marks + smoke, both ring buffers
    const N = 700, pos = new Float32Array(N * 12), idx = []; for (let i = 0; i < N; i++) idx.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    this.skid = { g, pos, N, i: 0, m: new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#08080a', transparent: true, opacity: .42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })) }; this.skid.m.frustumCulled = false; this.world.scene.add(this.skid.m);
    const M = 140, sg = new THREE.BufferGeometry(), sp = new Float32Array(M * 3).fill(-999), sa = new Float32Array(M * 2), sc = new Float32Array(M * 3); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('a', new THREE.BufferAttribute(sa, 2)); sg.setAttribute('c', new THREE.BufferAttribute(sc, 3));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: glowTexture() }, h: { value: 400 } }, vertexShader: 'attribute vec2 a;attribute vec3 c;varying float o;varying vec3 k;uniform float h;void main(){vec4 q=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*q;gl_PointSize=min(h*a.x/-q.z,h*.6);o=a.y;k=c;}', fragmentShader: 'uniform sampler2D map;varying float o;varying vec3 k;void main(){gl_FragColor=vec4(k,texture2D(map,gl_PointCoord).a*o);\n#include <colorspace_fragment>\n}' });
    this.smoke = { M, i: 0, sp, sa, sc, g: sg, v: new Float32Array(M * 4), m: new THREE.Points(sg, mat) }; this.smoke.m.frustumCulled = false; this.world.scene.add(this.smoke.m);
  }
  puff(x, y, z, c, size, up = 1) { const s = this.smoke, i = s.i = (s.i + 1) % s.M; s.sp.set([x, y, z], i * 3); s.sc.set(c, i * 3); s.v.set([(Math.random() - .5) * 1.6, up * (.5 + Math.random()), (Math.random() - .5) * 1.6, 1], i * 4); s.sa.set([size, .5], i * 2); }
  effects(dt) {
    const S = this.skid, d = this.world.env, dust = d.snow ? [.95, .97, 1] : d.id === 'padure' ? [.42, .36, .22] : d.night ? [.3, .3, .36] : [.8, .62, .42];
    for (const c of this.list) {
      const p = c.car, slide = p.slip > 3.2 && !p.off, sh = Math.sin(p.h), ch = Math.cos(p.h); const wheel = sd => [p.x - sh * 1.35 - ch * sd * .72, p.z - ch * 1.35 + sh * sd * .72];
      if (slide) { const w = [wheel(-1), wheel(1)]; if (c.sk && (c.sk[0][0] - w[0][0]) ** 2 + (c.sk[0][1] - w[0][1]) ** 2 > .2) { for (const q of [0, 1]) { const i = S.i = (S.i + 1) % S.N, a = c.sk[q], b = w[q], y = p.y + .035; S.pos.set([a[0] - ch * .13, y, a[1] + sh * .13, a[0] + ch * .13, y, a[1] - sh * .13, b[0] - ch * .13, y, b[1] + sh * .13, b[0] + ch * .13, y, b[1] - sh * .13], i * 12); } S.g.attributes.position.needsUpdate = true; c.sk = w; } else if (!c.sk) c.sk = w; } else c.sk = null;
      if ((slide && Math.random() < dt * 28) || (p.off && Math.abs(p.vf) > 6 && Math.random() < dt * 34)) { const [x, z] = wheel(Math.random() < .5 ? -1 : 1); this.puff(x, p.y + .25, z, p.off ? dust : [.82, .82, .86], 1.5); }
      if (p.hit > .25 && !c.wasHit) { c.wasHit = true; for (let i = 0; i < 6; i++) this.puff(p.x + (Math.random() - .5) * 2, p.y + .6, p.z + (Math.random() - .5) * 2, [1, .7, .25], .5, 2); if (c === this.me) { audio.hit(p.hit); this.shake = Math.max(this.shake, p.hit); navigator.vibrate?.(30 + p.hit * 60); } } else if (p.hit < .1) c.wasHit = false;
    }
    const s = this.smoke; for (let i = 0; i < s.M; i++) if (s.v[i * 4 + 3] > 0) { const l = s.v[i * 4 + 3] -= dt * 1.5; s.sp[i * 3] += s.v[i * 4] * dt; s.sp[i * 3 + 1] += s.v[i * 4 + 1] * dt; s.sp[i * 3 + 2] += s.v[i * 4 + 2] * dt; s.sa[i * 2] += dt * 2.6; s.sa[i * 2 + 1] = Math.max(0, l) * .42; } for (const k of ['position', 'a', 'c']) s.g.attributes[k].needsUpdate = true;
  }

  // ---- network cars: play back ~120 ms in the past
  snapshot(p) { for (const c of this.list) { const s = p[c.id]; if (c.kind !== 'remote' || !s || c.snaps.at(-1)?.[0] >= s[0]) continue; c.snaps.push(s); if (c.snaps.length > 20) c.snaps.shift(); } }
  remote(c, now, dt) {
    const S = c.snaps, p = c.car, T = now - 120; if (!S.length) return; while (S.length > 2 && S[1][0] <= T) S.shift(); const a = S[0], b = S[1] || a, span = b[0] - a[0], ox = p.x, oz = p.z; let x, z, h, vf, st, tot;
    if (span > 0 && T <= b[0]) { const f = clamp((T - a[0]) / span, 0, 1), l = i => a[i] + (b[i] - a[i]) * f; x = l(1); z = l(2); h = a[3] + angle(b[3] - a[3]) * f; vf = l(4); st = l(5); tot = l(6); }
    else { const e = clamp((T - b[0]) / 1000, 0, .3); x = b[1] + Math.sin(b[3]) * b[4] * e; z = b[2] + Math.cos(b[3]) * b[4] * e; h = b[3]; vf = b[4]; st = b[5]; tot = b[6]; }
    const far = (x - ox) ** 2 + (z - oz) ** 2 > 400, q = far ? 1 : Math.min(1, dt * 22); p.x += (x - p.x) * q; p.z += (z - p.z) * q; p.h = angle(p.h + angle(h - p.h) * q); p.vf = vf; p.steer = st; p.vx = Math.sin(p.h) * vf; p.vz = Math.cos(p.h) * vf; const f = b[7]; p.brake = f & 1; p.boost = f & 2 ? 1 : 0; p.slip = f & 4 ? 5 : 0; p.off = !!(f & 8); p.shield = f & 16 ? 2 : 0;
    if (far) p.idx = -1; this.t.locate(p.x, p.z, p.idx, out); p.idx = out.i; p.s = out.s; p.lat = out.lat; p.tx = out.tx; p.tz = out.tz; p.total = tot; p.lap = Math.floor(tot / this.t.L); this.t.surface(out.i, out.f, out.lat, sf); p.y = sf.y; p.slope = sf.slope; p.bank = sf.bank; p.hit = Math.max(0, p.hit - dt * 2);
  }
  pack(p) { const r = (v, k) => Math.round(v * k) / k; return [r(p.x, 100), r(p.z, 100), r(p.h, 1000), r(p.vf, 10), r(p.steer, 50), r(p.total, 10), (p.brake > .2 ? 1 : 0) | (p.boost > .1 ? 2 : 0) | (p.slip > 3.2 ? 4 : 0) | (p.off ? 8 : 0) | (p.shield > 0 ? 16 : 0)]; }
  take(c, e) { // remote cars only make it disappear here: their own phone applies the effect
    const k = KINDS[e.kind], col = new THREE.Color(k.color).toArray(); for (let i = 0; i < 9; i++) this.puff(e.pos.x + (Math.random() - .5) * 1.4, e.pos.y + .5 + Math.random(), e.pos.z + (Math.random() - .5) * 1.4, col, .7, 2.4);
    if (c.kind === 'remote') return; k.apply(c.car); if (c === this.me) { audio.pick(e.kind); navigator.vibrate?.(25); this.on('pick', { kind: e.kind, ...k }); }
  }

  update(dt) {
    if (!this.world || !this.alive) return; const T = this.time = this.clock(), go = T >= 0, now = Date.now();
    if (T < 0 && T > -3000) { const n = Math.ceil(-T / 1000); if (n !== this.count) { this.count = n; this.on('count', n); audio.beep(440, .18); } } else if (go && this.count > 0) { this.count = 0; this.on('count', 0); audio.beep(880, .5); }
    if (this.me || this.mode !== 'tv') input.update(dt); const cars = this.list.map(c => c.car), lead = Math.max(...this.list.filter(c => c.kind !== 'bot').map(c => c.car.total), -1e9);
    this.acc = Math.min(.12, this.acc + dt); const h = 1 / 90;
    while (this.acc >= h) { this.acc -= h; for (const c of this.list) { if (c.kind === 'remote') continue; if (!go) { c.car.steer += (((c.kind === 'me' ? input.steer : 0)) - c.car.steer) * .1; continue; }
      let i = input, a = .55; if (c.kind === 'bot' || c.done) { c.bot ||= new Bot(c.car, .8, 3); i = c.bot.think(h, cars, c.kind === 'bot' && lead > -1e8 ? lead : undefined); if (c.done) i.nitro = false; a = 0; } c.car.step(h, i, a); } if (go) collide(cars); }
    const snow = this.now?.() ?? 0; for (const c of this.list) { if (c.kind === 'remote') this.remote(c, snow, dt); c.model.pose(c.car, dt); if (c.tag) { c.tag.position.set(c.car.x, c.car.y + c.model.tall + 1, c.car.z); const d = c.tag.position.distanceTo(this.camera.position); c.tag.visible = this.mode === 'tv' ? d < 400 : d < 90 && d > 7; } }
    if (go) for (const c of this.list) if (!c.done && c.kind !== 'remote') { if (c === this.me && c.car.lap > this.lapSeen) { const l = T - this.lapStart; this.lapStart = T; this.lapSeen = c.car.lap; if (c.car.lap <= this.laps) { this.best = Math.min(this.best, l); this.on('lap', { lap: c.car.lap, time: l, best: this.best }); } } if (c.car.lap >= this.laps) { c.done = true; c.time = T; this.fin.set(c.id, T); this.on('fin', { id: c.id, time: T, best: c === this.me ? this.best : 0, me: c === this.me }); } }
    if (go && this.send && now - this.netT > 62) { this.netT = now; const ts = Math.round(this.now()); if (this.me) this.send({ t: 's', ts, d: this.pack(this.me.car) }); else { const b = this.list.filter(c => c.kind === 'bot').map(c => [c.id, this.pack(c.car)]); if (b.length) this.send({ t: 's', ts, d: b }); } }
    this.items.update(dt, go && this.list.filter(c => !c.done), (c, e) => this.take(c, e)); this.effects(dt); this.order(); if (this.mode === 'tv') this.tv(dt); else this.follow(dt); const f = this.mode === 'tv' ? this.target?.car : this.me.car; if (f) this.world.update(dt, _p.set(f.x, f.y, f.z), this.camera);
    if (this.me) { const c = this.me.car; audio.engine(go ? c.vf : input.gas * 14, c.gas || input.gas, c.boost, c.slip, c.off); } else if (this.target) { const c = this.target.car; audio.engine(c.vf, c.vf > 5 ? .7 : 0, c.boost, c.slip, c.off); }
  }
  order() { this.rank = [...this.list].sort((a, b) => (this.fin.get(a.id) ?? 1e12) - (this.fin.get(b.id) ?? 1e12) || b.car.total - a.car.total); }

  follow(dt, snap) { // chase camera, close enough to read the plate of the car ahead
    const c = (this.me || this.list[0]).car, cam = this.camera, k = snap ? 1 : Math.min(1, dt * 5.5); this.camH = angle(this.camH + angle(c.h - this.camH) * k); const v = clamp(Math.abs(c.vf) / 64, 0, 1.2), back = 6 + v * 1.1, sh = Math.sin(this.camH), ch = Math.cos(this.camH);
    this.t.locate(c.x - sh * back, c.z - ch * back, c.idx, out); this.t.surface(out.i, out.f, clamp(out.lat, -this.t.lim, this.t.lim), sf); const y = Math.max(c.y + 2.3 - c.slope * back * .6, sf.y + 1.5); this.cy = snap ? y : this.cy + (y - this.cy) * Math.min(1, dt * 9); this.shake = Math.max(0, this.shake - dt * 2.4); const q = this.shake * .3 + c.boost * .025 + (c.off ? Math.min(.05, Math.abs(c.vf) * .0022) : 0), j = () => (Math.random() - .5) * q;
    cam.position.set(c.x - sh * back + j(), this.cy + j(), c.z - ch * back + j()); cam.lookAt(_v.set(c.x + sh * 5, c.y + 1.05 + c.slope * 5, c.z + ch * 5)); cam.rotateZ(-c.steer * v * .035); const fov = 58 + v * 13 + c.boost * 9; if (Math.abs(cam.fov - fov) > .05) { cam.fov += (fov - cam.fov) * (snap ? 1 : Math.min(1, dt * 4)); cam.updateProjectionMatrix(); }
  }
  tv(dt) { // TV director for the big screen
    const cam = this.camera, s = this.shot, people = this.rank.filter(c => c.kind === 'remote'); let tg = this.pinned && this.list.find(c => c.id === this.pinned);
    if (!s || (s.left -= dt) <= 0 || !this.list.includes(s.c) || (tg && s.c !== tg)) { const pool = people.filter(c => !this.fin.has(c.id)); const c = tg || (pool.length ? pool : people.length ? people : this.rank)[this.shot && Math.random() < .5 ? Math.random() * Math.max(1, Math.min(pool.length, 4)) | 0 : 0] || this.rank[0]; if (!c) return; const kinds = this.time < 1500 ? ['grid'] : ['chase', 'heli', 'side', 'track', 'heli', 'front'], kind = kinds[(this.kn = (this.kn || 0) + 1) % kinds.length];
      this.shot = { c, kind, left: { grid: 5, chase: 8, heli: 9, side: 5, track: 6, front: 5 }[kind], new: true }; if (kind === 'track') { const side = this.t.k[Math.floor(((c.car.s + 70) % this.t.L) / this.t.ds) % this.t.n] > 0 ? -1 : 1; this.shot.pos = this.t.point(c.car.s + 40 + Math.max(20, c.car.vf * 1.4), side * (this.t.lim + 1.5)).clone(); this.shot.pos.y += 3.6; } }
    const S = this.shot, c = (this.target = S.c).car, sh = Math.sin(c.h), ch = Math.cos(c.h); let fov = 50, e = S.new ? 1 : Math.min(1, dt * 4); const look = _v.set(c.x, c.y + .8, c.z), pos = _p;
    if (S.kind === 'grid') { const a = this.time / 4000; pos.set(c.x + sh * (11 + a * 2) - ch * 6, c.y + 3.2, c.z + ch * (11 + a * 2) + sh * 6); look.set(c.x - sh * 9, c.y + .6, c.z - ch * 9); }
    else if (S.kind === 'chase') { pos.set(c.x - sh * 9.5, c.y + 3.7, c.z - ch * 9.5); look.set(c.x + sh * 9, c.y + 1, c.z + ch * 9); fov = 58; }
    else if (S.kind === 'side') { pos.set(c.x + sh * 5 - ch * 6.5, c.y + 1.7, c.z + ch * 5 + sh * 6.5); fov = 48; }
    else if (S.kind === 'front') { pos.set(c.x + sh * 10, c.y + 2.1, c.z + ch * 10); look.set(c.x - sh * 7, c.y + .9, c.z - ch * 7); }
    else if (S.kind === 'track') { pos.copy(S.pos); const d = pos.distanceTo(look); fov = clamp(1500 / d, 16, 58); e = 1; if (d > 130 && S.left < 4) S.left = 0; }
    else { let x = 0, z = 0, w = 0, r = 10; for (const o of this.list) { const d = Math.hypot(o.car.x - c.x, o.car.z - c.z); if (d < 110) { const q = o === S.c ? 2 : 1; x += o.car.x * q; z += o.car.z * q; w += q; r = Math.max(r, d); } } look.set(x / w, c.y, z / w); pos.set(look.x - this.t.tx[c.idx] * r * .9 - 8, c.y + 26 + r * .75, look.z - this.t.tz[c.idx] * r * .9 - 8); e = S.new ? 1 : Math.min(1, dt * 2.2); }
    if (S.new) { cam.position.copy(pos); (this.lk ||= new THREE.Vector3()).copy(look); cam.fov = fov; } else { cam.position.lerp(pos, e); this.lk.lerp(look, S.kind === 'heli' ? e : Math.min(1, dt * 14)); cam.fov += (fov - cam.fov) * Math.min(1, dt * 5); } S.new = false; cam.lookAt(this.lk); cam.updateProjectionMatrix();
  }
  dispose() { this.alive = false; audio.engine(0, 0, 0, 0, false, false); for (const c of this.list) this.dropModel(c); for (const o of [this.skid, this.smoke]) if (o) { o.g.dispose(); o.m.material.dispose(); } this.items?.dispose(); this.world?.dispose(); }
}
