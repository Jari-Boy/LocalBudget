// @vitest-environment jsdom
/**
 * ツリー表(TreeTable)の、状態の列の有効/無効の目アイコン(計画Issue #322)のコンポーネントテスト。
 * stateColumnとnode.activeがあるとき、状態の列に目のボタン(有効=目、無効=斜線の目)が出て、押すとonToggleActiveを呼ぶこと、
 * 行の選択を起こさないこと、無効の行が薄く表示されること、activeが無い行(システム管理など)は文字のままであること、
 * stateColumnを渡さなければ従来の表のままであることを検証する。外部依存なし(汎用のノード型だけを受け取る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeTable, type TreeTableProps } from './TreeTable'
import type { TreeTableNode } from './treeTableModel'

afterEach(cleanup)

const leaf = (id: string, state: string, active: boolean | undefined): TreeTableNode => ({
  id,
  kind: 'leaf',
  category: 'asset',
  parentId: null,
  name: id,
  cells: ['共通', state],
  active,
})

const nodes: TreeTableNode[] = [
  leaf('cash', '有効', true),
  leaf('old-bank', '無効', false),
  leaf('initial-balance', 'システム管理', undefined),
]

function setup(props: Partial<TreeTableProps> = {}) {
  const onSelect = vi.fn()
  const onToggleActive = vi.fn()
  render(
    <TreeTable
      categories={[{ key: 'asset', name: '資産' }]}
      nodes={nodes}
      columns={['名義', '状態']}
      checkedIds={[]}
      selectedId={null}
      onSelect={onSelect}
      onCheckedChange={() => {}}
      onMove={() => {}}
      stateColumn={1}
      onToggleActive={onToggleActive}
      {...props}
    />,
  )
  return { onSelect, onToggleActive }
}

describe('TreeTable: 状態の列の目アイコン', () => {
  it('有効な行には「無効にする」、無効な行には「有効にする」の目のボタンが出る(名前・titleに行の名称を含む)', () => {
    setup()

    const enabled = screen.getByRole('button', { name: 'cashを無効にする' })
    expect(enabled).toHaveAttribute('title', '無効にする')
    expect(screen.getByRole('button', { name: 'old-bankを有効にする' })).toHaveAttribute('title', '有効にする')
  })

  it('activeが無い行(システム管理など)は、ボタンを出さず、文字のまま表示する', () => {
    setup()

    expect(screen.queryByRole('button', { name: /initial-balanceを/ })).not.toBeInTheDocument()
    expect(screen.getByText('システム管理')).toBeInTheDocument()
  })

  it('目のボタンを押すと、その行をonToggleActiveで通知し、行の選択(onSelect)は起こさない', () => {
    const { onSelect, onToggleActive } = setup()

    fireEvent.click(screen.getByRole('button', { name: 'cashを無効にする' }))

    expect(onToggleActive).toHaveBeenCalledWith(expect.objectContaining({ id: 'cash' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('無効の行は、薄く表示するための印(tree-table__row--inactive)が付く。有効の行には付かない', () => {
    setup()

    expect(screen.getByRole('button', { name: 'old-bank' }).closest('tr')).toHaveClass('tree-table__row--inactive')
    expect(screen.getByRole('button', { name: 'cash' }).closest('tr')).not.toHaveClass('tree-table__row--inactive')
  })

  it('stateColumnを渡さないときは、ボタンを出さず、従来どおり文字で表示する', () => {
    setup({ stateColumn: undefined })

    expect(screen.queryByRole('button', { name: /を無効にする|を有効にする/ })).not.toBeInTheDocument()
    expect(screen.getByText('無効')).toBeInTheDocument()
  })

  it('busyの間は、目のボタンを押せない', () => {
    setup({ stateBusy: true })

    expect(screen.getByRole('button', { name: 'cashを無効にする' })).toBeDisabled()
  })
})
