import type { JournalEditorLine } from './JournalEntryEditor'

/**
 * 仕訳の行エディタの編集履歴(計画Issue #397)。行(借方・貸方の明細)の追加・削除・貼り付け・科目の変更・金額の入力などを、
 * 変更の前の行の写し(スナップショット)で積む。アプリ全体のDBの操作履歴(取消)とは別物で、1つの入力画面の中の巻き戻しだけを扱う。
 * DB・DOM非依存の純粋関数。
 */
export interface LineHistory {
  /** 古い順。末尾が直前の変更の前の行 */
  readonly past: readonly (readonly JournalEditorLine[])[]
  /** 元に戻したぶん。末尾が次にやり直す行 */
  readonly future: readonly (readonly JournalEditorLine[])[]
  /** 直前の変更の種類。同じ種類の変更が続くあいだは、1操作にまとめる。null ならまとめない */
  readonly coalesceKind: string | null
}

export const emptyLineHistory: LineHistory = { past: [], future: [], coalesceKind: null }

/** 履歴に残す操作の件数の上限。超えたら古いものから捨てる */
export const LINE_HISTORY_LIMIT = 100

/**
 * 変更を記録する。before は変更の前の行。kind が直前の変更と同じ(null でない)ときは、前の操作にまとめて積まない
 * (金額の連続入力を1操作にする)。新しい変更をすると、やり直しは消える。
 */
export function recordChange(history: LineHistory, before: readonly JournalEditorLine[], kind: string | null): LineHistory {
  const coalesce = kind !== null && history.coalesceKind === kind && history.past.length > 0
  const past = coalesce ? history.past : [...history.past, before].slice(-LINE_HISTORY_LIMIT)
  return { past, future: [], coalesceKind: kind }
}

/** まとめる区切りを外す(別の欄へ移った・別の操作をしたとき)。次の変更は新しい操作になる */
export function breakCoalescing(history: LineHistory): LineHistory {
  return history.coalesceKind === null ? history : { ...history, coalesceKind: null }
}

/** 元に戻す。履歴がなければ null。current は今の行(やり直しのために積む) */
export function undoLines(
  history: LineHistory,
  current: readonly JournalEditorLine[],
): { history: LineHistory; lines: readonly JournalEditorLine[] } | null {
  const previous = history.past[history.past.length - 1]
  if (previous === undefined) return null
  return {
    lines: previous,
    history: { past: history.past.slice(0, -1), future: [...history.future, current], coalesceKind: null },
  }
}

/** やり直す。やり直しがなければ null */
export function redoLines(
  history: LineHistory,
  current: readonly JournalEditorLine[],
): { history: LineHistory; lines: readonly JournalEditorLine[] } | null {
  const next = history.future[history.future.length - 1]
  if (next === undefined) return null
  return {
    lines: next,
    history: { past: [...history.past, current], future: history.future.slice(0, -1), coalesceKind: null },
  }
}
