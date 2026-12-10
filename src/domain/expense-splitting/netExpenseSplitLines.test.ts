/**
 * netExpenseSplitLines(割勘仕訳の行の相殺、計画Issue #356)のユニットテスト。
 * 費用・収益の付け替えの行を「科目・プロジェクト・取引先・世帯メンバー」ごとの純額にまとめること、
 * 逆向きの割勘を相殺すること、科目などが違う行は相殺しないこと、精算バッチの未収金・未払金を
 * 世帯メンバーごとの債権・債務の純額にまとめること、貸借が一致することを検証する。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalLineInput } from '../journal/JournalEntry'
import { netExpenseSplitLines } from './netExpenseSplitLines'

const FOOD = 10
const DAILY = 11
const ASSET = 90
const LIABILITY = 91
const HUSBAND = 1
const WIFE = 2
const BATCH = 5
const advance = { assetAccountId: ASSET, liabilityAccountId: LIABILITY }

const sum = (lines: readonly JournalLineInput[], side: 'debit' | 'credit') =>
  lines.filter((l) => l.side === side).reduce((s, l) => s + l.amount, 0)

/** 夫→妻へ amount を付け替える(夫が借方・妻が貸方) と立替金・未払金の組 */
function forward(accountId: number, amount: number, extra: Partial<JournalLineInput> = {}): JournalLineInput[] {
  return [
    { accountId, householdMemberId: HUSBAND, side: 'debit', amount, ...extra },
    { accountId, householdMemberId: WIFE, side: 'credit', amount, ...extra },
  ]
}

describe('netExpenseSplitLines', () => {
  it('同じ科目・プロジェクト・取引先・世帯メンバーの付け替えの行は、1行に合算する', () => {
    const lines = [...forward(FOOD, 434), ...forward(FOOD, 1219), ...forward(FOOD, 170)]
    const result = netExpenseSplitLines(lines, advance)
    expect(result).toEqual([
      { accountId: FOOD, householdMemberId: HUSBAND, projectId: null, counterpartyId: null, side: 'debit', amount: 1823 },
      { accountId: FOOD, householdMemberId: WIFE, projectId: null, counterpartyId: null, side: 'credit', amount: 1823 },
    ])
  })

  it('逆向きの付け替え(妻が立て替えた分)は相殺し、差し引きの向きに出す', () => {
    const lines = [
      ...forward(FOOD, 1000),
      { accountId: FOOD, householdMemberId: WIFE, side: 'debit' as const, amount: 300 },
      { accountId: FOOD, householdMemberId: HUSBAND, side: 'credit' as const, amount: 300 },
    ]
    const result = netExpenseSplitLines(lines, advance)
    expect(result.map((l) => [l.householdMemberId, l.side, l.amount])).toEqual([
      [HUSBAND, 'debit', 700],
      [WIFE, 'credit', 700],
    ])
  })

  it('完全に相殺された行は出力しない', () => {
    const lines = [
      ...forward(FOOD, 500),
      { accountId: FOOD, householdMemberId: WIFE, side: 'debit' as const, amount: 500 },
      { accountId: FOOD, householdMemberId: HUSBAND, side: 'credit' as const, amount: 500 },
    ]
    expect(netExpenseSplitLines(lines, advance)).toEqual([])
  })

  it('科目・プロジェクト・取引先のどれかが違う行は相殺しない', () => {
    const lines = [
      ...forward(FOOD, 100),
      ...forward(DAILY, 200),
      ...forward(FOOD, 300, { projectId: 7 }),
      ...forward(FOOD, 400, { counterpartyId: 9 }),
    ]
    const result = netExpenseSplitLines(lines, advance)
    expect(result).toHaveLength(8)
    expect(sum(result, 'debit')).toBe(1000)
  })

  it('立替金は立替者の債権、未払金は相手の債務として、ペア(バッチ)の純額の1行ずつにまとめる', () => {
    const lines = [
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'debit' as const, amount: 1000 },
      { accountId: LIABILITY, householdMemberId: WIFE, settlementBatchId: BATCH, side: 'credit' as const, amount: 1000 },
      { accountId: ASSET, householdMemberId: WIFE, settlementBatchId: BATCH, side: 'debit' as const, amount: 300 },
      { accountId: LIABILITY, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'credit' as const, amount: 300 },
    ]
    const result = netExpenseSplitLines(lines, advance)
    expect(result).toEqual([
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'debit', amount: 700 },
      { accountId: LIABILITY, householdMemberId: WIFE, settlementBatchId: BATCH, side: 'credit', amount: 700 },
    ])
  })

  it('世帯外の相手のバッチは、未収金の純額だけを出す。純額が負なら貸方に出す', () => {
    const lines = [
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'credit' as const, amount: 250 },
    ]
    expect(netExpenseSplitLines(lines, advance)).toEqual([
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'credit', amount: 250 },
    ])
  })

  it('別のバッチの未収金・未払金は混ぜない', () => {
    const lines = [
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: 5, side: 'debit' as const, amount: 100 },
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: 6, side: 'debit' as const, amount: 200 },
    ]
    const result = netExpenseSplitLines(lines, advance)
    expect(result.map((l) => [l.settlementBatchId, l.amount])).toEqual([
      [5, 100],
      [6, 200],
    ])
  })

  it('相殺しても借方の合計と貸方の合計は一致する(世帯メンバー間の割勘)', () => {
    const lines = [
      ...forward(FOOD, 434),
      ...forward(DAILY, 356),
      { accountId: FOOD, householdMemberId: WIFE, side: 'debit' as const, amount: 100 },
      { accountId: FOOD, householdMemberId: HUSBAND, side: 'credit' as const, amount: 100 },
      { accountId: ASSET, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'debit' as const, amount: 790 },
      { accountId: LIABILITY, householdMemberId: WIFE, settlementBatchId: BATCH, side: 'credit' as const, amount: 790 },
      { accountId: ASSET, householdMemberId: WIFE, settlementBatchId: BATCH, side: 'debit' as const, amount: 100 },
      { accountId: LIABILITY, householdMemberId: HUSBAND, settlementBatchId: BATCH, side: 'credit' as const, amount: 100 },
    ]
    const result = netExpenseSplitLines(lines, advance)
    expect(sum(result, 'debit')).toBe(sum(result, 'credit'))
    expect(result.length).toBeLessThan(lines.length)
  })
})
