import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'

export interface BudgetHistoryRow {
  accountId: number
  /** 対象月の直前の月の実績(借方合計−貸方合計) */
  previousActual: number
  /** 対象月の直前の3か月の平均(四捨五入した整数) */
  average3: number
  /** 対象月の直前の12か月の平均(四捨五入した整数) */
  average12: number
}

const monthIndex = (yearMonth: string) => Number(yearMonth.slice(0, 4)) * 12 + Number(yearMonth.slice(5, 7)) - 1

/**
 * 対象月より前の実績を、費用の科目ごとに求める(予算設定の参考値と一括設定の元、計画Issue #339 フェーズC)。
 * 「前月の実績」は対象月の直前の月、「直近3か月・12か月の平均」は直前から数えた3か月・12か月の合計を月数で割る。
 * 月数は、そのうち最も古い仕訳の月以降の月だけを数える(記録が始まる前の月を0円の月として数えて、平均を
 * 低く見せない)。対象月とそれより先の月は含めない。割り切れない平均は四捨五入する。DB非依存の純粋関数。
 */
export function summarizeBudgetHistory(
  accounts: readonly Account[],
  entries: readonly JournalEntry[],
  yearMonth: string,
): BudgetHistoryRow[] {
  const target = monthIndex(yearMonth)
  const earliest = entries.reduce<number | null>((min, e) => {
    const index = monthIndex(e.entryDate.slice(0, 7))
    return min === null || index < min ? index : min
  }, null)

  /** 科目id → 対象月の直前から数えた月数(1〜12)ごとの実績 */
  const sums = new Map<number, number[]>()
  for (const entry of entries) {
    const back = target - monthIndex(entry.entryDate.slice(0, 7))
    if (back < 1 || back > 12) continue
    for (const line of entry.lines) {
      const bySpan = sums.get(line.accountId) ?? Array.from({ length: 13 }, () => 0)
      bySpan[back] += line.side === 'debit' ? line.amount : -line.amount
      sums.set(line.accountId, bySpan)
    }
  }

  /** 直前から数えた span か月のうち、記録のある月の数 */
  const monthsRecorded = (span: number) => (earliest === null ? 0 : Math.max(0, Math.min(span, target - earliest)))

  return accounts
    .filter((account) => account.category === 'expense')
    .map((account) => {
      const bySpan = sums.get(account.id) ?? []
      const total = (span: number) => bySpan.slice(1, span + 1).reduce((sum, v) => sum + v, 0)
      const average = (span: number) => (monthsRecorded(span) === 0 ? 0 : Math.round(total(span) / monthsRecorded(span)))
      return { accountId: account.id, previousActual: bySpan[1] ?? 0, average3: average(3), average12: average(12) }
    })
}
