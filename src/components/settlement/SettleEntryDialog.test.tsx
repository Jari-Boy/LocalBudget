// @vitest-environment jsdom
/**
 * 精算の仕訳の起票ダイアログ(SettleEntryDialog、計画Issue #341)のコンポーネントテスト。
 * 精算タブの「+ 精算の仕訳を起票」で開く、仕訳画面の新規仕訳と同じ入力欄(JournalEntryEditor)を持つダイアログを検証する:
 * 精算バッチの文脈(バッチ名・方向・相手・残高)の表示、精算バッチの行の固定(金額は編集可)、
 * 入力が足りないときは起票せずに理由を出すこと、入力が揃えば組み立てた仕訳の入力を渡すこと、閉じる操作。
 * 外部依存なし(マスタ・初期値は props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import { createLineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import type { JournalEditorMaster } from '../journal-entry/JournalEntryEditor'
import { buildSettleEntryInitialValue } from './settleEntryForm'
import { SettleEntryDialog, type SettleEntryDialogProps } from './SettleEntryDialog'

afterEach(cleanup)

function account(id: number, name: string, category: Account['category'], isSystemManaged = false): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  } as Account
}

const accounts = [account(2, '普通預金', 'asset'), account(3, '未収金', 'asset', true)]
const member = (id: number, name: string) => ({ id, name, isGroup: false, isActive: true, createdAt: '', updatedAt: '' })
const master: JournalEditorMaster = {
  accounts,
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [member(1, '夫'), member(2, '妻')],
  batches: [
    { id: 7, name: '沖縄旅行', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' },
  ],
}
const resolver = createLineHouseholdMemberResolver(accounts, 1)
const seed = {
  entryDate: '2026-12-09',
  memo: '沖縄旅行 精算',
  bookkeeperId: 1,
  settlementAccountId: 3,
  settlementSide: 'credit' as const,
  batchId: 7,
  targetMemberId: 2,
  amount: 12000,
  resolveLineHouseholdMemberId: resolver,
}

function renderDialog(overrides: Partial<SettleEntryDialogProps> = {}) {
  const onSubmit = vi.fn()
  const onClose = vi.fn()
  const initialValue = buildSettleEntryInitialValue(seed)
  render(
    <SettleEntryDialog
      batchName="沖縄旅行"
      directionLabel="未収金を減らす"
      pairText="夫 × 妻"
      balance={12000}
      initialValue={initialValue}
      master={master}
      buildParams={{ settlementAccountId: 3, batchId: 7, targetMemberId: 2, resolveLineHouseholdMemberId: resolver }}
      submitting={false}
      error=""
      onSubmit={onSubmit}
      onClose={onClose}
      {...overrides}
    />,
  )
  return { onSubmit, onClose, initialValue }
}

/** 相手科目の行に、科目(普通預金)を入れた初期値 */
function withCounterAccount() {
  const value = buildSettleEntryInitialValue(seed)
  return { ...value, lines: value.lines.map((l) => (l.line.accountId === null ? { ...l, line: { ...l.line, accountId: 2 } } : l)) }
}

/** 借方に費用の科目(食費)を入れた状態。取引先・プロジェクトの選択欄は、費用・収益の科目の行にだけ出る */
function withExpenseDebit(): Partial<SettleEntryDialogProps> {
  const value = buildSettleEntryInitialValue(seed)
  return {
    master: { ...master, accounts: [...accounts, account(4, '食費', 'expense')] },
    initialValue: { ...value, lines: value.lines.map((l) => (l.line.accountId === null ? { ...l, line: { ...l.line, accountId: 4 } } : l)) },
  }
}

describe('SettleEntryDialog', () => {
  it('「精算の仕訳を起票」のダイアログに、バッチ名・方向・組・精算する残高を出す', () => {
    renderDialog()

    const dialog = screen.getByRole('dialog', { name: '精算の仕訳を起票' })
    const context = within(dialog).getByLabelText('精算バッチ')
    expect(context).toHaveTextContent('沖縄旅行')
    expect(context).toHaveTextContent('未収金を減らす')
    expect(context).toHaveTextContent('夫 × 妻')
    expect(context).toHaveTextContent('￥12,000')
  })

  it('開いた直後に、フォーカスがダイアログの中に移る(下のダイアログの Esc ではなく、このダイアログの Esc が効くように)', () => {
    renderDialog()
    expect(screen.getByRole('dialog', { name: '精算の仕訳を起票' })).toContainElement(document.activeElement as HTMLElement)
  })

  it('仕訳画面の新規仕訳と同じ入力欄(取引日・摘要・起票者・コメント・借方・貸方)を出し、摘要の初期値は「バッチ名 精算」になる', () => {
    renderDialog()

    expect(screen.getByLabelText('取引日')).toHaveValue('2026-12-09')
    expect(screen.getByLabelText('摘要(任意)')).toHaveValue('沖縄旅行 精算')
    expect(screen.getByLabelText('コメント(任意)')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '借方' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '貸方' })).toBeInTheDocument()
  })

  it('精算バッチの行(貸方の未収金)は、科目を変えられず、選んで Delete を押しても削除できないが、金額は編集できる', () => {
    renderDialog()

    const credit = screen.getByRole('group', { name: '貸方' })
    const handle = within(credit).getByRole('button', { name: '未収金の行を選択' })
    fireEvent.click(handle)
    fireEvent.keyDown(handle, { key: 'Delete' })
    expect(within(credit).getByLabelText('未収金の金額')).toBeInTheDocument()
    expect(within(credit).getByLabelText('未収金の金額')).toBeEnabled()
  })

  it('相手科目が未選択のまま「起票してバッチに紐付け」を押すと、起票せずに理由を出す', () => {
    const { onSubmit } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: '起票してバッチに紐付け' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('未選択の科目があります')
  })

  it('入力が揃っていれば、精算バッチのタグ付きの行を含む仕訳の入力を渡す', () => {
    const { onSubmit } = renderDialog({ initialValue: withCounterAccount() })

    fireEvent.click(screen.getByRole('button', { name: '起票してバッチに紐付け' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      entryDate: '2026-12-09',
      memo: '沖縄旅行 精算',
      householdMemberId: 1,
      lines: [
        expect.objectContaining({ accountId: 3, side: 'credit', amount: 12000, settlementBatchId: 7, householdMemberId: 2 }),
        expect.objectContaining({ accountId: 2, side: 'debit', amount: 12000 }),
      ],
    })
  })

  it('摘要を書き換えると、書き換えた内容で起票する', () => {
    const { onSubmit } = renderDialog({ initialValue: withCounterAccount() })

    fireEvent.change(screen.getByLabelText('摘要(任意)'), { target: { value: '現金で精算' } })
    fireEvent.click(screen.getByRole('button', { name: '起票してバッチに紐付け' }))

    expect(onSubmit.mock.calls[0][0]).toMatchObject({ memo: '現金で精算' })
  })

  it('起票中は、起票ボタンを押せない', () => {
    renderDialog({ initialValue: withCounterAccount(), submitting: true })

    expect(screen.getByRole('button', { name: '起票してバッチに紐付け' })).toBeDisabled()
  })

  it('起票に失敗した理由(error)をダイアログの中に出す', () => {
    renderDialog({ error: '精算を記録できませんでした' })

    expect(screen.getByRole('alert')).toHaveTextContent('精算を記録できませんでした')
  })

  it('「キャンセル」で、起票せずに閉じる', () => {
    const { onSubmit, onClose } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))

    expect(onClose).toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('Escapeでも、起票せずに閉じる', () => {
    const { onSubmit, onClose } = renderDialog()

    fireEvent.keyDown(screen.getByLabelText('摘要(任意)'), { key: 'Escape' })

    expect(onClose).toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('作成の導線(creation)を渡すと、取引先・プロジェクトの選択欄に「+ 新規追加」が出て、押すと要求を呼ぶ', () => {
    const onRequestCreateCounterparty = vi.fn()
    const onRequestCreateProject = vi.fn()
    renderDialog({ ...withExpenseDebit(), creation: { onRequestCreateCounterparty, onRequestCreateProject } })

    const debit = screen.getByRole('group', { name: '借方' })
    fireEvent.click(within(debit).getAllByRole('button', { name: /^取引先/ })[0])
    fireEvent.click(within(screen.getByRole('dialog', { name: '取引先' })).getByRole('button', { name: /^\+ .*追加$/ }))
    expect(onRequestCreateCounterparty).toHaveBeenCalledTimes(1)

    fireEvent.click(within(debit).getAllByRole('button', { name: /^プロジェクト/ })[0])
    fireEvent.click(within(screen.getByRole('dialog', { name: 'プロジェクト' })).getByRole('button', { name: /^\+ .*追加$/ }))
    expect(onRequestCreateProject).toHaveBeenCalledTimes(1)
  })

  it('作成の導線を渡さなければ、選択欄に「+ 新規追加」を出さない', () => {
    renderDialog(withExpenseDebit())

    const debit = screen.getByRole('group', { name: '借方' })
    fireEvent.click(within(debit).getAllByRole('button', { name: /^取引先/ })[0])
    expect(within(screen.getByRole('dialog', { name: '取引先' })).queryByRole('button', { name: /^\+ .*追加$/ })).not.toBeInTheDocument()
  })
  it('Ctrl+Enter で、入力欄の中からでも起票できる(計画Issue #411)。起票中は何もしない。ボタンには、キーのガイドが付く', () => {
    const { onSubmit } = renderDialog({ initialValue: withCounterAccount() })
    fireEvent.keyDown(screen.getByRole('button', { name: 'キャンセル' }), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '起票してバッチに紐付け' })).toHaveAttribute('data-command-tip', '起票してバッチに紐付け  Ctrl+Enter')
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveAttribute('data-command-tip', 'キャンセル  Esc')
  })

  it('起票中(submitting)の Ctrl+Enter は、二重に起票しない', () => {
    const { onSubmit } = renderDialog({ initialValue: withCounterAccount(), submitting: true })
    fireEvent.keyDown(screen.getByRole('button', { name: 'キャンセル' }), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
