/**
 * 分析画面(計画Issue #155、#339)の期間まわりの純粋関数のユニットテスト。
 * 単位(月・年)での期間の解決と前後への移動、期間に含まれる月の列挙、推移グラフの表示範囲
 * (期間が12か月未満でも直近12か月を出す)、BSの科目の仕訳行を出す範囲(最低でも直近12か月)、比較期間を検証する。
 * 比較期間は期間の指定の仕方で決まる: 月単位なら前月・前年同月、年単位なら前年。「期間を指定」(任意の範囲)は、
 * 月の範囲(月初〜月末)なら同じ月数だけ前の月の範囲・1年前の同じ月の範囲、月の途中から始まる範囲(日付での指定)なら
 * 従来どおり前期(同じ日数の直前、getPreviousPeriod)・前年同期(getPreviousYearPeriod)。
 * グラフの月の点の比較月(comparisonMonthOf、計画Issue #409)も検証する: 前年は12か月前、前期は月・期間指定の基準なら前の月、年の基準なら12か月前。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import {
  comparisonModesFor,
  comparisonMonthOf,
  listMonthsOfPeriod,
  periodOfMonth,
  resolveBalanceLinePeriod,
  resolveComparisonPeriod,
  resolveTrendWindowMonths,
  resolveUnitPeriod,
  shiftUnitAnchor,
} from './analysisPeriod'

describe('resolveUnitPeriod', () => {
  it('月単位は、その月の月初から月末まで', () => {
    expect(resolveUnitPeriod('month', { year: 2026, month: 11 })).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })

  it('月単位はうるう年の2月末を月末として解決する', () => {
    expect(resolveUnitPeriod('month', { year: 2028, month: 2 })).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('年単位は、その年の1月1日から12月31日まで(月は無視する)', () => {
    expect(resolveUnitPeriod('year', { year: 2026, month: 7 })).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })
})

describe('shiftUnitAnchor', () => {
  it('月単位は、月を1つ進める・戻す(年をまたぐ)', () => {
    expect(shiftUnitAnchor('month', { year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftUnitAnchor('month', { year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
  })

  it('年単位は、年を1つ進める・戻す(月は保つ)', () => {
    expect(shiftUnitAnchor('year', { year: 2026, month: 7 }, -1)).toEqual({ year: 2025, month: 7 })
  })
})

describe('listMonthsOfPeriod', () => {
  it('期間の開始日と終了日を含む月を、古い順に列挙する', () => {
    expect(listMonthsOfPeriod({ from: '2026-09-15', to: '2026-11-02' })).toEqual(['2026-09', '2026-10', '2026-11'])
  })

  it('同じ月の中の期間なら、その月だけを返す', () => {
    expect(listMonthsOfPeriod({ from: '2026-07-10', to: '2026-07-16' })).toEqual(['2026-07'])
  })

  it('年をまたぐ期間でも月を連続して列挙する', () => {
    expect(listMonthsOfPeriod({ from: '2025-11-01', to: '2026-02-28' })).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ])
  })
})

describe('resolveTrendWindowMonths', () => {
  it('期間が12か月未満でも、終了月を末尾にした直近12か月を返す', () => {
    const months = resolveTrendWindowMonths({ from: '2026-11-01', to: '2026-11-30' })
    expect(months).toHaveLength(12)
    expect(months[0]).toBe('2025-12')
    expect(months[11]).toBe('2026-11')
  })

  it('期間が12か月を超えるときは、期間の開始月から終了月までをすべて返す', () => {
    const months = resolveTrendWindowMonths({ from: '2025-01-01', to: '2026-11-30' })
    expect(months).toHaveLength(23)
    expect(months[0]).toBe('2025-01')
    expect(months[22]).toBe('2026-11')
  })
})

describe('resolveBalanceLinePeriod', () => {
  it('期間が12か月未満なら、終了日の月まで12か月分の月初から終了日までにする', () => {
    expect(resolveBalanceLinePeriod({ from: '2026-07-01', to: '2026-07-31' })).toEqual({ from: '2025-08-01', to: '2026-07-31' })
    expect(resolveBalanceLinePeriod({ from: '2026-07-10', to: '2026-07-20' })).toEqual({ from: '2025-08-01', to: '2026-07-20' })
  })

  it('期間が12か月より長いときは、選んだ期間のままにする', () => {
    expect(resolveBalanceLinePeriod({ from: '2025-01-15', to: '2026-07-31' })).toEqual({ from: '2025-01-15', to: '2026-07-31' })
  })

  it('年単位の期間は、その年のままになる', () => {
    expect(resolveBalanceLinePeriod({ from: '2026-01-01', to: '2026-12-31' })).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })
})

describe('comparisonModesFor', () => {
  it('月単位は、なし・前月(previousPeriod)・前年同月(previousYear)を選べる', () => {
    expect(comparisonModesFor('month')).toEqual(['none', 'previousPeriod', 'previousYear'])
  })

  it('年単位は、前年(previousPeriod)だけを選べる(前年同期は前年と同じため出さない)', () => {
    expect(comparisonModesFor('year')).toEqual(['none', 'previousPeriod'])
  })

  it('期間を指定したときは、なし・前期・前年同期を選べる', () => {
    expect(comparisonModesFor('custom')).toEqual(['none', 'previousPeriod', 'previousYear'])
  })
})

describe('resolveComparisonPeriod', () => {
  const july = { from: '2026-07-01', to: '2026-07-31' }

  it('比較なしならnull', () => {
    expect(resolveComparisonPeriod(july, 'none', 'month')).toBeNull()
  })

  it('月単位の前期は、直前の月(日数が違っても暦の月)', () => {
    expect(resolveComparisonPeriod(july, 'previousPeriod', 'month')).toEqual({ from: '2026-06-01', to: '2026-06-30' })
  })

  it('月単位の前期は、1月なら前年12月', () => {
    expect(resolveComparisonPeriod({ from: '2026-01-01', to: '2026-01-31' }, 'previousPeriod', 'month')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    })
  })

  it('月単位の前年同期は、1年前の同じ月(うるう年の2月末も月末に揃える)', () => {
    expect(resolveComparisonPeriod(july, 'previousYear', 'month')).toEqual({ from: '2025-07-01', to: '2025-07-31' })
    expect(resolveComparisonPeriod({ from: '2028-02-01', to: '2028-02-29' }, 'previousYear', 'month')).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    })
  })

  it('年単位の前期は、前の年', () => {
    expect(resolveComparisonPeriod({ from: '2026-01-01', to: '2026-12-31' }, 'previousPeriod', 'year')).toEqual({
      from: '2025-01-01',
      to: '2025-12-31',
    })
  })

  it('期間を指定した月の範囲の前期は、同じ月数だけ前の月の範囲(1か月なら前月。日数が違っても暦の月)', () => {
    expect(resolveComparisonPeriod({ from: '2026-12-01', to: '2026-12-31' }, 'previousPeriod', 'custom')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    })
  })

  it('期間を指定した複数月の範囲の前期は、直前の同じ月数(年をまたぐ)', () => {
    expect(resolveComparisonPeriod({ from: '2026-01-01', to: '2026-03-31' }, 'previousPeriod', 'custom')).toEqual({
      from: '2025-10-01',
      to: '2025-12-31',
    })
  })

  it('期間を指定した月の範囲の前年同期は、1年前の同じ月の範囲(うるう年の2月末も月末に揃える)', () => {
    expect(resolveComparisonPeriod({ from: '2028-01-01', to: '2028-02-29' }, 'previousYear', 'custom')).toEqual({
      from: '2027-01-01',
      to: '2027-02-28',
    })
  })

  it('月の途中から始まる範囲の前期は、同じ日数の直前の期間(従来どおり)', () => {
    expect(resolveComparisonPeriod({ from: '2026-07-10', to: '2026-07-16' }, 'previousPeriod', 'custom')).toEqual({
      from: '2026-07-03',
      to: '2026-07-09',
    })
  })

  it('月の途中から始まる範囲の前年同期は、開始日・終了日を1年前にずらした期間(従来どおり)', () => {
    expect(resolveComparisonPeriod({ from: '2026-07-10', to: '2026-07-16' }, 'previousYear', 'custom')).toEqual({
      from: '2025-07-10',
      to: '2025-07-16',
    })
  })
})

describe('periodOfMonth', () => {
  it("'YYYY-MM' の月初から月末までを返す(うるう年の2月)", () => {
    expect(periodOfMonth('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })
})

describe('comparisonMonthOf(グラフの月の点の比較月、計画Issue #409)', () => {
  it('比較なしは null', () => {
    expect(comparisonMonthOf('2026-07', 'none', 'month')).toBeNull()
  })

  it('前期は、月・期間を指定の基準なら前の月(年をまたぐ)', () => {
    expect(comparisonMonthOf('2026-07', 'previousPeriod', 'month')).toBe('2026-06')
    expect(comparisonMonthOf('2026-01', 'previousPeriod', 'custom')).toBe('2025-12')
  })

  it('前期は、年の基準なら12か月前(前年の同じ月)', () => {
    expect(comparisonMonthOf('2026-07', 'previousPeriod', 'year')).toBe('2025-07')
  })

  it('前年(同月・同期)は、基準に関わらず12か月前', () => {
    expect(comparisonMonthOf('2026-07', 'previousYear', 'month')).toBe('2025-07')
    expect(comparisonMonthOf('2026-07', 'previousYear', 'custom')).toBe('2025-07')
  })
})
