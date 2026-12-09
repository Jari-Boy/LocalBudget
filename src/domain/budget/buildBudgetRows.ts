import type { Account } from '../account/Account'
import { buildAccountGroupForest, type AccountGroupForestNode } from '../account-group/buildAccountGroupForest'
import type { AccountGroup } from '../account-group/AccountGroup'

export interface BudgetRow<T> {
  /** 行のキー(科目は `a<id>`、グループは `g<id>`) */
  key: string
  kind: 'group' | 'account'
  accountId?: number
  groupId?: number
  name: string
  depth: number
  /** 配下の科目のid(科目の行は自分だけ。グループの行は入れ子を含む配下のすべてで、折りたたんでいても含める) */
  accountIds: number[]
  /** グループの行が折りたたまれているか(科目の行はfalse) */
  isCollapsed: boolean
  /** 科目の行はその科目の値、グループの行は配下の科目の値を merge で合わせた値 */
  values: T
}

export interface BuildBudgetRowsInput<T> {
  accounts: readonly Account[]
  accountGroups: readonly AccountGroup[]
  /** 科目idごとの値。ここに無い科目と、値のある科目を持たないグループは行にしない */
  valuesByAccount: ReadonlyMap<number, T>
  /** グループの行の値: 配下の科目の値を1つにまとめる */
  merge: (values: readonly T[]) => T
  collapsedGroupIds: ReadonlySet<number>
}

/**
 * 予算設定・予実比較の科目の表の行を作る(計画Issue #339 フェーズC)。費用の科目をマスタのグループの
 * 階層に並べ(グループに属さない科目はグループの後ろ)、グループの行は配下の合計にあたる値を持つ。
 * 折りたたんだグループの配下は行にしない(グループの値は配下を含めたまま)。DB非依存の純粋関数。
 */
export function buildBudgetRows<T>({
  accounts,
  accountGroups,
  valuesByAccount,
  merge,
  collapsedGroupIds,
}: BuildBudgetRowsInput<T>): BudgetRow<T>[] {
  const expenseAccounts = accounts.filter((a) => a.category === 'expense' && valuesByAccount.has(a.id))
  const roots: AccountGroupForestNode[] = [
    ...buildAccountGroupForest(
      accountGroups.filter((g) => g.category === 'expense'),
      expenseAccounts,
    ),
    ...expenseAccounts
      .filter((a) => a.accountGroupId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((account): AccountGroupForestNode => ({ kind: 'account', account })),
  ]

  const leafIds = (node: AccountGroupForestNode): number[] =>
    node.kind === 'account' ? [node.account.id] : node.children.flatMap(leafIds)

  const walk = (nodes: readonly AccountGroupForestNode[], depth: number): BudgetRow<T>[] =>
    nodes.flatMap((node): BudgetRow<T>[] => {
      const ids = leafIds(node)
      if (ids.length === 0) return []
      if (node.kind === 'account') {
        const values = valuesByAccount.get(node.account.id)!
        return [{ key: `a${node.account.id}`, kind: 'account', accountId: node.account.id, name: node.account.name, depth, accountIds: [node.account.id], isCollapsed: false, values }]
      }
      const values = merge(ids.map((id) => valuesByAccount.get(id)!))
      const isCollapsed = collapsedGroupIds.has(node.group.id)
      return [
        { key: `g${node.group.id}`, kind: 'group', groupId: node.group.id, name: node.group.name, depth, accountIds: ids, isCollapsed, values },
        ...(isCollapsed ? [] : walk(node.children, depth + 1)),
      ]
    })

  return walk(roots, 0)
}
