import type { Account } from '../account/Account'
import type { FinancialStatementFilter } from '../financial-statement/FinancialStatementFilter'
import type { Period } from '../financial-statement/Period'
import { filterJournalLinesByFinancialStatementFilter } from '../financial-statement/filterJournalLinesByFinancialStatementFilter'
import type { JournalEntry, JournalLine } from '../journal/JournalEntry'

/** 費用の内訳の切り口(計画Issue #339)。科目・取引先・プロジェクト・精算バッチ */
export type BreakdownDimension = 'account' | 'counterparty' | 'project' | 'settlementBatch'

/** 内訳の最上位に並べる件数の上限(超えた分は「その他」にまとめる) */
export const MAX_BREAKDOWN_ROOTS = 7

/** 内訳の木の1行。末端(科目・取引先など)か、配下をまとめたグループ(children を持つ) */
export interface BreakdownNode {
  /** 行の識別(展開の状態・表示のキー)。切り口の中で一意 */
  key: string
  name: string
  /** 費用の金額(借方−貸方)。グループは配下の合計 */
  amount: number
  /** 配下の末端の実体のid。「未設定」は null。仕訳行を取り出すときの条件にする */
  entityIds: (number | null)[]
  /** グループのとき、配下の行(金額の大きい順) */
  children?: BreakdownNode[]
}

interface BreakdownGroup {
  id: number
  name: string
  parentGroupId: number | null
  sortOrder: number
}

export interface BreakdownMasters {
  accounts: readonly Pick<Account, 'id' | 'name' | 'category' | 'accountGroupId'>[]
  accountGroups: readonly BreakdownGroup[]
  counterparties: readonly { id: number; name: string; counterpartyGroupId: number | null }[]
  counterpartyGroups: readonly BreakdownGroup[]
  projects: readonly { id: number; name: string; projectGroupId: number | null }[]
  projectGroups: readonly BreakdownGroup[]
  settlementBatches: readonly { id: number; name: string; settlementBatchGroupId: number | null }[]
  settlementBatchGroups: readonly BreakdownGroup[]
}

export interface BuildExpenseBreakdownInput {
  entries: readonly JournalEntry[]
  period: Period
  filter: FinancialStatementFilter
  dimension: BreakdownDimension
  masters: BreakdownMasters
  /** 表示名: 「未設定」の末端(例: 「(取引先なし)」)と、上位の件数を超えた分をまとめる行(「その他」) */
  labels: { none: string; other: string }
}

interface Entity {
  id: number
  name: string
  groupId: number | null
}

function entityIdOf(dimension: BreakdownDimension, line: JournalLine): number | null {
  switch (dimension) {
    case 'account':
      return line.accountId
    case 'counterparty':
      return line.counterpartyId
    case 'project':
      return line.projectId
    case 'settlementBatch':
      return line.settlementBatchId
  }
}

function entitiesAndGroups(dimension: BreakdownDimension, masters: BreakdownMasters): { entities: Entity[]; groups: readonly BreakdownGroup[] } {
  switch (dimension) {
    case 'account':
      return {
        entities: masters.accounts.filter((a) => a.category === 'expense').map((a) => ({ id: a.id, name: a.name, groupId: a.accountGroupId })),
        groups: masters.accountGroups,
      }
    case 'counterparty':
      return {
        entities: masters.counterparties.map((c) => ({ id: c.id, name: c.name, groupId: c.counterpartyGroupId })),
        groups: masters.counterpartyGroups,
      }
    case 'project':
      return {
        entities: masters.projects.map((p) => ({ id: p.id, name: p.name, groupId: p.projectGroupId })),
        groups: masters.projectGroups,
      }
    case 'settlementBatch':
      return {
        entities: masters.settlementBatches.map((b) => ({ id: b.id, name: b.name, groupId: b.settlementBatchGroupId })),
        groups: masters.settlementBatchGroups,
      }
  }
}

const byAmountDesc = (a: BreakdownNode, b: BreakdownNode) => b.amount - a.amount || a.name.localeCompare(b.name, 'ja')

/**
 * 期間の費用を、切り口ごとに集計して、マスタのグループ階層の木にする(計画Issue #339)。
 * 金額は費用の増加側を正とした借方−貸方(PLの金額と同じ式)で、取消・返金で0以下になった行は出さない。
 * 実体が未設定の明細(取引先なしなど)は専用の末端にまとめる(科目は必ず設定されるので出ない)。
 * 並びは各階層とも金額の大きい順。最上位が上限(MAX_BREAKDOWN_ROOTS)を超えたら、上位の後ろに「その他」を置き、
 * 残りの最上位を子にする。DB非依存の純粋関数。
 */
export function buildExpenseBreakdown(input: BuildExpenseBreakdownInput): BreakdownNode[] {
  const { entries, period, filter, dimension, masters, labels } = input
  const accountsById = new Map(masters.accounts.map((a) => [a.id, a]))

  // 実体(null=未設定)ごとの金額
  const amounts = new Map<number | null, number>()
  const entriesInPeriod = entries.filter((e) => e.entryDate >= period.from && e.entryDate <= period.to)
  for (const line of filterJournalLinesByFinancialStatementFilter(entriesInPeriod, filter)) {
    if (accountsById.get(line.accountId)?.category !== 'expense') continue
    const id = entityIdOf(dimension, line)
    const signed = line.side === 'debit' ? line.amount : -line.amount
    amounts.set(id, (amounts.get(id) ?? 0) + signed)
  }

  const { entities, groups } = entitiesAndGroups(dimension, masters)
  const groupIds = new Set(groups.map((g) => g.id))

  const leafOf = (entity: Entity): BreakdownNode | null => {
    const amount = amounts.get(entity.id) ?? 0
    return amount > 0 ? { key: `${dimension}:${entity.id}`, name: entity.name, amount, entityIds: [entity.id] } : null
  }

  const buildGroup = (group: BreakdownGroup): BreakdownNode | null => {
    const children = [
      ...groups.filter((g) => g.parentGroupId === group.id).map(buildGroup),
      ...entities.filter((e) => e.groupId === group.id).map(leafOf),
    ].filter((n): n is BreakdownNode => n !== null)
    if (children.length === 0) return null
    children.sort(byAmountDesc)
    return {
      key: `${dimension}:group:${group.id}`,
      name: group.name,
      amount: children.reduce((sum, c) => sum + c.amount, 0),
      entityIds: children.flatMap((c) => c.entityIds),
      children,
    }
  }

  // 最上位: 親の無いグループと、グループに属さない(または存在しないグループに属する)実体
  const roots = [
    ...groups.filter((g) => g.parentGroupId === null || !groupIds.has(g.parentGroupId)).map(buildGroup),
    ...entities.filter((e) => e.groupId === null || !groupIds.has(e.groupId)).map(leafOf),
  ].filter((n): n is BreakdownNode => n !== null)

  const unassigned = amounts.get(null) ?? 0
  if (unassigned > 0) roots.push({ key: `${dimension}:none`, name: labels.none, amount: unassigned, entityIds: [null] })

  roots.sort(byAmountDesc)
  if (roots.length <= MAX_BREAKDOWN_ROOTS) return roots

  const top = roots.slice(0, MAX_BREAKDOWN_ROOTS)
  const rest = roots.slice(MAX_BREAKDOWN_ROOTS)
  return [
    ...top,
    {
      key: `${dimension}:other`,
      name: labels.other,
      amount: rest.reduce((sum, n) => sum + n.amount, 0),
      entityIds: rest.flatMap((n) => n.entityIds),
      children: rest,
    },
  ]
}
