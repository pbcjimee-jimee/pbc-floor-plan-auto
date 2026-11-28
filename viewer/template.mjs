// 언어와 상관없는 머리글·바닥글 문구를 model.meta로 채운다.
// mount()가 template.html을 채울 때와 build.cjs가 단일 HTML의 <head>를 채울 때 같은 함수를 쓴다.
// HTML 글자·속성값 이스케이프. 표시 모델의 글자(고객 PDF에서 온 것일 수 있다)는 HTML에 넣기 전에 반드시 이것을 거친다.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const join = (...xs) => xs.filter(Boolean).join(' · ');
export function templateFields(meta = {}) {
  const title = meta.title || meta.id;
  return {
    TITLE: esc(title),
    DESCRIPTION: esc('Interactive architectural model and measured painting takeoff for ' + [title, meta.issue].filter(Boolean).join(', ') + '.'),
    ISSUE_TAG: esc(meta.issueTag),
    ISSUE_HIDDEN: meta.issueTag ? '' : ' hidden',
    FOOTER: esc(join(title, meta.issueShort)),
  };
}
export function fillTemplate(html, meta) {
  const fields = templateFields(meta);
  return html.replace(/\{\{(\w+)\}\}/g, (_, k) => fields[k] ?? '');
}
