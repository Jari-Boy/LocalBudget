import type { Database } from 'sql.js'
import type { MigrationStep } from './migrations'

/** journal_entry_link_groups に origin_entry_id がすでにあるか */
function hasOriginEntryColumn(db: Database): boolean {
  const info = db.exec('PRAGMA table_info(journal_entry_link_groups)')
  return (info[0]?.values ?? []).some((row) => row[1] === 'origin_entry_id')
}

/**
 * スキーマ v19 → v20 の差分(割勘の取り消しで、割勘専用の関連仕訳グループも消す)。
 * journal_entry_link_groups に origin_entry_id(NULL許容、ON DELETE CASCADE)を足す。割勘仕訳を作るときに
 * その仕訳のidを入れ、割勘仕訳を削除すると、グループも所属行ごと連鎖して消える。
 * 既存のグループはNULLのまま(起票済みの割勘は対象外。データの変換はしない)。
 * 列がすでにあるDBには何もしない(冪等)。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V20_LINK_GROUP_ORIGIN_ENTRY: readonly MigrationStep[] = [
  (db) => {
    if (hasOriginEntryColumn(db)) return
    db.run(
      'ALTER TABLE journal_entry_link_groups ADD COLUMN origin_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE CASCADE',
    )
  },
]
