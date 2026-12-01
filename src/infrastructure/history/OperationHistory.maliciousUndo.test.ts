/**
 * 細工された操作履歴(バックアップの履歴表)に対する OperationHistory の防御のテスト(計画Issue #334)。
 * 履歴表は、バックアップの.sqliteを取り込むと(履歴を破棄しない設計のため)そのまま読み込まれ、
 * 取消では undo_json の取消用SQLがそのまま実行される。ファイルの作者が書いた任意のSQLを
 * 実行させないよう、読み込み時に取消用SQLを検証し、不正なら履歴全体を破棄して通知することを確かめる。
 * 正規の履歴(記録トリガーが作ったもの)は破棄されないことも合わせて確かめる。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from '../db/createTestDatabase'
import { runMigrations } from '../db/migrations'
import { SqlJsAccountRepository } from '../db/SqlJsAccountRepository'
import { SqlJsJournalEntryRepository } from '../db/SqlJsJournalEntryRepository'
import { createOperationHistory, type OperationHistory } from './OperationHistory'

type DatabaseConstructor = new (data?: Uint8Array) => Database

let db: Database
let journal: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let foodId: number
let history: OperationHistory

function scalar(target: Database, sql: string): number {
  return target.exec(sql)[0].values[0][0] as number
}

function createEntry(amount: number) {
  return journal.create({
    householdMemberId: memberId,
    entryDate: '2026-11-01',
    lines: [
      { householdMemberId: memberId, accountId: foodId, side: 'debit' as const, amount },
      { householdMemberId: memberId, accountId: cashId, side: 'credit' as const, amount },
    ],
  })
}

/** db.export() したバイト列から開き直す(取り込み後のリロードの再現) */
function reload(): { reopened: Database; history: OperationHistory } {
  const reopened = new (db.constructor as DatabaseConstructor)(db.export())
  reopened.run('PRAGMA foreign_keys = ON')
  return { reopened, history: createOperationHistory(reopened) }
}

/** 履歴表の最新1行のundo_jsonを、指定のSQLを持つ1件の取消記録に書き換える(細工したバックアップの再現) */
function tamperUndo(table: string, op: 'insert' | 'update' | 'delete', sql: string): void {
  db.run('UPDATE operation_history SET undo_json = ?', [JSON.stringify([{ table, op, sql }])])
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  db.run(`INSERT INTO household_members (name) VALUES ('自分')`)
  memberId = scalar(db, 'SELECT last_insert_rowid()')
  const accounts = new SqlJsAccountRepository(db)
  journal = new SqlJsJournalEntryRepository(db)
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  history = createOperationHistory(db)
  history.record('journalEntry.create', () => createEntry(1000))
})

describe('細工された取消用SQLの履歴', () => {
  it('複数文の取消用SQLを含む履歴は読み込み時に破棄し、inconsistentを通知する', () => {
    tamperUndo(
      'journal_lines',
      'insert',
      'DELETE FROM "journal_lines" WHERE rowid=1; DELETE FROM "accounts" WHERE rowid>0; DELETE FROM "journal_lines" WHERE rowid=2',
    )

    const { history: reloaded } = reload()

    expect(reloaded.list()).toEqual([])
    expect(reloaded.getNotice()).toEqual({ reason: 'inconsistent' })
  })

  it('履歴の表自身や知らない表を指す取消用SQLを含む履歴は破棄する', () => {
    tamperUndo('operation_history_state', 'update', `UPDATE "operation_history_state" SET "id"=1 WHERE rowid=1`)

    const { history: reloaded } = reload()

    expect(reloaded.list()).toEqual([])
    expect(reloaded.getNotice()).toEqual({ reason: 'inconsistent' })
  })

  it('破棄した履歴の取消用SQLは実行されず、データは変わらない', () => {
    const lineCountBefore = scalar(db, 'SELECT COUNT(*) FROM journal_lines')
    const accountCountBefore = scalar(db, 'SELECT COUNT(*) FROM accounts')
    tamperUndo('journal_lines', 'insert', 'DELETE FROM "accounts"; DELETE FROM "journal_lines" WHERE rowid=1')

    const { reopened, history: reloaded } = reload()

    expect(reloaded.list()).toEqual([])
    expect(scalar(reopened, 'SELECT COUNT(*) FROM journal_lines')).toBe(lineCountBefore)
    expect(scalar(reopened, 'SELECT COUNT(*) FROM accounts')).toBe(accountCountBefore)
  })

  it('破棄は履歴の表からも行を消す(次の保存で細工した行が残り続けない)', () => {
    tamperUndo('journal_lines', 'insert', 'DROP TABLE accounts')

    const { reopened } = reload()

    expect(scalar(reopened, 'SELECT COUNT(*) FROM operation_history')).toBe(0)
  })
})

describe('正規の履歴', () => {
  it('記録トリガーが作った取消用SQL(DELETE・UPDATE・INSERT)は破棄されず、リロード後も取り消せる', () => {
    const entry = createEntry(500)
    history.record('journalEntry.update', () =>
      journal.update(entry.id, {
        householdMemberId: memberId,
        entryDate: '2026-11-02',
        lines: [
          { householdMemberId: memberId, accountId: foodId, side: 'debit' as const, amount: 700 },
          { householdMemberId: memberId, accountId: cashId, side: 'credit' as const, amount: 700 },
        ],
      }),
    )
    history.record('journalEntry.delete', () => journal.delete(entry.id))
    const before = history.list()

    const { history: reloaded } = reload()

    expect(reloaded.getNotice()).toBeNull()
    expect(reloaded.list()).toEqual(before)
    expect(() => reloaded.undoTo(reloaded.list()[reloaded.list().length - 1].id)).not.toThrow()
  })
})
