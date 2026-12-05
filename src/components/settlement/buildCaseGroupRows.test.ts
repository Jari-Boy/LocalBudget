/**
 * buildCaseGroupRows(精算タブ・履歴タブの一覧を、案件(精算バッチのグループ)ごとにまとめる純粋関数、計画Issue #340)の
 * ユニットテスト。案件が無いときは平らなまま返すこと、案件ごとに見出しの行を出し、中の項目を字下げの深さつきで並べること、
 * 入れ子の案件では親の見出しの合計が中の全項目の合計になること、サブグループと直属の項目が共通の表示順(sortOrder)で
 * 混ざること、中身の無い案件は出さないこと、案件に入っていない項目は末尾の「案件なし」にまとめること、
 * 閉じた見出しは中身の行を出さないことを検証する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { buildCaseGroupRows } from './buildCaseGroupRows'

const group = (id: number, name: string, parentGroupId: number | null = null, sortOrder = 0): SettlementBatchGroup => ({
  id,
  name,
  parentGroupId,
  sortOrder,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})

interface Item {
  name: string
  groupId: number | null
  amount: number
  sortOrder?: number
}
const sum = (items: readonly Item[]) => items.reduce((total, i) => total + i.amount, 0)
const build = (groups: SettlementBatchGroup[], items: Item[], collapsed: string[] = []) =>
  buildCaseGroupRows({
    groups,
    items,
    groupIdOf: (i) => i.groupId,
    sortOrderOf: (i) => i.sortOrder ?? 0,
    summarize: sum,
    collapsed: new Set(collapsed),
  })

/** 行を、「見出し:名前(深さ,件数,合計)」「項目:名前(深さ)」の文字列にして比べやすくする */
const show = (rows: ReturnType<typeof build>) =>
  rows.map((r) => (r.kind === 'group' ? `見出し:${r.name}(${r.depth},${r.itemCount},${r.summary})` : `項目:${r.item.name}(${r.depth})`))

describe('buildCaseGroupRows', () => {
  it('案件に入っている項目が1つも無いときは、見出しを出さず、項目を平らに(深さ0で)元の順に返す', () => {
    const items = [
      { name: 'A', groupId: null, amount: 1 },
      { name: 'B', groupId: null, amount: 2 },
    ]
    expect(show(build([group(1, '生活費')], items))).toEqual(['項目:A(0)', '項目:B(0)'])
  })

  it('案件ごとに見出しの行を出し、中の項目を1段字下げして並べる。見出しに件数と合計を持たせる', () => {
    const rows = build(
      [group(1, '沖縄旅行'), group(2, '生活費', null, 1)],
      [
        { name: '沖縄 妻', groupId: 1, amount: 42000 },
        { name: '沖縄 田中', groupId: 1, amount: 6000 },
        { name: '生活 妻', groupId: 2, amount: 45562 },
      ],
    )

    expect(show(rows)).toEqual([
      '見出し:沖縄旅行(0,2,48000)',
      '項目:沖縄 妻(1)',
      '項目:沖縄 田中(1)',
      '見出し:生活費(0,1,45562)',
      '項目:生活 妻(1)',
    ])
  })

  it('入れ子の案件では、親の見出しの件数・合計は中の全項目(子の案件の中も)のものになり、子の見出しはさらに字下げされる', () => {
    const rows = build(
      [group(1, '旅行'), group(2, '2026年', 1), group(3, '沖縄旅行', 2), group(4, '2025年', 1, 1)],
      [
        { name: '沖縄 妻', groupId: 3, amount: 42000 },
        { name: '沖縄 田中', groupId: 3, amount: 6000 },
        { name: '京都 妻', groupId: 4, amount: 12000 },
      ],
    )

    expect(show(rows)).toEqual([
      '見出し:旅行(0,3,60000)',
      '見出し:2026年(1,2,48000)',
      '見出し:沖縄旅行(2,2,48000)',
      '項目:沖縄 妻(3)',
      '項目:沖縄 田中(3)',
      '見出し:2025年(1,1,12000)',
      '項目:京都 妻(2)',
    ])
  })

  it('サブグループと直属の項目は、共通の表示順(sortOrder)で混ざり、同じ順なら見出しが先になる', () => {
    const rows = build(
      [group(1, '2026年'), group(2, '沖縄旅行', 1, 0)],
      [
        { name: '北海道', groupId: 1, amount: 30000, sortOrder: 1 },
        { name: '沖縄 妻', groupId: 2, amount: 42000 },
        { name: '大阪', groupId: 1, amount: 10000, sortOrder: 0 },
      ],
    )

    expect(show(rows)).toEqual([
      '見出し:2026年(0,3,82000)',
      '見出し:沖縄旅行(1,1,42000)',
      '項目:沖縄 妻(2)',
      '項目:大阪(1)',
      '項目:北海道(1)',
    ])
  })

  it('中身の項目が1つも無い案件は、見出しも出さない', () => {
    const rows = build([group(1, '空の案件'), group(2, '生活費', null, 1)], [{ name: '生活 妻', groupId: 2, amount: 1 }])

    expect(show(rows)).toEqual(['見出し:生活費(0,1,1)', '項目:生活 妻(1)'])
  })

  it('案件に入っていない項目(案件が無い・消えた案件)は、末尾の「案件なし」の見出しにまとめる', () => {
    const rows = build(
      [group(1, '生活費')],
      [
        { name: '生活 妻', groupId: 1, amount: 100 },
        { name: '単独', groupId: null, amount: 7 },
        { name: '消えた案件', groupId: 99, amount: 3 },
      ],
    )

    expect(show(rows)).toEqual(['見出し:生活費(0,1,100)', '項目:生活 妻(1)', '見出し:案件なし(0,2,10)', '項目:単独(1)', '項目:消えた案件(1)'])
    expect(rows.find((r) => r.kind === 'group' && r.groupId === null)).toMatchObject({ key: 'none' })
  })

  it('閉じた見出し(キーを collapsed に渡す)は、見出しだけを出し、中の行(子の見出しを含む)は出さない。合計は変わらない', () => {
    const groups = [group(1, '旅行'), group(2, '2026年', 1)]
    const items = [{ name: '沖縄', groupId: 2, amount: 5 }]

    const rows = build(groups, items, ['g:1'])

    expect(show(rows)).toEqual(['見出し:旅行(0,1,5)'])
    expect(rows[0]).toMatchObject({ kind: 'group', collapsed: true, key: 'g:1' })
    expect(show(build(groups, items, ['g:2']))).toEqual(['見出し:旅行(0,1,5)', '見出し:2026年(1,1,5)'])
  })
})
