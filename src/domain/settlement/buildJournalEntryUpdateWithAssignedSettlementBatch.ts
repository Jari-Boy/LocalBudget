import type { JournalEntry, UpdateJournalEntryInput } from '../journal/JournalEntry'

/**
 * 精算画面(計画Issue #139)で、選んだ候補仕訳の対象行にsettlement_batch_idを割り当てる
 * UpdateJournalEntryInputを組み立てる純粋関数。JournalEntryRepository.updateは明細行のidによる
 * 差分更新(docs/domain/journal.md)のため、対象行以外もidを含めてそのまま渡し、意図しない
 * 削除・新規作成を起こさない。対象行(lineId)だけsettlementBatchIdを書き換える。nullを渡すと、その行のタグを外す(精算バッチの
 * 紐づけの解除、計画Issue #153)。
 *
 * convertToAccountIdを渡すと、対象行の科目もその科目(未払金/未収金(精算バッチ))に変える(計画Issue #342。取込で未分類の行や
 * 費用の行を、精算の画面からそのまま紐づけるため)。資産・負債の行には取引先を付けられない(docs/domain/counterparties.md 1.2)ので、
 * 対象行の取引先は外す。プロジェクト・世帯メンバー・貸借・金額は変えない。DBアクセスなし。
 */
export function buildJournalEntryUpdateWithAssignedSettlementBatch(
  entry: JournalEntry,
  lineId: number,
  settlementBatchId: number | null,
  convertToAccountId?: number,
): UpdateJournalEntryInput {
  return buildJournalEntryUpdateWithAssignedSettlementBatchLines(entry, settlementBatchId, [{ lineId, convertToAccountId }])
}

/** 仕訳の中で、バッチを割り当てる行と、その行の科目の変更先(変えないときは省略) */
export interface SettlementLineAssignment {
  lineId: number
  convertToAccountId?: number
}

/**
 * 同じ仕訳の複数の行を、1回の更新でまとめて割り当てる(計画Issue #342)。仕訳の更新は行idによる差分更新で、
 * 1行ずつ更新すると、古い仕訳の内容で2回目が1回目の割り当てを巻き戻してしまうため、仕訳ごとにまとめる。
 * 指定した行以外はそのまま保つ。DBアクセスなし。
 */
export function buildJournalEntryUpdateWithAssignedSettlementBatchLines(
  entry: JournalEntry,
  settlementBatchId: number | null,
  assignments: readonly SettlementLineAssignment[],
): UpdateJournalEntryInput {
  const byLineId = new Map(assignments.map((a) => [a.lineId, a]))
  return {
    entryDate: entry.entryDate,
    memo: entry.memo,
    lines: entry.lines.map((line) => {
      const assignment = byLineId.get(line.id)
      const convertTo = assignment?.convertToAccountId
      const converting = convertTo !== undefined
      return {
        id: line.id,
        accountId: converting ? convertTo : line.accountId,
        projectId: line.projectId,
        householdMemberId: line.householdMemberId,
        counterpartyId: converting ? null : line.counterpartyId,
        settlementBatchId: assignment !== undefined ? settlementBatchId : line.settlementBatchId,
        side: line.side,
        amount: line.amount,
      }
    }),
  }
}
