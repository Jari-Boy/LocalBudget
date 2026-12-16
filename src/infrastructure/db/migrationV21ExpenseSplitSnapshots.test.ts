/**
 * スキーマ v20 → v21 の差分(MIGRATION_V21_EXPENSE_SPLIT_SNAPSHOTS、計画Issue #410)のテスト。
 * 割勘の入力スナップショットの表 expense_split_snapshots が足されること、既存の割勘仕訳に影響しないこと、
 * 差分を繰り返し流しても失敗しないこと(冪等)、記録済みのスナップショットが仕訳なしでは作れない制約を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { MIGRATION_V21_EXPENSE_SPLIT_SNAPSHOTS } from './migrationV21ExpenseSplitSnapshots'

function runStep(db: Database): void {
  for (const step of MIGRATION_V21_EXPENSE_SPLIT_SNAPSHOTS) {
    if (typeof step === 'string') db.run(step)
    else step(db)
  }
}

function tableExists(db: Database): boolean {
  return db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'expense_split_snapshots'").length > 0
}

/** v20時点の、仕訳の表だけを持つDBを作る */
async function createV20Database(): Promise<Database> {
  const db = await createTestDatabase()
  db.run('PRAGMA foreign_keys = ON')
  db.run('CREATE TABLE journal_entries (id INTEGER PRIMARY KEY)')
  db.run('INSERT INTO journal_entries (id) VALUES (1)')
  return db
}

describe('MIGRATION_V21_EXPENSE_SPLIT_SNAPSHOTS', () => {
  it('expense_split_snapshots の表が足され、既存の仕訳はそのまま残る', async () => {
    const db = await createV20Database()

    runStep(db)

    expect(tableExists(db)).toBe(true)
    expect(db.exec('SELECT COUNT(*) FROM journal_entries')[0].values[0][0]).toBe(1)
    expect(db.exec('SELECT COUNT(*) FROM expense_split_snapshots')[0].values[0][0]).toBe(0)
  })

  it('表がすでにあるDBに流しても失敗しない(冪等)', async () => {
    const db = await createV20Database()

    runStep(db)
    runStep(db)

    expect(tableExists(db)).toBe(true)
  })

  it('記録済み(recorded)のスナップショットは、仕訳なしでは作れない', async () => {
    const db = await createV20Database()
    runStep(db)

    expect(() =>
      db.run("INSERT INTO expense_split_snapshots (split_entry_id, origin, snapshot) VALUES (NULL, 'recorded', '{}')"),
    ).toThrow()
  })

  it('下書き(manual・cancelled)は、仕訳に結びつけられない', async () => {
    const db = await createV20Database()
    runStep(db)

    expect(() =>
      db.run("INSERT INTO expense_split_snapshots (split_entry_id, origin, snapshot) VALUES (1, 'manual', '{}')"),
    ).toThrow()
  })

  it('1つの仕訳に結びつくスナップショットは1件だけ', async () => {
    const db = await createV20Database()
    runStep(db)
    db.run("INSERT INTO expense_split_snapshots (split_entry_id, origin, snapshot) VALUES (1, 'recorded', '{}')")

    expect(() =>
      db.run("INSERT INTO expense_split_snapshots (split_entry_id, origin, snapshot) VALUES (1, 'recorded', '{}')"),
    ).toThrow()
  })
})
