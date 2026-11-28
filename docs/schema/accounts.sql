-- accounts / account_groups のDDL
-- ドメイン定義・各制約の設計判断は docs/domain/accounts.md を参照

CREATE TABLE accounts (
  id                   INTEGER PRIMARY KEY,
  category             TEXT NOT NULL
    CHECK (category IN ('asset','liability','equity','revenue','expense')),
  name                 TEXT NOT NULL,
  is_reconcilable      BOOLEAN,
  -- 登録時の「外部明細(CSV)はありますか?」の回答(計画Issue #189)。is_reconcilableは
  -- 「外部明細あり・残高なし」と「外部明細なし」を区別できないため、回答そのものを保存する。
  -- 作成時に決まり、以後変更しない(UIに変更手段がない)。資産・負債はtrue/false、他区分はNULL
  has_external_statement BOOLEAN,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  -- お気に入り(計画Issue #231 フェーズ4、docs/domain/accounts.md)。選択欄の先頭の「★ お気に入り」に固定表示する。
  -- 表示専用で、集計・照合には関与しない。システム管理科目は変更できない(下のprevent_non_name_change_on_system_managed_account)
  is_favorite         BOOLEAN NOT NULL DEFAULT FALSE,
  is_system_managed    BOOLEAN NOT NULL DEFAULT FALSE,
  -- システム管理科目の役割(計画Issue #223)。科目を名前や「区分+システム管理」の推測ではなく役割で引くための印で、
  -- 改名されても見つけられる。役割を持てるのはシステム管理科目だけで、役割と区分は対応する(下のCHECK)。
  -- 同じ役割の科目は1件(idx_accounts_unique_system_role)。付与後は変更できない
  -- (prevent_non_name_change_on_system_managed_account)。役割のない科目はNULL
  system_role          TEXT
    CHECK (system_role IN ('settlement_gain','settlement_loss','balance_adjustment')),
  -- 残高の基準点に合うように自動で調整仕訳を入れるか(計画Issue #205、docs/domain/reconciliation.md 1.6)。
  -- 資産・負債だけが使う。オフでも最初の基準点(元手)の仕訳は作る。開発用のDBは作り直す前提でマイグレーションは行わない
  auto_balance_adjustment BOOLEAN NOT NULL DEFAULT TRUE,
  household_member_id  INTEGER REFERENCES household_members(id),
  account_group_id     INTEGER REFERENCES account_groups(id),
  sort_order           INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (category IN ('asset','liability') AND is_reconcilable IS NOT NULL) OR
    (category NOT IN ('asset','liability') AND is_reconcilable IS NULL)
  ),
  -- 資産・負債以外は持たない。資産・負債でNULLなのは、回答を保存する前に作られた行(未記録)だけで、
  -- その場合はis_reconcilableから推定する(照合する科目は外部明細あり、それ以外はなし)
  CHECK (category IN ('asset','liability') OR has_external_statement IS NULL),
  -- 外部明細の残高で照合する科目は、外部明細があることが前提
  CHECK (NOT (is_reconcilable = TRUE AND has_external_statement = FALSE)),
  -- 役割を持てるのはシステム管理科目だけ。役割と区分は対応する(精算の差益=収益、差損・残高調整=費用)
  CHECK (
    system_role IS NULL OR (
      is_system_managed = TRUE AND
      category = CASE system_role WHEN 'settlement_gain' THEN 'revenue' ELSE 'expense' END
    )
  )
);

-- 同じ役割の科目は1件だけ
CREATE UNIQUE INDEX idx_accounts_unique_system_role
ON accounts(system_role)
WHERE system_role IS NOT NULL;

CREATE INDEX idx_accounts_group ON accounts(account_group_id);

-- 区分の変更を禁止
CREATE TRIGGER prevent_category_change
BEFORE UPDATE OF category ON accounts
WHEN OLD.category != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'category cannot be changed');
END;

-- equity区分も、ユーザーが新規作成できる(is_system_managed = FALSEで作れる)。
-- 以前は、決算振替をしない設計のため資本科目の新設を禁止するトリガー
-- (prevent_user_created_equity_account)を置いていたが、元入金・出資金などの元手を「初期残高」とは別に
-- 管理したいという要望で、スキーマv13(計画Issue #316)で取り除いた。システム管理のequity科目(初期残高)の
-- 保護は、is_system_managedの更新・削除を拒否する下のトリガー群が引き続き担う。

-- 仕訳・予算・定期取引ルールが紐づく科目の物理削除を禁止
-- (budgets.account_id・recurring_transaction_rule_lines.account_id は
--  ON DELETEアクションを持たないFKのため、ここで参照の有無を検証する。
--  household_membersのprevent_delete_member_with_referencesと同じパターン)
CREATE TRIGGER prevent_delete_account_with_references
BEFORE DELETE ON accounts
WHEN EXISTS (SELECT 1 FROM journal_lines WHERE account_id = OLD.id)
  OR EXISTS (SELECT 1 FROM budgets WHERE account_id = OLD.id)
  OR EXISTS (SELECT 1 FROM recurring_transaction_rule_lines WHERE account_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete account with references');
END;

-- 勘定科目名は区分内でユニーク(非アクティブは除外)
CREATE UNIQUE INDEX idx_accounts_unique_name_per_category
ON accounts(category, name)
WHERE is_active = TRUE;

-- システム管理科目(is_system_managed = TRUE)の削除を禁止
-- (domain/accounts.md 3.1: 初期残高・残高調整などは削除・区分変更・
--  非アクティブ化を禁止し、nameの変更のみ許可する)
CREATE TRIGGER prevent_delete_system_managed_account
BEFORE DELETE ON accounts
WHEN OLD.is_system_managed = TRUE
BEGIN
  SELECT RAISE(ABORT, 'cannot delete a system-managed account');
END;

-- システム管理科目のname・account_group_id・sort_order以外のフィールド変更を禁止(非アクティブ化を含む)。
-- グループと並び順は表示専用のため自由に変更できる(計画Issue #143)
-- 区分(category)の変更はprevent_category_changeで全科目共通に禁止済みのためここでは扱わない
CREATE TRIGGER prevent_non_name_change_on_system_managed_account
BEFORE UPDATE ON accounts
WHEN OLD.is_system_managed = TRUE
  AND (
    NEW.is_active IS NOT OLD.is_active OR
    NEW.is_favorite IS NOT OLD.is_favorite OR
    NEW.household_member_id IS NOT OLD.household_member_id OR
    NEW.is_reconcilable IS NOT OLD.is_reconcilable OR
    NEW.is_system_managed IS NOT OLD.is_system_managed OR
    (OLD.system_role IS NOT NULL AND NEW.system_role IS NOT OLD.system_role)
  )
BEGIN
  SELECT RAISE(ABORT, 'system-managed accounts can only change name');
END;

-- updated_at の自動更新
CREATE TRIGGER accounts_set_updated_at
AFTER UPDATE ON accounts
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE accounts SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- 科目統合(複数科目を1科目に集約する操作)の操作ログ
-- ドメイン定義は docs/domain/accounts.md 2.2 を参照
CREATE TABLE account_merge_log (
  id                   INTEGER PRIMARY KEY,
  target_account_id    INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  target_account_name  TEXT NOT NULL,
  source_account_id    INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  source_account_name  TEXT NOT NULL,
  line_count           INTEGER NOT NULL CHECK (line_count >= 0),
  merged_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_account_merge_log_target ON account_merge_log(target_account_id);
CREATE INDEX idx_account_merge_log_source ON account_merge_log(source_account_id);

CREATE TABLE account_groups (
  id                INTEGER PRIMARY KEY,
  name              TEXT NOT NULL,
  parent_group_id   INTEGER REFERENCES account_groups(id),
  -- 作成時点で確定し、以後変更できない(prevent_account_group_category_change、計画Issue #129)。
  -- equityも許可する(システム管理科目のグループ化のため、計画Issue #143)
  category          TEXT NOT NULL CHECK (category IN ('asset','liability','equity','revenue','expense')),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_account_groups_parent ON account_groups(parent_group_id);

-- グループのcategoryは作成後変更できない(計画Issue #129、accounts.prevent_category_changeと同じ発想)
CREATE TRIGGER prevent_account_group_category_change
BEFORE UPDATE OF category ON account_groups
WHEN OLD.category != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'account group category cannot be changed');
END;

-- 親グループと子グループは常に同一categoryでなければならない(新規作成時、計画Issue #129)
CREATE TRIGGER prevent_account_group_parent_category_mismatch_on_insert
BEFORE INSERT ON account_groups
WHEN NEW.parent_group_id IS NOT NULL
  AND (SELECT category FROM account_groups WHERE id = NEW.parent_group_id) != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'account group category must match its parent group category');
END;

-- 親グループと子グループは常に同一categoryでなければならない(親グループの変更時、計画Issue #129)
CREATE TRIGGER prevent_account_group_parent_category_mismatch_on_update
BEFORE UPDATE OF parent_group_id ON account_groups
WHEN NEW.parent_group_id IS NOT NULL
  AND (SELECT category FROM account_groups WHERE id = NEW.parent_group_id) != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'account group category must match its parent group category');
END;

-- 勘定科目が紐づくグループの物理削除を禁止
CREATE TRIGGER prevent_delete_account_group_with_accounts
BEFORE DELETE ON account_groups
WHEN EXISTS (SELECT 1 FROM accounts WHERE account_group_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete account group with accounts');
END;

-- 子グループを持つグループの物理削除を禁止
CREATE TRIGGER prevent_delete_account_group_with_children
BEFORE DELETE ON account_groups
WHEN EXISTS (SELECT 1 FROM account_groups WHERE parent_group_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'cannot delete account group with child groups');
END;

-- グループ名は同じ親グループ内でユニーク(非アクティブは除外)。
-- parent_group_id = NULL(最上位)はCOALESCEで0に束ね、最上位グループ同士の重複も検出する
CREATE UNIQUE INDEX idx_account_groups_unique_name
ON account_groups(COALESCE(parent_group_id, 0), name)
WHERE is_active = TRUE;

-- updated_at の自動更新
CREATE TRIGGER account_groups_set_updated_at
AFTER UPDATE ON account_groups
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE account_groups SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- 科目のcategoryは、直接所属するグループのcategoryと一致しなければならない(新規作成時、計画Issue #129)。
-- account_groupsを参照するためこのテーブルの定義より後に置く
CREATE TRIGGER prevent_account_group_category_mismatch_on_insert
BEFORE INSERT ON accounts
WHEN NEW.account_group_id IS NOT NULL
  AND (SELECT category FROM account_groups WHERE id = NEW.account_group_id) != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'account category must match its account group category');
END;

-- 科目のcategoryは、直接所属するグループのcategoryと一致しなければならない(グループ変更時、計画Issue #129)
CREATE TRIGGER prevent_account_group_category_mismatch_on_update
BEFORE UPDATE OF account_group_id ON accounts
WHEN NEW.account_group_id IS NOT NULL
  AND (SELECT category FROM account_groups WHERE id = NEW.account_group_id) != NEW.category
BEGIN
  SELECT RAISE(ABORT, 'account category must match its account group category');
END;
