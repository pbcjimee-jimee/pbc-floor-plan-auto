// 수량 자가 점검: node check.mjs  (외벽 4면·층별 수량 출력 + 기본 검증)
import assert from 'node:assert';
import * as D from './data.js';
import * as G from './geometry.js';

const HM = G.makeHeights(D.HEIGHT_DEFAULTS);
const preps = D.ROOMS.map(G.prepRoom);
const faces = {};
for (const lv of ['B', 'G', 'F']) {
  const O = D.OUTLINES[lv];
  faces[lv] = { '+x': { gross: 0, ded: 0, ops: [] }, '-x': { gross: 0, ded: 0, ops: [] }, '-z': { gross: 0, ded: 0, ops: [] }, '+z': { gross: 0, ded: 0, ops: [] } };
  for (const e of G.edgesOf(O.pts)) {
    const f = faces[lv][G.faceKey(e.n)], a = G.edgeFaceArea(lv, e, O.t, HM, preps);
    f.gross += a.gross; f.ded += a.ded; f.ops.push(...a.ops.map(o => o.id));
  }
}
for (const lv of ['F', 'G', 'B']) {
  console.log('##', lv);
  for (const [k, f] of Object.entries(faces[lv])) console.log(D.FACES[k].padEnd(20), 'gross', f.gross.toFixed(2), 'ded', f.ded.toFixed(2), 'net', (f.gross - f.ded).toFixed(2), f.ops.join(' '));
  console.log('  합계 net', Object.values(faces[lv]).reduce((s, f) => s + f.gross - f.ded, 0).toFixed(2));
}
const allOps = lv => Object.values(faces[lv]).flatMap(f => f.ops).sort();
// 1F 창 13개(W201~W213)가 정확히 한 번씩 외벽에 잡혀야 한다
assert.deepStrictEqual(allOps('F'), Array.from({ length: 13 }, (_, i) => 'W' + (201 + i)));
// GF 창 13개 + 현관문
assert.deepStrictEqual(allOps('G'), ['D4', ...Array.from({ length: 13 }, (_, i) => 'W' + (101 + i))].sort());
assert.deepStrictEqual(allOps('B'), ['D5']);
// 조각 길이 합 = 외곽선 둘레
for (const lv of ['B', 'G', 'F']) for (const e of G.edgesOf(D.OUTLINES[lv].pts)) {
  const L = G.extPieces(lv, e, D.OUTLINES[lv].t, HM, preps).reduce((s, p) => s + p.s1 - p.s0, 0);
  assert.ok(Math.abs(L - e.L) < 1, 'piece length ' + lv);
}
// 발코니에 면한 1F 벽은 발코니 바닥(12.15)부터, 북측 Master 벽은 하부 지붕 위부터
const pcsAt = (x, z0, z1) => G.extPieces('F', G.edgesOf(D.OUTLINES.F.pts).find(e => e.A[0] === x && e.B[0] === x && Math.min(e.A[1], e.B[1]) === z0 && Math.max(e.A[1], e.B[1]) === z1), 100, HM, preps);
assert.deepStrictEqual(pcsAt(13856, 8170, 12349).map(p => p.bottom), ['c:12.15']);
assert.deepStrictEqual(pcsAt(2798, 0, 4809).map(p => p.bottom), ['low']);
assert.deepStrictEqual(pcsAt(10427, 2400, 4559).map(p => p.bottom), ['c:11.8']);
// 지형: 도면 표기 레벨과 맞는지, 건물 주변에서 바닥보다 높지 않은지
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);
near(G.groundRL(7600, 14200), 8.1, 0.1);   // 서측 통로 RL 8.10
near(G.groundRL(18600, 5400), 7.1, 0.1);   // 포치 계단 아래 보도 RL 7.10
near(G.groundRL(0, -1000), 9.75, 0.05);    // 후면 동측
for (const [x, z] of D.SITE.cut) assert.ok(G.groundRL(x, z) <= 10.0, 'ground too high at ' + x + ',' + z);
for (const [x, z] of D.PORCH.pts) assert.ok(G.groundRL(x, z) <= D.PORCH.rl, 'porch below ground');
for (const [x, z] of D.VERANDAH.pts) assert.ok(G.groundRL(x, z) <= D.VERANDAH.rl, 'verandah below ground');
// 다운파이프 길이 합(m): 거터 하단 → 하단 RL
const roofTop = { main: X => HM.ceilRL(X) + 0.28, lower: X => HM.lowRL(X) };
const dpLen = D.DOWNPIPES.reduce((s, d) => s + (roofTop[d.roof](d.gx) - 0.17) - (d.bot ?? G.groundRL(d.x, d.z)) + Math.abs(d.gx - d.x) / 1000, 0);
console.log('다운파이프', D.DOWNPIPES.length, '개, 총', dpLen.toFixed(1), 'm');
console.log('검증 통과');
