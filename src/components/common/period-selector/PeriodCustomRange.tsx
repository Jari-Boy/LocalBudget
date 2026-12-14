import { useTranslation } from 'react-i18next'
import { TreeSelect } from '../tree-select/TreeSelect'
import type { TreeSelectCategory } from '../tree-select/treeSelectModel'
import './PeriodSelector.css'

export interface PeriodCustomRangeValues {
  fromMonth: string
  toMonth: string
  fromDate: string
  toDate: string
}

export interface PeriodCustomRangeProps extends PeriodCustomRangeValues {
  /** 始点・終点の入力方法 */
  mode: 'month' | 'date'
  /** 月の選択欄の候補(年のグループつき) */
  monthCategories: readonly TreeSelectCategory[]
  /** 開始のラベル */
  startLabel: string
  /** 終了のラベル(月で指定するとき・日付で指定するとき。分析画面は「BSの基準月」「BSの基準日」つき) */
  endMonthLabel: string
  endDateLabel: string
  /** 「日付で指定」のチェックの文言 */
  byDateLabel: string
  /** 日付入力のid・labelの紐づけに使う接頭辞(画面内で重ならない文字列) */
  idPrefix: string
  /** 渡すと、月の選択欄の先頭に「指定なし」を出し、選ぶと空の月を通知する(絞り込みの、片側だけの指定) */
  emptyLabel?: string
  /** 変更した値だけを通知する */
  onChange: (next: Partial<PeriodCustomRangeValues>) => void
  onModeChange: (mode: 'month' | 'date') => void
}

/**
 * 「期間を指定」を開いたときの始点・終点の入力(計画Issue #339、#403)。月で選ぶか日付で入れるかを「日付で指定」で切り替える。
 * 分析画面の条件バーと、仕訳・明細取込の絞り込みで共用する。幅は PeriodNavigator と同じ枠(period-selector__slot)に収める。
 */
export function PeriodCustomRange(props: PeriodCustomRangeProps) {
  const { t } = useTranslation()
  const { mode, idPrefix } = props
  const isDate = mode === 'date'
  const endLabel = isDate ? props.endDateLabel : props.endMonthLabel

  return (
    <div className="period-selector__range">
      <div className="period-selector__field">
        <label className="period-selector__label" htmlFor={isDate ? `${idPrefix}-from` : undefined}>
          {props.startLabel}
        </label>
        {isDate ? (
          <input
            id={`${idPrefix}-from`}
            type="date"
            className="period-selector__control"
            value={props.fromDate}
            onChange={(e) => props.onChange({ fromDate: e.target.value })}
          />
        ) : (
          <TreeSelect
            label={props.startLabel}
            categories={props.monthCategories}
            value={props.fromMonth}
            emptyLabel={props.emptyLabel}
            onChange={(fromMonth) => props.onChange({ fromMonth })}
          />
        )}
      </div>
      <span aria-hidden="true" className="period-selector__range-separator">
        {t('periodSelector.separator')}
      </span>
      <div className="period-selector__field">
        <label className="period-selector__label" htmlFor={isDate ? `${idPrefix}-to` : undefined}>
          {endLabel}
        </label>
        {isDate ? (
          <input
            id={`${idPrefix}-to`}
            type="date"
            className="period-selector__control"
            value={props.toDate}
            onChange={(e) => props.onChange({ toDate: e.target.value })}
          />
        ) : (
          <TreeSelect
            label={endLabel}
            categories={props.monthCategories}
            value={props.toMonth}
            emptyLabel={props.emptyLabel}
            onChange={(toMonth) => props.onChange({ toMonth })}
          />
        )}
      </div>
      <label className="period-selector__check">
        <input type="checkbox" checked={isDate} onChange={(e) => props.onModeChange(e.target.checked ? 'date' : 'month')} />
        {props.byDateLabel}
      </label>
    </div>
  )
}

/** 「期間を指定 ▸/▾」のボタン。開いている間は aria-expanded・aria-pressed で示す */
export function PeriodCustomToggle({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  return (
    <div className="period-selector__field">
      <span className="period-selector__label" aria-hidden="true">
        &nbsp;
      </span>
      <button type="button" className="period-selector__preset" aria-expanded={open} aria-pressed={open} onClick={onToggle}>
        {label} {open ? '▾' : '▸'}
      </button>
    </div>
  )
}
