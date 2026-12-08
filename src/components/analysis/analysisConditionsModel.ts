import { expandGroupIds } from '../../domain/account-group/expandGroupIds'
import type { GroupNode } from '../../domain/account-group/isDescendantGroup'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import { NO_BATCH_VALUE, setTreeValue } from '../common/journal-filter/journalFilterModel'
import { GROUP_VALUE_PREFIX } from '../common/tree-select/treeSelectModel'

/**
 * 分析画面の条件(計画Issue #155)を、集計用の絞り込みと仕訳一覧へ引き継ぐ絞り込みへ変換する
 * 純粋関数。条件バーの選択ツリーの値は、項目が「ID」、グループが「g:ID」、未選択が空文字。
 * DOM・DB非依存。
 */
/** 配下にバッチが無い精算バッチのグループを仕訳一覧に引き継ぐときの、どのバッチにも一致しない値 */
const NO_MATCH_BATCH_ID = -1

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

/** 期間(nullなら日付の条件なし)と選んだ条件を、仕訳一覧の検索条件にする。グループはグループ指定のまま渡す。 */
export function toJournalFilter(
  period: Period | null,
  values: AnalysisConditionValues,
  extra: { accountIds?: readonly number[]; masters?: AnalysisConditionMasters } = {},
): JournalEntryFilter {
  let filter: JournalEntryFilter = period ? { dateFrom: period.from, dateTo: period.to } : {}
  if (values.member !== '') filter = { ...filter, householdMemberIds: [Number(values.member)] }
  filter = setTreeValue(filter, 'project', values.project)
  filter = setTreeValue(filter, 'counterparty', values.counterparty)
  if (extra.masters) {
    const batchIds = resolveBatchIds(values.batch, extra.masters)
    // 仕訳の検索条件には精算バッチのグループ指定が無いため、配下のバッチのIDに展開して渡す。
    // 配下にバッチが無いグループは、どの仕訳にも一致しない値(存在しないID)にする(空配列は「条件なし」と区別できないため)
    if (batchIds) filter = { ...filter, settlementBatchIds: batchIds.length === 0 ? [NO_MATCH_BATCH_ID] : batchIds }
  }
  if (extra.accountIds) filter = { ...filter, accountIds: extra.accountIds }
  return filter
}
