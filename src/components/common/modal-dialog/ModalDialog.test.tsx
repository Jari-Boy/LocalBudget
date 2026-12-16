// @vitest-environment jsdom
/**
 * 読み物を出すダイアログの土台(ModalDialog、計画Issue #339)のコンポーネントテスト。
 * 仕訳の詳細(割勘・精算・分析)と、分析の「対象の仕訳行」で共用する。
 * 名前つきの dialog であること、閉じる操作(閉じるボタン・Escape・背景のクリック)、
 * 重ねて開いたときは一番上だけが閉じること、閉じると開く前の要素にフォーカスが戻ること、
 * Escapeが画面の「Escで選択を全解除」に届かないこと、Tabがダイアログの中を巡ること、固定表示の親の重なりの層に閉じ込められないよう
 * body直下に出すこと(計画Issue #403)を検証する。外部依存: CSSファイルの読み取りのみ。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useEscapeToClear } from '../range-selection/useEscapeToClear'
import { ModalDialog } from './ModalDialog'

afterEach(cleanup)

describe('ModalDialog: 親の重なりの層に閉じ込められない(計画Issue #403)', () => {
  it('ダイアログは、呼び出し元の親の要素の中ではなく、画面の直下(body)に出す(固定表示の親の層に隠れない)', () => {
    // 右の詳細パネルのような position: sticky の親は、独立した重なりの層を作る。その中のダイアログは、中で z-index を大きくしても、
    // 層の外にある固定のタブ行・絞り込み欄より手前に出せない。そのため、親の要素の外に出す
    const { container } = render(
      <div data-testid="sticky-parent">
        <ModalDialog title="関連付ける仕訳を選ぶ" onClose={() => {}}>
          <p>中身</p>
        </ModalDialog>
      </div>,
    )
    const backdrop = screen.getByTestId('modal-backdrop')
    expect(backdrop.parentElement).toBe(document.body)
    expect(container.contains(backdrop)).toBe(false)
    expect(screen.getByTestId('sticky-parent')).not.toContainElement(backdrop)
  })

  it('画面の外(body直下)に出しても、画面と同じフォントで表示する(フォントは .app-shell が持つため、背景の要素に持たせる)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/common/modal-dialog/ModalDialog.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = css.match(/(?:^|\})\s*\.modal-dialog__backdrop\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toMatch(/font-family:\s*var\(--font-sans\)/)
  })

  it('ダイアログを閉じる(アンマウントする)と、body直下の要素も残らない', () => {
    const { unmount } = render(
      <ModalDialog title="一覧" onClose={() => {}}>
        <p>中身</p>
      </ModalDialog>,
    )
    unmount()
    expect(screen.queryByTestId('modal-backdrop')).not.toBeInTheDocument()
  })
})

describe('ModalDialog', () => {
  it('渡した名前のdialogとして、見出しと中身と「閉じる」ボタンを出し、ボタンにフォーカスを置く', () => {
    render(
      <ModalDialog title="7月の内訳" onClose={() => {}}>
        <p>中身</p>
      </ModalDialog>,
    )
    const dialog = screen.getByRole('dialog', { name: '7月の内訳' })
    expect(within(dialog).getByRole('heading', { name: '7月の内訳' })).toBeInTheDocument()
    expect(within(dialog).getByText('中身')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus()
  })

  it('「閉じる」ボタン・Escape・背景のクリックで閉じる', () => {
    const onClose = vi.fn()
    render(
      <ModalDialog title="一覧" onClose={onClose}>
        <p>中身</p>
      </ModalDialog>,
    )
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByTestId('modal-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('ダイアログの中をクリックしても閉じない', () => {
    const onClose = vi.fn()
    render(
      <ModalDialog title="一覧" onClose={onClose}>
        <p>中身</p>
      </ModalDialog>,
    )
    fireEvent.click(screen.getByText('中身'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('重ねて開いたときは、Escapeで一番上のダイアログだけを閉じる', () => {
    const closeLower = vi.fn()
    const closeUpper = vi.fn()
    function Stack() {
      const [upper, setUpper] = useState(false)
      return (
        <>
          <ModalDialog title="下" onClose={closeLower}>
            <button type="button" onClick={() => setUpper(true)}>
              重ねる
            </button>
          </ModalDialog>
          {upper && (
            <ModalDialog title="上" onClose={closeUpper}>
              <p>上の中身</p>
            </ModalDialog>
          )}
        </>
      )
    }
    render(<Stack />)
    fireEvent.click(screen.getByRole('button', { name: '重ねる' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closeUpper).toHaveBeenCalledTimes(1)
    expect(closeLower).not.toHaveBeenCalled()
  })

  it('別の部品のダイアログ(ModalDialog ではない aria-modal の dialog)の中のEscapeでは、下のダイアログを閉じず、そのダイアログに任せる', () => {
    const closeLower = vi.fn()
    const onOther = vi.fn()
    render(
      <>
        <ModalDialog title="下" onClose={closeLower}>
          <p>下の中身</p>
        </ModalDialog>
        <div role="dialog" aria-modal="true" aria-label="仕訳を編集" onKeyDown={(e) => e.key === 'Escape' && onOther()}>
          <input aria-label="摘要" />
        </div>
      </>,
    )
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Escape' })
    expect(onOther).toHaveBeenCalledTimes(1)
    expect(closeLower).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Tab' })
    expect(screen.getByLabelText('摘要')).toBeInTheDocument()
  })

  it('閉じると、開く前にフォーカスしていた要素にフォーカスを戻す', () => {
    function Opener() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            開く
          </button>
          {open && (
            <ModalDialog title="一覧" onClose={() => setOpen(false)}>
              <p>中身</p>
            </ModalDialog>
          )}
        </>
      )
    }
    render(<Opener />)
    const opener = screen.getByRole('button', { name: '開く' })
    opener.focus()
    fireEvent.click(opener)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(opener).toHaveFocus()
  })
})

describe('ModalDialog(背後の画面との切り分け)', () => {
  it('フォーカスがbodyにあるときのEscapeでも、画面の「Escで選択を全解除」は動かさず、ダイアログだけを閉じる', () => {
    const onClear = vi.fn()
    const onClose = vi.fn()
    function Screen() {
      useEscapeToClear(onClear)
      return (
        <ModalDialog title="一覧" onClose={onClose}>
          <p>中身</p>
        </ModalDialog>
      )
    }
    render(<Screen />)
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onClear).not.toHaveBeenCalled()
  })

  it('Tabはダイアログの中を巡り、背後の画面へ出ない', () => {
    render(
      <>
        <button type="button">背後</button>
        <ModalDialog title="一覧" onClose={() => {}}>
          <button type="button">中の操作</button>
        </ModalDialog>
      </>,
    )
    const inner = screen.getByRole('button', { name: '中の操作' })
    const close = screen.getByRole('button', { name: '閉じる' })
    const body = inner.parentElement as HTMLElement
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(body).toHaveFocus()
    fireEvent.keyDown(body, { key: 'Tab' })
    expect(inner).toHaveFocus()
    fireEvent.keyDown(inner, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })
    expect(inner).toHaveFocus()
  })

  it('操作の無い長い中身でも、Tabで本体に移れる(キーボードでスクロールできる)', () => {
    render(
      <ModalDialog title="一覧" onClose={() => {}}>
        <p>長い中身</p>
      </ModalDialog>,
    )
    const body = screen.getByText('長い中身').parentElement as HTMLElement
    expect(body).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(screen.getByRole('button', { name: '閉じる' }), { key: 'Tab', shiftKey: true })
    expect(body).toHaveFocus()
  })
})
