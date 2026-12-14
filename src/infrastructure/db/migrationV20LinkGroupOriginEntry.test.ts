/**
 * スキーマ v19 → v20 の差分(MIGRATION_V20_LINK_GROUP_ORIGIN_ENTRY)のテスト。
 * 関連仕訳グループの表 journal_entry_link_groups に origin_entry_id の列が足されること、
 * 既存のグループがNULLのまま残ること、差分を繰り返し流しても失敗しないこと(冪等)を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { MIGRATION_V20_LINK_GROUP_ORIGIN_ENTRY } from './migrationV20LinkGroupOriginEntry'

function runStep(db: Database): void {
  for (const step of MIGRATION_V20_LINK_GROUP_ORIGIN_ENTRY) {
    if (typeof step === 'string') db.run(step)
    else step(db)
  }
}

function columnNames(db: Database): string[] {
  return (db.exec('PRAGMA table_info(journal_entry_link_groups)')[0]?.values ?? []).map((row) => row[1] as string)
}

/** v19時点の journal_entry_link_groups(origin_entry_id なし)だけを持つDBを作る */
async function createV19Database(): Promise<Database> {
  const db = await createTestDatabase()
  db.run('CREATE TABLE journal_entries (id INTEGER PRIMARY KEY)')
  db.run(
    "CREATE TABLE journal_entry_link_groups (id INTEGER PRIMARY KEY, name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  )
  return db
}

describe('MIGRATION_V20_LINK_GROUP_ORIGIN_ENTRY', () => {
  it('origin_entry_id の列が足され、既存のグループはNULLのまま残る', async () => {
    const db = await createV19Database()
    db.run("INSERT INTO journal_entry_link_groups (name) VALUES ('既存')")

    runStep(db)

    expect(columnNames(db)).toContain('origin_entry_id')
    expect(db.exec('SELECT origin_entry_id FROM journal_entry_link_groups')[0].values).toEqual([[null]])
  })

  it('列がすでにあるDBに流しても失敗しない(冪等)', async () => {
    const db = await createV19Database()

    runStep(db)
    runStep(db)

    expect(columnNames(db).filter((name) => name === 'origin_entry_id')).toHaveLength(1)
  })
})
