import type { Database } from 'sql.js'
import type { ExpenseSplitDraft, ExpenseSplitDraftOrigin, ExpenseSplitSnapshot } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { ExpenseSplitDraftRepository } from '../../domain/expense-splitting/ExpenseSplitDraftRepository'

/** 同じ秒に作った下書きでも、あとに作ったものを先にするため、保存日時のあとにidで並べる */
const DRAFT_ORDER = 'ORDER BY updated_at DESC, id DESC'

/**
 * ExpenseSplitDraftRepository(割勘の下書き、計画Issue #410)のsql.js実装。
 * スナップショットは expense_split_snapshots にJSONで持つ(docs/schema/journal.sql)。割勘仕訳に結びつくもの(origin = 'recorded')は
 * SqlJsJournalEntryRepository.create が仕訳と同じトランザクションで書く。ここは下書き(manual・cancelled)の読み書きと、
 * 取り消しでの昇格を受け持つ。
 */
export class SqlJsExpenseSplitDraftRepository implements ExpenseSplitDraftRepository {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  findAll(): ExpenseSplitDraft[] {
    const [result] = this.db.exec(`SELECT * FROM expense_split_snapshots WHERE origin != 'recorded' ${DRAFT_ORDER}`)
    return result === undefined ? [] : result.values.map((row) => this.toDraft(result.columns, row))
  }

  findById(id: number): ExpenseSplitDraft | null {
    const [result] = this.db.exec("SELECT * FROM expense_split_snapshots WHERE id = ? AND origin != 'recorded'", [id])
    return result === undefined ? null : this.toDraft(result.columns, result.values[0])
  }

  findRecordedEntryIds(): number[] {
    const [result] = this.db.exec(
      "SELECT split_entry_id FROM expense_split_snapshots WHERE origin = 'recorded' ORDER BY split_entry_id",
    )
    return result === undefined ? [] : result.values.map((row) => row[0] as number)
  }

  create(snapshot: ExpenseSplitSnapshot): ExpenseSplitDraft {
    this.db.run("INSERT INTO expense_split_snapshots (split_entry_id, origin, snapshot) VALUES (NULL, 'manual', ?)", [
      JSON.stringify(snapshot),
    ])
    const id = this.db.exec('SELECT last_insert_rowid()')[0].values[0][0] as number
    return this.findById(id) as ExpenseSplitDraft
  }

  update(id: number, snapshot: ExpenseSplitSnapshot): ExpenseSplitDraft {
    if (this.findById(id) === null) throw new Error(`割勘の下書き(id=${id})が見つかりません`)
    this.db.run("UPDATE expense_split_snapshots SET snapshot = ?, updated_at = datetime('now') WHERE id = ?", [
      JSON.stringify(snapshot),
      id,
    ])
    return this.findById(id) as ExpenseSplitDraft
  }

  promoteRecordedToDraft(splitEntryId: number): ExpenseSplitDraft | null {
    const [found] = this.db.exec(
      "SELECT id FROM expense_split_snapshots WHERE split_entry_id = ? AND origin = 'recorded'",
      [splitEntryId],
    )
    if (found === undefined) return null
    const id = found.values[0][0] as number
    // 仕訳との結びつきを外す。外さずに仕訳を消すと、スナップショットも連鎖して消える。下書きの保存日時は、取り消した時刻にする
    this.db.run(
      "UPDATE expense_split_snapshots SET origin = 'cancelled', split_entry_id = NULL, updated_at = datetime('now') WHERE id = ?",
      [id],
    )
    return this.findById(id)
  }

  delete(id: number): void {
    this.db.run("DELETE FROM expense_split_snapshots WHERE id = ? AND origin != 'recorded'", [id])
  }

  deleteRecorded(splitEntryId: number): void {
    this.db.run("DELETE FROM expense_split_snapshots WHERE split_entry_id = ? AND origin = 'recorded'", [splitEntryId])
  }

  private toDraft(columns: string[], row: unknown[]): ExpenseSplitDraft {
    const get = <T,>(name: string): T => row[columns.indexOf(name)] as T
    return {
      id: get<number>('id'),
      origin: get<ExpenseSplitDraftOrigin>('origin'),
      snapshot: JSON.parse(get<string>('snapshot')) as ExpenseSplitSnapshot,
      createdAt: get<string>('created_at'),
      updatedAt: get<string>('updated_at'),
    }
  }
}
