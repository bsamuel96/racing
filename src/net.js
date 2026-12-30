// WebSocket room client: reconnects by itself and keeps a shared clock with the server.
export class Net {
  constructor(on) { this.on = on; this.off = 0; this.rtt = 1e9; this.hello = null; this.dead = false; this.tries = 0; }
  now() { return Date.now() + this.off; }
  open(hello) { // hello() returns the first message, so a reconnect can carry the token
    this.hello = hello; const ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => { this.tries = 0; ws.send(JSON.stringify(this.hello())); this.rtt = 1e9; for (let i = 0; i < 5; i++) setTimeout(() => this.ping(), i * 180); clearInterval(this.iv); this.iv = setInterval(() => this.ping(), 5000); };
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'P') { const r = Date.now() - m.c; if (r <= this.rtt * 1.15) { this.rtt = Math.min(r, this.rtt); this.off = m.s - (m.c + r / 2); } return; } this.on(m); };
    ws.onclose = e => { clearInterval(this.iv); if (this.dead || e.code === 4001) return; this.on({ t: 'offline' }); setTimeout(() => !this.dead && this.open(this.hello), Math.min(4000, 400 * 2 ** this.tries++)); };
  }
  ping() { this.send({ t: 'p', c: Date.now() }); }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.send({ t: 'bye' }); this.dead = true; clearInterval(this.iv); this.ws?.close(); }
}
