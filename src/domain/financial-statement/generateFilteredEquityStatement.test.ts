/**
 * generateFilteredEquityStatement(純資産変動計算書の生成、計画Issue #435)の純粋関数としてのユニットテスト。
 * 期首の純資産(期間の開始日の前日時点)・当期純利益・元手(純資産科目)の増減・期末の純資産を、
 * 既存のBS(generateFilteredBalanceSheet)・PL(generateFilteredProfitAndLoss)と同じ集計規則・
 * 同じ絞り込み(FinancialStatementFilter)で求める。期末がBSの純資産合計と、当期純利益がPLの
 * 当期純利益と一致すること、恒等式「期首 + 当期純利益 + 元手の増減 = 期末」が絞り込み下でも
 * 成り立つことを中心に検証する。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import { generateFilteredBalanceSheet } from './generateFilteredBalanceSheet'
import { generateFilteredEquityStatement } from './generateFilteredEquityStatement'
import { generateFilteredProfitAndLoss } from './generateFilteredProfitAndLoss'

function buildAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 1,
    category: 'asset',
    name: 'テスト科目',
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function buildEntry(overrides: Partial<JournalEntry> & Pick<JournalEntry, 'lines'>): JournalEntry {
  return {
    id: 1,
    entryDate: '2026-01-01',
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 900,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function line(
  id: number,
  overrides: Partial<JournalEntry['lines'][number]> = {},
): JournalEntry['lines'][number] {
  return {
    id,
    journalEntryId: 1,
    accountId: 1,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side: 'debit',
    amount: 1000,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const CASH = 1
const INITIAL = 2
const GIFT = 3
const SALARY = 4
const FOOD = 5

const accounts: Account[] = [
  buildAccount({ id: CASH, category: 'asset', name: '現金' }),
  buildAccount({ id: INITIAL, category: 'equity', name: '初期残高', isSystemManaged: true }),
  buildAccount({ id: GIFT, category: 'equity', name: '贈与' }),
  buildAccount({ id: SALARY, category: 'revenue', name: '給与' }),
  buildAccount({ id: FOOD, category: 'expense', name: '食費' }),
]

/** 10月: 初期残高 3,000,000 と 給与 380,000・食費 80,000。11月: 贈与 200,000 と 給与 400,000・食費 350,000 */
const entries: JournalEntry[] = [
  buildEntry({
    id: 1,
    entryDate: '2026-10-01',
    lines: [
      line(1, { journalEntryId: 1, accountId: CASH, side: 'debit', amount: 3000000 }),
      line(2, { journalEntryId: 1, accountId: INITIAL, side: 'credit', amount: 3000000 }),
    ],
  }),
  buildEntry({
    id: 2,
    entryDate: '2026-10-25',
    lines: [
      line(3, { journalEntryId: 2, accountId: CASH, side: 'debit', amount: 380000, householdMemberId: 1 }),
      line(4, { journalEntryId: 2, accountId: SALARY, side: 'credit', amount: 380000, householdMemberId: 1 }),
    ],
  }),
  buildEntry({
    id: 3,
    entryDate: '2026-10-31',
    lines: [
      line(5, { journalEntryId: 3, accountId: FOOD, side: 'debit', amount: 80000, householdMemberId: 2 }),
      line(6, { journalEntryId: 3, accountId: CASH, side: 'credit', amount: 80000, householdMemberId: 2 }),
    ],
  }),
  buildEntry({
    id: 4,
    entryDate: '2026-11-01',
    lines: [
      line(7, { journalEntryId: 4, accountId: CASH, side: 'debit', amount: 200000, householdMemberId: 1 }),
      line(8, { journalEntryId: 4, accountId: GIFT, side: 'credit', amount: 200000, householdMemberId: 1 }),
    ],
  }),
  buildEntry({
    id: 5,
    entryDate: '2026-11-25',
    lines: [
      line(9, { journalEntryId: 5, accountId: CASH, side: 'debit', amount: 400000, householdMemberId: 1 }),
      line(10, { journalEntryId: 5, accountId: SALARY, side: 'credit', amount: 400000, householdMemberId: 1 }),
    ],
  }),
  buildEntry({
    id: 6,
    entryDate: '2026-11-30',
    lines: [
      line(11, { journalEntryId: 6, accountId: FOOD, side: 'debit', amount: 350000, householdMemberId: 2 }),
      line(12, { journalEntryId: 6, accountId: CASH, side: 'credit', amount: 350000, householdMemberId: 2 }),
    ],
  }),
]

const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' }

describe('generateFilteredEquityStatement', () => {
  it('期首の純資産は、期間の開始日の前日時点のBSの純資産合計(初期残高 + 損益の累計)になる', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to)

    // 初期残高 3,000,000 + 10月の損益(380,000 − 80,000)
    expect(statement.openingEquity).toBe(3300000)
    expect(statement.openingEquity).toBe(generateFilteredBalanceSheet(entries, accounts, '2026-10-31').totalEquity)
  })

  it('期末の純資産は、期間の終了日時点のBSの純資産合計と一致する', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to)

    expect(statement.closingEquity).toBe(3550000)
    expect(statement.closingEquity).toBe(generateFilteredBalanceSheet(entries, accounts, NOVEMBER.to).totalEquity)
  })

  it('当期純利益は、同じ期間のPLの当期純利益と一致する', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to)

    expect(statement.netIncome).toBe(50000)
    expect(statement.netIncome).toBe(generateFilteredProfitAndLoss(entries, accounts, NOVEMBER.from, NOVEMBER.to).netIncome)
  })

  it('元手の増減は、期間中に動いた純資産科目ごとの増減(貸方が増加)で、動かなかった科目は含めない', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to)

    // 初期残高は10月に動いただけなので、11月の増減には出ない
    expect(statement.capitalChanges).toEqual([{ accountId: GIFT, accountName: '贈与', amount: 200000 }])
    expect(statement.totalCapitalChange).toBe(200000)
  })

  it('恒等式「期首 + 当期純利益 + 元手の増減 = 期末」が成り立つ', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to)

    expect(statement.openingEquity + statement.netIncome + statement.totalCapitalChange).toBe(statement.closingEquity)
  })

  it('期間の開始日当日の仕訳は期間中に数え、前日の仕訳は期首に含める', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, '2026-11-01', '2026-11-01')

    // 11/1 の贈与は期間中の増減。10/31 の食費(損益)は期首に入っている
    expect(statement.openingEquity).toBe(3300000)
    expect(statement.capitalChanges).toEqual([{ accountId: GIFT, accountName: '贈与', amount: 200000 }])
    expect(statement.netIncome).toBe(0)
    expect(statement.closingEquity).toBe(3500000)
  })

  it('元手の増減が無い期間は、元手の増減が空で合計0になり、期首 + 当期純利益 = 期末になる', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, '2026-10-02', '2026-10-31')

    expect(statement.capitalChanges).toEqual([])
    expect(statement.totalCapitalChange).toBe(0)
    expect(statement.openingEquity + statement.netIncome).toBe(statement.closingEquity)
  })

  it('期間より前の仕訳しか無いときは、期首と期末が同じで、当期純利益・元手の増減は0になる', () => {
    const statement = generateFilteredEquityStatement(entries, accounts, '2027-01-01', '2027-01-31')

    expect(statement.openingEquity).toBe(3550000)
    expect(statement.closingEquity).toBe(3550000)
    expect(statement.netIncome).toBe(0)
    expect(statement.capitalChanges).toEqual([])
  })

  it('世帯メンバーで絞り込んでも、期末・当期純利益はBS・PLの絞り込み結果と一致し、恒等式が成り立つ', () => {
    const filter = { householdMemberIds: [1] }
    const statement = generateFilteredEquityStatement(entries, accounts, NOVEMBER.from, NOVEMBER.to, filter)

    expect(statement.closingEquity).toBe(generateFilteredBalanceSheet(entries, accounts, NOVEMBER.to, filter).totalEquity)
    expect(statement.openingEquity).toBe(generateFilteredBalanceSheet(entries, accounts, '2026-10-31', filter).totalEquity)
    expect(statement.netIncome).toBe(generateFilteredProfitAndLoss(entries, accounts, NOVEMBER.from, NOVEMBER.to, filter).netIncome)
    // メンバー1: 期首 3,000,000 + 380,000、11月は贈与 200,000 + 給与 400,000
    expect(statement.netIncome).toBe(400000)
    expect(statement.capitalChanges).toEqual([{ accountId: GIFT, accountName: '贈与', amount: 200000 }])
    expect(statement.openingEquity + statement.netIncome + statement.totalCapitalChange).toBe(statement.closingEquity)
  })

  it('同じ純資産科目の借方の動きは、その科目の増減から差し引かれる', () => {
    const withdrawal = [
      ...entries,
      buildEntry({
        id: 7,
        entryDate: '2026-11-20',
        lines: [
          line(13, { journalEntryId: 7, accountId: GIFT, side: 'debit', amount: 50000, householdMemberId: 1 }),
          line(14, { journalEntryId: 7, accountId: CASH, side: 'credit', amount: 50000, householdMemberId: 1 }),
        ],
      }),
    ]
    const statement = generateFilteredEquityStatement(withdrawal, accounts, NOVEMBER.from, NOVEMBER.to)

    expect(statement.capitalChanges).toEqual([{ accountId: GIFT, accountName: '贈与', amount: 150000 }])
    expect(statement.openingEquity + statement.netIncome + statement.totalCapitalChange).toBe(statement.closingEquity)
  })
})
