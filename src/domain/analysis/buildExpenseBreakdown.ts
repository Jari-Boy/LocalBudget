import type { Account, AccountCategory } from '../account/Account'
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
  /** まとめの行の種類。'other'は上位の件数を超えた分、'none'は未設定。通常の実体・グループは省略 */
  kind?: 'other' | 'none'
}

/** 推移の1行。amounts は指定した月の順の金額、amount はその合計 */
export interface BreakdownTrendNode extends BreakdownNode {
  amounts: number[]
  children?: BreakdownTrendNode[]
}

interface BreakdownGroup {
  id: number
  name: string
  parentGroupId: number | null
  sortOrder: number
}

export interface BreakdownMasters {
  accounts: readonly Pick<Account, 'id' | 'name' | 'category' | 'accountGroupId'>[]
  /** category を持つグループは、集計する区分と同じものだけを使う */
  accountGroups: readonly (BreakdownGroup & { category?: string })[]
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

function entitiesAndGroups(
  dimension: BreakdownDimension,
  masters: BreakdownMasters,
  category: AccountCategory,
): { entities: Entity[]; groups: readonly BreakdownGroup[] } {
  switch (dimension) {
    case 'account':
      return {
        entities: masters.accounts.filter((a) => a.category === category).map((a) => ({ id: a.id, name: a.name, groupId: a.accountGroupId })),
        groups: masters.accountGroups.filter((g) => g.category === undefined || g.category === category),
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

const sumOf = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0)

const addColumns = (nodes: readonly BreakdownTrendNode[], length: number) =>
  Array.from({ length }, (_, i) => nodes.reduce((sum, n) => sum + n.amounts[i], 0))

interface TreeOptions {
  entries: readonly JournalEntry[]
  filter: FinancialStatementFilter
  dimension: BreakdownDimension
  masters: BreakdownMasters
  labels: { none: string; other: string }
  /** 列の数と、仕訳の日付が入る列(対象外は-1) */
  columns: number
  columnOf: (entryDate: string) => number
  /** 末端の行を残すか(列ごとの金額から決める) */
  keep: (amounts: readonly number[]) => boolean
  maxRoots: number
  /** 集計する科目の区分 */
  category: AccountCategory
  /** 列を順に積み上げて残高にする(資産・負債・純資産) */
  cumulative?: boolean
}

/** 費用の木を、列(期間なら1列、推移なら月の数)ごとの金額で組み立てる */
function buildTree(options: TreeOptions): BreakdownTrendNode[] {
  const { entries, filter, dimension, masters, labels, columns, columnOf, keep, maxRoots, category, cumulative } = options
  const increasesOnDebit = category === 'asset' || category === 'expense'
  const accountsById = new Map(masters.accounts.map((a) => [a.id, a]))

  // 実体(null=未設定)ごと・列ごとの金額
  const amounts = new Map<number | null, number[]>()
  for (const entry of entries) {
    const column = columnOf(entry.entryDate)
    if (column < 0) continue
    for (const line of filterJournalLinesByFinancialStatementFilter([entry], filter)) {
      if (accountsById.get(line.accountId)?.category !== category) continue
      const id = entityIdOf(dimension, line)
      const row = amounts.get(id) ?? Array<number>(columns).fill(0)
      row[column] += (line.side === 'debit') === increasesOnDebit ? line.amount : -line.amount
      amounts.set(id, row)
    }
  }

  if (cumulative) {
    for (const row of amounts.values()) for (let i = 1; i < row.length; i++) row[i] += row[i - 1]
  }

  const { entities, groups } = entitiesAndGroups(dimension, masters, category)
  const groupIds = new Set(groups.map((g) => g.id))

  const leafOf = (entity: Entity): BreakdownTrendNode | null => {
    const row = amounts.get(entity.id)
    if (!row || !keep(row)) return null
    return { key: `${dimension}:${entity.id}`, name: entity.name, amount: sumOf(row), amounts: row, entityIds: [entity.id] }
  }

  const combine = (key: string, name: string, children: BreakdownTrendNode[]): BreakdownTrendNode => {
    const total = addColumns(children, columns)
    return { key, name, amount: sumOf(total), amounts: total, entityIds: children.flatMap((c) => c.entityIds), children }
  }

  const buildGroup = (group: BreakdownGroup): BreakdownTrendNode | null => {
    const children = [
      ...groups.filter((g) => g.parentGroupId === group.id).map(buildGroup),
      ...entities.filter((e) => e.groupId === group.id).map(leafOf),
    ].filter((n): n is BreakdownTrendNode => n !== null)
    if (children.length === 0) return null
    children.sort(byAmountDesc)
    return combine(`${dimension}:group:${group.id}`, group.name, children)
  }

  // 最上位: 親の無いグループと、グループに属さない(または存在しないグループに属する)実体
  const roots = [
    ...groups.filter((g) => g.parentGroupId === null || !groupIds.has(g.parentGroupId)).map(buildGroup),
    ...entities.filter((e) => e.groupId === null || !groupIds.has(e.groupId)).map(leafOf),
  ].filter((n): n is BreakdownTrendNode => n !== null)
  roots.sort(byAmountDesc)

  const result =
    roots.length <= maxRoots
      ? roots
      : [...roots.slice(0, maxRoots), { ...combine(`${dimension}:other`, labels.other, roots.slice(maxRoots)), kind: 'other' as const }]

  // 未設定は、金額に関係なく一番下(上位の件数にも「その他」にも含めない)
  const unassigned = amounts.get(null)
  if (unassigned && keep(unassigned)) {
    result.push({
      key: `${dimension}:none`,
      name: labels.none,
      amount: sumOf(unassigned),
      amounts: unassigned,
      entityIds: [null],
      kind: 'none',
    })
  }
  return result
}

/**
 * 期間の費用を、切り口ごとに集計して、マスタのグループ階層の木にする(計画Issue #339)。
 * 金額は費用の増加側を正とした借方−貸方(PLの金額と同じ式)。返金・取消でマイナスになった行も出して、
 * 最上位の合計とグループの金額がPLと一致するようにする(ちょうど打ち消されて0になった末端は出さない)。
 * 実体が未設定の明細(取引先なしなど)は専用の末端にまとめ、一番下に並べる(科目は必ず設定されるので出ない)。
 * 並びは各階層とも金額の大きい順。最上位が上限(MAX_BREAKDOWN_ROOTS)を超えたら、上位の後ろに「その他」を置き、
 * 残りの最上位を子にする。DB非依存の純粋関数。
 */
export function buildExpenseBreakdown(input: BuildExpenseBreakdownInput): BreakdownNode[] {
  const { period } = input
  return buildTree({
    ...input,
    category: 'expense',
    columns: 1,
    columnOf: (date) => (date >= period.from && date <= period.to ? 0 : -1),
    keep: (row) => row[0] !== 0,
    maxRoots: MAX_BREAKDOWN_ROOTS,
  })
}

export interface BuildCategoryTrendInput extends Omit<BuildExpenseBreakdownInput, 'period'> {
  /** 列にする月('YYYY-MM'、古い順)。この順の金額の列を返す */
  months: readonly string[]
  /** 集計する科目の区分。省略時は費用 */
  category?: AccountCategory
  /** 最上位の件数の上限。省略時は内訳と同じ */
  maxRoots?: number
}

/**
 * 科目の区分の月ごとの推移を、内訳と同じ木(切り口・グループ階層・「その他」・未設定は一番下)で返す
 * (計画Issue #339。費用の推移グラフと月次の推移の表の元データ)。金額は区分の増加側を正とする。
 * 収益・費用はその月の金額、資産・負債・純資産は月末の残高(最初の月より前の仕訳も積み上げる)。
 * 並びは列の合計の大きい順。どこかの月に金額があれば行を残すので、各月の合計はその月の区分の合計と一致する。
 * DB非依存の純粋関数。
 */
export function buildCategoryTrend({
  months,
  category = 'expense',
  maxRoots = MAX_BREAKDOWN_ROOTS,
  ...input
}: BuildCategoryTrendInput): BreakdownTrendNode[] {
  const cumulative = category === 'asset' || category === 'liability' || category === 'equity'
  const columnByMonth = new Map(months.map((month, i) => [month, i]))
  return buildTree({
    ...input,
    category,
    cumulative,
    columns: months.length,
    // 残高は、最初の月より前の仕訳を最初の列に入れてから積み上げる
    columnOf: (date) => {
      const month = date.slice(0, 7)
      if (cumulative && months.length > 0 && month < months[0]) return 0
      return columnByMonth.get(month) ?? -1
    },
    keep: (row) => row.some((v) => v !== 0),
    maxRoots,
  })
}
