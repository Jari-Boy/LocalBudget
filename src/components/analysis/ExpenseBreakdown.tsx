import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildExpenseBreakdown,
  type BreakdownDimension,
  type BreakdownNode,
} from '../../domain/analysis/buildExpenseBreakdown'
import { listPeriodLines, type AnalysisLine, type PeriodLineSelection } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { useCursorTooltip } from '../common/chart/useCursorTooltip'
import type { AnalysisData } from './analysisData'
import { yen } from './analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from './AnalysisLineList'

const DIMENSIONS: BreakdownDimension[] = ['account', 'counterparty', 'project', 'settlementBatch']

export interface ExpenseBreakdownProps {
  data: AnalysisData
  period: Period
  filter: FinancialStatementFilter
  /** 期間の見出し(例: 「2026年7月」) */
  periodLabel: string
  /** 期間の費用の合計。割合の分母 */
  total: number
  onOpenLine: (line: AnalysisLine) => void
}

interface VisibleRow {
  node: BreakdownNode
  depth: number
}

/** 木のうち、開いているグループの子まで含めて、上から順に並べた行にする */
function flatten(nodes: readonly BreakdownNode[], expanded: ReadonlySet<string>, depth = 0): VisibleRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.children && expanded.has(node.key) ? flatten(node.children, expanded, depth + 1) : []),
  ])
}

/** 仕訳行を取り出す条件。切り口の実体(未設定=null を含む)で絞る */
function selectionOf(dimension: BreakdownDimension, entityIds: (number | null)[]): PeriodLineSelection {
  switch (dimension) {
    case 'account':
      return { categories: ['expense'], accountIds: entityIds.filter((id): id is number => id !== null) }
    case 'counterparty':
      return { categories: ['expense'], counterpartyIds: entityIds }
    case 'project':
      return { categories: ['expense'], projectIds: entityIds }
    case 'settlementBatch':
      return { categories: ['expense'], settlementBatchIds: entityIds }
  }
}

/**
 * 「費用の内訳」(計画Issue #155、#339)。期間の費用を、切り口(科目・取引先・プロジェクト・精算バッチ)別に
 * 金額の大きい順に並べ、横棒と割合を出す。マスタのグループ階層は、グループの行を押すとその場で下に開く
 * (もう一度押すと閉じる)。最上位は上位7件までで、残りは「その他」の行にまとめ、同じように開くと出る。
 * 棒の長さと割合は、開いても変わらない全体の基準(最上位の最大の金額・費用の合計)で決める。
 * 行にカーソルを合わせると、カーソルの横に仕訳行の上位を出し、末端の行を押すと全行を固定表示する。
 */
export function ExpenseBreakdown({ data, period, filter, periodLabel, total, onOpenLine }: ExpenseBreakdownProps) {
  const { t } = useTranslation('analysis')
  const [dimension, setDimension] = useState<BreakdownDimension>('account')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [hovered, setHovered] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const tooltip = useCursorTooltip(hovered)

  const roots = useMemo(
    () =>
      buildExpenseBreakdown({
        entries: data.entries,
        period,
        filter,
        dimension,
        masters: {
          accounts: data.accounts,
          accountGroups: data.accountGroups.filter((g) => g.category === 'expense'),
          counterparties: data.counterparties,
          counterpartyGroups: data.counterpartyGroups,
          projects: data.projects,
          projectGroups: data.projectGroups,
          settlementBatches: data.settlementBatches,
          settlementBatchGroups: data.settlementBatchGroups,
        },
        labels: { none: t(`charts.breakdown.none.${dimension}`), other: t('charts.breakdown.other') },
      }),
    [data, period, filter, dimension, t],
  )
  const rows = useMemo(() => flatten(roots, expanded), [roots, expanded])
  const maxAmount = roots.reduce((max, node) => Math.max(max, node.amount), 1)

  const sectionOf = (node: BreakdownNode): AnalysisLineSection[] => [
    {
      key: node.key,
      name: node.name,
      lines: listPeriodLines(data.entries, data.accounts, period, filter, selectionOf(dimension, node.entityIds)),
    },
  ]
  const findNode = (key: string | null) => (key === null ? undefined : rows.find((row) => row.node.key === key)?.node)
  const hoveredNode = findNode(hovered)
  const pinnedNode = findNode(pinned)

  const changeDimension = (next: BreakdownDimension) => {
    setDimension(next)
    setExpanded(new Set())
    setHovered(null)
    setPinned(null)
  }
  const toggleExpanded = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <section className="analysis__card" aria-label={t('charts.breakdown.title')}>
      <div className="analysis__card-head">
        <h2 className="analysis__card-title">{t('charts.breakdown.title')}</h2>
        <span className="analysis__card-note">{periodLabel}</span>
      </div>

      <div className="analysis__presets" role="group" aria-label={t('charts.breakdown.dimensionLabel')}>
        {DIMENSIONS.map((key) => (
          <button
            key={key}
            type="button"
            className="analysis__preset"
            aria-pressed={dimension === key}
            onClick={() => changeDimension(key)}
          >
            {t(`charts.breakdown.dimension.${key}`)}
          </button>
        ))}
      </div>

      {rows.length === 0 && <p className="analysis__card-note">{t('charts.breakdown.empty')}</p>}
      {rows.map(({ node, depth }) => {
        const isGroup = node.children !== undefined
        const isOpen = isGroup && expanded.has(node.key)
        const classNames = ['analysis__breakdown-row']
        if (isGroup) classNames.push('analysis__breakdown-row--group')
        if (isGroup && depth > 0) classNames.push('analysis__breakdown-row--nested')
        return (
          <div key={node.key} className="analysis__breakdown-item">
            <button
              type="button"
              className={classNames.join(' ')}
              aria-label={t(isGroup ? 'charts.breakdown.groupLabel' : 'charts.breakdown.label', {
                name: node.name,
                amount: yen(node.amount),
              })}
              aria-expanded={isGroup ? isOpen : undefined}
              aria-pressed={isGroup ? undefined : pinned === node.key}
              onMouseEnter={(event) => {
                tooltip.followMouse(event)
                setHovered(node.key)
              }}
              onMouseMove={tooltip.followMouse}
              onMouseLeave={() => setHovered(null)}
              onFocus={(event) => {
                tooltip.followFocus(event)
                setHovered(node.key)
              }}
              onBlur={() => setHovered(null)}
              onClick={() => (isGroup ? toggleExpanded(node.key) : setPinned((current) => (current === node.key ? null : node.key)))}
            >
              <span className="analysis__name" style={{ paddingLeft: depth * 16 }}>
                {isGroup ? (
                  <span className="analysis__toggle" aria-hidden="true">
                    {isOpen ? '▾' : '▸'}
                  </span>
                ) : (
                  <span className="analysis__toggle-spacer" aria-hidden="true" />
                )}
                <span data-testid="analysis-breakdown-name">{node.name}</span>
              </span>
              <span className="analysis__breakdown-track">
                <span className="analysis__breakdown-bar" style={{ width: `${Math.min((node.amount / maxAmount) * 100, 100)}%` }} />
              </span>
              <span className="analysis__num">{yen(node.amount)}</span>
              <span className="analysis__num analysis__num--muted">{total > 0 ? Math.round((node.amount / total) * 100) : 0}%</span>
            </button>
          </div>
        )
      })}
      {rows.length > 0 && (
        <p className="analysis__card-note">{t('charts.breakdown.note', { total: yen(total) })}</p>
      )}

      {hoveredNode && (
        <div role="tooltip" className="analysis__breakdown-tip" ref={tooltip.ref} style={tooltip.style}>
          <AnalysisLineSections sections={sectionOf(hoveredNode)} limit={TOOLTIP_LINE_COUNT} />
        </div>
      )}
      {pinnedNode && (
        <div className="analysis__pinned">
          <div className="analysis__pinned-head">
            <span className="analysis__pinned-title">
              {t('charts.lines.titleWithCount', {
                title: `${periodLabel} ${pinnedNode.name}`,
                count: sectionOf(pinnedNode)[0].lines.length,
              })}
            </span>
            <button type="button" className="analysis__close" aria-label={t('charts.lines.close')} onClick={() => setPinned(null)}>
              ×
            </button>
          </div>
          <AnalysisLineSections sections={sectionOf(pinnedNode)} onOpenLine={onOpenLine} />
        </div>
      )}
    </section>
  )
}
