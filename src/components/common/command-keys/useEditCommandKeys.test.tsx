// @vitest-environment jsdom
/**
 * 仕訳の編集画面の共通キー操作(useEditCommandKeys、計画Issue #411)のコンポーネントテスト。
 * 保存は Ctrl+Enter(入力欄の中でも効く)、キャンセルは Esc、仕訳の削除は Ctrl+Delete(入力欄・選択欄の外だけ)を検証する。
 * 日本語入力の変換中・他の部品が処理済み(preventDefault)・入れ子のダイアログの中は反応しないこと、
 * 対応する操作を渡さなければ何もしないことも確認する。外部依存なし(DOMのみ)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEditCommandKeys, type EditCommandKeysOptions } from './useEditCommandKeys'

afterEach(cleanup)

function Panel(props: EditCommandKeysOptions & { withNestedDialog?: boolean }) {
  const { onKeyDown } = useEditCommandKeys(props)
  return (
    <section aria-label="パネル" onKeyDown={onKeyDown}>
      <input aria-label="摘要" />
      <select aria-label="科目">
        <option>a</option>
      </select>
      <button type="button">余白のボタン</button>
      {props.withNestedDialog === true && (
        <div role="dialog" aria-modal="true" aria-label="確認">
          <button type="button">確認のボタン</button>
        </div>
      )}
    </section>
  )
}

describe('useEditCommandKeys', () => {
  it('Ctrl+Enter で、入力欄の中でも保存する(Cmd+Enter も同じ)', () => {
    const onSave = vi.fn()
    render(<Panel onSave={onSave} />)
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Enter', metaKey: true })
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('Enter だけ・Ctrl+Shift+Enter では保存しない', () => {
    const onSave = vi.fn()
    render(<Panel onSave={onSave} />)
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Enter' })
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Enter', ctrlKey: true, shiftKey: true })
    expect(onSave).not.toHaveBeenCalled()
  })

  it('Esc でキャンセルする。他の部品が処理済み(preventDefault)の Esc は無視する', () => {
    const onCancel = vi.fn()
    render(<Panel onCancel={onCancel} />)
    fireEvent.keyDown(screen.getByText('余白のボタン'), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)

    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    screen.getByText('余白のボタン').dispatchEvent(handled)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('Ctrl+Delete は、入力欄・選択欄にフォーカスがあるときは削除せず、それ以外では削除を開く', () => {
    const onDelete = vi.fn()
    render(<Panel onDelete={onDelete} />)
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Delete', ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText('科目'), { key: 'Delete', ctrlKey: true })
    expect(onDelete).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByText('余白のボタン'), { key: 'Delete', ctrlKey: true })
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('Delete だけ(Ctrl なし)では削除しない', () => {
    const onDelete = vi.fn()
    render(<Panel onDelete={onDelete} />)
    fireEvent.keyDown(screen.getByText('余白のボタン'), { key: 'Delete' })
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('日本語入力の変換中は、どのキーにも反応しない', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    render(<Panel onSave={onSave} onCancel={onCancel} />)
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Enter', ctrlKey: true, isComposing: true })
    fireEvent.keyDown(screen.getByLabelText('摘要'), { key: 'Escape', keyCode: 229 })
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('パネルの中の入れ子のダイアログ(確認など)の中のキーには反応しない', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    render(<Panel onSave={onSave} onCancel={onCancel} withNestedDialog />)
    fireEvent.keyDown(screen.getByText('確認のボタン'), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(screen.getByText('確認のボタン'), { key: 'Escape' })
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('対応する操作を渡さなかったキーは、何もせず握りつぶさない(preventDefault しない)', () => {
    render(<Panel />)
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })
    screen.getByLabelText('摘要').dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
})
