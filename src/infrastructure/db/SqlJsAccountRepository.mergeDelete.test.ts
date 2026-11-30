/**
 * SqlJsAccountRepository.merge の「統合元を削除する」オプションの統合テスト(計画Issue #315)。
 * 統合元を削除する指定のとき、統合元を参照する全テーブル(仕訳明細・テンプレート・定期取引ルール・仕訳下書き・
 * 予算・キーワードルール・外部明細の記録・手で記録した残高・取込マッピングの紐づけ・明細取込の一時保存)が
 * 統合先へ付け替わり、FK違反も意図しないCASCADE消失も起きないこと、UNIQUE衝突は決めた方針
 * (予算は合算、それ以外は統合先を優先して統合元側を破棄)で解決されること、失敗時の全体ロールバック、
 * 統合ログの名前のスナップショットの保持、操作履歴からの取り消しを検証する。
 * 付け替えのみ(削除なし)の既存の振る舞いは SqlJsAccountRepository.merge.test.ts で扱う。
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

let db: Database
let repository: SqlJsAccountRepository
let entries: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let targetId: number
let sourceId: number

function scalar(sql: string, params: (string | number)[] = []): number {
  return db.exec(sql, params)[0].values[0][0] as number
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  repository = new SqlJsAccountRepository(db)
  entries = new SqlJsJournalEntryRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '夫' }).id
  cashId = repository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  targetId = repository.create({ category: 'expense', name: '交通費', isReconcilable: null }).id
  sourceId = repository.create({ category: 'expense', name: 'バス代', isReconcilable: null }).id
})

function spend(accountId: number): number {
  return entries.create({
    entryDate: '2026-11-01',
    householdMemberId: memberId,
    lines: [
      { householdMemberId: memberId, accountId, side: 'debit', amount: 500 },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 500 },
    ],
  }).id
}

function countWhere(table: string, column: string, id: number): number {
  return scalar(`SELECT COUNT(*) FROM ${table} WHERE ${column} = ?`, [id])
}

describe('削除の有無', () => {
  it('deleteSourcesを指定すると統合元が削除され、仕訳の明細は統合先に残る', () => {
    const entryId = spend(sourceId)

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(repository.findById(sourceId)).toBeNull()
    expect(entries.findById(entryId)!.lines.map((l) => l.accountId)).toContain(targetId)
  })

  it('deleteSourcesを省略すると、従来どおり統合元が残る', () => {
    repository.merge(targetId, [sourceId])

    expect(repository.findById(sourceId)).not.toBeNull()
  })

  it('統合元が複数でも、すべて削除される', () => {
    const second = repository.create({ category: 'expense', name: 'タクシー代', isReconcilable: null }).id

    repository.merge(targetId, [sourceId, second], { deleteSources: true })

    expect(repository.findById(sourceId)).toBeNull()
    expect(repository.findById(second)).toBeNull()
    expect(repository.findById(targetId)).not.toBeNull()
  })

  it('システム管理科目は削除指定でも統合できず、何も変わらない', () => {
    const system = repository.findAll().find((a) => a.isSystemManaged)
    if (!system) return
    expect(() => repository.merge(targetId, [system.id], { deleteSources: true })).toThrow()
    expect(repository.findById(system.id)).not.toBeNull()
  })
})

describe('参照の付け替え(削除しても失われない)', () => {
  it('テンプレートの行・定期取引ルールの行・仕訳下書きの行が統合先へ付け替わる', () => {
    db.run(`INSERT INTO journal_templates (name) VALUES ('T')`)
    db.run(`INSERT INTO journal_template_lines (journal_template_id, line_no, side, account_id) VALUES (1, 1, 'debit', ?)`, [sourceId])
    db.run(
      `INSERT INTO recurring_transaction_rules (name, frequency, day_of_month) VALUES ('R', 'monthly', 1)`,
    )
    db.run(
      `INSERT INTO recurring_transaction_rule_lines (rule_id, line_no, side, account_id, amount) VALUES (1, 1, 'debit', ?, 100)`,
      [sourceId],
    )
    db.run(`INSERT INTO journal_entry_drafts DEFAULT VALUES`)
    db.run(`INSERT INTO journal_entry_draft_lines (journal_entry_draft_id, account_id) VALUES (1, ?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('journal_template_lines', 'account_id', targetId)).toBe(1)
    expect(countWhere('recurring_transaction_rule_lines', 'account_id', targetId)).toBe(1)
    expect(countWhere('journal_entry_draft_lines', 'account_id', targetId)).toBe(1)
  })

  it('キーワードルールは統合先へ付け替わり、科目だけのルールが消えない', () => {
    db.run(`INSERT INTO keyword_rules (pattern, account_id) VALUES ('バス', ?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('keyword_rules', 'account_id', targetId)).toBe(1)
  })

  it('外部明細の記録・手で記録した残高・取込マッピングの紐づけ・明細取込の一時保存が統合先へ付け替わる', () => {
    const entryId = spend(sourceId)
    db.run(
      `INSERT INTO external_transaction_refs (account_id, journal_entry_id, external_id, entry_date, description, amount)
       VALUES (?, ?, 'x1', '2026-11-01', 'バス', 500)`,
      [sourceId, entryId],
    )
    db.run(`INSERT INTO account_balance_records (account_id, record_date, balance) VALUES (?, '2026-11-01', 1000)`, [sourceId])
    insertDefinition()
    db.run(`INSERT INTO import_mapping_definition_accounts (definition_id, account_id) VALUES (1, ?)`, [sourceId])
    db.run(`INSERT INTO statement_import_drafts (target_account_id) VALUES (?)`, [sourceId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(countWhere('external_transaction_refs', 'account_id', targetId)).toBe(1)
    expect(countWhere('account_balance_records', 'account_id', targetId)).toBe(1)
    expect(countWhere('import_mapping_definition_accounts', 'account_id', targetId)).toBe(1)
    expect(countWhere('statement_import_drafts', 'target_account_id', targetId)).toBe(1)
  })
})

describe('予算(UNIQUE衝突は合算)', () => {
  it('統合先に同じ月の予算がなければ付け替わり、あれば金額を合算して1件にする', () => {
    db.run(`INSERT INTO budgets (account_id, year_month, amount) VALUES (?, '2026-10', 3000)`, [sourceId])
    db.run(`INSERT INTO budgets (account_id, year_month, amount) VALUES (?, '2026-11', 1000)`, [sourceId])
    db.run(`INSERT INTO budgets (account_id, year_month, amount) VALUES (?, '2026-11', 2000)`, [targetId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(scalar(`SELECT amount FROM budgets WHERE account_id = ? AND year_month = '2026-10'`, [targetId])).toBe(3000)
    expect(scalar(`SELECT amount FROM budgets WHERE account_id = ? AND year_month = '2026-11'`, [targetId])).toBe(3000)
    expect(countWhere('budgets', 'account_id', targetId)).toBe(2)
  })
})

describe('UNIQUE衝突は統合先を優先して統合元側を破棄', () => {
  it('同じ外部IDの記録・同じ日の残高・同じ定義への紐づけ・取込の一時保存が統合先にあるときは、統合元側だけが消える', () => {
    const e1 = spend(sourceId)
    const e2 = spend(targetId)
    db.run(
      `INSERT INTO external_transaction_refs (account_id, journal_entry_id, external_id, entry_date, description, amount)
       VALUES (?, ?, 'same', '2026-11-01', 'a', 500), (?, ?, 'same', '2026-11-01', 'a', 500)`,
      [sourceId, e1, targetId, e2],
    )
    db.run(
      `INSERT INTO account_balance_records (account_id, record_date, balance) VALUES (?, '2026-11-01', 111), (?, '2026-11-01', 222)`,
      [sourceId, targetId],
    )
    insertDefinition()
    db.run(`INSERT INTO import_mapping_definition_accounts (definition_id, account_id) VALUES (1, ?), (1, ?)`, [sourceId, targetId])
    db.run(`INSERT INTO statement_import_drafts (target_account_id, total_rows) VALUES (?, 1), (?, 2)`, [sourceId, targetId])

    repository.merge(targetId, [sourceId], { deleteSources: true })

    expect(scalar(`SELECT COUNT(*) FROM external_transaction_refs WHERE external_id = 'same'`)).toBe(1)
    expect(scalar('SELECT balance FROM account_balance_records WHERE account_id = ?', [targetId])).toBe(222)
    expect(countWhere('import_mapping_definition_accounts', 'account_id', targetId)).toBe(1)
    expect(scalar('SELECT total_rows FROM statement_import_drafts WHERE target_account_id = ?', [targetId])).toBe(2)
  })
})

describe('統合ログ・ロールバック・取り消し', () => {
  it('統合ログは名前のスナップショットを残し、統合元のidはNULLになる', () => {
    repository.merge(targetId, [sourceId], { deleteSources: true })

    const [result] = db.exec('SELECT target_account_id, source_account_id, source_account_name FROM account_merge_log')
    expect(result.values[0]).toEqual([targetId, null, 'バス代'])
  })

  it('途中で失敗したら、統合元・統合先・参照データとも統合前のままになる', () => {
    spend(sourceId)
    const missing = 9999

    expect(() => repository.merge(targetId, [sourceId, missing], { deleteSources: true })).toThrow()

    expect(repository.findById(sourceId)).not.toBeNull()
    expect(countWhere('journal_lines', 'account_id', sourceId)).toBe(1)
    expect(scalar('SELECT COUNT(*) FROM account_merge_log')).toBe(0)
  })

  it('操作履歴から取り消すと、統合元の再作成と参照の復元の両方が戻る', () => {
    const history = createOperationHistory(db, { limit: 50 })
    const entryId = spend(sourceId)
    db.run(`INSERT INTO budgets (account_id, year_month, amount) VALUES (?, '2026-11', 1000)`, [sourceId])
    db.run(`INSERT INTO keyword_rules (pattern, account_id) VALUES ('バス', ?)`, [sourceId])
    db.run(`INSERT INTO account_balance_records (account_id, record_date, balance) VALUES (?, '2026-11-01', 1000)`, [sourceId])

    history.record('account.merge', () => repository.merge(targetId, [sourceId], { deleteSources: true }))
    history.undoTo(history.list()[0].id)

    expect(repository.findById(sourceId)?.name).toBe('バス代')
    expect(entries.findById(entryId)!.lines.map((l) => l.accountId)).toContain(sourceId)
    expect(countWhere('budgets', 'account_id', sourceId)).toBe(1)
    expect(countWhere('keyword_rules', 'account_id', sourceId)).toBe(1)
    expect(countWhere('account_balance_records', 'account_id', sourceId)).toBe(1)
    expect(scalar('SELECT COUNT(*) FROM account_merge_log')).toBe(0)
  })
})

function insertDefinition() {
  db.run(
    `INSERT INTO import_mapping_definitions
       (format_group_id, label, date_column, date_format, description_column, amount_mode, amount_column)
     VALUES ('g', 'L', 'd', 'YYYY-MM-DD', 'desc', 'single_signed', 'amt')`,
  )
}
