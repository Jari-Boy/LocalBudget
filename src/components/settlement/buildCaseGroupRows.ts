import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'

/** 一覧の行。案件(精算バッチのグループ)の見出しの行か、項目の行(depthは字下げの深さ) */
export type CaseGroupRow<T, S> =
  | {
      kind: 'group'
      /** 開閉の状態のキー。案件は `g:${id}`、案件に入っていない項目の見出しは 'none' */
      key: string
      /** 案件のid。「案件なし」の見出しはnull */
      groupId: number | null
      name: string
      depth: number
      /** 見出しの中(子の案件の中を含む)の項目の数 */
      itemCount: number
      /** 見出しの中の全項目をsummarizeでまとめたもの(合計など) */
      summary: S
      collapsed: boolean
    }
  | { kind: 'item'; item: T; depth: number }

export interface BuildCaseGroupRowsInput<T, S> {
  groups: readonly SettlementBatchGroup[]
  items: readonly T[]
  /** 項目が入っている案件のid。入っていなければnull */
  groupIdOf: (item: T) => number | null
  /** サブグループと直属の項目で共通の表示順。表示順を持たない項目は常に0を返す(元の順を保つ) */
  sortOrderOf: (item: T) => number
  /** 見出しに出す、中の全項目のまとめ(未収金・未払金の合計など) */
  summarize: (items: readonly T[]) => S
  /** 閉じている見出しのキー */
  collapsed: ReadonlySet<string>
}

/**
 * 精算タブ・履歴タブの一覧を、案件(精算バッチのグループ)ごとにまとめた行の並びにする(計画Issue #340)。
 * 案件の階層ごとに見出しの行を出し、その下に項目を1段深く並べる。親の見出しの件数・合計は、中の全項目のもの。
 * サブグループと直属の項目は、共通の表示順(sortOrder)で混ぜ、同じ順なら見出しを先にし、それでも同じなら元の順。
 * 中身の項目が無い案件は出さない。案件に入っていない項目(案件なし・消えた案件)は、末尾の「案件なし」にまとめる。
 * どの項目も案件に入っていないときは、見出しを出さず、項目を平らに(深さ0で)返す。閉じた見出しは、中の行を出さない。
 * DOM・DB非依存の純粋関数。
 */
export function buildCaseGroupRows<T, S>(input: BuildCaseGroupRowsInput<T, S>): CaseGroupRow<T, S>[] {
  const { groups, items, groupIdOf, sortOrderOf, summarize, collapsed } = input
  const groupIds = new Set(groups.map((g) => g.id))
  const effectiveGroupId = (item: T): number | null => {
    const id = groupIdOf(item)
    return id !== null && groupIds.has(id) ? id : null
  }

  const itemsByGroup = new Map<number | null, { item: T; index: number }[]>()
  items.forEach((item, index) => {
    const id = effectiveGroupId(item)
    const list = itemsByGroup.get(id) ?? []
    list.push({ item, index })
    itemsByGroup.set(id, list)
  })
  if (itemsByGroup.size === 0 || (itemsByGroup.size === 1 && itemsByGroup.has(null))) {
    return items.map((item) => ({ kind: 'item' as const, item, depth: 0 }))
  }

  const childGroups = new Map<number | null, SettlementBatchGroup[]>()
  for (const g of groups) {
    const parent = g.parentGroupId !== null && groupIds.has(g.parentGroupId) ? g.parentGroupId : null
    const list = childGroups.get(parent) ?? []
    list.push(g)
    childGroups.set(parent, list)
  }

  const descendantItems = (groupId: number): T[] => [
    ...(itemsByGroup.get(groupId) ?? []).map((x) => x.item),
    ...(childGroups.get(groupId) ?? []).flatMap((child) => descendantItems(child.id)),
  ]

  const rows: CaseGroupRow<T, S>[] = []
  const visit = (parentId: number | null, depth: number) => {
    type Entry = { order: number; rank: number; index: number; emit: () => void }
    const entries: Entry[] = []
    for (const g of childGroups.get(parentId) ?? []) {
      if (descendantItems(g.id).length === 0) continue
      entries.push({
        order: g.sortOrder,
        rank: 0,
        index: g.id,
        emit: () => {
          const all = descendantItems(g.id)
          const key = `g:${g.id}`
          const isCollapsed = collapsed.has(key)
          rows.push({ kind: 'group', key, groupId: g.id, name: g.name, depth, itemCount: all.length, summary: summarize(all), collapsed: isCollapsed })
          if (!isCollapsed) visit(g.id, depth + 1)
        },
      })
    }
    if (parentId !== null) {
      for (const { item, index } of itemsByGroup.get(parentId) ?? []) {
        entries.push({ order: sortOrderOf(item), rank: 1, index, emit: () => rows.push({ kind: 'item', item, depth }) })
      }
    }
    entries.sort((a, b) => a.order - b.order || a.rank - b.rank || a.index - b.index)
    for (const entry of entries) entry.emit()
  }
  visit(null, 0)

  const unassigned = itemsByGroup.get(null)
  if (unassigned !== undefined && unassigned.length > 0) {
    const all = unassigned.map((x) => x.item)
    const isCollapsed = collapsed.has('none')
    rows.push({ kind: 'group', key: 'none', groupId: null, name: '案件なし', depth: 0, itemCount: all.length, summary: summarize(all), collapsed: isCollapsed })
    if (!isCollapsed) for (const item of all) rows.push({ kind: 'item', item, depth: 1 })
  }
  return rows
}
