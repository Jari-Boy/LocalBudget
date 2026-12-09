import type { Budget, CreateBudgetInput } from './Budget'

export interface BudgetFillOptions {
  /** trueなら、すでにある予算を元の金額で置き換える。省略(false)は、すでにある予算を残す */
  overwrite?: boolean
  /** trueなら、金額が0の予算も作る(元が前月の予算のとき)。省略(false)は、0以下は予算にしない */
  allowZero?: boolean
}

export interface BudgetFillPlan {
  toCreate: CreateBudgetInput[]
  /** すでにある予算の置き換え(overwriteのときだけ) */
  toUpdate: { id: number; amount: number }[]
  /** すでに予算があり、残した科目の数(overwriteでは0。金額が0以下の科目は数えない) */
  skippedCount: number
  /** すでに予算があり、元の金額と違う科目の数。置き換えるかどうかを利用者に確かめる判断に使う */
  conflictCount: number
}

/**
 * 予算の一括設定の計画(計画Issue #339 フェーズC)。前月の予算・前月の実績・直近の平均などの科目ごとの金額(amounts)を元に、
 * 対象月の予算を作る。既定は、すでにある予算を残してまだ無い科目だけに作る(docs/decisions/2026-11-09-03.md 決定12)。
 * overwriteを指定すると、すでにある予算を元の金額で置き換える(元の金額と同じなら何もしない)。
 * 金額が0以下の科目(実績が無い・取消が大きい)は予算にせず、すでにある予算もそのまま残す(allowZeroなら0は予算にする)。
 * DB非依存の純粋関数。targetMonthBudgetsのうち対象月のものだけを、すでにある予算として扱う。
 */
export function planBudgetFill(
  amounts: ReadonlyMap<number, number>,
  targetMonthBudgets: readonly Budget[],
  targetYearMonth: string,
  options: BudgetFillOptions = {},
): BudgetFillPlan {
  const existing = new Map(targetMonthBudgets.filter((b) => b.yearMonth === targetYearMonth).map((b) => [b.accountId, b]))
  const plan: BudgetFillPlan = { toCreate: [], toUpdate: [], skippedCount: 0, conflictCount: 0 }
  for (const [accountId, amount] of amounts) {
    if (options.allowZero ? amount < 0 : amount <= 0) continue
    const current = existing.get(accountId)
    if (current === undefined) {
      plan.toCreate.push({ accountId, yearMonth: targetYearMonth, amount })
      continue
    }
    if (current.amount !== amount) plan.conflictCount++
    if (!options.overwrite) plan.skippedCount++
    else if (current.amount !== amount) plan.toUpdate.push({ id: current.id, amount })
  }
  return plan
}
