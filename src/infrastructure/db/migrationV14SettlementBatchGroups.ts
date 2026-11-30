import type { MigrationStep } from './migrations'

/**
 * スキーマ v13 → v14 の差分(精算バッチのグループ、計画Issue #275)。
 * 精算バッチグループの表(settlement_batch_groups)を足し、settlement_batches に所属グループ
 * (settlement_batch_group_id、NULL=未分類)と表示順(sort_order)の列を足す。既存のバッチはすべて未分類・
 * 表示順0のままになる(データの変換はしない)。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V14_SETTLEMENT_BATCH_GROUPS: readonly MigrationStep[] = [
  `CREATE TABLE settlement_batch_groups (
     id                INTEGER PRIMARY KEY,
     name              TEXT NOT NULL,
     parent_group_id   INTEGER REFERENCES settlement_batch_groups(id),
     sort_order        INTEGER NOT NULL DEFAULT 0,
     is_active         BOOLEAN NOT NULL DEFAULT TRUE,
     created_at        TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  'CREATE INDEX idx_settlement_batch_groups_parent ON settlement_batch_groups(parent_group_id)',
  `CREATE UNIQUE INDEX idx_settlement_batch_groups_unique_name
   ON settlement_batch_groups(COALESCE(parent_group_id, 0), name)
   WHERE is_active = TRUE`,
  `CREATE TRIGGER prevent_delete_settlement_batch_group_with_children
   BEFORE DELETE ON settlement_batch_groups
   WHEN EXISTS (SELECT 1 FROM settlement_batch_groups WHERE parent_group_id = OLD.id)
   BEGIN
     SELECT RAISE(ABORT, 'cannot delete settlement batch group with child groups');
   END`,
  `CREATE TRIGGER settlement_batch_groups_set_updated_at
   AFTER UPDATE ON settlement_batch_groups
   WHEN NEW.updated_at = OLD.updated_at
   BEGIN
     UPDATE settlement_batch_groups SET updated_at = datetime('now') WHERE id = NEW.id;
   END`,
  'ALTER TABLE settlement_batches ADD COLUMN settlement_batch_group_id INTEGER REFERENCES settlement_batch_groups(id)',
  'ALTER TABLE settlement_batches ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0',
  'CREATE INDEX idx_settlement_batches_group ON settlement_batches(settlement_batch_group_id)',
  `CREATE TRIGGER prevent_delete_settlement_batch_group_with_batches
   BEFORE DELETE ON settlement_batch_groups
   WHEN EXISTS (SELECT 1 FROM settlement_batches WHERE settlement_batch_group_id = OLD.id)
   BEGIN
     SELECT RAISE(ABORT, 'cannot delete settlement batch group with settlement batches');
   END`,
]
