// 뷰어 빌드 점검: node viewer/check-build.cjs
// 1) 시험 집·Bellara 모델을 생성기로 만들고 각각 단일 HTML로 빌드한다(out/sample.html, out/bellara.html).
// 2) 시험 집 HTML에서 모델 JSON을 뺀 나머지에 Bellara 고정값이 없어야 한다.
// 3) 두 HTML의 스크립트는 같아야 하고(모델과 무관), 문법 오류가 없어야 하며, Bellara 고정값이 없어야 한다.
// 4) 뷰어 코드가 읽는 meta 필드가 두 모델에 모두 있고 모양이 맞아야 한다.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'out');
const BANNED = ['Bellara', 'Narrabeen', 'CC-', 'ISSUE 03'];
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

function model(house, name) {
  const file = path.join(out, name);
  execFileSync(process.env.PYTHON || 'python', ['-m', 'fpgen', path.join(root, house), '-o', file],
    { cwd: path.join(root, 'generator'), env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, stdio: 'pipe' });
  return file;
}
function build(modelFile, html) {
  execFileSync(process.execPath, [path.join(__dirname, 'build.cjs'), modelFile, path.join(out, html)], { stdio: 'pipe' });
  return fs.readFileSync(path.join(out, html), 'utf8');
}
const MODEL_RE = /<script type="application\/json" id="fpa-model">([\s\S]*?)<\/script>/;
const SCRIPT_RE = /<script>([\s\S]*)<\/script><\/body>/;

fs.mkdirSync(out, { recursive: true });
const builds = {
  sample: build(model('houses/sample-plan-only/house.json', 'sample-model.json'), 'sample.html'),
  bellara: build(model('houses/bellara/house.json', 'bellara-model.json'), 'bellara.html'),
};

// 뷰어 코드에서 읽는 meta 필드 이름(meta.x, has.x)
const source = ['app.js', 'quote.js', 'build.cjs'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const metaKeys = [...new Set([...source.matchAll(/\bmeta\.(\w+)/g)].map(m => m[1]))];
const hasKeys = [...new Set([...source.matchAll(/\bhas\.(\w+)/g)].map(m => m[1]))];
check(metaKeys.length > 10, `meta 필드를 거의 못 찾음: ${metaKeys}`);

const scripts = {};
for (const [name, html] of Object.entries(builds)) {
  const json = html.match(MODEL_RE), script = html.match(SCRIPT_RE);
  check(json && script, `${name}: 모델 JSON 또는 스크립트 블록이 없음`);
  if (!json || !script) continue;
  scripts[name] = script[1];
  try { new vm.Script(script[1], { filename: name + '.html' }); } catch (e) { check(false, `${name}: 스크립트 문법 오류 ${e.message}`); }
  const M = JSON.parse(json[1]);
  const meta = M.meta || {};
  for (const k of metaKeys) check(k in meta, `${name}: meta.${k} 없음`);
  for (const k of hasKeys) check(typeof meta.has?.[k] === 'boolean', `${name}: meta.has.${k}가 참/거짓이 아님`);
  const n = M.levels.length;
  check(Array.isArray(meta.levels) && meta.levels.length === n, `${name}: meta.levels 길이 ${meta.levels?.length} != 층 수 ${n}`);
  check(meta.levels.every(l => l.ko && l.en), `${name}: 층 이름에 ko/en이 빠짐`);
  check(Array.isArray(meta.levelTags) && meta.levelTags.length === n && meta.levelTags.every(p => p.length === 3 && p.every(Number.isFinite)),
    `${name}: meta.levelTags는 층마다 [x, y, z]여야 함`);
  check(meta.roomTags.every(t => Number.isInteger(t.l) && t.l < n && t.id in M.levels[t.l] && t.at?.length === 3 && (t.ko || t.en)),
    `${name}: meta.roomTags 항목 모양이 틀림`);
  check(['N', 'S', 'E', 'W'].every(d => Object.values(meta.facing).includes(d)), `${name}: meta.facing에 방위 4개가 없음`);
  check(Array.isArray(meta.scaledOpenings), `${name}: meta.scaledOpenings가 목록이 아님`);
  check(meta.sheets && typeof meta.sheets === 'object' && meta.notes && typeof meta.notes === 'object', `${name}: meta.sheets/notes가 객체가 아님`);
  check(html.includes('<h1>' + meta.title.replace(/&/g, '&amp;') + '</h1>'), `${name}: 제목이 h1에 없음`);
}

// 시험 집 HTML(모델 JSON 제외)과 스크립트에 Bellara 고정값이 없어야 한다.
const sampleRest = builds.sample.replace(MODEL_RE, '');
for (const word of BANNED) {
  check(!sampleRest.includes(word), `sample.html(모델 JSON 제외)에 "${word}"가 남아 있음`);
  check(!(scripts.bellara || '').includes(word), `빌드한 스크립트에 "${word}"가 남아 있음`);
}
check(scripts.sample === scripts.bellara, '두 빌드의 스크립트가 다름(스크립트가 모델에 따라 바뀌면 안 됨)');

if (failures.length) {
  console.error('실패 ' + failures.length + '건\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log(`통과: out/sample.html, out/bellara.html (meta 필드 ${metaKeys.length}개: ${metaKeys.join(', ')})`);
