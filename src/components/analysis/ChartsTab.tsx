import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  comparisonMonthOf,
  periodOfMonth,
  resolveTrendWindowMonths,
  type AnalysisComparisonBasis,
  type AnalysisComparisonMode,
} from '../../domain/analysis/analysisPeriod'
import { buildMonthlySummaries } from '../../domain/analysis/buildMonthlySummaries'
import { listEquityChangeLines, listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { generateFilteredBalanceSheet } from '../../domain/financial-statement/generateFilteredBalanceSheet'
import { generateFilteredProfitAndLoss } from '../../domain/financial-statement/generateFilteredProfitAndLoss'
import { Chart } from '../common/chart/Chart'
import type { AnalysisData } from './analysisData'
import { compactYen, percent, signedYen, trendAxisLabels, yearMonthLabel, yen } from './analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from './AnalysisLineList'
import { memberNameResolver } from './memberNameResolver'
import { PointLinesDialog } from './PointLinesDialog'
import type { LineSide } from './PeriodLinesSwitch'
import { ExpenseBreakdown } from './ExpenseBreakdown'
import { ExpenseTrendChart } from './ExpenseTrendChart'
import { MonthlyTable } from './MonthlyTable'

/** 比較の名前の文言キー(charts.compare.*)。基準が月なら前月比・前年同月比、年なら前年比、期間を指定したときは前期比・前年同期比 */
function compareNameKey(basis: AnalysisComparisonBasis, mode: AnalysisComparisonMode): string {
  if (basis === 'month') return mode === 'previousYear' ? 'previousYearMonth' : 'previousMonth'
  if (basis === 'year') return 'previousYearOnly'
  return mode === 'previousYear' ? 'previousYear' : 'previousPeriod'
}

export interface ChartsTabProps {
  data: AnalysisData
  period: Period
  comparisonPeriod: Period | null
  comparisonMode: AnalysisComparisonMode
  /** 比較の基準(月・年・期間を指定)。比較の名前(前月比・前年比・前期比など)を決める。省略時は期間を指定したときと同じ */
  comparisonBasis?: AnalysisComparisonBasis
  filter: FinancialStatementFilter
  /** 期間の見出し(例: 「2026年7月」) */
  periodLabel: string
  /** 比較期の見出し(比較が無いときは空)。費用の内訳のダイアログの「当期｜比較期」の切替に出す(計画Issue #409) */
  comparisonLabel?: string
  /** 内訳のダイアログの行を押したとき(仕訳の詳細を出す) */
  onOpenLine: (line: AnalysisLine) => void
}

/** 横軸のラベル。最初の月と1月は年も添える(例: 「25年12月」)。 */
function axisLabel(month: string, index: number): string {
  const monthNumber = Number(month.slice(5, 7))
  return monthNumber === 1 || index === 0 ? `${month.slice(2, 4)}年${monthNumber}月` : `${monthNumber}月`
}

/**
 * 「グラフ分析」タブ(計画Issue #155)。主要な数字(収益・費用・収支・貯蓄率・期末の純資産)、
 * 月次の収益と費用、純資産の推移、費用の内訳、費用の推移、月次の推移の表を出す。
 * 推移のグラフは、期間が12か月未満でも直近12か月を出し、選んだ期間を帯で示す。グラフにカーソルを
 * 合わせると対象の仕訳行を金額順に上位5行出し、クリックで全行をダイアログに出す(合計はグラフの金額と
 * 一致)。ダイアログの行を押すと、仕訳の詳細を出す。
 */
export function ChartsTab({
  data,
  period,
  comparisonPeriod,
  comparisonMode,
  comparisonBasis = 'custom',
  filter,
  periodLabel,
  comparisonLabel = '',
  onOpenLine,
}: ChartsTabProps) {
  const { t } = useTranslation('analysis')
  const { entries, accounts } = data

  const windowMonths = useMemo(() => resolveTrendWindowMonths(period), [period])
  const summaries = useMemo(
    () => buildMonthlySummaries(entries, accounts, windowMonths, filter),
    [entries, accounts, windowMonths, filter],
  )
  const categories = windowMonths.map(axisLabel)
  const axisLabels = trendAxisLabels(windowMonths)
  const headings = windowMonths.map((month) => yearMonthLabel(t, month))
  const rangeStart = Math.max(windowMonths.indexOf(period.from.slice(0, 7)), 0)
  const rangeEnd = Math.max(windowMonths.indexOf(period.to.slice(0, 7)), rangeStart)

  const current = useMemo(() => {
    const pl = generateFilteredProfitAndLoss(entries, accounts, period.from, period.to, filter)
    const equity = generateFilteredBalanceSheet(entries, accounts, period.to, filter).totalEquity
    return { pl, equity }
  }, [entries, accounts, period, filter])
  const compare = useMemo(() => {
    if (!comparisonPeriod) return null
    return {
      pl: generateFilteredProfitAndLoss(entries, accounts, comparisonPeriod.from, comparisonPeriod.to, filter),
      equity: generateFilteredBalanceSheet(entries, accounts, comparisonPeriod.to, filter).totalEquity,
    }
  }, [entries, accounts, comparisonPeriod, filter])

  const { pl } = current
  const compareName = t(`charts.compare.${compareNameKey(comparisonBasis, comparisonMode)}`)
  const delta = (now: number, before: number | undefined) => {
    if (comparisonMode === 'none') return ' '
    if (before === undefined) return t('charts.compare.none')
    return `${compareName} ${signedYen(now - before)}`
  }
  const kpis = [
    { key: 'revenue', label: t('charts.kpi.revenue'), value: yen(pl.totalRevenue), delta: delta(pl.totalRevenue, compare?.pl.totalRevenue) },
    { key: 'expense', label: t('charts.kpi.expense'), value: yen(pl.totalExpense), delta: delta(pl.totalExpense, compare?.pl.totalExpense) },
    { key: 'net', label: t('charts.kpi.net'), value: signedYen(pl.netIncome), delta: delta(pl.netIncome, compare?.pl.netIncome) },
    {
      key: 'rate',
      label: t('charts.kpi.savingsRate'),
      value: pl.totalRevenue ? percent(Math.round((pl.netIncome / pl.totalRevenue) * 100)) : '-',
      delta: t('charts.kpi.savingsRateNote'),
    },
    { key: 'equity', label: t('charts.kpi.equity'), value: yen(current.equity), delta: delta(current.equity, compare?.equity) },
  ]

  // ---- 内訳の仕訳行(ホバー・クリックのときだけ計算する) ----
  // 点の比較月(比較が無ければnull)。点の内訳のダイアログで、当期と比較月を切り替えて見る(計画Issue #409)
  const compareMonthOf = (index: number) => comparisonMonthOf(windowMonths[index], comparisonMode, comparisonBasis)
  const monthOfSide = (index: number, side: LineSide) => (side === 'compare' ? (compareMonthOf(index) ?? windowMonths[index]) : windowMonths[index])
  const flowSections = (index: number, side: LineSide = 'current'): AnalysisLineSection[] => {
    const month = periodOfMonth(monthOfSide(index, side))
    return [
      { key: 'revenue', name: t('charts.flow.revenue'), lines: listPeriodLines(entries, accounts, month, filter, { categories: ['revenue'] }) },
      { key: 'expense', name: t('charts.flow.expense'), lines: listPeriodLines(entries, accounts, month, filter, { categories: ['expense'] }) },
    ]
  }
  const equitySections = (index: number, side: LineSide = 'current'): AnalysisLineSection[] => [
    {
      key: 'equity',
      name: t('charts.equityTrend.change'),
      signed: true,
      lines: listEquityChangeLines(entries, accounts, periodOfMonth(monthOfSide(index, side)), filter),
    },
  ]

  const tooltipOf = (sections: AnalysisLineSection[]) => <AnalysisLineSections sections={sections} limit={TOOLTIP_LINE_COUNT} />
  const detailOf = (sections: AnalysisLineSection[]) => <AnalysisLineSections sections={sections} onOpenLine={onOpenLine} memberNameOf={memberNameResolver(data.members)} subtotalFooter />
  /** 月の点の内訳のダイアログ(当期｜比較月の切替つき)。側ごとの区画は sectionsOf が作る */
  const pointDialogOf = (index: number, onClose: () => void, sectionsOf: (index: number, side: LineSide) => AnalysisLineSection[]) => {
    const compareMonth = compareMonthOf(index)
    return (
      <PointLinesDialog
        heading={headings[index]}
        compareHeading={compareMonth === null ? null : yearMonthLabel(t, compareMonth)}
        renderBody={(side) => detailOf(sectionsOf(index, side))}
        onClose={onClose}
      />
    )
  }
  const highlight = [rangeStart, rangeEnd] as const

  return (
    <div className="analysis__charts">
      <div className="analysis__kpis">
        {kpis.map((k) => (
          <div key={k.key} className="analysis__kpi">
            <div className="analysis__kpi-label">{k.label}</div>
            <div className="analysis__kpi-value">{k.value}</div>
            <div className="analysis__kpi-delta">{k.delta}</div>
          </div>
        ))}
      </div>

      <div className="analysis__chart-row">
        <Chart
          type="bar"
          title={t('charts.flow.title')}
          categories={categories}
          axisLabels={axisLabels}
          headings={headings}
          series={[
            { key: 'revenue', name: t('charts.flow.revenue'), values: summaries.map((m) => m.revenue) },
            { key: 'expense', name: t('charts.flow.expense'), values: summaries.map((m) => m.expense) },
          ]}
          formatValue={yen}
          formatAxis={compactYen}
          summary={t('charts.flow.summary')}
          highlightRange={highlight}
          renderTooltipExtra={(i) => tooltipOf(flowSections(i))}
          renderDetailDialog={(i, onClose) => pointDialogOf(i, onClose, flowSections)}
          showTable={false}
        />
        <Chart
          type="line"
          title={t('charts.equityTrend.title')}
          categories={categories}
          axisLabels={axisLabels}
          headings={headings}
          series={[{ key: 'equity', name: t('charts.equityTrend.series'), values: summaries.map((m) => m.equity) }]}
          formatValue={yen}
          formatAxis={compactYen}
          summary={t('charts.equityTrend.summary')}
          highlightRange={highlight}
          renderTooltipExtra={(i) => tooltipOf(equitySections(i))}
          renderDetailDialog={(i, onClose) => pointDialogOf(i, onClose, equitySections)}
          showTable={false}
        />
      </div>

      <div className="analysis__chart-row">
        <ExpenseBreakdown
          data={data}
          period={period}
          filter={filter}
          periodLabel={periodLabel}
          comparisonPeriod={comparisonPeriod}
          comparisonLabel={comparisonLabel}
          total={pl.totalExpense}
          onOpenLine={onOpenLine}
        />
        <ExpenseTrendChart
          data={data}
          months={windowMonths}
          categories={categories}
          axisLabels={axisLabels}
          headings={headings}
          monthPeriod={periodOfMonth}
          comparisonMonthOf={(month) => comparisonMonthOf(month, comparisonMode, comparisonBasis)}
          highlightRange={highlight}
          filter={filter}
          onOpenLine={onOpenLine}
        />
      </div>

      <MonthlyTable data={data} filter={filter} summaries={summaries} onOpenLine={onOpenLine} />
    </div>
  )
}
