import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  listMonthsOfPeriod,
  periodOfMonth,
  resolveTrendWindowMonths,
  resolveUnitPeriod,
  shiftUnitAnchor,
  type AnalysisAnchor,
  type AnalysisPeriodUnit,
} from '../../domain/analysis/analysisPeriod'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { buildBudgetRows } from '../../domain/budget/buildBudgetRows'
import { summarizeBudgetPeriod } from '../../domain/budget/summarizeBudgetPeriod'
import { summarizeBudgetProgress } from '../../domain/budget/summarizeBudgetProgress'
import { loadAnalysisData, type AnalysisData, type AnalysisRepositories } from '../analysis/analysisData'
import { compactYen, percent, signedYen, trendAxisLabels, yen } from '../analysis/analysisFormat'
import { AnalysisLineSections, TOOLTIP_LINE_COUNT, type AnalysisLineSection } from '../analysis/AnalysisLineList'
import { Chart } from '../common/chart/Chart'
import { CHART_OTHER_COLOR, colorForSeries } from '../common/chart/chartPalette'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import { PeriodNavigator, PeriodUnitSwitch } from '../common/period-navigator/PeriodNavigator'
import { anchorOfMonth, listMonthRange, localToday, monthLabel, monthOfAnchor, monthOfDate } from './budgetMonth'
import '../analysis/AnalysisScreen.css'
import './BudgetScreen.css'

export interface BudgetComparisonScreenProps {
  repositories: AnalysisRepositories
  /** テスト用に「今日」を注入できるようにする。省略時は実際の今日の日付 */
  today?: string
  /** 最初に開く月('YYYY-MM')。省略時は最も新しい仕訳の月(仕訳が無ければ今日の月) */
  initialMonth?: string
  /** 「この月の予算を設定する」(月単位のとき)。表示中の月を渡す */
  onOpenSettings: (month: string) => void
  /** 仕訳の詳細の「仕訳を編集」。省略時はボタンを出さない */
  onOpenEntry?: (entryId: number) => void
}

/** 月の選択欄の下限: 最も古い仕訳の月、なければこの月数だけ前まで */
const MONTH_OPTIONS_BACK = 23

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

/** 最も新しい仕訳の日付。仕訳が無ければnull */
function latestEntryDate(entries: readonly { entryDate: string }[]): string | null {
  return entries.reduce<string | null>((latest, e) => (latest === null || e.entryDate > latest ? e.entryDate : latest), null)
}

/**
 * 予算領域の「予実比較」画面(計画Issue #339 フェーズC。旧分析画面の予算タブの比較部分)。予算と実績を、費用の科目を
 * マスタのグループで階層表示して比べる(読み取り専用。予算の入力は「予算設定」)。条件は単位(月|年)と期間だけで、
 * 世帯メンバー等の絞り込みと比較は無い(予算には適用しない、docs/domain/budgets.md 1.4)。最初の期間は最も新しい仕訳の月。
 * 年(複数月)は、月ごとに「その科目に予算がある月」の予算と実績を足し合わせて比べ(summarizeBudgetPeriod)、
 * 予算の無い月の実績は「予算のない費用」に入れる。超過は色だけでなく文字(「✕ 超過」)でも示す。
 * 科目名・グラフの内訳の行は、仕訳行のダイアログ→仕訳の詳細を開く(仕訳一覧へは移動しない)。
 */
export function BudgetComparisonScreen({ repositories, today, initialMonth, onOpenSettings, onOpenEntry }: BudgetComparisonScreenProps) {
  const { t } = useTranslation('budget')
  const { t: tAnalysis } = useTranslation('analysis')
  const todayDate = today ?? localToday()
  /** 開いた時点の今日。期間の初期化に使い、日付が変わっても読み直さない */
  const [openedOn] = useState(todayDate)
  /** 期間の初期化は最初の読み込みの1回だけ。あとから利用者が選んだ期間を上書きしない */
  const periodInitialized = useRef(false)

  const [data, setData] = useState<AnalysisData | null>(null)
  const [unit, setUnit] = useState<AnalysisPeriodUnit>('month')
  const [anchor, setAnchor] = useState<AnalysisAnchor>(() => anchorOfMonth(initialMonth ?? monthOfDate(todayDate)))
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  /** 科目の仕訳行のダイアログを開いている科目 */
  const [openAccountId, setOpenAccountId] = useState<number | null>(null)
  /** グラフ・科目の仕訳行から開く、仕訳の詳細(仕訳id) */
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadAnalysisData(repositories).then((loaded) => {
      if (cancelled) return
      // 最初に開く期間は、今日ではなく最も新しい仕訳の月(記録がまだ追いついていなくても、数字が見えるように)
      if (!periodInitialized.current) {
        periodInitialized.current = true
        if (initialMonth === undefined) setAnchor(anchorOfMonth(monthOfDate(latestEntryDate(loaded.entries) ?? openedOn)))
      }
      setData(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [repositories, openedOn, initialMonth])

  const period = useMemo(() => resolveUnitPeriod(unit, anchor), [unit, anchor])
  const months = useMemo(() => listMonthsOfPeriod(period), [period])
  const summary = useMemo(
    () => (data === null ? null : summarizeBudgetPeriod(data.budgets, data.accounts, data.entries, months)),
    [data, months],
  )

  const valuesByAccount = useMemo(
    () =>
      new Map<number, ComparisonValues>(
        (summary?.rows ?? []).map((row) => [row.accountId, { budget: row.budget, actual: row.actual, monthsWithBudget: row.monthsWithBudget }]),
      ),
    [summary],
  )
  const rows = useMemo(
    () =>
      data === null
        ? []
        : buildBudgetRows({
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
    () => (data === null ? [] : windowMonths.map((m) => summarizeBudgetProgress(data.budgets, data.accounts, data.entries, m))),
    [windowMonths, data],
  )

  const monthOptions = useMemo(() => {
    const current = monthOfDate(todayDate)
    const earliestEntry = data?.entries.reduce<string | null>((min, e) => (min === null || e.entryDate < min ? e.entryDate : min), null)
    const back = monthOfAnchor({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) - MONTH_OPTIONS_BACK })
    const start = earliestEntry && monthOfDate(earliestEntry) < back ? monthOfDate(earliestEntry) : back
    const latest = latestEntryDate(data?.entries ?? [])
    const end = latest !== null && monthOfDate(latest) > current ? monthOfDate(latest) : current
    return listMonthRange(start, end, monthOfAnchor(anchor))
  }, [data, todayDate, anchor])

  if (data === null || summary === null) return <p role="status">{t('loading')}</p>

  // 進めるのは、今日と最も新しい仕訳の遅いほうの月まで
  const latest = latestEntryDate(data.entries)
  const maxDate = latest !== null && latest > todayDate ? latest : todayDate
  const todayAnchor = anchorOfMonth(monthOfDate(todayDate))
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
    <div className="budget">
      <div role="group" aria-label={tAnalysis('conditionsLabel')} className="analysis__conditions">
        <div className="analysis__conditions-row budget__conditions-row">
          <PeriodUnitSwitch unit={unit} onChange={setUnit} />
          <PeriodNavigator
            unit={unit}
            anchor={anchor}
            monthOptions={monthOptions}
            todayAnchor={todayAnchor}
            maxAnchor={anchorOfMonth(monthOfDate(maxDate))}
            onShift={(delta) => setAnchor((a) => shiftUnitAnchor(unit, a, delta))}
            onAnchorPick={setAnchor}
            onToday={() => setAnchor(todayAnchor)}
          />
        </div>
      </div>

      <div className="budget__head">
        <p className="budget__note">{t(unit === 'year' ? 'comparison.noteYear' : 'comparison.noteMonth', { period: periodLabel })}</p>
        {unit === 'month' && (
          <button type="button" className="budget__button" onClick={() => onOpenSettings(monthOfAnchor(anchor))}>
            {t('comparison.toSettings')} ▸
          </button>
        )}
      </div>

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
        <div className="analysis__table-scroll">
          <table className="analysis__table">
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
          </table>
        </div>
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
          renderDetail={(i) => <AnalysisLineSections sections={budgetedLines(i)} onOpenLine={openLine} />}
        />
      </div>

      {openAccount && (
        <ModalDialog
          title={tAnalysis('charts.lines.titleWithCount', { title: `${periodLabel} ${openAccount.name}`, count: openLines.length })}
          onClose={() => setOpenAccountId(null)}
        >
          <AnalysisLineSections sections={[{ key: String(openAccount.id), name: openAccount.name, lines: openLines }]} onOpenLine={openLine} />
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
          onClose={() => setDetailEntryId(null)}
          onEdit={onOpenEntry}
        />
      )}
    </div>
  )
}
