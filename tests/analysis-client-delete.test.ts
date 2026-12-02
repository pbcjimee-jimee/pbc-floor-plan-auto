import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { createAnthropicApi } from '@/lib/analysis/client'

// deleteSession(5단계 작업 3): 세션의 도면 PDF 사본과 세션이 만든 산출 파일을 지우고 세션을 지운다.
// - 키트 파일(안내서·도구·생성기)은 다른 세션이 다시 쓰므로 어떤 경우에도 지우지 않는다.
// - 세션에 붙는 파일은 사본이다. 처음 올린 도면 PDF는 세션의 metadata.pdf_file_id에 적혀 있고, 그것도 지운다.
// - 파일을 먼저, 세션을 마지막에 지운다. 파일에서 실패하면 세션이 남아 있어 다시 시도할 때 목록을 또 읽을 수 있다.

const PDF_MOUNT = '/drawings/plans.pdf'
const SESSION = 'sesn_test'

type Resource = { type: string; file_id?: string; mount_path?: string }
type Scoped = { id: string; downloadable?: boolean }

async function* iterate<T>(items: T[]) {
  for (const item of items) yield item
}

function notFound() {
  return Anthropic.APIError.generate(404, { type: 'error', error: { type: 'not_found_error', message: 'gone' } }, 'gone', new Headers())
}

function setup(
  options: { resources?: Resource[]; scoped?: Scoped[]; sessionGone?: boolean; fileErrors?: Record<string, Error>; metadata?: Record<string, string> } = {},
) {
  const calls: string[] = []
  const resources = options.resources ?? [
    { type: 'file', file_id: 'file_guide', mount_path: '/mnt/session/uploads/GUIDE.md' },
    { type: 'file', file_id: 'file_tool', mount_path: '/mnt/session/uploads/tools/fp_extract.py' },
    { type: 'file', file_id: 'file_pdf', mount_path: `/mnt/session/uploads${PDF_MOUNT}` },
  ]
  const scoped = options.scoped ?? [
    { id: 'file_out_house', downloadable: true },
    { id: 'file_out_page', downloadable: true },
    { id: 'file_input_copy', downloadable: false },
  ]
  const client = {
    beta: {
      sessions: {
        resources: {
          list: () => {
            if (options.sessionGone) throw notFound()
            return iterate(resources)
          },
        },
        retrieve: async () => ({ metadata: options.metadata ?? {} }),
        delete: async (id: string) => {
          calls.push(`session:${id}`)
        },
      },
      files: {
        list: () => iterate(scoped),
        delete: async (id: string) => {
          calls.push(`file:${id}`)
          const error = options.fileErrors?.[id]
          if (error) throw error
        },
      },
    },
  }
  return { api: createAnthropicApi(client as unknown as Anthropic), calls }
}

describe('deleteSession', () => {
  it('도면 PDF 사본과 내려받을 수 있는 산출 파일을 지우고, 세션은 마지막에 지운다', async () => {
    const { api, calls } = setup()
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls).toEqual(['file:file_pdf', 'file:file_out_house', 'file:file_out_page', `session:${SESSION}`])
  })

  it('세션에 적어 둔 처음 올린 도면 PDF(metadata.pdf_file_id)도 지운다', async () => {
    const { api, calls } = setup({ metadata: { analysis_id: 'a1', pdf_file_id: 'file_original' } })
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls).toEqual(['file:file_pdf', 'file:file_out_house', 'file:file_out_page', 'file:file_original', `session:${SESSION}`])
  })

  it.each([['파일 ID 모양이 아님', 'not-a-file'], ['키트 파일의 ID', 'file_guide']])('metadata.pdf_file_id가 %s이면 지우지 않는다', async (_name, value) => {
    const { api, calls } = setup({ metadata: { pdf_file_id: value } })
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls).toEqual(['file:file_pdf', 'file:file_out_house', 'file:file_out_page', `session:${SESSION}`])
  })

  it('키트 파일은 세션 범위 목록에 같은 ID로 나와도 지우지 않는다', async () => {
    const { api, calls } = setup({
      scoped: [
        { id: 'file_guide', downloadable: true },
        { id: 'file_tool', downloadable: true },
        { id: 'file_out_house', downloadable: true },
      ],
    })
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls).toEqual(['file:file_pdf', 'file:file_out_house', `session:${SESSION}`])
  })

  it('내려받을 수 없는 세션 파일(올린 입력의 사본)은 지우지 않는다', async () => {
    const { api, calls } = setup({ scoped: [{ id: 'file_input_copy', downloadable: false }] })
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls).toEqual(['file:file_pdf', `session:${SESSION}`])
  })

  it('이미 지워진 세션이면 아무것도 지우지 않고 끝난다', async () => {
    const { api, calls } = setup({ sessionGone: true })
    await expect(api.deleteSession(SESSION, PDF_MOUNT)).resolves.toBeUndefined()
    expect(calls).toEqual([])
  })

  it('이미 지워진 파일(404)은 넘어가고 끝까지 지운다', async () => {
    const { api, calls } = setup({ fileErrors: { file_pdf: notFound() } })
    await api.deleteSession(SESSION, PDF_MOUNT)
    expect(calls[calls.length - 1]).toBe(`session:${SESSION}`)
    expect(calls).toContain('file:file_out_house')
  })

  it('파일을 지우다 실패하면 던지고 세션은 지우지 않는다(다시 시도할 수 있게)', async () => {
    const { api, calls } = setup({ fileErrors: { file_out_house: new Error('503') } })
    await expect(api.deleteSession(SESSION, PDF_MOUNT)).rejects.toThrow('503')
    expect(calls).not.toContain(`session:${SESSION}`)
  })
})
