/**
 * findTreeSelectItemName(選択ツリーの値から項目名を引く純粋関数)のテスト。
 * 選択欄を開かずに「いま選ばれている項目の名前」だけを文字で出したい表示専用の画面で使う。
 * 外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { findTreeSelectItemName } from './findTreeSelectItemName'
import type { TreeSelectCategory } from './treeSelectModel'

const categories: TreeSelectCategory[] = [
  {
    key: 'a',
    name: '区分A',
    nodes: [
      { kind: 'item', value: '1', name: '旅行', isActive: true },
      {
        kind: 'group',
        id: 'g1',
        name: 'グループ',
        children: [
          { kind: 'item', value: '2', name: '引っ越し', isActive: false },
          { kind: 'group', id: 'g2', name: '入れ子', children: [{ kind: 'item', value: '3', name: '深い項目', isActive: true }] },
        ],
      },
    ],
  },
  { key: 'b', name: '区分B', nodes: [{ kind: 'item', value: '4', name: '別区分の項目', isActive: true }] },
]

describe('findTreeSelectItemName', () => {
  it('最上位の項目の名前を返す', () => {
    expect(findTreeSelectItemName(categories, '1')).toBe('旅行')
  })

  it('グループの中・入れ子のグループの中の項目も見つける', () => {
    expect(findTreeSelectItemName(categories, '2')).toBe('引っ越し')
    expect(findTreeSelectItemName(categories, '3')).toBe('深い項目')
  })

  it('別の区分の項目も見つける', () => {
    expect(findTreeSelectItemName(categories, '4')).toBe('別区分の項目')
  })

  it('見つからない値・空文字・nullは null を返す', () => {
    expect(findTreeSelectItemName(categories, '999')).toBeNull()
    expect(findTreeSelectItemName(categories, '')).toBeNull()
    expect(findTreeSelectItemName(categories, null)).toBeNull()
  })
})
