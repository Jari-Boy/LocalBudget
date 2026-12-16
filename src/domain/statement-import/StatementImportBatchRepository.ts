import type {
  AddStatementImportBatchLineInput,
  CreateStatementImportBatchInput,
  StatementImportBatch,
  StatementImportBatchLine,
} from './StatementImportBatch'

/**
 * 取込バッチ(取込の証憑、計画Issue #417)の永続化のポート。
 * 更新・削除のメソッドは持たない(取込後は修正も削除もできない。DBのトリガーでも拒否する)。
 */
export interface StatementImportBatchRepository {
  create(input: CreateStatementImportBatchInput): StatementImportBatch
  /** 取込した明細を1行足す。仕訳の作成と同じトランザクションで呼べるよう、BEGIN/COMMITを持たない */
  addLine(input: AddStatementImportBatchLineInput): StatementImportBatchLine
  findById(id: number): StatementImportBatch | null
  /** 取込日時の新しい順 */
  findAll(): StatementImportBatch[]
  /** 同じCSV(SHA-256が一致する)を取り込んだバッチ。取込先が違うものも含む */
  findBySha256(sha256: string): StatementImportBatch[]
  /** 原本CSVの生バイト。原本を持たなければnull */
  findContent(batchId: number): Uint8Array | null
  /** CSVの行の順 */
  findLines(batchId: number): StatementImportBatchLine[]
  /** その仕訳を取り込んだバッチ(新しい取込から順) */
  findByJournalEntryId(journalEntryId: number): StatementImportBatch[]
}
