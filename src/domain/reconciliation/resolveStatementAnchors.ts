import type { BalanceAnchor } from './planBalanceAnchorAdjustments'

/** external_transaction_refs のうち基準点の導出に使う列 */
export interface StatementAnchorSource {
  id: number
  entryDate: string
  /** 正 = 科目の残高が増える方向 */
  amount: number
  externalBalanceAfter: number | null
  /** 取込時のCSV上の行の順番。既存データはnullでid順で代用する */
  rowOrder: number | null
  /** 取込ごとのまとまり(imported_at)。並び順の判定は取込単位で行う */
  importedAt: string
}

/**
 * 取り込んだ明細から基準点を導く純粋関数(計画Issue #205・#374、docs/domain/reconciliation.md 1.5)。
 * 日ごとに全取込の行を集め、行の並びには依存せずに、その日の終わりの残高(基準点)を決める。
 * 1. 前の基準点(直前の日の基準点)が分かる日: 同日の行のうち「残高 = 前の基準点の残高 + その日の金額の合計」を
 *    満たす行の残高を基準点にする(一致が複数でも残高は同じ)。
 * 2. 前の基準点がない日、または1で一致しない日: 同日の行から「残高(末尾) − 合計 = 残高(先頭) − 金額(先頭)」を
 *    満たす(末尾, 先頭)の組を探し、前日末(先頭の残高 − 金額)が1種類に決まれば日末を基準点にする。前日末の基準点も
 *    作るのは、前の基準点がない日だけ。複数の値が出るときは前日末を作らず、日末は取込内の行順
 *    (toChronological)の最後の行の残高にする。
 *    組がなければ(途中の行の欠落など)、その日の基準点は作らない。
 * 同じ日の基準点が重なる場合は、後ろに置いたもの(日末の残高)が優先される。
 */
export function resolveStatementAnchors(sources: readonly StatementAnchorSource[]): BalanceAnchor[] {
  const byDate = new Map<string, StatementAnchorSource[]>()
  for (const source of sources) {
    if (source.externalBalanceAfter === null) continue
    const rows = byDate.get(source.entryDate) ?? []
    rows.push(source)
    byDate.set(source.entryDate, rows)
  }

  const startAnchors: BalanceAnchor[] = []
  const rowAnchors: BalanceAnchor[] = []
  let previousEnd: number | null = null
  for (const date of [...byDate.keys()].sort()) {
    const rows = byDate.get(date)!
    const total = rows.reduce((sum, row) => sum + row.amount, 0)

    if (previousEnd !== null && rows.some((row) => row.externalBalanceAfter! === previousEnd! + total)) {
      previousEnd = previousEnd + total
      rowAnchors.push({ date, balance: previousEnd })
      continue
    }

    const starts = new Set<number>()
    for (const tail of rows) {
      for (const head of rows) {
        if (tail.externalBalanceAfter! - total === head.externalBalanceAfter! - head.amount) {
          starts.add(head.externalBalanceAfter! - head.amount)
        }
      }
    }
    if (starts.size === 0) {
      // 途中の行の欠落などで日内の残高がつながらない日は、誤った調整を入れないよう基準点を作らない
      previousEnd = null
      continue
    }
    if (starts.size === 1) {
      const [start] = starts
      // 前日末は、前の基準点がないときだけ作る。分かっているのに合わないのは、間の明細の欠落かもしれず、
      // それが同日の先頭の行だと前日末が誤る(計画Issue #374の不具合そのもの)ため、日末だけ基準点にする
      if (previousEnd === null) startAnchors.push({ date: previousDay(date), balance: start })
      previousEnd = start + total
    } else {
      previousEnd = lastBalanceByImportOrder(rows)
    }
    rowAnchors.push({ date, balance: previousEnd })
  }
  return [...startAnchors, ...rowAnchors]
}

/** 前日末が決まらない日の日末: 最後に取り込んだ取込の、その日の行を行順で並べた最後の残高 */
function lastBalanceByImportOrder(rows: readonly StatementAnchorSource[]): number {
  const latestImport = rows.map((row) => row.importedAt).sort().at(-1)!
  const chronological = toChronological(rows.filter((row) => row.importedAt === latestImport))
  return chronological[chronological.length - 1].externalBalanceAfter!
}

function toChronological(batch: readonly StatementAnchorSource[]): StatementAnchorSource[] {
  const ordered = [...batch].sort((a, b) => (a.rowOrder ?? a.id) - (b.rowOrder ?? b.id) || a.id - b.id)
  if (ordered.length < 2) return ordered
  const ascending = ordered.every(
    (source, index) =>
      index === 0 || source.externalBalanceAfter! === ordered[index - 1].externalBalanceAfter! + source.amount,
  )
  if (ascending) return ordered
  const reversed = [...ordered].reverse()
  const descending = reversed.every(
    (source, index) =>
      index === 0 || source.externalBalanceAfter! === reversed[index - 1].externalBalanceAfter! + source.amount,
  )
  // どちらでも整合しない(欠落など)ときは、日付が昇順になるほうを採る
  if (descending) return reversed
  return ordered[0].entryDate <= ordered[ordered.length - 1].entryDate ? ordered : reversed
}

function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
