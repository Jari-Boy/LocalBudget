/**
 * SettlementBatchClosedError(クローズ済みの精算バッチを使おうとしたときのドメインエラー、計画Issue #387)のテスト。
 * 外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { SettlementBatchClosedError } from './SettlementBatchClosedError'

describe('SettlementBatchClosedError', () => {
  it('対象のバッチIDを持ち、nameで型を判別できる', () => {
    const error = new SettlementBatchClosedError(7)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('SettlementBatchClosedError')
    expect(error.settlementBatchId).toBe(7)
  })
})
