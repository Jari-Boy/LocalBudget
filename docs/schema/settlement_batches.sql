-- settlement_batches のDDL
-- ドメイン定義・各制約の設計判断は docs/domain/settlement.md を参照(計画Issue #133)

-- 精算バッチグループ(計画Issue #275)。プロジェクトグループ(project_groups)と同じ仕様:
-- 入れ子可・単一所属・表示専用(集計・残高・クローズの判定には関与しない)。categoryは持たない
CREATE TABLE settlement_batch_groups (
  id                INTEGER PRIMARY KEY,
  name              TEXT NOT NULL,
  parent_group_id   INTEGER REFERENCES settlement_batch_groups(id),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_settlement_batch_groups_parent ON settlement_batch_groups(parent_group_id);

-- グループ名は同じ親グループ内でユニーク(非アクティブは除外)。最上位はCOALESCEで0に束ねる
CREATE UNIQUE INDEX idx_settlement_batch_groups_unique_name
ON settlement_batch_groups(COALESCE(parent_group_id, 0), name)
WHERE is_active = TRUE;

-- 子グループを持つグループの物理削除を禁止
CREATE TRIGGER prevent_delete_settlement_batch_group_with_children
BEFORE DELETE ON settlement_batch_groups
WHEN EXISTS (SELECT 1 FROM settlement_batch_groups WHERE parent_group_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete settlement batch group with child groups');
END;

-- updated_at の自動更新
CREATE TRIGGER settlement_batch_groups_set_updated_at
AFTER UPDATE ON settlement_batch_groups
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE settlement_batch_groups SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- settlement_batch_group_id = NULL は未分類
CREATE TABLE settlement_batches (
  id               INTEGER PRIMARY KEY,
  name             TEXT NOT NULL,
  type             TEXT NOT NULL
    CHECK (type IN ('expense_splitting')),
  -- 組(計画Issue #340)。「世帯メンバー(必須) + 相手(世帯メンバーまたは取引先のどちらか1つ。必須)」を必ず持つ。
  -- 世帯メンバー2人の組は順序なしで、household_member_id < other_household_member_id に揃えて保存する。
  -- 世帯メンバーは作成後に変更できない(トリガー)。バッチを持つ仕訳行の世帯メンバーは組に属する人に限る(journal.sql)
  household_member_id        INTEGER NOT NULL REFERENCES household_members(id),
  other_household_member_id  INTEGER REFERENCES household_members(id),
  counterparty_id            INTEGER REFERENCES counterparties(id),
  -- クローズ(計画Issue #249)。1が有効(未精算)、0がクローズ済み(精算済み)。ユーザーが明示的に決める状態で、
  -- 残高から計算した結果は保存しない(確定後の仕訳の編集は自由なので、保存すると実際の残高と食い違う)。
  -- クローズ済みのバッチは選択欄の候補に出ない(現在の値は残す)。
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  -- 表示用グループ(計画Issue #275)。単一所属。NULL=未分類。表示専用で、集計・照合には関与しない
  settlement_batch_group_id INTEGER REFERENCES settlement_batch_groups(id),
  -- 同じ入れ物(グループ、最上位なら全体)の中での表示順。サブグループと直属のバッチで1つの表示順を共有する
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  -- 相手は、世帯メンバーか取引先のどちらか1つ(計画Issue #340)
  CHECK ((other_household_member_id IS NULL) <> (counterparty_id IS NULL)),
  -- 世帯メンバー2人の組はID順(同じ人どうしの組も、順序違いの二重登録もここで拒否する)
  CHECK (other_household_member_id IS NULL OR household_member_id < other_household_member_id)
);

CREATE INDEX idx_settlement_batches_counterparty ON settlement_batches(counterparty_id);
CREATE INDEX idx_settlement_batches_group ON settlement_batches(settlement_batch_group_id);

-- 組の世帯メンバーは、作成後に変更できない(計画Issue #340)。取引先は、取引先の統合で付け替わるため対象外
-- (相手を固定する制限はリポジトリのupdateが担い、統合は表を直接更新する)
CREATE TRIGGER prevent_change_settlement_batch_household_members
BEFORE UPDATE OF household_member_id, other_household_member_id ON settlement_batches
WHEN NEW.household_member_id IS NOT OLD.household_member_id
  OR NEW.other_household_member_id IS NOT OLD.other_household_member_id
BEGIN
  SELECT RAISE(ABORT, 'cannot change household members of a settlement batch');
END;

-- 精算バッチが所属するグループの物理削除を禁止
CREATE TRIGGER prevent_delete_settlement_batch_group_with_batches
BEFORE DELETE ON settlement_batch_groups
WHEN EXISTS (SELECT 1 FROM settlement_batches WHERE settlement_batch_group_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete settlement batch group with settlement batches');
END;

-- 仕訳明細が紐づく精算バッチの物理削除を禁止(projects.prevent_delete_project_with_journal_linesと同じパターン)
CREATE TRIGGER prevent_delete_settlement_batch_with_journal_lines
BEFORE DELETE ON settlement_batches
WHEN EXISTS (SELECT 1 FROM journal_lines WHERE settlement_batch_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete settlement batch with journal lines');
END;

-- updated_at の自動更新
CREATE TRIGGER settlement_batches_set_updated_at
AFTER UPDATE ON settlement_batches
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE settlement_batches SET updated_at = datetime('now') WHERE id = NEW.id;
END;
