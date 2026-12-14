import type { TreeSelectNode, TreeSelectCategory } from './treeSelectModel'

function findInNodes(nodes: readonly TreeSelectNode[], value: string): string | null {
  for (const node of nodes) {
    if (node.kind === 'item') {
      if (node.value === value) return node.name
    } else {
      const found = findInNodes(node.children, value)
      if (found !== null) return found
    }
  }
  return null
}

/**
 * 選択ツリーの値から項目の名前を引く。選択欄を開かずに「いま選ばれている項目」を文字だけで出す表示専用の画面で使う
 * (計画Issue #383)。グループの中・入れ子のグループの中も探す。見つからない・値が空のときは null。
 */
export function findTreeSelectItemName(categories: readonly TreeSelectCategory[], value: string | null): string | null {
  if (value === null || value === '') return null
  for (const category of categories) {
    const found = findInNodes(category.nodes, value)
    if (found !== null) return found
  }
  return null
}
