// 표시 모델 하나를 담은 단일 HTML을 만든다.
// 사용법: node build.cjs <model.json> <out.html>
// 모델은 <script type="application/json" id="fpa-model"> 한 덩어리로 들어가고(model.js가 읽는다),
// 스크립트는 mount(#fpa-root, 모델)을 부른다. 본문 마크업은 mount가 template.html로 채운다.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { bundle, three, root } = require('./bundle.cjs');

const [modelArg, outArg] = process.argv.slice(2);
if (!modelArg || !outArg) {
  console.error('사용법: node build.cjs <model.json> <out.html>');
  process.exit(1);
}

(async () => {
  const { templateFields } = await import(pathToFileURL(path.join(root, 'template.mjs')).href);
  const model = JSON.parse(fs.readFileSync(modelArg, 'utf8'));
  const code = bundle({
    format: 'iife',
    extra: "import M from 'fpa-model';\nmount(document.getElementById('fpa-root'), M);\n",
  }).replace(/<\/script/gi, '<\\/script');
  // <head>의 제목·설명은 빌드할 때 채운다(본문은 mount가 같은 함수로 채운다).
  const fields = templateFields(model.meta || {});
  const page = fs.readFileSync(path.join(root, 'page.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => fields[k]);
  const license = fs.readFileSync(path.join(three, 'LICENSE'), 'utf8');
  const output = page
    .replace('</head>', () => '<!-- Three.js\n' + license + '\n-->\n</head>')
    .replace('/*STYLE*/', () => fs.readFileSync(path.join(root, 'style.css'), 'utf8'))
    .replace('/*MODEL*/', () => JSON.stringify(model).replace(/</g, '\\u003c'))
    .replace('/*SCRIPT*/', () => code);
  fs.mkdirSync(path.dirname(path.resolve(outArg)), { recursive: true });
  fs.writeFileSync(outArg, output);
  console.log(outArg, Math.round(output.length / 1024) + ' KB');
})().catch(e => { console.error(e); process.exit(1); });
