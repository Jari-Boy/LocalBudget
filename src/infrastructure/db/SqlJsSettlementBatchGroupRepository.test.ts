/**
 * SqlJsSettlementBatchGroupRepository と、精算バッチのグループ所属(settlement_batches.settlement_batch_group_id・
 * sort_order)の統合テスト(計画Issue #275、docs/domain/settlement.md のグループ節)。
 * プロジェクトグループ(project_groups)と同じ仕様(入れ子可・単一所属・表示専用)の精算バッチ版について、
 * 作成・改名・削除・親変更・並び替え、循環参照の拒否、中身(子グループ・所属バッチ)があるグループの削除拒否、
 * バッチが未分類で存在できること(新規作成時の既定)を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsSettlementBatchGroupRepository } from './SqlJsSettlementBatchGroupRepository'
import { SqlJsSettlementBatchRepository } from './SqlJsSettlementBatchRepository'

let db: Database
let groups: SqlJsSettlementBatchGroupRepository
let batches: SqlJsSettlementBatchRepository
/** バッチの組(世帯メンバー2人。計画Issue #340)。バッチは組を必ず持つ */
let pair: { householdMemberId: number; partner: { kind: 'householdMember'; id: number } }

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  groups = new SqlJsSettlementBatchGroupRepository(db)
  batches = new SqlJsSettlementBatchRepository(db)
  db.run("INSERT INTO household_members (name) VALUES ('自分'), ('妻')")
  const ids = db.exec('SELECT id FROM household_members ORDER BY id')[0].values.map((row) => row[0] as number)
  pair = { householdMemberId: ids[0], partner: { kind: 'householdMember', id: ids[1] } }
})

describe('SqlJsSettlementBatchGroupRepository: 作成・取得', () => {
  it('親を指定せず最上位グループを作成できる', () => {
    const group = groups.create({ name: '2026年' })

    expect(group).toMatchObject({ name: '2026年', parentGroupId: null, isActive: true })
    expect(groups.findById(group.id)).toEqual(group)
  })

  it('親グループを指定して子グループを作成できる', () => {
    const parent = groups.create({ name: '旅行' })
    const child = groups.create({ name: '2026年', parentGroupId: parent.id })

    expect(child.parentGroupId).toBe(parent.id)
  })

  it('存在しないidに対してはnullを返し、findAllは全グループを返す', () => {
    expect(groups.findById(999)).toBeNull()
    groups.create({ name: 'A' })
    groups.create({ name: 'B' })
    expect(groups.findAll().map((g) => g.name)).toEqual(['A', 'B'])
  })

  it('同じ親の下で同名のアクティブなグループは作成できない', () => {
    groups.create({ name: '2026年' })
    expect(() => groups.create({ name: '2026年' })).toThrow()
  })
})

describe('SqlJsSettlementBatchGroupRepository: 並び順', () => {
  it('sortOrder省略時は同じ入れ物の末尾に自動採番される', () => {
    const a = groups.create({ name: 'A' })
    const b = groups.create({ name: 'B' })

    expect(b.sortOrder).toBe(a.sortOrder + 1)
  })

  it('子グループの末尾追加は、同じ親の既存のサブグループ・直属のバッチのどちらよりも後ろになる', () => {
    const parent = groups.create({ name: '親' })
    batches.create({ ...pair, name: '沖縄旅行', type: 'expense_splitting', settlementBatchGroupId: parent.id, sortOrder: 5 })

    const child = groups.create({ name: '子', parentGroupId: parent.id })

    expect(child.sortOrder).toBe(6)
  })

  it('sortOrderを明示して作成でき、updateで変更できる', () => {
    const group = groups.create({ name: 'A', sortOrder: 3 })
    expect(group.sortOrder).toBe(3)

    expect(groups.update(group.id, { sortOrder: 9 }).sortOrder).toBe(9)
  })

  it('名前のみの変更ではsortOrderは変化せず、親を変えてsortOrder未指定なら移動先の末尾になる', () => {
    const target = groups.create({ name: '移動先' })
    batches.create({ ...pair, name: 'x', type: 'expense_splitting', settlementBatchGroupId: target.id, sortOrder: 4 })
    const moving = groups.create({ name: '移動する', sortOrder: 0 })

    expect(groups.update(moving.id, { name: '改名' }).sortOrder).toBe(0)
    expect(groups.update(moving.id, { parentGroupId: target.id }).sortOrder).toBe(5)
  })
})

describe('SqlJsSettlementBatchGroupRepository: 改名・親変更', () => {
  it('名前を変更できる', () => {
    const group = groups.create({ name: '旧' })
    expect(groups.update(group.id, { name: '新' }).name).toBe('新')
  })

  it('親を変更でき、nullにして最上位へ戻せる', () => {
    const parent = groups.create({ name: '親' })
    const group = groups.create({ name: '子' })

    expect(groups.update(group.id, { parentGroupId: parent.id }).parentGroupId).toBe(parent.id)
    expect(groups.update(group.id, { parentGroupId: null }).parentGroupId).toBeNull()
  })

  it('自分自身・自分の子孫を親に指定すると循環参照として拒否される', () => {
    const a = groups.create({ name: 'A' })
    const b = groups.create({ name: 'B', parentGroupId: a.id })
    const c = groups.create({ name: 'C', parentGroupId: b.id })

    expect(() => groups.update(a.id, { parentGroupId: a.id })).toThrow(/descendant|itself/)
    expect(() => groups.update(a.id, { parentGroupId: c.id })).toThrow(/descendant|itself/)
  })

  it('存在しないグループの更新はエラーになる', () => {
    expect(() => groups.update(999, { name: 'x' })).toThrow('settlement batch group not found')
  })
})

describe('SqlJsSettlementBatchGroupRepository: 削除・非アクティブ化', () => {
  it('中身のないグループは物理削除できる', () => {
    const group = groups.create({ name: 'A' })
    groups.delete(group.id)
    expect(groups.findById(group.id)).toBeNull()
  })

  it('子グループを持つグループの削除は拒否される', () => {
    const parent = groups.create({ name: '親' })
    groups.create({ name: '子', parentGroupId: parent.id })
    expect(() => groups.delete(parent.id)).toThrow()
  })

  it('所属する精算バッチがあるグループの削除は拒否される', () => {
    const group = groups.create({ name: '2026年' })
    batches.create({ ...pair, name: '沖縄旅行', type: 'expense_splitting', settlementBatchGroupId: group.id })
    expect(() => groups.delete(group.id)).toThrow()
  })

  it('非アクティブ化すると同名のグループを作り直せる', () => {
    const group = groups.create({ name: '2026年' })
    expect(groups.deactivate(group.id).isActive).toBe(false)
    expect(() => groups.create({ name: '2026年' })).not.toThrow()
  })
})

describe('SqlJsSettlementBatchRepository: グループ所属', () => {
  it('グループ未指定で作ったバッチは未分類(null)で、sortOrderは0になる', () => {
    const batch = batches.create({ ...pair, name: '忘年会', type: 'expense_splitting' })

    expect(batch.settlementBatchGroupId).toBeNull()
    expect(batch.sortOrder).toBe(0)
  })

  it('グループを指定して作成でき、updateで別グループ・未分類へ移せる', () => {
    const a = groups.create({ name: 'A' })
    const b = groups.create({ name: 'B' })
    const batch = batches.create({ ...pair, name: '沖縄旅行', type: 'expense_splitting', settlementBatchGroupId: a.id })

    expect(batch.settlementBatchGroupId).toBe(a.id)
    expect(batches.update(batch.id, { settlementBatchGroupId: b.id }).settlementBatchGroupId).toBe(b.id)
    expect(batches.update(batch.id, { settlementBatchGroupId: null }).settlementBatchGroupId).toBeNull()
  })

  it('名前だけの更新では、グループと並び順は変わらない', () => {
    const group = groups.create({ name: 'A' })
    const batch = batches.create({ ...pair,
      name: '旧',
      type: 'expense_splitting',
      settlementBatchGroupId: group.id,
      sortOrder: 3,
    })

    const updated = batches.update(batch.id, { name: '新' })

    expect(updated).toMatchObject({ name: '新', settlementBatchGroupId: group.id, sortOrder: 3 })
  })

  it('sortOrderをupdateで変更できる', () => {
    const batch = batches.create({ ...pair, name: '忘年会', type: 'expense_splitting' })

    expect(batches.update(batch.id, { sortOrder: 7 }).sortOrder).toBe(7)
  })

  it('存在しないグループへの所属は外部キー違反として拒否される', () => {
    expect(() =>
      batches.create({ ...pair, name: 'x', type: 'expense_splitting', settlementBatchGroupId: 999 }),
    ).toThrow()
  })
})
