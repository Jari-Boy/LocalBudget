import { EyeIcon, EyeOffIcon } from '../../icons/ActionIcons'
import './ActiveStateButton.css'

export interface ActiveStateButtonProps {
  /** 行の名称。ボタンの名前(aria-label)に含める */
  name: string
  /** 今、有効か。有効なら目、無効なら斜線の目を出し、押すと切り替わる */
  active: boolean
  disabled?: boolean
  onClick: () => void
}

/**
 * 一覧の「状態」の列に置く、有効/無効の目のボタン(計画Issue #322)。有効=目、無効=斜線の目。
 * 名前とtitleは「押したらどうなるか」(〜を無効にする/有効にする)を表す。マスタのツリー表と世帯メンバーの表で共通に使う。
 */
export function ActiveStateButton({ name, active, disabled, onClick }: ActiveStateButtonProps) {
  return (
    <button
      type="button"
      className={`active-state${active ? '' : ' active-state--off'}`}
      aria-label={`${name}を${active ? '無効' : '有効'}にする`}
      title={active ? '無効にする' : '有効にする'}
      disabled={disabled}
      onClick={onClick}
    >
      {active ? <EyeIcon /> : <EyeOffIcon />}
    </button>
  )
}
