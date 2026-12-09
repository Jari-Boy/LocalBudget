/**
 * planBudgetFill(予算の一括設定、計画Issue #339 フェーズC)のユニットテスト。
 * 前月の実績・直近3か月の平均・12か月の平均を元に、対象月の予算をまだ無い科目へまとめて作る計画を立てる。
 * すでにある予算は上書きしない(「先月の内容をコピー」と同じ。docs/decisions/2026-11-09-03.md 決定12)。
 * 0以下の金額(実績が無い・取消が大きい科目)は予算にしない。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Budget } from './Budget'
import { planBudgetFill } from './planBudgetFill'

function budget(id: number, accountId: number, yearMonth: string, amount: number): Budget {
  return { id, accountId, yearMonth, amount, createdAt: '', updatedAt: '' }
}

describe('planBudgetFill', () => {
  it('金額が正で、対象月にまだ予算が無い科目だけを作成対象にする', () => {
    const plan = planBudgetFill(
      new Map([
        [1, 20000],
        [2, 5000],
      ]),
      [],
      '2026-07',
    )
    expect(plan.toCreate).toEqual([
      { accountId: 1, yearMonth: '2026-07', amount: 20000 },
      { accountId: 2, yearMonth: '2026-07', amount: 5000 },
    ])
    expect(plan.skippedCount).toBe(0)
  })

  it('対象月にすでに予算がある科目は上書きせず、その数を skippedCount に数える', () => {
    const plan = planBudgetFill(
      new Map([
        [1, 20000],
        [2, 5000],
      ]),
      [budget(1, 1, '2026-07', 25000), budget(2, 3, '2026-07', 100)],
      '2026-07',
    )
    expect(plan.toCreate).toEqual([{ accountId: 2, yearMonth: '2026-07', amount: 5000 }])
    expect(plan.skippedCount).toBe(1)
  })

  it('金額が0以下の科目は、作らず、skippedCount にも数えない', () => {
    const plan = planBudgetFill(
      new Map([
        [1, 0],
        [2, -300],
        [3, 700],
      ]),
      [budget(1, 1, '2026-07', 25000)],
      '2026-07',
    )
    expect(plan.toCreate).toEqual([{ accountId: 3, yearMonth: '2026-07', amount: 700 }])
    expect(plan.skippedCount).toBe(0)
  })

  it('金額の元が空なら、何も作らない', () => {
    expect(planBudgetFill(new Map(), [], '2026-07')).toEqual({ toCreate: [], skippedCount: 0 })
  })
})
