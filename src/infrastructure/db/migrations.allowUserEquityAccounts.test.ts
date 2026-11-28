/**
 * スキーマ v12 → v13 の差分(ユーザーによる純資産(equity)科目の新設を許可する、計画Issue #316)のテスト。
 * 禁止のトリガー prevent_user_created_equity_account が残る v12 のDB(最新のDDLにトリガーを足して作る)に差分を流し、
 * 最新スキーマからの新規作成と定義レベルで一致すること、トリガーが無くなってユーザー作成のequity科目を作れること、
 * 既存の科目(システム管理の「初期残高」を含む)が変わらないことを検証する。外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV12 } from './schemaV5ForTests'

const INSERT_USER_EQUITY = "INSERT INTO accounts (category, name, is_system_managed) VALUES ('equity', '元入金', 0)"

/** v12 のDB(equity禁止のトリガーあり、user_version = 12)を作り、システム管理の「初期残高」を1件入れる */
async function createV12Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV12(sql))
  db.run('PRAGMA user_version = 12')
  db.run("INSERT INTO accounts (id, category, name, is_system_managed) VALUES (1, 'equity', '初期残高', 1)")
  return db
}

describe('スキーマ v12 → v13(ユーザーによるequity科目の新設を許可)', () => {
  it('最新のスキーマのバージョンは13以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(13)
  })

  it('v12のDBは、ユーザー作成のequity科目を拒否する(差分の前提)', async () => {
    const db = await createV12Database()

    expect(() => db.run(INSERT_USER_EQUITY)).toThrow('equity accounts can only be system-managed')
  })

  it('v12のDBに差分を流すと、最新スキーマからの新規作成と定義レベルで一致し、バージョンが最新になる', async () => {
    const migrated = await createV12Database()
    runMigrations(migrated)
    const fresh = await createTestDatabase()
    runMigrations(fresh)

    expect(getUserVersion(migrated)).toBe(LATEST_SCHEMA_VERSION)
    expect(findSchemaDifferences(migrated, fresh)).toEqual([])
  })

  it('差分のあとは、ユーザー作成のequity科目を作れる', async () => {
    const db = await createV12Database()
    runMigrations(db)

    expect(() => db.run(INSERT_USER_EQUITY)).not.toThrow()
  })

  it('既存の「初期残高」は、差分のあとも変わらない', async () => {
    const db = await createV12Database()
    runMigrations(db)

    const [result] = db.exec('SELECT category, name, is_system_managed FROM accounts WHERE id = 1')
    expect(result.values[0]).toEqual(['equity', '初期残高', 1])
  })

  it('新規作成のDBでも、ユーザー作成のequity科目を作れる', async () => {
    const db = await createTestDatabase()
    runMigrations(db)

    expect(() => db.run(INSERT_USER_EQUITY)).not.toThrow()
  })
})
