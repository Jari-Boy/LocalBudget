import type { Database } from 'sql.js'

/**
 * 科目・取引先・プロジェクトの統合(計画Issue #315)で、統合元を参照する行を統合先へ付け替える共通処理。
 * 統合元を削除しても、FK違反(統合ごと失敗)や ON DELETE CASCADE による静かなデータ消失が起きないよう、
 * スキーマ(docs/schema/*.sql)から洗い出した参照テーブルをすべて扱う。呼び出し側のトランザクション内で使う。
 *
 * UNIQUE衝突の扱い(docs/decisions/2026-11-30-03.md):
 * - 予算(同じ科目・同じ月)は、金額を合算して1件にする(破棄すると予算額が静かに減るため)
 * - それ以外(外部明細の記録・手で記録した残高・取込マッピングの紐づけ・明細取込の一時保存)は、
 *   統合先側を優先し、衝突した統合元側の行を破棄する
 */

/** 衝突しない単純な付け替え。仕訳明細・テンプレート行・定期取引ルール行・仕訳下書き行が対象 */
const PLAIN_TABLES: Record<'account_id' | 'counterparty_id' | 'project_id', readonly string[]> = {
  account_id: ['journal_lines', 'journal_template_lines', 'recurring_transaction_rule_lines', 'journal_entry_draft_lines'],
  counterparty_id: [
    'journal_lines',
    'journal_template_lines',
    'recurring_transaction_rule_lines',
    'journal_entry_draft_lines',
    'settlement_batches',
  ],
  project_id: ['journal_lines', 'journal_template_lines', 'recurring_transaction_rule_lines', 'journal_entry_draft_lines'],
}

function reassignPlain(db: Database, column: keyof typeof PLAIN_TABLES, targetId: number, sourceId: number): void {
  for (const table of PLAIN_TABLES[column]) {
    db.run(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [targetId, sourceId])
  }
}

/** 統合先との衝突を無視して付け替え、衝突して残った統合元の行を削除する(統合先優先) */
function reassignKeepingTarget(db: Database, table: string, column: string, targetId: number, sourceId: number): void {
  db.run(`UPDATE OR IGNORE ${table} SET ${column} = ? WHERE ${column} = ?`, [targetId, sourceId])
  db.run(`DELETE FROM ${table} WHERE ${column} = ?`, [sourceId])
}

export function reassignAccountReferences(db: Database, targetId: number, sourceId: number): void {
  reassignPlain(db, 'account_id', targetId, sourceId)

  // 予算: 統合先に同じ月があれば合算し、統合元側は消す。なければ付け替える
  db.run(
    `UPDATE budgets
        SET amount = amount + (SELECT s.amount FROM budgets s WHERE s.account_id = ? AND s.year_month = budgets.year_month)
      WHERE account_id = ?
        AND year_month IN (SELECT year_month FROM budgets WHERE account_id = ?)`,
    [sourceId, targetId, sourceId],
  )
  db.run(
    `DELETE FROM budgets
      WHERE account_id = ? AND year_month IN (SELECT year_month FROM budgets WHERE account_id = ?)`,
    [sourceId, targetId],
  )
  db.run('UPDATE budgets SET account_id = ? WHERE account_id = ?', [targetId, sourceId])

  reassignKeepingTarget(db, 'external_transaction_refs', 'account_id', targetId, sourceId)
  reassignKeepingTarget(db, 'account_balance_records', 'account_id', targetId, sourceId)
  reassignKeepingTarget(db, 'import_mapping_definition_accounts', 'account_id', targetId, sourceId)
  reassignKeepingTarget(db, 'statement_import_drafts', 'target_account_id', targetId, sourceId)
  // 取込の証憑(計画Issue #417)。取込先の付け替えだけが、DBのトリガーでも許される(取込先の名前は取込時のまま)
  db.run('UPDATE statement_import_batches SET target_account_id = ? WHERE target_account_id = ?', [targetId, sourceId])
}

export function reassignCounterpartyReferences(db: Database, targetId: number, sourceId: number): void {
  reassignPlain(db, 'counterparty_id', targetId, sourceId)
}

export function reassignProjectReferences(db: Database, targetId: number, sourceId: number): void {
  reassignPlain(db, 'project_id', targetId, sourceId)
}
