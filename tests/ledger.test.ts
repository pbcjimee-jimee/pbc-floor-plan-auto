import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { CATS, emptyEstimate, type Estimate } from '@/lib/houses/estimate'
import { excludeKey, includedRows, ledgerTotals, type LedgerRow } from '@/lib/houses/ledger'

// 장부 합계(lib/houses/ledger.ts). 뷰어와 같은 규칙: 제외 키, 켜진 옵션 항목, 층 필터, 문짝 산정 방식, 페인트 양.

const model = {
  rows: [
    { l: 0, c: 'walls', o: 'bed1', n: 10 },
    { l: 0, c: 'walls', o: 'bed1', n: 5 },
    { l: 0, c: 'ceil', o: 'bed1', n: 12 },
    { l: 0, c: 'walls', o: 'hall', n: 8 },
    { l: 0, c: 'doors', o: 'D1-1', n: 3.5 },
    { l: 1, c: 'doors', o: 'D1-2', n: 3.5 },
    { l: 1, c: 'eaves', o: 'eaves', n: 20 },
    { l: 1, c: 'clad', o: 'facS', n: 30 },
    { l: 1, c: 'tile', o: 'bath', n: 9 },
  ],
}

function estimate(patch: Partial<Estimate> = {}): Estimate {
  return { ...emptyEstimate(), ...patch }
}

const item = (patch: Partial<Estimate['items'][number]>) => ({
  id: 'opt-1',
  name: { ko: '발코니 바닥 하부', en: 'Balcony underside' },
  cat: 'eaves' as const,
  level: 1,
  area: 9.8,
  on: true,
  ...patch,
})

describe('ledgerTotals', () => {
  it('분류별 면적을 더한다(tile 등 도장하지 않는 분류는 세지 않는다)', () => {
    const t = ledgerTotals(model, estimate())
    expect(t.areas).toEqual({ walls: 23, ceil: 12, doors: 7, clad: 30, eaves: 20 })
    expect(t.doorCount).toBe(2)
    expect(t.amount).toBeNull()
  })

  it('"층|대상ID|분류" 제외 키는 그 대상의 그 분류 줄만 뺀다', () => {
    const t = ledgerTotals(model, estimate({ exclude: ['0|bed1|walls'] }))
    expect(t.areas.walls).toBe(8)
    expect(t.areas.ceil).toBe(12) // 같은 방의 천장은 그대로
  })

  it('"*|*|분류"는 그 분류 전체(모든 층, 옵션 항목 포함)를 뺀다', () => {
    const t = ledgerTotals(model, estimate({ exclude: ['*|*|eaves'], items: [item({})] }))
    expect(t.areas.eaves).toBe(0)
    expect(t.areas.clad).toBe(30)
  })

  it('켜진 옵션 항목만 그 분류·층에 더한다', () => {
    const items = [item({}), item({ id: 'opt-2', area: 6.5, on: false }), item({ id: 'opt-3', cat: 'clad', level: 0, area: 8.4 })]
    const all = ledgerTotals(model, estimate({ items }))
    expect(all.areas.eaves).toBeCloseTo(29.8, 10)
    expect(all.areas.clad).toBeCloseTo(38.4, 10)
    expect(ledgerTotals(model, estimate({ items }), 1).areas.eaves).toBeCloseTo(29.8, 10)
    expect(ledgerTotals(model, estimate({ items }), 0).areas).toEqual({ walls: 23, ceil: 12, doors: 3.5, clad: 8.4, eaves: 0 })
  })

  it('층 필터는 그 층의 줄만 더한다', () => {
    expect(ledgerTotals(model, estimate(), 0).areas).toEqual({ walls: 23, ceil: 12, doors: 3.5, clad: 0, eaves: 0 })
    expect(ledgerTotals(model, estimate(), 1).doorCount).toBe(1)
    expect(ledgerTotals(model, estimate(), 2).areas).toEqual({ walls: 0, ceil: 0, doors: 0, clad: 0, eaves: 0 })
  })

  it('페인트 양 = 면적 × 횟수 ÷ 도포율(횟수 기본 2)', () => {
    const t = ledgerTotals(model, estimate({ coats: { walls: 3 }, spread: 12 }))
    expect(t.litres.walls).toBeCloseTo((23 * 3) / 12, 10)
    expect(t.litres.ceil).toBeCloseTo((12 * 2) / 12, 10)
    expect(t.litres.eaves).toBeCloseTo((20 * 2) / 12, 10)
  })

  it('doorMode: area는 면적 × 단가, count는 서로 다른 문짝 수 × 개당 단가', () => {
    const rates = { walls: 10, doors: 100 }
    expect(ledgerTotals(model, estimate({ rates })).amount).toBeCloseTo(23 * 10 + 7 * 100, 10)
    const count = ledgerTotals(model, estimate({ rates, doorMode: 'count' }))
    expect(count.doorCount).toBe(2)
    expect(count.amount).toBeCloseTo(23 * 10 + 2 * 100, 10)
    // 문짝을 하나 제외하고 문 옵션 항목을 하나 켜면 개수도 따라간다.
    const changed = ledgerTotals(
      model,
      estimate({ rates, doorMode: 'count', exclude: ['1|D1-2|doors'], items: [item({ id: 'D4', cat: 'doors', area: 6.53 })] }),
    )
    expect(changed.doorCount).toBe(2)
    expect(changed.areas.doors).toBeCloseTo(3.5 + 6.53, 10)
  })

  it('단가가 있어도 수량이 0인 분류는 금액에 넣지 않고, 그런 분류뿐이면 null', () => {
    expect(ledgerTotals(model, estimate({ rates: { walls: 10 }, exclude: ['*|*|walls'] })).amount).toBeNull()
    expect(ledgerTotals(model, estimate({ rates: { walls: null, ceil: 2 } })).amount).toBe(24)
  })
})

// Bellara(eval/reference/bellara-house.json)를 생성기로 돌린 모델로 확인한다(Review Focus 4).
describe('Bellara 장부', () => {
  let bellara: { rows: (LedgerRow & Record<string, unknown>)[] }

  beforeAll(() => {
    const root = resolve(__dirname, '..')
    const dir = mkdtempSync(join(tmpdir(), 'fpa-ledger-'))
    try {
      const out = join(dir, 'model.json')
      const run = spawnSync(
        process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
        ['-m', 'fpgen', join(root, 'eval/reference/bellara-house.json'), '-o', out],
        { cwd: root, env: { ...process.env, PYTHONPATH: join(root, 'generator'), PYTHONIOENCODING: 'utf-8' }, encoding: 'utf8' },
      )
      if (run.status !== 0) throw new Error(`생성기 실패: ${run.error?.message ?? ''}${run.stderr ?? ''}`)
      bellara = JSON.parse(readFileSync(out, 'utf8'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it('제외 없이 합계 1,140.3 m², 문짝 10개', () => {
    const t = ledgerTotals(bellara, estimate())
    const total = CATS.reduce((s, c) => s + t.areas[c], 0)
    expect(total).toBeCloseTo(1140.3, 1)
    expect(t.doorCount).toBe(10)
  })

  it('거실 벽과 이브스 전체를 빼면 분류별 합 = 남은 장부 줄의 합', () => {
    const est = estimate({ exclude: ['1|living|walls', '*|*|eaves'] })
    const t = ledgerTotals(bellara, est)
    const remaining = bellara.rows.filter((r) => r.c !== 'eaves' && !(r.l === 1 && r.o === 'living' && r.c === 'walls'))
    for (const c of CATS) {
      const expected = remaining.filter((r) => r.c === c).reduce((s, r) => s + r.n, 0)
      expect(t.areas[c]).toBeCloseTo(expected, 9)
    }
    const living = bellara.rows.filter((r) => r.l === 1 && r.o === 'living' && r.c === 'walls').reduce((s, r) => s + r.n, 0)
    expect(living).toBeGreaterThan(50)
    expect(t.areas.eaves).toBe(0)
    expect(t.areas.walls).toBeCloseTo(ledgerTotals(bellara, estimate()).areas.walls - living, 9)
    // 합계에 들어간 줄은 제외 키에 걸리지 않는다.
    expect(includedRows(bellara, est).some((r) => est.exclude.includes(excludeKey(r)) || r.c === 'eaves')).toBe(false)
  })
})
