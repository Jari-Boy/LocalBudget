/**
 * summarizeSettlementBatch(精算画面の精算バッチ一覧・方向カードに出す集計)のユニットテスト。
 * 同じ精算バッチの立替金(資産)と未払金(負債)の残高を別々に求めること(世帯メンバーが違えば相殺しない)、
 * 同じ世帯メンバーの立替金と未払金は純額にして、相殺する金額(offsets)を返すこと(計画Issue #362)、
 * 世帯メンバーごとの内訳、明細なし・精算済み(残高がすべて0で明細が1行以上)の判定を検証する
 * (docs/domain/settlement.md 1.9、計画Issue #153)。DB非依存の純粋関数。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalLine } from '../journal/JournalEntry'
import type { SettlementBatch } from './SettlementBatch'
import { summarizeSettlementBatch } from './summarizeSettlementBatch'

const BATCH_ID = 1
const ADVANCE_ID = 10
const PAYABLE_ID = 20

const batch: SettlementBatch = {
  id: BATCH_ID,
  name: '10月分 割勘(妻)',
  type: 'expense_splitting',
  householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null,
  isActive: true,
  settlementBatchGroupId: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const accounts = [
  { id: ADVANCE_ID, name: '立替金', category: 'asset', isReconcilable: false, isSystemManaged: true },
  { id: PAYABLE_ID, name: '未払金', category: 'liability', isReconcilable: false, isSystemManaged: true },
  { id: 30, name: '食費', category: 'expense', isReconcilable: null, isSystemManaged: false },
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
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('summarizeSettlementBatch', () => {
  it('世帯メンバーが違う立替金と未払金は、合算も相殺もせず別々に求める', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 2500, householdMemberId: 2 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.advance).toMatchObject({ accountId: ADVANCE_ID, hasLines: true, balance: 6000 })
    expect(summary.payable).toMatchObject({ accountId: PAYABLE_ID, hasLines: true, balance: 2500 })
  })

  it('立替金は貸方、未払金は借方の行で残高が減る', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000 }),
      line({ accountId: ADVANCE_ID, side: 'credit', amount: 2000 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 3000, householdMemberId: 2 }),
      line({ accountId: PAYABLE_ID, side: 'debit', amount: 1000, householdMemberId: 2 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.advance?.balance).toBe(4000)
    expect(summary.payable?.balance).toBe(2000)
  })

  it('別のバッチのタグが付いた明細は集計に含めない', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000 }),
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 9999, settlementBatchId: 2 }),
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 8888, settlementBatchId: null }),
    ]

    expect(summarizeSettlementBatch(batch, lines, accounts).advance?.balance).toBe(6000)
  })

  it('その科目の明細が無い方向は hasLines が false で残高は0になる', () => {
    const lines = [line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000 })]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.payable).toMatchObject({ hasLines: false, balance: 0, breakdown: [] })
  })

  it('世帯メンバーごとの内訳を返す', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 5000, householdMemberId: 2 }),
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 1000, householdMemberId: 2 }),
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 700, householdMemberId: 1 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.advance?.breakdown).toEqual([
      { householdMemberId: 2, balance: 6000 },
      { householdMemberId: 1, balance: 700 },
    ])
  })

  it('明細が1行も無いバッチは精算済みにならない', () => {
    const summary = summarizeSettlementBatch(batch, [], accounts)

    expect(summary).toMatchObject({ hasLines: false, isSettled: false })
  })

  it('(科目, 世帯メンバー)の組ごとの残高がすべて0なら精算済みになる', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000 }),
      line({ accountId: ADVANCE_ID, side: 'credit', amount: 6000 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 100, householdMemberId: 2 }),
      line({ accountId: PAYABLE_ID, side: 'debit', amount: 100, householdMemberId: 2 }),
    ]

    expect(summarizeSettlementBatch(batch, lines, accounts)).toMatchObject({ hasLines: true, isSettled: true })
  })

  it('世帯外の相手のバッチでも、同じ世帯メンバーの借方と貸方が相殺して0なら精算済みになる', () => {
    const counterpartyBatch = { ...batch, counterpartyId: 9 }
    const lines = [
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 4000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'debit', amount: 4000, householdMemberId: 1 }),
    ]

    expect(summarizeSettlementBatch(counterpartyBatch, lines, accounts)).toMatchObject({
      payable: { balance: 0 },
      isSettled: true,
    })
  })

  it('片方の方向に明細が無くても、もう一方の残高が0なら精算済みになる', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 3000 }),
      line({ accountId: ADVANCE_ID, side: 'credit', amount: 3000 }),
    ]

    expect(summarizeSettlementBatch(batch, lines, accounts)).toMatchObject({ payable: { hasLines: false }, isSettled: true })
  })

  it('合計が0でも組ごとに残高が残っていれば精算済みにならない', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 500, householdMemberId: 1 }),
      line({ accountId: ADVANCE_ID, side: 'credit', amount: 500, householdMemberId: 2 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.advance?.balance).toBe(0)
    expect(summary.isSettled).toBe(false)
  })
})

describe('summarizeSettlementBatch: 同じ世帯メンバーの立替金と未払金は純額にする(計画Issue #362)', () => {
  /** 夫(1)の立替金6000・未払金2000、妻(2)の立替金2000・未払金6000(別々の割勘が同じバッチに入った4通り) */
  function fourWayLines(): JournalLine[] {
    return [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 2000, householdMemberId: 1 }),
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 2000, householdMemberId: 2 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 6000, householdMemberId: 2 }),
    ]
  }

  it('同じ世帯メンバーの立替金と未払金は、小さいほうの金額を差し引いた純額にする', () => {
    const summary = summarizeSettlementBatch(batch, fourWayLines(), accounts)

    expect(summary.advance?.breakdown).toEqual([
      { householdMemberId: 1, balance: 4000 },
      { householdMemberId: 2, balance: 0 },
    ])
    expect(summary.payable?.breakdown).toEqual([
      { householdMemberId: 1, balance: 0 },
      { householdMemberId: 2, balance: 4000 },
    ])
    expect(summary.advance?.balance).toBe(4000)
    expect(summary.payable?.balance).toBe(4000)
  })

  it('相殺する金額を、世帯メンバーごとに返す(offsets。正の値)', () => {
    const summary = summarizeSettlementBatch(batch, fourWayLines(), accounts)

    expect(summary.offsets).toEqual([
      { householdMemberId: 1, amount: 2000, negative: false },
      { householdMemberId: 2, amount: 2000, negative: false },
    ])
  })

  it('一方の方向にしか残高が無い世帯メンバーは、相殺しない(offsetsに出ない)', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 6000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 6000, householdMemberId: 2 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.offsets).toEqual([])
    expect(summary.advance?.balance).toBe(6000)
    expect(summary.payable?.balance).toBe(6000)
  })

  it('立替金も未払金も負の残高(返金・値引きの割勘)の世帯メンバーは、絶対値の小さいほうを差し引き、offsetsはnegativeになる', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'credit', amount: 3000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'debit', amount: 1000, householdMemberId: 1 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.advance?.breakdown).toEqual([{ householdMemberId: 1, balance: -2000 }])
    expect(summary.payable?.breakdown).toEqual([{ householdMemberId: 1, balance: 0 }])
    expect(summary.offsets).toEqual([{ householdMemberId: 1, amount: 1000, negative: true }])
  })

  it('立替金が正で未払金が負のように符号が違う世帯メンバーは、相殺しない', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 3000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'debit', amount: 1000, householdMemberId: 1 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary.offsets).toEqual([])
    expect(summary.advance?.balance).toBe(3000)
    expect(summary.payable?.balance).toBe(-1000)
  })

  it('同じ世帯メンバーの立替金と未払金が同額なら、純額は0で精算済み(クローズ待ち)になる', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 2000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 2000, householdMemberId: 1 }),
    ]

    const summary = summarizeSettlementBatch(batch, lines, accounts)

    expect(summary).toMatchObject({ hasLines: true, isSettled: true })
    expect(summary.offsets).toEqual([{ householdMemberId: 1, amount: 2000, negative: false }])
  })

  it('純額が0でない世帯メンバーが残っていれば、精算済みにならない', () => {
    expect(summarizeSettlementBatch(batch, fourWayLines(), accounts).isSettled).toBe(false)
  })

  it('立替金・未払金以外の資産・負債の行(旧データ)の残高が残っていれば、純額が0でも精算済みにならない', () => {
    const lines = [
      line({ accountId: ADVANCE_ID, side: 'debit', amount: 2000, householdMemberId: 1 }),
      line({ accountId: PAYABLE_ID, side: 'credit', amount: 2000, householdMemberId: 1 }),
      line({ accountId: 77, side: 'debit', amount: 500, householdMemberId: 1 }),
    ]
    const withOther = [...accounts, { id: 77, name: '旧未収金', category: 'asset', isReconcilable: false, isSystemManaged: false }] as Account[]

    expect(summarizeSettlementBatch(batch, lines, withOther).isSettled).toBe(false)
  })
})
