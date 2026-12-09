import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisAnchor, AnalysisPeriodUnit } from '../../../domain/analysis/analysisPeriod'
import { buildMonthCategories } from '../period-range/periodRangeModel'
import { TreeSelect } from '../tree-select/TreeSelect'
import type { TreeSelectCategory } from '../tree-select/treeSelectModel'

export interface PeriodNavigatorProps {
  /** 月か年。年単位は年を並べた選択欄と「今年」になる */
  unit: AnalysisPeriodUnit
  /** 基準の年月。年単位のときは年だけを使う */
  anchor: AnalysisAnchor
  /** 選択欄に出す月('YYYY-MM')。古い順に渡す */
  monthOptions: readonly string[]
  /** 今日が属する年月(「今月」「今年」の移動先) */
  todayAnchor: AnalysisAnchor
  /** 進める上限の年月。nullなら上限なし(予算設定で、先の月の予算を入れられるように) */
  maxAnchor: AnalysisAnchor | null
  /** 見出しと選択欄の名前。省略時は「期間」 */
  label?: string
  /** ◀(-1)・▶(+1)で基準を単位ぶん動かす */
  onShift: (delta: number) => void
  onAnchorPick: (anchor: AnalysisAnchor) => void
  /** 今月・今年へ戻る */
  onToday: () => void
}

const UNITS: AnalysisPeriodUnit[] = ['month', 'year']

const indexOfAnchor = (a: AnalysisAnchor) => a.year * 12 + a.month

/**
 * 月・年の単位切り替え(計画Issue #339 フェーズC)。分析画面の条件バーと、予実比較で共用する。
 * 押された単位を `aria-pressed` で示す。
 */
export function PeriodUnitSwitch({
  unit,
  disabled = false,
  onChange,
}: {
  unit: AnalysisPeriodUnit
  disabled?: boolean
  onChange: (unit: AnalysisPeriodUnit) => void
}) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis__field">
      <span className="analysis__label">{t('unit.label')}</span>
      <div className="analysis__presets" role="group" aria-label={t('unit.label')}>
        {UNITS.map((key) => (
          <button
            key={key}
            type="button"
            className="analysis__preset"
            aria-pressed={unit === key}
            disabled={disabled}
            onClick={() => onChange(key)}
          >
            {t(`unit.${key}`)}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * 期間の移動(◀ 選択欄 ▶ 今月・今年)(計画Issue #155、#339)。選択欄は仕訳の絞り込みと同じ作りの
 * 選択ツリー(月は年のグループつき・新しいほうが上、検索窓つき)。上限(maxAnchor)があるときは、それより先を
 * 選択欄に出さず▶も押せない。分析画面の条件バーと、予算の領域(予算設定・予実比較)で共用する。
 * 見た目のクラス(analysis__*)は AnalysisScreen.css のもの。
 */
export function PeriodNavigator(props: PeriodNavigatorProps) {
  const { t } = useTranslation('analysis')
  const { unit, anchor, maxAnchor } = props
  const label = props.label ?? t('period.label')
  const maxIndex = maxAnchor === null ? Number.POSITIVE_INFINITY : indexOfAnchor(maxAnchor)
  const atLatest = maxAnchor !== null && (unit === 'year' ? anchor.year >= maxAnchor.year : indexOfAnchor(anchor) >= maxIndex)
  const atToday = anchor.year === props.todayAnchor.year && (unit === 'year' || anchor.month === props.todayAnchor.month)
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
      { key: 'years', name: '', nodes: years.map((y) => ({ kind: 'item' as const, value: y, name: t('yearOption', { year: y }), isActive: true })) },
    ]
  }, [props.monthOptions, maxAnchor, t])

  return (
    <div className="analysis__field">
      <span className="analysis__label">{label}</span>
      <div className="analysis__presets analysis__presets--nowrap">
        <button type="button" className="analysis__preset" aria-label={t('period.prev')} onClick={() => props.onShift(-1)}>
          ◀
        </button>
        <div className="analysis__picker">
          {unit === 'year' ? (
            <TreeSelect
              label={label}
              categories={yearCategories}
              value={String(anchor.year)}
              onChange={(year) => props.onAnchorPick({ year: Number(year), month: anchor.month })}
            />
          ) : (
            <TreeSelect
              label={label}
              categories={monthCategories}
              value={monthValue}
              onChange={(month) => props.onAnchorPick({ year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) })}
            />
          )}
        </div>
        <button type="button" className="analysis__preset" aria-label={t('period.next')} disabled={atLatest} onClick={() => props.onShift(1)}>
          ▶
        </button>
        <button type="button" className="analysis__preset" disabled={atToday} onClick={props.onToday}>
          {t(unit === 'year' ? 'period.thisYear' : 'period.thisMonth')}
        </button>
      </div>
    </div>
  )
}
