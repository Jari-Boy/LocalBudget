// @vitest-environment jsdom
/**
 * WebSearchButton(明細取込の摘要の横の虫眼鏡、計画Issue #283・#334 項目4)のコンポーネントテスト。
 * 初めて押したときだけ「摘要を Google に送ります」の確認ダイアログを出し、同意すると新しいタブでGoogleの検索を開いて
 * 確認済みを記録すること、キャンセル(ボタン・Escape)では開かず記録もしないこと、確認済みなら直接開くことを確認する。
 * 画面を表示しただけでは何も送らないこと、支援技術から名前で取得できること(摘要をGoogleに送る旨を含む)も確認する。
 * ダイアログは、開くとフォーカスが中(キャンセル)に移り、Tabは中を巡回し、Escapeは中で処理して他へ渡さず、閉じるとフォーカスが虫眼鏡に戻ること(計画Issue #334の評価の指摘)も確認する。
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

  it('Escape(ダイアログ内のフォーカスから)でもキャンセルになり、検索を開かず、確認済みにもしない。このEscapeは他の処理(選択の解除など)に渡さない', () => {
    fireEvent.click(renderButton())
    const dialog = screen.getByRole('dialog')
    const notPrevented = fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(notPrevented).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(open).not.toHaveBeenCalled()
    expect(localStorage.getItem('localbudget:web-search-confirmed')).toBeNull()
  })

  it('開くと、フォーカスがダイアログの中(安全側の「キャンセル」)に移る', () => {
    fireEvent.click(renderButton())
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveFocus()
  })

  it('閉じる(キャンセル・Escape・同意のいずれでも)と、フォーカスが虫眼鏡のボタンへ戻る', () => {
    const button = renderButton()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(button).toHaveFocus()

    fireEvent.click(button)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(button).toHaveFocus()

    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Google で検索する' }))
    expect(button).toHaveFocus()
  })

  it('Tabはダイアログの中を巡回し、背面(虫眼鏡のボタンなど)へ出ない', () => {
    fireEvent.click(renderButton())
    const cancel = screen.getByRole('button', { name: 'キャンセル' })
    const submit = screen.getByRole('button', { name: 'Google で検索する' })
    submit.focus()
    expect(fireEvent.keyDown(submit, { key: 'Tab' })).toBe(false)
    expect(cancel).toHaveFocus()
    expect(fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(submit).toHaveFocus()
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
