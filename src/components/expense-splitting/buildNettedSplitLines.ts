import type { JournalLineInput } from '../../domain/journal/JournalEntry'
import type { SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'
import {
  buildLineExpenseSplittingJournalEntryInput,
  type LineExpenseSplitRecipient,
  type LineExpenseSplitShare,
} from '../../domain/expense-splitting/buildLineExpenseSplittingJournalEntryInput'
import { netExpenseSplitLines } from '../../domain/expense-splitting/netExpenseSplitLines'
import type { PlannedRecipient, SelectedSplitLine } from './planLineExpenseSplit'
import { splitBatchPair, splitBatchPairKey } from './splitBatchPairing'

/** 相殺前の精算バッチの組。仮のid(組ごとの負の数)で表し、相殺で残った行が使う組だけ、あとで本物のバッチにする */
export interface SplitBatchPair {
  payerMemberId: number
  partner: SettlementBatchPartner
}

export interface NettedSplitLines {
  /** 相殺してネットした仕訳の行。精算バッチの行は、pairsの仮のidを持つ */
  lines: JournalLineInput[]
  /** 仮のid → (立替者, 相手)の組 */
  pairs: Map<number, SplitBatchPair>
  /** 先頭の立替者(起票者の既定値) */
  firstPayerMemberId: number
  /** 割った元の行のid(重複なし) */
  sourceLineIds: number[]
}

/** 相手の負担が0でない行の立替者(元の仕訳の起票者)。自分が立て替えた分(負担0)は含めない */
export function payersOf(selectedLines: readonly SelectedSplitLine[], signedShares: readonly number[]): number[] {
  return [...new Set(selectedLines.flatMap(({ entry }, i) => (signedShares[i] === 0 ? [] : [entry.householdMemberId])))]
}

/**
 * 割勘仕訳の行を、(立替者, 相手)ごとに組み立てて相殺し、ネットした結果の行にする(計画Issue #356)。
 * submitExpenseSplit(書き込み)と割勘仕訳のプレビューが同じ行を使い、画面で見た行がそのまま記録される。
 * recipientsは planLineExpenseSplit が決めた、相手と行ごとの負担額。DBアクセスなしの純粋関数。
 */
export function buildNettedSplitLines(params: {
  selectedLines: readonly SelectedSplitLine[]
  recipients: readonly PlannedRecipient[]
  advanceAssetAccountId: number
  advanceLiabilityAccountId: number | null
  entryDate: string
}): NettedSplitLines {
  const { selectedLines } = params
  const tempIdByKey = new Map<string, number>()
  const pairs = new Map<number, SplitBatchPair>()
  const tempIdOf = (payerMemberId: number, partner: SettlementBatchPartner): number => {
    const key = splitBatchPairKey(splitBatchPair(payerMemberId, partner))
    const known = tempIdByKey.get(key)
    if (known !== undefined) return known
    const tempId = -(tempIdByKey.size + 1)
    tempIdByKey.set(key, tempId)
    pairs.set(tempId, { payerMemberId, partner })
    return tempId
  }

  const blockLines: JournalLineInput[] = []
  const sourceLineIds = new Set<number>()
  let firstPayerMemberId = 0
  for (const { row, signedShares } of params.recipients) {
    const partner: SettlementBatchPartner =
      row.kind === 'householdMember' ? { kind: 'householdMember', id: row.targetId as number } : { kind: 'counterparty', id: row.targetId as number }
    const recipient: LineExpenseSplitRecipient =
      row.kind === 'householdMember'
        ? { kind: 'householdMember', toMemberId: row.targetId as number }
        : { kind: 'counterparty', counterpartyId: row.targetId as number }

    for (const payerMemberId of payersOf(selectedLines, signedShares)) {
      const shares: LineExpenseSplitShare[] = []
      selectedLines.forEach(({ entry, line }, i) => {
        if (entry.householdMemberId !== payerMemberId) return
        shares.push({
          sourceLineId: line.id,
          accountId: line.accountId,
          projectId: line.projectId,
          counterpartyId: line.counterpartyId,
          signedAmount: signedShares[i],
          payerMemberId,
        })
      })
      const block = buildLineExpenseSplittingJournalEntryInput({
        advanceAssetAccountId: params.advanceAssetAccountId,
        advanceLiabilityAccountId: params.advanceLiabilityAccountId,
        settlementBatchId: tempIdOf(payerMemberId, partner),
        entryDate: params.entryDate,
        memo: null,
        recipient,
        shares,
      })
      if (blockLines.length === 0) firstPayerMemberId = block.householdMemberId
      blockLines.push(...block.lines)
      for (const id of block.expenseSplitSourceLineIds ?? []) sourceLineIds.add(id)
    }
  }
  const lines = netExpenseSplitLines(blockLines, {
    assetAccountId: params.advanceAssetAccountId,
    liabilityAccountId: params.advanceLiabilityAccountId,
  })
  return { lines, pairs, firstPayerMemberId, sourceLineIds: [...sourceLineIds] }
}
