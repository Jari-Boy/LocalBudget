// @vitest-environment jsdom
/**
 * 右クリックのメニュー部品(TreeContextMenu)のコンポーネントテスト。計画Issue #411 で足した、
 * (1)項目の右にショートカットのキー(shortcut)を併記できる、(2)選べない項目(disabled)は押しても操作せず閉じない、
 * (3)disabled の項目は ↑↓ の移動の対象から外れる、を検証する。従来の動き(押すと操作して閉じる)も確認する。
 * 外部依存なし(DOMのみ)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeContextMenu } from './TreeContextMenu'

afterEach(cleanup)

function renderMenu(overrides: { onCopy?: () => void; onPaste?: () => void; onClose?: () => void } = {}) {
  const onCopy = overrides.onCopy ?? vi.fn()
  const onPaste = overrides.onPaste ?? vi.fn()
  const onClose = overrides.onClose ?? vi.fn()
  render(
    <TreeContextMenu
      x={10}
      y={20}
      ariaLabel="明細行の操作"
      onClose={onClose}
      sections={[
        {
          heading: '1行を選択中',
          items: [
            { label: 'コピー', shortcut: 'Ctrl+C', onSelect: onCopy },
            { label: '上書き貼り付け', shortcut: 'Ctrl+V', disabled: true, onSelect: onPaste },
          ],
        },
      ]}
    />,
  )
  return { onCopy, onPaste, onClose }
}

describe('TreeContextMenu', () => {
  it('項目を押すと操作を実行してから閉じる', () => {
    const { onCopy, onClose } = renderMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /コピー/ }))
    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shortcut を渡した項目には、項目名の右にキーが併記される', () => {
    renderMenu()
    expect(screen.getByRole('menuitem', { name: /コピー/ })).toHaveTextContent('Ctrl+C')
    expect(screen.getByRole('menuitem', { name: /上書き貼り付け/ })).toHaveTextContent('Ctrl+V')
  })

  it('disabled の項目は無効になり、押しても操作せず、メニューも閉じない', () => {
    const { onPaste, onClose } = renderMenu()
    const item = screen.getByRole('menuitem', { name: /上書き貼り付け/ })
    expect(item).toBeDisabled()
    fireEvent.click(item)
    expect(onPaste).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('↓ で項目を移るとき、disabled の項目は飛ばして先頭へ戻る', () => {
    renderMenu()
    const copy = screen.getByRole('menuitem', { name: /コピー/ })
    expect(copy).toHaveFocus()
    fireEvent.keyDown(copy, { key: 'ArrowDown' })
    expect(copy).toHaveFocus()
  })

  it('shortcut も disabled も渡さない従来の項目は、これまでどおり表示・操作できる', () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    render(<TreeContextMenu x={0} y={0} ariaLabel="x" onClose={onClose} sections={[{ items: [{ label: 'すべて開く', onSelect }] }]} />)
    fireEvent.click(screen.getByRole('menuitem', { name: 'すべて開く' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
