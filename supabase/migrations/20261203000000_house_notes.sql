-- 집마다 직원이 적는 내부 메모(5단계 작업 6).
--   * 활성 사용자는 읽고 쓴다. 고치기·지우기는 쓴 사람 또는 admin만.
--   * 고칠 수 있는 칸은 body 하나다(다른 집으로 옮기거나 쓴 사람을 바꿀 수 없다).
--   * author는 쓴 사람의 이메일을 넣는 순간에 서버가 적는다(user_profiles는 본인 행만 읽을 수 있어
--     화면이 다른 사람의 이름을 조회할 수 없다). 나중에 계정이 지워져도 누가 썼는지 남는다.
--   * 공유 화면이 쓰는 public.get_shared_house는 이 표를 읽지 않는다. anon에는 권한도 정책도 없다.
--   * 집을 지우면 메모도 함께 지워진다(on delete cascade).

create table public.house_notes (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  author text check (author is null or char_length(author) <= 320),
  created_by uuid references public.user_profiles (id) on delete set null,
  updated_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 집별 목록(오래된 것부터)과 집을 지울 때(on delete cascade)를 위해.
create index house_notes_house_id_created_at_idx on public.house_notes (house_id, created_at);

-- 만든 사람·고친 사람·시각(다른 표와 같은 트리거).
create trigger house_notes_stamp_row
  before insert or update on public.house_notes
  for each row execute function app_auth.stamp_row();

-- 쓴 사람의 이메일. security definer: user_profiles의 RLS(본인 행만)와 상관없이 부른 사람 자신의 행만 읽는다.
create function app_auth.note_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.author := (select profile.email from public.user_profiles as profile where profile.id = auth.uid());
  return new;
end;
$$;

revoke all on function app_auth.note_author() from public, anon, authenticated, service_role;

create trigger house_notes_author
  before insert on public.house_notes
  for each row execute function app_auth.note_author();

-- 권한: 로그인한 사람은 읽기·넣기·지우기와 body 고치기만.
revoke all on table public.house_notes from public, anon, authenticated, service_role;
grant select, insert, delete on table public.house_notes to authenticated;
grant update (body) on table public.house_notes to authenticated;
grant select, insert, update, delete on table public.house_notes to service_role;

alter table public.house_notes enable row level security;

create policy house_notes_select_active
  on public.house_notes
  for select to authenticated
  using ((select app_auth.is_active_user()));

create policy house_notes_insert_active
  on public.house_notes
  for insert to authenticated
  with check ((select app_auth.is_active_user()));

-- 쓴 사람(활성) 또는 admin. created_by는 트리거가 이전 값으로 되돌리므로 with check도 같은 조건이다.
create policy house_notes_update_own_or_admin
  on public.house_notes
  for update to authenticated
  using ((select app_auth.is_admin()) or ((select app_auth.is_active_user()) and created_by = (select auth.uid())))
  with check ((select app_auth.is_admin()) or ((select app_auth.is_active_user()) and created_by = (select auth.uid())));

create policy house_notes_delete_own_or_admin
  on public.house_notes
  for delete to authenticated
  using ((select app_auth.is_admin()) or ((select app_auth.is_active_user()) and created_by = (select auth.uid())));
