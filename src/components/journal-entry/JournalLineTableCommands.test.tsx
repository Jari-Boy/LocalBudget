// @vitest-environment jsdom
/**
 * 明細行単位の表(JournalLineTable)の保存の行・キー操作・左側の列(計画Issue #411)のコンポーネントテスト:
 * (1)保存の行に、貸借の通知・保存・キャンセル・仕訳を削除が左からこの順で並び、貸借の通知は貸方の行から移っている、
 * (2)各ボタンにキーのガイド(data-command-tip・aria-keyshortcuts)が付く、
 * (3)Ctrl+Enter で保存、Esc でキャンセル(変更があれば破棄の確認)、Ctrl+Delete で削除の確認を開く(入力欄の中は除く)、
 * (4)日付・出どころ・摘要・コメントは、仕訳ごとに1つのセル(rowspan)で、2行目以降の行には出ない。外部依存なし。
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

function Harness(props: { balanced?: boolean; busy?: boolean; dirty?: boolean; deleteArmed?: boolean; withEditing?: boolean; handlers?: { onSave?: () => void; onCancel?: () => void; onDelete?: () => void } }) {
  const [value, setValue] = useState(() => {
    const v = valueOf(target)
    return props.balanced === false ? { ...v, lines: v.lines.map((l, i) => (i === 0 ? { ...l, line: { ...l.line, amountInput: '999' } } : l)) } : v
  })
  const h = props.handlers ?? {}
  return (
    <JournalLineTable
      entries={[target, other]}
      lookup={lookup}
      selectedId={1}
      onSelect={vi.fn()}
      editing={
        props.withEditing === false
          ? undefined
          : {
              entryId: 1,
              value,
              onChange: setValue,
              master,
              busy: props.busy ?? false,
              dirty: props.dirty ?? false,
              onSave: h.onSave ?? vi.fn(),
              onCancel: h.onCancel ?? vi.fn(),
              onDelete: h.onDelete ?? vi.fn(),
              onDeleteCancel: vi.fn(),
              deleteArmed: props.deleteArmed ?? false,
            }
      }
    />
  )
}

const saveRow = () => screen.getByRole('button', { name: '保存' }).closest('tr') as HTMLElement

describe('JournalLineTable(インライン編集)の保存の行', () => {
  it('貸借の通知・保存・キャンセル・仕訳を削除が、同じ行に左からこの順で並ぶ', () => {
    render(<Harness balanced={false} />)
    const row = saveRow()
    const status = within(row).getByRole('status')
    expect(status).toHaveTextContent('貸借が合っていません')
    const order = [status, within(row).getByRole('button', { name: '保存' }), within(row).getByRole('button', { name: 'キャンセル' }), within(row).getByRole('button', { name: '仕訳を削除' })]
    for (let i = 0; i < order.length - 1; i++) {
      expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('貸方の行(+ 貸方の行)には、貸借の通知を出さず、貸方合計だけが残る', () => {
    render(<Harness balanced={false} />)
    const addCredit = screen.getByRole('button', { name: '+ 貸方の行' }).closest('tr') as HTMLElement
    expect(within(addCredit).queryByRole('status')).not.toBeInTheDocument()
    expect(addCredit).toHaveTextContent('貸方合計')
  })

  it('各ボタンにキーのガイドが付く(ホバー・フォーカスで出すふきだしの文言と aria-keyshortcuts)', () => {
    render(<Harness />)
    const save = screen.getByRole('button', { name: '保存' })
    expect(save).toHaveAttribute('data-command-tip', '保存  Ctrl+Enter')
    expect(save).toHaveAttribute('aria-keyshortcuts', 'Control+Enter')
    const cancel = screen.getByRole('button', { name: 'キャンセル' })
    expect(cancel).toHaveAttribute('data-command-tip', 'キャンセル  Esc')
    const del = screen.getByRole('button', { name: '仕訳を削除' })
    expect(del).toHaveAttribute('data-command-tip', expect.stringContaining('Ctrl+Delete'))
    expect(del).toHaveAttribute('aria-keyshortcuts', 'Control+Delete')
  })
})

describe('JournalLineTable(インライン編集)のキー操作', () => {
  it('Ctrl+Enter で、入力欄の中でも保存する。貸借が合わないとき・保存中は保存しない', () => {
    const onSave = vi.fn()
    const { unmount } = render(<Harness handlers={{ onSave }} />)
    fireEvent.keyDown(screen.getAllByLabelText('借方の金額')[0], { key: 'Enter', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
    unmount()

    render(<Harness balanced={false} handlers={{ onSave }} />)
    fireEvent.keyDown(screen.getAllByLabelText('借方の金額')[0], { key: 'Enter', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('Ctrl+Delete は、金額などの入力欄の中では、削除の確認を開かない(「次の単語を削除」を奪わない)', () => {
    const onDelete = vi.fn()
    render(<Harness handlers={{ onDelete }} />)
    fireEvent.keyDown(screen.getAllByLabelText('借方の金額')[0], { key: 'Delete', ctrlKey: true })
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('Ctrl+Delete(ハンドルなど入力欄の外)で onDelete を呼ぶ。削除の確認中(deleteArmed)は呼ばない', () => {
    const onDelete = vi.fn()
    const { unmount } = render(<Harness handlers={{ onDelete }} />)
    fireEvent.keyDown(screen.getAllByRole('button', { name: '借方の行を選択' })[0], { key: 'Delete', ctrlKey: true })
    expect(onDelete).toHaveBeenCalledTimes(1)
    unmount()

    const onDelete2 = vi.fn()
    render(<Harness deleteArmed handlers={{ onDelete: onDelete2 }} />)
    fireEvent.keyDown(screen.getAllByRole('button', { name: '借方の行を選択' })[0], { key: 'Delete', ctrlKey: true })
    expect(onDelete2).not.toHaveBeenCalled()
  })

  it('Esc は、変更がなければそのままキャンセルする', () => {
    const onCancel = vi.fn()
    render(<Harness handlers={{ onCancel }} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '保存' }), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('Esc は、変更があれば「変更を破棄しますか?」の確認を出し、「破棄する」で初めてキャンセルする', () => {
    const onCancel = vi.fn()
    render(<Harness dirty handlers={{ onCancel }} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '保存' }), { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '変更を破棄しますか?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '破棄する' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('編集を始めた直後(どの欄も押していない状態)でも、フォーカスが編集中の仕訳の中にあり、Esc・Ctrl+Enter が効く', () => {
    const onCancel = vi.fn()
    const onSave = vi.fn()
    render(<Harness handlers={{ onCancel, onSave }} />)
    const active = document.activeElement as HTMLElement
    expect(active.closest('tbody')).toHaveClass('journal-line-table__editing')
    fireEvent.keyDown(active, { key: 'Enter', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(active, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('編集中の仕訳の余白(入力欄でない部分)を押しても、フォーカスは編集中の仕訳の中に残り、Esc が効く', () => {
    const onCancel = vi.fn()
    render(<Harness handlers={{ onCancel }} />)
    const body = screen.getAllByLabelText('借方の金額')[0].closest('tbody') as HTMLElement
    expect(body).toHaveAttribute('tabindex', '-1')
    body.focus()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('行を選択中の Esc は、キャンセルではなく選択解除だけ(ハンドルにフォーカスがあるとき)', () => {
    const onCancel = vi.fn()
    render(<Harness handlers={{ onCancel }} />)
    const handle = screen.getAllByRole('button', { name: '借方の行を選択' })[0]
    fireEvent.click(handle)
    fireEvent.keyDown(handle, { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
    expect(handle).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('JournalLineTable の左側の列(日付・出どころ・摘要・コメント)', () => {
  it('閲覧: 複数行の仕訳では、1行目の左側のセルが行をまたぎ(rowspan)、2行目以降の行には左側のセルを出さない', () => {
    render(<Harness withEditing={false} />)
    const body = screen.getByRole('button', { name: '買い物' }).closest('tbody') as HTMLElement
    const rows = body.querySelectorAll('tr')
    expect(rows).toHaveLength(2)
    const first = rows[0].querySelectorAll('td')
    expect(first[0]).toHaveAttribute('rowspan', '2')
    expect(first[3]).toHaveAttribute('rowspan', '2')
    // 2行目は、借方5列+貸方5列だけ
    expect(rows[1].querySelectorAll('td')).toHaveLength(10)
  })

  it('編集: 左側のセルは「+ 借方の行」の行の高さまでまたぎ、2行目と「+ 借方の行」の行には左側のセルを出さない', () => {
    render(<Harness />)
    const body = screen.getAllByLabelText('借方の金額')[0].closest('tbody') as HTMLElement
    const rows = [...body.querySelectorAll('tr')]
    // 明細2行 + 「+ 借方の行」の行 + 保存の行
    expect(rows).toHaveLength(4)
    expect(rows[0].querySelector('td')).toHaveAttribute('rowspan', '3')
    expect(rows[1].querySelectorAll('td')).toHaveLength(10)
    expect(rows[2].querySelectorAll('td')).toHaveLength(2)
  })

  it('1行だけの仕訳(家賃)の左側のセルは、行をまたがない(rowspan が 1 以下)', () => {
    render(<Harness withEditing={false} />)
    const body = screen.getByRole('button', { name: '家賃' }).closest('tbody') as HTMLElement
    const first = body.querySelector('td') as HTMLElement
    expect(Number(first.getAttribute('rowspan') ?? '1')).toBe(1)
  })
})
