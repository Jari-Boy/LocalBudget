import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildCategoryTrend, type BreakdownDimension, type BreakdownTrendNode } from '../../domain/analysis/buildExpenseBreakdown'
import type { MonthlySummary } from '../../domain/analysis/buildMonthlySummaries'
import type { AccountCategory } from '../../domain/account/Account'
import { listEquityChangeLines, listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { getFirstDayOfMonth } from '../../domain/financial-statement/getFirstDayOfMonth'
import { getLastDayOfMonth } from '../../domain/financial-statement/getLastDayOfMonth'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import '../common/segmented/segmented.css'
import type { AnalysisData } from './analysisData'
import { yen } from './analysisFormat'
import { AnalysisLineSections } from './AnalysisLineList'
import { breakdownMasters, breakdownSelection } from './breakdownDimension'
import { DimensionSwitch } from './DimensionSwitch'

export interface MonthlyTableProps {
  data: AnalysisData
  filter: FinancialStatementFilter
  /** 月ごとの集計(列の順)。純資産の区分の合計と損益の累計に使う */
  summaries: readonly MonthlySummary[]
  /** セルの仕訳一覧のダイアログで行を押したとき(仕訳の詳細を出す) */
  onOpenLine: (line: AnalysisLine) => void
}

/** 押されたセル。行は区分の合計・内訳の行・損益の累計、列は月の番号か、期間全体(合計の列) */
interface OpenCell {
  row: { kind: 'total' } | { kind: 'cumulative' } | { kind: 'node'; name: string; entityIds: (number | null)[] }
  column: number | 'sum'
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

/** 月の列を年ごとにまとめる(ヘッダーの上の段に出す年と、またがる列の数) */
function yearSpans(months: readonly string[]): { year: string; span: number }[] {
  const spans: { year: string; span: number }[] = []
  for (const month of months) {
    const year = month.slice(0, 4)
    const last = spans[spans.length - 1]
    if (last?.year === year) last.span += 1
    else spans.push({ year, span: 1 })
  }
  return spans
}

const CATEGORIES: AccountCategory[] = ['expense', 'revenue', 'asset', 'liability', 'equity']

/**
 * 「月次の推移」の表(計画Issue #155、#339)。行が項目、列が月で、常に表示する。
 * 切り口が科目のときは、科目の区分(費用・収益・資産・負債・資本)を切り替えて、選んだ区分だけを出す
 * (ほかの切り口は費用)。収益・費用はその月の金額、資産・負債・資本は月末の残高で、資本には
 * 損益の累計の行を含める。グループは、費用の内訳と同じくその場で開ける。
 * 金額のセルを押すと、その行・その月(合計の列は表の期間全体)の仕訳一覧をダイアログに出す。残高の区分は、
 * その月の増減の仕訳を出す。ヘッダーは年と月の2段。右端に表の月の合計と平均(月数で割って四捨五入)を出す。残高の区分は、合計を出さない(「—」)。
 */
export function MonthlyTable({ data, filter, summaries, onOpenLine }: MonthlyTableProps) {
  const { t } = useTranslation('analysis')
  const [dimension, setDimension] = useState<BreakdownDimension>('account')
  const [accountCategory, setAccountCategory] = useState<AccountCategory>('expense')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [openCell, setOpenCell] = useState<OpenCell | null>(null)

  const category = dimension === 'account' ? accountCategory : 'expense'
  const months = useMemo(() => summaries.map((s) => s.month), [summaries])
  const roots = useMemo(
    () =>
      buildCategoryTrend({
        category,
        entries: data.entries,
        months,
        filter,
        dimension,
        masters: breakdownMasters(data),
        labels: { none: t(`charts.breakdown.none.${dimension}`), other: t('charts.breakdown.other') },
      }),
    [data, months, filter, dimension, category, t],
  )
  const rows = flatten(roots, expanded)
  const rootTotals = months.map((_, i) => roots.reduce((sum, node) => sum + node.amounts[i], 0))
  // 純資産の合計はBSと同じ(純資産の科目+損益の累計)
  const totals = category === 'equity' ? summaries.map((s) => s.equity) : rootTotals
  const isBalance = category !== 'revenue' && category !== 'expense'

  const periodOfMonth = (month: string) => {
    const year = Number(month.slice(0, 4))
    const monthNumber = Number(month.slice(5, 7))
    return { from: getFirstDayOfMonth(year, monthNumber), to: getLastDayOfMonth(year, monthNumber) }
  }
  const monthName = (month: string) => t('yearMonthOption', { year: month.slice(0, 4), month: Number(month.slice(5, 7)) })
  const rowName = (row: OpenCell['row']) =>
    row.kind === 'total' ? t(`charts.table.total.${category}`) : row.kind === 'cumulative' ? t('statements.cumulativeNetIncome') : row.name
  const columnName = (column: OpenCell['column']) =>
    column === 'sum'
      ? `${monthName(months[0])}${t('periodRangeSeparator')}${monthName(months[months.length - 1])}`
      : monthName(months[column])

  /** セルの仕訳行。合計の列は表の期間全体 */
  const linesOf = ({ row, column }: OpenCell): AnalysisLine[] => {
    const period =
      column === 'sum'
        ? { from: periodOfMonth(months[0]).from, to: periodOfMonth(months[months.length - 1]).to }
        : periodOfMonth(months[column])
    if (row.kind === 'node') {
      const selection =
        dimension === 'account'
          ? { categories: [category], accountIds: row.entityIds.filter((id): id is number => id !== null) }
          : breakdownSelection(dimension, row.entityIds)
      return listPeriodLines(data.entries, data.accounts, period, filter, selection)
    }
    // 資本の合計と損益の累計は、純資産への影響額(収益はプラス、費用はマイナス)で出す
    if (category === 'equity') {
      const lines = listEquityChangeLines(data.entries, data.accounts, period, filter)
      if (row.kind === 'total') return lines
      const equityIds = new Set(data.accounts.filter((a) => a.category === 'equity').map((a) => a.id))
      return lines.filter((line) => !equityIds.has(line.accountId))
    }
    return listPeriodLines(data.entries, data.accounts, period, filter, { categories: [category] })
  }

  /** 金額を出すセル。押すと仕訳一覧を出す */
  const amountButton = (row: OpenCell['row'], column: OpenCell['column'], amount: number) => (
    <button
      type="button"
      className="analysis__cell-button"
      aria-label={t('charts.table.cellLabel', { name: rowName(row), period: columnName(column), amount: yen(amount) })}
      onClick={() => setOpenCell({ row, column })}
    >
      {yen(amount)}
    </button>
  )

  /** 1行の金額のセル。月ごとの列の右に、合計(残高は足し合わせないので「—」)と平均を置く */
  const amountCells = (row: OpenCell['row'], amounts: readonly number[]) => {
    const sum = amounts.reduce((total, amount) => total + amount, 0)
    return (
      <>
        {amounts.map((amount, i) => (
          <td key={months[i]} className="analysis__num">
            {amountButton(row, i, amount)}
          </td>
        ))}
        <td className="analysis__num analysis__col-total">{isBalance ? '—' : amountButton(row, 'sum', sum)}</td>
        <td className="analysis__num">{amounts.length > 0 ? yen(Math.round(sum / amounts.length)) : '—'}</td>
      </>
    )
  }

  const openLines = openCell ? linesOf(openCell) : []

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <section className="analysis__card" aria-label={t('charts.table.title')}>
      <div className="analysis__card-head">
        <h2 className="analysis__card-title">{t('charts.table.title')}</h2>
        <span className="analysis__card-note">{t(`charts.table.basis.${isBalance ? 'balance' : 'flow'}`)}</span>
      </div>
      <DimensionSwitch
        value={dimension}
        onChange={(next) => {
          setDimension(next)
          setExpanded(new Set())
        }}
      />
      {dimension === 'account' && (
        <div className="segmented" role="group" aria-label={t('charts.table.categoryLabel')}>
          {CATEGORIES.map((key) => (
            <button
              key={key}
              type="button"
              className={`segmented__item${accountCategory === key ? ' segmented__item--active' : ''}`}
              aria-pressed={accountCategory === key}
              onClick={() => {
                setAccountCategory(key)
                setExpanded(new Set())
              }}
            >
              {t(`charts.table.category.${key}`)}
            </button>
          ))}
        </div>
      )}
      <div className="analysis__table-scroll">
        <table className="analysis__table analysis__table--monthly">
          {/* 2段のヘッダー: 上が年、下が月 */}
          <thead>
            <tr>
              <th rowSpan={2} className="analysis__col-item">
                {t('charts.table.item')}
              </th>
              {yearSpans(months).map(({ year, span }) => (
                <th key={year} colSpan={span} scope="colgroup" className="analysis__col-year">
                  {t('yearOption', { year })}
                </th>
              ))}
              <th rowSpan={2} className="analysis__num analysis__col-total">
                {t('charts.table.sum')}
              </th>
              <th rowSpan={2} className="analysis__num">
                {t('charts.table.average')}
              </th>
            </tr>
            <tr>
              {months.map((month) => (
                <th key={month} className="analysis__num">
                  {t('charts.table.month', { month: Number(month.slice(5, 7)) })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="analysis__row--summary">
              <th scope="row">{t(`charts.table.total.${category}`)}</th>
              {amountCells({ kind: 'total' }, totals)}
            </tr>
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
                  {amountCells({ kind: 'node', name: node.name, entityIds: node.entityIds }, node.amounts)}
                </tr>
              )
            })}
            {category === 'equity' && (
              <tr>
                <th scope="row">
                  <span className="analysis__name">
                    <span className="analysis__toggle-spacer" aria-hidden="true" />
                    <span>{t('statements.cumulativeNetIncome')}</span>
                  </span>
                </th>
                {amountCells({ kind: 'cumulative' }, totals.map((amount, i) => amount - rootTotals[i]))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {openCell && (
        <ModalDialog
          title={t(isBalance ? 'statements.changeDialogTitle' : 'charts.lines.titleWithCount', {
            title: `${columnName(openCell.column)} ${rowName(openCell.row)}`,
            count: openLines.length,
          })}
          onClose={() => setOpenCell(null)}
        >
          <AnalysisLineSections
            sections={[{ key: 'cell', name: rowName(openCell.row), lines: openLines, signed: isBalance }]}
            onOpenLine={onOpenLine}
          />
        </ModalDialog>
      )}
    </section>
  )
}
