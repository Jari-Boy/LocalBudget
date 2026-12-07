import type { Database } from 'sql.js'
import type {
  CreateSettlementBatchInput,
  SettlementBatch,
  SettlementBatchType,
  UpdateSettlementBatchInput,
} from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'

/**
 * SettlementBatchRepository(ドメイン層のポート)のsql.js実装。
 * typeのCHECK制約・紐づく仕訳明細が存在するバッチの物理削除禁止トリガー等のドメインルールは
 * DDL側(docs/schema/settlement_batches.sql)で強制されるため、ここでは制約違反時にsql.jsの
 * 例外がそのまま呼び出し元に伝播する(計画Issue #133)。
 */
export class SqlJsSettlementBatchRepository implements SettlementBatchRepository {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  create(input: CreateSettlementBatchInput): SettlementBatch {
    const { householdMemberId, otherHouseholdMemberId, counterpartyId } = toPairColumns(input.householdMemberId, input.partner)
    this.db.run(
      `INSERT INTO settlement_batches
         (name, type, household_member_id, other_household_member_id, counterparty_id, settlement_batch_group_id, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.name,
        input.type,
        householdMemberId,
        otherHouseholdMemberId,
        counterpartyId,
        input.settlementBatchGroupId ?? null,
        input.sortOrder ?? 0,
      ],
    )
    return this.findById(lastInsertRowId(this.db))!
  }

  findById(id: number): SettlementBatch | null {
    const [result] = this.db.exec('SELECT * FROM settlement_batches WHERE id = ?', [id])
    if (!result) return null
    return mapRowToSettlementBatch(result.columns, result.values[0])
  }

  findAll(): SettlementBatch[] {
    const [result] = this.db.exec('SELECT * FROM settlement_batches ORDER BY id')
    if (!result) return []
    return result.values.map((values) => mapRowToSettlementBatch(result.columns, values))
  }

  update(id: number, input: UpdateSettlementBatchInput): SettlementBatch {
    const current = this.findById(id)
    if (!current) {
      throw new Error(`settlement batch not found: ${id}`)
    }
    this.db.run(
      'UPDATE settlement_batches SET name = ?, settlement_batch_group_id = ?, sort_order = ? WHERE id = ?',
      [
        input.name === undefined ? current.name : input.name,
        input.settlementBatchGroupId === undefined ? current.settlementBatchGroupId : input.settlementBatchGroupId,
        input.sortOrder === undefined ? current.sortOrder : input.sortOrder,
        id,
      ],
    )
    return this.findById(id)!
  }

  delete(id: number): void {
    this.db.run('DELETE FROM settlement_batches WHERE id = ?', [id])
  }

  deactivate(id: number): SettlementBatch {
    this.db.run('UPDATE settlement_batches SET is_active = 0 WHERE id = ?', [id])
    return this.findById(id)!
  }

  activate(id: number): SettlementBatch {
    this.db.run('UPDATE settlement_batches SET is_active = 1 WHERE id = ?', [id])
    return this.findById(id)!
  }

  recordCloseEntries(batchId: number, journalEntryIds: readonly number[]): void {
    for (const entryId of journalEntryIds) {
      this.db.run('INSERT INTO settlement_batch_close_entries (settlement_batch_id, journal_entry_id) VALUES (?, ?)', [
        batchId,
        entryId,
      ])
    }
  }

  findCloseEntryIds(batchId: number): number[] {
    const [result] = this.db.exec(
      'SELECT journal_entry_id FROM settlement_batch_close_entries WHERE settlement_batch_id = ? ORDER BY journal_entry_id',
      [batchId],
    )
    return result ? result.values.map((row) => row[0] as number) : []
  }
}

function lastInsertRowId(db: Database): number {
  return db.exec('SELECT last_insert_rowid() AS id')[0].values[0][0] as number
}

/**
 * 組を保存用の3列に直す。世帯メンバー2人の組は順序なしなので、ID順に揃える(DBのCHECKは順序違いを拒否する)。
 * 同じ世帯メンバーどうしの組は、揃えても household_member_id < other_household_member_id を満たさずDBが拒否する。
 */
function toPairColumns(
  householdMemberId: number,
  partner: CreateSettlementBatchInput['partner'],
): { householdMemberId: number; otherHouseholdMemberId: number | null; counterpartyId: number | null } {
  if (partner.kind === 'counterparty') {
    return { householdMemberId, otherHouseholdMemberId: null, counterpartyId: partner.id }
  }
  return {
    householdMemberId: Math.min(householdMemberId, partner.id),
    otherHouseholdMemberId: Math.max(householdMemberId, partner.id),
    counterpartyId: null,
  }
}

function mapRowToSettlementBatch(columns: string[], values: unknown[]): SettlementBatch {
  const get = <T,>(name: string): T => values[columns.indexOf(name)] as T
  return {
    id: get<number>('id'),
    name: get<string>('name'),
    type: get<SettlementBatchType>('type'),
    householdMemberId: get<number>('household_member_id'),
    otherHouseholdMemberId: get<number | null>('other_household_member_id'),
    counterpartyId: get<number | null>('counterparty_id'),
    isActive: get<number>('is_active') === 1,
    settlementBatchGroupId: get<number | null>('settlement_batch_group_id'),
    sortOrder: get<number>('sort_order'),
    createdAt: get<string>('created_at'),
    updatedAt: get<string>('updated_at'),
  }
}
