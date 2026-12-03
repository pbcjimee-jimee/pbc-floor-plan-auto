// 뷰어 빌드 점검: node viewer/check-build.cjs
// 1) 시험 집·Bellara 모델을 생성기로 만들고 각각 단일 HTML로 빌드한다(out/sample.html, out/bellara.html).
// 2) 시험 집 HTML에서 모델 JSON을 뺀 나머지에 Bellara 고정값이 없어야 한다.
// 3) 두 HTML의 스크립트는 같아야 하고(모델과 무관), 문법 오류가 없어야 하며, Bellara 고정값이 없어야 한다.
// 4) 뷰어 코드가 읽는 meta 필드가 두 모델에 모두 있고 모양이 맞아야 한다.
// 5) mount가 채우는 본문(template.html)에 제목 h1이 들어가고 빈 {{자리}}가 남지 않아야 한다.
// 6) 앱용 빌드(build-embed.cjs → public/viewer/)가 mount를 내보내는 ESM이고, CSS 규칙이 모두 .fpa-viewer 아래로 좁혀져 있어야 한다.
// 7) 빌드 산출물에 API 키 모양의 글자가 없어야 한다.
//    또 도장 범위의 새 분류 이름표(페이샤·Fascia 등, viewer/scope.js)가 두 빌드에 들어 있어야 한다.
// 8) 표시 모델 글자에 HTML·스크립트를 넣은 모델(out/xss-model.json → out/xss.html)에서 그 글자가 HTML로 해석되지 않아야 한다.
//    정적 검사(템플릿·<head>)는 늘 하고, gstack browse가 있으면 브라우저에서 모든 탭·층·모드·언어를 돌며 실행 검사도 한다
//    (FPA_BROWSE=<browse 실행 파일>로 바꿀 수 있고, FPA_BROWSE=0이면 건너뛴다).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');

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

(async () => {
const { fillTemplate, esc } = await import(pathToFileURL(path.join(__dirname, 'template.mjs')).href);
const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
fs.mkdirSync(out, { recursive: true });
const builds = {
  sample: build(model('houses/sample-plan-only/house.json', 'sample-model.json'), 'sample.html'),
  bellara: build(model('houses/bellara/house.json', 'bellara-model.json'), 'bellara.html'),
};

// 뷰어 코드에서 읽는 meta 필드 이름(meta.x, has.x)
const source = ['app.js', 'quote.js', 'build.cjs', 'template.mjs'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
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
  const body = fillTemplate(template, meta);
  check(body.includes('<h1>' + esc(meta.title) + '</h1>'), `${name}: mount가 채운 본문의 h1에 제목이 없음`);
  check(html.includes('<title>' + esc(meta.title) + ' · PBC - Floor Plan Auto</title>'), `${name}: <title>에 제목이 없음`);
  check(!/\{\{\w+\}\}/.test(body) && !/\{\{\w+\}\}/.test(html.replace(SCRIPT_RE, '')), `${name}: 채우지 않은 {{자리}}가 남아 있음`);
  check(/<button id="labelToggle"/.test(body) && /<button id="measureToggle"/.test(body), `${name}: 무대 아래에 방 이름표 버튼(#labelToggle)과 도장면 버튼이 없음`);
  check(html.includes('<div id="fpa-root"></div>') && script[1].includes('document.getElementById("fpa-root")'), `${name}: #fpa-root에 mount하는 호출이 없음`);
}

// 시험 집 HTML(모델 JSON 제외)과 스크립트에 Bellara 고정값이 없어야 한다.
const sampleRest = builds.sample.replace(MODEL_RE, '');
for (const word of BANNED) {
  check(!sampleRest.includes(word), `sample.html(모델 JSON 제외)에 "${word}"가 남아 있음`);
  check(!(scripts.bellara || '').includes(word), `빌드한 스크립트에 "${word}"가 남아 있음`);
}
check(scripts.sample === scripts.bellara, '두 빌드의 스크립트가 다름(스크립트가 모델에 따라 바뀌면 안 됨)');

// 앱용 빌드
const embedDir = path.join(root, 'public', 'viewer');
execFileSync(process.execPath, [path.join(__dirname, 'build-embed.cjs')], { stdio: 'pipe' });
const embedJs = fs.readFileSync(path.join(embedDir, 'viewer.js'), 'utf8');
const embedCss = fs.readFileSync(path.join(embedDir, 'viewer.css'), 'utf8');
try { esbuild.transformSync(embedJs, { format: 'esm', loader: 'js' }); } catch (e) { check(false, `viewer.js: ESM 문법 오류 ${e.message.slice(0, 200)}`); }
check(/export\s*\{[^}]*\bmount\b[^}]*\}\s*;?\s*$/.test(embedJs), 'viewer.js: mount를 내보내지 않음');
check(!/fpa-model/.test(embedJs), 'viewer.js: 단일 HTML용 모델 읽기(fpa-model)가 들어 있음');
for (const word of BANNED) check(!embedJs.includes(word), `viewer.js에 "${word}"가 남아 있음`);
const selectors = [];
(function walk(css) {
  for (let i = 0; i < css.length;) {
    const open = css.indexOf('{', i); if (open < 0) break;
    const head = css.slice(i, open).trim();
    let depth = 1, j = open + 1; while (depth && j < css.length) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    if (head.startsWith('@media')) walk(css.slice(open + 1, j - 1)); else selectors.push(...head.split(','));
    i = j;
  }
})(embedCss);
const styleRules = (fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8').match(/\{/g) || []).length;
check(selectors.length > 100, `viewer.css: 선택자를 거의 못 찾음(${selectors.length})`);
check(selectors.every(s => /^\.fpa-viewer(\s|$)/.test(s.trim())), 'viewer.css: .fpa-viewer 밖에 걸리는 선택자 ' + selectors.filter(s => !/^\.fpa-viewer(\s|$)/.test(s.trim())).slice(0, 5).join(' | '));
check((embedCss.match(/\{/g) || []).length === styleRules - 1, `viewer.css 규칙 수(${(embedCss.match(/\{/g) || []).length})가 style.css(${styleRules})에서 body{margin:0} 하나를 뺀 것과 다름`);

// 도장 범위의 새 분류 이름표가 두 빌드에 들어 있어야 한다(viewer/scope.js). esbuild는 한글을 \uXXXX로 바꿔 넣으므로 두 모양을 모두 본다.
const asciiEsc = s => s.replace(/[^\x00-\x7f]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
for (const label of ['페이샤', 'Fascia', '거터', 'Gutter', '다운파이프', 'Downpipes', '걸레받이', 'Skirting', '외벽 렌더', '외벽 벽돌', 'Brick', '아키트레이브 실내', '외부 목부', '도면에서 찾지 못함', 'not found on drawings'])
  for (const [name, text] of [['단일 HTML 스크립트', scripts.bellara || ''], ['viewer.js', embedJs]])
    check(text.includes(label) || text.includes(asciiEsc(label)), `${name}: 새 분류 이름표 "${label}"가 없음`);

// 외부 도면이 없는 집의 외벽 재료 줄(lib/houses/ledger.ts와 같은 규칙): 뷰어는 장부 줄을 scope.js paintRows 한 곳으로만 읽고,
// 외부 도면이 없는 시험 집에서는 clad·render·brick 생성기 줄이 빠져 그 외벽 면에 도장 분류가 붙지 않는다. Bellara(외부 도면 있음)는 줄이 그대로다.
{
  // viewer/package.json에 type:module이 없어 .js ESM을 바로 가져오면 node가 경고한다. 글자 그대로 data: 모듈로 가져온다(scope.js는 import가 없다).
  const sc = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(__dirname, 'scope.js'))).toString('base64'));
  for (const f of ['app.js', 'quote.js']) check(!/\bM\.rows\b/.test(fs.readFileSync(path.join(__dirname, f), 'utf8')), `${f}: 장부 줄을 paintRows(RW)를 거치지 않고 M.rows로 읽음`);
  check(/const RW=paintRows\(M\)/.test(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8')), 'app.js: RW=paintRows(M)가 없음');
  const sm = JSON.parse(fs.readFileSync(path.join(out, 'sample-model.json'), 'utf8'));
  const bm = JSON.parse(fs.readFileSync(path.join(out, 'bellara-model.json'), 'utf8'));
  const wall = r => sc.EXT_WALL.includes(r.c);
  check(sm.meta.has.exterior === false && sm.rows.some(wall), '시험 집: 외부 도면이 없고 생성기 외벽 줄이 있어야 이 검사가 뜻이 있음');
  check(!sc.paintRows(sm).some(wall), '시험 집(외부 도면 없음): paintRows에 외벽 재료 줄이 남음');
  check(sc.paintRows(sm).length === sm.rows.filter(r => !wall(r)).length, '시험 집: paintRows의 줄 수가 외벽 재료 줄만 뺀 수와 다름');
  const ix = sc.rowIndex(sc.paintRows(sm));
  const painted = Object.keys(sm.faces).map(k => k.split('|')).filter(([l, grp, mat, obj]) => sc.faceCats({ l: Number(l), grp, mat, obj }, ix).some(c => sc.EXT_WALL.includes(c)));
  check(!painted.length, '시험 집: 외벽 면에 도장 분류가 붙음 ' + painted.slice(0, 3).map(p => p.join('|')).join(', '));
  check(sc.paintRows(bm) === bm.rows, 'Bellara(외부 도면 있음): paintRows가 줄을 바꿈');
  const bix = sc.rowIndex(bm.rows);
  check(sc.faceCats({ l: 2, grp: 'body', mat: 'clad', obj: 'facN' }, bix)[0] === 'clad', 'Bellara: 클래딩 면이 clad로 읽히지 않음');
}

// API 키 모양의 글자(.env는 열지 않고 산출물만 본다)
const SECRET_RE = /sk-ant-[\w-]{8,}|sk-[A-Za-z0-9]{20,}|ANTHROPIC_API_KEY|SUPABASE_SERVICE_ROLE|service_role/;
for (const [name, text] of [['sample.html', builds.sample], ['bellara.html', builds.bellara], ['viewer.js', embedJs], ['viewer.css', embedCss]])
  check(!SECRET_RE.test(text), `${name}: API 키 모양의 글자가 들어 있음`);

// 8) 저장형 XSS: 모델 글자에 HTML을 넣어도 글자로만 보여야 한다.
const P1 = '<img src=x onerror="window.__xss=1">', P2 = '"><script>window.__xss=1</script>';
const xss = JSON.parse(fs.readFileSync(path.join(out, 'bellara-model.json'), 'utf8'));
const poison = (x, p) => typeof x === 'string' ? x + p : Array.isArray(x) ? x.map(v => poison(v, p))
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, poison(v, p)])) : x;
const bilingual = o => { if (o && typeof o === 'object') { if (o.ko) o.ko += P1; if (o.en) o.en += P2; } };
const xm = xss.meta;
for (const k of ['title', 'locality', 'issued', 'issue', 'issueTag', 'issueShort']) xm[k] = poison(xm[k], k.length % 2 ? P1 : P2);
bilingual(xm.job); xm.notes = poison(xm.notes, P1); xm.sheets = poison(xm.sheets, P2);
xm.levels.forEach(bilingual); xm.roomTags.forEach(bilingual);
for (const id of Object.keys(xss.names)) xss.names[id] = xss.names[id].map((n, i) => n + (i ? P2 : P1));
const firstName = xss.rows.find(r => r.c === 'walls').o; xss.names[firstName] = ['=SUM(1,1)' + P1, '@SUM(1,1)' + P2];
const oldId = Object.keys(xss.opens)[0], newId = oldId + P1;
xss.opens = Object.fromEntries(Object.entries(xss.opens).map(([k, v]) => [k === oldId ? newId : k, v]));
xm.scaledOpenings = xm.scaledOpenings.map(k => k === oldId ? newId : k);
xss.rows.forEach((r, i) => { if (r.o === oldId) r.o = newId; r.dim = (i === 0 ? '-2+3 ' : '') + r.dim + P2; r.ref = (i === 0 ? '+' : '') + r.ref + P1; });
fs.writeFileSync(path.join(out, 'xss-model.json'), JSON.stringify(xss));
const xssHtml = build(path.join(out, 'xss-model.json'), 'xss.html');
const xssBody = fillTemplate(template, xm);
check(!/<img|<script/i.test(xssBody), 'xss: mount가 채운 본문에 모델의 HTML이 그대로 들어감');
check(xssBody.includes('<h1>' + esc(xm.title) + '</h1>'), 'xss: 본문 h1에 이스케이프한 제목이 없음');
check(!/<img|<script>window/i.test(xssHtml.replace(MODEL_RE, '').replace(SCRIPT_RE, '')), 'xss: <head>에 모델의 HTML이 그대로 들어감');

const browse = process.env.FPA_BROWSE ?? path.join(require('node:os').homedir(), '.claude/skills/gstack/browse/dist/browse' + (process.platform === 'win32' ? '.exe' : ''));
let browserNote = '브라우저 실행 검사 건너뜀(gstack browse 없음)';
if (browse !== '0' && fs.existsSync(browse)) {
  const B = (...a) => execFileSync(browse, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }).trim();
  // 브라우저 안에서 돌릴 함수(문자열로 보내므로 안에 // 주석을 쓰지 않는다)
  const probe = async () => {
    const w = ms => new Promise(r => setTimeout(r, ms)), R = document.getElementById('fpa-root'), q = s => R.querySelector(s), all = s => [...R.querySelectorAll(s)];
    const bad = [], seen = new Set();
    const look = where => { if (window.__xss !== undefined) bad.push('__xss@' + where); if (R.querySelector('img,script,iframe,[onerror],[onload]')) bad.push('element@' + where); seen.add(where); };
    localStorage.clear();
    for (const lang of ['ko', 'en']) {
      if ((document.documentElement.lang === 'en') !== (lang === 'en')) { q('#lang').click(); await w(30); }
      for (const tab of [0, 1]) {
        q('#nav').querySelectorAll('button')[tab].click(); await w(30);
        const lv = tab ? '#quoteFilters' : '#levels';
        for (let i = 0; i < all(lv + ' button').length; i++) {
          all(lv + ' button')[i].click(); await w(30);
          if (tab) { all('details').forEach(d => d.open = true); look(lang + tab + i); continue; }
          for (let m = 0; m < all('#modes button').length; m++) {
            all('#modes button')[m].click(); await w(60); look(lang + tab + i + m);
            for (const t of all('.room-tag:not([hidden])')) { t.click(); await w(10); look('tag' + lang + i); }
          }
        }
      }
      for (const b of all('#elevs button')) { b.click(); await w(30); look('elev' + lang); }
    }
    q('#nav').querySelectorAll('button')[1].click(); await w(30); all('#quoteFilters button')[0].click(); await w(30);
    let blob = null; const cu = URL.createObjectURL, ac = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = b => { blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = () => {};
    q('#csv').click(); URL.createObjectURL = cu; HTMLAnchorElement.prototype.click = ac;
    const csv = await blob.text();
    const formula = csv.split('\r\n').flatMap(l => l.slice(1, -1).split('","')).filter(c => /^[=+@\t\r]/.test(c) || /^-(?!\d+(\.\d+)?$)/.test(c));
    localStorage.clear();
    return JSON.stringify({ bad, checks: seen.size, h1: document.querySelector('h1').textContent, sub: q('#sub').textContent, csvFormula: formula.slice(0, 3), csvQuoted: csv.includes("'=SUM(1,1)") && csv.includes("'-2+3") && csv.includes("'+CC") });
  };
  try {
    B('goto', pathToFileURL(path.join(out, 'xss.html')).href);
    B('js', 'window.__out=null;(' + probe.toString().replace(/\s*\n\s*/g, ' ') + ')().then(v=>window.__out=v,e=>window.__out="ERR "+e.message)');
    let res = '';
    for (let i = 0; i < 120 && !res; i++) res = B('js', "window.__out||''");
    check(res && !res.startsWith('ERR'), 'xss 실행 검사: 결과 없음 ' + res);
    if (res && !res.startsWith('ERR')) {
      const r = JSON.parse(res);
      check(!r.bad.length, 'xss 실행 검사: 모델 글자가 HTML로 해석됨 ' + r.bad.slice(0, 5).join(', '));
      check(r.h1 === xm.title && r.sub.includes(P2), 'xss 실행 검사: 제목·부제가 글자 그대로 보이지 않음');
      check(!r.csvFormula.length && r.csvQuoted, 'xss 실행 검사: CSV 칸이 수식으로 시작함 ' + r.csvFormula.join(' | '));
      browserNote = `브라우저 실행 검사 통과(out/xss.html, 확인 ${r.checks}곳)`;
    }
  } catch (e) { check(false, 'xss 실행 검사를 돌리지 못함: ' + String(e.message).split('\n')[0]); }
}

if (failures.length) {
  console.error('실패 ' + failures.length + '건\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log(`통과: out/sample.html, out/bellara.html, public/viewer/viewer.js·viewer.css (meta 필드 ${metaKeys.length}개: ${metaKeys.join(', ')})`);
console.log('xss: ' + browserNote);
})().catch(e => { console.error(e); process.exit(1); });
