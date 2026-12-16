import type { AccountCategory } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'

/** 取込した明細の、いまの仕訳との比べ方の結果(計画Issue #417) */
export type EvidenceLineStatus = 'unchanged' | 'edited' | 'deleted'

export interface EvidenceCounterLine {
  accountId: number
  amount: number
}

export interface EvidenceLineJudgement {
  status: EvidenceLineStatus
  /** いまの仕訳の、取込先の科目以外の行(相手科目)。金額つき。仕訳が無ければ空 */
  counterLines: EvidenceCounterLine[]
  /** 相手科目が複数の行に分かれているか */
  isSplit: boolean
}

/** 判定に使う仕訳の最小の形(日付と、行の科目・貸借・金額) */
export interface JudgeableEntry {
  entryDate: string
  lines: readonly Pick<JournalEntry['lines'][number], 'accountId' | 'side' | 'amount'>[]
}

export interface JudgeEvidenceLineParams {
  /** 取込時の日付と金額(取込先の科目の残高が増える向きを正とする符号付き) */
  line: { entryDate: string; amount: number }
  /** 取込で作った仕訳のいまの姿。削除・置き換えで無ければnull */
  entry: JudgeableEntry | null
  targetAccountId: number
  targetAccountCategory: AccountCategory
}

/**
 * 取込した明細(証憑の行)を、いまの仕訳と比べて判定する(docs/domain/statement-import.md 1.10)。
 * 証憑そのものは書き換わらず、これは「いまの仕訳が取込時と違うか」を知らせるだけである。
 * 判定は、取込先の科目の行の日付と金額だけで行う。相手科目・摘要・コメントの編集は「編集」とみなさない。
 * 取込先の科目が同じ仕訳に複数行あるときは、増える向きの金額を合算して比べる。
 */
export function judgeEvidenceLine(params: JudgeEvidenceLineParams): EvidenceLineJudgement {
  const { line, entry, targetAccountId, targetAccountCategory } = params
  if (entry === null) return { status: 'deleted', counterLines: [], isSplit: false }

  // 資産・費用は借方が増える向き、負債・純資産・収益は貸方が増える向き(buildConfirmedJournalEntryInputと同じ)
  const increasesOnDebit = targetAccountCategory === 'asset' || targetAccountCategory === 'expense'
  const targetLines = entry.lines.filter((l) => l.accountId === targetAccountId)
  const currentAmount = targetLines.reduce((sum, l) => {
    const increases = increasesOnDebit ? l.side === 'debit' : l.side === 'credit'
    return sum + (increases ? l.amount : -l.amount)
  }, 0)
  const counterLines = entry.lines
    .filter((l) => l.accountId !== targetAccountId)
    .map((l) => ({ accountId: l.accountId, amount: l.amount }))

  const unchanged = targetLines.length > 0 && entry.entryDate === line.entryDate && currentAmount === line.amount
  return { status: unchanged ? 'unchanged' : 'edited', counterLines, isSplit: counterLines.length > 1 }
}
