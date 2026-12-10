import type { Account } from '../../domain/account/Account'
import type { CreateJournalEntryInput, JournalEntry } from '../../domain/journal/JournalEntry'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'
import { buildSettlementCloseEntries } from '../../domain/settlement-batch/buildSettlementCloseEntries'
import { buildSettlementOffsetEntries } from '../../domain/settlement-batch/buildSettlementOffsetEntries'
import type { SettlementBatchSummary } from '../../domain/settlement-batch/summarizeSettlementBatch'
import type { MaybeAsync } from '../master/maybeAsync'

export interface CloseSettlementRepositories {
  journalEntryRepository: {
    create(input: CreateJournalEntryInput): JournalEntry | Promise<JournalEntry>
    delete(id: number): void | Promise<void>
  }
  journalEntryLinkGroupRepository: {
    joinOrCreateGroups(anchorEntryIds: readonly number[], newEntryIds: readonly number[]): void | Promise<void>
  }
  settlementBatchRepository: MaybeAsync<
    Pick<SettlementBatchRepository, 'deactivate' | 'activate' | 'recordCloseEntries' | 'findCloseEntryIds'>
  >
}

export interface CloseSettlementBatchParams {
  summary: SettlementBatchSummary
  accounts: readonly Account[]
  /** バッチに既にタグ付けされている仕訳のid(振替仕訳を関連仕訳グループへ合流させる起点) */
  taggedEntryIds: readonly number[]
  gainAccountId: number
  lossAccountId: number
  /** 振替仕訳の取引日(YYYY-MM-DD) */
  entryDate: string
  /**
   * 精算完了で、選んだ行の差額を雑収入・雑損失へ計上する調整仕訳の入力(計画Issue #359。tagCandidatesToBatchが返す)。
   * 作る1本の仕訳に、行をまとめる(計画Issue #362)
   */
  adjustmentInput?: CreateJournalEntryInput | null
  repositories: CloseSettlementRepositories
}

/**
 * 精算バッチをクローズする(計画Issue #249)。精算完了で作る仕訳は、1本にまとめる(計画Issue #362)。行は、
 * 選んだ行の差額の調整(adjustmentInput、計画Issue #359)、同じ世帯メンバーの未収金と未払金の相殺(buildSettlementOffsetEntries)、
 * 純額の残高を雑損失・雑収入へ振り替える行(buildSettlementCloseEntries)の順に並べる(集計は純額なので、振替は純額の残高だけになる)。
 * 出どころは settlement_close(利用者が手で起票した精算の仕訳と区別する)、起票者はバッチの世帯メンバー、各行の世帯メンバーは
 * 元の行のとおり。1本の仕訳を、バッチに記録して(再オープンで削除するため)、バッチの既存の仕訳と同じ関連仕訳グループへ合流させ、
 * バッチをクローズ済みにする。調整も相殺も振替も無ければ(残高が0)、仕訳は作らずクローズ済みにするだけ。
 * 複数の書き込みは、呼び出し側が操作履歴の1件にまとめる(runInHistoryGroup)。
 */
export async function closeSettlementBatch(params: CloseSettlementBatchParams): Promise<{ createdEntryIds: number[] }> {
  const { repositories, summary } = params
  const offsetInputs = buildSettlementOffsetEntries({ summary, accounts: params.accounts, entryDate: params.entryDate, memo: null })
  const transferInputs = buildSettlementCloseEntries({
    summary,
    accounts: params.accounts,
    gainAccountId: params.gainAccountId,
    lossAccountId: params.lossAccountId,
    entryDate: params.entryDate,
    memo: null,
  })
  const lines = [params.adjustmentInput, ...offsetInputs, ...transferInputs].flatMap((input) => input?.lines ?? [])

  const createdEntryIds: number[] = []
  if (lines.length > 0) {
    const created = await repositories.journalEntryRepository.create({
      entryDate: params.entryDate,
      memo: `${summary.batch.name} クローズ`,
      householdMemberId: summary.batch.householdMemberId,
      sourceType: 'settlement_close',
      lines,
    })
    createdEntryIds.push(created.id)
    await repositories.settlementBatchRepository.recordCloseEntries(summary.batch.id, createdEntryIds)
    await repositories.journalEntryLinkGroupRepository.joinOrCreateGroups(params.taggedEntryIds, createdEntryIds)
  }
  await repositories.settlementBatchRepository.deactivate(summary.batch.id)
  return { createdEntryIds }
}

export interface ReopenSettlementBatchParams {
  batchId: number
  repositories: Pick<CloseSettlementRepositories, 'settlementBatchRepository'> & {
    journalEntryRepository: Pick<CloseSettlementRepositories['journalEntryRepository'], 'delete'>
  }
}

/**
 * 精算バッチを再オープンする(計画Issue #249)。クローズのときに自動で作った振替仕訳(記録が残っているもの)を
 * 削除して残高を元に戻し、バッチを有効(未精算)に戻す。画面から既に消された振替仕訳は、記録ごと無くなっているので対象外。
 */
export async function reopenSettlementBatch(params: ReopenSettlementBatchParams): Promise<void> {
  const { repositories, batchId } = params
  for (const entryId of await repositories.settlementBatchRepository.findCloseEntryIds(batchId)) {
    await repositories.journalEntryRepository.delete(entryId)
  }
  await repositories.settlementBatchRepository.activate(batchId)
}
