# reference — 원본 사이트 소스 (읽기 전용 참고)

Floor Plan Auto를 만들기 전에 4 Bellara Ave 도면으로 만든 두 사이트의 소스다. 2026-11-28에 바탕 화면의 `3D Modeling\4 Bellara Ave` 폴더에서 옮겨 왔고, 그 폴더는 지웠다. 앱·시험·빌드는 이 폴더를 쓰지 않는다(TypeScript, ESLint, Vercel 배포에서 제외돼 있다). 고치지 않는다.

## bellara-3d/

Claude와 대화하며 처음 만든 3D 견적 사이트다. 브라우저에서 수량을 계산한다.

- 게시된 곳: https://claude.ai/artifact/BQbUeBCxkXfpkrm7D946UU (`dist/index.html`이 그 빌드다)
- 여기에만 있고 Floor Plan Auto로 아직 옮기지 않은 것: 3D 외벽 면 라벨, 지형 켜고 끄기, 창틀·클래딩 홈·스크린 같은 외부 디테일, 도면에서 다시 읽어 확인한 값(입면의 클래딩 경계, 스크린·난간·굴뚝·다운파이프 위치, 지반선). `data.js`와 `geometry.js`에 있다.
- **`vendor/`는 옮기지 않았다.** Three.js r170의 파일 네 개였다. 로컬에서 `index.html`을 띄우거나 `build_web.py`로 다시 빌드하려면 `three@0.170.0`에서 아래 파일을 `vendor/`에 넣는다.
  - `build/three.module.js` → `vendor/three.module.js`
  - `examples/jsm/controls/OrbitControls.js` → `vendor/OrbitControls.js`
  - `examples/jsm/renderers/CSS2DRenderer.js` → `vendor/CSS2DRenderer.js`
  - `examples/jsm/utils/BufferGeometryUtils.js` → `vendor/BufferGeometryUtils.js`
- 옮기지 않은 것이 하나 더 있다: `.claude/launch.json`(그 폴더에서 미리보기 서버를 띄우던 설정).

## surface-ledger/

사용자가 같은 도면으로 만든 다른 사이트다. Floor Plan Auto의 뼈대가 됐다.

- 배포된 곳: https://bellara-study-4ba.vercel.app (`index.html`이 그 빌드다)
- `source/model.py` → `generator/legacy/model.py`(그대로 복사)와 `generator/fpgen/`(나눠서 일반화)
- `source/model.json` → `houses/bellara/baseline-model.json`(회귀 기준)
- `source/app.js`, `quote.part`, `style.css`, `page.html`, `build.cjs` → `viewer/`(발전시킨 것)

두 사이트의 수량 차이와 그 근거는 `docs/reconciliation.md`에 있다.
