/** 割勘の入力の、負担する人1行分(画面の入力状態そのまま。ratioInput・amountInputは入力文字列) */
export interface ExpenseSplitSnapshotParticipant {
  kind: 'householdMember' | 'counterparty'
  /** 世帯メンバー・取引先のid。未選択はnull。外部キーは張らず、復元時に存在を検証する */
  targetId: number | null
  ratioInput: string
  amountInput: string
}

/** 下書き一覧に出す要約。保存した時点の表示用の控えで、再開時の再計算には使わない */
export interface ExpenseSplitSnapshotSummary {
  /** 案件の名前。未選択は空 */
  caseName: string
  /** 摘要(入力したまま。空なら空) */
  memo: string
  /** 分担の表示(例: 「自分 50% / 妻 50%」)。世帯メンバー・取引先の名前を保存時の表示で持つ */
  partnerLabel: string
  /** 選んだ行の純額(借方を正・貸方を負とした差し引き、符号つき)。保存時の値 */
  totalAmount: number
}

/**
 * 割勘の入力スナップショット(計画Issue #410)。割勘タブの入力をそのまま持つ。参照先(元の行・案件・精算バッチ・
 * 世帯メンバー・取引先)は外部キーを張らず、再開時に存在を検証する。金額は持たない(再開時は現在の値で再計算する)。
 */
export interface ExpenseSplitSnapshot {
  /** この形式の版。将来の変更で、古い保存を読み分けるために持つ */
  version: 1
  /** 選んだ元の明細行(journal_lines)のid */
  sourceLineIds: number[]
  allocationMode: 'equal' | 'ratio' | 'amount'
  participants: ExpenseSplitSnapshotParticipant[]
  /** 案件(精算バッチのグループ)のid。未選択はnull */
  caseGroupId: number | null
  /** 組(splitBatchPairKey)ごとに選んだ精算バッチ('new'か既存のid) */
  batchPicks: Record<string, string>
  /** 摘要(入力したまま) */
  memo: string
  /** 起票者として自分で選んだ世帯メンバーのid。選んでいなければnull */
  bookkeeperMemberId: number | null
  summary: ExpenseSplitSnapshotSummary
}

/**
 * 下書きができた経緯。manualは割勘タブの「一時保存」、cancelledは履歴タブの取り消しで「下書きに戻す」を選んだもの。
 * 一覧に出る下書きはこの2つ。recordedは記録済みの割勘仕訳が持つスナップショット(下書きではない)。
 */
export type ExpenseSplitDraftOrigin = 'manual' | 'cancelled'

export interface ExpenseSplitDraft {
  id: number
  origin: ExpenseSplitDraftOrigin
  snapshot: ExpenseSplitSnapshot
  createdAt: string
  /** 最後に保存した日時(一覧の並び順・「保存した日時」) */
  updatedAt: string
}
