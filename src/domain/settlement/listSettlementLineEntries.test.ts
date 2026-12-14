/**
 * listSettlementLineEntries(精算タブの候補を、仕訳の明細行単位で分類して返す純粋関数。計画Issue #342)のユニットテスト。
 * 候補の行は3種類: 対象(選んだ残高の科目・貸借・世帯メンバーに合い、未割当の行。そのまま選べる)、
 * 変更して選べる(同じ貸借・世帯メンバーで、科目を変えればバッチに紐づけられる費用・収益の行。取込で未分類の行を含む)、
 * 参考(選べない行)。資産・負債・純資産の行、システム管理科目・割勘仕訳・自動調整仕訳の行、ほかのバッチが付いた行は変更の対象にしない。
 * 検索条件(JournalEntryFilter)は仕訳全体で判定し、行の固定条件とは別に重ねる。DBアクセスなしの純粋関数。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry, JournalLine } from '../journal/JournalEntry'
import { listSettlementLineEntries } from './listSettlementLineEntries'

const PAYABLE_ID = 10

function account(overrides: Partial<Account> & Pick<Account, 'id' | 'category'>): Account {
  return {
    name: `科目${overrides.id}`,
    isReconcilable: false,
    hasExternalStatement: false,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: false,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '2026-08-01',
    updatedAt: '2026-08-01',
    ...overrides,
  }
}

const ACCOUNTS: Account[] = [
  account({ id: PAYABLE_ID, category: 'liability', name: '未払金(精算バッチ)', isSystemManaged: true }),
  account({ id: 11, category: 'asset', name: '未収金(精算バッチ)', isSystemManaged: true }),
  account({ id: 20, category: 'asset', name: '普通預金', isReconcilable: true }),
  account({ id: 30, category: 'expense', name: '食費' }),
  account({ id: 31, category: 'expense', name: '残高調整', isSystemManaged: true }),
  account({ id: 32, category: 'equity', name: '元入金' }),
  account({ id: 33, category: 'liability', name: 'カード未払金' }),
]

function line(overrides: Partial<JournalLine> & Pick<JournalLine, 'id'>): JournalLine {
  return {
    journalEntryId: 1,
    accountId: PAYABLE_ID,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side: 'debit',
    amount: 100,
    createdAt: '2026-08-01',
    ...overrides,
  }
}

function entry(id: number, entryDate: string, lines: JournalLine[], overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id,
    entryDate,
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-08-01',
    updatedAt: '2026-08-01',
    lines: lines.map((l) => ({ ...l, journalEntryId: id })),
    ...overrides,
  }
}

const TARGET = { kind: 'householdMember', householdMemberId: 1 } as const

function kindsOf(result: ReturnType<typeof listSettlementLineEntries>, entryId: number) {
  return Object.fromEntries((result.find((r) => r.entry.id === entryId)?.lines ?? []).map((l) => [l.line.id, l.kind]))
}

describe('listSettlementLineEntries: 行の分類', () => {
  it('選んだ残高の科目・貸借・世帯メンバーに合う、未割当の行を「対象」にする', () => {
    const e = entry(1, '2026-12-03', [line({ id: 1 }), line({ id: 2, accountId: 20, side: 'credit' })])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'target', 2: 'reference' })
  })

  it('同じ貸借・世帯メンバーの費用の行は、科目を変えれば選べる「変更して選べる」にする', () => {
    const e = entry(1, '2026-12-03', [line({ id: 1, accountId: 30 }), line({ id: 2, accountId: 20, side: 'credit' })])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'convertible', 2: 'reference' })
  })

  it('負債・資産・純資産の科目(カード未払金・預金・元入金など)の行は、実際の残高の記録なので「変更して選べる」にしない', () => {
    const e = entry(1, '2026-12-03', [
      line({ id: 1, accountId: 33 }),
      line({ id: 2, accountId: 32 }),
      line({ id: 3, accountId: 20 }),
      line({ id: 4, accountId: 30 }),
    ])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'reference', 2: 'reference', 3: 'reference', 4: 'convertible' })
  })

  it('システム管理科目(残高調整など)の行は変更の対象にしない', () => {
    const e = entry(1, '2026-12-03', [
      line({ id: 1 }),
      line({ id: 2, accountId: 20 }),
      line({ id: 3, accountId: 31 }),
    ])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'target', 2: 'reference', 3: 'reference' })
  })

  it('貸借が違う行・別の世帯メンバーの行・ほかのバッチが付いた行は「参考」にする', () => {
    const e = entry(1, '2026-12-03', [
      line({ id: 1 }),
      line({ id: 2, accountId: 30, side: 'credit' }),
      line({ id: 3, accountId: 30, householdMemberId: 2 }),
      line({ id: 4, accountId: 30, settlementBatchId: 9 }),
    ])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'target', 2: 'reference', 3: 'reference', 4: 'reference' })
  })

  it('対象の行がすでにほかのバッチへ紐づいているときは、その行は「参考」になる', () => {
    const e = entry(1, '2026-12-03', [line({ id: 1, settlementBatchId: 9 }), line({ id: 2, accountId: 30 })])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'reference', 2: 'convertible' })
  })

  it('反対側の一時勘定(未収金)の行は、変更の対象にしない(精算バッチのタグを付けるのは選んだ科目だけ)', () => {
    const e = entry(1, '2026-12-03', [line({ id: 1 }), line({ id: 2, accountId: 11 })])

    const result = listSettlementLineEntries([e], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'target', 2: 'reference' })
  })

  it('取込(外部明細)の仕訳でも、外部明細と突合される口座の行は変更の対象にせず、相手科目の費用の行だけを変更の対象にする', () => {
    const imported = entry(1, '2026-12-03', [line({ id: 1, accountId: 30 }), line({ id: 2, accountId: 20, side: 'credit' })], {
      sourceType: 'external_import',
    })

    const result = listSettlementLineEntries([imported], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'convertible', 2: 'reference' })
  })

  it('割勘仕訳・自動調整仕訳の行は、変更の対象にしない(元の支出を割った記録を壊さないため)', () => {
    const split = entry(1, '2026-12-03', [line({ id: 1, accountId: 30 }), line({ id: 2 })], { sourceType: 'expense_splitting' })
    const auto = entry(2, '2026-12-03', [line({ id: 3, accountId: 30 }), line({ id: 4 })], { sourceType: 'auto_balance_adjustment' })

    const result = listSettlementLineEntries([split, auto], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })

    expect(kindsOf(result, 1)).toEqual({ 1: 'reference', 2: 'target' })
    expect(kindsOf(result, 2)).toEqual({ 3: 'reference', 4: 'target' })
  })
})

describe('listSettlementLineEntries: 仕訳の選び方と並び', () => {
  it('選べる行(対象・変更して選べる)が1行もない仕訳は返さない', () => {
    const none = entry(1, '2026-12-03', [line({ id: 1, accountId: 20 }), line({ id: 2, accountId: 20, side: 'credit' })])

    expect(listSettlementLineEntries([none], ACCOUNTS, { accountId: PAYABLE_ID, side: 'debit', target: TARGET })).toEqual([])
  })

  it('仕訳は取引日の降順(新しい順。同日は仕訳idの降順)で返し、仕訳の中の行は元の並びのまま返す', () => {
    const late = entry(3, '2026-12-05', [line({ id: 5 })])
    const early = entry(2, '2026-12-01', [line({ id: 4 }), line({ id: 3, accountId: 30 })])
    const same = entry(1, '2026-12-05', [line({ id: 1 })])

    const result = listSettlementLineEntries([late, early, same], ACCOUNTS, {
      accountId: PAYABLE_ID,
      side: 'debit',
      target: TARGET,
    })

    expect(result.map((r) => r.entry.id)).toEqual([3, 1, 2])
    expect(result[2].lines.map((l) => l.line.id)).toEqual([4, 3])
  })

  it('検索条件は仕訳全体で判定し、合わない仕訳は返さない', () => {
    const hit = entry(1, '2026-12-03', [line({ id: 1 })], { memo: '妻へ振込' })
    const miss = entry(2, '2026-12-04', [line({ id: 2 })], { memo: 'コンビニ' })

    const result = listSettlementLineEntries(
      [hit, miss],
      ACCOUNTS,
      { accountId: PAYABLE_ID, side: 'debit', target: TARGET },
      { filter: { memo: '振込' }, accounts: ACCOUNTS },
    )

    expect(result.map((r) => r.entry.id)).toEqual([1])
  })
})
