import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react'
import { RESTORING_FOCUS_ATTRIBUTE } from '../modal-dialog/ModalDialog'
import { placeTooltip } from './chartModel'

/**
 * カーソルの横に出すツールチップの位置を管理するフック(計画Issue #339)。グラフ(Chart)と費用の内訳で共用する。
 * ツールチップは position: fixed で、カーソルの右下に置き、画面の端では反転する(placeTooltip)。
 * contentKey は表示内容が変わった(大きさが変わりうる)ことを知らせる値で、変わるたびに位置を測り直す。
 * キーボードのフォーカスで出すときは、フォーカスした要素の右下に出す。
 * 内訳のダイアログを閉じるとフォーカスが戻るが、そのときはツールチップを出し直さない(ModalDialogの目印で見分ける)。
 */
export function useCursorTooltip(contentKey: unknown) {
  const ref = useRef<HTMLDivElement>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  useLayoutEffect(() => {
    if (pointer === null || ref.current === null) return
    const box = ref.current.getBoundingClientRect()
    setPosition(
      placeTooltip(pointer, { width: box.width, height: box.height }, { width: window.innerWidth, height: window.innerHeight }),
    )
  }, [pointer, contentKey])

  const followMouse = useCallback((event: MouseEvent) => setPointer({ x: event.clientX, y: event.clientY }), [])
  /** フォーカスでツールチップを出すときに呼ぶ。ダイアログを閉じて戻ってきたフォーカスでは出さず、false を返す */
  const followFocus = useCallback((event: FocusEvent) => {
    if (event.currentTarget.hasAttribute(RESTORING_FOCUS_ATTRIBUTE)) return false
    const box = event.currentTarget.getBoundingClientRect()
    setPointer({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    return true
  }, [])

  const style: CSSProperties = { position: 'fixed', left: position.left, top: position.top }
  return { ref, style, followMouse, followFocus }
}
