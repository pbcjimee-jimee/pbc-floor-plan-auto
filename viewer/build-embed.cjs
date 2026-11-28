// 앱(Next.js)에 올릴 뷰어 모듈을 만든다: npm run build:embed
//  public/viewer/viewer.js  — ESM, export { mount }, three 포함, 축소
//  public/viewer/viewer.css — style.css와 같되, 모든 규칙을 뷰어 컨테이너(.fpa-viewer, mount가 root에 붙인다) 아래로 좁힌다.
//                             :root·html·body 규칙은 .fpa-viewer 자체로(body{margin:0}은 뺀다), 나머지 선택자는 ".fpa-viewer " 뒤로 옮긴다.
const fs = require('node:fs');
const path = require('node:path');
const { bundle, root } = require('./bundle.cjs');

const SCOPE = '.fpa-viewer';
const outDir = path.join(root, '..', 'public', 'viewer');

// 선택자 하나를 컨테이너 아래로 옮긴다.
function scopeSelector(sel) {
  sel = sel.trim();
  if (sel === ':root' || sel === 'html' || sel === 'body') return SCOPE;
  return SCOPE + ' ' + sel;
}

// style.css는 일반 규칙과 @media만 쓴다. 그 밖의 @규칙이 나오면 멈춘다(조용히 잘못 바꾸지 않게).
function scopeCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) { if (css.slice(i).trim()) throw new Error('CSS 끝에 해석하지 못한 글자: ' + css.slice(i, i + 40)); break; }
    const head = css.slice(i, open).trim();
    // 짝이 맞는 닫는 괄호 찾기
    let depth = 1, j = open + 1;
    while (depth && j < css.length) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media')) out += head + '{' + scopeCss(body) + '}';
    else if (head.startsWith('@')) throw new Error('지원하지 않는 CSS @규칙: ' + head);
    // body{margin:0}은 페이지 여백 초기화라 컨테이너에는 옮기지 않는다(호스트가 준 여백을 지우지 않게).
    else if (head === 'body' && body.trim() === 'margin:0') { /* 뺀다 */ }
    else out += head.split(',').map(scopeSelector).join(',') + '{' + body + '}';
    i = j;
  }
  return out;
}

const code = bundle({ format: 'esm' });
const css = scopeCss(fs.readFileSync(path.join(root, 'style.css'), 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'viewer.js'), code);
fs.writeFileSync(path.join(outDir, 'viewer.css'), css + '\n');
for (const f of ['viewer.js', 'viewer.css']) {
  const kb = fs.statSync(path.join(outDir, f)).size / 1024;
  console.log('public/viewer/' + f, kb.toFixed(1) + ' KB');
}
