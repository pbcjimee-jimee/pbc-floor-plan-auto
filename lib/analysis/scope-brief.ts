import { PAINT_CATS, type PaintCat } from '@/lib/houses/paint-scope'

// AI에게 주는 도장 범위 안내(도장 범위 선택 계획 작업 6). 분석을 시작할 때 user.define_outcome의 설명과 루브릭 끝에 붙는다
// (lib/analysis/service.ts의 start). 같은 원칙을 agent-kit/GUIDE.md의 "도장 범위" 절과 RUBRIC.md에도 적었다.
// 범위는 AI가 무엇을 만들지 줄이는 값이 아니다. 고른 항목에 필요한 자료를 꼭 찾으라는 지시다.

/** 에이전트가 읽는 항목 이름(한국어 / English) */
const NAMES: Record<PaintCat, string> = {
  ceil: '천장 / Ceiling',
  walls: '실내 벽 / Interior walls',
  entry: '현관문 실내 면 / Front door (inside face)',
  doors: '문 실내 면 / Doors (inside faces)',
  win: '창 실내 면 / Windows (inside face)',
  arch: '아키트레이브 실내 / Architraves (interior)',
  skirt: '걸레받이 / Skirting',
  clad: '외벽 클래딩 보드 / Cladding board',
  render: '외벽 렌더 / Render',
  brick: '외벽 벽돌 / Brick',
  eaves: '이브스 / Eaves',
  fascia: '페이샤 / Fascia',
  gutter: '거터 / Gutter',
  downpipe: '다운파이프 / Downpipes',
  entryExt: '현관문 외부 면 / Front door (outside face)',
  doorsExt: '문 외부 면 / Doors (outside face)',
  winExt: '창 외부 면 / Windows (outside face)',
  archExt: '아키트레이브 외부 / Architraves (exterior)',
}

/** 항목마다 집 원본에서 찾아 적어야 할 자료. 여러 항목이 같은 자료를 쓰면 한 줄로 묶어 한 번만 적는다. */
const NEEDS: readonly { cats: readonly PaintCat[]; text: string }[] = [
  { cats: ['ceil'], text: '천장: 방마다 천장 높이(`ceiling`)를 단면·입면에서 읽는다. 경사 천장은 `followRoof`.' },
  { cats: ['walls'], text: '실내 벽: 방 경계와 천장 높이. 벽에 타일을 붙인 욕실·샤워실·화장실은 `wet: true`(칠하지 않는다).' },
  {
    cats: ['skirt'],
    text: '걸레받이: 방 경계로 길이가 계산된다. 바닥까지 내려오는 창은 `sill: 0`, 욕실처럼 벽 타일인 방은 `wet: true`로 정확히 적는다.',
  },
  {
    cats: ['entry', 'entryExt'],
    text: '현관문: `openings`에 `kind: "entryDoor"`로 놓는다. 폭·높이는 창호표 값.',
  },
  {
    cats: ['doors', 'doorsExt'],
    text: '문: 실내 문과 외벽의 여닫이문(뒷문·세탁실 문 등)을 모두 `kind: "door"`로 놓는다. 외벽의 문은 외벽 구간에 놓아야 바깥 면이 따로 계산된다.',
  },
  { cats: ['win', 'winExt'], text: '창: 모든 창을 `kind: "window"`로 놓는다. 폭·높이·창대는 창호표 값.' },
  { cats: ['arch', 'archExt'], text: '아키트레이브: 문·창의 폭·높이로 계산된다. 창호표의 크기를 그대로 적는다.' },
  {
    cats: ['clad', 'render', 'brick'],
    text:
      '외벽 재료: 입면의 재료 범례로 층마다 `extFinish`를 적는다 — `clad`(클래딩 보드), `render`, `brick`, `other`(석재처럼 칠하지 않는 마감). ' +
      '한 층에서 면마다 다르면 `extFinishBy`로 방위별로 적는다. 외벽 하단·상단(`extBase`·`extTop`)은 입면에서 잰다. ' +
      '층마다 도면의 도장 표기를 `extPaint`로 적는다 — `true`(예: "RENDER & PAINT"), `false`(컬러 렌더·치장 벽돌처럼 칠하지 않는 마감), 표기가 없으면 칸을 쓰지 않는다(추측하지 않는다). ' +
      '고른 외벽 재료인데 표기가 `false`이거나 없으면 `check`, 고르지 않은 외벽 재료인데 `true`이면 `check`로 알린다(층·면, 도면에 적힌 글 그대로, 본 장).',
  },
  {
    cats: ['eaves', 'fascia', 'gutter'],
    text: '이브스·페이샤·거터: 지붕 조각 `roofs`(외곽 `rects`, `rlAt`, 경사, 낮아지는 방향 `fall`)를 지붕 평면·입면에서 잡는다. 페이샤·거터 길이는 지붕 가장자리로 계산된다.',
  },
  {
    cats: ['downpipe'],
    text: '다운파이프: 지붕 평면·입면에서 위치를 찾아 `extras`의 `downpipe`로 적는다(`at`, 하단 `rl`, 이어지는 지붕 `roof`).',
  },
]

/** 고른 범위를 에이전트가 읽는 글로 바꾼다. 순서는 입력 순서와 상관없이 PAINT_CATS 순서다. */
export function scopeBrief(scope: readonly PaintCat[]): string {
  const chosen = PAINT_CATS.filter((c) => scope.includes(c))
  const others = PAINT_CATS.filter((c) => !scope.includes(c))
  const item = (c: PaintCat) => `- ${NAMES[c]} (\`${c}\`)`
  const needs = NEEDS.filter((n) => n.cats.some((c) => chosen.includes(c))).map((n) => `- ${n.text}`)
  return [
    '## 도장 범위 (이 분석에서 칠할 곳으로 고른 항목)',
    '',
    '고른 항목:',
    ...(chosen.length ? chosen.map(item) : ['- 없음']),
    '',
    '고르지 않음:',
    ...(others.length ? others.map(item) : ['- 없음']),
    '',
    '고른 항목에 필요한 자료(집 원본에 꼭 찾아 적는다):',
    ...(needs.length ? needs : ['- 없음']),
    '',
    '원칙:',
    '- 범위와 상관없이 도면에 있는 것은 모두 모델로 만든다. 고르지 않은 항목도 도면에 있으면 그대로 적는다. 칠할지 말지는 앱이 범위로 정한다.',
    '- 고른 항목의 자료를 도면에서 정할 수 없으면 `review.json`에 `check`로 적는다(무엇을 찾지 못했는지, 어느 장을 봤는지).',
  ].join('\n')
}
