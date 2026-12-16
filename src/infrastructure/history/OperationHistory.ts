import type { Database } from 'sql.js'
import {
  buildOperationDetail,
  DETAIL_ROW_JSON,
  type OperationDetail,
  type OperationMeta,
  type RowRecord,
} from './operationDetail'
import {
  computeSchemaSignature,
  deletePersistedOperations,
  HISTORY_TABLES,
  insertPersistedOperation,
  loadPersistedHistory,
  serializeOperation,
  writePersistedState,
  type HistoryNotice,
} from './operationHistoryStore'

export type { HistoryNotice } from './operationHistoryStore'

/**
 * 履歴に保持する操作の既定の上限。計画Issue #202で50件にし、リロード後も残すようにした計画Issue #296で
 * 100件にした(件数の上限とは別に、永続化する分にはバイト数の上限もある)。
 */
export const DEFAULT_HISTORY_LIMIT = 100

/**
 * 履歴の表(DBファイル)へ永続化する分の、バイト数の上限の既定(5 MiB)。履歴の表はdb.export()でDB本体と一緒に
 * 保存・バックアップされるので、CSV取込・科目統合のような数千行規模の操作でDBや保存時間が膨らむのを防ぐ。
 * 超えたら、古い操作から永続化の対象から外す。1件でこの上限を超える操作は永続化せず、それ以前の履歴も
 * (取り消す順序が崩れるため)リロードの後には残さない。リロードまでは、その操作も含めて取り消せる。
 */
export const DEFAULT_HISTORY_MAX_BYTES = 5 * 1024 * 1024

/** 1つの表に対する、1操作での変更件数 */
export interface TableChange {
  table: string
  inserted: number
  updated: number
  deleted: number
}

/** 履歴の1件(取消の単位)。バッチ(グループ)は複数の書き込みを含んでも1件 */
export interface HistoryOperation {
  id: number
  /** 操作の種類(例: 'journalEntry.create')。表示名への変換はUI側が行う */
  label: string
  /** 記録した時刻(ISO 8601) */
  recordedAt: string
  changes: TableChange[]
  /** どの仕訳をどう変えたか(計画Issue #295)。仕訳に触れない操作には付かない */
  detail?: OperationDetail
  /** 操作グループに添えられた情報(CSV取込のファイル・金融機関など)。無ければ付かない */
  meta?: OperationMeta
}

export interface UndoPreview {
  /** 戻す操作。新しい順(実際に戻す順) */
  operations: HistoryOperation[]
  /** 選んだ操作より前にあり、そのまま残る操作の件数 */
  keptCount: number
}

export class OperationNotFoundError extends Error {
  readonly operationId: number

  constructor(operationId: number) {
    super(`操作履歴に操作(id=${operationId})が見つかりません。破棄されたか、すでに取り消されています`)
    this.name = 'OperationNotFoundError'
    this.operationId = operationId
  }
}

/**
 * 取消がいまのDBの内容と合わない(戻すはずの行が見つからないなど)と判断したときのエラー。
 * 取消は何も変えずに取り消され、履歴は破棄される(別の行を壊さないため。計画Issue #296)。
 */
export class HistoryInconsistentError extends Error {
  constructor() {
    super('操作履歴が現在のデータと合わないため、取り消せませんでした。履歴を破棄しました')
    this.name = 'HistoryInconsistentError'
  }
}

export interface OperationHistory {
  /** 書き込みを伴う呼び出しを1件の操作として記録する。書き込みがなければ残さない */
  record<T>(label: string, fn: () => T): T
  /** 以降のrecordを1件の操作にまとめ始める(バッチ操作用)。endGroupまで入れ子にしても1件 */
  beginGroup(label: string): void
  /** グループを閉じて1件の操作にする。metaを渡すと、その操作に添える(取込のファイル・金融機関など) */
  endGroup(meta?: OperationMeta): void
  /** 新しい順 */
  list(): HistoryOperation[]
  previewUndoTo(operationId: number): UndoPreview
  /** 選んだ操作とそれ以降を新しい順に戻す。全体で1トランザクション。戻した操作数を返す */
  undoTo(operationId: number): number
  /**
   * 履歴に記録しない書き込みを行う(計画Issue #231 フェーズ3)。中の書き込みは、トリガーが取消用の記録を残さないので、
   * 操作として履歴に残らず、グループやあとの操作にも混ざらない。明細取込の一時保存のように、取り消す意味が無く、
   * 大きなデータ(CSVの生データ)を含む書き込みに使う。中で例外が起きても、記録の有効・無効は元に戻る。
   */
  untracked<T>(fn: () => T): T
  clear(): void
  /**
   * 起動時に履歴を破棄した・引き継げなかった理由(計画Issue #296)。無ければnull。永続化した通知は
   * 起動時に受け取った時点で消えるので、次のリロードでは出ない。取消が合わず破棄したときも、ここに入る
   */
  getNotice(): HistoryNotice | null
}

/** トリガーが記録した、書き込み1行分の逆操作 */
interface UndoRecord {
  table: string
  op: 'insert' | 'update' | 'delete'
  /** この書き込みを打ち消すSQL */
  sql: string
}

/** 一時表から取り出した直後の記録。逆操作に加えて、詳細を作るための前後の行(JSON)を持つ */
interface DrainedRecord extends UndoRecord {
  rowId: number
  beforeJson: string | null
  afterJson: string | null
}

interface StoredOperation extends HistoryOperation {
  /** 書き込んだ順。取消では逆順に実行する */
  undo: UndoRecord[]
  /** 履歴の表に書いたときのバイト数(永続化の上限の判定に使う) */
  bytes: number
}

/** 書き込みを履歴に残さない表(取消用の記録を作るトリガーを付けない)。計画Issue #410 */
const UNTRACKED_TABLES: readonly string[] = [
  'expense_split_snapshots',
  // 取込の証憑(計画Issue #417)。修正も削除もできない記録で、原本のBLOBを履歴に写さない。仕訳の削除による参照の解除だけに任せる
  'statement_import_batches',
  'statement_import_batch_contents',
  'statement_import_batch_lines',
]

const LOG_TABLE = '__undo_log'
const CTL_TABLE = '__undo_ctl'

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

/** SQL文字列リテラル(トリガー本体の中で組み立てる式に埋め込む用) */
function sqlLiteral(text: string): string {
  return `'${text.replace(/'/g, "''")}'`
}

/**
 * 操作履歴(計画Issue #202)。DBの全表に一時(TEMP)トリガーを張り、書き込みの逆操作のSQLを
 * 一時テーブルへ自動で記録し、各呼び出しの直後にこのオブジェクトのメモリへ移す。履歴は
 * この接続(Workerのメモリ)の中だけにあり、db.export()(永続化・バックアップ)には含まれない。
 * トリガー方式なので、Repositoryに依らず波及削除(ON DELETE CASCADE)や他のトリガーによる書き込みも
 * 漏れなく記録される。取消は、記録を新しい順に逆順で実行する(その間は記録を止める)。
 *
 * sql.jsのdb.export()はDBをいったん閉じて開き直すため、TEMP表とTEMPトリガーが消える
 * (withAutoSaveが保存のたびに呼ぶ)。そのため履歴の本体は一時テーブルではなくメモリに持ち、
 * 一時テーブルは「直前の呼び出しの書き込み」の受け渡しにだけ使う。呼び出しの前にトリガーが
 * 残っているかを確認し、消えていれば張り直す。
 *
 * 取消はdb.run()経由でBEGIN〜COMMITするため、withAutoSave(db.runを監視)の保存経路に乗る。一方、
 * トリガーの張り直しや記録の受け渡しはメインDBを変えない内部処理なので、保存を予約しないようdb.exec()で行う
 * (db.run()にすると、読み取りだけの呼び出しの後にも毎回DB全体の再保存が走ってしまう)。
 */
export function createOperationHistory(
  db: Database,
  options: { limit?: number; maxBytes?: number } = {},
): OperationHistory {
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT
  const maxBytes = options.maxBytes ?? DEFAULT_HISTORY_MAX_BYTES
  const operations: StoredOperation[] = []
  let nextId = 1
  let groupDepth = 0
  let groupLabel = ''
  let groupRecords: DrainedRecord[] = []
  let notice: HistoryNotice | null = null
  /** 履歴の表に書いてある操作のid */
  let persistedIds = new Set<number>()

  installTriggers(db)

  // 履歴の表が無いDB(スキーマが古いまま渡されたとき)は、従来どおりメモリだけで動く
  const persistent = HISTORY_TABLES.every(
    (name) => db.exec(`SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = '${name}'`).length > 0,
  )
  const signature = persistent ? computeSchemaSignature(db) : ''
  if (persistent) {
    const loaded = loadPersistedHistory(db, signature)
    for (const operation of loaded.operations) {
      operations.push({ ...operation, bytes: serializeOperation(operation).byteSize })
    }
    while (operations.length > limit) operations.shift()
    persistedIds = new Set(loaded.operations.map((o) => o.id))
    nextId = loaded.nextId
    notice = loaded.notice
  }

  /**
   * メモリの履歴を、履歴の表へ合わせる。バイト数の上限に収まる、新しい側の連続した範囲だけを書く
   * (途中の1件が入らなければ、それより古い操作は書かない。間が抜けた履歴は取消の順序が崩れるため)。
   * 新しく確定した操作が1件で上限を超えたときは、リロード後に通知するため理由を残す。
   */
  function persist(committed?: StoredOperation): void {
    if (!persistent) return
    const keep: StoredOperation[] = []
    let total = 0
    for (let i = operations.length - 1; i >= 0; i--) {
      if (total + operations[i].bytes > maxBytes) break
      total += operations[i].bytes
      keep.unshift(operations[i])
    }
    const keepIds = new Set(keep.map((o) => o.id))
    deletePersistedOperations(
      db,
      [...persistedIds].filter((id) => !keepIds.has(id)),
    )
    for (const operation of keep) {
      if (persistedIds.has(operation.id)) continue
      insertPersistedOperation(db, operation, serializeOperation(operation))
    }
    persistedIds = keepIds
    const tooLarge = committed !== undefined && committed.bytes > maxBytes
    writePersistedState(db, {
      signature,
      nextId,
      ...(tooLarge ? { notice: { reason: 'too_large' as const, label: committed.label } } : {}),
    })
  }

  /** 履歴をすべて破棄する(取消が現在のDBと合わないと判断したとき)。理由は通知として残す */
  function discardAll(reason: 'inconsistent'): void {
    operations.length = 0
    groupRecords = []
    notice = { reason }
    if (!persistent) return
    db.run('DELETE FROM operation_history')
    persistedIds = new Set()
    writePersistedState(db, { signature, nextId, notice })
  }

  /** 一時テーブルの記録をメモリへ移す(一時テーブルは空になる) */
  function drain(): DrainedRecord[] {
    const rows =
      db.exec(`SELECT tbl, op, undo_sql, row_id, before_json, after_json FROM temp.${LOG_TABLE} ORDER BY seq`)[0]?.values ?? []
    if (rows.length > 0) db.exec(`DELETE FROM temp.${LOG_TABLE}`)
    return rows.map(([table, op, sql, rowId, beforeJson, afterJson]) => ({
      table: table as string,
      op: op as UndoRecord['op'],
      sql: sql as string,
      rowId: rowId as number,
      beforeJson: beforeJson as string | null,
      afterJson: afterJson as string | null,
    }))
  }

  /** db.exportでTEMPが消えていれば張り直す */
  function ensureInstalled(): void {
    const present = db.exec(`SELECT 1 FROM sqlite_temp_master WHERE name = '${CTL_TABLE}'`).length > 0
    if (!present) installTriggers(db)
  }

  function summarize(records: readonly UndoRecord[]): TableChange[] {
    const byTable = new Map<string, TableChange>()
    for (const record of records) {
      const change = byTable.get(record.table) ?? {
        table: record.table,
        inserted: 0,
        updated: 0,
        deleted: 0,
      }
      if (record.op === 'insert') change.inserted += 1
      else if (record.op === 'update') change.updated += 1
      else change.deleted += 1
      byTable.set(record.table, change)
    }
    return [...byTable.values()]
  }

  function commitOperation(label: string, records: DrainedRecord[], meta?: OperationMeta): void {
    if (records.length === 0) return
    const rowRecords: RowRecord[] = records.map((r) => ({
      table: r.table,
      rowId: r.rowId,
      before: r.beforeJson,
      after: r.afterJson,
    }))
    const detail = buildOperationDetail(db, rowRecords)
    const stored: StoredOperation = {
      id: nextId++,
      label,
      recordedAt: new Date().toISOString(),
      changes: summarize(records),
      // 行ごとの前後のJSONは、詳細を作ったら捨てる(取消に要るのは逆操作のSQLだけ)
      undo: records.map(({ table, op, sql }) => ({ table, op, sql })),
      ...(detail ? { detail } : {}),
      ...(meta ? { meta } : {}),
      bytes: 0,
    }
    stored.bytes = serializeOperation(stored).byteSize
    operations.push(stored)
    while (operations.length > limit) operations.shift()
    persist(stored)
  }

  function toPublic(operation: StoredOperation): HistoryOperation {
    const { id, label, recordedAt, changes, detail, meta } = operation
    return {
      id,
      label,
      recordedAt,
      changes: changes.map((c) => ({ ...c })),
      ...(detail ? { detail } : {}),
      ...(meta ? { meta } : {}),
    }
  }

  function indexOf(operationId: number): number {
    const index = operations.findIndex((o) => o.id === operationId)
    if (index < 0) throw new OperationNotFoundError(operationId)
    return index
  }

  return {
    record<T>(label: string, fn: () => T): T {
      ensureInstalled()
      // この呼び出しより前の、履歴の外で起きた書き込みの記録は、この操作に混ぜない
      if (groupDepth === 0) drain()
      try {
        return fn()
      } finally {
        const records = drain()
        if (groupDepth > 0) groupRecords.push(...records)
        else commitOperation(label, records)
      }
    },

    beginGroup(label: string): void {
      if (groupDepth === 0) {
        ensureInstalled()
        drain()
        groupLabel = label
        groupRecords = []
      }
      groupDepth += 1
    },

    endGroup(meta?: OperationMeta): void {
      if (groupDepth === 0) return
      groupDepth -= 1
      if (groupDepth > 0) return
      // グループの途中でrecordを通らなかった書き込みも、ここで取り込む
      ensureInstalled()
      groupRecords.push(...drain())
      commitOperation(groupLabel, groupRecords, meta)
      groupRecords = []
    },

    list(): HistoryOperation[] {
      return operations.map(toPublic).reverse()
    },

    previewUndoTo(operationId: number): UndoPreview {
      const index = indexOf(operationId)
      return {
        operations: operations.slice(index).map(toPublic).reverse(),
        keptCount: index,
      }
    },

    undoTo(operationId: number): number {
      const index = indexOf(operationId)
      const undone = operations.length - index
      const undoneIds = operations.slice(index).map((o) => o.id)
      const statements: string[] = []
      for (const operation of operations.slice(index).reverse()) {
        for (const record of [...operation.undo].reverse()) statements.push(record.sql)
      }

      ensureInstalled()
      // 履歴の外で起きた書き込みの記録は、取消の対象ではない
      drain()
      db.run('BEGIN')
      try {
        db.exec(`UPDATE temp.${CTL_TABLE} SET suppress = 1`)
        // 逆順に戻す途中は、親子関係が一時的に崩れうるため、FKの検査をCOMMITまで遅らせる
        db.run('PRAGMA defer_foreign_keys = ON')
        for (const statement of statements) {
          db.run(statement)
          // どの取消用SQLも、ちょうど1行を戻す。違えば、履歴がいまのDBと合っていない(別の行を壊す前に止める)
          if (db.getRowsModified() !== 1) throw new HistoryInconsistentError()
        }
        // 戻した操作は、データの変更と同じトランザクションで履歴の表から消す
        if (persistent) {
          deletePersistedOperations(
            db,
            undoneIds.filter((id) => persistedIds.has(id)),
          )
        }
        db.exec(`UPDATE temp.${CTL_TABLE} SET suppress = 0`)
        db.run('COMMIT')
      } catch (error) {
        db.run('ROLLBACK')
        db.exec(`UPDATE temp.${CTL_TABLE} SET suppress = 0`)
        if (error instanceof HistoryInconsistentError) discardAll('inconsistent')
        throw error
      }
      operations.splice(index)
      for (const id of undoneIds) persistedIds.delete(id)
      return undone
    },

    untracked<T>(fn: () => T): T {
      ensureInstalled()
      const previous = db.exec(`SELECT suppress FROM temp.${CTL_TABLE}`)[0].values[0][0] as number
      db.exec(`UPDATE temp.${CTL_TABLE} SET suppress = 1`)
      try {
        return fn()
      } finally {
        db.exec(`UPDATE temp.${CTL_TABLE} SET suppress = ${previous}`)
      }
    },

    clear(): void {
      operations.length = 0
      groupRecords = []
      ensureInstalled()
      drain()
      if (persistent) {
        db.run('DELETE FROM operation_history')
        persistedIds = new Set()
      }
    },

    getNotice(): HistoryNotice | null {
      return notice
    },
  }
}

/**
 * 対象の表(sqlite_内部表・履歴自身を除く全表)ごとに、INSERT/UPDATE/DELETEの一時トリガーを張る。
 * 一時トリガーは、この接続の間だけ有効で、メインDBのファイル(db.export())に書き込まれない。
 * 各トリガーは「その書き込みを打ち消すSQL」を、quote()で値を埋め込んだ文字列として記録する。
 * 行はrowidで特定する(全表がrowid表。INTEGER PRIMARY KEYはrowidの別名)。
 */
function installTriggers(db: Database): void {
  db.exec(
    `CREATE TEMP TABLE IF NOT EXISTS ${LOG_TABLE} (
       seq INTEGER PRIMARY KEY AUTOINCREMENT,
       tbl TEXT NOT NULL,
       op TEXT NOT NULL,
       undo_sql TEXT NOT NULL,
       row_id INTEGER NOT NULL,
       before_json TEXT,
       after_json TEXT
     )`,
  )
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS ${CTL_TABLE} (suppress INTEGER NOT NULL)`)
  if (!db.exec(`SELECT 1 FROM temp.${CTL_TABLE}`).length) {
    db.exec(`INSERT INTO temp.${CTL_TABLE} (suppress) VALUES (0)`)
  }

  const tables = (
    db.exec(
      `SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`,
    )[0]?.values ?? []
  )
    .map((row) => row[0] as string)
    // 履歴自身の表は記録しない(履歴への書き込みを履歴に残さない。計画Issue #296)
    .filter((name) => !HISTORY_TABLES.includes(name))
    // 割勘の入力スナップショット・下書きの表も記録しない(計画Issue #410)。割勘仕訳と同じトランザクションで書く
    // スナップショットが、仕訳の取消と食い違わないよう、仕訳の削除による連鎖の削除にだけ任せる(docs/decisions/2026-12-16-06.md)
    .filter((name) => !UNTRACKED_TABLES.includes(name))

  for (const table of tables) {
    const columns = (db.exec(`PRAGMA main.table_info(${quoteIdent(table)})`)[0]?.values ?? []).map(
      (row) => row[1] as string,
    )
    if (columns.length === 0) continue
    const t = quoteIdent(table)
    const when = `WHEN (SELECT suppress FROM ${CTL_TABLE}) = 0`
    // 詳細(計画Issue #295)を取る表だけ、書き込みの前後の行をJSONで残す。ほかの表はNULL
    const rowJson = DETAIL_ROW_JSON[table]
    const log = (op: 'insert' | 'update' | 'delete', undoExpr: string) => {
      const rowId = op === 'insert' ? 'NEW.rowid' : 'OLD.rowid'
      const before = rowJson && op !== 'insert' ? rowJson('OLD') : 'NULL'
      const after = rowJson && op !== 'delete' ? rowJson('NEW') : 'NULL'
      return (
        `INSERT INTO ${LOG_TABLE} (tbl, op, undo_sql, row_id, before_json, after_json) ` +
        `VALUES (${sqlLiteral(table)}, '${op}', ${undoExpr}, ${rowId}, ${before}, ${after});`
      )
    }

    const oldValues = columns.map((c) => `quote(OLD.${quoteIdent(c)})`).join(` || ',' || `)
    const columnList = columns.map(quoteIdent).join(',')
    const setOld = columns
      .map((c) => `${sqlLiteral(`${quoteIdent(c)}=`)} || quote(OLD.${quoteIdent(c)})`)
      .join(` || ',' || `)

    const triggers: Array<[string, string, string]> = [
      [
        'ins',
        'AFTER INSERT',
        log('insert', `${sqlLiteral(`DELETE FROM ${t} WHERE rowid=`)} || NEW.rowid`),
      ],
      [
        'upd',
        'AFTER UPDATE',
        log(
          'update',
          `${sqlLiteral(`UPDATE ${t} SET `)} || ${setOld} || ${sqlLiteral(' WHERE rowid=')} || NEW.rowid`,
        ),
      ],
      [
        'del',
        'AFTER DELETE',
        log(
          'delete',
          `${sqlLiteral(`INSERT INTO ${t}(rowid,${columnList}) VALUES(`)} || OLD.rowid || ',' || ${oldValues} || ')'`,
        ),
      ],
    ]
    for (const [kind, event, body] of triggers) {
      const name = quoteIdent(`__undo_${kind}_${table}`)
      db.exec(`DROP TRIGGER IF EXISTS temp.${name}`)
      db.exec(`CREATE TEMP TRIGGER ${name} ${event} ON main.${t} ${when} BEGIN ${body} END`)
    }
  }
}
