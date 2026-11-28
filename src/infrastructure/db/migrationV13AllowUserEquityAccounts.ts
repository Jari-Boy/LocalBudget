import type { MigrationStep } from './migrations'

/**
 * スキーマ v12 → v13 の差分(ユーザーによる純資産(equity)科目の新設を許可する、計画Issue #316)。
 * ユーザー作成のequity科目(is_system_managed = FALSE)の追加を拒否していたトリガー
 * prevent_user_created_equity_account を取り除く。表の形やデータは変えない。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V13_ALLOW_USER_EQUITY_ACCOUNTS: readonly MigrationStep[] = [
  'DROP TRIGGER IF EXISTS prevent_user_created_equity_account',
]
