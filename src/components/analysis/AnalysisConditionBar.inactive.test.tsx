// @vitest-environment jsdom
/**
 * 分析画面の条件バー(AnalysisConditionBar)の、無効な項目の表示(計画Issue #439)のコンポーネントテスト。
 * 分析の絞り込みは過去の集計を見る用途なので、世帯メンバー・プロジェクト・取引先の無効な項目が検索に出て選べること、
 * 無効な項目には「(無効)」の印が付くこと、クローズ済みの精算バッチは「(無効)」ではなく「Close」の印で出ることを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { AnalysisConditionBar, type AnalysisConditionBarProps } from './AnalysisConditionBar'

afterEach(cleanup)

const flat = (items: { value: string; name: string; isActive: boolean; badge?: string }[]): TreeSelectCategory[] => [
  { key: 'k', name: '', nodes: items.map((i) => ({ kind: 'item' as const, ...i })) },
]

function setup(onValuesChange = vi.fn()) {
  const props: AnalysisConditionBarProps = {
    period: { unit: 'month', anchor: { year: 2026, month: 12 }, custom: false, mode: 'month', fromMonth: '', toMonth: '', fromDate: '', toDate: '' },
    onUnitChange: vi.fn(),
    onShift: vi.fn(),
    onAnchorPick: vi.fn(),
    onToday: vi.fn(),
    todayAnchor: { year: 2026, month: 12 },
    maxAnchor: { year: 2026, month: 12 },
    onCustomToggle: vi.fn(),
    onPeriodChange: vi.fn(),
    onModeChange: vi.fn(),
    monthOptions: [],
    comparison: 'none',
    comparisonBasis: 'month',
    onComparisonChange: vi.fn(),
    values: { member: '', project: '', counterparty: '', batch: '' },
    onValuesChange,
    memberCategories: flat([
      { value: '1', name: '太郎', isActive: true },
      { value: '2', name: '旧メンバー', isActive: false },
    ]),
    projectCategories: flat([{ value: '3', name: '旧プロジェクト', isActive: false }]),
    counterpartyCategories: flat([{ value: '4', name: '旧商店', isActive: false }]),
    batchCategories: flat([{ value: '5', name: '旧帰省', isActive: true, badge: 'Close' }]),
  }
  render(
    <I18nextProvider i18n={i18n}>
      <AnalysisConditionBar {...props} />
    </I18nextProvider>,
  )
}

const open = (label: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: label }))
  return within(screen.getByRole('dialog'))
}

describe('AnalysisConditionBar(無効な項目)', () => {
  it('世帯メンバーの欄で、無効なメンバーに「(無効)」の印が付き、選べる', () => {
    const onValuesChange = vi.fn()
    setup(onValuesChange)
    const dialog = open(/^世帯メンバー/)
    const row = dialog.getByRole('button', { name: /旧メンバー/ })
    expect(row).toHaveTextContent('旧メンバー(無効)')
    expect(dialog.getByRole('button', { name: /太郎/ })).not.toHaveTextContent('(無効)')
    fireEvent.click(row)
    expect(onValuesChange).toHaveBeenCalledWith(expect.objectContaining({ member: '2' }))
  })

  it('プロジェクトの欄で、無効なプロジェクトが検索に出る', () => {
    setup()
    const dialog = open(/^プロジェクト/)
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '旧' } })
    expect(dialog.getByRole('button', { name: /旧プロジェクト/ })).toHaveTextContent('(無効)')
  })

  it('取引先の欄で、無効な取引先が検索に出る', () => {
    setup()
    const dialog = open(/^取引先/)
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: '旧' } })
    expect(dialog.getByRole('button', { name: /旧商店/ })).toHaveTextContent('(無効)')
  })

  it('精算バッチの欄では、クローズ済みは「Close」の印で出し、「(無効)」は重ねない', () => {
    setup()
    const dialog = open(/^精算バッチ/)
    const row = dialog.getByRole('button', { name: /旧帰省/ })
    expect(row).toHaveTextContent('Close')
    expect(row).not.toHaveTextContent('(無効)')
  })
})
