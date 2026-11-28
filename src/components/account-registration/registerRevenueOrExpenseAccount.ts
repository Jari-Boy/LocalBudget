import type { Account } from '../../domain/account/Account'
import type { AccountCreator } from './registerAccount'

export interface RegisterRevenueOrExpenseAccountInput {
  category: 'revenue' | 'expense' | 'equity'
  name: string
  /** 所属グループ(計画Issue #154)。未指定・nullならグループなしで登録する */
  accountGroupId?: number | null
}

/**
 * 統合登録フロー・収益・費用サブフロー(docs/domain/accounts.md 4章、計画Issue #102)の
 * 確定処理。資本(equity)の科目(元入金・出資金等、計画Issue #316)も同じ扱いで登録する。
 * 「カテゴリ(収益/費用/資本)を選ぶ→科目名を入力する」の2ステップのみで完結し、
 * 名義選択・初期残高入力のステップは持たない。is_reconcilableは資産・負債科目とは異なり
 * 常にnull(DDLのCHECK制約と一致)、householdMemberIdも常にnullで登録する。
 */
export async function registerRevenueOrExpenseAccount(
  accountRepository: AccountCreator,
  input: RegisterRevenueOrExpenseAccountInput,
): Promise<Account> {
  return accountRepository.create({
    category: input.category,
    name: input.name,
    isReconcilable: null,
    householdMemberId: null,
    accountGroupId: input.accountGroupId ?? null,
  })
}
