import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  comparisonModesFor,
  isWholeMonthPeriod,
  resolveComparisonPeriod,
  resolveUnitPeriod,
  shiftUnitAnchor,
  type AnalysisAnchor,
  type AnalysisComparisonBasis,
  type AnalysisComparisonMode,
  type AnalysisPeriodUnit,
} from '../../domain/analysis/analysisPeriod'
import type { Period } from '../../domain/financial-statement/Period'
import { getFirstDayOfMonth } from '../../domain/financial-statement/getFirstDayOfMonth'
import { getLastDayOfMonth } from '../../domain/financial-statement/getLastDayOfMonth'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import type { EntryEditRepositories } from '../common/entry-edit/EntryEditHost'
import { AnalysisEntryEdit } from './AnalysisEntryEdit'
import { buildBatchCategories } from '../master/buildBatchCategories'
import { buildTreeSelectCategories } from '../master/buildTreeSelectCategories'
import { buildCounterpartyTree, buildProjectTree } from '../master/masterTreeNodes'
import { AnalysisConditionBar, type AnalysisPeriodInput } from './AnalysisConditionBar'
import { ChartsTab } from './ChartsTab'
import { FinancialStatementsTab } from './FinancialStatementsTab'
import type { AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { loadAnalysisData, type AnalysisData, type AnalysisRepositories } from './analysisData'
import { toStatementFilter, type AnalysisConditionValues } from './analysisConditionsModel'
import './AnalysisScreen.css'
import { localToday } from '../../domain/shared/localToday'
import { LoadingText } from '../common/loading-text/LoadingText'

export type AnalysisTab = 'statements' | 'charts'

export interface AnalysisScreenProps {
  repositories: AnalysisRepositories
  /** テスト用に「今日」を注入できるようにする(「今月」の移動先、仕訳が無いときに開く月)。省略時は端末の今日の日付 */
  today?: string
  /** 仕訳の詳細の「この仕訳を編集」で、仕訳画面へ移らずに編集ダイアログを開くためのRepository(計画Issue #382)。省略時はボタンを出さない */
  entryEdit?: EntryEditRepositories
  /** 仕訳の詳細の「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
}

/** 条件バーの絞り込みの初期値(何も選んでいない) */
const NO_CONDITIONS: AnalysisConditionValues = { member: '', project: '', counterparty: '', batch: '' }

const TABS: AnalysisTab[] = ['statements', 'charts']
/** 月の選択肢の下限: 最も古い仕訳の月、なければこの月数だけ前まで */
const MONTH_OPTIONS_BACK = 23

function toMonth(date: string): string {
  return date.slice(0, 7)
}

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
}

function monthFromIndex(index: number): string {
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** 日付が属する年月 */
function anchorOf(date: string): AnalysisAnchor {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) }
}

/** 最も新しい仕訳の日付。仕訳が無ければnull */
function latestEntryDate(entries: readonly { entryDate: string }[]): string | null {
  return entries.reduce<string | null>((latest, e) => (latest === null || e.entryDate > latest ? e.entryDate : latest), null)
}

/** 指定した日が属する月を開く(月単位)。「期間を指定」の入力も、その月で埋めておく。 */
function initialPeriodInput(date: string): AnalysisPeriodInput {
  const anchor = anchorOf(date)
  const period = resolveUnitPeriod('month', anchor)
  return {
    unit: 'month',
    anchor,
    custom: false,
    mode: 'month',
    fromMonth: toMonth(period.from),
    toMonth: toMonth(period.to),
    fromDate: period.from,
    toDate: period.to,
  }
}

/** 入力から期間(開始日・終了日)を決める。単位(月・年)のときはその月・年、「期間を指定」したときは始点〜終点(月で指定したときは月初〜月末)。 */
function resolvePeriod(input: AnalysisPeriodInput): Period {
  if (!input.custom) return resolveUnitPeriod(input.unit, input.anchor)
  if (input.mode === 'date') return { from: input.fromDate, to: input.toDate }
  return {
    from: getFirstDayOfMonth(Number(input.fromMonth.slice(0, 4)), Number(input.fromMonth.slice(5, 7))),
    to: getLastDayOfMonth(Number(input.toMonth.slice(0, 4)), Number(input.toMonth.slice(5, 7))),
  }
}

/** 期間の見出しの書き方: 日付のまま・月(「2026年7月」)・年(「2026年」) */
type PeriodLabelStyle = 'date' | 'month' | 'year'

/** 見出し用の期間の表記。同じ月は「2026年7月」、複数月は「2026年5月〜2026年7月」、日付は日付のまま、年は「2026年」。 */
function labelPeriod(period: Period, style: PeriodLabelStyle): string {
  if (style === 'date') return period.from === period.to ? period.from : `${period.from}〜${period.to}`
  if (style === 'year') return `${period.from.slice(0, 4)}年`
  const month = (d: string) => `${d.slice(0, 4)}年${Number(d.slice(5, 7))}月`
  return toMonth(period.from) === toMonth(period.to) ? month(period.from) : `${month(period.from)}〜${month(period.to)}`
}

function labelStyleOf(input: AnalysisPeriodInput): PeriodLabelStyle {
  if (input.custom) return input.mode === 'date' ? 'date' : 'month'
  return input.unit === 'year' ? 'year' : 'month'
}

/**
 * 比較期間の見出しの書き方。月・年の比較は期間と同じ書き方。期間を指定したときの比較は、月の範囲(月初〜月末)なら
 * 月で書き、日付で指定した範囲の比較(同じ日数の直前)は日付で書く(月で書くと実際の範囲とずれるため)。
 */
function comparisonLabelStyleOf(basis: AnalysisComparisonBasis, comparisonPeriod: Period, input: AnalysisPeriodInput): PeriodLabelStyle {
  if (basis !== 'custom') return basis
  return input.mode === 'month' && isWholeMonthPeriod(comparisonPeriod) ? 'month' : 'date'
}

const memberCategories = (members: readonly { id: number; name: string; isActive: boolean }[]): TreeSelectCategory[] => [
  {
    key: 'members',
    name: '',
    nodes: members.map((m) => ({ kind: 'item' as const, value: String(m.id), name: m.name, isActive: m.isActive })),
  },
]

/**
 * 分析画面(計画Issue #155)。サイドナビの「分析」に置き、財務諸表・グラフ分析の2つのタブを
 * 持つ(「財務諸表」の中は、サブタブ「損益・貸借」「純資産変動」で切り替える、計画Issue #435。予算は計画Issue #339 フェーズCで、予算の領域の「予算設定」「予実比較」に移した)。条件(期間の単位と前後移動・期間の指定、比較、世帯メンバー・プロジェクト・取引先・精算バッチ)は上に置き、
 * 全タブで共通にする。BSの基準は期間の終了日。財務諸表の科目・グラフ・内訳は、仕訳行をダイアログに出して
 * 仕訳の詳細を確認する。旧の財務諸表画面(FinancialStatementScreen)を置き換えた。
 */
export function AnalysisScreen({ repositories, today, entryEdit, onOpenJournalEntry }: AnalysisScreenProps) {
  const { t } = useTranslation('analysis')
  const todayDate = today ?? localToday()
  /** 開いた時点の今日。期間の初期化に使い、日付が変わっても読み直さない */
  const [openedOn] = useState(todayDate)
  /** 期間の初期化は最初の読み込みの1回だけ。あとから利用者が選んだ期間を上書きしない */
  const periodInitialized = useRef(false)

  const [data, setData] = useState<AnalysisData | null>(null)
  /** グラフ・内訳の行から開く、仕訳の詳細(仕訳id) */
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)
  /** 編集ダイアログで開いている仕訳のid(計画Issue #382)。仕訳画面へは移らず、期間・タブ・開いた内訳を保ったまま直す */
  const [editEntryId, setEditEntryId] = useState<number | null>(null)
  const [tab, setTab] = useState<AnalysisTab>('statements')
  const [periodInput, setPeriodInput] = useState<AnalysisPeriodInput>(() => initialPeriodInput(todayDate))
  const [comparison, setComparison] = useState<AnalysisComparisonMode>('previousPeriod')
  const [values, setValues] = useState<AnalysisConditionValues>(NO_CONDITIONS)

  useEffect(() => {
    let cancelled = false
    void loadAnalysisData(repositories).then((loaded) => {
      if (cancelled) return
      // 最初に開く期間は、今日ではなく最も新しい仕訳の月(記録がまだ追いついていなくても、数字が見えるように)
      if (!periodInitialized.current) {
        periodInitialized.current = true
        setPeriodInput(initialPeriodInput(latestEntryDate(loaded.entries) ?? openedOn))
      }
      setData(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [repositories, openedOn])

  /** 仕訳の編集のあとなど、データを読み直す(期間・タブ・条件・開いた内訳は変えない) */
  const reload = async () => {
    const loaded = await loadAnalysisData(repositories)
    setData(loaded)
    return loaded
  }

  const period = useMemo(() => resolvePeriod(periodInput), [periodInput])
  const comparisonBasis: AnalysisComparisonBasis = periodInput.custom ? 'custom' : periodInput.unit
  // 単位を変えたとき、選べない比較(年単位の「前年同期」など)は「なし」に戻す
  const effectiveComparison = comparisonModesFor(comparisonBasis).includes(comparison) ? comparison : 'none'
  const comparisonPeriod = useMemo(
    () => resolveComparisonPeriod(period, effectiveComparison, comparisonBasis),
    [period, effectiveComparison, comparisonBasis],
  )

  const monthOptions = useMemo(() => {
    const current = monthIndex(toMonth(todayDate))
    const earliestEntry = data?.entries.reduce<string | null>(
      (min, e) => (min === null || e.entryDate < min ? e.entryDate : min),
      null,
    )
    const start = Math.min(earliestEntry ? monthIndex(toMonth(earliestEntry)) : current, current - MONTH_OPTIONS_BACK)
    const anchorMonth = `${periodInput.anchor.year}-${String(periodInput.anchor.month).padStart(2, '0')}`
    const selected = [periodInput.fromMonth, periodInput.toMonth, anchorMonth].map(monthIndex)
    const first = Math.min(start, ...selected)
    const latestEntry = latestEntryDate(data?.entries ?? [])
    const last = Math.max(current, latestEntry ? monthIndex(toMonth(latestEntry)) : current, ...selected)
    return Array.from({ length: last - first + 1 }, (_, i) => monthFromIndex(first + i))
  }, [data, todayDate, periodInput.fromMonth, periodInput.toMonth, periodInput.anchor])

  const statementFilter = useMemo(
    () =>
      data === null
        ? {}
        : toStatementFilter(values, {
            projects: data.projects,
            projectGroups: data.projectGroups,
            counterparties: data.counterparties,
            counterpartyGroups: data.counterpartyGroups,
            settlementBatches: data.settlementBatches,
            settlementBatchGroups: data.settlementBatchGroups,
          }),
    [data, values],
  )

  const categories = useMemo(() => {
    if (data === null) return null
    const inactive = (items: readonly { id: number; isActive: boolean }[]) =>
      new Set(items.filter((i) => !i.isActive).map((i) => i.id))
    return {
      member: memberCategories(data.members),
      project: buildTreeSelectCategories(
        buildProjectTree({ groups: data.projectGroups, projects: data.projects }),
        inactive(data.projects),
      ),
      counterparty: buildTreeSelectCategories(
        buildCounterpartyTree({
          groups: data.counterpartyGroups,
          counterparties: data.counterparties,
          patternCountById: new Map(),
        }),
        inactive(data.counterparties),
      ),
      // クローズ済みのバッチも、過去の集計を絞り込めるように出す(クローズ済みには「Close」の印が付く)
      batch: buildBatchCategories({ batches: data.settlementBatches, groups: data.settlementBatchGroups, closedBadge: true }),
    }
  }, [data])

  if (data === null || categories === null) return <LoadingText>{t('loading')}</LoadingText>

  // 進めるのは、今日と最も新しい仕訳の遅いほうの月まで
  const latest = latestEntryDate(data.entries)
  const maxDate = latest !== null && latest > todayDate ? latest : todayDate

  const changePeriod = (next: Partial<AnalysisPeriodInput>) => setPeriodInput((prev) => ({ ...prev, ...next }))

  /** 年単位で先の年へ進んでから月に戻したときは、上限より先の月にならないよう上限の月にする */
  const changeUnit = (unit: AnalysisPeriodUnit) =>
    setPeriodInput((prev) => {
      const max = anchorOf(maxDate)
      const beyond = unit === 'month' && prev.anchor.year * 12 + prev.anchor.month > max.year * 12 + max.month
      return { ...prev, unit, anchor: beyond ? max : prev.anchor }
    })

  const shift = (delta: number) =>
    setPeriodInput((prev) => ({ ...prev, anchor: shiftUnitAnchor(prev.unit, prev.anchor, delta) }))

  /** 「期間を指定」の開閉。開くときは、いま見ている期間を始点・終点に入れておく。閉じると単位・基準の期間に戻る。 */
  const toggleCustom = () =>
    setPeriodInput((prev) => {
      if (prev.custom) return { ...prev, custom: false }
      const current = resolvePeriod(prev)
      return {
        ...prev,
        custom: true,
        mode: 'month',
        fromMonth: toMonth(current.from),
        toMonth: toMonth(current.to),
        fromDate: current.from,
        toDate: current.to,
      }
    })

  const changeMode = (mode: 'month' | 'date') =>
    setPeriodInput((prev) => {
      if (mode === prev.mode) return prev
      if (mode === 'date') {
        const current = resolvePeriod(prev)
        return { ...prev, mode, fromDate: current.from, toDate: current.to }
      }
      return { ...prev, mode, fromMonth: toMonth(prev.fromDate), toMonth: toMonth(prev.toDate) }
    })

  /** 内訳の行を押したら、仕訳一覧へは移動せず、仕訳の詳細をダイアログで出す(計画Issue #339) */
  const openLine = (line: AnalysisLine) => setDetailEntryId(line.entryId)
  const detailEntry = data.entries.find((entry) => entry.id === detailEntryId)

  const periodLabel = labelPeriod(period, labelStyleOf(periodInput))
  const comparisonLabel = comparisonPeriod ? labelPeriod(comparisonPeriod, comparisonLabelStyleOf(comparisonBasis, comparisonPeriod, periodInput)) : ''

  return (
    <div className="analysis">
      <h1 className="analysis__title">{t('title')}</h1>

      <AnalysisConditionBar
        period={periodInput}
        onUnitChange={changeUnit}
        onShift={shift}
        onAnchorPick={(anchor) => changePeriod({ anchor })}
        onToday={() => changePeriod({ anchor: anchorOf(todayDate) })}
        todayAnchor={anchorOf(todayDate)}
        maxAnchor={anchorOf(maxDate)}
        onCustomToggle={toggleCustom}
        onPeriodChange={changePeriod}
        onModeChange={changeMode}
        monthOptions={monthOptions}
        comparison={effectiveComparison}
        comparisonBasis={comparisonBasis}
        onComparisonChange={setComparison}
        values={values}
        onValuesChange={setValues}
        memberCategories={categories.member}
        projectCategories={categories.project}
        counterpartyCategories={categories.counterparty}
        batchCategories={categories.batch}
      />

      <div role="tablist" aria-label={t('tabsLabel')} className="analysis__tabs">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'analysis__tab analysis__tab--current' : 'analysis__tab'}
            onClick={() => setTab(key)}
          >
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'statements' && (
        <FinancialStatementsTab
          data={data}
          period={period}
          comparisonPeriod={comparisonPeriod}
          filter={statementFilter}
          periodLabel={periodLabel}
          comparisonLabel={comparisonLabel}
          onOpenLine={openLine}
        />
      )}

      {tab === 'charts' && (
        <ChartsTab
          data={data}
          period={period}
          comparisonPeriod={comparisonPeriod}
          comparisonMode={effectiveComparison}
          comparisonBasis={comparisonBasis}
          filter={statementFilter}
          periodLabel={periodLabel}
          comparisonLabel={comparisonLabel}
          onOpenLine={openLine}
        />
      )}

      {/* 内訳のダイアログより後ろに置き、その上に重ねる */}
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
            entryEdit &&
            ((entryId) => {
              setDetailEntryId(null)
              setEditEntryId(entryId)
            })
          }
        />
      )}

      {entryEdit && editEntryId !== null && (
        <AnalysisEntryEdit entryId={editEntryId} data={data} repositories={entryEdit} onChanged={reload} onClose={() => setEditEntryId(null)} />
      )}
    </div>
  )
}
