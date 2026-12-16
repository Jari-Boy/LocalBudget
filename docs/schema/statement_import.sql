-- import_mapping_definitions のDDL
-- ドメイン定義・各制約の設計判断は docs/domain/statement-import.md を参照

CREATE TABLE import_mapping_definitions (
  id                    INTEGER PRIMARY KEY,
  format_group_id       TEXT NOT NULL,
  is_settled            BOOLEAN,
  label                 TEXT NOT NULL,
  encoding              TEXT NOT NULL DEFAULT 'utf-8',
  delimiter             TEXT NOT NULL DEFAULT ',',
  header_row_count      INTEGER NOT NULL DEFAULT 1,
  date_column           TEXT NOT NULL,
  date_format           TEXT NOT NULL,
  description_column    TEXT NOT NULL,
  amount_mode           TEXT NOT NULL CHECK (amount_mode IN ('single_signed', 'debit_credit_split')),
  amount_column         TEXT,
  debit_column          TEXT,
  credit_column         TEXT,
  balance_column        TEXT,
  external_id_column    TEXT,
  -- 金額の符号を反転して読む(single_signed のみ有効。docs/domain/statement-import.md 1.2・2.1)
  invert_amount_sign    BOOLEAN NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (amount_mode = 'single_signed'
      AND amount_column IS NOT NULL AND debit_column IS NULL AND credit_column IS NULL) OR
    (amount_mode = 'debit_credit_split'
      AND amount_column IS NULL AND debit_column IS NOT NULL AND credit_column IS NOT NULL)
  )
);

CREATE INDEX idx_import_mapping_definitions_format_group ON import_mapping_definitions(format_group_id);

-- 定義と科目の多対多の紐づけ。制限ではなく取込時の候補の優先順位として使う
-- (docs/domain/statement-import.md 2.1・2.3)。定義・科目のどちらを削除しても、紐づけだけが消える
CREATE TABLE import_mapping_definition_accounts (
  definition_id         INTEGER NOT NULL REFERENCES import_mapping_definitions(id) ON DELETE CASCADE,
  account_id            INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (definition_id, account_id)
);

CREATE INDEX idx_import_mapping_definition_accounts_account ON import_mapping_definition_accounts(account_id);

-- updated_at の自動更新
CREATE TRIGGER import_mapping_definitions_set_updated_at
AFTER UPDATE ON import_mapping_definitions
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE import_mapping_definitions SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- 明細取込の一時保存(計画Issue #231 フェーズ3、docs/domain/statement-import.md 1.9)。
-- 件数が多いCSVを1回で入力しきれないときに、取込作業を途中で中断し、後から続きを再開するために持つ。
-- 取込先の科目ごとに1つ(UNIQUE)。同じ取込先で保存し直すと上書きする。全行を確定したとき・破棄したときに削除し、
-- CSVの生データ(銀行明細)をDBに残さない。取込先の科目を削除すると一時保存も消える(ON DELETE CASCADE)。
-- マッピング定義・名義の世帯メンバーを削除しても一時保存は残し、参照だけを外す(ON DELETE SET NULL。再開時に定義を作り直せる)。
CREATE TABLE statement_import_drafts (
  id                INTEGER PRIMARY KEY,
  target_account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  definition_id     INTEGER REFERENCES import_mapping_definitions(id) ON DELETE SET NULL,
  owner_member_id   INTEGER REFERENCES household_members(id) ON DELETE SET NULL,
  -- 行ごとの入力(外部取引ID → 初期値から変えた項目)のJSON。参照先(科目・取引先など)は外部キーを張れないので、再開時に検証する
  row_inputs        TEXT NOT NULL DEFAULT '{}',
  -- 保存時点の取り込み対象の全件数と、そのうち投入できた(相手科目が決まっている)件数。開始状態の一覧の表示用
  total_rows        INTEGER NOT NULL DEFAULT 0,
  filled_rows       INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 一時保存したCSV(生データ)。取り込んだ全ファイルを選んだ順に持ち、取り込むファイルのチェックも覚える
CREATE TABLE statement_import_draft_files (
  id         INTEGER PRIMARY KEY,
  draft_id   INTEGER NOT NULL REFERENCES statement_import_drafts(id) ON DELETE CASCADE,
  file_order INTEGER NOT NULL,
  file_name  TEXT NOT NULL,
  content    BLOB NOT NULL,
  is_checked BOOLEAN NOT NULL DEFAULT 1,
  UNIQUE (draft_id, file_order)
);

-- 取込の証憑(計画Issue #417、docs/domain/statement-import.md 1.10)。取り込んだCSVの記録と原本を、取込後は修正も削除もできない形で持つ。
-- 取込バッチ: 1回の取込(1ファイル)につき1件。取込時点の名前をそのまま写し、あとから科目・定義の名前を変えても証憑は変わらない
-- (取込先・定義への外部キーは、取込先の科目だけ張る。科目はバッチが残っている間は削除できない = ON DELETE RESTRICT)。
CREATE TABLE statement_import_batches (
  id                  INTEGER PRIMARY KEY,
  target_account_id   INTEGER NOT NULL REFERENCES accounts(id),
  target_account_name TEXT NOT NULL,
  mapping_label       TEXT NOT NULL,
  owner_member_name   TEXT,
  file_name           TEXT NOT NULL,
  file_size           INTEGER NOT NULL,
  encoding            TEXT,
  -- 原本(生バイト)のSHA-256。同じCSVの再取込の検知と、保存した原本の整合の確認に使う
  file_sha256         TEXT NOT NULL,
  -- CSVの行数(読めない行を含まない、データ行の数)。取り込んだ件数は取込した明細(statement_import_batch_lines)の行数
  csv_row_count       INTEGER NOT NULL,
  imported_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_statement_import_batches_sha256 ON statement_import_batches(file_sha256);
CREATE INDEX idx_statement_import_batches_imported_at ON statement_import_batches(imported_at);

-- 原本CSV(生バイト)。UPDATE・DELETEはトリガーで拒否する。持たない取込(原本なし)を表す行は作らない(行が無い = 原本なし)
CREATE TABLE statement_import_batch_contents (
  batch_id INTEGER PRIMARY KEY REFERENCES statement_import_batches(id),
  content  BLOB NOT NULL
);

-- 取込した明細(行ごとのスナップショット)。日付・摘要・金額は取込時のまま変えられない。
-- 仕訳への参照だけは、仕訳の削除・置き換えで NULL になる(ON DELETE SET NULL)。external_transaction_refs(ON DELETE CASCADE)とは
-- 別に持つのは、仕訳を消しても証憑を残すため
CREATE TABLE statement_import_batch_lines (
  id               INTEGER PRIMARY KEY,
  batch_id         INTEGER NOT NULL REFERENCES statement_import_batches(id),
  row_order        INTEGER NOT NULL,
  entry_date       TEXT NOT NULL,
  description      TEXT NOT NULL,
  amount           INTEGER NOT NULL,
  journal_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL
);

CREATE INDEX idx_statement_import_batch_lines_batch ON statement_import_batch_lines(batch_id, row_order);
CREATE INDEX idx_statement_import_batch_lines_entry ON statement_import_batch_lines(journal_entry_id);

-- 修正も削除もできない(UI・APIに操作を持たせないことに加えて、DBでも拒否する)。
-- 例外: バッチの取込先は、科目の統合(reassignAccountReferences)で付け替える。行の仕訳への参照は、仕訳の削除で NULL になる
CREATE TRIGGER statement_import_batches_no_update
BEFORE UPDATE OF id, target_account_name, mapping_label, owner_member_name, file_name, file_size, encoding, file_sha256, csv_row_count, imported_at
ON statement_import_batches
BEGIN
  SELECT RAISE(ABORT, '取込バッチは取込後に変更できません');
END;

CREATE TRIGGER statement_import_batches_no_delete
BEFORE DELETE ON statement_import_batches
BEGIN
  SELECT RAISE(ABORT, '取込バッチは削除できません');
END;

CREATE TRIGGER statement_import_batch_contents_no_update
BEFORE UPDATE ON statement_import_batch_contents
BEGIN
  SELECT RAISE(ABORT, '取込の原本は変更できません');
END;

CREATE TRIGGER statement_import_batch_contents_no_delete
BEFORE DELETE ON statement_import_batch_contents
BEGIN
  SELECT RAISE(ABORT, '取込の原本は削除できません');
END;

CREATE TRIGGER statement_import_batch_lines_no_update
BEFORE UPDATE OF id, batch_id, row_order, entry_date, description, amount
ON statement_import_batch_lines
BEGIN
  SELECT RAISE(ABORT, '取込した明細は変更できません');
END;

CREATE TRIGGER statement_import_batch_lines_no_delete
BEFORE DELETE ON statement_import_batch_lines
BEGIN
  SELECT RAISE(ABORT, '取込した明細は削除できません');
END;
