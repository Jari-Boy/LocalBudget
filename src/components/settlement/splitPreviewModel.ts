import type { Account } from '../../domain/account/Account'
import type { JournalLineInput } from '../../domain/journal/JournalEntry'
import { pairLinesBySide } from '../journal-entry/journalLineTableModel'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from '../expense-splitting/expenseSplittingFormParticipant'
import { buildNettedSplitLines } from '../expense-splitting/buildNettedSplitLines'
import { planLineExpenseSplit, type SelectedSplitLine } from '../expense-splitting/planLineExpenseSplit'

/**
 * 割勘仕訳のプレビュー(計画Issue #271)の組み立て。割勘タブで、いま選んでいる行と分担から作られる仕訳を、
 * 記録する前に確認できるようにする。仕訳の組み立ては記録のときと同じ(planLineExpenseSplit・
 * buildNettedSplitLines。計画Issue #356で相殺後の1件分にした)。読み取り専用で、金額は直接編集できない。DB・DOM非依存。
 */

export interface SplitPreviewLine {
  accountName: string
  memberName: string
  /** 取引先(世帯外の相手)または精算バッチの名前。無ければ空文字 */
  partner: string
  /** 元の行から引き継いだプロジェクトの名前。無ければ空文字(立替金・未払金の行は空) */
  project: string
  amount: number
}

export interface SplitPreviewRow {
  debit: SplitPreviewLine | null
  credit: SplitPreviewLine | null
}

export interface SplitPreview {
  rows: SplitPreviewRow[]
  debitTotal: number
  creditTotal: number
  /** 互いの立替が打ち消し合い、記録する行が残らない(このまま「割勘を記録」してもエラーになる) */
  nothingToRecord: boolean
}

/**
 * 割勘仕訳1件分のプレビュー。分担相手が複数でも、記録のときと同じく1件の仕訳として、相殺してネットした行だけを返す
 * (計画Issue #356。buildNettedSplitLines を記録と共有するので、画面で見た行がそのまま記録される)。計算できない入力はnull。
 */
export function buildSplitPreview(params: {
  selectedLines: readonly SelectedSplitLine[]
  accounts: readonly Account[]
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  today: string
  /** 立替者と相手から、使う精算バッチの名前を出す(計画Issue #340。新規なら「案件 | 世帯メンバー × 相手」、既存を選んでいればその名前) */
  batchName: (payerMemberId: number, partner: { kind: 'householdMember' | 'counterparty'; id: number }) => string
  accountName: (accountId: number) => string
  memberName: (memberId: number) => string
  counterpartyName: (counterpartyId: number) => string
  projectName: (projectId: number) => string
}): SplitPreview | null {
  const { selectedLines, accounts } = params
  const plan = planLineExpenseSplit({
    selectedLines,
    accounts,
    participants: params.participants,
    allocationMode: params.allocationMode,
  })
  if (!plan.ok) return null

  const advanceAssetAccountId = accounts.find((a) => a.category === 'asset' && a.isSystemManaged)?.id
  const advanceLiabilityAccountId = accounts.find((a) => a.category === 'liability' && a.isSystemManaged)?.id ?? null
  if (advanceAssetAccountId === undefined) return null

  const netted = buildNettedSplitLines({
    selectedLines,
    recipients: plan.recipients,
    advanceAssetAccountId,
    advanceLiabilityAccountId,
    entryDate: params.today,
  })

  /** 精算バッチの行の「相手」の欄には、組ごとに分かれるバッチの名前(計画Issue #340)を出す。行の仮のidから組を引く */
  const view = (l: JournalLineInput): SplitPreviewLine => {
    const pair = l.settlementBatchId == null ? undefined : netted.pairs.get(l.settlementBatchId)
    return {
      accountName: params.accountName(l.accountId),
      memberName: params.memberName(l.householdMemberId),
      partner:
        l.counterpartyId != null
          ? params.counterpartyName(l.counterpartyId)
          : pair !== undefined
            ? params.batchName(pair.payerMemberId, pair.partner)
            : '',
      project: l.projectId == null ? '' : params.projectName(l.projectId),
      amount: l.amount,
    }
  }
  const total = (side: 'debit' | 'credit') => netted.lines.filter((l) => l.side === side).reduce((sum, l) => sum + l.amount, 0)
  // 借方を左・貸方を右に、上から順に並べる(相殺後は、借方と貸方の行が1対1に対応するとは限らない)
  const rows: SplitPreviewRow[] =
    netted.lines.length === 0
      ? []
      : pairLinesBySide(netted.lines).map((pair) => ({ debit: pair.debit && view(pair.debit), credit: pair.credit && view(pair.credit) }))
  return { rows, debitTotal: total('debit'), creditTotal: total('credit'), nothingToRecord: netted.lines.length === 0 }
}
