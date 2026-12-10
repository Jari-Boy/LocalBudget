import { useEffect, useRef, useState, type ReactNode } from 'react'
import { initialScrollHideState, nextScrollHideState, type ScrollHideState } from './scrollHideModel'
import { useElementHeight } from './useElementHeight'
import './ScrollHideBar.css'

/** 隠す・出すに必要な、同じ向きへのスクロール量(px)。小さな動きでは切り替えない */
const HIDE_THRESHOLD = 24

export interface ScrollHideBarProps {
  /** 固定する位置(CSS の `top`。タブの行などの高さを含む calc でもよい) */
  top: string
  /** 見えている高さ(隠れているときは0、取り外すと0)を伝える。下に固定する要素の位置を、欄の出入りに合わせるために使う */
  onVisibleHeightChange?: (height: number) => void
  id?: string
  className?: string
  'data-testid'?: string
  children: ReactNode
}

/**
 * 絞り込み欄を、画面の上部(`top`)に固定し、下へスクロールすると隠し、上へスクロールすると出す(計画Issue #355)。
 * 欄は元の場所(枠の高さ)を保ったまま、中身だけを動かして隠す。高さを変えないので、隠しても表の位置・ページのスクロール位置は
 * 動かず、隠す→高さが変わる→スクロール量が変わる、という循環は起きない。隠れている間は、枠は操作を受けつけない(下の行を押せる)。
 * 隠さないとき: 欄の中にフォーカスがあるとき・選択欄の一覧(aria-expanded="true")が開いているとき・固定位置に付いていないとき・ページの先頭付近。
 * 隠れている欄にフォーカスが入ったら、すぐ出す(キーボード操作でも届く)。判定は scrollHideModel の純粋関数。
 */
export function ScrollHideBar({ top, onVisibleHeightChange, id, className, 'data-testid': testId, children }: ScrollHideBarProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const height = useElementHeight(element)
  const [hidden, setHidden] = useState(false)
  const stateRef = useRef<ScrollHideState>(initialScrollHideState(0))
  const reportRef = useRef(onVisibleHeightChange)

  useEffect(() => {
    reportRef.current = onVisibleHeightChange
  })

  useEffect(() => {
    if (element === null) return
    stateRef.current = initialScrollHideState(window.scrollY)
    const evaluate = (focused = false) => {
      const stickyTop = Number.parseFloat(getComputedStyle(element).top) || 0
      const next = nextScrollHideState(stateRef.current, window.scrollY, {
        threshold: HIDE_THRESHOLD,
        topLimit: 0,
        canHide: element.getBoundingClientRect().top <= stickyTop + 1,
        keepVisible: focused || element.contains(document.activeElement) || element.querySelector('[aria-expanded="true"]') !== null,
      })
      stateRef.current = next
      setHidden(next.hidden)
    }
    const onScroll = () => evaluate()
    const onFocusIn = () => evaluate(true)
    window.addEventListener('scroll', onScroll, { passive: true })
    element.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('scroll', onScroll)
      element.removeEventListener('focusin', onFocusIn)
    }
  }, [element])

  const visibleHeight = hidden ? 0 : height
  useEffect(() => {
    reportRef.current?.(visibleHeight)
  }, [visibleHeight])
  useEffect(
    () => () => {
      reportRef.current?.(0)
    },
    [],
  )

  return (
    <div
      ref={setElement}
      id={id}
      data-testid={testId}
      data-hidden={hidden}
      className={className === undefined ? 'scroll-hide-bar' : `${className} scroll-hide-bar`}
      style={{ top }}
    >
      <div className="scroll-hide-bar__inner">{children}</div>
    </div>
  )
}
