/**
 * 割勘タブの「仕訳を編集」(splitEntryEditModel、計画Issue #378)の、画面に依存しない部分のテスト。外部依存なし(純粋関数だけを検証する)。
 * 編集の結果「選んだ行が割勘の対象でなくなった」ことの検出(黙って落とさず通知するための材料)と、その通知の文面を検証する。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { listSplittableLineEntries } from '../../domain/expense-splitting/listSplittableLineEntries'
import { describeDroppedSelections, findDroppedSelections } from './splitEntryEditModel'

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

const accounts = [account(1, '食費', 'expense'), account(2, '普通預金', 'asset'), account(3, '日用品費', 'expense')]

function line(id: number, entryId: number, side: 'debit' | 'credit', accountId: number, amount: number): JournalLine {
  return {
    id,
    journalEntryId: entryId,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
  }
}

function entry(id: number, memo: string | null, lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate: '2026-10-05',
    memo,
    comment: 'コメント',
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines,
  }
}

const original = entry(1, 'ランチ', [line(11, 1, 'debit', 1, 1200), line(12, 1, 'credit', 2, 1200)])

describe('findDroppedSelections / describeDroppedSelections', () => {
  const candidatesOf = (entries: JournalEntry[]) => listSplittableLineEntries(entries, accounts, new Map(), [])

  it('選んだ行が、編集後も割勘の対象のままなら、何も検出しない', () => {
    const after = candidatesOf([original])
    expect(findDroppedSelections(new Set([11]), after, [original])).toEqual([])
  })

  it('科目を資産に変えて割勘の対象でなくなった行を、仕訳の摘要つきで検出する', () => {
    const edited = entry(1, 'ランチ', [line(11, 1, 'debit', 2, 1200), line(12, 1, 'credit', 2, 1200)])
    const dropped = findDroppedSelections(new Set([11]), candidatesOf([edited]), [edited])
    expect(dropped).toEqual([{ lineId: 11, entryId: 1, memo: 'ランチ' }])
  })

  it('行が削除されて存在しなくなった選択も、検出する', () => {
    const edited = entry(1, 'ランチ', [line(12, 1, 'credit', 2, 1200), line(13, 1, 'debit', 3, 1200)])
    const dropped = findDroppedSelections(new Set([11]), candidatesOf([edited]), [original])
    expect(dropped.map((d) => d.lineId)).toEqual([11])
  })

  it('選んでいない行が対象でなくなっても、検出しない', () => {
    const edited = entry(1, 'ランチ', [line(11, 1, 'debit', 2, 1200), line(12, 1, 'credit', 2, 1200)])
    expect(findDroppedSelections(new Set(), candidatesOf([edited]), [edited])).toEqual([])
  })

  it('摘要なしの仕訳は「(摘要なし)」として通知の文面に出す', () => {
    expect(describeDroppedSelections([{ lineId: 11, entryId: 1, memo: null }])).toBe(
      '「(摘要なし)」の1行は、割勘の対象ではなくなったため、選択から外しました。',
    )
  })

  it('複数の仕訳にまたがるときは、仕訳ごとの行数を並べる', () => {
    const text = describeDroppedSelections([
      { lineId: 11, entryId: 1, memo: 'ランチ' },
      { lineId: 12, entryId: 1, memo: 'ランチ' },
      { lineId: 21, entryId: 2, memo: '夕食' },
    ])
    expect(text).toBe('「ランチ」の2行、「夕食」の1行は、割勘の対象ではなくなったため、選択から外しました。')
  })

  it('検出が空なら、通知の文面も空にする', () => {
    expect(describeDroppedSelections([])).toBe('')
  })
})
