/**
 * buildJournalEntryUpdateWithAssignedSettlementBatch(精算画面(計画Issue #139)で、選んだ候補仕訳の
 * 対象行にsettlement_batch_idを割り当てるUpdateJournalEntryInputを組み立てる純粋関数)の
 * ユニットテスト。指定した行だけにsettlementBatchIdを設定し、他の行はid以外そのまま保持する
 * (JournalEntryRepository.updateのidによる差分更新、docs/domain/journal.md参照)。DBアクセスなし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry } from '../journal/JournalEntry'
import {
  buildJournalEntryUpdateWithAssignedSettlementBatch,
  buildJournalEntryUpdateWithAssignedSettlementBatchLines,
} from './buildJournalEntryUpdateWithAssignedSettlementBatch'

function makeEntry(): JournalEntry {
  return {
    id: 1,
    entryDate: '2026-10-05',
    memo: '配偶者からの立替金返済',
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-10-05',
    updatedAt: '2026-10-05',
    lines: [
      {
        id: 10,
        journalEntryId: 1,
        accountId: 20,
        projectId: null,
        householdMemberId: 200,
        counterpartyId: null,
        settlementBatchId: null,
        side: 'debit',
        amount: 1500,
        createdAt: '2026-10-05',
      },
      {
        id: 11,
        journalEntryId: 1,
        accountId: 30,
        projectId: null,
        householdMemberId: 1,
        counterpartyId: null,
        settlementBatchId: null,
        side: 'credit',
        amount: 1500,
        createdAt: '2026-10-05',
      },
    ],
  }
}

describe('buildJournalEntryUpdateWithAssignedSettlementBatch', () => {
  it('指定した行にのみsettlementBatchIdを設定し、他の行は変更しない', () => {
    const entry = makeEntry()

    const result = buildJournalEntryUpdateWithAssignedSettlementBatch(entry, 10, 5)

    expect(result).toEqual({
      entryDate: '2026-10-05',
      memo: '配偶者からの立替金返済',
      lines: [
        {
          id: 10,
          accountId: 20,
          projectId: null,
          householdMemberId: 200,
          counterpartyId: null,
          settlementBatchId: 5,
          side: 'debit',
          amount: 1500,
        },
        {
          id: 11,
          accountId: 30,
          projectId: null,
          householdMemberId: 1,
          counterpartyId: null,
          settlementBatchId: null,
          side: 'credit',
          amount: 1500,
        },
      ],
    })
  })

  it('settlementBatchId に null を渡すと、対象行のタグだけを外し、ほかの行はそのまま渡す(精算バッチの紐づけの解除)', () => {
    const entry = {
      entryDate: '2026-11-02',
      memo: '妻から振込',
      lines: [
        { id: 10, accountId: 20, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: 5, side: 'credit', amount: 600 },
        { id: 11, accountId: 30, projectId: null, householdMemberId: null, counterpartyId: null, settlementBatchId: 5, side: 'debit', amount: 600 },
      ],
    } as unknown as JournalEntry

    const input = buildJournalEntryUpdateWithAssignedSettlementBatch(entry, 10, null)

    expect(input.lines?.map((l) => [l.id, l.settlementBatchId])).toEqual([
      [10, null],
      [11, 5],
    ])
  })

  it('変更先の科目(convertToAccountId)を渡すと、その行の科目を変え、取引先を外してバッチを割り当てる(計画Issue #342)', () => {
    const entry = makeEntry()
    entry.lines[0].counterpartyId = 7
    entry.lines[0].projectId = 3

    const input = buildJournalEntryUpdateWithAssignedSettlementBatch(entry, 10, 5, 99)

    expect(input.lines?.[0]).toMatchObject({
      id: 10,
      accountId: 99,
      counterpartyId: null,
      settlementBatchId: 5,
      projectId: 3,
      householdMemberId: 200,
      side: 'debit',
      amount: 1500,
    })
  })

  it('変更先の科目を渡しても、ほかの行の科目・取引先・バッチは変えない', () => {
    const entry = makeEntry()
    entry.lines[1].counterpartyId = 8

    const input = buildJournalEntryUpdateWithAssignedSettlementBatch(entry, 10, 5, 99)

    expect(input.lines?.[1]).toMatchObject({ id: 11, accountId: 30, counterpartyId: 8, settlementBatchId: null })
  })
})

describe('buildJournalEntryUpdateWithAssignedSettlementBatchLines(同じ仕訳の複数の行をまとめて割り当てる、計画Issue #342)', () => {
  it('1件の仕訳の2つの行を、1回の更新で割り当てる(1つ目の割り当てが2つ目で巻き戻らない)', () => {
    const entry = makeEntry()

    const input = buildJournalEntryUpdateWithAssignedSettlementBatchLines(entry, 5, [
      { lineId: 10 },
      { lineId: 11, convertToAccountId: 99 },
    ])

    expect(input.lines?.map((l) => [l.id, l.accountId, l.settlementBatchId])).toEqual([
      [10, 20, 5],
      [11, 99, 5],
    ])
  })

  it('指定しなかった行は、そのまま保つ', () => {
    const entry = makeEntry()

    const input = buildJournalEntryUpdateWithAssignedSettlementBatchLines(entry, 5, [{ lineId: 11 }])

    expect(input.lines?.map((l) => [l.id, l.settlementBatchId])).toEqual([
      [10, null],
      [11, 5],
    ])
  })
})
