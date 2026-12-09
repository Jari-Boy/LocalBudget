// @vitest-environment jsdom
/**
 * 読み物を出すダイアログの土台(ModalDialog、計画Issue #339)のコンポーネントテスト。
 * 仕訳の詳細(割勘・精算・分析)と、分析の「対象の仕訳行」で共用する。
 * 名前つきの dialog であること、閉じる操作(閉じるボタン・Escape・背景のクリック)、
 * 重ねて開いたときは一番上だけが閉じること、閉じると開く前の要素にフォーカスが戻ること、
 * Escapeが画面の「Escで選択を全解除」に届かないこと、Tabがダイアログの中を巡ることを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEscapeToClear } from '../range-selection/useEscapeToClear'
import { ModalDialog } from './ModalDialog'

afterEach(cleanup)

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
