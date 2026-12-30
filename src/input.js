// Steering: on-screen wheel, two arrows or tilting the phone. Two pedals + nitro on screen, keyboard on a computer.
export const input = {
  steer: 0, gas: 0, brake: 0, nitro: false, tilt: 0, hasTilt: false, rotated: false, neutral: 0, opt: { sens: 5, invert: false, auto: false, steer: 'tilt' },
  held: new Set(), keys: new Set(), wheel: 0, grip: null, // wheel = degrees turned, grip = the finger holding it
  // must be called from a tap (iOS asks for permission)
  async enable() {
    if (typeof DeviceOrientationEvent === 'undefined') return false;
    try { if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return false; } catch { return false; }
    if (!this.listening) { this.listening = true; addEventListener('deviceorientation', e => this.onTilt(e)); } return true;
  },
  onTilt(e) {
    if (e.beta === null || e.gamma === null) return; this.hasTilt = true; const r = Math.PI / 180, b = e.beta * r, g = e.gamma * r;
    // gravity in the phone's own axes, then along the screen's right edge: works however far back the phone leans
    const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), a = (this.rotated ? 90 : screen.orientation?.angle ?? window.orientation ?? 0) * r;
    this.raw = -Math.asin(Math.max(-1, Math.min(1, ux * Math.cos(a) - uy * Math.sin(a)))) / r;
  },
  calibrate() { this.neutral = Math.max(-25, Math.min(25, this.raw || 0)); },
  bind(el, name) {
    const ids = new Set(), set = () => { ids.size ? this.held.add(name) : this.held.delete(name); el.classList.toggle('on', ids.size > 0); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch {} ids.add(e.pointerId); set(); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { ids.delete(e.pointerId); set(); });
    el.addEventListener('contextmenu', e => e.preventDefault());
  },
  get lock() { return 130 - this.opt.sens * 8; }, // degrees to full steering
  bindWheel(el) { // grab it anywhere and turn it; it springs back when released
    let last = 0; const at = e => { const r = el.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; return [Math.atan2(y, x) * 180 / Math.PI, Math.hypot(x, y) > r.width * .1]; };
    el.addEventListener('pointerdown', e => { e.preventDefault(); if (this.grip !== null) return; try { el.setPointerCapture(e.pointerId); } catch {} this.grip = e.pointerId; last = at(e)[0]; el.classList.add('on'); });
    el.addEventListener('pointermove', e => { if (e.pointerId !== this.grip) return; const [a, far] = at(e), d = (a - last + 540) % 360 - 180; last = a; if (far) this.wheel = Math.max(-this.lock, Math.min(this.lock, this.wheel + d)); }); // too close to the hub the angle jumps
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (e.pointerId === this.grip) this.grip = null; if (this.grip === null) el.classList.remove('on'); });
    el.addEventListener('contextmenu', e => e.preventDefault());
  },
  release() { this.held.clear(); this.keys.clear(); this.wheel = 0; this.grip = null; },
  update(dt) {
    const h = n => this.held.has(n), k = (...c) => c.some(x => this.keys.has(x)), o = this.opt;
    const key = (k('ArrowRight', 'KeyD') || h('right') ? 1 : 0) - (k('ArrowLeft', 'KeyA') || h('left') ? 1 : 0); let want = 0, rate = 5;
    if (this.grip === null) this.wheel = Math.abs(this.wheel) < .5 ? 0 : this.wheel * Math.exp(-dt * 14);
    if (key) want = key; else if (o.steer === 'wheel') { const v = this.wheel / this.lock; want = Math.sign(v) * Math.min(1, Math.abs(v)) ** 1.15; rate = 16; } else if (this.hasTilt && o.steer === 'tilt') {
      const max = 36 - o.sens * 2.6, v = ((this.raw || 0) - this.neutral) * (o.invert ? -1 : 1), m = Math.max(0, Math.abs(v) - 1.2) / max; want = Math.sign(v) * Math.min(1, m) ** 1.2; rate = 16;
    }
    this.steer += (want - this.steer) * Math.min(1, dt * rate * (key || rate > 5 ? 1 : 1.8));
    this.brake = k('ArrowDown', 'KeyS', 'Space') || h('brake') ? 1 : 0; this.gas = k('ArrowUp', 'KeyW') || h('gas') || h('nitro') || (o.auto && !this.brake) ? 1 : 0; this.nitro = k('ShiftLeft', 'ShiftRight', 'KeyN') || h('nitro');
    return this;
  },
};
addEventListener('keydown', e => { if (e.target.matches?.('input')) return; input.keys.add(e.code); if (/^(Arrow|Space)/.test(e.code) && document.body.dataset.view === 'race') e.preventDefault(); });
addEventListener('keyup', e => input.keys.delete(e.code)); addEventListener('blur', () => input.release());
