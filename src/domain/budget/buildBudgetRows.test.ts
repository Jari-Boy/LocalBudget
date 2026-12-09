/**
 * buildBudgetRows(予算設定・予実比較の科目の表、計画Issue #339 フェーズC)のユニットテスト。
 * 費用の科目をマスタのグループで階層に並べ、グループの行は配下の科目の値を merge で合わせた値を持つ。
 * 折りたたんだグループの配下は出さない。グループに属さない科目はグループの後ろに並べる。
 * 値の型は呼び出し側が決める(予算設定は前月の列、予実比較は消化率など)。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { AccountGroup } from '../account-group/AccountGroup'
import { buildBudgetRows } from './buildBudgetRows'

function account(id: number, name: string, accountGroupId: number | null, category: Account['category'] = 'expense'): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  }
}

function group(id: number, name: string, parentGroupId: number | null, category: AccountGroup['category'] = 'expense'): AccountGroup {
  return { id, name, parentGroupId, category, sortOrder: id, isActive: true, createdAt: '', updatedAt: '' }
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

const living = group(1, '生活', null)
const meals = group(2, '飲食', 1)
const food = account(10, '食費', 2)
const snack = account(11, '菓子', 2)
const supplies = account(12, '日用品', 1)
const hobby = account(13, '娯楽費', null)
const salary = account(14, '給与', null, 'revenue')
const accounts = [food, snack, supplies, hobby, salary]
const groups = [living, meals, group(3, '収入のグループ', null, 'revenue')]
const values = new Map([
  [10, 300],
  [11, 50],
  [12, 200],
  [13, 40],
])

const build = (collapsedGroupIds: ReadonlySet<number> = new Set()) =>
  buildBudgetRows({ accounts, accountGroups: groups, valuesByAccount: values, merge: sum, collapsedGroupIds })

describe('buildBudgetRows', () => {
  it('費用の科目をグループの階層どおりに並べ、深さ(depth)を持たせる', () => {
    expect(build().map((r) => [r.name, r.depth, r.kind])).toEqual([
      ['生活', 0, 'group'],
      ['飲食', 1, 'group'],
      ['食費', 2, 'account'],
      ['菓子', 2, 'account'],
      ['日用品', 1, 'account'],
      ['娯楽費', 0, 'account'],
    ])
  })

  it('グループの行の値は、配下(入れ子を含む)の科目の値を merge で合わせたものにする', () => {
    const rows = build()
    expect(rows.find((r) => r.name === '飲食')?.values).toBe(350)
    expect(rows.find((r) => r.name === '生活')?.values).toBe(550)
    expect(rows.find((r) => r.name === '食費')?.values).toBe(300)
  })

  it('科目の行の値は、その科目の値のまま(merge を通さない)で、merge はグループの行にだけ使う', () => {
    const rows = buildBudgetRows({
      accounts,
      accountGroups: groups,
      valuesByAccount: values,
      merge: (list) => list.reduce((a, b) => a + b, 0) + 1000,
      collapsedGroupIds: new Set(),
    })
    expect(rows.find((r) => r.name === '食費')?.values).toBe(300)
    expect(rows.find((r) => r.name === '娯楽費')?.values).toBe(40)
    // 飲食(食費+菓子)は merge の結果
    expect(rows.find((r) => r.name === '飲食')?.values).toBe(1350)
  })

  it('各行は配下の科目のid(accountIds)を持つ。科目の行は自分だけ、グループの行は入れ子を含む配下のすべて', () => {
    const rows = build()
    const ids = (name: string) => [...(rows.find((r) => r.name === name)?.accountIds ?? [])].sort((x, y) => x - y)
    expect(ids('食費')).toEqual([10])
    expect(ids('飲食')).toEqual([10, 11])
    expect(ids('生活')).toEqual([10, 11, 12])
    expect(ids('娯楽費')).toEqual([13])
  })

  it('折りたたんだグループも、accountIds には配下のすべて(畳まれて行に出ない科目も)を含む', () => {
    const rows = build(new Set([1]))
    expect([...(rows.find((r) => r.name === '生活')?.accountIds ?? [])].sort((x, y) => x - y)).toEqual([10, 11, 12])
  })

  it('科目の行には accountId、グループの行には groupId を持たせ、行のキーは重複しない', () => {
    const rows = build()
    expect(rows.find((r) => r.name === '食費')?.accountId).toBe(10)
    expect(rows.find((r) => r.name === '生活')?.groupId).toBe(1)
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length)
  })

  it('折りたたんだグループの配下は出さず、そのグループの行に isCollapsed を立てる', () => {
    const rows = build(new Set([1]))
    expect(rows.map((r) => r.name)).toEqual(['生活', '娯楽費'])
    expect(rows[0].isCollapsed).toBe(true)
    // 折りたたんでも、グループの値は配下の合計のまま
    expect(rows[0].values).toBe(550)
  })

  it('費用以外の科目・グループは出さない', () => {
    const names = build().map((r) => r.name)
    expect(names).not.toContain('給与')
    expect(names).not.toContain('収入のグループ')
  })

  it('値のない科目(valuesByAccountに無い)と、値のある科目を1つも持たないグループは出さない', () => {
    const rows = buildBudgetRows({
      accounts,
      accountGroups: groups,
      valuesByAccount: new Map([[13, 40]]),
      merge: sum,
      collapsedGroupIds: new Set(),
    })
    expect(rows.map((r) => r.name)).toEqual(['娯楽費'])
  })
})
