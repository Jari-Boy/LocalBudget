import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import type { AccountAmount } from './AccountAmount'
import type { FinancialStatementFilter } from './FinancialStatementFilter'
import { filterJournalLinesByFinancialStatementFilter } from './filterJournalLinesByFinancialStatementFilter'
import { generateFilteredBalanceSheet } from './generateFilteredBalanceSheet'
import { generateFilteredProfitAndLoss } from './generateFilteredProfitAndLoss'
import { getPreviousDay } from './getPreviousDay'
import { summarizeAccountsByCategory } from './summarizeAccountsByCategory'

export interface EquityStatement {
  periodFrom: string
  periodTo: string
  /** 期首の純資産(期間の開始日の前日時点のBSの純資産合計) */
  openingEquity: number
  /** 当期純利益(同じ期間のPLの当期純利益) */
  netIncome: number
  /** 元手の増減。期間中に動いた純資産科目ごとの増減(貸方が増加)。動かなかった科目は含めない */
  capitalChanges: AccountAmount[]
  /** 元手の増減の合計 */
  totalCapitalChange: number
  /** 期末の純資産(期間の終了日時点のBSの純資産合計) */
  closingEquity: number
}

/**
 * 純資産変動計算書の生成(計画Issue #435、docs/domain/financial-statements.md 2.1節)。
 * BSの純資産部は「純資産科目の残高 + 損益の累計(収益 − 費用)」なので、期首から期末への変動は
 * 「当期純利益 + 純資産科目の期間中の増減(元手の増減)」で説明できる。決算振替仕訳を行わない設計のため、
 * 期首は開始日の前日までの、期末は終了日までの、BSと同じ計算で求める。
 * 同じ絞り込み(FinancialStatementFilter)をBS・PL・元手の増減のすべてに適用するので、絞り込み下でも
 * 恒等式「期首 + 当期純利益 + 元手の増減 = 期末」が成り立つ。DB非依存の純粋関数。
 */
export function generateFilteredEquityStatement(
  entries: readonly JournalEntry[],
  accounts: readonly Account[],
  periodFrom: string,
  periodTo: string,
  filter: FinancialStatementFilter = {},
): EquityStatement {
  const openingEquity = generateFilteredBalanceSheet(entries, accounts, getPreviousDay(periodFrom), filter).totalEquity
  const closingEquity = generateFilteredBalanceSheet(entries, accounts, periodTo, filter).totalEquity
  const netIncome = generateFilteredProfitAndLoss(entries, accounts, periodFrom, periodTo, filter).netIncome

  const entriesInPeriod = entries.filter((entry) => entry.entryDate >= periodFrom && entry.entryDate <= periodTo)
  const lines = filterJournalLinesByFinancialStatementFilter(entriesInPeriod, filter)
  const capitalChanges = summarizeAccountsByCategory(lines, accounts, 'equity')

  return {
    periodFrom,
    periodTo,
    openingEquity,
    netIncome,
    capitalChanges,
    totalCapitalChange: capitalChanges.reduce((total, item) => total + item.amount, 0),
    closingEquity,
  }
}
