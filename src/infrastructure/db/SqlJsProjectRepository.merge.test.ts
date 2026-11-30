/**
 * SqlJsProjectRepository.merge(プロジェクトの統合、計画Issue #315で新設)の統合テスト。
 * 複数のプロジェクト(統合元)を1つ(統合先)へ集約する操作が、統合元を参照する全テーブル
 * (仕訳明細・テンプレート行・定期取引ルール行・仕訳下書き行)を統合先へ付け替えること、
 * 統合元を削除する指定のとき削除されること(省略時は残す)、失敗時の全体ロールバック、
 * 操作履歴からの取り消しを検証する。プロジェクトの統合ログは作らない(docs/decisions/2026-11-30-03.md)。
 * 基本CRUDは SqlJsProjectRepository.test.ts で扱う。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createOperationHistory } from '../history/OperationHistory'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'
import { SqlJsProjectRepository } from './SqlJsProjectRepository'

let db: Database
let repository: SqlJsProjectRepository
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
  repository = new SqlJsProjectRepository(db)
  entries = new SqlJsJournalEntryRepository(db)
  const accounts = new SqlJsAccountRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '夫' }).id
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  expenseId = accounts.create({ category: 'expense', name: '旅費', isReconcilable: null }).id
  targetId = repository.create({ name: '春の旅行' }).id
  sourceId = repository.create({ name: '旅行(旧)' }).id
})

function spend(projectId: number): number {
  return entries.create({
    entryDate: '2026-11-01',
    householdMemberId: memberId,
    lines: [
      { householdMemberId: memberId, accountId: expenseId, side: 'debit', amount: 500, projectId },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 500 },
    ],
  }).id
}

describe('merge', () => {
  it('統合元の仕訳明細のproject_idを統合先へ付け替え、統合元は既定で残る', () => {
    spend(sourceId)

    repository.merge(targetId, [sourceId])

    expect(countWhere('journal_lines', 'project_id', targetId)).toBe(1)
    expect(countWhere('journal_lines', 'project_id', sourceId)).toBe(0)
    expect(repository.findById(sourceId)).not.toBeNull()
  })

  it('deleteSourcesを指定すると統合元が削除される', () => {
    spend(sourceId)

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(repository.findById(sourceId)).toBeNull()
    expect(countWhere('journal_lines', 'project_id', targetId)).toBe(1)
  })

  it('テンプレート行・定期取引ルール行・仕訳下書き行も統合先へ付け替わる', () => {
    db.run(`INSERT INTO journal_templates (name) VALUES ('T')`)
    db.run(
      `INSERT INTO journal_template_lines (journal_template_id, line_no, side, account_id, project_id)
       VALUES (1, 1, 'debit', ?, ?)`,
      [expenseId, sourceId],
    )
    db.run(`INSERT INTO recurring_transaction_rules (name, frequency, day_of_month) VALUES ('R', 'monthly', 1)`)
    db.run(
      `INSERT INTO recurring_transaction_rule_lines (rule_id, line_no, side, account_id, amount, project_id)
       VALUES (1, 1, 'debit', ?, 100, ?)`,
      [expenseId, sourceId],
    )
    db.run(`INSERT INTO journal_entry_drafts DEFAULT VALUES`)
    db.run(`INSERT INTO journal_entry_draft_lines (journal_entry_draft_id, project_id) VALUES (1, ?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('journal_template_lines', 'project_id', targetId)).toBe(1)
    expect(countWhere('recurring_transaction_rule_lines', 'project_id', targetId)).toBe(1)
    expect(countWhere('journal_entry_draft_lines', 'project_id', targetId)).toBe(1)
  })

  it('統合元が複数でも、すべて付け替わって削除される', () => {
    const second = repository.create({ name: '旅行(旧2)' }).id
    spend(sourceId)
    spend(second)

    repository.merge(targetId, [sourceId, second], { deleteSources: true })

    expect(countWhere('journal_lines', 'project_id', targetId)).toBe(2)
    expect(repository.findById(second)).toBeNull()
  })

  it('統合元が空・統合先が存在しない・統合元が統合先と同じときは例外を投げ、何も変えない', () => {
    expect(() => repository.merge(targetId, [])).toThrow()
    expect(() => repository.merge(9999, [sourceId], { deleteSources: true })).toThrow()
    expect(() => repository.merge(targetId, [targetId], { deleteSources: true })).toThrow()

    expect(repository.findById(sourceId)).not.toBeNull()
    expect(repository.findById(targetId)).not.toBeNull()
  })

  it('途中で失敗したら、統合元・参照データとも統合前のままになる', () => {
    spend(sourceId)

    expect(() => repository.merge(targetId, [sourceId, 9999], { deleteSources: true })).toThrow()

    expect(repository.findById(sourceId)).not.toBeNull()
    expect(countWhere('journal_lines', 'project_id', sourceId)).toBe(1)
  })

  it('統合元のお気に入りは、削除しない場合は外れる', () => {
    repository.setFavorite(sourceId, true)

    repository.merge(targetId, [sourceId])

    expect(repository.findFavoriteIds()).toEqual([])
  })

  it('操作履歴から取り消すと、統合元の再作成と参照の復元の両方が戻る', () => {
    const history = createOperationHistory(db, { limit: 50 })
    spend(sourceId)

    history.record('project.merge', () => repository.merge(targetId, [sourceId], { deleteSources: true }))
    history.undoTo(history.list()[0].id)

    expect(repository.findById(sourceId)?.name).toBe('旅行(旧)')
    expect(countWhere('journal_lines', 'project_id', sourceId)).toBe(1)
  })
})
