/**
 * グループの並べ替えで、保存と再読み込みの前の古い一覧から計算した2回目のドロップを保存すると、
 * 実際にDBの検証に引っかかって失敗することの再現(計画Issue #326)。
 * 実際のsql.js(SqlJsAccountGroupRepository)と、画面が使う差分の計算(computeTreeNodeUpdates)を組み合わせ、
 * 「グループ1をグループ2の中へ」の保存のあとで、一覧が古いまま「グループ2をグループ1の中へ」を保存すると、
 * 循環参照の検証(親に自分の子孫を指定できない)で失敗することを確認する。
 * 保存中のドロップを無視する修正(GroupedMasterTab.dropWhileBusy.test.tsx)が必要な理由の裏付け。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { computeTreeNodeUpdates } from '../common/tree-table/computeTreeNodeUpdates'
import type { TreeTableNode } from '../common/tree-table/treeTableModel'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountGroupRepository } from '../../infrastructure/db/SqlJsAccountGroupRepository'
import { groupNodeId, parseNodeId } from './masterTreeNodes'

let db: Database
let groups: SqlJsAccountGroupRepository

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  groups = new SqlJsAccountGroupRepository(db)
})

const node = (id: number, parentId: number | null): TreeTableNode => ({
  id: groupNodeId(id),
  kind: 'group',
  category: 'expense',
  parentId: parentId === null ? null : groupNodeId(parentId),
  name: `g${id}`,
  cells: [],
})

/** 画面と同じく、差分を1件ずつDBへ書き戻す */
function save(prev: TreeTableNode[], next: TreeTableNode[], sortOrders: Map<string, number>) {
  for (const update of computeTreeNodeUpdates(prev, next, sortOrders)) {
    const { id } = parseNodeId(update.id)
    groups.update(id, {
      parentGroupId: update.parentId === null ? null : parseNodeId(update.parentId).id,
      sortOrder: update.sortOrder,
    })
  }
}

describe('古い一覧から計算した2回目のドロップの保存', () => {
  it('1回目の保存のあとで、古い一覧のまま逆向きに入れ子にするドロップを保存すると、循環参照の検証で失敗する', () => {
    const a = groups.create({ name: 'A', category: 'expense' })
    const b = groups.create({ name: 'B', category: 'expense' })
    const stale = [node(a.id, null), node(b.id, null)]
    const sortOrders = new Map(stale.map((n, i) => [n.id, i]))

    // 1回目: AをBの中へ(保存できる)
    save(stale, [node(b.id, null), node(a.id, b.id)], sortOrders)
    expect(groups.findById(a.id)!.parentGroupId).toBe(b.id)

    // 2回目: 画面の一覧はまだ古い(AもBも最上位)ので、BをAの中へ、という差分になる
    expect(() => save(stale, [node(a.id, null), node(b.id, a.id)], sortOrders)).toThrow(
      'cannot set a descendant group (or itself) as the parent group',
    )
  })
})
