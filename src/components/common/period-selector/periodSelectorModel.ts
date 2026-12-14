import {
  resolveUnitPeriod,
  type AnalysisAnchor,
  type AnalysisPeriodUnit,
} from '../../../domain/analysis/analysisPeriod'
import { isMonthAligned, monthOf, monthToDateRange, type DateRange } from '../period-range/periodRangeModel'

/**
 * 期間の選択(PeriodSelector、計画Issue #403)の純粋関数。絞り込みの条件の値は開始日・終了日(dateFrom/dateTo、
 * 空文字は指定なし)のままで、画面の「単位(月・年)+基準の年月」「期間を指定」との相互変換だけを行う。DB・DOM非依存。
 */
export type PeriodSelection =
  | { kind: 'none' }
  | { kind: 'month'; anchor: AnalysisAnchor }
  | { kind: 'year'; anchor: AnalysisAnchor }
  /** 「期間を指定」で開く範囲。mode は始点・終点の入力方法(月か日付) */
  | { kind: 'custom'; mode: 'month' | 'date' }

/**
 * 開始日・終了日から、画面の選択を判定する。ちょうど1か月なら月単位、1月1日〜12月31日なら年単位、
 * 空なら指定なし、それ以外(複数月・月の途中・片側だけ)は「期間を指定」を開く(月初・月末に揃っていれば月、揃っていなければ日付で)。
 */
export function selectionOfRange(from: string, to: string): PeriodSelection {
  if (from === '' && to === '') return { kind: 'none' }
  if (from !== '' && to !== '') {
    const year = Number(from.slice(0, 4))
    if (from === `${from.slice(0, 4)}-01-01` && to === `${from.slice(0, 4)}-12-31`) {
      return { kind: 'year', anchor: { year, month: 1 } }
    }
    const month = monthOf(from)
    if (monthOf(to) === month && isMonthAligned({ from, to })) {
      return { kind: 'month', anchor: { year, month: Number(month.slice(5, 7)) } }
    }
  }
  return { kind: 'custom', mode: isMonthAligned({ from, to }) ? 'month' : 'date' }
}

/** 単位と基準の年月から、開始日・終了日を作る(月は月初〜月末、年は1月1日〜12月31日) */
export function rangeOfUnit(unit: AnalysisPeriodUnit, anchor: AnalysisAnchor): DateRange {
  return resolveUnitPeriod(unit, anchor)
}

/**
 * 単位を切り替えたときの基準の年月。月→年はその年のまま。年→月は、今年を見ているなら今月、
 * それ以外の年なら1月にする(年の選択は月を持たないため)。
 */
export function switchUnitAnchor(unit: AnalysisPeriodUnit, anchor: AnalysisAnchor, today: AnalysisAnchor): AnalysisAnchor {
  if (unit === 'year') return anchor
  return anchor.year === today.year ? { year: today.year, month: today.month } : { year: anchor.year, month: 1 }
}

/**
 * 「期間を指定」を閉じたときの範囲。開始(なければ終了)の月の1か月に戻す。どちらも空なら指定なしのまま。
 */
export function closeCustomRange(from: string, to: string): DateRange {
  const month = monthOf(from) || monthOf(to)
  return month === '' ? { from: '', to: '' } : monthToDateRange(month, month)
}
