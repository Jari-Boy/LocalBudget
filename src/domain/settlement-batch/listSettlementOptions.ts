import type { SettlementBatchSummary, SettlementDirection } from './summarizeSettlementBatch'

/** 精算タブの作業画面で選べる「科目(方向)×世帯メンバー」の1組と、その組の残高 */
export interface SettlementOption {
  direction: SettlementDirection
  householdMemberId: number
  /** 科目の増加側を正とした、その組の残高 */
  balance: number
}

const DIRECTIONS: readonly SettlementDirection[] = ['advance', 'payable']

/**
 * 作業画面の向きのカードに出す選択肢を求める(計画Issue #362、docs/domain/settlement.md 1.9)。
 * 残高は「科目×世帯メンバー」で持つので、残高が0でない組ごとに1つの選択肢にする(バッチの組は世帯メンバー2人までなので最大4つ)。
 * 並びは世帯メンバーごと(世帯メンバーIDの小さい順)で、同じ人の中は未収金→未払金。世帯メンバーが無い行(null)は対象者にできないので含めない。
 * 残高が残る組が無いとき(明細なし・精算済み)は、方向ごとに残高0の選択肢を1つずつ返す(世帯メンバーは、その方向の明細の人、
 * なければもう一方の方向の人、なければバッチの組の世帯メンバー)。DB非依存の純粋関数。
 */
export function listSettlementOptions(summary: SettlementBatchSummary): SettlementOption[] {
  const open: SettlementOption[] = []
  for (const direction of DIRECTIONS) {
    for (const b of summary[direction]?.breakdown ?? []) {
      if (b.householdMemberId !== null && b.balance !== 0) {
        open.push({ direction, householdMemberId: b.householdMemberId, balance: b.balance })
      }
    }
  }
  if (open.length > 0) {
    return open.sort(
      (a, b) => a.householdMemberId - b.householdMemberId || DIRECTIONS.indexOf(a.direction) - DIRECTIONS.indexOf(b.direction),
    )
  }

  const memberOf = (d: SettlementDirection) =>
    (summary[d]?.breakdown ?? []).find((b) => b.householdMemberId !== null)?.householdMemberId ?? null
  const fallback: SettlementOption[] = []
  for (const direction of DIRECTIONS) {
    if (summary[direction] === null) continue
    const other = direction === 'advance' ? 'payable' : 'advance'
    fallback.push({
      direction,
      householdMemberId: memberOf(direction) ?? memberOf(other) ?? summary.batch.householdMemberId,
      balance: 0,
    })
  }
  return fallback
}

/**
 * 画面を開いたとき(や選んだ組の残高が0になったとき)の既定の選択。従来の「未収金を先に、その方向で最初に残高があるメンバー」と同じ。
 */
export function defaultSettlementOption(options: readonly SettlementOption[]): SettlementOption | undefined {
  return options.find((o) => o.direction === 'advance') ?? options[0]
}
