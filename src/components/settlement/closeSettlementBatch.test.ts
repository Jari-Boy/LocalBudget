/**
 * closeSettlementBatch / reopenSettlementBatch(精算バッチのクローズと再オープンの書き込み)のユニットテスト。
 * リポジトリは関数のモックで、書き込みの順序と内容を検証する。クローズは、同じ世帯メンバーの未収金と未払金の相殺・残りの残高の振替・
 * 選んだ行の差額の調整を、出どころが settlement_close の1本の仕訳にまとめて作り(計画Issue #362)、バッチに記録し、
 * 関連仕訳グループへ合流させたうえでクローズ済みにする。残高が0で相殺も調整も無ければ仕訳を作らずクローズ済みにする。
 * 再オープンは、記録した仕訳を削除してからバッチを有効に戻す(計画Issue #249)。外部依存なし。
 */
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalLine } from '../../domain/journal/JournalEntry'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { summarizeSettlementBatch } from '../../domain/settlement-batch/summarizeSettlementBatch'
import { closeSettlementBatch, reopenSettlementBatch } from './closeSettlementBatch'

const BATCH_ID = 7
const ADVANCE_ID = 10
const PAYABLE_ID = 20

const batch: SettlementBatch = {
  id: BATCH_ID,
  name: '2026 年末旅行',
  type: 'expense_splitting',
  householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null,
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
const advanceLine = (side: 'debit' | 'credit', amount: number): JournalLine => ({
  id: nextLineId++,
  journalEntryId: 1,
  projectId: null,
  householdMemberId: 1,
  counterpartyId: null,
  settlementBatchId: BATCH_ID,
  accountId: ADVANCE_ID,
  side,
  amount,
  createdAt: '',
})

function makeRepositories() {
  const calls: string[] = []
  let nextEntryId = 900
  return {
    calls,
    repositories: {
      journalEntryRepository: {
        create: vi.fn(async () => {
          calls.push('create')
          return { id: nextEntryId++ } as never
        }),
        delete: vi.fn(async () => {
          calls.push('delete')
        }),
      },
      journalEntryLinkGroupRepository: {
        joinOrCreateGroups: vi.fn(async () => {
          calls.push('join')
        }),
      },
      settlementBatchRepository: {
        deactivate: vi.fn(async () => {
          calls.push('deactivate')
          return {} as never
        }),
        activate: vi.fn(async () => {
          calls.push('activate')
          return {} as never
        }),
        recordCloseEntries: vi.fn(async () => {
          calls.push('record')
        }),
        findCloseEntryIds: vi.fn(async () => [900, 901]),
      },
    },
  }
}

const closeParams = (lines: JournalLine[], repositories: ReturnType<typeof makeRepositories>['repositories']) => ({
  summary: summarizeSettlementBatch(batch, lines, accounts),
  accounts,
  taggedEntryIds: [1],
  gainAccountId: 40,
  lossAccountId: 41,
  entryDate: '2026-11-23',
  repositories,
})

describe('closeSettlementBatch', () => {
  it('残高が残っているときは、振替仕訳を作り、バッチに記録し、関連仕訳グループへ合流させてから、クローズ済みにする', async () => {
    const { calls, repositories } = makeRepositories()

    const result = await closeSettlementBatch(closeParams([advanceLine('debit', 6000)], repositories))

    expect(result.createdEntryIds).toEqual([900])
    expect(calls).toEqual(['create', 'record', 'join', 'deactivate'])
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(BATCH_ID, [900])
    expect(repositories.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([1], [900])
  })

  it('作る仕訳は、残りの残高を雑損失へ振り替える内容で、摘要にバッチ名を含める', async () => {
    const { repositories } = makeRepositories()

    await closeSettlementBatch(closeParams([advanceLine('debit', 6000)], repositories))

    expect(repositories.journalEntryRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        entryDate: '2026-11-23',
        sourceType: 'settlement_close',
        memo: expect.stringContaining('2026 年末旅行'),
        lines: [
          expect.objectContaining({ accountId: 41, side: 'debit', amount: 6000 }),
          expect.objectContaining({ accountId: ADVANCE_ID, side: 'credit', amount: 6000, settlementBatchId: BATCH_ID }),
        ],
      }),
    )
  })

  it('残高が0のときは、仕訳を作らず、クローズ済みにするだけ', async () => {
    const { calls, repositories } = makeRepositories()

    const result = await closeSettlementBatch(closeParams([advanceLine('debit', 100), advanceLine('credit', 100)], repositories))

    expect(result.createdEntryIds).toEqual([])
    expect(calls).toEqual(['deactivate'])
  })
})

describe('closeSettlementBatch: 相殺・振替を出どころ settlement_close の1本の仕訳にまとめる(計画Issue #362)', () => {
  const payableLine = (side: 'debit' | 'credit', amount: number): JournalLine => ({ ...advanceLine(side, amount), accountId: PAYABLE_ID })
  type CreatedInput = {
    memo: string
    householdMemberId: number
    sourceType: string
    lines: { accountId: number; side: string; amount: number; householdMemberId: number }[]
  }
  const createdOf = (repositories: ReturnType<typeof makeRepositories>['repositories']) =>
    (repositories.journalEntryRepository.create.mock.calls as unknown as [CreatedInput][]).map(([input]) => input)

  it('相殺と純額の振替は、1本の仕訳(相殺の行が先、振替の行があと)にまとめ、出どころは settlement_close・起票者はバッチの世帯メンバーにする', async () => {
    const { calls, repositories } = makeRepositories()

    const result = await closeSettlementBatch(
      closeParams([advanceLine('debit', 6000), payableLine('credit', 2000)], repositories),
    )

    expect(result.createdEntryIds).toEqual([900])
    expect(calls).toEqual(['create', 'record', 'join', 'deactivate'])
    const [input] = createdOf(repositories)
    expect(input).toMatchObject({ sourceType: 'settlement_close', householdMemberId: 1, memo: expect.stringContaining('2026 年末旅行') })
    expect(input.lines.map((l) => `${l.accountId}:${l.side}:${l.amount}`)).toEqual([
      // 相殺(未払金を借方、未収金を貸方に2000)
      `${PAYABLE_ID}:debit:2000`,
      `${ADVANCE_ID}:credit:2000`,
      // 純額4000(未収金の放棄)を雑損失へ振り替える
      '41:debit:4000',
      `${ADVANCE_ID}:credit:4000`,
    ])
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(BATCH_ID, [900])
    expect(repositories.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([1], [900])
  })

  it('夫・妻の相殺と振替も、1本の仕訳に世帯メンバーごとの行としてまとめる', async () => {
    const { repositories } = makeRepositories()
    const lines = [
      advanceLine('debit', 6000),
      payableLine('credit', 2000),
      { ...advanceLine('debit', 2000), householdMemberId: 2 },
      { ...payableLine('credit', 6000), householdMemberId: 2 },
    ]

    await closeSettlementBatch(closeParams(lines, repositories))

    const created = createdOf(repositories)
    expect(created).toHaveLength(1)
    // 相殺の4行(夫2・妻2) + 振替の4行(夫の未収金4000・妻の未払金4000)
    expect(created[0].lines).toHaveLength(8)
    expect(created[0].lines.filter((l) => l.householdMemberId === 2).length).toBe(4)
  })

  it('純額が0のとき(同額の未収金と未払金)は、相殺の行だけの1本の仕訳を作り、雑損失・雑収入への振替の行は作らない', async () => {
    const { calls, repositories } = makeRepositories()

    const result = await closeSettlementBatch(
      closeParams([advanceLine('debit', 2000), payableLine('credit', 2000)], repositories),
    )

    expect(result.createdEntryIds).toEqual([900])
    expect(calls).toEqual(['create', 'record', 'join', 'deactivate'])
    expect(createdOf(repositories)[0].lines).toHaveLength(2)
  })

  it('世帯メンバーが違う未収金と未払金は相殺せず、振替の行だけを1本の仕訳に並べる', async () => {
    const { repositories } = makeRepositories()
    const wifePayable = { ...payableLine('credit', 6000), householdMemberId: 2 }

    await closeSettlementBatch(closeParams([advanceLine('debit', 6000), wifePayable], repositories))

    const created = createdOf(repositories)
    expect(created).toHaveLength(1)
    expect(created[0].lines).toHaveLength(4)
    expect(created[0].lines.some((l) => l.accountId === PAYABLE_ID && l.side === 'debit' && l.amount === 6000)).toBe(true)
  })
})

describe('closeSettlementBatch: 精算完了で、選んだ行の差額の調整も同じ1本の仕訳にまとめる(計画Issue #359・#362)', () => {
  /** 選んだ行の差額150(多く受け取った分)を雑収入へ計上する調整仕訳の入力(tagCandidatesToBatchが返す形) */
  const adjustmentInput = {
    entryDate: '2026-11-23',
    memo: null,
    householdMemberId: 2,
    lines: [
      { accountId: ADVANCE_ID, side: 'debit' as const, amount: 150, householdMemberId: 1, settlementBatchId: BATCH_ID },
      { accountId: 40, side: 'credit' as const, amount: 150, householdMemberId: 1 },
    ],
  }

  it('調整仕訳の行は、1本の仕訳の先頭に入る。残高が0でも、その1本を作ってクローズ済みにする', async () => {
    const { calls, repositories } = makeRepositories()

    const result = await closeSettlementBatch({
      ...closeParams([advanceLine('debit', 100), advanceLine('credit', 100)], repositories),
      adjustmentInput,
    })

    expect(result.createdEntryIds).toEqual([900])
    expect(calls).toEqual(['create', 'record', 'join', 'deactivate'])
    const [[input]] = repositories.journalEntryRepository.create.mock.calls as unknown as [[{ sourceType: string; lines: { accountId: number }[] }]]
    expect(input.sourceType).toBe('settlement_close')
    expect(input.lines.map((l) => l.accountId)).toEqual([ADVANCE_ID, 40])
  })

  it('調整・相殺・振替は1本の仕訳にまとめ、記録も関連仕訳グループへの合流も、その1件だけ', async () => {
    const { repositories } = makeRepositories()

    await closeSettlementBatch({ ...closeParams([advanceLine('debit', 6000)], repositories), adjustmentInput })

    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    const [[input]] = repositories.journalEntryRepository.create.mock.calls as unknown as [[{ lines: unknown[] }]]
    expect(input.lines).toHaveLength(4)
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledTimes(1)
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(BATCH_ID, [900])
    expect(repositories.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([1], [900])
  })
})

describe('reopenSettlementBatch', () => {
  it('記録した振替仕訳をすべて削除してから、バッチを有効に戻す', async () => {
    const { calls, repositories } = makeRepositories()

    await reopenSettlementBatch({ batchId: BATCH_ID, repositories })

    expect(repositories.journalEntryRepository.delete).toHaveBeenCalledWith(900)
    expect(repositories.journalEntryRepository.delete).toHaveBeenCalledWith(901)
    expect(calls).toEqual(['delete', 'delete', 'activate'])
  })

  it('記録した振替仕訳が無い(残高0でクローズした)ときは、バッチを有効に戻すだけ', async () => {
    const { calls, repositories } = makeRepositories()
    repositories.settlementBatchRepository.findCloseEntryIds.mockResolvedValueOnce([])

    await reopenSettlementBatch({ batchId: BATCH_ID, repositories })

    expect(calls).toEqual(['activate'])
  })
})
