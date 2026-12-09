import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildExpenseTrend, type BreakdownDimension, type BreakdownTrendNode } from '../../domain/analysis/buildExpenseBreakdown'
import type { MonthlySummary } from '../../domain/analysis/buildMonthlySummaries'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { AnalysisData } from './analysisData'
import { signedYen, yen } from './analysisFormat'
import { breakdownMasters } from './breakdownDimension'
import { DimensionSwitch } from './DimensionSwitch'

export interface MonthlyTableProps {
  data: AnalysisData
  filter: FinancialStatementFilter
  /** 月ごとの収益・費用・収支・純資産(列の順) */
  summaries: readonly MonthlySummary[]
}

interface VisibleRow {
  node: BreakdownTrendNode
  depth: number
}

function flatten(nodes: readonly BreakdownTrendNode[], expanded: ReadonlySet<string>, depth = 0): VisibleRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.children && expanded.has(node.key) ? flatten(node.children, expanded, depth + 1) : []),
  ])
}

const monthLabel = (month: string) => `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`

const SUMMARY_ROWS = [
  { key: 'revenue', labelKey: 'charts.kpi.revenue', format: yen },
  { key: 'expense', labelKey: 'charts.kpi.expense', format: yen },
  { key: 'net', labelKey: 'charts.kpi.net', format: signedYen },
  { key: 'equity', labelKey: 'charts.equityTrend.series', format: yen },
] as const

/**
 * 「月次の数値を表で見る」(計画Issue #155、#339)。行が項目、列が月。上に収益・費用・収支・純資産、
 * その下に費用の内訳を出す。内訳は費用の内訳グラフと同じ切り口の切り替えと、グループをその場で開く階層を持つ。
 */
export function MonthlyTable({ data, filter, summaries }: MonthlyTableProps) {
  const { t } = useTranslation('analysis')
  const [dimension, setDimension] = useState<BreakdownDimension>('account')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())

  const months = useMemo(() => summaries.map((s) => s.month), [summaries])
  const roots = useMemo(
    () =>
      buildExpenseTrend({
        entries: data.entries,
        months,
        filter,
        dimension,
        masters: breakdownMasters(data),
        labels: { none: t(`charts.breakdown.none.${dimension}`), other: t('charts.breakdown.other') },
      }),
    [data, months, filter, dimension, t],
  )
  const rows = flatten(roots, expanded)

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <details className="analysis__card analysis__details">
      <summary>{t('charts.table.summary')}</summary>
      <DimensionSwitch
        value={dimension}
        onChange={(next) => {
          setDimension(next)
          setExpanded(new Set())
        }}
      />
      <div className="analysis__table-scroll">
        <table className="analysis__table analysis__table--monthly">
          <thead>
            <tr>
              <th>{t('charts.table.item')}</th>
              {months.map((month) => (
                <th key={month} className="analysis__num">
                  {monthLabel(month)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SUMMARY_ROWS.map((row) => (
              <tr key={row.key} className="analysis__row--summary">
                <th scope="row">{t(row.labelKey)}</th>
                {summaries.map((summary) => (
                  <td key={summary.month} className="analysis__num">
                    {row.format(summary[row.key])}
                  </td>
                ))}
              </tr>
            ))}
            {rows.length > 0 && (
              <tr className="analysis__row--section">
                <th scope="row">{t('charts.breakdown.title')}</th>
                <td colSpan={months.length} />
              </tr>
            )}
            {rows.map(({ node, depth }) => {
              const isGroup = node.children !== undefined
              const isOpen = isGroup && expanded.has(node.key)
              return (
                <tr
                  key={node.key}
                  className={isGroup ? `analysis__row--group${depth > 0 ? ' analysis__row--nested' : ''}` : undefined}
                >
                  <th scope="row">
                    <span className="analysis__name" style={{ paddingLeft: depth * 16 }}>
                      {isGroup ? (
                        <button
                          type="button"
                          className="analysis__toggle"
                          aria-expanded={isOpen}
                          aria-label={t('statements.toggleGroup', { name: node.name })}
                          onClick={() => toggle(node.key)}
                        >
                          {isOpen ? '▾' : '▸'}
                        </button>
                      ) : (
                        <span className="analysis__toggle-spacer" aria-hidden="true" />
                      )}
                      <span data-testid="analysis-monthly-name">{node.name}</span>
                    </span>
                  </th>
                  {node.amounts.map((amount, i) => (
                    <td key={months[i]} className="analysis__num">
                      {yen(amount)}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}
