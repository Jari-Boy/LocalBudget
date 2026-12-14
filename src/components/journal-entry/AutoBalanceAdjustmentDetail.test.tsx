// @vitest-environment jsdom
/**
 * 自動調整仕訳の詳細パネル(AutoBalanceAdjustmentDetail、計画Issue #205・#383)のコンポーネントテスト。
 * 通常の仕訳の詳細と同じ部品(JournalEntryEditor の表示専用モード)で日付・摘要・借方・貸方の表を出し、
 * その上に「自動で作られたこと」の説明文と、種類・基準点の日(元手)/ずれた期間(調整)の1行の補足、
 * 下に導線ボタン(この期間の仕訳を見る・科目の照合を見る)を出すことを検証する。
 * 編集・削除・関連付けの操作は出さない。外部依存なし(マスタ・値は props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { AutoBalanceAdjustmentDescription } from '../../domain/journal/describeAutoBalanceAdjustment'
import { AutoBalanceAdjustmentDetail, type AutoBalanceAdjustmentDetailProps } from './AutoBalanceAdjustmentDetail'
import type { JournalEditorMaster, JournalEditorValue } from './JournalEntryEditor'

afterEach(cleanup)

const account = (id: number, name: string, category: Account['category'], isSystemManaged = false): Account => ({
  id,
  category,
  name,
  isReconcilable: true,
  hasExternalStatement: true,
  isActive: true,
  isSystemManaged,
  autoBalanceAdjustment: true,
  householdMemberId: null,
  accountGroupId: null,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
})

const master: JournalEditorMaster = {
  accounts: [account(1, '普通預金', 'asset'), account(2, '初期残高', 'equity', true), account(3, '残高調整', 'expense', true)],
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [{ id: 1, name: '夫', isGroup: false, isActive: true, createdAt: '', updatedAt: '' }],
  batches: [],
}

const line = (key: number, side: 'debit' | 'credit', accountId: number, amount: string) => ({
  key,
  line: { accountId, side, amountInput: amount, projectId: null, householdMemberId: 1, counterpartyId: null },
})

const capitalValue: JournalEditorValue = {
  entryDate: '2026-12-12',
  memo: '初期残高(普通預金)',
  comment: '',
  householdMemberId: 1,
  lines: [line(1, 'debit', 1, '125000'), line(2, 'credit', 2, '125000')],
}
const adjustmentValue: JournalEditorValue = {
  entryDate: '2026-12-05',
  memo: '残高の自動調整(普通預金 11/20〜12/05)',
  comment: '',
  householdMemberId: 1,
  lines: [line(1, 'debit', 3, '3200'), line(2, 'credit', 1, '3200')],
}

const capital: AutoBalanceAdjustmentDescription = { kind: 'capital', accountId: 1, periodStart: null, periodEnd: '2026-12-12' }
const adjustment: AutoBalanceAdjustmentDescription = { kind: 'adjustment', accountId: 1, periodStart: '2026-11-20', periodEnd: '2026-12-05' }

function renderDetail(overrides: Partial<AutoBalanceAdjustmentDetailProps> = {}) {
  const props: AutoBalanceAdjustmentDetailProps = {
    value: capitalValue,
    description: capital,
    master,
    accountNameOf: (id) => master.accounts.find((a) => a.id === id)?.name ?? '',
    onShowPeriod: vi.fn(),
    onOpenReconciliation: vi.fn(),
    ...overrides,
  }
  render(<AutoBalanceAdjustmentDetail {...props} />)
  return props
}

describe('AutoBalanceAdjustmentDetail', () => {
  it('自動で作られた仕訳で、編集・削除・関連付けができないことを説明文で伝える', () => {
    renderDetail()

    expect(screen.getByText(/普通預金の残高の基準点に合わせて自動で作られました。編集・削除・関連付けはできません。/)).toBeInTheDocument()
  })

  it('説明文は、自動で作られたことと、元手/調整の説明を別の行(別の段落)に分けて出す', () => {
    renderDetail()
    expect(screen.getByText('基準点の日の残高に合わせた、最初の残高(元手)の仕訳です。')).toBeInTheDocument()
    cleanup()

    renderDetail({ value: adjustmentValue, description: adjustment })
    expect(screen.getByText('原因を直すと、この仕訳は消えるか金額が変わります。')).toBeInTheDocument()
  })

  it('元手の仕訳は、補足に「種類」と「基準点の日」を1行で出す', () => {
    renderDetail()

    expect(screen.getByText('種類: 初期残高(最初の基準点) ／ 基準点の日: 2026-12-12')).toBeInTheDocument()
  })

  it('期間ずれの調整仕訳は、補足に「種類」と「ずれた期間」を1行で出す', () => {
    renderDetail({ value: adjustmentValue, description: adjustment })

    expect(screen.getByText('種類: 残高の自動調整 ／ ずれた期間: 2026-11-20〜2026-12-05')).toBeInTheDocument()
  })

  it('通常の仕訳の詳細と同じ表示専用の部品で、取引日・摘要・借方・貸方を出す', () => {
    renderDetail()

    expect(screen.getByText('2026/12/12')).toBeInTheDocument()
    expect(screen.getByText('初期残高(普通預金)')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '借方' })).getByText('普通預金')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '貸方' })).getByText('初期残高')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('貸借一致')
  })

  it('入力欄・保存・削除・行の操作を出さない', () => {
    renderDetail()

    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: /保存|削除|追加/ })).toBeNull()
    expect(screen.queryByText(/関連仕訳/)).toBeNull()
  })

  it('元手の仕訳には「この期間の仕訳を見る」を出さず、「科目の照合を見る」で照合欄を開く', () => {
    const props = renderDetail()

    expect(screen.queryByRole('button', { name: 'この期間の仕訳を見る' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '科目の照合を見る' }))
    expect(props.onOpenReconciliation).toHaveBeenCalledTimes(1)
  })

  it('期間ずれの調整仕訳は「この期間の仕訳を見る」を出し、押すと onShowPeriod を呼ぶ', () => {
    const props = renderDetail({ value: adjustmentValue, description: adjustment })

    fireEvent.click(screen.getByRole('button', { name: 'この期間の仕訳を見る' }))
    expect(props.onShowPeriod).toHaveBeenCalledTimes(1)
  })

  it('onOpenReconciliation を渡さないときは「科目の照合を見る」を出さない', () => {
    renderDetail({ onOpenReconciliation: undefined })

    expect(screen.queryByRole('button', { name: '科目の照合を見る' })).toBeNull()
  })
})
