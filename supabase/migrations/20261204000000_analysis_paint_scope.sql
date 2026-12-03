-- 업로드 때 고른 도장 범위(도장 범위 선택 계획 작업 5, docs/superpowers/plans/2026-12-04-paint-scope-selection.md).
--   * analyses.paint_scope: 칠할 분류 이름의 배열(예: ["ceil","walls","doors"]). 분류 목록과 정리는 앱(lib/houses/paint-scope.ts)이 한다.
--   * 분석을 시작할 때 AI에게 범위를 알리고(lib/analysis/scope-brief.ts), 집이 만들어질 때 houses.estimate.scope로 옮긴다.
--   * 이 기능 전에 만든 분석은 null이다(범위 없음). 그 분석으로 만든 집은 예전 기본 범위로 읽힌다.
--   * 표 권한과 RLS 정책은 그대로다(활성 사용자가 만들고 고친다).

alter table public.analyses
  add column paint_scope jsonb
    check (paint_scope is null or jsonb_typeof(paint_scope) = 'array');
