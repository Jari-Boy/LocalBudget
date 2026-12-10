// @vitest-environment jsdom
/**
 * ScrollHideBar(下スクロールで隠れ、上スクロールで出る絞り込み欄の枠、計画Issue #355)のコンポーネントテスト。
 * ページのスクロール(window)の向きに応じて data-hidden が切り替わること、小さな動きでは切り替わらないこと、
 * 欄の中にフォーカスがある間・選択欄の一覧が開いている間は隠れないこと、固定位置に付いていない間は隠れないこと、
 * 見えている高さ(隠れているときは0)を onVisibleHeightChange で伝えることを検証する。
 * ResizeObserver・スクロール位置・要素の位置は jsdom に無い(または0固定)ため、テスト内で差し替える。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrollHideBar } from './ScrollHideBar'

let observerCallbacks: ResizeObserverCallback[] = []

beforeEach(() => {
  observerCallbacks = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        observerCallbacks.push(callback)
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120)
  scrollTo(0)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** ページのスクロール位置を変えて、scroll イベントを流す */
function scrollTo(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
  act(() => {
    window.dispatchEvent(new Event('scroll'))
  })
}

/** 欄の位置(画面の上端からの距離)。固定位置(top)に付いているかの判定に使う */
function placeAt(top: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 120, left: 0, right: 0, width: 0, height: 120, x: 0, y: top, toJSON() {} })
}

const bar = () => screen.getByTestId('bar')

/** ページの先頭ではなく、すでに100pxスクロールした位置から始める(先頭付近では常に出す決まりのため) */
function renderBar(onVisibleHeightChange?: (height: number) => void) {
  Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
  return render(
    <ScrollHideBar top="10px" onVisibleHeightChange={onVisibleHeightChange} data-testid="bar">
      <input aria-label="摘要で検索" />
      <button type="button" aria-expanded="false">
        科目
      </button>
    </ScrollHideBar>,
  )
}

describe('ScrollHideBar', () => {
  it('はじめは隠れていない', () => {
    placeAt(10)
    renderBar()

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('下へスクロールすると隠れ、上へスクロールすると出る', () => {
    placeAt(10)
    renderBar()

    scrollTo(160)
    expect(bar()).toHaveAttribute('data-hidden', 'true')

    scrollTo(100)
    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('小さなスクロールでは隠れない', () => {
    placeAt(10)
    renderBar()

    scrollTo(110)

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('欄の中にフォーカスがある間は、下へスクロールしても隠れない', () => {
    placeAt(10)
    renderBar()
    screen.getByLabelText('摘要で検索').focus()

    scrollTo(200)

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('選択欄の一覧が開いている(aria-expanded="true")間は、下へスクロールしても隠れない', () => {
    placeAt(10)
    renderBar()
    screen.getByRole('button', { name: '科目' }).setAttribute('aria-expanded', 'true')

    scrollTo(200)

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('隠れているときにフォーカスが入ると、すぐ出る', () => {
    placeAt(10)
    renderBar()
    scrollTo(200)
    expect(bar()).toHaveAttribute('data-hidden', 'true')

    fireEvent.focusIn(screen.getByLabelText('摘要で検索'))

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('固定位置に付いていない(画面の上端より下にある)間は、下へスクロールしても隠れない', () => {
    placeAt(300)
    renderBar()

    scrollTo(200)

    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('見えている高さを伝え、隠れているときは0を伝える', () => {
    placeAt(10)
    const onVisibleHeightChange = vi.fn()
    renderBar(onVisibleHeightChange)
    expect(onVisibleHeightChange).toHaveBeenLastCalledWith(120)

    scrollTo(200)

    expect(onVisibleHeightChange).toHaveBeenLastCalledWith(0)
  })

  it('取り外すと、見えている高さを0として伝える', () => {
    placeAt(10)
    const onVisibleHeightChange = vi.fn()
    const { unmount } = renderBar(onVisibleHeightChange)

    unmount()

    expect(onVisibleHeightChange).toHaveBeenLastCalledWith(0)
  })
})
