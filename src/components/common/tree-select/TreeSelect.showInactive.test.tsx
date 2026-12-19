// @vitest-environment jsdom
/**
 * 選択ツリー(TreeSelect)の「無効な項目も出す」指定(showInactive、計画Issue #439)のコンポーネントテスト。
 * 指定が無い入力の選択欄では無効な項目が検索にも出ないこと、絞り込み用に指定すると無効な項目が検索に出て選べること、
 * 無効な項目には「(無効)」の印と薄い表示(--inactive)が付くこと、バッジ(Close)を持つ項目には印を重ねないこと、
 * 有効な項目には印が付かないことを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeSelect } from './TreeSelect'
import type { TreeSelectCategory } from './treeSelectModel'

afterEach(cleanup)

const categories: TreeSelectCategory[] = [
  {
    key: 'expense',
    name: '費用',
    nodes: [
      { kind: 'item', value: '1', name: '家賃', isActive: true },
      { kind: 'item', value: '2', name: '旧サブスク', isActive: false },
      { kind: 'item', value: '3', name: '旧帰省', isActive: false, badge: 'Close' },
    ],
  },
]

function open(showInactive: boolean | undefined, onChange = vi.fn()) {
  render(<TreeSelect label="科目" categories={categories} value="" onChange={onChange} showInactive={showInactive} />)
  fireEvent.click(screen.getByRole('button', { name: /科目/ }))
  return onChange
}

describe('TreeSelect(showInactive)', () => {
  it('指定が無いときは、無効な項目を検索しても出ない', () => {
    open(undefined)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '旧' } })
    expect(screen.queryByText('旧サブスク')).not.toBeInTheDocument()
  })

  it('showInactiveのときは、無効な項目を検索で見つけて選べる', () => {
    const onChange = open(true)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '旧' } })
    fireEvent.click(screen.getByRole('button', { name: /旧サブスク/ }))
    expect(onChange).toHaveBeenCalledWith('2')
  })

  it('無効な項目には「(無効)」の印と薄い表示のクラスが付き、有効な項目には付かない', () => {
    open(true)
    const inactive = screen.getByRole('button', { name: /旧サブスク/ })
    expect(inactive).toHaveTextContent('旧サブスク(無効)')
    expect(inactive).toHaveClass('tree-select__item--inactive')
    const active = screen.getByRole('button', { name: '家賃' })
    expect(active).not.toHaveTextContent('(無効)')
    expect(active).not.toHaveClass('tree-select__item--inactive')
  })

  it('バッジ(Close)を持つ無効な項目には、「(無効)」を重ねない', () => {
    open(true)
    const closed = screen.getByRole('button', { name: /旧帰省/ })
    expect(closed).toHaveTextContent('Close')
    expect(closed).not.toHaveTextContent('(無効)')
  })
})
