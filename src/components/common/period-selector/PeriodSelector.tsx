import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { shiftUnitAnchor, type AnalysisAnchor, type AnalysisPeriodUnit } from '../../../domain/analysis/analysisPeriod'
import { localToday } from '../../../domain/shared/localToday'
import { PeriodNavigator, PeriodUnitSwitch } from '../period-navigator/PeriodNavigator'
import { buildMonthCategories, buildMonthOptions, monthOf, monthToDateRange, snapRangeToMonths } from '../period-range/periodRangeModel'
import { PeriodCustomRange, PeriodCustomToggle, type PeriodCustomRangeValues } from './PeriodCustomRange'
import { closeCustomRange, rangeOfUnit, selectionOfRange, switchUnitAnchor } from './periodSelectorModel'
import './PeriodSelector.css'

export interface PeriodSelectorProps {
  /** 開始日・終了日('YYYY-MM-DD'、空文字は指定なし)。絞り込みの条件の値のまま */
  from: string
  to: string
  /** 月の選択肢を作るための、仕訳(行)の日付。最も古い月から新しい月まで並べる */
  dates: readonly string[]
  /** 開始日・終了日が変わった */
  onChange: (from: string, to: string) => void
  /** 日付入力のid・labelの紐づけに使う接頭辞。同じ画面に複数置くときだけ変える */
  idPrefix?: string
}

const anchorOfDate = (date: string): AnalysisAnchor => ({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) })

/**
 * 仕訳の絞り込み・明細取込の絞り込みの期間欄(計画Issue #403)。分析画面と同じ操作で、単位(月|年)・◀ 選択欄 ▶・今月/今年・
 * 「期間を指定」で指定する。始点・終点は「期間を指定」を開いたときだけ入力する。絞り込みの期間は、初期は「指定なし(全期間)」
 * なので、単位はどちらも押されず、◀▶は押せない。◀▶・選択欄に上限は無い(先の日付の仕訳も探せる)。
 * 条件の値は開始日・終了日のままで、画面の状態(単位・基準の年月)は値から求める(selectionOfRange)。
 * 開いているかと、始点・終点の入力方法(月/日付)だけを内部で持ち、外から値が変わったとき(条件のクリアなど)は表示を値に合わせ直す。
 */
export function PeriodSelector({ from, to, dates, onChange, idPrefix = 'period' }: PeriodSelectorProps) {
  const { t } = useTranslation()
  const today = localToday()
  const todayAnchor = useMemo(() => anchorOfDate(today), [today])
  const selection = selectionOfRange(from, to)

  const [customOpen, setCustomOpen] = useState(false)
  const [mode, setMode] = useState<'month' | 'date'>(selection.kind === 'custom' ? selection.mode : 'month')
  const custom = customOpen || selection.kind === 'custom'

  // 自分が通知した値かどうか。違えば外からの変更(条件のクリア・画面の切り替えなど)なので、開閉と入力方法を値に合わせ直す
  const emitted = useRef<string | null>(null)
  useEffect(() => {
    const key = `${from}|${to}`
    if (emitted.current === key) return
    emitted.current = key
    const next = selectionOfRange(from, to)
    setCustomOpen(false)
    if (next.kind === 'custom') setMode(next.mode)
  }, [from, to])

  const emit = (nextFrom: string, nextTo: string) => {
    emitted.current = `${nextFrom}|${nextTo}`
    onChange(nextFrom, nextTo)
  }
  const emitUnit = (unit: AnalysisPeriodUnit, anchor: AnalysisAnchor) => {
    const range = rangeOfUnit(unit, anchor)
    emit(range.from, range.to)
  }

  // 月の選択肢(新しい順)。選択中の月・今月が仕訳の日付の範囲の外でも含める(◀▶で先へ進んでも選択が消えない)
  const months = useMemo(
    () => buildMonthOptions(dates, [monthOf(from), monthOf(to), monthOf(today)]),
    [dates, from, to, today],
  )
  const monthCategories = useMemo(() => buildMonthCategories(months), [months])
  const monthOptionsOldestFirst = useMemo(() => [...months].reverse(), [months])

  const unit: AnalysisPeriodUnit | null = selection.kind === 'month' || selection.kind === 'year' ? selection.kind : null
  const anchor = selection.kind === 'month' || selection.kind === 'year' ? selection.anchor : todayAnchor

  const openCustom = () => {
    setCustomOpen(true)
    setMode(selection.kind === 'custom' ? selection.mode : 'month')
  }
  const closeCustom = () => {
    setCustomOpen(false)
    const closed = closeCustomRange(from, to)
    if (closed.from !== from || closed.to !== to) emit(closed.from, closed.to)
  }

  // 始点・終点の入力中は、値が指定なしや1か月になっても「期間を指定」を開いたままにする(閉じるのは閉じるボタンだけ)
  const emitWhileCustom = (nextFrom: string, nextTo: string) => {
    setCustomOpen(true)
    emit(nextFrom, nextTo)
  }
  const changeCustom = (next: Partial<PeriodCustomRangeValues>) => {
    if (next.fromMonth !== undefined) emitWhileCustom(monthToDateRange(next.fromMonth, '').from, to)
    else if (next.toMonth !== undefined) emitWhileCustom(from, monthToDateRange('', next.toMonth).to)
    else if (next.fromDate !== undefined) emitWhileCustom(next.fromDate, to)
    else if (next.toDate !== undefined) emitWhileCustom(from, next.toDate)
  }
  const changeMode = (nextMode: 'month' | 'date') => {
    setMode(nextMode)
    if (nextMode === 'month') {
      const snapped = snapRangeToMonths({ from, to })
      if (snapped.from !== from || snapped.to !== to) emitWhileCustom(snapped.from, snapped.to)
    }
  }

  const changeUnit = (next: AnalysisPeriodUnit) => {
    if (unit === null) emitUnit(next, todayAnchor)
    else emitUnit(next, switchUnitAnchor(next, anchor, todayAnchor))
  }

  return (
    <div className="period-selector">
      <PeriodUnitSwitch unit={unit} disabled={custom} onChange={changeUnit} />
      <div className="period-selector__slot">
        {custom ? (
          <PeriodCustomRange
            mode={mode}
            fromMonth={monthOf(from)}
            toMonth={monthOf(to)}
            fromDate={from}
            toDate={to}
            monthCategories={monthCategories}
            startLabel={t('periodSelector.start')}
            endMonthLabel={t('periodSelector.end')}
            endDateLabel={t('periodSelector.end')}
            byDateLabel={t('periodSelector.byDate')}
            emptyLabel={t('periodSelector.unset')}
            idPrefix={idPrefix}
            onChange={changeCustom}
            onModeChange={changeMode}
          />
        ) : (
          <PeriodNavigator
            unit={unit}
            anchor={anchor}
            monthOptions={monthOptionsOldestFirst}
            todayAnchor={todayAnchor}
            maxAnchor={null}
            onShift={(delta) => unit !== null && emitUnit(unit, shiftUnitAnchor(unit, anchor, delta))}
            onAnchorPick={(picked) => emitUnit(unit ?? 'month', picked)}
            onToday={() => emitUnit(unit ?? 'month', todayAnchor)}
            onClear={() => emit('', '')}
          />
        )}
      </div>
      <PeriodCustomToggle open={custom} label={t('periodSelector.custom')} onToggle={custom ? closeCustom : openCustom} />
    </div>
  )
}
