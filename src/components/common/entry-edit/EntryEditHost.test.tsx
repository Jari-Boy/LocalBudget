// @vitest-environment jsdom
/**
 * 「仕訳を編集」の共通の受け口(EntryEditHost、計画Issue #382)のコンポーネントテスト。
 * 編集ダイアログの保存(Repositoryの update → 呼び出し側の読み直し → 保存後の通知 → 閉じる)、保存の失敗、
 * 選択欄の「+ 新規追加」(取引先・プロジェクトの作成ダイアログが編集ダイアログより前面に出て、作成後に読み直して行に選ばせる)を検証する。
 * 外部依存なし(Repositoryはモック、マスタ・仕訳は props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../infrastructure/i18n/i18n'
import type { Account } from '../../../domain/account/Account'
import type { JournalEntry } from '../../../domain/journal/JournalEntry'
import { EntryEditHost, type EntryEditData, type EntryEditRepositories } from './EntryEditHost'

afterEach(cleanup)

const account = (id: number, name: string, category: Account['category']) =>
  ({ id, category, name, isReconcilable: null, hasExternalStatement: null, isActive: true, isSystemManaged: false, autoBalanceAdjustment: true, householdMemberId: null, accountGroupId: null, sortOrder: id, createdAt: '', updatedAt: '' }) as Account

const data: EntryEditData = {
  accounts: [account(1, '食費', 'expense'), account(2, '普通預金', 'asset')],
  accountGroups: [],
  counterparties: [],
  counterpartyGroups: [],
  projects: [],
  projectGroups: [],
  members: [
    { id: 1, name: '夫', isGroup: false, isActive: true, createdAt: '', updatedAt: '' },
    { id: 2, name: '妻', isGroup: false, isActive: true, createdAt: '', updatedAt: '' },
  ],
  batches: [],
}

const entry: JournalEntry = {
  id: 1,
  entryDate: '2026-10-05',
  memo: 'ランチ',
  comment: null,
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

function setup(updateError?: Error) {
  const update = vi.fn(async (_id: number, _input: unknown) => {
    if (updateError !== undefined) throw updateError
    return {} as JournalEntry
  })
  const repositories = {
    journalEntryRepository: { update },
    accountRepository: { create: vi.fn() },
    accountGroupRepository: { create: vi.fn() },
    counterpartyRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 50, name: input.name })) },
    counterpartyGroupRepository: { create: vi.fn() },
    projectRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 60, name: input.name })) },
    projectGroupRepository: { create: vi.fn() },
    settlementBatchRepository: { create: vi.fn() },
  }
  const onChanged = vi.fn(async () => 'fresh')
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <EntryEditHost
      entry={entry}
      data={data}
      repositories={repositories as unknown as EntryEditRepositories}
      onChanged={onChanged}
      onSaved={onSaved}
      onClose={onClose}
    />,
  )
  return { repositories, update, onChanged, onSaved, onClose }
}

const inEditor = () => within(screen.getByRole('dialog', { name: '仕訳を編集' }))
const dialogNamed = (name: string) => within(screen.getByRole('dialog', { name }))

describe('EntryEditHost', () => {
  it('保存すると、仕訳のidで update を呼び、読み直し、読み直した結果を保存後の通知に渡して閉じる', async () => {
    const { update, onChanged, onSaved, onClose } = setup()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith(1, expect.objectContaining({ memo: '夕食', lines: [expect.objectContaining({ id: 11 }), expect.objectContaining({ id: 12 })] }))
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledWith(entry, 'fresh')
  })

  it('保存に失敗したら、閉じず・読み直さず、エラーをダイアログに出す', async () => {
    const { onChanged, onSaved, onClose } = setup(new Error('保存できませんでした'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした')
    expect(onChanged).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('取引先の「+ 新規追加」で作ると、Repositoryで作成して読み直し、前面の作成ダイアログを閉じる(編集中の内容は消えない)', async () => {
    const { repositories, onChanged } = setup()
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(inEditor().getAllByRole('button', { name: /^取引先/ })[0])
    fireEvent.click(within(screen.getByRole('dialog', { name: '取引先' })).getByRole('button', { name: /^\+ .*追加$/ }))
    expect(screen.getByRole('dialog', { name: '取引先を追加' }).parentElement).toHaveClass('import-dialog__backdrop--nested')
    fireEvent.change(dialogNamed('取引先を追加').getByLabelText('取引先名'), { target: { value: '新しい店' } })
    fireEvent.click(dialogNamed('取引先を追加').getByRole('button', { name: '追加' }))
    await waitFor(() => expect(repositories.counterpartyRepository.create).toHaveBeenCalledWith({ name: '新しい店', counterpartyGroupId: null }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '取引先を追加' })).not.toBeInTheDocument())
    expect(screen.getByDisplayValue('夕食')).toBeInTheDocument()
  })

  it('プロジェクトの「+ 新規追加」で、Repositoryでプロジェクトを作成する', async () => {
    const { repositories } = setup()
    fireEvent.click(inEditor().getAllByRole('button', { name: /^プロジェクト/ })[0])
    fireEvent.click(within(screen.getByRole('dialog', { name: 'プロジェクト' })).getByRole('button', { name: /^\+ .*追加$/ }))
    fireEvent.change(dialogNamed('プロジェクトを追加').getByLabelText('プロジェクト名'), { target: { value: '夏の旅行' } })
    fireEvent.click(dialogNamed('プロジェクトを追加').getByRole('button', { name: '追加' }))
    await waitFor(() => expect(repositories.projectRepository.create).toHaveBeenCalledWith({ name: '夏の旅行', projectGroupId: null }))
  })

  it('科目の「+ 新規追加」を押すと、編集ダイアログより前面に「科目を登録」のダイアログが開く', () => {
    setup()
    fireEvent.click(inEditor().getAllByRole('button', { name: /^科目/ })[0])
    fireEvent.click(within(screen.getByRole('dialog', { name: '科目' })).getByRole('button', { name: /^\+ .*追加$/ }))
    expect(screen.getByRole('dialog', { name: '科目を登録' }).parentElement).toHaveClass('import-dialog__backdrop--nested')
  })

  it('開いている間は、読み物のダイアログ(ModalDialog、z-index 60)より編集ダイアログを前に出すため、body に印を付け、閉じたら外す', () => {
    const { unmount } = render(<EntryEditHost entry={entry} data={data} repositories={{} as EntryEditRepositories} onChanged={async () => {}} onClose={() => {}} />)
    expect(document.body).toHaveAttribute('data-entry-edit-open')
    unmount()
    expect(document.body).not.toHaveAttribute('data-entry-edit-open')
  })

  it('note を渡すと、編集ダイアログの注記に出す', () => {
    const repositories = {} as EntryEditRepositories
    render(<EntryEditHost entry={entry} data={data} repositories={repositories} onChanged={async () => {}} onClose={() => {}} note="割勘の選択・分担は保たれます。" />)
    expect(screen.getByText('割勘の選択・分担は保たれます。仕訳の削除は仕訳画面で行います。')).toBeInTheDocument()
  })
})
