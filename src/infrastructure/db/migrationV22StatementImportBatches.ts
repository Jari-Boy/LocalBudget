import type { Database } from 'sql.js'
import type { MigrationStep } from './migrations'

function hasTable(db: Database, name: string): boolean {
  return db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]).length > 0
}

/**
 * スキーマ v21 → v22 の差分(取込の証憑の表の追加、計画Issue #417)。
 * 取込バッチ(statement_import_batches)・原本CSV(statement_import_batch_contents)・取込した明細(statement_import_batch_lines)と、
 * 修正・削除を拒否するトリガーを足す。データの変換はしない(導入前に取り込んだ分の証憑は作らない。
 * 既存の external_transaction_refs は、重複検知のためにそのまま残す)。表がすでにあるDBには何もしない(冪等)。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/statement_import.sql)が変わっても書き換えない。
 */
export const MIGRATION_V22_STATEMENT_IMPORT_BATCHES: readonly MigrationStep[] = [
  (db) => {
    if (hasTable(db, 'statement_import_batches')) return
    db.run(`CREATE TABLE statement_import_batches (
      id                  INTEGER PRIMARY KEY,
      target_account_id   INTEGER NOT NULL REFERENCES accounts(id),
      target_account_name TEXT NOT NULL,
      mapping_label       TEXT NOT NULL,
      owner_member_name   TEXT,
      file_name           TEXT NOT NULL,
      file_size           INTEGER NOT NULL,
      encoding            TEXT,
      file_sha256         TEXT NOT NULL,
      csv_row_count       INTEGER NOT NULL,
      imported_at         TEXT NOT NULL DEFAULT (datetime('now'))
    )`)
    db.run('CREATE INDEX idx_statement_import_batches_sha256 ON statement_import_batches(file_sha256)')
    db.run('CREATE INDEX idx_statement_import_batches_imported_at ON statement_import_batches(imported_at)')
    db.run(`CREATE TABLE statement_import_batch_contents (
      batch_id INTEGER PRIMARY KEY REFERENCES statement_import_batches(id),
      content  BLOB NOT NULL
    )`)
    db.run(`CREATE TABLE statement_import_batch_lines (
      id               INTEGER PRIMARY KEY,
      batch_id         INTEGER NOT NULL REFERENCES statement_import_batches(id),
      row_order        INTEGER NOT NULL,
      entry_date       TEXT NOT NULL,
      description      TEXT NOT NULL,
      amount           INTEGER NOT NULL,
      journal_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL
    )`)
    db.run('CREATE INDEX idx_statement_import_batch_lines_batch ON statement_import_batch_lines(batch_id, row_order)')
    db.run('CREATE INDEX idx_statement_import_batch_lines_entry ON statement_import_batch_lines(journal_entry_id)')
    db.run(`CREATE TRIGGER statement_import_batches_no_update
BEFORE UPDATE OF id, target_account_name, mapping_label, owner_member_name, file_name, file_size, encoding, file_sha256, csv_row_count, imported_at
ON statement_import_batches
BEGIN
  SELECT RAISE(ABORT, '取込バッチは取込後に変更できません');
END`)
    db.run(`CREATE TRIGGER statement_import_batches_no_delete
BEFORE DELETE ON statement_import_batches
BEGIN
  SELECT RAISE(ABORT, '取込バッチは削除できません');
END`)
    db.run(`CREATE TRIGGER statement_import_batch_contents_no_update
BEFORE UPDATE ON statement_import_batch_contents
BEGIN
  SELECT RAISE(ABORT, '取込の原本は変更できません');
END`)
    db.run(`CREATE TRIGGER statement_import_batch_contents_no_delete
BEFORE DELETE ON statement_import_batch_contents
BEGIN
  SELECT RAISE(ABORT, '取込の原本は削除できません');
END`)
    db.run(`CREATE TRIGGER statement_import_batch_lines_no_update
BEFORE UPDATE OF id, batch_id, row_order, entry_date, description, amount
ON statement_import_batch_lines
BEGIN
  SELECT RAISE(ABORT, '取込した明細は変更できません');
END`)
    db.run(`CREATE TRIGGER statement_import_batch_lines_no_delete
BEFORE DELETE ON statement_import_batch_lines
BEGIN
  SELECT RAISE(ABORT, '取込した明細は削除できません');
END`)
  },
]
