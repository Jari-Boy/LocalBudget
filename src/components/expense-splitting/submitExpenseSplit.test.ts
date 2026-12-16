/**
 * submitExpenseSplit(割勘タブの「割勘を記録」で行う起票処理、計画Issue #153。計画Issue #271で選んだ明細行単位にした)の
 * ユニットテスト。分担相手ごとに割勘仕訳を1件ずつ作ること、選んだ行の元の行idを仕訳に持たせること、
 * 精算バッチを(立替者, 相手)の組ごとに作る/同じ案件・同じ組の既存のバッチを既定で使うこと・組ごとに選んだ既存のバッチを使うこと
 * (計画Issue #340。案件は選んだ精算バッチのグループ、バッチ名は「案件 | 世帯メンバー × 相手」、摘要は任意で空なら案件名)、元の仕訳と同じ関連仕訳グループへの合流、借方・貸方の行を一緒に選んだときの
 * 純額の按分、金額指定の配分、入力が足りないときに何も書き込まずエラーを返すことを、偽のRepositoryで検証する。外部依存なし。
 */
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { CreateJournalEntryInput, JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import type { CreateSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { submitExpenseSplit, type SubmitExpenseSplitRepositories } from './submitExpenseSplit'

const FOOD = 1
const CASH = 2
const ADVANCE_ASSET = 3
const ADVANCE_LIABILITY = 4
const INCOME = 5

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
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  }
}

const ACCOUNTS = [
  account(FOOD, 'expense'),
  account(INCOME, 'revenue'),
  account(CASH, 'asset'),
  account(ADVANCE_ASSET, 'asset', true),
  account(ADVANCE_LIABILITY, 'liability', true),
]

function line(accountId: number, side: 'debit' | 'credit', amount: number, id: number): JournalLine {
  return {
    id,
    journalEntryId: 100,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '2026-07-01T00:00:00.000Z',
  }
}

function entryOf(id: number, lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate: '2026-10-01',
    memo: 'ランチ',
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    lines,
  }
}

/** 食費(借方)と現金(貸方)の2行の仕訳。行idは 食費=id*10、現金=id*10+1 */
function original(id: number, amount: number): JournalEntry {
  return entryOf(id, [line(FOOD, 'debit', amount, id * 10), line(CASH, 'credit', amount, id * 10 + 1)])
}

/** 借方の食費(amount)と、貸方の収益(refund。返金など)を持つ仕訳。行idは 食費=id*10、現金=id*10+1、収益=id*10+2 */
function withRefund(id: number, amount: number, refund: number): JournalEntry {
  return entryOf(id, [
    line(FOOD, 'debit', amount, id * 10),
    line(CASH, 'credit', amount - refund, id * 10 + 1),
    line(INCOME, 'credit', refund, id * 10 + 2),
  ])
}

/** 仕訳の n 番目(0始まり)の行を、割勘する行として選ぶ */
function pick(entry: JournalEntry, ...indexes: number[]) {
  return indexes.map((i) => ({ entry, line: entry.lines[i] }))
}

function fakeRepos() {
  let nextEntryId = 500
  let nextBatchId = 77
  const created: CreateJournalEntryInput[] = []
  const repos = {
    settlementBatchRepository: {
      create: vi.fn(async (input: CreateSettlementBatchInput) => ({
        id: nextBatchId++,
        name: input.name,
        type: 'expense_splitting' as const,
        householdMemberId: input.householdMemberId,
        otherHouseholdMemberId: input.partner.kind === 'householdMember' ? input.partner.id : null,
        counterpartyId: input.partner.kind === 'counterparty' ? input.partner.id : null,
        isActive: true,
        settlementBatchGroupId: input.settlementBatchGroupId ?? null,
        sortOrder: 0,
        createdAt: '',
        updatedAt: '',
      })),
    },

    journalEntryRepository: {
      create: vi.fn(async (input: CreateJournalEntryInput) => {
        created.push(input)
        return { id: nextEntryId++ } as JournalEntry
      }),
    },
    journalEntryLinkGroupRepository: { linkAllAnchors: vi.fn(async () => {}) },
  } satisfies SubmitExpenseSplitRepositories
  return { repos, created }
}

const base = {
  accounts: ACCOUNTS,
  allocationMode: 'ratio' as const,
  memo: 'ランチの割勘',
  today: '2026-10-31',
  settlementBatches: [] as SettlementBatch[],
  caseGroup: { id: 300, name: 'ランチの割勘' } as { id: number; name: string } | null,
  memberName: (id: number) => `メンバー${id}`,
  counterpartyName: (id: number) => `取引先${id}`,
}

function existingBatch(overrides: Partial<SettlementBatch>): SettlementBatch {
  return {
    id: 5,
    name: 'ランチの割勘 | メンバー1 × メンバー2',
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
  }
}


/** 世帯メンバー2の行(相手) */
const memberRow = (ratio: string, amount = '') => ({
  key: 1,
  kind: 'householdMember' as const,
  targetId: 2,
  ratioInput: ratio,
  amountInput: amount,
})

/** 世帯メンバー1(立替者本人)の行。負担する人には、立て替えた本人も入れる(計画Issue #271) */
const selfRow = (ratio: string, amount = '') => ({
  key: 99,
  kind: 'householdMember' as const,
  targetId: 1,
  ratioInput: ratio,
  amountInput: amount,
})

const SPLIT_50 = [memberRow('50'), selfRow('50')]

describe('submitExpenseSplit', () => {
  it('世帯メンバー1人(50%)の割勘を1件の仕訳にし、元の行idを持たせ、選んだ案件の中に(立替者, 相手)のバッチを作って元の仕訳と同じグループに合流する', async () => {
    const { repos, created } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(result).toEqual({ ok: true, createdEntries: [{ id: 500 }] })
    expect(repos.settlementBatchRepository.create).toHaveBeenCalledWith({
      name: 'ランチの割勘 | メンバー1 × メンバー2',
      type: 'expense_splitting',
      householdMemberId: 1,
      partner: { kind: 'householdMember', id: 2 },
      settlementBatchGroupId: 300,
    })
    expect(created).toHaveLength(1)
    expect(created[0].expenseSplitSourceLineIds).toEqual([10])
    const settlementLines = created[0].lines.filter(
      (l) => l.accountId === ADVANCE_ASSET || l.accountId === ADVANCE_LIABILITY,
    )
    expect(settlementLines.every((l) => l.settlementBatchId === 77 && l.amount === 500)).toBe(true)
    expect(repos.journalEntryLinkGroupRepository.linkAllAnchors).toHaveBeenCalledWith([1], [500], { originEntryId: 500 })
  })

  it('選ばなかった行(同じ仕訳の別の費用の行)は割勘の対象にしない', async () => {
    const { repos, created } = fakeRepos()
    const e = entryOf(1, [line(FOOD, 'debit', 600, 10), line(FOOD, 'debit', 400, 12), line(CASH, 'credit', 1000, 11)])

    await submitExpenseSplit({ ...base, selectedLines: pick(e, 1), participants: SPLIT_50, repositories: repos })

    expect(created[0].expenseSplitSourceLineIds).toEqual([12])
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)?.amount).toBe(200)
  })

  it('分担相手が2人でも、仕訳は1件(割勘1回につき1件)で、元の行idは重複なく持つ', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [
        { key: 1, kind: 'householdMember', targetId: 2, ratioInput: '30', amountInput: '' },
        { key: 2, kind: 'counterparty', targetId: 9, ratioInput: '20', amountInput: '' },
        selfRow('50'),
      ],
      repositories: repos,
    })

    expect(created).toHaveLength(1)
    expect(created[0].expenseSplitSourceLineIds).toEqual([10])
  })

  it('分担相手が2人なら、相手ごとに別の精算バッチを作り、1件の仕訳の中で、精算バッチの行はそれぞれのバッチを持つ', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [
        { key: 1, kind: 'householdMember', targetId: 2, ratioInput: '30', amountInput: '' },
        { key: 2, kind: 'counterparty', targetId: 9, ratioInput: '20', amountInput: '' },
        selfRow('50'),
      ],
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).toHaveBeenCalledTimes(2)
    const batchIdsOf = (entry: CreateJournalEntryInput) =>
      [...new Set(entry.lines.filter((l) => l.settlementBatchId != null).map((l) => l.settlementBatchId))]
    expect(created).toHaveLength(1)
    expect(batchIdsOf(created[0])).toEqual([77, 78])
  })

  it('世帯外の相手の割勘では、バッチの組は(立替者, その取引先)になる', async () => {
    const { repos } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [{ key: 1, kind: 'counterparty', targetId: 9, ratioInput: '50', amountInput: '' }, selfRow('50')],
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'ランチの割勘 | メンバー1 × 取引先9', householdMemberId: 1, partner: { kind: 'counterparty', id: 9 } }),
    )
  })

  it('選んだ案件に、同じ組のバッチが既にあれば、既定で新規に作らずそのバッチを使う', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      settlementBatches: [existingBatch({})],
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)?.settlementBatchId).toBe(5)
  })

  it('世帯メンバー2人の組は順序なしで、立替者と相手が逆の既存のバッチも同じ組として再利用する', async () => {
    const { repos } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      // 保存は小さいID順(1, 2)。立替者がメンバー2、相手がメンバー1の割勘でも、同じ組
      settlementBatches: [existingBatch({ householdMemberId: 1, otherHouseholdMemberId: 2 })],
      selectedLines: [{ entry: { ...original(1, 1000), householdMemberId: 2 }, line: { ...line(FOOD, 'debit', 1000, 10), householdMemberId: 2 } }],
      participants: [
        { key: 1, kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
        { key: 99, kind: 'householdMember', targetId: 2, ratioInput: '50', amountInput: '' },
      ],
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
  })

  it('同じ組でも、クローズ済みのバッチ・別の案件のバッチは、既定では使わない', async () => {
    const { repos } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      settlementBatches: [
        existingBatch({ id: 5, isActive: false }),
        existingBatch({ id: 6, settlementBatchGroupId: 301 }),
      ],
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).toHaveBeenCalledTimes(1)
  })

  it('立替者が違う行を一緒に選ぶと、立替者ごとに別のバッチになり、仕訳は1件のまま、立替金の行は立替者ごとに持つ', async () => {
    const { repos, created } = fakeRepos()
    const byMember3 = {
      ...entryOf(2, [{ ...line(FOOD, 'debit', 600, 20), householdMemberId: 3 }, line(CASH, 'credit', 600, 21)]),
      householdMemberId: 3,
    }

    await submitExpenseSplit({
      ...base,
      selectedLines: [...pick(original(1, 1000), 0), { entry: byMember3, line: byMember3.lines[0] }],
      participants: [{ key: 1, kind: 'counterparty', targetId: 9, ratioInput: '100', amountInput: '' }],
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).toHaveBeenCalledTimes(2)
    expect(repos.settlementBatchRepository.create).toHaveBeenCalledWith(expect.objectContaining({ householdMemberId: 1 }))
    expect(repos.settlementBatchRepository.create).toHaveBeenCalledWith(expect.objectContaining({ householdMemberId: 3 }))
    expect(created).toHaveLength(1)
    const advance = created[0].lines.filter((l) => l.accountId === ADVANCE_ASSET)
    expect(advance.map((l) => [l.householdMemberId, l.settlementBatchId])).toEqual([
      [1, 77],
      [3, 78],
    ])
  })

  it('世帯外の相手との割勘では、費用の行の取引先は相手(田中)ではなく元の行の取引先(支払先)のままにし、相手はバッチだけに持たせる', async () => {
    const { repos, created } = fakeRepos()
    const e = original(1, 1000)
    const fromStore = { ...e, lines: e.lines.map((l, i) => (i === 0 ? { ...l, counterpartyId: 33 } : l)) }

    await submitExpenseSplit({
      ...base,
      selectedLines: pick(fromStore, 0),
      participants: [{ key: 1, kind: 'counterparty', targetId: 9, ratioInput: '50', amountInput: '' }, selfRow('50')],
      repositories: repos,
    })

    const expense = created[0].lines.find((l) => l.accountId === FOOD)
    expect(expense?.counterpartyId).toBe(33)
    expect(created[0].lines.some((l) => l.counterpartyId === 9)).toBe(false)
  })

  it('借方の行と貸方の行(返金・収益)を一緒に選ぶと、貸方は逆向きで、立替金は純額になる', async () => {
    const { repos, created } = fakeRepos()
    const e = withRefund(1, 1000, 400)

    await submitExpenseSplit({ ...base, selectedLines: pick(e, 0, 2), participants: SPLIT_50, repositories: repos })

    expect(created[0].expenseSplitSourceLineIds).toEqual([10, 12])
    // 借方1000の半分500と、貸方400の半分200(逆向き)の差し引きで立替金は300
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)).toMatchObject({ side: 'debit', amount: 300 })
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_LIABILITY)).toMatchObject({ side: 'credit', amount: 300 })
  })

  it('貸方の行だけを選ぶと、相手へ返す向きになる(相手が未収金の借方、立替者が未払金の貸方。ペアの純額の債権・債務)', async () => {
    const { repos, created } = fakeRepos()
    const e = withRefund(1, 1000, 400)

    await submitExpenseSplit({ ...base, selectedLines: pick(e, 2), participants: SPLIT_50, repositories: repos })

    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)).toMatchObject({ householdMemberId: 2, side: 'debit', amount: 200 })
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_LIABILITY)).toMatchObject({ householdMemberId: 1, side: 'credit', amount: 200 })
  })

  it('同じ科目の行を何件選んでも、付け替えの行は科目ごとの純額の1組にまとまる(計画Issue #356)', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: [...pick(original(1, 1000), 0), ...pick(original(2, 600), 0), ...pick(original(3, 400), 0)],
      participants: SPLIT_50,
      repositories: repos,
    })

    const food = created[0].lines.filter((l) => l.accountId === FOOD)
    expect(food.map((l) => [l.householdMemberId, l.side, l.amount])).toEqual([
      [2, 'debit', 1000],
      [1, 'credit', 1000],
    ])
    expect(created[0].expenseSplitSourceLineIds).toEqual([10, 20, 30])
  })

  it('互いに立て替えた行を一緒に割ると、付け替えの行も立替金・未払金も差し引きの1組にまとまる(計画Issue #356)', async () => {
    const { repos, created } = fakeRepos()
    const byMember2 = {
      ...entryOf(2, [{ ...line(FOOD, 'debit', 400, 20), householdMemberId: 2 }, line(CASH, 'credit', 400, 21)]),
      householdMemberId: 2,
    }

    await submitExpenseSplit({
      ...base,
      selectedLines: [...pick(original(1, 1000), 0), { entry: byMember2, line: byMember2.lines[0] }],
      participants: SPLIT_50,
      repositories: repos,
    })

    // メンバー1の立替1000のうち相手(2)の負担500、メンバー2の立替400のうち相手(1)の負担200 → 差し引きで1→2へ300
    expect(repos.settlementBatchRepository.create).toHaveBeenCalledTimes(1)
    expect(created[0].lines.filter((l) => l.accountId === FOOD).map((l) => [l.householdMemberId, l.side, l.amount])).toEqual([
      [2, 'debit', 300],
      [1, 'credit', 300],
    ])
    expect(created[0].lines.filter((l) => l.settlementBatchId != null).map((l) => [l.accountId, l.householdMemberId, l.side, l.amount])).toEqual([
      [ADVANCE_ASSET, 1, 'debit', 300],
      [ADVANCE_LIABILITY, 2, 'credit', 300],
    ])
  })

  it('互いの立替が完全に打ち消し合うときは、何も書き込まず(精算バッチも作らず)エラーを返す(計画Issue #356)', async () => {
    const { repos, created } = fakeRepos()
    const byMember2 = {
      ...entryOf(2, [{ ...line(FOOD, 'debit', 1000, 20), householdMemberId: 2 }, line(CASH, 'credit', 1000, 21)]),
      householdMemberId: 2,
    }

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: [...pick(original(1, 1000), 0), { entry: byMember2, line: byMember2.lines[0] }],
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'nothingToRecord' })
    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(created).toHaveLength(0)
    expect(repos.journalEntryLinkGroupRepository.linkAllAnchors).not.toHaveBeenCalled()
  })

  it('起票者を指定すると仕訳の起票者になり、行の世帯メンバー(立替金・未払金は立替者と相手)は変わらない。省略すると先頭の立替者(計画Issue #356)', async () => {
    const withBookkeeper = fakeRepos()
    await submitExpenseSplit({
      ...base,
      bookkeeperMemberId: 2,
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: withBookkeeper.repos,
    })
    const byDefault = fakeRepos()
    await submitExpenseSplit({ ...base, selectedLines: pick(original(1, 1000), 0), participants: SPLIT_50, repositories: byDefault.repos })

    expect(withBookkeeper.created[0].householdMemberId).toBe(2)
    expect(byDefault.created[0].householdMemberId).toBe(1)
    expect(withBookkeeper.created[0].lines).toEqual(byDefault.created[0].lines)
  })

  it('金額指定の按分では、入力した金額を選んだ行へ純額に対する割合で配分する(複数の行でも使える)', async () => {
    const { repos, created } = fakeRepos()
    const e = withRefund(1, 1000, 400) // 純額 600

    await submitExpenseSplit({
      ...base,
      allocationMode: 'amount',
      selectedLines: pick(e, 0, 2),
      participants: [memberRow('', '300'), selfRow('', '300')],
      repositories: repos,
    })

    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)).toMatchObject({ side: 'debit', amount: 300 })
  })

  it('金額指定で純額が0の行の組み合わせは、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()
    const e = withRefund(1, 400, 400)

    const result = await submitExpenseSplit({
      ...base,
      allocationMode: 'amount',
      selectedLines: pick(e, 0, 2),
      participants: [memberRow('', '100')],
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'amountNetZero' })
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('割合の合計が100%でなければ、何も書き込まずエラーを返す(立て替えた本人の分も入れて100%にする)', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [memberRow('50'), selfRow('40')],
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'ratioTotalMismatch' })
    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('金額指定の合計が選んだ行の純額と合わないなら、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      allocationMode: 'amount',
      selectedLines: pick(original(1, 1000), 0),
      participants: [memberRow('', '1200')],
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'amountTotalMismatch' })
    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
  })

  it('費用・収益でない行(支払元の資産の行など)が混ざると、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 1),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'expenseAccountNotFound' })
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('摘要は任意。空(空白だけを含む)なら、割勘仕訳の摘要は案件名になる', async () => {
    const { repos, created } = fakeRepos()

    for (const memo of ['', '   ']) {
      const result = await submitExpenseSplit({
        ...base,
        memo,
        selectedLines: pick(original(1, 1000), 0),
        participants: SPLIT_50,
        repositories: repos,
      })
      expect(result.ok).toBe(true)
    }
    expect(created.map((c) => c.memo)).toEqual(['ランチの割勘', 'ランチの割勘'])
  })

  it('摘要を入れたときは、割勘仕訳の摘要になり、バッチの名前には使わない', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({ ...base, memo: '二次会', selectedLines: pick(original(1, 1000), 0), participants: SPLIT_50, repositories: repos })

    expect(created[0].memo).toBe('二次会')
    expect(repos.settlementBatchRepository.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'ランチの割勘 | メンバー1 × メンバー2' }))
  })

  it('案件が未選択なら、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      caseGroup: null,
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'caseRequired' })
    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('組ごとに選んだ既存のバッチ(selections)があれば、新規に作らずそのバッチを使う。別の案件のバッチでもよい', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      settlementBatches: [existingBatch({ id: 9, settlementBatchGroupId: 400 })],
      selections: { '1:2:': 9 },
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(created[0].lines.find((l) => l.accountId === ADVANCE_ASSET)?.settlementBatchId).toBe(9)
  })

  it('selections で「新規」を選んだ組は、同じ案件に既存のバッチがあっても新しく作る', async () => {
    const { repos } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      settlementBatches: [existingBatch({})],
      selections: { '1:2:': 'new' },
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(repos.settlementBatchRepository.create).toHaveBeenCalledTimes(1)
  })

  it('選んだバッチが、存在しない・クローズ済み・別の組なら、何も書き込まずエラーを返す', async () => {
    for (const bad of [[], [existingBatch({ id: 9, isActive: false })], [existingBatch({ id: 9, otherHouseholdMemberId: 3 })]]) {
      const { repos } = fakeRepos()

      const result = await submitExpenseSplit({
        ...base,
        settlementBatches: bad,
        selections: { '1:2:': 9 },
        selectedLines: pick(original(1, 1000), 0),
        participants: SPLIT_50,
        repositories: repos,
      })

      expect(result).toEqual({ ok: false, error: 'settlementBatchInvalid' })
      expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
    }
  })

  it('相手を選んでいない世帯外の行があると、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [{ key: 1, kind: 'counterparty', targetId: null, ratioInput: '50', amountInput: '' }],
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'counterpartyTargetRequired' })
    expect(repos.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('負担額がすべて0なら、何も書き込まずエラーを返す', async () => {
    const { repos } = fakeRepos()

    const result = await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: [memberRow('0'), selfRow('100')],
      repositories: repos,
    })

    expect(result).toEqual({ ok: false, error: 'noRecipient' })
    expect(repos.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('複数の仕訳の行をまとめて割勘すると、1件の仕訳にまとめ、すべての元の仕訳と同じグループに合流する', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: [...pick(original(1, 1000), 0), ...pick(original(2, 600), 0)],
      participants: SPLIT_50,
      repositories: repos,
    })

    expect(created).toHaveLength(1)
    expect(created[0].expenseSplitSourceLineIds).toEqual([10, 20])
    expect(repos.journalEntryLinkGroupRepository.linkAllAnchors).toHaveBeenCalledWith([1, 2], [500], { originEntryId: 500 })
    expect(repos.journalEntryLinkGroupRepository.linkAllAnchors).toHaveBeenCalledTimes(1)
  })
})

describe('submitExpenseSplit の入力スナップショット(計画Issue #410)', () => {
  it('割勘仕訳の作成に、画面の入力(選んだ行・分担・案件・摘要・起票者)のスナップショットを持たせる', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      selections: { '1:2:': 'new' },
      bookkeeperMemberId: 2,
      repositories: repos,
    })

    expect(created[0].expenseSplitSnapshot).toMatchObject({
      version: 1,
      sourceLineIds: [10],
      allocationMode: 'ratio',
      caseGroupId: 300,
      batchPicks: { '1:2:': 'new' },
      memo: 'ランチの割勘',
      bookkeeperMemberId: 2,
    })
    expect(created[0].expenseSplitSnapshot?.participants).toHaveLength(2)
  })

  it('既存のバッチを選んだときは、そのidを文字列で持つ', async () => {
    const { repos, created } = fakeRepos()

    await submitExpenseSplit({
      ...base,
      settlementBatches: [existingBatch({})],
      selectedLines: pick(original(1, 1000), 0),
      participants: SPLIT_50,
      selections: { '1:2:': 5 },
      repositories: repos,
    })

    expect(created[0].expenseSplitSnapshot?.batchPicks).toEqual({ '1:2:': '5' })
  })

  it('自分が立て替えた行だけを選んだときも、選んだ行はすべてスナップショットに残る(復元で選び直さずに済む)', async () => {
    const { repos, created } = fakeRepos()
    const e = entryOf(1, [line(FOOD, 'debit', 600, 10), line(FOOD, 'debit', 400, 12), line(CASH, 'credit', 1000, 11)])

    await submitExpenseSplit({ ...base, selectedLines: pick(e, 0, 1), participants: SPLIT_50, repositories: repos })

    expect(created[0].expenseSplitSnapshot?.sourceLineIds).toEqual([10, 12])
  })
})
