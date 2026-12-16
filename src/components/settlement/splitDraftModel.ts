import type { ExpenseSplitDraft, ExpenseSplitDraftOrigin } from '../../domain/expense-splitting/ExpenseSplitDraft'

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * 下書きの保存日時(SQLiteの datetime('now') はUTC。'YYYY-MM-DD HH:MM:SS')を、利用者の現地時間の「MM/DD HH:mm」にする。
 * 読み取れない文字列は、そのまま返す。
 */
export function formatDraftSavedAt(utcText: string): string {
  const date = new Date(`${utcText.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime())) return utcText
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 下書きの種類の表示。手動の保存は「一時保存」、履歴タブの取り消しからは「取り消し」 */
export function draftOriginLabel(origin: ExpenseSplitDraftOrigin): string {
  return origin === 'manual' ? '一時保存' : '取り消し'
}

export interface DraftRow {
  id: number
  origin: ExpenseSplitDraftOrigin
  savedAt: string
  caseName: string
  memo: string
  lineCount: number
  partnerLabel: string
  totalAmount: number
}

/** 下書き一覧の1行分。案件・摘要・分担・合計は、保存時の要約(summary)をそのまま出す(再開時に現在の値で再計算する) */
export function draftRowOf(draft: ExpenseSplitDraft): DraftRow {
  const { summary } = draft.snapshot
  return {
    id: draft.id,
    origin: draft.origin,
    savedAt: formatDraftSavedAt(draft.updatedAt),
    caseName: summary.caseName === '' ? '-' : summary.caseName,
    memo: summary.memo === '' ? '(摘要なし)' : summary.memo,
    lineCount: draft.snapshot.sourceLineIds.length,
    partnerLabel: summary.partnerLabel,
    totalAmount: summary.totalAmount,
  }
}
