import type { BreakdownDimension, BreakdownMasters } from '../../domain/analysis/buildExpenseBreakdown'
import type { PeriodLineSelection } from '../../domain/analysis/listAnalysisLines'
import type { AnalysisData } from './analysisData'

/** 費用の切り口の並び(計画Issue #339)。費用の内訳・推移グラフ・月次の表で共通 */
export const BREAKDOWN_DIMENSIONS: BreakdownDimension[] = ['account', 'counterparty', 'project', 'settlementBatch']

/** 内訳・推移の木を作るのに使うマスタ */
export function breakdownMasters(data: AnalysisData): BreakdownMasters {
  return {
    accounts: data.accounts,
    accountGroups: data.accountGroups.filter((g) => g.category === 'expense'),
    counterparties: data.counterparties,
    counterpartyGroups: data.counterpartyGroups,
    projects: data.projects,
    projectGroups: data.projectGroups,
    settlementBatches: data.settlementBatches,
    settlementBatchGroups: data.settlementBatchGroups,
  }
}

/** 仕訳行を取り出す条件。切り口の実体(未設定=null を含む)で絞る */
export function breakdownSelection(dimension: BreakdownDimension, entityIds: (number | null)[]): PeriodLineSelection {
  switch (dimension) {
    case 'account':
      return { categories: ['expense'], accountIds: entityIds.filter((id): id is number => id !== null) }
    case 'counterparty':
      return { categories: ['expense'], counterpartyIds: entityIds }
    case 'project':
      return { categories: ['expense'], projectIds: entityIds }
    case 'settlementBatch':
      return { categories: ['expense'], settlementBatchIds: entityIds }
  }
}
