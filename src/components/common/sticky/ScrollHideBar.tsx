import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { initialScrollHideState, nextScrollHideState } from './scrollHideModel'
import './ScrollHideBar.css'

/** 見えている高さ(px)を入れる CSS 変数の名前。`scopeSelector` で選んだ祖先に入れ、その下の固定要素の位置の計算(calc)が使う */
export const SCROLL_HIDE_VISIBLE_HEIGHT_VAR = '--scroll-hide-visible-h'

export interface ScrollHideBarProps {
  /** 固定する位置(CSS の `top`。タブの行などの高さを含む calc でもよい) */
  top: string
  /**
   * 見えている高さ(全部隠れているときは0、取り外すと変数ごと消す)を、CSS 変数 `--scroll-hide-visible-h` として入れる祖先の選択子。
   * 下に固定する要素(表の見出しの複製・右のパネルなど)の `top` を、欄の見えている分に追従させるために使う。
   * 親の画面を再描画せずに済むよう、React の状態ではなく DOM に直接入れる。
   */
  scopeSelector?: string
  id?: string
  className?: string
  'data-testid'?: string
  children: ReactNode
}

/**
 * 絞り込み欄を、画面の上部(`top`)に固定し、スクロールに連動して少しずつ隠し・出す(計画Issue #355)。
 * 下へスクロールした分だけ、欄が上へ動いて隠れていき、上へスクロールした分だけ出てくる(アニメーションの遅れはない)。
 * 欄の元の場所(枠の高さ)は保ったまま、中身を動かして見える部分だけを切り出す。高さを変えないので、隠しても表の位置・
 * ページのスクロール位置は動かず、「隠す→高さが変わる→スクロール量が変わる→再び反応する」という循環は起きない。
 * 隠れた部分は枠ごと切り取る(clip-path)ので、下の行を押せる。
 * 隠さないとき: 欄の中にフォーカスがあるとき・選択欄の一覧(aria-expanded="true")が開いているとき・固定位置に付いていないとき・ページの先頭付近。
 * 隠れている欄にフォーカスが入ったら、全部出す(キーボード操作でも届く)。隠れた量の計算は scrollHideModel の純粋関数。
 * 全部隠れたとき(隠れた量が欄の高さ以上)は data-hidden="true"。
 */
export function ScrollHideBar({ top, scopeSelector, id, className, 'data-testid': testId, children }: ScrollHideBarProps) {
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (outer === null || inner === null) return
    const scope = scopeSelector === undefined ? null : outer.closest<HTMLElement>(scopeSelector)
    let state = initialScrollHideState(window.scrollY)

    /** 隠れた量を DOM に反映する。欄の高さが変わっていても、高さに収める */
    const apply = () => {
      const height = outer.offsetHeight
      const hidden = Math.min(state.offset, height)
      inner.style.transform = hidden > 0 ? `translateY(${-hidden}px)` : ''
      // 見える部分(上から height - hidden)だけを残す。隠れた分は、中身も枠の背景も切り取って、下の行が見え・押せるようにする
      outer.style.clipPath = hidden > 0 ? `inset(0 0 ${hidden}px 0)` : ''
      outer.style.overflow = hidden > 0 ? 'hidden' : ''
      outer.dataset.hidden = String(height > 0 && hidden >= height)
      scope?.style.setProperty(SCROLL_HIDE_VISIBLE_HEIGHT_VAR, `${height - hidden}px`)
    }
    const evaluate = (focused = false) => {
      const stickyTop = Number.parseFloat(getComputedStyle(outer).top) || 0
      state = nextScrollHideState(state, window.scrollY, {
        height: outer.offsetHeight,
        topLimit: 0,
        canHide: outer.getBoundingClientRect().top <= stickyTop + 1,
        keepVisible: focused || outer.contains(document.activeElement) || outer.querySelector('[aria-expanded="true"]') !== null,
      })
      apply()
    }
    const onScroll = () => evaluate()
    const onFocusIn = () => evaluate(true)

    apply()
    window.addEventListener('scroll', onScroll, { passive: true })
    outer.addEventListener('focusin', onFocusIn)
    // 欄の高さが変わったとき(条件の追加・借方貸方の切り替えなど)も、見えている高さの変数を更新する
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply)
    observer?.observe(outer)
    return () => {
      window.removeEventListener('scroll', onScroll)
      outer.removeEventListener('focusin', onFocusIn)
      observer?.disconnect()
      scope?.style.removeProperty(SCROLL_HIDE_VISIBLE_HEIGHT_VAR)
    }
  }, [scopeSelector])

  return (
    <div
      ref={outerRef}
      id={id}
      data-testid={testId}
      data-hidden="false"
      className={className === undefined ? 'scroll-hide-bar' : `${className} scroll-hide-bar`}
      style={{ top }}
    >
      <div ref={innerRef} className="scroll-hide-bar__inner">
        {children}
      </div>
    </div>
  )
}
