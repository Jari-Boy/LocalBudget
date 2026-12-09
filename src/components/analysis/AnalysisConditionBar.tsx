import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  comparisonModesFor,
  type AnalysisAnchor,
  type AnalysisComparisonBasis,
  type AnalysisComparisonMode,
  type AnalysisPeriodUnit,
} from '../../domain/analysis/analysisPeriod'
import { NO_BATCH_VALUE } from '../common/journal-filter/journalFilterModel'
import { buildMonthCategories } from '../common/period-range/periodRangeModel'
import { PeriodNavigator, PeriodUnitSwitch } from '../common/period-navigator/PeriodNavigator'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import type { AnalysisConditionValues } from './analysisConditionsModel'

/**
 * 期間の指定(計画Issue #339)。基本は「単位(月・年)+基準の年月」で、◀▶と一覧で動かす。
 * 始点・終点は「期間を指定」(custom)を開いたときだけ使い、月で指定するか日付で指定するかを選べる。
 */
export interface AnalysisPeriodInput {
  unit: AnalysisPeriodUnit
  /** 基準の年月。年単位のときは年だけを使うが、月も保つ */
  anchor: AnalysisAnchor
  /** 「期間を指定」を開いているか。開いている間は始点・終点で期間が決まる */
  custom: boolean
  /** 「期間を指定」したときの入力方法 */
  mode: 'month' | 'date'
  fromMonth: string
  toMonth: string
  fromDate: string
  toDate: string
}

export interface AnalysisConditionBarProps {
  period: AnalysisPeriodInput
  onUnitChange: (unit: AnalysisPeriodUnit) => void
  /** ◀(-1)・▶(+1)で基準を単位ぶん動かす */
  onShift: (delta: number) => void
  onAnchorPick: (anchor: AnalysisAnchor) => void
  /** 今月・今年へ戻る */
  onToday: () => void
  /** 今日が属する年月(「今月」「今年」の移動先) */
  todayAnchor: AnalysisAnchor
  /** 進める上限の年月(今日と最も新しい仕訳の遅いほう) */
  maxAnchor: AnalysisAnchor
  onCustomToggle: () => void
  onPeriodChange: (next: Partial<AnalysisPeriodInput>) => void
  onModeChange: (mode: 'month' | 'date') => void
  monthOptions: readonly string[]
  comparison: AnalysisComparisonMode
  comparisonBasis: AnalysisComparisonBasis
  onComparisonChange: (mode: AnalysisComparisonMode) => void
  values: AnalysisConditionValues
  onValuesChange: (values: AnalysisConditionValues) => void
  memberCategories: readonly TreeSelectCategory[]
  projectCategories: readonly TreeSelectCategory[]
  counterpartyCategories: readonly TreeSelectCategory[]
  batchCategories: readonly TreeSelectCategory[]
}

/**
 * 分析画面の条件バー(計画Issue #155、#339)。1行目に期間に関するもの(単位・期間・期間を指定・比較)、
 * 2行目に絞り込み(世帯メンバー・プロジェクト・取引先・精算バッチ)を置き、すべてのタブで共通にする
 * 期間の表示を押すと月(年)の一覧が開く。「期間を指定」を開くと、
 * 同じ場所(同じ幅の枠)で◀▶の代わりに開始・終了の入力に入れ替わり、他のボタンの位置は動かない。
 */
export function AnalysisConditionBar(props: AnalysisConditionBarProps) {
  const { period, comparison, comparisonBasis, values, onValuesChange } = props
  const { t } = useTranslation('analysis')
  const { anchor, unit, custom } = period

  // 「期間を指定」の月の選択欄は、仕訳の絞り込みと同じ作り(年のグループつきの選択ツリー・検索窓)。新しい年・月が上
  const monthCategories = useMemo(
    () => buildMonthCategories([...props.monthOptions].reverse()),
    [props.monthOptions],
  )

  const comparisonModes = comparisonModesFor(comparisonBasis)

  return (
    <div role="group" aria-label={t('conditionsLabel')} className="analysis__conditions">
      <div className="analysis__conditions-row">
        <PeriodUnitSwitch unit={unit} disabled={custom} onChange={props.onUnitChange} />

        <div className="analysis__period-slot">
          {custom ? (
            <div className="analysis__range">
              <div className="analysis__field">
                <label className="analysis__label" htmlFor={period.mode === 'date' ? 'analysis-from' : undefined}>
                  {t('periodStart')}
                </label>
                {period.mode === 'month' ? (
                  <TreeSelect
                    label={t('periodStart')}
                    categories={monthCategories}
                    value={period.fromMonth}
                    onChange={(fromMonth) => props.onPeriodChange({ fromMonth })}
                  />
                ) : (
                  <input
                    id="analysis-from"
                    type="date"
                    className="analysis__control"
                    value={period.fromDate}
                    onChange={(e) => props.onPeriodChange({ fromDate: e.target.value })}
                  />
                )}
              </div>
              <span aria-hidden="true" className="analysis__range-separator">
                {t('periodRangeSeparator')}
              </span>
              <div className="analysis__field">
                <label className="analysis__label" htmlFor={period.mode === 'date' ? 'analysis-to' : undefined}>
                  {period.mode === 'month' ? t('periodEndMonth') : t('periodEndDate')}
                </label>
                {period.mode === 'month' ? (
                  <TreeSelect
                    label={t('periodEndMonth')}
                    categories={monthCategories}
                    value={period.toMonth}
                    onChange={(toMonth) => props.onPeriodChange({ toMonth })}
                  />
                ) : (
                  <input
                    id="analysis-to"
                    type="date"
                    className="analysis__control"
                    value={period.toDate}
                    onChange={(e) => props.onPeriodChange({ toDate: e.target.value })}
                  />
                )}
              </div>
              <label className="analysis__check">
                <input
                  type="checkbox"
                  checked={period.mode === 'date'}
                  onChange={(e) => props.onModeChange(e.target.checked ? 'date' : 'month')}
                />
                {t('byDate')}
              </label>
            </div>
          ) : (
            <PeriodNavigator
              unit={unit}
              anchor={anchor}
              monthOptions={props.monthOptions}
              todayAnchor={props.todayAnchor}
              maxAnchor={props.maxAnchor}
              onShift={props.onShift}
              onAnchorPick={props.onAnchorPick}
              onToday={props.onToday}
            />
          )}
        </div>

        <div className="analysis__field">
          <span className="analysis__label" aria-hidden="true">
            &nbsp;
          </span>
          <button
            type="button"
            className="analysis__preset"
            aria-expanded={custom}
            aria-pressed={custom}
            onClick={props.onCustomToggle}
          >
            {t('period.custom')} {custom ? '▾' : '▸'}
          </button>
        </div>

        <div className="analysis__field">
          <label className="analysis__label" htmlFor="analysis-comparison">
            {t('comparison.label')}
          </label>
          <select
            id="analysis-comparison"
            className="analysis__control"
            value={comparison}
            onChange={(e) => props.onComparisonChange(e.target.value as AnalysisComparisonMode)}
          >
            {comparisonModes.map((mode) => (
              <option key={mode} value={mode}>
                {t(`comparison.${comparisonBasis}.${mode}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="analysis__conditions-row">
        <div className="analysis__field analysis__field--picker">
          <span className="analysis__label">{t('filter.member')}</span>
          <TreeSelect
            label={t('filter.member')}
            categories={props.memberCategories}
            value={values.member}
            onChange={(member) => onValuesChange({ ...values, member })}
            emptyLabel={t('filter.memberAll')}
            placeholder={t('filter.memberAll')}
          />
        </div>
        <div className="analysis__field analysis__field--picker">
          <span className="analysis__label">{t('filter.project')}</span>
          <TreeSelect
            label={t('filter.project')}
            categories={props.projectCategories}
            favoriteKind="project"
            value={values.project}
            onChange={(project) => onValuesChange({ ...values, project })}
            allowGroupSelect
            emptyLabel={t('filter.any')}
            placeholder={t('filter.any')}
          />
        </div>
        <div className="analysis__field analysis__field--picker">
          <span className="analysis__label">{t('filter.counterparty')}</span>
          <TreeSelect
            label={t('filter.counterparty')}
            categories={props.counterpartyCategories}
            favoriteKind="counterparty"
            value={values.counterparty}
            onChange={(counterparty) => onValuesChange({ ...values, counterparty })}
            allowGroupSelect
            emptyLabel={t('filter.any')}
            placeholder={t('filter.any')}
          />
        </div>
        <div className="analysis__field analysis__field--picker">
          <span className="analysis__label">{t('filter.batch')}</span>
          <TreeSelect
            label={t('filter.batch')}
            categories={props.batchCategories}
            leadingOptions={[{ value: NO_BATCH_VALUE, label: t('filter.batchNone') }]}
            value={values.batch}
            onChange={(batch) => onValuesChange({ ...values, batch })}
            allowGroupSelect
            emptyLabel={t('filter.any')}
            placeholder={t('filter.any')}
          />
        </div>
      </div>
    </div>
  )
}
