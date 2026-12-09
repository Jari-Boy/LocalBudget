import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import type { Budget } from './Budget'
import { summarizeBudgetProgress, type BudgetProgressRow, type BudgetTotals } from './summarizeBudgetProgress'

export interface BudgetPeriodRow extends BudgetProgressRow {
  /** 予算のある月の数(0なら予算は未設定) */
  monthsWithBudget: number
  /** 予算の無い月の実績(予算が未設定の科目では、期間の実績の全体) */
  unbudgetedActual: number
}

export interface BudgetPeriodSummary {
  rows: BudgetPeriodRow[]
  totals: BudgetTotals
  /** 期間の月数 */
  monthsInPeriod: number
  /** いずれかの科目に予算がある月の数 */
  monthsWithBudget: number
}

/**
 * 期間(月の並び)の予算と実績を、費用の科目ごとに突き合わせる(計画Issue #339 フェーズC)。
 * 月ごとに {@link summarizeBudgetProgress} で突き合わせ、「その科目に予算がある月」の予算と実績だけを
 * 足し合わせる。予算の無い月の実績は、科目の行の実績・残りには含めず、「予算のない費用」に入れる
 * (予算を一部の月にしか入れていないとき、年の実績をそのまま予算と比べて大きな超過に見えるのを避ける)。
 * 期間のどの月にも予算が無い科目は、予算を未設定とし、実績の全体を「予算のない費用」にする。
 * 1か月だけを渡すと summarizeBudgetProgress と同じ結果になる。DB非依存の純粋関数。
 */
export function summarizeBudgetPeriod(
  budgets: readonly Budget[],
  accounts: readonly Account[],
  entries: readonly JournalEntry[],
  months: readonly string[],
): BudgetPeriodSummary {
  const perAccount = new Map<number, { budget: number; actual: number; monthsWithBudget: number; unbudgetedActual: number }>()
  let monthsWithAnyBudget = 0

  for (const month of months) {
    const progress = summarizeBudgetProgress(budgets, accounts, entries, month)
    if (progress.rows.some((row) => row.budget !== null)) monthsWithAnyBudget++
    for (const row of progress.rows) {
      const sum = perAccount.get(row.accountId) ?? { budget: 0, actual: 0, monthsWithBudget: 0, unbudgetedActual: 0 }
      if (row.budget === null) {
        sum.unbudgetedActual += row.actual
      } else {
        sum.budget += row.budget
        sum.actual += row.actual
        sum.monthsWithBudget++
      }
      perAccount.set(row.accountId, sum)
    }
  }

  const rows: BudgetPeriodRow[] = []
  for (const account of accounts) {
    const sum = perAccount.get(account.id)
    if (!sum) continue
    if (sum.monthsWithBudget === 0) {
      rows.push({
        accountId: account.id,
        budget: null,
        actual: sum.unbudgetedActual,
        remaining: null,
        ratio: null,
        status: 'unset',
        monthsWithBudget: 0,
        unbudgetedActual: sum.unbudgetedActual,
      })
      continue
    }
    rows.push({
      accountId: account.id,
      budget: sum.budget,
      actual: sum.actual,
      remaining: sum.budget - sum.actual,
      ratio: sum.budget === 0 ? (sum.actual > 0 ? Infinity : 0) : sum.actual / sum.budget,
      status: sum.actual > sum.budget ? 'over' : 'within',
      monthsWithBudget: sum.monthsWithBudget,
      unbudgetedActual: sum.unbudgetedActual,
    })
  }

  const budgeted = rows.filter((row) => row.budget !== null)
  const budget = budgeted.reduce((total, row) => total + (row.budget ?? 0), 0)
  const budgetedActual = budgeted.reduce((total, row) => total + row.actual, 0)
  const unbudgetedActual = rows.reduce((total, row) => total + row.unbudgetedActual, 0)
  return {
    rows,
    totals: { budget, budgetedActual, remaining: budget - budgetedActual, unbudgetedActual },
    monthsInPeriod: months.length,
    monthsWithBudget: monthsWithAnyBudget,
  }
}
