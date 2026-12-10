import type { Account } from '../account/Account'
import type { JournalLine } from '../journal/JournalEntry'
import type { SettlementBatch } from './SettlementBatch'
import { isSettlementBatchBalanceZero } from './isSettlementBatchBalanceZero'

/** 精算の方向。立替金(資産)を減らす'advance'と、未払金(負債)を減らす'payable' */
export type SettlementDirection = 'advance' | 'payable'

export interface SettlementDirectionBreakdown {
  /** 明細行の世帯メンバー。世帯外の相手(取引先)のバッチの行などメンバーが無い行はnull */
  householdMemberId: number | null
  balance: number
}

export interface SettlementDirectionSummary {
  direction: SettlementDirection
  accountId: number
  /** そのバッチに、この科目のタグ付き明細が1行以上あるか */
  hasLines: boolean
  /** 科目の増加側を正とした残高。もう一方の科目とは合算も相殺もしない */
  balance: number
  breakdown: SettlementDirectionBreakdown[]
}

/**
 * 同じ世帯メンバーの立替金と未払金を打ち消す1件(計画Issue #362)。同じバッチの同じ世帯メンバーが立替金と未払金の両方に
 * 同じ向きの残高を持つとき、小さいほうの金額を両方から差し引く。集計(SettlementBatchSummary)は差し引いたあとの純額で、
 * 実際の仕訳は「精算完了」のクローズのときに作る(buildSettlementOffsetEntries)。
 */
export interface SettlementOffset {
  householdMemberId: number
  /** 打ち消す金額(正の値) */
  amount: number
  /** 立替金も未払金も負の残高(返金・値引きの割勘)を打ち消すか。trueなら立替金を借方・未払金を貸方にする */
  negative: boolean
}

export interface SettlementBatchSummary {
  batch: SettlementBatch
  /** システム管理の立替金科目が無ければnull */
  advance: SettlementDirectionSummary | null
  /** システム管理の未払金科目が無ければnull */
  payable: SettlementDirectionSummary | null
  /** 立替金・未払金のどちらかにタグ付き明細が1行以上あるか */
  hasLines: boolean
  /**
   * 明細が1行以上あり、(科目, 世帯メンバー)の組ごとの残高がすべて0。明細の無い方向は見ない。
   * 同じ世帯メンバーの立替金と未払金は純額で見る(計画Issue #362)
   */
  isSettled: boolean
  /** 同じ世帯メンバーの立替金と未払金を打ち消す内容(世帯メンバーIDの小さい順)。advance・payableの残高は、これを差し引いた純額 */
  offsets: SettlementOffset[]
}

function summarizeDirection(
  direction: SettlementDirection,
  account: Account | undefined,
  batchId: number,
  lines: readonly JournalLine[],
): SettlementDirectionSummary | null {
  if (account === undefined) return null
  const increasingSide = direction === 'advance' ? 'debit' : 'credit'
  const accountLines = lines.filter((l) => l.settlementBatchId === batchId && l.accountId === account.id)

  const byMember = new Map<number | null, number>()
  for (const l of accountLines) {
    const signed = l.side === increasingSide ? l.amount : -l.amount
    byMember.set(l.householdMemberId, (byMember.get(l.householdMemberId) ?? 0) + signed)
  }
  const breakdown = Array.from(byMember, ([householdMemberId, balance]) => ({ householdMemberId, balance }))

  return {
    direction,
    accountId: account.id,
    hasLines: accountLines.length > 0,
    balance: breakdown.reduce((total, item) => total + item.balance, 0),
    breakdown,
  }
}

/**
 * 同じ世帯メンバーの立替金と未払金に、同じ向き(ともに正、またはともに負)の残高があれば、絶対値の小さいほうを両方から差し引く
 * (計画Issue #362)。世帯メンバーが違えば(夫の未収金と妻の未払金など、同じ貸し借りを両側から見たもの)差し引かない。
 */
function netPerMember(
  advance: SettlementDirectionSummary | null,
  payable: SettlementDirectionSummary | null,
): { advance: SettlementDirectionSummary | null; payable: SettlementDirectionSummary | null; offsets: SettlementOffset[] } {
  if (advance === null || payable === null) return { advance, payable, offsets: [] }
  const offsets: SettlementOffset[] = []
  const reduce = new Map<number, number>()
  for (const a of advance.breakdown) {
    if (a.householdMemberId === null || a.balance === 0) continue
    const p = payable.breakdown.find((item) => item.householdMemberId === a.householdMemberId)
    if (p === undefined || p.balance === 0 || Math.sign(a.balance) !== Math.sign(p.balance)) continue
    const amount = Math.min(Math.abs(a.balance), Math.abs(p.balance))
    offsets.push({ householdMemberId: a.householdMemberId, amount, negative: a.balance < 0 })
    reduce.set(a.householdMemberId, a.balance < 0 ? -amount : amount)
  }
  if (offsets.length === 0) return { advance, payable, offsets }

  const apply = (d: SettlementDirectionSummary): SettlementDirectionSummary => {
    const breakdown = d.breakdown.map((item) =>
      item.householdMemberId !== null && reduce.has(item.householdMemberId)
        ? { ...item, balance: item.balance - reduce.get(item.householdMemberId)! }
        : item,
    )
    return { ...d, breakdown, balance: breakdown.reduce((total, item) => total + item.balance, 0) }
  }
  offsets.sort((x, y) => x.householdMemberId - y.householdMemberId)
  return { advance: apply(advance), payable: apply(payable), offsets }
}

/**
 * 精算画面の精算バッチ一覧・方向カードに出す集計(docs/domain/settlement.md 1.9、計画Issue #153)。
 * 同じバッチの立替金(資産)と未払金(負債)の残高を別々に求める。世帯メンバーが違えば相殺しないが、同じ世帯メンバーの
 * 立替金と未払金は純額にする(計画Issue #362。netPerMember。相殺する内容はoffsetsで返す)。
 * 精算済みは「バッチの残高が0かどうか」だけで判定する(純額が0。立替金・未払金以外の資産・負債の行は総額で見る)ため、
 * 仕訳を削除して残高が0でなくなれば未精算に戻る。DB非依存の純粋関数。
 */
export function summarizeSettlementBatch(
  batch: SettlementBatch,
  lines: readonly JournalLine[],
  accounts: readonly Account[],
): SettlementBatchSummary {
  const advanceAccount = accounts.find((a) => a.category === 'asset' && a.isSystemManaged)
  const payableAccount = accounts.find((a) => a.category === 'liability' && a.isSystemManaged)
  const { advance, payable, offsets } = netPerMember(
    summarizeDirection('advance', advanceAccount, batch.id, lines),
    summarizeDirection('payable', payableAccount, batch.id, lines),
  )
  const hasLines = (advance?.hasLines ?? false) || (payable?.hasLines ?? false)

  let isSettled = isSettlementBatchBalanceZero(batch, lines, accounts)
  if (!isSettled && offsets.length > 0 && hasLines) {
    // 総額では残っていても、純額がすべて0なら精算済み。立替金・未払金以外の資産・負債の行(旧データ)は総額で見る
    const netZero = [advance, payable].every((d) => d === null || d.breakdown.every((item) => item.balance === 0))
    const settlementIds = new Set([advance?.accountId, payable?.accountId])
    const others = lines.filter((l) => l.settlementBatchId === batch.id && !settlementIds.has(l.accountId))
    const othersSettled = !others.some((l) => {
      const category = accounts.find((a) => a.id === l.accountId)?.category
      return category === 'asset' || category === 'liability'
    }) || isSettlementBatchBalanceZero(batch, others, accounts)
    isSettled = netZero && othersSettled
  }

  return { batch, advance, payable, hasLines, isSettled, offsets }
}
