// Static files + multiplayer rooms. Everything lives in memory: a restart closes open rooms.
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import sirv from 'sirv';
import { WebSocketServer } from 'ws';

// `npm run local` = https on the home network. Phones only expose the tilt sensor over https.
const LAN = process.argv.includes('--lan');
const PORT = process.env.PORT || (LAN ? 3443 : 3000);
const lanIp = () => Object.entries(os.networkInterfaces()).filter(([n]) => !/vEthernet|WSL|VirtualBox|VMware|Tailscale|Loopback/i.test(n)).flatMap(([, a]) => a).filter(a => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address)).map(a => a.address)[0];
const LAN_URL = LAN ? `https://${lanIp() || 'localhost'}:${PORT}` : undefined;
const tls = LAN ? await (await import('selfsigned')).generate([{ name: 'commonName', value: lanIp() || 'localhost' }], { days: 365, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...(lanIp() ? [{ type: 7, ip: lanIp() }] : [])] }] }) : null;
const MAX_PLAYERS = 12, MAX_ROOMS = 300, GRACE = 25_000, ROOM_IDLE = 10 * 60_000;
const assets = sirv('dist', {
  gzip: true, brotli: true, etag: true, single: true,
  setHeaders(res, path) {
    res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : path.match(/\.(glb|webp|png)$/) ? 'public,max-age=86400' : 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  },
});
const handler = (req, res) => {
  if (req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  assets(req, res, () => { res.writeHead(404); res.end(); });
};
const server = LAN ? https.createServer({ key: tls.private, cert: tls.cert }, handler) : http.createServer(handler);

const rooms = new Map();
const ABC = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const newCode = () => { for (;;) { const c = Array.from(randomBytes(4), b => ABC[b % ABC.length]).join(''); if (!rooms.has(c)) return c; } };
const now = () => Date.now();
const send = (ws, m) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 256_000) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
const all = (r, m) => { const s = JSON.stringify(m); send(r.host, s); for (const p of r.players.values()) send(p.ws, s); };
const int = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
const slug = (v, d) => typeof v === 'string' && /^[a-z0-9-]{1,24}$/.test(v) ? v : d;
const cleanName = v => String(v ?? '').normalize('NFC').replace(/[^\p{L}\p{N} .\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 10) || 'PILOT';
const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#7b2ff7';

function publish(r) {
  const players = [...r.players.values()].map(p => ({ id: p.id, name: p.name, car: p.car, color: p.color, on: !!p.ws, wait: !!p.wait }));
  all(r, { t: 'room', code: r.code, phase: r.phase, cfg: r.cfg, players, leader: leader(r)?.id ?? null, hostOn: !!r.host });
}
const leader = r => [...r.players.values()].find(p => p.ws);
const racers = r => [...r.players.values()].filter(p => !p.wait);

function load(r) {
  if (r.phase !== 'lobby' && r.phase !== 'results') return;
  for (const p of [...r.players.values()]) { if (!p.ws) r.players.delete(p.id); else p.wait = false; }
  if (!r.players.size) return;
  r.phase = 'loading'; r.ready = new Set(); r.fin = []; r.state = {}; r.finTimer = clearTimeout(r.finTimer);
  const grid = [...r.players.keys()].sort(() => Math.random() - .5);
  publish(r);
  all(r, { t: 'load', cfg: r.cfg, seed: randomBytes(3).readUIntBE(0, 3), grid });
  clearTimeout(r.goTimer); r.goTimer = setTimeout(() => go(r), 20_000);
}
function go(r) {
  if (r.phase !== 'loading') return;
  clearTimeout(r.goTimer); r.phase = 'race'; r.startAt = now() + 4500;
  publish(r); all(r, { t: 'go', startAt: r.startAt });
}
function checkReady(r) {
  if (r.phase === 'loading' && (!r.host || r.ready.has('host')) && racers(r).every(p => !p.ws || r.ready.has(p.id))) go(r);
}
function finish(r, id, time, best) {
  if (r.phase !== 'race' || r.fin.some(f => f.id === id)) return;
  r.fin.push({ id, time, best }); r.fin.sort((a, b) => a.time - b.time);
  all(r, { t: 'fin', fin: r.fin });
  if (!r.finTimer && !String(id).startsWith('b')) r.finTimer = setTimeout(() => results(r), 45_000);
  checkDone(r);
}
function checkDone(r) { if (r.phase === 'race' && racers(r).every(p => !p.ws || r.fin.some(f => f.id === p.id))) { clearTimeout(r.finTimer); r.finTimer = setTimeout(() => results(r), 3500); } }
function results(r) { if (r.phase !== 'race') return; r.finTimer = clearTimeout(r.finTimer); r.phase = 'results'; publish(r); all(r, { t: 'results', fin: r.fin }); }
function toLobby(r) { clearTimeout(r.goTimer); r.finTimer = clearTimeout(r.finTimer); r.phase = 'lobby'; for (const p of r.players.values()) p.wait = false; publish(r); }
function close(r) { clearTimeout(r.goTimer); clearTimeout(r.finTimer); all(r, { t: 'closed' }); rooms.delete(r.code); }

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096, perMessageDeflate: false });
wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
  let r = null, me = null, host = false, budget = 120, last = now();
  ws.on('message', raw => {
    const t = now(); budget = Math.min(120, budget + (t - last) * .08); last = t; if (--budget < 0) return;
    let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'p') return send(ws, { t: 'P', c: m.c, s: t });
    if (!r) {
      if (m.t === 'host') {
        const old = typeof m.token === 'string' && rooms.get(m.code);
        if (old && old.token === m.token) { r = old; if (r.host && r.host !== ws) r.host.close(4001); }
        else {
          if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'err', e: 'full' });
          r = { code: newCode(), token: randomBytes(12).toString('hex'), phase: 'lobby', cfg: { track: 'inel', env: 'padure', laps: 3, bots: 2 }, players: new Map(), state: {}, fin: [], n: 0, seen: t };
          rooms.set(r.code, r);
        }
        host = true; r.host = ws; send(ws, { t: 'hosted', code: r.code, token: r.token, lan: LAN_URL }); publish(r);
      } else if (m.t === 'join') {
        const room = rooms.get(String(m.code || '').toUpperCase()); if (!room) return send(ws, { t: 'err', e: 'nocode' });
        me = typeof m.token === 'string' ? [...room.players.values()].find(p => p.token === m.token) : null;
        if (!me) {
          if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', e: 'full' });
          me = { id: 'p' + (++room.n), token: randomBytes(12).toString('hex'), wait: room.phase === 'race' || room.phase === 'loading' };
          room.players.set(me.id, me);
        } else { clearTimeout(me.gone); if (me.ws && me.ws !== ws) me.ws.close(4001); }
        r = room; me.ws = ws; me.name = cleanName(m.name); me.car = slug(m.car, 'concept'); me.color = color(m.color);
        send(ws, { t: 'joined', id: me.id, token: me.token, code: r.code }); publish(r);
      }
      return;
    }
    r.seen = t; const boss = host || leader(r) === me;
    switch (m.t) {
      case 'me': if (me) { me.name = cleanName(m.name); me.car = slug(m.car, me.car); me.color = color(m.color); publish(r); } break;
      case 'cfg': if (boss && r.phase !== 'race' && r.phase !== 'loading' && m.cfg) { const c = m.cfg; r.cfg = { track: slug(c.track, r.cfg.track), env: slug(c.env, r.cfg.env), laps: int(c.laps, 1, 9, 3), bots: int(c.bots, 0, 5, 2) }; publish(r); } break;
      case 'start': if (boss) load(r); break;
      case 'lobby': if (boss) toLobby(r); break;
      case 'ready': if (r.phase === 'loading') { r.ready.add(host ? 'host' : me.id); checkReady(r); } break;
      case 's': // own car, or the bots when it comes from the big screen
        if (r.phase !== 'race' || !Array.isArray(m.d)) break;
        if (host) { for (const b of m.d.slice(0, 5)) if (Array.isArray(b) && /^b\d$/.test(b[0]) && okState(b[1])) r.state[b[0]] = [m.ts, ...b[1]]; }
        else if (okState(m.d)) r.state[me.id] = [m.ts, ...m.d];
        r.dirty = true; break;
      case 'fin': if (Number.isFinite(m.time)) finish(r, host ? (/^b\d$/.test(m.id) ? m.id : 'b0') : me.id, Math.round(m.time), Math.round(m.best) || 0); break;
      case 'bye': ws.close(1000); if (me) drop(r, me); break;
    }
  });
  ws.on('close', () => {
    if (!r) return;
    if (host) { if (r.host === ws) { r.host = null; publish(r); } }
    else if (me && me.ws === ws) { me.ws = null; clearTimeout(me.gone); me.gone = setTimeout(() => drop(r, me), GRACE); publish(r); checkReady(r); checkDone(r); }
  });
});
const okState = d => Array.isArray(d) && d.length === 7 && d.every(Number.isFinite);
function drop(r, p) { if (p.ws && p.ws.readyState === 1) return; clearTimeout(p.gone); if (r.players.delete(p.id)) { delete r.state[p.id]; publish(r); checkReady(r); if (r.players.size) checkDone(r); else if (r.phase !== 'lobby') toLobby(r); } }

setInterval(() => { for (const r of rooms.values()) if (r.dirty) { r.dirty = false; all(r, { t: 'S', p: r.state }); } }, 50);
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
  for (const r of rooms.values()) { if (r.host || leader(r)) r.seen = Math.max(r.seen, now() - ROOM_IDLE * .5); if (now() - r.seen > ROOM_IDLE) close(r); }
}, 20_000);
server.listen(PORT, '0.0.0.0', () => console.log(LAN ? `\n  Pe acest PC:   https://localhost:${PORT}\n  Pe telefon:    ${LAN_URL}   (același Wi-Fi)\n  Browserul avertizează că certificatul e local: apasă Avansat, apoi Continuă.\n` : 'racing on :' + PORT));
process.on('SIGTERM', () => { for (const ws of wss.clients) ws.close(1012); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000); });
