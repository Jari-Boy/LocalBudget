import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  listMonthsOfPeriod,
  periodOfMonth,
  resolveTrendWindowMonths,
  resolveUnitPeriod,
  type AnalysisAnchor,
  type AnalysisPeriodUnit,
} from '../../domain/analysis/analysisPeriod'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { buildBudgetRows } from '../../domain/budget/buildBudgetRows'
import { summarizeBudgetPeriod } from '../../domain/budget/summarizeBudgetPeriod'
import { summarizeBudgetProgress } from '../../domain/budget/summarizeBudgetProgress'
import type { AnalysisData } from '../analysis/analysisData'
import { compactYen, percent, signedYen, trendAxisLabels, yen } from '../analysis/analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from '../analysis/AnalysisLineList'
import { memberNameResolver } from '../analysis/memberNameResolver'
import { Chart } from '../common/chart/Chart'
import { CHART_OTHER_COLOR, colorForSeries } from '../common/chart/chartPalette'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import { monthLabel, monthOfAnchor, monthOfDate } from './budgetMonth'

export interface BudgetComparisonTabProps {
  data: AnalysisData
  /** 単位(月・年)と基準の年月。予算画面の共通の期間バーで選ぶ */
  unit: AnalysisPeriodUnit
  anchor: AnalysisAnchor
  /** 仕訳の詳細の「この仕訳を編集」。押すと詳細を閉じて、その仕訳の編集を頼む(編集ダイアログは画面が持つ、計画Issue #382)。省略時はボタンを出さない */
  onEditEntry?: (entryId: number) => void
  /** 仕訳の詳細の「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
}

/** 表の1科目ぶんの値。グループの行は配下の合計 */
interface ComparisonValues {
  /** 期間の予算(予算のある月の合計)。未設定ならnull */
  budget: number | null
  actual: number
  /** 予算のある月の数(科目の行だけ使う) */
  monthsWithBudget: number
}

const mergeValues = (values: readonly ComparisonValues[]): ComparisonValues => ({
  budget: values.some((v) => v.budget !== null) ? values.reduce((sum, v) => sum + (v.budget ?? 0), 0) : null,
  actual: values.reduce((sum, v) => sum + v.actual, 0),
  monthsWithBudget: 0,
})

const axisLabel = (month: string, index: number) =>
  Number(month.slice(5, 7)) === 1 || index === 0 ? `${month.slice(2, 4)}年${Number(month.slice(5, 7))}月` : `${Number(month.slice(5, 7))}月`

/**
 * 予算画面の「予実比較」タブ(計画Issue #339 フェーズC。旧分析画面の予算タブの比較部分)。共通の期間バーで選んだ単位(月|年)と
 * 期間について、予算と実績を、費用の科目をマスタのグループで階層表示して比べる(読み取り専用。予算の入力は「予算設定」)。
 * 世帯メンバー等の絞り込みと比較は無い(予算には適用しない、docs/domain/budgets.md 1.4)。
 * 年(複数月)は、月ごとに「その科目に予算がある月」の予算と実績を足し合わせて比べ(summarizeBudgetPeriod)、
 * 予算の無い月の実績は「予算のない費用」に入れる。超過は色だけでなく文字(「✕ 超過」)でも示す。
 * 科目名・グラフの内訳の行は、仕訳行のダイアログ→仕訳の詳細を開く(仕訳一覧へは移動しない)。
 */
export function BudgetComparisonTab({ data, unit, anchor, onEditEntry, onOpenJournalEntry }: BudgetComparisonTabProps) {
  const { t } = useTranslation('budget')
  const { t: tAnalysis } = useTranslation('analysis')

  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  /** 科目の仕訳行のダイアログを開いている科目 */
  const [openAccountId, setOpenAccountId] = useState<number | null>(null)
  /** グラフ・科目の仕訳行から開く、仕訳の詳細(仕訳id) */
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)

  const period = useMemo(() => resolveUnitPeriod(unit, anchor), [unit, anchor])
  const months = useMemo(() => listMonthsOfPeriod(period), [period])
  const summary = useMemo(() => summarizeBudgetPeriod(data.budgets, data.accounts, data.entries, months), [data, months])

  const valuesByAccount = useMemo(
    () =>
      new Map<number, ComparisonValues>(
        summary.rows.map((row) => [row.accountId, { budget: row.budget, actual: row.actual, monthsWithBudget: row.monthsWithBudget }]),
      ),
    [summary],
  )
  const rows = useMemo(
    () =>
      buildBudgetRows({
        accounts: data.accounts,
        accountGroups: data.accountGroups,
        valuesByAccount,
        merge: mergeValues,
        collapsedGroupIds: collapsed,
      }),
    [data, valuesByAccount, collapsed],
  )

  // ---- 予算と実績の推移 ----
  const windowMonths = useMemo(() => resolveTrendWindowMonths(period), [period])
  const monthlySummaries = useMemo(
    () => windowMonths.map((m) => summarizeBudgetProgress(data.budgets, data.accounts, data.entries, m)),
    [windowMonths, data],
  )

  const periodLabel = unit === 'year' ? `${anchor.year}年` : monthLabel(monthOfAnchor(anchor))
  const lastMonth = months[months.length - 1]

  const toggleGroup = (groupId: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })

  // ---- 主要な数字 ----
  const { totals } = summary
  const accountNameById = new Map(data.accounts.map((a) => [a.id, a.name]))
  const unbudgetedNames = summary.rows
    .filter((r) => r.unbudgetedActual !== 0)
    .sort((a, b) => b.unbudgetedActual - a.unbudgetedActual)
    .slice(0, 2)
    .map((r) => accountNameById.get(r.accountId) ?? '')
  const kpis = [
    {
      key: 'budget',
      label: t('comparison.kpi.budget'),
      value: yen(totals.budget),
      note:
        unit === 'year'
          ? t('comparison.kpi.budgetNoteYear', { period: periodLabel, count: summary.monthsWithBudget, total: summary.monthsInPeriod })
          : periodLabel,
    },
    {
      key: 'actual',
      label: t('comparison.kpi.actual'),
      value: yen(totals.budgetedActual),
      note: totals.budget ? t('comparison.kpi.consumed', { percent: percent(Math.round((totals.budgetedActual / totals.budget) * 100)) }) : t('comparison.kpi.notSet'),
    },
    {
      key: 'remaining',
      label: t('comparison.kpi.remaining'),
      value: signedYen(totals.remaining),
      note: totals.remaining < 0 ? t('comparison.kpi.over') : t('comparison.kpi.within'),
    },
    {
      key: 'unbudgeted',
      label: t('comparison.kpi.unbudgeted'),
      value: yen(totals.unbudgetedActual),
      note: unbudgetedNames.length > 0 ? t('comparison.kpi.unbudgetedNote', { names: unbudgetedNames.join('・') }) : ' ',
    },
  ]

  const meterOf = (budget: number | null, actual: number) => {
    if (budget === null) return { pct: 0, status: t('comparison.status.unset'), over: false, unset: true, remaining: null as number | null }
    const ratio = budget ? actual / budget : actual > 0 ? 2 : 0
    const over = actual > budget
    return {
      pct: Math.min(Math.max(ratio, 0) * 100, 100),
      status: over ? t('comparison.status.over') : `${Math.round(Math.max(ratio, 0) * 100)}%`,
      over,
      unset: false,
      remaining: budget - actual,
    }
  }

  // ---- グラフ・科目の仕訳行 ----
  const budgetedLines = (index: number): AnalysisLineSection[] => {
    const month = windowMonths[index]
    const accountIds = monthlySummaries[index].rows.filter((r) => r.budget !== null).map((r) => r.accountId)
    return [
      {
        key: 'actual',
        name: t('comparison.chart.actualOfBudgeted'),
        lines: listPeriodLines(data.entries, data.accounts, periodOfMonth(month), {}, { accountIds }),
      },
    ]
  }
  const rangeStart = Math.max(windowMonths.indexOf(months[0]), 0)
  const rangeEnd = Math.max(windowMonths.indexOf(lastMonth), rangeStart)

  /** 内訳・科目の仕訳行を押したら、仕訳一覧へは移動せず、仕訳の詳細をダイアログで出す */
  const openLine = (line: AnalysisLine) => setDetailEntryId(line.entryId)
  const detailEntry = data.entries.find((entry) => entry.id === detailEntryId)

  const openAccount = data.accounts.find((a) => a.id === openAccountId)
  const openAccountHasBudget = openAccount !== undefined && (valuesByAccount.get(openAccount.id)?.budget ?? null) !== null
  // 予算のある科目は、科目の行の実績と合うよう、予算のある月の仕訳行だけを出す
  const budgetMonths = new Set(data.budgets.filter((b) => b.accountId === openAccountId).map((b) => b.yearMonth))
  const openLines = openAccount
    ? listPeriodLines(data.entries, data.accounts, period, {}, { accountIds: [openAccount.id] }).filter(
        (line) => !openAccountHasBudget || budgetMonths.has(monthOfDate(line.date)),
      )
    : []

  return (
    <div className="budget__tab">
      <p className="budget__note">{t(unit === 'year' ? 'comparison.noteYear' : 'comparison.noteMonth', { period: periodLabel })}</p>

      <div className="analysis__kpis">
        {kpis.map((k) => (
          <div key={k.key} className="analysis__kpi">
            <div className="analysis__kpi-label">{k.label}</div>
            <div className="analysis__kpi-value">{k.value}</div>
            <div className="analysis__kpi-delta">{k.note}</div>
          </div>
        ))}
      </div>

      <section className="analysis__card" aria-label={t('comparison.tableLabel')}>
        <h2 className="analysis__card-title">{t('comparison.sectionTitle', { period: periodLabel })}</h2>
        {/* 見出しは、本物の表と、ページのスクロールで固定する複製(StickyHeaderTable)で同じものを使う。固定するのは、上部に固定したタブの行の下(計画Issue #339 フェーズC) */}
        <StickyHeaderTable
          frameClassName="analysis__table-scroll"
          tableClassName="analysis__table"
          floatingClassName="floating-table-header--bare budget__floating-header"
          head={
            <thead>
              <tr>
                <th>{t('comparison.columns.account')}</th>
                {unit === 'year' && <th className="analysis__num">{t('comparison.columns.monthsWithBudget')}</th>}
                <th className="analysis__num">{t('comparison.columns.budget')}</th>
                <th className="analysis__num">{t('comparison.columns.actual')}</th>
                <th className="analysis__num">{t('comparison.columns.remaining')}</th>
                <th className="budget__col-meter">{t('comparison.columns.consumed')}</th>
              </tr>
            </thead>
          }
        >
            <tbody>
              {rows.map((r) => {
                const meter = meterOf(r.values.budget, r.values.actual)
                return (
                  <tr
                    key={r.key}
                    className={r.kind === 'group' ? (r.depth > 0 ? 'analysis__row--group analysis__row--nested' : 'analysis__row--group') : undefined}
                  >
                    <td className={r.kind === 'group' ? 'analysis__cell--group' : undefined}>
                      <div className="analysis__name" style={{ paddingLeft: r.depth * 16 }}>
                        {r.kind === 'group' ? (
                          <>
                            <button
                              type="button"
                              className="analysis__toggle"
                              aria-expanded={!r.isCollapsed}
                              aria-label={t('toggleGroup', { name: r.name })}
                              onClick={() => toggleGroup(r.groupId!)}
                            >
                              {r.isCollapsed ? '▸' : '▾'}
                            </button>
                            <span>{r.name}</span>
                          </>
                        ) : (
                          <>
                            {/* 三角印の無い行も同じ幅を空けて、子の名前が親の名前より深くなるようにする */}
                            <span className="analysis__toggle-spacer" aria-hidden="true" />
                            <button type="button" className="analysis__link" onClick={() => setOpenAccountId(r.accountId!)}>
                              {r.name}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                    {unit === 'year' && (
                      <td className="analysis__num analysis__num--muted">
                        {r.kind === 'account' ? t('comparison.monthsOf', { count: r.values.monthsWithBudget, total: summary.monthsInPeriod }) : ''}
                      </td>
                    )}
                    <td className="analysis__num">{r.values.budget === null ? '-' : yen(r.values.budget)}</td>
                    <td className="analysis__num">{yen(r.values.actual)}</td>
                    <td className="analysis__num">{meter.remaining === null ? '-' : signedYen(meter.remaining)}</td>
                    <td>
                      <div className="budget__meter">
                        <div
                          className={
                            meter.over ? 'budget__meter-track budget__meter-track--over' : meter.unset ? 'budget__meter-track budget__meter-track--unset' : 'budget__meter-track'
                          }
                        >
                          <div className={meter.over ? 'budget__meter-fill budget__meter-fill--over' : 'budget__meter-fill'} style={{ width: `${meter.pct}%` }} />
                        </div>
                        <span className={meter.over ? 'budget__meter-status budget__meter-status--over' : 'budget__meter-status'}>{meter.status}</span>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
        </StickyHeaderTable>
      </section>

      <div className="analysis__chart-row">
        <Chart
          type="bar"
          title={t('comparison.chart.title')}
          categories={windowMonths.map(axisLabel)}
          axisLabels={trendAxisLabels(windowMonths)}
          headings={windowMonths.map(monthLabel)}
          series={[
            { key: 'budget', name: t('comparison.chart.budget'), color: CHART_OTHER_COLOR, values: monthlySummaries.map((s) => s.totals.budget) },
            { key: 'actual', name: t('comparison.chart.actual'), color: colorForSeries(0), values: monthlySummaries.map((s) => s.totals.budgetedActual) },
          ]}
          formatValue={yen}
          formatAxis={compactYen}
          summary={t('comparison.chart.summary')}
          highlightRange={[rangeStart, rangeEnd]}
          renderTooltipExtra={(i) => <AnalysisLineSections sections={budgetedLines(i)} limit={TOOLTIP_LINE_COUNT} />}
          renderDetail={(i) => <AnalysisLineSections sections={budgetedLines(i)} onOpenLine={openLine} memberNameOf={memberNameResolver(data.members)} />}
        />
      </div>

      {openAccount && (
        <ModalDialog
          title={tAnalysis('charts.lines.titleWithCount', { title: `${periodLabel} ${openAccount.name}`, count: openLines.length })}
          width="wide"
          onClose={() => setOpenAccountId(null)}
        >
          <AnalysisLineSections sections={[{ key: String(openAccount.id), name: openAccount.name, lines: openLines }]} onOpenLine={openLine} memberNameOf={memberNameResolver(data.members)} />
        </ModalDialog>
      )}

      {/* 内訳・科目のダイアログより後ろに置き、その上に重ねる */}
      {detailEntry && (
        <EntryDetailDialog
          entry={detailEntry}
          accounts={data.accounts}
          members={data.members}
          counterparties={data.counterparties}
          batches={data.settlementBatches}
          projects={data.projects}
          onClose={() => setDetailEntryId(null)}
          onNavigate={onOpenJournalEntry}
          onEdit={
            onEditEntry &&
            ((entryId) => {
              setDetailEntryId(null)
              onEditEntry(entryId)
            })
          }
        />
      )}
    </div>
  )
}
