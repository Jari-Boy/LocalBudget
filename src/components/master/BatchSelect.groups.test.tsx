// @vitest-environment jsdom
/**
 * BatchSelect の精算バッチグループ対応(計画Issue #275)のコンポーネントテスト。
 * groups(精算バッチグループ)を渡したとき、グループの階層(入れ子・未分類は最上位)で候補を出し、検索で該当するバッチと
 * その親グループまで展開されること、中身が全部クローズ済みのグループは候補に出ないこと、現在の値がクローズ済みなら
 * グループの中に「Close」バッジ付きで残ること、groupsを渡さない・空のときは従来どおり元の並び順のフラットになることを検証する。
 * 外部依存なし(バッチとグループの配列だけを受け取る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { BatchSelect } from './BatchSelect'

afterEach(cleanup)

const batch = (
  id: number,
  name: string,
  settlementBatchGroupId: number | null,
  isActive = true,
): SettlementBatch => ({
  id,
  name,
  type: 'expense_splitting',
  householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null,
  isActive,
  settlementBatchGroupId,
  sortOrder: id,
  createdAt: '',
  updatedAt: '',
})

const group = (id: number, name: string, parentGroupId: number | null = null): SettlementBatchGroup => ({
  id,
  name,
  parentGroupId,
  sortOrder: id,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})

const groups = [group(1, '旅行'), group(2, '2026年', 1), group(3, '過去の精算')]
const batches = [
  batch(10, '沖縄旅行', 2),
  batch(11, '京都旅行', 1),
  batch(12, '忘年会', null),
  batch(13, '2024年の割勘', 3, false),
]

const open = () => fireEvent.click(screen.getByRole('button', { name: /^精算バッチ/ }))
const openAndSearch = (query: string) => {
  open()
  fireEvent.change(screen.getByLabelText('精算バッチを検索'), { target: { value: query } })
}

describe('BatchSelect(精算バッチグループ)', () => {
  it('検索すると、該当するバッチと、その親のグループが階層どおりに出る', () => {
    render(<BatchSelect label="精算バッチ" batches={batches} groups={groups} value="" onChange={vi.fn()} />)
    openAndSearch('沖縄')

    expect(screen.getByText('旅行')).toBeInTheDocument()
    expect(screen.getByText('2026年')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '沖縄旅行' })).toBeInTheDocument()
  })

  it('グループの中のバッチを選ぶと、バッチのid(文字列)で通知する', () => {
    const onChange = vi.fn()
    render(<BatchSelect label="精算バッチ" batches={batches} groups={groups} value="" onChange={onChange} />)
    openAndSearch('京都')

    fireEvent.click(screen.getByRole('button', { name: '京都旅行' }))

    expect(onChange).toHaveBeenCalledWith('11')
  })

  it('未分類(グループなし)のバッチは、最上位に出る', () => {
    render(<BatchSelect label="精算バッチ" batches={batches} groups={groups} value="" onChange={vi.fn()} />)
    open()

    expect(screen.getByRole('button', { name: '忘年会' })).toBeInTheDocument()
  })

  it('中身がすべてクローズ済みのグループは、候補に出ない', () => {
    render(<BatchSelect label="精算バッチ" batches={batches} groups={groups} value="" onChange={vi.fn()} />)
    open()

    expect(screen.queryByText('過去の精算')).not.toBeInTheDocument()
  })

  it('現在の値がクローズ済みなら、グループの中に「Close」バッジ付きで残る', () => {
    render(<BatchSelect label="精算バッチ" batches={batches} groups={groups} value="13" onChange={vi.fn()} />)
    openAndSearch('2024')

    const dialog = within(screen.getByRole('dialog', { name: '精算バッチ' }))
    expect(dialog.getByText('過去の精算')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /2024年の割勘/ })).toHaveTextContent('Close')
  })

  it('groupsを渡さないときは、従来どおり元の並び順のフラットで出る', () => {
    render(
      <BatchSelect
        label="精算バッチ"
        batches={[batch(2, 'B', 1), batch(1, 'A', null)]}
        value=""
        onChange={vi.fn()}
      />,
    )
    open()

    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names.indexOf('B')).toBeLessThan(names.indexOf('A'))
    expect(screen.queryByText('旅行')).not.toBeInTheDocument()
  })
})
