import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from './vendor/CSS2DRenderer.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import * as D from './data.js';
import * as G from './geometry.js';

// ─────────────────────────── 상태 ───────────────────────────
const STORE_KEY = 'bellara-paint-v1';
const DEFAULT_STATE = {
  lang: (navigator.language || 'ko').toLowerCase().startsWith('ko') ? 'ko' : 'en',
  heights: { ...D.HEIGHT_DEFAULTS },
  rates: { wall: 16, ceil: 14, clad: 30, eaves: 26, door: 110, entry: 180 },
  coats: 2, coverage: 14,
  rooms: {},                     // id → { walls, ceil }
  extras: { clad: true, wing: true, eavesMain: true, eavesLower: true, balcony: false, soffit: false, doors: true, entry: true },
  view: { levels: { B: true, G: true, F: true }, exploded: true, ext: true, roof: false, ceil: false, labels: true, paint: true, terrain: false },
};
let state = loadState();
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s) return deepMerge(structuredClone(DEFAULT_STATE), s);
  } catch { /* 저장값 없음 */ }
  return structuredClone(DEFAULT_STATE);
}
function deepMerge(a, b) {
  for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? deepMerge(a[k] || {}, b[k]) : b[k];
  return a;
}
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* 저장 불가 환경 */ } };
const tr = (ko, en) => (state.lang === 'en' ? en : ko); // 화면 문구: 한국어 / English
const roomPaint = r => state.rooms[r.id] || { walls: !r.wet, ceil: !r.noCeiling };

// ─────────────────────────── 색상 ───────────────────────────
const COL = {
  real: { wall: 0xf1ede5, tile: 0xc7d3d6, ceil: 0xfbfaf6, floor: 0xd9ccb5, render: 0xe6e1d6, clad: 0xd8d2c3,
    roof: 0xb3a993, eaves: 0xf3efe7, stair: 0xa0724c, stairWall: 0xeadfcf, bathCeil: 0xeef6f7, fascia: 0xb1ada3, door: 0xfaf8f2, gdoor: 0xc2a076, frame: 0xb1ada3, paving: 0xcdc5b6, stone: 0xb9ad98, timber: 0xc2a076, skylight: 0x9fc4d6 },
  paint: { wall: 0xf2a33a, ceil: 0x4ab3e6, bathWall: 0x2fb5a3, bathCeil: 0x2457c5, stair: 0x8a4b2a, stairWall: 0xc98a5a, clad: 0x3fae6a, eaves: 0x9b6ee8, door: 0xe5566f, off: 0xcfd2d6, offDark: 0x9aa0a6, floor: 0xe4e6e9 },
};
const paintLegend = () => [
  ['wall', tr('내벽 (도장)', 'Internal walls (paint)')], ['ceil', tr('천장 (도장)', 'Ceilings (paint)')],
  ['clad', tr('1F 클래딩 (도장)', '1F cladding (paint)')], ['eaves', tr('이브스/소핏 (도장)', 'Eaves / soffit (paint)')],
  ['door', tr('문짝 (도장)', 'Door leaves (paint)')], ['bathCeil', tr('욕실 천장 (도장)', 'Bathroom ceilings (paint)')],
  ['bathWall', tr('욕실 벽 (타일·미도장)', 'Bathroom walls (tiled, no paint)')], ['stairWall', tr('계단실 벽 (도장)', 'Stair walls (paint)')],
  ['stair', tr('계단 (견적 미포함)', 'Stairs (not in estimate)')], ['off', tr('미도장 (렌더·석재·Colorbond·스크린)', 'No paint (render, stone, Colorbond, screens)')],
];

// ─────────────────────────── 계산 ───────────────────────────
const preps = D.ROOMS.map(G.prepRoom);
let HM = G.makeHeights(state.heights);

function uniqueDoors() {
  const list = [];
  for (const p of preps) for (const op of p.ops) {
    if (!op.id.startsWith('D')) continue;
    const e = op.edge, s = (op.a + op.b) / 2;
    const X = e.A[0] + e.d[0] * s, Z = e.A[1] + e.d[1] * s;
    if (list.some(d => d.id === op.id && Math.hypot(d.X - X, d.Z - Z) < 350)) continue;
    list.push({ id: op.id, X, Z, op, room: p.room });
  }
  return list;
}
const DOORS = uniqueDoors();

const FACE_KEYS = ['+x', '-x', '-z', '+z'];
const FACE_UI = { '+x': ['South', '도로·가라지 쪽', 'south'], '-x': ['North', '후면', 'north'], '-z': ['East', 'A열', 'east'], '+z': ['West', 'E열', 'west'] };
function computeAll() {
  HM = G.makeHeights(state.heights);
  const rooms = preps.map(p => {
    const q = G.roomQuantities(p, HM);
    const pt = roomPaint(p.room);
    return { p, q, pt, walls: pt.walls ? q.walls : 0, ceil: pt.ceil ? q.ceiling : 0 };
  });
  // 외벽 4면 × 층: 총면적·개구부 공제·순면적 (1F만 클래딩 도장, GF·Garage는 참고값)
  const faces = {};
  for (const lv of ['B', 'G', 'F']) {
    const O = D.OUTLINES[lv];
    faces[lv] = Object.fromEntries(FACE_KEYS.map(k => [k, { gross: 0, ded: 0, n: 0 }]));
    for (const e of G.edgesOf(O.pts)) {
      const f = faces[lv][G.faceKey(e.n)], a = G.edgeFaceArea(lv, e, O.t, HM, preps);
      f.gross += a.gross; f.ded += a.ded; f.n += a.ops.length;
    }
    for (const f of Object.values(faces[lv])) f.net = f.gross - f.ded;
  }
  const clad = Object.fromEntries(FACE_KEYS.map(k => [k, faces.F[k].net]));
  // 발코니 날개벽·기둥벽: 바깥면(클래딩 하단부터) + 발코니 쪽 면(발코니 바닥부터) + 끝면
  const top = X => HM.ceilRL(X) + 0.03;
  const wing = D.WINGS.reduce((sum, w) => {
    const L = (w.x[1] - w.x[0]) / 1000, avg = (top(w.x[0]) + top(w.x[1])) / 2;
    return sum + L * (avg - D.CLAD.frontBottom) + L * (avg - D.BALCONY.rl) + ((w.z[1] - w.z[0]) / 1000) * (top(w.x[1]) - D.CLAD.frontBottom);
  }, 0);
  const eavesMain = G.sampleArea([D.ROOFS.main.pts], [D.OUTLINES.F.pts]);
  const eavesLower = G.sampleArea([D.ROOFS.lower.pts], [D.OUTLINES.G.pts]);
  const balcony = Math.abs(G.polyArea(D.BALCONY.pts)) / 1e6;
  const soffit = G.sampleArea([D.OUTLINES.F.pts], [D.OUTLINES.G.pts]); // 1F가 GF보다 튀어나온 부분의 하부
  const intDoors = DOORS.filter(d => d.op.sch.paintLeaf && !d.op.sch.external);
  const entryDoors = DOORS.filter(d => d.op.sch.paintLeaf && d.op.sch.external);
  return { rooms, faces, clad, wing, eavesMain, eavesLower, balcony, soffit, intDoors, entryDoors };
}

function totals(C) {
  const x = state.extras, r = state.rates;
  const wall = C.rooms.reduce((s, a) => s + a.walls, 0);
  const ceil = C.rooms.reduce((s, a) => s + a.ceil, 0);
  const clad = (x.clad ? Object.values(C.clad).reduce((s, v) => s + v, 0) : 0) + (x.wing ? C.wing : 0);
  const eaves = (x.eavesMain ? C.eavesMain : 0) + (x.eavesLower ? C.eavesLower : 0) + (x.balcony ? C.balcony : 0) + (x.soffit ? C.soffit : 0);
  const doors = x.doors ? C.intDoors.length : 0;
  const entry = x.entry ? C.entryDoors.length : 0;
  const lines = [
    { k: 'wall', name: tr('내벽', 'Internal walls'), qty: wall, unit: 'm²', rate: r.wall },
    { k: 'ceil', name: tr('천장', 'Ceilings'), qty: ceil, unit: 'm²', rate: r.ceil },
    { k: 'clad', name: tr('1F 클래딩 (외벽 4면)', '1F cladding (4 faces)'), qty: clad, unit: 'm²', rate: r.clad },
    { k: 'eaves', name: tr('이브스·소핏', 'Eaves & soffits'), qty: eaves, unit: 'm²', rate: r.eaves },
    { k: 'door', name: tr('실내 문짝 (양면)', 'Internal doors (both sides)'), qty: doors, unit: 'ea', rate: r.door },
    { k: 'entry', name: tr('현관문 D4', 'Entry door D4'), qty: entry, unit: 'ea', rate: r.entry },
  ];
  lines.forEach(l => { l.cost = l.qty * l.rate; });
  const area = wall + ceil + clad + eaves;
  return { lines, cost: lines.reduce((s, l) => s + l.cost, 0), area, litres: area * state.coats / state.coverage, wall, ceil, clad, eaves };
}

// ─────────────────────────── 3D 기본 ───────────────────────────
const viewEl = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewEl.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'label-layer';
viewEl.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeef0ec);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 3;
controls.maxDistance = 90;

scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a4, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.9);
sun.position.set(14, 26, -10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshLambertMaterial({ color: 0xe3e6df }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(60, 60, 0xc9cdc4, 0xd8dbd3);
grid.position.y = -0.01;
scene.add(grid);

const S = 0.001;
const wx = X => (X - G.CX) * S, wz = Z => (Z - G.CZ) * S, wy = RL => RL - G.BASE_RL;

// 재질
const matCache = new Map();
function mat(color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...opts });
  return m;
}
const M = {
  floor: mat(COL.real.floor), render: mat(COL.real.render), clad: mat(COL.real.clad), roof: mat(COL.real.roof, { side: THREE.DoubleSide }),
  eaves: mat(COL.real.eaves, { side: THREE.DoubleSide }), fascia: mat(COL.real.fascia), door: mat(COL.real.door), gdoor: mat(COL.real.gdoor),
  frame: mat(COL.real.frame), paving: mat(COL.real.paving), stone: mat(COL.real.stone), balconySoffit: mat(COL.real.eaves, { side: THREE.DoubleSide }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x9cc6da, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
};
const edgeMat = new THREE.LineBasicMaterial({ color: 0x4a463e, transparent: true, opacity: 0.28 });
const shadowMat = new THREE.LineBasicMaterial({ color: 0x2f2c26, transparent: true, opacity: 0.6 });   // 섀도우 라인
const grooveMat = new THREE.LineBasicMaterial({ color: 0x3d3a33, transparent: true, opacity: 0.22 });  // Axon 세로 홈
function lineSeg(arr, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const l = new THREE.LineSegments(g, material);
  l.raycast = () => {};
  return l;
}

// ─────────────────────────── 기하 생성 ───────────────────────────
function pushQuad(arr, a, b, c, d, cen) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
  const fc = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
  if (n[0] * (fc[0] - cen[0]) + n[1] * (fc[1] - cen[1]) + n[2] * (fc[2] - cen[2]) < 0) [b, d] = [d, b];
  arr.push(...a, ...b, ...c, ...a, ...c, ...d);
}

// 벽 프리즘: P0→P1 (mm), 법선 n 방향으로 두께 th(mm), 하단/상단 RL
function prism(arr, P0, P1, n, th, b0, b1, t0, t1) {
  if (t0 - b0 < 0.004 && t1 - b1 < 0.004) return;
  const v = (P, y, k) => [wx(P[0] + n[0] * k), wy(y), wz(P[1] + n[1] * k)];
  const i0 = v(P0, b0, 0), i1 = v(P1, b1, 0), i2 = v(P1, t1, 0), i3 = v(P0, t0, 0);
  const o0 = v(P0, b0, th), o1 = v(P1, b1, th), o2 = v(P1, t1, th), o3 = v(P0, t0, th);
  const all = [i0, i1, i2, i3, o0, o1, o2, o3];
  const cen = [0, 1, 2].map(k => all.reduce((s, p) => s + p[k], 0) / 8);
  pushQuad(arr, i0, i1, i2, i3, cen); pushQuad(arr, o0, o1, o2, o3, cen);
  pushQuad(arr, i3, i2, o2, o3, cen); pushQuad(arr, i0, i1, o1, o0, cen);
  pushQuad(arr, i0, i3, o3, o0, cen); pushQuad(arr, i1, i2, o2, o1, cen);
}

// 직육면체: x[from,to], z[from,to] (mm), 하단/상단 RL
const box = (arr, x, z, b, t) => prism(arr, [x[0], z[0]], [x[0], z[1]], [1, 0], x[1] - x[0], b, b, t, t);

// 개구부를 뚫은 벽: openings [{a,b,sillRL,headRL,full}] (a,b는 변 시작점에서 mm)
function wallWithOpenings(arr, e, s0, s1, th, botFn, topFn, openings) {
  const P = s => [e.A[0] + e.d[0] * s, e.A[1] + e.d[1] * s];
  const seg = (sa, sb, bf, tf) => {
    if (sb - sa < 2) return;
    const Pa = P(sa), Pb = P(sb);
    prism(arr, Pa, Pb, e.n, th, bf(Pa[0], sa), bf(Pb[0], sb), tf(Pa[0], sa), tf(Pb[0], sb));
  };
  let cur = s0;
  const ops = openings.filter(o => o.b > s0 && o.a < s1).sort((x, y) => x.a - y.a);
  for (const o of ops) {
    const a = Math.max(o.a, s0), b = Math.min(o.b, s1);
    seg(cur, a, botFn, topFn);
    if (!o.full) {
      seg(a, b, botFn, (X, s) => Math.min(o.sillRL, topFn(X, s)));
      seg(a, b, (X, s) => Math.min(o.headRL, topFn(X, s)), topFn);
    }
    cur = Math.max(cur, b);
  }
  seg(cur, s1, botFn, topFn);
}

function meshFrom(arr, material, { shadow = true, edges = true } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.castShadow = shadow; m.receiveShadow = true;
  if (edges && arr.length) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), edgeMat);
    l.raycast = () => {};
    m.add(l);
  }
  return m;
}

// 폴리곤 판 (바닥·천장·지붕): yFn(X)→RL, 방향 up/down
function polyPlane(pts, yFn, faceUp, holes = []) {
  const contour = pts.map(p => new THREE.Vector2(p[0], p[1]));
  const hv = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
  const tris = THREE.ShapeUtils.triangulateShape(contour, hv);
  const all = [...pts, ...holes.flat()];
  const arr = [];
  for (const [a, b, c] of tris) {
    let v = [a, b, c].map(i => [wx(all[i][0]), wy(yFn(all[i][0])), wz(all[i][1])]);
    const ab = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], ac = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
    const ny = ab[2] * ac[0] - ab[0] * ac[2];
    if ((ny > 0) !== faceUp) v = [v[0], v[2], v[1]];
    arr.push(...v.flat());
  }
  return arr;
}

// 두께 있는 폴리곤 슬래브: 상면/하면/측면 재질 분리
function slab(pts, topFn, botFn, mTop, mBot, mSide, opts) {
  const grp = new THREE.Group();
  grp.add(meshFrom(polyPlane(pts, topFn, true), mTop, opts));
  if (mBot) grp.add(meshFrom(polyPlane(pts, botFn, false), mBot, { ...opts, edges: false }));
  if (mSide) {
    const side = [];
    for (const e of G.edgesOf(pts)) prism(side, e.A, e.B, e.n, 1, botFn(e.A[0]), botFn(e.B[0]), topFn(e.A[0]), topFn(e.B[0]));
    grp.add(meshFrom(side, mSide, opts));
  }
  return grp;
}

// ─────────────────────────── 씬 구성 ───────────────────────────
const levelGroups = { B: new THREE.Group(), G: new THREE.Group(), F: new THREE.Group() };
Object.values(levelGroups).forEach(g => scene.add(g));
const layers = { ext: [], roof: [], ceil: [], labels: [], faceLabels: [] };
const roomObjs = new Map(); // id → {wallMesh, ceilMesh, floorMesh, mats, label}
const paintables = [];      // {mesh, cat, realColor, roomId?}

function track(mesh, cat, real, roomId) { paintables.push({ mesh, cat, real, roomId }); return mesh; }

function buildRooms() {
  for (const p of preps) {
    const r = p.room, grp = levelGroups[r.level];
    const hAt = X => r.floor + HM.roomH(r, X);
    const openings = p.ops.map(op => ({
      a: op.a, b: op.b, full: op.full, edge: op.edge, isDoor: op.id.startsWith('D'),
      sillRL: r.floor + op.sch.sill / 1000, headRL: r.floor + (op.sch.sill + (op.sch.h || 0)) / 1000,
    }));
    const wallArr = [];
    for (const e of p.edges) {
      wallWithOpenings(wallArr, e, 0, e.L, 45, () => r.floor, X => hAt(X), openings.filter(o => o.edge === e));
    }
    const realWall = r.wet ? COL.real.tile : r.stair ? COL.real.stairWall : COL.real.wall;
    const wallMesh = track(meshFrom(wallArr, mat(realWall)), r.wet ? 'tile' : 'wall', realWall, r.id);
    // 섀도우 라인(스커팅 상단 100mm·문틀)과 욕실 타일 줄눈(600 간격) — 표시용 선
    const shadow = [], tiles = [];
    const pt = (e, s) => [wx(e.A[0] + e.d[0] * s - e.n[0] * 4), wz(e.A[1] + e.d[1] * s - e.n[1] * 4)]; // 벽면에서 4mm 안쪽
    const hl = (arr, e, s0, s1, y) => { const a = pt(e, s0), b = pt(e, s1); arr.push(a[0], wy(y), a[1], b[0], wy(y), b[1]); };
    const vl = (arr, e, s, y0, y1) => { const a = pt(e, s); arr.push(a[0], wy(y0), a[1], a[0], wy(y1), a[1]); };
    for (const e of p.edges) {
      const eo = openings.filter(o => o.edge === e).sort((a, b) => a.a - b.a);
      const solid = []; // 선을 그을 구간: 욕실은 모든 개구부, 그 외는 바닥까지 뚫린 개구부를 제외
      let cur = 0;
      for (const o of eo) if (r.wet || o.full || o.sillRL - r.floor < 0.01) { if (o.a - cur > 20) solid.push([cur, o.a]); cur = Math.max(cur, o.b); }
      if (e.L - cur > 20) solid.push([cur, e.L]);
      const X = s => e.A[0] + e.d[0] * s;
      if (r.wet) {
        for (const [s0, s1] of solid) {
          for (let y = r.floor + 0.6; y < Math.min(hAt(X(s0)), hAt(X(s1))) - 0.05; y += 0.6) hl(tiles, e, s0, s1, y);
          for (let sv = Math.ceil((s0 + 1) / 600) * 600; sv < s1; sv += 600) vl(tiles, e, sv, r.floor, hAt(X(sv)));
        }
      } else if (r.level !== 'B' && !r.stair) {
        for (const [s0, s1] of solid) hl(shadow, e, s0, s1, r.floor + 0.1);
        for (const o of eo) if (o.isDoor) { vl(shadow, e, o.a, r.floor, o.headRL); vl(shadow, e, o.b, r.floor, o.headRL); hl(shadow, e, o.a, o.b, o.headRL); }
      }
    }
    if (shadow.length) wallMesh.add(lineSeg(shadow, shadowMat));
    if (tiles.length) wallMesh.add(lineSeg(tiles, edgeMat));
    const floorMesh = meshFrom(polyPlane(r.poly, () => r.floor + 0.003, true, r.floorHole ? [r.floorHole] : []), mat(COL.real.floor), { edges: false });
    track(floorMesh, 'floor', COL.real.floor, r.id);
    grp.add(wallMesh, floorMesh);
    let ceilMesh = null;
    if (!r.noCeiling) {
      const realCeil = r.wet ? COL.real.bathCeil : COL.real.ceil;
      const sky = D.SKYLIGHTS.filter(k => k.room === r.id).map(k => [[k.x[0], k.z[0]], [k.x[1], k.z[0]], [k.x[1], k.z[1]], [k.x[0], k.z[1]]]);
      ceilMesh = meshFrom(polyPlane(r.poly, X => hAt(X) - 0.002, false, sky), mat(realCeil, { side: THREE.DoubleSide }), { edges: false, shadow: false });
      track(ceilMesh, 'ceil', realCeil, r.id);
      grp.add(ceilMesh);
      layers.ceil.push(ceilMesh);
      if (sky.length) { // 스카이라이트 유리 (천장면)
        const gm = glassMesh(sky.flatMap(h => polyPlane(h, X => hAt(X) - 0.002, false)), false);
        grp.add(gm); layers.ceil.push(gm);
      }
    }
    for (const m of [wallMesh, floorMesh, ceilMesh]) if (m) m.userData.roomId = r.id;
    const [cx, cz] = G.centroid(r.poly);
    const div = document.createElement('div');
    div.className = 'room-label';
    div.dataset.room = r.id;
    const label = new CSS2DObject(div);
    label.position.set(wx(cx), wy(r.floor) + 0.25, wz(cz));
    grp.add(label);
    layers.labels.push(label);
    roomObjs.set(r.id, { wallMesh, floorMesh, ceilMesh, label, div, center: [cx, cz] });
  }
  // 문짝 (실내 문 + 현관문 + 가라지 문)
  for (const d of DOORS) {
    const op = d.op, e = op.edge, r = d.room;
    const w = op.w, h = op.sch.h / 1000;
    const isExt = d.id === 'D4' || d.id === 'D5';
    const off = isExt ? (d.id === 'D5' ? 130 : 120) : 45;
    const s = (op.a + op.b) / 2;
    const X = e.A[0] + e.d[0] * s + e.n[0] * off, Z = e.A[1] + e.d[1] * s + e.n[1] * off;
    const geo = new THREE.BoxGeometry(Math.max(0.1, w * S - 0.04), h - 0.015, 0.04);
    const color = d.id === 'D5' ? COL.real.gdoor : COL.real.door;
    const m = new THREE.Mesh(geo, mat(color));
    m.position.set(wx(X), wy(r.floor) + h / 2, wz(Z));
    m.rotation.y = Math.abs(e.d[0]) > 0.5 ? 0 : Math.PI / 2;
    m.castShadow = true;
    m.add(Object.assign(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat), { raycast: () => {} }));
    track(m, op.sch.paintLeaf ? (d.id === 'D4' ? 'entry' : 'door') : 'offDark', color);
    levelGroups[r.level].add(m);
  }
}

function glassMesh(arr, edges = true) {
  const m = meshFrom(arr, M.glass, { edges, shadow: false });
  m.receiveShadow = false;
  return m;
}

// 창틀(알루미늄, 미도장): 테두리 + 스케줄의 멀리언·가로대
function frameBars(arr, e, o, t) {
  const fw = 45, dep = 70, f = fw / 1000;
  const P = s => [e.A[0] + e.d[0] * s - e.n[0] * (t / 2 + dep / 2), e.A[1] + e.d[1] * s - e.n[1] * (t / 2 + dep / 2)]; // 벽 두께 중앙
  const bar = (s0, s1, b, tp) => prism(arr, P(s0), P(s1), e.n, dep, b, b, tp, tp);
  const { a, b, sillRL: y0, headRL: y1, sch } = o, w = b - a;
  bar(a, a + fw, y0, y1); bar(b - fw, b, y0, y1); bar(a + fw, b - fw, y0, y0 + f); bar(a + fw, b - fw, y1 - f, y1);
  const mull = sch.mull ? sch.mull.map(m => (m < 0 ? w + m : m)) : Array.from({ length: (sch.n || 1) - 1 }, (_, i) => (w * (i + 1)) / sch.n);
  for (const m of mull) bar(a + m - fw / 2, a + m + fw / 2, y0 + f, y1 - f);
  if (sch.transom) bar(a + fw, b - fw, y0 + sch.transom / 1000 - f / 2, y0 + sch.transom / 1000 + f / 2);
}

// Axon 클래딩 세로 홈: 변 시작점 기준 400mm 간격, 창은 건너뜀
function grooveLines(arr, e, pc, ops) {
  const step = D.CLAD.groove;
  for (let s = Math.ceil((pc.s0 + 1) / step) * step; s < pc.s1; s += step) {
    const X = e.A[0] + e.d[0] * s, Z = e.A[1] + e.d[1] * s;
    const x = wx(X + e.n[0] * 4), z = wz(Z + e.n[1] * 4), b = pc.botFn(X), t = pc.topFn(X);
    const o = ops.find(q => s > q.a && s < q.b);
    for (const [y0, y1] of o ? [[b, Math.min(o.sillRL, t)], [Math.min(o.headRL, t), t]] : [[b, t]]) if (y1 - y0 > 0.01) arr.push(x, wy(y0), z, x, wy(y1), z);
  }
}

const FACE_LABEL_POS = { '+x': [16400, 9500, 14.0], '-x': [2100, 2400, 15.7], '-z': [8800, 1500, 14.8], '+z': [10000, 12950, 14.2] }; // [X, Z, RL]
const faceLabelEls = {};

function buildExterior() {
  const addExt = (lv, mesh) => { levelGroups[lv].add(mesh); layers.ext.push(mesh); return mesh; };
  const roofTop = { main: X => HM.ceilRL(X) + 0.28, lower: X => HM.lowRL(X) };
  for (const lv of ['B', 'G', 'F']) {
    const O = D.OUTLINES[lv], isClad = O.finish === 'cladding';
    const wallArr = [], stoneArr = [], glassArr = [], frameArr = [], grooves = [];
    for (const e of G.edgesOf(O.pts)) {
      const ein = { ...e, n: [-e.n[0], -e.n[1]] }; // 외측면에서 안쪽으로 두께
      const ops = G.extOpenings(lv, e, O.t, preps).map(o => ({ ...o, full: false }));
      const target = (O.stoneFaces || []).includes(G.faceKey(e.n)) ? stoneArr : wallArr;
      for (const pc of G.extPieces(lv, e, O.t, HM, preps)) {
        wallWithOpenings(target, ein, pc.s0, pc.s1, O.t - 50, pc.botFn, pc.topFn, ops);
        if (isClad) grooveLines(grooves, e, pc, ops);
      }
      for (const o of ops) {
        if (o.id.startsWith('D')) continue;
        const Pa = [e.A[0] + e.d[0] * o.a, e.A[1] + e.d[1] * o.a], Pb = [e.A[0] + e.d[0] * o.b, e.A[1] + e.d[1] * o.b];
        const mid = (O.t) / 2;
        prism(glassArr, [Pa[0] - e.n[0] * mid, Pa[1] - e.n[1] * mid], [Pb[0] - e.n[0] * mid, Pb[1] - e.n[1] * mid], e.n, 8, o.sillRL, o.sillRL, o.headRL, o.headRL);
        frameBars(frameArr, e, o, O.t);
      }
    }
    const wallColor = isClad ? COL.real.clad : COL.real.render;
    const wm = track(addExt(lv, meshFrom(wallArr, mat(wallColor))), isClad ? 'clad' : 'offExt', wallColor);
    if (grooves.length) wm.add(lineSeg(grooves, grooveMat));
    if (stoneArr.length) track(addExt(lv, meshFrom(stoneArr, mat(COL.real.stone))), 'offExt', COL.real.stone);
    addExt(lv, glassMesh(glassArr, false));
    track(addExt(lv, meshFrom(frameArr, mat(COL.real.frame), { edges: false })), 'offDark', COL.real.frame);
  }
  // 1F 바닥 슬래브 (측면은 클래딩이 덮는다). 하면 = 1F 돌출부 소핏 옵션 색상 표시용
  const fSlab = slab(D.OUTLINES.F.pts, X => (X < 6909 ? 13.35 : 12.3) - 0.01, X => (X < 6909 ? 13.35 : 12.3) - 0.3, M.render, mat(COL.real.eaves, { side: THREE.DoubleSide }), null, { edges: false });
  track(fSlab.children[1], 'soffit', COL.real.eaves);
  addExt('F', fSlab);
  // 지붕 + 거터(낮은 쪽 변) + 스카이라이트
  const mainRoof = slab(D.ROOFS.main.pts, roofTop.main, X => HM.ceilRL(X) + 0.03, M.roof, mat(COL.real.eaves, { side: THREE.DoubleSide }), mat(COL.real.fascia));
  const lowRoof = slab(D.ROOFS.lower.pts, roofTop.lower, X => HM.lowRL(X) - 0.2, M.roof, mat(COL.real.eaves, { side: THREE.DoubleSide }), mat(COL.real.fascia));
  for (const [r, key, id, lowFace] of [[mainRoof, 'eavesMain', 'main', '+x'], [lowRoof, 'eavesLower', 'lower', '-x']]) {
    track(r.children[0], 'offDark', COL.real.roof);
    track(r.children[1], key, COL.real.eaves);
    track(r.children[2], 'offDark', COL.real.fascia);
    const gut = [];
    for (const e of G.edgesOf(D.ROOFS[id].pts)) if (G.faceKey(e.n) === lowFace) {
      const y = roofTop[id](e.A[0]);
      prism(gut, e.A, e.B, e.n, 130, y - 0.17, y - 0.17, y - 0.03, y - 0.03);
    }
    r.add(track(meshFrom(gut, mat(COL.real.fascia), { edges: false }), 'offDark', COL.real.fascia));
  }
  const skyArr = [];
  for (const k of D.SKYLIGHTS) prism(skyArr, [k.x[0], k.z[0]], [k.x[1], k.z[0]], [0, 1], k.z[1] - k.z[0], roofTop.main(k.x[0]) - 0.02, roofTop.main(k.x[1]) - 0.02, roofTop.main(k.x[0]) + 0.1, roofTop.main(k.x[1]) + 0.1);
  mainRoof.add(track(meshFrom(skyArr, mat(COL.real.skylight, { roughness: 0.25 })), 'offDark', COL.real.skylight));
  levelGroups.F.add(mainRoof); levelGroups.G.add(lowRoof);
  layers.roof.push(mainRoof, lowRoof);
  // 외부 바닥
  const bal = slab(D.BALCONY.pts, () => D.BALCONY.rl, () => D.BALCONY.rl - 0.25, M.paving, M.balconySoffit, M.render, { edges: true });
  track(bal.children[1], 'balcony', COL.real.eaves);
  addExt('F', bal);
  for (const o of [D.TERRACE, D.PORCH, D.VERANDAH, D.LANDING]) addExt('G', slab(o.pts, () => o.rl, () => o.rl - 0.15, M.paving, null, M.paving, { edges: true }));
  // 프라이버시 스크린 (Deco 배튼 40×40 @ 90)
  for (const sc of D.SCREENS) {
    const arr = [], L = Math.hypot(sc.b[0] - sc.a[0], sc.b[1] - sc.a[1]);
    const d = [(sc.b[0] - sc.a[0]) / L, (sc.b[1] - sc.a[1]) / L], n = [d[1], -d[0]];
    const top = X => (sc.rl[1] === 'roof' ? HM.ceilRL(X) + 0.03 : sc.rl[1]);
    for (let s = 0; s + 40 <= L; s += 90) {
      const P0 = [sc.a[0] + d[0] * s, sc.a[1] + d[1] * s], P1 = [P0[0] + d[0] * 40, P0[1] + d[1] * 40];
      prism(arr, P0, P1, n, 40, sc.rl[0], sc.rl[0], top(P0[0]), top(P1[0]));
    }
    track(addExt(sc.level, meshFrom(arr, mat(COL.real.timber), { edges: false })), 'offDark', COL.real.timber);
  }
  // 1m 유리 난간, 유리 캐노피
  for (const b of D.BALUSTRADES) {
    const arr = [], L = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
    prism(arr, b.a, b.b, [(b.b[1] - b.a[1]) / L, -(b.b[0] - b.a[0]) / L], 12, b.rl, b.rl, b.rl + 1, b.rl + 1);
    addExt(b.level, glassMesh(arr));
  }
  const can = [];
  box(can, D.CANOPY.x, D.CANOPY.z, D.CANOPY.rl, D.CANOPY.rl + 0.025);
  addExt('F', glassMesh(can));
  // 파라펫(석재·렌더), 굴뚝 + 연통, Verandah 기둥
  for (const pp of D.PARAPETS) {
    const arr = [], c = pp.finish === 'stone' ? COL.real.stone : COL.real.render;
    box(arr, pp.x, pp.z, pp.rl[0], pp.rl[1]);
    track(addExt(pp.level, meshFrom(arr, mat(c))), 'offExt', c);
  }
  const ch = D.CHIMNEY, fl = ch.flue, chArr = [];
  box(chArr, ch.x, ch.z, ch.rl[0], ch.rl[1]);
  track(addExt('G', meshFrom(chArr, mat(COL.real.render))), 'offExt', COL.real.render);
  for (const [lv, y0, y1] of [['G', ch.rl[1], fl.split], ['F', fl.split, fl.top]]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(fl.r * S, fl.r * S, y1 - y0, 14), mat(COL.real.fascia));
    m.position.set(wx(fl.x), wy((y0 + y1) / 2), wz(fl.z));
    m.castShadow = true;
    track(addExt(lv, m), 'offDark', COL.real.fascia);
  }
  const postArr = [];
  for (const q of D.POSTS) box(postArr, [q.x - q.s / 2, q.x + q.s / 2], [q.z - q.s / 2, q.z + q.s / 2], q.rl, HM.lowRL(q.x) - 0.2);
  track(addExt('G', meshFrom(postArr, mat(COL.real.fascia))), 'offDark', COL.real.fascia);
  // 발코니 날개벽·기둥벽 (클래딩, 도장)
  const wingArr = [], top = X => HM.ceilRL(X) + 0.03;
  for (const w of D.WINGS) prism(wingArr, [w.x[0], w.z[0]], [w.x[1], w.z[0]], [0, 1], w.z[1] - w.z[0], D.CLAD.frontBottom, D.CLAD.frontBottom, top(w.x[0]), top(w.x[1]));
  track(addExt('F', meshFrom(wingArr, mat(COL.real.clad))), 'wing', COL.real.clad);
  buildStairs(D.EXT_STEPS, COL.real.paving, 'offExt', true);
  // 다운파이프: 거터 → 벽 쪽 연결관 → 수직관. 메인 지붕 것은 층 분리 때 1F/GF로 나뉜다
  const pipeMat = mat(COL.real.fascia);
  const pipe = (lv, a, b) => { // a, b = [X(mm), RL(m), Z(mm)]
    const A = new THREE.Vector3(wx(a[0]), wy(a[1]), wz(a[2])), B = new THREE.Vector3(wx(b[0]), wy(b[1]), wz(b[2]));
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, A.distanceTo(B), 10), pipeMat);
    m.position.copy(A).lerp(B, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    m.castShadow = true;
    return addExt(lv, m);
  };
  for (const dp of D.DOWNPIPES) {
    const main = dp.roof === 'main', yG = roofTop[dp.roof](dp.gx) - 0.17, yT = yG - 0.25;
    const bot = dp.bot ?? G.groundRL(dp.x, dp.z);
    track(pipe(main ? 'F' : 'G', [dp.gx + (main ? 65 : -65), yG, dp.z], [dp.x, yT, dp.z]), 'offDark', COL.real.fascia);
    if (main) { const sp = G.cladBottom(dp.x); pipe('F', [dp.x, yT, dp.z], [dp.x, sp, dp.z]); pipe('G', [dp.x, sp, dp.z], [dp.x, bot, dp.z]); }
    else pipe('G', [dp.x, yT, dp.z], [dp.x, bot, dp.z]);
  }
  // 외벽 4면 라벨 (1F 클래딩 면적)
  for (const k of FACE_KEYS) {
    const [X, Z, RL] = FACE_LABEL_POS[k];
    const div = document.createElement('div');
    div.className = 'room-label face-label';
    const label = new CSS2DObject(div);
    label.position.set(wx(X), wy(RL), wz(Z));
    label.userData.n = { '+x': [1, 0], '-x': [-1, 0], '-z': [0, -1], '+z': [0, 1] }[k];
    levelGroups.F.add(label);
    layers.faceLabels.push(label);
    faceLabelEls[k] = div;
  }
}

function buildStairs(list = D.STAIRS, color = COL.real.stair, cat = 'stair', ext = false) {
  for (const st of list) {
    const arr = [];
    const [x0, x1] = st.x, [z0, z1] = st.z, [rl0, rl1] = st.rl;
    const rise = (rl1 - rl0) / st.n;
    const [a0, a1] = st.axis === 'x' ? [x0, x1] : [z0, z1];
    const go = (a1 - a0) / st.n;
    for (let i = 0; i < st.n; i++) {
      // up=+1: 시작점(a0)이 아래, up=-1: 끝점(a1)이 아래
      const k = st.up > 0 ? i : st.n - 1 - i;
      const s0 = a0 + go * k, s1 = s0 + go;
      const top = rl0 + rise * (i + 1), bot = Math.max(rl0, top - rise * 2 - 0.12);
      const P0 = st.axis === 'x' ? [s0, z0] : [x0, s0];
      const P1 = st.axis === 'x' ? [s0, z1] : [x1, s0];
      const n = st.axis === 'x' ? [1, 0] : [0, 1];
      prism(arr, P0, P1, n, s1 - s0, bot, bot, top, top);
    }
    if (st.landing) {
      const L = st.landing;
      prism(arr, [L.x[0], L.z[0]], [L.x[0], L.z[1]], [1, 0], L.x[1] - L.x[0], rl1 - 0.25, rl1 - 0.25, rl1, rl1);
    }
    const m = meshFrom(arr, mat(color));
    track(m, cat, color);
    levelGroups[st.level].add(m);
    if (ext) layers.ext.push(m);
  }
}

// ─────────────────────────── 지형 ───────────────────────────
// 입면도 지반선을 따른 경사 대지. 건물·외부 바닥·진입로 자리는 도려내고, 지반과 바닥 사이는 기초벽(플린스)으로 메운다.
const terrainGroup = new THREE.Group();
scene.add(terrainGroup);
function densify(pts, step = 1000) { // 변을 잘게 나눠 지반선의 꺾임을 따라가게 한다
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const A = pts[i], B = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / step));
    for (let k = 0; k < n; k++) out.push([A[0] + ((B[0] - A[0]) * k) / n, A[1] + ((B[1] - A[1]) * k) / n]);
  }
  return out;
}
function buildTerrain() {
  const site = D.SITE, [x0, x1] = site.bounds.x, [z0, z1] = site.bounds.z, base = G.BASE_RL - 0.02;
  const gAt = p => G.groundRL(p[0], p[1]);
  const outer = densify([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]), cut = densify(site.cut), all = [...outer, ...cut];
  const v2 = pts => pts.map(p => new THREE.Vector2(p[0], p[1]));
  const top = [];
  for (const tri of THREE.ShapeUtils.triangulateShape(v2(outer), [v2(cut)])) {
    let v = tri.map(i => [wx(all[i][0]), wy(gAt(all[i])), wz(all[i][1])]);
    const ab = [v[1][0] - v[0][0], v[1][2] - v[0][2]], ac = [v[2][0] - v[0][0], v[2][2] - v[0][2]];
    if (ab[1] * ac[0] - ab[0] * ac[1] < 0) v = [v[0], v[2], v[1]]; // 윗면이 위를 보게
    top.push(...v.flat());
  }
  // 흙막이 면: 바깥 테두리와 도려낸 자리 둘레 (지반 → 바닥면)
  const side = [];
  for (const e of G.edgesOf(outer)) prism(side, e.A, e.B, [-e.n[0], -e.n[1]], 30, base, base, gAt(e.A), gAt(e.B));
  for (const e of G.edgesOf(cut)) prism(side, e.A, e.B, e.n, 30, base, base, gAt(e.A), gAt(e.B));
  // 기초벽: GF 외벽 하단과 포치·Verandah·랜딩 바닥 아래를 지반까지 내린다
  const plinth = [], down = (P0, P1, n, t) => prism(plinth, P0, P1, [-n[0], -n[1]], 60, Math.min(t, gAt(P0) - 0.1), Math.min(t, gAt(P1) - 0.1), t, t);
  const O = D.OUTLINES.G;
  for (const e of G.edgesOf(O.pts)) for (const pc of G.extPieces('G', e, O.t, HM, preps)) {
    const P = s => [e.A[0] + e.d[0] * s, e.A[1] + e.d[1] * s];
    down(P(pc.s0), P(pc.s1), e.n, pc.botFn(e.A[0]));
  }
  for (const o of [D.PORCH, D.VERANDAH, D.LANDING]) for (const e of G.edgesOf(o.pts)) down(e.A, e.B, e.n, o.rl - 0.15);
  const drive = [], dw = site.driveway;
  box(drive, dw.x, dw.z, dw.rl - 0.05, dw.rl);
  terrainGroup.add(
    meshFrom(top, mat(0xb9c2a3), { edges: false, shadow: false }),
    meshFrom(side, mat(0xa59c8b), { edges: false }),
    meshFrom(plinth, mat(0xdedad0), { edges: false }),
    meshFrom(drive, mat(COL.real.paving)),
  );
}

buildRooms();
buildStairs();
buildExterior();
buildTerrain();

// ─────────────────────────── 표시 상태 적용 ───────────────────────────
const LEVEL_GAP = 6.5;
const levelTarget = { B: 0, G: 0, F: 0 };
function applyView() {
  const v = state.view;
  for (const lv of ['B', 'G', 'F']) levelGroups[lv].visible = v.levels[lv];
  levelTarget.G = v.exploded ? LEVEL_GAP : 0;
  levelTarget.F = v.exploded ? LEVEL_GAP * 2 : 0;
  layers.ext.forEach(o => { o.visible = v.ext; });
  layers.roof.forEach(o => { o.visible = v.roof; });
  layers.ceil.forEach(o => { o.visible = v.ceil; });
  terrainGroup.visible = v.terrain;
  layers.labels.forEach(o => { o.visible = v.labels && !(v.roof && v.ext && !v.exploded); }); // 닫힌 외관에서는 방 라벨 숨김
  layers.faceLabels.forEach(o => { o.userData.on = v.labels && v.ext; });
  applyColors();
  document.querySelectorAll('[data-toggle]').forEach(b => {
    const [grpKey, key] = b.dataset.toggle.split('.');
    const on = key ? state.view[grpKey][key] : state.view[grpKey];
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  document.getElementById('legend').hidden = !v.paint;
}

function applyColors() {
  const paint = state.view.paint, x = state.extras;
  for (const it of paintables) {
    let c = it.real;
    if (paint) {
      const room = it.roomId && D.ROOMS.find(r => r.id === it.roomId);
      const rp = room && roomPaint(room);
      switch (it.cat) {
        case 'wall': c = rp.walls ? (room.stair ? COL.paint.stairWall : COL.paint.wall) : COL.paint.off; break;
        case 'tile': c = rp.walls ? COL.paint.wall : COL.paint.bathWall; break;
        case 'ceil': c = rp.ceil ? (room.wet ? COL.paint.bathCeil : COL.paint.ceil) : COL.paint.off; break;
        case 'stair': c = COL.paint.stair; break;
        case 'floor': c = COL.paint.floor; break;
        case 'clad': c = x.clad ? COL.paint.clad : COL.paint.off; break;
        case 'wing': c = x.wing ? COL.paint.clad : COL.paint.off; break;
        case 'soffit': c = x.soffit ? COL.paint.eaves : COL.paint.off; break;
        case 'eavesMain': c = x.eavesMain ? COL.paint.eaves : COL.paint.off; break;
        case 'eavesLower': c = x.eavesLower ? COL.paint.eaves : COL.paint.off; break;
        case 'balcony': c = x.balcony ? COL.paint.eaves : COL.paint.off; break;
        case 'door': c = x.doors ? COL.paint.door : COL.paint.off; break;
        case 'entry': c = x.entry ? COL.paint.door : COL.paint.off; break;
        case 'offDark': c = COL.paint.offDark; break;
        default: c = COL.paint.off;
      }
    } else if (it.cat === 'balcony' || it.cat === 'soffit' || it.cat.startsWith('eaves')) c = COL.real.eaves;
    it.mesh.material.color.setHex(c);
    const sel = it.roomId && it.roomId === selected;
    it.mesh.material.emissive?.setHex(sel ? 0x3a2a10 : 0x000000);
  }
}

// ─────────────────────────── 카메라 ───────────────────────────
const VIEWS = {
  iso: { pos: [29, 28, -25], tgt: [0, 8.5, 0], label: '입체 (남동)' },
  iso2: { pos: [-29, 28, 25], tgt: [0, 8.5, 0], label: '입체 (북서)' },
  top: { pos: [0, 42, 0.01], tgt: [0, 0, 0], label: '평면 (위)' },
  south: { pos: [27, 6.5, 0.6], tgt: [0, 5.5, 0.6], label: 'South 입면' },
  north: { pos: [-27, 6.5, 0.6], tgt: [0, 5.5, 0.6], label: 'North 입면' },
  east: { pos: [0, 6.5, -27], tgt: [0, 5.5, 0], label: 'East 입면' },
  west: { pos: [0, 6.5, 27], tgt: [0, 5.5, 0], label: 'West 입면' },
};
let camAnim = null;
const fitK = () => Math.max(1, 1.15 / camera.aspect); // 세로로 긴 화면일수록 멀리서 봐야 건물 폭이 들어온다
function flyTo(pos, tgt) {
  const k = fitK();
  pos = pos.map((v, i) => tgt[i] + (v - tgt[i]) * k);
  camAnim = { p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...tgt), start: performance.now() };
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ─────────────────────────── 선택 ───────────────────────────
let selected = null;
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; document.body.classList.add('touched'); setMenu(false); });
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 8) return;
  const rect = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const targets = [];
  roomObjs.forEach(o => [o.wallMesh, o.floorMesh, o.ceilMesh].forEach(m => m && m.visible && m.parent.visible && targets.push(m)));
  const hit = ray.intersectObjects(targets, false)[0];
  selectRoom(hit ? hit.object.userData.roomId : null, false);
});

function selectRoom(id, fly) {
  selected = id;
  applyColors();
  document.querySelectorAll('.room-row').forEach(r => r.classList.toggle('is-selected', r.dataset.room === id));
  document.querySelectorAll('.room-label').forEach(d => d.classList.toggle('is-selected', d.dataset.room === id));
  renderSelection();
  if (id && fly) {
    const o = roomObjs.get(id), r = D.ROOMS.find(x => x.id === id);
    const y = wy(r.floor) + levelTarget[r.level] + 1.2;
    const tx = wx(o.center[0]), tz = wz(o.center[1]);
    if (!state.view.levels[r.level]) { state.view.levels[r.level] = true; save(); applyView(); }
    flyTo([tx + 7, y + 9, tz - 7], [tx, y, tz]);
  }
  if (id) document.querySelector(`.room-row[data-room="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
}

// ─────────────────────────── UI ───────────────────────────
const fmt = (n, d = 1) => n.toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = n => '$' + Math.round(n).toLocaleString('en-AU');
const LEVEL_NAME = { B: 'Garage', G: 'GF', F: '1F' };
const LEVEL_RL = { B: 'RL 6.00', G: 'RL 9.00 / 10.00', F: 'RL 12.30 / 13.35' };
const rn = r => tr(r.name, r.nameEn || r.name);
const hRange = q => (q.hMin === q.hMax ? fmt(q.hMin, 2) : fmt(q.hMin, 2) + '–' + fmt(q.hMax, 2));
let C = computeAll();

function renderAll() {
  C = computeAll();
  const T = totals(C);
  document.getElementById('total-cost').textContent = money(T.cost);
  document.getElementById('toggle-total').textContent = money(T.cost);
  document.getElementById('total-area').textContent = fmt(T.area) + ' m²';
  document.getElementById('total-litres').textContent = fmt(T.litres, 0) + ' L';
  const ea = tr('개', 'ea');
  document.getElementById('lines').innerHTML = T.lines.map(l => `
    <tr><th scope="row"><span class="sw sw-${l.k === 'entry' ? 'door' : l.k}" aria-hidden="true"></span>${l.name}</th>
    <td class="num">${l.unit === 'ea' ? l.qty + ' ' + ea : fmt(l.qty) + ' m²'}</td>
    <td class="num">${money(l.cost)}</td></tr>`).join('');

  // 방별
  document.getElementById('rooms').innerHTML = ['B', 'G', 'F'].map(lv => {
    const rows = C.rooms.filter(a => a.p.room.level === lv);
    return `<div class="room-group"><h3>${LEVEL_NAME[lv]} <span class="muted">${LEVEL_RL[lv]}</span></h3>
      ${rows.map(a => {
        const r = a.p.room;
        return `<div class="room-row ${selected === r.id ? 'is-selected' : ''}" data-room="${r.id}">
          <button class="room-name" data-focus="${r.id}">${rn(r)}${r.wet ? ` <span class="tag tag-bath">${tr('욕실·타일벽', 'Bath · tiled walls')}</span>` : ''}${r.stair ? ` <span class="tag tag-stair">${tr('계단실', 'Stair')}</span>` : ''}</button>
          <span class="room-h muted">${hRange(a.q)} m</span>
          <label class="chk"><input type="checkbox" data-room-walls="${r.id}" ${a.pt.walls ? 'checked' : ''}><span>${tr('벽', 'Walls')} ${fmt(a.q.walls)}</span></label>
          <label class="chk"><input type="checkbox" data-room-ceil="${r.id}" ${a.pt.ceil ? 'checked' : ''} ${r.noCeiling ? 'disabled' : ''}><span>${tr('천장', 'Ceiling')} ${fmt(a.q.ceiling)}</span></label>
        </div>`;
      }).join('')}</div>`;
  }).join('');

  // 외벽 4면 × 층
  const lvCols = [['F', tr('1F 클래딩', '1F cladding'), true], ['G', tr('GF 렌더', 'GF render'), false], ['B', 'Garage', false]];
  const faceName = k => tr(FACE_UI[k][0], FACE_UI[k][0]);
  document.getElementById('faces').innerHTML = `<table class="faces">
    <thead><tr><th scope="col">${tr('면', 'Face')}</th>${lvCols.map(([, name, on]) => `<th scope="col" class="num">${name}<br><span class="tag ${on ? 'tag-on' : ''}">${on ? tr('도장', 'Paint') : tr('미도장', 'No paint')}</span></th>`).join('')}</tr></thead>
    <tbody>${FACE_KEYS.map(k => `<tr><th scope="row"><button class="face-btn" data-face="${FACE_UI[k][2]}">${faceName(k)}</button><small>${tr(FACE_UI[k][1], { '+x': 'street / garage side', '-x': 'rear', '-z': 'grid A side', '+z': 'grid E side' }[k])}</small></th>
      ${lvCols.map(([lv]) => `<td class="num">${fmt(C.faces[lv][k].net)}<small>${tr('창·문', 'openings')} −${fmt(C.faces[lv][k].ded)}</small></td>`).join('')}</tr>`).join('')}
    <tr class="sum"><th scope="row">${tr('합계', 'Total')}</th>${lvCols.map(([lv]) => `<td class="num">${fmt(FACE_KEYS.reduce((sum, k) => sum + C.faces[lv][k].net, 0))}</td>`).join('')}</tr></tbody></table>`;

  // 외부 항목 · 문
  const x = state.extras, m2 = v => `<b>${fmt(v)} m²</b>`;
  const row = (key, text, val) => `<label class="ext-row"><input type="checkbox" data-extra="${key}" ${x[key] ? 'checked' : ''}><span>${text}</span>${val}</label>`;
  const nD = id => C.intDoors.filter(d => d.id === id).length;
  document.getElementById('ext').innerHTML =
    row('clad', tr('1F 클래딩 4면 (James Hardie Axon 400)', '1F cladding, 4 faces (James Hardie Axon 400)'), m2(FACE_KEYS.reduce((sum, k) => sum + C.clad[k], 0))) +
    row('wing', tr('1F 발코니 날개벽·기둥벽 (클래딩 양면)', '1F balcony wing wall & pier (cladding, both sides)'), m2(C.wing)) +
    row('eavesMain', tr('이브스 — 메인 지붕 (1F 위, 발코니 천장 포함)', 'Eaves — main roof (over 1F, incl. balcony ceiling)'), m2(C.eavesMain)) +
    row('eavesLower', tr('이브스 — 하부 지붕 (GF 후면, Verandah 천장 포함)', 'Eaves — lower roof (GF rear, incl. verandah ceiling)'), m2(C.eavesLower)) +
    row('balcony', tr('발코니 하부 소핏 (테라스 위, 옵션)', 'Balcony underside soffit (over terrace, optional)'), m2(C.balcony)) +
    row('soffit', tr('1F 돌출부 하부 소핏 (옵션)', '1F overhang underside soffit (optional)'), m2(C.soffit)) +
    row('doors', `${tr('실내 문짝', 'Internal doors')} D1×${nD('D1')} · D2×${nD('D2')} · D3×${nD('D3')}`, `<b>${C.intDoors.length} ${ea}</b>`) +
    row('entry', tr('현관문 D4 (1210×2700)', 'Entry door D4 (1210×2700)'), `<b>${C.entryDoors.length} ${ea}</b>`);

  // 라벨
  C.rooms.forEach(a => {
    const o = roomObjs.get(a.p.room.id);
    o.div.innerHTML = `<b>${rn(a.p.room)}</b><span>${tr('벽', 'Walls')} ${fmt(a.walls)} · ${tr('천장', 'Ceil.')} ${fmt(a.ceil)} m²</span>`;
  });
  for (const k of FACE_KEYS) faceLabelEls[k].innerHTML = `<b>${FACE_UI[k][0]}</b><span>${tr('클래딩', 'Cladding')} ${fmt(C.clad[k])} m²</span>`;
  renderSelection();
  applyColors();
}

function renderSelection() {
  const boxEl = document.getElementById('selection');
  if (!selected) { boxEl.hidden = true; return; }
  const a = C.rooms.find(z => z.p.room.id === selected);
  if (!a) { boxEl.hidden = true; return; }
  const r = a.p.room, q = a.q, note = tr(r.note, r.noteEn || r.note);
  const off = `<span class="tag">${tr('미도장', 'No paint')}</span>`;
  boxEl.hidden = false;
  boxEl.innerHTML = `
    <div class="sel-head"><div><p class="eyebrow">${LEVEL_NAME[r.level]} · ${tr('바닥', 'Floor')} RL ${r.floor.toFixed(2)}</p><h2>${rn(r)}</h2></div>
      <button class="icon-btn" data-close-sel aria-label="${tr('선택 해제', 'Clear selection')}">×</button></div>
    <dl class="kv">
      <div><dt>${tr('바닥 면적', 'Floor area')}</dt><dd>${fmt(q.floorArea, 2)} m²</dd></div>
      <div><dt>${tr('둘레', 'Perimeter')}</dt><dd>${fmt(q.perimeter, 2)} m</dd></div>
      <div><dt>${tr('천장고', 'Ceiling height')}</dt><dd>${hRange(q)} m${r.ceil === 'raked' ? tr(' (경사)', ' (raked)') : ''}</dd></div>
      <div><dt>${tr('벽 (총)', 'Walls (gross)')}</dt><dd>${fmt(q.gross, 2)} m²</dd></div>
      <div><dt>${tr('개구부 공제', 'Openings')}</dt><dd>−${fmt(q.ded, 2)} m²</dd></div>
      <div><dt>${tr('벽 (순)', 'Walls (net)')}</dt><dd>${fmt(q.walls, 2)} m² ${a.pt.walls ? '' : off}</dd></div>
      <div><dt>${tr('천장', 'Ceiling')}</dt><dd>${fmt(q.ceiling, 2)} m² ${a.pt.ceil ? '' : off}</dd></div>
    </dl>
    ${q.ops.length ? `<p class="ops">${q.ops.map(o => `${o.id === 'OPEN' ? tr('개구', 'Opening') : o.id} ${fmt(o.w, 2)}×${fmt(o.h, 2)}`).join(' · ')}</p>` : ''}
    ${note ? `<p class="note">${note}</p>` : ''}`;
}

// 언어 적용: <html lang>이 바뀌면 CSS가 [lang] 문구를 골라 보여준다
function applyLang() {
  document.documentElement.lang = state.lang;
  document.title = tr('Bellara Ave 3D 페인트 견적', 'Bellara Ave 3D Paint Estimate');
  document.querySelectorAll('[data-al]').forEach(el => el.setAttribute('aria-label', el.dataset.al.split('|')[state.lang === 'en' ? 1 : 0]));
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === state.lang ? 'true' : 'false'));
  document.getElementById('legend').innerHTML = paintLegend().map(([k, text]) => `<li><span class="sw sw-${k}" aria-hidden="true"></span>${text}</li>`).join('');
}

// 좁은 화면에서 모델을 보여줘야 할 때 견적 패널을 접는다
const narrow = matchMedia('(max-width: 900px)');
function setMenu(open) {
  document.body.classList.toggle('tb-open', open);
  document.getElementById('tb-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
}
function setPanel(open) {
  document.body.classList.toggle('panel-open', open);
  document.getElementById('panel-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  setTimeout(resize, 50);
}

// 이벤트
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.roomWalls || t.dataset.roomCeil) {
    const id = t.dataset.roomWalls || t.dataset.roomCeil, r = D.ROOMS.find(z => z.id === id);
    const cur = { ...roomPaint(r) };
    if (t.dataset.roomWalls) cur.walls = t.checked; else cur.ceil = t.checked;
    state.rooms[id] = cur;
  } else if (t.dataset.extra) state.extras[t.dataset.extra] = t.checked;
  else return;
  save(); renderAll();
});
document.addEventListener('input', e => {
  const t = e.target;
  const v = parseFloat(t.value);
  if (!Number.isFinite(v)) return;
  if (t.dataset.rate) state.rates[t.dataset.rate] = v;
  else if (t.dataset.param) state[t.dataset.param] = v;
  else if (t.dataset.height) { state.heights[t.dataset.height] = v; save(); rebuildGeometry(); return; }
  else return;
  save(); renderAll();
});
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'tb-toggle') { setMenu(!document.body.classList.contains('tb-open')); return; }
  if (t.dataset.lang) { state.lang = t.dataset.lang; save(); applyLang(); renderAll(); return; }
  if (t.dataset.view) { setMenu(false); flyTo(VIEWS[t.dataset.view].pos, VIEWS[t.dataset.view].tgt); return; }
  if (t.dataset.face) { // 외벽 면: 조립 상태로 바꾸고 그 입면을 정면에서 본다
    Object.assign(state.view, { exploded: false, ext: true, roof: true, ceil: false, labels: true, terrain: true });
    state.view.levels = { B: true, G: true, F: true };
    save(); applyView();
    if (narrow.matches) setPanel(false);
    flyTo(VIEWS[t.dataset.face].pos, VIEWS[t.dataset.face].tgt);
    return;
  }
  if (t.dataset.toggle) {
    const [g, k] = t.dataset.toggle.split('.');
    if (k) state.view[g][k] = !state.view[g][k]; else state.view[g] = !state.view[g];
    save(); applyView(); return;
  }
  if (t.dataset.preset) { setMenu(false); applyPreset(t.dataset.preset); return; }
  if (t.dataset.focus) { if (narrow.matches) setPanel(false); selectRoom(t.dataset.focus, true); return; }
  if (t.hasAttribute('data-close-sel')) { selectRoom(null); return; }
  if (t.id === 'export-csv') exportCSV();
  if (t.id === 'reset') {
    if (!t.classList.contains('armed')) {
      t.classList.add('armed');
      setTimeout(() => t.classList.remove('armed'), 3000);
    } else {
      t.classList.remove('armed');
      state = Object.assign(structuredClone(DEFAULT_STATE), { lang: state.lang });
      save(); syncInputs(); rebuildGeometry(); applyView();
    }
  }
  if (t.id === 'panel-toggle') setPanel(!document.body.classList.contains('panel-open'));
});

function applyPreset(name) {
  const v = state.view;
  if (name === 'stack') { Object.assign(v, { exploded: true, ext: true, roof: false, ceil: false, labels: true, terrain: false }); v.levels = { B: true, G: true, F: true }; flyTo(VIEWS.iso.pos, VIEWS.iso.tgt); }
  if (name === 'house') { Object.assign(v, { exploded: false, ext: true, roof: true, ceil: false, labels: false, terrain: true }); v.levels = { B: true, G: true, F: true }; flyTo([24, 13, -20], [0, 4, 0]); }
  for (const lv of ['B', 'G', 'F']) if (name === 'only' + lv) {
    Object.assign(v, { exploded: false, ext: true, roof: false, ceil: false, terrain: false });
    v.levels = { B: lv === 'B', G: lv === 'G', F: lv === 'F' };
    const y = { B: 1.5, G: 4, F: 7.5 }[lv];
    flyTo([8, y + 16, -10], [1, y, 0]);
  }
  save(); applyView();
}

function syncInputs() {
  document.querySelectorAll('[data-rate]').forEach(i => { i.value = state.rates[i.dataset.rate]; });
  document.querySelectorAll('[data-param]').forEach(i => { i.value = state[i.dataset.param]; });
  document.querySelectorAll('[data-height]').forEach(i => { i.value = state.heights[i.dataset.height]; });
}

function rebuildGeometry() {
  // 높이가 바뀌면 메시 재생성
  for (const g of Object.values(levelGroups)) {
    g.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    [...g.children].forEach(c => g.remove(c));
  }
  [...layers.labels, ...layers.faceLabels].forEach(l => l.element.remove());
  paintables.length = 0; roomObjs.clear();
  Object.keys(layers).forEach(k => { layers[k] = []; });
  HM = G.makeHeights(state.heights);
  buildRooms(); buildStairs(); buildExterior();
  applyView(); renderAll();
}

function exportCSV() {
  const T = totals(C), x = state.extras, R = state.rates;
  const rows = [[tr('구분', 'Group'), tr('항목', 'Item'), tr('수량', 'Qty'), tr('단위', 'Unit'), tr('단가', 'Rate'), tr('금액', 'Amount')]];
  const add = (grp, name, qty, unit, rate) => rows.push([grp, name, unit === 'm²' ? qty.toFixed(2) : qty, unit, rate, (qty * rate).toFixed(0)]);
  const INT = tr('내부', 'Interior'), EXT = tr('외부', 'Exterior'), DOOR = tr('문', 'Doors'), REF = tr('외부(참고·미도장)', 'Exterior (reference, no paint)');
  C.rooms.forEach(a => {
    add(INT, `${LEVEL_NAME[a.p.room.level]} ${rn(a.p.room)} — ${tr('벽', 'walls')}`, a.walls, 'm²', R.wall);
    add(INT, `${LEVEL_NAME[a.p.room.level]} ${rn(a.p.room)} — ${tr('천장', 'ceiling')}`, a.ceil, 'm²', R.ceil);
  });
  FACE_KEYS.forEach(k => add(EXT, `${tr('1F 클래딩', '1F cladding')} ${FACE_UI[k][0]}`, x.clad ? C.clad[k] : 0, 'm²', R.clad));
  add(EXT, tr('1F 발코니 날개벽·기둥벽', '1F balcony wing wall & pier'), x.wing ? C.wing : 0, 'm²', R.clad);
  add(EXT, tr('이브스 메인 지붕', 'Eaves — main roof'), x.eavesMain ? C.eavesMain : 0, 'm²', R.eaves);
  add(EXT, tr('이브스 하부 지붕/Verandah', 'Eaves — lower roof / verandah'), x.eavesLower ? C.eavesLower : 0, 'm²', R.eaves);
  add(EXT, tr('발코니 하부 소핏', 'Balcony underside soffit'), x.balcony ? C.balcony : 0, 'm²', R.eaves);
  add(EXT, tr('1F 돌출부 하부 소핏', '1F overhang underside soffit'), x.soffit ? C.soffit : 0, 'm²', R.eaves);
  add(DOOR, tr('실내 문짝', 'Internal doors'), x.doors ? C.intDoors.length : 0, tr('개', 'ea'), R.door);
  add(DOOR, tr('현관문 D4', 'Entry door D4'), x.entry ? C.entryDoors.length : 0, tr('개', 'ea'), R.entry);
  for (const [lv, name] of [['G', tr('GF 렌더', 'GF render')], ['B', tr('Garage 렌더·석재', 'Garage render/stone')]])
    FACE_KEYS.forEach(k => add(REF, `${name} ${FACE_UI[k][0]}`, C.faces[lv][k].net, 'm²', 0));
  rows.push([tr('합계', 'Total'), tr(`도장 면적 ${T.area.toFixed(1)} m² / 페인트 약 ${T.litres.toFixed(0)} L (${state.coats}회, ${state.coverage} m²/L)`,
    `Paint area ${T.area.toFixed(1)} m² / approx. ${T.litres.toFixed(0)} L paint (${state.coats} coats, ${state.coverage} m²/L)`), '', '', '', T.cost.toFixed(0)]);
  // 엑셀·구글시트에 바로 붙여넣을 수 있는 탭 구분 표
  const tsv = rows.map(r => r.map(c => String(c).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
  const boxEl = document.getElementById('copy-box'), ta = document.getElementById('copy-text'), msg = document.getElementById('copy-msg');
  ta.value = tsv;
  boxEl.hidden = false;
  const fallback = () => { msg.textContent = tr('자동 복사가 막혀 있어요. 아래 내용이 선택돼 있으니 Ctrl+C로 복사하세요.', 'Automatic copy is blocked. The text below is selected — press Ctrl+C to copy.'); ta.focus(); ta.select(); };
  try {
    navigator.clipboard.writeText(tsv).then(() => { msg.textContent = tr('복사했어요. 엑셀이나 구글 시트에 붙여넣으면 열이 나뉩니다.', 'Copied. Paste into Excel or Google Sheets and it splits into columns.'); }, fallback);
  } catch { fallback(); }
}

// ─────────────────────────── 루프 ───────────────────────────
function resize() {
  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  renderer.setSize(w, h); labelRenderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewEl);

resize();
camera.position.set(...VIEWS.iso.pos.map((v, i) => VIEWS.iso.tgt[i] + (v - VIEWS.iso.tgt[i]) * fitK()));
controls.target.set(...VIEWS.iso.tgt);
function tick() {
  requestAnimationFrame(tick);
  for (const lv of ['G', 'F']) {
    const g = levelGroups[lv];
    g.position.y += reduceMotion ? levelTarget[lv] - g.position.y : (levelTarget[lv] - g.position.y) * 0.12;
  }
  if (camAnim) {
    camAnim.k = reduceMotion ? 1 : Math.min(1, (performance.now() - camAnim.start) / 700);
    const t = 1 - Math.pow(1 - camAnim.k, 3);
    camera.position.lerpVectors(camAnim.p0, camAnim.p1, t);
    controls.target.lerpVectors(camAnim.t0, camAnim.t1, t);
    if (camAnim.k >= 1) camAnim = null;
  }
  controls.update();
  // 외벽 면 라벨은 카메라가 그 면 쪽에 있을 때만 보인다 (건물 뒤쪽 라벨이 비쳐 보이지 않게)
  for (const l of layers.faceLabels) l.visible = l.userData.on && (camera.position.x - l.position.x) * l.userData.n[0] + (camera.position.z - l.position.z) * l.userData.n[1] > 0;
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
syncInputs();
applyLang();
applyView();
renderAll();
resize();
tick();
window.__app = { state, C: () => C, totals: () => totals(C) };
