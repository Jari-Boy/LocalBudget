import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildExpenseBreakdown,
  type BreakdownDimension,
  type BreakdownNode,
} from '../../domain/analysis/buildExpenseBreakdown'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { useCursorTooltip } from '../common/chart/useCursorTooltip'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import { PeriodLinesSwitch, type LineSide } from './PeriodLinesSwitch'
import type { AnalysisData } from './analysisData'
import { percent, yen } from './analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from './AnalysisLineList'
import { memberNameResolver } from './memberNameResolver'
import { breakdownMasters, breakdownSelection } from './breakdownDimension'
import { flattenVisible, useExpandedKeys } from './breakdownTree'
import { DimensionSwitch } from './DimensionSwitch'
import { useTreeContextMenu } from './useTreeContextMenu'

export interface ExpenseBreakdownProps {
  data: AnalysisData
  period: Period
  filter: FinancialStatementFilter
  /** 期間の見出し(例: 「2026年7月」) */
  periodLabel: string
  /** 比較期(比較が無いときはnull)。あれば、仕訳行のダイアログで当期と切り替えて見られる(計画Issue #409) */
  comparisonPeriod: Period | null
  comparisonLabel: string
  /** 期間の費用の合計。割合の分母 */
  total: number
  onOpenLine: (line: AnalysisLine) => void
}

/** 木の全体で一番大きい金額(棒の長さの基準)。正の金額が無ければ1 */
function largestAmount(nodes: readonly BreakdownNode[]): number {
  return nodes.reduce((max, node) => Math.max(max, node.amount, node.children ? largestAmount(node.children) : 0), 1)
}

/**
 * 「費用の内訳」(計画Issue #155、#339)。期間の費用を、切り口(科目・取引先・プロジェクト・精算バッチ)別に
 * 金額の大きい順に並べ、横棒と割合を出す。マスタのグループ階層は、グループの行を押すとその場で下に開く
 * (もう一度押すと閉じる)。最上位は上位7件までで、残りは「その他」の行にまとめ、同じように開くと出る。
 * 棒の長さと割合は、開いても変わらない全体の基準(棒は木の中の最大の金額、割合は費用の合計)で決める。
 * 費用の合計が0以下の期間は、割合を出さない(「—」)。
 * 返金でマイナスになった行は、棒を描かず金額と割合を出す。
 * グループの行を右クリックすると、マスタと同じ「すべて展開・折りたたむ」のメニューを出す(計画Issue #339)。
 * 行にカーソルを合わせると、カーソルの横に仕訳行の上位を出し、末端の行を押すと全行をダイアログに出し、行を押すと仕訳の詳細を出す。
 */
export function ExpenseBreakdown({ data, period, filter, periodLabel, comparisonPeriod, comparisonLabel, total, onOpenLine }: ExpenseBreakdownProps) {
  const { t } = useTranslation('analysis')
  const [dimension, setDimension] = useState<BreakdownDimension>('account')
  const { expanded, toggle: toggleExpanded, collapseAll, setOpen } = useExpandedKeys()
  const [hovered, setHovered] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  /** 仕訳行のダイアログで見ている期間。ダイアログを閉じる・切り口を変えると当期に戻す */
  const [lineSide, setLineSide] = useState<LineSide>('current')
  const tooltip = useCursorTooltip(hovered)

  const roots = useMemo(
    () =>
      buildExpenseBreakdown({
        entries: data.entries,
        period,
        filter,
        dimension,
        masters: breakdownMasters(data),
        labels: { none: t(`charts.breakdown.none.${dimension}`), other: t('charts.breakdown.other') },
      }),
    [data, period, filter, dimension, t],
  )
  const rows = useMemo(() => flattenVisible(roots, expanded), [roots, expanded])
  const { handlers: menuHandlers, menuElement } = useTreeContextMenu({ roots, setOpen })
  // 返金があると子がグループより大きくなりうるので、棒の基準は木の全体の最大にする(開いても変わらない)
  const maxAmount = largestAmount(roots)
  const hasGroup = rows.some(({ node }) => node.children !== undefined)

  const sectionOf = (node: BreakdownNode, linePeriod: Period = period): AnalysisLineSection[] => [
    {
      key: node.key,
      name: node.name,
      lines: listPeriodLines(data.entries, data.accounts, linePeriod, filter, breakdownSelection(dimension, node.entityIds)),
    },
  ]
  const findNode = (key: string | null) => (key === null ? undefined : rows.find((row) => row.node.key === key)?.node)
  const hoveredNode = findNode(hovered)
  const pinnedNode = findNode(pinned)
  // ダイアログに出す期間。比較が無いときは、見ていた側にかかわらず当期
  const showingCompare = comparisonPeriod !== null && lineSide === 'compare'
  const dialogSections = pinnedNode ? sectionOf(pinnedNode, showingCompare ? comparisonPeriod : period) : []

  // ツールチップはカーソルを追って何度も描き直すので、中身は対象が変わったときだけ作る
  const tooltipContent = useMemo(
    () => hoveredNode && <AnalysisLineSections sections={sectionOf(hoveredNode)} limit={TOOLTIP_LINE_COUNT} />,
    // sectionOf は data・period・filter・dimension から決まる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hoveredNode, data, period, filter, dimension],
  )

  const changeDimension = (next: BreakdownDimension) => {
    setDimension(next)
    collapseAll()
    setHovered(null)
    setPinned(null)
  }

  return (
    <section className="analysis__card" aria-label={t('charts.breakdown.title')}>
      <div className="analysis__card-head">
        <h2 className="analysis__card-title">{t('charts.breakdown.title')}</h2>
        <span className="analysis__card-note">{periodLabel}</span>
      </div>

      <DimensionSwitch value={dimension} onChange={changeDimension} />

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
                if (tooltip.followFocus(event)) setHovered(node.key)
              }}
              onBlur={() => setHovered(null)}
              {...(isGroup ? menuHandlers(node) : {})}
              onClick={() => {
                if (isGroup) {
                  toggleExpanded(node.key)
                  return
                }
                setHovered(null)
                setLineSide('current')
                setPinned(node.key)
              }}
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
                {/* 返金でマイナスの行は、棒を描かない */}
                <span
                  className="analysis__breakdown-bar"
                  style={{
                    width: `${Math.min(Math.max(node.amount / maxAmount, 0) * 100, 100)}%`,
                    minWidth: node.amount > 0 ? undefined : 0,
                  }}
                />
              </span>
              <span className="analysis__num">{yen(node.amount)}</span>
              <span className="analysis__num analysis__num--muted">{total > 0 ? percent(Math.round((node.amount / total) * 100)) : '—'}</span>
            </button>
          </div>
        )
      })}
      {rows.length > 0 && (
        <p className="analysis__card-note">
          {hasGroup && t('charts.breakdown.noteExpand')}
          {t('charts.breakdown.note', { total: yen(total) })}
        </p>
      )}

      {menuElement}
      {hoveredNode && (
        <div role="tooltip" className="analysis__breakdown-tip" ref={tooltip.ref} style={tooltip.style}>
          {tooltipContent}
        </div>
      )}
      {pinnedNode && (
        <ModalDialog
          title={t('charts.lines.titleWithCount', {
            title: `${showingCompare ? comparisonLabel : periodLabel} ${pinnedNode.name}`,
            count: dialogSections[0].lines.length,
          })}
          width="wide"
          onClose={() => setPinned(null)}
        >
          {comparisonPeriod && (
            <PeriodLinesSwitch currentLabel={periodLabel} compareLabel={comparisonLabel} value={lineSide} onChange={setLineSide} />
          )}
          <AnalysisLineSections sections={dialogSections} onOpenLine={onOpenLine} memberNameOf={memberNameResolver(data.members)} compactTitle />
        </ModalDialog>
      )}
    </section>
  )
}
