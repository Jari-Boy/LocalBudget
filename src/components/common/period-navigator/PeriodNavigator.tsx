import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisAnchor, AnalysisPeriodUnit } from '../../../domain/analysis/analysisPeriod'
import { buildMonthCategories } from '../period-range/periodRangeModel'
import '../period-selector/PeriodSelector.css'
import { TreeSelect } from '../tree-select/TreeSelect'
import type { TreeSelectCategory } from '../tree-select/treeSelectModel'

export interface PeriodNavigatorProps {
  /** 月か年。年単位は年を並べた選択欄と「今年」になる。nullは「指定なし」(仕訳の絞り込みの初期。◀▶は押せず、選択欄は月の一覧) */
  unit: AnalysisPeriodUnit | null
  /** 基準の年月。年単位のときは年だけを使う */
  anchor: AnalysisAnchor
  /** 選択欄に出す月('YYYY-MM')。古い順に渡す */
  monthOptions: readonly string[]
  /** 今日が属する年月(「今月」「今年」の移動先) */
  todayAnchor: AnalysisAnchor
  /** 進める上限の年月。nullなら上限なし(予算設定で、先の月の予算を入れられるように) */
  maxAnchor: AnalysisAnchor | null
  /** ◀(-1)・▶(+1)で基準を単位ぶん動かす */
  onShift: (delta: number) => void
  onAnchorPick: (anchor: AnalysisAnchor) => void
  /** 今月・今年へ戻る */
  onToday: () => void
  /** 渡すと、選択欄の先頭に「指定なし」を出し、選ぶと呼ぶ(仕訳の絞り込み。分析・予算は渡さない) */
  onClear?: () => void
}

const UNITS: AnalysisPeriodUnit[] = ['month', 'year']

const indexOfAnchor = (a: AnalysisAnchor) => a.year * 12 + a.month

/**
 * 月・年の単位切り替え(計画Issue #339 フェーズC、#403)。分析画面の条件バー・予実比較・仕訳の絞り込みで共用する。
 * 押された単位を `aria-pressed` で示す。単位がnullのときは、どちらも押された状態にならない。
 */
export function PeriodUnitSwitch({
  unit,
  disabled = false,
  onChange,
}: {
  unit: AnalysisPeriodUnit | null
  disabled?: boolean
  onChange: (unit: AnalysisPeriodUnit) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="period-selector__field">
      <span className="period-selector__label">{t('periodSelector.unitLabel')}</span>
      <div className="period-selector__presets" role="group" aria-label={t('periodSelector.unitLabel')}>
        {UNITS.map((key) => (
          <button
            key={key}
            type="button"
            className="period-selector__preset"
            aria-pressed={unit === key}
            disabled={disabled}
            onClick={() => onChange(key)}
          >
            {t(`periodSelector.${key}`)}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * 期間の移動(◀ 選択欄 ▶ 今月・今年)(計画Issue #155、#339、#403)。選択欄は仕訳の絞り込みと同じ作りの
 * 選択ツリー(月は年のグループつき・新しいほうが上、検索窓つき)。上限(maxAnchor)があるときは、それより先を
 * 選択欄に出さず▶も押せない。分析画面の条件バー、予算の領域、仕訳の絞り込みで共用する。
 */
export function PeriodNavigator(props: PeriodNavigatorProps) {
  const { t } = useTranslation()
  const { unit, anchor, maxAnchor } = props
  const maxIndex = maxAnchor === null ? Number.POSITIVE_INFINITY : indexOfAnchor(maxAnchor)
  const atLatest = maxAnchor !== null && (unit === 'year' ? anchor.year >= maxAnchor.year : indexOfAnchor(anchor) >= maxIndex)
  const atToday =
    unit !== null && anchor.year === props.todayAnchor.year && (unit === 'year' || anchor.month === props.todayAnchor.month)
  const monthValue = `${anchor.year}-${String(anchor.month).padStart(2, '0')}`

  // 新しい年・月が上。上限(今日と最も新しい仕訳の遅いほうなど)より先は出さない
  const monthCategories = useMemo(
    () =>
      buildMonthCategories(
        [...props.monthOptions].reverse().filter((m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) <= maxIndex),
      ),
    [props.monthOptions, maxIndex],
  )
  const yearCategories = useMemo<TreeSelectCategory[]>(() => {
    const years = [...new Set(props.monthOptions.map((m) => m.slice(0, 4)))]
      .reverse()
      .filter((y) => maxAnchor === null || Number(y) <= maxAnchor.year)
    return [
      {
        key: 'years',
        name: '',
        nodes: years.map((y) => ({ kind: 'item' as const, value: y, name: t('periodSelector.yearOption', { year: y }), isActive: true })),
      },
    ]
  }, [props.monthOptions, maxAnchor, t])

  const label = t('periodSelector.periodLabel')
  const unsetLabel = props.onClear === undefined ? undefined : t('periodSelector.unset')
  // 指定なしのときは、選択欄の値を空にして「指定なし」を出す(選択肢の先頭の「指定なし」は空の値を返す)
  const unset = unit === null
  const clearable = (onPick: (value: string) => void) => (value: string) => {
    if (value === '') props.onClear?.()
    else onPick(value)
  }

  return (
    <div className="period-selector__field">
      <span className="period-selector__label">{label}</span>
      <div className="period-selector__presets period-selector__presets--nowrap">
        <button
          type="button"
          className="period-selector__preset"
          aria-label={t('periodSelector.prev')}
          disabled={unset}
          onClick={() => props.onShift(-1)}
        >
          ◀
        </button>
        <div className="period-selector__picker">
          {unit === 'year' ? (
            <TreeSelect
              label={label}
              categories={yearCategories}
              value={String(anchor.year)}
              emptyLabel={unsetLabel}
              onChange={clearable((year) => props.onAnchorPick({ year: Number(year), month: anchor.month }))}
            />
          ) : (
            <TreeSelect
              label={label}
              categories={monthCategories}
              value={unset ? '' : monthValue}
              emptyLabel={unsetLabel ?? (unset ? t('periodSelector.unset') : undefined)}
              onChange={clearable((month) => props.onAnchorPick({ year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) }))}
            />
          )}
        </div>
        <button
          type="button"
          className="period-selector__preset"
          aria-label={t('periodSelector.next')}
          disabled={unset || atLatest}
          onClick={() => props.onShift(1)}
        >
          ▶
        </button>
        <button type="button" className="period-selector__preset" disabled={atToday} onClick={props.onToday}>
          {t(unit === 'year' ? 'periodSelector.thisYear' : 'periodSelector.thisMonth')}
        </button>
      </div>
    </div>
  )
}
