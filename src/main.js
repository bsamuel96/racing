import '@fontsource/barlow/500.css'; import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css'; import '@fontsource/barlow-condensed/800.css'; import '@fontsource/barlow-condensed/800-italic.css';
import './style.css';
import * as THREE from 'three';
import QRCode from 'qrcode';
import { TRACKS, outline } from './track.js';
import { ENVS } from './world.js';
import { CARS, COLORS, carById, preload } from './cars.js';
import { Stage } from './stage.js';
import { Race, botRoster, fmt, LEVELS } from './race.js';
import { MAX_UP } from './pickups.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { Net } from './net.js';

const $ = id => document.getElementById(id), app = $('app'), body = document.body, esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), touch = matchMedia('(pointer:coarse)').matches;
const store = (() => { try { return JSON.parse(localStorage.racing || '{}'); } catch { return {}; } })();
const S = { name: '', car: 'concept', color: COLORS[0], track: 'inel', env: 'padure', laps: 3, bots: 3, level: 'mediu', sens: 5, invert: false, auto: false, steer: 'tilt', sound: true, ...store };
const save = () => { try { localStorage.racing = JSON.stringify(S); } catch {} Object.assign(input.opt, { sens: S.sens, invert: S.invert, auto: S.auto, steer: S.steer }); };
save(); audio.on = S.sound;

// ---------- renderer + sizing ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !touch || devicePixelRatio < 2.5, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const cores = navigator.hardwareConcurrency || 4, quality = touch ? (cores <= 4 ? 0 : 1) : 2; const dprMax = Math.min(devicePixelRatio, touch ? 1.8 : 1.5); let dpr = dprMax, W = 1, H = 1, view = 'home', race = null, flow = 'solo', room = null, net = null, myId = null, editing = false;
const stage = new Stage(renderer);
function resize() {
  const w = innerWidth, h = innerHeight, rot = touch && view === 'race' && h > w; input.rotated = rot; W = rot ? h : w; H = rot ? w : h; app.style.width = W + 'px'; app.style.height = H + 'px'; app.style.transform = rot ? `translateX(${w}px) rotate(90deg)` : ''; app.classList.toggle('rot', rot); app.classList.toggle('land', W >= H * 1.05); app.classList.toggle('port', W < H * 1.05);
  renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); if (race) { race.camera.aspect = W / H; race.camera.updateProjectionMatrix(); if (race.smoke) race.smoke.m.material.uniforms.h.value = H * dpr; }
}
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250)); visualViewport?.addEventListener('resize', () => view !== 'race' || resize());
const show = v => { view = v; body.dataset.view = v; $('pause').classList.remove('show'); if (v !== 'race') { $('results').classList.remove('show'); $('count').className = ''; } resize(); if (v === 'home' || v === 'garage' || v === 'setup' || v === 'wait') stage.sync([{ id: 'me', car: S.car, color: S.color, name: S.name }]); };
let toastT; const toast = (t, ms = 3200) => { $('toast').textContent = t; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), ms); };
let lock = null; const awake = async () => { try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch {} }; document.addEventListener('visibilitychange', () => { if (!document.hidden && (race || net)) awake(); if (document.hidden && race?.mode === 'solo' && !race.ended) pause(true); });
async function grab() { // inside a tap: sound, tilt permission, fullscreen
  audio.unlock(); awake(); if (!touch) return; const t = S.steer === 'tilt' ? tiltOn() : null; try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } } catch {} await t;
}
async function tiltOn() { const ok = await input.enable(); if (!ok) toast(isSecureContext ? 'Fără acces la senzorul de mișcare. Folosești săgețile.' : 'Înclinarea merge doar pe https. Folosești săgețile.'); return ok; } // inside a tap: iOS asks for permission
const landscape = on => { try { on ? screen.orientation.lock('landscape').catch(() => {}) : screen.orientation.unlock(); } catch {} };

// ---------- menus ----------
const thumb = e => { const [a, b] = e.sky, g = e.ground[0]; const sun = e.night ? '' : `<circle cx="${e.elev > 40 ? 150 : 120}" cy="${62 - e.elev}" r="9" fill="${e.sun}"/>`, city = e.id === 'oras' ? '<path d="M8 60V26h16v34M30 60V12h14v48M50 60V30h18v30M74 60V8h15v52M96 60V22h20v38M122 60V14h13v46M142 60V28h20v32M168 60V18h16v42" fill="#0c0a18"/><path d="M34 18h6M34 26h6M78 16h7M78 26h7M78 36h7M102 30h9M126 22h5M126 32h5M12 34h7M172 26h7M172 38h7" stroke="#ffc36b" stroke-width="3"/>' : `<path d="M0 46 34 ${e.water ? 40 : 18}l26 20 34-${e.water ? 6 : 26} 36 28 30-${e.water ? 4 : 16} 40 18v20H0z" fill="${e.mount[0]}"/>`; return `<svg viewBox="0 0 200 72" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g${e.id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".8" stop-color="${b}"/></linearGradient></defs><rect width="200" height="72" fill="url(#g${e.id})"/>${sun}${city}<path d="M0 54q100-10 200 0v18H0z" fill="${e.water || g}"/><path d="M84 72 98 52h4l14 20z" fill="#2c2b31"/></svg>`; };
const STEER = [['wheel', 'Volan', '<circle cx="16" cy="16" r="12"/><path d="M4 16h24M16 16v12"/>'], ['btn', 'Săgeți', '<path d="M13 7 4 16l9 9M19 7l9 9-9 9"/>'], ['tilt', 'Telefon', '<rect x="5" y="10" width="22" height="12" rx="2" transform="rotate(-18 16 16)"/><path d="M4 27q12 5 24 0"/>']];
const cfg = () => room && flow !== 'solo' ? room.cfg : S;
function renderSetup() {
  const c = cfg(); for (const el of document.querySelectorAll('[data-tiles]')) { const k = el.dataset.tiles; el.innerHTML = (k === 'track' ? TRACKS : ENVS).map(t => `<button data-set="${k}" data-v="${t.id}" aria-pressed="${c[k] === t.id}">${k === 'track' ? `<svg viewBox="-330 -240 660 500"><path class="t" d="${outline(t)}"/></svg>` : thumb(t)}<span>${t.name}${t.desc ? `<small>${t.desc}</small>` : ''}</span></button>`).join(''); }
  const seg = (label, k, vals, cur) => `<div class="opt"><span>${label}</span><span class="seg">${vals.map(([v, t]) => `<button data-set="${k}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</span></div>`;
  for (const el of document.querySelectorAll('[data-opts]')) el.innerHTML = seg('Tururi', 'laps', [1, 2, 3, 5].map(x => [x, x]), c.laps) + seg('Boți', 'bots', [0, 1, 2, 3, 5].map(x => [x, x]), c.bots) + (flow === 'solo' ? seg('Nivel', 'level', [['usor', 'Ușor'], ['mediu', 'Mediu'], ['greu', 'Greu']], S.level) : '');
  $('steerpick').innerHTML = touch ? STEER.map(([v, t, icon]) => `<button data-set="steer" data-v="${v}" aria-pressed="${S.steer === v}"><svg viewBox="0 0 32 32" aria-hidden="true">${icon}</svg>${t}</button>`).join('') : '';
  const tilt = S.steer === 'tilt'; $('settings').innerHTML = (touch ? seg('Viraj', 'steer', STEER, S.steer) : '') + (touch && S.steer !== 'btn' ? seg('Sensibilitate', 'sens', [[2, 'Mică'], [5, 'Medie'], [8, 'Mare']], S.sens) : '') + seg('Accelerație automată', 'auto', [[false, 'Nu'], [true, 'Da']], S.auto) + (touch && tilt ? seg('Direcție inversată', 'invert', [[false, 'Nu'], [true, 'Da']], S.invert) : '') + seg('Sunet', 'sound', [[true, 'Pornit'], [false, 'Oprit']], S.sound) + (touch && tilt ? '<div class="opt"><span>Poziția dreaptă a telefonului</span><span class="seg"><button data-calib>Setează acum</button></span></div>' : '');
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; audio.click(); const d = b.dataset;
  if (d.calib !== undefined) { input.calibrate(); return toast('Gata, asta e poziția dreaptă.'); }
  if (d.set) { const v = d.v === 'true' ? true : d.v === 'false' ? false : isNaN(d.v) ? d.v : +d.v; if (flow !== 'solo' && ['track', 'env', 'laps', 'bots'].includes(d.set)) { room.cfg = { ...room.cfg, [d.set]: v }; net.send({ t: 'cfg', cfg: room.cfg }); } else { S[d.set] = v; save(); if (d.set === 'sound') audio.mute(!v); if (d.set === 'steer') { input.release(); controls(); if (touch && v === 'tilt') tiltOn().then(() => setTimeout(controls, 300)); } } renderSetup(); }
  if (d.car) { const i = CARS.findIndex(c => c.id === S.car); S.car = CARS[(i + +d.car + CARS.length) % CARS.length].id; garage(); }
  if (d.color) { S.color = d.color; garage(); }
  if (d.go === 'solo') { flow = 'solo'; editing = false; garage(); show('garage'); }
  if (d.go === 'host') host(); if (d.edit !== undefined) { editing = true; garage(); show('garage'); }
  if (d.back !== undefined) back();
});
function garage() {
  const c = carById(S.car), bar = (v, a, b) => Math.round(28 + (v - a) / (b - a) * 72); save(); $('carname').textContent = c.name; $('carkind').textContent = c.kind; $('stats').innerHTML = [['Viteză', bar(c.vmax, 59, 66)], ['Accelerație', bar(c.acc, 12, 15)], ['Aderență', bar(c.grip, 20.5, 22.8)]].map(([n, v]) => `<span>${n}</span><i><u style="width:${v}%"></u></i>`).join('');
  $('colors').innerHTML = COLORS.map(x => `<button data-color="${x}" style="background:${x}" aria-pressed="${x === S.color}" aria-label="Culoare ${x}"></button>`).join(''); $('garagego').textContent = editing ? 'Gata' : flow === 'join' ? 'Intră în cursă' : 'Alege traseul'; if (document.activeElement !== $('name')) $('name').value = S.name;
  if (['home', 'garage', 'setup', 'wait'].includes(view)) stage.sync([{ id: 'me', car: S.car, color: S.color, name: S.name }]);
}
$('name').addEventListener('input', e => { S.name = e.target.value.replace(/[^\p{L}\p{N} .\-]/gu, '').slice(0, 10); garage(); }); $('name').addEventListener('keydown', e => e.key === 'Enter' && e.target.blur()); $('name').addEventListener('blur', e => { e.target.value = S.name = S.name.trim(); save(); scrollTo(0, 0); });
function named() { if (S.name.trim()) return true; $('name').focus(); toast('Scrie-ți numele pe plăcuță.'); return false; }
$('garagego').onclick = async () => {
  if (!named()) return; if (editing) { editing = false; net?.send({ t: 'me', name: S.name, car: S.car, color: S.color }); return show('wait'); }
  if (flow === 'solo') { renderSetup(); show('setup'); } else { grab(); join(); }
};
$('start').onclick = async () => { await grab(); landscape(true); solo(); };
$('codeform').onsubmit = e => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) return toast('Codul are 4 litere.'); enterCode(c); };
let joinCode = ''; function enterCode(c) { joinCode = c; flow = 'join'; editing = false; garage(); show('garage'); }
function back() {
  if (view === 'setup') return show('garage'); if (view === 'garage' && editing) { editing = false; return show('wait'); }
  leave(); flow = 'solo'; history.replaceState(null, '', '/'); show('home');
}
function leave() { net?.close(); net = null; room = null; myId = null; endRace(); landscape(false); try { sessionStorage.removeItem('room'); } catch {} }

// ---------- multiplayer ----------
const memo = { get: () => { try { return JSON.parse(sessionStorage.room || 'null'); } catch { return null; } }, set: v => { try { sessionStorage.room = JSON.stringify(v); } catch {} } };
function join() {
  net?.close(); net = new Net(onNet); $('garagego').disabled = true; net.open(() => { const m = memo.get(); return { t: 'join', code: joinCode, name: S.name, car: S.car, color: S.color, token: m?.code === joinCode ? m.token : undefined }; });
}
function host() { flow = 'host'; audio.unlock(); awake(); net?.close(); net = new Net(onNet); net.open(() => { const m = memo.get(); return { t: 'host', code: m?.host ? m.code : undefined, token: m?.host ? m.token : undefined }; }); renderSetup(); show('host'); stage.sync([]); }
let startAt = null, joinBase = location.origin;
function onNet(m) {
  switch (m.t) {
    case 'joined': myId = m.id; memo.set({ code: m.code, token: m.token }); $('garagego').disabled = false; if (view === 'garage' && !editing) show('wait'); break;
    case 'hosted': memo.set({ code: m.code, token: m.token, host: true }); if (m.lan && /^(localhost|127\.)/.test(location.hostname)) joinBase = m.lan; { const u = `${joinBase}/?c=${m.code}`; $('roomcode').textContent = m.code; $('joinurl').textContent = u.replace(/^https?:\/\//, ''); $('tvcode').textContent = 'Cod cameră: ' + m.code; QRCode.toCanvas($('qr'), u, { width: 600, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#131117', light: '#f6f5f0' } }); $('qr').style.width = $('qr').style.height = ''; } break;
    case 'room': room = m; onRoom(); break;
    case 'load': netRace(m); break;
    case 'go': startAt = m.startAt; break;
    case 'S': race?.snapshot(m.p); break;
    case 'fin': if (race) { for (const f of m.fin) { race.fin.set(f.id, f.time); } } break;
    case 'results': if (race) { for (const f of m.fin) race.fin.set(f.id, f.time); results(); } break;
    case 'offline': if (view !== 'garage') toast('Conexiune pierdută. Reîncerc…'); break;
    case 'closed': toast('Camera s-a închis.'); back(); break;
    case 'err': net?.close(); net = null; $('garagego').disabled = false; toast(m.e === 'full' ? 'Camera e plină.' : 'Nu există o cameră cu acest cod.'); try { sessionStorage.removeItem('room'); } catch {} if (view !== 'garage') { leave(); show('home'); } break;
  }
}
function onRoom() {
  const me = room.players.find(p => p.id === myId), busy = room.phase === 'race' || room.phase === 'loading', boss = room.leader === myId;
  if (race && race.mode !== 'solo') { if (room.phase === 'lobby') { endRace(); show(flow === 'host' ? 'host' : 'wait'); } else for (const c of [...race.list]) if (c.kind === 'remote' && c.id[0] === 'p' && !room.players.some(p => p.id === c.id)) race.remove(c.id); }
  if (flow === 'host') { renderSetup(); const n = room.players.length; $('hoststart').disabled = !n; $('hosthint').textContent = n ? `${n} ${n === 1 ? 'pilot' : 'piloți'} pe grilă. Apasă Start când sunteți gata.` : 'Aștept primul pilot. Mașinile apar aici pe măsură ce intră.'; if (view === 'host') stage.sync(room.players); return; }
  const T = TRACKS.find(t => t.id === room.cfg.track), E = ENVS.find(e => e.id === room.cfg.env); $('waittitle').textContent = me?.wait && busy ? 'Intri la următoarea cursă' : 'Ești în cameră'; $('waittext').textContent = me?.wait && busy ? 'Cursa e în desfășurare. Uită-te pe ecranul mare.' : `${T?.name} · ${E?.name} · ${room.cfg.laps} ${room.cfg.laps === 1 ? 'tur' : 'tururi'}. Ține telefonul pe orizontală când începe.`;
  $('waitlist').innerHTML = room.players.map(p => `<li class="${p.on ? '' : 'off'}" style="--c:${esc(p.color)}">${esc(p.name)}</li>`).join(''); $('leadstart').style.display = boss && !busy ? '' : 'none';
}
$('hoststart').onclick = $('leadstart').onclick = () => net?.send({ t: 'start' });

// ---------- race ----------
let soloT = 0, paused = false, loadId = 0;
const solo = () => { const seed = Math.random() * 1e6 | 0, r = botRoster(seed, S.bots); soloT = -4200; startRace({ mode: 'solo', track: S.track, env: S.env, laps: S.laps, seed, level: S.level, entries: [...r, { id: 'me', name: S.name, car: S.car, color: S.color, kind: 'me' }], clock: () => soloT }); };
function netRace(m) {
  startAt = null; const tv = flow === 'host', ps = m.grid.map(id => room.players.find(p => p.id === id)).filter(Boolean).map(p => ({ id: p.id, name: p.name, car: p.car, color: p.color, kind: p.id === myId ? 'me' : 'remote' })); if (!tv && !ps.some(p => p.kind === 'me')) return; if (!tv) landscape(true);
  const bots = room.hostOn ? botRoster(m.seed, m.cfg.bots).map(b => ({ ...b, kind: tv ? 'bot' : 'remote' })) : []; startRace({ mode: tv ? 'tv' : 'net', ...m.cfg, seed: m.seed, level: 'mediu', entries: [...ps, ...bots], clock: () => startAt === null ? -9000 : net.now() - startAt, now: () => net.now(), send: x => net?.send(x) });
}
async function startRace(o) {
  endRace(); const id = ++loadId; $('results').classList.remove('show'); const L = $('loading'); L.classList.add('show'); $('bar').style.transform = 'scaleX(.05)'; body.dataset.view = view = 'race'; app.classList.toggle('tvmode', o.mode === 'tv'); app.classList.toggle('nokeys', !touch); resize(); controls(); await new Promise(r => setTimeout(r, 40));
  const r = new Race({ ...o, quality, on: onRace }); try { await r.load(renderer, p => { $('bar').style.transform = `scaleX(${p})`; }); } catch (e) { console.error(e); L.classList.remove('show'); if (id === loadId) { toast('Nu am putut încărca traseul. Verifică internetul.'); if (o.mode === 'solo') show('setup'); else show(flow === 'host' ? 'host' : 'wait'); } return; }
  if (id !== loadId) { r.dispose(); return; } race = r; paused = false; r.ended = false; mapInit(); resize(); if (o.mode === 'tv') r.pinned = null; L.classList.remove('show'); renderSetup(); if (o.mode !== 'solo') net?.send({ t: 'ready' }); setTimeout(controls, 900); // by now the tilt sensor has answered, or the arrows take over
}
function endRace() { loadId++; $('loading').classList.remove('show'); if (race) { race.dispose(); race = null; } input.release(); app.classList.remove('tvmode'); }
function controls() { app.classList.toggle('wheelsteer', S.steer === 'wheel'); app.classList.toggle('btnsteer', S.steer === 'btn' || (touch && S.steer === 'tilt' && !input.hasTilt)); layoutBrake(); }
function layoutBrake() { const b = $('bbrake'), btn = app.classList.contains('btnsteer') || app.classList.contains('wheelsteer'); b.classList.toggle('moved', btn); (btn ? document.querySelector('.ctl.right') : document.querySelector('.ctl.left')).insertBefore(b, btn ? $('bgas') : null); }
for (const [i, n] of [['bgas', 'gas'], ['bbrake', 'brake'], ['bnitro', 'nitro'], ['bleft', 'left'], ['bright', 'right']]) input.bind($(i), n); input.bindWheel($('swheel'));
const flash = (t, small) => { const c = $('count'); c.className = ''; void c.offsetWidth; c.textContent = t; c.className = 'show' + (small ? ' small' : ''); };
let pickT; function onRace(ev, d) {
  if (ev === 'pick') { const p = $('picked'), n = race.me.car.up; p.textContent = d.kind === 'up' ? (n >= MAX_UP ? 'Viteză maximă!' : `Viteză +${n}`) : d.label; p.style.setProperty('--c', d.color); p.className = ''; void p.offsetWidth; p.className = 'show'; clearTimeout(pickT); pickT = setTimeout(() => { p.className = ''; }, 1300); }
  if (ev === 'count') flash(d || 'START', false); if (ev === 'lap') { if (d.lap < race.laps) { flash(d.lap === race.laps - 1 ? 'Ultimul tur' : fmt(d.time), true); audio.beep(700, .2, .15, 'triangle'); } $('hbest').textContent = 'Cel mai bun tur ' + fmt(d.best); }
  if (ev === 'fin') { if (race.mode === 'solo') { if (d.me) { audio.win(); setTimeout(() => race?.mode === 'solo' && results(), 1600); flash('Final', true); } } else { net?.send({ t: 'fin', id: d.id, time: d.time, best: Number.isFinite(d.best) ? d.best : 0 }); if (d.me) { audio.win(); flash('Final', true); } } }
}
function results() {
  if (!race) return; race.order(); race.ended = true; const me = race.rank.findIndex(c => c === race.me) + 1, tv = race.mode === 'tv', w = race.rank[0]; $('restitle').textContent = tv ? `${w?.name.toUpperCase()} câștigă!` : me === 1 ? 'Ai câștigat!' : `Locul ${me} din ${race.rank.length}`;
  $('reslist').innerHTML = race.rank.map((c, i) => `<li class="${c === race.me ? 'me' : ''}" style="--c:${esc(c.color)}"><b>${i + 1}</b><span>${esc(c.name)}</span>${race.fin.has(c.id) ? fmt(race.fin.get(c.id)) : race.mode === 'solo' ? 'încă pe traseu' : 'neterminat'}</li>`).join('');
  const boss = race.mode === 'solo' || tv || room?.leader === myId; $('again').style.display = boss ? '' : 'none'; $('reslobby').textContent = race.mode === 'solo' ? 'Garaj' : boss ? 'Înapoi în cameră' : 'Ieși'; $('resnote').textContent = boss ? (race.best < Infinity ? 'Cel mai bun tur al tău: ' + fmt(race.best) : '') : 'Următoarea cursă pornește de pe ecranul mare.'; $('results').classList.add('show');
}
$('again').onclick = () => { if (!race) return; if (race.mode === 'solo') solo(); else net?.send({ t: 'start' }); };
$('reslobby').onclick = () => { if (!race || race.mode === 'solo') { endRace(); landscape(false); garage(); show('garage'); } else if (race.mode === 'tv' || room?.leader === myId) net?.send({ t: 'lobby' }); else back(); };
const pause = p => { if (!race) return; paused = p && race.mode === 'solo'; $('pause').classList.toggle('show', p); input.release(); if (p) { renderSetup(); audio.engine(0, 0, 0, 0, false, false); } };
$('pausebtn').onclick = () => pause(true); $('resume').onclick = () => { audio.unlock(); pause(false); }; $('quit').onclick = () => { if (race?.mode === 'solo') { endRace(); landscape(false); show('setup'); } else if (flow === 'host') net?.send({ t: 'lobby' }); else back(); };
addEventListener('keydown', e => { if (e.code === 'Escape' && race && !race.ended) pause(!$('pause').classList.contains('show')); });
$('board').onclick = e => { const li = e.target.closest('li'); if (li && race) race.pinned = race.pinned === li.dataset.id ? null : li.dataset.id; };

// ---------- HUD ----------
let mapBg, mapK, mapX, mapZ, hudT = 0, upN = -1; const mc = $('map').getContext('2d');
function mapInit() { const p = race.t.pts, xs = p.map(q => q.x), zs = p.map(q => q.z), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...zs), d = Math.max(...zs); mapK = 224 / Math.max(b - a, d - c); mapX = 130 - (a + b) / 2 * mapK; mapZ = 130 - (c + d) / 2 * mapK; mapBg = document.createElement('canvas'); mapBg.width = mapBg.height = 260; const g = mapBg.getContext('2d'); g.beginPath(); p.forEach(q => g.lineTo(q.x * mapK + mapX, q.z * mapK + mapZ)); g.closePath(); g.lineJoin = 'round'; g.lineWidth = 15; g.strokeStyle = 'rgba(19,17,23,.75)'; g.stroke(); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke(); $('hbest').textContent = ''; }
function hud(dt) {
  const r = race, T = Math.max(0, r.time), tv = r.mode === 'tv'; mc.clearRect(0, 0, 260, 260); mc.drawImage(mapBg, 0, 0); for (const c of [...r.rank].reverse()) { const x = c.car.x * mapK + mapX, y = c.car.z * mapK + mapZ, m = c === r.me; mc.beginPath(); mc.arc(x, y, m ? 13 : 9, 0, 7); mc.fillStyle = c.color; mc.fill(); mc.lineWidth = m ? 5 : 3; mc.strokeStyle = m ? '#ffd400' : '#131117'; mc.stroke(); }
  if (!tv) { const c = r.me.car; $('hspeed').textContent = Math.round(Math.abs(c.vf) * 3.6); $('hnos').style.transform = `scaleX(${c.nitro})`; $('hnos').parentElement.classList.toggle('go', c.boost > .1); if (upN !== c.up) { upN = c.up; $('ups').innerHTML = Array.from({ length: MAX_UP }, (_, i) => `<i class="${i < upN ? 'on' : ''}"></i>`).join(''); $('ups').setAttribute('aria-label', `Upgrade viteză ${upN} din ${MAX_UP}`); } $('tiltdot').style.transform = `translateX(${input.steer * 72}px)`; if (S.steer === 'wheel') $('rim').style.transform = `rotate(${input.wheel}deg)`; $('htime').textContent = fmt(r.me.done ? r.me.time : T); if (c.wrong > .7 && !$('count').classList.contains('show')) flash('Sens greșit', true); }
  if ((hudT -= dt) > 0) return; hudT = .25; if (!tv) { $('hpos').textContent = r.rank.indexOf(r.me) + 1; $('hof').textContent = '/' + r.rank.length; $('hlap').textContent = `Tur ${Math.min(r.laps, Math.max(1, r.me.car.lap + 1))}/${r.laps}`; return; }
  $('htime').textContent = fmt(T); const lead = r.rank[0]; $('board').innerHTML = r.rank.map((c, i) => `<li data-id="${esc(c.id)}" class="${r.pinned === c.id ? 'pin' : ''}" style="--c:${esc(c.color)}"><b>${i + 1}</b><span>${esc(c.name)}</span><small>${r.fin.has(c.id) ? fmt(r.fin.get(c.id)) : i ? '+' + Math.max(0, lead.car.total - c.car.total | 0) + ' m' : `Tur ${Math.min(r.laps, Math.max(1, c.car.lap + 1))}/${r.laps}`}</small></li>`).join('');
}

// ---------- main loop with adaptive resolution ----------
let last = performance.now(), slow = 0, fast = 0, avg = 16; const gl = $('gl'); let px = null; gl.addEventListener('pointerdown', e => { px = e.clientX; }); addEventListener('pointermove', e => { if (px !== null) { stage.drag(e.clientX - px); px = e.clientX; } }); addEventListener('pointerup', () => { px = null; });
function freeRect() { if (view === 'host') { const j = document.querySelector('.join').getBoundingClientRect(), b = document.querySelector('.hostbar').getBoundingClientRect(); return W > H * 1.05 ? { x: j.right, y: 40, w: W - j.right, h: b.top - 40 } : { x: 0, y: j.bottom, w: W, h: Math.max(80, b.top - j.bottom) }; } const p = $(view)?.getBoundingClientRect(); if (!p) return null; return app.classList.contains('land') ? { x: 0, y: 0, w: p.left, h: H } : { x: 0, y: 0, w: W, h: Math.max(90, p.top) }; }
function frame(t) {
  requestAnimationFrame(frame); const raw = t - last; last = t; const dt = Math.min(.1, raw / 1000);
  if (view === 'race') { if (!race) return; if (!paused) { if (race.mode === 'solo') soloT += dt * 1000; race.update(dt); hud(dt); } renderer.render(race.world.scene, race.camera);
    if (raw < 200) { avg += (raw - avg) * .05; if (avg > 24) { slow += raw; fast = 0; } else if (avg < 17.6) { fast += raw; slow = 0; } else slow = fast = 0; if (slow > 1200 && dpr > .8) { dpr = Math.max(.8, dpr * .85); slow = 0; resize(); } else if (slow > 2500 && race.world.sun.castShadow) { race.world.sun.castShadow = false; slow = 0; } else if (fast > 9000 && dpr < dprMax) { dpr = Math.min(dprMax, dpr * 1.12); fast = 0; resize(); } }
  } else { stage.update(dt, W, H, freeRect()); renderer.render(stage.scene, stage.camera); }
}
await Promise.race([Promise.all(['700 40px "Barlow Condensed"', '800 italic 40px "Barlow Condensed"'].map(f => document.fonts.load(f, 'ABCȘȚĂ'))), new Promise(r => setTimeout(r, 2500))]);
renderSetup(); garage(); const q = new URLSearchParams(location.search).get('c'); if (/^[a-z]{4}$/i.test(q || '')) enterCode(q.toUpperCase()); else if (memo.get()?.host) host(); else show('home');
requestAnimationFrame(frame); setTimeout(() => preload(CARS.map(c => c.id)).catch(() => {}), 1500);
if (import.meta.env.DEV || location.search.includes('debug')) window.__g = { get race() { return race; }, S, input, stage, renderer, get dpr() { return dpr; }, get avg() { return avg; } };
