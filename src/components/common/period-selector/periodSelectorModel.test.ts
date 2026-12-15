/**
 * 期間の選択(PeriodSelector、計画Issue #403)の純粋関数 periodSelectorModel のユニットテスト。
 * 絞り込みの条件の値(dateFrom/dateTo の日付文字列)と、画面の「単位(月・年)+基準の年月」「期間を指定」の相互変換を検証する。
 * 外部依存なし(DB・DOMに依存しない)。
 */
import { describe, expect, it } from 'vitest'
import {
  closeCustomRange,
  rangeOfUnit,
  selectionOfRange,
  switchUnitAnchor,
} from './periodSelectorModel'

describe('selectionOfRange: 開始日・終了日から画面の選択を判定する', () => {
  it('開始も終了も空なら「指定なし」', () => {
    expect(selectionOfRange('', '')).toEqual({ kind: 'none' })
  })

  it('ちょうど1か月(月初〜月末)なら月単位で、その年月を基準にする', () => {
    expect(selectionOfRange('2026-12-01', '2026-12-31')).toEqual({ kind: 'month', anchor: { year: 2026, month: 12 } })
  })

  it('うるう年の2月も月末まででちょうど1か月になる', () => {
    expect(selectionOfRange('2024-02-01', '2024-02-29')).toEqual({ kind: 'month', anchor: { year: 2024, month: 2 } })
  })

  it('1月1日〜12月31日なら年単位で、その年を基準にする(月は1月)', () => {
    expect(selectionOfRange('2026-01-01', '2026-12-31')).toEqual({ kind: 'year', anchor: { year: 2026, month: 1 } })
  })

  it('複数月にまたがる月初〜月末の範囲は「期間を指定」を月で開く', () => {
    expect(selectionOfRange('2026-10-01', '2026-12-31')).toEqual({ kind: 'custom', mode: 'month' })
  })

  it('月の途中の日付が入った範囲は「期間を指定」を日付で開く', () => {
    expect(selectionOfRange('2026-12-05', '2026-12-20')).toEqual({ kind: 'custom', mode: 'date' })
  })

  it('片側だけの指定は「期間を指定」で開く(月初・月末に揃っていれば月、揃っていなければ日付)', () => {
    expect(selectionOfRange('2026-10-01', '')).toEqual({ kind: 'custom', mode: 'month' })
    expect(selectionOfRange('', '2026-10-31')).toEqual({ kind: 'custom', mode: 'month' })
    expect(selectionOfRange('2026-10-15', '')).toEqual({ kind: 'custom', mode: 'date' })
  })
})

describe('rangeOfUnit: 単位と基準の年月から開始日・終了日を作る', () => {
  it('月単位は月初〜月末', () => {
    expect(rangeOfUnit('month', { year: 2026, month: 2 })).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })

  it('年単位は1月1日〜12月31日', () => {
    expect(rangeOfUnit('year', { year: 2026, month: 5 })).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })
})

describe('switchUnitAnchor: 単位を切り替えたときの基準の年月', () => {
  const today = { year: 2026, month: 12 }

  it('月→年は、その年のまま', () => {
    expect(switchUnitAnchor('year', { year: 2025, month: 3 }, today)).toEqual({ year: 2025, month: 3 })
  })

  it('年→月は、今年を見ているなら今月、それ以外の年なら1月にする', () => {
    expect(switchUnitAnchor('month', { year: 2026, month: 1 }, today)).toEqual({ year: 2026, month: 12 })
    expect(switchUnitAnchor('month', { year: 2025, month: 1 }, today)).toEqual({ year: 2025, month: 1 })
  })
})

describe('closeCustomRange: 「期間を指定」を閉じたときの範囲', () => {
  it('開始があれば、その月の1か月に戻す', () => {
    expect(closeCustomRange('2026-10-15', '2026-12-20')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('開始が空で終了だけあれば、終了の月の1か月に戻す', () => {
    expect(closeCustomRange('', '2026-12-20')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('どちらも空なら指定なしのまま', () => {
    expect(closeCustomRange('', '')).toEqual({ from: '', to: '' })
  })
})
