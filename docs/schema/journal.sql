-- journal_entries / journal_lines / journal_entry_links(明細行単位) のDDL
-- ドメイン定義・各制約の設計判断は docs/domain/journal.md を参照

CREATE TABLE journal_entries (
  id           INTEGER PRIMARY KEY,
  entry_date   TEXT NOT NULL,
  memo         TEXT,
  -- 自由な補足(計画Issue #144)。memo(摘要、何の取引か)とは役割を分ける任意項目で、
  -- 仕訳ごとに1つ(やり取りの履歴は持たない)。
  comment      TEXT,
  currency     TEXT NOT NULL DEFAULT 'JPY',
  source_type  TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_type IN (
      'manual', 'external_import', 'recurring_generated',
      'initial_balance', 'balance_adjustment',
      -- 割勘機能で作る仕訳(計画Issue #149)。割勘かどうかの判定は科目構成ではなくこの値で行う
      'expense_splitting',
      -- 残高の基準点に合わせて自動で入る調整仕訳(元手を含む、計画Issue #205)。導出データで、
      -- 利用者は編集・削除・関連付けできない。initial_balance・balance_adjustmentは旧データ用に残す
      'auto_balance_adjustment',
      -- 精算で自動で作る仕訳(精算完了のクローズの、相殺・振替・差額の調整。計画Issue #362)。利用者が手で起票した精算の仕訳(manual)と
      -- 区別する。バッチに記録して、再オープンで削除する
      'settlement_close'
    )),
  -- 起票者(この仕訳を切った主体)。NOT NULL(docs/domain/journal.md 1.1「起票者」)。
  -- journal_lines.household_member_id(誰の行か)とは別の列。明細行の世帯メンバーの入力時の
  -- 既定値になるが、明細行は常に自分の世帯メンバーを持つため、読み取り側で起票者へ
  -- フォールバックはしない(household-members.md 1.2節、計画Issue #169)。
  household_member_id INTEGER NOT NULL REFERENCES household_members(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 定期取引の生成元(generated_from_rule_id)と、土日の調整でずらす前の期日(recurring_due_date、
-- 計画Issue #164)の列と、その一意インデックスは、定期取引ルールの表を参照するため、
-- docs/schema/recurring_transactions.sql のALTER TABLEで追加する(この表より後に適用される)。

CREATE INDEX idx_journal_entries_member ON journal_entries(household_member_id);

CREATE TABLE journal_lines (
  id                    INTEGER PRIMARY KEY,
  journal_entry_id      INTEGER NOT NULL
    REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id            INTEGER NOT NULL
    REFERENCES accounts(id),
  project_id            INTEGER
    REFERENCES projects(id),
  -- 誰の行か。NOT NULL(継承=NULLは廃止、docs/domain/household-members.md 1.2節、計画Issue #169)。
  -- 開発用のDBは作り直す前提でマイグレーションは行わない(旧バックアップの取込は対象外)
  household_member_id   INTEGER NOT NULL
    REFERENCES household_members(id),
  counterparty_id       INTEGER
    REFERENCES counterparties(id),
  -- 精算バッチのタグ(計画Issue #133)。project_idとは独立したカラムであり、1行に
  -- 両方を同時に設定できる(例: 割勘仕訳の費用行はproject_id(イベント)、未収金(精算バッチ)行は
  -- settlement_batch_id(精算バッチ)をそれぞれ持つ)。未精算残高は
  -- (settlement_batch_id, account_id, household_member_id/counterparty_id)の
  -- 集計で算出する(docs/domain/settlement.md参照)。
  settlement_batch_id   INTEGER
    REFERENCES settlement_batches(id),
  side                  TEXT NOT NULL CHECK (side IN ('debit', 'credit')),
  amount                INTEGER NOT NULL CHECK (amount > 0),
  created_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_journal_lines_entry            ON journal_lines(journal_entry_id);
CREATE INDEX idx_journal_lines_account          ON journal_lines(account_id);
CREATE INDEX idx_journal_lines_project          ON journal_lines(project_id);
CREATE INDEX idx_journal_lines_member           ON journal_lines(household_member_id);
CREATE INDEX idx_journal_lines_counterparty     ON journal_lines(counterparty_id);
CREATE INDEX idx_journal_lines_settlement_batch ON journal_lines(settlement_batch_id);

-- journal_entries.updated_at の自動更新
CREATE TRIGGER journal_entries_set_updated_at
AFTER UPDATE ON journal_entries
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE journal_entries SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- project_id には区分制約はない(household_member_idと同様、全区分で許可。projects.md 1.2参照)

-- counterparty_id は revenue/expense の行にのみ設定可能
-- (project_id と同じ理由でTRIGGERによる実装、counterparties.md 1.2参照)
CREATE TRIGGER prevent_counterparty_on_non_pl_line_insert
BEFORE INSERT ON journal_lines
WHEN NEW.counterparty_id IS NOT NULL
  AND (SELECT category FROM accounts WHERE id = NEW.account_id) NOT IN ('revenue', 'expense')
BEGIN
  SELECT RAISE(ABORT, 'counterparty_id can only be set on revenue/expense lines');
END;

CREATE TRIGGER prevent_counterparty_on_non_pl_line_update
BEFORE UPDATE ON journal_lines
WHEN NEW.counterparty_id IS NOT NULL
  AND (SELECT category FROM accounts WHERE id = NEW.account_id) NOT IN ('revenue', 'expense')
BEGIN
  SELECT RAISE(ABORT, 'counterparty_id can only be set on revenue/expense lines');
END;

-- 精算バッチを持つ明細行の世帯メンバーは、バッチの組(household_member_id・other_household_member_id)に
-- 属する人に限る(計画Issue #340)。取引先は行に付けられないので、取引先側は検証しない
CREATE TRIGGER restrict_settlement_batch_line_member_insert
BEFORE INSERT ON journal_lines
WHEN NEW.settlement_batch_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM settlement_batches b
    WHERE b.id = NEW.settlement_batch_id
      AND NEW.household_member_id IN (b.household_member_id, COALESCE(b.other_household_member_id, b.household_member_id))
  )
BEGIN
  SELECT RAISE(ABORT, 'journal line household member must belong to the settlement batch');
END;

CREATE TRIGGER restrict_settlement_batch_line_member_update
BEFORE UPDATE OF household_member_id, settlement_batch_id ON journal_lines
WHEN NEW.settlement_batch_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM settlement_batches b
    WHERE b.id = NEW.settlement_batch_id
      AND NEW.household_member_id IN (b.household_member_id, COALESCE(b.other_household_member_id, b.household_member_id))
  )
BEGIN
  SELECT RAISE(ABORT, 'journal line household member must belong to the settlement batch');
END;

-- 科目(accounts)に既定のhousehold_member_idが設定されている場合、その科目を使う明細行の
-- household_member_idは科目の既定値で確定させ、明細側での上書きを禁止する
-- (docs/domain/household-members.md 1.2節、計画Issue #88、#169)。明細行は常に世帯メンバーを
-- 持つ(NOT NULL)ため、既定値と同じ値を明示保存する。新規(INSERT)は科目の既定値と異なる値を
-- 拒否する。更新(UPDATE)は、household_member_idを変えない限り許可する。科目の既定メンバーを
-- 変えて過去の行を「そのまま残す」と選んだ場合、旧メンバーのままの行の金額等を編集できる
-- ようにするため。household_member_idを変える場合だけ、科目の既定値との一致を検証する
-- (counterparty_idの区分制約と同じTRIGGERパターン)。
CREATE TRIGGER prevent_household_member_override_on_default_account_line_insert
BEFORE INSERT ON journal_lines
WHEN (SELECT household_member_id FROM accounts WHERE id = NEW.account_id) IS NOT NULL
  AND NEW.household_member_id != (SELECT household_member_id FROM accounts WHERE id = NEW.account_id)
BEGIN
  SELECT RAISE(ABORT, 'household_member_id cannot override an account default household_member_id');
END;

CREATE TRIGGER prevent_household_member_override_on_default_account_line_update
BEFORE UPDATE ON journal_lines
WHEN NEW.household_member_id != OLD.household_member_id
  AND (SELECT household_member_id FROM accounts WHERE id = NEW.account_id) IS NOT NULL
  AND NEW.household_member_id != (SELECT household_member_id FROM accounts WHERE id = NEW.account_id)
BEGIN
  SELECT RAISE(ABORT, 'household_member_id cannot override an account default household_member_id');
END;

-- 貸借バランス(借方合計=貸方合計)はDBで強制しない。journal.md 1.3参照。
-- JournalEntryRepository がトランザクション書き込み前に検証する。

-- 割勘対象行(計画Issue #271)。割勘仕訳(source_type = 'expense_splitting')が、元のどの明細行を割ったかの記録。
-- 割勘済みの判定を行単位で持つためのもので、割勘仕訳の行と元の行の1対1の対応や科目一致・金額上限の検証は持たない
-- (計画Issue #138で廃止したjournal_entry_linksとの違い。検証を持たない参照だけの表)。
-- 1つの元の行を、相手ごとの複数の割勘仕訳が参照できる(主キーは仕訳と行の組)。
-- 割勘仕訳を削除すると記録も消え、その行は割勘済みでなくなる(ON DELETE CASCADE)。
-- 元の行は、記録がある間は削除できない(ON DELETE RESTRICT。行の削除・元の仕訳の削除を拒否する)。
-- 元の行の金額・貸借の変更もトリガーで拒否する。科目の付け替えは止めない(科目の統合が、元の行と割勘仕訳の行の科目を同時に付け替えるので整合が保たれる。
-- 画面からの仕訳の編集で科目を変えるのは、リポジトリが拒否する)。
CREATE TABLE expense_split_source_lines (
  split_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  source_line_id INTEGER NOT NULL REFERENCES journal_lines(id) ON DELETE RESTRICT,
  PRIMARY KEY (split_entry_id, source_line_id)
);

CREATE INDEX idx_expense_split_source_lines_source ON expense_split_source_lines(source_line_id);

CREATE TRIGGER prevent_change_on_expense_split_source_line
BEFORE UPDATE ON journal_lines
WHEN (NEW.side != OLD.side OR NEW.amount != OLD.amount)
  AND EXISTS (SELECT 1 FROM expense_split_source_lines WHERE source_line_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'expense split source line cannot change side or amount');
END;

-- 割勘の入力スナップショット(計画Issue #410)。割勘タブの入力(選んだ元の行・分担・按分・案件・精算バッチの選択・摘要・起票者)を
-- JSONで持つ。origin = 'recorded' は、記録した割勘仕訳が持つスナップショット(split_entry_id で仕訳に結びつく。仕訳を削除すると連鎖して消える)。
-- 履歴タブの取り消しで「下書きに戻す」を選ぶと、origin = 'cancelled'・split_entry_id = NULL に昇格して下書きとして残る
-- (仕訳の削除の前に昇格する)。'manual' は割勘タブの「一時保存」。下書きは仕訳に結びつかない。
-- 参照先(元の行・案件・精算バッチ・世帯メンバー・取引先)には外部キーを張らない。再開時に検証して、戻せないものは外す
-- (docs/decisions/2026-11-19-03.md の明細取込の一時保存と同じ方針)。書き込みは操作履歴に残さない(docs/decisions/2026-12-16-06.md)。
CREATE TABLE expense_split_snapshots (
  id             INTEGER PRIMARY KEY,
  split_entry_id INTEGER UNIQUE REFERENCES journal_entries(id) ON DELETE CASCADE,
  origin         TEXT NOT NULL CHECK (origin IN ('recorded', 'manual', 'cancelled')),
  snapshot       TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((origin = 'recorded') = (split_entry_id IS NOT NULL))
);

-- クローズ時の振替仕訳(計画Issue #249)。残高が残ったままの精算バッチをクローズすると、残りの残高を雑損失・雑収入へ
-- 振り替える仕訳を自動で作る。その仕訳を記録する表で、再オープンのときに、ここにある仕訳を削除して残高を元に戻す。
-- 仕訳を削除すると記録も消える(ON DELETE CASCADE。画面から振替仕訳を消した場合は、再オープンで消す対象が減るだけ)。
-- バッチ側は、仕訳に紐づくバッチの物理削除を禁止するトリガーがあるため、RESTRICTのままでよい。
CREATE TABLE settlement_batch_close_entries (
  settlement_batch_id INTEGER NOT NULL REFERENCES settlement_batches(id),
  journal_entry_id    INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  PRIMARY KEY (settlement_batch_id, journal_entry_id)
);

CREATE INDEX idx_settlement_batch_close_entries_entry ON settlement_batch_close_entries(journal_entry_id);

-- 関連仕訳グループ(多対多、計画Issue #138)。journal_entry_links(明細行単位のsettles/allocates
-- リンク)は計画Issue #138で完全に撤廃した。残高計算・消込判定の役割は計画Issue #133で
-- settlement_batch_idタグの集計方式に移管済みであり、残っていた表示系の役割(関連仕訳の
-- 一覧表示)は以下の多対多グループに置き換わった(経緯はdocs/decisions/2026-11-02-01.md参照)。
-- 「関連仕訳を
-- ユーザーが一覧表示できる」役割を置き換える表示専用の軽量なグルーピング。link_type(種別タグ)
-- は持たず、残高計算・消込判定には一切関与しない。1つの仕訳(journal_entries)が複数のグループに
-- 同時に所属できる(所属数の上限なし)。ドメイン定義はdocs/domain/journal.md 1.8を参照。
-- nameはユーザーが任意で付けられる表示名(未設定時はUI側で「グループ1」等の既定名を表示する、
-- ドメイン層では永続化しない)。
-- origin_entry_idは、このグループを作った仕訳(割勘仕訳)。その仕訳を削除すると、グループも
-- 所属行ごと消える(割勘の取り消しで、元仕訳どうしの関連も消すため)。割勘以外のグループはNULL。
CREATE TABLE journal_entry_link_groups (
  id              INTEGER PRIMARY KEY,
  name            TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  origin_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE CASCADE
);

CREATE TABLE journal_entry_link_group_memberships (
  id               INTEGER PRIMARY KEY,
  link_group_id    INTEGER NOT NULL REFERENCES journal_entry_link_groups(id) ON DELETE CASCADE,
  journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (link_group_id, journal_entry_id)
);

CREATE INDEX idx_journal_entry_link_group_memberships_group ON journal_entry_link_group_memberships(link_group_id);
CREATE INDEX idx_journal_entry_link_group_memberships_entry ON journal_entry_link_group_memberships(journal_entry_id);

-- メンバーが0件になったグループ(全メンバーの仕訳が削除された等)は自動的に削除する
-- (計画Issue #138の懸念点「グループに所属する仕訳が0件になった場合の後始末」への対応)。
CREATE TRIGGER journal_entry_link_groups_delete_when_empty
AFTER DELETE ON journal_entry_link_group_memberships
WHEN NOT EXISTS (
  SELECT 1 FROM journal_entry_link_group_memberships WHERE link_group_id = OLD.link_group_id
)
BEGIN
  DELETE FROM journal_entry_link_groups WHERE id = OLD.link_group_id;
END;

-- journal_entry_drafts / journal_entry_draft_lines のDDL
-- journal_entries とは異なり貸借バランス・NOT NULL制約を課さない(入力途中の状態を許容するため)
-- ドメイン定義・設計判断は docs/domain/journal.md 3章を参照

CREATE TABLE journal_entry_drafts (
  id           INTEGER PRIMARY KEY,
  purpose      TEXT NOT NULL DEFAULT 'manual_entry'
    CHECK (purpose IN ('manual_entry')),
  entry_date   TEXT,
  memo         TEXT,
  -- journal_entries.commentに対応する下書き側の列(計画Issue #144)
  comment      TEXT,
  currency     TEXT,
  -- 起票者(journal_entries.household_member_id相当)。下書き段階では未入力状態を許容する
  -- ためNULL可(journal_entriesと異なりNOT NULLにしない、docs/domain/journal.md 3章の
  -- 「バランス制約と同様、必須化の対象外」方針、計画Issue #88)。確定時にNULLのままだと
  -- journal_entries.household_member_idのNOT NULL制約により確定操作が失敗する。
  household_member_id INTEGER REFERENCES household_members(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE journal_entry_draft_lines (
  id                      INTEGER PRIMARY KEY,
  journal_entry_draft_id  INTEGER NOT NULL
    REFERENCES journal_entry_drafts(id) ON DELETE CASCADE,
  account_id              INTEGER
    REFERENCES accounts(id),
  project_id              INTEGER
    REFERENCES projects(id),
  household_member_id     INTEGER
    REFERENCES household_members(id),
  counterparty_id         INTEGER
    REFERENCES counterparties(id),
  -- 精算バッチのタグ(計画Issue #387)。下書き段階ではバッチの検証(立替金・未払金への限定、組の世帯メンバー)をせず、
  -- 確定時にJournalEntryRepositoryが検証する。精算バッチを削除したときは参照だけを外す
  settlement_batch_id     INTEGER
    REFERENCES settlement_batches(id) ON DELETE SET NULL,
  side                    TEXT CHECK (side IS NULL OR side IN ('debit', 'credit')),
  amount                  INTEGER,
  created_at              TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_journal_entry_draft_lines_draft ON journal_entry_draft_lines(journal_entry_draft_id);

-- journal_entry_drafts.updated_at の自動更新
CREATE TRIGGER journal_entry_drafts_set_updated_at
AFTER UPDATE ON journal_entry_drafts
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE journal_entry_drafts SET updated_at = datetime('now') WHERE id = NEW.id;
END;
