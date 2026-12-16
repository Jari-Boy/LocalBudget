// @vitest-environment jsdom
/**
 * 明細行単位の表(JournalLineTable)のインライン編集での行操作(計画Issue #397・#411)のコンポーネントテスト。仕訳の行エディタ
 * (JournalLinesEditor)と同じ操作が、編集中の仕訳の行に効くことを検証する。計画Issue #411 で、操作の帯(元に戻す・やり直す・
 * 選択中のコピー等のボタン)を廃止し、右クリックのメニューに移した:
 * (1)各行の科目の左のハンドルで行を選ぶ。操作の帯は出ない、
 * (2)選択中の Delete で行を消し、借方・貸方の最低1行は消さない(通知は保存の行に出る)、行の右端の「×」は出さない、
 * (3)Ctrl+C / Ctrl+V で、貸方の行を借方の行へ上書きできる(貼り付け先の側のまま)、
 * (4)Ctrl+Z で元に戻し、Ctrl+Y でやり直し、入力欄にフォーカスがあるときは行の操作をしない、
 * (5)編集中でない仕訳にはハンドルを出さない、
 * (6)明細行の右クリックで操作の一覧が出て、選んだ操作が実行できる。入力欄の上はブラウザ標準のメニューのまま。外部依存なし(編集内容は Harness の state で模す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { fromJournalLine } from './journalEntryFormLine'
import type { JournalEditorMaster, JournalEditorValue } from './JournalEntryEditor'
import { JournalLineTable, type JournalLineTableLookup } from './JournalLineTable'
import { clearCopiedRows } from './useJournalRowOps'

afterEach(() => {
  cleanup()
  clearCopiedRows()
})

function account(id: number, name: string, category: Account['category']): Account {
  return {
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
  }
}

const accounts = [account(1, '食費', 'expense'), account(2, '普通預金', 'asset')]

const master: JournalEditorMaster = {
  accounts,
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [{ id: 1, name: '太郎', isGroup: false, isActive: true, createdAt: '', updatedAt: '' }],
  batches: [],
}

const lookup: JournalLineTableLookup = {
  accountName: (id) => accounts.find((a) => a.id === id)?.name ?? '',
  projectName: () => '',
  counterpartyName: () => '',
  batchName: () => '',
  memberName: () => '太郎',
}

function line(id: number, entryId: number, side: 'debit' | 'credit', accountId: number, amount: number): JournalLine {
  return { id, journalEntryId: entryId, accountId, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side, amount, createdAt: '' }
}

function entry(id: number, memo: string, lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate: '2026-11-10',
    memo,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines,
  } as JournalEntry
}

/** 借方=食費1,000・食費500、貸方=普通預金1,500 の編集中の仕訳。ほかに、編集していない仕訳 */
const target = entry(1, '買い物', [line(11, 1, 'debit', 1, 1000), line(12, 1, 'debit', 1, 500), line(13, 1, 'credit', 2, 1500)])
const other = entry(2, '家賃', [line(21, 2, 'debit', 1, 80000), line(22, 2, 'credit', 2, 80000)])

const valueOf = (e: JournalEntry): JournalEditorValue => ({
  entryDate: e.entryDate,
  memo: e.memo ?? '',
  comment: '',
  householdMemberId: e.householdMemberId,
  lines: e.lines.map((l, i) => ({ key: i + 1, line: fromJournalLine(l) })),
})

function Harness() {
  const [value, setValue] = useState(valueOf(target))
  return (
    <JournalLineTable
      entries={[target, other]}
      lookup={lookup}
      selectedId={1}
      onSelect={vi.fn()}
      editing={{
        entryId: 1,
        value,
        onChange: setValue,
        master,
        busy: false,
        onSave: vi.fn(),
        onCancel: vi.fn(),
        onDelete: vi.fn(),
        onDeleteCancel: vi.fn(),
        deleteArmed: false,
      }}
    />
  )
}

const handles = (side: '借方' | '貸方') => screen.getAllByRole('button', { name: `${side}の行を選択` })
const amounts = (side: '借方' | '貸方') => screen.getAllByLabelText(`${side}の金額`).map((e) => (e as HTMLInputElement).value)
const menu = () => screen.queryByRole('menu', { name: '明細行の操作' })
const menuItem = (name: RegExp) => within(screen.getByRole('menu', { name: '明細行の操作' })).getByRole('menuitem', { name })

describe('JournalLineTable(インライン編集)の行操作', () => {
  it('編集中の仕訳の行にだけハンドルが出る。押すと行を選ぶ。操作の帯(N行を選択中・元に戻す・やり直す)は出さない', () => {
    render(<Harness />)
    expect(handles('借方')).toHaveLength(2)
    expect(handles('貸方')).toHaveLength(1)

    fireEvent.click(handles('借方')[0])
    expect(handles('借方')[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText(/行を選択中/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '元に戻す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'やり直す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^コピー/ })).not.toBeInTheDocument()
  })

  it('行の右端の「×」は出さない。選んで Delete で消せ、借方・貸方の最後の1行は消さず保存の行に通知する', () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: /の行を削除/ })).not.toBeInTheDocument()

    fireEvent.click(handles('借方')[0])
    fireEvent.keyDown(handles('借方')[0], { key: 'Delete' })
    expect(amounts('借方')).toEqual(['500'])

    fireEvent.click(handles('貸方')[0])
    fireEvent.keyDown(handles('貸方')[0], { key: 'Delete' })
    expect(amounts('貸方')).toEqual(['1,500'])
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('借方・貸方には最低1行が必要です')
    // 通知は、保存ボタンの行(保存・キャンセルと同じ行)に出る
    expect(alert.closest('tr')).toBe(screen.getByRole('button', { name: '保存' }).closest('tr'))
  })

  it('貸方の行をコピーして借方の行へ Ctrl+V で上書きできる(貼り付け先の側のまま)', () => {
    render(<Harness />)
    fireEvent.click(handles('貸方')[0])
    fireEvent.keyDown(handles('貸方')[0], { key: 'c', ctrlKey: true })
    fireEvent.click(handles('借方')[1])
    fireEvent.keyDown(handles('借方')[1], { key: 'v', ctrlKey: true })

    expect(amounts('借方')).toEqual(['1,000', '1,500'])
    expect(amounts('貸方')).toEqual(['1,500'])
  })

  it('Ctrl+Z で元に戻り、Ctrl+Y でやり直せる。入力欄にフォーカスがあるときは行を操作しない', () => {
    render(<Harness />)
    fireEvent.click(handles('借方')[0])
    fireEvent.keyDown(handles('借方')[0], { key: 'Delete' })
    expect(amounts('借方')).toEqual(['500'])

    // 入力欄にフォーカスがあるときの Ctrl+Z は、行を操作しない
    fireEvent.keyDown(screen.getAllByLabelText('借方の金額')[0], { key: 'z', ctrlKey: true })
    expect(amounts('借方')).toEqual(['500'])

    fireEvent.keyDown(handles('借方')[0], { key: 'z', ctrlKey: true })
    expect(amounts('借方')).toEqual(['1,000', '500'])
    fireEvent.keyDown(handles('借方')[0], { key: 'y', ctrlKey: true })
    expect(amounts('借方')).toEqual(['500'])
  })

  it('編集していない仕訳の行には、ハンドルを出さない', () => {
    render(<Harness />)
    const otherRow = screen.getByRole('button', { name: '家賃' }).closest('tbody') as HTMLElement
    expect(within(otherRow).queryByRole('button', { name: /の行を選択/ })).not.toBeInTheDocument()
  })
})

describe('JournalLineTable(インライン編集)の右クリックメニュー', () => {
  it('明細行のハンドルを右クリックすると、その行を選択して、操作の一覧が出る。見出しは「1行を選択中」', () => {
    render(<Harness />)
    expect(menu()).not.toBeInTheDocument()
    fireEvent.contextMenu(handles('借方')[0])
    expect(menu()).toBeInTheDocument()
    expect(handles('借方')[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1行を選択中')).toBeInTheDocument()
    for (const name of [/^コピー/, /^上書き貼り付け/, /^下に挿入/, /^削除/, /^選択解除/, /^元に戻す/, /^やり直す/]) {
      expect(menuItem(name)).toBeInTheDocument()
    }
    expect(menuItem(/^コピー/)).toHaveTextContent('Ctrl+C')
    expect(menuItem(/^削除/)).toHaveTextContent('Delete')
  })

  it('選択中の行の上で右クリックしたときは、選択をそのままにする(Ctrl+クリックで選んだ複数行が1行にならない)', () => {
    render(<Harness />)
    fireEvent.click(handles('借方')[0])
    fireEvent.click(handles('借方')[1], { ctrlKey: true })
    fireEvent.contextMenu(handles('借方')[1])
    expect(screen.getByText('2行を選択中')).toBeInTheDocument()
  })

  it('メニューの「削除」で選んだ行が消え、メニューは閉じる。元に戻すはコピーや変更をするまで選べない', () => {
    render(<Harness />)
    fireEvent.contextMenu(handles('借方')[0])
    expect(menuItem(/^元に戻す/)).toBeDisabled()
    expect(menuItem(/^上書き貼り付け/)).toBeDisabled()
    fireEvent.click(menuItem(/^削除/))
    expect(amounts('借方')).toEqual(['500'])
    expect(menu()).not.toBeInTheDocument()

    fireEvent.contextMenu(handles('借方')[0])
    expect(menuItem(/^元に戻す/)).toBeEnabled()
    fireEvent.click(menuItem(/^元に戻す/))
    expect(amounts('借方')).toEqual(['1,000', '500'])
  })

  it('メニューのコピーと上書き貼り付けで、貸方の行を借方の行へ上書きできる', () => {
    render(<Harness />)
    fireEvent.contextMenu(handles('貸方')[0])
    fireEvent.click(menuItem(/^コピー/))
    fireEvent.contextMenu(handles('借方')[1])
    fireEvent.click(menuItem(/^上書き貼り付け/))
    expect(amounts('借方')).toEqual(['1,000', '1,500'])
  })

  it('入力欄(金額)の上の右クリックは、ブラウザ標準のメニューのまま(独自のメニューを出さない)', () => {
    render(<Harness />)
    const notPrevented = fireEvent.contextMenu(screen.getAllByLabelText('借方の金額')[0])
    expect(notPrevented).toBe(true)
    expect(menu()).not.toBeInTheDocument()
  })

  it('Esc でメニューを閉じる', () => {
    render(<Harness />)
    fireEvent.contextMenu(handles('借方')[0])
    fireEvent.keyDown(screen.getByRole('menu', { name: '明細行の操作' }), { key: 'Escape' })
    expect(menu()).not.toBeInTheDocument()
  })
})
