-- Floor Plan Auto 첫 스키마: 사용자 프로필, 집, 공유 링크, 회사 설정과 행 단위 권한(RLS).
--
-- 권한 요약(3단계 계획 "작업 사이의 약속 → DB")
--   * anon(로그인 안 한 사람)에게는 어떤 테이블 권한도 주지 않는다. 공유 화면은 DB 함수
--     public.get_shared_house(20261128010000_share_rpc.sql)만 부를 수 있다.
--   * 활성 사용자(user_profiles.is_active)만 houses·house_shares를 읽고 쓴다.
--   * houses·house_shares 삭제와 company_settings 수정은 admin만 한다.
--   * user_profiles는 본인 행만 읽는다. 만들기·고치기·지우기는 service role(관리자 도구)만 한다.
--   * auth.users에 사용자가 생겨도 프로필을 자동으로 만들지 않는다. 프로필이 없으면 앱을 쓸 수 없다.
--
-- 새 테이블은 Data API 역할에 자동으로 열리지 않는다고 보고(supabase CLI 기본값), 필요한 권한만
-- 직접 GRANT한다. 기본 권한이 열려 있는 환경이어도 같게 되도록 먼저 REVOKE ALL을 한다.

-- ───────────────────────────────────────────────────────────────────────────
-- 내부 함수용 스키마. Data API(PostgREST)에 노출하지 않는다.
-- ───────────────────────────────────────────────────────────────────────────
create schema if not exists app_auth;

revoke all on schema app_auth from public, anon;
grant usage on schema app_auth to authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────
-- 테이블
-- ───────────────────────────────────────────────────────────────────────────
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique check (email = lower(email)),
  display_name text,
  role text not null check (role in ('admin', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.houses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  locality text check (locality is null or char_length(locality) <= 200),
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  source jsonb not null check (jsonb_typeof(source) = 'object'),
  model jsonb not null check (jsonb_typeof(model) = 'object'),
  estimate jsonb not null default '{}'::jsonb check (jsonb_typeof(estimate) = 'object'),
  created_by uuid references public.user_profiles (id) on delete set null,
  updated_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.house_shares (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  -- crypto.randomBytes(32)의 base64url(43자). 추측할 수 없는 길이만 받는다.
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{43,}$'),
  show_prices boolean not null default false,
  revoked_at timestamptz,
  created_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.company_settings (
  -- 한 줄만 있는 테이블: id는 언제나 true다.
  id boolean primary key default true check (id),
  default_rates jsonb not null default '{}'::jsonb check (jsonb_typeof(default_rates) = 'object'),
  paint jsonb not null default '{}'::jsonb check (jsonb_typeof(paint) = 'object'),
  updated_by uuid references public.user_profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ───────────────────────────────────────────────────────────────────────────
-- 인덱스
-- ───────────────────────────────────────────────────────────────────────────
-- 집 목록은 최근에 고친 순서로 보여 준다(작업 5).
create index houses_updated_at_idx on public.houses (updated_at desc);
-- house_shares.token은 위 unique 제약이 만든 인덱스(house_shares_token_key)로 찾는다.
-- 집을 지울 때(on delete cascade)와 집별 링크 목록을 위해.
create index house_shares_house_id_idx on public.house_shares (house_id);
-- 집마다 살아 있는(무효화하지 않은) 공유 링크는 하나뿐이다.
create unique index house_shares_one_live_per_house
  on public.house_shares (house_id)
  where revoked_at is null;

-- ───────────────────────────────────────────────────────────────────────────
-- 만든 사람·고친 사람·시각을 서버가 적는 트리거
-- ───────────────────────────────────────────────────────────────────────────
-- 네 테이블에 함께 쓴다. 테이블에 없는 열 이름은 jsonb_populate_record가 무시한다.
--   INSERT: 로그인한 사용자가 넣으면 created_by·updated_by를 그 사람으로 바꾼다(남의 이름으로
--           만들 수 없다). service role(auth.uid()가 null)은 넣은 값을 그대로 둔다.
--   UPDATE: created_by·created_at은 이전 값으로 되돌리고, updated_at은 지금 시각,
--           updated_by는 로그인한 사용자로 적는다.
create function app_auth.stamp_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  patch jsonb;
begin
  if tg_op = 'INSERT' then
    patch := jsonb_build_object('created_at', now(), 'updated_at', now());
    if actor is not null then
      patch := patch || jsonb_build_object('created_by', actor, 'updated_by', actor);
    end if;
  else
    patch := jsonb_build_object(
      'created_at', to_jsonb(old) -> 'created_at',
      'created_by', to_jsonb(old) -> 'created_by',
      'updated_at', now()
    );
    if actor is not null then
      patch := patch || jsonb_build_object('updated_by', actor);
    end if;
  end if;

  return jsonb_populate_record(new, patch);
end;
$$;

revoke all on function app_auth.stamp_row() from public, anon, authenticated, service_role;

create trigger user_profiles_stamp_row
  before insert or update on public.user_profiles
  for each row execute function app_auth.stamp_row();

create trigger houses_stamp_row
  before insert or update on public.houses
  for each row execute function app_auth.stamp_row();

create trigger house_shares_stamp_row
  before insert or update on public.house_shares
  for each row execute function app_auth.stamp_row();

create trigger company_settings_stamp_row
  before insert or update on public.company_settings
  for each row execute function app_auth.stamp_row();

-- ───────────────────────────────────────────────────────────────────────────
-- RLS 도우미 함수
-- ───────────────────────────────────────────────────────────────────────────
-- security definer: 정책 안에서 user_profiles를 읽을 때 그 테이블의 RLS를 다시 타지 않게 한다
-- (함수 주인 postgres의 권한으로 읽는다). search_path를 비워 두고 모든 이름에 스키마를 붙인다.
-- 둘 다 부른 사람 자신(auth.uid())의 상태만 돌려준다.
create function app_auth.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
  );
$$;

create function app_auth.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
      and profile.role = 'admin'
  );
$$;

revoke all on function app_auth.is_active_user() from public, anon, authenticated, service_role;
revoke all on function app_auth.is_admin() from public, anon, authenticated, service_role;
grant execute on function app_auth.is_active_user() to authenticated, service_role;
grant execute on function app_auth.is_admin() to authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────
-- 테이블 권한(GRANT). RLS 정책보다 먼저 걸러진다.
-- ───────────────────────────────────────────────────────────────────────────
revoke all on table public.user_profiles from public, anon, authenticated, service_role;
revoke all on table public.houses from public, anon, authenticated, service_role;
revoke all on table public.house_shares from public, anon, authenticated, service_role;
revoke all on table public.company_settings from public, anon, authenticated, service_role;

-- 로그인한 사람: user_profiles는 읽기만, company_settings는 읽기·고치기만(넣기·지우기 없음).
grant select on table public.user_profiles to authenticated;
grant select, insert, update, delete on table public.houses to authenticated;
grant select, insert, update, delete on table public.house_shares to authenticated;
grant select, update on table public.company_settings to authenticated;

-- service role(서버 전용 관리 작업, 공유 화면). RLS를 건너뛰지만 테이블 권한은 필요하다.
grant select, insert, update, delete on table public.user_profiles to service_role;
grant select, insert, update, delete on table public.houses to service_role;
grant select, insert, update, delete on table public.house_shares to service_role;
grant select, insert, update, delete on table public.company_settings to service_role;

-- ───────────────────────────────────────────────────────────────────────────
-- RLS 정책. 모두 authenticated에만 건다(anon에는 정책이 없으므로 아무 행도 보이지 않는다).
-- 함수는 (select ...)로 감싸 한 문장에 한 번만 계산되게 한다.
-- 동작마다 정책을 따로 두어, 빠진 동작이 없는지 한눈에 보이게 한다.
-- ───────────────────────────────────────────────────────────────────────────
alter table public.user_profiles enable row level security;
alter table public.houses enable row level security;
alter table public.house_shares enable row level security;
alter table public.company_settings enable row level security;

-- user_profiles: 본인 행만 읽는다(비활성이어도 자기 상태는 읽어야 로그인을 거절할 수 있다).
--   insert/update/delete: 정책 없음 + 권한 없음 → 로그인한 사람은 할 수 없다.
create policy user_profiles_select_self
  on public.user_profiles
  for select to authenticated
  using (id = (select auth.uid()));

-- houses: 활성 사용자는 읽고 만들고 고친다. 지우기는 admin만.
create policy houses_select_active
  on public.houses
  for select to authenticated
  using ((select app_auth.is_active_user()));

create policy houses_insert_active
  on public.houses
  for insert to authenticated
  with check ((select app_auth.is_active_user()));

create policy houses_update_active
  on public.houses
  for update to authenticated
  using ((select app_auth.is_active_user()))
  with check ((select app_auth.is_active_user()));

create policy houses_delete_admin
  on public.houses
  for delete to authenticated
  using ((select app_auth.is_admin()));

-- house_shares: 활성 사용자는 읽고 만들고 고친다(무효화 = revoked_at 적기). 지우기는 admin만.
create policy house_shares_select_active
  on public.house_shares
  for select to authenticated
  using ((select app_auth.is_active_user()));

create policy house_shares_insert_active
  on public.house_shares
  for insert to authenticated
  with check ((select app_auth.is_active_user()));

create policy house_shares_update_active
  on public.house_shares
  for update to authenticated
  using ((select app_auth.is_active_user()))
  with check ((select app_auth.is_active_user()));

create policy house_shares_delete_admin
  on public.house_shares
  for delete to authenticated
  using ((select app_auth.is_admin()));

-- company_settings: 활성 사용자는 읽고(새 집의 기본 단가), admin만 고친다.
--   insert/delete: 정책 없음 + 권한 없음 → 아래에서 넣는 한 줄만 있다.
create policy company_settings_select_active
  on public.company_settings
  for select to authenticated
  using ((select app_auth.is_active_user()));

create policy company_settings_update_admin
  on public.company_settings
  for update to authenticated
  using ((select app_auth.is_admin()))
  with check ((select app_auth.is_admin()));

-- ───────────────────────────────────────────────────────────────────────────
-- 회사 설정 한 줄. 단가·페인트 기본값은 작업 6이 채운다.
-- ───────────────────────────────────────────────────────────────────────────
insert into public.company_settings (id) values (true)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
