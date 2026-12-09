import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react'
import { placeTooltip } from './chartModel'

/**
 * カーソルの横に出すツールチップの位置を管理するフック(計画Issue #339)。グラフ(Chart)と費用の内訳で共用する。
 * ツールチップは position: fixed で、カーソルの右下に置き、画面の端では反転する(placeTooltip)。
 * contentKey は表示内容が変わった(大きさが変わりうる)ことを知らせる値で、変わるたびに位置を測り直す。
 * キーボードのフォーカスで出すときは、フォーカスした要素の右下に出す。
 * 押して内訳のダイアログを開くときは skipFocusOnce を呼ぶ。ダイアログを閉じるとフォーカスが戻るが、
 * そのときにツールチップを出し直さないため。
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
  const skipRef = useRef<Element | null>(null)
  const skipFocusOnce = useCallback((element: Element) => {
    skipRef.current = element
  }, [])
  /** フォーカスでツールチップを出すときに呼ぶ。出さない(閉じて戻ってきた)ときは false */
  const followFocus = useCallback((event: FocusEvent) => {
    if (skipRef.current === event.currentTarget) {
      skipRef.current = null
      return false
    }
    const box = event.currentTarget.getBoundingClientRect()
    setPointer({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    return true
  }, [])

  const style: CSSProperties = { position: 'fixed', left: position.left, top: position.top }
  return { ref, style, followMouse, followFocus, skipFocusOnce }
}
