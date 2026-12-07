/**
 * resolveExpenseSplittingParticipant(割勘仕訳から分担者を特定する)の
 * 純粋関数としてのユニットテスト。docs/domain/expense-splitting.md 1.3節(世帯メンバー間、
 * 立替金負債行のhousehold_member_idが分担者)・1.4節(世帯外の相手、費用行のcounterparty_idが
 * 分担者)の2パターンを、buildHouseholdMemberExpenseSplittingJournalEntryInput・
 * buildCounterpartyExpenseSplittingJournalEntryInputが組み立てる行構成に沿って検証する。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry, JournalLine } from '../journal/JournalEntry'
import { listExpenseSplittingParticipants, resolveExpenseSplittingParticipant } from './resolveExpenseSplittingParticipant'

const EXPENSE_ACCOUNT_ID = 1
const ADVANCE_ASSET_ACCOUNT_ID = 2
const ADVANCE_LIABILITY_ACCOUNT_ID = 3

const ACCOUNTS: Account[] = [
  {
    id: EXPENSE_ACCOUNT_ID,
    category: 'expense',
    name: '食費',
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: ADVANCE_ASSET_ACCOUNT_ID,
    category: 'asset',
    name: '立替金',
    isReconcilable: false,
    hasExternalStatement: false,
    isActive: true,
    isSystemManaged: true,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: ADVANCE_LIABILITY_ACCOUNT_ID,
    category: 'liability',
    name: '立替金',
    isReconcilable: false,
    hasExternalStatement: false,
    isActive: true,
    isSystemManaged: true,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
]

function buildLine(overrides: Partial<JournalLine>): JournalLine {
  return {
    id: 0,
    journalEntryId: 1,
    accountId: EXPENSE_ACCOUNT_ID,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side: 'debit',
    amount: 500,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  }
}

function buildEntry(lines: JournalLine[]): JournalEntry {
  return {
    id: 1,
    entryDate: '2026-07-01',
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 10,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    lines,
  }
}

describe('resolveExpenseSplittingParticipant', () => {
  it('世帯メンバー間の割勘仕訳(4行)の場合、立替金(負債)行のhouseholdMemberIdを分担者として返す', () => {
    const fromMemberId = 10
    const toMemberId = 20
    const splitEntry = buildEntry([
      buildLine({ id: 1, accountId: EXPENSE_ACCOUNT_ID, householdMemberId: toMemberId, side: 'debit' }),
      buildLine({
        id: 2,
        accountId: ADVANCE_ASSET_ACCOUNT_ID,
        householdMemberId: fromMemberId,
        projectId: 100,
        side: 'debit',
      }),
      buildLine({ id: 3, accountId: EXPENSE_ACCOUNT_ID, householdMemberId: fromMemberId, side: 'credit' }),
      buildLine({
        id: 4,
        accountId: ADVANCE_LIABILITY_ACCOUNT_ID,
        householdMemberId: toMemberId,
        projectId: 100,
        side: 'credit',
      }),
    ])

    const result = resolveExpenseSplittingParticipant(splitEntry, ACCOUNTS)

    expect(result).toEqual({ householdMemberId: toMemberId, counterpartyId: null })
  })

  it('世帯外の相手との割勘仕訳(2行)の場合、立替金(資産)行の精算バッチの相手(取引先)を分担者として返す。費用行の取引先は元の支払先なので見ない', () => {
    const payerMemberId = 10
    const counterpartyId = 30
    const splitEntry = buildEntry([
      buildLine({
        id: 1,
        accountId: ADVANCE_ASSET_ACCOUNT_ID,
        householdMemberId: payerMemberId,
        projectId: 100,
        settlementBatchId: 7,
        side: 'debit',
      }),
      buildLine({
        id: 2,
        accountId: EXPENSE_ACCOUNT_ID,
        householdMemberId: payerMemberId,
        counterpartyId: 55,
        side: 'credit',
      }),
    ])

    const result = resolveExpenseSplittingParticipant(splitEntry, ACCOUNTS, [{ id: 7, counterpartyId }])

    expect(result).toEqual({ householdMemberId: null, counterpartyId })
  })

  it('立替金(負債)行も、取引先が相手の精算バッチを持つ行も無い場合、undefinedを返す', () => {
    const splitEntry = buildEntry([
      buildLine({ id: 1, accountId: EXPENSE_ACCOUNT_ID, side: 'debit' }),
      buildLine({ id: 2, accountId: ADVANCE_ASSET_ACCOUNT_ID, projectId: 100, side: 'credit' }),
    ])

    const result = resolveExpenseSplittingParticipant(splitEntry, ACCOUNTS)

    expect(result).toBeUndefined()
  })
})

describe('listExpenseSplittingParticipants(1件の割勘仕訳に複数の分担者がいるとき、計画Issue #340)', () => {
  it('世帯メンバーと世帯外の相手を混ぜた1件の仕訳から、分担者を全員、重複なく、行に出てくる順で返す', () => {
    const splitEntry = buildEntry([
      buildLine({ id: 1, accountId: ADVANCE_ASSET_ACCOUNT_ID, householdMemberId: 10, side: 'debit', settlementBatchId: 7 }),
      buildLine({ id: 2, accountId: ADVANCE_LIABILITY_ACCOUNT_ID, householdMemberId: 20, side: 'credit', settlementBatchId: 7 }),
      buildLine({ id: 3, accountId: ADVANCE_ASSET_ACCOUNT_ID, householdMemberId: 10, side: 'debit', settlementBatchId: 8 }),
      buildLine({ id: 4, accountId: EXPENSE_ACCOUNT_ID, householdMemberId: 10, counterpartyId: 55, side: 'credit' }),
      buildLine({ id: 5, accountId: ADVANCE_LIABILITY_ACCOUNT_ID, householdMemberId: 20, side: 'credit', settlementBatchId: 7 }),
    ])

    const batches = [
      { id: 7, counterpartyId: null },
      { id: 8, counterpartyId: 90 },
    ]
    expect(listExpenseSplittingParticipants(splitEntry, ACCOUNTS, batches)).toEqual([
      { householdMemberId: 20, counterpartyId: null },
      { householdMemberId: null, counterpartyId: 90 },
    ])
  })

  it('1人の割勘仕訳なら、resolveExpenseSplittingParticipant と同じ1人を返す。分担者が見つからなければ空', () => {
    const one = buildEntry([buildLine({ id: 2, accountId: ADVANCE_LIABILITY_ACCOUNT_ID, householdMemberId: 20, side: 'credit' })])
    expect(listExpenseSplittingParticipants(one, ACCOUNTS)).toEqual([resolveExpenseSplittingParticipant(one, ACCOUNTS)])
    expect(listExpenseSplittingParticipants(buildEntry([buildLine({ id: 1 })]), ACCOUNTS)).toEqual([])
  })
})
