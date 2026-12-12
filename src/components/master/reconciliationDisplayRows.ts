import type { AnchorRow } from '../../domain/reconciliation/planBalanceAnchorAdjustments'

/** 照合表の1項目。行そのものか、差異のない連続する行をたたんだ印 */
export type ReconciliationDisplayItem = { kind: 'row'; row: AnchorRow } | { kind: 'fold'; count: number }

/**
 * 照合表で既定で表示する項目を、新しい順に返す純粋関数(計画Issue #374)。
 * 調整・ずれのある行、その直前の基準点の行、元手(初期残高)の行を残し、それ以外の連続する行は
 * 「他N件は差異なし」の1項目にたたむ。入力は日付の昇順。
 */
export function reconciliationDisplayRows(rowsAscending: readonly AnchorRow[]): ReconciliationDisplayItem[] {
  const hasDifference = (row: AnchorRow) => row.adjustment !== 0 || row.discrepancy !== 0
  const items: ReconciliationDisplayItem[] = []
  let folded = 0
  for (let index = rowsAscending.length - 1; index >= 0; index--) {
    const row = rowsAscending[index]
    const next = rowsAscending[index + 1]
    const show = row.isCapital || hasDifference(row) || (next !== undefined && hasDifference(next))
    if (show) {
      if (folded > 0) items.push({ kind: 'fold', count: folded })
      folded = 0
      items.push({ kind: 'row', row })
    } else {
      folded++
    }
  }
  if (folded > 0) items.push({ kind: 'fold', count: folded })
  return items
}
