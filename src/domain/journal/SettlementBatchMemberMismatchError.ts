/**
 * 精算バッチの組(世帯メンバー・相手の世帯メンバー)に属さない世帯メンバーの明細に、精算バッチを付けようとした
 * 場合にスローされるドメインエラー(計画Issue #387)。DBのトリガー(restrict_settlement_batch_line_member_*)と同じ規則を、
 * 仕訳の下書きの確定の前に確かめて、生のDBエラーではなく、原因が分かる専用の型で知らせる。
 * 呼び出し側がinstanceofで区別できる専用の型とした。
 */
export class SettlementBatchMemberMismatchError extends Error {
  readonly settlementBatchId: number
  readonly householdMemberId: number

  constructor(settlementBatchId: number, householdMemberId: number) {
    super(
      `household member must belong to the settlement batch pair; ` +
        `settlementBatchId=${settlementBatchId}, householdMemberId=${householdMemberId}`,
    )
    this.name = 'SettlementBatchMemberMismatchError'
    this.settlementBatchId = settlementBatchId
    this.householdMemberId = householdMemberId
  }
}
