// @vitest-environment jsdom
/**
 * BatchSelect の「その場で精算バッチを追加」(計画Issue #269。計画Issue #340で、組を必須にした)のコンポーネントテスト。
 * onCreateBatch を渡すと、検索欄の直下に「+ 新しいバッチ」が出て、押すと「精算バッチを追加」ダイアログが開く。
 * ダイアログは、バッチ名・世帯メンバー・相手(世帯メンバーまたは取引先)を必須で入れ、そろうまで追加できない。
 * 追加すると作ったバッチがそのまま選ばれること、キャンセル・失敗では選択が変わらないこと、
 * 同名のバッチ(クローズ済みを含む)があるときは警告を出すが追加は止めないことを検証する。
 * 外部依存なし(作成はコールバックをvi.fnで置き換える)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { BatchSelect } from './BatchSelect'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { SettlementBatchGroupsContext } from './SettlementBatchGroupsContext'
import { SettlementBatchPartnersContext } from './SettlementBatchPartnersContext'

afterEach(cleanup)

const batch = (id: number, name: string, isActive = true): SettlementBatch => ({
  id,
  name,
  type: 'expense_splitting',
  householdMemberId: 1,
  otherHouseholdMemberId: 2,
  counterpartyId: null,
  isActive,
  settlementBatchGroupId: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
})

const batches = [batch(1, '6月の割勘'), batch(2, '家賃の割勘', false)]

const member = (id: number, name: string) => ({ id, name, isGroup: false, isActive: true, createdAt: '', updatedAt: '' }) as HouseholdMember
const counterparty = (id: number, name: string) =>
  ({ id, name, counterpartyGroupId: null, sortOrder: id, isActive: true, isFavorite: false }) as unknown as Counterparty
const partners = {
  members: [member(1, '自分'), member(2, '妻')],
  counterparties: [counterparty(9, '友達A')],
  counterpartyGroups: [],
}

const batchGroup = (id: number, name: string, parentGroupId: number | null = null): SettlementBatchGroup => ({
  id,
  name,
  parentGroupId,
  sortOrder: id,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})

function renderSelect(
  onCreateBatch?: (input: NewSettlementBatchInput) => Promise<SettlementBatch>,
  onChange = vi.fn(),
  groups: readonly SettlementBatchGroup[] = [],
) {
  render(
    <I18nextProvider i18n={i18n}>
      <SettlementBatchGroupsContext.Provider value={groups}>
        <SettlementBatchPartnersContext.Provider value={partners}>
          <BatchSelect label="精算バッチ" batches={batches} value="1" emptyLabel="精算バッチなし" onChange={onChange} onCreateBatch={onCreateBatch} />
        </SettlementBatchPartnersContext.Provider>
      </SettlementBatchGroupsContext.Provider>
    </I18nextProvider>,
  )
  return { onChange }
}

/** ダイアログの選択欄(世帯メンバー・相手)を開いて項目を選ぶ */
const choose = (label: '世帯メンバー' | '相手', name: string) => {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: new RegExp(`^${label}`) }))
  fireEvent.click(screen.getByRole('button', { name }))
}

const openSelect = () => fireEvent.click(screen.getByRole('button', { name: /^精算バッチ/ }))
const openDialog = () => {
  openSelect()
  fireEvent.click(screen.getByRole('button', { name: '+ 新しいバッチ' }))
}

describe('BatchSelect のその場追加', () => {
  it('onCreateBatch を渡すと、選択欄に「+ 新しいバッチ」が出る', () => {
    renderSelect(vi.fn())
    openSelect()
    expect(screen.getByRole('button', { name: '+ 新しいバッチ' })).toBeInTheDocument()
  })

  it('onCreateBatch を渡さないときは、「+ 新しいバッチ」は出ない', () => {
    renderSelect(undefined)
    openSelect()
    expect(screen.queryByRole('button', { name: '+ 新しいバッチ' })).toBeNull()
  })

  it('「+ 新しいバッチ」を押すと、バッチ名・世帯メンバー・相手を入れる「精算バッチを追加」ダイアログが開く', () => {
    renderSelect(vi.fn())
    openDialog()
    expect(screen.getByRole('dialog', { name: '精算バッチを追加' })).toBeInTheDocument()
    expect(screen.getByLabelText('バッチ名')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^世帯メンバー/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^相手/ })).toBeInTheDocument()
  })

  it('世帯メンバーと相手(取引先)を選んで追加すると、作ったバッチのidで選択が変わる', async () => {
    const onCreateBatch = vi.fn(async (input: NewSettlementBatchInput) => batch(9, input.name))
    const { onChange } = renderSelect(onCreateBatch)
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '12月の忘年会' } })
    choose('世帯メンバー', '自分')
    choose('相手', '友達A')
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('9'))
    expect(onCreateBatch).toHaveBeenCalledWith({ name: '12月の忘年会', householdMemberId: 1, partner: { kind: 'counterparty', id: 9 } })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('相手に世帯メンバーを選ぶこともできる', async () => {
    const onCreateBatch = vi.fn(async (input: NewSettlementBatchInput) => batch(9, input.name))
    renderSelect(onCreateBatch)
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '外食' } })
    choose('世帯メンバー', '自分')
    choose('相手', '妻')
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() => expect(onCreateBatch).toHaveBeenCalledWith({ name: '外食', householdMemberId: 1, partner: { kind: 'householdMember', id: 2 } }))
  })

  it('世帯メンバーか相手が未選択のあいだは、追加できない', () => {
    renderSelect(vi.fn())
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '外食' } })
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
    choose('世帯メンバー', '自分')
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
    choose('相手', '妻')
    expect(screen.getByRole('button', { name: '追加' })).toBeEnabled()
  })

  it('相手の候補には、選んだ世帯メンバー自身は出ない(同じ人どうしの組は作れない)', () => {
    renderSelect(vi.fn())
    openDialog()
    choose('世帯メンバー', '自分')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^相手/ }))
    expect(screen.queryByRole('button', { name: '自分' })).toBeNull()
    expect(screen.getByRole('button', { name: '妻' })).toBeInTheDocument()
  })

  it('キャンセルすると、何も作らず選択も変わらない', () => {
    const onCreateBatch = vi.fn(async (input: NewSettlementBatchInput) => batch(9, input.name))
    const { onChange } = renderSelect(onCreateBatch)
    openDialog()
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onCreateBatch).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('作成に失敗したときは、選択は変わらずダイアログに残る', async () => {
    const onCreateBatch = vi.fn(async () => {
      throw new Error('fail')
    })
    const { onChange } = renderSelect(onCreateBatch)
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '新規' } })
    choose('世帯メンバー', '自分')
    choose('相手', '妻')
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '精算バッチを追加' })).toBeInTheDocument()
  })

  it('同じ名前のバッチ(クローズ済みを含む)があるときは警告を出すが、追加はできる', async () => {
    const onCreateBatch = vi.fn(async (input: NewSettlementBatchInput) => batch(9, input.name))
    const { onChange } = renderSelect(onCreateBatch)
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '家賃の割勘' } })
    expect(screen.getByRole('status')).toHaveTextContent('同じ名前のバッチがあります')
    choose('世帯メンバー', '自分')
    choose('相手', '妻')
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('9'))
  })

  it('同じ名前のバッチがなければ、警告は出ない', () => {
    renderSelect(vi.fn())
    openDialog()
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '新しい名前' } })
    expect(screen.queryByRole('status')).toBeNull()
  })

  describe('親のグループ(案件)の指定', () => {
    const groups = [batchGroup(5, '沖縄旅行'), batchGroup(6, '2日目', 5)]

    it('精算バッチグループがあるとき、ダイアログに「親のグループ」の選択欄が出る(グループがなければ出さない)', () => {
      renderSelect(vi.fn(), vi.fn(), groups)
      openDialog()
      expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^親のグループ/ })).toBeInTheDocument()
    })

    it('精算バッチグループが無いときは、「親のグループ」の欄を出さない', () => {
      renderSelect(vi.fn())
      openDialog()
      expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^親のグループ/ })).not.toBeInTheDocument()
    })

    it('親のグループを選んで追加すると、そのグループのidを settlementBatchGroupId に入れて作る(子のグループも選べる)', async () => {
      const onCreateBatch = vi.fn(async (input: NewSettlementBatchInput) => batch(9, input.name))
      renderSelect(onCreateBatch, vi.fn(), groups)
      openDialog()
      fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '朝食' } })
      choose('世帯メンバー', '自分')
      choose('相手', '友達A')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^親のグループ/ }))
      fireEvent.change(screen.getByRole('searchbox', { name: '親のグループを検索' }), { target: { value: '2日目' } })
      fireEvent.click(screen.getByRole('button', { name: '2日目' }))
      fireEvent.click(screen.getByRole('button', { name: '追加' }))
      await waitFor(() => expect(onCreateBatch).toHaveBeenCalled())
      expect(onCreateBatch).toHaveBeenCalledWith({ name: '朝食', householdMemberId: 1, partner: { kind: 'counterparty', id: 9 }, settlementBatchGroupId: 6 })
    })
  })
})
