'use server'

import { cookies } from 'next/headers'
import { z } from 'zod'
import { LANG_COOKIE } from '@/lib/i18n'

const langSchema = z.enum(['ko', 'en'])

// 머리글의 언어 버튼. 쿠키를 바꾸면 Next가 지금 화면을 새 언어로 다시 그려 보낸다.
// 로그인 전 화면에서도 쓰므로 로그인을 요구하지 않는다(언어 쿠키 말고는 아무것도 바꾸지 않는다).
export async function setLanguage(formData: FormData): Promise<void> {
  const parsed = langSchema.safeParse(formData.get('lang'))
  if (!parsed.success) return

  const cookieStore = await cookies()
  cookieStore.set(LANG_COOKIE, parsed.data, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  })
}
