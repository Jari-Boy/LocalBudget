/**
 * ツリー表のグループの開閉状態を決める純粋関数(treeOpenModel、計画Issue #322)のユニットテスト。
 * 「初期状態(開く/閉じる)からの差分(toggled)」で開閉を持つ方式と、検索中にすべて開く規則、選んだ行の祖先の求め方、
 * グループごとの「配下をすべて開く/閉じる」の対象(配下のグループ)の求め方を検証する。外部依存なし(DB・DOM非依存)。
 */
import { describe, expect, it } from 'vitest'
import {
  resolveCollapsedIds,
  setGroupsOpen,
  subtreeGroupIds,
  groupIdsOf,
  ancestorIdsOf,
} from './treeOpenModel'
import type { TreeTableNode } from './treeTableModel'

const node = (id: string, kind: 'group' | 'leaf', parentId: string | null): TreeTableNode => ({
  id,
  kind,
  category: 'asset',
  parentId,
  name: id,
  cells: [],
})

/** cash(グループ) > bank(グループ) > bank-a(葉)、cash > wallet(葉)、invest(グループ) > fund(葉)、free(最上位の葉) */
const nodes: TreeTableNode[] = [
  node('cash', 'group', null),
  node('bank', 'group', 'cash'),
  node('bank-a', 'leaf', 'bank'),
  node('wallet', 'leaf', 'cash'),
  node('invest', 'group', null),
  node('fund', 'leaf', 'invest'),
  node('free', 'leaf', null),
]

describe('groupIdsOf', () => {
  it('グループのidだけを、配列の順に返す(葉は含めない)', () => {
    expect(groupIdsOf(nodes)).toEqual(['cash', 'bank', 'invest'])
  })
})

describe('subtreeGroupIds', () => {
  it('指定したグループ自身と、入れ子を含む配下のグループを返し、葉は含めない', () => {
    expect(subtreeGroupIds(nodes, 'cash').sort()).toEqual(['bank', 'cash'])
  })

  it('配下にグループが無いグループは、自分だけを返す', () => {
    expect(subtreeGroupIds(nodes, 'invest')).toEqual(['invest'])
  })
})

describe('ancestorIdsOf', () => {
  it('親をたどって、近い祖先から順に返す(自分自身は含めない)', () => {
    expect(ancestorIdsOf(nodes, 'bank-a')).toEqual(['bank', 'cash'])
  })

  it('最上位の行や、一覧に無いidは空を返す', () => {
    expect(ancestorIdsOf(nodes, 'free')).toEqual([])
    expect(ancestorIdsOf(nodes, 'gone')).toEqual([])
  })
})

describe('setGroupsOpen', () => {
  it('初期が閉じているとき、開くグループを差分に足し、閉じるグループを差分から外す', () => {
    const opened = setGroupsOpen(false, new Set(), ['cash', 'bank'], true)
    expect([...opened].sort()).toEqual(['bank', 'cash'])
    const closed = setGroupsOpen(false, opened, ['cash'], false)
    expect([...closed]).toEqual(['bank'])
  })

  it('初期が開いているとき、閉じるグループを差分に足し、開くグループを差分から外す', () => {
    const closed = setGroupsOpen(true, new Set(), ['cash'], false)
    expect([...closed]).toEqual(['cash'])
    expect([...setGroupsOpen(true, closed, ['cash'], true)]).toEqual([])
  })

  it('渡した差分は書き換えない', () => {
    const before = new Set(['invest'])
    setGroupsOpen(false, before, ['cash'], true)
    expect([...before]).toEqual(['invest'])
  })
})

describe('resolveCollapsedIds', () => {
  it('初期が閉じていて差分が無ければ、すべてのグループが閉じている', () => {
    const collapsed = resolveCollapsedIds({ nodes, defaultOpen: false, toggledIds: new Set(), expandAll: false })
    expect([...collapsed].sort()).toEqual(['bank', 'cash', 'invest'])
  })

  it('初期が開いていて差分が無ければ、閉じているグループは無い', () => {
    const collapsed = resolveCollapsedIds({ nodes, defaultOpen: true, toggledIds: new Set(), expandAll: false })
    expect(collapsed.size).toBe(0)
  })

  it('初期が閉じているとき、差分に入れたグループだけが開く', () => {
    const collapsed = resolveCollapsedIds({ nodes, defaultOpen: false, toggledIds: new Set(['invest']), expandAll: false })
    expect([...collapsed].sort()).toEqual(['bank', 'cash'])
  })

  it('expandAll(検索中など)では、すべてのグループが開く', () => {
    const collapsed = resolveCollapsedIds({ nodes, defaultOpen: false, toggledIds: new Set(), expandAll: true })
    expect(collapsed.size).toBe(0)
  })
})
