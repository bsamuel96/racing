import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RUNOFF } from './track.js';

export const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader();
const lerp = (a, b, t) => a + (b - a) * t, clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep;
export const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export const ENVS = [
  { id: 'padure', name: 'Pădure', sky: ['#2b78cf', '#cfe4f2', '#7f9a6a'], sun: '#fff0d2', elev: 42, az: 120, sunI: 3.1, hemi: 1.15, clouds: .55, fog: ['#c4dcec', 130, 900], tex: 'grass', ground: ['#5d8a35', '#7aa645', '#47702c'], hill: 26, mount: ['#54785a', '#86a3ad'], road: '#ffffff', rail: 'rail' },
  { id: 'desert', name: 'Deșert', sky: ['#34508f', '#ffb27a', '#b5764a'], sun: '#ffb978', elev: 15, az: 60, sunI: 3.3, hemi: 1.0, clouds: .35, fog: ['#f3b384', 120, 860], tex: 'sand', ground: ['#cf8f52', '#dfaa6b', '#b97440'], hill: 16, mount: ['#a4553a', '#d08a62'], road: '#ffe9d2', rail: 'rail' },
  { id: 'oras', name: 'Oraș, noaptea', night: true, sky: ['#04050d', '#33235c', '#0b0a14'], sun: '#9fb4ff', elev: 50, az: 210, sunI: .55, hemi: .62, clouds: .25, stars: 1, fog: ['#1c1636', 90, 620], tex: 'concrete', ground: ['#3a3b46', '#454653', '#2f303a'], hill: 0, mount: ['#120f22', '#1f1838'], road: '#aab0c8', rail: 'neon' },
  { id: 'iarna', name: 'Iarnă', sky: ['#6f9dcc', '#eef1f5', '#d5dee8'], sun: '#ffe6c8', elev: 20, az: 300, sunI: 2.5, hemi: 1.25, clouds: .8, fog: ['#e3eaf1', 70, 620], tex: 'snow', ground: ['#e9f0f7', '#f8fbff', '#d3dfec'], hill: 34, mount: ['#9fb4c9', '#dfe8f1'], road: '#dfe9f5', rail: 'rail', snow: true },
  { id: 'plaja', name: 'Plajă', sky: ['#0f86d6', '#c5eef2', '#e6d9b0'], sun: '#fff4da', elev: 55, az: 30, sunI: 3.3, hemi: 1.2, clouds: .5, fog: ['#c2e9f0', 160, 1000], tex: 'sand', ground: ['#ecd9a3', '#f3e5bb', '#8fb04c'], hill: -11, mount: ['#3f8d6b', '#7fc0c4'], road: '#fff8e8', rail: 'wall', water: '#12a5b8' },
];

// ---------- props: one shared vertex-coloured material, merged per 90 m cell ----------
let props = null; const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _c = new THREE.Color();
export async function loadProps() {
  if (props) return props; const g = await gltf.loadAsync('/models/props.glb'), out = {};
  g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => { if (o.isMesh) out[o.name] = bake([{ geo: o.geometry, m: o.matrixWorld }]); });
  const box = (w, h, d, x, y, z, color, glow) => ({ geo: new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, glow });
  out.lamp = bake([box(.16, 7, .16, 0, 3.5, 0, '#4a4d5a'), box(.12, .12, 2.6, 0, 7, 1.2, '#4a4d5a'), box(.42, .1, 1, 0, 6.92, 2.1, '#ffe2b0', true)], true);
  out.sign = bake([box(1, 1, .18, 0, .5, 0, '#ffffff', true)], true);
  out.flag = bake([box(.09, 6, .09, 0, 3, 0, '#d8d8e0'), box(.03, 1.1, 1.9, 0, 5.3, .98, '#ffffff')], true);
  return props = out;
}
function bake(parts, raw) {
  let n = 0, m = 0; for (const p of parts) { n += p.geo.attributes.position.count; m += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 4), idx = new Uint32Array(m); let a = 0, b = 0;
  for (const p of parts) {
    const P = p.geo.attributes.position, N = p.geo.attributes.normal, C = p.geo.attributes.color, I = p.geo.index, nm = p.m && new THREE.Matrix3().getNormalMatrix(p.m); if (p.color) _c.set(p.color);
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i); if (p.m) _v.applyMatrix4(p.m); _v.toArray(pos, (a + i) * 3);
      _v.fromBufferAttribute(N, i); if (nm) _v.applyMatrix3(nm); _v.normalize().toArray(nor, (a + i) * 3);
      col.set(p.color ? [_c.r, _c.g, _c.b, p.glow ? 0 : 1] : [C.getX(i), C.getY(i), C.getZ(i), C.itemSize > 3 ? C.getW(i) : 1], (a + i) * 4);
    }
    const k = I ? I.count : P.count; for (let i = 0; i < k; i++) idx[b + i] = a + (I ? I.getX(i) : i); a += P.count; b += k;
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const cx = raw ? 0 : (lo[0] + hi[0]) / 2, cz = raw ? 0 : (lo[2] + hi[2]) / 2; for (let i = 0; i < n; i++) { pos[i * 3] -= cx; pos[i * 3 + 1] -= lo[1]; pos[i * 3 + 2] -= cz; }
  return { pos, nor, col, idx, n, h: hi[1] - lo[1], w: hi[0] - lo[0], d: hi[2] - lo[2] };
}
function mergeProps(list, env, mat) {
  const cells = new Map(); for (const o of list) { const k = Math.floor(o.x / 90) + ',' + Math.floor(o.z / 90); (cells.get(k) || cells.set(k, []).get(k)).push(o); }
  const g = new THREE.Group(), snow = env.snow ? 1 : 0;
  for (const cell of cells.values()) {
    let n = 0, m = 0; for (const o of cell) { n += o.p.n; m += o.p.idx.length; }
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), idx = new Uint32Array(m); let a = 0, b = 0;
    const put = c => Math.round(clamp(c, 0, 1) * 255);
    for (const o of cell) {
      const { p, s } = o, sy = s * (o.sy || 1), c = Math.cos(o.ry), q = Math.sin(o.ry), t = o.tint || [1, 1, 1], id = (o.x * 31.7 + o.z * 17.3) | 0;
      for (let i = 0; i < p.n; i++) {
        const x = p.pos[i * 3], y = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2], nx = p.nor[i * 3], ny = p.nor[i * 3 + 1], nz = p.nor[i * 3 + 2], j = a + i;
        pos[j * 3] = o.x + (x * c + z * q) * s * (o.sx || 1); pos[j * 3 + 1] = o.y + y * sy; pos[j * 3 + 2] = o.z + (z * c - x * q) * s * (o.sx || 1);
        nor[j * 4] = (nx * c + nz * q) * 127; nor[j * 4 + 1] = ny * 127; nor[j * 4 + 2] = (nz * c - nx * q) * 127;
        let r = p.col[i * 4] * t[0], gg = p.col[i * 4 + 1] * t[1], bb = p.col[i * 4 + 2] * t[2], al = 1;
        if (p.col[i * 4 + 3] < .5) {
          if (env.night) { al = 0; if (o.win) { const u = Math.abs(nx) > .5 ? z : x, h = Math.abs(Math.sin((Math.floor(y * 7) * 12.9 + Math.floor(u * 4) * 78.2 + (nx * 2 | 0) * 5 + (nz * 2 | 0) * 9 + id) * 43.7)) * 97 % 1; if (h < .42) { al = 1; r = .02; gg = .03; bb = .06; } else if (h < .8) { r = 1; gg = .62; bb = .26; } else { r = .5; gg = .72; bb = 1; } } }
          else if (o.win) { r *= .35; gg *= .5; bb *= .75; }
        } else if (o.win && env.night) { r *= .4; gg *= .38; bb *= .5; }
        if (snow && !o.dry) { const w = sstep(ny, .05, .75) * .92; r = lerp(r * .8, .93, w); gg = lerp(gg * .85, .96, w); bb = lerp(bb * .95, 1, w); }
        col[j * 4] = put(r); col[j * 4 + 1] = put(gg); col[j * 4 + 2] = put(bb); col[j * 4 + 3] = al * 255;
      }
      for (let i = 0; i < p.idx.length; i++) idx[b + i] = p.idx[i] + a; a += p.n; b += p.idx.length;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; g.add(mesh);
  }
  return g;
}

// ---------- sky, rendered once into a cube map (also lights the cars) ----------
function skyMaterial(env, dir) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Color(env.sky[0]) }, mid: { value: new THREE.Color(env.sky[1]) }, low: { value: new THREE.Color(env.sky[2]) }, sun: { value: new THREE.Color(env.sun) }, dir: { value: dir }, cl: { value: env.clouds }, st: { value: env.stars || 0 }, day: { value: env.night ? 0 : 1 } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 top,mid,low,sun,dir;uniform float cl,st,day;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
      void main(){vec3 v=normalize(d);float y=v.y;vec3 c=y>0.?mix(mid,top,pow(clamp(y*1.25,0.,1.),.55)):mix(mid,low,clamp(-y*7.,0.,1.));
        float s=max(dot(v,dir),0.);c+=sun*(pow(s,6.)*.16*day+pow(s,60.)*.35*(day*.8+.2)+smoothstep(.9992,.9996,s)*(6.*day+1.2));
        if(y>.02){vec2 p=v.xz/(y+.12)*1.35;float f=smoothstep(1.02-cl*.75,1.25-cl*.55,fbm(p)+.12*fbm(p*4.));vec3 cc=mix(mix(mid,vec3(1.),.65*day),sun,.25+.35*pow(s,3.));c=mix(c,cc*(.55+.5*day),f*smoothstep(.02,.22,y)*.85);
          if(st>0.){vec2 g=floor(v.xz/(y+.4)*170.);c+=vec3(.9,.95,1.)*step(.9965,h(g))*h(g+3.)*st*smoothstep(.1,.5,y)*(1.-f);}}
        gl_FragColor=vec4(c,1.);}` });
}

const texCache = {};
const tex = (n, srgb = true) => texCache[n] ||= texLoader.loadAsync(`/tex/${n}.webp`).then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };

function roadTexture(img, env) { // width = whole road, height = same distance along it (so 1 repeat = track width)
  return canvasTex(1024, 1024, (g, w, h) => {
    const s = 512; for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) g.drawImage(img, x * s, y * s, s, s);
    for (const [x, r, a] of [[.32, .1, .2], [.68, .1, .2], [.5, .3, .1]]) { const q = g.createLinearGradient((x - r) * w, 0, (x + r) * w, 0); q.addColorStop(0, 'rgba(10,10,14,0)'); q.addColorStop(.5, `rgba(10,10,14,${a})`); q.addColorStop(1, 'rgba(10,10,14,0)'); g.fillStyle = q; g.fillRect((x - r) * w, 0, 2 * r * w, h); }
    if (env.id === 'desert' || env.id === 'plaja' || env.snow) for (const f of [0, 1]) { const q = g.createLinearGradient(f * w, 0, f ? w * .84 : w * .16, 0), c = env.snow ? '240,246,255' : '222,180,120'; q.addColorStop(0, `rgba(${c},.75)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(0, 0, w, h); }
    g.fillStyle = 'rgba(240,240,244,.92)'; g.fillRect(w * .02, 0, w * .014, h); g.fillRect(w * .966, 0, w * .014, h); g.fillStyle = 'rgba(240,240,244,.7)'; g.fillRect(w * .4945, 0, w * .011, h * .42);
  });
}

export async function buildWorld(renderer, track, env, seed, quality) {
  const R = rng(seed + 11), scene = new THREE.Scene(), P = await loadProps(), trash = [];
  const { n, pts, tx, tz, half, lim, ds, at, k } = track, keep = o => (trash.push(o), o);
  const col = env.ground.map(c => new THREE.Color(c)), sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - env.elev), THREE.MathUtils.degToRad(env.az));
  // sky + image based light
  const skyScene = new THREE.Scene(), dome = new THREE.Mesh(keep(new THREE.SphereGeometry(10, 48, 32)), keep(skyMaterial(env, sunDir))); skyScene.add(dome);
  const cubeRT = keep(new THREE.WebGLCubeRenderTarget(quality > 1 ? 1024 : 640, { type: THREE.HalfFloatType, generateMipmaps: false })); new THREE.CubeCamera(.1, 50, cubeRT).update(renderer, skyScene); scene.background = cubeRT.texture;
  const pm = new THREE.PMREMGenerator(renderer), envRT = keep(pm.fromScene(skyScene, .02)); pm.dispose(); scene.environment = envRT.texture; scene.environmentIntensity = env.night ? 1.6 : .55;
  scene.fog = new THREE.Fog(env.fog[0], env.fog[1], env.fog[2]);
  scene.add(new THREE.HemisphereLight(env.sky[1], env.ground[0], env.hemi));
  const sun = new THREE.DirectionalLight(env.sun, env.sunI); scene.add(sun, sun.target);
  sun.castShadow = quality > 0; sun.shadow.mapSize.setScalar(quality > 1 ? 2048 : 1024); const sc = sun.shadow.camera, sr = quality > 1 ? 75 : 46; sc.left = sc.bottom = -sr; sc.right = sc.top = sr; sc.near = 10; sc.far = 320; sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;

  const [asph, asphN, gtex] = await Promise.all([tex('asphalt'), tex('asphalt_n', false), tex(env.tex)]);
  // ---- ribbons following the track
  const ribbon = (a, b, uv, opt = {}) => { // a/b: [lat, dy] (or fn of sample)
    const pos = [], uvs = [], cols = [], idx = []; let row = 0;
    for (let i = 0; i <= n; i++) {
      const j = at(i), p = pts[j], bk = track.bank[j], A = typeof a === 'function' ? a(j) : a, B = typeof b === 'function' ? b(j) : b;
      for (const [q, e] of [[A, 0], [B, 1]]) { pos.push(p.x - tz[j] * q[0], p.y - clamp(q[0], -lim, lim) * bk + q[1], p.z + tx[j] * q[0]); const t = uv(q, i * ds, e, pos.at(-3), pos.at(-1)); uvs.push(t[0], t[1]); if (opt.color) { const c = opt.color(j, e, pos.at(-3), pos.at(-1)); cols.push(c.r, c.g, c.b); } }
      if (i < n && (!opt.when || opt.when(j))) idx.push(row, row + 1, row + 2, row + 1, row + 3, row + 2); row += 2; // counter-clockwise seen from above, otherwise the road is culled
    }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); if (opt.color) g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const addMesh = (g, m, rs = true) => { const o = new THREE.Mesh(g, m); o.receiveShadow = rs; o.matrixAutoUpdate = false; scene.add(o); return o; };
  const W = track.def.width, reps = Math.round(track.L / W), vs = reps / track.L;
  const roadMap = keep(roadTexture(asph.image, env)); const nrm = asphN; nrm.repeat.set(3, 3);
  addMesh(ribbon([-half, 0], [half, 0], (q, s, e) => [e, s * vs]), keep(new THREE.MeshStandardMaterial({ map: roadMap, normalMap: nrm, normalScale: new THREE.Vector2(.7, .7), color: new THREE.Color(env.road).multiplyScalar(env.night ? .9 : 1.25), roughness: env.night ? .34 : .86, metalness: env.night ? .25 : 0 })));
  // curbs
  { const cp = [], cc = [], ci = []; const red = new THREE.Color('#c8211b'), white = new THREE.Color('#f2f2f2');
    for (let i = 0; i < n; i++) if (Math.abs(k[i]) > .0075) for (const sd of [-1, 1]) { const b = cp.length / 3, c = (i >> 0) % 2 ? red : white; for (const [w, l, dy] of [[0, half - .05, .015], [0, half + .95, .05], [1, half - .05, .015], [1, half + .95, .05]]) { const j = at(i + w), p = pts[j], q = l * sd; cp.push(p.x - tz[j] * q, p.y - q * track.bank[j] + dy, p.z + tx[j] * q); cc.push(c.r, c.g, c.b); } sd < 0 ? ci.push(b, b + 2, b + 1, b + 1, b + 2, b + 3) : ci.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); g.setIndex(ci); g.computeVertexNormals(); addMesh(g, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }))); }

  // ---- ground
  const noise = (() => { const g = new Float32Array(65536), r = rng(seed + 5); for (let i = 0; i < 65536; i++) g[i] = r(); const v = (x, z) => { const X = Math.floor(x), Z = Math.floor(z); let u = x - X, w = z - Z; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w); const f = (a, b) => g[((b & 255) << 8) | (a & 255)]; return lerp(lerp(f(X, Z), f(X + 1, Z), u), lerp(f(X, Z + 1), f(X + 1, Z + 1), u), w); }; return (x, z) => v(x, z) * .6 + v(x * 2.1 + 9, z * 2.1) * .28 + v(x * 4.3, z * 4.3 + 7) * .12; })();
  const coarse = []; for (let i = 0; i < n; i += 3) coarse.push(pts[i].x, pts[i].z, pts[i].y);
  const near = (x, z) => { let d = 1e18, sw = 0, sy = 0; for (let i = 0; i < coarse.length; i += 3) { const q = (coarse[i] - x) ** 2 + (coarse[i + 1] - z) ** 2; if (q < d) d = q; const w = 1 / ((q + 2) * (q + 2)); sw += w; sy += w * coarse[i + 2]; } return [Math.sqrt(d), sy / sw]; };
  const height = (x, z, q = near(x, z)) => { const e = sstep(q[0], lim + 3, lim + 75), nn = noise(x * .011 + 40, z * .011 + 40); if (env.hill < 0) return q[1] - .4 + e * (env.hill - q[1] + (nn - .45) * 16) * sstep(nn, .12, .5); return q[1] - .4 + e * env.hill * (nn - .3) * 1.7 + sstep(q[0], 120, 330) * env.hill * nn * 1.6; };
  const shade = (x, z, c = new THREE.Color()) => { const a = noise(x * .03, z * .03), b = noise(x * .12 + 3, z * .12); return c.copy(col[0]).lerp(col[1], sstep(a, .35, .7)).lerp(col[2], sstep(b, .55, .85) * (env.water ? sstep(a, .3, .7) : .55)); };
  const groundMat = keep(new THREE.MeshLambertMaterial({ map: gtex, vertexColors: true })); groundMat.color.setScalar(2);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, size = Math.max(x1 - x0, z1 - z0) + 520, G = quality > 1 ? 170 : 130;
  { const pos = new Float32Array((G + 1) ** 2 * 3), uv = new Float32Array((G + 1) ** 2 * 2), cl = new Float32Array((G + 1) ** 2 * 3), idx = [], c = new THREE.Color();
    for (let j = 0, o = 0; j <= G; j++) for (let i = 0; i <= G; i++, o++) { const x = mx + (i / G - .5) * size, z = mz + (j / G - .5) * size, y = height(x, z); pos.set([x, y, z], o * 3); uv.set([x / 7, z / 7], o * 2); shade(x, z, c); if (env.water && y < -2.2) c.lerp(_c.set('#1d8f9c'), .5); cl.set([c.r, c.g, c.b], o * 3); if (i < G && j < G) idx.push(o, o + G + 1, o + 1, o + 1, o + G + 1, o + G + 2); }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.setIndex(idx); g.computeVertexNormals(); addMesh(g, groundMat); }
  const wuv = (q, s, e, x, z) => [x / 7, z / 7], sh = { color: (j, e, x, z) => shade(x, z, new THREE.Color()) };
  for (const sd of [-1, 1]) { const o = [sd * half, -.015], m = [sd * (lim + 1.2), -.06], f = [sd * (lim + 5), -1.6], flip = sd > 0; addMesh(flip ? ribbon(o, m, wuv, sh) : ribbon(m, o, wuv, sh), groundMat); addMesh(flip ? ribbon(m, f, wuv, sh) : ribbon(f, m, wuv, sh), groundMat); }
  if (env.water) { const w = addMesh(keep(new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({ color: env.water, roughness: .12, metalness: .1, transparent: true, opacity: .86, normalMap: nrm })), false); w.position.set(mx, -2.6, mz); w.updateMatrix(); }
  // mountains on the horizon
  { const pos = [], cl = [], idx = [], S = 96, a = new THREE.Color(env.mount[0]), b = new THREE.Color(env.mount[1]), fog = new THREE.Color(env.fog[0]); const rr = size * .5 + 150;
    for (let i = 0; i <= S; i++) for (let j = 0; j < 3; j++) { const t = i / S * Math.PI * 2, q = noise(Math.cos(t) * 4 + 20, Math.sin(t) * 4 + 20), h = [-30, 20 + q * 60, 45 + q * 150 * (i % 2 ? 1 : .72)][j] * (env.id === 'oras' ? .35 : env.water ? .45 : 1), r = rr + j * 90; pos.push(mx + Math.cos(t) * r, h, mz + Math.sin(t) * r); const c = a.clone().lerp(b, j / 2).lerp(fog, .55 - j * .08); cl.push(c.r, c.g, c.b); if (i < S && j < 2) { const o = i * 3 + j; idx.push(o, o + 1, o + 3, o + 1, o + 4, o + 3); } }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(idx); g = keep(g.toNonIndexed()); g.computeVertexNormals(); addMesh(g, keep(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })), false); }

  // ---- barriers + corner arrows
  const neon = env.rail === 'neon', H = env.rail === 'rail' ? .85 : 1;
  const draw = emissive => canvasTex(256, 64, (g, w, h) => {
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#b14bff'; g.fillRect(0, 9, w / 2, 9); g.fillStyle = '#19d3ff'; g.fillRect(w / 2, 9, w / 2, 9); return; }
    if (env.rail === 'rail') { g.fillStyle = '#6d727c'; g.fillRect(14, 10, 14, 54); g.fillRect(142, 10, 14, 54); const q = g.createLinearGradient(0, 4, 0, 40); [['#dfe3ea', 0], ['#8e95a1', .3], ['#eef1f5', .52], ['#8a909c', .75], ['#c5cad3', 1]].forEach(([c, o]) => q.addColorStop(o, c)); g.fillStyle = q; g.fillRect(0, 4, w, 36); }
    else { g.fillStyle = neon ? '#3b3d4c' : '#eceae4'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, h - 10, w, 10); g.fillRect(w / 2 - 1, 0, 3, h); g.fillRect(0, 0, 3, h); if (!neon) { g.fillStyle = '#d5281f'; g.fillRect(0, 8, w / 2, 13); } }
  });
  const bm = keep(new THREE.MeshStandardMaterial({ map: keep(draw(false)), roughness: .5, metalness: env.rail === 'rail' ? .5 : 0, side: THREE.DoubleSide, alphaTest: env.rail === 'rail' ? .5 : 0 })); if (neon) { bm.emissiveMap = keep(draw(true)); bm.emissive.set('#ffffff'); bm.emissiveIntensity = 2.2; }
  const bs = Math.round(track.L / 4) / track.L;
  for (const sd of [-1, 1]) addMesh(ribbon([sd * lim, -.05], [sd * lim, H], (q, s, e) => [s * bs, e]), bm);
  const am = keep(canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#17171c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.beginPath(); for (const x of [20, 76]) { g.moveTo(x, 6); g.lineTo(x + 16, 6); g.lineTo(x + 36, 32); g.lineTo(x + 16, 58); g.lineTo(x, 58); g.lineTo(x + 20, 32); g.closePath(); } g.fill(); }));
  const ak = keep(new THREE.MeshStandardMaterial({ map: am, roughness: .6, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: am, emissiveIntensity: env.night ? .9 : .12 }));
  for (const sd of [-1, 1]) addMesh(ribbon([sd * (lim + .1), H + .12], [sd * (lim + .1), H + 1], (q, s, e) => [s * bs * 1.5, e], { when: j => k[j] * sd < -.013 }), ak);

  // ---- scenery
  const list = [], rad = []; const inch = (name, x, z, h, ry, o = {}) => { const p = P[name]; if (!p) return; list.push({ p, x, z, y: o.y ?? height(x, z) - .12, ry, s: h / p.h, ...o }); };
  const free = (x, z, r) => { for (let i = 0; i < coarse.length; i += 3) if ((coarse[i] - x) ** 2 + (coarse[i + 1] - z) ** 2 < (lim + 3 + r) ** 2) return false; for (const q of rad) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < (q[2] + r) ** 2) return false; return true; };
  const pick = a => a[R() * a.length | 0], side = (i, l) => [pts[i].x - tz[i] * l, pts[i].z + tx[i] * l], faceIn = (i, sd) => Math.atan2(tz[i] * sd, -tx[i] * sd); // +z of the model looks at the road
  // start area
  const i0 = 0, a0 = Math.atan2(tx[i0], tz[i0]);
  { const p = P.overheadRoundColored, s = (2 * lim + 1) / Math.max(p.w, p.d), along = p.w >= p.d ? 0 : Math.PI / 2; list.push({ p, x: pts[0].x, z: pts[0].z, y: pts[0].y - .1, ry: a0 + along, s, sy: Math.min(1, 7.5 / (p.h * s)), dry: 1 });
    for (const sd of [-1, 1]) for (let q = 0; q < 4; q++) { const i = at(-6 - q * 9), [x, z] = side(i, sd * (lim + 9)); if (!free(x, z, 1)) continue; const g = P.grandStandCovered; list.push({ p: g, x, z, y: pts[i].y - .5, ry: faceIn(i, sd) + Math.PI, s: 15 / g.w, sy: .5, dry: 1 }); rad.push([x, z, 9]); }
    for (let q = -3; q < 9; q++) for (const sd of [-1, 1]) { const i = at(q * 7), [x, z] = side(i, sd * (lim + 1.4)); list.push({ p: P.flag, x, z, y: pts[i].y - .3, ry: a0, s: 1, tint: [[.48, .18, 1], [1, .2, .15], [1, .8, .1], [.1, .6, 1]][(q + 3) % 4], dry: 1 }); } }
  for (let q = 0; q < 7; q++) { const i = at((q + .6) / 7 * n | 0), sd = k[i] > 0 ? -1 : 1, [x, z] = side(i, sd * (lim + 5)); if (free(x, z, -1.5)) { inch('billboard', x, z, 7, faceIn(i, sd), { dry: 1, y: pts[i].y - .6 }); rad.push([x, z, 5]); } }
  if (env.id === 'oras') {
    const tall = ['a', 'b', 'c', 'd', 'e'].map(c => 'building-skyscraper-' + c), mid = [...'abcdefghijklmn'].map(c => 'building-' + c);
    for (const [d0, step, set, w0] of [[13, 10, mid, 17], [36, 13, tall, 19], [66, 16, tall, 24], [104, 22, tall, 30]]) for (let i = R() * 8 | 0; i < n; i += step) for (const sd of [-1, 1]) {
      const l = sd * (lim + d0 + R() * 5), [x, z] = side(i, l), p = P[pick(set)], w = w0 * (.85 + R() * .35), r = w * .56; if (!free(x, z, r)) continue; rad.push([x, z, r]);
      const s = w / Math.max(p.w, p.d), sy = .9 + R() * (set === tall ? .8 : .25), v = .75 + R() * .5; list.push({ p, x, z, y: height(x, z) - .4, ry: faceIn(i, sd), s, sy, win: 1, tint: [v, v * (.9 + R() * .15), v * (.95 + R() * .3)] });
      if (R() < .6) { const g = [[1, .1, .5], [.1, .8, 1], [.62, .2, 1], [1, .55, .05], [.15, 1, .55]][R() * 5 | 0], a = faceIn(i, sd), dd = w * .52, hh = 5 + R() * 14; list.push({ p: P.sign, x: x + Math.sin(a) * dd + Math.cos(a) * w * (R() - .5) * .6, z: z + Math.cos(a) * dd - Math.sin(a) * w * (R() - .5) * .6, y: height(x, z) + 4 + R() * 9, ry: a, s: 1.4 + R() * 1.6, sy: hh / 2.6, tint: g }); } }
    for (let i = 0, f = 0; i < n; i += 13, f++) { const sd = f % 2 ? 1 : -1, [x, z] = side(i, sd * (lim + .7)); list.push({ p: P.lamp, x, z, y: pts[i].y - .2, ry: faceIn(i, sd), s: 1.15 }); }
  } else {
    const sets = {
      padure: [[.62, ['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineRoundA', 'tree_pineRoundC', 'tree_pineDefaultA'], 9, 8], [.2, ['tree_oak', 'tree_default', 'tree_fat', 'tree_detailed'], 7, 4], [.08, ['rock_largeA', 'rock_largeC', 'rock_smallB', 'stone_tallD', 'log', 'stump_old'], 1.2, 2], [.1, ['plant_bush', 'plant_bushLarge', 'plant_bushDetailed', 'flower_redA', 'flower_yellowB', 'flower_purpleA', 'grass_large'], .9, .8]],
      desert: [[.4, ['cactus_tall', 'cactus_short'], 2.6, 3.4], [.22, ['rock_tallA', 'rock_tallC', 'rock_tallH'], 7, 16], [.3, ['rock_largeA', 'rock_largeC', 'rock_largeE', 'rock_smallB', 'rock_smallE'], 1, 3], [.08, ['plant_bush', 'grass_large'], .8, .5]],
      iarna: [[.84, ['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineRoundA', 'tree_pineRoundC', 'tree_pineDefaultA'], 8, 9], [.12, ['rock_largeA', 'rock_tallC', 'stone_tallD', 'stone_largeB'], 1.6, 4], [.04, ['tent_detailedOpen', 'log'], 1.8, .6]],
      plaja: [[.6, ['tree_palmDetailedTall', 'tree_palmDetailedShort', 'tree_palmBend'], 7, 6], [.12, ['rock_largeA', 'rock_largeE', 'stone_largeB'], 1.2, 2.4], [.28, ['plant_bushLarge', 'plant_bushDetailed', 'grass_large', 'flower_redA', 'flower_purpleA'], 1, 1]],
    }[env.id], amount = { padure: 1150, desert: 420, iarna: 900, plaja: 520 }[env.id] * (quality > 1 ? 1.35 : 1);
    for (let q = 0; q < amount; q++) {
      const i = R() * n | 0, sd = R() < .5 ? -1 : 1; let u = R(), set = sets.at(-1); for (const s of sets) { if (u < s[0]) { set = s; break; } u -= s[0]; }
      const h = set[2] + R() * set[3], small = h < 2.4, l = sd * (lim + 3.5 + (small ? R() * 14 : 3 + R() ** 1.7 * 150)), [x, z] = side(i, l); if (!free(x, z, small ? -1.5 : h * .12)) continue; const y = height(x, z); if (env.water && y < -1.4) continue;
      const v = .82 + R() * .36, sand = env.id === 'desert' && set[1][0].startsWith('rock') ? [1.35, .82, .6] : [1, 1, 1]; if (h > 5 && env.id === 'desert') rad.push([x, z, 5]);
      list.push({ p: P[pick(set[1])], x, z, y: y - .15, ry: R() * 6.28, s: 1, h, tint: sand.map(c => c * v) }); const o = list.at(-1); o.s = h / o.p.h;
    }
    for (let q = 0; q < 5; q++) { const i = at(12 + q * 9), sd = q % 2 ? 1 : -1, [x, z] = side(i, sd * (lim + 8)); if (free(x, z, 0)) inch('tentLong', x, z, 4, faceIn(i, sd), { dry: 1 }); }
  }
  const pmat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  pmat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb*(1.-vColor.a)*${env.night ? '1.7' : '0.'};`).replace('#include <opaque_fragment>', 'diffuseColor.a=1.;\n#include <opaque_fragment>'); };
  const scenery = mergeProps(list, env, pmat); scenery.traverse(o => o.geometry && trash.push(o.geometry)); scene.add(scenery);
  // light pools + halos for street lamps
  if (env.night) {
    const gt = keep(glowTexture()), L = []; for (let i = 0, f = 0; i < n; i += 13, f++) L.push([i, f % 2 ? 1 : -1]);
    const pools = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({ map: gt, color: '#ffb765', transparent: true, opacity: .34, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), L.length);
    const hp = []; L.forEach(([i, sd], q) => { const [x, z] = side(i, sd * (lim - 3)), y = pts[i].y - sd * (lim - 3) * track.bank[i]; _m.makeRotationFromEuler(new THREE.Euler(Math.atan(-track.slope[i]), Math.atan2(tx[i], tz[i]), 0, 'YXZ')).scale(_v.set(19, 1, 22)).setPosition(x, y + .07, z); pools.setMatrixAt(q, _m); const [a, b] = side(i, sd * (lim - 1.7)); hp.push(a, pts[i].y + 7.7, b); }); pools.frustumCulled = false; scene.add(pools);
    const hg = keep(new THREE.BufferGeometry()); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); scene.add(new THREE.Points(hg, keep(new THREE.PointsMaterial({ map: gt, color: '#ffcf8f', size: 5.5, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false }))));
  }
  // snowfall / dust that wraps around the camera
  let fall = null;
  if (env.snow || env.id === 'desert') {
    const N = env.snow ? 1500 : 260, p = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) p[i] = R(); const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, col: { value: new THREE.Color(env.snow ? '#ffffff' : '#ffd9a8') }, v: { value: new THREE.Vector3(...(env.snow ? [1.2, -3.2, .8] : [5, -.3, 2])) }, px: { value: env.snow ? 95 : 60 } }, vertexShader: 'uniform float t,px;uniform vec3 c,v;varying float a;void main(){vec3 b=vec3(46.,22.,46.);vec3 p=position*b+v*t+vec3(sin(t+position.y*40.),0.,cos(t*.8+position.x*40.))*.5;p=mod(p-c,b)-b*.5+c;vec4 q=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;gl_PointSize=min(px*(.5+position.x)/-q.z,18.);a=smoothstep(23.,12.,-q.z)*smoothstep(.4,2.,-q.z);}', fragmentShader: 'uniform vec3 col;varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(col,a*smoothstep(.5,.15,d)*.85);\n#include <colorspace_fragment>\n}' }));
    fall = new THREE.Points(g, m); fall.frustumCulled = false; scene.add(fall);
  }
  const off = sunDir.clone().multiplyScalar(150); let T = 0;
  return {
    scene, env, sun, height,
    update(dt, focus, cam) { T += dt; const g = sr * 2 / sun.shadow.mapSize.x * 4, x = Math.round(focus.x / g) * g, z = Math.round(focus.z / g) * g; sun.target.position.set(x, focus.y, z); sun.position.copy(sun.target.position).add(off); if (fall) { fall.material.uniforms.t.value = T; fall.material.uniforms.c.value.copy(cam.position); } },
    dispose() { for (const o of trash) o.dispose?.(); sun.shadow.map?.dispose(); scene.traverse(o => o.isInstancedMesh && o.dispose()); },
  };
}
export function glowTexture() { return canvasTex(128, 128, (g, w) => { const q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.25, 'rgba(255,255,255,.5)'); q.addColorStop(.6, 'rgba(255,255,255,.12)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = '#000'; g.clearRect(0, 0, w, w); g.fillStyle = q; g.fillRect(0, 0, w, w); }); }
