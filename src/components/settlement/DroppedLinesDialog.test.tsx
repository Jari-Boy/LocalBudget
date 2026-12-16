// @vitest-environment jsdom
/**
 * 外した行のダイアログ(DroppedLinesDialog、計画Issue #410)のコンポーネントテスト。
 * 下書きの再開で戻せなかった行を、分析の仕訳行ダイアログと同じ共通部品 EntryRowsTable で出すこと、
 * 「理由」の列(割勘済み・対象外)を出すこと、削除済みの行は表に出さず件数だけ説明文に書くこと、
 * 摘要を押すと仕訳の詳細を開く通知を出すことを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import i18n from '../../infrastructure/i18n/i18n'
import type { DroppedLine } from '../expense-splitting/expenseSplitSnapshot'
import { DroppedLinesDialog } from './DroppedLinesDialog'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function entry(id: number, memo: string, lineId: number): JournalEntry {
  return {
    id, entryDate: '2026-12-10', memo, comment: null, currency: 'JPY', sourceType: 'manual', householdMemberId: 1,
    lines: [{ id: lineId, journalEntryId: id, accountId: 1, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'debit', amount: 1200, createdAt: '' }],
    createdAt: '', updatedAt: '',
  } as JournalEntry
}

const ENTRIES = [entry(10, 'ランチ', 101), entry(20, '書籍', 201)]
const DROPPED: DroppedLine[] = [
  { lineId: 101, reason: 'alreadySplit', entryId: 10 },
  { lineId: 201, reason: 'notTarget', entryId: 20 },
  { lineId: 999, reason: 'deleted', entryId: null },
  { lineId: 998, reason: 'deleted', entryId: null },
]

function setup(dropped: DroppedLine[] = DROPPED) {
  const onOpenEntry = vi.fn()
  const onClose = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <DroppedLinesDialog dropped={dropped} entries={ENTRIES} members={[{ id: 1, name: '夫' }]} onOpenEntry={onOpenEntry} onClose={onClose} />
    </I18nextProvider>,
  )
  return { onOpenEntry, onClose }
}

describe('DroppedLinesDialog', () => {
  it('削除済みでない行を、日付・でどころ・起票者・摘要・コメント・金額・理由の表に出す', () => {
    setup()

    const dialog = screen.getByRole('dialog', { name: '外した行' })
    expect(within(dialog).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      '日付', 'でどころ', '起票者', '摘要', 'コメント', '金額', '理由',
    ])
    expect(within(dialog).getByRole('row', { name: /ランチ/ })).toHaveTextContent('割勘済み')
    expect(within(dialog).getByRole('row', { name: /書籍/ })).toHaveTextContent('対象外')
  })

  it('削除済みの行は表に出さず、説明文に件数だけ書く', () => {
    setup()

    const dialog = screen.getByRole('dialog', { name: '外した行' })
    expect(within(dialog).getByText('4行を外しました。うち2行は削除済みのため、下の表には出ません。')).toBeInTheDocument()
    expect(within(dialog).getAllByTestId('entry-row-memo')).toHaveLength(2)
  })

  it('削除済みの行が無ければ、件数だけの説明文にする', () => {
    setup(DROPPED.slice(0, 2))

    expect(screen.getByText('2行を外しました。')).toBeInTheDocument()
  })

  it('すべて削除済みなら、表は出さず、説明文だけを出す', () => {
    setup(DROPPED.slice(2))

    expect(screen.getByText('2行を外しました。すべて削除済みのため、表には出ません。')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('摘要を押すと、その仕訳のidで通知する', () => {
    const { onOpenEntry } = setup()

    fireEvent.click(screen.getByRole('button', { name: 'ランチ' }))

    expect(onOpenEntry).toHaveBeenCalledWith(10)
  })

  it('「閉じる」で閉じる', () => {
    const { onClose } = setup()

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))

    expect(onClose).toHaveBeenCalled()
  })
})
