/**
 * 精算バッチの種別(計画Issue #133)。'expense_splitting'(割勘)のみ。分割払い('installment')は
 * 精算バッチの対象を立替金・未払金に絞った際に廃止した(計画Issue #167、docs/domain/settlement.md参照)。
 */
export type SettlementBatchType = 'expense_splitting'

export interface SettlementBatch {
  id: number
  name: string
  type: SettlementBatchType
  /**
   * 組(計画Issue #340)。「世帯メンバー(必須) + 相手(世帯メンバーまたは取引先のどちらか1つ。必須)」を必ず持つ。
   * 世帯メンバー2人の組は順序なしで、householdMemberIdの方が小さいIDになるよう揃えて保存する。
   * 世帯メンバー(householdMemberId・otherHouseholdMemberId)は作成後に変更できない。
   */
  householdMemberId: number
  /** 相手が世帯メンバーのときだけ設定する(取引先が相手ならnull) */
  otherHouseholdMemberId: number | null
  /** 相手が取引先のときだけ設定する(世帯メンバーが相手ならnull)。取引先の統合で、統合先へ付け替わる */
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

/** 精算バッチの相手(計画Issue #340)。世帯メンバーか取引先のどちらか1つ */
export type SettlementBatchPartner = { kind: 'householdMember'; id: number } | { kind: 'counterparty'; id: number }

/** 「その場で新しいバッチを作る」ダイアログが集める入力(計画Issue #340)。種別は呼び出し側が決める */
export interface NewSettlementBatchInput {
  name: string
  householdMemberId: number
  partner: SettlementBatchPartner
  /** 親のグループ(案件)。選ばなければ省略(グループに属さない) */
  settlementBatchGroupId?: number | null
}

export interface CreateSettlementBatchInput {
  name: string
  type: SettlementBatchType
  /** 組の世帯メンバー。作成後は変更できない */
  householdMemberId: number
  /** 組の相手。作成後は変更できない */
  partner: SettlementBatchPartner
  settlementBatchGroupId?: number | null
  sortOrder?: number
}

export interface UpdateSettlementBatchInput {
  /** バッチ名の変更(計画Issue #153の精算タブ)。省略時は変えない */
  name?: string
  /** 所属グループの変更(計画Issue #275)。nullで未分類へ。省略時は変えない */
  settlementBatchGroupId?: number | null
  /** 表示順の変更。省略時は変えない */
  sortOrder?: number
}
