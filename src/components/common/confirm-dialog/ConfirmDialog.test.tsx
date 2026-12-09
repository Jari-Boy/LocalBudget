// @vitest-environment jsdom
/**
 * ConfirmDialog(はい/いいえの確認ダイアログの共通部品、計画Issue #231 フェーズ3)のコンポーネントテスト。
 * タイトルをダイアログの名前にして、説明文・実行ボタン・キャンセルを出すこと、ボタンの押下で呼び出し側のコールバックが
 * 1回だけ呼ばれること、Escapeキーでキャンセルになること、実行中(busy)は実行ボタンを押せないことを確認する。
 * 外部依存: なし(jsdom)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

afterEach(cleanup)

function setup(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <ConfirmDialog title="一時保存を破棄しますか" message="CSVと入力内容を削除します。" confirmLabel="破棄する" onConfirm={onConfirm} onCancel={onCancel} {...props} />,
  )
  return { onConfirm, onCancel }
}

describe('ConfirmDialog(中間の選択肢: alternative)', () => {
  it('alternative を渡すと、その選択肢・実行ボタン・キャンセルの順に並べ、押すとそのコールバックだけが呼ばれる', () => {
    const onAlternative = vi.fn()
    const { onConfirm, onCancel } = setup({ alternative: { label: '残す', onClick: onAlternative } })

    const labels = screen.getAllByRole('button').map((b) => b.textContent)
    expect(labels).toEqual(['残す', '破棄する', 'キャンセル'])
    fireEvent.click(screen.getByRole('button', { name: '残す' }))
    expect(onAlternative).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('alternative があるときは、穏やかな選択肢(alternative)を主のボタンにし、実行ボタンは主にしない', () => {
    setup({ alternative: { label: '残す', onClick: () => {} } })
    expect(screen.getByRole('button', { name: '残す' })).toHaveClass('confirm-dialog__button--primary')
    expect(screen.getByRole('button', { name: '破棄する' })).not.toHaveClass('confirm-dialog__button--primary')
  })

  it('alternative があるときは、3つのボタンが1行に収まるよう、幅の広いダイアログ(confirm-dialog--wide)にする', () => {
    setup({ alternative: { label: '残す', onClick: () => {} } })
    expect(screen.getByRole('dialog')).toHaveClass('confirm-dialog--wide')
  })

  it('alternative が無いときは、従来どおり実行ボタンが主のボタン', () => {
    setup()
    expect(screen.getByRole('button', { name: '破棄する' })).toHaveClass('confirm-dialog__button--primary')
  })
})

describe('ConfirmDialog(説明文の改行)', () => {
  it('説明文(文字列)に改行(\n)があれば、その位置で行を分けて表示する', () => {
    setup({ message: '1行目です。\n2行目です。\n3行目です。' })
    const message = screen.getByText(/1行目です。/)
    expect(message.querySelectorAll('br')).toHaveLength(2)
    expect(message).toHaveTextContent('1行目です。2行目です。3行目です。')
  })

  it('改行の無い説明文は、そのまま1つの文として表示する', () => {
    setup()
    expect(screen.getByText('CSVと入力内容を削除します。').querySelectorAll('br')).toHaveLength(0)
  })
})

describe('ConfirmDialog', () => {
  it('タイトルを名前にしたダイアログに、説明文・実行ボタン・キャンセルを出す', () => {
    setup()

    expect(screen.getByRole('dialog', { name: '一時保存を破棄しますか' })).toBeInTheDocument()
    expect(screen.getByText('CSVと入力内容を削除します。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '破棄する' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeInTheDocument()
  })

  it('実行ボタンでonConfirm、キャンセルでonCancelが、それぞれ1回だけ呼ばれる', () => {
    const { onConfirm, onCancel } = setup()

    fireEvent.click(screen.getByRole('button', { name: '破棄する' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('Escapeキーでキャンセルになる', () => {
    const { onCancel, onConfirm } = setup()

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('実行中(busy)は、実行ボタンを押せない', () => {
    setup({ busy: true })

    expect(screen.getByRole('button', { name: '破棄する' })).toBeDisabled()
  })

  it('キャンセルのラベルを変えられる', () => {
    setup({ cancelLabel: 'やめる' })

    expect(screen.getByRole('button', { name: 'やめる' })).toBeInTheDocument()
  })
})

describe('ConfirmDialog の初期フォーカス', () => {
  it('focusConfirmを渡すと、開いた時点で実行ボタンにフォーカスが移る', () => {
    setup({ focusConfirm: true })

    expect(screen.getByRole('button', { name: '破棄する' })).toHaveFocus()
  })

  it('focusConfirmを渡さないときは、実行ボタンにフォーカスを移さない', () => {
    setup()

    expect(screen.getByRole('button', { name: '破棄する' })).not.toHaveFocus()
  })
})
