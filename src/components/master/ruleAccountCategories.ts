import type { Account } from '../../domain/account/Account'
import { isRecurringRuleSelectableAccount } from '../../domain/recurring-transaction/isRecurringRuleSelectableAccount'
import type { TreeSelectCategory, TreeSelectNode } from '../common/tree-select/treeSelectModel'

/**
 * 定期仕訳ルールの科目選択欄の選択肢から、選べない科目(isRecurringRuleSelectableAccount、計画Issue #319)を取り除く。
 * 項目がなくなったグループ・区分も取り除く。keepIdsの科目(既存ルールが選択中のもの)は、選べない科目でも残す
 * (編集画面を開いたとき、現在値が空欄や不正な表示にならないように)。科目一覧にないidの項目は触らない。
 * 定期仕訳の作成ダイアログ(仕訳画面)とマスタ画面のルール編集の両方が、RuleEditForm経由でこれを通る。
 */
export function filterRuleAccountCategories(
  categories: readonly TreeSelectCategory[],
  accounts: readonly Account[],
  keepIds: ReadonlySet<number>,
): TreeSelectCategory[] {
  const hidden = new Set(
    accounts.filter((a) => !isRecurringRuleSelectableAccount(a) && !keepIds.has(a.id)).map((a) => String(a.id)),
  )
  const prune = (nodes: readonly TreeSelectNode[]): TreeSelectNode[] =>
    nodes.flatMap((node): TreeSelectNode[] => {
      if (node.kind === 'item') return hidden.has(node.value) ? [] : [node]
      const children = prune(node.children)
      return children.length === 0 ? [] : [{ ...node, children }]
    })
  return categories.map((c) => ({ ...c, nodes: prune(c.nodes) })).filter((c) => c.nodes.length > 0)
}
