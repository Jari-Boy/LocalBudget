import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildCategoryTrend, type BreakdownDimension } from '../../domain/analysis/buildExpenseBreakdown'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { Chart } from '../common/chart/Chart'
import { CHART_NONE_COLOR, CHART_OTHER_COLOR, CHART_SERIES_COLORS, colorForSeries } from '../common/chart/chartPalette'
import type { AnalysisData } from './analysisData'
import { compactYen, yearMonthLabel, yen } from './analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from './AnalysisLineList'
import { memberNameResolver } from './memberNameResolver'
import { breakdownMasters, breakdownSelection } from './breakdownDimension'
import { DimensionSwitch } from './DimensionSwitch'
import { PointLinesDialog } from './PointLinesDialog'
import type { LineSide } from './PeriodLinesSwitch'

export interface ExpenseTrendChartProps {
  data: AnalysisData
  /** 横軸の月('YYYY-MM')とラベル(同じ順) */
  months: readonly string[]
  categories: readonly string[]
  axisLabels: readonly string[]
  /** ツールチップ・ダイアログの見出し(年つきの月) */
  headings?: readonly string[]
  monthPeriod: (month: string) => Period
  /** 点の月('YYYY-MM')の比較月。比較が無いときはnull。あれば、点の内訳のダイアログで当期と切り替えて見られる(計画Issue #409) */
  comparisonMonthOf?: (month: string) => string | null
  highlightRange: readonly [number, number]
  filter: FinancialStatementFilter
  onOpenLine: (line: AnalysisLine) => void
}

/**
 * 「費用の推移」(計画Issue #155、#339)。月ごとの費用を、切り口の最上位(グループか実体)で積み上げる。
 * 系列は金額の大きい順に上位(系列色の数)まで、残りは「その他」、未設定は一番上に積む。
 * 返金・取消で月の金額がマイナスの区画は、0の線より下に描く(数値は実際の値)。
 */
export function ExpenseTrendChart({
  data,
  months,
  categories,
  axisLabels,
  headings,
  monthPeriod,
  comparisonMonthOf,
  highlightRange,
  filter,
  onOpenLine,
}: ExpenseTrendChartProps) {
  const { t } = useTranslation('analysis')
  const [dimension, setDimension] = useState<BreakdownDimension>('account')

  const roots = useMemo(
    () =>
      buildCategoryTrend({
        entries: data.entries,
        months,
        filter,
        dimension,
        masters: breakdownMasters(data),
        labels: { none: t(`charts.breakdown.none.${dimension}`), other: t('charts.breakdown.other') },
        maxRoots: CHART_SERIES_COLORS.length,
      }),
    [data, months, filter, dimension, t],
  )
  if (roots.length === 0) return null

  const series = roots.map((node, i) => ({
    key: node.key,
    name: node.name,
    color: node.kind === 'none' ? CHART_NONE_COLOR : node.kind === 'other' ? CHART_OTHER_COLOR : colorForSeries(i),
    values: node.amounts,
  }))

  /** 比較月の区画は、その月の金額が0でない系列(上位の系列のまま)ではなく、当期に出る系列すべてについて、比較月の仕訳行を出す */
  const sectionsOf = (index: number, side: LineSide = 'current'): AnalysisLineSection[] => {
    const month = side === 'compare' ? (comparisonMonthOf?.(months[index]) ?? months[index]) : months[index]
    return roots
      .filter((node) => (side === 'compare' ? true : node.amounts[index] !== 0))
      .map((node) => ({
        key: node.key,
        name: node.name,
        lines: listPeriodLines(data.entries, data.accounts, monthPeriod(month), filter, breakdownSelection(dimension, node.entityIds)),
      }))
      .filter((section) => side === 'current' || section.lines.length > 0)
  }
  const pointDialogOf = (index: number, onClose: () => void) => {
    const compareMonth = comparisonMonthOf?.(months[index]) ?? null
    return (
      <PointLinesDialog
        heading={headings?.[index] ?? categories[index]}
        compareHeading={compareMonth === null ? null : yearMonthLabel(t, compareMonth)}
        renderBody={(side) => <AnalysisLineSections sections={sectionsOf(index, side)} onOpenLine={onOpenLine} memberNameOf={memberNameResolver(data.members)} subtotalFooter />}
        onClose={onClose}
      />
    )
  }

  return (
    <Chart
      type="stacked"
      title={t('charts.stack.title')}
      toolbar={<DimensionSwitch value={dimension} onChange={setDimension} />}
      categories={categories}
      axisLabels={axisLabels}
      headings={headings}
      series={series}
      formatValue={yen}
      formatAxis={compactYen}
      summary={t('charts.stack.summary')}
      highlightRange={highlightRange}
      renderTooltipExtra={(i) => <AnalysisLineSections sections={sectionsOf(i)} limit={TOOLTIP_LINE_COUNT} />}
      renderDetailDialog={(i, onClose) => pointDialogOf(i, onClose)}
      showTable={false}
    />
  )
}
