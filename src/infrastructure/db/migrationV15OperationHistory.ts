import type { MigrationStep } from './migrations'

/**
 * スキーマ v14 → v15 の差分(操作履歴の永続化、計画Issue #296)。
 * 履歴の表(operation_history)と、履歴全体の状態の表(operation_history_state)を足す。どちらも空で始まる
 * (データの変換はしない)。履歴の表が無い旧バックアップを取り込んでも、この差分で空の表が足されるだけで、
 * 履歴が無い状態として動く。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V15_OPERATION_HISTORY: readonly MigrationStep[] = [
  `CREATE TABLE operation_history (
     id            INTEGER PRIMARY KEY,
     label         TEXT NOT NULL,
     recorded_at   TEXT NOT NULL,
     changes_json  TEXT NOT NULL,
     detail_json   TEXT,
     meta_json     TEXT,
     undo_json     TEXT NOT NULL,
     byte_size     INTEGER NOT NULL
   )`,
  `CREATE TABLE operation_history_state (
     id                 INTEGER PRIMARY KEY CHECK (id = 1),
     schema_signature   TEXT NOT NULL,
     next_operation_id  INTEGER NOT NULL,
     notice             TEXT
   )`,
]
