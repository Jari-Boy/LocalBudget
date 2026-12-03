/**
 * planSplitBatches(割勘で作られる精算バッチの予告、計画Issue #340)のユニットテスト。
 * 割勘タブが「記録すると作られる精算バッチ」を出すための純粋関数が、相手ごと・立替者ごとにバッチを数えること、
 * 同じ案件(摘要と同名のグループ)に同じ組の有効なバッチがあれば「既存」とすること、世帯メンバー2人の組は
 * 立替者と相手が逆でも同じ組とみなすこと、入力が足りないときは空を返すことを検証する。起票処理(submitExpenseSplit)と
 * 同じ組の判定を共有する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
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
const names = {
  memberName: (id: number) => `メンバー${id}`,
  counterpartyName: (id: number) => `取引先${id}`,
}
const base = { accounts: ACCOUNTS, allocationMode: 'ratio' as const, memo: 'ランチの割勘', settlementBatches: [] as SettlementBatch[], settlementBatchGroups: [] as SettlementBatchGroup[], ...names }

const batch = (overrides: Partial<SettlementBatch>): SettlementBatch => ({
  id: 5,
  name: 'ランチの割勘 / メンバー2',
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
const group = (id = 300): SettlementBatchGroup => ({ id, name: 'ランチの割勘', parentGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' })

describe('planSplitBatches', () => {
  it('相手が1人なら、「摘要 / 相手名」のバッチが1つ、案件のグループとも新規になる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan).toEqual({
      groupExists: false,
      batches: [{ key: '1:2:', name: 'ランチの割勘 / メンバー2', pairLabel: 'メンバー1 × メンバー2', exists: false }],
    })
  })

  it('相手が世帯メンバーと取引先の2人なら、バッチは2つになる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: [row(1, 'householdMember', 2, '30'), row(2, 'counterparty', 9, '20'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan.batches.map((b) => b.name)).toEqual(['ランチの割勘 / メンバー2', 'ランチの割勘 / 取引先9'])
    expect(plan.batches.map((b) => b.pairLabel)).toEqual(['メンバー1 × メンバー2', 'メンバー1 × 取引先9'])
  })

  it('同じ案件に同じ組の有効なバッチがあれば「既存」になり、グループも既存になる', () => {
    const plan = planSplitBatches({
      ...base,
      settlementBatchGroups: [group()],
      settlementBatches: [batch({})],
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan.groupExists).toBe(true)
    expect(plan.batches[0].exists).toBe(true)
  })

  it('クローズ済みのバッチ・別のグループのバッチは、既存にならない', () => {
    const plan = planSplitBatches({
      ...base,
      settlementBatchGroups: [group()],
      settlementBatches: [batch({ isActive: false }), batch({ id: 6, settlementBatchGroupId: 301 })],
      selectedLines: [pickFirst(entryBy(1, 1, 1000))],
      participants: [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan.batches[0].exists).toBe(false)
  })

  it('立替者と相手が逆の世帯メンバー2人の組は、同じ組として1つにまとまる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000)), pickFirst(entryBy(2, 2, 600))],
      participants: [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')],
    })

    expect(plan.batches).toHaveLength(1)
  })

  it('立替者が違う行を、取引先の相手と割ると、立替者ごとに別のバッチになる', () => {
    const plan = planSplitBatches({
      ...base,
      selectedLines: [pickFirst(entryBy(1, 1, 1000)), pickFirst(entryBy(2, 3, 600))],
      participants: [row(1, 'counterparty', 9, '100')],
    })

    expect(plan.batches.map((b) => b.pairLabel)).toEqual(['メンバー1 × 取引先9', 'メンバー3 × 取引先9'])
  })

  it('摘要が空・行が未選択・相手が未選択・按分が成り立たないときは、バッチなし(空)を返す', () => {
    const lines = [pickFirst(entryBy(1, 1, 1000))]
    const participants = [row(1, 'householdMember', 2, '50'), row(99, 'householdMember', 1, '50')]
    expect(planSplitBatches({ ...base, memo: '  ', selectedLines: lines, participants }).batches).toEqual([])
    expect(planSplitBatches({ ...base, selectedLines: [], participants }).batches).toEqual([])
    expect(
      planSplitBatches({ ...base, selectedLines: lines, participants: [{ ...participants[0], targetId: null }, participants[1]] }).batches,
    ).toEqual([])
    expect(planSplitBatches({ ...base, selectedLines: lines, participants: [row(1, 'householdMember', 2, '10'), participants[1]] }).batches).toEqual([])
  })
})
