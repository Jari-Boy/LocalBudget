// @vitest-environment jsdom
/**
 * WebSearchButton(明細取込の摘要の横の虫眼鏡、計画Issue #283・#334 項目4)のコンポーネントテスト。
 * 初めて押したときだけ「摘要を Google に送ります」の確認ダイアログを出し、同意すると新しいタブでGoogleの検索を開いて
 * 確認済みを記録すること、キャンセル(ボタン・Escape)では開かず記録もしないこと、確認済みなら直接開くことを確認する。
 * 画面を表示しただけでは何も送らないこと、支援技術から名前で取得できること(摘要をGoogleに送る旨を含む)も確認する。
 * 外部依存: なし(window.openはモック)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { WebSearchButton } from './WebSearchButton'

let open: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  localStorage.clear()
  open = vi.spyOn(window, 'open').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderButton(desc = 'ＡＭＡＺＯＮ．ＣＯ．ＪＰ') {
  render(
    <I18nextProvider i18n={i18n}>
      <WebSearchButton description={desc} />
    </I18nextProvider>,
  )
  return screen.getByRole('button', { name: `「${desc}」をGoogleで検索(摘要を Google に送ります)` })
}

describe('WebSearchButton', () => {
  it('表示しただけでは、ダイアログも出さず、検索もしない', () => {
    renderButton()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).not.toHaveBeenCalled()
  })

  it('ボタンのtooltipに、摘要をGoogleに送る旨がある', () => {
    expect(renderButton()).toHaveAttribute('title', 'Googleで検索(摘要を Google に送ります)')
  })

  it('初めて押すと、検索する摘要と、問題点を書いた確認ダイアログが出て、まだ検索しない', () => {
    fireEvent.click(renderButton('スーパー'))
    const dialog = screen.getByRole('dialog', { name: '摘要を Google に送ります' })
    expect(dialog).toHaveTextContent('「スーパー」を Google で検索します。')
    expect(dialog).toHaveTextContent('振込先の個人名')
    expect(dialog).toHaveTextContent('検索履歴')
    expect(dialog).toHaveTextContent('この端末の外へ出るのは、この操作だけ')
    expect(open).not.toHaveBeenCalled()
  })

  it('「Googleで検索する」を押すと、新しいタブ(noopener,noreferrer)でその摘要の検索を開き、ダイアログを閉じる', () => {
    fireEvent.click(renderButton('スーパー'))
    fireEvent.click(screen.getByRole('button', { name: 'Google で検索する' }))
    expect(open).toHaveBeenCalledTimes(1)
    const [url, target, features] = open.mock.calls[0] as [string, string, string]
    expect(new URL(url).origin + new URL(url).pathname).toBe('https://www.google.com/search')
    expect(new URL(url).searchParams.get('q')).toBe('スーパー')
    expect(target).toBe('_blank')
    expect(features.split(',')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('同意したあとは、押すとダイアログなしで直接検索を開く', () => {
    const button = renderButton('スーパー')
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Google で検索する' }))
    open.mockClear()
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('確認済みの記録は、再読み込み後(localStorage)にも残る', () => {
    localStorage.setItem('localbudget:web-search-confirmed', 'yes')
    fireEvent.click(renderButton('スーパー'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('「キャンセル」では検索を開かず、確認済みにもしない(次に押したらまた出る)', () => {
    const button = renderButton()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('Escapeでもキャンセルになり、検索を開かない', () => {
    fireEvent.click(renderButton())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).not.toHaveBeenCalled()
  })

  it('押しても、親(表の行)のクリックには伝わらない', () => {
    const onRowClick = vi.fn()
    render(
      <I18nextProvider i18n={i18n}>
        <div onClick={onRowClick}>
          <WebSearchButton description="スーパー" />
        </div>
      </I18nextProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: /スーパー/ }))
    expect(onRowClick).not.toHaveBeenCalled()
  })
})
