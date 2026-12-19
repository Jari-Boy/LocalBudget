/**
 * 選択ツリーの表示行を組み立てる純粋関数(buildTreeSelectRows)の、「無効な項目も出す」指定(showInactive、計画Issue #439)のテスト。
 * 絞り込み(検索)の選択欄では、過去のデータを探すため無効な項目も候補に出し、入力の選択欄では従来どおり無効な項目を
 * (選択中のものを除いて)出さないこと、無効な項目の行に無効の印(isInactive)が付くこと、並びが本来の位置のままであること、
 * 検索語での絞り込み・お気に入りのセクション・階層つきの項目でも同じ規則になること、有効な項目や指定が無いときは印が付かないことを検証する。
 * 外部依存なし(DB・DOMに依存しない)。
 */
import { describe, expect, it } from 'vitest'
import { buildTreeSelectRows, type TreeSelectCategory, type TreeSelectRow } from './treeSelectModel'

const item = (value: string, isActive = true) => ({ kind: 'item' as const, value, name: value, isActive })

const expense: TreeSelectCategory = {
  key: 'expense',
  name: '費用',
  nodes: [
    { kind: 'group', id: 'fixed', name: '固定費', children: [item('家賃'), item('旧サブスク', false), item('通信費')] },
    { kind: 'group', id: 'old', name: '旧グループ', children: [item('旧口座手数料', false)] },
    item('雑費'),
  ],
}

const build = (overrides: Partial<Parameters<typeof buildTreeSelectRows>[0]> = {}) =>
  buildTreeSelectRows({ categories: [expense], selectedValue: '', query: '', openOverrides: { fixed: true, old: true }, ...overrides })

/** 項目の行の名前だけを並び順に取り出す */
const itemNames = (rows: readonly TreeSelectRow[]) => rows.flatMap((r) => (r.type === 'item' ? [r.name] : []))

describe('buildTreeSelectRows(showInactive)', () => {
  it('指定が無いときは、無効な項目を(選択中のものを除いて)出さない', () => {
    expect(itemNames(build())).toEqual(['家賃', '通信費', '雑費'])
  })

  it('showInactiveのときは、無効な項目も本来の位置のまま出す', () => {
    expect(itemNames(build({ showInactive: true }))).toEqual(['家賃', '旧サブスク', '通信費', '旧口座手数料', '雑費'])
  })

  it('showInactiveのときは、無効な項目の行にだけisInactiveが付く', () => {
    const rows = build({ showInactive: true })
    const flags = rows.flatMap((r) => (r.type === 'item' ? [[r.name, r.isInactive]] : []))
    expect(flags).toEqual([
      ['家賃', false],
      ['旧サブスク', true],
      ['通信費', false],
      ['旧口座手数料', true],
      ['雑費', false],
    ])
  })

  it('指定が無いときは、選択中の無効な項目が残っても、無効の印(isInactive)は付けない', () => {
    const rows = build({ selectedValue: '旧サブスク' })
    const row = rows.find((r) => r.type === 'item' && r.name === '旧サブスク')
    expect(row).toMatchObject({ type: 'item', isInactive: false })
  })

  it('中身がすべて無効なグループも、showInactiveのときは出る(指定が無いときは出ない)', () => {
    const groupNames = (rows: readonly TreeSelectRow[]) => rows.flatMap((r) => (r.type === 'group' ? [r.name] : []))
    expect(groupNames(build())).toEqual(['固定費'])
    expect(groupNames(build({ showInactive: true }))).toEqual(['固定費', '旧グループ'])
  })

  it('グループの件数に、無効な項目も数える(showInactiveのとき)', () => {
    const fixed = build({ showInactive: true }).find((r) => r.type === 'group' && r.id === 'fixed')
    expect(fixed).toMatchObject({ count: 3 })
  })

  it('検索語で絞り込んだときも、無効な項目が検索に出る', () => {
    expect(itemNames(build({ showInactive: true, query: '旧' }))).toEqual(['旧サブスク', '旧口座手数料'])
    expect(itemNames(build({ query: '旧' }))).toEqual([])
  })

  it('お気に入りのセクションにも、showInactiveのときは無効な項目を出し、印を付ける', () => {
    const rows = build({ showInactive: true, favoriteValues: new Set(['旧サブスク']) })
    const favorites = rows.filter((r) => r.type === 'item' && r.section === 'favorite')
    expect(favorites).toMatchObject([{ name: '旧サブスク', isInactive: true, isFavorite: true }])
  })

  it('お気に入りの無効な項目は、指定が無いときはお気に入りのセクションにも出さない', () => {
    const rows = build({ favoriteValues: new Set(['旧サブスク']) })
    expect(rows.some((r) => r.type === 'item' && r.section === 'favorite')).toBe(false)
  })

  it('階層つきの項目(depth付き)でも、showInactiveのときは無効な項目を出す', () => {
    const hierarchical: TreeSelectCategory = {
      key: 'batch',
      name: '',
      nodes: [
        { kind: 'item', value: 'p', name: '親', isActive: true, depth: 0, parentValue: null },
        { kind: 'item', value: 'c', name: '旧子', isActive: false, depth: 1, parentValue: 'p' },
      ],
    }
    const input = { categories: [hierarchical], selectedValue: '', query: '', openOverrides: { 'h:p': true } }
    expect(itemNames(buildTreeSelectRows(input))).toEqual(['親'])
    expect(itemNames(buildTreeSelectRows({ ...input, showInactive: true }))).toEqual(['親', '旧子'])
  })
})
