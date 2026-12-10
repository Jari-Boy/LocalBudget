// @vitest-environment jsdom
/**
 * ScrollHideBar(スクロールに連動して少しずつ隠れ・出る絞り込み欄の枠、計画Issue #355)のコンポーネントテスト。
 * ページのスクロール(window)の量だけ、欄が上へ動いて隠れ(下スクロール)・出てくる(上スクロール)こと、
 * 見えている高さを、祖先の CSS 変数 --scroll-hide-visible-h に伝えること(下に固定する要素が追従する)、
 * 欄の中にフォーカスがある間・選択欄の一覧が開いている間・固定位置に付いていない間は隠れないこと、
 * 隠れている欄にフォーカスが入ったら全部出ること、取り外すと変数が消えることを検証する。
 * ResizeObserver・スクロール位置・要素の位置と高さは jsdom に無い(または0固定)ため、テスト内で差し替える。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrollHideBar, SCROLL_HIDE_VISIBLE_HEIGHT_VAR } from './ScrollHideBar'

const BAR_HEIGHT = 120

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(BAR_HEIGHT)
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
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top,
    bottom: top + BAR_HEIGHT,
    left: 0,
    right: 0,
    width: 0,
    height: BAR_HEIGHT,
    x: 0,
    y: top,
    toJSON() {},
  })
}

const bar = () => screen.getByTestId('bar')
const inner = () => bar().firstElementChild as HTMLElement
const scope = () => screen.getByTestId('scope')
const visibleHeight = () => scope().style.getPropertyValue(SCROLL_HIDE_VISIBLE_HEIGHT_VAR)

/** ページの先頭ではなく、すでに300pxスクロールした位置から始める(先頭付近では常に全部出す決まりのため) */
function renderBar() {
  Object.defineProperty(window, 'scrollY', { value: 300, configurable: true })
  return render(
    <div data-testid="scope" className="scope">
      <ScrollHideBar top="10px" scopeSelector=".scope" data-testid="bar">
        <input aria-label="摘要で検索" />
        <button type="button" aria-expanded="false">
          科目
        </button>
      </ScrollHideBar>
    </div>,
  )
}

describe('ScrollHideBar', () => {
  it('はじめは全部出ていて、見えている高さは欄の高さ', () => {
    placeAt(10)
    renderBar()

    expect(bar()).toHaveAttribute('data-hidden', 'false')
    expect(visibleHeight()).toBe('120px')
  })

  it('下へスクロールした分だけ、欄が上へ動いて少しずつ隠れる', () => {
    placeAt(10)
    renderBar()

    scrollTo(330)

    expect(inner().style.transform).toBe('translateY(-30px)')
    expect(visibleHeight()).toBe('90px')
    expect(bar()).toHaveAttribute('data-hidden', 'false')
  })

  it('欄の高さ以上スクロールすると全部隠れ(data-hidden="true")、見えている高さは0になる', () => {
    placeAt(10)
    renderBar()

    scrollTo(500)

    expect(bar()).toHaveAttribute('data-hidden', 'true')
    expect(visibleHeight()).toBe('0px')
  })

  it('隠れたあと、上へスクロールした分だけ少しずつ出てくる(ほんの少しの上スクロールでも、その分だけ出る)', () => {
    placeAt(10)
    renderBar()
    scrollTo(500)

    scrollTo(470)

    expect(visibleHeight()).toBe('30px')
    expect(bar()).toHaveAttribute('data-hidden', 'false')
    expect(bar().style.clipPath).toBe('inset(0 0 90px 0)')
  })

  it('上へ欄の高さ以上スクロールすると、全部出る', () => {
    placeAt(10)
    renderBar()
    scrollTo(500)

    scrollTo(300)

    expect(visibleHeight()).toBe('120px')
    expect(inner().style.transform).toBe('')
    expect(bar().style.clipPath).toBe('')
  })

  it('欄の中にフォーカスがある間は、下へスクロールしても隠れない', () => {
    placeAt(10)
    renderBar()
    screen.getByLabelText('摘要で検索').focus()

    scrollTo(500)

    expect(visibleHeight()).toBe('120px')
  })

  it('選択欄の一覧が開いている(aria-expanded="true")間は、下へスクロールしても隠れない', () => {
    placeAt(10)
    renderBar()
    screen.getByRole('button', { name: '科目' }).setAttribute('aria-expanded', 'true')

    scrollTo(500)

    expect(visibleHeight()).toBe('120px')
  })

  it('隠れているときにフォーカスが入ると、全部出る', () => {
    placeAt(10)
    renderBar()
    scrollTo(500)
    expect(bar()).toHaveAttribute('data-hidden', 'true')

    fireEvent.focusIn(screen.getByLabelText('摘要で検索'))

    expect(bar()).toHaveAttribute('data-hidden', 'false')
    expect(visibleHeight()).toBe('120px')
  })

  it('固定位置に付いていない(画面の上端より下にある)間は、下へスクロールしても隠れない', () => {
    placeAt(300)
    renderBar()

    scrollTo(500)

    expect(visibleHeight()).toBe('120px')
  })

  it('取り外すと、見えている高さの変数を消す', () => {
    placeAt(10)
    renderBar()
    const target = scope()

    cleanup()

    expect(target.style.getPropertyValue(SCROLL_HIDE_VISIBLE_HEIGHT_VAR)).toBe('')
  })
})
