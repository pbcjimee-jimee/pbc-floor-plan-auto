-- 공유 화면(로그인 없음)이 쓰는 함수. 살아 있는 토큰이면 그 집의 표시 모델을 돌려준다.
--
-- 앱은 이 함수를 공개 키(anon)로 부른다. service role 키 없이도 공유 화면이 돈다.
--   * 집 원본(source)은 내보내지 않는다.
--   * show_prices가 꺼져 있으면 견적 설정에서 단가(rates)를 뺀다(수량·제외·옵션 항목은 남긴다).
--   * 없는 토큰과 무효화한 토큰은 똑같이 null이다(구별되지 않는다).
create function public.get_shared_house(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', house.title,
    'locality', house.locality,
    'status', house.status,
    'updated_at', house.updated_at,
    'show_prices', share.show_prices,
    'model', house.model,
    'estimate', case when share.show_prices then house.estimate else house.estimate - 'rates' end
  )
  from public.house_shares as share
  join public.houses as house on house.id = share.house_id
  where share.token = p_token
    and share.revoked_at is null
  limit 1;
$$;

revoke all on function public.get_shared_house(text) from public, anon, authenticated, service_role;
grant execute on function public.get_shared_house(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
