import { describe, expect, it } from 'vitest'
import { checkBudget, checkPdfFile, checkScope, formatBytes, hasPdfHeader } from '@/components/upload-form-check'
import { MAX_BUDGET_USD, MAX_PDF_BYTES, MIN_BUDGET_USD, sanitizePdfName } from '@/lib/analysis/limits'

// 업로드 양식의 입력 검사(작업 D)가 서버 한도(lib/analysis/limits.ts)와 같은 결과를 내는지 본다.

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])
const pdf = (name: string, size = 1000, type = 'application/pdf') => ({ name, size, type })

describe('파일 검사', () => {
  it('보통 PDF는 통과', () => {
    expect(checkPdfFile(pdf('plan-test.pdf'), PDF)).toBeNull()
    expect(checkPdfFile(pdf('도면 1층.PDF'), PDF)).toBeNull()
  })

  it('PDF가 아닌 종류는 거부(type)', () => {
    expect(checkPdfFile(pdf('photo.png', 1000, 'image/png'))).toBe('type')
    // 이름만 .pdf이고 내용이 PDF가 아니다
    expect(checkPdfFile(pdf('fake.pdf'), new TextEncoder().encode('hello'))).toBe('type')
    expect(hasPdfHeader(PDF)).toBe(true)
    expect(hasPdfHeader(new Uint8Array([0x25, 0x50]))).toBe(false)
  })

  it('이름 검사는 sanitizePdfName과 같다', () => {
    const names = [
      'plan.pdf',
      'plan.txt',
      'plan',
      '.hidden.pdf',
      '../../etc/x.pdf',
      'a\\b.pdf',
      ' .pdf',
      `${'a'.repeat(197)}.pdf`,
      `${'a'.repeat(200)}.pdf`,
      '도면.pdf',
      'x\u0000y.pdf',
    ]
    for (const name of names) {
      const serverOk = sanitizePdfName(name) !== null
      expect(checkPdfFile({ name, size: 1000, type: '' }) === null, name).toBe(serverOk)
    }
    expect(checkPdfFile({ name: 'plan.txt', size: 1000, type: '' })).toBe('name')
  })

  it('크기 한도는 MAX_PDF_BYTES와 같다', () => {
    expect(checkPdfFile(pdf('a.pdf', MAX_PDF_BYTES))).toBeNull()
    expect(checkPdfFile(pdf('a.pdf', MAX_PDF_BYTES + 1))).toBe('size')
    expect(checkPdfFile(pdf('a.pdf', 0))).toBe('empty')
  })
})

describe('금액 상한 검사', () => {
  it('범위는 MIN_BUDGET_USD~MAX_BUDGET_USD', () => {
    expect(checkBudget(String(MIN_BUDGET_USD))).toEqual({ ok: true, value: MIN_BUDGET_USD })
    expect(checkBudget(String(MAX_BUDGET_USD))).toEqual({ ok: true, value: MAX_BUDGET_USD })
    expect(checkBudget('20')).toEqual({ ok: true, value: 20 })
    expect(checkBudget(' $12.50 ')).toEqual({ ok: true, value: 12.5 })
    expect(checkBudget('0')).toEqual({ ok: false, problem: 'range' })
    expect(checkBudget('0.99')).toEqual({ ok: false, problem: 'range' })
    expect(checkBudget('500')).toEqual({ ok: false, problem: 'range' })
    expect(checkBudget('100.01')).toEqual({ ok: false, problem: 'range' })
  })

  it('숫자가 아니면 invalid', () => {
    for (const text of ['', 'abc', '-5', '1e2', '20.555', '20,5', 'Infinity']) {
      expect(checkBudget(text), text).toEqual({ ok: false, problem: 'invalid' })
    }
  })
})

describe('크기 글자', () => {
  it('B·KB·MB', () => {
    expect(formatBytes(512, 'en-AU')).toBe('512 B')
    expect(formatBytes(1536, 'en-AU')).toBe('1.5 KB')
    expect(formatBytes(50 * 1024 * 1024, 'en-AU')).toBe('50 MB')
  })
})

describe('도장 범위 검사', () => {
  it('하나 이상 골라야 한다', () => {
    expect(checkScope([])).toBe('empty')
    expect(checkScope(['walls'])).toBeNull()
    expect(checkScope(['ceil', 'walls', 'downpipe'])).toBeNull()
  })
})
