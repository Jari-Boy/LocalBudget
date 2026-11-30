/**
 * スキーマ v14 → v15 の差分(操作履歴の永続化、計画Issue #296)のテスト。
 * 履歴の表(operation_history・operation_history_state)が無い v14 のDB(最新のDDLから該当の記述を取り除いて作る)に
 * 差分を流し、最新スキーマからの新規作成と定義レベルで一致すること、既存のデータが保たれること、
 * 履歴の表が空で始まる(旧バックアップの取込でも履歴は無いだけで壊れない)ことを検証する。
 * 外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV14 } from './schemaV5ForTests'

/** v14 のDB(履歴の表が無く、user_version = 14)を作り、既存の世帯メンバーを入れる */
async function createV14Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV14(sql))
  db.run('PRAGMA user_version = 14')
  db.run("INSERT INTO household_members (name) VALUES ('自分')")
  return db
}

describe('スキーマ v14 → v15(操作履歴の永続化)', () => {
  it('最新のスキーマのバージョンは15以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(15)
  })

  it('v14のDBに差分を流すと、最新スキーマからの新規作成と定義レベルで一致し、バージョンが最新になる', async () => {
    const migrated = await createV14Database()
    runMigrations(migrated)
    const fresh = await createTestDatabase()
    runMigrations(fresh)

    expect(getUserVersion(migrated)).toBe(LATEST_SCHEMA_VERSION)
    expect(findSchemaDifferences(migrated, fresh)).toEqual([])
  })

  it('既存のデータは保たれ、履歴の表は空で始まる', async () => {
    const db = await createV14Database()
    runMigrations(db)

    expect(db.exec('SELECT COUNT(*) FROM household_members')[0].values[0][0]).toBe(1)
    expect(db.exec('SELECT COUNT(*) FROM operation_history')[0].values[0][0]).toBe(0)
    expect(db.exec('SELECT COUNT(*) FROM operation_history_state')[0].values[0][0]).toBe(0)
  })

  it('履歴の状態の表は1行しか持てない', async () => {
    const db = await createTestDatabase()
    runMigrations(db)
    db.run("INSERT INTO operation_history_state (id, schema_signature, next_operation_id) VALUES (1, 'x', 1)")

    expect(() =>
      db.run("INSERT INTO operation_history_state (id, schema_signature, next_operation_id) VALUES (2, 'x', 1)"),
    ).toThrow()
  })
})
