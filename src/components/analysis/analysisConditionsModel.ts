import { expandGroupIds } from '../../domain/account-group/expandGroupIds'
import type { GroupNode } from '../../domain/account-group/isDescendantGroup'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import { NO_BATCH_VALUE } from '../common/journal-filter/journalFilterModel'
import { GROUP_VALUE_PREFIX } from '../common/tree-select/treeSelectModel'

/**
 * 分析画面の条件(計画Issue #155)を、集計用の絞り込みへ変換する
 * 純粋関数。条件バーの選択ツリーの値は、項目が「ID」、グループが「g:ID」、未選択が空文字。
 * DOM・DB非依存。
 */
export interface AnalysisConditionValues {
  member: string
  project: string
  counterparty: string
  /** 精算バッチ(計画Issue #339)。「なし」(未割当)は NO_BATCH_VALUE */
  batch: string
}

export interface AnalysisConditionMasters {
  projects: readonly { id: number; projectGroupId: number | null }[]
  projectGroups: readonly GroupNode[]
  counterparties: readonly { id: number; counterpartyGroupId: number | null }[]
  counterpartyGroups: readonly GroupNode[]
  settlementBatches: readonly { id: number; settlementBatchGroupId: number | null }[]
  settlementBatchGroups: readonly GroupNode[]
}

/** 選択ツリーの値を、項目のID(グループなら配下の項目のID)に展開する。未選択はnull。 */
function resolveIds<T extends { id: number }>(
  value: string,
  items: readonly T[],
  groupIdOf: (item: T) => number | null,
  groups: readonly GroupNode[],
): number[] | null {
  if (value === '') return null
  if (!value.startsWith(GROUP_VALUE_PREFIX)) return [Number(value)]
  const groupIds = expandGroupIds(groups, [Number(value.slice(GROUP_VALUE_PREFIX.length))])
  return items.filter((item) => {
    const groupId = groupIdOf(item)
    return groupId !== null && groupIds.has(groupId)
  }).map((item) => item.id)
}

/**
 * 財務諸表の絞り込みにする。グループは配下(入れ子を含む)の項目のIDに展開する。
 * 配下に項目がないグループは、全件にならないよう空配列(どの明細にも一致しない)にする。
 */
export function toStatementFilter(
  values: AnalysisConditionValues,
  masters: AnalysisConditionMasters,
): FinancialStatementFilter {
  const filter: FinancialStatementFilter = {}
  if (values.member !== '') filter.householdMemberIds = [Number(values.member)]
  const projectIds = resolveIds(values.project, masters.projects, (p) => p.projectGroupId, masters.projectGroups)
  if (projectIds) filter.projectIds = projectIds
  const counterpartyIds = resolveIds(
    values.counterparty,
    masters.counterparties,
    (c) => c.counterpartyGroupId,
    masters.counterpartyGroups,
  )
  if (counterpartyIds) filter.counterpartyIds = counterpartyIds
  const batchIds = resolveBatchIds(values.batch, masters)
  if (batchIds) filter.settlementBatchIds = batchIds
  return filter
}

/**
 * 精算バッチの選択値を、バッチのID(「なし」は未割当のnull)に展開する。未選択はnull。
 * グループは配下(入れ子を含む)のバッチのIDで、配下に無ければ空配列(どの明細にも一致しない)。
 */
function resolveBatchIds(value: string, masters: AnalysisConditionMasters): (number | null)[] | null {
  if (value === '') return null
  if (value === NO_BATCH_VALUE) return [null]
  return resolveIds(value, masters.settlementBatches, (b) => b.settlementBatchGroupId, masters.settlementBatchGroups)
}
