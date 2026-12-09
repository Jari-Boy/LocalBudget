/**
 * planBudgetFill(予算の一括設定、計画Issue #339 フェーズC)のユニットテスト。
 * 前月の予算・前月の実績・直近の平均などの科目ごとの金額を元に、対象月の予算を作る(または置き換える)計画を立てる。
 * 既定は、すでにある予算を残して、まだ無い科目だけに作る(docs/decisions/2026-11-09-03.md 決定12)。
 * overwrite を指定すると、すでにある予算を元の金額で置き換える。金額が0以下は予算にしない(元が予算のときだけ0を許す)。
 * 置き換えで中身が変わる科目の数を conflictCount に返し、呼び出し側が確認を出すかどうかの判断に使う。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Budget } from './Budget'
import { planBudgetFill } from './planBudgetFill'

function budget(id: number, accountId: number, yearMonth: string, amount: number): Budget {
  return { id, accountId, yearMonth, amount, createdAt: '', updatedAt: '' }
}

const amounts = (entries: [number, number][]) => new Map(entries)

describe('planBudgetFill(すでにある予算を残す。既定)', () => {
  it('金額が正で、対象月にまだ予算が無い科目だけを作成対象にする', () => {
    const plan = planBudgetFill(amounts([[1, 20000], [2, 5000]]), [], '2026-07')
    expect(plan.toCreate).toEqual([
      { accountId: 1, yearMonth: '2026-07', amount: 20000 },
      { accountId: 2, yearMonth: '2026-07', amount: 5000 },
    ])
    expect(plan.toUpdate).toEqual([])
    expect(plan.skippedCount).toBe(0)
    expect(plan.conflictCount).toBe(0)
  })

  it('対象月にすでに予算がある科目は変えず、その数を skippedCount に数える', () => {
    const plan = planBudgetFill(amounts([[1, 20000], [2, 5000]]), [budget(1, 1, '2026-07', 25000), budget(2, 3, '2026-07', 100)], '2026-07')
    expect(plan.toCreate).toEqual([{ accountId: 2, yearMonth: '2026-07', amount: 5000 }])
    expect(plan.toUpdate).toEqual([])
    expect(plan.skippedCount).toBe(1)
  })

  it('金額が0以下の科目は、作らず、skippedCount にも数えない', () => {
    const plan = planBudgetFill(amounts([[1, 0], [2, -300], [3, 700]]), [budget(1, 1, '2026-07', 25000)], '2026-07')
    expect(plan.toCreate).toEqual([{ accountId: 3, yearMonth: '2026-07', amount: 700 }])
    expect(plan.skippedCount).toBe(0)
    expect(plan.conflictCount).toBe(0)
  })

  it('金額の元が空なら、何も作らない', () => {
    expect(planBudgetFill(new Map(), [], '2026-07')).toEqual({ toCreate: [], toUpdate: [], skippedCount: 0, conflictCount: 0 })
  })

  it('他の月の予算は、すでにある予算に数えない', () => {
    const plan = planBudgetFill(amounts([[1, 20000]]), [budget(1, 1, '2026-06', 99)], '2026-07')
    // 呼び出し側は対象月の予算だけを渡すが、渡されても yearMonth が違うものは無視する
    expect(plan.toCreate).toEqual([{ accountId: 1, yearMonth: '2026-07', amount: 20000 }])
  })
})

describe('planBudgetFill(すでにある予算を置き換える: overwrite)', () => {
  it('すでにある予算を元の金額で置き換え(toUpdate)、まだ無い科目は作る', () => {
    const plan = planBudgetFill(amounts([[1, 20000], [2, 5000]]), [budget(10, 1, '2026-07', 25000)], '2026-07', { overwrite: true })
    expect(plan.toUpdate).toEqual([{ id: 10, amount: 20000 }])
    expect(plan.toCreate).toEqual([{ accountId: 2, yearMonth: '2026-07', amount: 5000 }])
    expect(plan.skippedCount).toBe(0)
  })

  it('すでにある予算が元の金額と同じなら、何もしない', () => {
    const plan = planBudgetFill(amounts([[1, 25000]]), [budget(10, 1, '2026-07', 25000)], '2026-07', { overwrite: true })
    expect(plan.toUpdate).toEqual([])
    expect(plan.toCreate).toEqual([])
  })

  it('元の金額が0以下の科目の予算は、置き換えずにそのまま残す', () => {
    const plan = planBudgetFill(amounts([[1, 0], [2, -5]]), [budget(10, 1, '2026-07', 25000), budget(11, 2, '2026-07', 100)], '2026-07', { overwrite: true })
    expect(plan.toUpdate).toEqual([])
    expect(plan.toCreate).toEqual([])
  })
})

describe('planBudgetFill(置き換えで中身が変わる科目の数: conflictCount)', () => {
  it('すでに予算があり、元の金額と違う科目の数を数える(残すときも置き換えるときも同じ)', () => {
    const existing = [budget(10, 1, '2026-07', 25000), budget(11, 2, '2026-07', 5000), budget(12, 3, '2026-07', 700)]
    const source = amounts([[1, 20000], [2, 5000], [3, 0], [4, 800]])
    // 1は違う(衝突)、2は同じ(衝突しない)、3は元が0以下(対象外)、4は予算が無い(衝突しない)
    expect(planBudgetFill(source, existing, '2026-07').conflictCount).toBe(1)
    expect(planBudgetFill(source, existing, '2026-07', { overwrite: true }).conflictCount).toBe(1)
  })
})

describe('planBudgetFill(元が予算のとき: allowZero)', () => {
  it('allowZero を指定すると、金額が0の予算も作る(前月の予算の0円も引き継ぐ)', () => {
    const plan = planBudgetFill(amounts([[1, 0], [2, 3000]]), [], '2026-07', { allowZero: true })
    expect(plan.toCreate).toEqual([
      { accountId: 1, yearMonth: '2026-07', amount: 0 },
      { accountId: 2, yearMonth: '2026-07', amount: 3000 },
    ])
  })

  it('allowZero でも、負の金額は作らない', () => {
    expect(planBudgetFill(amounts([[1, -1]]), [], '2026-07', { allowZero: true }).toCreate).toEqual([])
  })
})
