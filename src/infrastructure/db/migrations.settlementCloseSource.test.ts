/**
 * スキーマ v16 → v17 の差分(仕訳の出どころに、精算で自動で作る仕訳 `settlement_close` を足す、計画Issue #362)のテスト。
 * journal_entries の source_type のCHECKに `settlement_close` が無い v16 のDB(最新のDDLから該当の記述を取り除いて作る)に差分を流し、
 * 最新スキーマからの新規作成と定義レベルで一致すること、既存の仕訳・明細行・関連する表が保たれること、
 * 移行後は `settlement_close` の仕訳を作れて、知らない出どころは引き続き拒否されることを検証する。
 * v18 は、v17 が「差分を登録する前」に適用されて、CHECKが古いまま user_version = 17 になったDBを直す(同じ処理を冪等に流す)。外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { MigrationFailedError } from './migrationErrors'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV16 } from './schemaV5ForTests'

const count = (db: Database, sql: string): number => db.exec(sql)[0].values[0][0] as number

/** v16 のDB(source_type のCHECKに settlement_close が無く、user_version = 16)を作り、既存の仕訳を入れる */
async function createV16Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV16(sql))
  db.run('PRAGMA user_version = 16')
  db.run("INSERT INTO household_members (id, name) VALUES (1, '自分')")
  db.run("INSERT INTO accounts (id, category, name, is_reconcilable) VALUES (1, 'asset', '預金', 0)")
  db.run("INSERT INTO accounts (id, category, name) VALUES (2, 'expense', '食費')")
  db.run("INSERT INTO journal_entries (id, entry_date, household_member_id, source_type) VALUES (10, '2026-12-01', 1, 'manual')")
  db.run("INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, side, amount) VALUES (10, 2, 1, 'debit', 800)")
  db.run("INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, side, amount) VALUES (10, 1, 1, 'credit', 800)")
  return db
}

describe('スキーマ v17 → v18(v17の差分を適用し損ねたDBの修復)', () => {
  /** CHECKが古いまま user_version = 17 になったDB(v17の差分を登録する前に起動して、バージョンだけ進んだ状態) */
  async function createBrokenV17Database(): Promise<Database> {
    const db = await createV16Database()
    db.run('PRAGMA user_version = 17')
    return db
  }

  it('CHECKが古いまま user_version = 17 のDBに差分を流すと、settlement_close の仕訳を作れ、最新スキーマと一致する', async () => {
    const db = await createBrokenV17Database()
    expect(() => db.run("INSERT INTO journal_entries (entry_date, household_member_id, source_type) VALUES ('2026-12-02', 1, 'settlement_close')")).toThrow()

    runMigrations(db)

    expect(getUserVersion(db)).toBe(LATEST_SCHEMA_VERSION)
    db.run("INSERT INTO journal_entries (id, entry_date, household_member_id, source_type) VALUES (11, '2026-12-02', 1, 'settlement_close')")
    const fresh = await createTestDatabase()
    runMigrations(fresh)
    expect(findSchemaDifferences(db, fresh)).toEqual([])
  })

  it('すでに直っているDB(v16から上げたもの)に流しても、何も変わらず、既存の仕訳が保たれる', async () => {
    const db = await createV16Database()
    runMigrations(db)
    const before = db.exec("SELECT sql FROM sqlite_master WHERE name = 'journal_entries'")[0].values[0][0]

    db.run('PRAGMA user_version = 17')
    runMigrations(db)

    expect(db.exec("SELECT sql FROM sqlite_master WHERE name = 'journal_entries'")[0].values[0][0]).toBe(before)
    expect(count(db, 'SELECT COUNT(*) FROM journal_entries')).toBe(1)
  })
})

describe('スキーマ v16 → v17(仕訳の出どころ settlement_close の追加)', () => {
  it('最新のスキーマのバージョンは18以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(18)
  })

  it('v16のDBは settlement_close の仕訳を作れない(差分を流す前の状態の確認)', async () => {
    const db = await createV16Database()

    expect(() => db.run("INSERT INTO journal_entries (entry_date, household_member_id, source_type) VALUES ('2026-12-02', 1, 'settlement_close')")).toThrow()
  })

  it('v16のDBに差分を流すと、最新スキーマからの新規作成と定義レベルで一致し、バージョンが最新になる', async () => {
    const migrated = await createV16Database()
    runMigrations(migrated)
    const fresh = await createTestDatabase()
    runMigrations(fresh)

    expect(getUserVersion(migrated)).toBe(LATEST_SCHEMA_VERSION)
    expect(findSchemaDifferences(migrated, fresh)).toEqual([])
  })

  it('既存の仕訳と明細行は、そのまま保たれる', async () => {
    const db = await createV16Database()

    runMigrations(db)

    expect(count(db, 'SELECT COUNT(*) FROM journal_entries')).toBe(1)
    expect(count(db, 'SELECT COUNT(*) FROM journal_lines WHERE journal_entry_id = 10')).toBe(2)
    expect(count(db, "SELECT COUNT(*) FROM journal_entries WHERE id = 10 AND source_type = 'manual'")).toBe(1)
  })

  it('移行後は settlement_close の仕訳を作れ、知らない出どころは引き続き拒否される', async () => {
    const db = await createV16Database()

    runMigrations(db)

    db.run("INSERT INTO journal_entries (id, entry_date, household_member_id, source_type) VALUES (11, '2026-12-02', 1, 'settlement_close')")
    expect(count(db, "SELECT COUNT(*) FROM journal_entries WHERE source_type = 'settlement_close'")).toBe(1)
    expect(() => db.run("INSERT INTO journal_entries (entry_date, household_member_id, source_type) VALUES ('2026-12-02', 1, 'unknown_source')")).toThrow()
  })

  it('移行後も、明細行の外部キー・仕訳の更新日時のトリガー・インデックスが保たれる', async () => {
    const db = await createV16Database()

    runMigrations(db)

    expect(db.exec('PRAGMA foreign_key_check')).toEqual([])
    expect(count(db, "SELECT COUNT(*) FROM sqlite_master WHERE name = 'journal_entries_set_updated_at'")).toBe(1)
    expect(count(db, "SELECT COUNT(*) FROM sqlite_master WHERE name = 'idx_journal_entries_member'")).toBe(1)
  })
})

describe('v17の差分が失敗したとき', () => {
  it('writable_schema を有効にしたまま残さず、バージョンも定義も変えない(MigrationFailedError)', async () => {
    const db = await createTestDatabase()
    db.run('CREATE TABLE journal_entries (id INTEGER PRIMARY KEY)')
    db.run('PRAGMA user_version = 16')
    const before = db.exec("SELECT sql FROM sqlite_master WHERE name = 'journal_entries'")[0].values[0][0]

    expect(() => runMigrations(db)).toThrow(MigrationFailedError)

    expect(db.exec('PRAGMA writable_schema')[0].values[0][0]).toBe(0)
    expect(getUserVersion(db)).toBe(16)
    expect(db.exec("SELECT sql FROM sqlite_master WHERE name = 'journal_entries'")[0].values[0][0]).toBe(before)
  })
})
