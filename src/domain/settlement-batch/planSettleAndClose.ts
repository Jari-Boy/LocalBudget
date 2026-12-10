import { resolveSettlementAdjustment } from '../settlement/resolveSettlementAdjustment'
import type { SettlementBatchSummary, SettlementDirection, SettlementDirectionSummary } from './summarizeSettlementBatch'

/** クローズで、残高を損益へ振り替える1件。確認ダイアログの1行と、作られる振替仕訳の1件に対応する */
export interface CloseTransfer {
  direction: SettlementDirection
  householdMemberId: number
  /** 振り替える金額(正の値) */
  amount: number
  /** 雑収入('gain')か雑損失('loss')か */
  destination: 'gain' | 'loss'
}

/** 選んだ行を紐づけて精算する方向と対象者、選んだ合計 − 残高 */
export interface SettledPart {
  direction: SettlementDirection
  householdMemberId: number
  diff: number
}

const baseCategoryOf = (direction: SettlementDirection) => (direction === 'advance' ? 'asset' : 'liability')

function withBalances(direction: SettlementDirectionSummary | null, zeroMemberId: number | null): SettlementDirectionSummary | null {
  if (direction === null) return null
  const breakdown = direction.breakdown.map((item) =>
    item.householdMemberId === zeroMemberId ? { ...item, balance: 0 } : item,
  )
  return { ...direction, breakdown, balance: breakdown.reduce((total, item) => total + item.balance, 0) }
}

/**
 * 選んだ行を紐づけて精算したあとの集計(計画Issue #359)。精算した方向の対象者の残高だけを0にし、
 * もう一方の方向・ほかの世帯メンバーの残高は変えない。「精算完了」は、行の紐づけとクローズを続けて行うため、
 * 紐づけ後の再読み込みを待たずに、クローズで振り替える残りの残高を求めるのに使う。元の集計は書き換えない。DB非依存の純粋関数。
 */
export function summaryAfterSettling(
  summary: SettlementBatchSummary,
  direction: SettlementDirection,
  householdMemberId: number,
): SettlementBatchSummary {
  const advance = withBalances(summary.advance, direction === 'advance' ? householdMemberId : null)
  const payable = withBalances(summary.payable, direction === 'payable' ? householdMemberId : null)
  const allZero = [advance, payable].every((d) => d === null || !d.hasLines || d.breakdown.every((item) => item.balance === 0))
  return { ...summary, advance, payable, isSettled: summary.hasLines && allZero }
}

/**
 * 「精算完了」で損益へ振り替える内容(計画Issue #359)。確認ダイアログに出す内容で、実際に作る仕訳と同じ規則で求める
 * (buildSettlementCloseEntries・tagCandidatesToBatch の差額計上と同じ、resolveSettlementAdjustment による振り分け)。
 * 未収金の放棄は雑損失、未払金の免除は雑収入。残高が負(相手へ返す側)のときは向きが逆になる。
 * 選んだ行が無ければ(settled を渡さない)、残っている残高を方向・世帯メンバーごとに丸ごと振り替える。方向どうしは相殺しない。
 * 行を選んでいれば(settled を渡す)、その方向の差額(選んだ合計と残高の差)を先頭に出し、残りの残高をそのあとに足す。
 * 並びは未収金→未払金の順。DB非依存の純粋関数。
 */
export function listCloseTransfers(summary: SettlementBatchSummary, settled?: SettledPart): CloseTransfer[] {
  const transfers: CloseTransfer[] = []
  let rest = summary

  if (settled !== undefined) {
    const directionSummary = settled.direction === 'advance' ? summary.advance : summary.payable
    const balance = directionSummary?.breakdown.find((b) => b.householdMemberId === settled.householdMemberId)?.balance ?? 0
    if (settled.diff !== 0) {
      const base = baseCategoryOf(settled.direction)
      const category = balance < 0 ? (base === 'asset' ? 'liability' : 'asset') : base
      const adjustment = resolveSettlementAdjustment(settled.diff, category)
      transfers.push({
        direction: settled.direction,
        householdMemberId: settled.householdMemberId,
        amount: adjustment.amount,
        destination: adjustment.isGain ? 'gain' : 'loss',
      })
    }
    rest = summaryAfterSettling(summary, settled.direction, settled.householdMemberId)
  }

  for (const direction of ['advance', 'payable'] as const) {
    const directionSummary = rest[direction]
    if (directionSummary === null) continue
    for (const { householdMemberId, balance } of directionSummary.breakdown) {
      if (householdMemberId === null || balance === 0) continue
      const base = baseCategoryOf(direction)
      const category = balance < 0 ? (base === 'asset' ? 'liability' : 'asset') : base
      const adjustment = resolveSettlementAdjustment(-Math.abs(balance), category)
      transfers.push({ direction, householdMemberId, amount: adjustment.amount, destination: adjustment.isGain ? 'gain' : 'loss' })
    }
  }

  return transfers
}
