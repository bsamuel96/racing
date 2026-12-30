import { CatmullRomCurve3, Vector3 } from 'three';

// Control points are [x, z, height] in metres, closed loops. The start line sits on the first point.
export const TRACKS = [
  { id: 'inel', name: 'Inelul', desc: 'Rapid, ușor de învățat', width: 16, laps: 3,
    pts: [[-60, 120, 0], [60, 122, 0], [165, 105, 1], [225, 40, 3], [205, -45, 5], [125, -80, 5], [55, -52, 3], [-15, -50, 2], [-85, -92, 2], [-175, -80, 1], [-222, -10, 0], [-200, 72, 0], [-135, 112, 0]] },
  { id: 'serpentine', name: 'Serpentine', desc: 'Ace de păr, multă frână', width: 13, laps: 3,
    pts: [[-150, 150, 0], [-40, 152, 0], [70, 150, 1], [150, 132, 2], [178, 82, 4], [140, 42, 6], [60, 44, 8], [-20, 50, 9], [-62, 20, 10], [-30, -18, 11], [50, -22, 12], [130, -26, 12], [172, -62, 11], [140, -108, 9], [50, -112, 7], [-60, -104, 5], [-150, -96, 3], [-205, -45, 2], [-190, 20, 1], [-212, 88, 0], [-198, 135, 0]] },
  { id: 'grandprix', name: 'Marele Premiu', desc: 'Lung, cu șicane', width: 15, laps: 2,
    pts: [[-120, 200, 0], [0, 200, 0], [120, 198, 0], [212, 172, 1], [232, 108, 2], [186, 72, 3], [110, 84, 4], [48, 62, 4], [60, 6, 3], [130, -18, 2], [222, -12, 2], [292, -52, 3], [290, -128, 4], [215, -165, 5], [120, -140, 5], [30, -112, 4], [-45, -150, 3], [-130, -178, 2], [-212, -140, 1], [-222, -62, 1], [-160, -20, 2], [-120, 34, 3], [-165, 84, 2], [-248, 98, 1], [-268, 158, 0], [-210, 196, 0]] },
  { id: 'culmea', name: 'Culmea', desc: 'Urcări, coborâri, viraje lungi', width: 14, laps: 2,
    pts: [[0, 170, 0], [95, 160, 3], [180, 118, 9], [222, 40, 16], [205, -45, 21], [140, -105, 24], [60, -100, 21], [22, -40, 16], [-28, 18, 12], [-92, 8, 12], [-108, -58, 15], [-150, -118, 13], [-225, -100, 8], [-252, -20, 4], [-215, 58, 2], [-155, 108, 1], [-85, 158, 0]] },
];

export const RUNOFF = 5; // drivable strip between asphalt and barrier
const UP = new Vector3(0, 1, 0);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function buildTrack(def) {
  const curve = new CatmullRomCurve3(def.pts.map(p => new Vector3(p[0], p[2], p[1])), true, 'centripetal');
  curve.arcLengthDivisions = 3000;
  const L = curve.getLength(), n = Math.round(L / 2), ds = L / n;
  const pts = curve.getSpacedPoints(n).slice(0, n);
  const at = i => ((i % n) + n) % n;
  const half = def.width / 2, lim = half + RUNOFF;
  const tx = new Float32Array(n), tz = new Float32Array(n), slope = new Float32Array(n), k = new Float32Array(n), head = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[at(i - 1)], b = pts[at(i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l; slope[i] = (b.y - a.y) / l; head[i] = Math.atan2(dx, dz);
  }
  for (let i = 0; i < n; i++) k[i] = -angle(head[at(i + 1)] - head[at(i - 1)]) / (2 * ds); // > 0 turns right
  const smooth = (arr, r) => Float32Array.from(arr, (_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += arr[at(i + j)]; return s / (2 * r + 1); });
  const ks = smooth(smooth(k, 5), 5), bank = Float32Array.from(ks, v => clamp(v * 5, -.11, .11));

  const t = { def, L, n, ds, pts, tx, tz, slope, k: ks, head, bank, half, lim, at };
  // nearest point on the centre line -> { i, f, s, lat }
  t.locate = (x, z, hint = -1, out = {}) => {
    let best = 1e18, bi = 0;
    const test = i => { const p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = i; } };
    if (hint < 0) for (let i = 0; i < n; i++) test(i); else for (let j = -12; j <= 12; j++) test(at(hint + j));
    let p = pts[bi], f = ((x - p.x) * tx[bi] + (z - p.z) * tz[bi]) / ds;
    if (f < 0) { bi = at(bi - 1); p = pts[bi]; f = ((x - p.x) * tx[bi] + (z - p.z) * tz[bi]) / ds; }
    f = clamp(f, 0, 1); const q = pts[at(bi + 1)], cx = p.x + (q.x - p.x) * f, cz = p.z + (q.z - p.z) * f, j = at(bi + 1);
    const ax = tx[bi] + (tx[j] - tx[bi]) * f, az = tz[bi] + (tz[j] - tz[bi]) * f;
    out.i = bi; out.f = f; out.s = (bi + f) * ds; out.lat = (x - cx) * -az + (z - cz) * ax; out.tx = ax; out.tz = az;
    return out;
  };
  const mix = (arr, i, f) => arr[i] + (arr[at(i + 1)] - arr[i]) * f;
  t.surface = (i, f, lat, out) => {
    const a = pts[i].y, b = pts[at(i + 1)].y, bk = mix(bank, i, f);
    out.y = a + (b - a) * f - lat * bk; out.slope = mix(slope, i, f); out.bank = bk; return out;
  };
  t.point = (s, lat, v = new Vector3()) => {
    const u = ((s % L) + L) % L / ds, i = Math.floor(u) % n, f = u - Math.floor(u), p = pts[i], q = pts[at(i + 1)];
    const ax = mix(tx, i, f), az = mix(tz, i, f);
    return v.set(p.x + (q.x - p.x) * f - az * lat, p.y + (q.y - p.y) * f - lat * mix(bank, i, f), p.z + (q.z - p.z) * f + ax * lat);
  };
  t.heading = s => { const u = ((s % L) + L) % L / ds, i = Math.floor(u) % n; return Math.atan2(mix(tx, i, u - Math.floor(u)), mix(tz, i, u - Math.floor(u))); };

  // racing line: an elastic band pulled tight inside the asphalt
  const off = new Float32Array(n), room = half - 2.1, px = new Float32Array(n), pz = new Float32Array(n);
  for (let it = 0; it < 500; it++) {
    for (let i = 0; i < n; i++) { px[i] = pts[i].x - tz[i] * off[i]; pz[i] = pts[i].z + tx[i] * off[i]; }
    for (let i = 0; i < n; i++) { const a = at(i - 5), b = at(i + 5), mx = (px[a] + px[b]) / 2 - px[i], mz = (pz[a] + pz[b]) / 2 - pz[i]; off[i] = clamp(off[i] + (mx * -tz[i] + mz * tx[i]) * .5, -room, room); }
  }
  t.line = smooth(off, 3);
  const vmax = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = j => [pts[at(j)].x - tz[at(j)] * t.line[at(j)], pts[at(j)].z + tx[at(j)] * t.line[at(j)]], [ax, az] = p(i - 4), [bx, bz] = p(i), [cx, cz] = p(i + 4);
    const a = Math.hypot(bx - ax, bz - az), b = Math.hypot(cx - bx, cz - bz), c = Math.hypot(cx - ax, cz - az), area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
    vmax[i] = Math.sqrt(1 / Math.max(1e-4, 4 * area / (a * b * c || 1))); // times sqrt(grip) = corner speed
  }
  t.corner = vmax;
  return t;
}
export const angle = a => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
export const outline = def => { // small SVG path for menus
  const c = new CatmullRomCurve3(def.pts.map(p => new Vector3(p[0], 0, p[1])), true, 'centripetal').getSpacedPoints(120);
  return 'M' + c.map(p => p.x.toFixed(0) + ' ' + p.z.toFixed(0)).join('L') + 'Z';
};
export { UP };
