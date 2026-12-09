import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import type { FinancialStatementFilter } from '../financial-statement/FinancialStatementFilter'
import { generateFilteredBalanceSheet } from '../financial-statement/generateFilteredBalanceSheet'
import { generateFilteredProfitAndLoss } from '../financial-statement/generateFilteredProfitAndLoss'
import { getFirstDayOfMonth } from '../financial-statement/getFirstDayOfMonth'
import { getLastDayOfMonth } from '../financial-statement/getLastDayOfMonth'

export interface MonthlySummary {
  /** 'YYYY-MM' */
  month: string
  revenue: number
  expense: number
  net: number
  /** 月末時点のBSの純資産合計(初期残高+損益の累計) */
  equity: number
}

/**
 * 月ごとの収益・費用・収支・月末の純資産を求める(分析画面のグラフ・月次表の元データ、計画Issue #155)。
 * 収益・費用は既存のPL生成、純資産は既存のBS生成(generateFilteredProfitAndLoss・
 * generateFilteredBalanceSheet)を使うため、財務諸表タブの数字と一致する。絞り込みは各月に適用する。
 * 費用の内訳ごとの推移は buildCategoryTrend。DB非依存の純粋関数。
 */
export function buildMonthlySummaries(
  entries: readonly JournalEntry[],
  accounts: readonly Account[],
  months: readonly string[],
  filter: FinancialStatementFilter,
): MonthlySummary[] {
  return months.map((month) => {
    const year = Number(month.slice(0, 4))
    const monthNumber = Number(month.slice(5, 7))
    const from = getFirstDayOfMonth(year, monthNumber)
    const to = getLastDayOfMonth(year, monthNumber)
    const pl = generateFilteredProfitAndLoss(entries, accounts, from, to, filter)
    const bs = generateFilteredBalanceSheet(entries, accounts, to, filter)
    return { month, revenue: pl.totalRevenue, expense: pl.totalExpense, net: pl.netIncome, equity: bs.totalEquity }
  })
}
