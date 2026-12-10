/**
 * buildSettlementOffsetEntries(精算バッチをクローズするときに、同じ世帯メンバーの立替金と未払金を打ち消す仕訳の組み立て、
 * 計画Issue #362)のユニットテスト。世帯メンバーごとに1件、小さいほうの金額で未払金を借方・立替金を貸方にする
 * (ともに負の残高なら逆向き)こと、行にバッチのタグと世帯メンバーが付くこと、打ち消す内容が無ければ何も作らないことを検証する。
 * DB非依存の純粋関数。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalLine } from '../journal/JournalEntry'
import type { SettlementBatch } from './SettlementBatch'
import { buildSettlementOffsetEntries } from './buildSettlementOffsetEntries'
import { summarizeSettlementBatch } from './summarizeSettlementBatch'

const BATCH_ID = 1
const ADVANCE_ID = 10
const PAYABLE_ID = 20

const batch: SettlementBatch = {
  id: BATCH_ID,
  name: '2026 年末旅行',
  type: 'expense_splitting',
  householdMemberId: 1,
  otherHouseholdMemberId: 2,
  counterpartyId: null,
  isActive: true,
  settlementBatchGroupId: null,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
}

const accounts = [
  { id: ADVANCE_ID, name: '未収金(精算バッチ)', category: 'asset', isReconcilable: false, isSystemManaged: true, householdMemberId: null },
  { id: PAYABLE_ID, name: '未払金(精算バッチ)', category: 'liability', isReconcilable: false, isSystemManaged: true, householdMemberId: null },
] as Account[]

let nextId = 1
function line(overrides: Partial<JournalLine> & Pick<JournalLine, 'accountId' | 'side' | 'amount'>): JournalLine {
  return {
    id: nextId++,
    journalEntryId: 1,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: BATCH_ID,
    createdAt: '',
    ...overrides,
  }
}

const params = (lines: JournalLine[]) => ({
  summary: summarizeSettlementBatch(batch, lines, accounts),
  accounts,
  entryDate: '2026-12-10',
  memo: '2026 年末旅行 クローズ(未収金と未払金の相殺)',
})

describe('buildSettlementOffsetEntries', () => {
  it('同じ世帯メンバーの未収金と未払金を、小さいほうの金額で打ち消す(未払金を借方、未収金を貸方)', () => {
    const entries = buildSettlementOffsetEntries(
      params([
        line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
        line({ accountId: PAYABLE_ID, side: 'credit', amount: 2000, householdMemberId: 1 }),
      ]),
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ entryDate: '2026-12-10', householdMemberId: 1, memo: '2026 年末旅行 クローズ(未収金と未払金の相殺)' })
    expect(entries[0].lines).toEqual([
      { accountId: PAYABLE_ID, side: 'debit', amount: 2000, householdMemberId: 1, settlementBatchId: BATCH_ID },
      { accountId: ADVANCE_ID, side: 'credit', amount: 2000, householdMemberId: 1, settlementBatchId: BATCH_ID },
    ])
  })

  it('夫・妻とも未収金と未払金を持つときは、世帯メンバーごとに1件ずつ作る', () => {
    const entries = buildSettlementOffsetEntries(
      params([
        line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
        line({ accountId: PAYABLE_ID, side: 'credit', amount: 2000, householdMemberId: 1 }),
        line({ accountId: ADVANCE_ID, side: 'debit', amount: 2000, householdMemberId: 2 }),
        line({ accountId: PAYABLE_ID, side: 'credit', amount: 6000, householdMemberId: 2 }),
      ]),
    )

    expect(entries.map((e) => [e.householdMemberId, e.lines[0].amount])).toEqual([
      [1, 2000],
      [2, 2000],
    ])
    expect(entries[1].lines.every((l) => l.householdMemberId === 2)).toBe(true)
  })

  it('未収金も未払金も負の残高のときは、向きを逆にする(未収金を借方、未払金を貸方)', () => {
    const entries = buildSettlementOffsetEntries(
      params([
        line({ accountId: ADVANCE_ID, side: 'credit', amount: 3000, householdMemberId: 1 }),
        line({ accountId: PAYABLE_ID, side: 'debit', amount: 1000, householdMemberId: 1 }),
      ]),
    )

    expect(entries[0].lines).toEqual([
      { accountId: ADVANCE_ID, side: 'debit', amount: 1000, householdMemberId: 1, settlementBatchId: BATCH_ID },
      { accountId: PAYABLE_ID, side: 'credit', amount: 1000, householdMemberId: 1, settlementBatchId: BATCH_ID },
    ])
  })

  it('打ち消す内容が無ければ、何も作らない(夫の未収金と妻の未払金のような、世帯メンバーが違う組は打ち消さない)', () => {
    const entries = buildSettlementOffsetEntries(
      params([
        line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
        line({ accountId: PAYABLE_ID, side: 'credit', amount: 6000, householdMemberId: 2 }),
      ]),
    )

    expect(entries).toEqual([])
  })
})
