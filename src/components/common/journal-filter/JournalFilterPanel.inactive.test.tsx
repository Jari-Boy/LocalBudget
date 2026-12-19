// @vitest-environment jsdom
/**
 * 仕訳の絞り込みパネル(JournalFilterPanel)の、無効な項目の表示(計画Issue #439)のコンポーネントテスト。
 * 絞り込みは過去のデータを探す用途なので、科目・取引先・プロジェクト・世帯メンバーの無効な項目も検索に出て選べること、
 * 無効な項目には「(無効)」の印が付くこと、クローズ済みの精算バッチは「(無効)」ではなく「Close」の印で出ること、
 * 有効な項目には印が付かないことを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntryFilter } from '../../../domain/journal/JournalEntryFilter'
import type { TreeSelectCategory } from '../tree-select/treeSelectModel'
import { JournalFilterPanel, type JournalFilterOptions } from './JournalFilterPanel'

afterEach(cleanup)

const category = (key: string, name: string, items: { value: string; name: string; isActive: boolean }[]): TreeSelectCategory[] => [
  { key, name, nodes: items.map((i) => ({ kind: 'item' as const, ...i })) },
]

const options: JournalFilterOptions = {
  accountCategories: category('expense', '費用', [
    { value: '1', name: '家賃', isActive: true },
    { value: '2', name: '旧サブスク', isActive: false },
  ]),
  counterpartyCategories: category('cp', '取引先', [
    { value: '3', name: '旧商店', isActive: false },
    { value: '4', name: '新商店', isActive: true },
  ]),
  projectCategories: category('pj', 'プロジェクト', [{ value: '5', name: '旧プロジェクト', isActive: false }]),
  members: [
    { value: '6', name: '太郎' },
    { value: '7', name: '旧メンバー', isActive: false },
  ],
  batches: [],
  batchCategories: [
    {
      key: 'batches',
      name: '精算バッチ',
      nodes: [
        { kind: 'item', value: '8', name: '旧帰省', isActive: true, badge: 'Close' },
        { kind: 'item', value: '9', name: '旅行', isActive: true },
      ],
    },
  ],
  sourceTypes: [],
}

function open(label: RegExp, onChange: (f: JournalEntryFilter) => void = vi.fn()) {
  render(<JournalFilterPanel filter={{}} options={options} onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: label }))
  return within(screen.getByRole('dialog'))
}

describe('JournalFilterPanel(無効な項目)', () => {
  it('科目の欄で、無効な科目を検索して選べ、「(無効)」の印が付く', () => {
    const onChange = vi.fn()
    const dialog = open(/^科目:/, onChange)
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '旧' } })
    const row = dialog.getByRole('button', { name: /旧サブスク/ })
    expect(row).toHaveTextContent('旧サブスク(無効)')
    fireEvent.click(row)
    expect(onChange).toHaveBeenCalled()
  })

  it('有効な科目には「(無効)」の印が付かない', () => {
    const dialog = open(/^科目:/)
    expect(dialog.getByRole('button', { name: /家賃/ })).not.toHaveTextContent('(無効)')
  })

  it('取引先の欄で、無効な取引先が検索に出る', () => {
    const dialog = open(/^取引先:/)
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '旧' } })
    expect(dialog.getByRole('button', { name: /旧商店/ })).toHaveTextContent('(無効)')
  })

  it('プロジェクトの欄で、無効なプロジェクトが検索に出る', () => {
    const dialog = open(/^プロジェクト:/)
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '旧' } })
    expect(dialog.getByRole('button', { name: /旧プロジェクト/ })).toHaveTextContent('(無効)')
  })

  it('世帯メンバーの欄で、無効なメンバーに「(無効)」の印が付く', () => {
    const dialog = open(/^世帯メンバー:/)
    expect(dialog.getByRole('button', { name: /旧メンバー/ })).toHaveTextContent('旧メンバー(無効)')
    expect(dialog.getByRole('button', { name: /太郎/ })).not.toHaveTextContent('(無効)')
  })

  it('精算バッチの欄では、クローズ済みは「Close」の印で出し、「(無効)」は重ねない', () => {
    const dialog = open(/^精算バッチ:/)
    const closed = dialog.getByRole('button', { name: /旧帰省/ })
    expect(closed).toHaveTextContent('Close')
    expect(closed).not.toHaveTextContent('(無効)')
  })
})
