import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  IDENTITY_TRANSFORM,
  houseToPage,
  pageToHouse,
  parseSheets,
  planSheetForLevel,
  rectsOnPage,
  roomOutlines,
  type Sheet,
  labelWidthEm,
  pickLabels,
} from '@/lib/houses/sheets'

// 도면 장 목록과 층별 평면 장·좌표 변환(lib/houses/sheets.ts).
const sample = JSON.parse(readFileSync(resolve(__dirname, '../houses/sample-plan-only/house.json'), 'utf8')) as unknown

const page = (n: number, kind: string, extra: Record<string, unknown> = {}) => ({
  page: n, width: 1000, height: 700, kind, title_text: `p${n}`, ...extra,
})

describe('parseSheets', () => {
  it('에이전트의 title_text와 DB의 title을 모두 읽는다', () => {
    const got = parseSheets([
      { page: 1, width: 10, height: 20, kind: 'cover', title_text: 'A-000 | COVER', segments: 3, confidence: 0.9 },
      { page: 2, width: 10, height: 20, kind: 'plan', title: 'Ground plan', preview: 'h1/page-02.png' },
    ])
    expect(got).toEqual([
      { page: 1, kind: 'cover', title: 'A-000 | COVER', width: 10, height: 20 },
      { page: 2, kind: 'plan', title: 'Ground plan', width: 10, height: 20, preview: 'h1/page-02.png' },
    ])
  })

  it('틀린 장은 버리고 쪽 순서로, 같은 쪽은 처음 것만 남긴다', () => {
    const got = parseSheets([
      page(3, 'plan'),
      page(1, 'plan', { title_text: 'first' }),
      page(1, 'plan', { title_text: 'again' }),
      { page: 0, width: 10, height: 10 },
      { page: 2.5, width: 10, height: 10 },
      { page: 4, width: -1, height: 10 },
      { page: 5, width: 10 },
      'not a sheet',
      null,
      page(6, 'mystery'),
    ])
    expect(got.map((s) => s.page)).toEqual([1, 3, 6])
    expect(got[0].title).toBe('first')
    expect(got[2].kind).toBe('other')
  })

  it('level과 toHouse를 읽고, 틀린 변환은 버린다', () => {
    const [a, b, c] = parseSheets([
      page(1, 'plan', { level: 0, toHouse: { scale: 1, dx: 0, dz: 0 } }),
      page(2, 'plan', { level: 1, toHouse: { scale: 0, dx: 0, dz: 0 } }),
      page(3, 'plan', { level: -1, toHouse: { scale: '1', dx: 0, dz: 0 } }),
    ])
    expect(a).toMatchObject({ level: 0, toHouse: { scale: 1, dx: 0, dz: 0 } })
    expect(b.level).toBe(1)
    expect(b.toHouse).toBeUndefined()
    expect(c.level).toBeUndefined()
    expect(c.toHouse).toBeUndefined()
  })

  it('배열이 아니면 빈 목록', () => {
    for (const v of [null, undefined, 3, 'x', { sheets: [] }]) expect(parseSheets(v)).toEqual([])
  })
})

describe('planSheetForLevel', () => {
  it('level·toHouse가 적힌 평면 장을 쓴다(aligned)', () => {
    const sheets = parseSheets([
      page(1, 'cover'),
      page(3, 'plan', { level: 1, toHouse: { scale: 1, dx: 0, dz: 0 } }),
      page(4, 'plan', { level: 0, toHouse: { scale: 2, dx: 50, dz: -10 } }),
    ])
    expect(planSheetForLevel(sheets, 0)).toEqual({ sheet: sheets[2], toHouse: { scale: 2, dx: 50, dz: -10 }, aligned: true })
    expect(planSheetForLevel(sheets, 1)?.sheet.page).toBe(3)
    expect(planSheetForLevel(sheets, 1)?.aligned).toBe(true)
  })

  it('적힌 것이 없으면 평면 장을 쪽 순서로 층에 짝짓고 항등 변환', () => {
    const sheets = parseSheets([page(5, 'plan'), page(2, 'elevation'), page(3, 'plan')])
    expect(planSheetForLevel(sheets, 0)).toEqual({ sheet: sheets[1], toHouse: IDENTITY_TRANSFORM, aligned: false })
    expect(planSheetForLevel(sheets, 1)?.sheet.page).toBe(5)
  })

  it('level만 있는 장은 그 장을 항등 변환으로, 다른 층으로 적힌 장은 짝짓기에서 뺀다', () => {
    const sheets = parseSheets([
      page(2, 'plan', { level: 1 }),
      page(3, 'plan'),
    ])
    expect(planSheetForLevel(sheets, 1)).toMatchObject({ sheet: { page: 2 }, aligned: false })
    expect(planSheetForLevel(sheets, 0)).toMatchObject({ sheet: { page: 3 }, aligned: false })
  })

  it('평면 장이 모자란 층과 틀린 층 번호는 null', () => {
    const sheets = parseSheets([page(1, 'plan'), page(2, 'section')])
    expect(planSheetForLevel(sheets, 0)?.sheet.page).toBe(1)
    expect(planSheetForLevel(sheets, 1)).toBeNull()
    expect(planSheetForLevel(sheets, -1)).toBeNull()
    expect(planSheetForLevel(sheets, 0.5)).toBeNull()
    expect(planSheetForLevel([], 0)).toBeNull()
  })
})

describe('좌표 변환', () => {
  const t = { scale: 1.5, dx: 562.05, dz: -13.45 }

  it('houseToPage와 pageToHouse는 서로 역변환', () => {
    for (const [x, z] of [[0, 0], [790.9, 357.2], [-12.5, 1e4]]) {
      const p = houseToPage(t, x, z)
      const back = pageToHouse(t, p.px, p.py)
      expect(back.x).toBeCloseTo(x, 9)
      expect(back.z).toBeCloseTo(z, 9)
    }
    expect(pageToHouse(t, 10, 20)).toEqual({ x: 1.5 * 10 + 562.05, z: 1.5 * 20 - 13.45 })
    expect(houseToPage(IDENTITY_TRANSFORM, 12, 34)).toEqual({ px: 12, py: 34 })
  })

  it('rectsOnPage는 직사각형 네 값을 쪽 좌표로 바꾼다', () => {
    const [r] = rectsOnPage({ scale: 2, dx: 100, dz: 50 }, [[100, 50, 300, 250]])
    expect(r).toEqual([0, 0, 100, 100])
    expect(rectsOnPage(IDENTITY_TRANSFORM, [[1, 2, 3, 4]])).toEqual([[1, 2, 3, 4]])
  })
})

describe('roomOutlines', () => {
  it('시험 집 1층의 방 3개를 집 원본 좌표 그대로 낸다', () => {
    const rooms = roomOutlines(sample, 0)
    expect(rooms.map((r) => r.id)).toEqual(['living', 'bed', 'bath'])
    expect(rooms[0]).toEqual({ id: 'living', name: { ko: '거실', en: 'Living' }, rects: [[0, 0, 500, 400]] })
    // 한쪽 이름만 있으면 그 이름으로 채운다
    expect(rooms[1].name).toEqual({ ko: '침실', en: '침실' })
    expect(rooms[2].name).toEqual({ ko: 'Bathroom', en: 'Bathroom' })
    expect(roomOutlines(sample, 1)).toEqual([])
  })

  it('틀린 입력에 던지지 않고 틀린 방은 건너뛴다', () => {
    for (const v of [null, undefined, 1, 'x', [], { rooms: 'no' }, { rooms: [null, 3] }]) {
      expect(() => roomOutlines(v, 0)).not.toThrow()
      expect(roomOutlines(v, 0)).toEqual([])
    }
    const got = roomOutlines({
      rooms: [
        { level: 0, id: 'ok', rects: [[0, 0, 1, 1]] },
        { level: 0, id: 'flipped', rects: [[1, 0, 0, 1]] },
        { level: 0, id: 'short', rects: [[0, 0, 1]] },
        { level: 0, id: 'text', rects: [['0', 0, 1, 1]] },
        { level: 0, id: 'empty', rects: [] },
        { level: 0, rects: [[0, 0, 1, 1]] },
        { level: '0', id: 'lvl', rects: [[0, 0, 1, 1]] },
      ],
    }, 0)
    expect(got).toEqual([{ id: 'ok', name: { ko: 'ok', en: 'ok' }, rects: [[0, 0, 1, 1]] }])
  })

  it('시험 집 방을 항등 변환으로 쪽 위에 놓으면 그대로다', () => {
    const sheet: Sheet = { page: 1, kind: 'plan', title: '', width: 1000, height: 700, level: 0, toHouse: IDENTITY_TRANSFORM }
    const match = planSheetForLevel([sheet], 0)
    expect(match?.aligned).toBe(true)
    const onPage = roomOutlines(sample, 0).flatMap((r) => rectsOnPage(match!.toHouse, r.rects))
    expect(onPage.every(([x, z, X, Z]) => x >= 0 && z >= 0 && X <= sheet.width && Z <= sheet.height)).toBe(true)
  })
})

// 도면 겹쳐 보기의 방 이름(5단계 작업 7): 겹치는 이름은 숨기고, 확대하면 더 보인다.
describe('pickLabels', () => {
  const opts = { pxPerUnit: 1, labelPx: 12 }
  const label = (id: string, x: number, y: number, text = '방', weight = 1) => ({ id, x, y, text, weight })

  it('서로 떨어진 이름은 모두 보인다', () => {
    expect([...pickLabels([label('a', 0, 0), label('b', 100, 0), label('c', 0, 100)], opts)].sort()).toEqual(['a', 'b', 'c'])
  })

  it('겹치면 큰 방(weight)의 이름만 남긴다', () => {
    const shown = pickLabels([label('small', 0, 0, '욕실', 1), label('big', 5, 2, '거실', 9)], opts)
    expect([...shown]).toEqual(['big'])
  })

  it('고른 방과 포커스가 있는 방의 이름은 겹쳐도 보인다(다른 이름이 자리를 내준다)', () => {
    const labels = [label('small', 0, 0, '욕실', 1), label('big', 5, 2, '거실', 9)]
    expect([...pickLabels(labels, { ...opts, keep: ['small'] })]).toEqual(['small'])
    expect([...pickLabels(labels, { ...opts, keep: ['small', 'big'] })].sort()).toEqual(['big', 'small'])
  })

  it('확대하면(pxPerUnit이 커지면) 겹치던 이름이 떨어져 모두 보인다', () => {
    const labels = [label('a', 0, 0, '침실 1'), label('b', 20, 0, '침실 2')]
    expect(pickLabels(labels, opts).size).toBe(1)
    expect(pickLabels(labels, { ...opts, pxPerUnit: 4 }).size).toBe(2)
  })

  it('긴 이름은 더 넓은 자리를 차지한다(한글은 한 글자가 영문보다 넓다)', () => {
    expect(labelWidthEm('거실')).toBeGreaterThan(labelWidthEm('ab'))
    const far = [label('a', 0, 0, 'WC'), label('b', 40, 0, 'WC')]
    expect(pickLabels(far, opts).size).toBe(2)
    const long = [label('a', 0, 0, '마스터 베드룸 드레스룸'), label('b', 40, 0, 'WC')]
    expect(pickLabels(long, opts).size).toBe(1)
  })

  it('세로로만 떨어진 이름: 글자 높이보다 멀면 모두 보인다', () => {
    expect(pickLabels([label('a', 0, 0), label('b', 0, 10)], opts).size).toBe(1)
    expect(pickLabels([label('a', 0, 0), label('b', 0, 30)], opts).size).toBe(2)
  })

  it('같은 조건이면 결과가 순서에 흔들리지 않는다(id 순)', () => {
    const labels = [label('b', 0, 0), label('a', 1, 1)]
    expect([...pickLabels(labels, opts)]).toEqual(['a'])
    expect([...pickLabels([...labels].reverse(), opts)]).toEqual(['a'])
  })

  it('빈 목록, 화면 크기를 아직 모를 때(pxPerUnit 0)는 아무것도 숨기지 않는다', () => {
    expect(pickLabels([], opts).size).toBe(0)
    expect(pickLabels([label('a', 0, 0), label('b', 0, 0)], { ...opts, pxPerUnit: 0 }).size).toBe(2)
  })
})
