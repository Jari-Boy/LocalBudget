import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AccountCategory } from '../../domain/account/Account'
import { buildStatementRows, type StatementRow } from '../../domain/analysis/buildStatementRows'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { generateFilteredBalanceSheet } from '../../domain/financial-statement/generateFilteredBalanceSheet'
import { generateFilteredProfitAndLoss } from '../../domain/financial-statement/generateFilteredProfitAndLoss'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import type { AnalysisData } from './analysisData'
import { signedYen, yen } from './analysisFormat'
import { AnalysisLineSections } from './AnalysisLineList'

export interface StatementsTabProps {
  data: AnalysisData
  period: Period
  comparisonPeriod: Period | null
  filter: FinancialStatementFilter
  /** 期間の見出し(例: 「2026年7月」「2026年5月〜2026年7月」) */
  periodLabel: string
  comparisonLabel: string
  /** 科目の仕訳行のダイアログで行を押したとき(仕訳の詳細を出す) */
  onOpenLine: (line: AnalysisLine) => void
}

interface DisplayRow {
  key: string
  name: string
  depth: number
  current: number
  compare: number | null
  difference: number | null
  /** 合計の行 */
  isSummary?: boolean
  /** 符号つきで表示する(当期純利益など) */
  signed?: boolean
  row?: StatementRow
}

/** 5分類(収益・費用・資産・負債・純資産)の合計の行のkey。ほかの合計の行と色を分ける */
const CATEGORY_TOTAL_KEYS = new Set(['revenue-total', 'expense-total', 'asset-total', 'liability-total', 'equity-total'])

const summary = (key: string, name: string, current: number, compare: number | null, signed = false): DisplayRow => ({
  key,
  name,
  depth: 0,
  current,
  compare,
  difference: compare === null ? null : current - compare,
  isSummary: true,
  signed,
})

/**
 * 「財務諸表」タブ(計画Issue #155)。PLとBSを並べ、マスタの科目グループで階層表示して折りたためる。
 * グループの行は薄い緑の背景で科目の行と区別し、科目の行は三角印の幅を空けて階層どおりに字下げする(計画Issue #339)。
 * 比較があれば比較列と差額列を出す。BSの基準は期間の終了日(比較は比較期間の終了日)。
 * 純資産は、初期残高(純資産の科目)と損益の累計に分けて出し、貸借の一致を表示する。
 * 科目名を押すと、期間のその科目の仕訳行をダイアログに出す(グラフ分析と同じ動き、計画Issue #339)。
 * BSの科目の金額は期末の残高だが、ダイアログに出すのは期間の増減の仕訳行(見出しに「増減」と書く)。
 */
export function StatementsTab({
  data,
  period,
  comparisonPeriod,
  filter,
  periodLabel,
  comparisonLabel,
  onOpenLine,
}: StatementsTabProps) {
  const { t } = useTranslation('analysis')
  /** 仕訳行のダイアログを開いている科目 */
  const [openAccountId, setOpenAccountId] = useState<number | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  const toggle = (groupId: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })

  const statements = useMemo(() => {
    const pl = generateFilteredProfitAndLoss(data.entries, data.accounts, period.from, period.to, filter)
    const plCompare = comparisonPeriod
      ? generateFilteredProfitAndLoss(data.entries, data.accounts, comparisonPeriod.from, comparisonPeriod.to, filter)
      : null
    const bs = generateFilteredBalanceSheet(data.entries, data.accounts, period.to, filter)
    const bsCompare = comparisonPeriod
      ? generateFilteredBalanceSheet(data.entries, data.accounts, comparisonPeriod.to, filter)
      : null
    return { pl, plCompare, bs, bsCompare }
  }, [data, period, comparisonPeriod, filter])

  const rowsFor = (
    category: AccountCategory,
    current: readonly { accountId: number; accountName: string; amount: number }[],
    compare: readonly { accountId: number; accountName: string; amount: number }[] | null,
  ): DisplayRow[] =>
    buildStatementRows({
      accounts: data.accounts.filter((a) => a.category === category),
      groups: data.accountGroups.filter((g) => g.category === category),
      current,
      comparison: compare,
      collapsedGroupIds: collapsed,
    }).map((row) => ({
      key: `${row.kind}:${row.groupId ?? row.accountId}`,
      name: row.name,
      depth: row.depth,
      current: row.current,
      compare: row.compare,
      difference: row.difference,
      row,
    }))

  const { pl, plCompare, bs, bsCompare } = statements
  const plRows: DisplayRow[] = [
    ...rowsFor('revenue', pl.revenues, plCompare?.revenues ?? null),
    summary('revenue-total', t('statements.revenueTotal'), pl.totalRevenue, plCompare?.totalRevenue ?? null),
    ...rowsFor('expense', pl.expenses, plCompare?.expenses ?? null),
    summary('expense-total', t('statements.expenseTotal'), pl.totalExpense, plCompare?.totalExpense ?? null),
    summary('net-income', t('statements.netIncome'), pl.netIncome, plCompare?.netIncome ?? null, true),
  ]
  const hasComparison = comparisonPeriod !== null
  const liabilitiesAndEquity = bs.totalLiabilities + bs.totalEquity
  const bsRows: DisplayRow[] = [
    ...rowsFor('asset', bs.assets, bsCompare?.assets ?? null),
    summary('asset-total', t('statements.assetTotal'), bs.totalAssets, bsCompare?.totalAssets ?? null),
    ...rowsFor('liability', bs.liabilities, bsCompare?.liabilities ?? null),
    summary('liability-total', t('statements.liabilityTotal'), bs.totalLiabilities, bsCompare?.totalLiabilities ?? null),
    ...rowsFor('equity', bs.equity, bsCompare?.equity ?? null),
    {
      key: 'cumulative',
      name: t('statements.cumulativeNetIncome'),
      depth: 0,
      current: bs.cumulativeNetIncome,
      compare: bsCompare?.cumulativeNetIncome ?? null,
      difference: bsCompare ? bs.cumulativeNetIncome - bsCompare.cumulativeNetIncome : null,
    },
    summary('equity-total', t('statements.equityTotal'), bs.totalEquity, bsCompare?.totalEquity ?? null),
    summary(
      'liability-equity-total',
      t('statements.liabilityEquityTotal'),
      liabilitiesAndEquity,
      bsCompare ? bsCompare.totalLiabilities + bsCompare.totalEquity : null,
    ),
  ]
  const balanced = bs.totalAssets === liabilitiesAndEquity

  /** 行の見た目: 合計の行(5分類の合計は濃い緑)、グループの行(入れ子はさらに薄く)。収益合計は下の太い罫線で費用の行と区切る */
  const rowClassName = (r: DisplayRow): string | undefined => {
    if (r.isSummary) {
      const classNames = ['analysis__row--summary']
      if (CATEGORY_TOTAL_KEYS.has(r.key)) classNames.push('analysis__row--category-total')
      if (r.key === 'revenue-total') classNames.push('analysis__row--strong')
      return classNames.join(' ')
    }
    if (r.row?.kind !== 'group') return undefined
    return r.depth > 0 ? 'analysis__row--group analysis__row--nested' : 'analysis__row--group'
  }

  const renderTable = (rows: DisplayRow[]) => (
    <table className="analysis__table">
      <thead>
        <tr>
          <th>{t('statements.account')}</th>
          <th className="analysis__num">{periodLabel}</th>
          {hasComparison && (
            <>
              <th className="analysis__num">{comparisonLabel}</th>
              <th className="analysis__num">{t('statements.difference')}</th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={rowClassName(r)}>
            <td className={r.row?.kind === 'group' ? 'analysis__cell--group' : undefined}>
              <div className="analysis__name" style={{ paddingLeft: r.depth * 16 }}>
                {r.row?.kind === 'group' && (
                  <button
                    type="button"
                    className="analysis__toggle"
                    aria-expanded={!r.row.isCollapsed}
                    aria-label={t('statements.toggleGroup', { name: r.name })}
                    onClick={() => toggle(r.row!.groupId!)}
                  >
                    {r.row.isCollapsed ? '▸' : '▾'}
                  </button>
                )}
                {/* 三角印の無い行も同じ幅を空けて、子の名前が親の名前より深くなるようにする */}
                {!r.isSummary && r.row?.kind !== 'group' && <span className="analysis__toggle-spacer" aria-hidden="true" />}
                {r.row?.kind === 'account' ? (
                  <button type="button" className="analysis__link" onClick={() => setOpenAccountId(r.row!.accountId!)}>
                    {r.name}
                  </button>
                ) : (
                  <span>{r.name}</span>
                )}
              </div>
            </td>
            <td className="analysis__num">{r.signed ? signedYen(r.current) : yen(r.current)}</td>
            {hasComparison && (
              <>
                <td className="analysis__num analysis__num--muted">
                  {r.compare === null ? '' : r.signed ? signedYen(r.compare) : yen(r.compare)}
                </td>
                <td className="analysis__num">{r.difference === null ? '' : signedYen(r.difference)}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )

  const openAccount = data.accounts.find((a) => a.id === openAccountId)
  const isBalanceAccount = openAccount !== undefined && openAccount.category !== 'revenue' && openAccount.category !== 'expense'
  const openLines = openAccount
    ? listPeriodLines(data.entries, data.accounts, period, filter, { accountIds: [openAccount.id] })
    : []

  const positive = (n: number) => Math.max(n, 0)

  return (
    <div className="analysis__statements">
      <section className="analysis__card" aria-label={t('statements.pl')}>
        <div className="analysis__card-head">
          <h2 className="analysis__card-title">{t('statements.pl')}</h2>
          <span className="analysis__card-note">{periodLabel}</span>
        </div>
        {renderTable(plRows)}
      </section>

      <section className="analysis__card" aria-label={t('statements.bs')}>
        <div className="analysis__card-head">
          <h2 className="analysis__card-title">{t('statements.bs')}</h2>
          <span className="analysis__card-note">{t('statements.asOf', { date: period.to })}</span>
        </div>
        <div className="analysis__bs-bars" aria-hidden="true">
          <div className="analysis__bs-bar">
            <span>{t('statements.assets')}</span>
            <div className="analysis__bs-segments">
              <div className="analysis__bs-segment analysis__bs-segment--assets" style={{ flex: positive(bs.totalAssets) || 1 }} />
            </div>
          </div>
          <div className="analysis__bs-bar">
            <span>{t('statements.liabilityEquity')}</span>
            <div className="analysis__bs-segments">
              <div className="analysis__bs-segment analysis__bs-segment--liabilities" style={{ flex: positive(bs.totalLiabilities) || 1 }} />
              <div className="analysis__bs-segment analysis__bs-segment--equity" style={{ flex: positive(bs.totalEquity) || 1 }} />
            </div>
          </div>
        </div>
        <ul className="analysis__legend">
          <li>
            <span aria-hidden="true" className="analysis__swatch analysis__bs-segment--assets" />
            {t('statements.assets')} {yen(bs.totalAssets)}
          </li>
          <li>
            <span aria-hidden="true" className="analysis__swatch analysis__bs-segment--liabilities" />
            {t('statements.liabilities')} {yen(bs.totalLiabilities)}
          </li>
          <li>
            <span aria-hidden="true" className="analysis__swatch analysis__bs-segment--equity" />
            {t('statements.equity')} {yen(bs.totalEquity)}
          </li>
        </ul>
        <p className={balanced ? 'analysis__identity' : 'analysis__identity analysis__identity--error'} role="status">
          {balanced
            ? `✓ ${t('statements.balanced', { assets: yen(bs.totalAssets), liabilityEquity: yen(liabilitiesAndEquity) })}`
            : `✕ ${t('statements.unbalanced', { assets: yen(bs.totalAssets), liabilityEquity: yen(liabilitiesAndEquity) })}`}
        </p>
        {renderTable(bsRows)}
      </section>

      {openAccount && (
        <ModalDialog
          title={t(isBalanceAccount ? 'statements.changeDialogTitle' : 'charts.lines.titleWithCount', {
            title: `${periodLabel} ${openAccount.name}`,
            count: openLines.length,
          })}
          onClose={() => setOpenAccountId(null)}
        >
          <AnalysisLineSections
            sections={[{ key: String(openAccount.id), name: openAccount.name, lines: openLines, signed: isBalanceAccount }]}
            onOpenLine={onOpenLine}
          />
        </ModalDialog>
      )}
    </div>
  )
}
