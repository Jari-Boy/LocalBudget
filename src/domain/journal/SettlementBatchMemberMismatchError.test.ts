/**
 * SettlementBatchMemberMismatchError(精算バッチの組に属さない世帯メンバーの明細にバッチが付いていたときのドメインエラー、
 * 計画Issue #387)のテスト。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { SettlementBatchMemberMismatchError } from './SettlementBatchMemberMismatchError'

describe('SettlementBatchMemberMismatchError', () => {
  it('対象のバッチIDと世帯メンバーIDを持ち、nameで型を判別できる', () => {
    const error = new SettlementBatchMemberMismatchError(7, 3)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('SettlementBatchMemberMismatchError')
    expect(error.settlementBatchId).toBe(7)
    expect(error.householdMemberId).toBe(3)
  })
})
