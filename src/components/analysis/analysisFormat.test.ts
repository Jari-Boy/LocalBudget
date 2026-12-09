/**
 * 分析画面の表示の整形(analysisFormat)のうち、推移グラフの横軸ラベル(trendAxisLabels、計画Issue #339)のユニットテスト。
 * 表示する月が増えてもラベルが重ならないよう、出すのは12個以下にし、1月が必ず出る刻みで間引いて、年が分かるようにする。
 * DOM非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { trendAxisLabels } from './analysisFormat'

/** startから count か月分の 'YYYY-MM' */
function months(start: string, count: number): string[] {
  const base = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1
  return Array.from({ length: count }, (_, i) => {
    const index = base + i
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
  })
}

const shown = (labels: string[]) => labels.filter((label) => label !== '')

describe('trendAxisLabels', () => {
  it('12か月以下はすべて出し、最初の月と1月には年を添える', () => {
    expect(trendAxisLabels(months('2025-11', 4))).toEqual(['25年11月', '12月', '26年1月', '2月'])
  })

  it('13〜24か月は1つおきに出し、1月が必ず出る', () => {
    const labels = trendAxisLabels(months('2025-02', 24))
    expect(shown(labels)).toEqual(['3月', '5月', '7月', '9月', '11月', '26年1月', '3月', '5月', '7月', '9月', '11月', '27年1月'])
  })

  it('3年分は3か月ごと(1・4・7・10月)に出す', () => {
    const labels = trendAxisLabels(months('2024-01', 36))
    expect(shown(labels).slice(0, 5)).toEqual(['24年1月', '4月', '7月', '10月', '25年1月'])
  })

  it('6年分は半年ごと(1・7月)に出す', () => {
    const labels = trendAxisLabels(months('2021-01', 72))
    expect(shown(labels).slice(0, 3)).toEqual(['21年1月', '7月', '22年1月'])
    expect(shown(labels)).toHaveLength(12)
  })

  it('それより長いと、年だけを出す(1年・2年…ごと)', () => {
    expect(shown(trendAxisLabels(months('2015-01', 120)))).toEqual([
      '15年', '16年', '17年', '18年', '19年', '20年', '21年', '22年', '23年', '24年',
    ])
  })

  it('何か月でも、出すラベルは12個以下で、列の数は月の数と同じ', () => {
    for (const count of [1, 13, 25, 37, 50, 71, 90, 145, 300]) {
      const labels = trendAxisLabels(months('2000-03', count))
      expect(labels).toHaveLength(count)
      expect(shown(labels).length).toBeLessThanOrEqual(12)
    }
  })
})
