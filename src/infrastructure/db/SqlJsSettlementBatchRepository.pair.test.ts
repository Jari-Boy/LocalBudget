/**
 * 精算バッチの「組」(世帯メンバー + 相手)の統合テスト(計画Issue #340)。
 * 精算バッチは「世帯メンバー(必須) + 相手(世帯メンバーまたは取引先のどちらか1つ。必須)」の組を必ず持つ。
 * 世帯メンバー2人の組はID順に揃えて保存し(順序なし)、組の世帯メンバーは作成後に変更できず、バッチを持つ仕訳行の
 * 世帯メンバーは組に属する人に限られる。取引先の統合では、統合先の取引先へ付け替わる。
 * 外部依存: sql.js(Node上、ネットワークなし)。DDLのCHECK制約・トリガーが期待どおり働くことを実DBで確かめる。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsCounterpartyRepository } from './SqlJsCounterpartyRepository'
import { SqlJsSettlementBatchRepository } from './SqlJsSettlementBatchRepository'

let db: Database
let repository: SqlJsSettlementBatchRepository
let selfId: number
let spouseId: number
let childId: number
let friendId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  repository = new SqlJsSettlementBatchRepository(db)
  selfId = insertMember(db, '自分')
  spouseId = insertMember(db, '妻')
  childId = insertMember(db, '子')
  friendId = insertCounterparty(db, '友達A')
})

describe('create(組の保存)', () => {
  it('世帯メンバーと取引先の組で作成でき、取引先側の組として読み出せる', () => {
    const created = repository.create({
      name: 'サイゼリヤの割勘 / 友達A',
      type: 'expense_splitting',
      householdMemberId: selfId,
      partner: { kind: 'counterparty', id: friendId },
    })

    expect(repository.findById(created.id)).toMatchObject({
      householdMemberId: selfId,
      otherHouseholdMemberId: null,
      counterpartyId: friendId,
    })
  })

  it('世帯メンバー2人の組で作成でき、相手の世帯メンバーとして読み出せる', () => {
    const created = repository.create({
      name: '外食 / 妻',
      type: 'expense_splitting',
      householdMemberId: selfId,
      partner: { kind: 'householdMember', id: spouseId },
    })

    expect(created).toMatchObject({ householdMemberId: selfId, otherHouseholdMemberId: spouseId, counterpartyId: null })
  })

  it('世帯メンバー2人の組は順序なしで、ID順に揃えて保存する(どちらを先に指定しても同じ組になる)', () => {
    const reversed = repository.create({
      name: '外食 / 自分',
      type: 'expense_splitting',
      householdMemberId: spouseId,
      partner: { kind: 'householdMember', id: selfId },
    })

    expect(reversed).toMatchObject({ householdMemberId: selfId, otherHouseholdMemberId: spouseId })
  })

  it('相手が自分自身と同じ世帯メンバーの組は作成できない', () => {
    expect(() =>
      repository.create({
        name: '不正',
        type: 'expense_splitting',
        householdMemberId: selfId,
        partner: { kind: 'householdMember', id: selfId },
      }),
    ).toThrow()
  })
})

describe('DDLの制約(組は必ず1つの形で持つ)', () => {
  it('世帯メンバーが無いバッチは、DBが拒否する', () => {
    expect(() =>
      db.run(`INSERT INTO settlement_batches (name, type, counterparty_id) VALUES ('不正', 'expense_splitting', ?)`, [friendId]),
    ).toThrow()
  })

  it('相手が無い(世帯メンバーだけの)バッチは、DBが拒否する', () => {
    expect(() =>
      db.run(`INSERT INTO settlement_batches (name, type, household_member_id) VALUES ('不正', 'expense_splitting', ?)`, [selfId]),
    ).toThrow(/CHECK constraint failed/)
  })

  it('相手の世帯メンバーと取引先を両方持つバッチは、DBが拒否する', () => {
    expect(() =>
      db.run(
        `INSERT INTO settlement_batches (name, type, household_member_id, other_household_member_id, counterparty_id)
         VALUES ('不正', 'expense_splitting', ?, ?, ?)`,
        [selfId, spouseId, friendId],
      ),
    ).toThrow(/CHECK constraint failed/)
  })

  it('世帯メンバー2人の組がID順でない行は、DBが拒否する(順序なしの組を二重に持たないため)', () => {
    expect(() =>
      db.run(
        `INSERT INTO settlement_batches (name, type, household_member_id, other_household_member_id)
         VALUES ('不正', 'expense_splitting', ?, ?)`,
        [spouseId, selfId],
      ),
    ).toThrow(/CHECK constraint failed/)
  })

  it('同じ組のバッチは、案件ごとに複数作れる', () => {
    const create = (name: string) =>
      repository.create({ name, type: 'expense_splitting', householdMemberId: selfId, partner: { kind: 'counterparty', id: friendId } })

    expect(() => {
      create('外食 / 友達A')
      create('旅行 / 友達A')
    }).not.toThrow()
  })
})

describe('組の世帯メンバーは作成後に変更できない', () => {
  it('世帯メンバーを直接UPDATEで変えようとしても、トリガーが拒否する', () => {
    const batch = createWithCounterparty()

    expect(() => db.run('UPDATE settlement_batches SET household_member_id = ? WHERE id = ?', [spouseId, batch.id])).toThrow(
      /household member/,
    )
  })

  it('相手の世帯メンバーを直接UPDATEで変えようとしても、トリガーが拒否する', () => {
    const batch = repository.create({
      name: '外食 / 妻',
      type: 'expense_splitting',
      householdMemberId: selfId,
      partner: { kind: 'householdMember', id: spouseId },
    })

    expect(() => db.run('UPDATE settlement_batches SET other_household_member_id = ? WHERE id = ?', [childId, batch.id])).toThrow(
      /household member/,
    )
  })

  it('名前・表示用グループ・並び順は、作成後も変更できる', () => {
    const batch = createWithCounterparty()

    const updated = repository.update(batch.id, { name: '改名', sortOrder: 3 })

    expect(updated).toMatchObject({ name: '改名', sortOrder: 3, householdMemberId: selfId, counterpartyId: friendId })
  })
})

describe('取引先の統合', () => {
  it('取引先を統合すると、バッチの相手は統合先の取引先に付け替わる', () => {
    const batch = createWithCounterparty()
    const targetId = insertCounterparty(db, '友達A(正)')

    new SqlJsCounterpartyRepository(db).merge(targetId, [friendId], { deleteSources: true })

    expect(repository.findById(batch.id)?.counterpartyId).toBe(targetId)
  })
})

describe('バッチを持つ仕訳行の世帯メンバー(トリガー)', () => {
  it('組に属する世帯メンバーの行は、バッチに入れられる', () => {
    const batch = createWithCounterparty()

    expect(() => insertBatchLine(db, batch.id, selfId)).not.toThrow()
  })

  it('組に属さない世帯メンバーの行を、バッチに入れようとすると拒否される', () => {
    const batch = createWithCounterparty()

    expect(() => insertBatchLine(db, batch.id, spouseId)).toThrow(/settlement batch/)
  })

  it('世帯メンバー2人の組では、どちらの世帯メンバーの行も入れられ、3人目は拒否される', () => {
    const batch = repository.create({
      name: '外食 / 妻',
      type: 'expense_splitting',
      householdMemberId: selfId,
      partner: { kind: 'householdMember', id: spouseId },
    })

    expect(() => insertBatchLine(db, batch.id, selfId)).not.toThrow()
    expect(() => insertBatchLine(db, batch.id, spouseId)).not.toThrow()
    expect(() => insertBatchLine(db, batch.id, childId)).toThrow(/settlement batch/)
  })

  it('既存の行の世帯メンバーを組に属さない人へ変えて、バッチに残すことは拒否される', () => {
    const batch = createWithCounterparty()
    const lineId = insertBatchLine(db, batch.id, selfId)

    expect(() => db.run('UPDATE journal_lines SET household_member_id = ? WHERE id = ?', [spouseId, lineId])).toThrow(
      /settlement batch/,
    )
  })

  it('既存の行を、組に属さない世帯メンバーのバッチへ付け替えることは拒否される', () => {
    const other = repository.create({
      name: '外食 / 妻',
      type: 'expense_splitting',
      householdMemberId: spouseId,
      partner: { kind: 'householdMember', id: childId },
    })
    const batch = createWithCounterparty()
    const lineId = insertBatchLine(db, batch.id, selfId)

    expect(() => db.run('UPDATE journal_lines SET settlement_batch_id = ? WHERE id = ?', [other.id, lineId])).toThrow(/settlement batch/)
  })

  it('バッチを持たない行は、どの世帯メンバーでも入れられる', () => {
    expect(() => insertBatchLine(db, null, childId)).not.toThrow()
  })
})

function createWithCounterparty() {
  return repository.create({
    name: 'サイゼリヤの割勘 / 友達A',
    type: 'expense_splitting',
    householdMemberId: selfId,
    partner: { kind: 'counterparty', id: friendId },
  })
}

function lastInsertRowId(database: Database): number {
  return database.exec('SELECT last_insert_rowid() AS id')[0].values[0][0] as number
}

function insertMember(database: Database, name: string): number {
  database.run('INSERT INTO household_members (name) VALUES (?)', [name])
  return lastInsertRowId(database)
}

function insertCounterparty(database: Database, name: string): number {
  database.run('INSERT INTO counterparties (name) VALUES (?)', [name])
  return lastInsertRowId(database)
}

/** バッチ(null可)と世帯メンバーを指定して、1行だけの仕訳明細を入れ、その行のidを返す */
function insertBatchLine(database: Database, batchId: number | null, memberId: number): number {
  database.run(`INSERT OR IGNORE INTO accounts (category, name, is_reconcilable) VALUES ('asset', '未収金', 0)`)
  const accountId = database.exec(`SELECT id FROM accounts WHERE name = '未収金'`)[0].values[0][0] as number
  database.run(`INSERT INTO journal_entries (entry_date, household_member_id) VALUES ('2026-07-01', ?)`, [memberId])
  const entryId = lastInsertRowId(database)
  database.run(
    `INSERT INTO journal_lines (journal_entry_id, account_id, household_member_id, settlement_batch_id, side, amount)
     VALUES (?, ?, ?, ?, 'debit', 500)`,
    [entryId, accountId, memberId, batchId],
  )
  return lastInsertRowId(database)
}
