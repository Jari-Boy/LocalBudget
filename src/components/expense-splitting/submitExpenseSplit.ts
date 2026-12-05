import type { Account } from '../../domain/account/Account'
import type { CreateJournalEntryInput, JournalEntry } from '../../domain/journal/JournalEntry'
import type {
  CreateSettlementBatchInput,
  SettlementBatch,
  SettlementBatchPartner,
} from '../../domain/settlement-batch/SettlementBatch'
import {
  buildLineExpenseSplittingJournalEntryInput,
  type LineExpenseSplitRecipient,
  type LineExpenseSplitShare,
} from '../../domain/expense-splitting/buildLineExpenseSplittingJournalEntryInput'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from './expenseSplittingFormParticipant'
import { planLineExpenseSplit, type PlanLineExpenseSplitError, type SelectedSplitLine } from './planLineExpenseSplit'
import { splitBatchName, splitBatchPair, splitBatchPairKey, splitBatchPairLabel } from './splitBatchPairing'

export type { SelectedSplitLine }

export interface SubmitExpenseSplitRepositories {
  settlementBatchRepository: {
    create(input: CreateSettlementBatchInput): SettlementBatch | Promise<SettlementBatch>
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
  /** 案件(精算バッチのグループ)が未選択。精算バッチは案件の中に作る */
  | 'caseRequired'
  /** 選んだ既存の精算バッチが、存在しない・クローズ済み・相手と立替者の組が合わない */
  | 'settlementBatchInvalid'

export type SubmitExpenseSplitResult =
  /** 割勘1回につき仕訳は1件。createdEntriesは、その1件だけを持つ */
  | { ok: true; createdEntries: JournalEntry[] }
  | { ok: false; error: SubmitExpenseSplitError }

export interface SubmitExpenseSplitParams {
  /** 割勘する行(費用・収益の行。借方・貸方とも) */
  selectedLines: readonly SelectedSplitLine[]
  accounts: readonly Account[]
  settlementBatches: readonly SettlementBatch[]
  /** 案件(精算バッチのグループ)。新しく作る精算バッチはこの中に作り、名前の先頭になる。未選択はnull(エラー) */
  caseGroup: { id: number; name: string } | null
  /**
   * 組(splitBatchPairKey)ごとに使う精算バッチ。既存のバッチのid、または'new'(新しく作る)。
   * 組が無いとき(省略時を含む)は、案件の中に同じ組の有効なバッチがあればそれ、なければ新しく作る
   */
  selections?: Readonly<Record<string, number | 'new'>>
  /** 精算バッチの名前(「案件 | 世帯メンバー × 相手」)に使う、世帯メンバー・取引先の表示名 */
  memberName: (id: number) => string
  counterpartyName: (id: number) => string
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  /** 割勘仕訳の摘要。任意で、空(空白だけを含む)なら案件名になる。精算バッチの名前には使わない */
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
 * 検証に通らない入力は、精算バッチも仕訳も作らずにエラーを返す(バッチだけ作られて残るのを防ぐ)。
 * 精算バッチは(立替者, 相手)の組ごとに持つ(計画Issue #340)。割勘1回につき仕訳は1件で、相手・立替者の組ごとの行を
 * 1件の複合仕訳にまとめる。立替金・未払金の行は組ごとのバッチのタグを持ち、精算はタグごとの残高で行うため、
 * 別の相手の残高まで消し込むことはない(以前の「分担相手ごとに1件の仕訳」は、バッチが相手ごとに分かれる前の理由によるもの)。使うバッチは組ごとに selections で選べ、
 * 選ばなければ、選んだ案件(精算バッチのグループ)に同じ組の有効なバッチがあればそれ、なければ「案件 | 世帯メンバー × 相手」
 * の名前で案件の中に新しく作る(世帯メンバー2人の組は順序なし)。割勘仕訳は、選んだ行を持つ元の仕訳と同じ関連仕訳グループへ
 * 合流させ(joinOrCreateGroups)、元の行のidを割勘対象行の記録として仕訳に持たせる(割勘済みの判定に使う)。
 *
 * 均等・割合は、行ごとに行の金額を按分する(借方の行は正、貸方の行は負の負担額になる)。金額指定は、選んだ行の借方を正・
 * 貸方を負とした純額に対して、人ごとに入力した金額を行へ純額に対する割合で配分する(allocateSignedAcrossLines)。
 * 純額が0なら基準がなく、人ごとの合計が純額を超えるときも、書き込まずにエラーを返す。
 */
export async function submitExpenseSplit(params: SubmitExpenseSplitParams): Promise<SubmitExpenseSplitResult> {
  const { selectedLines, accounts, participants, allocationMode, caseGroup, selections, today, repositories } = params

  const advanceAssetAccountId = accounts.find((a) => a.category === 'asset' && a.isSystemManaged)?.id ?? null
  const advanceLiabilityAccountId = accounts.find((a) => a.category === 'liability' && a.isSystemManaged)?.id ?? null

  if (caseGroup === null) return { ok: false, error: 'caseRequired' }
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

  // 組ごとに使うバッチ(既存のid、または新規)を、書き込みの前に決めて検証する
  const defaultByKey = new Map<string, number>()
  for (const batch of params.settlementBatches) {
    if (batch.isActive && batch.settlementBatchGroupId === caseGroup.id && !defaultByKey.has(splitBatchPairKey(batch))) {
      defaultByKey.set(splitBatchPairKey(batch), batch.id)
    }
  }
  const useByKey = new Map<string, number | 'new'>()
  for (const { row, signedShares } of plan.recipients) {
    const partner: SettlementBatchPartner = { kind: row.kind, id: row.targetId as number }
    for (const payerMemberId of payersOf(selectedLines, signedShares)) {
      const key = splitBatchPairKey(splitBatchPair(payerMemberId, partner))
      if (useByKey.has(key)) continue
      const chosen = selections?.[key] ?? defaultByKey.get(key) ?? 'new'
      if (chosen !== 'new') {
        const batch = params.settlementBatches.find((b) => b.id === chosen)
        if (batch === undefined || !batch.isActive || splitBatchPairKey(batch) !== key) return { ok: false, error: 'settlementBatchInvalid' }
      }
      useByKey.set(key, chosen)
    }
  }

  // この呼び出しの中で作ったバッチも使い回せるよう、組のキーで覚えておく(例: 夫→妻と妻→夫は同じ組)
  const batchIdByKey = new Map<string, number>()
  const resolveBatchId = async (payerMemberId: number, partner: SettlementBatchPartner): Promise<number> => {
    const pair = splitBatchPair(payerMemberId, partner)
    const key = splitBatchPairKey(pair)
    const known = batchIdByKey.get(key)
    if (known !== undefined) return known
    const chosen = useByKey.get(key) ?? 'new'
    let id: number
    if (chosen === 'new') {
      const created = await repositories.settlementBatchRepository.create({
        name: splitBatchName(caseGroup.name, splitBatchPairLabel(pair, params.memberName, params.counterpartyName)),
        type: 'expense_splitting',
        householdMemberId: payerMemberId,
        partner,
        settlementBatchGroupId: caseGroup.id,
      })
      id = created.id
    } else {
      id = chosen
    }
    batchIdByKey.set(key, id)
    return id
  }

  const entryMemo = params.memo.trim() === '' ? caseGroup.name : params.memo.trim()
  const originalEntryIds = [...new Set(selectedLines.map(({ entry }) => entry.id))]
  // 割勘1回につき仕訳は1件。(立替者, 相手)ごとの仕訳の行を組み立て、1件にまとめる。各ブロックの立替金・未払金の行は、
  // その組のバッチのタグを持ち、ブロックごとに貸借が一致する(精算はタグごとの残高で行うので、相手の残高が混ざらない)
  const blocks: CreateJournalEntryInput[] = []
  for (const { row, signedShares } of plan.recipients) {
    const partner: SettlementBatchPartner =
      row.kind === 'householdMember' ? { kind: 'householdMember', id: row.targetId as number } : { kind: 'counterparty', id: row.targetId as number }
    const recipient: LineExpenseSplitRecipient =
      row.kind === 'householdMember'
        ? { kind: 'householdMember', toMemberId: row.targetId as number }
        : { kind: 'counterparty', counterpartyId: row.targetId as number }

    for (const payerMemberId of payersOf(selectedLines, signedShares)) {
      const shares: LineExpenseSplitShare[] = []
      selectedLines.forEach(({ entry, line }, i) => {
        if (entry.householdMemberId !== payerMemberId) return
        shares.push({
          sourceLineId: line.id,
          accountId: line.accountId,
          projectId: line.projectId,
          counterpartyId: line.counterpartyId,
          signedAmount: signedShares[i],
          payerMemberId,
        })
      })
      const settlementBatchId = await resolveBatchId(payerMemberId, partner)
      blocks.push(
        buildLineExpenseSplittingJournalEntryInput({
          advanceAssetAccountId,
          advanceLiabilityAccountId,
          settlementBatchId,
          entryDate: today,
          memo: entryMemo,
          recipient,
          shares,
        }),
      )
    }
  }
  const merged: CreateJournalEntryInput = {
    ...blocks[0],
    // 仕訳全体の起票者は、先頭の立替者。行ごとの世帯メンバーは、各行が持つ
    householdMemberId: blocks[0].householdMemberId,
    lines: blocks.flatMap((block) => block.lines),
    // 同じ元の行を複数の相手で割ることがあるので、重複なく持たせる(割勘対象行の記録は、仕訳と元の行の組で1件)
    expenseSplitSourceLineIds: [...new Set(blocks.flatMap((block) => block.expenseSplitSourceLineIds ?? []))],
  }
  const createdEntry = await repositories.journalEntryRepository.create(merged)
  await repositories.journalEntryLinkGroupRepository.joinOrCreateGroups(originalEntryIds, [createdEntry.id])
  const createdEntries: JournalEntry[] = [createdEntry]
  return { ok: true, createdEntries }
}

/** 相手の負担が0でない行の立替者(元の仕訳の起票者)。自分が立て替えた分(負担0)は含めない */
function payersOf(selectedLines: readonly SelectedSplitLine[], signedShares: readonly number[]): number[] {
  return [...new Set(selectedLines.flatMap(({ entry }, i) => (signedShares[i] === 0 ? [] : [entry.householdMemberId])))]
}
