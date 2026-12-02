// 도면 장 목록(sheets). 분석 에이전트가 sheets.json으로 내고, 집과 함께 houses.sheets에 저장한다.
//
// 제목(title)은 고객 도면에서 온 글자다. 화면에서는 글자 그대로만 보여 준다.

export const SHEET_KINDS = ['plan', 'elevation', 'section', 'schedule', 'site', 'roof', 'cover', 'other'] as const
export type SheetKind = (typeof SHEET_KINDS)[number]

/** 쪽 좌표(PDF pt) → 집 원본 좌표(도면 단위): x = scale × pt_x + dx, z = scale × pt_y + dz */
export type SheetTransform = { scale: number; dx: number; dz: number }

export type Sheet = {
  /** 1부터 세는 쪽 번호 */
  page: number
  kind: SheetKind
  title: string
  /** 쪽 크기(PDF pt) */
  width: number
  height: number
  /** 미리보기 PNG의 Storage 경로(previews 버킷) */
  preview?: string
  /** 평면 장이 그리는 층 번호(집 원본의 levels 위치) */
  level?: number
  toHouse?: SheetTransform
}

/** 한 집에 저장하는 장 수의 상한 */
export const MAX_SHEETS = 200

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseTransform(value: unknown): SheetTransform | undefined {
  if (!isRecord(value)) return undefined
  const scale = finite(value.scale)
  const dx = finite(value.dx)
  const dz = finite(value.dz)
  if (scale === null || dx === null || dz === null || scale <= 0) return undefined
  return { scale, dx, dz }
}

/**
 * 에이전트의 sheets.json(배열, 제목은 `title_text`)과 DB 값(제목은 `title`)을 모두 읽는다.
 * 형식이 틀린 장, 같은 쪽이 다시 나온 장은 버리고 쪽 번호 순서로 돌려준다. 던지지 않는다.
 */
export function parseSheets(value: unknown): Sheet[] {
  if (!Array.isArray(value)) return []
  const byPage = new Map<number, Sheet>()
  for (const raw of value) {
    if (byPage.size >= MAX_SHEETS) break
    if (!isRecord(raw)) continue
    const page = finite(raw.page)
    const width = finite(raw.width)
    const height = finite(raw.height)
    if (page === null || !Number.isInteger(page) || page < 1 || page > 2000) continue
    if (width === null || height === null || width <= 0 || height <= 0) continue
    if (byPage.has(page)) continue
    const kind = (SHEET_KINDS as readonly string[]).includes(String(raw.kind)) ? (raw.kind as SheetKind) : 'other'
    const title = typeof raw.title === 'string' ? raw.title : typeof raw.title_text === 'string' ? raw.title_text : ''
    const sheet: Sheet = { page, kind, title: title.slice(0, 300), width, height }
    if (typeof raw.preview === 'string' && raw.preview.length <= 400) sheet.preview = raw.preview
    const level = finite(raw.level)
    if (level !== null && Number.isInteger(level) && level >= 0 && level <= 50) sheet.level = level
    const toHouse = parseTransform(raw.toHouse)
    if (toHouse) sheet.toHouse = toHouse
    byPage.set(page, sheet)
  }
  return [...byPage.values()].sort((a, b) => a.page - b.page)
}

// ── 층별 평면 장과 좌표 변환(도면 겹쳐 보기) ──────────────────────────────

/** 방 직사각형 [x, z, X, Z](x < X, z < Z). 집 원본에서는 도면 단위, 쪽 위에서는 pt */
export type Rect = [number, number, number, number]

export const IDENTITY_TRANSFORM: SheetTransform = { scale: 1, dx: 0, dz: 0 }

export type PlanSheetMatch = {
  sheet: Sheet
  toHouse: SheetTransform
  /** 에이전트가 이 장의 층과 변환을 적었으면 true. 쪽 순서로 짝지어 항등 변환을 쓴 것이면 false */
  aligned: boolean
}

/**
 * 그 층을 그린 평면 장과 변환.
 * 1. `level`이 그 층이고 `toHouse`가 있는 평면 장 → aligned: true
 * 2. `level`만 있는 평면 장(에이전트가 변환을 못 적은 층) → 그 장, 항등 변환, aligned: false
 * 3. 그 밖에는 다른 층으로 적히지 않은 평면 장을 쪽 순서로 층 0, 1, 2…에 짝짓는다 → 항등 변환, aligned: false
 * 평면 장이 모자라면 null.
 */
export function planSheetForLevel(sheets: Sheet[], level: number): PlanSheetMatch | null {
  if (!Number.isInteger(level) || level < 0) return null
  const plans = sheets.filter((s) => s.kind === 'plan').sort((a, b) => a.page - b.page)
  const own = plans.filter((s) => s.level === level)
  const exact = own.find((s) => s.toHouse)
  if (exact?.toHouse) return { sheet: exact, toHouse: exact.toHouse, aligned: true }
  if (own[0]) return { sheet: own[0], toHouse: IDENTITY_TRANSFORM, aligned: false }
  const free = plans.filter((s) => s.level === undefined)
  const paired = free[level]
  return paired ? { sheet: paired, toHouse: IDENTITY_TRANSFORM, aligned: false } : null
}

/** 집 원본 좌표(도면 단위) → 쪽 좌표(pt). pageToHouse의 역변환 */
export function houseToPage(t: SheetTransform, x: number, z: number): { px: number; py: number } {
  return { px: (x - t.dx) / t.scale, py: (z - t.dz) / t.scale }
}

/** 쪽 좌표(pt) → 집 원본 좌표(도면 단위): x = scale × px + dx, z = scale × py + dz */
export function pageToHouse(t: SheetTransform, px: number, py: number): { x: number; z: number } {
  return { x: t.scale * px + t.dx, z: t.scale * py + t.dz }
}

/** 방 직사각형을 쪽 좌표로(겹쳐 그릴 때). scale > 0이라 순서(x < X, z < Z)가 유지된다 */
export function rectsOnPage(t: SheetTransform, rects: Rect[]): Rect[] {
  return rects.map(([x, z, X, Z]) => {
    const a = houseToPage(t, x, z)
    const b = houseToPage(t, X, Z)
    return [a.px, a.py, b.px, b.py]
  })
}

export type RoomOutline = { id: string; name: { ko: string; en: string }; rects: Rect[] }

function parseRect(value: unknown): Rect | null {
  if (!Array.isArray(value) || value.length !== 4) return null
  const [x, z, X, Z] = value.map(finite)
  if (x === null || z === null || X === null || Z === null || !(x < X) || !(z < Z)) return null
  return [x, z, X, Z]
}

/** 집 원본에서 그 층 방들의 이름과 직사각형(집 원본 좌표 그대로). 형식이 틀린 방은 건너뛴다. 던지지 않는다 */
export function roomOutlines(source: unknown, level: number): RoomOutline[] {
  if (!isRecord(source) || !Array.isArray(source.rooms)) return []
  const out: RoomOutline[] = []
  for (const raw of source.rooms) {
    if (!isRecord(raw) || raw.level !== level || typeof raw.id !== 'string' || !raw.id) continue
    if (!Array.isArray(raw.rects) || raw.rects.length === 0) continue
    const rects = raw.rects.map(parseRect).filter((r): r is Rect => r !== null)
    if (rects.length !== raw.rects.length) continue
    const name = isRecord(raw.name) ? raw.name : {}
    const ko = typeof name.ko === 'string' && name.ko ? name.ko : undefined
    const en = typeof name.en === 'string' && name.en ? name.en : undefined
    out.push({ id: raw.id, name: { ko: ko ?? en ?? raw.id, en: en ?? ko ?? raw.id }, rects })
  }
  return out
}

// ── 도면 겹쳐 보기의 방 이름(5단계 작업 7): 겹치는 이름은 숨긴다 ──

/** 글자 폭 어림(em). 한글·한자 같은 전각 글자는 1, 영문·숫자·공백은 0.6. */
export function labelWidthEm(text: string): number {
  let width = 0
  for (const char of text) width += (char.codePointAt(0) ?? 0) >= 0x1100 ? 1 : 0.6
  return width
}

export type OverlayLabel = {
  id: string
  /** 이름을 그릴 자리(쪽 좌표, 글자의 가운데) */
  x: number
  y: number
  text: string
  /** 클수록 먼저 자리를 잡는다(방의 넓이) */
  weight: number
}

/**
 * 화면에 그릴 방 이름의 id. 방이 촘촘하면 이름이 서로 겹치므로, 큰 방부터 자리를 잡고 이미 놓인 이름과 겹치는 것은 숨긴다.
 * 이름은 배율과 상관없이 같은 크기(labelPx)로 그리므로 확대하면(pxPerUnit이 커지면) 더 많이 보인다.
 * keep(고른 방, 포커스가 있는 방)은 언제나 그리고 다른 이름이 자리를 내준다. 숨긴 방도 눌러서 고르면 이름이 보인다.
 * 화면 크기를 아직 모르면(pxPerUnit이 0 이하) 아무것도 숨기지 않는다.
 */
export function pickLabels(labels: OverlayLabel[], opts: { pxPerUnit: number; labelPx: number; keep?: readonly string[] }): Set<string> {
  const { pxPerUnit, labelPx } = opts
  if (!(pxPerUnit > 0)) return new Set(labels.map((label) => label.id))
  const keep = new Set(opts.keep ?? [])
  const gap = 2
  const boxes = labels.map((label) => ({
    id: label.id,
    weight: label.weight,
    kept: keep.has(label.id),
    cx: label.x * pxPerUnit,
    cy: label.y * pxPerUnit,
    // 글자 둘레의 흰 테두리까지 넣은 크기
    w: labelWidthEm(label.text) * labelPx + labelPx * 0.5,
    h: labelPx * 1.35,
  }))
  boxes.sort((a, b) => Number(b.kept) - Number(a.kept) || b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const placed: typeof boxes = []
  for (const box of boxes) {
    const hit = placed.some((p) => Math.abs(p.cx - box.cx) < (p.w + box.w) / 2 + gap && Math.abs(p.cy - box.cy) < (p.h + box.h) / 2 + gap)
    if (box.kept || !hit) placed.push(box)
  }
  return new Set(placed.map((box) => box.id))
}
