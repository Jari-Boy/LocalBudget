// @vitest-environment jsdom
/**
 * 分析画面の仕訳行の一覧(AnalysisLineSections、計画Issue #339)のコンポーネントテスト。
 * ダイアログ(行数の上限なし)は日付の新しい順、ホバー(上限あり)は金額の大きい順に並べることと、
 * 行が複数の年にまたがるときは日付に年を付けることを検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it } from 'vitest'
import type { AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import i18n from '../../infrastructure/i18n/i18n'
import { AnalysisLineSections } from './AnalysisLineList'

afterEach(cleanup)

const line = (entryId: number, date: string, amount: number): AnalysisLine => ({
  entryId,
  lineId: entryId * 10,
  date,
  memo: `仕訳${entryId}`,
  comment: null,
  accountId: 1,
  accountName: '食費',
  amount,
})

function renderLines(lines: AnalysisLine[], limit?: number) {
  render(
    <I18nextProvider i18n={i18n}>
      <AnalysisLineSections sections={[{ key: 'a', name: '食費', lines }]} limit={limit} />
    </I18nextProvider>,
  )
}

const memos = () => screen.getAllByTestId('analysis-line-memo').map((n) => n.textContent)

describe('AnalysisLineSections', () => {
  const lines = [line(1, '2026-07-05', 9000), line(2, '2026-07-20', 100), line(3, '2026-07-10', 500), line(4, '2026-07-20', 50)]

  it('ダイアログでは日付の新しい順に並べ、同じ日は後から登録した仕訳を上にする', () => {
    renderLines(lines)
    expect(memos()).toEqual(['仕訳4', '仕訳2', '仕訳3', '仕訳1'])
  })

  it('ホバー(上限あり)では、金額の大きい順に上限の行数だけ出す', () => {
    renderLines(lines, 2)
    expect(memos()).toEqual(['仕訳1', '仕訳3'])
  })

  it('行が同じ年だけなら日付は月/日、複数の年にまたがるなら年も付ける', () => {
    renderLines([line(1, '2026-07-05', 100)])
    expect(screen.getByText('07/05')).toBeInTheDocument()
    cleanup()

    renderLines([line(1, '2026-01-05', 100), line(2, '2025-12-30', 100)])
    expect(screen.getByText('2026/01/05')).toBeInTheDocument()
    expect(screen.getByText('2025/12/30')).toBeInTheDocument()
  })
})
