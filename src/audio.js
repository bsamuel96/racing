// All sound is synthesised: no files to download.
let ac = null, out, eng, noise; export const audio = {
  on: true,
  unlock() { if (!ac) { try { ac = new AudioContext(); } catch { return; } build(); } if (ac.state === 'suspended') ac.resume().catch(() => {}); },
  mute(m) { this.on = !m; if (out) out.gain.setTargetAtTime(m ? 0 : .8, ac.currentTime, .05); },
  engine(vf, gas, boost, slip, off, live = true) {
    if (!ac) return; const t = ac.currentTime, v = Math.abs(vf), tops = [0, 13, 24, 36, 49, 80]; let g = 1; while (g < 5 && v > tops[g]) g++;
    const r = Math.min(1, (v - tops[g - 1] * .72) / (tops[g] - tops[g - 1] * .72)), rpm = 52 + r * 118 + gas * 10; const set = (p, x, k = .05) => p.setTargetAtTime(x, t, k);
    set(eng.a.frequency, rpm); set(eng.b.frequency, rpm * 1.503); set(eng.c.frequency, rpm * .5); set(eng.f.frequency, 380 + r * 1300 + gas * 1100); set(eng.g.gain, live ? .1 + gas * .1 : 0); set(eng.wind.gain, live ? Math.min(.14, v * v * .00003) : 0, .1); set(eng.skid.gain, live && !off ? Math.min(.2, Math.max(0, slip - 2.4) * .05) : 0); set(eng.dirt.gain, live && off ? Math.min(.22, v * .008) : 0); set(eng.ns.gain, boost * .16);
  },
  beep(f, d = .16, v = .22, type = 'square') { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d); },
  hit(p) { if (!ac) return; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime; s.buffer = noise; f.type = 'lowpass'; f.frequency.value = 260 + p * 900; g.gain.setValueAtTime(.15 + p * .6, t); g.gain.exponentialRampToValueAtTime(.001, t + .28); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + .3); },
  win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.beep(f, .35, .18, 'triangle'), i * 130)); },
  pick(kind) { ({ nitro: [520, 780, 1040], turbo: [440, 880, 1320, 1760], up: [784, 1175], scut: [392, 523, 659] })[kind].forEach((f, i) => setTimeout(() => this.beep(f, .16, .16, 'triangle'), i * 55)); },
  click() { this.beep(620, .05, .06, 'triangle'); },
};
function build() {
  out = ac.createGain(); out.gain.value = audio.on ? .8 : 0; const lim = ac.createDynamicsCompressor(); out.connect(lim).connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const osc = (type, v) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; g.gain.value = v; o.connect(g); o.start(); return [o, g]; };
  const f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'lowpass'; f.Q.value = 1.4; g.gain.value = 0; const [a, ag] = osc('sawtooth', .5), [b, bg] = osc('sawtooth', .28), [c, cg] = osc('square', .4); for (const x of [ag, bg, cg]) x.connect(f); f.connect(g).connect(out);
  const band = (type, fr, q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), v = ac.createGain(); s.buffer = noise; s.loop = true; b.type = type; b.frequency.value = fr; b.Q.value = q; v.gain.value = 0; s.connect(b).connect(v).connect(out); s.start(); return v; };
  eng = { a, b, c, f, g, wind: band('bandpass', 700, .5), skid: band('bandpass', 1500, 5), dirt: band('lowpass', 420, .8), ns: band('highpass', 2400, .7) };
}
