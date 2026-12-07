import type { Account } from '../../domain/account/Account'
import type { JournalLineInput } from '../../domain/journal/JournalEntry'
import { buildLineExpenseSplittingJournalEntryInput } from '../../domain/expense-splitting/buildLineExpenseSplittingJournalEntryInput'
import { pairLinesBySide } from '../journal-entry/journalLineTableModel'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from '../expense-splitting/expenseSplittingFormParticipant'
import { planLineExpenseSplit, type SelectedSplitLine } from '../expense-splitting/planLineExpenseSplit'

/**
 * 割勘仕訳のプレビュー(計画Issue #271)の組み立て。割勘タブで、いま選んでいる行と分担から作られる仕訳を、
 * 記録する前に確認できるようにする。仕訳の組み立ては記録のときと同じ(planLineExpenseSplit・
 * buildLineExpenseSplittingJournalEntryInput)。読み取り専用で、金額は直接編集できない。DB・DOM非依存。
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
  /** 分担相手の行のkey */
  rowKey: number
  partnerName: string
  rows: SplitPreviewRow[]
  debitTotal: number
  creditTotal: number
}

export function buildSplitPreviews(params: {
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
}): SplitPreview[] {
  const { selectedLines, accounts } = params
  const plan = planLineExpenseSplit({
    selectedLines,
    accounts,
    participants: params.participants,
    allocationMode: params.allocationMode,
  })
  if (!plan.ok) return []

  const advanceAssetAccountId = accounts.find((a) => a.category === 'asset' && a.isSystemManaged)?.id
  const advanceLiabilityAccountId = accounts.find((a) => a.category === 'liability' && a.isSystemManaged)?.id ?? null
  if (advanceAssetAccountId === undefined) return []

  /** 精算バッチの行の「相手」の欄には、組ごとに分かれるバッチの名前(計画Issue #340)を出す。lineは行から使うバッチの名前を引く */
  const makeView = (batchNameOf: (l: JournalLineInput) => string) => (l: JournalLineInput): SplitPreviewLine => ({
    accountName: params.accountName(l.accountId),
    memberName: params.memberName(l.householdMemberId),
    partner:
      l.counterpartyId != null
        ? params.counterpartyName(l.counterpartyId)
        : l.settlementBatchId != null
          ? batchNameOf(l)
          : '',
    project: l.projectId == null ? '' : params.projectName(l.projectId),
    amount: l.amount,
  })

  return plan.recipients.flatMap(({ row, signedShares }) => {
    if (row.targetId === null) return []
    const partner = { kind: row.kind, id: row.targetId }
    const payers = [...new Set(selectedLines.flatMap(({ entry }, i) => (signedShares[i] === 0 ? [] : [entry.householdMemberId])))]
    // 立替金(資産)の行は立替者の行、未払金(負債)の行は相手の行。立替者が1人ならその人、複数なら先頭の立替者のバッチ名を出す
    const view = makeView((l) =>
      params.batchName(l.accountId === advanceAssetAccountId ? l.householdMemberId : (payers[0] ?? l.householdMemberId), partner),
    )
    const nonZero = selectedLines.filter((_, i) => signedShares[i] !== 0)
    const input = buildLineExpenseSplittingJournalEntryInput({
      advanceAssetAccountId,
      advanceLiabilityAccountId,
      settlementBatchId: 0,
      entryDate: params.today,
      memo: null,
      recipient:
        row.kind === 'householdMember'
          ? { kind: 'householdMember', toMemberId: row.targetId }
          : { kind: 'counterparty', counterpartyId: row.targetId },
      shares: selectedLines.map(({ entry, line }, i) => ({
        sourceLineId: line.id,
        accountId: line.accountId,
        projectId: line.projectId,
        counterpartyId: line.counterpartyId,
        signedAmount: signedShares[i],
        payerMemberId: entry.householdMemberId,
      })),
    })

    const profitLoss = input.lines.filter((l) => l.settlementBatchId == null)
    const advance = input.lines.filter((l) => l.settlementBatchId != null)
    const rows: SplitPreviewRow[] = []

    // 付け替えの行。世帯メンバーへは借方・貸方の2行1組、世帯外の相手へは1行ずつ
    if (row.kind === 'householdMember') {
      for (let i = 0; i < nonZero.length; i++) {
        const pair = pairLinesBySide(profitLoss.slice(i * 2, i * 2 + 2))[0]
        rows.push({ debit: pair.debit && view(pair.debit), credit: pair.credit && view(pair.credit) })
      }
    } else {
      profitLoss.forEach((l) => {
        rows.push({ debit: l.side === 'debit' ? view(l) : null, credit: l.side === 'credit' ? view(l) : null })
      })
    }
    // 立替金・未払金の行(純額)。借方を左・貸方を右に並べる
    pairLinesBySide(advance).forEach((pair) => {
      rows.push({ debit: pair.debit && view(pair.debit), credit: pair.credit && view(pair.credit) })
    })

    const total = (side: 'debit' | 'credit') => input.lines.filter((l) => l.side === side).reduce((sum, l) => sum + l.amount, 0)
    return [
      {
        rowKey: row.key,
        partnerName: row.kind === 'householdMember' ? params.memberName(row.targetId) : params.counterpartyName(row.targetId),
        rows,
        debitTotal: total('debit'),
        creditTotal: total('credit'),
      },
    ]
  })
}
