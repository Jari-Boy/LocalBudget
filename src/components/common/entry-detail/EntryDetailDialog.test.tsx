// @vitest-environment jsdom
/**
 * 仕訳の詳細ダイアログ(EntryDetailDialog、計画Issue #153・#351)のコンポーネントテスト。
 * 割勘履歴・精算バッチ・分析の内訳の仕訳から、仕訳画面へ移動せずに仕訳の中身を読み取り専用で確認できること、
 * 概要(日付・摘要・起票者と、下段に幅いっぱいのコメント)、借方・貸方を1つの表(仕訳一覧の明細行単位と同じ
 * 「借方 | 貸方」の2段見出し・行番号で対応づけ・列はSIDE_COLUMNS)に出すこと、閉じる操作、
 * 列幅の調整(見出しのつまみ。借方と貸方の同じ種類の列は連動し、保存して復元する)、
 * 「この仕訳を編集」ボタン(編集先を渡したときだけ出す、計画Issue #339)、
 * 「この仕訳に移動」ボタン(移動先を渡したときだけ出す。ルーター無しで検証できる、計画Issue #391)を、外部依存なしの固定データで検証する。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../infrastructure/i18n/i18n'
import type { JournalEntry } from '../../../domain/journal/JournalEntry'
import { EntryDetailDialog } from './EntryDetailDialog'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const accounts = [
  { id: 1, name: '食費' },
  { id: 2, name: '日用品費' },
  { id: 3, name: '立替金' },
  { id: 4, name: '現金' },
]

const members = [
  { id: 1, name: '夫' },
  { id: 2, name: '妻' },
]

const projects = [{ id: 5, name: '年末年始' }]

const entry = {
  id: 3,
  entryDate: '2026-10-30',
  memo: 'ランチの割勘',
  comment: '会社の同僚と',
  currency: 'JPY',
  sourceType: 'expense_splitting',
  householdMemberId: 1,
  lines: [
    { id: 31, accountId: 1, side: 'debit', amount: 600, householdMemberId: 2, counterpartyId: null, settlementBatchId: null, projectId: 5 },
    { id: 32, accountId: 3, side: 'debit', amount: 600, householdMemberId: null, counterpartyId: 9, settlementBatchId: 7, projectId: null },
    { id: 33, accountId: 4, side: 'credit', amount: 1200, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, projectId: null },
  ],
} as unknown as JournalEntry

function renderDialog(overrides: Partial<JournalEntry> = {}, onClose = vi.fn()) {
  render(
    <EntryDetailDialog
      entry={{ ...entry, ...overrides } as JournalEntry}
      accounts={accounts}
      members={members}
      counterparties={[{ id: 9, name: '友人A' }]}
      batches={[{ id: 7, name: 'ランチの割勘' }]}
      projects={projects}
      onClose={onClose}
    />,
  )
  return { onClose }
}

/** 本体の行(見出しの2行を除く)のセルの文字 */
const bodyRows = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(2)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))

describe('EntryDetailDialog', () => {
  it('横に長い表の枠は、キーボードで移ってスクロールできる', () => {
    renderDialog()
    expect(screen.getByRole('table').parentElement).toHaveAttribute('tabindex', '0')
  })

  it('編集先(onEdit)を渡すと「この仕訳を編集」ボタンを出し、押すとその仕訳のidで呼ぶ', () => {
    const onEdit = vi.fn()
    render(
      <EntryDetailDialog entry={entry} accounts={accounts} members={[]} counterparties={[]} batches={[]} projects={[]} onClose={vi.fn()} onEdit={onEdit} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'この仕訳を編集' }))
    expect(onEdit).toHaveBeenCalledWith(3)
  })

  it('編集先を渡さないと「この仕訳を編集」ボタンは出さない', () => {
    renderDialog()
    expect(screen.queryByRole('button', { name: 'この仕訳を編集' })).toBeNull()
  })

  it('移動先(onNavigate)を渡すと「この仕訳に移動」ボタンを出し、押すとその仕訳のidで呼ぶ', () => {
    const onNavigate = vi.fn()
    render(
      <EntryDetailDialog entry={entry} accounts={accounts} members={[]} counterparties={[]} batches={[]} projects={[]} onClose={vi.fn()} onNavigate={onNavigate} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'この仕訳に移動' }))
    expect(onNavigate).toHaveBeenCalledWith(3)
  })

  it('移動先を渡さないと「この仕訳に移動」ボタンは出さない', () => {
    renderDialog()
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).toBeNull()
  })

  it('移動と編集の両方を渡すと、操作行に「移動 → 編集 → 閉じる」の順で並べる', () => {
    render(
      <EntryDetailDialog
        entry={entry}
        accounts={accounts}
        members={[]}
        counterparties={[]}
        batches={[]}
        projects={[]}
        onClose={vi.fn()}
        onNavigate={vi.fn()}
        onEdit={vi.fn()}
      />,
    )
    const names = within(screen.getByRole('dialog', { name: '仕訳の詳細' }))
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((name) => ['この仕訳に移動', 'この仕訳を編集', '閉じる'].includes(name ?? ''))
    expect(names).toEqual(['この仕訳に移動', 'この仕訳を編集', '閉じる'])
  })

  it('概要に日付・摘要・起票者・コメントを、この順で出す(日付は年/月/日)', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['日付', '摘要', '起票者', 'コメント'])
    expect(dialog).toHaveTextContent('2026/10/30')
    expect(dialog).toHaveTextContent('ランチの割勘')
    expect(dialog).toHaveTextContent('夫')
    expect(dialog).toHaveTextContent('会社の同僚と')
  })

  it('コメントは、日付・摘要・起票者の下の段に、幅いっぱいで出す', () => {
    renderDialog()
    const comment = screen.getByText('コメント').parentElement as HTMLElement
    expect(comment).toHaveClass('entry-detail__summary-item--full')
    expect(screen.getByText('日付').parentElement).not.toHaveClass('entry-detail__summary-item--full')
  })

  it('コメントが空のときも欄は出し、「(なし)」と表示する。摘要が空なら「(摘要なし)」', () => {
    renderDialog({ comment: null, memo: null } as Partial<JournalEntry>)
    const comment = screen.getByText('コメント').parentElement as HTMLElement
    expect(comment).toHaveTextContent('(なし)')
    expect(screen.getByRole('dialog', { name: '仕訳の詳細' })).toHaveTextContent('(摘要なし)')
  })

  it('借方と貸方を1つの表にして、「借方 | 貸方」の見出しの下に、科目・取引先・精算バッチ・プロジェクト・世帯メンバー・金額の順の列を並べる', () => {
    renderDialog()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(within(rows[0]).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['借方', '貸方'])
    const columns = ['科目', '取引先・精算バッチ', 'プロジェクト', '世帯メンバー', '金額']
    expect(within(rows[1]).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([...columns, ...columns])
  })

  it('借方と貸方の行は、行番号で対応づけて同じ行に並べる(足りない側は空欄)', () => {
    renderDialog()
    expect(bodyRows()).toEqual([
      ['食費', '', '年末年始', '妻', '600', '現金', '', '', '夫', '1,200'],
      ['立替金', '友人A', '', '', '600', '', '', '', '', ''],
    ])
  })

  it('取引先と精算バッチは1列に出す(取引先が無く精算バッチだけの行は精算バッチ名)', () => {
    renderDialog({
      lines: [
        { id: 41, accountId: 3, side: 'debit', amount: 100, householdMemberId: 1, counterpartyId: null, settlementBatchId: 7, projectId: null },
      ],
    } as unknown as Partial<JournalEntry>)
    expect(bodyRows()[0].slice(0, 5)).toEqual(['立替金', 'ランチの割勘', '', '夫', '100'])
  })

  it('貸方だけの仕訳は、借方側を空欄にして貸方側に出す', () => {
    renderDialog({
      lines: [
        { id: 51, accountId: 1, side: 'credit', amount: 900, householdMemberId: null, counterpartyId: null, settlementBatchId: null, projectId: null },
      ],
    } as unknown as Partial<JournalEntry>)
    expect(bodyRows()).toEqual([['', '', '', '', '', '食費', '', '', '', '900']])
  })

  it('金額の列は右寄せにする', () => {
    renderDialog()
    const amountCells = within(within(screen.getByRole('table')).getAllByRole('row')[2]).getAllByRole('cell')
    expect(amountCells[4]).toHaveClass('entry-detail__num')
    expect(amountCells[9]).toHaveClass('entry-detail__num')
  })

  it('列幅を変えるつまみを、借方・貸方の列ごとに出す(10個)', () => {
    renderDialog()
    const labels = screen.getAllByRole('separator').map((h) => h.getAttribute('aria-label'))
    expect(labels).toHaveLength(10)
    expect(labels[0]).toBe('借方の科目の列幅')
    expect(labels[5]).toBe('貸方の科目の列幅')
  })

  it('借方の列を広げると、貸方の同じ種類の列も同じ幅に広がる(連動)。調整した幅は保存して復元する', () => {
    renderDialog()
    const value = (name: string) => Number(screen.getByRole('separator', { name }).getAttribute('aria-valuenow'))
    const initial = value('借方の科目の列幅')

    fireEvent.keyDown(screen.getByRole('separator', { name: '借方の科目の列幅' }), { key: 'ArrowRight' })
    expect(value('借方の科目の列幅')).toBe(initial + 8)
    expect(value('貸方の科目の列幅')).toBe(initial + 8)
    cleanup()

    renderDialog()
    expect(value('貸方の科目の列幅')).toBe(initial + 8)
  })

  it('「閉じる」を押すと onClose を呼ぶ', () => {
    const { onClose } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
