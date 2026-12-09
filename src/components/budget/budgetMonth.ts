import { shiftUnitAnchor, type AnalysisAnchor } from '../../domain/analysis/analysisPeriod'

/**
 * 予算の領域(予算設定・予実比較、計画Issue #339 フェーズC)で使う、月('YYYY-MM')と年月(AnalysisAnchor)の変換。
 * 期間の計算そのものは domain/analysis/analysisPeriod に任せる。
 */

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 年月を'YYYY-MM'にする。月が範囲外(0や13)でも、年をまたいで正しい月に直す(◀▶・先の月の計算用) */
export const monthOfAnchor = (anchor: AnalysisAnchor): string => {
  const index = anchor.year * 12 + anchor.month - 1
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${pad2((index % 12) + 1)}`
}

export const anchorOfMonth = (month: string): AnalysisAnchor => ({ year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) })

/** 日付(YYYY-MM-DD)が属する月 */
export const monthOfDate = (date: string): string => date.slice(0, 7)

/** 1つ前の月 */
export const previousMonthOf = (month: string): string => monthOfAnchor(shiftUnitAnchor('month', anchorOfMonth(month), -1))

/** 「2026年7月」 */
export const monthLabel = (month: string): string => `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`

/** 端末の現地時刻の今日(YYYY-MM-DD) */
export function localToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1

/**
 * 月の選択欄に出す月(古い順)。start〜endを並べ、selectedが外にあれば広げて含める。
 * 呼び出し側が、最も古い記録の月と今日・先の月までの幅を決めて渡す。
 */
export function listMonthRange(start: string, end: string, selected: string): string[] {
  const first = Math.min(monthIndex(start), monthIndex(selected))
  const last = Math.max(monthIndex(end), monthIndex(selected))
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const index = first + i
    return `${String(Math.floor(index / 12)).padStart(4, '0')}-${pad2((index % 12) + 1)}`
  })
}

/** URLの月のパラメータ(month)を月('YYYY-MM')として読む。形が違うときはundefined(最初に開く月の既定に任せる) */
export const parseMonthParam = (value: string | null): string | undefined =>
  value !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : undefined
