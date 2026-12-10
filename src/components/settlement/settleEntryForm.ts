import type { CreateJournalEntryInput, JournalLineSide } from '../../domain/journal/JournalEntry'
import type { LineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { hasNonPositiveAmountInput, toJournalLineInput } from '../journal-entry/journalEntryFormLine'
import { describeIncompleteReason, findIncompleteReason, summarizeBalance } from '../journal-entry/journalScreenModel'
import type { JournalEditorLine, JournalEditorValue } from '../journal-entry/JournalEntryEditor'

/** 精算の仕訳の起票フォームで、精算バッチの行(科目・精算バッチ・世帯メンバーを固定する行)のkey */
export const SETTLEMENT_LINE_KEY = 1
const COUNTER_LINE_KEY = 2

export interface SettleEntrySeed {
  entryDate: string
  memo: string
  /** 起票者。相手科目の行の世帯メンバーの既定値になる */
  bookkeeperId: number | null
  /** 残高の科目(未収金・未払金)のid */
  settlementAccountId: number
  /** 精算バッチの行を置く側。未収金を減らす向きは貸方、未払金を減らす向きは借方(残高が負のときは逆) */
  settlementSide: JournalLineSide
  batchId: number
  /** 精算の相手の世帯メンバー(精算バッチの行の世帯メンバー。科目に既定のメンバーがあればそちらが優先される) */
  targetMemberId: number
  /** 精算する残高(絶対値)。両方の行の金額の初期値になる */
  amount: number
  resolveLineHouseholdMemberId: LineHouseholdMemberResolver
}

/**
 * 精算の仕訳の起票フォームの初期値(計画Issue #341)。精算バッチの行(残高の科目・精算バッチ・相手の世帯メンバー・残高の金額)と、
 * 反対の側の相手科目の行(科目は未選択・金額は残高・世帯メンバーは起票者)の2行を持つ。通常の新規仕訳と同じ入力欄で編集し、
 * 行の追加・相手科目側の編集ができる。精算バッチの行は、金額以外を固定して扱う(固定は呼び出し側の表示と、buildSettleEntryInputが担う)。
 */
export function buildSettleEntryInitialValue(seed: SettleEntrySeed): JournalEditorValue {
  const amountInput = String(seed.amount)
  const counterSide: JournalLineSide = seed.settlementSide === 'credit' ? 'debit' : 'credit'
  const lines: JournalEditorLine[] = [
    {
      key: SETTLEMENT_LINE_KEY,
      line: {
        accountId: seed.settlementAccountId,
        side: seed.settlementSide,
        amountInput,
        projectId: null,
        householdMemberId: seed.resolveLineHouseholdMemberId(seed.settlementAccountId, seed.targetMemberId),
        counterpartyId: null,
        settlementBatchId: seed.batchId,
      },
    },
    {
      key: COUNTER_LINE_KEY,
      line: {
        accountId: null,
        side: counterSide,
        amountInput,
        projectId: null,
        householdMemberId: seed.bookkeeperId,
        counterpartyId: null,
      },
    },
  ]
  return { entryDate: seed.entryDate, memo: seed.memo, comment: '', householdMemberId: seed.bookkeeperId, lines }
}

export type SettleEntryBuildResult = { ok: true; input: CreateJournalEntryInput } | { ok: false; error: string }

export interface SettleEntryBuildParams {
  settlementAccountId: number
  batchId: number
  targetMemberId: number
  resolveLineHouseholdMemberId: LineHouseholdMemberResolver
}

/**
 * 起票フォームの入力内容から、仕訳の保存用の入力を組み立てる。精算バッチの行は、画面で固定していても念のため、
 * 科目・精算バッチ・世帯メンバーを固定値に戻す(金額・プロジェクトは入力のまま)。
 * 未入力・貸借不一致は、通常の新規仕訳の保存と同じ判定と文言で、エラーとして返す。
 */
export function buildSettleEntryInput(value: JournalEditorValue, params: SettleEntryBuildParams): SettleEntryBuildResult {
  const lines = value.lines.map(({ key, line }) =>
    key === SETTLEMENT_LINE_KEY
      ? {
          ...line,
          accountId: params.settlementAccountId,
          settlementBatchId: params.batchId,
          householdMemberId: params.resolveLineHouseholdMemberId(params.settlementAccountId, params.targetMemberId),
        }
      : line,
  )
  if (value.householdMemberId === null) return { ok: false, error: '起票者を選んでください' }
  if (lines.some(hasNonPositiveAmountInput)) return { ok: false, error: '金額には1以上の整数を入力してください。' }
  const reason = findIncompleteReason(lines)
  if (reason !== null) {
    const difference = summarizeBalance(lines).difference
    return {
      ok: false,
      error: reason === 'unbalanced' ? `${describeIncompleteReason(reason)}(差額 ${formatCurrency(difference, 'JPY')})` : describeIncompleteReason(reason),
    }
  }
  return {
    ok: true,
    input: {
      entryDate: value.entryDate,
      memo: value.memo === '' ? null : value.memo,
      comment: value.comment === '' ? null : value.comment,
      householdMemberId: value.householdMemberId,
      lines: lines.map(toJournalLineInput).filter((l) => l !== null),
    },
  }
}
