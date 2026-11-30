-- operation_history: 操作履歴(ロールバック)の永続化(計画Issue #296)
--
-- 操作履歴は、全表に張った一時(TEMP)トリガーが残す「取消用のSQL」(rowid指定のDELETE/UPDATE/INSERT)を
-- 1操作ごとにまとめたもの。リロードしても取り消せるように、記録をDBファイルの中のこの表へも書く。
-- DB本体と同じdb.export()で保存されるので、履歴とDBが別々に古くなることがなく、バックアップにも入る。
-- この2表は記録トリガーの対象外(自分自身の書き込みを履歴に残さない)。
--
-- 取消用のSQLは、記録した時点のスキーマ・データでしか正しく動かない。operation_history_state.schema_signature
-- (記録時点のスキーマの指紋)が起動時のスキーマと違えば、履歴は破棄する(docs/decisions/2026-11-30-07.md)。

-- 操作1件(バッチは複数の書き込みを含んでも1件)。idは操作の順序(大きいほど新しい)
CREATE TABLE operation_history (
  id            INTEGER PRIMARY KEY,
  label         TEXT NOT NULL,                  -- 操作の種類(例: 'journalEntry.create')
  recorded_at   TEXT NOT NULL,                  -- ISO 8601
  changes_json  TEXT NOT NULL,                  -- 表ごとの変更件数(TableChange[])
  detail_json   TEXT,                           -- 仕訳の前後の詳細(OperationDetail。無ければNULL)
  meta_json     TEXT,                           -- 操作に添えた情報(OperationMeta。無ければNULL)
  undo_json     TEXT NOT NULL,                  -- 取消用のSQL(書き込んだ順の配列。取消では逆順に実行する)
  byte_size     INTEGER NOT NULL                -- この行のJSONの合計バイト数(バイト数の上限の判定に使う)
);

-- 履歴全体の状態(1行だけ)
CREATE TABLE operation_history_state (
  id                 INTEGER PRIMARY KEY CHECK (id = 1),
  schema_signature   TEXT NOT NULL,             -- 履歴を最後に書いた時点のスキーマの指紋
  next_operation_id  INTEGER NOT NULL,          -- 次の操作のid(取り消してもidを再利用しない)
  notice             TEXT                       -- 起動時に利用者へ知らせる理由(NULL=なし。起動時に読んだら消す)
);
