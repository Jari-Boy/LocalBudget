import type { TreeTableNode } from './treeTableModel'

/**
 * ツリー表のグループの開閉状態を決める純粋関数(計画Issue #322)。DB・DOM非依存。
 * 開閉は「初期状態(defaultOpen)からの差分(toggledIds)」で持つ。初期が閉じていればtoggledIdsは「開いているグループ」、
 * 初期が開いていれば「閉じているグループ」になる。これにより、マスタ画面は初期を閉じたまま、
 * 他の画面は従来どおり開いた状態を初期にできる。
 */

/** グループのidだけを、配列の順に返す */
export function groupIdsOf(nodes: readonly TreeTableNode[]): string[] {
  return nodes.filter((n) => n.kind === 'group').map((n) => n.id)
}

/** 指定したグループ自身と、入れ子を含む配下のグループのid(葉は含めない)。右クリックの「すべて展開/折りたたむ」の対象 */
export function subtreeGroupIds(nodes: readonly TreeTableNode[], id: string): string[] {
  const childGroups = nodes.filter((n) => n.kind === 'group' && n.parentId === id)
  return [id, ...childGroups.flatMap((n) => subtreeGroupIds(nodes, n.id))]
}

/** 親をたどって、祖先のグループのidを返す(自分自身は含めない)。一覧に無いidは空。選んだ行を見せるために祖先を開くときに使う */
export function ancestorIdsOf(nodes: readonly TreeTableNode[], id: string): string[] {
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]))
  const ancestors: string[] = []
  let parent = parentOf.get(id) ?? null
  while (parent !== null) {
    ancestors.push(parent)
    parent = parentOf.get(parent) ?? null
  }
  return ancestors
}

/** 指定したグループを開く(open=true)・閉じる(false)ようにした、新しい差分を返す。渡した差分は書き換えない */
export function setGroupsOpen(
  defaultOpen: boolean,
  toggledIds: ReadonlySet<string>,
  ids: readonly string[],
  open: boolean,
): Set<string> {
  const next = new Set(toggledIds)
  // 目的の状態が初期と同じなら差分から外し、違えば差分に足す
  const differsFromDefault = open !== defaultOpen
  for (const id of ids) {
    if (differsFromDefault) next.add(id)
    else next.delete(id)
  }
  return next
}

/** 閉じているグループのidを求める。expandAll(検索中など)は、すべてのグループを開く */
export function resolveCollapsedIds({
  nodes,
  defaultOpen,
  toggledIds,
  expandAll,
}: {
  nodes: readonly TreeTableNode[]
  defaultOpen: boolean
  toggledIds: ReadonlySet<string>
  expandAll: boolean
}): Set<string> {
  if (expandAll) return new Set()
  return new Set(groupIdsOf(nodes).filter((id) => defaultOpen === toggledIds.has(id)))
}
