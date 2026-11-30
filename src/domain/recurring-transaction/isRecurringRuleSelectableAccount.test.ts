/**
 * isRecurringRuleSelectableAccount(計画Issue #319)のユニットテスト。
 * 定期仕訳ルールの行の科目として選べる科目かどうかの判定を検証する。
 * 除くのは「定期仕訳の科目として意味のないシステム管理科目」(初期残高・残高調整)だけで、
 * 資本を一律には除かない。外部依存なし(純粋関数)。
 */
import { describe, expect, it } from 'vitest'
import { isRecurringRuleSelectableAccount } from './isRecurringRuleSelectableAccount'

describe('isRecurringRuleSelectableAccount', () => {
  it('システム管理の資本科目(初期残高)は選べない', () => {
    expect(isRecurringRuleSelectableAccount({ category: 'equity', isSystemManaged: true })).toBe(false)
  })

  it('ユーザー作成の資本科目(元入金・出資金など)は選べる', () => {
    expect(isRecurringRuleSelectableAccount({ category: 'equity', isSystemManaged: false })).toBe(true)
  })

  it('通常の科目は区分を問わず選べる', () => {
    for (const category of ['asset', 'liability', 'revenue', 'expense'] as const) {
      expect(isRecurringRuleSelectableAccount({ category, isSystemManaged: false })).toBe(true)
    }
  })

  it('自動調整仕訳の相手科目(残高調整)は選べない', () => {
    expect(
      isRecurringRuleSelectableAccount({ category: 'expense', isSystemManaged: true, systemRole: 'balance_adjustment' }),
    ).toBe(false)
  })

  it('雑収入・雑損失は通常の収益・費用として選べる', () => {
    expect(
      isRecurringRuleSelectableAccount({ category: 'revenue', isSystemManaged: true, systemRole: 'settlement_gain' }),
    ).toBe(true)
    expect(
      isRecurringRuleSelectableAccount({ category: 'expense', isSystemManaged: true, systemRole: 'settlement_loss' }),
    ).toBe(true)
  })

  it('割勘の一時勘定(システム管理の資産・負債)は精算バッチ用に選べる(計画Issue #145)', () => {
    expect(isRecurringRuleSelectableAccount({ category: 'asset', isSystemManaged: true })).toBe(true)
    expect(isRecurringRuleSelectableAccount({ category: 'liability', isSystemManaged: true })).toBe(true)
  })

  it('無効化した科目の扱いは判定に影響しない(従来どおり選択欄の無効表示に任せる)', () => {
    expect(
      isRecurringRuleSelectableAccount({ category: 'expense', isSystemManaged: false, isActive: false }),
    ).toBe(true)
  })
})
