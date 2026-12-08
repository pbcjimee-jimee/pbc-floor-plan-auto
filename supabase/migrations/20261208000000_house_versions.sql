-- 집의 저장 기록(5단계 묶음 6, docs/superpowers/plans/2026-12-08-save-history.md).
--   * 집을 저장할 때마다 그때의 집 원본·도장 설정·상태·제목·지역·확인한 항목 id를 한 줄로 남긴다(kind = 'save').
--     그 집의 기록이 하나도 없을 때의 첫 저장에서는 저장 전 상태도 'initial'로 남기고, 되돌리면 'restore'를 남긴다.
--   * 표시 모델은 남기지 않는다(되돌릴 때 생성기로 다시 만든다). 도면 미리보기·메모·공유 링크도 남기지 않는다.
--   * 기록은 고치거나 하나씩 지우지 않는다. 로그인한 사람에게는 읽기·넣기 권한만 있다.
--   * 집마다 최근 30개만 남는다. 넘으면 가장 오래된 것부터 아래 트리거가 지운다.
--   * author는 저장한 사람의 이메일을 넣는 순간에 서버가 적는다(house_notes와 같은 트리거 함수).
--   * 공유 화면이 쓰는 public.get_shared_house는 이 표를 읽지 않는다. anon에는 권한도 정책도 없다.
--   * 집을 지우면 기록도 함께 지워진다(on delete cascade).

create table public.house_versions (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  kind text not null default 'save' check (kind in ('initial', 'save', 'restore')),
  -- 되돌린 줄(kind = 'restore')이 가리키는 저장본. 그 저장본이 30개 밖으로 밀려 지워지면 null이 된다.
  restored_from uuid references public.house_versions (id) on delete set null,
  -- houses.status와 같은 타입·값.
  status text not null check (status in ('draft', 'confirmed')),
  title text not null,
  locality text,
  source jsonb not null check (jsonb_typeof(source) = 'object'),
  estimate jsonb not null default '{}'::jsonb check (jsonb_typeof(estimate) = 'object'),
  -- 확인한 항목 id 목록(houses.review.resolved의 키).
  resolved jsonb not null default '[]'::jsonb check (jsonb_typeof(resolved) = 'array'),
  author text check (author is null or char_length(author) <= 320),
  created_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- 집별 목록(최신순)과 30개 정리, 집을 지울 때(on delete cascade)를 위해.
create index house_versions_house_id_created_at_idx on public.house_versions (house_id, created_at desc);
-- 오래된 저장본을 지울 때 그것을 가리키는 줄을 찾는다(on delete set null).
create index house_versions_restored_from_idx on public.house_versions (restored_from) where restored_from is not null;

-- 만든 사람·시각. app_auth.stamp_row()는 이 표에 없는 칸(updated_at·updated_by)을 jsonb_populate_record가 무시하므로
-- 그대로 다시 쓴다. 고치기 권한이 없으므로 넣을 때만 돈다.
create trigger house_versions_stamp_row
  before insert on public.house_versions
  for each row execute function app_auth.stamp_row();

-- 저장한 사람의 이메일(house_notes와 같은 함수: new.author에 부른 사람 자신의 이메일을 적는다).
create trigger house_versions_author
  before insert on public.house_versions
  for each row execute function app_auth.note_author();

-- 집마다 최근 30개만 남긴다(같은 집의 줄만 지운다).
-- security definer: 로그인한 사람에게는 지우기 권한이 없으므로 함수 주인의 권한으로 지운다.
create function app_auth.prune_house_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.house_versions as version
  where version.house_id = new.house_id
    and version.id not in (
      select kept.id
      from public.house_versions as kept
      where kept.house_id = new.house_id
      order by kept.created_at desc, kept.id desc
      limit 30
    );
  return null;
end;
$$;

revoke all on function app_auth.prune_house_versions() from public, anon, authenticated, service_role;

create trigger house_versions_prune
  after insert on public.house_versions
  for each row execute function app_auth.prune_house_versions();

-- 권한: 로그인한 사람은 읽기·넣기만(고치기·지우기 없음).
revoke all on table public.house_versions from public, anon, authenticated, service_role;
grant select, insert on table public.house_versions to authenticated;
grant select, insert, update, delete on table public.house_versions to service_role;

alter table public.house_versions enable row level security;

create policy house_versions_select_active
  on public.house_versions
  for select to authenticated
  using ((select app_auth.is_active_user()));

create policy house_versions_insert_active
  on public.house_versions
  for insert to authenticated
  with check ((select app_auth.is_active_user()));
