import type { MigrationStep } from './migrations'

/**
 * スキーマ v15 → v16 の差分(精算バッチを「世帯メンバー + 相手」の組にする、計画Issue #340)。
 * 既存の精算バッチは、仕訳の行の世帯メンバーから組を割り出さず、すべて削除する(開発用のデータしかない前提。決定は
 * 計画Issue #340のコメントを参照)。削除の範囲は、バッチと、バッチに属する割勘・精算・クローズの仕訳(明細行とともに)、
 * クローズの記録。取込・定期取引・下書きで作った仕訳は、バッチの参照だけを外して残す(取込済みの口座の残高や、取込の記録
 * (重複取込の防止)を壊さないため)。バッチに属さない仕訳・ほかのマスタは変えない。仕訳テンプレート・定期取引の行は、参照しているバッチを
 * 外す(NULLにする。行自体は残す)。そのうえで、settlement_batches を組の列つきの定義で作り直す
 * (NOT NULL・CHECKはALTER TABLEで足せないため。docs/guides/schema-migration.md 4.2)。
 *
 * 削除の順序: クローズの記録(バッチへの外部キーあり) → バッチに属する仕訳 → バッチ。割勘済みの記録
 * (expense_split_source_lines)は、仕訳を消すと一緒に消え、元の仕訳は割勘されていない状態に戻る。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V16_SETTLEMENT_BATCH_PAIR: readonly MigrationStep[] = [
  // バッチに属する割勘・精算(手入力)の仕訳と、クローズの振替仕訳を、明細行とともに削除する。取込などで作った仕訳は
  // 削除しない(下の「バッチの参照を外す」で、バッチの参照だけ外す)。差分の実行中は外部キーが
  // 無効でON DELETE CASCADEが働かないため、仕訳に付随する行を自分で消す(関連仕訳グループのメンバーは、
  // 消した後に空になったグループがあれば、既存のトリガーが片づける)
  (db) => {
    const found = db.exec(
      `SELECT l.journal_entry_id FROM journal_lines l
         JOIN journal_entries e ON e.id = l.journal_entry_id
        WHERE l.settlement_batch_id IS NOT NULL AND e.source_type IN ('expense_splitting', 'manual')
       UNION
       SELECT journal_entry_id FROM settlement_batch_close_entries`,
    )
    const ids = found.length === 0 ? [] : found[0].values.map((row) => row[0] as number)
    if (ids.length > 0) {
      const list = ids.join(',')
      const lines = `SELECT id FROM journal_lines WHERE journal_entry_id IN (${list})`
      db.run(`DELETE FROM expense_split_source_lines WHERE split_entry_id IN (${list}) OR source_line_id IN (${lines})`)
      db.run(`DELETE FROM journal_entry_link_group_memberships WHERE journal_entry_id IN (${list})`)
      db.run(`DELETE FROM external_transaction_refs WHERE journal_entry_id IN (${list})`)
      db.run(`DELETE FROM journal_lines WHERE journal_entry_id IN (${list})`)
      db.run(`DELETE FROM journal_entries WHERE id IN (${list})`)
    }
  },
  'DELETE FROM settlement_batch_close_entries',
  // 残った仕訳(取込・定期取引・下書き)の行から、バッチの参照を外す
  'UPDATE journal_lines SET settlement_batch_id = NULL WHERE settlement_batch_id IS NOT NULL',
  'UPDATE journal_template_lines SET settlement_batch_id = NULL WHERE settlement_batch_id IS NOT NULL',
  'UPDATE recurring_transaction_rule_lines SET settlement_batch_id = NULL WHERE settlement_batch_id IS NOT NULL',
  'DELETE FROM settlement_batches',

  // テーブルを作り直す。作り直しの途中で、削除したバッチの表を参照するトリガーが残らないよう、先に外す
  'DROP TRIGGER prevent_delete_settlement_batch_group_with_batches',
  `CREATE TABLE settlement_batches_new (
     id               INTEGER PRIMARY KEY,
     name             TEXT NOT NULL,
     type             TEXT NOT NULL
       CHECK (type IN ('expense_splitting')),
     household_member_id        INTEGER NOT NULL REFERENCES household_members(id),
     other_household_member_id  INTEGER REFERENCES household_members(id),
     counterparty_id            INTEGER REFERENCES counterparties(id),
     is_active        BOOLEAN NOT NULL DEFAULT TRUE,
     settlement_batch_group_id INTEGER REFERENCES settlement_batch_groups(id),
     sort_order       INTEGER NOT NULL DEFAULT 0,
     created_at       TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
     CHECK ((other_household_member_id IS NULL) <> (counterparty_id IS NULL)),
     CHECK (other_household_member_id IS NULL OR household_member_id < other_household_member_id)
   )`,
  'DROP TABLE settlement_batches',
  'ALTER TABLE settlement_batches_new RENAME TO settlement_batches',
  'CREATE INDEX idx_settlement_batches_counterparty ON settlement_batches(counterparty_id)',
  'CREATE INDEX idx_settlement_batches_group ON settlement_batches(settlement_batch_group_id)',
  `CREATE TRIGGER prevent_change_settlement_batch_household_members
   BEFORE UPDATE OF household_member_id, other_household_member_id ON settlement_batches
   WHEN NEW.household_member_id IS NOT OLD.household_member_id
     OR NEW.other_household_member_id IS NOT OLD.other_household_member_id
   BEGIN
     SELECT RAISE(ABORT, 'cannot change household members of a settlement batch');
   END`,
  `CREATE TRIGGER prevent_delete_settlement_batch_group_with_batches
   BEFORE DELETE ON settlement_batch_groups
   WHEN EXISTS (SELECT 1 FROM settlement_batches WHERE settlement_batch_group_id = OLD.id)
   BEGIN
     SELECT RAISE(ABORT, 'cannot delete settlement batch group with settlement batches');
   END`,
  `CREATE TRIGGER prevent_delete_settlement_batch_with_journal_lines
   BEFORE DELETE ON settlement_batches
   WHEN EXISTS (SELECT 1 FROM journal_lines WHERE settlement_batch_id = OLD.id)
   BEGIN
     SELECT RAISE(ABORT, 'cannot delete settlement batch with journal lines');
   END`,
  `CREATE TRIGGER settlement_batches_set_updated_at
   AFTER UPDATE ON settlement_batches
   WHEN NEW.updated_at = OLD.updated_at
   BEGIN
     UPDATE settlement_batches SET updated_at = datetime('now') WHERE id = NEW.id;
   END`,

  // バッチを持つ明細行の世帯メンバーは、バッチの組に属する人に限る
  `CREATE TRIGGER restrict_settlement_batch_line_member_insert
   BEFORE INSERT ON journal_lines
   WHEN NEW.settlement_batch_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM settlement_batches b
       WHERE b.id = NEW.settlement_batch_id
         AND NEW.household_member_id IN (b.household_member_id, COALESCE(b.other_household_member_id, b.household_member_id))
     )
   BEGIN
     SELECT RAISE(ABORT, 'journal line household member must belong to the settlement batch');
   END`,
  `CREATE TRIGGER restrict_settlement_batch_line_member_update
   BEFORE UPDATE OF household_member_id, settlement_batch_id ON journal_lines
   WHEN NEW.settlement_batch_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM settlement_batches b
       WHERE b.id = NEW.settlement_batch_id
         AND NEW.household_member_id IN (b.household_member_id, COALESCE(b.other_household_member_id, b.household_member_id))
     )
   BEGIN
     SELECT RAISE(ABORT, 'journal line household member must belong to the settlement batch');
   END`,
]
