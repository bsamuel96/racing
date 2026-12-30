import { angle } from './track.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const loc = {}, surf = {};

// Arcade model: velocity in the ground plane, grip pulls it towards the nose of the car.
export class Car {
  constructor(track, spec) {
    this.t = track; this.spec = spec; // spec: vmax m/s, acc m/s², grip m/s² lateral
    Object.assign(this, { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0, vr: 0, steer: 0, gas: 0, brake: 0, nitro: .5, boost: 0, turbo: 0, shield: 0, up: 0, slip: 0, idx: -1, lat: 0, s: 0, lap: -1, total: 0, slope: 0, bank: 0, hit: 0, off: false, wrong: 0, stuck: 0, yaw: 0 });
  }
  place(slot) { // grid slot 0 = pole
    const t = this.t, s = t.L - 9 - slot * 7.5, lat = (slot % 2 ? 1 : -1) * t.half * .42, p = t.point(s, lat);
    this.x = p.x; this.z = p.z; this.h = t.heading(s); this.vx = this.vz = 0; this.idx = -1; this.lap = -1; this.follow(true);
  }
  follow(first) {
    const t = this.t, before = this.s; t.locate(this.x, this.z, this.idx, loc);
    this.idx = loc.i; this.s = loc.s; this.lat = loc.lat; this.tx = loc.tx; this.tz = loc.tz;
    if (!first) { const d = this.s - before; if (d < -t.L / 2) this.lap++; else if (d > t.L / 2) this.lap--; }
    this.total = this.lap * t.L + this.s;
    t.surface(loc.i, loc.f, this.lat, surf); this.y = surf.y; this.slope = surf.slope; this.bank = surf.bank;
  }
  step(dt, inp, assist = 0) {
    const t = this.t, sp = this.spec;
    this.steer += clamp(inp.steer - this.steer, -dt * 7, dt * 7);
    this.gas += clamp(inp.gas - this.gas, -dt * 6, dt * 6); this.brake += clamp(inp.brake - this.brake, -dt * 8, dt * 8);
    let sh = Math.sin(this.h), ch = Math.cos(this.h), vf = this.vx * sh + this.vz * ch, vr = -this.vx * ch + this.vz * sh;
    this.off = Math.abs(this.lat) > t.half + .8; this.turbo = Math.max(0, this.turbo - dt); this.shield = Math.max(0, this.shield - dt);
    const slow = this.off && !this.shield, free = this.turbo > 0 && vf > 5; // collected: free boost, no slow-down on the grass, +speed for the whole race
    this.boost = free || (inp.nitro && this.nitro > 0 && vf > 5 && !slow) ? Math.min(1, this.boost + dt * 5) : Math.max(0, this.boost - dt * 2.5);
    this.nitro = clamp(this.nitro + (this.boost > .1 && inp.nitro && !free ? -dt * .3 : dt * (.018 + Math.min(.12, this.slip * .02))), 0, 1);
    const vmax = sp.vmax * (slow ? .5 : 1) * (1 + this.boost * .2 + this.up * .012);
    // engine / brake / drag
    let a = this.gas * sp.acc * (1 + this.boost * .8 + this.up * .02) * Math.max(0, 1 - (vf / vmax) ** 2);
    if (vf > vmax) a -= (vf - vmax) * (slow ? 1.8 : .9);
    if (this.brake > 0) a -= vf > .6 ? this.brake * 25 : this.brake * 9 * Math.max(0, 1 + vf / 10);
    if (this.gas < .1 && this.brake < .1) a -= vf * .22 + Math.sign(vf) * Math.min(1, Math.abs(vf)) * .8;
    if (vf < 0 && this.gas > .1) a += 14;
    a -= this.slope * 6; if (Math.abs(vf) < .5 && this.gas + this.brake < .05) { a = 0; vf *= Math.exp(-dt * 6); }
    vf += a * dt;
    // steering
    const grip = sp.grip * (slow ? .6 : 1), av = Math.abs(vf), drift = this.brake > .3 && av > 16 && Math.abs(this.steer) > .45;
    this.sliding = drift ? Math.min(1, (this.sliding || 0) + dt * 4) : Math.max(0, (this.sliding || 0) - dt * 1.8);
    const w = this.steer * Math.min(av / 8.5, grip / Math.max(av, 1)) * (1 + this.sliding * .45) * Math.sign(vf || 1);
    this.yaw += (w - this.yaw) * Math.min(1, dt * 9);
    let dh = -this.yaw * dt;
    if (assist && vf > 8) dh += clamp(angle(Math.atan2(this.tx, this.tz) - this.h), -.5, .5) * assist * (1 - Math.min(1, Math.abs(this.steer) * 1.4)) * dt;
    // keep the world velocity while the nose turns, then let grip pull it back in line
    const wx = sh * vf - ch * vr, wz = ch * vf + sh * vr; this.h = angle(this.h + dh); sh = Math.sin(this.h); ch = Math.cos(this.h);
    vf = wx * sh + wz * ch; vr = -wx * ch + wz * sh;
    const keep = Math.exp(-dt * (7 - this.sliding * 4.8) * (this.off ? .7 : 1)), lost = vr * (1 - keep); vr -= lost; vf += Math.sign(vf) * Math.abs(lost) * .3 * (Math.abs(vr) / (Math.abs(vf) + 1));
    this.vf = vf; this.vr = vr; this.slip = Math.abs(vr);
    this.vx = sh * vf - ch * vr; this.vz = ch * vf + sh * vr; this.x += this.vx * dt; this.z += this.vz * dt;
    this.follow(); this.wall(dt);
    const face = sh * this.tx + ch * this.tz; this.wrong = face < -.3 && vf > 3 ? this.wrong + dt : 0;
    this.stuck = this.gas > .5 && Math.abs(vf) < 1.5 ? this.stuck + dt : 0;
    if (this.stuck > 2.2 || this.wrong > 5) this.rescue();
  }
  wall() {
    this.hit = Math.max(0, this.hit - .03);
    const lim = this.t.lim - 1.15, o = Math.abs(this.lat) - lim; if (o <= 0) return;
    const sd = Math.sign(this.lat), nx = -this.tz * sd, nz = this.tx * sd; // outward normal
    this.x -= nx * o; this.z -= nz * o; const vn = this.vx * nx + this.vz * nz;
    if (vn > 0) {
      this.vx -= nx * vn * 1.25; this.vz -= nz * vn * 1.25; const f = this.shield ? 1 : Math.max(.72, 1 - vn * .022); this.vx *= f; this.vz *= f;
      if (!this.shield) this.hit = Math.max(this.hit, Math.min(1, vn / 14)); const want = Math.atan2(this.tx, this.tz), d = angle(want - this.h); if (Math.abs(d) < 1.4) this.h = angle(this.h + d * .12);
    }
    this.lat = sd * lim;
  }
  rescue() { const p = this.t.point(this.s, clamp(this.lat, -2, 2)); this.x = p.x; this.z = p.z; this.h = this.t.heading(this.s); this.vx = this.vz = 0; this.stuck = this.wrong = 0; this.follow(); }
}

// Two discs per car. `fixed` cars (other players) push but are never moved.
export function collide(list) {
  let bump = 0;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; if ((a.fixed && b.fixed) || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 30) continue;
    for (const p of [1.15, -1.15]) for (const q of [1.15, -1.15]) {
      const ax = a.x + Math.sin(a.h) * p, az = a.z + Math.cos(a.h) * p, bx = b.x + Math.sin(b.h) * q, bz = b.z + Math.cos(b.h) * q;
      let dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz); if (d >= 2.05 || d < 1e-4) continue; dx /= d; dz /= d;
      const o = 2.05 - d, ka = a.fixed ? 0 : b.fixed ? 1 : .5, kb = b.fixed ? 0 : a.fixed ? 1 : .5;
      a.x -= dx * o * ka; a.z -= dz * o * ka; b.x += dx * o * kb; b.z += dz * o * kb;
      const v = (a.vx - b.vx) * dx + (a.vz - b.vz) * dz; if (v <= 0) continue;
      const J = v * 1.15; if (!a.fixed) { a.vx -= dx * J * ka; a.vz -= dz * J * ka; } if (!b.fixed) { b.vx += dx * J * kb; b.vz += dz * J * kb; }
      if (!a.fixed) a.hit = Math.max(a.hit, Math.min(1, v / 14)); if (!b.fixed) b.hit = Math.max(b.hit, Math.min(1, v / 14)); bump = Math.max(bump, v);
    }
  }
  return bump;
}

export class Bot {
  constructor(car, skill, seed) { this.car = car; this.skill = skill; this.bias = ((seed * 7919) % 100 / 100 - .5) * 2.4; this.dodge = 0; this.inp = { steer: 0, gas: 0, brake: 0, nitro: false }; }
  think(dt, cars, lead) {
    const c = this.car, t = c.t, v = Math.max(4, c.vf), look = 7 + v * .42, i = Math.floor(((c.s + look) % t.L) / t.ds) % t.n;
    let want = 0; for (const o of cars) { if (o === c) continue; let d = o.total - c.total; d = ((d % t.L) + t.L * 1.5) % t.L - t.L / 2; if (d > 0 && d < 9 + v * .25 && Math.abs(o.lat - c.lat) < 2.6 && o.vf < c.vf + 2) want = o.lat > 0 ? -3.4 : 3.4; }
    this.dodge += (want - this.dodge) * Math.min(1, dt * 2);
    const lat = clamp(t.line[i] + this.bias + this.dodge, -t.half + 1.6, t.half - 1.6), px = t.pts[i].x - t.tz[i] * lat, pz = t.pts[i].z + t.tx[i] * lat;
    const e = angle(Math.atan2(px - c.x, pz - c.z) - c.h), need = -2 * v * Math.sin(e) / look, can = Math.min(v / 8.5, c.spec.grip / v);
    this.inp.steer = clamp(need / can, -1, 1);
    // slow down for the tightest thing inside the braking distance
    let vt = 99; const g = Math.sqrt(c.spec.grip * .86) * this.skill, n = Math.ceil((10 + v * v / 34) / t.ds);
    for (let j = 1; j < n; j += 2) { const q = (c.idx + j) % t.n; vt = Math.min(vt, Math.sqrt((t.corner[q] * g) ** 2 + 2 * 15 * Math.max(0, j * t.ds - 5))); }
    const gap = lead === undefined ? 0 : clamp((lead - c.total) / 120, -1, 1); // gentle rubber band
    vt = Math.min(vt, c.spec.vmax * (.9 + .1 * this.skill) * (1 + gap * .07 + c.up * .006));
    this.inp.gas = c.vf < vt ? 1 : 0; this.inp.brake = c.vf > vt + 1.5 ? clamp((c.vf - vt) / 6, .25, 1) : 0; if (this.inp.brake > .29 && Math.abs(this.inp.steer) > .4) this.inp.brake = .29;
    this.inp.nitro = gap > .3 && Math.abs(this.inp.steer) < .2 && vt > c.spec.vmax * .8;
    return this.inp;
  }
}
