import './ResetColumnsButton.css'

export interface ResetColumnsButtonProps {
  /** 列幅が初期値のとき true。ボタンは出したまま、無効にする(出入りで画面の高さ・表の位置が動かないよう、常に表示する) */
  isDefault: boolean
  onReset: () => void
}

/**
 * 表の「列幅を初期値に戻す」ボタン(計画Issue #392)。仕訳一覧(表の見出しの左上)・割勘・精算(見出しの行の右端)で同じ部品を使い、
 * 見た目と表示条件(常に表示し、列幅が初期値のときは無効)をそろえる。置き場所は各画面が決める。
 */
export function ResetColumnsButton({ isDefault, onReset }: ResetColumnsButtonProps) {
  return (
    <button type="button" className="reset-columns-button" disabled={isDefault} onClick={onReset}>
      列幅を初期値に戻す
    </button>
  )
}
