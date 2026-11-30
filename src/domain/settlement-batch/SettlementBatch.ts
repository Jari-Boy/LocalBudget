/**
 * 精算バッチの種別(計画Issue #133)。'expense_splitting'(割勘)のみ。分割払い('installment')は
 * 精算バッチの対象を立替金・未払金に絞った際に廃止した(計画Issue #167、docs/domain/settlement.md参照)。
 */
export type SettlementBatchType = 'expense_splitting'

export interface SettlementBatch {
  id: number
  name: string
  type: SettlementBatchType
  /** 世帯外の相手との割勘バッチにのみ設定する。世帯メンバー間のバッチはnull */
  counterpartyId: number | null
  /**
   * クローズされていない(未精算)ならtrue、クローズ済み(精算済み)ならfalse(計画Issue #249)。利用者が決める状態で、
   * 残高から計算した結果は保存しない。クローズ済みは選択欄の候補に出ない(現在の値は残す)
   */
  isActive: boolean
  /** 表示用グループ(計画Issue #275)。単一所属。nullは未分類。表示専用で、集計・残高・クローズの判定には関与しない */
  settlementBatchGroupId: number | null
  /** 同じ入れ物(グループ、最上位なら全体)の中での表示順。サブグループと直属のバッチで1つの表示順を共有する */
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface CreateSettlementBatchInput {
  name: string
  type: SettlementBatchType
  counterpartyId?: number | null
  settlementBatchGroupId?: number | null
  sortOrder?: number
}

export interface UpdateSettlementBatchInput {
  /** バッチ名の変更(計画Issue #153の精算タブ)。省略時は変えない */
  name?: string
  counterpartyId?: number | null
  /** 所属グループの変更(計画Issue #275)。nullで未分類へ。省略時は変えない */
  settlementBatchGroupId?: number | null
  /** 表示順の変更。省略時は変えない */
  sortOrder?: number
}
