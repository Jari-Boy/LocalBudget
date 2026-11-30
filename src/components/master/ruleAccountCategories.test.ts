/**
 * filterRuleAccountCategories(計画Issue #319)のユニットテスト。
 * 定期仕訳ルールの科目選択欄の選択肢(区分・グループ・項目のツリー)から、選べない科目を取り除く処理を検証する。
 * 既存ルールが選択中の科目は、選べない科目でも残す(編集画面で現在値が空欄にならないように)。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { filterRuleAccountCategories } from './ruleAccountCategories'

const account = (id: number, over: Partial<Account>): Account => ({
  id,
  category: 'expense',
  name: `科目${id}`,
  isReconcilable: null,
  hasExternalStatement: null,
  isActive: true,
  isSystemManaged: false,
  systemRole: null,
  autoBalanceAdjustment: true,
  householdMemberId: null,
  accountGroupId: null,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
  ...over,
})

const item = (id: number, name: string) => ({ kind: 'item' as const, value: String(id), name, isActive: true })

const accounts: Account[] = [
  account(1, { category: 'equity', name: '初期残高', isSystemManaged: true }),
  account(2, { category: 'equity', name: '元入金' }),
  account(3, { category: 'expense', name: '食費' }),
  account(4, { category: 'expense', name: '残高調整', isSystemManaged: true, systemRole: 'balance_adjustment' }),
  account(5, { category: 'expense', name: '雑損失', isSystemManaged: true, systemRole: 'settlement_loss' }),
]

const categories: TreeSelectCategory[] = [
  { key: 'equity', name: '資本', nodes: [item(1, '初期残高'), item(2, '元入金')] },
  {
    key: 'expense',
    name: '費用',
    nodes: [
      { kind: 'group', id: '10', name: '調整', children: [item(4, '残高調整')] },
      { kind: 'group', id: '11', name: '日常', children: [item(3, '食費')] },
      item(5, '雑損失'),
    ],
  },
]

const itemValues = (cats: readonly TreeSelectCategory[]): string[] => {
  const out: string[] = []
  const walk = (nodes: TreeSelectCategory['nodes']) =>
    nodes.forEach((n) => (n.kind === 'group' ? walk(n.children) : out.push(n.value)))
  cats.forEach((c) => walk(c.nodes))
  return out
}

describe('filterRuleAccountCategories', () => {
  it('初期残高と残高調整を取り除き、ユーザー作成の資本・通常の科目・雑損失は残す', () => {
    const result = filterRuleAccountCategories(categories, accounts, new Set())
    expect(itemValues(result)).toEqual(['2', '3', '5'])
  })

  it('項目がなくなったグループは取り除く', () => {
    const result = filterRuleAccountCategories(categories, accounts, new Set())
    const expense = result.find((c) => c.key === 'expense')
    expect(expense?.nodes.filter((n) => n.kind === 'group').map((n) => n.name)).toEqual(['日常'])
  })

  it('項目がなくなった区分は取り除く', () => {
    const onlyInitial = [{ key: 'equity', name: '資本', nodes: [item(1, '初期残高')] }]
    expect(filterRuleAccountCategories(onlyInitial, accounts, new Set())).toEqual([])
  })

  it('既存ルールが選択中の科目(keepIds)は、選べない科目でも残す', () => {
    const result = filterRuleAccountCategories(categories, accounts, new Set([1]))
    expect(itemValues(result)).toEqual(['1', '2', '3', '5'])
  })

  it('科目一覧にないid(不明な科目)の項目は触らず残す', () => {
    const result = filterRuleAccountCategories([{ key: 'x', name: 'x', nodes: [item(99, '不明')] }], accounts, new Set())
    expect(itemValues(result)).toEqual(['99'])
  })
})
