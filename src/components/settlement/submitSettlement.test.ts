/**
 * submitSettlement(精算タブの「精算完了」「未精算として残す」「精算の仕訳を起票」の書き込み処理、
 * 計画Issue #153)のユニットテスト。旧精算画面(SettlementScreen)のhandleAssignSelected・
 * handleManualCreateを切り出したもの(計画Issue #341で、仕訳の起票は、入力フォームで組み立てた入力をそのまま保存する形にした)。選んだ仕訳の対象行へバッチのタグを付けること、
 * 差額を雑収入・雑損失に計上して残高を0にすること、仕訳を新規起票してバッチに紐づけること、
 * いずれも既存のタグ付き仕訳と同じ関連仕訳グループへ合流することを、偽のRepositoryで検証する。
 * 精算の行・相手科目の行には世帯メンバーが必ず入る(計画Issue #169)。外部依存なし。
 */
import { describe, expect, it, vi } from 'vitest'
import type { CreateJournalEntryInput, JournalEntry, UpdateJournalEntryInput } from '../../domain/journal/JournalEntry'
import { createLineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import { createSettlementEntryFromInput, tagCandidatesToBatch, type SettlementRepositories } from './submitSettlement'

const ADVANCE = 10
const PAYABLE = 20
const GAIN = 91
const LOSS = 92
const BANK = 50

function fakeRepos() {
  const updated: { id: number; input: UpdateJournalEntryInput }[] = []
  const created: CreateJournalEntryInput[] = []
  const repos = {
    journalEntryRepository: {
      update: vi.fn(async (id: number, input: UpdateJournalEntryInput) => {
        updated.push({ id, input })
        return { id } as JournalEntry
      }),
      create: vi.fn(async (input: CreateJournalEntryInput) => {
        created.push(input)
        return { id: 900 + created.length } as JournalEntry
      }),
    },
    journalEntryLinkGroupRepository: { joinOrCreateGroups: vi.fn(async () => {}) },
  } satisfies SettlementRepositories
  return { repos, updated, created }
}

function candidate(entryId: number, lineId: number, amount: number) {
  const entry = {
    id: entryId,
    entryDate: '2026-10-05',
    memo: '妻から振込',
    lines: [
      { id: lineId, accountId: BANK, side: 'debit', amount, settlementBatchId: null },
      { id: lineId + 1, accountId: ADVANCE, side: 'credit', amount, settlementBatchId: null },
    ],
  } as unknown as JournalEntry
  return { entry, lineId: lineId + 1, amount }
}

const base = {
  batchId: 1,
  taggedEntryIds: [100],
  today: '2026-10-31',
  entryHouseholdMemberId: 1,
  resolveLineHouseholdMemberId: createLineHouseholdMemberResolver([], 1),
  adjustmentAccountIds: { gain: GAIN, loss: LOSS },
}

describe('tagCandidatesToBatch', () => {
  it('科目を変えて選んだ行(convert)は、科目を精算バッチの一時勘定に変え、取引先を外して、バッチのタグを付ける(計画Issue #342)', async () => {
    const { repos, updated } = fakeRepos()
    const picked = candidate(1, 11, 6000)
    picked.entry.lines[0] = { ...picked.entry.lines[0], counterpartyId: 7 } as never

    await tagCandidatesToBatch({
      ...base,
      direction: 'payable',
      accountId: PAYABLE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [{ entry: picked.entry, lineId: 11, amount: 6000, convert: true }],
      diff: 0,
      buildAdjustment: false,
      repositories: repos,
    })

    const converted = updated[0].input.lines?.find((l) => l.id === 11)
    expect(converted).toMatchObject({ accountId: PAYABLE, counterpartyId: null, settlementBatchId: 1 })
    // 同じ仕訳のほかの行は変えない
    expect(updated[0].input.lines?.find((l) => l.id === 12)).toMatchObject({ accountId: ADVANCE, settlementBatchId: null })
  })

  it('同じ仕訳の2つの行を選んだときは、仕訳を1回だけ更新し、2つ目の更新で1つ目が巻き戻らない(計画Issue #342)', async () => {
    const { repos, updated } = fakeRepos()
    const one = candidate(1, 11, 100)
    const entry = one.entry

    await tagCandidatesToBatch({
      ...base,
      direction: 'payable',
      accountId: PAYABLE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [
        { entry, lineId: 11, amount: 100, convert: true },
        { entry, lineId: 12, amount: 100 },
      ],
      diff: 0,
      buildAdjustment: false,
      repositories: repos,
    })

    expect(updated).toHaveLength(1)
    expect(updated[0].input.lines?.map((l) => [l.id, l.settlementBatchId])).toEqual([
      [11, 1],
      [12, 1],
    ])
    expect(repos.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([100], [1])
  })

  it('選んだ仕訳の対象行にバッチのタグを付け、既存のタグ付き仕訳と同じグループへ合流する', async () => {
    const { repos, updated } = fakeRepos()

    await tagCandidatesToBatch({
      ...base,
      direction: 'advance',
      accountId: ADVANCE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [candidate(1, 11, 6000)],
      diff: 0,
      buildAdjustment: false,
      repositories: repos,
    })

    const tagged = updated[0].input.lines?.find((l) => l.id === 12)
    expect(tagged?.settlementBatchId).toBe(1)
    expect(repos.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([100], [1])
  })

  it('差額があって調整を選ぶと、立替金は多く受け取った分を雑収入に計上する調整仕訳の入力を返す。仕訳はここでは作らない(クローズの1本にまとめる、計画Issue #362)', async () => {
    const { repos, created } = fakeRepos()

    const result = await tagCandidatesToBatch({
      ...base,
      direction: 'advance',
      accountId: ADVANCE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [candidate(1, 11, 6150)],
      diff: 150,
      buildAdjustment: true,
      repositories: repos,
    })

    expect(created).toEqual([])
    expect(result.adjustment?.lines.some((l) => l.accountId === GAIN && l.amount === 150)).toBe(true)
    // 関連仕訳グループへは、タグを付けた仕訳だけを合流させる(調整は、クローズの仕訳が合流する)
    expect(repos.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([100], [1])
  })

  it('差額が0なら調整仕訳の入力はnullで返す', async () => {
    const { repos } = fakeRepos()
    const params = {
      ...base,
      direction: 'advance' as const,
      accountId: ADVANCE,
      target: { kind: 'householdMember' as const, householdMemberId: 2 },
      candidates: [candidate(1, 11, 6150)],
      buildAdjustment: true,
      repositories: repos,
    }

    expect((await tagCandidatesToBatch({ ...params, diff: 150 })).adjustment).not.toBeNull()
    expect(await tagCandidatesToBatch({ ...params, diff: 0 })).toEqual({ adjustment: null })
  })

  it('未払金は多く払った分(過払い)を雑損失に計上する調整仕訳の入力を返す', async () => {
    const { repos } = fakeRepos()

    const result = await tagCandidatesToBatch({
      ...base,
      direction: 'payable',
      accountId: PAYABLE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [candidate(1, 11, 6150)],
      diff: 150,
      buildAdjustment: true,
      repositories: repos,
    })

    expect(result.adjustment?.lines.some((l) => l.accountId === LOSS && l.amount === 150)).toBe(true)
  })

  it('調整を選ばなければ、差額があっても調整仕訳の入力は返さない(未精算として残す)', async () => {
    const { repos, created } = fakeRepos()

    const result = await tagCandidatesToBatch({
      ...base,
      direction: 'advance',
      accountId: ADVANCE,
      target: { kind: 'householdMember', householdMemberId: 2 },
      candidates: [candidate(1, 11, 5000)],
      diff: -1000,
      buildAdjustment: false,
      repositories: repos,
    })

    expect(created).toEqual([])
    expect(result.adjustment).toBeNull()
  })
})

describe('createSettlementEntryFromInput', () => {
  const input: CreateJournalEntryInput = {
    entryDate: '2026-10-20',
    memo: '10月分 割勘 精算',
    comment: 'メモ',
    householdMemberId: 1,
    lines: [
      { accountId: BANK, side: 'debit', amount: 6000, householdMemberId: 1, projectId: 3, counterpartyId: null },
      { accountId: ADVANCE, side: 'credit', amount: 6000, householdMemberId: 2, projectId: null, counterpartyId: null, settlementBatchId: 1 },
    ],
  }

  it('渡された仕訳の入力(摘要・コメント・複数行・タグを含む)をそのまま起票する', async () => {
    const { repos, created } = fakeRepos()

    await createSettlementEntryFromInput({ taggedEntryIds: [100], input, repositories: repos })

    expect(created).toEqual([input])
  })

  it('起票した仕訳を、バッチの既存の仕訳と同じ関連仕訳グループへ合流させる', async () => {
    const { repos } = fakeRepos()

    await createSettlementEntryFromInput({ taggedEntryIds: [100], input, repositories: repos })

    expect(repos.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalledWith([100], [901])
  })

  it('起票した仕訳を返す', async () => {
    const { repos } = fakeRepos()

    const result = await createSettlementEntryFromInput({ taggedEntryIds: [], input, repositories: repos })

    expect(result.id).toBe(901)
  })
})
