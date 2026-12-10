/**
 * splitPreviewModel(割勘仕訳のプレビューの組み立て、計画Issue #271)の純粋関数のユニットテスト。
 * 仕訳1件分のプレビューを相殺後の行で作ること(計画Issue #356)、借方・貸方に並べること、
 * 立替金・未払金を純額の行にすること、全相殺のときの nothingToRecord、貸借の合計が一致することを検証する
 * (仕訳の組み立ては記録と同じ buildNettedSplitLines)。DB・DOM非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { buildSplitPreview } from './splitPreviewModel'

const FOOD = 1
const INCOME = 2
const CASH = 3
const ASSET = 4
const LIABILITY = 5

function account(id: number, category: Account['category'], isSystemManaged = false): Account {
  return {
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
  }
}

const ACCOUNTS = [
  account(FOOD, 'expense'),
  account(INCOME, 'revenue'),
  account(CASH, 'asset'),
  account(ASSET, 'asset', true),
  account(LIABILITY, 'liability', true),
]

function line(id: number, accountId: number, side: 'debit' | 'credit', amount: number): JournalLine {
  return {
    id,
    journalEntryId: 1,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
  }
}

const ENTRY = {
  id: 1,
  entryDate: '2026-11-01',
  memo: 'スーパー',
  comment: null,
  currency: 'JPY',
  sourceType: 'manual',
  householdMemberId: 1,
  generatedFromRuleId: null,
  recurringDueDate: null,
  createdAt: '',
  updatedAt: '',
  lines: [],
} satisfies JournalEntry

const food = { entry: ENTRY, line: line(10, FOOD, 'debit', 2400) }
const income = { entry: ENTRY, line: line(11, INCOME, 'credit', 500) }

/** 負担する人には、立て替えた本人(世帯メンバー1)も入れる(計画Issue #271) */
const member = { key: 1, kind: 'householdMember' as const, targetId: 2, ratioInput: '50', amountInput: '' }
const self = { key: 9, kind: 'householdMember' as const, targetId: 1, ratioInput: '50', amountInput: '' }

const accountName = (id: number) => ({ [FOOD]: '食費', [INCOME]: '雑収入', [ASSET]: '未収金', [LIABILITY]: '未払金' })[id] ?? ''
const memberName = (id: number) => ({ 1: '太郎', 2: '花子' })[id] ?? ''
const counterpartyName = (id: number) => (id === 9 ? '友人' : '')
const projectName = (id: number) => (id === 7 ? '夏の旅行' : '')

const common = {
  accounts: ACCOUNTS,
  allocationMode: 'ratio' as const,
  today: '2026-11-23',
  batchName: (payerMemberId: number, partner: { kind: 'householdMember' | 'counterparty'; id: number }) =>
    `2行の割勘 | ${memberName(payerMemberId)} × ${partner.kind === 'householdMember' ? memberName(partner.id) : counterpartyName(partner.id)}`,
  accountName,
  memberName,
  counterpartyName,
  projectName,
}

describe('buildSplitPreview', () => {
  it('世帯メンバー1人への割勘を、費用・収益の付け替えの行と立替金・未払金の純額の行に分けて返し、貸借を一致させる', () => {
    const preview = buildSplitPreview({ ...common, selectedLines: [food, income], participants: [member, self] })
    expect(preview?.rows.map((r) => [r.debit?.accountName ?? null, r.debit?.amount ?? null, r.credit?.accountName ?? null, r.credit?.amount ?? null])).toEqual([
      ['食費', 1200, '食費', 1200],
      ['雑収入', 250, '雑収入', 250],
      ['未収金', 950, '未払金', 950],
    ])
    expect(preview?.debitTotal).toBe(2400)
    expect(preview?.creditTotal).toBe(2400)
    expect(preview?.nothingToRecord).toBe(false)
  })

  it('同じ科目の行を何件選んでも、付け替えの行は科目ごとの純額の1組にまとめる(計画Issue #356)', () => {
    const food2 = { entry: ENTRY, line: line(12, FOOD, 'debit', 600) }
    const preview = buildSplitPreview({ ...common, selectedLines: [food, food2], participants: [member, self] })
    expect(preview?.rows.map((r) => [r.debit?.accountName, r.debit?.amount, r.credit?.accountName, r.credit?.amount])).toEqual([
      ['食費', 1500, '食費', 1500],
      ['未収金', 1500, '未払金', 1500],
    ])
  })

  it('分担相手が2人でも、相殺した1件分のプレビューを返す(相手ごとには分けない)', () => {
    const preview = buildSplitPreview({
      ...common,
      selectedLines: [food],
      participants: [{ ...member, ratioInput: '30' }, { key: 2, kind: 'counterparty', targetId: 9, ratioInput: '20', amountInput: '' }, self],
    })
    // 食費: 花子へ720の付け替え(借方花子・貸方太郎)と、友人の分480は太郎の貸方だけ。太郎の貸方は720+480=1200にまとまる
    expect(preview?.rows.map((r) => [r.debit?.accountName ?? null, r.debit?.amount ?? null, r.credit?.accountName ?? null, r.credit?.amount ?? null])).toEqual([
      ['食費', 720, '食費', 1200],
      ['未収金', 720, '未払金', 720],
      ['未収金', 480, null, null],
    ])
    expect(preview?.debitTotal).toBe(preview?.creditTotal)
  })

  it('立替金・未払金の行には精算バッチ名を出す(元の行の列は持たない)', () => {
    const preview = buildSplitPreview({ ...common, selectedLines: [food, income], participants: [member, self] })
    expect(preview?.rows[2].debit?.partner).toBe('2行の割勘 | 太郎 × 花子')
    expect(preview?.rows[2].credit?.partner).toBe('2行の割勘 | 太郎 × 花子')
    expect(Object.keys(preview?.rows[0] ?? {})).toEqual(['debit', 'credit'])
  })

  it('元の行のプロジェクトを、費用・収益の行に引き継いで出す。付いていない行と立替金・未払金の行は空(計画Issue #325)', () => {
    const trip = { entry: ENTRY, line: { ...line(10, FOOD, 'debit', 2400), projectId: 7 } }
    const preview = buildSplitPreview({ ...common, selectedLines: [trip], participants: [member, self] })
    expect(preview?.rows[0].debit?.project).toBe('夏の旅行')
    expect(preview?.rows[0].credit?.project).toBe('夏の旅行')
    expect(preview?.rows[1].debit?.project).toBe('')
    expect(preview?.rows[1].credit?.project).toBe('')
  })

  it('世帯外の相手には、費用・収益の行(取引先は元の行のまま。相手の友人は付けない)と立替金の行を返す', () => {
    const preview = buildSplitPreview({
      ...common,
      selectedLines: [food],
      participants: [{ key: 1, kind: 'counterparty', targetId: 9, ratioInput: '50', amountInput: '' }, self],
    })
    expect(preview?.rows.map((r) => [r.debit?.accountName ?? null, r.credit?.accountName ?? null])).toEqual([['未収金', '食費']])
    expect(preview?.rows[0].credit?.partner).toBe('')
  })

  it('互いの立替が完全に打ち消し合うと、行は空で nothingToRecord になる(計画Issue #356)', () => {
    const byHanako = { ...ENTRY, id: 2, householdMemberId: 2 }
    const hanakoFood = { entry: byHanako, line: { ...line(20, FOOD, 'debit', 2400), householdMemberId: 2 } }
    const preview = buildSplitPreview({ ...common, selectedLines: [food, hanakoFood], participants: [member, self] })
    expect(preview).toEqual({ rows: [], debitTotal: 0, creditTotal: 0, nothingToRecord: true })
  })

  it('計算できない入力(行を選んでいない・負担額が0)のときはnullを返す', () => {
    expect(buildSplitPreview({ ...common, selectedLines: [], participants: [member, self] })).toBeNull()
    expect(buildSplitPreview({ ...common, selectedLines: [food], participants: [{ ...member, ratioInput: '0' }, { ...self, ratioInput: '100' }] })).toBeNull()
  })
})
