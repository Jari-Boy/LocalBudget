/**
 * SqlJsJournalEntryDraftRepository の統合テスト。
 * sql.js(SQLite WASM)をNode上で実際に動かし、docs/domain/journal.md 3章に定義された
 * 仕訳の下書き(journal_entry_drafts/journal_entry_draft_lines)の作成・参照・更新
 * (バランス検証・必須項目チェックなしでの入力途中状態の保存)・破棄、および確定操作
 * (JournalEntryRepository.create経由での通常のバランス検証・is_reconcilable記帳制限を
 * 受けたうえでの仕訳化、成功時の下書き削除・失敗時の下書き非削除)を検証する。
 * 起票者(household_member_id)は下書き段階では未入力状態を許容するためNULL可だが
 * (計画Issue #88、journal_entries.household_member_idと異なりバランス制約と同様に
 * 下書き段階では必須化の対象外、docs/domain/journal.md 3章)、確定時にはJournalEntryRepository
 * 側のNOT NULL制約により必須となることもあわせて検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'
import { SqlJsJournalEntryDraftRepository } from './SqlJsJournalEntryDraftRepository'
import { UnbalancedJournalEntryError } from '../../domain/journal/UnbalancedJournalEntryError'
import { JournalLineHouseholdMemberRequiredError } from '../../domain/journal/JournalLineHouseholdMemberRequiredError'
import { SettlementBatchOnNonAdvanceAccountError } from '../../domain/journal/SettlementBatchOnNonAdvanceAccountError'
import { SettlementBatchClosedError } from '../../domain/journal/SettlementBatchClosedError'
import { SettlementBatchMemberMismatchError } from '../../domain/journal/SettlementBatchMemberMismatchError'
import { SqlJsSettlementBatchRepository } from './SqlJsSettlementBatchRepository'

let db: Database
let repository: SqlJsJournalEntryDraftRepository
let journalEntryRepository: SqlJsJournalEntryRepository
let foodExpenseAccountId: number
let cashAccountId: number
let householdMemberId: number
let payableAccountId: number
let batchId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  const accounts = new SqlJsAccountRepository(db)
  repository = new SqlJsJournalEntryDraftRepository(db)
  journalEntryRepository = new SqlJsJournalEntryRepository(db)

  foodExpenseAccountId = accounts.create({
    category: 'expense',
    name: '食費',
    isReconcilable: null,
  }).id
  cashAccountId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  householdMemberId = new SqlJsHouseholdMemberRepository(db).create({ name: '自分' }).id
  payableAccountId = accounts.create({
    category: 'liability',
    name: '未払金',
    isReconcilable: false,
    isSystemManaged: true,
  }).id
  db.run(`INSERT INTO counterparties (name) VALUES ('テスト相手')`)
  db.run(
    `INSERT INTO settlement_batches (name, type, household_member_id, counterparty_id)
     VALUES ('旅行', 'expense_splitting', ?, (SELECT id FROM counterparties WHERE name = 'テスト相手'))`,
    [householdMemberId],
  )
  batchId = db.exec('SELECT last_insert_rowid()')[0].values[0][0] as number
})

describe('create / findById', () => {
  it('全フィールドが未入力の下書きを作成する', () => {
    const created = repository.create({})

    expect(created.purpose).toBe('manual_entry')
    expect(created.entryDate).toBeNull()
    expect(created.memo).toBeNull()
    expect(created.currency).toBeNull()
    expect(created.householdMemberId).toBeNull()
    expect(created.lines).toHaveLength(0)
  })

  it('起票者(householdMemberId)を指定して下書きを作成できる', () => {
    const created = repository.create({ householdMemberId })

    expect(repository.findById(created.id)?.householdMemberId).toBe(householdMemberId)
  })

  it('一部だけ入力された明細(借方のみ入力済み)を持つ下書きを作成する', () => {
    const created = repository.create({
      entryDate: '2026-07-20',
      lines: [{ accountId: foodExpenseAccountId, side: 'debit', amount: 3000 }],
    })

    const found = repository.findById(created.id)
    expect(found?.entryDate).toBe('2026-07-20')
    expect(found?.lines).toHaveLength(1)
    expect(found?.lines[0]).toMatchObject({
      accountId: foodExpenseAccountId,
      side: 'debit',
      amount: 3000,
    })
  })

  it('全フィールドが未入力の明細を持つ下書きを作成する', () => {
    const created = repository.create({
      lines: [{}],
    })

    const found = repository.findById(created.id)
    expect(found?.lines[0]).toMatchObject({
      accountId: null,
      side: null,
      amount: null,
    })
  })

  it('存在しないidに対してはnullを返す', () => {
    expect(repository.findById(9999)).toBeNull()
  })
})

describe('findAll', () => {
  it('作成した全ての下書きを返す', () => {
    repository.create({ memo: '下書き1' })
    repository.create({ memo: '下書き2' })

    expect(repository.findAll()).toHaveLength(2)
  })
})

describe('update(バランス検証なしの全差し替え)', () => {
  it('バランス検証を一切行わずにフィールド・明細を全差し替えする', () => {
    const created = repository.create({
      memo: '当初の内容',
      lines: [{ accountId: foodExpenseAccountId, side: 'debit', amount: 1000 }],
    })

    const updated = repository.update(created.id, {
      entryDate: '2026-07-21',
      memo: '更新後の内容',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, side: 'debit', amount: 5000 },
        { accountId: cashAccountId, side: 'credit', amount: 3000 },
      ],
    })

    expect(updated.memo).toBe('更新後の内容')
    expect(updated.entryDate).toBe('2026-07-21')
    expect(updated.householdMemberId).toBe(householdMemberId)
    expect(updated.lines).toHaveLength(2)
  })
})

describe('delete', () => {
  it('下書きとその明細を破棄する', () => {
    const created = repository.create({
      lines: [{ accountId: foodExpenseAccountId, side: 'debit', amount: 1000 }],
    })

    repository.delete(created.id)

    expect(repository.findById(created.id)).toBeNull()
  })
})

describe('confirm', () => {
  it('完成した下書きをJournalEntryRepository経由で仕訳に変換し、成功時は下書きを削除する', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      memo: 'スーパーで食材購入',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 3000 },
      ],
    })

    const confirmed = repository.confirm(created.id, journalEntryRepository)

    expect(confirmed.entryDate).toBe('2026-07-22')
    expect(confirmed.householdMemberId).toBe(householdMemberId)
    expect(confirmed.lines).toHaveLength(2)
    expect(journalEntryRepository.findById(confirmed.id)).not.toBeNull()
    expect(repository.findById(created.id)).toBeNull()
  })

  it('世帯メンバーが入っていない明細行がある下書きは、確定を拒否して下書きを残す(計画Issue #169)', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, side: 'credit', amount: 3000 },
      ],
    })

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow(
      JournalLineHouseholdMemberRequiredError,
    )

    expect(repository.findById(created.id)).not.toBeNull()
    expect(journalEntryRepository.findAll()).toHaveLength(0)
  })

  it('世帯メンバーが未入力でも、科目・貸借・金額が揃っていない明細行(末尾の空行)は確定の対象外なので拒否しない', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 3000 },
        { accountId: foodExpenseAccountId },
      ],
    })

    expect(repository.confirm(created.id, journalEntryRepository).lines).toHaveLength(2)
  })

  it('下書きの明細が貸借不一致の場合はUnbalancedJournalEntryErrorをスローし、下書きを残す', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 2000 },
      ],
    })

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow(
      UnbalancedJournalEntryError,
    )

    expect(repository.findById(created.id)).not.toBeNull()
    expect(journalEntryRepository.findAll()).toHaveLength(0)
  })

  it('全項目が未入力の明細(UI側が常に保つ末尾の空行、計画Issue #125)が含まれていても、その行は除外して確定できる', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 3000 },
        {},
      ],
    })

    const confirmed = repository.confirm(created.id, journalEntryRepository)

    expect(confirmed.lines).toHaveLength(2)
    expect(repository.findById(created.id)).toBeNull()
  })

  it('起票者(householdMemberId)が未入力のまま確定しようとするとエラーになり、下書きを残す(計画Issue #88)', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 3000 },
      ],
    })

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow()

    expect(repository.findById(created.id)).not.toBeNull()
    expect(journalEntryRepository.findAll()).toHaveLength(0)
  })
})

describe('下書きのコメント(comment、計画Issue #144)', () => {
  it('commentを指定して作成すると保存され、省略するとnullになる', () => {
    expect(repository.create({ comment: '後で確認' }).comment).toBe('後で確認')
    expect(repository.create({}).comment).toBeNull()
  })

  it('updateでcommentを変更でき、指定しない場合は既存の値を維持する', () => {
    const created = repository.create({ comment: '変更前' })
    expect(repository.update(created.id, { memo: '摘要だけ変更' }).comment).toBe('変更前')
    expect(repository.update(created.id, { comment: '変更後' }).comment).toBe('変更後')
    expect(repository.update(created.id, { comment: null }).comment).toBeNull()
  })

  it('確定すると下書きのコメントが仕訳に引き継がれる', () => {
    const created = repository.create({
      entryDate: '2026-07-22',
      comment: '引き継ぐコメント',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 3000 },
      ],
    })
    const confirmed = repository.confirm(created.id, journalEntryRepository)
    expect(confirmed.comment).toBe('引き継ぐコメント')
  })
})

describe('下書き明細の精算バッチ(settlementBatchId、計画Issue #387)', () => {
  const batchLines = () => [
    { accountId: foodExpenseAccountId, householdMemberId, side: 'debit' as const, amount: 3000 },
    { accountId: payableAccountId, householdMemberId, side: 'credit' as const, amount: 3000, settlementBatchId: batchId },
  ]

  it('精算バッチを付けた明細を保存すると、読み戻しても精算バッチが残り、付けていない明細はnullになる', () => {
    const created = repository.create({ householdMemberId, lines: batchLines() })

    expect(created.lines.map((l) => l.settlementBatchId)).toEqual([null, batchId])
    expect(repository.findById(created.id)!.lines[1].settlementBatchId).toBe(batchId)
  })

  it('updateで明細を差し替えても、精算バッチが保存される', () => {
    const created = repository.create({ householdMemberId, lines: [] })

    const updated = repository.update(created.id, { lines: batchLines() })

    expect(updated.lines[1].settlementBatchId).toBe(batchId)
  })

  it('確定すると、仕訳の明細に精算バッチのタグが付く', () => {
    const created = repository.create({ entryDate: '2026-12-01', householdMemberId, lines: batchLines() })

    const confirmed = repository.confirm(created.id, journalEntryRepository)

    expect(confirmed.lines.find((l) => l.accountId === payableAccountId)!.settlementBatchId).toBe(batchId)
    const saved = journalEntryRepository.findById(confirmed.id)!
    expect(saved.lines.find((l) => l.accountId === payableAccountId)!.settlementBatchId).toBe(batchId)
    expect(saved.lines.find((l) => l.accountId === foodExpenseAccountId)!.settlementBatchId).toBeNull()
  })

  it('精算バッチを付けていない下書きは、従来どおり確定できる', () => {
    const created = repository.create({
      entryDate: '2026-12-01',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 100 },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 100 },
      ],
    })

    const confirmed = repository.confirm(created.id, journalEntryRepository)

    expect(confirmed.lines.every((l) => l.settlementBatchId === null)).toBe(true)
  })

  it('立替金・未払金以外の科目に精算バッチを付けた下書きは保存できて、確定は拒否され、下書きが残る', () => {
    const created = repository.create({
      entryDate: '2026-12-01',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 100, settlementBatchId: batchId },
        { accountId: cashAccountId, householdMemberId, side: 'credit', amount: 100 },
      ],
    })
    expect(created.lines[0].settlementBatchId).toBe(batchId)

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow(SettlementBatchOnNonAdvanceAccountError)
    expect(repository.findById(created.id)).not.toBeNull()
  })

  it('バッチの組に属さない世帯メンバーの明細の下書きは保存できて、確定はSettlementBatchMemberMismatchErrorで拒否され、下書きが残り仕訳は作られない', () => {
    const otherMemberId = new SqlJsHouseholdMemberRepository(db).create({ name: '別の人' }).id
    const created = repository.create({
      entryDate: '2026-12-01',
      householdMemberId,
      lines: [
        { accountId: foodExpenseAccountId, householdMemberId, side: 'debit', amount: 3000 },
        { accountId: payableAccountId, householdMemberId: otherMemberId, side: 'credit', amount: 3000, settlementBatchId: batchId },
      ],
    })
    expect(created.lines[1].settlementBatchId).toBe(batchId)

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow(SettlementBatchMemberMismatchError)

    expect(repository.findById(created.id)!.lines[1].settlementBatchId).toBe(batchId)
    expect(journalEntryRepository.findAll()).toHaveLength(0)
  })

  it('クローズ済みの精算バッチを参照する下書きの確定は、SettlementBatchClosedErrorで止まり、バッチも下書きも残る', () => {
    const created = repository.create({ entryDate: '2026-12-01', householdMemberId, lines: batchLines() })
    new SqlJsSettlementBatchRepository(db).deactivate(batchId)

    expect(() => repository.confirm(created.id, journalEntryRepository)).toThrow(SettlementBatchClosedError)

    const left = repository.findById(created.id)!
    expect(left.lines[1].settlementBatchId).toBe(batchId)
    expect(journalEntryRepository.findAll()).toHaveLength(0)
  })

  it('精算バッチを削除すると、下書き明細の参照だけが外れ(NULL)、削除は外部キーで失敗しない', () => {
    const created = repository.create({ householdMemberId, lines: batchLines() })

    new SqlJsSettlementBatchRepository(db).delete(batchId)

    const left = repository.findById(created.id)!
    expect(left.lines).toHaveLength(2)
    expect(left.lines[1].settlementBatchId).toBeNull()
  })
})
