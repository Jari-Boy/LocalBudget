import { describe, expect, it } from 'vitest'
import { planLinkAllAnchors } from './planLinkAllAnchors'

/**
 * planLinkAllAnchors(割勘で、選んだ全ての元仕訳と割勘仕訳を関連仕訳グループで結ぶ判定、計画Issue #363)のテスト。
 * DBアクセスなしの純粋関数。planJoinOrCreateGroupsと違い、既存グループに所属しない元仕訳も取りこぼさないことを検証する。
 */
describe('planLinkAllAnchors', () => {
  it('元仕訳がいずれのグループにも未所属なら、全てを含む新規グループ1つを作る(従来どおり)', () => {
    const plan = planLinkAllAnchors([1, 2], [3], new Map())

    expect(plan).toEqual({ joinGroupIds: [], createGroupEntryIds: [1, 2, 3] })
  })

  it('一部が既存グループ所属・一部が未所属なら、割勘仕訳を既存グループに加え、未所属の元仕訳と割勘仕訳で新規グループを作る', () => {
    const plan = planLinkAllAnchors([1, 2], [3], new Map([[1, [100]]]))

    expect(plan).toEqual({ joinGroupIds: [100], createGroupEntryIds: [2, 3] })
  })

  it('別々の既存グループに所属するなら、割勘仕訳を全グループに加え、新規グループは作らない(グループは統合しない)', () => {
    const plan = planLinkAllAnchors(
      [1, 2],
      [3],
      new Map([
        [1, [100]],
        [2, [200]],
      ]),
    )

    expect(plan).toEqual({ joinGroupIds: [100, 200], createGroupEntryIds: null })
  })

  it('元仕訳が1件で既存グループに所属するなら、従来どおりそのグループへ加えるだけ', () => {
    const plan = planLinkAllAnchors([1], [3], new Map([[1, [100]]]))

    expect(plan).toEqual({ joinGroupIds: [100], createGroupEntryIds: null })
  })

  it('元仕訳・新しい仕訳のidの重複を排除する', () => {
    const plan = planLinkAllAnchors([1, 1, 2], [3, 3], new Map([[1, [100]]]))

    expect(plan).toEqual({ joinGroupIds: [100], createGroupEntryIds: [2, 3] })
  })
})
