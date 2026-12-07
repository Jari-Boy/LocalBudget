// @vitest-environment jsdom
/**
 * SettlementBatchGroupsProvider / useSettlementBatchGroups(計画Issue #275)のコンポーネントテスト。
 * 精算バッチグループを画面全体で1か所に持ち、グループを渡されていない選択欄(BatchSelect)が階層で候補を出せること、
 * 画面を移る(refreshKeyが変わる)と読み直して追従すること、プロバイダーの外(既存の画面・テスト)ではグループが無く
 * フラットのままになることを検証する。外部依存なし(Repositoryはスタブ)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { BatchSelect } from './BatchSelect'
import { SettlementBatchGroupsProvider } from './SettlementBatchGroupsContext'

afterEach(cleanup)

const group = (id: number, name: string): SettlementBatchGroup => ({
  id,
  name,
  parentGroupId: null,
  sortOrder: id,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})

const batch = (id: number, name: string, settlementBatchGroupId: number | null): SettlementBatch => ({
  id,
  name,
  type: 'expense_splitting',
  householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null,
  isActive: true,
  settlementBatchGroupId,
  sortOrder: id,
  createdAt: '',
  updatedAt: '',
})

const batches = [batch(1, '沖縄旅行', 1)]
const select = () => <BatchSelect label="精算バッチ" batches={batches} value="" onChange={vi.fn()} />
const openAndSearch = () => {
  fireEvent.click(screen.getByRole('button', { name: /^精算バッチ/ }))
  fireEvent.change(screen.getByLabelText('精算バッチを検索'), { target: { value: '沖縄' } })
}

describe('SettlementBatchGroupsProvider', () => {
  it('プロバイダーの下の選択欄は、グループを渡さなくても階層で候補を出す', async () => {
    const repository = { findAll: vi.fn(async () => [group(1, '2026年')]) }
    render(<SettlementBatchGroupsProvider repository={repository}>{select()}</SettlementBatchGroupsProvider>)
    await waitFor(() => expect(repository.findAll).toHaveBeenCalled())

    await waitFor(() => {
      openAndSearch()
      expect(within(screen.getByRole('dialog', { name: '精算バッチ' })).getByText('2026年')).toBeInTheDocument()
    })
  })

  it('refreshKeyが変わると、グループを読み直す', async () => {
    const repository = { findAll: vi.fn(async () => [] as SettlementBatchGroup[]) }
    const { rerender } = render(
      <SettlementBatchGroupsProvider repository={repository} refreshKey="/a">
        {null}
      </SettlementBatchGroupsProvider>,
    )
    await waitFor(() => expect(repository.findAll).toHaveBeenCalledTimes(1))

    await act(async () => {
      rerender(
        <SettlementBatchGroupsProvider repository={repository} refreshKey="/b">
          {null}
        </SettlementBatchGroupsProvider>,
      )
    })

    await waitFor(() => expect(repository.findAll).toHaveBeenCalledTimes(2))
  })

  it('プロバイダーの外では、グループが無くフラットで出る', () => {
    render(select())
    openAndSearch()

    expect(screen.getByRole('button', { name: '沖縄旅行' })).toBeInTheDocument()
    expect(screen.queryByText('2026年')).not.toBeInTheDocument()
  })
})
