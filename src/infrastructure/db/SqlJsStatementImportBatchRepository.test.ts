/**
 * SqlJsStatementImportBatchRepository の統合テスト(計画Issue #417)。
 * sql.js をNode上で実際に動かし、取込バッチ(取込んだCSVの記録)・原本CSV(BLOB)・取込した明細(行)について、
 * 作成・参照と、「取込後は修正も削除もできない」ことを検証する。
 *  - 仕訳を削除しても、証憑の行は残り、仕訳への参照だけがNULLになる
 *  - バッチ・原本・行の UPDATE / DELETE は DB のトリガーが拒否する(ただし仕訳への参照を外す更新と、取込先の統合は通す)
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'
import { SqlJsStatementImportBatchRepository } from './SqlJsStatementImportBatchRepository'

let db: Database
let repository: SqlJsStatementImportBatchRepository
let cardAccountId: number
let foodAccountId: number
let memberId: number

const csvBytes = new TextEncoder().encode('利用日,利用店名,利用金額\n2026/11/28,セブン,1240\n')

function createBatch(overrides: Partial<Parameters<SqlJsStatementImportBatchRepository['create']>[0]> = {}) {
  return repository.create({
    targetAccountId: cardAccountId,
    targetAccountName: '楽天カード',
    mappingLabel: '楽天カード 確定',
    ownerMemberName: '自分',
    fileName: 'rakuten_202611.csv',
    fileSize: csvBytes.length,
    encoding: 'utf-8',
    fileSha256: 'a'.repeat(64),
    csvRowCount: 3,
    content: csvBytes,
    ...overrides,
  })
}

function createEntry(): number {
  return new SqlJsJournalEntryRepository(db).create({
    entryDate: '2026-11-28',
    memo: 'セブン',
    sourceType: 'external_import',
    householdMemberId: memberId,
    lines: [
      { householdMemberId: memberId, accountId: foodAccountId, side: 'debit', amount: 1240 },
      { householdMemberId: memberId, accountId: cardAccountId, side: 'credit', amount: 1240 },
    ],
  }).id
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  const accounts = new SqlJsAccountRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '自分' }).id
  cardAccountId = accounts.create({ category: 'liability', name: '楽天カード', isReconcilable: true }).id
  foodAccountId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  repository = new SqlJsStatementImportBatchRepository(db)
})

describe('作成と参照', () => {
  it('バッチを作ると、記録した内容と取込日時が返り、取込した明細は0件で始まる', () => {
    const batch = createBatch()
    expect(batch).toMatchObject({
      targetAccountId: cardAccountId,
      targetAccountName: '楽天カード',
      mappingLabel: '楽天カード 確定',
      ownerMemberName: '自分',
      fileName: 'rakuten_202611.csv',
      fileSha256: 'a'.repeat(64),
      csvRowCount: 3,
      lineCount: 0,
    })
    expect(batch.importedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  it('取込日時を指定すると、その値で記録する(同じ取込の行と値をそろえるため)', () => {
    expect(createBatch({ importedAt: '2026-12-16 09:41:00' }).importedAt).toBe('2026-12-16 09:41:00')
  })

  it('原本CSVの生バイトを、そのまま取り出せる', () => {
    const batch = createBatch()
    expect(repository.findContent(batch.id)).toEqual(csvBytes)
  })

  it('原本を持たないバッチ(content を省略)は、取り出すと null', () => {
    const batch = createBatch({ content: undefined })
    expect(repository.findContent(batch.id)).toBeNull()
  })

  it('findByIdは存在しなければnull。findAllは取込日時の新しい順で、取込した明細の件数を持つ', () => {
    const older = createBatch({ fileName: 'old.csv', importedAt: '2026-12-01 10:00:00' })
    const newer = createBatch({ fileName: 'new.csv', importedAt: '2026-12-16 09:41:00' })
    repository.addLine({ batchId: newer.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: createEntry() })

    expect(repository.findById(9999)).toBeNull()
    expect(repository.findById(older.id)?.fileName).toBe('old.csv')
    expect(repository.findAll().map((b) => [b.fileName, b.lineCount])).toEqual([
      ['new.csv', 1],
      ['old.csv', 0],
    ])
  })

  it('ハッシュで探すと、取込先が違うバッチも見つかる', () => {
    const other = new SqlJsAccountRepository(db).create({ category: 'liability', name: '三井住友カード', isReconcilable: true }).id
    createBatch()
    createBatch({ targetAccountId: other, targetAccountName: '三井住友カード' })
    createBatch({ fileSha256: 'b'.repeat(64) })
    expect(repository.findBySha256('a'.repeat(64)).map((b) => b.targetAccountName).sort()).toEqual(['三井住友カード', '楽天カード'])
  })

  it('行は、バッチごとにCSVの行の順で取り出せる', () => {
    const batch = createBatch()
    repository.addLine({ batchId: batch.id, rowOrder: 1, entryDate: '2026-11-29', description: 'AMAZON', amount: -3980, journalEntryId: null })
    repository.addLine({ batchId: batch.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: null })
    expect(repository.findLines(batch.id).map((l) => l.description)).toEqual(['セブン', 'AMAZON'])
  })

  it('仕訳から、その仕訳を取り込んだバッチを引ける(新しい取込から順に)', () => {
    const entryId = createEntry()
    const first = createBatch({ fileName: 'first.csv', importedAt: '2026-12-01 10:00:00' })
    const second = createBatch({ fileName: 'second.csv', importedAt: '2026-12-16 09:41:00' })
    repository.addLine({ batchId: first.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: entryId })
    repository.addLine({ batchId: second.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: entryId })
    expect(repository.findByJournalEntryId(entryId).map((b) => b.fileName)).toEqual(['second.csv', 'first.csv'])
    expect(repository.findByJournalEntryId(9999)).toEqual([])
  })
})

describe('取込後は修正も削除もできない', () => {
  it('仕訳を削除しても、証憑の行は残り、仕訳への参照だけがNULLになる', () => {
    const entryId = createEntry()
    const batch = createBatch()
    repository.addLine({ batchId: batch.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: entryId })

    new SqlJsJournalEntryRepository(db).delete(entryId)

    expect(repository.findLines(batch.id)).toEqual([
      expect.objectContaining({ description: 'セブン', amount: -1240, journalEntryId: null }),
    ])
  })

  it('バッチの UPDATE と DELETE は拒否される', () => {
    const batch = createBatch()
    expect(() => db.run('UPDATE statement_import_batches SET file_name = ? WHERE id = ?', ['x.csv', batch.id])).toThrow()
    expect(() => db.run('UPDATE statement_import_batches SET file_sha256 = ? WHERE id = ?', ['c'.repeat(64), batch.id])).toThrow()
    expect(() => db.run('DELETE FROM statement_import_batches WHERE id = ?', [batch.id])).toThrow()
    expect(repository.findById(batch.id)?.fileName).toBe('rakuten_202611.csv')
  })

  it('原本CSVの UPDATE と DELETE は拒否される', () => {
    const batch = createBatch()
    expect(() => db.run('UPDATE statement_import_batch_contents SET content = ? WHERE batch_id = ?', [new Uint8Array([1]), batch.id])).toThrow()
    expect(() => db.run('DELETE FROM statement_import_batch_contents WHERE batch_id = ?', [batch.id])).toThrow()
    expect(repository.findContent(batch.id)).toEqual(csvBytes)
  })

  it('取込した明細の、日付・摘要・金額などの UPDATE と DELETE は拒否される', () => {
    const batch = createBatch()
    const line = repository.addLine({ batchId: batch.id, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: -1240, journalEntryId: null })
    expect(() => db.run('UPDATE statement_import_batch_lines SET amount = 0 WHERE id = ?', [line.id])).toThrow()
    expect(() => db.run('UPDATE statement_import_batch_lines SET description = ? WHERE id = ?', ['x', line.id])).toThrow()
    expect(() => db.run('UPDATE statement_import_batch_lines SET entry_date = ? WHERE id = ?', ['2026-01-01', line.id])).toThrow()
    expect(() => db.run('DELETE FROM statement_import_batch_lines WHERE id = ?', [line.id])).toThrow()
    expect(repository.findLines(batch.id)[0]).toMatchObject({ amount: -1240, description: 'セブン' })
  })

  it('取込先の科目を統合したときは、バッチの取込先の付け替えだけが通る(取込先の名前は取込時のまま)', () => {
    const batch = createBatch()
    const merged = new SqlJsAccountRepository(db).create({ category: 'liability', name: '統合先', isReconcilable: true }).id
    db.run('UPDATE statement_import_batches SET target_account_id = ? WHERE id = ?', [merged, batch.id])
    expect(repository.findById(batch.id)).toMatchObject({ targetAccountId: merged, targetAccountName: '楽天カード' })
  })

  it('取込先の科目は、バッチが残っている間は削除できない', () => {
    createBatch()
    expect(() => db.run('DELETE FROM accounts WHERE id = ?', [cardAccountId])).toThrow()
  })
})

describe('仕訳の作成と同じトランザクションで、取込した明細を記録する', () => {
  it('取込バッチのidを付けて仕訳を作ると、取込した明細(取込時の日付・摘要・金額)が仕訳に紐づいて記録される', () => {
    const batch = createBatch()
    const entryId = new SqlJsJournalEntryRepository(db).create({
      entryDate: '2026-11-28',
      memo: 'セブン',
      sourceType: 'external_import',
      householdMemberId: memberId,
      lines: [
        { householdMemberId: memberId, accountId: foodAccountId, side: 'debit', amount: 1240 },
        { householdMemberId: memberId, accountId: cardAccountId, side: 'credit', amount: 1240 },
      ],
      externalTransactionRef: {
        accountId: cardAccountId,
        externalId: 'HASH-1',
        entryDate: '2026-11-28',
        description: 'ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ ｼﾌﾞﾔ',
        amount: 1240,
        rowOrder: 4,
        importBatchId: batch.id,
      },
    }).id

    expect(repository.findLines(batch.id)).toEqual([
      expect.objectContaining({ rowOrder: 4, entryDate: '2026-11-28', description: 'ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ ｼﾌﾞﾔ', amount: 1240, journalEntryId: entryId }),
    ])
  })

  it('取込バッチのidを付けなければ、取込した明細は記録しない(従来どおり)', () => {
    const batch = createBatch()
    new SqlJsJournalEntryRepository(db).create({
      entryDate: '2026-11-28',
      memo: 'セブン',
      sourceType: 'external_import',
      householdMemberId: memberId,
      lines: [
        { householdMemberId: memberId, accountId: foodAccountId, side: 'debit', amount: 1240 },
        { householdMemberId: memberId, accountId: cardAccountId, side: 'credit', amount: 1240 },
      ],
      externalTransactionRef: { accountId: cardAccountId, externalId: 'HASH-2', entryDate: '2026-11-28', description: 'セブン', amount: 1240 },
    })

    expect(repository.findLines(batch.id)).toEqual([])
  })
})
