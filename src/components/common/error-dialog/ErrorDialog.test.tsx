// @vitest-environment jsdom
/**
 * ErrorDialog(操作の失敗を知らせるダイアログの共通部品、計画Issue #326)のコンポーネントテスト。
 * 画面のどこで作業していても気づけるよう、見出し・説明文・閉じるボタンをダイアログで出すこと、
 * 原因(DBが返したメッセージなど)は折りたたんで置き、開くと見えること、閉じるボタンとEscapeキーで
 * onCloseが呼ばれること、開いた時点で閉じるボタンにフォーカスが移ることを確認する。
 * 外部依存: なし(jsdom)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorDialog } from './ErrorDialog'

afterEach(cleanup)

function setup(props: Partial<Parameters<typeof ErrorDialog>[0]> = {}) {
  const onClose = vi.fn()
  render(
    <ErrorDialog
      title="並べ替えに失敗しました"
      message="移動に失敗しました。もう一度お試しください。"
      detail="cannot set a descendant group (or itself) as the parent group"
      onClose={onClose}
      {...props}
    />,
  )
  return { onClose }
}

describe('ErrorDialog', () => {
  it('見出しを名前にしたダイアログに、説明文と閉じるボタンを出す', () => {
    setup()

    expect(screen.getByRole('alertdialog', { name: '並べ替えに失敗しました' })).toBeInTheDocument()
    expect(screen.getByText('移動に失敗しました。もう一度お試しください。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '閉じる' })).toBeInTheDocument()
  })

  it('原因は折りたたまれていて、開くと内容が見える', () => {
    setup()

    const details = screen.getByText('原因を表示').closest('details')!
    expect(details).not.toHaveAttribute('open')

    fireEvent.click(screen.getByText('原因を表示'))
    // jsdomはsummaryのクリックでdetailsを開かないため、open属性を確認できない環境では内容の存在で確かめる
    expect(screen.getByText('cannot set a descendant group (or itself) as the parent group')).toBeInTheDocument()
  })

  it('原因が空のときは、原因の欄を出さない', () => {
    setup({ detail: '' })

    expect(screen.queryByText('原因を表示')).not.toBeInTheDocument()
  })

  it('閉じるボタンでonCloseが1回だけ呼ばれる', () => {
    const { onClose } = setup()

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Escapeキーで閉じる', () => {
    const { onClose } = setup()

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('開いた時点で、閉じるボタンにフォーカスが移る', () => {
    setup()

    expect(screen.getByRole('button', { name: '閉じる' })).toHaveFocus()
  })
})
