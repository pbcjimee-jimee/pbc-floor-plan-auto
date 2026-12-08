'use client'

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { getSheetPreviewUrls } from '@/lib/actions/houses'
import { pickLabels, planSheetForLevel, rectsOnPage, roomOutlines, type Rect } from '@/lib/houses/sheets'
import { editableLevels, editableRooms } from '@/lib/houses/source-edit'
import type { Lang, Messages } from '@/lib/i18n'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'
import { fallbackLang, pickedText } from './picked-text'

// 도면 겹쳐 보기(4단계 작업 E, 보기 전용). HouseEditor의 overlayPanel 자리, 접힌 채로 시작한다.
// - 펼칠 때 미리보기 이미지의 서명된 주소(getSheetPreviewUrls, 1시간)를 받아 온다.
// - 고른 층의 평면 장(planSheetForLevel)의 이미지를 깔고, 그 위에 SVG로 그 층 방 직사각형을 그린다.
//   rectsOnPage(toHouse, rects)로 쪽 좌표(pt)로 바꾸고 SVG viewBox를 쪽 크기로 두면 이미지와 같은 좌표가 된다.
// - 이미지가 없거나 아직 안 왔으면 방만 그리지 않는다(도면 없이 겹쳐 보기는 뜻이 없다).
// - 확대·축소·맞춤 버튼, 끌어서 옮기기(마우스·터치, 확대했을 때), 화살표 키로 옮기기, 방 채움 켜고 끄기.
// - 장 제목·방 이름은 고객 도면에서 온 글자다. React 글자로만 그린다.

export type OverlayPanelText = Messages['overlay']

type Urls = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ok'; byPage: Map<number, string> } | { kind: 'error' }

const ZOOM_MIN = 1
const ZOOM_MAX = 8
const ZOOM_STEP = 1.5
/** 방 이름 글자의 화면 크기(px). 배율과 무관하게 같게 보이도록 쪽 단위로 바꿔 쓴다. */
const LABEL_PX = 12
/** 이만큼(px) 움직여야 끌기로 본다(그보다 작으면 누르기). */
const DRAG_THRESHOLD = 4

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))

const area = ([x, z, X, Z]: Rect) => (X - x) * (Z - z)

const toolButton =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] border border-[var(--line-control)] ' +
  'bg-[var(--surface-white)] px-[10px] text-[13px] font-semibold text-ink hover:brightness-[.92] active:translate-y-px ' +
  'disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'

function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return (
    <p
      className={
        'm-0 flex items-start gap-2 rounded-[var(--r-button)] border px-3 py-[10px] text-[13px] leading-[1.45] ' +
        (tone === 'warn'
          ? 'border-dashed border-[var(--accent-border)] bg-[var(--surface-selected)] text-ink'
          : 'border-[var(--line-control)] bg-[var(--surface-white)] text-ink')
      }
    >
      <Icon name={tone === 'warn' ? 'alert' : 'info'} size={18} className={'mt-px ' + (tone === 'warn' ? 'text-[var(--invalid)]' : 'text-muted')} />
      <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{children}</span>
    </p>
  )
}

export function OverlayPanel({ text, lang }: { text: OverlayPanelText; lang: Lang }) {
  const { houseId, source, sheets, viewer, viewerBox } = useHouseEditor()
  const levels = useMemo(() => editableLevels(source), [source])
  const rooms = useMemo(() => editableRooms(source), [source])
  const hasImages = sheets.some((sheet) => sheet.preview)

  const [urls, setUrls] = useState<Urls>({ kind: 'idle' })
  const [level, setLevel] = useState(() => {
    const first = levels.find((l) => planSheetForLevel(sheets, l.level)?.sheet.preview)
    return first ? first.level : (levels[0]?.level ?? 0)
  })
  const [selected, setSelected] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [showFill, setShowFill] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const stageRef = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const baseId = useId()

  const pick = (name: { ko: string; en: string }, fallback: string) =>
    (lang === 'en' ? name.en || name.ko : name.ko || name.en) || fallback

  const match = useMemo(() => planSheetForLevel(sheets, level), [sheets, level])
  const sheet = match?.sheet ?? null
  const url = sheet && urls.kind === 'ok' ? (urls.byPage.get(sheet.page) ?? null) : null
  const outlines = useMemo(() => {
    if (!match) return []
    return roomOutlines(source, level).map((room) => {
      const rects = rectsOnPage(match.toHouse, room.rects)
      const largest = rects.reduce((best, rect) => (area(rect) > area(best) ? rect : best), rects[0])
      return { ...room, rects, largest }
    })
  }, [source, level, match])

  // 무대 크기(px): 끌기 범위와 방 이름 글자 크기에 쓴다.
  const stageReady = !!(sheet && url && failedUrl !== url)
  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.contentRect
      setSize({ w: box.width, h: box.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [stageReady, sheet?.page])

  async function loadUrls() {
    setUrls({ kind: 'loading' })
    setFailedUrl(null)
    try {
      const result = await getSheetPreviewUrls(houseId)
      setUrls(result.ok ? { kind: 'ok', byPage: new Map(result.data.map((item) => [item.page, item.url])) } : { kind: 'error' })
    } catch {
      setUrls({ kind: 'error' })
    }
  }

  function onToggle(open: boolean) {
    if (open && hasImages && urls.kind === 'idle') void loadUrls()
  }

  function clampPan(x: number, y: number, z: number) {
    const minX = size.w - size.w * z
    const minY = size.h - size.h * z
    return { x: Math.min(0, Math.max(minX, x)), y: Math.min(0, Math.max(minY, y)) }
  }

  function zoomTo(next: number) {
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
    // 무대 가운데를 중심으로 확대·축소한다.
    const cx = size.w / 2
    const cy = size.h / 2
    const ratio = z / zoom
    setPan(clampPan(cx - (cx - pan.x) * ratio, cy - (cy - pan.y) * ratio, z))
    setZoom(z)
  }

  function fit() {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  function chooseLevel(next: number) {
    setLevel(next)
    setSelected(null)
    setNotice('')
    fit()
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (zoom <= 1 || (event.pointerType === 'mouse' && event.button !== 0)) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y, moved: false }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    const dx = event.clientX - d.x
    const dy = event.clientY - d.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      d.moved = true
      // 끌기로 바뀐 뒤에만 잡는다(그 전에 잡으면 방을 누른 click이 무대로 간다).
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // 잡지 못해도(포인터가 이미 끝남) 끌기는 이어 간다.
      }
    }
    setPan(clampPan(d.panX + dx, d.panY + dy, zoom))
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    if (d.moved) suppressClick.current = true
    drag.current = null
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    // 끌기를 끝낸 뒤의 click은 방 고르기로 보지 않는다.
    if (suppressClick.current) {
      suppressClick.current = false
      event.stopPropagation()
      event.preventDefault()
    }
  }

  function onStageKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = Math.max(40, size.w / 8)
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    const move = moves[event.key]
    if (move && zoom > 1) {
      event.preventDefault()
      setPan(clampPan(pan.x + move[0], pan.y + move[1], zoom))
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      zoomTo(zoom * ZOOM_STEP)
    } else if (event.key === '-') {
      event.preventDefault()
      zoomTo(zoom / ZOOM_STEP)
    }
  }

  function chooseRoom(id: string) {
    setSelected((current) => (current === id ? null : id))
    setNotice('')
  }

  function showIn3d(id: string, name: string) {
    const handle = viewer.current
    if (!handle) {
      setNotice(text.viewerNotReady)
      return
    }
    handle.focus({ level, room: id })
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    viewerBox.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    setNotice(fill(text.shown, { name }))
  }

  const sheetTitle = sheet ? sheet.title || fill(text.page, { page: sheet.page }) : ''
  // 쪽 단위 1의 화면 px. 방 이름과 선 굵기를 배율과 무관하게 맞춘다.
  const pxPerUnit = sheet && size.w ? (size.w / sheet.width) * zoom : 1
  const labelSize = LABEL_PX / pxPerUnit
  // 방이 촘촘하면 이름이 겹친다. 큰 방부터 자리를 잡고 겹치는 이름은 숨긴다(확대하면 더 보인다). 고른 방·포커스가 있는 방은 언제나 보인다.
  const shownLabels = pickLabels(
    outlines.map((room) => {
      const [x, z, X, Z] = room.largest
      return { id: room.id, x: (x + X) / 2, y: (z + Z) / 2, text: pick(room.name, room.id), weight: area(room.largest) }
    }),
    { pxPerUnit: sheet && size.w ? pxPerUnit : 0, labelPx: LABEL_PX, keep: [selected, focused].filter((id): id is string => !!id) },
  )
  const selectedRoom = selected ? outlines.find((room) => room.id === selected) : undefined
  const selectedInfo = selected ? rooms.find((room) => room.id === selected) : undefined

  let body: ReactNode
  if (!hasImages) body = <Notice>{text.noImages}</Notice>
  else if (!match || !sheet) body = <Notice>{text.noPlan}</Notice>
  else if (!sheet.preview) body = <Notice>{fill(text.noPreview, { sheet: sheetTitle })}</Notice>
  else if (urls.kind === 'idle' || urls.kind === 'loading') body = <p className="m-0 text-[13px] text-muted">{text.loading}</p>
  else if (urls.kind === 'error' || !url || failedUrl === url) {
    body = (
      <div className="grid justify-items-start gap-2">
        <Notice tone="warn">
          {urls.kind === 'error' ? text.loadFailed : failedUrl === url ? text.imageFailed : fill(text.noUrl, { sheet: sheetTitle })}
        </Notice>
        <button type="button" onClick={() => void loadUrls()} className={toolButton}>
          {text.retry}
        </button>
      </div>
    )
  } else {
    const ready = loadedUrl === url
    body = (
      <div className="grid min-w-0 gap-3">
        {!match.aligned ? <Notice tone="warn">{text.notAligned}</Notice> : null}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="m-0 min-w-0 flex-1 basis-[220px] text-[12px] text-muted [overflow-wrap:anywhere]">
            {text.sheetLabel}: <span className="font-[family-name:var(--mono)] text-ink">{sheetTitle}</span> ·{' '}
            {fill(text.page, { page: sheet.page })}
          </p>
          <div role="group" aria-label={text.toolsLabel} className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => zoomTo(zoom / ZOOM_STEP)} disabled={zoom <= ZOOM_MIN} aria-label={text.zoomOut} className={toolButton}>
              <Icon name="zoomOut" size={18} />
            </button>
            <span className="min-w-[48px] text-center font-[family-name:var(--mono)] text-[12px] tabular-nums text-muted" aria-live="polite">
              <span className="sr-only">{text.zoomLevel} </span>
              {Math.round(zoom * 100)}%
            </span>
            <button type="button" onClick={() => zoomTo(zoom * ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} aria-label={text.zoomIn} className={toolButton}>
              <Icon name="zoomIn" size={18} />
            </button>
            <button type="button" onClick={fit} disabled={zoom === 1} className={toolButton}>
              <Icon name="fit" size={16} />
              {text.fit}
            </button>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-[9px] pl-1 text-[13px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={showFill}
                onChange={(event) => setShowFill(event.currentTarget.checked)}
                className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
              />
              {text.showFill}
            </label>
          </div>
        </div>

        {/* 무대: 쪽 비율을 지키며 화면 높이의 70%를 넘지 않는다. 확대했을 때만 끌기로 옮긴다(맞춤에서는 페이지 스크롤을 막지 않는다). */}
        <div
          ref={stageRef}
          role="group"
          tabIndex={0}
          aria-label={fill(text.stageLabel, { sheet: sheetTitle })}
          aria-describedby={`${baseId}-hint`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={onClickCapture}
          onKeyDown={onStageKey}
          className={
            'relative mx-auto overflow-hidden rounded-[var(--r-chip)] border border-[var(--line-control)] bg-[var(--surface-white)] select-none ' +
            'focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] focus-visible:outline-solid ' +
            (zoom > 1 ? 'cursor-grab touch-none active:cursor-grabbing' : '')
          }
          style={{ aspectRatio: `${sheet.width} / ${sheet.height}`, width: `min(100%, calc(70vh * ${sheet.width / sheet.height}))` }}
        >
          <div
            className="absolute inset-0 origin-top-left"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          >
            {/* 서명된 Storage 주소(1시간)라 next/image의 최적화를 거치지 않는다. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={url}
              src={url}
              alt={sheetTitle}
              draggable={false}
              onLoad={() => setLoadedUrl(url)}
              onError={() => setFailedUrl(url)}
              className="absolute inset-0 h-full w-full"
            />
            {ready ? (
              <svg
                viewBox={`0 0 ${sheet.width} ${sheet.height}`}
                preserveAspectRatio="none"
                role="group"
                aria-label={text.roomsLabel}
                className="absolute inset-0 h-full w-full overflow-visible"
              >
                {outlines.map((room) => {
                  const name = pick(room.name, room.id)
                  const on = selected === room.id
                  const hasFocus = focused === room.id
                  const [x, z, X, Z] = room.largest
                  return (
                    <g
                      key={room.id}
                      role="button"
                      tabIndex={0}
                      aria-label={name}
                      lang={fallbackLang(room.name, lang)}
                      aria-pressed={on}
                      onClick={() => chooseRoom(room.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          event.stopPropagation()
                          chooseRoom(room.id)
                        }
                      }}
                      onFocus={() => setFocused(room.id)}
                      onBlur={() => setFocused((current) => (current === room.id ? null : current))}
                      className="cursor-pointer outline-none"
                    >
                      {room.rects.map((rect, i) => (
                        <rect
                          key={i}
                          x={rect[0]}
                          y={rect[1]}
                          width={rect[2] - rect[0]}
                          height={rect[3] - rect[1]}
                          vectorEffect="non-scaling-stroke"
                          style={{
                            fill: on ? 'var(--deep)' : 'var(--orange)',
                            fillOpacity: showFill ? (on ? 0.26 : 0.13) : 0,
                            stroke: on ? 'var(--deep)' : 'var(--orange)',
                            strokeWidth: on ? 3.5 : 2,
                          }}
                        />
                      ))}
                      {hasFocus
                        ? room.rects.map((rect, i) => (
                            <rect
                              key={`f${i}`}
                              x={rect[0]}
                              y={rect[1]}
                              width={rect[2] - rect[0]}
                              height={rect[3] - rect[1]}
                              vectorEffect="non-scaling-stroke"
                              style={{ fill: 'none', stroke: 'var(--focus)', strokeWidth: 3, strokeDasharray: '6 3' }}
                            />
                          ))
                        : null}
                      {shownLabels.has(room.id) ? (
                        <text
                          x={(x + X) / 2}
                          y={(z + Z) / 2}
                          textAnchor="middle"
                          dominantBaseline="central"
                          aria-hidden="true"
                          style={{
                            fontSize: labelSize,
                            fontWeight: on ? 700 : 600,
                            fill: 'var(--deep)',
                            stroke: 'var(--surface-white)',
                            strokeWidth: labelSize * 0.28,
                            paintOrder: 'stroke',
                            pointerEvents: 'none',
                          }}
                        >
                          {name}
                        </text>
                      ) : null}
                    </g>
                  )
                })}
              </svg>
            ) : null}
          </div>
        </div>

        <p id={`${baseId}-hint`} className="m-0 text-[12px] text-muted">
          {outlines.length ? text.hint : text.noRooms}
        </p>

        {selectedRoom ? (
          <section
            aria-label={text.selected}
            className="grid gap-2 rounded-[var(--r-chip)] border border-deep bg-[var(--surface-white)] px-3 py-[10px] text-[13px]"
          >
            <p className="m-0 font-semibold text-deep [overflow-wrap:anywhere]">
              <span className="sr-only">{text.selected}: </span>
              {pickedText(selectedRoom.name, lang, selectedRoom.id)}
            </p>
            <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1">
              <div className="flex gap-2">
                <dt className="text-muted">{text.floorRl}</dt>
                <dd className="m-0 font-[family-name:var(--mono)] tabular-nums">
                  {selectedInfo ? `${selectedInfo.rl.toFixed(2)} m` : '—'}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-muted">{text.rects}</dt>
                <dd className="m-0 font-[family-name:var(--mono)] tabular-nums">{fill(text.rectCount, { n: selectedRoom.rects.length })}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => showIn3d(selectedRoom.id, pick(selectedRoom.name, selectedRoom.id))}
                className="inline-flex min-h-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] bg-deep px-[14px] font-semibold text-[var(--on-deep)] hover:brightness-[.92] active:translate-y-px"
              >
                <Icon name="cube" size={15} />
                {text.show}
              </button>
              <button type="button" onClick={() => setSelected(null)} className={toolButton}>
                {text.clear}
              </button>
            </div>
          </section>
        ) : null}
      </div>
    )
  }

  return (
    <details
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="group rounded-[var(--r-panel)] border border-line bg-surface"
    >
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-[16px] py-2 font-semibold text-deep [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {text.title}
      </summary>
      <div className="grid min-w-0 gap-3 border-t border-line px-[16px] pb-4 pt-3 max-[430px]:px-[10px]">
        <p className="m-0 break-keep text-[13px] leading-[1.5] text-muted">{text.intro}</p>

        {hasImages && levels.length ? (
          <div role="group" aria-label={text.levelLabel} className="flex flex-wrap self-start justify-self-start rounded-[var(--r-button)] bg-[var(--surface-segment)] p-[3px]">
            {levels.map((l) => (
              <button
                key={l.level}
                type="button"
                aria-pressed={level === l.level}
                onClick={() => chooseLevel(l.level)}
                className={
                  'inline-flex min-h-[44px] items-center rounded-[var(--r-chip)] px-[12px] text-[13px] font-semibold ' +
                  (level === l.level
                    ? 'bg-[var(--surface-white)] text-deep shadow-[var(--shadow-on)] underline decoration-2 underline-offset-[5px]'
                    : 'text-muted hover:text-deep')
                }
              >
                {pickedText(l.name, lang, String(l.level))}
              </button>
            ))}
          </div>
        ) : null}

        {body}

        <p role="status" className="m-0 min-h-[1lh] text-[13px]">
          {notice}
        </p>
      </div>
    </details>
  )
}
