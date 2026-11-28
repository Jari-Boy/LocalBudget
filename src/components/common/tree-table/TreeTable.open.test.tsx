// @vitest-environment jsdom
/**
 * ツリー表(TreeTable)のグループの開閉(計画Issue #322)のコンポーネントテスト。
 * defaultOpen(初期の開閉)、選んでいる行の祖先の自動展開、expandAll(検索中)、グループ行・区分見出し行の右クリック(と
 * Shift+F10・メニューキー)で出る「すべて展開/すべて折りたたむ」のメニューとその操作、葉の行では標準メニューを邪魔しないことを検証する。
 * 外部依存なし(汎用のノード型だけを受け取る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TreeTable, type TreeTableProps } from './TreeTable'
import type { TreeTableNode } from './treeTableModel'

afterEach(cleanup)

const node = (id: string, kind: 'group' | 'leaf', parentId: string | null): TreeTableNode => ({
  id,
  kind,
  category: 'asset',
  parentId,
  name: id,
  cells: [],
})

/** cash(グループ) > bank(グループ) > bank-a(葉)、cash > wallet(葉)、invest(グループ) > fund(葉)、free(最上位の葉) */
const nodes: TreeTableNode[] = [
  node('cash', 'group', null),
  node('bank', 'group', 'cash'),
  node('bank-a', 'leaf', 'bank'),
  node('wallet', 'leaf', 'cash'),
  node('invest', 'group', null),
  node('fund', 'leaf', 'invest'),
  node('free', 'leaf', null),
]

function setup(props: Partial<TreeTableProps> = {}) {
  return render(
    <TreeTable
      categories={[{ key: 'asset', name: '資産' }]}
      nodes={nodes}
      columns={[]}
      checkedIds={[]}
      selectedId={null}
      onSelect={() => {}}
      onCheckedChange={() => {}}
      onMove={() => {}}
      {...props}
    />,
  )
}

/** 行の名称のボタン(葉・グループとも)があるか */
const shown = (name: string) => screen.queryByRole('button', { name }) !== null
const rowOf = (name: string) => screen.getByRole('button', { name }).closest('tr')!

describe('TreeTable: グループの初期の開閉', () => {
  it('defaultOpenを渡さないと、従来どおりすべてのグループが開いた状態で始まる', () => {
    setup()

    expect(shown('bank-a')).toBe(true)
    expect(shown('fund')).toBe(true)
  })

  it('defaultOpen={false}なら、グループは閉じて始まり、「〜を開閉」を押したグループだけが1段開く', () => {
    setup({ defaultOpen: false })

    expect(shown('wallet')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'cashを開閉' }))

    expect(shown('wallet')).toBe(true)
    expect(shown('bank')).toBe(true)
    // 入れ子のグループは閉じたまま
    expect(shown('bank-a')).toBe(false)
    expect(shown('fund')).toBe(false)
  })

  it('選んでいる行の祖先のグループは、閉じていても開く。兄弟のグループは閉じたまま', () => {
    setup({ defaultOpen: false, selectedId: 'bank-a' })

    expect(shown('bank-a')).toBe(true)
    expect(shown('fund')).toBe(false)
  })

  it('expandAll(検索中)なら、すべてのグループを開く', () => {
    setup({ defaultOpen: false, expandAll: true })

    expect(shown('bank-a')).toBe(true)
    expect(shown('fund')).toBe(true)
  })
})

describe('TreeTable: 右クリックのメニュー', () => {
  it('グループの行を右クリックすると、標準メニューを止めて、そのグループの名前つきの展開・折りたたみのメニューが出る', () => {
    setup({ defaultOpen: false })

    const notPrevented = fireEvent.contextMenu(rowOf('cash'))

    expect(notPrevented).toBe(false)
    const menu = screen.getByRole('menu', { name: 'cashの展開・折りたたみ' })
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'すべて展開',
      'すべて折りたたむ',
      'すべてのグループを展開',
      'すべてのグループを折りたたむ',
    ])
  })

  it('「すべて展開」は、そのグループと入れ子の配下のグループをすべて開き、ほかのグループは開かない。押すとメニューは閉じる', () => {
    setup({ defaultOpen: false })
    fireEvent.contextMenu(rowOf('cash'))

    fireEvent.click(screen.getByRole('menuitem', { name: 'すべて展開' }))

    expect(shown('bank-a')).toBe(true)
    expect(shown('wallet')).toBe(true)
    expect(shown('fund')).toBe(false)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('「すべて折りたたむ」は、そのグループと配下のグループをすべて閉じ、ほかのグループは開いたまま', () => {
    setup()
    fireEvent.contextMenu(rowOf('cash'))

    fireEvent.click(screen.getByRole('menuitem', { name: 'すべて折りたたむ' }))

    expect(shown('bank')).toBe(false)
    expect(shown('wallet')).toBe(false)
    expect(shown('fund')).toBe(true)
  })

  it('「すべてのグループを展開」は、一覧のすべてのグループを開く', () => {
    setup({ defaultOpen: false })
    fireEvent.contextMenu(rowOf('invest'))

    fireEvent.click(screen.getByRole('menuitem', { name: 'すべてのグループを展開' }))

    expect(shown('bank-a')).toBe(true)
    expect(shown('fund')).toBe(true)
  })

  it('「すべてのグループを折りたたむ」は、一覧のすべてのグループを閉じる', () => {
    setup()
    fireEvent.contextMenu(rowOf('invest'))

    fireEvent.click(screen.getByRole('menuitem', { name: 'すべてのグループを折りたたむ' }))

    expect(shown('wallet')).toBe(false)
    expect(shown('fund')).toBe(false)
    expect(shown('cash')).toBe(true)
  })

  it('区分の見出し行を右クリックすると、「すべてのグループ」の2項目だけのメニューが出る', () => {
    setup()

    const notPrevented = fireEvent.contextMenu(screen.getByText('資産').closest('tr')!)

    expect(notPrevented).toBe(false)
    const menu = screen.getByRole('menu', { name: '展開・折りたたみ' })
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'すべてのグループを展開',
      'すべてのグループを折りたたむ',
    ])
  })

  it('葉の行の右クリックは邪魔しない(ブラウザの標準メニューのまま、独自のメニューは出ない)', () => {
    setup()

    const notPrevented = fireEvent.contextMenu(rowOf('free'))

    expect(notPrevented).toBe(true)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('グループの行でShift+F10またはメニューキーを押すと、同じメニューが出る', () => {
    setup()

    fireEvent.keyDown(screen.getByRole('button', { name: 'cash' }), { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu', { name: 'cashの展開・折りたたみ' })).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    fireEvent.keyDown(screen.getByRole('button', { name: 'invest' }), { key: 'ContextMenu' })
    expect(screen.getByRole('menu', { name: 'investの展開・折りたたみ' })).toBeInTheDocument()
  })

  it('開いたら最初の項目にフォーカスが移り、↓↑で項目を移動でき、Escで閉じる', () => {
    setup()
    fireEvent.contextMenu(rowOf('cash'))
    const items = screen.getAllByRole('menuitem')

    expect(items[0]).toHaveFocus()
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(items[1]).toHaveFocus()
    fireEvent.keyDown(items[1], { key: 'ArrowUp' })
    expect(items[0]).toHaveFocus()
    fireEvent.keyDown(items[0], { key: 'Escape' })

    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('メニューの外を押すと閉じる', () => {
    setup()
    fireEvent.contextMenu(rowOf('cash'))

    fireEvent.mouseDown(document.body)

    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
