/**
 * filterJournalEntries の「起票者」(entryMemberIds、計画Issue #355)での絞り込みのユニットテスト。
 * 起票者は仕訳ヘッダ(journal_entries.household_member_id)で判定する仕訳単位の軸であり、
 * 明細行の実効メンバーで判定する「世帯メンバー」(householdMemberIds)とは独立していることを検証する。
 * 軸の中はOR、他の軸とはAND、空配列・未指定は絞り込みなし。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalLine } from './JournalEntry'
import { filterJournalEntries } from './filterJournalEntries'

/** 明細行の世帯メンバーだけを指定できる最小の明細行 */
function buildLine(id: number, householdMemberId: number): JournalLine {
  return {
    id,
    journalEntryId: 0,
    accountId: 1,
    projectId: null,
    householdMemberId,
    counterpartyId: null,
    settlementBatchId: null,
    side: 'debit',
    amount: 100,
    createdAt: '2026-11-01T00:00:00.000Z',
  }
}

/** 起票者(entry.householdMemberId)と明細行の世帯メンバーを別々に指定した仕訳 */
function buildEntry(id: number, entryMemberId: number, lineMemberId: number): JournalEntry {
  return {
    id,
    entryDate: '2026-11-01',
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: entryMemberId,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    lines: [buildLine(id * 10, lineMemberId)],
  }
}

// 起票者=1・明細=1 / 起票者=1・明細=2 / 起票者=2・明細=1 / 起票者=3・明細=3
const entries = [buildEntry(1, 1, 1), buildEntry(2, 1, 2), buildEntry(3, 2, 1), buildEntry(4, 3, 3)]
const ids = (result: readonly JournalEntry[]) => result.map((entry) => entry.id)

describe('起票者での絞り込み', () => {
  it('指定した起票者の仕訳だけが残る(明細行のメンバーは見ない)', () => {
    expect(ids(filterJournalEntries(entries, [], { entryMemberIds: [1] }))).toEqual([1, 2])
  })

  it('複数の起票者を指定すると、いずれかに一致する仕訳が残る(軸の中はOR)', () => {
    expect(ids(filterJournalEntries(entries, [], { entryMemberIds: [2, 3] }))).toEqual([3, 4])
  })

  it('空配列・未指定は絞り込みなし', () => {
    expect(ids(filterJournalEntries(entries, [], { entryMemberIds: [] }))).toEqual([1, 2, 3, 4])
    expect(ids(filterJournalEntries(entries, [], {}))).toEqual([1, 2, 3, 4])
  })

  it('世帯メンバー軸(明細行のメンバー)とは独立していて、両方を指定するとANDになる', () => {
    expect(ids(filterJournalEntries(entries, [], { householdMemberIds: [1] }))).toEqual([1, 3])
    expect(ids(filterJournalEntries(entries, [], { entryMemberIds: [1], householdMemberIds: [1] }))).toEqual([1])
  })

  it('世帯メンバー軸だけを指定したときの結果は、起票者軸の追加で変わらない', () => {
    expect(ids(filterJournalEntries(entries, [], { householdMemberIds: [2] }))).toEqual([2])
  })

  it('他の軸(期間など)ともANDで組み合わさる', () => {
    expect(ids(filterJournalEntries(entries, [], { entryMemberIds: [1], dateFrom: '2026-12-01' }))).toEqual([])
  })
})
