/**
 * buildExpenseBreakdown(分析画面の「費用の内訳」の木、計画Issue #339)のユニットテスト。
 * 期間の費用を、切り口(科目・取引先・プロジェクト・精算バッチ)ごとに集計し、マスタのグループ階層で木にする。
 * - 末端(科目・取引先など)とグループ(配下の合計)を、金額の大きい順に並べる
 * - 返金・取消で金額がマイナスになった行も出し、どの切り口でも最上位の合計とグループの金額がPLと一致する。
 *   ちょうど打ち消されて0になった末端は出さない
 * - 未設定(取引先なしなど)は専用の末端にし、金額に関係なく一番下に並べる(上位の件数にも数えない)
 * - 最上位の件数が上限(7)を超えたら、残りを「その他」のグループにまとめる(開くと残りが出る)
 * - 世帯メンバー等の絞り込み(FinancialStatementFilter)と期間が効く
 * - buildCategoryTrend は同じ木を、月ごとの金額の列で作る(費用の推移グラフと月次の表の元データ)。
 *   科目の区分を指定でき、収益・費用は月の金額、資産・負債・純資産は月末の残高(その月より前の仕訳も含む)にする
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry, JournalLine } from '../journal/JournalEntry'
import { generateFilteredProfitAndLoss } from '../financial-statement/generateFilteredProfitAndLoss'
import {
  buildExpenseBreakdown,
  buildCategoryTrend,
  MAX_BREAKDOWN_ROOTS,
  type BreakdownMasters,
  type BreakdownNode,
} from './buildExpenseBreakdown'

function expense(id: number, name: string, accountGroupId: number | null = null): Account {
  return {
    id,
    category: 'expense',
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  }
}

const cash: Account = { ...expense(1, '現金'), category: 'asset' }

let nextLineId = 1
function line(accountId: number, side: 'debit' | 'credit', amount: number, extra: Partial<JournalLine> = {}): JournalLine {
  return {
    id: nextLineId++,
    journalEntryId: 0,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
    ...extra,
  }
}

function entry(id: number, entryDate: string, lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate,
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines: lines.map((l) => ({ ...l, journalEntryId: id })),
  }
}

const group = (id: number, name: string, parentGroupId: number | null = null) => ({
  id,
  name,
  parentGroupId,
  sortOrder: 0,
})

const emptyMasters: BreakdownMasters = {
  accounts: [cash],
  accountGroups: [],
  counterparties: [],
  counterpartyGroups: [],
  projects: [],
  projectGroups: [],
  settlementBatches: [],
  settlementBatchGroups: [],
}

const LABELS = { none: '(なし)', other: 'その他' }
const PERIOD = { from: '2026-10-01', to: '2026-10-31' }

function build(
  entries: JournalEntry[],
  masters: Partial<BreakdownMasters>,
  dimension: Parameters<typeof buildExpenseBreakdown>[0]['dimension'],
  filter = {},
): BreakdownNode[] {
  return buildExpenseBreakdown({
    entries,
    period: PERIOD,
    filter,
    dimension,
    masters: { ...emptyMasters, ...masters },
    labels: LABELS,
  })
}

const summary = (nodes: readonly BreakdownNode[]): [string, number][] => nodes.map((n) => [n.name, n.amount])

describe('buildExpenseBreakdown(科目)', () => {
  const accounts = [cash, expense(2, '食費', 10), expense(3, '日用品', 10), expense(4, '住居費'), expense(5, '外食', 11)]
  const accountGroups = [
    { ...group(10, '生活'), category: 'expense' as const },
    { ...group(11, '食', 10), category: 'expense' as const },
  ]
  const entries = [
    entry(1, '2026-10-02', [line(2, 'debit', 3000), line(1, 'credit', 3000)]),
    entry(2, '2026-10-03', [line(3, 'debit', 1000), line(1, 'credit', 1000)]),
    entry(3, '2026-10-04', [line(4, 'debit', 9000), line(1, 'credit', 9000)]),
    entry(4, '2026-10-05', [line(5, 'debit', 2000), line(1, 'credit', 2000)]),
  ]

  it('グループに入っていない科目と最上位グループを、金額の大きい順に並べる', () => {
    const nodes = build(entries, { accounts, accountGroups }, 'account')
    expect(summary(nodes)).toEqual([
      ['住居費', 9000],
      ['生活', 6000],
    ])
  })

  it('グループは配下の合計を持ち、入れ子のグループと科目を子に持つ(金額の大きい順)', () => {
    const nodes = build(entries, { accounts, accountGroups }, 'account')
    const living = nodes.find((n) => n.name === '生活')!
    expect(summary(living.children!)).toEqual([
      ['食費', 3000],
      ['食', 2000],
      ['日用品', 1000],
    ])
    expect(living.children!.find((n) => n.name === '食')!.children!.map((n) => n.name)).toEqual(['外食'])
  })

  it('末端は子を持たず、グループは配下の科目のidをすべて持つ', () => {
    const nodes = build(entries, { accounts, accountGroups }, 'account')
    expect(nodes.find((n) => n.name === '住居費')!.children).toBeUndefined()
    expect([...nodes.find((n) => n.name === '生活')!.entityIds].sort()).toEqual([2, 3, 5])
  })

  it('返金でマイナスになった科目も出し、グループの合計はPLのグループの金額と一致する', () => {
    // 日用品は 1,000 − 1,300 = −300
    const refunded = [...entries, entry(5, '2026-10-06', [line(1, 'debit', 1300), line(3, 'credit', 1300)])]
    const nodes = build(refunded, { accounts, accountGroups }, 'account')
    const living = nodes.find((n) => n.name === '生活')!
    expect(living.amount).toBe(3000 - 300 + 2000)
    expect(living.children!.find((n) => n.name === '日用品')!.amount).toBe(-300)
    const pl = generateFilteredProfitAndLoss(refunded, accounts as Account[], PERIOD.from, PERIOD.to)
    expect(nodes.reduce((sum, n) => sum + n.amount, 0)).toBe(pl.totalExpense)
  })

  it('返金でちょうど打ち消されて0になった科目は出さない', () => {
    const cancelled = [...entries, entry(5, '2026-10-06', [line(1, 'debit', 1000), line(3, 'credit', 1000)])]
    const living = build(cancelled, { accounts, accountGroups }, 'account').find((n) => n.name === '生活')!
    expect(living.children!.map((n) => n.name)).not.toContain('日用品')
  })

  it('取引先の切り口でも、返金だけの取引先を落とさず、合計が費用の合計と一致する', () => {
    const withRefund = [
      entry(1, '2026-10-02', [line(2, 'debit', 1000, { counterpartyId: 7 }), line(1, 'credit', 1000)]),
      entry(2, '2026-10-03', [line(1, 'debit', 300), line(2, 'credit', 300, { counterpartyId: 8 })]),
    ]
    const nodes = build(
      withRefund,
      {
        accounts,
        counterparties: [
          { id: 7, name: 'A', counterpartyGroupId: null },
          { id: 8, name: 'B', counterpartyGroupId: null },
        ],
      },
      'counterparty',
    )
    expect(summary(nodes)).toEqual([
      ['A', 1000],
      ['B', -300],
    ])
  })

  it('金額が出る科目の無いグループは出さない', () => {
    const onlyHousing = [entries[2]]
    const nodes = build(onlyHousing, { accounts, accountGroups }, 'account')
    expect(nodes.map((n) => n.name)).toEqual(['住居費'])
  })

  it('期間の外の明細は含めない', () => {
    const outside = [entry(9, '2026-09-30', [line(4, 'debit', 5000), line(1, 'credit', 5000)])]
    expect(build(outside, { accounts, accountGroups }, 'account')).toEqual([])
  })

  it('絞り込み(世帯メンバー)を適用する', () => {
    const mixed = [
      entry(1, '2026-10-02', [line(4, 'debit', 9000, { householdMemberId: 1 }), line(1, 'credit', 9000)]),
      entry(2, '2026-10-03', [line(4, 'debit', 500, { householdMemberId: 2 }), line(1, 'credit', 500)]),
    ]
    const nodes = build(mixed, { accounts, accountGroups }, 'account', { householdMemberIds: [2] })
    expect(summary(nodes)).toEqual([['住居費', 500]])
  })
})

describe('buildExpenseBreakdown(上位の件数と「その他」)', () => {
  const accounts = [cash, ...Array.from({ length: 9 }, (_, i) => expense(i + 2, `科目${i + 1}`))]
  const entries = accounts
    .filter((a) => a.id !== 1)
    .map((a, i) => entry(i + 1, '2026-10-02', [line(a.id, 'debit', 1000 * (10 - i)), line(1, 'credit', 1000 * (10 - i))]))

  it('最上位が7件までなら、そのまま並べる', () => {
    expect(MAX_BREAKDOWN_ROOTS).toBe(7)
    const seven = build(entries.slice(0, 7), { accounts }, 'account')
    expect(seven).toHaveLength(7)
    expect(seven.some((n) => n.name === 'その他')).toBe(false)
  })

  it('最上位が7件を超えたら、上位7件の後ろに、残りをまとめた「その他」を置く', () => {
    const nodes = build(entries, { accounts }, 'account')
    expect(nodes).toHaveLength(8)
    expect(nodes[7].name).toBe('その他')
    expect(nodes[7].amount).toBe(3000 + 2000)
  })

  it('「その他」は残りの最上位を子に持ち(開くと出る)、残りの科目のidをすべて持つ', () => {
    const other = build(entries, { accounts }, 'account')[7]
    expect(summary(other.children!)).toEqual([
      ['科目8', 3000],
      ['科目9', 2000],
    ])
    expect([...other.entityIds].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([9, 10])
  })

  it('「その他」の金額が1位より大きくても、並びの末尾に置く(1位の次に来ない)', () => {
    const many = [cash, ...Array.from({ length: 12 }, (_, i) => expense(i + 2, `科目${i + 1}`))]
    const sameAmount = many
      .filter((a) => a.id !== 1)
      .map((a, i) => entry(i + 1, '2026-10-02', [line(a.id, 'debit', 1000), line(1, 'credit', 1000)]))
    const nodes = build(sameAmount, { accounts: many }, 'account')
    expect(nodes[nodes.length - 1].name).toBe('その他')
    expect(nodes[nodes.length - 1].amount).toBeGreaterThan(nodes[0].amount)
  })
})

describe('buildExpenseBreakdown(取引先・プロジェクト・精算バッチ)', () => {
  const accounts = [cash, expense(2, '食費')]
  const entries = [
    entry(1, '2026-10-02', [line(2, 'debit', 3000, { counterpartyId: 7, projectId: 3, settlementBatchId: 5 }), line(1, 'credit', 3000)]),
    entry(2, '2026-10-03', [line(2, 'debit', 2000, { counterpartyId: 8, projectId: 4 }), line(1, 'credit', 2000)]),
    entry(3, '2026-10-04', [line(2, 'debit', 500), line(1, 'credit', 500)]),
  ]

  it('取引先別: グループ→取引先の階層で集計し、取引先が無い明細は「(なし)」の末端にする', () => {
    const nodes = build(
      entries,
      {
        accounts,
        counterparties: [
          { id: 7, name: '西友', counterpartyGroupId: 20 },
          { id: 8, name: '個人商店', counterpartyGroupId: null },
        ],
        counterpartyGroups: [group(20, 'スーパー')],
      },
      'counterparty',
    )
    expect(summary(nodes)).toEqual([
      ['スーパー', 3000],
      ['個人商店', 2000],
      ['(なし)', 500],
    ])
    expect(summary(nodes[0].children!)).toEqual([['西友', 3000]])
    expect(nodes[2].entityIds).toEqual([null])
  })

  it('プロジェクト別: プロジェクトで集計する', () => {
    const nodes = build(
      entries,
      {
        accounts,
        projects: [
          { id: 3, name: '旅行', projectGroupId: null },
          { id: 4, name: '日常', projectGroupId: null },
        ],
      },
      'project',
    )
    expect(summary(nodes)).toEqual([
      ['旅行', 3000],
      ['日常', 2000],
      ['(なし)', 500],
    ])
  })

  it('精算バッチ別: バッチで集計し、バッチが無い明細は「(なし)」にする', () => {
    const nodes = build(
      entries,
      { accounts, settlementBatches: [{ id: 5, name: '夏旅行', settlementBatchGroupId: null }] },
      'settlementBatch',
    )
    expect(summary(nodes)).toEqual([
      ['夏旅行', 3000],
      ['(なし)', 2500],
    ])
  })

  it('どの合計も、費用全体の合計と一致する(切り口を変えても金額は変わらない)', () => {
    const masters = {
      accounts,
      counterparties: [
        { id: 7, name: '西友', counterpartyGroupId: null },
        { id: 8, name: '個人商店', counterpartyGroupId: null },
      ],
    }
    const total = build(entries, masters, 'counterparty').reduce((sum, n) => sum + n.amount, 0)
    expect(total).toBe(5500)
  })
})

describe('buildExpenseBreakdown(未設定は一番下)', () => {
  const accounts = [cash, expense(2, '食費')]
  const counterparties = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, name: `店${i + 1}`, counterpartyGroupId: null }))

  it('未設定の金額が一番大きくても、一番下に並べる', () => {
    const entries = [
      entry(1, '2026-10-02', [line(2, 'debit', 100, { counterpartyId: 1 }), line(1, 'credit', 100)]),
      entry(2, '2026-10-03', [line(2, 'debit', 9000), line(1, 'credit', 9000)]),
    ]
    expect(summary(build(entries, { accounts, counterparties }, 'counterparty'))).toEqual([
      ['店1', 100],
      ['(なし)', 9000],
    ])
  })

  it('未設定は上位の件数に数えず、「その他」よりも下に並べる', () => {
    const entries = [
      ...counterparties.map((c, i) =>
        entry(i + 1, '2026-10-02', [line(2, 'debit', 1000 - i, { counterpartyId: c.id }), line(1, 'credit', 1000 - i)]),
      ),
      entry(100, '2026-10-03', [line(2, 'debit', 50000), line(1, 'credit', 50000)]),
    ]
    const nodes = build(entries, { accounts, counterparties }, 'counterparty')
    expect(nodes.map((n) => n.name)).toEqual(['店1', '店2', '店3', '店4', '店5', '店6', '店7', 'その他', '(なし)'])
    expect(nodes[7].children!.map((n) => n.name)).toEqual(['店8', '店9'])
  })
})

describe('buildCategoryTrend(月ごとの推移)', () => {
  const accounts = [cash, expense(2, '食費', 10), expense(3, '日用品', 10), expense(4, '住居費')]
  const accountGroups = [group(10, '生活')]
  const MONTHS = ['2026-09', '2026-10', '2026-11']
  const entries = [
    entry(1, '2026-09-05', [line(2, 'debit', 1000), line(1, 'credit', 1000)]),
    entry(2, '2026-10-05', [line(2, 'debit', 2000), line(1, 'credit', 2000)]),
    entry(3, '2026-10-06', [line(3, 'debit', 500), line(1, 'credit', 500)]),
    entry(4, '2026-11-07', [line(4, 'debit', 9000), line(1, 'credit', 9000)]),
    entry(5, '2026-08-07', [line(4, 'debit', 7777), line(1, 'credit', 7777)]),
  ]
  const trend = (months = MONTHS, source = entries, maxRoots?: number) =>
    buildCategoryTrend({
      entries: source,
      months,
      filter: {},
      dimension: 'account',
      masters: { ...emptyMasters, accounts, accountGroups },
      labels: LABELS,
      maxRoots,
    })

  it('指定した月の順に、行ごとの金額の列を返す(範囲外の月は含めない)', () => {
    const nodes = trend()
    expect(nodes.map((n) => [n.name, n.amounts])).toEqual([
      ['住居費', [0, 0, 9000]],
      ['生活', [1000, 2500, 0]],
    ])
  })

  it('並びは、月の合計(期間全体)の大きい順', () => {
    expect(trend().map((n) => n.amount)).toEqual([9000, 3500])
  })

  it('グループは配下の月ごとの合計を持ち、子も月ごとの列を持つ', () => {
    const living = trend()[1]
    expect(living.children!.map((n) => [n.name, n.amounts])).toEqual([
      ['食費', [1000, 2000, 0]],
      ['日用品', [0, 500, 0]],
    ])
  })

  it('期間の合計が0以下でも、どこかの月に金額があれば行を残す(月の費用の合計と一致させるため)', () => {
    const refunded = [
      entry(1, '2026-09-05', [line(4, 'debit', 300), line(1, 'credit', 300)]),
      entry(2, '2026-10-05', [line(1, 'debit', 300), line(4, 'credit', 300)]),
    ]
    expect(trend(MONTHS, refunded).map((n) => [n.name, n.amounts])).toEqual([['住居費', [300, -300, 0]]])
  })

  it('最上位の件数の上限を指定でき、超えた分は「その他」の月ごとの合計にする', () => {
    const nodes = trend(MONTHS, entries, 1)
    expect(nodes.map((n) => [n.name, n.amounts, n.kind])).toEqual([
      ['住居費', [0, 0, 9000], undefined],
      ['その他', [1000, 2500, 0], 'other'],
    ])
  })
})

describe('buildCategoryTrend(科目の区分)', () => {
  const typed = (id: number, name: string, category: Account['category'], accountGroupId: number | null = null): Account => ({
    ...expense(id, name, accountGroupId),
    category,
  })
  const accounts = [typed(1, '現金', 'asset', 30), typed(2, '食費', 'expense'), typed(3, '給与', 'revenue'), typed(4, 'カード', 'liability')]
  const accountGroups = [
    { ...group(30, '手元資金'), category: 'asset' as const },
    { ...group(31, '生活'), category: 'expense' as const },
  ]
  const MONTHS = ['2026-10', '2026-11']
  const entries = [
    entry(1, '2026-08-01', [line(1, 'debit', 10000), line(3, 'credit', 10000)]),
    entry(2, '2026-10-05', [line(2, 'debit', 3000), line(1, 'credit', 3000)]),
    entry(3, '2026-11-06', [line(2, 'debit', 500), line(4, 'credit', 500)]),
    entry(4, '2026-12-01', [line(1, 'debit', 999), line(3, 'credit', 999)]),
  ]
  const trend = (category: Account['category']) =>
    buildCategoryTrend({
      entries,
      months: MONTHS,
      filter: {},
      dimension: 'account',
      category,
      masters: { ...emptyMasters, accounts, accountGroups },
      labels: LABELS,
    })

  it('資産は月末の残高(表の最初の月より前の仕訳も積み上げ、範囲より後は含めない)で、同じ区分のグループにまとめる', () => {
    const nodes = trend('asset')
    expect(nodes.map((n) => [n.name, n.amounts])).toEqual([['手元資金', [7000, 7000]]])
    expect(nodes[0].children!.map((n) => n.name)).toEqual(['現金'])
  })

  it('負債は貸方を正とした月末の残高', () => {
    expect(trend('liability').map((n) => [n.name, n.amounts])).toEqual([['カード', [0, 500]]])
  })

  it('収益はその月の金額(貸方が正)で、範囲より前の仕訳は含めない', () => {
    expect(trend('revenue')).toEqual([])
  })

  it('費用はその月の金額。別の区分のグループは使わない', () => {
    expect(trend('expense').map((n) => [n.name, n.amounts])).toEqual([['食費', [3000, 500]]])
  })
})
