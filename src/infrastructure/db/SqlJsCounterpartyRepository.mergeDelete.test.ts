/**
 * SqlJsCounterpartyRepository.merge の「統合元を削除する」オプションの統合テスト(計画Issue #315)。
 * 統合元を削除する指定のとき、統合元を参照する全テーブル(仕訳明細・テンプレート行・定期取引ルール行・仕訳下書き行・
 * 精算バッチ・キーワードルール)が統合先へ付け替わり、FK違反もキーワードルールのCASCADE消失も起きないこと、
 * 統合ログの名前のスナップショットの保持、失敗時の全体ロールバック、操作履歴からの取り消しを検証する。
 * 付け替えのみ(削除なし)の既存の振る舞いは SqlJsCounterpartyRepository.merge.test.ts で扱う。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createOperationHistory } from '../history/OperationHistory'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsCounterpartyRepository } from './SqlJsCounterpartyRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'

let db: Database
let repository: SqlJsCounterpartyRepository
let entries: SqlJsJournalEntryRepository
let memberId: number
let expenseId: number
let cashId: number
let targetId: number
let sourceId: number

function scalar(sql: string, params: (string | number)[] = []): number {
  return db.exec(sql, params)[0].values[0][0] as number
}

function countWhere(table: string, column: string, id: number): number {
  return scalar(`SELECT COUNT(*) FROM ${table} WHERE ${column} = ?`, [id])
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  repository = new SqlJsCounterpartyRepository(db)
  entries = new SqlJsJournalEntryRepository(db)
  const accounts = new SqlJsAccountRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '夫' }).id
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  expenseId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  targetId = repository.create({ name: 'カフェA' }).id
  sourceId = repository.create({ name: 'カフェA(旧)' }).id
})

function spend(counterpartyId: number): number {
  return entries.create({
    entryDate: '2026-11-01',
    householdMemberId: memberId,
    lines: [
      { householdMemberId: memberId, accountId: expenseId, side: 'debit', amount: 500, counterpartyId },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 500 },
    ],
  }).id
}

describe('削除の有無', () => {
  it('deleteSourcesを指定すると統合元が削除され、仕訳の明細は統合先に残る', () => {
    spend(sourceId)

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(repository.findById(sourceId)).toBeNull()
    expect(countWhere('journal_lines', 'counterparty_id', targetId)).toBe(1)
  })

  it('deleteSourcesを省略すると、従来どおり統合元が残る', () => {
    repository.merge(targetId, [sourceId])

    expect(repository.findById(sourceId)).not.toBeNull()
  })
})

describe('参照の付け替え(削除しても失われない)', () => {
  it('テンプレート行・定期取引ルール行・仕訳下書き行・精算バッチが統合先へ付け替わる', () => {
    db.run(`INSERT INTO journal_templates (name) VALUES ('T')`)
    db.run(
      `INSERT INTO journal_template_lines (journal_template_id, line_no, side, account_id, counterparty_id)
       VALUES (1, 1, 'debit', ?, ?)`,
      [expenseId, sourceId],
    )
    db.run(`INSERT INTO recurring_transaction_rules (name, frequency, day_of_month) VALUES ('R', 'monthly', 1)`)
    db.run(
      `INSERT INTO recurring_transaction_rule_lines (rule_id, line_no, side, account_id, amount, counterparty_id)
       VALUES (1, 1, 'debit', ?, 100, ?)`,
      [expenseId, sourceId],
    )
    db.run(`INSERT INTO journal_entry_drafts DEFAULT VALUES`)
    db.run(`INSERT INTO journal_entry_draft_lines (journal_entry_draft_id, counterparty_id) VALUES (1, ?)`, [sourceId])
    db.run(`INSERT INTO settlement_batches (name, type, household_member_id, counterparty_id) VALUES ('B', 'expense_splitting', (SELECT MIN(id) FROM household_members), ?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('journal_template_lines', 'counterparty_id', targetId)).toBe(1)
    expect(countWhere('recurring_transaction_rule_lines', 'counterparty_id', targetId)).toBe(1)
    expect(countWhere('journal_entry_draft_lines', 'counterparty_id', targetId)).toBe(1)
    expect(countWhere('settlement_batches', 'counterparty_id', targetId)).toBe(1)
  })

  it('取引先のキーワードルールは、統合元を削除してもCASCADEで消えず統合先へ付け替わる', () => {
    db.run(`INSERT INTO keyword_rules (pattern, counterparty_id) VALUES ('カフェ', ?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('keyword_rules', 'counterparty_id', targetId)).toBe(1)
  })
})

describe('統合ログ・ロールバック・取り消し', () => {
  it('統合ログは名前のスナップショットを残し、統合元のidはNULLになる', () => {
    repository.merge(targetId, [sourceId], { deleteSources: true })

    const [result] = db.exec(
      'SELECT target_counterparty_id, source_counterparty_id, source_counterparty_name FROM counterparty_merge_log',
    )
    expect(result.values[0]).toEqual([targetId, null, 'カフェA(旧)'])
  })

  it('途中で失敗したら、統合元・参照データとも統合前のままになる', () => {
    spend(sourceId)

    expect(() => repository.merge(targetId, [sourceId, 9999], { deleteSources: true })).toThrow()

    expect(repository.findById(sourceId)).not.toBeNull()
    expect(countWhere('journal_lines', 'counterparty_id', sourceId)).toBe(1)
    expect(scalar('SELECT COUNT(*) FROM counterparty_merge_log')).toBe(0)
  })

  it('操作履歴から取り消すと、統合元の再作成と参照の復元の両方が戻る', () => {
    const history = createOperationHistory(db, { limit: 50 })
    spend(sourceId)
    db.run(`INSERT INTO keyword_rules (pattern, counterparty_id) VALUES ('カフェ', ?)`, [sourceId])
    db.run(`INSERT INTO settlement_batches (name, type, household_member_id, counterparty_id) VALUES ('B', 'expense_splitting', (SELECT MIN(id) FROM household_members), ?)`, [sourceId])

    history.record('counterparty.merge', () => repository.merge(targetId, [sourceId], { deleteSources: true }))
    history.undoTo(history.list()[0].id)

    expect(repository.findById(sourceId)?.name).toBe('カフェA(旧)')
    expect(countWhere('journal_lines', 'counterparty_id', sourceId)).toBe(1)
    expect(countWhere('keyword_rules', 'counterparty_id', sourceId)).toBe(1)
    expect(countWhere('settlement_batches', 'counterparty_id', sourceId)).toBe(1)
    expect(scalar('SELECT COUNT(*) FROM counterparty_merge_log')).toBe(0)
  })
})
