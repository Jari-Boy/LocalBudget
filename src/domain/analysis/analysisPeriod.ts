import type { Period } from '../financial-statement/Period'
import { getFirstDayOfMonth } from '../financial-statement/getFirstDayOfMonth'
import { getLastDayOfMonth } from '../financial-statement/getLastDayOfMonth'
import { getPreviousPeriod } from '../financial-statement/getPreviousPeriod'
import { getPreviousYearPeriod } from '../financial-statement/getPreviousYearPeriod'

/** 期間を指定する単位。月か年(計画Issue #339)。始点・終点の指定は単位とは別に「期間を指定」で行う。 */
export type AnalysisPeriodUnit = 'month' | 'year'
/** 比較期間の基準。単位(月・年)か、「期間を指定」した任意の範囲('custom')。 */
export type AnalysisComparisonBasis = AnalysisPeriodUnit | 'custom'
export type AnalysisComparisonMode = 'none' | 'previousPeriod' | 'previousYear'

/** ◀▶で動かす基準の年月。年単位のときは年だけを使い、月は単位を戻したときのために保つ。 */
export interface AnalysisAnchor {
  year: number
  month: number
}

/** 推移グラフに出す最低限の月数(期間が短くても、終了月を末尾にこの月数を出す) */
export const TREND_WINDOW_MONTHS = 12

function toYearMonthIndex(year: number, month: number): number {
  return year * 12 + (month - 1)
}

function fromYearMonthIndex(index: number): { year: number; month: number } {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function formatYearMonth(index: number): string {
  const { year, month } = fromYearMonthIndex(index)
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
}

function indexOfDate(date: string): number {
  return toYearMonthIndex(Number(date.slice(0, 4)), Number(date.slice(5, 7)))
}

/**
 * 単位(月・年)と基準の年月から期間を決める(計画Issue #339)。月は月初〜月末、年は1月1日〜12月31日。
 * DB非依存の純粋関数。
 */
export function resolveUnitPeriod(unit: AnalysisPeriodUnit, anchor: AnalysisAnchor): Period {
  if (unit === 'year') return { from: getFirstDayOfMonth(anchor.year, 1), to: getLastDayOfMonth(anchor.year, 12) }
  return { from: getFirstDayOfMonth(anchor.year, anchor.month), to: getLastDayOfMonth(anchor.year, anchor.month) }
}

/** ◀▶で基準を単位ぶん動かす。月単位は月を、年単位は年を1つずつ(年単位では月を保つ)。 */
export function shiftUnitAnchor(unit: AnalysisPeriodUnit, anchor: AnalysisAnchor, delta: number): AnalysisAnchor {
  if (unit === 'year') return { year: anchor.year + delta, month: anchor.month }
  return fromYearMonthIndex(toYearMonthIndex(anchor.year, anchor.month) + delta)
}

/**
 * グラフの月の点('YYYY-MM')の比較月(計画Issue #409)。点は常に1か月なので、期間の比較(resolveComparisonPeriod)とは別に決める。
 * 前年(前年同月・前年同期)は12か月前。前期は、月・期間を指定の基準なら前の月、年の基準なら前年の同じ月(12か月前)。比較なしはnull。
 * DB非依存の純粋関数。
 */
export function comparisonMonthOf(
  month: string,
  mode: AnalysisComparisonMode,
  basis: AnalysisComparisonBasis,
): string | null {
  if (mode === 'none') return null
  const shiftMonths = mode === 'previousYear' || basis === 'year' ? -12 : -1
  return formatYearMonth(indexOfDate(`${month}-01`) + shiftMonths)
}

/** 'YYYY-MM' の月の、月初から月末まで */
export function periodOfMonth(month: string): Period {
  return resolveUnitPeriod('month', { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) })
}

/** 期間の開始日・終了日を含む月('YYYY-MM')を古い順に列挙する。 */
export function listMonthsOfPeriod(period: Period): string[] {
  const start = indexOfDate(period.from)
  const end = indexOfDate(period.to)
  const months: string[] = []
  for (let index = start; index <= end; index++) months.push(formatYearMonth(index))
  return months
}

/**
 * 推移のグラフに出す月。期間が12か月未満でも終了月を末尾にした直近12か月を出し、
 * 12か月を超えるときは期間の開始月から終了月までをすべて出す。
 */
export function resolveTrendWindowMonths(period: Period): string[] {
  const end = indexOfDate(period.to)
  const start = Math.min(indexOfDate(period.from), end - (TREND_WINDOW_MONTHS - 1))
  const months: string[] = []
  for (let index = start; index <= end; index++) months.push(formatYearMonth(index))
  return months
}

/**
 * 財務諸表のBSの科目から仕訳行を出すときの範囲(計画Issue #339)。残高の成り立ちを追えるよう、
 * 選んだ期間が短くても、終了日の月を末尾にした12か月分(月初から)を出す。それより長い期間は選んだまま。
 */
export function resolveBalanceLinePeriod(period: Period): Period {
  const start = fromYearMonthIndex(indexOfDate(period.to) - (TREND_WINDOW_MONTHS - 1))
  const windowFrom = getFirstDayOfMonth(start.year, start.month)
  return { from: period.from < windowFrom ? period.from : windowFrom, to: period.to }
}

/**
 * 基準ごとに選べる比較。月単位は前月・前年同月、年単位は前年(前年同期は前年と同じになるため出さない)、
 * 「期間を指定」は従来どおり前期・前年同期。値の名前(previousPeriod・previousYear)は基準に依らず共通。
 */
export function comparisonModesFor(basis: AnalysisComparisonBasis): AnalysisComparisonMode[] {
  return basis === 'year' ? ['none', 'previousPeriod'] : ['none', 'previousPeriod', 'previousYear']
}

/** 開始が月初・終了が月末の、月の範囲か。月の途中から始まる・終わる範囲(日付での指定)はfalse */
export function isWholeMonthPeriod(period: Period): boolean {
  const toYear = Number(period.to.slice(0, 4))
  const toMonth = Number(period.to.slice(5, 7))
  return period.from.endsWith('-01') && period.to === getLastDayOfMonth(toYear, toMonth)
}

/** 月の範囲を、月数(開始月〜終了月)はそのままに、delta か月ずらす */
function shiftWholeMonths(period: Period, deltaMonths: number): Period {
  const from = fromYearMonthIndex(indexOfDate(period.from) + deltaMonths)
  const to = fromYearMonthIndex(indexOfDate(period.to) + deltaMonths)
  return { from: getFirstDayOfMonth(from.year, from.month), to: getLastDayOfMonth(to.year, to.month) }
}

/**
 * 比較期間(計画Issue #339。ADR 2026-11-09-03 の決定3を、月の範囲について置き換える)。
 * 月単位の前期は直前の暦の月、前年同期は1年前の同じ月。年単位の前期は前の年。
 * 「期間を指定」した範囲は、月の範囲(月初〜月末。月で指定したとき)なら同じ月数だけ前の月の範囲(前期)・
 * 1年前の同じ月の範囲(前年同期)、月の途中から始まる範囲(日付で指定したとき)なら既存の財務諸表の定義
 * (前期は同じ日数の直前: getPreviousPeriod、前年同期は1年前: getPreviousYearPeriod)を維持する。
 */
export function resolveComparisonPeriod(
  period: Period,
  mode: AnalysisComparisonMode,
  basis: AnalysisComparisonBasis,
): Period | null {
  if (mode === 'none') return null
  if (basis === 'custom') {
    if (isWholeMonthPeriod(period)) {
      const months = indexOfDate(period.to) - indexOfDate(period.from) + 1
      return shiftWholeMonths(period, mode === 'previousPeriod' ? -months : -12)
    }
    return mode === 'previousPeriod' ? getPreviousPeriod(period) : getPreviousYearPeriod(period)
  }
  const anchor = { year: Number(period.from.slice(0, 4)), month: Number(period.from.slice(5, 7)) }
  if (basis === 'year') return resolveUnitPeriod('year', shiftUnitAnchor('year', anchor, -1))
  return resolveUnitPeriod('month', mode === 'previousPeriod' ? shiftUnitAnchor('month', anchor, -1) : { year: anchor.year - 1, month: anchor.month })
}
