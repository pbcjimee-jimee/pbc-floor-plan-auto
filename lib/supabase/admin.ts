import 'server-only'
import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { getSupabaseUrl } from './env'

// service role 클라이언트. RLS를 건너뛰므로 서버에서, 권한을 직접 확인한 뒤에만 쓴다
// (예: 공유 화면이 토큰을 확인하고 집을 읽을 때). 앱 안에서 service role 키는 이 파일만 읽는다.
export function createAdminClient() {
  const url = getSupabaseUrl()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) {
    throw new Error('Supabase 서버 설정이 없습니다. NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY를 채우세요.')
  }

  return createClient<Database>(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  })
}
