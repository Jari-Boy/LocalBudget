import type { Account } from '../account/Account'
import type { CreateJournalEntryInput } from '../journal/JournalEntry'
import { createLineHouseholdMemberResolver } from '../journal/resolveLineHouseholdMemberId'
import type { SettlementBatchSummary } from './summarizeSettlementBatch'

export interface BuildSettlementOffsetEntriesParams {
  summary: SettlementBatchSummary
  accounts: readonly Pick<Account, 'id' | 'householdMemberId'>[]
  /** 相殺の仕訳の取引日(YYYY-MM-DD) */
  entryDate: string
  memo: string | null
}

/**
 * 精算バッチをクローズするとき、同じ世帯メンバーの立替金(未収金)と未払金を打ち消す仕訳を組み立てる(計画Issue #362)。
 * 集計(summarizeSettlementBatch)が純額にした分(offsets)を、世帯メンバーごとに1件の仕訳にする。未払金を借方・立替金を貸方にして、
 * 小さいほうの金額を両方から減らす(ともに負の残高なら向きを逆にする)。行にはバッチのタグと世帯メンバーを付ける。
 * 資産と負債を相殺するだけで、損益は動かない。仕訳の起票者は、その世帯メンバー。DBアクセスなしの純粋関数。
 */
export function buildSettlementOffsetEntries(params: BuildSettlementOffsetEntriesParams): CreateJournalEntryInput[] {
  const { summary } = params
  if (summary.advance === null || summary.payable === null) return []
  const advanceId = summary.advance.accountId
  const payableId = summary.payable.accountId

  return summary.offsets.map((offset) => {
    const resolve = createLineHouseholdMemberResolver(params.accounts, offset.householdMemberId)
    const advanceLine = { accountId: advanceId, settlementBatchId: summary.batch.id, householdMemberId: resolve(advanceId, offset.householdMemberId), amount: offset.amount }
    const payableLine = { accountId: payableId, settlementBatchId: summary.batch.id, householdMemberId: resolve(payableId, offset.householdMemberId), amount: offset.amount }
    return {
      entryDate: params.entryDate,
      memo: params.memo,
      householdMemberId: offset.householdMemberId,
      lines: offset.negative
        ? [
            { ...advanceLine, side: 'debit' as const },
            { ...payableLine, side: 'credit' as const },
          ]
        : [
            { ...payableLine, side: 'debit' as const },
            { ...advanceLine, side: 'credit' as const },
          ],
    }
  })
}
