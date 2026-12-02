-- 새 도면 분석의 기본 금액 상한(5단계 작업 7).
--   * analysis_config(한 줄)에 default_budget_cents 칸을 더한다. 기본 1200(= $12), 범위는 analyses.budget_cents와 같은 100~10000.
--   * 새 도면 분석 화면의 금액 상한 칸에 처음 들어가는 값이다. 분석마다 그 화면에서 바꿀 수 있다.
--   * analysis_config는 분석을 시작하는 직원(활성 사용자)도 고친다(에이전트·환경·키트 ID를 적는다).
--     그래서 표 권한과 정책은 그대로 두고, 이 칸만 admin이 바꿀 수 있게 트리거로 막는다.
--     service role(auth.uid()가 null)은 서버 작업이라 막지 않는다.

alter table public.analysis_config
  add column default_budget_cents integer not null default 1200
    check (default_budget_cents between 100 and 10000);

create function app_auth.guard_default_budget()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.default_budget_cents is distinct from old.default_budget_cents
     and auth.uid() is not null
     and not (select app_auth.is_admin()) then
    raise exception 'default_budget_cents는 admin만 바꿀 수 있습니다' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function app_auth.guard_default_budget() from public, anon, authenticated, service_role;

create trigger analysis_config_guard_default_budget
  before update on public.analysis_config
  for each row execute function app_auth.guard_default_budget();
