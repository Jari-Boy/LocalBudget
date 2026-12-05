/**
 * planSplitBatches(割勘で使う精算バッチの予告、計画Issue #340)のユニットテスト。
 * 割勘タブが「精算バッチ」の欄に出す予告(相手・立替者の組ごとのバッチ)の純粋関数が、選んだ案件(精算バッチのグループ)の中で
 * 組ごとにバッチを数えること、バッチ名が「案件 | 世帯メンバー × 相手」になること、誰から誰へいくら支払うか(向きと金額)を
 * 出すこと、同じ案件に同じ組の有効なバッチがあれば既定でそれを選ぶこと、世帯メンバー2人の組は立替者と相手が逆でも
 * 同じ組とみなして差し引くこと、案件が未選択などの入力が足りないときは空を返すことを検証する。
 * 起票処理(submitExpenseSplit)と同じ組の判定を共有する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { planSplitBatches } from './planSplitBatches'

const account = (id: number, category: Account['category'], isSystemManaged = false): Account => ({
  id,
  category,
  name: `科目${id}`,
  isReconcilable: null,
  hasExternalStatement: null,
  isActive: true,
  isSystemManaged,
  autoBalanceAdjustment: true,
  householdMemberId: null,
  accountGroupId: null,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
})
const ACCOUNTS = [account(1, 'expense'), account(2, 'asset'), account(3, 'asset', true), account(4, 'liability', true)]

const entryBy = (id: number, payerMemberId: number, amount: number): JournalEntry => {
  const line: JournalLine = {
    id: id * 10,
    journalEntryId: id,
    accountId: 1,
    projectId: null,
    householdMemberId: payerMemberId,
    counterpartyId: null,
    settlementBatchId: null,
    side: 'debit',
    amount,
    createdAt: '',
  }
  return {
    id,
    entryDate: '2026-10-01',
    memo: 'ランチ',
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: payerMemberId,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines: [line],
  }
}
const pickFirst = (e: JournalEntry) => ({ entry: e, line: e.lines[0] })
const row = (key: number, kind: 'householdMember' | 'counterparty', targetId: number, ratio: string) => ({
  key,
  kind,
  targetId,
  ratioInput: ratio,
  amountInput: '',
})
const CASE = { id: 300, name: '10月の飲み会' }
const base = {
  accounts: ACCOUNTS,
  allocationMode: 'ratio' as const,
  caseGroup: CASE as { id: number; name: string } | null,
  settlementBatches: [] as SettlementBatch[],
  memberName: (id: number) => `メンバー${id}`,
  counterpartyName: (id: number) => `取引先${id}`,
}
const SPLIT_WITH_2 = [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')]

const batch = (overrides: Partial<SettlementBatch>): SettlementBatch => ({
  id: 5,
  name: '10月の飲み会 | メンバー1 × メンバー2',
  type: 'expense_splitting',
  householdMemberId: 1,
  otherHouseholdMemberId: 2,
  counterpartyId: null,
  isActive: true,
  settlementBatchGroupId: 300,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
  ...overrides,
})

describe('planSplitBatches', () => {
  it('相手が1人なら、「案件 | 世帯メンバー × 相手」のバッチが1つで、既定は新規。支払う向きと金額が出る', () => {
    const plan = planSplitBatches({ ...base, selectedLines: [pickFirst(entryBy(1, 1, 1000))], participants: SPLIT_WITH_2 })

    expect(plan.batches).toEqual([
      {
        key: '1:2:',
        name: '10月の飲み会 | メンバー1 × メンバー2',
        defaultBatchId: null,
        // 立て替えたのはメンバー1。メンバー2は半分の500円をメンバー1へ支払う
        flow: { from: 'メンバー2', to: 'メンバー1', amount: 500 },
      },
    ])
  })

  it('相手が世帯メンバーと取引先の2人なら、バッチは2つになる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: [row(1, 'householdMember', 2, '30'), row(2, 'counterparty', 9, '20'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan.batches.map((b) => b.name)).toEqual(['10月の飲み会 | メンバー1 × メンバー2', '10月の飲み会 | メンバー1 × 取引先9'])
    expect(plan.batches.map((b) => b.flow)).toEqual([
      { from: 'メンバー2', to: 'メンバー1', amount: 300 },
      { from: '取引先9', to: 'メンバー1', amount: 200 },
    ])
  })

  it('選んだ案件に同じ組の有効なバッチがあれば、既定でそのバッチを選ぶ', () => {
    const plan = planSplitBatches({
      ...base,
      settlementBatches: [batch({})],
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: SPLIT_WITH_2,
    })

    expect(plan.batches[0].defaultBatchId).toBe(5)
  })

  it('クローズ済みのバッチ・別の案件のバッチ・別の組のバッチは、既定にならない', () => {
    const plan = planSplitBatches({
      ...base,
      settlementBatches: [batch({ isActive: false }), batch({ id: 6, settlementBatchGroupId: 301 }), batch({ id: 7, otherHouseholdMemberId: 3 })],
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: SPLIT_WITH_2,
    })

    expect(plan.batches[0].defaultBatchId).toBeNull()
  })

  it('立替者と相手が逆の世帯メンバー2人の組は、同じ組として1つにまとまり、支払いは差し引きで1つの向きになる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000)), pickFirst(entryBy(2, 2, 600))],
      participants: SPLIT_WITH_2,
    })

    expect(plan.batches).toHaveLength(1)
    // メンバー2はメンバー1へ500円、メンバー1はメンバー2へ300円。差し引きでメンバー2が200円を支払う
    expect(plan.batches[0].flow).toEqual({ from: 'メンバー2', to: 'メンバー1', amount: 200 })
  })

  it('返金などの貸方の行を選ぶと、支払う向きが逆になる', () => {
    const refund = entryBy(1, 1, 1000)
    const plan = planSplitBatches({
      ...base,
      selectedLines: [{ entry: refund, line: { ...refund.lines[0], side: 'credit' } }],
      participants: SPLIT_WITH_2,
    })

    expect(plan.batches[0].flow).toEqual({ from: 'メンバー1', to: 'メンバー2', amount: 500 })
  })

  it('立替者が違う行を、取引先の相手と割ると、立替者ごとに別のバッチになる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000)), pickFirst(entryBy(2, 3, 600))],
      participants: [row(1, 'counterparty', 9, '100')],
    })

    expect(plan.batches.map((b) => b.name)).toEqual(['10月の飲み会 | メンバー1 × 取引先9', '10月の飲み会 | メンバー3 × 取引先9'])
    expect(plan.batches.map((b) => b.flow)).toEqual([
      { from: '取引先9', to: 'メンバー1', amount: 1000 },
      { from: '取引先9', to: 'メンバー3', amount: 600 },
    ])
  })

  it('案件が未選択・行が未選択・相手が未選択・按分が成り立たないときは、バッチなし(空)を返す', () => {
    const lines = [pickFirst(entryBy(1, 1, 1000))]
    expect(planSplitBatches({ ...base, caseGroup: null, selectedLines: lines, participants: SPLIT_WITH_2 }).batches).toEqual([])
    expect(planSplitBatches({ ...base, selectedLines: [], participants: SPLIT_WITH_2 }).batches).toEqual([])
    expect(
      planSplitBatches({ ...base, selectedLines: lines, participants: [{ ...SPLIT_WITH_2[0], targetId: null }, SPLIT_WITH_2[1]] }).batches,
    ).toEqual([])
    expect(planSplitBatches({ ...base, selectedLines: lines, participants: [row(1, 'householdMember', 2, '10'), SPLIT_WITH_2[1]] }).batches).toEqual([])
  })
})
