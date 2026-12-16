import type { Database } from 'sql.js'
import type {
  AddStatementImportBatchLineInput,
  CreateStatementImportBatchInput,
  StatementImportBatch,
  StatementImportBatchLine,
} from '../../domain/statement-import/StatementImportBatch'
import type { StatementImportBatchRepository } from '../../domain/statement-import/StatementImportBatchRepository'

/** 取込した明細の件数を付けて、バッチを引く */
const SELECT_BATCH = `
  SELECT b.*, (SELECT COUNT(*) FROM statement_import_batch_lines l WHERE l.batch_id = b.id) AS line_count
    FROM statement_import_batches b`

/**
 * StatementImportBatchRepository(ドメイン層のポート)のsql.js実装(計画Issue #417)。
 * create()・addLine()は、取込の確定(仕訳の作成)と同じトランザクションに合流できるよう、BEGIN/COMMITを持たない。
 * 更新・削除のメソッドは持たず、DBのトリガー(docs/schema/statement_import.sql)でも拒否する。
 */
export class SqlJsStatementImportBatchRepository implements StatementImportBatchRepository {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  create(input: CreateStatementImportBatchInput): StatementImportBatch {
    this.db.run(
      `INSERT INTO statement_import_batches
         (target_account_id, target_account_name, mapping_label, owner_member_name, file_name, file_size,
          encoding, file_sha256, csv_row_count, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
      [
        input.targetAccountId,
        input.targetAccountName,
        input.mappingLabel,
        input.ownerMemberName ?? null,
        input.fileName,
        input.fileSize,
        input.encoding ?? null,
        input.fileSha256,
        input.csvRowCount,
        input.importedAt ?? null,
      ],
    )
    const id = lastInsertRowId(this.db)
    if (input.content !== undefined) {
      this.db.run('INSERT INTO statement_import_batch_contents (batch_id, content) VALUES (?, ?)', [id, input.content])
    }
    return this.findById(id)!
  }

  addLine(input: AddStatementImportBatchLineInput): StatementImportBatchLine {
    this.db.run(
      `INSERT INTO statement_import_batch_lines (batch_id, row_order, entry_date, description, amount, journal_entry_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.batchId, input.rowOrder, input.entryDate, input.description, input.amount, input.journalEntryId],
    )
    const id = lastInsertRowId(this.db)
    return this.findLinesWhere('id = ?', [id])[0]
  }

  findById(id: number): StatementImportBatch | null {
    return this.findBatchesWhere('b.id = ?', [id])[0] ?? null
  }

  findAll(): StatementImportBatch[] {
    return this.findBatchesWhere('1 = 1', [])
  }

  findBySha256(sha256: string): StatementImportBatch[] {
    return this.findBatchesWhere('b.file_sha256 = ?', [sha256])
  }

  findContent(batchId: number): Uint8Array | null {
    const [result] = this.db.exec('SELECT content FROM statement_import_batch_contents WHERE batch_id = ?', [batchId])
    if (!result) return null
    return result.values[0][0] as Uint8Array
  }

  findLines(batchId: number): StatementImportBatchLine[] {
    return this.findLinesWhere('batch_id = ? ORDER BY row_order, id', [batchId])
  }

  findByJournalEntryId(journalEntryId: number): StatementImportBatch[] {
    return this.findBatchesWhere(
      'b.id IN (SELECT batch_id FROM statement_import_batch_lines WHERE journal_entry_id = ?)',
      [journalEntryId],
    )
  }

  private findBatchesWhere(condition: string, params: (string | number)[]): StatementImportBatch[] {
    const [result] = this.db.exec(`${SELECT_BATCH} WHERE ${condition} ORDER BY b.imported_at DESC, b.id DESC`, params)
    if (!result) return []
    return result.values.map((row) => mapBatch(result.columns, row))
  }

  private findLinesWhere(condition: string, params: (string | number)[]): StatementImportBatchLine[] {
    const [result] = this.db.exec(`SELECT * FROM statement_import_batch_lines WHERE ${condition}`, params)
    if (!result) return []
    return result.values.map((row) => mapLine(result.columns, row))
  }
}

function lastInsertRowId(db: Database): number {
  return db.exec('SELECT last_insert_rowid() AS id')[0].values[0][0] as number
}

function mapBatch(columns: string[], values: unknown[]): StatementImportBatch {
  const get = <T,>(name: string): T => values[columns.indexOf(name)] as T
  return {
    id: get<number>('id'),
    targetAccountId: get<number>('target_account_id'),
    targetAccountName: get<string>('target_account_name'),
    mappingLabel: get<string>('mapping_label'),
    ownerMemberName: get<string | null>('owner_member_name'),
    fileName: get<string>('file_name'),
    fileSize: get<number>('file_size'),
    encoding: get<string | null>('encoding'),
    fileSha256: get<string>('file_sha256'),
    csvRowCount: get<number>('csv_row_count'),
    lineCount: get<number>('line_count'),
    importedAt: get<string>('imported_at'),
  }
}

function mapLine(columns: string[], values: unknown[]): StatementImportBatchLine {
  const get = <T,>(name: string): T => values[columns.indexOf(name)] as T
  return {
    id: get<number>('id'),
    batchId: get<number>('batch_id'),
    rowOrder: get<number>('row_order'),
    entryDate: get<string>('entry_date'),
    description: get<string>('description'),
    amount: get<number>('amount'),
    journalEntryId: get<number | null>('journal_entry_id'),
  }
}
