import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HorizontalTiltShiftShader } from 'three/examples/jsm/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/examples/jsm/shaders/VerticalTiltShiftShader.js';

const Q = new URLSearchParams(location.search);
const DEBUG = Q.has('debug');
const $ = (id) => document.getElementById(id);

// ================= time =================
// 所有“现在”都走这里；调试模式下可以快进。
const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} } };
let offset = Number(ss.get('zt-offset') || 0) || 0;
const nowMs = () => Date.now() + offset;
const deviceTZ = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const fmtCache = {};
function ymdIn(tz, ms) {
  let f = fmtCache[tz];
  if (!f) { try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { f = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }); } fmtCache[tz] = f; }
  const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
const todayLocal = () => ymdIn(deviceTZ(), nowMs());
// 封存：条目按“创建时的时区”过了它的那一天就封存，不单独存储。
const isSealed = (e) => ymdIn(e.timeZone, nowMs()) > e.localDate;
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);

// ================= storage (IndexedDB) =================
const DB = (() => {
  let db = null; const mem = { entries: new Map(), meta: new Map() };
  const req = (store, mode, fn) => new Promise((res, rej) => {
    const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r && r.result); t.onerror = t.onabort = () => rej(t.error);
  });
  return {
    async open() {
      try {
        db = await new Promise((res, rej) => {
          setTimeout(() => rej(new Error('timeout')), 3000);
          const r = indexedDB.open('zen-tank', 1);
          r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('entries', { keyPath: 'id' }); d.createObjectStore('meta'); };
          r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
        });
      } catch { db = null; }
      return !!db;
    },
    all: () => db ? req('entries', 'readonly', (s) => s.getAll()) : Promise.resolve([...mem.entries.values()]),
    put: (e) => db ? req('entries', 'readwrite', (s) => s.put(e)) : Promise.resolve(mem.entries.set(e.id, structuredClone(e))),
    del: (id) => db ? req('entries', 'readwrite', (s) => s.delete(id)) : Promise.resolve(mem.entries.delete(id)),
    get: (k) => db ? req('meta', 'readonly', (s) => s.get(k)) : Promise.resolve(mem.meta.get(k)),
    set: (k, v) => db ? req('meta', 'readwrite', (s) => s.put(v, k)) : Promise.resolve(mem.meta.set(k, v)),
  };
})();

// ================= renderer / scene =================
const app = $('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#1c2238', 30, 80);
const FOV = 30;
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const BASE_TY = 1.9;
controls.target.set(0, BASE_TY, 0);
controls.enableDamping = true;
controls.enablePan = false;
controls.minPolarAngle = 0.45;
controls.maxPolarAngle = 1.38;
controls.minDistance = 10;
controls.maxDistance = 60;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const hts = new ShaderPass(HorizontalTiltShiftShader), vts = new ShaderPass(VerticalTiltShiftShader);
composer.addPass(hts); composer.addPass(vts);
composer.addPass(new OutputPass());

const camDir = new THREE.Vector3(1, 0.62, 1.35).normalize();
function fit() {
  const a = innerWidth / innerHeight;
  camera.aspect = a; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const d = Math.max(4.0 / t, 3.9 / (t * a));
  camera.position.copy(controls.target).addScaledVector(camDir, d);
  hts.uniforms.h.value = 1.2 / innerWidth; vts.uniforms.v.value = 1.2 / innerHeight;
  hts.uniforms.r.value = vts.uniforms.r.value = 0.5;
  controls.update();
}

// ================= randomness =================
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let rnd = mulberry(11); // 只用于不需要保存的东西（气泡等）
const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

// ================= background =================
let bgTexCur = null;
function bgTex(top, bottom) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, top); g.addColorStop(1, bottom);
  x.fillStyle = g; x.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (bgTexCur) bgTexCur.dispose(); bgTexCur = t; return t;
}

// ================= lights =================
const hemi = new THREE.HemisphereLight('#ffffff', '#444444', 0.8);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 1.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 });
sun.shadow.bias = -0.0005; sun.shadow.radius = 4;
scene.add(sun);

// ================= stand & tank =================
const desk = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ color: '#000000', opacity: 0.22 }));
desk.rotation.x = -Math.PI / 2; desk.position.y = -0.46; desk.receiveShadow = true;
scene.add(desk);
const stand = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.46, 4.7), new THREE.MeshStandardMaterial({ color: '#4a3326', roughness: 0.55 }));
stand.position.y = -0.23; stand.castShadow = true; stand.receiveShadow = true;
scene.add(stand);

const W = 6, D = 4, H = 4.2;
const sandY = (x, z) => 0.62 + 0.09 * Math.sin(x * 1.4) + 0.06 * Math.cos(z * 2.2 + x * 0.7) + (2 - z) / 4 * 0.38;
const sandMat = new THREE.MeshStandardMaterial({ color: '#d9c49c', roughness: 1, flatShading: true });
const sandBody = new THREE.Mesh(new THREE.BoxGeometry(W - 0.04, 0.5, D - 0.04), sandMat);
sandBody.position.y = 0.25; sandBody.receiveShadow = true; scene.add(sandBody);
const sg = new THREE.PlaneGeometry(W - 0.04, D - 0.04, 60, 40);
sg.rotateX(-Math.PI / 2);
{ const p = sg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, sandY(x, z) + (hash(x, 0, z) - 0.5) * 0.045 + 0.015 * Math.sin(x * 9 + z * 3)); } sg.computeVertexNormals(); }
const sandTop = new THREE.Mesh(sg, sandMat); sandTop.receiveShadow = true; scene.add(sandTop);
const skirtG = new THREE.PlaneGeometry(W - 0.04, 1, 60, 1);
{ const p = skirtG.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) > 0 ? sandY(x, 1.98) : 0.5); } }
const skirt = new THREE.Mesh(skirtG, new THREE.MeshStandardMaterial({ color: '#c8b088', roughness: 1, side: THREE.DoubleSide }));
skirt.position.z = D / 2 - 0.02; scene.add(skirt);
for (const [yy, c] of [[0.18, '#b89c74'], [0.34, '#cdb58c']]) { const l = new THREE.Mesh(new THREE.BoxGeometry(W - 0.05, 0.05, 0.005), new THREE.MeshStandardMaterial({ color: c, roughness: 1 })); l.position.set(0, yy, D / 2 - 0.015); scene.add(l); }
// 一点沙粒，让空鱼缸也有质感
{ const r = mulberry(7); for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 5.6, z = (r() - 0.5) * 3.6; const g = new THREE.IcosahedronGeometry(0.03 + r() * 0.04, 0); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: ['#9a958c', '#b8b0a2', '#7d838e', '#c9a989'][Math.floor(r() * 4)], roughness: 0.9, flatShading: true })); m.position.set(x, sandY(x, z) + 0.01, z); m.receiveShadow = true; scene.add(m); } }

const waterTop = 3.9;
const waterMat = new THREE.MeshStandardMaterial({ color: '#1f4a7a', transparent: true, opacity: 0.3, roughness: 0.15, depthWrite: false });
const water = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, waterTop - 0.3, D - 0.06), waterMat);
water.position.y = (waterTop + 0.3) / 2; water.renderOrder = 2; scene.add(water);
const surfG = new THREE.PlaneGeometry(W - 0.06, D - 0.06, 40, 28);
surfG.rotateX(-Math.PI / 2);
const surfMat = new THREE.MeshStandardMaterial({ color: '#7fb6d8', transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0.2, flatShading: true, depthWrite: false });
const surf = new THREE.Mesh(surfG, surfMat); surf.position.y = waterTop; surf.renderOrder = 3; scene.add(surf);
const glass = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), new THREE.MeshPhysicalMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }));
glass.position.y = H / 2; glass.renderOrder = 4; scene.add(glass);
const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4 }));
edges.position.y = H / 2; scene.add(edges);
const rim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.08, D + 0.06), new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.4 }));
rim.position.y = 0.04; rim.castShadow = true; scene.add(rim);

// ================= objects =================
const MOODS = [['非常不愉快', '#5d6b86'], ['不愉快', '#7486a3'], ['有点不愉快', '#93a3b8'], ['中性', '#c9c6bd'], ['有点愉快', '#f0d49a'], ['愉快', '#f6bf72'], ['非常愉快', '#ffa45c']];
const tintFor = (base, mood) => { const c = new THREE.Color(base); if (mood < 0) c.lerp(new THREE.Color('#6f7f9a'), 0.12 * -mood); else c.lerp(new THREE.Color('#ffd9a0'), 0.07 * mood); return c; };
// 每个材质记住自己的原色，改心情时按原色重新上色。
const mat = (color, o = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...o }); m.userData.base = color; return m; };
const shadowy = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
function tintObj(obj, mood) { obj.traverse((m) => { if (m.isMesh && m.material.userData.base) m.material.color.copy(tintFor(m.material.userData.base, mood)); }); }

const glowMats = []; // 夜里微微发光的材质（贝壳、小房子的窗）
function makeRock(r, color, squash, seed) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    const k = 1 + (hash(Math.round(v.x * 100) + seed, Math.round(v.y * 100), Math.round(v.z * 100)) - 0.5) * 0.38;
    v.multiplyScalar(k); p.setXYZ(i, v.x, v.y * squash, v.z);
  }
  g.computeVertexNormals();
  return shadowy(new THREE.Mesh(g, mat(color, { roughness: 0.9 })));
}
const plants = [];
function makePlant(n, color, tall, r) {
  const root = new THREE.Group();
  for (let b = 0; b < n; b++) {
    const blade = new THREE.Group();
    blade.position.set((r() - 0.5) * 0.35, 0, (r() - 0.5) * 0.3);
    blade.rotation.y = r() * Math.PI * 2;
    let parent = blade;
    const segs = 7, len = tall * (0.7 + r() * 0.5) / segs;
    const m = mat('#' + new THREE.Color(color).offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.08).getHexString());
    for (let s = 0; s < segs; s++) {
      const r0 = 0.06 * (1 - s / segs) + 0.012, r1 = 0.06 * (1 - (s + 1) / segs) + 0.008;
      const g = new THREE.CylinderGeometry(r1, r0, len, 5); g.translate(0, len / 2, 0);
      const seg = new THREE.Mesh(g, m); seg.castShadow = true;
      if (s > 0) seg.position.y = len;
      parent.add(seg);
      plants.push({ seg, root, ph: r() * 6, k: s, base: (r() - 0.5) * 0.12 });
      parent = seg;
    }
    root.add(blade);
  }
  return root;
}
function makeScallop(color) {
  const g = new THREE.SphereGeometry(0.24, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + 0.08 * Math.cos(a * 9); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals(); g.scale(1, 0.5, 1.1);
  const m = mat(color, { roughness: 0.55, emissive: '#ffe9d6', emissiveIntensity: 0 }); glowMats.push(m);
  return shadowy(new THREE.Mesh(g, m));
}
function makeConch(color) {
  const grp = new THREE.Group();
  const m = mat(color, { roughness: 0.5, emissive: '#ffe9d6', emissiveIntensity: 0 }); glowMats.push(m);
  for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.15 - i * 0.032, 0.06 - i * 0.011, 6, 12), m); t.rotation.x = Math.PI / 2; t.position.y = i * 0.07; grp.add(t); }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 6), m); tip.position.y = 0.3; grp.add(tip);
  grp.rotation.z = Math.PI / 2.4;
  const wrap = new THREE.Group(); wrap.add(grp); grp.position.y = 0.1;
  return shadowy(wrap);
}
function makePot(color) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.38, 14, 1, true), mat(color, { side: THREE.DoubleSide }));
  m.rotation.set(0, 0, Math.PI / 2); m.position.y = 0.12;
  const g = new THREE.Group(); g.add(m); return shadowy(g);
}
function makeHouse() {
  const house = new THREE.Group();
  const win = new THREE.MeshStandardMaterial({ color: '#3a3020', emissive: '#ffc86b', emissiveIntensity: 1 }); win.userData.window = true; glowMats.push(win);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.62, 0.66), mat('#ecdcc4', { flatShading: false, roughness: 0.85 })); body.position.y = 0.31; house.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.46, 4), mat('#b5523b', { roughness: 0.7 })); roof.rotation.y = Math.PI / 4; roof.position.y = 0.85; house.add(roof);
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.1), mat('#8a4a3a')); chim.position.set(0.2, 0.96, -0.1); house.add(chim);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.02), mat('#5a3a2a')); door.position.set(0, 0.14, 0.335); house.add(door);
  for (const x of [-0.24, 0.24]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.02), win); w.position.set(x, 0.38, 0.335); house.add(w); }
  house.scale.setScalar(0.6);
  const g = new THREE.Group(); g.add(house); return shadowy(g);
}
function makeBridge(color) {
  const g = new THREE.Group(); const m = mat(color, { roughness: 0.85 });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 6, 14, Math.PI), m); g.add(arch);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.05, 0.3), m); deck.position.y = 0.44; g.add(deck);
  for (const x of [-0.42, 0.42]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), m); post.position.set(x, 0.55, 0.12); g.add(post); }
  return shadowy(g);
}
const fishes = [];
function makeFish(color, s) {
  const g = new THREE.Group();
  const m = mat(color, { roughness: 0.45 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9), m); body.scale.set(0.11 * s, 0.19 * s, 0.33 * s); g.add(body);
  const pivot = new THREE.Group(); pivot.position.z = -0.3 * s; g.add(pivot);
  const tg = new THREE.ConeGeometry(0.16 * s, 0.26 * s, 4); tg.rotateX(Math.PI / 2); tg.translate(0, 0, -0.1 * s);
  const tail = new THREE.Mesh(tg, m); tail.scale.x = 0.3; pivot.add(tail);
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.07 * s, 0.16 * s, 4), m); fin.scale.z = 2.2; fin.scale.x = 0.25; fin.position.set(0, 0.19 * s, -0.04 * s); g.add(fin);
  const eyeM = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.2 });
  for (const x of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.028 * s, 8, 6), eyeM); e.position.set(x * 0.095 * s, 0.05 * s, 0.2 * s); g.add(e); }
  return { g: shadowy(g), pivot };
}

// 类别与概率（规格）：石头 30、水草 20、贝壳 20、装饰 15、鱼 15。
const CATS = [['rock', 30, 3], ['plant', 20, 2], ['shell', 20, 2], ['decor', 15, 3], ['fish', 15, 2]];
const RADIUS = { rock: 0.42, plant: 0.3, shell: 0.3, decor: 0.55 };
const LIFT = { rock: 0.06, plant: -0.05, shell: 0, decor: -0.02 };
const ZONES = { back: [-1.55, -0.65], mid: [-0.55, 0.45], front: [0.55, 1.5] };

function buildObject(o) {
  const r = mulberry(o.seed);
  switch (o.cat) {
    case 'rock': return makeRock([0.34, 0.3, 0.26][o.kind], ['#8b8f99', '#a19c92', '#c9a989'][o.kind], [0.68, 0.45, 0.8][o.kind], o.seed % 997);
    case 'plant': return makePlant(o.kind ? 3 : 4, o.kind ? '#b65a4a' : '#3f8a5c', o.kind ? 1.0 : 1.5, r);
    case 'shell': return o.kind ? makeConch('#f3dcc2') : makeScallop('#f2c4cf');
    case 'decor': return [makeHouse, () => makePot('#c06a43'), () => makeBridge('#9b6a4a')][o.kind]();
    case 'fish': return makeFish(o.kind ? '#9fd8e6' : '#ff8c42', o.kind ? 0.7 : 0.9).g;
  }
}

function rollObject(existing) {
  let roll = Math.random() * 100, cat = CATS[0];
  for (const c of CATS) { if (roll < c[1]) { cat = c; break; } roll -= c[1]; }
  const o = { cat: cat[0], kind: Math.floor(Math.random() * cat[2]), seed: Math.floor(Math.random() * 2 ** 31), scale: +(0.8 + Math.random() * 0.4).toFixed(3), rotY: +(Math.random() * Math.PI * 2).toFixed(3) };
  if (o.cat === 'fish') {
    o.zone = 'water';
    o.fish = { rx: +(1.0 + Math.random() * 1.4).toFixed(2), rz: +(0.6 + Math.random() * 0.8).toFixed(2), cy: +(1.5 + Math.random() * 1.6).toFixed(2), speed: +((Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.14)).toFixed(3), ph: +(Math.random() * 6).toFixed(3) };
    o.x = 0; o.z = 0; o.y = waterTop + 0.6;
    return o;
  }
  o.zone = ['back', 'mid', 'front'][Math.floor(Math.random() * 3)];
  const rad = RADIUS[o.cat] * o.scale;
  const others = existing.filter((x) => x.cat !== 'fish');
  let best = null, bestGap = -Infinity;
  for (let i = 0; i < 40; i++) {
    const [z0, z1] = ZONES[o.zone];
    const x = (Math.random() - 0.5) * (W - 1.0), z = z0 + Math.random() * (z1 - z0);
    let gap = Infinity;
    for (const e of others) gap = Math.min(gap, Math.hypot(e.x - x, e.z - z) - rad - RADIUS[e.cat] * e.scale);
    if (gap >= 0) { best = [x, z]; bestGap = gap; break; }
    if (gap > bestGap) { bestGap = gap; best = [x, z]; }
  }
  o.x = +best[0].toFixed(3); o.z = +best[1].toFixed(3);
  // 找不到空位：半埋进沙里
  o.y = +(sandY(o.x, o.z) + LIFT[o.cat] - (bestGap < 0 ? Math.min(0.12, -bestGap * 0.3) : 0)).toFixed(3);
  return o;
}

// ================= live state =================
const live = new Map(); // id -> { e, obj, fish, halo, sealing }
const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.35, 'rgba(255,225,160,.45)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
function makeHalo() { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.renderOrder = 5; scene.add(s); return s; }
const haloLight = new THREE.PointLight('#ffe2a0', 0, 2.2, 2); scene.add(haloLight);

function spawn(e, entering) {
  const o = e.object; const obj = buildObject(o);
  obj.scale.multiplyScalar(o.scale); obj.rotation.y = o.rotY;
  tintObj(obj, e.mood);
  const rec = { e, obj, halo: null, fish: null };
  if (o.cat === 'fish') {
    const pivot = obj.children.find((c) => c.isGroup);
    rec.fish = { g: obj, pivot, ...o.fish, dir: Math.sign(o.fish.speed), t0: e.createdAt };
    if (entering) rec.fish.entering = { t: 0, from: new THREE.Vector3((Math.random() - 0.5) * 3, waterTop + 0.6, (Math.random() - 0.5) * 2) };
    fishes.push(rec.fish);
    obj.position.set(0, 2, 0);
  } else if (entering) {
    obj.position.set(o.x, waterTop + 0.7, o.z);
    falling.push({ obj, t: 0, y0: waterTop + 0.7, y1: o.y + (e.sunkShift || 0), spin: (Math.random() - 0.5) * 2, dur: 3.2 });
  } else {
    obj.position.set(o.x, o.y - (isSealed(e) ? 0.05 : 0), o.z);
  }
  scene.add(obj);
  if (!isSealed(e)) rec.halo = makeHalo();
  live.set(e.id, rec);
  return rec;
}
function despawn(rec, floatUp) {
  if (rec.halo) { scene.remove(rec.halo); rec.halo = null; }
  if (rec.fish) fishes.splice(fishes.indexOf(rec.fish), 1);
  for (let i = plants.length - 1; i >= 0; i--) if (plants[i].root === rec.obj) plants.splice(i, 1);
  live.delete(rec.e.id);
  if (floatUp) floating.push({ obj: rec.obj, t: 0, y0: rec.obj.position.y });
  else scene.remove(rec.obj);
}
const MAX_FISH = 12;
function updateFishVisibility() {
  const sorted = [...fishes].sort((a, b) => b.t0 - a.t0);
  sorted.forEach((f, i) => { f.g.visible = i < MAX_FISH; });
}

// ================= day phase & mood =================
const PRESETS = {
  dawn:  { bg: ['#f1d3c3', '#8fa8cc'], ink: '#1d2438', glass: 'rgba(255,255,255,.28)', line: 'rgba(29,36,56,.28)', sheet: 'rgba(250,244,240,.88)', field: 'rgba(29,36,56,.06)', accent: '#2a3250', accentInk: '#fff4e2', fog: '#a9b6cc', sky: '#ffe8d6', ground: '#6a7a96', hi: 0.85, sun: '#ffcfa8', si: 1.5, sp: [-9, 5, 7], water: '#4a86ad', win: 0.0, glow: 0, exp: 1.0, fish: 0.75 },
  day:   { bg: ['#eef4f6', '#c9dce6'], ink: '#14303f', glass: 'rgba(255,255,255,.4)', line: 'rgba(20,48,63,.25)', sheet: 'rgba(255,255,255,.88)', field: 'rgba(20,48,63,.06)', accent: '#14303f', accentInk: '#ffffff', fog: '#cfdde6', sky: '#ffffff', ground: '#a89a86', hi: 1.0, sun: '#fff4e2', si: 2.0, sp: [5, 11, 6], water: '#3aa0c8', win: 0.0, glow: 0, exp: 1.0, fish: 1 },
  dusk:  { bg: ['#f3b086', '#5e4f80'], ink: '#fff1e6', glass: 'rgba(255,255,255,.14)', line: 'rgba(255,241,230,.35)', sheet: 'rgba(40,28,46,.82)', field: 'rgba(255,255,255,.08)', accent: '#ffe2a0', accentInk: '#2a2010', fog: '#6e5a86', sky: '#ffc59a', ground: '#4a3a5a', hi: 0.75, sun: '#ff9250', si: 1.7, sp: [9, 3.2, 4], water: '#3a669a', win: 1.0, glow: 0.1, exp: 1.0, fish: 0.7 },
  night: { bg: ['#161c38', '#2a3152'], ink: '#eef1ff', glass: 'rgba(255,255,255,.10)', line: 'rgba(255,255,255,.30)', sheet: 'rgba(16,20,36,.82)', field: 'rgba(255,255,255,.08)', accent: '#ffe2a0', accentInk: '#2a2010', fog: '#1c2238', sky: '#5868a0', ground: '#151020', hi: 0.8, sun: '#a8bcff', si: 1.0, sp: [-5, 9, 3], water: '#2a5a90', win: 1.6, glow: 0.35, exp: 1.2, fish: 0.45 }
};
// 时段边界（小时）与前后 15 分钟的渐变，共 30 分钟
const BOUNDS = [[5, 'night', 'dawn'], [8, 'dawn', 'day'], [17, 'day', 'dusk'], [19, 'dusk', 'night']];
let forced = PRESETS[Q.get('t')] ? Q.get('t') : null;
function phaseMix() {
  if (forced) return [forced, forced, 0];
  const d = new Date(nowMs()); const h = d.getHours() + d.getMinutes() / 60;
  for (const [b, from, to] of BOUNDS) { if (Math.abs(h - b) <= 0.25) return [from, to, (h - (b - 0.25)) / 0.5]; }
  const name = h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 19 ? 'dusk' : 'night';
  return [name, name, 0];
}
const lerpC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const lerpN = (a, b, t) => a + (b - a) * t;
let base = null, uiPhase = null;
function computeBase() {
  const [a, b, t] = phaseMix(); const A = PRESETS[a], B = PRESETS[b];
  base = {
    bg: [lerpC(A.bg[0], B.bg[0], t).getStyle(), lerpC(A.bg[1], B.bg[1], t).getStyle()],
    fog: lerpC(A.fog, B.fog, t), sky: lerpC(A.sky, B.sky, t), ground: lerpC(A.ground, B.ground, t), sun: lerpC(A.sun, B.sun, t), water: lerpC(A.water, B.water, t),
    hi: lerpN(A.hi, B.hi, t), si: lerpN(A.si, B.si, t), exp: lerpN(A.exp, B.exp, t), win: lerpN(A.win, B.win, t), glow: lerpN(A.glow, B.glow, t), fish: lerpN(A.fish, B.fish, t),
    sp: A.sp.map((v, i) => lerpN(v, B.sp[i], t))
  };
  scene.background = bgTex(base.bg[0], base.bg[1]);
  document.body.style.background = base.bg[1];
  const P = t < 0.5 ? A : B, name = t < 0.5 ? a : b;
  if (uiPhase !== name) {
    uiPhase = name; const rs = document.documentElement.style;
    for (const k of ['ink', 'glass', 'line', 'sheet', 'field', 'accent']) rs.setProperty('--' + k, P[k]);
    rs.setProperty('--accent-ink', P.accentInk);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', P.bg[0]);
    document.querySelectorAll('.chip[data-t]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.t === forced)));
  }
  scene.fog.color.copy(base.fog);
  hemi.color.copy(base.sky); hemi.groundColor.copy(base.ground);
  sun.color.copy(base.sun); sun.position.set(...base.sp);
  renderer.toneMappingExposure = base.exp;
  applyMood();
}
let moodAmb = 0, moodTarget = 0;
function applyMood() {
  hemi.intensity = base.hi * (1 + 0.05 * moodAmb);
  sun.intensity = base.si * (1 + 0.05 * moodAmb);
  const w = base.water.clone();
  if (moodAmb < 0) w.lerp(new THREE.Color('#4b5568'), 0.1 * -moodAmb); else w.lerp(new THREE.Color('#5fb8b0'), 0.06 * moodAmb);
  waterMat.color.copy(w); surfMat.color.copy(w.clone().lerp(new THREE.Color('#ffffff'), 0.35));
  for (const m of glowMats) m.emissiveIntensity = m.userData.window ? base.win : base.glow;
}
// 最近心情值 = 最近 7 天条目心情的加权平均，权重 0.8^n
function recentMood(all) {
  const today = todayLocal(); let s = 0, w = 0;
  for (const e of all) { const n = dayDiff(today, e.localDate); if (n >= 0 && n < 7) { const k = Math.pow(0.8, n); s += k * e.mood; w += k; } }
  return w ? s / w : 0;
}
let allEntries = []; // 所有年份的条目（回寄以后要用）

// ================= UI =================
const sheet = $('sheet'), bottom = $('bottom'), hint = $('hint'), moodsEl = $('moods'), notice = $('notice');
let picked = null, editing = null, viewShift = 0, confirmDel = false;
MOODS.forEach(([name, col], i) => {
  const b = document.createElement('button');
  b.className = 'mood'; b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false'); b.setAttribute('aria-label', name);
  const s = document.createElement('span'); s.style.background = col; b.appendChild(s);
  b.addEventListener('click', () => pickMood(i - 3));
  moodsEl.appendChild(b);
});
function pickMood(m) {
  picked = m;
  moodsEl.querySelectorAll('.mood').forEach((x, i) => x.setAttribute('aria-checked', String(i - 3 === m)));
  $('ml').textContent = m === null ? '选一个心情' : MOODS[m + 3][0];
  $('drop').disabled = m === null;
}
const two = (n) => String(n).padStart(2, '0');
function dateLabel() { const d = new Date(nowMs()); return `${d.getMonth() + 1}月${d.getDate()}日`; }
function openSheet(rec) {
  editing = rec || null; confirmDel = false;
  const d = new Date(nowMs());
  $('sheetMeta').textContent = editing ? '今天写的 · 午夜前都可以修改' : `${dateLabel()} · ${two(d.getHours())}:${two(d.getMinutes())}`;
  $('txt').value = editing ? editing.e.text : (draft || '');
  pickMood(editing ? editing.e.mood : null);
  $('drop').textContent = editing ? '好了' : '放下';
  $('del').hidden = !editing; $('del').textContent = '删除';
  sheet.hidden = false; bottom.hidden = true; hint.hidden = true; notice.hidden = true; viewShift = 1;
}
function closePanels() { sheet.hidden = true; bottom.hidden = false; viewShift = 0; editing = null; refreshHint(); }
let draft = '';
$('txt').addEventListener('input', () => { if (!editing) draft = $('txt').value; });
$('write').addEventListener('click', () => { openSheet(null); $('txt').focus(); });
$('cancel').addEventListener('click', closePanels);

function refreshHint() {
  if (!sheet.hidden) return;
  const glowing = [...live.values()].some((r) => r.halo);
  hint.textContent = live.size === 0 ? '写下此刻，然后放下。' : glowing ? '点发光的物件，可以看看今天写的' : '';
  hint.hidden = !hint.textContent;
}
function updateAmbient() { moodTarget = recentMood(allEntries); }

$('drop').addEventListener('click', async () => {
  const m = picked ?? 0; const text = $('txt').value.slice(0, 2000);
  const t = nowMs();
  if (editing) {
    // 午夜时正在修改：允许保存这一次，然后照常封存
    const rec = editing; rec.e.text = text; rec.e.mood = m; rec.e.updatedAt = t;
    tintObj(rec.obj, m);
    closePanels(); await save(rec.e); updateAmbient(); tick(); return;
  }
  const tz = deviceTZ(); const localDate = ymdIn(tz, t);
  const year = Number(localDate.slice(0, 4));
  const e = {
    id: (crypto.randomUUID ? crypto.randomUUID() : t.toString(36) + Math.random().toString(36).slice(2)),
    text, mood: m, createdAt: t, localDate, timeZone: tz, updatedAt: t, tankYear: year,
    object: rollObject(allEntries.filter((x) => x.tankYear === year).map((x) => x.object)),
    lastReturnedAt: null, sunk: false
  };
  if (year !== tankYear) { await save(e); allEntries.push(e); location.reload(); return; }
  allEntries.push(e); draft = '';
  const rec = spawn(e, true); updateFishVisibility();
  const p = e.object.cat === 'fish' ? new THREE.Vector3(0, waterTop, 0) : new THREE.Vector3(e.object.x, waterTop, e.object.z);
  for (let i = 0; i < 10; i++) spawnBubble(p.x + (Math.random() - 0.5) * 0.3, waterTop - 0.2 - Math.random() * 0.4, p.z + (Math.random() - 0.5) * 0.3);
  closePanels(); updateAmbient();
  await save(e);
  void rec;
});
$('del').addEventListener('click', async () => {
  if (!editing) return;
  if (!confirmDel) { confirmDel = true; $('del').textContent = '确定删除？'; return; }
  const rec = editing; closePanels();
  allEntries = allEntries.filter((x) => x.id !== rec.e.id);
  despawn(rec, true); updateFishVisibility(); updateAmbient(); refreshHint();
  try { await DB.del(rec.e.id); } catch { storageFailed(); }
});
async function save(e) { try { await DB.put(e); } catch { storageFailed(); } }
function storageFailed() { $('noticeText').textContent = '这次没能保存到设备上，请检查浏览器的存储设置。'; notice.hidden = false; }

// tap on today's glowing objects
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 8 || !sheet.hidden) return;
  const cands = [...live.values()].filter((r) => r.halo && !r.sealing && r.obj.visible);
  if (!cands.length) return;
  ndc.set(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(cands.map((r) => r.obj), true);
  let pick = null;
  if (hits.length) { let o = hits[0].object; while (o && !pick) { pick = cands.find((r) => r.obj === o); o = o.parent; } }
  if (!pick) {
    let best = 44;
    for (const r of cands) { const sp = r.obj.getWorldPosition(new THREE.Vector3()).project(camera); const d = Math.hypot((sp.x + 1) / 2 * innerWidth - ev.clientX, (1 - sp.y) / 2 * innerHeight - ev.clientY); if (d < best) { best = d; pick = r; } }
  }
  if (pick) openSheet(pick);
});

// ================= bubbles / animation lists =================
const bubMat = new THREE.MeshStandardMaterial({ color: '#eef8ff', transparent: true, opacity: 0.55, roughness: 0, metalness: 0.3, depthWrite: false });
const bubbles = [];
function spawnBubble(x, y, z) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.03 + rnd() * 0.04, 8, 6), bubMat); m.renderOrder = 1; m.position.set(x, y, z); scene.add(m); bubbles.push({ m, x, sp: 0.35 + rnd() * 0.35, ph: rnd() * 6 }); }
const falling = [], floating = [];

// ================= minute tick: date, phase, sealing =================
let tankYear = new Date(nowMs()).getFullYear();
function tick() {
  if (new Date(nowMs()).getFullYear() !== tankYear) { location.reload(); return; } // 1 月 1 日：新鱼缸
  $('date').textContent = dateLabel();
  computeBase();
  for (const rec of live.values()) {
    if (rec.halo && !rec.sealing && isSealed(rec.e) && editing !== rec) {
      // 午夜：微光缓慢消失，物件轻轻下沉一点
      rec.sealing = { t: 0, y0: rec.obj.position.y };
    }
  }
  updateAmbient(); refreshHint();
}

// ================= loop =================
const clock = new THREE.Clock();
const tmp = new THREE.Vector3(), nxt = new THREE.Vector3();
let swimT = 0;
function fishPos(f, a, out) { return out.set(f.rx * Math.cos(a), f.cy + 0.18 * Math.sin(a * 2.3 + f.ph), f.rz * Math.sin(a)); }
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  swimT += dt * (base ? base.fish : 1);
  // 心情氛围：慢慢靠近目标值（约 2–3 秒）
  if (Math.abs(moodTarget - moodAmb) > 0.002) { moodAmb += (moodTarget - moodAmb) * Math.min(1, dt * 1.2); applyMood(); }
  for (const f of fishes) {
    const a = f.ph + swimT * f.speed;
    fishPos(f, a, tmp); fishPos(f, a + 0.05 * f.dir, nxt);
    if (f.entering) { f.entering.t += dt / 2.6; const e = Math.min(1, f.entering.t), s = e * e * (3 - 2 * e); tmp.lerpVectors(f.entering.from, tmp, s); if (e >= 1) f.entering = null; }
    f.g.position.copy(tmp); f.g.lookAt(nxt);
    f.pivot.rotation.y = Math.sin(t * 7 * (base ? 0.5 + base.fish * 0.5 : 1) + f.ph) * 0.45;
  }
  const sway = 1 + 0.08 * moodAmb;
  for (const p of plants) { p.seg.rotation.z = p.base + Math.sin(t * 0.9 + p.ph * 0.3 + p.k * 0.5) * 0.07 * sway; p.seg.rotation.x = Math.cos(t * 0.7 + p.ph) * 0.04 * sway; }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]; b.m.position.y += b.sp * dt; b.m.position.x = b.x + Math.sin(t * 2 + b.ph) * 0.05;
    if (b.m.position.y > waterTop - 0.05) { scene.remove(b.m); b.m.geometry.dispose(); bubbles.splice(i, 1); }
  }
  const sp = surfG.attributes.position;
  for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), z = sp.getZ(i); sp.setY(i, 0.035 * Math.sin(x * 2.1 + t * 1.1) + 0.025 * Math.cos(z * 3 + t * 1.4 + x)); }
  sp.needsUpdate = true; surfG.computeVertexNormals();
  for (let i = falling.length - 1; i >= 0; i--) {
    const f = falling[i]; f.t += dt / f.dur; const e = Math.min(1, f.t), s = 1 - Math.pow(1 - e, 3);
    f.obj.position.y = f.y0 + (f.y1 - f.y0) * s; f.obj.rotation.y += f.spin * dt * (1 - e);
    if (e >= 1) falling.splice(i, 1);
  }
  for (let i = floating.length - 1; i >= 0; i--) {
    const f = floating[i]; f.t += dt / 2.6; const e = Math.min(1, f.t), s = e * e;
    f.obj.position.y = f.y0 + (waterTop - f.y0) * s; f.obj.scale.multiplyScalar(e > 0.8 ? 0.94 : 1);
    if (e >= 1) { scene.remove(f.obj); floating.splice(i, 1); }
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
  let lit = null;
  for (const rec of live.values()) {
    if (!rec.halo) continue;
    let fade = 1;
    if (rec.sealing) {
      rec.sealing.t += dt / 4; const e = Math.min(1, rec.sealing.t); fade = 1 - e;
      if (!rec.fish) rec.obj.position.y = rec.sealing.y0 - 0.05 * (1 - Math.pow(1 - e, 3));
      if (e >= 1) { scene.remove(rec.halo); rec.halo = null; rec.sealing = null; refreshHint(); continue; }
    }
    rec.obj.getWorldPosition(tmp);
    rec.halo.position.set(tmp.x, tmp.y + 0.12, tmp.z);
    rec.halo.scale.setScalar(1.0 + pulse * 0.35); rec.halo.material.opacity = (0.35 + pulse * 0.4) * fade;
    rec.halo.visible = rec.obj.visible;
    if (!lit || rec.e.createdAt > lit.e.createdAt) lit = rec;
  }
  if (lit) { lit.obj.getWorldPosition(tmp); haloLight.position.set(tmp.x, tmp.y + 0.4, tmp.z); haloLight.intensity = (0.4 + pulse * 0.6) * (lit.sealing ? 1 - lit.sealing.t : 1); } else haloLight.intensity = 0;
  const desired = BASE_TY - viewShift * 1.9;
  const dy = (desired - controls.target.y) * 0.08;
  controls.target.y += dy; camera.position.y += dy;
  vts.uniforms.r.value = hts.uniforms.r.value = 0.5 + viewShift * 0.18;
  controls.update();
  composer.render();
  requestAnimationFrame(loop);
}

// ================= debug =================
if (DEBUG) {
  document.body.classList.add('debug');
  document.querySelectorAll('.chip[data-t]').forEach((b) => b.addEventListener('click', () => { forced = forced === b.dataset.t ? null : b.dataset.t; uiPhase = null; computeBase(); }));
  $('ff').addEventListener('click', () => { offset += 3600e3; ss.set('zt-offset', offset); tick(); $('clock').textContent = new Date(nowMs()).toLocaleString('zh-CN'); });
  $('ffReset').addEventListener('click', () => { offset = 0; ss.set('zt-offset', null); location.reload(); });
  $('clock').textContent = new Date(nowMs()).toLocaleString('zh-CN');
}

// ================= boot =================
addEventListener('resize', fit);
fit();
document.documentElement.classList.add('ready');
(async () => {
  const ok = await DB.open();
  try { allEntries = await DB.all(); } catch { allEntries = []; }
  for (const e of allEntries.filter((x) => x.tankYear === tankYear).sort((a, b) => a.createdAt - b.createdAt)) spawn(e, false);
  updateFishVisibility();
  moodTarget = moodAmb = recentMood(allEntries);
  tick();
  // 首次使用时告知一句：数据只在这台设备上
  let seen = false; try { seen = await DB.get('noticeSeen'); } catch {}
  if (!ok) { $('noticeText').textContent = '这里没法把内容保存到设备上，刷新后会消失。'; notice.hidden = false; }
  else if (!seen) notice.hidden = false;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setInterval(tick, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  loop();
})().catch((err) => { console.error(err); tick(); loop(); });
$('noticeOk').addEventListener('click', () => { notice.hidden = true; DB.set('noticeSeen', true).catch(() => {}); refreshHint(); });

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !Q.has('nosw')) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
