// @vitest-environment jsdom
/**
 * TreeSelect の先頭固定の特別な項目(leadingOptions、計画Issue #234)のコンポーネントテスト。
 * 「変更しない」「未設定にする」のように、実体ではない選択肢を、一覧の先頭に固定して出せることを検証する。
 * 外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeSelect } from './TreeSelect'
import type { TreeSelectCategory } from './treeSelectModel'

afterEach(cleanup)

const categories: TreeSelectCategory[] = [
  { key: 'expense', name: '費用', nodes: [{ kind: 'item', value: '1', name: '食費', isActive: true }] },
]
const leading = [
  { value: '__keep', label: '変更しない' },
  { value: '__clear', label: '未設定にする' },
]

describe('TreeSelect の先頭固定の特別な項目', () => {
  it('現在の値が特別な項目なら、ボタンにその文言を出す', () => {
    render(<TreeSelect label="科目" categories={categories} value="__keep" onChange={vi.fn()} leadingOptions={leading} />)
    expect(screen.getByRole('button', { name: '科目: 変更しない' })).toBeInTheDocument()
  })

  it('開くと、特別な項目が実体の項目より前に並ぶ', () => {
    render(<TreeSelect label="科目" categories={categories} value="" onChange={vi.fn()} leadingOptions={leading} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names.indexOf('変更しない')).toBeLessThan(names.indexOf('食費'))
    expect(names.indexOf('未設定にする')).toBeLessThan(names.indexOf('食費'))
  })

  it('特別な項目を選ぶと、その値で onChange が呼ばれる', () => {
    const onChange = vi.fn()
    render(<TreeSelect label="科目" categories={categories} value="" onChange={onChange} leadingOptions={leading} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    fireEvent.click(screen.getByRole('button', { name: '未設定にする' }))
    expect(onChange).toHaveBeenCalledWith('__clear')
  })

  it('検索中も、特別な項目は消えない', () => {
    render(<TreeSelect label="科目" categories={categories} value="" onChange={vi.fn()} leadingOptions={leading} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    fireEvent.change(screen.getByLabelText('科目を検索'), { target: { value: '食' } })
    expect(screen.getByRole('button', { name: '変更しない' })).toBeInTheDocument()
  })

  it('検索を1件に絞って Enter を押すと、特別な項目ではなく絞られた実体の項目を選ぶ', () => {
    const onChange = vi.fn()
    render(<TreeSelect label="科目" categories={categories} value="" onChange={onChange} leadingOptions={leading} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    const search = screen.getByLabelText('科目を検索')
    fireEvent.change(search, { target: { value: '食' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('1')
  })

  it('selectedLabel があれば、選んだあとのボタンにはそちらを出し、一覧には label を出す', () => {
    const withSelected = [{ value: 'new', label: '＋ 新しく作る　名前', selectedLabel: '名前' }]
    render(<TreeSelect label="科目" categories={categories} value="new" onChange={vi.fn()} leadingOptions={withSelected} />)
    expect(screen.getByRole('button', { name: '科目: 名前' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    expect(screen.getByRole('button', { name: '＋ 新しく作る　名前' })).toBeInTheDocument()
  })

  it('selectedBadge を渡すと、ボタンにその印を出す。selectedBadgeFirst なら文字の前(左)に出す', () => {
    const withSelected = [{ value: 'new', label: '＋ 新しく作る　名前', selectedLabel: '名前' }]
    const { container } = render(
      <TreeSelect label="科目" categories={categories} value="new" onChange={vi.fn()} leadingOptions={withSelected} selectedBadge="新規" selectedBadgeFirst />,
    )
    expect(screen.getByRole('button', { name: '科目: 名前 (新規)' })).toBeInTheDocument()
    const trigger = container.querySelector('.tree-select__trigger') as HTMLElement
    const kids = Array.from(trigger.children).map((c) => c.textContent)
    expect(kids.indexOf('新規')).toBeLessThan(kids.indexOf('名前'))
  })

  it('selectedBadge を渡さなければ、これまでどおり選んだ項目の印を出す(文字の後ろ)', () => {
    const withBadge: TreeSelectCategory[] = [
      { key: 'x', name: 'バッチ', nodes: [{ kind: 'item', value: '1', name: '旅行', isActive: true, badge: 'Close' }] },
    ]
    const { container } = render(<TreeSelect label="バッチ" categories={withBadge} value="1" onChange={vi.fn()} />)
    const trigger = container.querySelector('.tree-select__trigger') as HTMLElement
    const kids = Array.from(trigger.children).map((c) => c.textContent)
    expect(kids.indexOf('旅行')).toBeLessThan(kids.indexOf('Close'))
  })

  it('action と detail を付けた特別な項目は、「+ 新規追加」と同じ操作の行の見た目になり、補足(detail)を小さく添える', () => {
    const actionOption = [{ value: 'new', label: '+ 新しく作る', detail: '名前', action: true, selectedLabel: '名前' }]
    render(<TreeSelect label="科目" categories={categories} value="" onChange={vi.fn()} leadingOptions={actionOption} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    const row = screen.getByRole('button', { name: '+ 新しく作る 名前' })
    expect(row).toHaveClass('tree-select__create')
    expect(row.querySelector('.tree-select__item-detail')).toHaveTextContent('名前')
  })

  it('action を付けない特別な項目は、これまでどおりの見た目(操作の行にしない)', () => {
    render(<TreeSelect label="科目" categories={categories} value="" onChange={vi.fn()} leadingOptions={leading} />)
    fireEvent.click(screen.getByRole('button', { name: /^科目/ }))
    expect(screen.getByRole('button', { name: '変更しない' })).not.toHaveClass('tree-select__create')
  })
})
