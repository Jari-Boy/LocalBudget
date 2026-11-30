import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TreeTableMoveInfo } from '../common/tree-table/TreeTable'
import {
  CATEGORY_ID_PREFIX,
  countCheckedItems,
  moveScopeOf,
  resolveTreeMove,
  topLevelIds,
  withDescendants,
  type TreeTableCategory,
  type TreeTableNode,
} from '../common/tree-table/treeTableModel'
import { GroupNodeSelect } from './GroupNodeSelect'
import { summarizeNames } from './summarizeNames'
import './master.css'

export interface BulkSelectionPanelProps {
  nodes: readonly TreeTableNode[]
  categories: readonly TreeTableCategory[]
  /** チェックした行(グループ・項目)のid */
  checkedIds: readonly string[]
  busy: boolean
  /** 判定済みの有効な移動だけを、移動後のノード配列とともに通知する */
  onMove: (next: TreeTableNode[], info: TreeTableMoveInfo) => void
  /** 区分またぎ・自分の配下への移動など、拒否した理由を通知する */
  onMoveRejected: (reason: string) => void
  onClear: () => void
  /** 固有の操作(統合など)。「グループへ移動」の下に並ぶ */
  children?: ReactNode
}

/**
 * マスタ画面で2件以上チェックしたときに、編集パネルの代わりに右側へ出す「一括操作」パネル
 * (計画Issue #97)。選択件数と名称、「グループへ移動」(ドラッグが使えなくても同じ判定で移動できる)、
 * 選択の解除、各マスタ固有の操作(統合など)を縦に並べる。
 */
export function BulkSelectionPanel({
  nodes,
  categories,
  checkedIds,
  busy,
  onMove,
  onMoveRejected,
  onClear,
  children,
}: BulkSelectionPanelProps) {
  const { t } = useTranslation('master')
  const scope = moveScopeOf(nodes, checkedIds)
  const categoryName = scope === null ? '' : (categories.find((c) => c.key === scope.categoryKey)?.name ?? scope.categoryKey)
  // グループのチェックは配下に連動するため、グループと配下が同時にチェックされる。名称・移動はグループ1件として扱い(配下は並べない)、
  // 件数は葉の数で数える(計画Issue #235 E)
  const topIds = topLevelIds(nodes, checkedIds)
  const count = countCheckedItems(nodes, withDescendants(nodes, topIds))
  // グループは1件として数えるが、何が選ばれているか分かるよう、配下の葉の名前を括弧で添える(計画Issue #315)
  const nameOf = (id: string) => {
    const node = nodes.find((n) => n.id === id)
    if (node === undefined) return ''
    if (node.kind !== 'group') return node.name
    const leafNames = withDescendants(nodes, [id])
      .flatMap((leafId) => {
        const leaf = nodes.find((n) => n.id === leafId)
        return leaf !== undefined && leaf.kind === 'leaf' ? [leaf.name] : []
      })
    return leafNames.length === 0 ? node.name : `${node.name}(${summarizeNames(leafNames)})`
  }
  // 件数が多いと画面からあふれるので、最初の数件と全体の件数だけを出す
  const names = summarizeNames(topIds.map(nameOf))

  const moveTo = (targetId: string) => {
    if (targetId === '') return
    const result = resolveTreeMove(nodes, topIds, { id: targetId, zone: 'inside' })
    if (!result.ok) {
      onMoveRejected(result.reason)
      return
    }
    onMove(result.nodes, { ids: topIds, targetId, zone: 'inside', expandId: result.expandId })
  }

  return (
    <section className="master-panel" aria-label={t('bulk.region')}>
      <h2 className="master-panel__title">{t('bulk.title', { count })}</h2>
      <p className="master-note">{names}</p>

      <section className="master-subsection" aria-label={t('bulk.moveTitle')}>
        <h3 className="master-subsection__title">{t('bulk.moveTitle')}</h3>
        {scope === null ? (
          <p className="master-note">{t('bulk.moveCrossCategory')}</p>
        ) : (
          <div className="master-field">
            <span className="master-field__label">{t('bulk.moveDestination')}</span>
            <GroupNodeSelect
              label={t('bulk.moveDestination')}
              nodes={nodes}
              categoryKey={scope.categoryKey}
              excludedIds={scope.excludedIds}
              topId={`${CATEGORY_ID_PREFIX}${scope.categoryKey}`}
              topLabel={`${categoryName}の最上位`}
              value=""
              placeholder={t('bulk.choose')}
              disabled={busy}
              onChange={moveTo}
            />
          </div>
        )}
      </section>

      {children}

      <div className="master-actions master-actions--divided">
        <button type="button" className="master-btn" onClick={onClear}>
          {t('bulk.clear')}
        </button>
      </div>
    </section>
  )
}
