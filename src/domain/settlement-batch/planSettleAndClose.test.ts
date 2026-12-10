/**
 * planSettleAndClose(精算完了でクローズするときの振替の内容を求める純粋関数)のユニットテスト。
 * 確認ダイアログに出す「どの残高を雑損失・雑収入のどちらへいくら振り替えるか」と、
 * 選んだ行を紐づけたあとに残る残高(クローズで振り替える分)を、実際に作る仕訳と同じ規則で求められることを検証する
 * (計画Issue #359)。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalLine } from '../journal/JournalEntry'
import type { SettlementBatch } from './SettlementBatch'
import { summarizeSettlementBatch } from './summarizeSettlementBatch'
import { listCloseTransfers, summaryAfterSettling } from './planSettleAndClose'

const BATCH_ID = 7
const ADVANCE_ID = 10
const PAYABLE_ID = 20

const batch: SettlementBatch = {
  id: BATCH_ID,
  name: '旅行',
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

let nextLineId = 1
const line = (accountId: number, side: 'debit' | 'credit', amount: number, memberId = 1): JournalLine => ({
  id: nextLineId++,
  journalEntryId: 1,
  projectId: null,
  householdMemberId: memberId,
  counterpartyId: null,
  settlementBatchId: BATCH_ID,
  accountId,
  side,
  amount,
  createdAt: '',
})

const summaryOf = (lines: JournalLine[]) => summarizeSettlementBatch(batch, lines, accounts)

describe('listCloseTransfers: 選んだ行が無いとき(残高を丸ごと振り替える)', () => {
  it('未収金の残高は雑損失へ振り替える', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    expect(listCloseTransfers(summary)).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 3200, destination: 'loss' },
    ])
  })

  it('未払金の残高は雑収入へ振り替える', () => {
    const summary = summaryOf([line(PAYABLE_ID, 'credit', 1500)])
    expect(listCloseTransfers(summary)).toEqual([
      { direction: 'payable', householdMemberId: 1, amount: 1500, destination: 'gain' },
    ])
  })

  it('世帯メンバーが違う未収金と未払金の両方に残高があれば、相殺せず、未収金・未払金の順に両方返す', () => {
    const summary = summaryOf([line(PAYABLE_ID, 'credit', 1500, 2), line(ADVANCE_ID, 'debit', 3200, 1)])
    expect(listCloseTransfers(summary)).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 3200, destination: 'loss' },
      { direction: 'payable', householdMemberId: 2, amount: 1500, destination: 'gain' },
    ])
  })

  it('同じ世帯メンバーの未収金と未払金は純額で返す(3200−1500=1700を雑損失へ。計画Issue #362)', () => {
    const summary = summaryOf([line(PAYABLE_ID, 'credit', 1500), line(ADVANCE_ID, 'debit', 3200)])
    expect(listCloseTransfers(summary)).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 1700, destination: 'loss' },
    ])
  })

  it('残高が0なら振り替えるものは無い', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 500), line(ADVANCE_ID, 'credit', 500)])
    expect(listCloseTransfers(summary)).toEqual([])
  })

  it('残高が負(相手へ返す側)の未収金は、向きが逆になり雑収入へ振り替える', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'credit', 400)])
    expect(listCloseTransfers(summary)).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 400, destination: 'gain' },
    ])
  })
})

describe('listCloseTransfers: 選んだ行を紐づけて精算するとき', () => {
  it('選んだ合計が残高に足りなければ(差額がマイナス)、その方向の不足分を雑損失へ先頭に出す', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    expect(listCloseTransfers(summary, { direction: 'advance', householdMemberId: 1, diff: -1200 })).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 1200, destination: 'loss' },
    ])
  })

  it('選んだ合計が残高を超えれば(差額がプラス)、超えた分を雑収入へ出す', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    expect(listCloseTransfers(summary, { direction: 'advance', householdMemberId: 1, diff: 300 })).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 300, destination: 'gain' },
    ])
  })

  it('選んだ合計が残高とぴったり合えば、その方向からは振り替えるものが無い', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    expect(listCloseTransfers(summary, { direction: 'advance', householdMemberId: 1, diff: 0 })).toEqual([])
  })

  it('精算した方向の対象者の残高は、クローズの振替に二重に数えず、もう一方の方向の残高だけを足す', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200), line(PAYABLE_ID, 'credit', 1500, 2)])
    expect(listCloseTransfers(summary, { direction: 'advance', householdMemberId: 1, diff: -1200 })).toEqual([
      { direction: 'advance', householdMemberId: 1, amount: 1200, destination: 'loss' },
      { direction: 'payable', householdMemberId: 2, amount: 1500, destination: 'gain' },
    ])
  })
})

describe('summaryAfterSettling: 選んだ行を紐づけた後の集計', () => {
  it('精算した方向の対象者の残高だけが0になり、もう一方の方向と他の世帯メンバーの残高は変わらない', () => {
    const summary = summaryOf([
      line(ADVANCE_ID, 'debit', 3200, 1),
      line(ADVANCE_ID, 'debit', 700, 2),
      line(PAYABLE_ID, 'credit', 1500, 3),
    ])
    const after = summaryAfterSettling(summary, 'advance', 1)
    expect(after.advance?.breakdown).toEqual([
      { householdMemberId: 1, balance: 0 },
      { householdMemberId: 2, balance: 700 },
    ])
    expect(after.advance?.balance).toBe(700)
    expect(after.payable?.balance).toBe(1500)
    expect(after.isSettled).toBe(false)
  })

  it('すべての残高が0になれば、精算済みとして扱う', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    expect(summaryAfterSettling(summary, 'advance', 1).isSettled).toBe(true)
  })

  it('元の集計は書き換えない', () => {
    const summary = summaryOf([line(ADVANCE_ID, 'debit', 3200)])
    summaryAfterSettling(summary, 'advance', 1)
    expect(summary.advance?.balance).toBe(3200)
  })
})
