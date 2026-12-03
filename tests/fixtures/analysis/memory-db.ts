import { randomUUID } from 'node:crypto'
import type { DbClient } from '@/lib/analysis/types'

// 분석 시험용 메모리 Supabase. 서비스와 action이 쓰는 만큼만 흉내 낸다:
//   from(t).select/insert/update/delete + eq/is/order/limit/single/maybeSingle, storage.from(b).download/upload/info/list/remove
// 외래 키의 on delete cascade(공유 링크·메모)는 흉내 내지 않는다.
// 한 번의 갱신(조건 확인과 적용)은 한 번에 일어난다. 그래서 조건부 갱신의 경쟁을 실제 DB처럼 시험할 수 있다.

type Row = Record<string, unknown>
type Filter = { column: string; value: unknown; op: 'eq' | 'is' }
type Result = { data: unknown; error: { message: string } | null }

const DEFAULTS: Record<string, () => Row> = {
  analyses: () => ({
    status: 'created',
    stop_reason: null,
    error: null,
    session_id: null,
    event_cursor: null,
    list_cost_cents: 0,
    tool_calls: 0,
    denied_tool_calls: 0,
    evaluations: [],
    house_id: null,
    created_by: null,
    updated_by: null,
    started_at: null,
    finished_at: null,
    paint_scope: null,
  }),
  houses: () => ({ review: { items: [], resolved: {} }, sheets: [], analysis_id: null, locality: null }),
}

export class MemoryDb {
  tables: Record<string, Row[]> = {
    analyses: [],
    analysis_config: [{ id: true, agent_id: null, agent_version: null, agent_hash: null, environment_id: null, environment_hash: null, kit: {} }],
    houses: [],
  }
  storage: Record<string, Map<string, { data: Uint8Array; contentType?: string }>> = {
    drawings: new Map(),
    previews: new Map(),
  }
  /** 불린 호출 "table.op" / "storage.bucket.op" */
  calls: string[] = []
  /** 미리보기 올리기를 실패시킬 경로 */
  failUploads = new Set<string>()
  /** 파일 지우기를 실패시킬 버킷 */
  failRemove = new Set<string>()
  /** 행 지우기를 권한 없음처럼 0행으로 끝낼 표(RLS는 오류 없이 0행을 돌려준다) */
  denyDelete = new Set<string>()

  private clock = Date.UTC(2026, 10, 30, 0, 0, 0)

  private stamp(): string {
    this.clock += 1000
    return new Date(this.clock).toISOString()
  }

  row(table: string, id: unknown): Row | undefined {
    return this.tables[table].find((r) => r.id === id)
  }

  addAnalysis(patch: Row = {}): Row {
    const row: Row = {
      ...DEFAULTS.analyses(),
      id: randomUUID(),
      pdf_path: 'x/plan.pdf',
      pdf_name: 'plan.pdf',
      pdf_size: 4,
      budget_cents: 2000,
      created_at: this.stamp(),
      updated_at: this.stamp(),
      ...patch,
    }
    this.tables.analyses.push(row)
    return { ...row }
  }

  addHouse(patch: Row = {}): Row {
    const row: Row = { ...DEFAULTS.houses(), id: randomUUID(), title: 'Test house', status: 'draft', created_at: this.stamp(), updated_at: this.stamp(), ...patch }
    this.tables.houses.push(row)
    return { ...row }
  }

  client(): DbClient {
    const db: MemoryDb = this // eslint-disable-line @typescript-eslint/no-this-alias
    const from = (table: string) => new Query(db, table)
    const storage = {
      from: (bucket: string) => ({
        download: async (path: string) => {
          db.calls.push(`storage.${bucket}.download`)
          const file = db.storage[bucket].get(path)
          return file ? { data: new Blob([file.data as BlobPart]), error: null } : { data: null, error: { message: 'not found' } }
        },
        upload: async (path: string, data: Uint8Array, options?: { contentType?: string }) => {
          db.calls.push(`storage.${bucket}.upload`)
          if (db.failUploads.has(path)) return { data: null, error: { message: 'upload failed' } }
          db.storage[bucket].set(path, { data, contentType: options?.contentType })
          return { data: { path }, error: null }
        },
        info: async (path: string) => {
          db.calls.push(`storage.${bucket}.info`)
          const file = db.storage[bucket].get(path)
          return file ? { data: { size: file.data.byteLength }, error: null } : { data: null, error: { message: 'not found' } }
        },
        // 폴더 바로 아래의 파일만(실제 Storage의 list와 같다).
        list: async (folder: string) => {
          db.calls.push(`storage.${bucket}.list`)
          const prefix = `${folder}/`
          const names = [...db.storage[bucket].keys()].filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
          return { data: names.map((k) => ({ name: k.slice(prefix.length) })), error: null }
        },
        // 없는 경로는 조용히 넘어간다(실제 Storage와 같다).
        remove: async (paths: string[]) => {
          db.calls.push(`storage.${bucket}.remove`)
          if (db.failRemove.has(bucket)) return { data: null, error: { message: 'remove failed' } }
          for (const path of paths) db.storage[bucket].delete(path)
          return { data: paths.map((name) => ({ name })), error: null }
        },
      }),
    }
    return { from, storage } as unknown as DbClient
  }

  /** Query가 부른다 */
  run(q: Query): Result {
    const rows = this.tables[q.table]
    if (!rows) return { data: null, error: { message: `no table ${q.table}` } }
    const matches = (r: Row) => q.filters.every((f) => (f.op === 'is' ? (r[f.column] ?? null) === f.value : r[f.column] === f.value))
    let out: Row[]
    if (q.op === 'insert') {
      const row: Row = { ...(DEFAULTS[q.table]?.() ?? {}), id: randomUUID(), created_at: this.stamp(), updated_at: this.stamp(), ...q.payload }
      rows.push(row)
      out = [row]
    } else if (q.op === 'delete') {
      out = this.denyDelete.has(q.table) ? [] : rows.filter(matches)
      this.tables[q.table] = rows.filter((r) => !out.includes(r))
      if (!q.returning) return { data: null, error: null }
    } else if (q.op === 'update') {
      out = rows.filter(matches)
      for (const r of out) Object.assign(r, q.payload, { updated_at: this.stamp() })
      if (!q.returning) return { data: null, error: null }
    } else {
      out = rows.filter(matches)
      if (q.orderBy) {
        const { column, ascending } = q.orderBy
        out = [...out].sort((a, b) => (String(a[column]) < String(b[column]) ? -1 : 1) * (ascending ? 1 : -1))
      }
      if (q.max !== null) out = out.slice(0, q.max)
    }
    const copies = out.map((r) => structuredClone(r))
    if (q.mode === 'single') return copies.length === 1 ? { data: copies[0], error: null } : { data: null, error: { message: 'not single' } }
    if (q.mode === 'maybe') return { data: copies[0] ?? null, error: null }
    return { data: copies, error: null }
  }
}

class Query {
  op: 'select' | 'insert' | 'update' | 'delete' | null = null
  payload: Row = {}
  filters: Filter[] = []
  returning = false
  mode: 'single' | 'maybe' | null = null
  orderBy: { column: string; ascending: boolean } | null = null
  max: number | null = null

  constructor(
    private db: MemoryDb,
    readonly table: string,
  ) {}

  select() {
    if (this.op === null) this.op = 'select'
    else this.returning = true
    return this
  }
  insert(payload: Row) {
    this.op = 'insert'
    this.payload = payload
    return this
  }
  update(payload: Row) {
    this.op = 'update'
    this.payload = payload
    return this
  }
  delete() {
    this.op = 'delete'
    return this
  }
  eq(column: string, value: unknown) {
    this.filters.push({ column, value, op: 'eq' })
    return this
  }
  is(column: string, value: unknown) {
    this.filters.push({ column, value, op: 'is' })
    return this
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending ?? true }
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  maybeSingle() {
    this.mode = 'maybe'
    return this
  }
  single() {
    this.mode = 'single'
    return this
  }
  then<T>(resolve: (value: Result) => T, reject?: (reason: unknown) => T) {
    this.db.calls.push(`${this.table}.${this.op}`)
    // 다른 비동기 작업이 끼어들 틈을 한 번 준다(경쟁 시험). 조건 확인과 적용은 그 뒤 한 번에 한다.
    return Promise.resolve()
      .then(() => this.db.run(this))
      .then(resolve, reject)
  }
}

