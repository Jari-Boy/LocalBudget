/**
 * budgetMonth(予算の領域で使う、月('YYYY-MM')と年月の変換、計画Issue #339 フェーズC)のユニットテスト。
 * 前の月(年をまたぐ場合を含む)・月の見出し・選択欄に出す月の範囲を検証する。DB・画面に依存しない。
 */
import { describe, expect, it } from 'vitest'
import { anchorOfMonth, listMonthRange, monthLabel, monthOfAnchor, monthOfDate, parseMonthParam, previousMonthOf } from './budgetMonth'

describe('budgetMonth', () => {
  it('前の月を返し、1月の前は前の年の12月になる', () => {
    expect(previousMonthOf('2026-07')).toBe('2026-06')
    expect(previousMonthOf('2026-01')).toBe('2025-12')
  })

  it('年月(AnalysisAnchor)と月の文字列を相互に変換する', () => {
    expect(anchorOfMonth('2026-07')).toEqual({ year: 2026, month: 7 })
    expect(monthOfAnchor({ year: 2026, month: 7 })).toBe('2026-07')
    // 月が範囲外(0・13)の年月も、年をまたいで正しい月になる(◀▶・先の月の計算用)
    expect(monthOfAnchor({ year: 2026, month: 13 })).toBe('2027-01')
    expect(monthOfAnchor({ year: 2026, month: 0 })).toBe('2025-12')
  })

  it('日付が属する月と、月の見出しを返す', () => {
    expect(monthOfDate('2026-07-15')).toBe('2026-07')
    expect(monthLabel('2026-07')).toBe('2026年7月')
    expect(monthLabel('2026-12')).toBe('2026年12月')
  })

  it('選択欄の月の範囲は、開始〜終了を古い順に並べる', () => {
    expect(listMonthRange('2026-11', '2027-02', '2026-12')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('選んでいる月が範囲の外にあるときは、範囲を広げて含める', () => {
    expect(listMonthRange('2026-11', '2026-12', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    expect(listMonthRange('2026-11', '2026-12', '2026-09')).toEqual(['2026-09', '2026-10', '2026-11', '2026-12'])
  })

  it('URLの月のパラメータ(month)は、YYYY-MMの形のときだけ月として読み、それ以外は無視する', () => {
    expect(parseMonthParam('2026-07')).toBe('2026-07')
    expect(parseMonthParam('2026-13')).toBeUndefined()
    expect(parseMonthParam('2026-00')).toBeUndefined()
    expect(parseMonthParam('2026-7')).toBeUndefined()
    expect(parseMonthParam('abc')).toBeUndefined()
    expect(parseMonthParam('')).toBeUndefined()
    expect(parseMonthParam(null)).toBeUndefined()
  })
})
