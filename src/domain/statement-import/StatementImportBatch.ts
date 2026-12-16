/**
 * 取込バッチ(計画Issue #417、docs/domain/statement-import.md 1.10)。1回の取込(1ファイル)の記録で、取込後は変更も削除もできない。
 * 名前(取込先・定義・世帯メンバー)は取込時点のものをそのまま持つ。あとからマスタの名前を変えても証憑は変わらない。
 */
export interface StatementImportBatch {
  id: number
  targetAccountId: number
  targetAccountName: string
  mappingLabel: string
  /** 誰の明細か(取込時の世帯メンバー名)。決まっていなければnull */
  ownerMemberName: string | null
  fileName: string
  fileSize: number
  encoding: string | null
  /** 原本(生バイト)のSHA-256。16進小文字64桁 */
  fileSha256: string
  /** CSVのデータ行の数(読めない行を含まない) */
  csvRowCount: number
  /** 取り込んだ件数(取込した明細の行数) */
  lineCount: number
  /** 取込日時 'YYYY-MM-DD HH:MM:SS'(UTC) */
  importedAt: string
}

export interface CreateStatementImportBatchInput {
  targetAccountId: number
  targetAccountName: string
  mappingLabel: string
  ownerMemberName?: string | null
  fileName: string
  fileSize: number
  encoding?: string | null
  fileSha256: string
  csvRowCount: number
  /** 原本CSVの生バイト。省略すると原本は持たない */
  content?: Uint8Array
  /** 取込日時。省略時はDBの現在時刻 */
  importedAt?: string
}

/** 取込した明細(行ごとのスナップショット)。日付・摘要・金額は取込時のまま変わらない */
export interface StatementImportBatchLine {
  id: number
  batchId: number
  /** CSV上の行の順番(0始まり) */
  rowOrder: number
  entryDate: string
  description: string
  amount: number
  /** 取込で作った仕訳。仕訳が削除・置き換えされたらnull */
  journalEntryId: number | null
}

export interface AddStatementImportBatchLineInput {
  batchId: number
  rowOrder: number
  entryDate: string
  description: string
  amount: number
  journalEntryId: number | null
}
