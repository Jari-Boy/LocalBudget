import type { Budget, CreateBudgetInput } from './Budget'

export interface BudgetFillPlan {
  toCreate: CreateBudgetInput[]
  /** 対象月にすでに予算があり、上書きしなかった科目の数(金額が0以下の科目は数えない) */
  skippedCount: number
}

/**
 * 予算の一括設定の計画(計画Issue #339 フェーズC)。前月の実績・直近の平均などの科目ごとの金額(amounts)を元に、
 * 対象月にまだ予算が無い科目の予算を作る。すでにある予算は上書きしない(「先月の内容をコピー」と同じ、
 * docs/decisions/2026-11-09-03.md 決定12)。金額が0以下の科目(実績が無い・取消が大きい)は予算にしない。
 * DB非依存の純粋関数。
 */
export function planBudgetFill(
  amounts: ReadonlyMap<number, number>,
  targetMonthBudgets: readonly Budget[],
  targetYearMonth: string,
): BudgetFillPlan {
  const existing = new Set(targetMonthBudgets.map((b) => b.accountId))
  const toCreate: CreateBudgetInput[] = []
  let skippedCount = 0
  for (const [accountId, amount] of amounts) {
    if (amount <= 0) continue
    if (existing.has(accountId)) skippedCount++
    else toCreate.push({ accountId, yearMonth: targetYearMonth, amount })
  }
  return { toCreate, skippedCount }
}
