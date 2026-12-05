import type { SettlementBatch, SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'

/** 精算バッチの組(世帯メンバー + 相手)。世帯メンバー2人の組は順序なしで、小さいIDを先にして揃える(計画Issue #340) */
export interface SplitBatchPair {
  householdMemberId: number
  otherHouseholdMemberId: number | null
  counterpartyId: number | null
}

/** 立替者と相手から、割勘で使うバッチの組を作る。世帯メンバーどうしは順序なし */
export function splitBatchPair(payerMemberId: number, partner: SettlementBatchPartner): SplitBatchPair {
  return partner.kind === 'householdMember'
    ? {
        householdMemberId: Math.min(payerMemberId, partner.id),
        otherHouseholdMemberId: Math.max(payerMemberId, partner.id),
        counterpartyId: null,
      }
    : { householdMemberId: payerMemberId, otherHouseholdMemberId: null, counterpartyId: partner.id }
}

/** 組を比べるためのキー(世帯メンバー:相手の世帯メンバー:取引先) */
export function splitBatchPairKey(pair: SplitBatchPair | Pick<SettlementBatch, 'householdMemberId' | 'otherHouseholdMemberId' | 'counterpartyId'>): string {
  return `${pair.householdMemberId}:${pair.otherHouseholdMemberId ?? ''}:${pair.counterpartyId ?? ''}`
}

/** 組の表示名(「世帯メンバー × 相手」)。バッチ名と、割勘タブの表示で使う */
export function splitBatchPairLabel(
  pair: SplitBatchPair,
  memberName: (id: number) => string,
  counterpartyName: (id: number) => string,
): string {
  const other =
    pair.otherHouseholdMemberId !== null ? memberName(pair.otherHouseholdMemberId) : counterpartyName(pair.counterpartyId as number)
  return `${memberName(pair.householdMemberId)} × ${other}`
}

/** 割勘で作る精算バッチの名前。「案件 | 世帯メンバー × 相手」。金額は入れない(金額はバッチに保存しない) */
export function splitBatchName(caseName: string, pairLabel: string): string {
  return `${caseName} | ${pairLabel}`
}
