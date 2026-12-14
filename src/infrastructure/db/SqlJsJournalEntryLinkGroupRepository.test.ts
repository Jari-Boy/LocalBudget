/**
 * SqlJsJournalEntryLinkGroupRepository の統合テスト。
 * sql.js(SQLite WASM)をNode上で実際に動かし、docs/domain/journal.md 1.8・
 * docs/schema/journal.sql に定義された関連仕訳グループ(journal_entry_link_groups/
 * journal_entry_link_group_memberships)の作成・参照、joinOrCreateGroupsによる
 * 参加/新規作成の判定、仕訳削除時のON DELETE CASCADE、メンバー0件時のグループ自動削除
 * (計画Issue #138)、割勘仕訳を削除したときに割勘専用グループも消えること(origin_entry_id)を検証する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { createTestDatabase } from './createTestDatabase'
import { runMigrations } from './migrations'
import { SqlJsAccountRepository } from './SqlJsAccountRepository'
import { SqlJsJournalEntryRepository } from './SqlJsJournalEntryRepository'
import { SqlJsJournalEntryLinkGroupRepository } from './SqlJsJournalEntryLinkGroupRepository'

let db: Database
let repository: SqlJsJournalEntryLinkGroupRepository
let journalEntryRepository: SqlJsJournalEntryRepository
let memberId: number
let expenseAccountId: number
let cashAccountId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  const accounts = new SqlJsAccountRepository(db)
  journalEntryRepository = new SqlJsJournalEntryRepository(db)
  repository = new SqlJsJournalEntryLinkGroupRepository(db)
  memberId = insertHouseholdMember(db, '自分')
  expenseAccountId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  cashAccountId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
})

function createEntry(): number {
  return journalEntryRepository.create({
    householdMemberId: memberId,
    entryDate: '2026-11-01',
    lines: [
      { householdMemberId: memberId, accountId: expenseAccountId, side: 'debit', amount: 1000 },
      { householdMemberId: memberId, accountId: cashAccountId, side: 'credit', amount: 1000 },
    ],
  }).id
}

describe('createGroup / addMember / findGroupIdsForEntry', () => {
  it('journalEntryIdsをメンバーとする新規グループを作成し、各メンバーのfindGroupIdsForEntryで参照できる', () => {
    const entryA = createEntry()
    const entryB = createEntry()

    const group = repository.createGroup([entryA, entryB])

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([group.id])
  })

  it('addMemberで既存グループに仕訳を追加できる', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const group = repository.createGroup([entryA, entryB])

    repository.addMember(group.id, entryC)

    expect(repository.findGroupIdsForEntry(entryC)).toEqual([group.id])
  })

  it('addMemberは既に所属済みの仕訳に対しては何もしない(重複エラーにならない)', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    expect(() => repository.addMember(group.id, entryA)).not.toThrow()
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
  })

  it('グループに所属していない仕訳に対してはfindGroupIdsForEntryが空配列を返す', () => {
    const entryA = createEntry()

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([])
  })
})

describe('joinOrCreateGroups', () => {
  it('anchorが既存グループを持たない場合、anchor・newEntryIdsをまとめた新規グループを作成する', () => {
    const entryA = createEntry()
    const entryB = createEntry()

    repository.joinOrCreateGroups([entryA], [entryB])

    const groupIds = repository.findGroupIdsForEntry(entryA)
    expect(groupIds).toHaveLength(1)
    expect(repository.findGroupIdsForEntry(entryB)).toEqual(groupIds)
  })

  it('anchorが既存グループを持つ場合、newEntryIdsをそのグループへ参加させる', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const existingGroup = repository.createGroup([entryA, entryB])

    repository.joinOrCreateGroups([entryA], [entryC])

    expect(repository.findGroupIdsForEntry(entryC)).toEqual([existingGroup.id])
    // entryBは既存グループのまま変化しない
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([existingGroup.id])
  })

  it('anchorが複数の異なる既存グループに所属する場合、newEntryIdsを全グループに参加させるが、それらのグループ自体は統合しない', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryNew = createEntry()
    const groupA = repository.createGroup([entryA, createEntry()])
    const groupB = repository.createGroup([entryB, createEntry()])

    repository.joinOrCreateGroups([entryA, entryB], [entryNew])

    expect(new Set(repository.findGroupIdsForEntry(entryNew))).toEqual(new Set([groupA.id, groupB.id]))
    // entryA・entryBそれぞれの既存の所属は変わらない(統合されない)
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([groupA.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([groupB.id])
  })
})

describe('linkAllAnchors(割勘、計画Issue #369)', () => {
  it('一部の元仕訳だけが既存グループに所属していても、全ての元仕訳と割勘仕訳で新規グループ1つを作り、既存グループは変えない', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const split = createEntry()
    const otherA = createEntry()
    const groupA = repository.createGroup([entryA, otherA])

    repository.linkAllAnchors([entryA, entryB, entryC], [split])

    const splitGroups = repository.findGroupIdsForEntry(split)
    expect(splitGroups).toHaveLength(1)
    expect(splitGroups).not.toContain(groupA.id)
    // 全ての元仕訳が、割勘仕訳と同じグループに入る(Aは既存グループにも残る)
    expect(repository.findGroupIdsForEntry(entryB)).toEqual(splitGroups)
    expect(repository.findGroupIdsForEntry(entryC)).toEqual(splitGroups)
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([groupA.id, ...splitGroups])
    // 既存グループのメンバーは変わらない(割勘仕訳は加わらない)
    const membersOfGroupA = repository
      .findAllMemberships()
      .filter((m) => m.linkGroupId === groupA.id)
      .map((m) => m.journalEntryId)
    expect(membersOfGroupA.sort()).toEqual([entryA, otherA].sort())
  })

  it('全ての元仕訳が未所属なら、元仕訳と割勘仕訳をまとめた新規グループ1つを作る', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()

    repository.linkAllAnchors([entryA, entryB], [split])

    const groupIds = repository.findGroupIdsForEntry(split)
    expect(groupIds).toHaveLength(1)
    expect(repository.findGroupIdsForEntry(entryA)).toEqual(groupIds)
    expect(repository.findGroupIdsForEntry(entryB)).toEqual(groupIds)
  })

  it('元仕訳が別々の既存グループに所属しても、割勘仕訳は新規グループ1つだけに属し、既存グループは統合も変更もしない', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()
    const groupA = repository.createGroup([entryA, createEntry()])
    const groupB = repository.createGroup([entryB, createEntry()])

    repository.linkAllAnchors([entryA, entryB], [split])

    const splitGroups = repository.findGroupIdsForEntry(split)
    expect(splitGroups).toHaveLength(1)
    expect(splitGroups).not.toContain(groupA.id)
    expect(splitGroups).not.toContain(groupB.id)
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([groupA.id, ...splitGroups])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([groupB.id, ...splitGroups])
    expect(repository.findAllMemberships().filter((m) => m.linkGroupId === groupA.id)).toHaveLength(2)
    expect(repository.findAllMemberships().filter((m) => m.linkGroupId === groupB.id)).toHaveLength(2)
  })

  it('元仕訳が1件で既存グループに所属していても、既存グループへは加えず、元仕訳と割勘仕訳の新規グループを作る', () => {
    const entryA = createEntry()
    const split = createEntry()
    const groupA = repository.createGroup([entryA, createEntry()])

    repository.linkAllAnchors([entryA], [split])

    const splitGroups = repository.findGroupIdsForEntry(split)
    expect(splitGroups).toHaveLength(1)
    expect(splitGroups).not.toContain(groupA.id)
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([groupA.id, ...splitGroups])
  })

  it('元仕訳・割勘仕訳のidが重複して渡されても、重複なく1グループにまとめる', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()

    repository.linkAllAnchors([entryA, entryA, entryB], [split, split])

    const groupIds = repository.findGroupIdsForEntry(split)
    expect(groupIds).toHaveLength(1)
    expect(repository.findAllMemberships().filter((m) => m.linkGroupId === groupIds[0])).toHaveLength(3)
  })
})
describe('linkAllAnchors の originEntryId(割勘の取り消しでグループも消す)', () => {
  it('originEntryId に割勘仕訳を渡したグループは、割勘仕訳を削除するとグループごと消え、元仕訳どうしの関連も消える', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const split = createEntry()
    repository.linkAllAnchors([entryA, entryB, entryC], [split], { originEntryId: split })

    journalEntryRepository.delete(split)

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryC)).toEqual([])
    expect(repository.findAllGroups()).toEqual([])
  })

  it('割勘前から元仕訳が持っていたグループは、割勘仕訳を削除しても変わらない', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()
    const before = repository.createGroup([entryA, entryB])
    repository.linkAllAnchors([entryA, entryB], [split], { originEntryId: split })

    journalEntryRepository.delete(split)

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([before.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([before.id])
    expect(repository.findAllGroups().map((g) => g.id)).toEqual([before.id])
  })

  it('割勘のあとに同じグループへ足された仕訳も、割勘仕訳を削除するとグループごと消える', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()
    const later = createEntry()
    repository.linkAllAnchors([entryA, entryB], [split], { originEntryId: split })
    const [groupId] = repository.findGroupIdsForEntry(split)
    repository.addMember(groupId, later)

    journalEntryRepository.delete(split)

    expect(repository.findGroupIdsForEntry(later)).toEqual([])
    expect(repository.findAllGroups()).toEqual([])
  })

  it('元仕訳を削除しても、割勘専用グループは消えず、割勘仕訳との関連は残る', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const split = createEntry()
    repository.linkAllAnchors([entryA, entryB], [split], { originEntryId: split })
    const [groupId] = repository.findGroupIdsForEntry(split)

    journalEntryRepository.delete(entryA)

    expect(repository.findGroupIdsForEntry(split)).toEqual([groupId])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([groupId])
  })

  it('originEntryId を渡さない linkAllAnchors(相殺・関連仕訳の起票)は、新しい仕訳を削除してもグループが残る', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const created = createEntry()
    repository.linkAllAnchors([entryA, entryB], [created])
    const [groupId] = repository.findGroupIdsForEntry(created)

    journalEntryRepository.delete(created)

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([groupId])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([groupId])
  })
})

describe('findAllMemberships', () => {
  it('作成した全グループの所属関係を返す', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    const memberships = repository.findAllMemberships()

    expect(memberships.filter((m) => m.linkGroupId === group.id).map((m) => m.journalEntryId).sort()).toEqual(
      [entryA, entryB].sort(),
    )
  })
})

describe('ON DELETE CASCADE / グループ自動削除', () => {
  it('メンバーの仕訳を削除すると、そのメンバーの所属行だけが削除される', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const group = repository.createGroup([entryA, entryB, entryC])

    journalEntryRepository.delete(entryA)

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryC)).toEqual([group.id])
  })

  it('グループのメンバーが0件になった時点で、グループ自体も自動的に削除される', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    journalEntryRepository.delete(entryA)
    journalEntryRepository.delete(entryB)

    const [result] = db.exec('SELECT id FROM journal_entry_link_groups WHERE id = ?', [group.id])
    expect(result).toBeUndefined()
  })
})

describe('removeMember', () => {
  it('グループから仕訳を除外すると、findGroupIdsForEntryが空配列を返すようになる', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const group = repository.createGroup([entryA, entryB, entryC])

    repository.removeMember(group.id, entryC)

    expect(repository.findGroupIdsForEntry(entryC)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([group.id])
  })

  it('残りのメンバーが0件になった場合、グループ自体も自動的に削除される', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    repository.removeMember(group.id, entryA)
    repository.removeMember(group.id, entryB)

    const [result] = db.exec('SELECT id FROM journal_entry_link_groups WHERE id = ?', [group.id])
    expect(result).toBeUndefined()
  })

  it('所属していない仕訳を指定しても何もしない(エラーにならない)', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const group = repository.createGroup([entryA, entryB])

    expect(() => repository.removeMember(group.id, entryC)).not.toThrow()
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([group.id])
  })
})

describe('moveMember', () => {
  it('既存のグループへ移動すると、移動元から除外され移動先に参加する', () => {
    const anchor = createEntry()
    const entryA = createEntry()
    const entryB = createEntry()
    const entryMoving = createEntry()
    const sourceGroup = repository.createGroup([anchor, entryMoving])
    const targetGroup = repository.createGroup([anchor, entryA, entryB])

    repository.moveMember(sourceGroup.id, targetGroup.id, anchor, entryMoving)

    expect(repository.findGroupIdsForEntry(entryMoving)).toEqual([targetGroup.id])
    // 移動元グループ自体はanchorが残っているため削除されない
    expect(repository.findGroupIdsForEntry(anchor).sort()).toEqual([sourceGroup.id, targetGroup.id].sort())
    // 移動先の既存メンバーは影響を受けない
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([targetGroup.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([targetGroup.id])
  })

  it('targetGroupIdにnullを渡すと、anchorEntryIdとjournalEntryIdをメンバーとする新規グループへ移動する', () => {
    const anchor = createEntry()
    const entryOther = createEntry()
    const entryMoving = createEntry()
    const sourceGroup = repository.createGroup([anchor, entryOther, entryMoving])

    repository.moveMember(sourceGroup.id, null, anchor, entryMoving)

    const newGroupIds = repository.findGroupIdsForEntry(entryMoving)
    expect(newGroupIds).toHaveLength(1)
    expect(newGroupIds[0]).not.toBe(sourceGroup.id)
    expect(repository.findGroupIdsForEntry(anchor)).toEqual(expect.arrayContaining([sourceGroup.id, newGroupIds[0]]))
    // 移動元グループのentryOtherは影響を受けない
    expect(repository.findGroupIdsForEntry(entryOther)).toEqual([sourceGroup.id])
  })

  it('移動元グループの残りメンバーが0件になった場合、グループ自体も自動的に削除される', () => {
    const anchor = createEntry()
    const entryMoving = createEntry()
    const otherGroupMember = createEntry()
    const sourceGroup = repository.createGroup([anchor, entryMoving])
    const targetGroup = repository.createGroup([anchor, otherGroupMember])
    // 先にanchorを除外し、sourceGroupをentryMoving1件だけの状態にしておく
    // (createGroupは2件未満を許可しないため、この手順でのみ到達できる状態)
    repository.removeMember(sourceGroup.id, anchor)

    repository.moveMember(sourceGroup.id, targetGroup.id, anchor, entryMoving)

    const [result] = db.exec('SELECT id FROM journal_entry_link_groups WHERE id = ?', [sourceGroup.id])
    expect(result).toBeUndefined()
    expect(repository.findGroupIdsForEntry(entryMoving)).toEqual([targetGroup.id])
  })
})

describe('removeMembers', () => {
  it('複数の仕訳をまとめて除外し、選ばなかった仕訳は残る', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const entryD = createEntry()
    const group = repository.createGroup([entryA, entryB, entryC, entryD])

    repository.removeMembers(group.id, [entryB, entryC])

    expect(repository.findGroupIdsForEntry(entryB)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryC)).toEqual([])
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryD)).toEqual([group.id])
  })

  it('全メンバーを除外するとグループ自体も自動的に削除される', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    repository.removeMembers(group.id, [entryA, entryB])

    const [result] = db.exec('SELECT id FROM journal_entry_link_groups WHERE id = ?', [group.id])
    expect(result).toBeUndefined()
  })

  it('途中で失敗したら、それまでの除外も取り消されて何も反映されない', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const entryC = createEntry()
    const group = repository.createGroup([entryA, entryB, entryC])

    // 3件目に数値でないidを渡して、途中で失敗させる
    expect(() => repository.removeMembers(group.id, [entryA, entryB, {} as unknown as number])).toThrow()

    expect(repository.findGroupIdsForEntry(entryA)).toEqual([group.id])
    expect(repository.findGroupIdsForEntry(entryB)).toEqual([group.id])
  })
})

describe('moveMembers', () => {
  it('既存のグループへまとめて移動すると、移動元から除外され移動先に参加する', () => {
    const anchor = createEntry()
    const entryA = createEntry()
    const moving1 = createEntry()
    const moving2 = createEntry()
    const sourceGroup = repository.createGroup([anchor, moving1, moving2])
    const targetGroup = repository.createGroup([anchor, entryA])

    repository.moveMembers(sourceGroup.id, targetGroup.id, anchor, [moving1, moving2])

    expect(repository.findGroupIdsForEntry(moving1)).toEqual([targetGroup.id])
    expect(repository.findGroupIdsForEntry(moving2)).toEqual([targetGroup.id])
    expect(repository.findGroupIdsForEntry(entryA)).toEqual([targetGroup.id])
  })

  it('新しいグループへ移動するとき、作られるグループは1つだけで、全件がそこに入る', () => {
    const anchor = createEntry()
    const other = createEntry()
    const moving1 = createEntry()
    const moving2 = createEntry()
    const sourceGroup = repository.createGroup([anchor, other, moving1, moving2])
    const before = repository.findAllGroups().length

    repository.moveMembers(sourceGroup.id, null, anchor, [moving1, moving2])

    expect(repository.findAllGroups().length).toBe(before + 1)
    const newGroupIds = repository.findGroupIdsForEntry(moving1)
    expect(newGroupIds).toHaveLength(1)
    expect(newGroupIds[0]).not.toBe(sourceGroup.id)
    expect(repository.findGroupIdsForEntry(moving2)).toEqual(newGroupIds)
    expect(repository.findGroupIdsForEntry(other)).toEqual([sourceGroup.id])
  })

  it('移動元の残りが0件になったグループは自動的に削除される', () => {
    const anchor = createEntry()
    const moving1 = createEntry()
    const moving2 = createEntry()
    const otherMember = createEntry()
    const sourceGroup = repository.createGroup([moving1, moving2])
    const targetGroup = repository.createGroup([anchor, otherMember])

    repository.moveMembers(sourceGroup.id, targetGroup.id, anchor, [moving1, moving2])

    const [result] = db.exec('SELECT id FROM journal_entry_link_groups WHERE id = ?', [sourceGroup.id])
    expect(result).toBeUndefined()
  })

  it('途中で失敗したら、除外も取り消されて何も反映されない(新しいグループも作られない)', () => {
    const anchor = createEntry()
    const moving1 = createEntry()
    const sourceGroup = repository.createGroup([anchor, moving1])
    const before = repository.findAllGroups().length

    expect(() => repository.moveMembers(sourceGroup.id, null, anchor, [moving1, {} as unknown as number])).toThrow()

    expect(repository.findGroupIdsForEntry(moving1)).toEqual([sourceGroup.id])
    expect(repository.findAllGroups().length).toBe(before)
  })
})

describe('findAllGroups / renameGroup', () => {
  it('作成直後のグループはnameがnullで、findAllGroupsで参照できる', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    const groups = repository.findAllGroups()

    expect(groups.find((g) => g.id === group.id)?.name).toBeNull()
  })

  it('renameGroupで名前を設定すると、findAllGroupsに反映される', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])

    repository.renameGroup(group.id, '26/7生活費')

    expect(repository.findAllGroups().find((g) => g.id === group.id)?.name).toBe('26/7生活費')
  })

  it('renameGroupにnullを渡すと、名前が未設定(null)に戻る', () => {
    const entryA = createEntry()
    const entryB = createEntry()
    const group = repository.createGroup([entryA, entryB])
    repository.renameGroup(group.id, '26/7生活費')

    repository.renameGroup(group.id, null)

    expect(repository.findAllGroups().find((g) => g.id === group.id)?.name).toBeNull()
  })
})

function insertHouseholdMember(database: Database, name: string): number {
  database.run(`INSERT INTO household_members (name) VALUES (?)`, [name])
  return (database.exec('SELECT last_insert_rowid() AS id')[0].values[0][0] as number)
}
