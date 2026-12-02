'use server'

import { z } from 'zod'
import { requireUser, type AppUser } from '@/lib/auth/session'
import { NOTE_MAX_LENGTH } from '@/lib/houses/notes'
import { getLang, getMessages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 집마다 직원이 적는 내부 메모(5단계 작업 6). 공유 화면에는 나가지 않는다.
// 모든 접근은 로그인한 사용자의 클라이언트(RLS)다. 순서는 requireUser() → Zod → DB.
//   * 읽기·넣기: 활성 사용자. 고치기·지우기: 쓴 사람 또는 관리자(DB 정책도 같다).
//   * 쓴 사람(created_by)과 이메일(author)은 DB 트리거가 적는다. 화면이 보낸 값은 쓰지 않는다.
//   * 글은 글자 그대로 저장하고, 화면이 글자로만 그린다(HTML로 해석하지 않는다).
// 메모는 집 저장(saveHouse)과 별개로 바로 저장된다.

export type Note = {
  id: string
  houseId: string
  body: string
  /** 쓴 사람의 이메일(넣는 순간의 값). 계정이 지워졌거나 서버 작업으로 넣었으면 null. */
  author: string | null
  mine: boolean
  /** 고치고 지울 수 있는지: 내 메모이거나 관리자. */
  editable: boolean
  edited: boolean
  createdAt: string
  updatedAt: string
}

const MAX_NOTES = 200
const COLUMNS = 'id, house_id, body, author, created_by, created_at, updated_at'
const FOREIGN_KEY_VIOLATION = '23503'

type NoteRow = {
  id: string
  house_id: string
  body: string
  author: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

const idSchema = z.uuid()
const bodySchema = z.string().trim().min(1).max(NOTE_MAX_LENGTH)

function toNote(row: NoteRow, user: AppUser): Note {
  const mine = row.created_by === user.id
  return {
    id: row.id,
    houseId: row.house_id,
    body: row.body,
    author: row.author,
    mine,
    editable: mine || user.role === 'admin',
    edited: row.updated_at !== row.created_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function messages() {
  return getMessages(await getLang()).errors
}

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined
}

/** 그 집의 메모(오래된 것부터, 200개까지). */
export async function listNotes(houseId: string): Promise<Result<Note[]>> {
  const user = await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(houseId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['houseId'])
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('house_notes')
      .select(COLUMNS)
      .eq('house_id', parsed.data)
      .order('created_at', { ascending: true })
      .limit(MAX_NOTES)
    if (error) return fail('internal', t.internal)
    return ok((data ?? []).map((row) => toNote(row, user)))
  } catch {
    return fail('internal', t.internal)
  }
}

export async function addNote(input: { houseId: string; body: string }): Promise<Result<Note>> {
  const user = await requireUser()
  const t = await messages()
  const houseId = idSchema.safeParse(input?.houseId)
  if (!houseId.success) return fail('validation', t.invalidInput, ['houseId'])
  const body = bodySchema.safeParse(input?.body)
  if (!body.success) return fail('validation', t.noteInvalid, ['body'])
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.from('house_notes').insert({ house_id: houseId.data, body: body.data }).select(COLUMNS).single()
    if (errorCode(error) === FOREIGN_KEY_VIOLATION) return fail('not_found', t.notFound)
    if (error || !data) return fail('internal', t.internal)
    return ok(toNote(data, user))
  } catch {
    return fail('internal', t.internal)
  }
}

/**
 * 메모를 읽어 고칠 수 있는 사람인지 본다. 없으면 not_found, 남의 메모면(관리자가 아니면) forbidden.
 * DB 정책도 같은 것을 막지만, 여기서 먼저 봐야 이유를 알려 줄 수 있다.
 */
async function guard(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
  user: AppUser,
  t: Awaited<ReturnType<typeof messages>>,
): Promise<ReturnType<typeof fail> | null> {
  const found = await supabase.from('house_notes').select('created_by').eq('id', id).maybeSingle()
  if (found.error) return fail('internal', t.internal)
  if (!found.data) return fail('not_found', t.noteNotFound)
  if (found.data.created_by !== user.id && user.role !== 'admin') return fail('forbidden', t.noteForbidden)
  return null
}

/** 메모의 글을 고친다(쓴 사람 또는 관리자). */
export async function updateNote(input: { id: string; body: string }): Promise<Result<Note>> {
  const user = await requireUser()
  const t = await messages()
  const id = idSchema.safeParse(input?.id)
  if (!id.success) return fail('validation', t.invalidInput, ['id'])
  const body = bodySchema.safeParse(input?.body)
  if (!body.success) return fail('validation', t.noteInvalid, ['body'])
  try {
    const supabase = await createClient()
    const denied = await guard(supabase, id.data, user, t)
    if (denied) return denied
    const { data, error } = await supabase.from('house_notes').update({ body: body.data }).eq('id', id.data).select(COLUMNS)
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.noteNotFound)
    return ok(toNote(data[0], user))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 메모를 지운다(쓴 사람 또는 관리자). 되돌릴 수 없다. */
export async function deleteNote(id: string): Promise<Result<{ id: string }>> {
  const user = await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const denied = await guard(supabase, parsed.data, user, t)
    if (denied) return denied
    const { data, error } = await supabase.from('house_notes').delete().eq('id', parsed.data).select('id')
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.noteNotFound)
    return ok({ id: parsed.data })
  } catch {
    return fail('internal', t.internal)
  }
}
