import { useEffect, useRef } from 'react'

/**
 * ダイアログを開いたとき、フォーカスをダイアログ自身(tabIndex=-1)へ移し、閉じると開く前の要素へ戻す(計画Issue #411)。
 * フォーカスが下のダイアログ(開いた元のボタンなど)に残ったままだと、Esc を下のダイアログが先に受けて閉じてしまう。
 * 戻す先は、まだ画面にあるときだけ。返す ref をダイアログの要素に付け、tabIndex={-1} を指定する。
 */
export function useDialogFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return ref
}
