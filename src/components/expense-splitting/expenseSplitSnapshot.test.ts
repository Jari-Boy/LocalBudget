/**
 * expenseSplitSnapshot(割勘の入力スナップショットの組み立てと、再開時の復元・検証、計画Issue #410)のユニットテスト。
 * 画面の入力から保存する形を作ること(摘要・案件・分担の要約を含み、金額は持たない)、
 * 復元で、元の行が削除済み・割勘済み・対象外のとき外して理由を残すこと、
 * 案件・精算バッチ・分担相手・起票者が無いとき外して通知の文面を返すこと、無事なものはそのまま戻すことを検証する。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { ExpenseSplitSnapshot } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { listSplittableLineEntries } from '../../domain/expense-splitting/listSplittableLineEntries'
import { buildExpenseSplitSnapshot, describeDroppedLines, restoreExpenseSplitSnapshot } from './expenseSplitSnapshot'

const FOOD = 1
const CASH = 3

function account(id: number, category: Account['category']): Account {
  return {
    id, category, name: `科目${id}`, isReconcilable: null, hasExternalStatement: null, isActive: true,
    isSystemManaged: false, autoBalanceAdjustment: true, householdMemberId: null, accountGroupId: null,
    sortOrder: 0, createdAt: '', updatedAt: '',
  }
}
const ACCOUNTS = [account(FOOD, 'expense'), account(CASH, 'asset')]

function line(id: number, entryId: number, accountId: number, side: 'debit' | 'credit', amount: number): JournalLine {
  return { id, journalEntryId: entryId, accountId, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side, amount, createdAt: '' }
}

function entry(id: number, lines: JournalLine[], sourceType: JournalEntry['sourceType'] = 'manual'): JournalEntry {
  return { id, entryDate: '2026-12-01', memo: `仕訳${id}`, comment: null, currency: 'JPY', sourceType, householdMemberId: 1, lines, createdAt: '', updatedAt: '' } as JournalEntry
}

/** 仕訳10(行101=食費・行102=現金)、仕訳20(行201=食費)がある帳簿。行201は割勘済み */
const ENTRIES = [
  entry(10, [line(101, 10, FOOD, 'debit', 800), line(102, 10, CASH, 'credit', 800)]),
  entry(20, [line(201, 20, FOOD, 'debit', 300), line(202, 20, CASH, 'credit', 300)]),
]
const SOURCE_LINKS = [{ splitEntryId: 99, sourceLineId: 201 }]

const baseSnapshot = (overrides: Partial<ExpenseSplitSnapshot> = {}): ExpenseSplitSnapshot => ({
  version: 1,
  sourceLineIds: [101],
  allocationMode: 'ratio',
  participants: [
    { kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
    { kind: 'counterparty', targetId: 7, ratioInput: '50', amountInput: '' },
  ],
  caseGroupId: 3,
  batchPicks: { '1::7': '5' },
  memo: '旅行',
  bookkeeperMemberId: 2,
  summary: { caseName: '京都旅行', memo: '旅行', partnerLabel: '', totalAmount: 800 },
  ...overrides,
})

const context = (overrides: Partial<Parameters<typeof restoreExpenseSplitSnapshot>[1]> = {}) => ({
  entries: ENTRIES,
  candidates: listSplittableLineEntries(ENTRIES, ACCOUNTS, new Map(), SOURCE_LINKS),
  sourceLinks: SOURCE_LINKS,
  caseGroupIds: new Set([3]),
  members: [{ id: 1 }, { id: 2 }],
  counterparties: [{ id: 7 }],
  batches: [{ id: 5, isActive: true }],
  ...overrides,
})

describe('buildExpenseSplitSnapshot', () => {
  it('画面の入力を保存する形にし、選んだ行のid・分担・案件・摘要・起票者を持つ', () => {
    const snapshot = buildExpenseSplitSnapshot({
      selectedLines: [{ entry: ENTRIES[0], line: ENTRIES[0].lines[0] }],
      participants: [
        { key: 1, kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
        { key: 2, kind: 'counterparty', targetId: 7, ratioInput: '50', amountInput: '' },
      ],
      allocationMode: 'ratio',
      caseGroup: { id: 3, name: '京都旅行' },
      batchPicks: { '1::7': '5' },
      memo: '  旅行 ',
      bookkeeperMemberId: 2,
      memberName: (id) => (id === 1 ? '自分' : '妻'),
      counterpartyName: () => '友人',
    })

    expect(snapshot).toMatchObject({
      version: 1,
      sourceLineIds: [101],
      allocationMode: 'ratio',
      caseGroupId: 3,
      batchPicks: { '1::7': '5' },
      memo: '旅行',
      bookkeeperMemberId: 2,
    })
    expect(snapshot.participants).toEqual([
      { kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
      { kind: 'counterparty', targetId: 7, ratioInput: '50', amountInput: '' },
    ])
    expect(snapshot.summary).toEqual({ caseName: '京都旅行', memo: '旅行', partnerLabel: '自分 50% / 友人 50%', totalAmount: 800 })
  })

  it('行を選んでいない・案件が未選択・相手が未選択でも組み立てられる', () => {
    const snapshot = buildExpenseSplitSnapshot({
      selectedLines: [],
      participants: [{ key: 1, kind: 'householdMember', targetId: null, ratioInput: '100', amountInput: '' }],
      allocationMode: 'equal',
      caseGroup: null,
      batchPicks: {},
      memo: '',
      bookkeeperMemberId: null,
      memberName: () => '',
      counterpartyName: () => '',
    })

    expect(snapshot.sourceLineIds).toEqual([])
    expect(snapshot.caseGroupId).toBeNull()
    expect(snapshot.summary).toEqual({ caseName: '', memo: '', partnerLabel: '(未選択)', totalAmount: 0 })
  })

  it('金額指定の分担の要約には金額を出し、貸方の行は合計から引く', () => {
    const credit = line(301, 30, FOOD, 'credit', 200)
    const snapshot = buildExpenseSplitSnapshot({
      selectedLines: [
        { entry: ENTRIES[0], line: ENTRIES[0].lines[0] },
        { entry: entry(30, [credit]), line: credit },
      ],
      participants: [
        { key: 1, kind: 'householdMember', targetId: 1, ratioInput: '', amountInput: '400' },
        { key: 2, kind: 'householdMember', targetId: 2, ratioInput: '', amountInput: '200' },
      ],
      allocationMode: 'amount',
      caseGroup: null,
      batchPicks: {},
      memo: '',
      bookkeeperMemberId: null,
      memberName: (id) => (id === 1 ? '自分' : '妻'),
      counterpartyName: () => '',
    })

    expect(snapshot.summary.totalAmount).toBe(600)
    expect(snapshot.summary.partnerLabel).toBe('自分 400円 / 妻 200円')
  })
})

describe('restoreExpenseSplitSnapshot', () => {
  it('参照先がすべて残っていれば、そのまま復元し、外すものも通知も無い', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot(), context())

    expect(result.checkedLineIds).toEqual([101])
    expect(result.droppedLines).toEqual([])
    expect(result.notices).toEqual([])
    expect(result.caseGroupId).toBe(3)
    expect(result.batchPicks).toEqual({ '1::7': '5' })
    expect(result.bookkeeperMemberId).toBe(2)
    expect(result.participants).toHaveLength(2)
  })

  it('削除済みの行・割勘済みの行・対象外の行を、理由つきで外す', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot({ sourceLineIds: [101, 201, 102, 999] }), context())

    expect(result.checkedLineIds).toEqual([101])
    expect(result.droppedLines).toEqual([
      { lineId: 201, reason: 'alreadySplit', entryId: 20 },
      { lineId: 102, reason: 'notTarget', entryId: 10 },
      { lineId: 999, reason: 'deleted', entryId: null },
    ])
  })

  it('割勘の仕訳そのものの行は、対象外として外す', () => {
    const splitEntry = entry(50, [line(501, 50, FOOD, 'debit', 100), line(502, 50, CASH, 'credit', 100)], 'expense_splitting')
    const entries = [...ENTRIES, splitEntry]

    const result = restoreExpenseSplitSnapshot(
      baseSnapshot({ sourceLineIds: [501] }),
      context({ entries, candidates: listSplittableLineEntries(entries, ACCOUNTS, new Map(), SOURCE_LINKS) }),
    )

    expect(result.droppedLines).toEqual([{ lineId: 501, reason: 'notTarget', entryId: 50 }])
  })

  it('案件が無ければ未選択に戻し、通知する', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot(), context({ caseGroupIds: new Set() }))

    expect(result.caseGroupId).toBeNull()
    expect(result.notices).toEqual(['案件「京都旅行」が見つからないため、未選択に戻しました'])
  })

  it('精算バッチが無い・クローズ済みなら、その選択を外して通知する', () => {
    const missing = restoreExpenseSplitSnapshot(baseSnapshot(), context({ batches: [] }))
    const closed = restoreExpenseSplitSnapshot(baseSnapshot(), context({ batches: [{ id: 5, isActive: false }] }))

    expect(missing.batchPicks).toEqual({})
    expect(closed.batchPicks).toEqual({})
    expect(missing.notices).toEqual(['選んだ精算バッチ1件が使えないため、選択を外しました'])
  })

  it('「新しく作る」の選択は、そのまま戻す', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot({ batchPicks: { '1::7': 'new' } }), context({ batches: [] }))

    expect(result.batchPicks).toEqual({ '1::7': 'new' })
    expect(result.notices).toEqual([])
  })

  it('分担相手の世帯メンバー・取引先が無ければ未選択に戻し、人数分を通知する', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot(), context({ members: [{ id: 2 }], counterparties: [] }))

    expect(result.participants.map((p) => p.targetId)).toEqual([null, null])
    expect(result.notices).toEqual(['分担相手2人が見つからないため、未選択に戻しました'])
  })

  it('起票者が無ければ、選んでいない状態(既定の先頭の立替者)に戻して通知する', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot(), context({ members: [{ id: 1 }] }))

    expect(result.bookkeeperMemberId).toBeNull()
    expect(result.notices).toEqual(['起票者が見つからないため、選択を外しました'])
  })

  it('案件が未選択で保存した下書きは、通知なしで未選択のまま戻す', () => {
    const result = restoreExpenseSplitSnapshot(baseSnapshot({ caseGroupId: null }), context({ caseGroupIds: new Set() }))

    expect(result.caseGroupId).toBeNull()
    expect(result.notices).toEqual([])
  })
})

describe('describeDroppedLines', () => {
  it('理由ごとの行数を「割勘済み2・対象外1・削除済み3」の形で返す(0の理由は出さない)', () => {
    const text = describeDroppedLines([
      { lineId: 1, reason: 'alreadySplit', entryId: 1 },
      { lineId: 2, reason: 'alreadySplit', entryId: 1 },
      { lineId: 3, reason: 'notTarget', entryId: 1 },
      { lineId: 4, reason: 'deleted', entryId: null },
      { lineId: 5, reason: 'deleted', entryId: null },
      { lineId: 6, reason: 'deleted', entryId: null },
    ])

    expect(text).toBe('割勘済み2・対象外1・削除済み3')
  })
})
