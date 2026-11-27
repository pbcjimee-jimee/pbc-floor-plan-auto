// 빌드한 HTML 안의 <script type="application/json" id="fpa-model">에서 표시 모델을 읽는다(build.cjs가 넣는다).
export default JSON.parse(document.getElementById('fpa-model').textContent);
