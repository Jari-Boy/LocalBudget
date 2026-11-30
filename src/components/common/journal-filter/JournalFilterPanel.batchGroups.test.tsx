// @vitest-environment jsdom
/**
 * 仕訳の絞り込みパネル(JournalFilterPanel)の、精算バッチのグループ表示(計画Issue #275)のコンポーネントテスト。
 * options.batchCategories(グループの階層つきの候補)を渡したとき、精算バッチの欄がグループの階層で候補を出し、
 * 検索で該当するバッチとその親グループが出ること、バッチを選ぶとバッチのidで通知すること、「未割当」が引き続き選べること、
 * 渡さないときは従来どおりoptions.batchesのフラットになることを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntryFilter } from '../../../domain/journal/JournalEntryFilter'
import type { TreeSelectCategory } from '../tree-select/treeSelectModel'
import { JournalFilterPanel, type JournalFilterOptions } from './JournalFilterPanel'

afterEach(cleanup)

const none: TreeSelectCategory[] = [{ key: 'none', name: '', nodes: [] }]

const baseOptions: JournalFilterOptions = {
  accountCategories: none,
  counterpartyCategories: none,
  projectCategories: none,
  members: [],
  batches: [{ value: '10', name: '沖縄旅行' }],
  sourceTypes: [],
}

const batchCategories: TreeSelectCategory[] = [
  {
    key: 'batches',
    name: '精算バッチ',
    nodes: [
      { kind: 'group', id: '1', name: '2026年', children: [{ kind: 'item', value: '10', name: '沖縄旅行', isActive: true }] },
      { kind: 'item', value: '11', name: '忘年会', isActive: true },
    ],
  },
]

function renderPanel(options: JournalFilterOptions, onChange: (f: JournalEntryFilter) => void = vi.fn()) {
  render(<JournalFilterPanel filter={{}} options={options} onChange={onChange} />)
}

const openBatch = () => fireEvent.click(screen.getByRole('button', { name: /^精算バッチ:/ }))

describe('JournalFilterPanel(精算バッチのグループ)', () => {
  it('batchCategoriesを渡すと、検索したバッチと、その親のグループが出る', () => {
    renderPanel({ ...baseOptions, batchCategories })
    openBatch()
    const dialog = within(screen.getByRole('dialog', { name: '精算バッチ' }))
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '沖縄' } })

    expect(dialog.getByText('2026年')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: '沖縄旅行' })).toBeInTheDocument()
  })

  it('グループの中のバッチを選ぶと、バッチのidで通知する', () => {
    const onChange = vi.fn()
    renderPanel({ ...baseOptions, batchCategories }, onChange)
    openBatch()
    const dialog = within(screen.getByRole('dialog', { name: '精算バッチ' }))
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '沖縄' } })
    fireEvent.click(dialog.getByRole('button', { name: '沖縄旅行' }))

    expect(onChange).toHaveBeenLastCalledWith({ settlementBatchIds: [10] })
  })

  it('グループがあっても「未割当」を選べ、nullで通知する', () => {
    const onChange = vi.fn()
    renderPanel({ ...baseOptions, batchCategories }, onChange)
    openBatch()
    fireEvent.click(within(screen.getByRole('dialog', { name: '精算バッチ' })).getByRole('button', { name: '未割当' }))

    expect(onChange).toHaveBeenLastCalledWith({ settlementBatchIds: [null] })
  })

  it('batchCategoriesを渡さないときは、従来どおりoptions.batchesのフラットで出る', () => {
    renderPanel(baseOptions)
    openBatch()
    const dialog = within(screen.getByRole('dialog', { name: '精算バッチ' }))

    expect(dialog.getByRole('button', { name: '沖縄旅行' })).toBeInTheDocument()
    expect(dialog.queryByText('2026年')).not.toBeInTheDocument()
  })
})
