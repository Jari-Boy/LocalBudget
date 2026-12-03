import type { SettlementBatch } from './SettlementBatch'

/**
 * 精算バッチの組(世帯メンバー + 相手)を「自分 × 友達A」の形の表示名にする(計画Issue #340)。
 * 世帯メンバー2人の組は順序なしで、保存されたID順に並べる。名前が見つからない人は「(不明)」と出す。
 */
export function describeSettlementBatchPair(
  batch: Pick<SettlementBatch, 'householdMemberId' | 'otherHouseholdMemberId' | 'counterpartyId'>,
  memberNameById: ReadonlyMap<number, string>,
  counterpartyNameById: ReadonlyMap<number, string>,
): string {
  const unknown = '(不明)'
  const first = memberNameById.get(batch.householdMemberId) ?? unknown
  const second =
    batch.otherHouseholdMemberId !== null
      ? (memberNameById.get(batch.otherHouseholdMemberId) ?? unknown)
      : (counterpartyNameById.get(batch.counterpartyId ?? -1) ?? unknown)
  return `${first} × ${second}`
}
