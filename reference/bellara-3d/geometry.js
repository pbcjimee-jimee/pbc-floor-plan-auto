// 순수 기하 계산 — 3D와 견적이 같은 함수를 공유한다 (단위: mm, RL은 m)
import { SCHEDULE, CLAD, BALCONY, ROOFS, OUTLINES, SITE } from './data.js';

export const CX = 9000, CZ = 6200, BASE_RL = 6.0;

export function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

export function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(pts) {
  let x = 0, z = 0;
  pts.forEach(p => { x += p[0]; z += p[1]; });
  x /= pts.length; z /= pts.length;
  if (pointInPoly(x, z, pts)) return [x, z];
  // L자형 등: 가장 큰 사각 영역 근처의 내부 점 탐색
  let best = pts[0], bd = -1;
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const px = x0 + (x1 - x0) * i / 12, pz = z0 + (z1 - z0) * j / 12;
    if (!pointInPoly(px, pz, pts)) continue;
    let d = Infinity;
    for (let k = 0; k < pts.length; k++) d = Math.min(d, segDist(px, pz, pts[k], pts[(k + 1) % pts.length]));
    if (d > bd) { bd = d; best = [px, pz]; }
  }
  return best;
}

function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L2 = dx * dx + dz * dz || 1;
  let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz));
}

// 각 변: 시작점, 방향, 길이, 바깥쪽 법선
export function edgesOf(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const A = pts[i], B = pts[(i + 1) % pts.length];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    let n = [d[1], -d[0]];
    const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
    if (pointInPoly(mx + n[0] * 5, mz + n[1] * 5, pts)) n = [-n[0], -n[1]];
    out.push({ A, B, L, d, n, i });
  }
  return out;
}

export function faceKey(n) {
  if (Math.abs(n[0]) > Math.abs(n[1])) return n[0] > 0 ? '+x' : '-x';
  return n[1] > 0 ? '+z' : '-z';
}

// 개구부를 방 변에 매칭: {edge, a, b} (a,b = 변 시작점에서 거리 mm)
export function matchOp(op, edges) {
  for (const e of edges) {
    const vertical = Math.abs(e.d[0]) < 1e-6; // X 고정
    if (op.x !== undefined && vertical && Math.abs(e.A[0] - op.x) < 6) {
      const [z0, z1] = op.z, lo = Math.min(e.A[1], e.B[1]) - 6, hi = Math.max(e.A[1], e.B[1]) + 6;
      if (z0 >= lo && z1 <= hi) {
        const a = Math.abs(z0 - e.A[1]), b = Math.abs(z1 - e.A[1]);
        return { edge: e, a: Math.min(a, b), b: Math.max(a, b) };
      }
    }
    if (op.z !== undefined && !vertical && Math.abs(e.A[1] - op.z) < 6) {
      const [x0, x1] = op.x, lo = Math.min(e.A[0], e.B[0]) - 6, hi = Math.max(e.A[0], e.B[0]) + 6;
      if (x0 >= lo && x1 <= hi) {
        const a = Math.abs(x0 - e.A[0]), b = Math.abs(x1 - e.A[0]);
        return { edge: e, a: Math.min(a, b), b: Math.max(a, b) };
      }
    }
  }
  return null;
}

// 높이 모델
export function makeHeights(H) {
  const ceilRL = X => 12.3 + H.ffEastH / 1000 + H.ffSlope * (13.782 - X / 1000); // 1F 경사천장 RL
  const lowRL = X => 13.28 + 0.11 * X / 1000; // 하부 지붕 상단 RL (단면 BB/AA)
  const roomH = (room, X) => { // m
    const c = room.ceil;
    if (c === 'garage') return H.garage / 1000;
    if (c === 'gfFront') return H.gfFront / 1000;
    if (c === 'gfRear') return H.gfRear / 1000;
    if (c === 'raked') return ceilRL(X) - room.floor;
    if (c && c.fixed) return c.fixed / 1000;
    return 2.7;
  };
  return { ceilRL, lowRL, roomH, slope: H.ffSlope };
}

// 방 하나의 준비 데이터 (변·개구부)
export function prepRoom(room) {
  const edges = edgesOf(room.poly);
  const ops = [];
  for (const op of room.ops || []) {
    const m = matchOp(op, edges);
    if (!m) { console.warn('개구부 매칭 실패', room.id, op); continue; }
    const sch = SCHEDULE[op.id] || SCHEDULE.OPEN;
    ops.push({ ...op, ...m, sch, full: op.id === 'OPEN', w: m.b - m.a });
  }
  return { room, edges, ops, area: Math.abs(polyArea(room.poly)) / 1e6 };
}

// 방 면적 계산
export function roomQuantities(prep, HM) {
  const { room, edges, ops } = prep;
  const f = room.wallFactor ?? 1;
  let gross = 0;
  const hAt = (e, s) => HM.roomH(room, e.A[0] + e.d[0] * s);
  for (const e of edges) gross += (e.L / 1000) * (hAt(e, 0) + hAt(e, e.L)) / 2;
  let ded = 0;
  const opRows = [];
  for (const op of ops) {
    const hc = hAt(op.edge, (op.a + op.b) / 2);
    const w = op.w / 1000;
    let a;
    if (op.full) a = w * hc;
    else a = w * Math.max(0, Math.min(op.sch.h / 1000, hc - op.sch.sill / 1000));
    ded += a;
    opRows.push({ id: op.id, w, h: op.full ? hc : op.sch.h / 1000, area: a });
  }
  const walls = Math.max(0, (gross - ded) * f);
  const rak = room.ceil === 'raked' ? Math.sqrt(1 + HM.slope * HM.slope) : 1;
  const ceiling = room.noCeiling ? 0 : Math.max(0, prep.area * rak - (room.skylight || 0) * 0.84);
  const hs = edges.flatMap(e => [hAt(e, 0), hAt(e, e.L)]);
  return {
    gross: gross * f, ded: ded * f, walls, ceiling, floorArea: prep.area,
    hMin: Math.min(...hs), hMax: Math.max(...hs), ops: opRows,
    perimeter: edges.reduce((s, e) => s + e.L, 0) / 1000,
  };
}

// 1F 클래딩 하단 RL (입면도 AC/CW 경계)
export const cladBottom = X => (X < CLAD.rearX ? CLAD.rearBottom : CLAD.frontBottom);

// 외벽 조각: 변을 100mm 간격 샘플링해 하단/상단 조건이 같은 구간으로 나눈다
// 키: 'c:RL'(고정), 'roof'(메인 지붕 하부), 'low'(하부 지붕 상면), 'lowU'(하부 지붕 하부)
export function extPieces(levelId, e, t, HM, preps) {
  const rooms = preps.filter(p => p.room.level === levelId);
  const F = OUTLINES.F.pts;
  const step = 100, n = Math.max(1, Math.round(e.L / step));
  const samples = [];
  for (let k = 0; k <= n; k++) {
    const s = (e.L * k) / n, sc = Math.min(Math.max(s, 10), e.L - 10); // 판정은 모서리에서 10mm 안쪽
    const X = e.A[0] + e.d[0] * sc, Z = e.A[1] + e.d[1] * sc;
    let bottom, top;
    if (levelId === 'B') { bottom = 'c:6'; top = 'c:8.85'; }
    else if (levelId === 'F') {
      // 바깥쪽이 발코니면 발코니 바닥부터, 하부 지붕(GF 위)이 붙으면 지붕 상면부터, 그 외는 AC/CW 경계부터
      const ox = X + e.n[0] * 300, oz = Z + e.n[1] * 300;
      bottom = pointInPoly(ox, oz, BALCONY.pts) ? 'c:' + BALCONY.rl
        : (pointInPoly(ox, oz, OUTLINES.G.pts) || pointInPoly(ox, oz, ROOFS.lower.pts)) ? 'low' : 'c:' + cladBottom(X);
      top = 'roof';
    } else {
      const r = rooms.find(p => pointInPoly(X - e.n[0] * (t + 220), Z - e.n[1] * (t + 220), p.room.poly));
      bottom = r ? 'c:' + (r.room.extFloor ?? r.room.floor) : null; // extFloor: 계단실처럼 방 바닥보다 외벽이 더 내려가는 경우
      const px = X - e.n[0] * 60, pz = Z - e.n[1] * 60;
      top = pointInPoly(px, pz, F) ? 'c:' + cladBottom(X) : X < 6909 ? 'lowU' : 'c:12.3';
    }
    samples.push({ s, bottom, top });
  }
  // 방을 못 찾은 샘플(벽 교차부)은 가장 가까운 확정값으로 채움
  const known = samples.filter(x => x.bottom !== null);
  for (const sm of samples) {
    if (sm.bottom === null) {
      let best = null, bd = Infinity;
      for (const k of known) { const d = Math.abs(k.s - sm.s); if (d < bd) { bd = d; best = k; } }
      sm.bottom = best ? best.bottom : 'c:9';
    }
    sm.key = sm.bottom + '|' + sm.top;
  }
  const pieces = [];
  let cur = null;
  for (let k = 0; k < samples.length; k++) {
    const sm = samples[k];
    if (!cur || cur.key !== sm.key) {
      if (cur) cur.s1 = (samples[k - 1].s + sm.s) / 2;
      cur = { key: sm.key, s0: cur ? cur.s1 : 0, bottom: sm.bottom, top: sm.top };
      pieces.push(cur);
    }
  }
  cur.s1 = e.L;
  const fnOf = k => k === 'roof' ? (X => HM.ceilRL(X) + 0.03) : k === 'low' ? (X => HM.lowRL(X))
    : k === 'lowU' ? (X => HM.lowRL(X) - 0.2) : (() => parseFloat(k.slice(2)));
  for (const p of pieces) { p.topFn = fnOf(p.top); p.botFn = fnOf(p.bottom); }
  return pieces;
}

// 외벽 한 변의 면적 (m²): 총면적·개구부 공제
export function edgeFaceArea(levelId, e, t, HM, preps) {
  let gross = 0, ded = 0;
  const X = s => e.A[0] + e.d[0] * s;
  for (const pc of extPieces(levelId, e, t, HM, preps)) {
    const h = (pc.topFn(X(pc.s0)) + pc.topFn(X(pc.s1)) - pc.botFn(X(pc.s0)) - pc.botFn(X(pc.s1))) / 2;
    gross += ((pc.s1 - pc.s0) / 1000) * Math.max(0, h);
  }
  const ops = extOpenings(levelId, e, t, preps);
  for (const o of ops) ded += ((o.b - o.a) / 1000) * (o.headRL - o.sillRL);
  return { gross, ded, ops };
}

// 외벽에 있는 창·외부문 (방 개구부 중 외벽선과 평행·근접한 것)
export function extOpenings(levelId, e, t, preps) {
  const res = [];
  const seen = new Set();
  for (const p of preps) {
    if (p.room.level !== levelId) continue;
    for (const op of p.ops) {
      if (op.full) continue;
      const oe = op.edge;
      if (Math.abs(oe.d[0] * e.d[1] - oe.d[1] * e.d[0]) > 1e-6) continue; // 평행
      // 선 사이 거리
      const dist = Math.abs((oe.A[0] - e.A[0]) * e.n[0] + (oe.A[1] - e.A[1]) * e.n[1]);
      if (dist > t + 130) continue; // W107 쪽 벽은 360mm로 두꺼움
      const P0 = [oe.A[0] + oe.d[0] * op.a, oe.A[1] + oe.d[1] * op.a];
      const P1 = [oe.A[0] + oe.d[0] * op.b, oe.A[1] + oe.d[1] * op.b];
      let a = (P0[0] - e.A[0]) * e.d[0] + (P0[1] - e.A[1]) * e.d[1];
      let b = (P1[0] - e.A[0]) * e.d[0] + (P1[1] - e.A[1]) * e.d[1];
      if (a > b) [a, b] = [b, a];
      if (b < -5 || a > e.L + 5) continue;
      const key = op.id + Math.round(a / 50);
      if (seen.has(key)) continue;
      seen.add(key);
      const sill = p.room.floor + op.sch.sill / 1000;
      res.push({ id: op.id, a: Math.max(0, a), b: Math.min(e.L, b), sillRL: sill, headRL: sill + op.sch.h / 1000, sch: op.sch });
    }
  }
  return res.sort((x, y) => x.a - y.a);
}

// 샘플링 면적 (m²): inPolys 안이면서 outPolys 밖
export function sampleArea(inPolys, outPolys, step = 50) {
  const all = inPolys.flat();
  const xs = all.map(p => p[0]), zs = all.map(p => p[1]);
  let c = 0;
  for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
    for (let z = Math.min(...zs) + step / 2; z < Math.max(...zs); z += step) {
      if (!inPolys.some(P => pointInPoly(x, z, P))) continue;
      if (outPolys.some(P => pointInPoly(x, z, P))) continue;
      c++;
    }
  return (c * step * step) / 1e6;
}

// 지형 높이 RL(m): 동측·서측 지반선을 Z 방향으로 선형 보간
function profile(pts, X) {
  if (X <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (X <= pts[i][0]) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    return y0 + ((y1 - y0) * (X - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}
export function groundRL(X, Z) {
  const t = Math.min(1, Math.max(0, (Z - SITE.zEast) / (SITE.zWest - SITE.zEast)));
  return profile(SITE.east, X) * (1 - t) + profile(SITE.west, X) * t;
}
