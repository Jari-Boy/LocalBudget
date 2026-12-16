// @vitest-environment jsdom
/**
 * 「仕訳を編集」ダイアログ(EntryEditDialog、計画Issue #378・#382。割勘タブ・分析・予算・割勘履歴・精算で共用)のコンポーネントテスト。
 * 仕訳画面の詳細パネルと同じ入力欄(JournalEntryEditor)で、取引日・摘要・コメント・起票者・明細を編集して保存できること、
 * 「仕訳を削除」がないこと、入力が足りないときは保存せずに理由を出すこと、保存に失敗したら閉じずにエラーを出すこと、
 * 未保存の変更があるまま閉じる(キャンセル・Esc)ときは破棄の確認を挟むことを検証する。外部依存なし(マスタ・仕訳は props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../infrastructure/i18n/i18n'
import type { Account } from '../../../domain/account/Account'
import type { JournalEntry } from '../../../domain/journal/JournalEntry'
import type { JournalEditorMaster } from '../../journal-entry/JournalEntryEditor'
import { EntryEditDialog } from './EntryEditDialog'

afterEach(cleanup)

const account = (id: number, name: string, category: Account['category']) =>
  ({
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  }) as Account
const member = (id: number, name: string) => ({ id, name, isGroup: false, isActive: true, createdAt: '', updatedAt: '' })

const master: JournalEditorMaster = {
  accounts: [account(1, '食費', 'expense'), account(2, '普通預金', 'asset')],
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [member(1, '夫'), member(2, '妻')],
  batches: [],
}

const entry: JournalEntry = {
  id: 1,
  entryDate: '2026-10-05',
  memo: 'ランチ',
  comment: '会社の近く',
  currency: 'JPY',
  sourceType: 'manual',
  householdMemberId: 1,
  generatedFromRuleId: null,
  recurringDueDate: null,
  createdAt: '',
  updatedAt: '',
  lines: [
    { id: 11, journalEntryId: 1, accountId: 1, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'debit', amount: 1200, createdAt: '' },
    { id: 12, journalEntryId: 1, accountId: 2, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'credit', amount: 1200, createdAt: '' },
  ],
}

function renderDialog(onSave = vi.fn(async () => {})) {
  const onClose = vi.fn()
  render(<EntryEditDialog entry={entry} master={master} onSave={onSave} onClose={onClose} />)
  return { onSave, onClose }
}

describe('EntryEditDialog', () => {
  it('仕訳の取引日・摘要・コメントを入力欄に出す', () => {
    renderDialog()
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('ランチ')).toBeInTheDocument()
    expect(screen.getByDisplayValue('会社の近く')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2026-10-05')).toBeInTheDocument()
  })

  it('開いた直後に、フォーカスがダイアログの中に移る(下のダイアログの Esc ではなく、このダイアログの Esc が効くように)', () => {
    renderDialog()
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toContainElement(document.activeElement as HTMLElement)
  })

  it('注記は既定で、仕訳の削除は仕訳画面で行う旨だけを出す', () => {
    renderDialog()
    expect(screen.getByText('仕訳の削除は仕訳画面で行います。')).toBeInTheDocument()
  })

  it('note を渡すと、その文面を削除の案内の前に足して出す', () => {
    render(<EntryEditDialog entry={entry} master={master} note="割勘の選択・分担は保たれます。" onSave={vi.fn(async () => {})} onClose={vi.fn()} />)
    expect(screen.getByText('割勘の選択・分担は保たれます。仕訳の削除は仕訳画面で行います。')).toBeInTheDocument()
  })

  it('「仕訳を削除」のボタンを持たない', () => {
    renderDialog()
    expect(screen.queryByRole('button', { name: /仕訳を削除/ })).not.toBeInTheDocument()
  })

  it('摘要を変えて保存すると、保存用の入力(行のid・摘要・コメント)を渡す', async () => {
    const { onSave } = renderDialog()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        entryDate: '2026-10-05',
        memo: '夕食',
        comment: '会社の近く',
        householdMemberId: 1,
        lines: [expect.objectContaining({ id: 11, accountId: 1 }), expect.objectContaining({ id: 12, accountId: 2 })],
      }),
    )
  })

  it('金額が不正なときは保存せず、理由をダイアログに出す', async () => {
    const { onSave } = renderDialog()
    fireEvent.change(screen.getAllByDisplayValue('1,200')[0], { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('金額には1以上の整数を入力してください。')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('保存に失敗したときは閉じず、エラーをダイアログに出す', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('保存に失敗しました')
    })
    const { onClose } = renderDialog(onSave)
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存に失敗しました')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('変更がないときのキャンセルは、確認なしで閉じる', () => {
    const { onClose } = renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('変更があるときのキャンセルは、破棄の確認を出し、「編集を続ける」なら閉じない', () => {
    const { onClose } = renderDialog()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.getByRole('dialog', { name: '変更を破棄しますか?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '編集を続ける' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '変更を破棄しますか?' })).not.toBeInTheDocument()
  })

  it('破棄の確認で「破棄する」を押すと閉じる', () => {
    const { onClose } = renderDialog()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    fireEvent.click(screen.getByRole('button', { name: '破棄する' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('変更がないときのEscは、確認なしで閉じる', () => {
    const { onClose } = renderDialog()
    fireEvent.keyDown(screen.getByRole('dialog', { name: '仕訳を編集' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('変更があるときのEscは、破棄の確認を出す', () => {
    const { onClose } = renderDialog()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.keyDown(screen.getByRole('dialog', { name: '仕訳を編集' }), { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '変更を破棄しますか?' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
  it('Ctrl+Enter で、入力欄の中からでも保存できる(計画Issue #411)。ボタンには、ホバーで出すキーのガイドが付く', async () => {
    const { onSave } = renderDialog()
    fireEvent.keyDown(screen.getByDisplayValue('ランチ'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: '保存' })).toHaveAttribute('data-command-tip', '保存  Ctrl+Enter')
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveAttribute('data-command-tip', 'キャンセル  Esc')
  })
})
