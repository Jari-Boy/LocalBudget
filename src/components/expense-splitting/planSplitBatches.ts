import type { Account } from '../../domain/account/Account'
import type { SettlementBatch, SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from './expenseSplittingFormParticipant'
import { planLineExpenseSplit, type SelectedSplitLine } from './planLineExpenseSplit'
import { splitBatchPair, splitBatchPairKey } from './splitBatchPairing'

export interface PlannedSplitBatch {
  /** 組のキー(同じ組は1つにまとまる) */
  key: string
  /** 作る(再利用する)バッチの名前。「摘要 / 相手名」 */
  name: string
  /** 組の表示(「自分 × 友達A」) */
  pairLabel: string
  /** 同じ案件に同じ組の有効なバッチが既にあるか(あれば新しくは作らず再利用する) */
  exists: boolean
}

export interface PlanSplitBatchesParams {
  selectedLines: readonly SelectedSplitLine[]
  accounts: readonly Account[]
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  memo: string
  settlementBatches: readonly SettlementBatch[]
  settlementBatchGroups: readonly SettlementBatchGroup[]
  memberName: (id: number) => string
  counterpartyName: (id: number) => string
}

/**
 * 割勘を記録すると作られる(再利用される)精算バッチの予告(計画Issue #340)。割勘タブの「記録すると作られる精算バッチ」に出す。
 * submitExpenseSplit と同じ組の判定(splitBatchPair)で、相手ごと・立替者ごとにバッチを数える。案件は摘要と同名の最上位の
 * グループで、同じ案件に同じ組の有効なバッチがあれば既存とする。摘要が空・行が未選択・相手が未選択・按分が成り立たないときは空。
 * DOM・DB非依存の純粋関数。
 */
export function planSplitBatches(params: PlanSplitBatchesParams): { groupExists: boolean; batches: PlannedSplitBatch[] } {
  const caseName = params.memo.trim()
  const none = { groupExists: false, batches: [] }
  if (caseName === '' || params.selectedLines.length === 0) return none
  if (params.participants.some((p) => p.targetId === null)) return none
  const plan = planLineExpenseSplit({
    selectedLines: params.selectedLines,
    accounts: params.accounts,
    participants: params.participants,
    allocationMode: params.allocationMode,
  })
  if (!plan.ok) return none

  const group = params.settlementBatchGroups.find((g) => g.isActive && g.parentGroupId === null && g.name === caseName)
  const existingKeys = new Set(
    params.settlementBatches
      .filter((b) => b.isActive && group !== undefined && b.settlementBatchGroupId === group.id)
      .map((b) => splitBatchPairKey(b)),
  )

  const nameOf = (partner: SettlementBatchPartner) => (partner.kind === 'householdMember' ? params.memberName(partner.id) : params.counterpartyName(partner.id))
  const batches = new Map<string, PlannedSplitBatch>()
  for (const { row, signedShares } of plan.recipients) {
    const partner: SettlementBatchPartner = { kind: row.kind, id: row.targetId as number }
    const payers = new Set(params.selectedLines.flatMap(({ entry }, i) => (signedShares[i] === 0 ? [] : [entry.householdMemberId])))
    for (const payerMemberId of payers) {
      const pair = splitBatchPair(payerMemberId, partner)
      const key = splitBatchPairKey(pair)
      if (batches.has(key)) continue
      const other = pair.otherHouseholdMemberId !== null ? params.memberName(pair.otherHouseholdMemberId) : params.counterpartyName(pair.counterpartyId as number)
      batches.set(key, {
        key,
        name: `${caseName} / ${nameOf(partner)}`,
        pairLabel: `${params.memberName(pair.householdMemberId)} × ${other}`,
        exists: existingKeys.has(key),
      })
    }
  }
  return { groupExists: group !== undefined, batches: [...batches.values()] }
}
