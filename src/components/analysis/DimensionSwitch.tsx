import { useTranslation } from 'react-i18next'
import type { BreakdownDimension } from '../../domain/analysis/buildExpenseBreakdown'
import { BREAKDOWN_DIMENSIONS } from './breakdownDimension'

export interface DimensionSwitchProps {
  value: BreakdownDimension
  onChange: (dimension: BreakdownDimension) => void
}

/** 費用の切り口(科目・取引先・プロジェクト・精算バッチ)の切り替え(計画Issue #339) */
export function DimensionSwitch({ value, onChange }: DimensionSwitchProps) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis__presets" role="group" aria-label={t('charts.breakdown.dimensionLabel')}>
      {BREAKDOWN_DIMENSIONS.map((key) => (
        <button key={key} type="button" className="analysis__preset" aria-pressed={value === key} onClick={() => onChange(key)}>
          {t(`charts.breakdown.dimension.${key}`)}
        </button>
      ))}
    </div>
  )
}
