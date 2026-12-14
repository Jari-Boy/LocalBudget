/**
 * クローズ済み(精算済み)の精算バッチを使おうとした場合にスローされるドメインエラー(計画Issue #387)。
 * 仕訳の下書きの確定で、下書きの明細が参照している精算バッチが、保存のあとにクローズされていたときに出す。
 * バッチを黙って外すと、確定した仕訳が精算バッチの残高に入らなくなるため、確定を止めて利用者に選び直してもらう。
 * 呼び出し側がinstanceofで区別できる専用の型とした。
 */
export class SettlementBatchClosedError extends Error {
  readonly settlementBatchId: number

  constructor(settlementBatchId: number) {
    super(`settlement batch is closed; settlementBatchId=${settlementBatchId}`)
    this.name = 'SettlementBatchClosedError'
    this.settlementBatchId = settlementBatchId
  }
}
