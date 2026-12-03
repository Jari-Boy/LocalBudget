/**
 * スキーマ v13 → v14 の差分(精算バッチのグループ、計画Issue #275)のテスト。
 * settlement_batch_groups の表と、settlement_batches の settlement_batch_group_id・sort_order の列が無い v13 のDB
 * (最新のDDLから該当の記述を取り除いて作る)に差分を流し、最新スキーマからの新規作成と定義レベルで一致すること、
 * 既存のバッチが未分類(settlement_batch_group_id = NULL)のまま保たれること、所属するバッチがあるグループの
 * 物理削除がトリガーで拒否されることを検証する。外部依存: sql.js(Node上)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL, LATEST_SCHEMA_VERSION, getUserVersion, runMigrations } from './migrations'
import { findSchemaDifferences } from './schemaDifferences'
import { toSchemaV13 } from './schemaV5ForTests'

/** v13 のDB(グループの表と列が無く、user_version = 13)を作り、既存の精算バッチを入れる */
async function createV13Database(): Promise<Database> {
  const db = await createTestDatabase()
  for (const sql of LATEST_SCHEMA_SQL) db.run(toSchemaV13(sql))
  db.run('PRAGMA user_version = 13')
  db.run("INSERT INTO household_members (id, name) VALUES (1, '自分'), (2, '妻')")
  db.run("INSERT INTO settlement_batches (id, name, type) VALUES (1, '10月の割勘', 'expense_splitting')")
  return db
}

describe('スキーマ v13 → v14(精算バッチのグループ)', () => {
  it('最新のスキーマのバージョンは14以上である', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(14)
  })

  it('v13のDBに差分を流すと、最新スキーマからの新規作成と定義レベルで一致し、バージョンが最新になる', async () => {
    const migrated = await createV13Database()
    runMigrations(migrated)
    const fresh = await createTestDatabase()
    runMigrations(fresh)

    expect(getUserVersion(migrated)).toBe(LATEST_SCHEMA_VERSION)
    expect(findSchemaDifferences(migrated, fresh)).toEqual([])
  })

  it('差分のあとに作った精算バッチは、未分類(グループなし)で並び順0として作られる', async () => {
    const db = await createV13Database()
    runMigrations(db)
    db.run("INSERT INTO settlement_batches (id, name, type, household_member_id, other_household_member_id) VALUES (2, '11月', 'expense_splitting', 1, 2)")

    expect(db.exec('SELECT settlement_batch_group_id, sort_order FROM settlement_batches WHERE id = 2')[0].values[0]).toEqual([
      null,
      0,
    ])
  })

  it('差分を流したDBでも、所属するバッチがあるグループの物理削除は拒否される', async () => {
    const db = await createV13Database()
    runMigrations(db)
    db.run("INSERT INTO settlement_batch_groups (id, name) VALUES (1, '2026年')")
    db.run("INSERT INTO settlement_batches (id, name, type, household_member_id, other_household_member_id, settlement_batch_group_id) VALUES (2, '11月', 'expense_splitting', 1, 2, 1)")

    expect(() => db.run('DELETE FROM settlement_batch_groups WHERE id = 1')).toThrow(/settlement batch group/)
  })
})
