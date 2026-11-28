/**
 * ユーザーが作成した資本(equity)科目(元入金・出資金等、計画Issue #316)が、既存の仕組みと正しく噛み合うことの統合テスト。
 * sql.js(Node上)で、手入力の仕訳で使えること、統合(merge)・削除・有効/無効が通常の科目と同じ規則で動くこと、
 * システム管理の「初期残高」を残高の自動調整が取り違えないこと(元手の仕訳の相手は常に「初期残高」)を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { seedBalanceAdjustmentAccount } from './seedBalanceAdjustmentAccount'
import { seedInitialBalanceAccount } from './seedInitialBalanceAccount'
import { SqlJsAccountBalanceRecordRepository } from './SqlJsAccountBalanceRecordRepository'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'

let db: Database
let accounts: SqlJsAccountRepository
let journal: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let capitalId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  accounts = new SqlJsAccountRepository(db)
  journal = new SqlJsJournalEntryRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '自分' }).id
  seedInitialBalanceAccount(db)
  seedBalanceAdjustmentAccount(db)
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  capitalId = accounts.create({ category: 'equity', name: '元入金', isReconcilable: null }).id
})

/** 現金を借方、指定の科目を貸方にした手入力の仕訳を作る */
function investFrom(creditAccountId: number, amount: number) {
  return journal.create({
    entryDate: '2026-11-01',
    memo: '元入れ',
    householdMemberId: memberId,
    lines: [
      { accountId: cashId, side: 'debit', amount, householdMemberId: memberId },
      { accountId: creditAccountId, side: 'credit', amount, householdMemberId: memberId },
    ],
  })
}

describe('手入力の仕訳', () => {
  it('ユーザー作成の資本科目を、貸方にも借方にも使って保存できる', () => {
    const deposit = investFrom(capitalId, 100000)
    const withdraw = journal.create({
      entryDate: '2026-11-02',
      householdMemberId: memberId,
      lines: [
        { accountId: capitalId, side: 'debit', amount: 30000, householdMemberId: memberId },
        { accountId: cashId, side: 'credit', amount: 30000, householdMemberId: memberId },
      ],
    })

    expect(journal.findById(deposit.id)!.lines.map((l) => l.accountId)).toContain(capitalId)
    expect(journal.findById(withdraw.id)!.lines.map((l) => l.accountId)).toContain(capitalId)
  })
})

describe('統合・削除・有効/無効(通常の科目と同じ規則)', () => {
  it('同じ区分のユーザー作成の資本科目同士は統合でき、仕訳が統合先へ付け替わる', () => {
    const other = accounts.create({ category: 'equity', name: '出資金', isReconcilable: null })
    const entry = investFrom(other.id, 50000)

    accounts.merge(capitalId, [other.id])

    expect(journal.findById(entry.id)!.lines.map((l) => l.accountId)).toContain(capitalId)
  })

  it('ユーザー作成の資本科目を、システム管理の「初期残高」へ統合したり、初期残高から統合したりはできない', () => {
    const system = accounts.findAll().find((a) => a.category === 'equity' && a.isSystemManaged)!

    expect(() => accounts.merge(system.id, [capitalId])).toThrow()
    expect(() => accounts.merge(capitalId, [system.id])).toThrow()
  })

  it('仕訳が使っている資本科目は削除できないが、非アクティブ化はできる', () => {
    investFrom(capitalId, 100000)

    expect(() => accounts.delete(capitalId)).toThrow()
    accounts.deactivate(capitalId)

    expect(accounts.findById(capitalId)!.isActive).toBe(false)
  })

  it('システム管理の「初期残高」は、ユーザー作成の資本科目があっても削除・非アクティブ化できない', () => {
    const system = accounts.findAll().find((a) => a.category === 'equity' && a.isSystemManaged)!

    expect(() => accounts.delete(system.id)).toThrow()
    expect(() => accounts.deactivate(system.id)).toThrow()
  })
})

describe('残高の自動調整との関係', () => {
  it('ユーザー作成の資本科目があっても、元手の仕訳の相手科目は常にシステム管理の「初期残高」になる', () => {
    new SqlJsAccountBalanceRecordRepository(db).create({ accountId: cashId, recordDate: '2026-01-10', balance: 10000 })

    const autoEntry = journal.findAll().find((e) => e.sourceType === 'auto_balance_adjustment')!
    const system = accounts.findAll().find((a) => a.category === 'equity' && a.isSystemManaged)!
    expect(autoEntry.lines.map((l) => l.accountId)).toContain(system.id)
    expect(autoEntry.lines.map((l) => l.accountId)).not.toContain(capitalId)
  })

  it('資本科目を使う手入力の仕訳は、元手の仕訳として扱われない(自動調整の再計算で消えも変わりもしない)', () => {
    const entry = investFrom(capitalId, 100000)
    new SqlJsAccountBalanceRecordRepository(db).create({ accountId: cashId, recordDate: '2026-11-01', balance: 100000 })

    expect(journal.findById(entry.id)).not.toBeNull()
    expect(journal.findAll().filter((e) => e.sourceType === 'auto_balance_adjustment')).toHaveLength(0)
  })
})
