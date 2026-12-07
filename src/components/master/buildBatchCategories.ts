import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import type { TreeSelectCategory, TreeSelectNode } from '../common/tree-select/treeSelectModel'
import { buildTreeSelectCategories } from './buildTreeSelectCategories'
import { buildSettlementBatchTree } from './masterTreeNodes'

export interface BuildBatchCategoriesInput {
  /** 候補にするバッチ(絞り込みは呼び出し側で済ませる) */
  batches: readonly SettlementBatch[]
  /** 精算バッチグループ。空なら、batchesの並び順のままフラットにする */
  groups: readonly SettlementBatchGroup[]
  /** trueなら、クローズ済みのバッチに「Close」のバッジを付ける(選択欄で、現在の値がクローズ済みのときの目印) */
  closedBadge?: boolean
}

/**
 * 精算バッチの選択欄の候補(TreeSelectのカテゴリ)を組み立てる(計画Issue #275)。精算バッチの選択欄(BatchSelect)と、
 * 仕訳・明細取込の絞り込みパネルが、同じ階層表示を使うための共通の部品。グループは入れ子で出し、グループなしのバッチは
 * 最上位に出す。並び順はマスタの並び順(sortOrder)に従う。候補が1つも無いグループは出さない。
 * グループが無いときは、渡したbatchesの並び順のままフラットに出す(グループ導入前と同じ)。DOM・DB非依存の純粋関数。
 */
export function buildBatchCategories({ batches, groups, closedBadge = false }: BuildBatchCategoriesInput): TreeSelectCategory[] {
  if (batches.length === 0) return []
  const closedIds = new Set(batches.filter((b) => !b.isActive).map((b) => String(b.id)))
  const badge = (value: string) => (closedBadge && closedIds.has(value) ? { badge: 'Close' } : {})

  if (groups.length === 0) {
    return [
      {
        key: 'batches',
        name: '精算バッチ',
        nodes: batches.map((b) => ({ kind: 'item' as const, value: String(b.id), name: b.name, isActive: true, ...badge(String(b.id)) })),
      },
    ]
  }

  const tree = buildSettlementBatchTree({ groups, batches, memberNameById: new Map(), counterpartyNameById: new Map() })
  const decorate = (nodes: readonly TreeSelectNode[]): TreeSelectNode[] =>
    nodes
      .map((n): TreeSelectNode => (n.kind === 'group' ? { ...n, children: decorate(n.children) } : { ...n, ...badge(n.value) }))
      // 候補が1つも無いグループ(中身がすべてクローズ済みなど)は出さない
      .filter((n) => n.kind === 'item' || n.children.length > 0)
  return buildTreeSelectCategories(tree, new Set()).map((c) => ({ ...c, nodes: decorate(c.nodes) }))
}
