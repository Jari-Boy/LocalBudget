/**
 * splitSettleModel(割勘・精算画面の表示用の変換、計画Issue #153)のユニットテスト。
 * 分担相手の選択ツリー(世帯メンバーと取引先をグループつきで1つの木に並べる)の組み立てと、
 * 選んだ値(m:ID / c:ID)の読み書き、割勘履歴の状態・相手の表示用の組み立てを検証する。
 * DB・DOM非依存の純粋関数。
 */
import { describe, expect, it } from 'vitest'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { buildPartnerCategories, buildSplitHistoryRows, parsePartnerValue, splitEvenly, toPartnerValue } from './splitSettleModel'

const counterpartyCategories: TreeSelectCategory[] = [
  {
    key: 'counterparty',
    name: 'すべての取引先',
    nodes: [
      {
        kind: 'group',
        id: '5',
        name: '友人',
        children: [{ kind: 'item', value: '9', name: '友人A', isActive: true }],
      },
      { kind: 'item', value: '10', name: 'イオン', isActive: true },
    ],
  },
]

describe('buildPartnerCategories', () => {
  it('世帯メンバーと世帯外(取引先)を区分に分け、グループの構造を保つ', () => {
    const categories = buildPartnerCategories(
      [
        { id: 1, name: '夫' },
        { id: 2, name: '妻' },
      ],
      counterpartyCategories,
    )

    expect(categories.map((c) => c.name)).toEqual(['世帯メンバー', '世帯外(取引先)'])
    expect(categories[0].nodes).toEqual([
      { kind: 'item', value: 'm:1', name: '夫', isActive: true },
      { kind: 'item', value: 'm:2', name: '妻', isActive: true },
    ])
    const group = categories[1].nodes[0]
    expect(group).toMatchObject({ kind: 'group', name: '友人' })
    expect(group.kind === 'group' && group.children[0]).toEqual({ kind: 'item', value: 'c:9', name: '友人A', isActive: true })
    expect(categories[1].nodes[1]).toEqual({ kind: 'item', value: 'c:10', name: 'イオン', isActive: true })
  })

  it('除外した世帯メンバー(立替者)は選択肢に出さない', () => {
    const categories = buildPartnerCategories(
      [
        { id: 1, name: '夫' },
        { id: 2, name: '妻' },
      ],
      counterpartyCategories,
      new Set([1]),
    )

    expect(categories[0].nodes.map((n) => n.kind === 'item' && n.name)).toEqual(['妻'])
  })
})

describe('buildPartnerCategories: 他の行で選んだ取引先の除外(計画Issue #271)', () => {
  it('除外した取引先(グループの中のものも)は選択肢に出さず、グループは残す', () => {
    const categories = buildPartnerCategories([], counterpartyCategories, new Set(), new Set([9, 10]))

    const group = categories[1].nodes[0]
    expect(group).toMatchObject({ kind: 'group', name: '友人' })
    expect(group.kind === 'group' && group.children).toEqual([])
    expect(categories[1].nodes).toHaveLength(1)
  })
})

describe('splitEvenly', () => {
  it('合計を人数で均等に分け、割り切れない端数は先の人から1ずつ多く配る', () => {
    expect(splitEvenly(100, 2)).toEqual([50, 50])
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33])
    expect(splitEvenly(1001, 3)).toEqual([334, 334, 333])
    expect(splitEvenly(100, 1)).toEqual([100])
  })

  it('配分の合計は必ず元の合計と一致し、人数が0以下なら空配列、合計0なら全員0', () => {
    expect(splitEvenly(7, 4).reduce((a, b) => a + b, 0)).toBe(7)
    expect(splitEvenly(100, 0)).toEqual([])
    expect(splitEvenly(0, 3)).toEqual([0, 0, 0])
  })
})

describe('parsePartnerValue / toPartnerValue', () => {
  it('m:ID は世帯メンバー、c:ID は世帯外の相手として読む', () => {
    expect(parsePartnerValue('m:2')).toEqual({ kind: 'householdMember', targetId: 2 })
    expect(parsePartnerValue('c:9')).toEqual({ kind: 'counterparty', targetId: 9 })
  })

  it('空文字や不正な値は未選択(targetId が null)として読む', () => {
    expect(parsePartnerValue('')).toEqual({ kind: 'householdMember', targetId: null })
    expect(parsePartnerValue('x:1')).toEqual({ kind: 'householdMember', targetId: null })
  })

  it('行の種類と相手から選択ツリーの値に戻せる', () => {
    expect(toPartnerValue({ kind: 'householdMember', targetId: 2 })).toBe('m:2')
    expect(toPartnerValue({ kind: 'counterparty', targetId: 9 })).toBe('c:9')
    expect(toPartnerValue({ kind: 'counterparty', targetId: null })).toBe('')
  })
})

describe('buildSplitHistoryRows', () => {
  const FOOD = 1
  const CASH = 2
  const ADVANCE_ASSET = 3
  const ADVANCE_LIABILITY = 4
  const accounts = [
    { id: FOOD, category: 'expense', name: '食費', isSystemManaged: false },
    { id: CASH, category: 'asset', name: '現金', isSystemManaged: false },
    { id: ADVANCE_ASSET, category: 'asset', name: '立替金', isSystemManaged: true },
    { id: ADVANCE_LIABILITY, category: 'liability', name: '未払金', isSystemManaged: true },
  ] as Account[]

  function line(
    id: number,
    entryId: number,
    accountId: number,
    side: 'debit' | 'credit',
    amount: number,
    overrides: Partial<JournalLine> = {},
  ): JournalLine {
    return {
      id,
      journalEntryId: entryId,
      accountId,
      projectId: null,
      householdMemberId: 1,
      counterpartyId: null,
      settlementBatchId: null,
      side,
      amount,
      createdAt: '',
      ...overrides,
    }
  }

  function entry(id: number, date: string, memo: string | null, sourceType: JournalEntry['sourceType'], lines: JournalLine[]): JournalEntry {
    return {
      id,
      entryDate: date,
      memo,
      comment: null,
      currency: 'JPY',
      sourceType,
      householdMemberId: 1,
      generatedFromRuleId: null,
      recurringDueDate: null,
      createdAt: '',
      updatedAt: '',
      lines,
    }
  }

  const original = entry(1, '2026-10-05', 'ランチ', 'manual', [line(11, 1, FOOD, 'debit', 1200), line(12, 1, CASH, 'credit', 1200)])
  const split = entry(2, '2026-10-31', 'ランチの割勘', 'expense_splitting', [
    line(21, 2, FOOD, 'debit', 600, { householdMemberId: 2 }),
    line(22, 2, ADVANCE_ASSET, 'debit', 600, { householdMemberId: 1, settlementBatchId: 7 }),
    line(23, 2, FOOD, 'credit', 600, { householdMemberId: 1 }),
    line(24, 2, ADVANCE_LIABILITY, 'credit', 600, { householdMemberId: 2, settlementBatchId: 7 }),
  ])
  const related = new Map([
    [1, new Set([2])],
    [2, new Set([1])],
  ])
  const members = [
    { id: 1, name: '夫' },
    { id: 2, name: '妻' },
  ]

  it('割勘仕訳ごとに、元の支出の日付、割勘仕訳の摘要、参加者(立て替えた人を含む全員)、割勘の総額を1行にする', () => {
    const rows = buildSplitHistoryRows([original, split], accounts, related, members, [])

    expect(rows).toEqual([
      expect.objectContaining({
        splitEntryId: 2,
        date: '2026-10-05',
        memo: 'ランチの割勘',
        participants: '夫、妻',
        totalAmount: 1200,
        isSettled: false,
        canCancel: true,
      }),
    ])
  })

  it('1件の割勘仕訳に複数の相手がいるときは、立て替えた人から順に全員の名前を「、」でつなぎ、総額は元の支出の金額のままにする(計画Issue #340)', () => {
    const multi = entry(6, '2026-10-31', 'まとめて割勘', 'expense_splitting', [
      line(61, 6, FOOD, 'debit', 600, { householdMemberId: 2 }),
      line(62, 6, FOOD, 'credit', 600, { householdMemberId: 1 }),
      line(63, 6, ADVANCE_ASSET, 'debit', 600, { householdMemberId: 1, settlementBatchId: 7 }),
      line(64, 6, ADVANCE_LIABILITY, 'credit', 600, { householdMemberId: 2, settlementBatchId: 7 }),
      line(65, 6, FOOD, 'credit', 400, { householdMemberId: 1, counterpartyId: 55 }),
      line(66, 6, ADVANCE_ASSET, 'debit', 400, { householdMemberId: 1, settlementBatchId: 8 }),
    ])
    const rel = new Map([
      [1, new Set([6])],
      [6, new Set([1])],
    ])

    const batches = [
      { id: 7, settlementBatchGroupId: null, counterpartyId: null },
      { id: 8, settlementBatchGroupId: null, counterpartyId: 90 },
    ]
    const [row] = buildSplitHistoryRows([original, multi], accounts, rel, members, [{ id: 90, name: '田中' }, { id: 55, name: 'セブン' }], [], batches)

    expect(row).toMatchObject({ splitEntryId: 6, participants: '夫、妻、田中', totalAmount: 1200 })
  })

  it('履歴の行は、仕訳が持つ精算バッチの案件(精算バッチのグループ)の名前を持つ。複数のバッチにまたがり案件が違うときは「、」でつなぎ、案件に入っていなければ空(計画Issue #340)', () => {
    const batches = [
      { id: 7, settlementBatchGroupId: 300 },
      { id: 8, settlementBatchGroupId: 301 },
      { id: 9, settlementBatchGroupId: null },
    ]
    const groups = [
      { id: 300, name: '沖縄旅行' },
      { id: 301, name: '生活費' },
    ]
    const multi = entry(6, '2026-10-31', 'まとめて割勘', 'expense_splitting', [
      line(61, 6, ADVANCE_ASSET, 'debit', 600, { householdMemberId: 1, settlementBatchId: 7 }),
      line(62, 6, ADVANCE_LIABILITY, 'credit', 600, { householdMemberId: 2, settlementBatchId: 7 }),
      line(63, 6, ADVANCE_ASSET, 'debit', 400, { householdMemberId: 1, settlementBatchId: 8 }),
      line(64, 6, ADVANCE_LIABILITY, 'credit', 400, { householdMemberId: 3, settlementBatchId: 8 }),
      line(65, 6, ADVANCE_ASSET, 'debit', 100, { householdMemberId: 1, settlementBatchId: 9 }),
    ])
    const rel = new Map([
      [1, new Set([6])],
      [6, new Set([1])],
    ])

    const [inOneCase] = buildSplitHistoryRows([original, split], accounts, related, members, [], [], batches, groups)
    const [spanning] = buildSplitHistoryRows([original, multi], accounts, rel, members, [], [], batches, groups)
    const [noInfo] = buildSplitHistoryRows([original, split], accounts, related, members, [])
    const [noGroup] = buildSplitHistoryRows([original, split], accounts, related, members, [], [], [{ id: 7, settlementBatchGroupId: null }], groups)

    expect(inOneCase.caseName).toBe('沖縄旅行')
    expect(spanning.caseName).toBe('沖縄旅行、生活費')
    expect(noInfo.caseName).toBe('')
    expect(noGroup.caseName).toBe('')
  })

  it('相手へ返す向きの割勘(貸方の行だけを割った)の総額は、負の金額で表す(計画Issue #271)', () => {
    const refund = entry(5, '2026-10-31', '返品の割勘', 'expense_splitting', [
      line(51, 5, FOOD, 'debit', 300, { householdMemberId: 1 }),
      line(52, 5, FOOD, 'credit', 300, { householdMemberId: 2 }),
      line(53, 5, ADVANCE_ASSET, 'credit', 300, { householdMemberId: 1, settlementBatchId: 8 }),
      line(54, 5, ADVANCE_LIABILITY, 'debit', 300, { householdMemberId: 2, settlementBatchId: 8 }),
    ])
    const rel = new Map([
      [1, new Set([5])],
      [5, new Set([1])],
    ])

    const returned = entry(1, '2026-10-05', '返品', 'manual', [line(11, 1, FOOD, 'credit', 300), line(12, 1, CASH, 'debit', 300)])

    const [row] = buildSplitHistoryRows([returned, refund], accounts, rel, members, [])

    expect(row.totalAmount).toBe(-300)
  })

  it('割勘対象行の記録を持つ割勘は、割った行を持つ仕訳だけを元の支出の日付に使う(計画Issue #271)', () => {
    const other = entry(4, '2026-09-01', null, 'manual', [line(41, 4, FOOD, 'debit', 800), line(42, 4, CASH, 'credit', 800)])
    const both = new Map([
      [1, new Set([2])],
      [4, new Set([2])],
      [2, new Set([1, 4])],
    ])

    const [row] = buildSplitHistoryRows([original, other, split], accounts, both, members, [], [{ splitEntryId: 2, sourceLineId: 11 }])

    expect(row.date).toBe('2026-10-05')
  })

  it('立替金・未払金の残高がすべて0なら精算済みで、精算が進んだ割勘は取り消せない', () => {
    const settlement = entry(3, '2026-11-02', '精算', 'manual', [
      line(31, 3, CASH, 'debit', 600),
      line(32, 3, ADVANCE_ASSET, 'credit', 600, { householdMemberId: 1, settlementBatchId: 7 }),
      line(33, 3, ADVANCE_LIABILITY, 'debit', 600, { householdMemberId: 2, settlementBatchId: 7 }),
      line(34, 3, CASH, 'credit', 600),
    ])

    const [row] = buildSplitHistoryRows([original, split, settlement], accounts, related, members, [])

    expect(row).toMatchObject({ isSettled: true, canCancel: false })
  })

  it('割勘仕訳に摘要が無いときは、元の支出の摘要を使い、複数をまとめた割勘は件数で表す', () => {
    const noMemo = { ...split, memo: null }

    const [one] = buildSplitHistoryRows([original, noMemo], accounts, related, members, [])

    expect(one.memo).toBe('ランチ')
  })

  it('複数の元の支出をまとめた割勘は、日付を最も古い支出にする(摘要は割勘仕訳の摘要)', () => {
    const second = entry(4, '2026-10-06', null, 'manual', [line(41, 4, FOOD, 'debit', 800), line(42, 4, CASH, 'credit', 800)])
    const both = new Map([
      [1, new Set([2])],
      [4, new Set([2])],
      [2, new Set([1, 4])],
    ])

    const [row] = buildSplitHistoryRows([original, second, split], accounts, both, members, [])

    expect(row).toMatchObject({ date: '2026-10-05', memo: 'ランチの割勘' })

    const [noMemoRow] = buildSplitHistoryRows([original, second, { ...split, memo: '' }], accounts, both, members, [])
    expect(noMemoRow.memo).toBe('2件の支出')
  })
})
