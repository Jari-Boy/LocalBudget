import type { Database } from 'sql.js'
import type { MigrationStep } from './migrations'

/** journal_entry_draft_lines に settlement_batch_id がすでにあるか */
function hasSettlementBatchColumn(db: Database): boolean {
  const info = db.exec('PRAGMA table_info(journal_entry_draft_lines)')
  return (info[0]?.values ?? []).some((row) => row[1] === 'settlement_batch_id')
}

/**
 * スキーマ v18 → v19 の差分(仕訳の下書き明細の精算バッチ、計画Issue #387)。
 * journal_entry_draft_lines に settlement_batch_id(NULL許容)を足す。下書きを保存・再開・確定しても、
 * 明細に付けた精算バッチが落ちないようにするため。精算バッチを削除したときは、下書き明細の参照だけを外す(ON DELETE SET NULL)。
 * 既存の下書き明細は精算バッチなし(NULL)のままになる(すでに失われた精算バッチは復元できない。データの変換はしない)。
 * 列がすでにあるDBには何もしない(v17・v18の差分を繰り返し流すテストと、手で戻したバージョン番号から進めても失敗しないように冪等にする)。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V19_DRAFT_SETTLEMENT_BATCH: readonly MigrationStep[] = [
  (db) => {
    if (hasSettlementBatchColumn(db)) return
    db.run(
      'ALTER TABLE journal_entry_draft_lines ADD COLUMN settlement_batch_id INTEGER REFERENCES settlement_batches(id) ON DELETE SET NULL',
    )
  },
]
