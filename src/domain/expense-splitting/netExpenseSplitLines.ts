import type { JournalLineInput } from '../journal/JournalEntry'

export interface NetExpenseSplitAdvanceAccounts {
  /** 立替金(資産)の科目。未収金(精算バッチ) */
  assetAccountId: number
  /** 未払金(負債)の科目。世帯外の相手の割勘しか無いときは使わないのでnull */
  liabilityAccountId: number | null
}

/**
 * 割勘仕訳の行を、相殺できる金額をネットして減らす純粋関数(計画Issue #356)。docs/domain/expense-splitting.md の1.3・1.4・1.7節。
 * - 費用・収益の付け替えの行(精算バッチの無い行): 「科目・プロジェクト・取引先・世帯メンバー」が同じ行を、借方−貸方の純額で1行にする。
 *   逆向きの割勘(夫の立替分と妻の立替分)も相殺する。科目などが1つでも違う行は相殺しない(科目別・プロジェクト別・支払先別の集計を変えないため)。
 *   純額が0の行は出さない。
 * - 立替金・未払金の行(精算バッチの行): バッチごとに、世帯メンバーの債権・債務の純額(借方−貸方)にまとめる。純額が正なら立替金(借方)、
 *   負なら未払金(貸方)。未払金を使わないバッチ(世帯外の相手)では、負の純額は立替金の貸方に出す。
 * 行の出力順は、最初に現れた順(付け替えの行が先、精算バッチの行が後)。入力の貸借が一致していれば、出力も一致する。
 */
export function netExpenseSplitLines(
  lines: readonly JournalLineInput[],
  advance: NetExpenseSplitAdvanceAccounts,
): JournalLineInput[] {
  const signed = (l: JournalLineInput) => (l.side === 'debit' ? l.amount : -l.amount)

  const profitLoss = new Map<string, JournalLineInput & { net: number }>()
  const batches = new Map<number, { members: Map<number, number>; usesLiability: boolean }>()

  for (const l of lines) {
    if (l.settlementBatchId == null) {
      const key = [l.accountId, l.householdMemberId, l.projectId ?? '', l.counterpartyId ?? ''].join('|')
      const found = profitLoss.get(key)
      if (found !== undefined) {
        found.net += signed(l)
      } else {
        profitLoss.set(key, { ...l, net: signed(l) })
      }
    } else {
      const batch = batches.get(l.settlementBatchId) ?? { members: new Map<number, number>(), usesLiability: false }
      batches.set(l.settlementBatchId, batch)
      batch.members.set(l.householdMemberId, (batch.members.get(l.householdMemberId) ?? 0) + signed(l))
      if (advance.liabilityAccountId !== null && l.accountId === advance.liabilityAccountId) batch.usesLiability = true
    }
  }

  const result: JournalLineInput[] = []
  for (const row of profitLoss.values()) {
    if (row.net === 0) continue
    result.push({
      accountId: row.accountId,
      householdMemberId: row.householdMemberId,
      projectId: row.projectId ?? null,
      counterpartyId: row.counterpartyId ?? null,
      side: row.net > 0 ? 'debit' : 'credit',
      amount: Math.abs(row.net),
    })
  }
  for (const [settlementBatchId, batch] of batches) {
    for (const [householdMemberId, net] of batch.members) {
      if (net === 0) continue
      const useLiability = net < 0 && batch.usesLiability && advance.liabilityAccountId !== null
      result.push({
        accountId: useLiability ? (advance.liabilityAccountId as number) : advance.assetAccountId,
        householdMemberId,
        settlementBatchId,
        side: net > 0 ? 'debit' : 'credit',
        amount: Math.abs(net),
      })
    }
  }
  return result
}
