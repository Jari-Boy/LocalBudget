import type { AccountCategory } from '../account/Account'
import type { CreateJournalEntryInput, JournalLineSide } from '../journal/JournalEntry'
import type { LineHouseholdMemberResolver } from '../journal/resolveLineHouseholdMemberId'
import { formatDescriptionForDisplay } from './formatDescriptionForDisplay'
import type { ImportedRecord } from './ImportedRecord'

export interface BuildConfirmedJournalEntryInputParams {
  record: ImportedRecord
  /** resolveExternalIdsで解決済みの外部取引ID(CSV由来またはハッシュ代替) */
  externalId: string
  /** 取込対象として選んだ科目(docs/domain/statement-import.md 1.5 手順1) */
  targetAccountId: number
  targetAccountCategory: AccountCategory
  /** レビュー確定でユーザーが選んだ相手勘定科目 */
  counterAccountId: number
  counterpartyId?: number | null
  projectId?: number | null
  householdMemberId?: number | null
  /**
   * 精算バッチ(計画Issue #144)。相手科目の行にのみ付与する。相手科目が一時勘定でない場合の
   * 拒否はJournalEntryRepositoryが行う(SettlementBatchOnNonAdvanceAccountError)
   */
  settlementBatchId?: number | null
  /** 仕訳のコメント(計画Issue #144)。摘要(CSVの摘要が入るmemo)とは別。空白のみは未設定扱い */
  comment?: string | null
  /** CSV上の行の順番(0始まり)と、同じ取込で共通の取込日時(計画Issue #205。残高の基準点の並び順判定に使う) */
  rowOrder?: number | null
  importedAt?: string
  /** 取込に使ったマッピング定義の金融機関名(format_group_id、計画Issue #289)。取込の記録に残す。不明ならnull */
  financialInstitutionName?: string | null
  /** 取込の証憑(取込バッチ)のid(計画Issue #417)。渡すと、仕訳と同じトランザクションで、取込した明細を証憑に記録する */
  importBatchId?: number | null
  /** 起票者(CreateJournalEntryInput.householdMemberId、計画Issue #88)。解決は呼び出し側の責務 */
  entryHouseholdMemberId: number
  /**
   * 明細行の世帯メンバーの決め方(科目の既定メンバー > 指定 > 起票者、計画Issue #169)。
   * 科目と起票者を知っている呼び出し側が createLineHouseholdMemberResolver で作って渡す
   */
  resolveLineHouseholdMemberId: LineHouseholdMemberResolver
}

/**
 * レビュー確定(docs/domain/statement-import.md 1.5 手順6-7)の内容から、
 * JournalEntryRepository.create()にそのまま渡せるCreateJournalEntryInputを組み立てる。
 * ImportedRecord.amountは「正 = 対象科目の残高が増える方向」を表す符号付き整数であり、
 * 借方/貸方への変換は科目区分によって向きが反転する(1.2の注記: assetは借方増加、
 * liabilityは貸方増加)。external_transaction_refsは同一トランザクションで書き込むため
 * externalTransactionRefとして埋め込む(reconciliation.md 2章)。
 */
export function buildConfirmedJournalEntryInput(
  params: BuildConfirmedJournalEntryInputParams,
): CreateJournalEntryInput {
  const { record } = params
  const amount = Math.abs(record.amount)
  const targetSide = determineTargetSide(params.targetAccountCategory, record.amount)
  const counterSide: JournalLineSide = targetSide === 'debit' ? 'credit' : 'debit'

  const targetLine = {
    accountId: params.targetAccountId,
    side: targetSide,
    amount,
    householdMemberId: params.resolveLineHouseholdMemberId(params.targetAccountId),
  }
  const counterLine = {
    accountId: params.counterAccountId,
    side: counterSide,
    amount,
    counterpartyId: params.counterpartyId ?? null,
    projectId: params.projectId ?? null,
    householdMemberId: params.resolveLineHouseholdMemberId(params.counterAccountId, params.householdMemberId),
    ...(params.settlementBatchId == null ? {} : { settlementBatchId: params.settlementBatchId }),
  }
  const comment = params.comment?.trim() ? params.comment : null

  return {
    entryDate: record.entryDate,
    // 仕訳の摘要は標準化した形で保存する。突合用の記録(下のexternalTransactionRef)にはCSVの摘要をそのまま残す
    memo: formatDescriptionForDisplay(record.description),
    ...(comment === null ? {} : { comment }),
    sourceType: 'external_import',
    householdMemberId: params.entryHouseholdMemberId,
    lines: counterSide === 'debit' ? [counterLine, targetLine] : [targetLine, counterLine],
    externalTransactionRef: {
      accountId: params.targetAccountId,
      externalId: params.externalId,
      entryDate: record.entryDate,
      description: record.description,
      amount: record.amount,
      externalBalanceAfter: record.balanceAfter,
      rowOrder: params.rowOrder ?? null,
      ...(params.importedAt === undefined ? {} : { importedAt: params.importedAt }),
      isSettled: record.isSettled,
      financialInstitutionName: params.financialInstitutionName ?? null,
      ...(params.importBatchId == null ? {} : { importBatchId: params.importBatchId }),
    },
  }
}

function determineTargetSide(category: AccountCategory, amount: number): JournalLineSide {
  const increases = amount >= 0
  const isDebitIncreaseCategory = category === 'asset' || category === 'expense'
  if (isDebitIncreaseCategory) {
    return increases ? 'debit' : 'credit'
  }
  return increases ? 'credit' : 'debit'
}
