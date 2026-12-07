import type { Account } from '../../domain/account/Account'
import type { SettlementBatch, SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from './expenseSplittingFormParticipant'
import { planLineExpenseSplit, type SelectedSplitLine } from './planLineExpenseSplit'
import { splitBatchName, splitBatchPair, splitBatchPairKey, splitBatchPairLabel, type SplitBatchPair } from './splitBatchPairing'

/** 誰から誰へ、いくら支払うか。金額が0なら、差し引きで精算なし */
export interface SplitBatchFlow {
  from: string
  to: string
  amount: number
}

export interface PlannedSplitBatch {
  /** 組のキー(同じ組は1つにまとまる)。起票処理の選択(selections)のキーと同じ */
  key: string
  /** 新しく作るときのバッチの名前。「案件 | 世帯メンバー × 相手」。金額は入れない(金額はバッチに保存しない) */
  name: string
  /** 選んだ案件に、同じ組の有効なバッチが既にあれば、そのid。既定でそのバッチを使う。なければnull(新規) */
  defaultBatchId: number | null
  flow: SplitBatchFlow
}

export interface PlanSplitBatchesParams {
  selectedLines: readonly SelectedSplitLine[]
  accounts: readonly Account[]
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  /** 選んだ案件(精算バッチのグループ)。未選択はnull */
  caseGroup: { id: number; name: string } | null
  settlementBatches: readonly SettlementBatch[]
  memberName: (id: number) => string
  counterpartyName: (id: number) => string
}

/**
 * 割勘で使う精算バッチの予告(計画Issue #340)。割勘タブの「精算バッチ」の欄に出す。submitExpenseSplit と同じ組の判定
 * (splitBatchPair)で、相手・立替者の組ごとにバッチを数え、組ごとの支払いの向きと金額(差し引き)を出す。
 * 案件が未選択・行が未選択・相手が未選択・按分が成り立たないときは空。DOM・DB非依存の純粋関数。
 */
export function planSplitBatches(params: PlanSplitBatchesParams): { batches: PlannedSplitBatch[] } {
  const none = { batches: [] }
  const { caseGroup } = params
  if (caseGroup === null || params.selectedLines.length === 0) return none
  if (params.participants.some((p) => p.targetId === null)) return none
  const plan = planLineExpenseSplit({
    selectedLines: params.selectedLines,
    accounts: params.accounts,
    participants: params.participants,
    allocationMode: params.allocationMode,
  })
  if (!plan.ok) return none

  const defaultByKey = new Map<string, number>()
  for (const b of params.settlementBatches) {
    if (b.isActive && b.settlementBatchGroupId === caseGroup.id && !defaultByKey.has(splitBatchPairKey(b))) defaultByKey.set(splitBatchPairKey(b), b.id)
  }

  // 組ごとに、「組の先頭(世帯メンバー)へ、相手が支払う額」を足していく。立替者が先頭ならその分だけ、相手側が立替者なら引く
  const byKey = new Map<string, { pair: SplitBatchPair; toFirst: number }>()
  for (const { row, signedShares } of plan.recipients) {
    const partner: SettlementBatchPartner = { kind: row.kind, id: row.targetId as number }
    const sumByPayer = new Map<number, number>()
    params.selectedLines.forEach(({ entry }, i) => {
      if (signedShares[i] === 0) return
      sumByPayer.set(entry.householdMemberId, (sumByPayer.get(entry.householdMemberId) ?? 0) + signedShares[i])
    })
    for (const [payerMemberId, sum] of sumByPayer) {
      const pair = splitBatchPair(payerMemberId, partner)
      const key = splitBatchPairKey(pair)
      const current = byKey.get(key) ?? { pair, toFirst: 0 }
      current.toFirst += payerMemberId === pair.householdMemberId ? sum : -sum
      byKey.set(key, current)
    }
  }

  const batches: PlannedSplitBatch[] = []
  for (const [key, { pair, toFirst }] of byKey) {
    const first = params.memberName(pair.householdMemberId)
    const second = pair.otherHouseholdMemberId !== null ? params.memberName(pair.otherHouseholdMemberId) : params.counterpartyName(pair.counterpartyId as number)
    batches.push({
      key,
      name: splitBatchName(caseGroup.name, splitBatchPairLabel(pair, params.memberName, params.counterpartyName)),
      defaultBatchId: defaultByKey.get(key) ?? null,
      flow: toFirst >= 0 ? { from: second, to: first, amount: toFirst } : { from: first, to: second, amount: -toFirst },
    })
  }
  return { batches }
}
