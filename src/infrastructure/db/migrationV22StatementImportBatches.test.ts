/**
 * スキーマ v21 → v22 の差分(MIGRATION_V22_STATEMENT_IMPORT_BATCHES、計画Issue #417)のテスト。
 * 取込の証憑の3つの表と、修正・削除を拒否するトリガーが足されること、既存のデータ(取込の記録)に影響しないこと、
 * 差分を繰り返し流しても失敗しないこと(冪等)、最新スキーマから新規に作ったDBと同じ形になることを検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { LATEST_SCHEMA_SQL } from './migrations'
import { MIGRATION_V22_STATEMENT_IMPORT_BATCHES } from './migrationV22StatementImportBatches'

function runStep(db: Database): void {
  for (const step of MIGRATION_V22_STATEMENT_IMPORT_BATCHES) {
    if (typeof step === 'string') db.run(step)
    else step(db)
  }
}

const names = (db: Database, type: 'table' | 'trigger' | 'index', like: string): string[] =>
  (db.exec(`SELECT name FROM sqlite_master WHERE type = '${type}' AND name LIKE '${like}' ORDER BY name`)[0]?.values ?? []).map((r) => r[0] as string)

/** v21時点の、取込の記録(external_transaction_refs)と仕訳・科目の表だけを持つDBを作る */
async function createV21Database(): Promise<Database> {
  const db = await createTestDatabase()
  db.run('CREATE TABLE accounts (id INTEGER PRIMARY KEY)')
  db.run('CREATE TABLE journal_entries (id INTEGER PRIMARY KEY)')
  db.run('CREATE TABLE external_transaction_refs (id INTEGER PRIMARY KEY, external_id TEXT)')
  db.run("INSERT INTO external_transaction_refs (id, external_id) VALUES (1, 'x')")
  return db
}

describe('MIGRATION_V22_STATEMENT_IMPORT_BATCHES', () => {
  it('取込の証憑の3つの表が足され、既存の取込の記録はそのまま残る(過去分の証憑は作らない)', async () => {
    const db = await createV21Database()

    runStep(db)

    expect(names(db, 'table', 'statement_import_batch%')).toEqual(['statement_import_batch_contents', 'statement_import_batch_lines', 'statement_import_batches'])
    expect(db.exec('SELECT COUNT(*) FROM external_transaction_refs')[0].values[0][0]).toBe(1)
    expect(db.exec('SELECT COUNT(*) FROM statement_import_batches')[0].values[0][0]).toBe(0)
  })

  it('表がすでにあるDBに流しても失敗しない(冪等)', async () => {
    const db = await createV21Database()

    runStep(db)
    runStep(db)

    expect(names(db, 'table', 'statement_import_batch%')).toHaveLength(3)
  })

  it('最新スキーマから新規に作ったDBと、表・索引・トリガーの名前が一致する', async () => {
    const migrated = await createV21Database()
    runStep(migrated)
    const fresh = await createTestDatabase()
    for (const sql of LATEST_SCHEMA_SQL) fresh.run(sql)

    for (const type of ['table', 'index', 'trigger'] as const) {
      expect(names(migrated, type, 'statement_import_batch%')).toEqual(names(fresh, type, 'statement_import_batch%'))
    }
  })
})
