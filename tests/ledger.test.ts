import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyEstimate, type Estimate } from '@/lib/houses/estimate'
import { LEGACY_SCOPE, PAINT_CATS, type PaintCat } from '@/lib/houses/paint-scope'
import { excludeKey, includedRows, ledgerTotals, modelRows, type LedgerRow } from '@/lib/houses/ledger'

// 장부 합계(lib/houses/ledger.ts). 뷰어와 같은 규칙: 도장 범위, 제외 키, 켜진 옵션 항목, 층 필터, 개수.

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

// 범위가 없는 예전 집이 칠하는 5개 분류(LEGACY_SCOPE와 같다).
const LEGACY = ['walls', 'ceil', 'doors', 'clad', 'eaves'] as const

function estimate(patch: Partial<Estimate> = {}): Estimate {
  return { ...emptyEstimate(), ...patch }
}

/** 18개 분류가 모두 0인 면적에 patch를 덮는다. */
function areas(patch: Partial<Record<PaintCat, number>> = {}): Record<PaintCat, number> {
  return { ...(Object.fromEntries(PAINT_CATS.map((c) => [c, 0])) as Record<PaintCat, number>), ...patch }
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
    expect(t.areas).toEqual(areas({ walls: 23, ceil: 12, doors: 7, clad: 30, eaves: 20 }))
    expect(t.counts.doors).toBe(2)
    expect(t.areaM2).toBeCloseTo(92, 10)
    expect(t.lengthM).toBe(0)
    // 금액·페인트 양은 Calculate 브랜치로 옮겼다. 합계는 면적·길이와 개수뿐이다.
    expect(Object.keys(t).sort()).toEqual(['areaM2', 'areas', 'counts', 'lengthM'])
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
    expect(ledgerTotals(model, estimate({ items }), 0).areas).toEqual(areas({ walls: 23, ceil: 12, doors: 3.5, clad: 8.4 }))
  })

  it('층 필터는 그 층의 줄만 더한다', () => {
    expect(ledgerTotals(model, estimate(), 0).areas).toEqual(areas({ walls: 23, ceil: 12, doors: 3.5 }))
    expect(ledgerTotals(model, estimate(), 1).counts.doors).toBe(1)
    expect(ledgerTotals(model, estimate(), 2).areas).toEqual(areas())
  })

  it('문짝 수는 합계에 들어간 서로 다른 문짝 수다(제외와 옵션 항목을 따라간다)', () => {
    expect(ledgerTotals(model, estimate()).counts.doors).toBe(2)
    const changed = ledgerTotals(
      model,
      estimate({ exclude: ['1|D1-2|doors'], items: [item({ id: 'D4', cat: 'doors', area: 6.53 })] }),
    )
    expect(changed.counts.doors).toBe(2)
    expect(changed.areas.doors).toBeCloseTo(3.5 + 6.53, 10)
    expect(ledgerTotals(model, estimate({ exclude: ['*|*|doors'] })).counts.doors).toBe(0)
  })
})

// 도장 범위(estimate.scope). 계획 2026-12-04-paint-scope-selection.md 작업 1, Review Focus 1·3.
describe('도장 범위', () => {
  const scoped = {
    rows: [
      ...model.rows,
      { l: 0, c: 'win', o: 'W1', n: 2 },
      { l: 0, c: 'arch', o: 'W1', n: 5.6 },
      { l: 1, c: 'doorsExt', o: 'D1-2', n: 1.75 },
      { l: 1, c: 'winExt', o: 'W2', n: 1.2 },
      { l: 1, c: 'downpipe', o: 'DP1', n: 4.5, u: 'm' as const },
      { l: 1, c: 'downpipe', o: 'DP2', n: 2.8, u: 'm' as const },
      { l: 2, c: 'gutter', o: 'fascia', n: 12.5, u: 'm' as const },
    ],
  }

  it('범위에 없는 분류의 줄은 합계에 넣지 않는다(옵션 항목도)', () => {
    const items = [item({ id: 'opt-c', cat: 'clad', area: 8 })]
    const t = ledgerTotals(scoped, estimate({ scope: ['ceil', 'win'], items }))
    expect(t.areas).toEqual(areas({ ceil: 12, win: 2 }))
    expect(t.areaM2).toBe(14)
    expect(t.counts).toEqual({ doors: 0, windows: 1, downpipes: 0 })
    expect(includedRows(scoped, estimate({ scope: ['ceil', 'win'], items })).every((r) => r.c === 'ceil' || r.c === 'win')).toBe(true)
  })

  it('범위가 비면 아무것도 세지 않는다', () => {
    const t = ledgerTotals(scoped, estimate({ scope: [] }))
    expect(t.areas).toEqual(areas())
    expect([t.areaM2, t.lengthM]).toEqual([0, 0])
  })

  it('길이 분류(u: m)는 lengthM에만 더하고 m²와 섞지 않는다', () => {
    const t = ledgerTotals(scoped, estimate({ scope: ['walls', 'gutter', 'downpipe', 'arch'] }))
    expect(t.areas.gutter).toBe(12.5)
    expect(t.lengthM).toBeCloseTo(12.5 + 4.5 + 2.8 + 5.6, 10)
    expect(t.areaM2).toBe(23)
    expect(ledgerTotals(scoped, estimate({ scope: ['gutter'] })).areaM2).toBe(0)
  })

  it('개수: 문은 doors·doorsExt, 창은 win·winExt, 다운파이프는 downpipe의 서로 다른 층|대상', () => {
    const all = ledgerTotals(scoped, estimate({ scope: [...PAINT_CATS] }))
    // D1-2는 1층에 doors 줄과 doorsExt 줄이 둘 다 있어도 한 개다.
    expect(all.counts).toEqual({ doors: 2, windows: 2, downpipes: 2 })
    expect(ledgerTotals(scoped, estimate({ scope: ['doorsExt', 'winExt'] })).counts).toEqual({ doors: 1, windows: 1, downpipes: 0 })
    expect(ledgerTotals(scoped, estimate({ scope: ['downpipe'], exclude: ['1|DP2|downpipe'] })).counts.downpipes).toBe(1)
  })

  // Bellara의 다운파이프는 대상이 모두 drain이다(기준 면 키). 생성기는 다운파이프마다 줄을 하나씩 내므로 줄 수로 센다.
  it('다운파이프 개수는 남은 downpipe 줄의 수다(같은 층·같은 대상이어도 줄마다 하나)', () => {
    const drains = {
      rows: [
        { l: 1, c: 'downpipe', o: 'drain', n: 2.7, u: 'm' as const },
        { l: 2, c: 'downpipe', o: 'drain', n: 5.4, u: 'm' as const },
        { l: 2, c: 'downpipe', o: 'drain', n: 5.4, u: 'm' as const },
        { l: 2, c: 'downpipe', o: 'drain', n: 5.1, u: 'm' as const },
      ],
    }
    const scope: PaintCat[] = ['downpipe']
    expect(ledgerTotals(drains, estimate({ scope })).counts.downpipes).toBe(4)
    expect(ledgerTotals(drains, estimate({ scope }), 2).counts.downpipes).toBe(3)
    // 제외 키 "층|drain|downpipe"는 그 층의 다운파이프 줄을 모두 뺀다.
    const t = ledgerTotals(drains, estimate({ scope, exclude: ['2|drain|downpipe'] }))
    expect(t.counts.downpipes).toBe(1)
    expect(t.lengthM).toBeCloseTo(2.7, 10)
    expect(ledgerTotals(drains, estimate({ scope, exclude: ['*|*|downpipe'] })).counts.downpipes).toBe(0)
  })
})

// 외부 도면이 없는 집(meta.has.exterior === false). 생성기는 외벽 줄을 늘 내지만 높이가 도면 값이 아니므로
// 생성기의 clad·render·brick 줄은 없는 것으로 본다. 사람이 넣은 옵션 항목은 그대로 센다.
describe('외부 도면이 없는 집', () => {
  const rows = [
    { l: 0, c: 'walls', o: 'bed1', n: 10 },
    { l: 0, c: 'clad', o: 'facN', n: 30 },
    { l: 0, c: 'render', o: 'facS', n: 20 },
    { l: 1, c: 'brick', o: 'facE', n: 15 },
    { l: 1, c: 'eaves', o: 'eaves', n: 8 },
  ]
  const scope: PaintCat[] = ['walls', 'clad', 'render', 'brick', 'eaves']
  const noExt = { rows, meta: { has: { exterior: false } } }

  it('범위에 외벽이 있어도 생성기 외벽 줄은 0이고 areaM2에 들어가지 않는다', () => {
    const t = ledgerTotals(noExt, estimate({ scope }))
    expect(t.areas).toEqual(areas({ walls: 10, eaves: 8 }))
    expect(t.areaM2).toBe(18)
    expect(includedRows(noExt, estimate({ scope })).some((r) => ['clad', 'render', 'brick'].includes(r.c))).toBe(false)
    // 범위가 없는 예전 집도 같은 규칙이다(clad는 예전 5개에 든다).
    expect(ledgerTotals(noExt, estimate()).areas.clad).toBe(0)
  })

  it('같은 분류의 켜진 옵션 항목은 그대로 센다', () => {
    const items = [item({ id: 'opt-clad', cat: 'clad', level: 0, area: 12 }), item({ id: 'opt-off', cat: 'render', area: 5, on: false })]
    const t = ledgerTotals(noExt, estimate({ scope, items }))
    expect(t.areas).toEqual(areas({ walls: 10, clad: 12, eaves: 8 }))
    expect(t.areaM2).toBe(30)
  })

  it('modelRows는 외부 도면이 없으면 외벽 줄을 뺀 생성기 줄이다', () => {
    expect(modelRows(noExt).map((r) => r.c)).toEqual(['walls', 'eaves'])
    expect(modelRows({ rows })).toEqual(rows)
    expect(modelRows({ rows, meta: { has: { exterior: true } } })).toEqual(rows)
  })

  it('has.exterior가 true거나 meta·has가 없으면 지금과 같다', () => {
    const expected = areas({ walls: 10, clad: 30, render: 20, brick: 15, eaves: 8 })
    for (const m of [{ rows }, { rows, meta: { has: { exterior: true } } }, { rows, meta: {} }, { rows, meta: { has: {} } }]) {
      expect(ledgerTotals(m, estimate({ scope })).areas).toEqual(expected)
    }
  })
})

// Bellara 기준 모델(houses/bellara/baseline-model.json). 생성기를 돌리지 않고 저장된 모델을 그대로 읽는다.
describe('Bellara 기준 모델과 도장 범위', () => {
  const baseline: { rows: LedgerRow[] } = JSON.parse(
    readFileSync(resolve(__dirname, '..', 'houses/bellara/baseline-model.json'), 'utf8'),
  )

  it('범위가 없으면 지금 합계 그대로다(Review Focus 1)', () => {
    const t = ledgerTotals(baseline, estimate())
    const expected = { walls: 541.7, ceil: 225.6, doors: 37.46, clad: 138.64, eaves: 69.87 }
    for (const c of LEGACY) expect(t.areas[c]).toBeCloseTo(expected[c], 2)
    expect(t.areaM2).toBeCloseTo(LEGACY.reduce((s, c) => s + t.areas[c], 0), 9)
    expect(t.areaM2).toBeCloseTo(1013.27, 1)
    expect(t.areas.render).toBe(0)
    expect(t.lengthM).toBe(0)
  })

  it('범위에 render를 더하면 렌더 186.29 m²가 들어간다', () => {
    const t = ledgerTotals(baseline, estimate({ scope: [...LEGACY_SCOPE, 'render'] }))
    expect(t.areas.render).toBeCloseTo(186.29, 2)
    expect(t.areaM2).toBeCloseTo(ledgerTotals(baseline, estimate()).areaM2 + t.areas.render, 9)
  })

  it('범위에서 walls를 빼면 실내 벽은 0이다', () => {
    const t = ledgerTotals(baseline, estimate({ scope: LEGACY_SCOPE.filter((c) => c !== 'walls') }))
    expect(t.areas.walls).toBe(0)
    expect(t.areas.ceil).toBeCloseTo(225.6, 2)
  })

  it('범위에 clad가 있어도 *|*|clad 제외가 걸리면 0이다', () => {
    const t = ledgerTotals(baseline, estimate({ scope: ['clad', 'render'], exclude: ['*|*|clad'] }))
    expect(t.areas.clad).toBe(0)
    expect(t.areas.render).toBeCloseTo(186.29, 2)
  })

  it('길이 줄 {l:2, c:gutter, n:12.5, u:m}은 lengthM에만 더해진다(Review Focus 3)', () => {
    const withGutter = { rows: [...baseline.rows, { l: 2, c: 'gutter', o: 'fascia', n: 12.5, u: 'm' as const }] }
    const est = estimate({ scope: [...LEGACY_SCOPE, 'gutter'] })
    const t = ledgerTotals(withGutter, est)
    expect(t.lengthM).toBe(12.5)
    expect(t.areaM2).toBeCloseTo(ledgerTotals(baseline, est).areaM2, 9)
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
    expect(t.areaM2).toBeCloseTo(1140.3, 1)
    expect(t.counts.doors).toBe(10)
    // 견적 기능을 뺀 뒤에도 분류별 면적은 그대로다(5단계 작업 2, Review Focus 2). 화면에 보이던 값(소수 한 자리).
    const shown = { walls: 541.7, ceil: 225.6, doors: 37.5, clad: 265.7, eaves: 69.9 }
    for (const c of LEGACY) expect(Math.abs(t.areas[c] - shown[c])).toBeLessThan(0.05)
  })

  it('거실 벽과 이브스 전체를 빼면 분류별 합 = 남은 장부 줄의 합', () => {
    const est = estimate({ exclude: ['1|living|walls', '*|*|eaves'] })
    const t = ledgerTotals(bellara, est)
    const remaining = bellara.rows.filter((r) => r.c !== 'eaves' && !(r.l === 1 && r.o === 'living' && r.c === 'walls'))
    for (const c of LEGACY) {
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
