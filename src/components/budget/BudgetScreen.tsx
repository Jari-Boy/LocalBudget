import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { shiftUnitAnchor, type AnalysisPeriodUnit } from '../../domain/analysis/analysisPeriod'
import { loadAnalysisData, type AnalysisData, type AnalysisRepositories } from '../analysis/analysisData'
import type { EntryEditRepositories } from '../common/entry-edit/EntryEditHost'
import { AnalysisEntryEdit } from '../analysis/AnalysisEntryEdit'
import { PeriodNavigator, PeriodUnitSwitch } from '../common/period-navigator/PeriodNavigator'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { anchorOfMonth, listMonthRange, monthOfAnchor, monthOfDate } from './budgetMonth'
import { BudgetComparisonTab } from './BudgetComparisonTab'
import { BudgetSettingsTab } from './BudgetSettingsTab'
import '../analysis/AnalysisScreen.css'
import './BudgetScreen.css'
import { localToday } from '../../domain/shared/localToday'
import { LoadingText } from '../common/loading-text/LoadingText'

export type BudgetTab = 'settings' | 'comparison'

export interface BudgetScreenProps {
  repositories: AnalysisRepositories
  /** テスト用に「今日」を注入できるようにする(最初に開く月の基準)。省略時は端末の今日の日付 */
  today?: string
  /** 仕訳の詳細の「この仕訳を編集」で、仕訳画面へ移らずに編集ダイアログを開くためのRepository(計画Issue #382)。省略時はボタンを出さない */
  entryEdit?: EntryEditRepositories
  /** 仕訳の詳細の「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
}

const TABS: BudgetTab[] = ['settings', 'comparison']

/** 月の選択肢の下限: 最も古い仕訳・予算の月、なければ今月からこの月数だけ前まで */
const MONTH_OPTIONS_BACK = 23
/** 月の選択肢の上限: 今月からこの月数だけ先まで(先の月の予算を前もって入れられる) */
const MONTH_OPTIONS_AHEAD = 12

/**
 * 予算画面(計画Issue #339 フェーズC)。サイドナビの「予算」に置き、見出し・共通の期間バー(単位の月|年と期間)・
 * その下のタブ(予算設定・予実比較)を分析画面と同じ構成で持つ。期間はタブで共通で、タブを切り替えても保たれる
 * (予算設定は月ごとなので単位は月に固定し、予実比較で選んだ年は、予実比較に戻ると保たれる)。最初は今日の月で、
 * 上限は無い(先の月の予算を前もって入れられる)。予算を変更したあとはデータを読み直すが、期間とタブは変えない。
 * タブの行は画面の上部に固定し(analysis__tabs)、表の見出しは、スクロールしてもその下に固定する(StickyHeaderTable)。
 */
export function BudgetScreen({ repositories, today, entryEdit, onOpenJournalEntry }: BudgetScreenProps) {
  const { t } = useTranslation('budget')
  const { t: tAnalysis } = useTranslation('analysis')
  const todayDate = today ?? localToday()

  const [data, setData] = useState<AnalysisData | null>(null)
  const [tab, setTab] = useState<BudgetTab>('settings')
  /** 編集ダイアログで開いている仕訳のid(計画Issue #382)。期間・タブ・単位を保ったまま、仕訳画面へ移らずに直す */
  const [editEntryId, setEditEntryId] = useState<number | null>(null)
  const [unit, setUnit] = useState<AnalysisPeriodUnit>('month')
  const [anchor, setAnchor] = useState(() => anchorOfMonth(monthOfDate(todayDate)))
  /** 上部に固定するタブの行と、その高さ。表の見出しは、この下に固定する(FloatingTableHeaderが --sticky-head-h を使う) */
  const [tabsElement, setTabsElement] = useState<HTMLElement | null>(null)
  const tabsHeight = useElementHeight(tabsElement)

  useEffect(() => {
    let cancelled = false
    void loadAnalysisData(repositories).then((loaded) => {
      if (!cancelled) setData(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [repositories])

  /** 予算を変更したあとなど、データを読み直す(期間とタブは変えない) */
  const reload = async () => {
    const loaded = await loadAnalysisData(repositories)
    setData(loaded)
    return loaded
  }

  const monthOptions = useMemo(() => {
    const current = monthOfDate(todayDate)
    const recorded = [...(data?.entries.map((e) => monthOfDate(e.entryDate)) ?? []), ...(data?.budgets.map((b) => b.yearMonth) ?? [])]
    const earliest = recorded.reduce<string>((min, m) => (m < min ? m : min), current)
    const back = monthOfAnchor({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) - MONTH_OPTIONS_BACK })
    const ahead = monthOfAnchor({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) + MONTH_OPTIONS_AHEAD })
    return listMonthRange(earliest < back ? earliest : back, ahead, monthOfAnchor(anchor))
  }, [data, todayDate, anchor])

  if (data === null) return <LoadingText>{t('loading')}</LoadingText>

  // 予算設定は月ごとなので、単位は月に固定(予実比較で選んだ単位は保つ)
  const effectiveUnit: AnalysisPeriodUnit = tab === 'settings' ? 'month' : unit

  return (
    <div className="budget" style={{ '--sticky-head-h': `calc(${tabsHeight}px + var(--sticky-banner-h, 0px))` } as CSSProperties}>
      <h1 className="analysis__title">{t('title')}</h1>

      <div role="group" aria-label={tAnalysis('conditionsLabel')} className="analysis__conditions">
        <div className="analysis__conditions-row budget__conditions-row">
          <PeriodUnitSwitch unit={effectiveUnit} disabled={tab === 'settings'} onChange={setUnit} />
          <PeriodNavigator
            unit={effectiveUnit}
            anchor={anchor}
            monthOptions={monthOptions}
            todayAnchor={anchorOfMonth(monthOfDate(todayDate))}
            maxAnchor={null}
            onShift={(delta) => setAnchor((a) => shiftUnitAnchor(effectiveUnit, a, delta))}
            onAnchorPick={setAnchor}
            onToday={() => setAnchor(anchorOfMonth(monthOfDate(todayDate)))}
          />
        </div>
      </div>

      <div role="tablist" aria-label={t('tabsLabel')} className="analysis__tabs" ref={setTabsElement}>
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

      {tab === 'settings' && (
        <BudgetSettingsTab data={data} month={monthOfAnchor(anchor)} budgetRepository={repositories.budgetRepository} onChanged={reload} />
      )}
      {tab === 'comparison' && (
        <BudgetComparisonTab data={data} unit={unit} anchor={anchor} onEditEntry={entryEdit && setEditEntryId} onOpenJournalEntry={onOpenJournalEntry} />
      )}

      {entryEdit && editEntryId !== null && (
        <AnalysisEntryEdit entryId={editEntryId} data={data} repositories={entryEdit} onChanged={reload} onClose={() => setEditEntryId(null)} />
      )}
    </div>
  )
}
