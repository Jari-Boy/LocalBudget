/**
 * buildBatchCategories(計画Issue #275)のテスト。
 * 精算バッチと精算バッチグループから、選択欄(TreeSelect)の候補を組み立てる純粋関数を検証する。
 * グループは階層(入れ子)で出し、未分類のバッチは最上位に出ること、候補が1つも無いグループは出さないこと、
 * クローズ済みのバッチへのバッジの有無、グループが無いときは元の並び順のフラットになることを確認する。DOM・DB非依存。
 */
import { describe, expect, it } from 'vitest'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { buildBatchCategories } from './buildBatchCategories'

const batch = (id: number, name: string, settlementBatchGroupId: number | null, isActive = true): SettlementBatch => ({
  id,
  name,
  type: 'expense_splitting',
  householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null,
  isActive,
  settlementBatchGroupId,
  sortOrder: id,
  createdAt: '',
  updatedAt: '',
})

const group = (id: number, name: string, parentGroupId: number | null = null): SettlementBatchGroup => ({
  id,
  name,
  parentGroupId,
  sortOrder: id,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})

describe('buildBatchCategories', () => {
  it('グループを入れ子で出し、未分類のバッチは最上位に出る', () => {
    const [category] = buildBatchCategories({
      batches: [batch(10, '沖縄旅行', 2), batch(11, '忘年会', null)],
      groups: [group(1, '旅行'), group(2, '2026年', 1)],
    })

    expect(category.nodes).toEqual([
      {
        kind: 'group',
        id: '1',
        name: '旅行',
        children: [
          { kind: 'group', id: '2', name: '2026年', children: [{ kind: 'item', value: '10', name: '沖縄旅行', isActive: true }] },
        ],
      },
      { kind: 'item', value: '11', name: '忘年会', isActive: true },
    ])
  })

  it('候補が1つも無い(中身が空の)グループは出さない', () => {
    const [category] = buildBatchCategories({ batches: [batch(11, '忘年会', null)], groups: [group(1, '空のグループ')] })

    expect(category.nodes.map((n) => (n.kind === 'group' ? n.name : n.kind))).toEqual(['item'])
  })

  it('closedBadgeを指定すると、クローズ済みのバッチに「Close」のバッジが付く', () => {
    const closed = batch(12, '京都旅行', 1, false)
    const withBadge = buildBatchCategories({ batches: [closed], groups: [group(1, '旅行')], closedBadge: true })
    const withoutBadge = buildBatchCategories({ batches: [closed], groups: [group(1, '旅行')] })

    const itemOf = (c: ReturnType<typeof buildBatchCategories>) => {
      const g = c[0].nodes[0]
      return g.kind === 'group' ? g.children[0] : g
    }
    expect(itemOf(withBadge)).toMatchObject({ value: '12', badge: 'Close' })
    expect(itemOf(withoutBadge)).not.toHaveProperty('badge')
  })

  it('グループが無いときは、渡した並び順のままフラットに出す', () => {
    const [category] = buildBatchCategories({ batches: [batch(2, 'B', null), batch(1, 'A', null)], groups: [] })

    expect(category.nodes.map((n) => (n.kind === 'item' ? n.name : ''))).toEqual(['B', 'A'])
  })

  it('バッチが無ければ、区分を返さない', () => {
    expect(buildBatchCategories({ batches: [], groups: [group(1, '旅行')] })).toEqual([])
  })
})
