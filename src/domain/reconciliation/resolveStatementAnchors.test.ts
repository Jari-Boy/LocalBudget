/**
 * resolveStatementAnchors の単体テスト(外部依存なしの純粋関数)。
 *
 * 検証対象: 取り込んだ明細(external_transaction_refs)から、取引後残高を持つ行を基準点に変換する処理
 * (計画Issue #205)。CSVの並び順(昇順/降順)は balance_after[i] = balance_after[i-1] + amount[i] の整合で判定し、
 * 同じ日の複数行は「その日の最後の残高」を採用し、1行目からは取り込み開始直前の残高も基準点にする。
 */
import { describe, expect, it } from 'vitest'
import { resolveStatementAnchors, type StatementAnchorSource } from './resolveStatementAnchors'

function row(id: number, entryDate: string, amount: number, balance: number | null, rowOrder: number | null): StatementAnchorSource {
  return { id, entryDate, amount, externalBalanceAfter: balance, rowOrder, importedAt: '2026-03-01 00:00:00' }
}

describe('resolveStatementAnchors', () => {
  it('昇順のCSVは各日の最後の残高と、取り込み開始直前(1行目の残高-金額、前日)を基準点にする', () => {
    const anchors = resolveStatementAnchors([
      row(1, '2026-01-10', 1000, 11000, 0),
      row(2, '2026-01-11', -500, 10500, 1),
    ])
    expect(anchors).toEqual([
      { date: '2026-01-09', balance: 10000 },
      { date: '2026-01-10', balance: 11000 },
      { date: '2026-01-11', balance: 10500 },
    ])
  })

  it('降順のCSV(最後の行が最も古い)でも整合から並び順を判定して同じ基準点を得る', () => {
    const anchors = resolveStatementAnchors([
      row(1, '2026-01-11', -500, 10500, 0),
      row(2, '2026-01-10', 1000, 11000, 1),
    ])
    expect(anchors).toEqual([
      { date: '2026-01-09', balance: 10000 },
      { date: '2026-01-10', balance: 11000 },
      { date: '2026-01-11', balance: 10500 },
    ])
  })

  it('同じ日に複数行あるときは、時系列で最後の行の残高が(後勝ちで)採用される並びで返す(降順でも)', () => {
    const anchors = resolveStatementAnchors([
      row(1, '2026-01-10', 300, 11300, 0),
      row(2, '2026-01-10', 1000, 11000, 1),
    ])
    expect(anchors.findLast((a) => a.date === '2026-01-10')).toEqual({ date: '2026-01-10', balance: 11300 })
    expect(anchors[0]).toEqual({ date: '2026-01-09', balance: 10000 })
  })

  it('行順が無い既存データはid順で代用する', () => {
    const anchors = resolveStatementAnchors([
      row(1, '2026-01-10', 1000, 11000, null),
      row(2, '2026-01-11', -500, 10500, null),
    ])
    expect(anchors.map((a) => a.balance)).toEqual([10000, 11000, 10500])
  })

  it('取引後残高の無い行は基準点にしない', () => {
    expect(resolveStatementAnchors([row(1, '2026-01-10', 1000, null, 0)])).toEqual([])
  })
})

/**
 * 計画Issue #374: 同日に複数の明細があるときの基準点。
 * 日ごとに全取込の行を集め、「前の基準点の残高 + その日の金額の合計」と一致する残高をその日の基準点にする。
 * 取込の分け方・行の並び・DBの返却順に結果が依存しないこと、一致する行がない日は基準点を作らないことを確かめる。
 */
describe('resolveStatementAnchors(同日の複数明細、計画Issue #374)', () => {
  /** 同じ日の基準点は後ろに置かれたものが採用される(呼び出し側の正規化と同じ)ので、最終的な日付→残高に直す */
  function finalByDate(anchors: { date: string; balance: number }[]): Record<string, number> {
    const result: Record<string, number> = {}
    for (const anchor of anchors) result[anchor.date] = anchor.balance
    return Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1)))
  }
  function inBatch(
    importedAt: string,
    id: number,
    entryDate: string,
    amount: number,
    balance: number,
    rowOrder: number,
  ): StatementAnchorSource {
    return { id, entryDate, amount, externalBalanceAfter: balance, rowOrder, importedAt }
  }

  // 報告された明細(サブスク・家賃・副業収入)。20260203に基準点は入らず、20260204はその日の最後の残高になる
  const expected = { '2026-01-31': 2923204, '2026-02-01': 2922204, '2026-02-04': 2839363 }
  const subscription = (batch: string, id: number, order: number) =>
    inBatch(batch, id, '2026-02-01', -1000, 2922204, order)
  const rent = (batch: string, id: number, order: number) => inBatch(batch, id, '2026-02-04', -138067, 2784137, order)
  const side = (batch: string, id: number, order: number) => inBatch(batch, id, '2026-02-04', 55226, 2839363, order)

  it('報告された3行を1回で取り込んでも、20260203の基準点は入らず20260204は最後の残高になる', () => {
    const anchors = resolveStatementAnchors([subscription('b1', 1, 0), rent('b1', 2, 1), side('b1', 3, 2)])
    expect(finalByDate(anchors)).toEqual(expected)
  })

  it('同じ日の行がCSV上で逆の順に並んでいても同じ基準点になる', () => {
    const anchors = resolveStatementAnchors([subscription('b1', 1, 0), side('b1', 2, 1), rent('b1', 3, 2)])
    expect(finalByDate(anchors)).toEqual(expected)
  })

  it('同日の行が2つの取込に分かれても(副業収入が後の取込の先頭でも)同じ基準点になる', () => {
    const anchors = resolveStatementAnchors([
      subscription('2026-03-01 00:00:00', 1, 0),
      rent('2026-03-01 00:00:00', 2, 1),
      side('2026-03-02 00:00:00', 3, 0),
    ])
    expect(finalByDate(anchors)).toEqual(expected)
  })

  it('入力(DBの返却順・取込の順)をどう並べ替えても結果が変わらない', () => {
    const sources = [
      subscription('2026-03-01 00:00:00', 1, 0),
      rent('2026-03-01 00:00:00', 2, 1),
      side('2026-03-02 00:00:00', 3, 0),
    ]
    const reference = finalByDate(resolveStatementAnchors(sources))
    const permutations = [
      [2, 1, 0],
      [1, 2, 0],
      [0, 2, 1],
      [2, 0, 1],
      [1, 0, 2],
    ]
    for (const order of permutations) {
      expect(finalByDate(resolveStatementAnchors(order.map((i) => sources[i])))).toEqual(reference)
    }
  })

  it('同じ日に同額の+X/−Xがあっても、前の基準点が分かる日はその日の最後の残高が基準点になる', () => {
    const anchors = resolveStatementAnchors([
      inBatch('b1', 1, '2026-01-10', 1000, 11000, 0),
      inBatch('b1', 2, '2026-01-11', 500, 11500, 1),
      inBatch('b1', 3, '2026-01-11', -500, 11000, 2),
    ])
    expect(finalByDate(anchors)).toEqual({ '2026-01-09': 10000, '2026-01-10': 11000, '2026-01-11': 11000 })
  })

  it('同じ日の+X/−Xが最初の日にあって前日末が決まらないときは、前日末の基準点を作らず日末だけ作る', () => {
    const anchors = resolveStatementAnchors([
      inBatch('b1', 1, '2026-01-10', 100, 10100, 0),
      inBatch('b1', 2, '2026-01-10', -100, 10000, 1),
    ])
    expect(finalByDate(anchors)).toEqual({ '2026-01-10': 10000 })
  })

  it('一致する行がない日(途中の行の欠落)は、その日の基準点を作らない', () => {
    const anchors = resolveStatementAnchors([
      subscription('b1', 1, 0),
      rent('b1', 2, 1),
      inBatch('b1', 3, '2026-02-04', 55226, 2900000, 2),
    ])
    expect(finalByDate(anchors)).toEqual({ '2026-01-31': 2923204, '2026-02-01': 2922204 })
  })

  it('取込の間の明細が抜けているときは、後の取込の日末の基準点は作り、前日末は作らない(差は検出できる)', () => {
    const anchors = resolveStatementAnchors([
      inBatch('2026-03-01 00:00:00', 1, '2026-02-01', -1000, 2922204, 0),
      inBatch('2026-03-02 00:00:00', 2, '2026-02-10', -500, 2800000, 0),
    ])
    expect(finalByDate(anchors)).toEqual({ '2026-01-31': 2923204, '2026-02-01': 2922204, '2026-02-10': 2800000 })
  })
})
