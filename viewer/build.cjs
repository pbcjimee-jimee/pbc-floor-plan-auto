// 표시 모델 하나를 담은 단일 HTML을 만든다.
// 사용법: node build.cjs <model.json> <out.html>
// 모델은 <script type="application/json" id="fpa-model"> 한 덩어리로 들어가고, 스크립트는 그것을 읽는다(model.js).
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = __dirname;
const [modelArg, outArg] = process.argv.slice(2);
if (!modelArg || !outArg) {
  console.error('사용법: node build.cjs <model.json> <out.html>');
  process.exit(1);
}
const model = JSON.parse(fs.readFileSync(modelArg, 'utf8'));
const meta = model.meta || {};
const three = path.resolve(path.dirname(require.resolve('three')), '..');
// FPA_PUBLIC_URL: file://로 연 화면에서 "뷰 공유"가 대신 복사할 공개 주소 (없으면 빈 값)
const entry = fs.readFileSync(path.join(root, 'app.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(root, 'quote.js'), 'utf8').replace('__FPA_PUBLIC_ORIGIN__', process.env.FPA_PUBLIC_URL || '');
const result = esbuild.buildSync({
  stdin: { contents: entry, resolveDir: root, sourcefile: 'viewer.js' },
  bundle: true, minify: true, legalComments: 'inline', format: 'iife', target: 'es2020', write: false,
  alias: {
    'fpa-model': path.join(root, 'model.js'),
    'three/addons/controls/OrbitControls.js': path.join(three, 'examples/jsm/controls/OrbitControls.js'),
    'three': path.join(three, 'build/three.module.js'),
  },
});
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const join = (...xs) => xs.filter(Boolean).join(' · ');
// 언어와 상관없는 머리글·바닥글 문구는 빌드할 때 채운다.
const fields = {
  TITLE: esc(meta.title || meta.id),
  DESCRIPTION: esc('Interactive architectural model and measured painting takeoff for ' + [meta.title || meta.id, meta.issue].filter(Boolean).join(', ') + '.'),
  ISSUE_TAG: esc(meta.issueTag),
  ISSUE_HIDDEN: meta.issueTag ? '' : ' hidden',
  FOOTER: esc(join(meta.title || meta.id, meta.issueShort)),
};
const template = fs.readFileSync(path.join(root, 'page.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => fields[k]);
const license = fs.readFileSync(path.join(three, 'LICENSE'), 'utf8');
const output = template
  .replace('</head>', () => '<!-- Three.js\n' + license + '\n-->\n</head>')
  .replace('/*STYLE*/', () => fs.readFileSync(path.join(root, 'style.css'), 'utf8'))
  .replace('/*MODEL*/', () => JSON.stringify(model).replace(/</g, '\\u003c'))
  .replace('/*SCRIPT*/', () => code);
fs.mkdirSync(path.dirname(path.resolve(outArg)), { recursive: true });
fs.writeFileSync(outArg, output);
console.log(outArg, Math.round(output.length / 1024) + ' KB');
