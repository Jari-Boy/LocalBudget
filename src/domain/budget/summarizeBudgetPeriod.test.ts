/**
 * summarizeBudgetPeriod(予実比較、計画Issue #339 フェーズC)のユニットテスト。
 * 期間(1か月以上の月の並び)の予算と実績を、費用の科目ごとに突き合わせる。年や複数月は、月ごとに
 * 「その科目に予算がある月」の予算と実績を足し合わせて比べ、予算の無い月の実績は「予算のない費用」に入れる。
 * 1か月だけを渡したときの結果は summarizeBudgetProgress と一致する。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import type { Budget } from './Budget'
import { summarizeBudgetPeriod } from './summarizeBudgetPeriod'
import { summarizeBudgetProgress } from './summarizeBudgetProgress'

function account(id: number, name: string, isActive = true): Account {
  return {
    id,
    category: 'expense',
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  }
}

function budget(id: number, accountId: number, yearMonth: string, amount: number): Budget {
  return { id, accountId, yearMonth, amount, createdAt: '', updatedAt: '' }
}

function entry(id: number, entryDate: string, accountId: number, side: 'debit' | 'credit', amount: number): JournalEntry {
  return {
    id,
    entryDate,
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines: [
      {
        id: id * 10,
        journalEntryId: id,
        accountId,
        projectId: null,
        householdMemberId: 1,
        counterpartyId: null,
        settlementBatchId: null,
        side,
        amount,
        createdAt: '',
      },
    ],
  }
}

const food = account(1, '食費')
const supplies = account(2, '日用品')
const social = account(3, '交際費')
const accounts = [food, supplies, social]

describe('summarizeBudgetPeriod', () => {
  it('1か月だけを渡すと、summarizeBudgetProgress と同じ予算・実績・残り・予算のない費用になる', () => {
    const budgets = [budget(1, 1, '2026-07', 25000), budget(2, 2, '2026-07', 5000)]
    const entries = [entry(1, '2026-07-05', 1, 'debit', 30000), entry(2, '2026-07-10', 2, 'debit', 2000), entry(3, '2026-07-12', 3, 'debit', 5000)]
    const period = summarizeBudgetPeriod(budgets, accounts, entries, ['2026-07'])
    const progress = summarizeBudgetProgress(budgets, accounts, entries, '2026-07')
    expect(period.totals).toEqual(progress.totals)
    expect(period.rows.map(({ accountId, budget: b, actual, remaining, ratio, status }) => ({ accountId, budget: b, actual, remaining, ratio, status }))).toEqual(progress.rows)
  })

  it('複数月は、予算のある月の予算と実績を科目ごとに足し合わせる', () => {
    const budgets = [budget(1, 1, '2026-06', 28000), budget(2, 1, '2026-07', 25000)]
    const entries = [entry(1, '2026-06-10', 1, 'debit', 20000), entry(2, '2026-07-05', 1, 'debit', 30000)]
    const { rows, totals } = summarizeBudgetPeriod(budgets, [food], entries, ['2026-06', '2026-07'])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ accountId: 1, budget: 53000, actual: 50000, remaining: 3000, status: 'within', monthsWithBudget: 2 })
    expect(totals).toEqual({ budget: 53000, budgetedActual: 50000, remaining: 3000, unbudgetedActual: 0 })
  })

  it('予算の無い月の実績は、その科目の行の実績・残りには含めず、予算のない費用に入れる', () => {
    // 食費は7月にだけ予算がある。6月の実績20,000は予算のない費用
    const budgets = [budget(1, 1, '2026-07', 25000)]
    const entries = [entry(1, '2026-06-10', 1, 'debit', 20000), entry(2, '2026-07-05', 1, 'debit', 30000)]
    const { rows, totals } = summarizeBudgetPeriod(budgets, [food], entries, ['2026-06', '2026-07'])
    expect(rows[0]).toMatchObject({ budget: 25000, actual: 30000, remaining: -5000, status: 'over', monthsWithBudget: 1, unbudgetedActual: 20000 })
    expect(totals).toEqual({ budget: 25000, budgetedActual: 30000, remaining: -5000, unbudgetedActual: 20000 })
  })

  it('期間のどの月にも予算が無い科目は、予算を未設定とし、実績の全体を予算のない費用にする', () => {
    const entries = [entry(1, '2026-06-10', 3, 'debit', 8000), entry(2, '2026-07-10', 3, 'debit', 3000)]
    const { rows, totals } = summarizeBudgetPeriod([], [social], entries, ['2026-06', '2026-07'])
    expect(rows[0]).toMatchObject({ budget: null, actual: 11000, remaining: null, ratio: null, status: 'unset', monthsWithBudget: 0, unbudgetedActual: 11000 })
    expect(totals.unbudgetedActual).toBe(11000)
  })

  it('予算のある月の数(いずれかの科目に予算がある月)を、期間の月数とあわせて返す', () => {
    const budgets = [budget(1, 1, '2026-06', 1000), budget(2, 2, '2026-06', 1000), budget(3, 1, '2026-08', 1000)]
    const result = summarizeBudgetPeriod(budgets, [food, supplies], [], ['2026-06', '2026-07', '2026-08'])
    expect(result.monthsInPeriod).toBe(3)
    expect(result.monthsWithBudget).toBe(2)
  })

  it('期間の外の月の予算と実績は数えない', () => {
    const budgets = [budget(1, 1, '2026-05', 9999), budget(2, 1, '2026-07', 25000)]
    const entries = [entry(1, '2026-05-10', 1, 'debit', 9999), entry(2, '2026-07-05', 1, 'debit', 100)]
    const { totals } = summarizeBudgetPeriod(budgets, [food], entries, ['2026-07'])
    expect(totals).toEqual({ budget: 25000, budgetedActual: 100, remaining: 24900, unbudgetedActual: 0 })
  })

  it('貸方の取消は実績から差し引き、実績が負のときも消化率は負の値のまま返す', () => {
    const budgets = [budget(1, 1, '2026-07', 5000)]
    const entries = [entry(1, '2026-07-05', 1, 'credit', 3000)]
    const { rows } = summarizeBudgetPeriod(budgets, [food], entries, ['2026-07'])
    expect(rows[0]).toMatchObject({ actual: -3000, remaining: 8000, status: 'within' })
    expect(rows[0].ratio).toBeCloseTo(-0.6)
  })

  it('無効な科目は、期間のどこかの月に予算か実績があるときだけ行に出す', () => {
    const closed = account(4, '廃止した科目', false)
    expect(summarizeBudgetPeriod([], [closed], [], ['2026-07']).rows).toEqual([])
    const entries = [entry(1, '2026-07-05', 4, 'debit', 500)]
    expect(summarizeBudgetPeriod([], [closed], entries, ['2026-06', '2026-07']).rows.map((r) => r.accountId)).toEqual([4])
  })

  it('月を1つも渡さなければ、行も合計も空になる', () => {
    const result = summarizeBudgetPeriod([budget(1, 1, '2026-07', 100)], accounts, [], [])
    expect(result.rows).toEqual([])
    expect(result.totals).toEqual({ budget: 0, budgetedActual: 0, remaining: 0, unbudgetedActual: 0 })
    expect(result.monthsInPeriod).toBe(0)
    expect(result.monthsWithBudget).toBe(0)
  })
})
