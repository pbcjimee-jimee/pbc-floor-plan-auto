"""웹 게시용 단일 HTML 생성: dist/index.html
사용법: python build_web.py <esbuild 실행파일 경로>
- app.js + data.js + geometry.js + three 애드온을 하나의 ES 모듈로 묶어 인라인
- three 본체는 jsDelivr CDN(고정 버전)에서 로드
"""
import re, subprocess, sys, pathlib

ROOT = pathlib.Path(__file__).parent
DIST = ROOT / 'dist'
DIST.mkdir(exist_ok=True)
THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'

esbuild = sys.argv[1]
bundle = DIST / 'app.bundle.js'
subprocess.run([esbuild, str(ROOT / 'app.js'), '--bundle', '--format=esm', '--external:three',
                '--minify', '--target=es2020', f'--outfile={bundle}'], check=True)
js = bundle.read_text(encoding='utf-8')
assert '</script' not in js.lower()

html = (ROOT / 'index.html').read_text(encoding='utf-8')
html = re.sub(r'<!doctype html>\s*', '', html, flags=re.I)
html = re.sub(r'</?html[^>]*>\s*', '', html)
html = re.sub(r'</?head>\s*', '', html)
html = re.sub(r'</?body>\s*', '', html)
html = re.sub(r'<meta charset[^>]*>\s*', '', html)
html = re.sub(r'<meta name="viewport"[^>]*>\s*', '', html)
html = html.replace('./vendor/three.module.js', THREE_CDN)
GRID = 'grid-template-columns: minmax(0, 1fr) clamp(340px, 33vw, 420px); grid-template-rows: '
assert GRID + '100dvh;' in html
html = html.replace(GRID + '100dvh;', GRID + 'minmax(0, 1fr); height: 100%;')
html = html.replace('<script type="module" src="./app.js"></script>', '<script type="module">\n' + js + '\n</script>')
(DIST / 'index.html').write_text(html, encoding='utf-8')
bundle.unlink()
print('dist/index.html', len(html.encode('utf-8')) // 1024, 'KB')
