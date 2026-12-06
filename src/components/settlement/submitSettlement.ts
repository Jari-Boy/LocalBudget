import type { CreateJournalEntryInput, JournalEntry, UpdateJournalEntryInput } from '../../domain/journal/JournalEntry'
import type { LineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import type { SettlementDirection } from '../../domain/settlement-batch/summarizeSettlementBatch'
import type { SettlementTarget } from '../../domain/settlement-batch/SettlementTarget'
import type { UnassignedAdvanceEntryCandidate } from '../../domain/settlement/findUnassignedAdvanceEntriesForTarget'
import { buildJournalEntryUpdateWithAssignedSettlementBatchLines } from '../../domain/settlement/buildJournalEntryUpdateWithAssignedSettlementBatch'
import { buildSettlementJournalEntryInput } from '../../domain/settlement/buildSettlementJournalEntryInput'
import { resolveSettlementAdjustment } from '../../domain/settlement/resolveSettlementAdjustment'

export interface SettlementRepositories {
  journalEntryRepository: {
    update(id: number, input: UpdateJournalEntryInput): JournalEntry | Promise<JournalEntry>
    create(input: CreateJournalEntryInput): JournalEntry | Promise<JournalEntry>
  }
  journalEntryLinkGroupRepository: {
    joinOrCreateGroups(anchorEntryIds: readonly number[], newEntryIds: readonly number[]): void | Promise<void>
  }
}

interface CommonParams {
  batchId: number
  /** バッチに既にタグ付けされている仕訳のid(関連仕訳グループへ合流する起点) */
  taggedEntryIds: readonly number[]
  direction: SettlementDirection
  /** 立替金または未払金の科目id */
  accountId: number
  target: SettlementTarget
  /** 仕訳の起票者 */
  entryHouseholdMemberId: number
  /** 明細行の世帯メンバーの決め方(科目の既定メンバー > 指定 > 起票者、計画Issue #169) */
  resolveLineHouseholdMemberId: LineHouseholdMemberResolver
  repositories: SettlementRepositories
  /**
   * 残高が負(相手へ返す向きの割勘、計画Issue #271。立替金が貸方残・未払金が借方残)のときtrue。精算の仕訳・調整仕訳の
   * 一時勘定の向きを、通常とは逆(立替金は借方・未払金は貸方)にする。残高が負の一時勘定は、反対の区分の科目と同じ向きで精算する
   */
  reversed?: boolean
}

/** 精算の仕訳で使う、一時勘定の向きを決める区分。残高が負(reversed)のときは反対の区分として扱う */
const categoryOf = (direction: SettlementDirection, reversed = false) => {
  const category = direction === 'advance' ? 'asset' : 'liability'
  if (!reversed) return category
  return category === 'asset' ? 'liability' : 'asset'
}

/** 紐づける行。convertがtrueなら、その行の科目を選んだ残高の科目(accountId)に変えて紐づける(計画Issue #342) */
export type TagCandidate = UnassignedAdvanceEntryCandidate & { convert?: boolean }

export interface TagCandidatesParams extends CommonParams {
  candidates: readonly TagCandidate[]
  /** 選んだ仕訳の合計 − 方向の残高 */
  diff: number
  /** trueなら差額を雑収入・雑損失に計上してバッチの残高を0にする。falseならタグを付けるだけ */
  createAdjustment: boolean
  adjustmentAccountIds: { gain: number; loss: number }
  /** 調整仕訳の取引日(YYYY-MM-DD) */
  today: string
}

/**
 * 選んだ未割当の仕訳の対象行にバッチのタグを付ける(新規の仕訳は作らない)。createAdjustmentなら、
 * 差額を雑収入・雑損失へ計上する調整仕訳も追加する(向きはresolveSettlementAdjustmentが決める)。
 * タグを付けた仕訳と調整仕訳は、バッチの既存の仕訳と同じ関連仕訳グループへ合流させる。
 * 旧精算画面のhandleAssignSelectedを画面から切り出したもの(計画Issue #153、docs/domain/settlement.md 1.9)。
 * 同じ仕訳の行は1回の更新にまとめる(計画Issue #342。1行ずつ更新すると、古い仕訳の内容で前の割り当てが巻き戻るため)。
 */
export async function tagCandidatesToBatch(params: TagCandidatesParams): Promise<void> {
  const { repositories, batchId, candidates } = params
  const newEntryIds: number[] = []
  const byEntry = new Map<number, { entry: TagCandidate['entry']; items: TagCandidate[] }>()
  for (const candidate of candidates) {
    const group = byEntry.get(candidate.entry.id)
    if (group === undefined) byEntry.set(candidate.entry.id, { entry: candidate.entry, items: [candidate] })
    else group.items.push(candidate)
  }
  for (const { entry, items } of byEntry.values()) {
    await repositories.journalEntryRepository.update(
      entry.id,
      buildJournalEntryUpdateWithAssignedSettlementBatchLines(
        entry,
        batchId,
        items.map((c) => ({ lineId: c.lineId, convertToAccountId: c.convert === true ? params.accountId : undefined })),
      ),
    )
    newEntryIds.push(entry.id)
  }

  if (params.createAdjustment && params.diff !== 0) {
    const adjustment = resolveSettlementAdjustment(params.diff, categoryOf(params.direction, params.reversed))
    const created = await repositories.journalEntryRepository.create(
      buildSettlementJournalEntryInput({
        settlementBatchId: batchId,
        settlementAccountId: params.accountId,
        settlementAccountCategory: adjustment.effectiveCategory,
        counterAccountId: adjustment.isGain ? params.adjustmentAccountIds.gain : params.adjustmentAccountIds.loss,
        amount: adjustment.amount,
        settlementHouseholdMemberId: params.target.householdMemberId,
        entryHouseholdMemberId: params.entryHouseholdMemberId,
        entryDate: params.today,
        resolveLineHouseholdMemberId: params.resolveLineHouseholdMemberId,
      }),
    )
    newEntryIds.push(created.id)
  }

  if (newEntryIds.length > 0) {
    await repositories.journalEntryLinkGroupRepository.joinOrCreateGroups(params.taggedEntryIds, newEntryIds)
  }
}

export interface CreateSettlementEntryParams extends CommonParams {
  /** 口座など、実際の入出金があった相手科目 */
  counterAccountId: number
  amount: number
  entryDate: string
  memo: string | null
}

/**
 * 精算の仕訳を新規に起票してバッチに紐づける(現金でのやり取りなど、候補の仕訳が無い場合。計画Issue #153で
 * 候補の有無によらず常に起票できるようにした)。バッチの既存の仕訳と同じ関連仕訳グループへ合流させる。
 */
export async function createSettlementEntry(params: CreateSettlementEntryParams): Promise<JournalEntry> {
  const created = await params.repositories.journalEntryRepository.create(
    buildSettlementJournalEntryInput({
      settlementBatchId: params.batchId,
      settlementAccountId: params.accountId,
      settlementAccountCategory: categoryOf(params.direction, params.reversed),
      counterAccountId: params.counterAccountId,
      amount: params.amount,
      settlementHouseholdMemberId: params.target.householdMemberId,
      entryHouseholdMemberId: params.entryHouseholdMemberId,
      entryDate: params.entryDate,
      memo: params.memo,
      resolveLineHouseholdMemberId: params.resolveLineHouseholdMemberId,
    }),
  )
  await params.repositories.journalEntryLinkGroupRepository.joinOrCreateGroups(params.taggedEntryIds, [created.id])
  return created
}
