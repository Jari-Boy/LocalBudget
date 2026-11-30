import type { Account } from '../account/Account'

/**
 * 定期仕訳ルールの行の科目として選べる科目か(計画Issue #319)。
 * 除くのは、システムが内部で使うだけで、利用者が定期仕訳の科目に選ぶ意味のない科目に限る。
 * - 初期残高(システム管理の資本): 初期仕訳・自動調整仕訳の相手科目
 * - 残高調整(役割 balance_adjustment): 自動調整仕訳の相手科目
 * 資本を一律には除かない(ユーザー作成の資本科目は選べる、計画Issue #316)。
 * 割勘の一時勘定(未収金・未払金(精算バッチ))は、精算バッチを付ける用途があるため選べる(計画Issue #145)。
 * 雑収入・雑損失は、精算の差額の計上先だが通常の収益・費用としても使えるため選べる。
 * 無効な科目の扱いはここでは決めない(選択欄の無効表示に任せる)。
 */
export function isRecurringRuleSelectableAccount(
  account: Pick<Account, 'category' | 'isSystemManaged'> & Partial<Pick<Account, 'systemRole' | 'isActive'>>,
): boolean {
  if (!account.isSystemManaged) return true
  if (account.category === 'equity') return false
  return account.systemRole !== 'balance_adjustment'
}
