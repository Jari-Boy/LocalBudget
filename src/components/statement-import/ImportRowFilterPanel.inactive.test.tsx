// @vitest-environment jsdom
/**
 * ImportRowFilterPanel(明細取込画面の行の絞り込みパネル)の、無効な項目の表示(計画Issue #439)のコンポーネントテスト。
 * 相手科目・取引先・プロジェクトの無効な項目、無効にした世帯メンバーが検索に出て「(無効)」の印が付くこと、
 * クローズ済みの精算バッチが「Close」の印で出ること、有効な項目には印が付かないことを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import i18n from '../../infrastructure/i18n/i18n'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { EMPTY_FILTER_INPUT } from './importRowFilter'
import { ImportRowFilterPanel } from './ImportRowFilterPanel'

afterEach(cleanup)

const flat = (name: string, items: Array<[string, string, boolean]>): TreeSelectCategory[] => [
  { key: name, name, nodes: items.map(([value, label, isActive]) => ({ kind: 'item' as const, value, name: label, isActive })) },
]

const members = [
  { id: 1, name: '自分', isActive: true },
  { id: 2, name: '旧メンバー', isActive: false },
] as HouseholdMember[]

const batches = [
  { id: 7, name: '旅行', settlementBatchGroupId: null, sortOrder: 1, isActive: true },
  { id: 8, name: '旧帰省', settlementBatchGroupId: null, sortOrder: 2, isActive: false },
] as SettlementBatch[]

function open(label: string) {
  render(
    <I18nextProvider i18n={i18n}>
        <ImportRowFilterPanel
          input={EMPTY_FILTER_INPUT}
          onChange={vi.fn()}
          onClear={vi.fn()}
          counterAccountCategories={flat('費用', [['10', '旧科目', false], ['11', '食費', true]])}
          counterpartyCategories={flat('取引先', [['20', '旧商店', false]])}
          projectCategories={flat('プロジェクト', [['30', '旧出張', false]])}
          members={members}
          batches={batches}
          resultCount={0}
          dates={[]}
        />
    </I18nextProvider>,
  )
  fireEvent.click(within(screen.getByRole('search', { name: '明細の絞り込み' })).getByRole('button', { name: new RegExp(`^${label}`) }))
  return within(screen.getByRole('dialog', { name: label }))
}

describe('ImportRowFilterPanel(無効な項目)', () => {
  it('相手科目の欄で、無効な科目が検索に出て「(無効)」の印が付き、有効な科目には付かない', () => {
    const dialog = open('相手科目')
    expect(dialog.getByRole('button', { name: /旧科目/ })).toHaveTextContent('旧科目(無効)')
    expect(dialog.getByRole('button', { name: /食費/ })).not.toHaveTextContent('(無効)')
  })

  it('取引先の欄で、無効な取引先が出る', () => {
    expect(open('取引先').getByRole('button', { name: /旧商店/ })).toHaveTextContent('(無効)')
  })

  it('プロジェクトの欄で、無効なプロジェクトが出る', () => {
    expect(open('プロジェクト').getByRole('button', { name: /旧出張/ })).toHaveTextContent('(無効)')
  })

  it('世帯メンバーの欄で、無効にしたメンバーが「(無効)」の印つきで出る', () => {
    expect(open('世帯メンバー').getByRole('button', { name: /旧メンバー/ })).toHaveTextContent('旧メンバー(無効)')
  })

  it('精算バッチの欄では、クローズ済みは「Close」の印で出し、「(無効)」は重ねない', () => {
    const row = open('精算バッチ').getByRole('button', { name: /旧帰省/ })
    expect(row).toHaveTextContent('Close')
    expect(row).not.toHaveTextContent('(無効)')
  })
})
