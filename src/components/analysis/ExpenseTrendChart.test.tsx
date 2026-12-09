// @vitest-environment jsdom
/**
 * 「費用の推移」(ExpenseTrendChart、計画Issue #339)のコンポーネントテスト。分析画面を通さず、組み立てたデータを直接渡す。
 * 返金で月の金額がマイナスになる系列も、ホバー・読み上げの数値は実際の値を出すこと(0に丸めない)を検証する。
 * 外部依存なし(DBを使わない)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { periodOfMonth } from '../../domain/analysis/analysisPeriod'
import type { AnalysisData } from './analysisData'
import { ExpenseTrendChart } from './ExpenseTrendChart'

afterEach(cleanup)

const account = (id: number, name: string, category: 'asset' | 'expense') =>
  ({ id, name, category, accountGroupId: null }) as unknown as AnalysisData['accounts'][number]

const data = {
  accounts: [account(1, '現金', 'asset'), account(2, '日用品', 'expense')],
  accountGroups: [],
  entries: [
    {
      id: 1,
      entryDate: '2026-10-05',
      memo: '返品',
      lines: [
        { id: 1, accountId: 1, side: 'debit', amount: 300, householdMemberId: 1, projectId: null, counterpartyId: null, settlementBatchId: null },
        { id: 2, accountId: 2, side: 'credit', amount: 300, householdMemberId: 1, projectId: null, counterpartyId: null, settlementBatchId: null },
      ],
    },
  ],
  counterparties: [],
  counterpartyGroups: [],
  projects: [],
  projectGroups: [],
  settlementBatches: [],
  settlementBatchGroups: [],
} as unknown as AnalysisData

describe('ExpenseTrendChart(返金)', () => {
  it('月の金額がマイナスの系列は、0に丸めず実際の値を出す', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <ExpenseTrendChart
          data={data}
          months={['2026-10']}
          categories={['10月']}
          axisLabels={['10月']}
          monthPeriod={periodOfMonth}
          highlightRange={[0, 0]}
          filter={{}}
          onOpenLine={() => {}}
        />
      </I18nextProvider>,
    )
    expect(screen.getByRole('button', { name: '10月: 日用品 △￥300' })).toBeInTheDocument()
  })
})
