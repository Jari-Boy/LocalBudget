import { useTranslation } from 'react-i18next'
import './PeriodLinesSwitch.css'

/** 仕訳行ダイアログで見る期間。current=当期、compare=比較期 */
export type LineSide = 'current' | 'compare'

export interface PeriodLinesSwitchProps {
  /** 当期の期間名(例: 2026年7月) */
  currentLabel: string
  /** 比較期の期間名(例: 2026年6月) */
  compareLabel: string
  value: LineSide
  onChange: (side: LineSide) => void
}

/**
 * 分析の仕訳行ダイアログの「当期｜比較期」の切替(計画Issue #409)。
 * 承認済みのモックアップどおり「当期」「比較期」の語は出さず、期間名だけのボタンを左(当期)・右(比較期)に並べる。
 * 選択中は濃い色で塗りつぶす。比較が無いときは、呼び出し側がこの部品自体を出さない。
 * ダイアログの本文をスクロールしても上に残るよう、背景つきの帯(period-lines-switch-bar)で包んで固定する。
 */
export function PeriodLinesSwitch({ currentLabel, compareLabel, value, onChange }: PeriodLinesSwitchProps) {
  const { t } = useTranslation('analysis')
  const options: { side: LineSide; label: string }[] = [
    { side: 'current', label: currentLabel },
    { side: 'compare', label: compareLabel },
  ]
  return (
    <div className="period-lines-switch-bar">
      <div className="period-lines-switch" role="group" aria-label={t('charts.lines.periodSwitch')}>
        {options.map(({ side, label }) => (
          <button
            key={side}
            type="button"
            className="period-lines-switch__button"
            aria-pressed={value === side}
            onClick={() => onChange(side)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
