import type { Database } from 'sql.js'
import type { OperationDetail, OperationMeta } from './operationDetail'
import { isValidUndoRecord, readKnownTableColumns, type KnownTableColumns } from './undoSqlGrammar'

/** 履歴の永続化に使う表(計画Issue #296)。記録トリガーの対象外にする */
export const HISTORY_TABLE = 'operation_history'
export const HISTORY_STATE_TABLE = 'operation_history_state'
export const HISTORY_TABLES: readonly string[] = [HISTORY_TABLE, HISTORY_STATE_TABLE]

/** 1つの表に対する、1操作での変更件数 */
export interface PersistedTableChange {
  table: string
  inserted: number
  updated: number
  deleted: number
}

/** トリガーが記録した、書き込み1行分の逆操作 */
export interface PersistedUndoRecord {
  table: string
  op: 'insert' | 'update' | 'delete'
  sql: string
}

/** 永続化する1操作(履歴の表の1行に対応する) */
export interface PersistedOperation {
  id: number
  label: string
  recordedAt: string
  changes: PersistedTableChange[]
  detail?: OperationDetail
  meta?: OperationMeta
  undo: PersistedUndoRecord[]
}

/** 履歴を破棄した、または一部しか引き継げなかった理由(起動時に利用者へ知らせる) */
export type HistoryNotice =
  /** スキーマが変わった(マイグレーション直後など)ので、取消用のSQLが合わなくなり、破棄した */
  | { reason: 'schema_changed' }
  /** 1件でバイト数の上限を超える操作があり、それ以前の履歴も含めて取り消せなくなった */
  | { reason: 'too_large'; label: string }
  /** 履歴の内容が壊れている、または取消がいまのDBと合わないと判断し、破棄した */
  | { reason: 'inconsistent' }

export interface LoadedHistory {
  operations: PersistedOperation[]
  nextId: number
  notice: HistoryNotice | null
}

/** 履歴の表の1行ぶんのJSON(と、そのバイト数) */
export interface SerializedOperation {
  changesJson: string
  detailJson: string | null
  metaJson: string | null
  undoJson: string
  byteSize: number
}

const encoder = new TextEncoder()

export function serializeOperation(operation: PersistedOperation): SerializedOperation {
  const changesJson = JSON.stringify(operation.changes)
  const detailJson = operation.detail ? JSON.stringify(operation.detail) : null
  const metaJson = operation.meta ? JSON.stringify(operation.meta) : null
  const undoJson = JSON.stringify(operation.undo)
  const byteSize = [operation.label, operation.recordedAt, changesJson, detailJson, metaJson, undoJson].reduce<number>(
    (sum, text) => sum + (text === null ? 0 : encoder.encode(text).length),
    0,
  )
  return { changesJson, detailJson, metaJson, undoJson, byteSize }
}

/** 53ビットの文字列ハッシュ(cyrb53)。スキーマの指紋に使う。暗号用途ではない */
function hash53(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

/**
 * スキーマの指紋。履歴の表以外の、表・インデックス・トリガー・ビューの定義(sqlite_master)から作る。
 * 取消用のSQLは列名を直接含むので、スキーマが変わったDBでは正しく動かない。履歴を最後に書いたときの指紋と
 * 起動時の指紋が違えば、マイグレーションなどでスキーマが変わったと判断して履歴を破棄する。
 */
export function computeSchemaSignature(db: Database): string {
  const rows =
    db.exec(
      `SELECT type, name, tbl_name, COALESCE(sql, '') FROM main.sqlite_master
       WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND tbl_name NOT IN ('${HISTORY_TABLE}', '${HISTORY_STATE_TABLE}')
       ORDER BY type, name`,
    )[0]?.values ?? []
  return hash53(rows.map((row) => row.join('\u0001')).join('\u0002'))
}

function scalarOrNull(db: Database, sql: string): number | null {
  const value = db.exec(sql)[0]?.values[0]?.[0]
  return typeof value === 'number' ? value : null
}

function parseNotice(raw: unknown): HistoryNotice | null {
  if (typeof raw !== 'string') return null
  try {
    const value = JSON.parse(raw) as { reason?: string; label?: string }
    if (value.reason === 'schema_changed' || value.reason === 'inconsistent') return { reason: value.reason }
    if (value.reason === 'too_large' && typeof value.label === 'string') return { reason: 'too_large', label: value.label }
  } catch {
    // 通知の解析に失敗しても、履歴の読み込み自体は続ける
  }
  return null
}

/** 履歴の表から1行を取り出して、操作に戻す。壊れていれば例外を投げる */
function toOperation(row: unknown[], knownTables: KnownTableColumns): PersistedOperation {
  const [id, label, recordedAt, changesJson, detailJson, metaJson, undoJson] = row as [
    number,
    string,
    string,
    string,
    string | null,
    string | null,
    string,
  ]
  const changes = JSON.parse(changesJson) as PersistedTableChange[]
  const undo = JSON.parse(undoJson) as PersistedUndoRecord[]
  if (!Array.isArray(changes) || !Array.isArray(undo)) throw new Error('操作履歴の内容が配列ではありません')
  // 取消用SQLは取消のときにそのまま実行される。バックアップの履歴表は作者が自由に書けるので、
  // 記録トリガーが作る形(rowid指定の1行)で、いまのDBにある表・列だけを指すものに限る(計画Issue #334)
  for (const record of undo) {
    if (!isValidUndoRecord(record ?? {}, knownTables)) throw new Error('操作履歴の取消用のSQLが不正です')
  }
  return {
    id,
    label,
    recordedAt,
    changes,
    undo,
    ...(detailJson !== null ? { detail: JSON.parse(detailJson) as OperationDetail } : {}),
    ...(metaJson !== null ? { meta: JSON.parse(metaJson) as OperationMeta } : {}),
  }
}

/**
 * 起動時に、履歴の表から操作を読み込む。次の場合は履歴を破棄し、理由を通知として返す(計画Issue #296)。
 * - スキーマの指紋が、履歴を最後に書いたときと違う(マイグレーション直後など)。履歴が空のときは通知しない
 * - 履歴の内容が壊れていて読めない
 * 前回の書き込みで残した通知(too_large・inconsistent)も、ここで受け取って消す(通知は一度だけ出す)。
 * 変更があるときだけ書き込む(読み取りだけの起動で、不要な保存を予約しない。履歴を一度も書いていないDBでは何も書かない)。
 */
export function loadPersistedHistory(db: Database, signature: string): LoadedHistory {
  const stateRow = db.exec(
    `SELECT schema_signature, next_operation_id, notice FROM ${HISTORY_STATE_TABLE} WHERE id = 1`,
  )[0]?.values[0]
  if (!stateRow) {
    // 履歴を一度も書いていないDB。起動時には何も書かない(書くと自動保存が予約され、読み取りだけの
    // 副次的なWorkerが、古いDBで保存先を上書きしてしまう)。状態の行は、最初の操作を書くときに作る
    return { operations: [], nextId: 1, notice: null }
  }

  const [storedSignature, storedNextId, storedNotice] = stateRow as [string, number, string | null]
  let notice = parseNotice(storedNotice)
  let operations: PersistedOperation[] = []
  let changed = storedNotice !== null

  const rows =
    db.exec(
      `SELECT id, label, recorded_at, changes_json, detail_json, meta_json, undo_json FROM ${HISTORY_TABLE} ORDER BY id`,
    )[0]?.values ?? []
  const maxId = scalarOrNull(db, `SELECT MAX(id) FROM ${HISTORY_TABLE}`) ?? 0
  const nextId = Math.max(storedNextId, maxId + 1)

  if (storedSignature !== signature) {
    if (rows.length > 0) notice = { reason: 'schema_changed' }
    if (rows.length > 0) db.run(`DELETE FROM ${HISTORY_TABLE}`)
    changed = true
  } else {
    try {
      const knownTables = readKnownTableColumns(db, HISTORY_TABLES)
      operations = rows.map((row) => toOperation(row, knownTables))
    } catch {
      operations = []
      notice = { reason: 'inconsistent' }
      db.run(`DELETE FROM ${HISTORY_TABLE}`)
      changed = true
    }
  }

  if (changed) {
    db.run(`UPDATE ${HISTORY_STATE_TABLE} SET schema_signature = ?, next_operation_id = ?, notice = NULL WHERE id = 1`, [
      signature,
      nextId,
    ])
  }
  return { operations, nextId, notice }
}

export function insertPersistedOperation(db: Database, operation: PersistedOperation, serialized: SerializedOperation): void {
  db.run(
    `INSERT INTO ${HISTORY_TABLE} (id, label, recorded_at, changes_json, detail_json, meta_json, undo_json, byte_size)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      operation.id,
      operation.label,
      operation.recordedAt,
      serialized.changesJson,
      serialized.detailJson,
      serialized.metaJson,
      serialized.undoJson,
      serialized.byteSize,
    ],
  )
}

export function deletePersistedOperations(db: Database, ids: readonly number[]): void {
  for (const id of ids) db.run(`DELETE FROM ${HISTORY_TABLE} WHERE id = ?`, [id])
}

/** 履歴全体の状態を書く。noticeがundefinedなら、すでにある通知は変えない */
export function writePersistedState(
  db: Database,
  state: { signature: string; nextId: number; notice?: HistoryNotice },
): void {
  db.run(
    `INSERT INTO ${HISTORY_STATE_TABLE} (id, schema_signature, next_operation_id, notice) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET schema_signature = excluded.schema_signature,
       next_operation_id = excluded.next_operation_id,
       notice = COALESCE(excluded.notice, ${HISTORY_STATE_TABLE}.notice)`,
    [state.signature, state.nextId, state.notice ? JSON.stringify(state.notice) : null],
  )
}
