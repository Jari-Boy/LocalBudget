/**
 * SqlJsExpenseSplitDraftRepository(割勘の下書き、計画Issue #410)の統合テスト。
 * sql.js(SQLite WASM)をNode上で実際に動かし、次を検証する。
 * - 割勘仕訳を作るときのスナップショットが、仕訳と同じトランザクションで保存され、仕訳の削除で連鎖して消えること
 * - 手動の一時保存(create)・上書き(update)・参照・破棄、一覧が新しい順であること
 * - 取り消しで「下書きに戻す」: スナップショットを下書きへ昇格し、仕訳を削除しても下書きが残ること
 * - 操作履歴に残さない表であること(untracked でなくても記録されない)
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import type { ExpenseSplitSnapshot } from '../../domain/expense-splitting/ExpenseSplitDraft'
import { createOperationHistory } from '../history/OperationHistory'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsExpenseSplitDraftRepository } from './SqlJsExpenseSplitDraftRepository'
import { SqlJsHouseholdMemberRepository } from './SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'

let db: Database
let drafts: SqlJsExpenseSplitDraftRepository
let journal: SqlJsJournalEntryRepository
let memberId: number
let foodId: number
let cashId: number

const snapshot = (overrides: Partial<ExpenseSplitSnapshot> = {}): ExpenseSplitSnapshot => ({
  version: 1,
  sourceLineIds: [],
  allocationMode: 'ratio',
  participants: [
    { kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
    { kind: 'counterparty', targetId: 7, ratioInput: '50', amountInput: '' },
  ],
  caseGroupId: 3,
  batchPicks: { 'm1-c7': 'new' },
  memo: '旅行',
  bookkeeperMemberId: null,
  summary: { caseName: '京都旅行', memo: '旅行', partnerLabel: '自分 50% / 友人 50%', totalAmount: 1000 },
  ...overrides,
})

/** 割勘仕訳(スナップショット付き)を作る。元の行は作らず、仕訳だけで足りる検証に使う */
function createSplitEntry(withSnapshot: boolean = true) {
  return journal.create({
    householdMemberId: memberId,
    entryDate: '2026-12-01',
    sourceType: 'expense_splitting',
    expenseSplitSnapshot: withSnapshot ? snapshot() : undefined,
    lines: [
      { householdMemberId: memberId, accountId: foodId, side: 'debit', amount: 100 },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 100 },
    ],
  })
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  const accounts = new SqlJsAccountRepository(db)
  journal = new SqlJsJournalEntryRepository(db)
  drafts = new SqlJsExpenseSplitDraftRepository(db)
  memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '自分' }).id
  foodId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
})

describe('割勘仕訳のスナップショット(仕訳の作成と同じトランザクション)', () => {
  it('スナップショット付きで割勘仕訳を作ると、仕訳のidで引けて、下書きの一覧には出ない', () => {
    const entry = createSplitEntry()

    expect(drafts.findRecordedEntryIds()).toEqual([entry.id])
    expect(drafts.findAll()).toEqual([])
  })

  it('スナップショットを付けなければ、記録されない(v20以前と同じ状態)', () => {
    createSplitEntry(false)

    expect(drafts.findRecordedEntryIds()).toEqual([])
  })

  it('仕訳の作成が失敗したら、スナップショットも残らない(片方だけ残る状態にならない)', () => {
    expect(() =>
      journal.create({
        householdMemberId: memberId,
        entryDate: '2026-12-01',
        sourceType: 'expense_splitting',
        expenseSplitSnapshot: snapshot(),
        // 貸借が合わず、仕訳の作成が失敗する
        lines: [{ householdMemberId: memberId, accountId: foodId, side: 'debit', amount: 100 }],
      }),
    ).toThrow()

    expect(db.exec('SELECT COUNT(*) FROM expense_split_snapshots')[0].values[0][0]).toBe(0)
  })

  it('割勘仕訳を削除すると、スナップショットも連鎖して消える', () => {
    const entry = createSplitEntry()

    journal.delete(entry.id)

    expect(db.exec('SELECT COUNT(*) FROM expense_split_snapshots')[0].values[0][0]).toBe(0)
  })
})

describe('手動の一時保存(下書き)', () => {
  it('create で下書きを作り、findById・findAll で保存した入力が往復して読める', () => {
    const created = drafts.create(snapshot({ memo: 'ランチ' }))

    expect(created.origin).toBe('manual')
    expect(created.snapshot.memo).toBe('ランチ')
    expect(drafts.findById(created.id)).toEqual(created)
    expect(drafts.findAll()).toEqual([created])
  })

  it('複数件を同時に持て、一覧は最後に保存した日時の新しい順になる', () => {
    const first = drafts.create(snapshot({ memo: '1件目' }))
    const second = drafts.create(snapshot({ memo: '2件目' }))
    // 保存日時の秒が同じでも、あとに作ったものが先に来る
    db.run("UPDATE expense_split_snapshots SET updated_at = '2026-12-01 00:00:00' WHERE id = ?", [first.id])
    db.run("UPDATE expense_split_snapshots SET updated_at = '2026-12-02 00:00:00' WHERE id = ?", [second.id])

    expect(drafts.findAll().map((d) => d.snapshot.memo)).toEqual(['2件目', '1件目'])
  })

  it('行を1つも選んでいない・相手が未選択の入力でも保存できる', () => {
    const created = drafts.create(
      snapshot({ sourceLineIds: [], participants: [{ kind: 'householdMember', targetId: null, ratioInput: '', amountInput: '' }], caseGroupId: null }),
    )

    expect(drafts.findById(created.id)?.snapshot.sourceLineIds).toEqual([])
  })

  it('update は idと作成日時を保ち、中身と保存日時を更新する', () => {
    const created = drafts.create(snapshot({ memo: '前' }))
    db.run("UPDATE expense_split_snapshots SET created_at = '2026-01-01 00:00:00', updated_at = '2026-01-01 00:00:00' WHERE id = ?", [created.id])

    const updated = drafts.update(created.id, snapshot({ memo: '後' }))

    expect(updated.id).toBe(created.id)
    expect(updated.createdAt).toBe('2026-01-01 00:00:00')
    expect(updated.updatedAt).not.toBe('2026-01-01 00:00:00')
    expect(updated.snapshot.memo).toBe('後')
    expect(drafts.findAll()).toHaveLength(1)
  })

  it('存在しない下書きの update はエラーになる', () => {
    expect(() => drafts.update(999, snapshot())).toThrow()
  })

  it('delete で下書きを破棄できる', () => {
    const created = drafts.create(snapshot())

    drafts.delete(created.id)

    expect(drafts.findById(created.id)).toBeNull()
  })

  it('delete は、割勘仕訳のスナップショット(下書きではないもの)を消さない', () => {
    const entry = createSplitEntry()
    const recorded = db.exec('SELECT id FROM expense_split_snapshots')[0].values[0][0] as number

    drafts.delete(recorded)

    expect(drafts.findRecordedEntryIds()).toEqual([entry.id])
  })
})

describe('取り消しで「下書きに戻す」', () => {
  it('昇格すると下書きの一覧に現れ、仕訳を削除しても下書きが残る', () => {
    const entry = createSplitEntry()

    const draft = drafts.promoteRecordedToDraft(entry.id)
    journal.delete(entry.id)

    expect(draft?.origin).toBe('cancelled')
    expect(draft?.snapshot.memo).toBe('旅行')
    expect(drafts.findAll().map((d) => d.id)).toEqual([draft?.id])
    expect(drafts.findRecordedEntryIds()).toEqual([])
  })

  it('スナップショットが無い割勘(v20以前)は昇格できず、nullを返す', () => {
    const entry = createSplitEntry(false)

    expect(drafts.promoteRecordedToDraft(entry.id)).toBeNull()
  })

  it('deleteRecorded は、仕訳に結びついたスナップショットだけを消し、手動の下書きは残す', () => {
    const entry = createSplitEntry()
    const manual = drafts.create(snapshot())

    drafts.deleteRecorded(entry.id)

    expect(drafts.findRecordedEntryIds()).toEqual([])
    expect(drafts.findAll().map((d) => d.id)).toEqual([manual.id])
  })
})

describe('操作履歴との関係', () => {
  it('下書きの書き込みは、操作履歴の取消の対象にならない', () => {
    const history = createOperationHistory(db, { limit: 50 })

    history.record('expenseSplitDraft.create', () => drafts.create(snapshot()))

    expect(history.list()).toEqual([])
  })

  it('割勘仕訳の作成を取り消すと、スナップショットも消える(スナップショットだけの履歴は残らない)', () => {
    const history = createOperationHistory(db, { limit: 50 })
    history.record('journalEntry.create', () => createSplitEntry())

    history.undoTo(history.list()[0].id)

    expect(db.exec('SELECT COUNT(*) FROM expense_split_snapshots')[0].values[0][0]).toBe(0)
  })
})
