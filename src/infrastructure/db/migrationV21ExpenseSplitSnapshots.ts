import type { Database } from 'sql.js'
import type { MigrationStep } from './migrations'

/** expense_split_snapshots の表がすでにあるか */
function hasSnapshotTable(db: Database): boolean {
  return db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'expense_split_snapshots'").length > 0
}

/**
 * スキーマ v20 → v21 の差分(割勘の入力スナップショットの表の追加、計画Issue #410)。
 * 割勘の入力をJSONで持つ表(expense_split_snapshots)を足す。記録した割勘仕訳が持つスナップショットと、
 * 下書き(手動の一時保存・取り消しから)を、同じ表で持つ。既存の割勘仕訳はスナップショットを持たない
 * (入力を復元できないため。補完はしない。取り消しは従来どおり完全削除になる)。表がすでにあるDBには何もしない(冪等)。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/journal.sql)が変わっても書き換えない。
 */
export const MIGRATION_V21_EXPENSE_SPLIT_SNAPSHOTS: readonly MigrationStep[] = [
  (db) => {
    if (hasSnapshotTable(db)) return
    db.run(`CREATE TABLE expense_split_snapshots (
      id             INTEGER PRIMARY KEY,
      split_entry_id INTEGER UNIQUE REFERENCES journal_entries(id) ON DELETE CASCADE,
      origin         TEXT NOT NULL CHECK (origin IN ('recorded', 'manual', 'cancelled')),
      snapshot       TEXT NOT NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK ((origin = 'recorded') = (split_entry_id IS NOT NULL))
    )`)
  },
]
