// @vitest-environment jsdom
/**
 * 画面上部に固定する警告の置き場(StickyBanners)のテスト(計画Issue #413)。
 * 複数タブの警告(ReadOnlyBanner)と外部更新の警告(ExternalChangeBanner)を1つの固定コンテナにまとめ、
 * スクロールしても上部に残す。コンテナの高さは CSS 変数 --sticky-banner-h として文書のルートに入れ、
 * 既存の固定要素(タブ・表の見出しなど)がバナーの下に潜り込まないよう、その分だけ下にずらすために使う。
 * 外部依存: なし。高さは offsetHeight と ResizeObserver の偽物で与える(jsdom はレイアウトを持たないため)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StickyBanners } from './StickyBanners'

let height = 0
let notify: () => void = () => {}

beforeEach(() => {
  height = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.documentElement.style.removeProperty('--sticky-banner-h')
})

function bannerHeightVar() {
  return document.documentElement.style.getPropertyValue('--sticky-banner-h')
}

describe('StickyBanners', () => {
  it('子の警告をそのまま表示する', () => {
    render(
      <StickyBanners>
        <div role="alert">警告A</div>
        <div role="alert">警告B</div>
      </StickyBanners>,
    )
    expect(screen.getAllByRole('alert')).toHaveLength(2)
  })

  it('固定用のクラスを持つコンテナに子を入れる', () => {
    const { container } = render(
      <StickyBanners>
        <div role="alert">警告</div>
      </StickyBanners>,
    )
    expect(container.firstElementChild).toHaveClass('sticky-banners')
  })

  it('警告が無いときは、バナーの高さ(--sticky-banner-h)を0pxにする', () => {
    render(<StickyBanners>{null}</StickyBanners>)
    expect(bannerHeightVar()).toBe('0px')
  })

  it('コンテナの高さを --sticky-banner-h として文書のルートに入れる', () => {
    height = 96
    render(
      <StickyBanners>
        <div role="alert">警告</div>
      </StickyBanners>,
    )
    expect(bannerHeightVar()).toBe('96px')
  })

  it('警告の出入りや折り返しで高さが変わると、変数も追従する', () => {
    height = 48
    render(
      <StickyBanners>
        <div role="alert">警告</div>
      </StickyBanners>,
    )
    expect(bannerHeightVar()).toBe('48px')
    height = 140
    act(() => notify())
    expect(bannerHeightVar()).toBe('140px')
  })

  it('画面から外れたら、変数を取り除く', () => {
    height = 60
    const { unmount } = render(
      <StickyBanners>
        <div role="alert">警告</div>
      </StickyBanners>,
    )
    unmount()
    expect(bannerHeightVar()).toBe('')
  })
})
