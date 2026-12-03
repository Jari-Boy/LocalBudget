/**
 * OperationHistory の永続化(計画Issue #296)の統合テスト。
 * sql.js(SQLite WASM)をNode上で実際に動かし、履歴がDBファイル内の履歴表(operation_history)へ書かれ、
 * db.export() → 開き直し(リロードの再現)の後も、一覧が残り、リロード前の操作を取り消せることを検証する。
 * 検証する範囲: 件数・バイト数の上限による破棄、1件で上限を超える操作の扱い、スキーマが変わったときの破棄、
 * 取消が現在のDBと合わないと判断したときの破棄、履歴表自身が記録の対象外であること、
 * 保存後に古いバックアップを復元した場合に別の行を壊さないこと、起動時の通知が一度だけ出ること、履歴を読むだけの起動では書き込まない(副次的なWorkerが古いDBで上書き保存しない)こと。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from '../db/createTestDatabase'
import { LATEST_SCHEMA_SQL, runMigrations } from '../db/migrations'
import { toSchemaV14 } from '../db/schemaV5ForTests'
import { SqlJsAccountRepository } from '../db/SqlJsAccountRepository'
import { SqlJsJournalEntryRepository } from '../db/SqlJsJournalEntryRepository'
import {
  createOperationHistory,
  DEFAULT_HISTORY_LIMIT,
  HistoryInconsistentError,
  type OperationHistory,
} from './OperationHistory'

type DatabaseConstructor = new (data?: Uint8Array) => Database

let db: Database
let accounts: SqlJsAccountRepository
let journal: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let foodId: number
let history: OperationHistory

function scalar(target: Database, sql: string): number {
  return target.exec(sql)[0].values[0][0] as number
}

function entryInput(amount: number) {
  return {
    householdMemberId: memberId,
    entryDate: '2026-11-01',
    lines: [
      { householdMemberId: memberId, accountId: foodId, side: 'debit' as const, amount },
      { householdMemberId: memberId, accountId: cashId, side: 'credit' as const, amount },
    ],
  }
}

function createEntry(amount: number) {
  return journal.create(entryInput(amount))
}

/** db.export() したバイト列から開き直す(リロードの再現)。TEMPのトリガーは消え、外部キーはONに戻す */
function reopen(source: Database): Database {
  const reopened = new (source.constructor as DatabaseConstructor)(source.export())
  reopened.run('PRAGMA foreign_keys = ON')
  return reopened
}

function reload(options: { limit?: number; maxBytes?: number } = {}): { reopened: Database; history: OperationHistory } {
  const reopened = reopen(db)
  return { reopened, history: createOperationHistory(reopened, options) }
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  db.run(`INSERT INTO household_members (name) VALUES ('自分')`)
  memberId = scalar(db, 'SELECT last_insert_rowid()')
  accounts = new SqlJsAccountRepository(db)
  journal = new SqlJsJournalEntryRepository(db)
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  history = createOperationHistory(db)
})

describe('リロード後の一覧', () => {
  it('操作を記録してDBを開き直しても、一覧(新しい順)・変更件数・詳細が同じ形で残る', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    history.record('journalEntry.create', () => createEntry(2000))
    const before = history.list()

    const { history: reloaded } = reload()

    expect(reloaded.list()).toEqual(before)
    expect(reloaded.list()[0].detail).toBeDefined()
  })

  it('グループ(バッチ)の操作に添えた情報(meta)も残る', () => {
    history.beginGroup('statementImport.confirm')
    createEntry(1000)
    createEntry(2000)
    history.endGroup({ fileName: 'a.csv', financialInstitutionName: '銀行A' } as never)
    const before = history.list()

    const { history: reloaded } = reload()

    expect(reloaded.list()).toEqual(before)
    expect(reloaded.list()).toHaveLength(1)
  })

  it('リロード後に記録した操作のidは、リロード前の操作のidと重ならず、新しい順に並ぶ', () => {
    history.record('journalEntry.create', () => createEntry(1000))

    const { reopened, history: reloaded } = reload()
    const second = new SqlJsJournalEntryRepository(reopened)
    reloaded.record('journalEntry.create', () => second.create(entryInput(300)))

    const ids = reloaded.list().map((o) => o.id)
    expect(new Set(ids).size).toBe(2)
    expect(ids[0]).toBeGreaterThan(ids[1])
  })

  it('取り消した操作のidは、取消後に記録した操作で再利用されない', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const firstId = history.list()[0].id
    history.undoTo(firstId)
    history.record('journalEntry.create', () => createEntry(2000))

    expect(history.list()[0].id).toBeGreaterThan(firstId)
  })

  it('取り消した操作のidは、リロードをはさんでも再利用されない', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const firstId = history.list()[0].id
    history.undoTo(firstId)

    const { reopened, history: reloaded } = reload()
    reloaded.record('journalEntry.create', () => new SqlJsJournalEntryRepository(reopened).create(entryInput(500)))

    expect(reloaded.list()[0].id).toBeGreaterThan(firstId)
  })
})

describe('リロード後の取消', () => {
  it('リロード前の操作を取り消すと、データが操作前の状態に戻る', () => {
    const created = history.record('journalEntry.create', () => createEntry(1000))
    history.record('journalEntry.delete', () => journal.delete(created.id))
    history.record('journalEntry.create', () => createEntry(2000))

    const { reopened, history: reloaded } = reload()
    const oldest = reloaded.list()[reloaded.list().length - 1]
    reloaded.undoTo(oldest.id)

    expect(scalar(reopened, 'SELECT COUNT(*) FROM journal_entries')).toBe(0)
    expect(reloaded.list()).toHaveLength(0)
  })

  it('取り消した分は履歴の表からも消え、もう一度リロードしても戻ってこない', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    history.record('journalEntry.create', () => createEntry(2000))

    const first = reload()
    first.history.undoTo(first.history.list()[0].id)
    const second = reopen(first.reopened)
    const again = createOperationHistory(second)

    expect(again.list()).toHaveLength(1)
    expect(scalar(second, 'SELECT COUNT(*) FROM journal_entries')).toBe(1)
  })

  it('取消がSQLの実行で失敗したときは、データも履歴の表も変わらない', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const { reopened, history: reloaded } = reload()
    // 取消の途中で必ず失敗するように、取消の対象の表を壊す
    reopened.run('PRAGMA foreign_keys = OFF')
    reopened.run('DROP TABLE journal_lines')

    expect(() => reloaded.undoTo(reloaded.list()[0].id)).toThrow()
    expect(scalar(reopened, 'SELECT COUNT(*) FROM operation_history')).toBe(1)
    expect(reloaded.list()).toHaveLength(1)
  })
})

describe('上限', () => {
  it('件数の上限の既定は100件で、超えた古い操作は履歴の表からも消える', () => {
    expect(DEFAULT_HISTORY_LIMIT).toBe(100)
    const small = createOperationHistory(db, { limit: 3 })
    for (let i = 1; i <= 5; i++) small.record('journalEntry.create', () => createEntry(i * 100))

    expect(scalar(db, 'SELECT COUNT(*) FROM operation_history')).toBe(3)
    const { history: reloaded } = reload({ limit: 3 })
    expect(reloaded.list()).toHaveLength(3)
  })

  it('バイト数の上限を超えると、古い操作から履歴の表(リロード後の一覧)から外れる。リロードまでの間は件数の上限だけで残る', () => {
    const probe = createOperationHistory(db)
    probe.record('journalEntry.create', () => createEntry(100))
    const oneOperationBytes = scalar(db, 'SELECT byte_size FROM operation_history')
    const maxBytes = Math.floor(oneOperationBytes * 1.5)
    // 1件ちょうどと少しの余裕だけの上限。3件記録すると、新しい1件だけが残る
    const tight = createOperationHistory(db, { maxBytes })
    tight.record('journalEntry.create', () => createEntry(200))
    tight.record('journalEntry.create', () => createEntry(300))

    expect(scalar(db, 'SELECT COUNT(*) FROM operation_history')).toBe(1)
    expect(tight.list()).toHaveLength(3)
    const { history: reloaded } = reload({ maxBytes })
    expect(reloaded.list()).toHaveLength(1)
    expect(reloaded.getNotice()).toBeNull()
  })

  it('1件でバイト数の上限を超える操作は、リロードまでは取り消せるが、リロード後はその操作とそれ以前の履歴が無く、取り消せない旨の通知が出る', () => {
    history.record('journalEntry.create', () => createEntry(100))
    const big = createOperationHistory(db, { maxBytes: 200 })
    big.record('journalEntry.create', () => createEntry(200))

    expect(big.list().length).toBeGreaterThanOrEqual(1)
    expect(scalar(db, 'SELECT COUNT(*) FROM operation_history')).toBe(0)

    const { history: reloaded } = reload({ maxBytes: 200 })
    expect(reloaded.list()).toHaveLength(0)
    expect(reloaded.getNotice()).toEqual({ reason: 'too_large', label: 'journalEntry.create' })
  })

  it('大きな操作のあとに記録した操作は、リロード後も残る(それ以前は残らない)', () => {
    const big = createOperationHistory(db, { maxBytes: 3000 })
    big.record('journalEntry.create', () => createEntry(100))
    big.beginGroup('statementImport.confirm')
    for (let i = 0; i < 30; i++) createEntry(1000 + i)
    big.endGroup()
    big.record('journalEntry.update', () => createEntry(300))

    const { history: reloaded } = reload({ maxBytes: 3000 })
    expect(reloaded.list().map((o) => o.label)).toEqual(['journalEntry.update'])
    expect(reloaded.getNotice()?.reason).toBe('too_large')
  })
})

describe('起動時の書き込み', () => {
  it('履歴を一度も書いていないDBを開くだけでは、書き込み(db.run)をしない(自動保存を予約しない)', async () => {
    const fresh = await createTestDatabase()
    runMigrations(fresh)
    const originalRun = fresh.run.bind(fresh)
    const statements: string[] = []
    fresh.run = ((sql: string, ...rest: unknown[]) => {
      statements.push(sql)
      return (originalRun as (...args: unknown[]) => Database)(sql, ...rest)
    }) as Database['run']

    createOperationHistory(fresh)

    expect(statements).toEqual([])
  })

  it('履歴を書いたあとのDBを開くだけでも、書き込みをしない', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const reopened = reopen(db)
    const statements: string[] = []
    const originalRun = reopened.run.bind(reopened)
    reopened.run = ((sql: string, ...rest: unknown[]) => {
      statements.push(sql)
      return (originalRun as (...args: unknown[]) => Database)(sql, ...rest)
    }) as Database['run']

    createOperationHistory(reopened)

    expect(statements).toEqual([])
  })
})

describe('履歴を破棄する条件', () => {
  it('スキーマが変わったDB(マイグレーション直後など)を開くと、履歴は破棄され、その旨の通知が出る', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const migrated = reopen(db)
    migrated.run('ALTER TABLE budgets ADD COLUMN extra_column TEXT')

    const reloaded = createOperationHistory(migrated)

    expect(reloaded.list()).toHaveLength(0)
    expect(reloaded.getNotice()).toEqual({ reason: 'schema_changed' })
    expect(scalar(migrated, 'SELECT COUNT(*) FROM operation_history')).toBe(0)
  })

  it('履歴が空のときにスキーマが変わっていても、通知は出さない', () => {
    createOperationHistory(db)
    const migrated = reopen(db)
    migrated.run('ALTER TABLE budgets ADD COLUMN extra_column TEXT')

    expect(createOperationHistory(migrated).getNotice()).toBeNull()
  })

  it('通知は一度だけ出る(通知を受け取ったあとのリロードでは出ない)', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const migrated = reopen(db)
    migrated.run('ALTER TABLE budgets ADD COLUMN extra_column TEXT')
    expect(createOperationHistory(migrated).getNotice()).not.toBeNull()

    expect(createOperationHistory(reopen(migrated)).getNotice()).toBeNull()
  })

  it('履歴の表の内容が壊れているときは、履歴を破棄して整合不良の通知を出す', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const broken = reopen(db)
    broken.run(`UPDATE operation_history SET undo_json = 'not json'`)

    const reloaded = createOperationHistory(broken)

    expect(reloaded.list()).toHaveLength(0)
    expect(reloaded.getNotice()).toEqual({ reason: 'inconsistent' })
  })

  it('取消がいまのDBと合わない(戻す行が見つからない)と、何も変えずに失敗し、履歴を破棄して整合不良の通知を出す', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    history.record('journalEntry.create', () => createEntry(2000))
    const { reopened, history: reloaded } = reload()
    // 履歴の外で、記録された仕訳の1件が消えた状態にする
    reopened.run('DELETE FROM journal_entries WHERE id = (SELECT MAX(id) FROM journal_entries)')
    const entriesBefore = scalar(reopened, 'SELECT COUNT(*) FROM journal_entries')
    const oldest = reloaded.list()[reloaded.list().length - 1]

    expect(() => reloaded.undoTo(oldest.id)).toThrow(HistoryInconsistentError)

    expect(scalar(reopened, 'SELECT COUNT(*) FROM journal_entries')).toBe(entriesBefore)
    expect(reloaded.list()).toHaveLength(0)
    expect(scalar(reopened, 'SELECT COUNT(*) FROM operation_history')).toBe(0)
    expect(reloaded.getNotice()).toEqual({ reason: 'inconsistent' })
  })
})

describe('バックアップとの関係', () => {
  it('履歴はバックアップ(db.export)に入り、保存後に古いバックアップを復元しても、そのバックアップ時点の履歴で別の行を壊さず取り消せる', () => {
    history.record('journalEntry.create', () => createEntry(1000))
    const backup = db.export()
    history.record('journalEntry.create', () => createEntry(2000))

    const restored = new (db.constructor as DatabaseConstructor)(backup)
    restored.run('PRAGMA foreign_keys = ON')
    const restoredHistory = createOperationHistory(restored)

    expect(restoredHistory.list()).toHaveLength(1)
    restoredHistory.undoTo(restoredHistory.list()[0].id)
    expect(scalar(restored, 'SELECT COUNT(*) FROM journal_entries')).toBe(0)
    expect(scalar(restored, 'SELECT COUNT(*) FROM journal_lines')).toBe(0)
  })

  it('履歴の表の無い旧バックアップをマイグレーションで取り込んでも、履歴が空のまま普通に動く', async () => {
    // v14のDB(履歴の表が無い。v15で足した)を、最新のDDLから該当の記述を取り除いて作る
    const old = await createTestDatabase()
    for (const sql of LATEST_SCHEMA_SQL) old.run(toSchemaV14(sql))
    old.run('PRAGMA user_version = 14')
    runMigrations(old)

    const fresh = createOperationHistory(old)

    expect(fresh.list()).toHaveLength(0)
    expect(fresh.getNotice()).toBeNull()
  })
})

describe('履歴の表自身の扱い', () => {
  it('履歴の表への書き込みは、操作の変更件数にも取消の記録にも現れない', () => {
    history.record('journalEntry.create', () => createEntry(1000))

    const tables = history.list()[0].changes.map((c) => c.table)
    expect(tables).not.toContain('operation_history')
    expect(tables).not.toContain('operation_history_state')
  })
})
