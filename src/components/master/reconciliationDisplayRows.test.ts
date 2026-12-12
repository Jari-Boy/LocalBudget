/**
 * reconciliationDisplayRows の単体テスト(外部依存なしの純粋関数)。
 *
 * 検証対象: マスタ画面の「残高の照合」表で、既定で表示する行を決める処理(計画Issue #374)。
 * 調整・ずれのある行、その直前の基準点の行、元手(初期残高)の行だけを表示し、それ以外の連続する行は
 * 「他N件は差異なし」の1つにたたむ。入力は日付の昇順(planBalanceAnchorAdjustments の rows)、出力は新しい順。
 */
import { describe, expect, it } from 'vitest'
import type { AnchorRow } from '../../domain/reconciliation/planBalanceAnchorAdjustments'
import { reconciliationDisplayRows } from './reconciliationDisplayRows'

function row(date: string, options: { adjustment?: number; discrepancy?: number; isCapital?: boolean } = {}): AnchorRow {
  return {
    date,
    periodStart: options.isCapital ? null : '2026-01-01',
    anchorBalance: 1000,
    bookBalance: 1000,
    adjustment: options.adjustment ?? 0,
    discrepancy: options.discrepancy ?? 0,
    isCapital: options.isCapital ?? false,
  }
}

/** 結果を「日付」か「たたみ N」の文字列にして見比べやすくする */
function summarize(items: ReturnType<typeof reconciliationDisplayRows>): string[] {
  return items.map((item) => (item.kind === 'row' ? item.row.date : `たたみ${item.count}`))
}

describe('reconciliationDisplayRows', () => {
  it('調整のある行・その直前の基準点の行・元手の行を残し、間の差異なしの行は連続ごとにたたんで、新しい順に返す', () => {
    const rows = [
      row('2026-01-10', { isCapital: true, adjustment: 1000 }),
      row('2026-01-20'),
      row('2026-02-05'),
      row('2026-02-10'),
      row('2026-02-12', { adjustment: -1000 }),
      row('2026-02-20'),
      row('2026-02-28'),
    ]

    expect(summarize(reconciliationDisplayRows(rows))).toEqual([
      'たたみ2',
      '2026-02-12',
      '2026-02-10',
      'たたみ2',
      '2026-01-10',
    ])
  })

  it('自動調整オフのときのずれ(discrepancy)がある行も、調整のある行と同じく残す', () => {
    const rows = [row('2026-01-10', { isCapital: true }), row('2026-01-20'), row('2026-02-01', { discrepancy: 500 })]

    expect(summarize(reconciliationDisplayRows(rows))).toEqual(['2026-02-01', '2026-01-20', '2026-01-10'])
  })

  it('差異のある行が元手の直後なら、直前の基準点は元手の行で、たたまれる行はない', () => {
    const rows = [row('2026-01-10', { isCapital: true }), row('2026-01-20', { adjustment: 300 })]

    expect(summarize(reconciliationDisplayRows(rows))).toEqual(['2026-01-20', '2026-01-10'])
  })

  it('差異のある行が連続するときは、それぞれの直前の行が残り、差異の後ろの差異なしの行だけがたたまれる', () => {
    const rows = [
      row('2026-01-10', { isCapital: true }),
      row('2026-01-20', { adjustment: 100 }),
      row('2026-01-25', { adjustment: 200 }),
      row('2026-02-01'),
    ]

    expect(summarize(reconciliationDisplayRows(rows))).toEqual(['たたみ1', '2026-01-25', '2026-01-20', '2026-01-10'])
  })

  it('差異がまったくないときは、元手の行と、残りをたたんだ1つだけを返す', () => {
    const rows = [row('2026-01-10', { isCapital: true }), row('2026-01-20'), row('2026-02-01'), row('2026-02-10')]

    expect(summarize(reconciliationDisplayRows(rows))).toEqual(['たたみ3', '2026-01-10'])
  })

  it('基準点が元手の1行だけなら、その行だけを返す', () => {
    expect(summarize(reconciliationDisplayRows([row('2026-01-10', { isCapital: true })]))).toEqual(['2026-01-10'])
  })

  it('基準点が1つもなければ空を返す', () => {
    expect(reconciliationDisplayRows([])).toEqual([])
  })
})
