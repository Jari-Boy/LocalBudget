import type { Account } from '../../domain/account/Account'
import type { CreateJournalEntryInput, JournalEntry } from '../../domain/journal/JournalEntry'
import type {
  CreateSettlementBatchInput,
  SettlementBatch,
  SettlementBatchPartner,
} from '../../domain/settlement-batch/SettlementBatch'
import type { CreateSettlementBatchGroupInput, SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import {
  buildLineExpenseSplittingJournalEntryInput,
  type LineExpenseSplitRecipient,
  type LineExpenseSplitShare,
} from '../../domain/expense-splitting/buildLineExpenseSplittingJournalEntryInput'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from './expenseSplittingFormParticipant'
import { planLineExpenseSplit, type PlanLineExpenseSplitError, type SelectedSplitLine } from './planLineExpenseSplit'
import { splitBatchPair, splitBatchPairKey } from './splitBatchPairing'

export type { SelectedSplitLine }

export interface SubmitExpenseSplitRepositories {
  settlementBatchRepository: {
    create(input: CreateSettlementBatchInput): SettlementBatch | Promise<SettlementBatch>
  }
  settlementBatchGroupRepository: {
    create(input: CreateSettlementBatchGroupInput): SettlementBatchGroup | Promise<SettlementBatchGroup>
  }
  journalEntryRepository: {
    create(input: CreateJournalEntryInput): JournalEntry | Promise<JournalEntry>
  }
  journalEntryLinkGroupRepository: {
    joinOrCreateGroups(anchorEntryIds: readonly number[], newEntryIds: readonly number[]): void | Promise<void>
  }
}

export type SubmitExpenseSplitError =
  | PlanLineExpenseSplitError
  | 'requiredFieldMissing'
  | 'advanceLiabilityAccountRequired'
  | 'counterpartyTargetRequired'
  /** 摘要が空(空白だけを含む)。摘要は必須で、案件(精算バッチのグループ)の名前と、精算バッチの名前の元にもなる */
  | 'memoRequired'

export type SubmitExpenseSplitResult =
  | { ok: true; createdEntries: JournalEntry[] }
  | { ok: false; error: SubmitExpenseSplitError }

export interface SubmitExpenseSplitParams {
  /** 割勘する行(費用・収益の行。借方・貸方とも) */
  selectedLines: readonly SelectedSplitLine[]
  accounts: readonly Account[]
  settlementBatches: readonly SettlementBatch[]
  /** 既存の案件(精算バッチのグループ)。摘要と同名の最上位のグループがあれば、そこへ入れる */
  settlementBatchGroups: readonly SettlementBatchGroup[]
  /** 精算バッチの名前(「摘要 / 相手名」)に使う、相手の表示名 */
  partnerName: (partner: SettlementBatchPartner) => string
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  /** 割勘仕訳の摘要。必須(空・空白だけならエラー)。案件(精算バッチのグループ)の名前と、精算バッチの名前の元にも使う */
  memo: string
  /** 割勘仕訳の取引日(YYYY-MM-DD) */
  today: string
  repositories: SubmitExpenseSplitRepositories
}

/**
 * 割勘タブの「割勘を記録」の起票処理(計画Issue #153。計画Issue #271で、仕訳単位から選んだ明細行単位にした)。
 * 仕訳の組み立ては docs/domain/expense-splitting.md の1.3・1.4節(行ごとに借方・貸方の向きを選べる形に一般化、
 * buildLineExpenseSplittingJournalEntryInput)。
 *
 * 検証に通らない入力は、案件のグループも精算バッチも仕訳も作らずにエラーを返す(バッチだけ作られて残るのを防ぐ)。
 * 精算バッチは(立替者, 相手)の組ごとに持つ(計画Issue #340)。分担相手(recipient)ごと・立替者ごとに、選んだ行の分を
 * 1件の複合仕訳にまとめる。異なる相手・異なる立替者の立替金・未払金の行を同じ仕訳(同じバッチ)に混ぜないのは、
 * 精算がタグごとの残高で行われ、別の相手の残高まで消し込んでしまうのを防ぐため。案件は摘要と同名の最上位の
 * グループ(なければ作る)で表し、バッチは「摘要 / 相手名」の名前で、同じ案件に同じ組の有効なバッチがあれば再利用する
 * (世帯メンバー2人の組は順序なし)。割勘仕訳は、選んだ行を持つ元の仕訳と同じ関連仕訳グループへ
 * 合流させ(joinOrCreateGroups)、元の行のidを割勘対象行の記録として仕訳に持たせる(割勘済みの判定に使う)。
 *
 * 均等・割合は、行ごとに行の金額を按分する(借方の行は正、貸方の行は負の負担額になる)。金額指定は、選んだ行の借方を正・
 * 貸方を負とした純額に対して、人ごとに入力した金額を行へ純額に対する割合で配分する(allocateSignedAcrossLines)。
 * 純額が0なら基準がなく、人ごとの合計が純額を超えるときも、書き込まずにエラーを返す。
 */
export async function submitExpenseSplit(params: SubmitExpenseSplitParams): Promise<SubmitExpenseSplitResult> {
  const { selectedLines, accounts, participants, allocationMode, memo, today, repositories } = params

  const advanceAssetAccountId = accounts.find((a) => a.category === 'asset' && a.isSystemManaged)?.id ?? null
  const advanceLiabilityAccountId = accounts.find((a) => a.category === 'liability' && a.isSystemManaged)?.id ?? null

  if (memo.trim() === '') return { ok: false, error: 'memoRequired' }
  if (advanceAssetAccountId === null) return { ok: false, error: 'requiredFieldMissing' }
  if (
    participants.some((row) => row.kind === 'householdMember' && row.targetId !== null) &&
    advanceLiabilityAccountId === null
  ) {
    return { ok: false, error: 'advanceLiabilityAccountRequired' }
  }
  if (participants.some((row) => row.kind === 'counterparty' && row.targetId === null)) {
    return { ok: false, error: 'counterpartyTargetRequired' }
  }

  // 書き込みの前に、すべての分担相手の行ごとの負担額(符号付き)を計算して検証する
  const plan = planLineExpenseSplit({ selectedLines, accounts, participants, allocationMode })
  if (!plan.ok) return plan

  const caseName = memo.trim()
  const group =
    params.settlementBatchGroups.find((g) => g.isActive && g.parentGroupId === null && g.name === caseName) ??
    (await repositories.settlementBatchGroupRepository.create({ name: caseName }))

  // この呼び出しの中で作ったバッチも再利用できるよう、組のキーで覚えておく(例: 夫→妻と妻→夫は同じ組)
  const batchByPair = new Map<string, number>()
  for (const batch of params.settlementBatches) {
    if (batch.isActive && batch.settlementBatchGroupId === group.id) batchByPair.set(splitBatchPairKey(batch), batch.id)
  }
  const resolveBatchId = async (payerMemberId: number, partner: SettlementBatchPartner): Promise<number> => {
    const key = splitBatchPairKey(splitBatchPair(payerMemberId, partner))
    const found = batchByPair.get(key)
    if (found !== undefined) return found
    const created = await repositories.settlementBatchRepository.create({
      name: `${caseName} / ${params.partnerName(partner)}`,
      type: 'expense_splitting',
      householdMemberId: payerMemberId,
      partner,
      settlementBatchGroupId: group.id,
    })
    batchByPair.set(key, created.id)
    return created.id
  }

  const originalEntryIds = [...new Set(selectedLines.map(({ entry }) => entry.id))]
  const createdEntries: JournalEntry[] = []
  for (const { row, signedShares } of plan.recipients) {
    const partner: SettlementBatchPartner =
      row.kind === 'householdMember' ? { kind: 'householdMember', id: row.targetId as number } : { kind: 'counterparty', id: row.targetId as number }
    const recipient: LineExpenseSplitRecipient =
      row.kind === 'householdMember'
        ? { kind: 'householdMember', toMemberId: row.targetId as number }
        : { kind: 'counterparty', counterpartyId: row.targetId as number }

    // 立替者ごとに1件の仕訳・1つのバッチにする(自分が立て替えた分は0で、含めない)
    const payerIds = [...new Set(selectedLines.map(({ entry }, i) => (signedShares[i] === 0 ? null : entry.householdMemberId)))].filter(
      (id): id is number => id !== null,
    )
    for (const payerMemberId of payerIds) {
      const shares: LineExpenseSplitShare[] = []
      selectedLines.forEach(({ entry, line }, i) => {
        if (entry.householdMemberId !== payerMemberId) return
        shares.push({
          sourceLineId: line.id,
          accountId: line.accountId,
          projectId: line.projectId,
          signedAmount: signedShares[i],
          payerMemberId,
        })
      })
      const settlementBatchId = await resolveBatchId(payerMemberId, partner)
      const input = buildLineExpenseSplittingJournalEntryInput({
        advanceAssetAccountId,
        advanceLiabilityAccountId,
        settlementBatchId,
        entryDate: today,
        memo: memo.trim(),
        recipient,
        shares,
      })
      const createdEntry = await repositories.journalEntryRepository.create({ ...input, householdMemberId: payerMemberId })
      createdEntries.push(createdEntry)
      await repositories.journalEntryLinkGroupRepository.joinOrCreateGroups(originalEntryIds, [createdEntry.id])
    }
  }
  return { ok: true, createdEntries }
}
