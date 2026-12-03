/**
 * describeSettlementBatchPair(精算バッチの組の表示名、計画Issue #340)のユニットテスト。
 * 組(世帯メンバー + 相手)を「自分 × 友達A」の形の文字列にする純粋関数が、相手が世帯メンバーの場合・取引先の場合・
 * 名前が見つからない場合を正しく扱うことを検証する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { describeSettlementBatchPair } from './describeSettlementBatchPair'

const members = new Map([
  [1, '自分'],
  [2, '妻'],
])
const counterparties = new Map([[9, '友達A']])

describe('describeSettlementBatchPair', () => {
  it('相手が取引先なら「世帯メンバー × 取引先」になる', () => {
    expect(
      describeSettlementBatchPair({ householdMemberId: 1, otherHouseholdMemberId: null, counterpartyId: 9 }, members, counterparties),
    ).toBe('自分 × 友達A')
  })

  it('相手が世帯メンバーなら「世帯メンバー × 世帯メンバー」になる(保存されたID順)', () => {
    expect(
      describeSettlementBatchPair({ householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null }, members, counterparties),
    ).toBe('自分 × 妻')
  })

  it('名前が見つからない人は、空にせず「(不明)」と出す', () => {
    expect(
      describeSettlementBatchPair({ householdMemberId: 7, otherHouseholdMemberId: null, counterpartyId: 8 }, members, counterparties),
    ).toBe('(不明) × (不明)')
  })
})
