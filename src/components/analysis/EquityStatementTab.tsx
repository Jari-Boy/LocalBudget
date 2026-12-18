import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildStatementRows, type StatementRow } from '../../domain/analysis/buildStatementRows'
import { listPeriodLines, type AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import type { FinancialStatementFilter } from '../../domain/financial-statement/FinancialStatementFilter'
import type { Period } from '../../domain/financial-statement/Period'
import { generateFilteredEquityStatement } from '../../domain/financial-statement/generateFilteredEquityStatement'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import type { AnalysisData } from './analysisData'
import { signedYen, yen } from './analysisFormat'
import { AnalysisLineSections } from './AnalysisLineList'
import { memberNameResolver } from './memberNameResolver'
import { PeriodLinesSwitch, type LineSide } from './PeriodLinesSwitch'

export interface EquityStatementTabProps {
  data: AnalysisData
  period: Period
  comparisonPeriod: Period | null
  filter: FinancialStatementFilter
  /** 期間の見出し(例: 「2026年7月」) */
  periodLabel: string
  comparisonLabel: string
  /** 資本科目の仕訳行のダイアログで行を押したとき(仕訳の詳細を出す) */
  onOpenLine: (line: AnalysisLine) => void
}

interface DisplayRow {
  key: string
  name: string
  depth: number
  current: number
  compare: number | null
  difference: number | null
  /** 期首・期末の行(緑の背景に白い文字) */
  isSummary?: boolean
  /** 符号つきで表示する(当期純利益・元手の増減) */
  signed?: boolean
  /** 元手の増減の小計の行(グループの行と同じ薄い緑) */
  isSubtotal?: boolean
  row?: StatementRow
}

/**
 * 「純資産変動」サブタブ(純資産変動計算書、計画Issue #435)。財務諸表タブの中に置き、PL・BSと同じ列構成
 * (当期・比較・差額)の縦型の表にする。行は 期首の純資産 → 当期純利益 → 元手の増減(資本科目ごと)→ 期末の純資産
 * の時系列順で、「合計を先頭に出す」規則(計画Issue #404)は当てない。
 * 元手の増減は、マスタの科目グループの階層で字下げし、増減が0の科目は出さない。増減のある科目が1つも無い期間は
 * 「元手の増減」の行ごと出さない(期首 + 当期純利益 = 期末の3行になる)。
 * 資本科目の名前を押すと、選んだ期間(比較があれば当期・比較期の切替つき)のその科目の仕訳行をダイアログに出す。
 */
export function EquityStatementTab({
  data,
  period,
  comparisonPeriod,
  filter,
  periodLabel,
  comparisonLabel,
  onOpenLine,
}: EquityStatementTabProps) {
  const { t } = useTranslation('analysis')
  /** 仕訳行のダイアログを開いている科目 */
  const [openAccountId, setOpenAccountId] = useState<number | null>(null)
  /** 仕訳行のダイアログで見ている期間。科目を開くたびに当期から始める */
  const [lineSide, setLineSide] = useState<LineSide>('current')
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  const toggle = (groupId: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })

  const statements = useMemo(() => {
    const current = generateFilteredEquityStatement(data.entries, data.accounts, period.from, period.to, filter)
    const compare = comparisonPeriod
      ? generateFilteredEquityStatement(data.entries, data.accounts, comparisonPeriod.from, comparisonPeriod.to, filter)
      : null
    return { current, compare }
  }, [data, period, comparisonPeriod, filter])
  const { current, compare } = statements

  const cells = (currentAmount: number, compareAmount: number | undefined) => ({
    current: currentAmount,
    compare: compareAmount === undefined ? null : compareAmount,
    difference: compareAmount === undefined ? null : currentAmount - compareAmount,
  })

  const capitalRows: DisplayRow[] = buildStatementRows({
    accounts: data.accounts.filter((a) => a.category === 'equity'),
    groups: data.accountGroups.filter((g) => g.category === 'equity'),
    current: current.capitalChanges,
    comparison: compare === null ? null : compare.capitalChanges,
    collapsedGroupIds: collapsed,
  }).map((row) => ({
    key: `${row.kind}:${row.groupId ?? row.accountId}`,
    name: row.name,
    depth: row.depth + 1,
    current: row.current,
    compare: row.compare,
    difference: row.difference,
    signed: true,
    row,
  }))

  const rows: DisplayRow[] = [
    { key: 'opening', name: t('statements.equity.opening'), depth: 0, isSummary: true, ...cells(current.openingEquity, compare?.openingEquity) },
    { key: 'net-income', name: t('statements.netIncome'), depth: 0, signed: true, ...cells(current.netIncome, compare?.netIncome) },
    ...(capitalRows.length === 0
      ? []
      : [
          {
            key: 'capital-change',
            name: t('statements.equity.capitalChange'),
            depth: 0,
            signed: true,
            isSubtotal: true,
            ...cells(current.totalCapitalChange, compare?.totalCapitalChange),
          },
          ...capitalRows,
        ]),
    { key: 'closing', name: t('statements.equity.closing'), depth: 0, isSummary: true, ...cells(current.closingEquity, compare?.closingEquity) },
  ]
  const hasComparison = comparisonPeriod !== null

  /** 行の見た目: 期首・期末(緑の背景に白い文字)、小計とグループ(薄い緑。入れ子はさらに薄く) */
  const rowClassName = (r: DisplayRow): string | undefined => {
    if (r.isSummary) return 'analysis__row--summary analysis__row--total'
    if (r.isSubtotal) return 'analysis__row--group'
    if (r.row?.kind !== 'group') return undefined
    return r.depth > 1 ? 'analysis__row--group analysis__row--nested' : 'analysis__row--group'
  }

  const money = (r: DisplayRow, value: number) => (r.signed ? signedYen(value) : yen(value))

  const openAccount = data.accounts.find((a) => a.id === openAccountId)
  const lineSource =
    comparisonPeriod !== null && lineSide === 'compare'
      ? { period: comparisonPeriod, label: comparisonLabel }
      : { period, label: periodLabel }
  const openLines = openAccount
    ? listPeriodLines(data.entries, data.accounts, lineSource.period, filter, { accountIds: [openAccount.id] })
    : []

  return (
    <div className="analysis__statements">
      <section className="analysis__card analysis__card--equity" aria-label={t('statements.equity.title')}>
        <div className="analysis__card-head">
          <h2 className="analysis__card-title">{t('statements.equity.title')}</h2>
          <span className="analysis__card-note">{periodLabel}</span>
        </div>
        <table className="analysis__table">
          <thead>
            <tr>
              <th>{t('statements.equity.item')}</th>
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
                <td className={r.row?.kind === 'group' || r.isSubtotal ? 'analysis__cell--group' : undefined}>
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
                    {/* 三角印の無い行も同じ幅を空けて、子の名前が親の名前より深くなるようにする(期首・期末の行は除く) */}
                    {!r.isSummary && r.row?.kind !== 'group' && <span className="analysis__toggle-spacer" aria-hidden="true" />}
                    {r.row?.kind === 'account' ? (
                      <button
                        type="button"
                        className="analysis__link"
                        onClick={() => {
                          setLineSide('current')
                          setOpenAccountId(r.row!.accountId!)
                        }}
                      >
                        {r.name}
                      </button>
                    ) : (
                      <span>{r.name}</span>
                    )}
                  </div>
                </td>
                <td className="analysis__num">{money(r, r.current)}</td>
                {hasComparison && (
                  <>
                    <td className="analysis__num analysis__num--muted">{r.compare === null ? '' : money(r, r.compare)}</td>
                    <td className="analysis__num">{r.difference === null ? '' : signedYen(r.difference)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {openAccount && (
        <ModalDialog
          title={t('charts.lines.titleWithCount', { title: `${lineSource.label} ${openAccount.name}`, count: openLines.length })}
          width="wide"
          onClose={() => setOpenAccountId(null)}
        >
          {comparisonPeriod && (
            <PeriodLinesSwitch currentLabel={periodLabel} compareLabel={comparisonLabel} value={lineSide} onChange={setLineSide} />
          )}
          <AnalysisLineSections
            sections={[{ key: String(openAccount.id), name: openAccount.name, lines: openLines, signed: true }]}
            onOpenLine={onOpenLine}
            memberNameOf={memberNameResolver(data.members)}
            totalFooter
          />
        </ModalDialog>
      )}
    </div>
  )
}
