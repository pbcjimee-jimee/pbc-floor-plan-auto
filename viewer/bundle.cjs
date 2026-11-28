// 뷰어 번들을 만든다(build.cjs와 build-embed.cjs가 함께 쓴다).
// app.js의 "/*@include quote.js*/" 자리에 quote.js를 넣고, three를 포함해 esbuild로 묶는다.
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = __dirname;
const three = path.resolve(path.dirname(require.resolve('three')), '..');

// mount()가 들어 있는 모듈 소스. FPA_PUBLIC_URL: file://로 연 화면에서 "뷰 공유"가 대신 복사할 공개 주소(없으면 빈 값).
function viewerSource() {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const quote = fs.readFileSync(path.join(root, 'quote.js'), 'utf8').replace('__FPA_PUBLIC_ORIGIN__', process.env.FPA_PUBLIC_URL || '');
  if (!app.includes('/*@include quote.js*/')) throw new Error('app.js에 /*@include quote.js*/ 자리가 없음');
  return app.replace('/*@include quote.js*/', () => quote);
}

// extra: 모듈 소스 뒤에 붙일 코드(단일 HTML의 mount 호출 등). format: 'iife' | 'esm'
function bundle({ extra = '', format }) {
  const result = esbuild.buildSync({
    stdin: { contents: viewerSource() + '\n' + extra, resolveDir: root, sourcefile: 'viewer.js' },
    bundle: true, minify: true, legalComments: 'inline', format, target: 'es2020', write: false,
    loader: { '.html': 'text' },
    alias: {
      'fpa-model': path.join(root, 'model.js'),
      'three/addons/controls/OrbitControls.js': path.join(three, 'examples/jsm/controls/OrbitControls.js'),
      'three': path.join(three, 'build/three.module.js'),
    },
  });
  return result.outputFiles[0].text;
}

module.exports = { bundle, three, root };
