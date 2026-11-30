-- 4단계: 도면 업로드 → 분석 → 확인·수정에 필요한 스키마.
--
--   * analyses         분석 한 건(올린 PDF, Anthropic 세션, 상태, 사용 금액, 만든 집)
--   * analysis_config  분석 에이전트·환경·키트 파일의 ID를 한 줄에 둔다(한 번 만들어 다시 쓴다)
--   * houses           확인할 항목(review), 도면 장 목록과 미리보기(sheets), 만든 분석(analysis_id)
--   * Storage          비공개 버킷 drawings(원본 PDF), previews(도면 장 미리보기 PNG)
--
-- 권한: 활성 사용자만 읽고 쓴다. 지우기는 admin만. anon에는 아무것도 주지 않는다.
-- 공유 화면(get_shared_house)은 바뀌지 않는다: review·sheets·미리보기·PDF는 공유 화면에 나가지 않는다.

-- ───────────────────────────────────────────────────────────────────────────
-- analyses
-- ───────────────────────────────────────────────────────────────────────────
create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  -- created   : 행을 만들었다(PDF를 올리는 중이거나 올린 직후)
  -- starting  : 세션을 만드는 중(키트·PDF를 Anthropic에 올림)
  -- running   : 에이전트가 분석 중
  -- collecting: 산출물을 받아 집을 만드는 중
  -- done      : 집(초안)이 만들어졌다
  -- failed    : 실패(error에 이유)
  -- stopped   : 금액 상한, 시간 상한, 사용자가 멈춤(stop_reason에 이유)
  status text not null default 'created'
    check (status in ('created', 'starting', 'running', 'collecting', 'done', 'failed', 'stopped')),
  stop_reason text check (stop_reason is null or char_length(stop_reason) <= 60),
  error text check (error is null or char_length(error) <= 2000),
  pdf_path text not null check (char_length(pdf_path) between 1 and 400),
  pdf_name text not null check (char_length(pdf_name) between 1 and 200),
  pdf_size integer not null check (pdf_size > 0),
  session_id text check (session_id is null or char_length(session_id) <= 100),
  -- 진행 상태를 물을 때 이어서 읽을 위치(마지막으로 본 이벤트 ID)
  event_cursor text check (event_cursor is null or char_length(event_cursor) <= 100),
  budget_cents integer not null check (budget_cents between 100 and 10000),
  list_cost_cents integer not null default 0 check (list_cost_cents >= 0),
  tool_calls integer not null default 0 check (tool_calls >= 0),
  denied_tool_calls integer not null default 0 check (denied_tool_calls >= 0),
  evaluations jsonb not null default '[]'::jsonb check (jsonb_typeof(evaluations) = 'array'),
  house_id uuid references public.houses (id) on delete set null,
  created_by uuid references public.user_profiles (id) on delete set null,
  updated_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index analyses_created_at_idx on public.analyses (created_at desc);
create index analyses_house_id_idx on public.analyses (house_id);

create trigger analyses_stamp_row
  before insert or update on public.analyses
  for each row execute function app_auth.stamp_row();

revoke all on table public.analyses from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.analyses to authenticated, service_role;

alter table public.analyses enable row level security;

create policy analyses_select_active
  on public.analyses for select to authenticated
  using ((select app_auth.is_active_user()));

create policy analyses_insert_active
  on public.analyses for insert to authenticated
  with check ((select app_auth.is_active_user()));

create policy analyses_update_active
  on public.analyses for update to authenticated
  using ((select app_auth.is_active_user()))
  with check ((select app_auth.is_active_user()));

create policy analyses_delete_admin
  on public.analyses for delete to authenticated
  using ((select app_auth.is_admin()));

-- ───────────────────────────────────────────────────────────────────────────
-- analysis_config (한 줄)
-- ───────────────────────────────────────────────────────────────────────────
create table public.analysis_config (
  id boolean primary key default true check (id),
  agent_id text,
  agent_version text,
  agent_hash text,
  environment_id text,
  environment_hash text,
  -- 키트 파일(도구·안내서·생성기)의 Anthropic 파일 ID. {hash, files:[{mount, file_id}]}
  kit jsonb not null default '{}'::jsonb check (jsonb_typeof(kit) = 'object'),
  updated_by uuid references public.user_profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create trigger analysis_config_stamp_row
  before insert or update on public.analysis_config
  for each row execute function app_auth.stamp_row();

revoke all on table public.analysis_config from public, anon, authenticated, service_role;
grant select, update on table public.analysis_config to authenticated;
grant select, insert, update, delete on table public.analysis_config to service_role;

alter table public.analysis_config enable row level security;

create policy analysis_config_select_active
  on public.analysis_config for select to authenticated
  using ((select app_auth.is_active_user()));

create policy analysis_config_update_active
  on public.analysis_config for update to authenticated
  using ((select app_auth.is_active_user()))
  with check ((select app_auth.is_active_user()));

insert into public.analysis_config (id) values (true)
on conflict (id) do nothing;

-- ───────────────────────────────────────────────────────────────────────────
-- houses: 확인할 항목, 도면 장, 만든 분석
-- ───────────────────────────────────────────────────────────────────────────
alter table public.houses
  -- {items:[{id, severity, where, message:{ko,en}, sheet}], resolved:{<항목 id>: true}}
  add column review jsonb not null default '{"items": [], "resolved": {}}'::jsonb
    check (jsonb_typeof(review) = 'object'),
  -- [{page, kind, title, width, height, preview(Storage 경로), level?, toHouse?:{scale, dx, dz}}]
  add column sheets jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sheets) = 'array'),
  add column analysis_id uuid references public.analyses (id) on delete set null;

create index houses_analysis_id_idx on public.houses (analysis_id);

-- ───────────────────────────────────────────────────────────────────────────
-- Storage: 비공개 버킷과 정책
-- ───────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('drawings', 'drawings', false, 52428800, array['application/pdf']),
  ('previews', 'previews', false, 5242880, array['image/png'])
on conflict (id) do nothing;

create policy fpa_objects_select_active
  on storage.objects for select to authenticated
  using (bucket_id in ('drawings', 'previews') and (select app_auth.is_active_user()));

create policy fpa_objects_insert_active
  on storage.objects for insert to authenticated
  with check (bucket_id in ('drawings', 'previews') and (select app_auth.is_active_user()));

create policy fpa_objects_update_active
  on storage.objects for update to authenticated
  using (bucket_id in ('drawings', 'previews') and (select app_auth.is_active_user()))
  with check (bucket_id in ('drawings', 'previews') and (select app_auth.is_active_user()));

create policy fpa_objects_delete_admin
  on storage.objects for delete to authenticated
  using (bucket_id in ('drawings', 'previews') and (select app_auth.is_admin()));

notify pgrst, 'reload schema';
