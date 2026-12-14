/**
 * スキーマ v18 → v19 の差分(仕訳の下書き明細に精算バッチの列 settlement_batch_id を足す、計画Issue #387)のテスト。
 * 列が無い v18 のDB(最新のDDLから該当の記述を取り除いて作る)に差分を流し、最新スキーマからの新規作成と定義レベルで
 * 一致すること、既存の下書き・明細が保たれて精算バッチはNULLのままであること、移行後は精算バッチを保存でき、
 * 精算バッチの削除では参照だけが外れる(ON DELETE SET NULL)ことを検証する。外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV18 } from './schemaV5ForTests'

const count = (db: Database, sql: string): number => db.exec(sql)[0].values[0][0] as number

/** v18 のDB(下書き明細に settlement_batch_id が無く、user_version = 18)を作り、既存の下書きを入れる */
async function createV18Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV18(sql))
  db.run('PRAGMA user_version = 18')
  db.run("INSERT INTO household_members (id, name) VALUES (1, '自分')")
  db.run("INSERT INTO counterparties (id, name) VALUES (1, '相手')")
  db.run("INSERT INTO accounts (id, category, name, is_reconcilable, is_system_managed) VALUES (1, 'liability', '未払金', 0, 1)")
  db.run("INSERT INTO journal_entry_drafts (id, purpose, household_member_id) VALUES (5, 'manual_entry', 1)")
  db.run("INSERT INTO journal_entry_draft_lines (journal_entry_draft_id, account_id, household_member_id, side, amount) VALUES (5, 1, 1, 'credit', 700)")
  return db
}

describe('スキーマ v18 → v19(下書き明細の精算バッチ)', () => {
  it('最新のスキーマのバージョンは19以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(19)
  })

  it('v18のDBには下書き明細の精算バッチの列が無く、差分を流すと列が足されて最新スキーマと一致する', async () => {
    const db = await createV18Database()
    expect(() => db.exec('SELECT settlement_batch_id FROM journal_entry_draft_lines')).toThrow()

    runMigrations(db)

    expect(getUserVersion(db)).toBe(LATEST_SCHEMA_VERSION)
    const fresh = await createTestDatabase()
    runMigrations(fresh)
    expect(findSchemaDifferences(db, fresh)).toEqual([])
  })

  it('既存の下書きと明細は保たれ、精算バッチはNULLのままになる', async () => {
    const db = await createV18Database()

    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM journal_entry_draft_lines')).toBe(1)
    expect(db.exec('SELECT settlement_batch_id FROM journal_entry_draft_lines')[0].values[0][0]).toBeNull()
  })

  it('移行後は精算バッチを保存でき、精算バッチを削除すると参照だけが外れて明細は残る', async () => {
    const db = await createV18Database()
    runMigrations(db)
    db.run(
      "INSERT INTO settlement_batches (id, name, type, household_member_id, counterparty_id) VALUES (3, '旅行', 'expense_splitting', 1, 1)",
    )
    db.run('UPDATE journal_entry_draft_lines SET settlement_batch_id = 3')

    db.run('DELETE FROM settlement_batches WHERE id = 3')

    expect(count(db, 'SELECT COUNT(*) FROM journal_entry_draft_lines')).toBe(1)
    expect(db.exec('SELECT settlement_batch_id FROM journal_entry_draft_lines')[0].values[0][0]).toBeNull()
  })
})
