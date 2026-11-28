import { useTranslation } from 'react-i18next'
import { EyeIcon, EyeOffIcon } from '../icons/ActionIcons'

export interface ActiveToggleButtonProps {
  /** 今、有効か。有効なら「無効にする」(斜線の目)、無効なら「有効にする」(目)のボタンになる */
  active: boolean
  disabled?: boolean
  onClick: () => void
}

/**
 * マスタの右パネルの「有効にする/無効にする」ボタン(計画Issue #322)。押した結果を表す目のアイコン(無効にする=斜線の目、
 * 有効にする=目)と文言を並べる。科目・取引先・プロジェクト・世帯メンバーなどのパネルで共通に使う。
 */
export function ActiveToggleButton({ active, disabled, onClick }: ActiveToggleButtonProps) {
  const { t } = useTranslation('master')
  return (
    <button type="button" className="master-btn master-btn--with-icon" disabled={disabled} onClick={onClick}>
      {active ? <EyeOffIcon /> : <EyeIcon />}
      {t(active ? 'accountTab.deactivate' : 'accountTab.activate')}
    </button>
  )
}
