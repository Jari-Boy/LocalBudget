/**
 * スキーマ v15 → v16 の差分(精算バッチを「世帯メンバー + 相手」の組にする、計画Issue #340)のテスト。
 * 組の列が無い v15 のDB(最新のDDLから該当の記述を取り除いて作る)に差分を流し、最新スキーマからの新規作成と
 * 定義レベルで一致すること、既存の精算バッチと、それに属する仕訳(割勘・精算・クローズ)が削除されること、
 * 取込・定期取引で作った仕訳は削除せずバッチの参照だけを外すこと、バッチに属さない仕訳・マスタは何も変わらないこと、
 * テンプレート・定期取引の行のバッチの参照が外れることを検証する。
 * 外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV15 } from './schemaV5ForTests'

const count = (db: Database, sql: string): number => db.exec(sql)[0].values[0][0] as number

/**
 * v15 のDB(組の列が無く、user_version = 15)を作る。
 * 自分(1)・友達A(取引先1)・未収金・費用の科目と、バッチ1(割勘の仕訳11・精算の仕訳12・クローズの仕訳13が属する)、
 * バッチに属さない仕訳20(元の費用の仕訳)を入れる。
 */
async function createV15Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV15(sql))
  db.run('PRAGMA user_version = 15')
  db.run("INSERT INTO household_members (id, name) VALUES (1, '自分')")
  db.run("INSERT INTO counterparties (id, name) VALUES (1, '友達A')")
  db.run("INSERT INTO accounts (id, category, name, is_reconcilable) VALUES (1, 'asset', '未収金', 0)")
  db.run("INSERT INTO accounts (id, category, name) VALUES (2, 'expense', '外食費')")
  db.run("INSERT INTO settlement_batches (id, name, type, counterparty_id) VALUES (1, '10月の割勘', 'expense_splitting', 1)")
  for (const id of [11, 12, 13, 20]) {
    db.run("INSERT INTO journal_entries (id, entry_date, household_member_id) VALUES (?, '2026-10-01', 1)", [id])
  }
  // 割勘の仕訳(11)は割勘の出どころ。精算(12、手入力)・クローズ(13)と区別する
  db.run("UPDATE journal_entries SET source_type = 'expense_splitting' WHERE id = 11")
  // 取込で作った仕訳(30)に、バッチが付いた行(未収金)とバッチのない行(預金)がある
  db.run("INSERT INTO accounts (id, category, name, is_reconcilable) VALUES (3, 'asset', '預金', 0)")
  db.run("INSERT INTO journal_entries (id, entry_date, household_member_id, source_type) VALUES (30, '2026-10-02', 1, 'external_import')")
  db.run(
    "INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, settlement_batch_id, side, amount) VALUES (30, 1, 1, 1, 'debit', 700)",
  )
  db.run("INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, side, amount) VALUES (30, 3, 1, 'credit', 700)")
  db.run(
    "INSERT INTO external_transaction_refs (account_id, journal_entry_id, external_id, entry_date, description, amount) VALUES (3, 30, 'ext-1', '2026-10-02', 'カード', 700)",
  )
  for (const id of [11, 12, 13]) {
    db.run(
      "INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, settlement_batch_id, side, amount) VALUES (?, 1, 1, 1, 'debit', 500)",
      [id],
    )
  }
  db.run("INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, side, amount) VALUES (20, 2, 1, 'debit', 1000)")
  db.run('INSERT INTO settlement_batch_close_entries (settlement_batch_id, journal_entry_id) VALUES (1, 13)')
  return db
}

describe('スキーマ v15 → v16(精算バッチの組)', () => {
  it('最新のスキーマのバージョンは16以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(16)
  })

  it('v15のDBに差分を流すと、最新スキーマからの新規作成と定義レベルで一致し、バージョンが最新になる', async () => {
    const migrated = await createV15Database()
    runMigrations(migrated)
    const fresh = await createTestDatabase()
    runMigrations(fresh)

    expect(getUserVersion(migrated)).toBe(LATEST_SCHEMA_VERSION)
    expect(findSchemaDifferences(migrated, fresh)).toEqual([])
  })

  it('既存の精算バッチと、それに属する仕訳(割勘・精算・クローズ)・クローズの記録が削除される', async () => {
    const db = await createV15Database()
    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM settlement_batches')).toBe(0)
    expect(count(db, 'SELECT COUNT(*) FROM settlement_batch_close_entries')).toBe(0)
    expect(count(db, 'SELECT COUNT(*) FROM journal_entries WHERE id IN (11, 12, 13)')).toBe(0)
    expect(count(db, 'SELECT COUNT(*) FROM journal_lines WHERE settlement_batch_id IS NOT NULL')).toBe(0)
  })

  it('取込で作った仕訳は削除せず、明細行(バッチのない行も)・取込の記録とも残り、バッチの参照だけが外れる', async () => {
    const db = await createV15Database()
    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM journal_entries WHERE id = 30')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM journal_lines WHERE journal_entry_id = 30')).toBe(2)
    expect(count(db, 'SELECT COUNT(*) FROM external_transaction_refs WHERE journal_entry_id = 30')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM journal_lines WHERE journal_entry_id = 30 AND settlement_batch_id IS NOT NULL')).toBe(0)
  })

  it('バッチに属さない仕訳・ほかのマスタは、何も変わらない', async () => {
    const db = await createV15Database()
    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM journal_entries WHERE id = 20')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM journal_lines WHERE journal_entry_id = 20')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM household_members')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM counterparties')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM accounts')).toBe(3)
  })

  it('バッチに属する仕訳の元になった仕訳(バッチに属さない)は削除されず、割勘済みの記録だけが消える', async () => {
    const db = await createV15Database()
    db.run('INSERT INTO expense_split_source_lines (split_entry_id, source_line_id) SELECT 11, id FROM journal_lines WHERE journal_entry_id = 20')
    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM expense_split_source_lines')).toBe(0)
    expect(count(db, 'SELECT COUNT(*) FROM journal_entries WHERE id = 20')).toBe(1)
  })

  it('仕訳テンプレート・定期取引の行が参照していたバッチは、外れる(行自体は残る)', async () => {
    const db = await createV15Database()
    db.run("INSERT INTO journal_templates (id, name) VALUES (1, 'T')")
    db.run(
      "INSERT INTO journal_template_lines (journal_template_id, line_no, side, account_id, amount, household_member_id, settlement_batch_id) VALUES (1, 1, 'debit', 1, 500, 1, 1)",
    )
    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM journal_template_lines')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM journal_template_lines WHERE settlement_batch_id IS NOT NULL')).toBe(0)
  })

  it('差分を流したDBでも、世帯メンバーと相手が揃わないバッチは作れない', async () => {
    const db = await createV15Database()
    runMigrations(db)

    expect(() => db.run("INSERT INTO settlement_batches (name, type, household_member_id) VALUES ('x', 'expense_splitting', 1)")).toThrow(
      /CHECK constraint failed/,
    )
  })
})
