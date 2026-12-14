/**
 * テスト専用: 最新のDDLから、スキーマ v6(計画Issue #231 フェーズ4)で足したお気に入りの列(とその直前のコメント)と、
 * システム管理科目のトリガーの1行を取り除いて、v5 以前のDDLにする。古いバージョンのDBを最新のDDLから作って
 * 差分を流すテストが、v6 の差分(列の追加)と重ならないようにするために使う。お気に入りの記述が無いDDLには何もしない。
 * v8 以降で足したもの(toSchemaV7が取り除く)も取り除く。
 */
export function toSchemaV5(sql: string): string {
  const v5 = toSchemaV7(sql)
    .replace(/ {2}-- お気に入り[\s\S]*?\n {2}is_favorite[^\n]*\n/, '')
    .replace(/ {4}NEW\.is_favorite IS NOT OLD\.is_favorite OR\n/, '')
  if (v5.includes('is_favorite')) throw new Error('v5のDDLにお気に入りの記述が残っている')
  return v5
}

/**
 * テスト専用: 最新のDDLから、スキーマ v8(計画Issue #271)で足した割勘対象行の表・インデックス・トリガーを取り除いて、
 * v7 のDDLにする。v7 以前のDBを最新のDDLから作って差分を流すテストが、v8 の差分(表の追加)と重ならないようにするために使う。
 * 該当の記述が無いDDLには何もしない。
 */
export function toSchemaV7(sql: string): string {
  const v7 = toSchemaV8(sql).replace(/-- 割勘対象行\(計画Issue #271\)[\s\S]*?prevent_change_on_expense_split_source_line[\s\S]*?END;\n\n/, '')
  if (v7.includes('expense_split_source_lines')) throw new Error('v7のDDLに割勘対象行の記述が残っている')
  return v7
}

/**
 * テスト専用: 最新のDDLから、スキーマ v9(計画Issue #249)で足した精算バッチのクローズ(is_activeの列と、
 * クローズ時の振替仕訳の表・インデックス)を取り除いて、v8 のDDLにする。v8 以前のDBを最新のDDLから作って
 * 差分を流すテストが、v9 の差分と重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV8(sql: string): string {
  const v8 = toSchemaV11(sql)
    .replace(/ {2}-- クローズ\(計画Issue #249\)[\s\S]*?\n {2}is_active[^\n]*\n/, '')
    .replace(/-- クローズ時の振替仕訳\(計画Issue #249\)[\s\S]*?idx_settlement_batch_close_entries_entry[^\n]*\n\n/, '')
  if (v8.includes('settlement_batch_close_entries') || (v8.includes('CREATE TABLE settlement_batches') && v8.includes('is_active'))) {
    throw new Error('v8のDDLにクローズの記述が残っている')
  }
  return v8
}

/**
 * テスト専用: 最新のDDLから、スキーマ v12(計画Issue #289)で足した取込の記録の金融機関名の列(とその直前のコメント)を
 * 取り除いて、v11 のDDLにする。v11 以前のDBを最新のDDLから作って差分を流すテストが、v12 の差分(列の追加)と
 * 重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV11(sql: string): string {
  const v11 = toSchemaV12(sql).replace(/ {2}-- 取込時の金融機関名\(計画Issue #289\)[\s\S]*?\n {2}financial_institution_name[^\n]*\n/, '')
  if (v11.includes('financial_institution_name')) throw new Error('v11のDDLに金融機関名の記述が残っている')
  return v11
}

/**
 * テスト専用: 最新のDDLのaccountsの表に、スキーマ v13(計画Issue #316)で取り除いた、ユーザーによるequity科目の
 * 新設を禁止するトリガー(prevent_user_created_equity_account)を足して、v12 のDDLにする。v12 以前のDBを最新の
 * DDLから作って差分を流すテストが、v13 の差分(トリガーの削除)と重ならないようにするために使う。
 * accountsの表を含まないDDLには何もしない。
 */
export function toSchemaV12(sql: string): string {
  const base = toSchemaV13(sql)
  if (!base.includes('CREATE TABLE accounts (')) return base
  if (base.includes('CREATE TRIGGER prevent_user_created_equity_account')) throw new Error('最新のDDLに、equity禁止のトリガーが残っている')
  return `${base}
CREATE TRIGGER prevent_user_created_equity_account
BEFORE INSERT ON accounts
WHEN NEW.category = 'equity' AND NEW.is_system_managed = FALSE
BEGIN
  SELECT RAISE(ABORT, 'equity accounts can only be system-managed');
END;
`
}

/**
 * テスト専用: 最新のDDLから、スキーマ v14(計画Issue #275)で足した精算バッチのグループ(settlement_batch_groups の表・
 * インデックス・トリガーと、settlement_batches の所属グループ・表示順の列)を取り除いて、v13 のDDLにする。
 * v13 以前のDBを最新のDDLから作って差分を流すテストが、v14 の差分と重ならないようにするために使う。
 * 該当の記述が無いDDLには何もしない。
 */
export function toSchemaV13(sql: string): string {
  const base = toSchemaV14(sql)
  if (!base.includes('settlement_batch_group')) return base
  const v13 = base
    .replace(/-- 精算バッチグループ\(計画Issue #275\)[\s\S]*?-- settlement_batch_group_id = NULL は未分類\n/, '')
    .replace(/ {2}-- 表示用グループ\(計画Issue #275\)[\s\S]*?\n {2}sort_order {7}INTEGER NOT NULL DEFAULT 0,\n/, '')
    .replace(/CREATE INDEX idx_settlement_batches_group[^\n]*\n\n-- 精算バッチが所属するグループ[\s\S]*?END;\n/, '')
  if (v13.includes('settlement_batch_group')) throw new Error('v13のDDLに精算バッチグループの記述が残っている')
  return v13
}

/**
 * テスト専用: 最新のDDLから、スキーマ v15(計画Issue #296)で足した操作履歴の表(operation_history・
 * operation_history_state)を取り除いて、v14 のDDLにする。v14 以前のDBを最新のDDLから作って差分を流すテストが、
 * v15 の差分と重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV14(sql: string): string {
  const base = toSchemaV15(sql)
  if (!base.includes('operation_history')) return base
  const v14 = base.replace(/-- operation_history: [\s\S]*$/, '')
  if (v14.includes('operation_history')) throw new Error('v14のDDLに操作履歴の記述が残っている')
  return v14
}

/**
 * テスト専用: 最新のDDLから、スキーマ v16(計画Issue #340)で変えた精算バッチの組(世帯メンバー + 相手)を取り除いて、
 * v15 のDDLにする。具体的には、settlement_batches の household_member_id・other_household_member_id の列と2つのCHECK、
 * 世帯メンバーの変更を拒否するトリガー、バッチを持つ仕訳行の世帯メンバーを検証する2つのトリガーを外し、
 * counterparty_id を元の(NULL可の)1列に戻す。v15 以前のDBを最新のDDLから作って差分を流すテストが、
 * v16 の差分と重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV15(sql: string): string {
  return toSchemaV15Base(toSchemaV16(sql))
}

function toSchemaV15Base(sql: string): string {
  if (!sql.includes('other_household_member_id') && !sql.includes('restrict_settlement_batch_line_member')) return sql
  const v15 = sql
    .replace(
      / {2}-- 組\(計画Issue #340\)[\s\S]*?counterparty_id {12}INTEGER REFERENCES counterparties\(id\),\n/,
      '  counterparty_id  INTEGER REFERENCES counterparties(id),\n',
    )
    .replace(/,\n {2}-- 相手は、世帯メンバーか取引先のどちらか1つ[\s\S]*?\n\);/, '\n);')
    .replace(/\n-- 組の世帯メンバーは、作成後[\s\S]*?END;\n/, '')
    .replace(/-- 精算バッチを持つ明細行の世帯メンバーは[\s\S]*?(?=-- 科目\(accounts\)に既定)/, '')
  if (v15.includes('other_household_member_id') || v15.includes('restrict_settlement_batch_line_member')) {
    throw new Error('v15のDDLに精算バッチの組の記述が残っている')
  }
  return v15
}

/**
 * テスト専用: 最新のDDLから、スキーマ v17(計画Issue #362)で足した仕訳の出どころ `settlement_close` を、journal_entries の
 * source_type のCHECKから取り除いて、v16 のDDLにする。v16 以前のDBを最新のDDLから作って差分を流すテストが、
 * v17 の差分と重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV16(sql: string): string {
  return toSchemaV16Base(toSchemaV18(sql))
}

/**
 * テスト専用: 最新のDDLから、スキーマ v19(計画Issue #387)で足した仕訳の下書き明細の精算バッチの列
 * (journal_entry_draft_lines.settlement_batch_id)を取り除いて、v18 のDDLにする。v18 以前のDBを最新のDDLから作って
 * 差分を流すテストが、v19 の差分(列の追加)と重ならないようにするために使う。該当の記述が無いDDLには何もしない。
 */
export function toSchemaV18(sql: string): string {
  if (!sql.includes('journal_entry_draft_lines')) return sql
  const v18 = sql.replace(/ {2}-- 精算バッチのタグ\(計画Issue #387\)[\s\S]*?ON DELETE SET NULL,\n/, '')
  if (v18.includes('journal_entry_draft_lines') && /journal_entry_draft_lines \([\s\S]*?settlement_batch_id[\s\S]*?\);/.test(v18)) {
    throw new Error('v18のDDLに下書き明細の精算バッチの記述が残っている')
  }
  return v18
}

function toSchemaV16Base(sql: string): string {
  if (!sql.includes("'settlement_close'")) return sql
  const v16 = sql.replace(/,\n {6}-- 精算で自動で作る仕訳[\s\S]*?\n {6}'settlement_close'/, '')
  if (v16.includes('settlement_close')) throw new Error('v16のDDLに精算の出どころの記述が残っている')
  return v16
}
