/**
 * SqlJsSettlementBatchRepository の統合テスト。
 * sql.js(SQLite WASM)をNode上で実際に動かし、docs/domain/settlement.md・
 * docs/schema/settlement_batches.sql に定義された精算バッチの作成・参照・削除と、
 * DDL側のCHECK制約・トリガーが期待通り機能することを検証する(計画Issue #133)。
 * 精算バッチの組(世帯メンバー + 相手)の保存・制約・トリガーは SqlJsSettlementBatchRepository.pair.test.ts で検証する
 * (計画Issue #340)。ここでは、組を持つバッチの作成・参照・更新・クローズ・削除を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsSettlementBatchRepository } from './SqlJsSettlementBatchRepository'

let db: Database
let repository: SqlJsSettlementBatchRepository
let selfId: number
let otherMemberId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  repository = new SqlJsSettlementBatchRepository(db)
  selfId = insertMember(db, '自分')
  otherMemberId = insertMember(db, '妻')
})

/** 世帯メンバー2人(自分と妻)の組のバッチを作る */
function createBatch(name: string, extra: Partial<Parameters<SqlJsSettlementBatchRepository['create']>[0]> = {}) {
  return repository.create({
    name,
    type: 'expense_splitting',
    householdMemberId: selfId,
    partner: { kind: 'householdMember', id: otherMemberId },
    ...extra,
  })
}

describe('create / findById', () => {
  it('世帯メンバー2人の組(世帯内の割勘)で精算バッチを作成する', () => {
    const created = createBatch('6月生活費')

    const found = repository.findById(created.id)

    expect(found).toMatchObject({
      id: created.id,
      name: '6月生活費',
      type: 'expense_splitting',
      householdMemberId: selfId,
      otherHouseholdMemberId: otherMemberId,
      counterpartyId: null,
    })
  })

  it('世帯メンバーと取引先の組(世帯外の相手との割勘)で精算バッチを作成する', () => {
    const counterpartyId = insertCounterparty(db, '田中さん')

    const created = createBatch('田中さんとの飲み代', { partner: { kind: 'counterparty', id: counterpartyId } })

    expect(created).toMatchObject({ householdMemberId: selfId, otherHouseholdMemberId: null, counterpartyId })
  })

  it('廃止した種別installment(分割払い)はDDLのCHECK制約で拒否する(計画Issue #167)', () => {
    expect(() =>
      db.run(
        `INSERT INTO settlement_batches (name, type, household_member_id, other_household_member_id) VALUES ('スマホ24回払い', 'installment', ?, ?)`,
        [selfId, otherMemberId],
      ),
    ).toThrow(/CHECK constraint failed/)
  })

  it('存在しないidに対してはnullを返す', () => {
    expect(repository.findById(9999)).toBeNull()
  })
})

describe('update', () => {
  it('バッチ名を変更でき、名前だけを変えても組は保たれる(計画Issue #153)', () => {
    const counterpartyId = insertCounterparty(db, '田中さん')
    const created = createBatch('田中さんとの飲み代', { partner: { kind: 'counterparty', id: counterpartyId } })

    const updated = repository.update(created.id, { name: '10月分 飲み代' })

    expect(updated).toMatchObject({ name: '10月分 飲み代', householdMemberId: selfId, counterpartyId })
  })

  it('存在しないバッチの更新は例外になる', () => {
    expect(() => repository.update(9999, { name: 'x' })).toThrow(/not found/)
  })
})

describe('クローズ(is_active、計画Issue #249)', () => {
  it('作成した精算バッチは、クローズされていない(isActive = true)', () => {
    const created = createBatch('10月の割勘')

    expect(created.isActive).toBe(true)
  })

  it('deactivateでクローズ済み(isActive = false)になり、activateでクローズされていない状態に戻る', () => {
    const created = createBatch('10月の割勘')

    expect(repository.deactivate(created.id).isActive).toBe(false)
    expect(repository.findById(created.id)?.isActive).toBe(false)
    expect(repository.activate(created.id).isActive).toBe(true)
  })

  it('クローズしても、バッチ名と組は変わらない', () => {
    const counterpartyId = insertCounterparty(db, '田中さん')
    const created = createBatch('飲み代', { partner: { kind: 'counterparty', id: counterpartyId } })

    const closed = repository.deactivate(created.id)

    expect(closed).toMatchObject({ name: '飲み代', counterpartyId })
  })
})

describe('クローズ時の振替仕訳の記録', () => {
  it('記録した仕訳のidを、バッチごとに取り出せる', () => {
    const a = createBatch('A')
    const b = createBatch('B')
    const [e1, e2, e3] = insertEntries(db, 3)

    repository.recordCloseEntries(a.id, [e1, e2])
    repository.recordCloseEntries(b.id, [e3])

    expect(repository.findCloseEntryIds(a.id)).toEqual([e1, e2])
    expect(repository.findCloseEntryIds(b.id)).toEqual([e3])
  })

  it('記録が無いバッチは空配列を返す', () => {
    const a = createBatch('A')

    expect(repository.findCloseEntryIds(a.id)).toEqual([])
  })

  it('記録した仕訳を削除すると、記録からも消える', () => {
    const a = createBatch('A')
    const [e1, e2] = insertEntries(db, 2)
    repository.recordCloseEntries(a.id, [e1, e2])

    db.run('DELETE FROM journal_entries WHERE id = ?', [e1])

    expect(repository.findCloseEntryIds(a.id)).toEqual([e2])
  })
})

describe('findAll', () => {
  it('作成した全ての精算バッチを返す', () => {
    createBatch('6月生活費')
    createBatch('旅行の割勘')

    const all = repository.findAll()

    expect(all.map((b) => b.name)).toEqual(expect.arrayContaining(['6月生活費', '旅行の割勘']))
  })
})

describe('delete', () => {
  it('紐づく仕訳明細が0件の精算バッチは物理削除できる', () => {
    const created = createBatch('紐づく仕訳がないバッチ')

    repository.delete(created.id)

    expect(repository.findById(created.id)).toBeNull()
  })

  it('journal_linesから参照されている精算バッチの削除は拒否される', () => {
    const batch = createBatch('紐づく仕訳があるバッチ')
    const accountId = insertAccount(db, 'asset', '立替金')
    const memberId = selfId
    db.run(`INSERT INTO journal_entries (entry_date, household_member_id) VALUES ('2026-07-01', ?)`, [memberId])
    const entryId = lastInsertRowId(db)
    db.run(
      `INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, settlement_batch_id, side, amount)
       VALUES (?, ?, ?, ?, 'debit', 500)`,
      [entryId, accountId, memberId, batch.id],
    )

    expect(() => repository.delete(batch.id)).toThrow()
  })
})

function lastInsertRowId(database: Database): number {
  return database.exec('SELECT last_insert_rowid() AS id')[0].values[0][0] as number
}

function insertAccount(database: Database, category: string, name: string): number {
  database.run(`INSERT INTO accounts (category, name, is_reconcilable) VALUES (?, ?, 0)`, [category, name])
  return lastInsertRowId(database)
}

function insertCounterparty(database: Database, name: string): number {
  database.run(`INSERT INTO counterparties (name) VALUES (?)`, [name])
  return lastInsertRowId(database)
}

function insertMember(database: Database, name: string): number {
  database.run('INSERT INTO household_members (name) VALUES (?)', [name])
  return lastInsertRowId(database)
}

function insertEntries(database: Database, count: number): number[] {
  const memberId = selfId
  return Array.from({ length: count }, () => {
    database.run(`INSERT INTO journal_entries (entry_date, household_member_id) VALUES ('2026-07-01', ?)`, [memberId])
    return lastInsertRowId(database)
  })
}
