// @vitest-environment jsdom
/**
 * 画面上部に固定する警告の置き場(StickyBanners)のテスト(計画Issue #413)。
 * 複数タブの警告(ReadOnlyBanner)と外部更新の警告(ExternalChangeBanner)を1つの固定コンテナにまとめ、
 * スクロールしても上部に残す。コンテナの高さは CSS 変数 --sticky-banner-h として文書のルートに入れ、
 * 既存の固定要素(タブ・表の見出しなど)がバナーの下に潜り込まないよう、その分だけ下にずらすために使う。
 * 外部依存: なし。高さは offsetHeight と ResizeObserver の偽物で与える(jsdom はレイアウトを持たないため)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import { ExternalChangeBanner } from '../settings/ExternalChangeBanner'
import { ReadOnlyBanner } from '../settings/ReadOnlyBanner'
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

describe('StickyBanners に実物の2本の警告を入れたとき', () => {
  /** 別のタブが書き込み中で、かつフォルダのファイルが外部で更新された状態(2本が同時に出る) */
  function renderBoth() {
    const getStatus = vi.fn(async () => ({ kind: 'folder' as const, folderName: '家計簿', writable: false, externalChange: true }))
    return render(
      <I18nextProvider i18n={i18n}>
        <StickyBanners>
          <ReadOnlyBanner storage={{ getStatus }} reload={() => {}} />
          <ExternalChangeBanner
            storage={{ getStatus }}
            backup={{ export: async () => new Uint8Array() }}
            download={() => {}}
            reload={() => {}}
          />
        </StickyBanners>
      </I18nextProvider>,
    )
  }

  it('複数タブの警告と外部更新の警告が、同じ固定コンテナの中に縦に並ぶ', async () => {
    const { container } = renderBoth()
    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(2)
    const banners = container.querySelector('.sticky-banners')!
    expect(banners).toContainElement(alerts[0])
    expect(banners).toContainElement(alerts[1])
    expect(alerts[0]).toHaveTextContent('別のタブでこのアプリを開いています')
    expect(alerts[1]).toHaveTextContent('保存を停止しています')
  })

  it('外部更新の確認ダイアログは、固定コンテナの外(body直下)に出る(重なり順をバナーに閉じ込めないため)', async () => {
    const { container } = renderBoth()
    const alerts = await screen.findAllByRole('alert')
    fireEvent.click(within(alerts[1]).getByRole('button', { name: 'フォルダのファイルを開き直す' }))
    const dialog = screen.getByRole('dialog')
    expect(container.querySelector('.sticky-banners')).not.toContainElement(dialog)
    expect(document.body).toContainElement(dialog)
  })
})
