import type { JournalEntry, UpdateJournalEntryInput } from '../../domain/journal/JournalEntry'
import type { SplittableLineEntry } from '../../domain/expense-splitting/listSplittableLineEntries'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { fromJournalLine, hasNonPositiveAmountInput, toJournalLineInput } from '../journal-entry/journalEntryFormLine'
import { describeIncompleteReason, findIncompleteReason, summarizeBalance } from '../journal-entry/journalScreenModel'
import type { JournalEditorValue } from '../journal-entry/JournalEntryEditor'

/**
 * 割勘タブの「仕訳を編集」ダイアログの、画面に依存しない部分(計画Issue #378)。仕訳画面の詳細パネルと同じ入力欄
 * (JournalEntryEditor)に渡す値の組み立てと、保存用の入力の検証、編集の有無の判定、編集で選んだ行が割勘の対象で
 * なくなったことの検出を持つ。DB・DOM非依存。
 */

/** 既存の仕訳を、入力欄(JournalEntryEditor)の値に変換する。行のidは保ち、保存時に差分更新の対象にする */
export function buildEditorValueFromEntry(entry: JournalEntry): JournalEditorValue {
  return {
    entryDate: entry.entryDate,
    memo: entry.memo ?? '',
    comment: entry.comment ?? '',
    householdMemberId: entry.householdMemberId,
    lines: entry.lines.map((line, index) => ({ key: index + 1, line: fromJournalLine(line) })),
  }
}

export type EntryUpdateBuildResult = { ok: true; input: UpdateJournalEntryInput & { householdMemberId: number } } | { ok: false; error: string }

/**
 * 入力欄の値から、仕訳の更新用の入力を組み立てる。未入力・貸借不一致は、仕訳画面の保存と同じ判定と文言でエラーにする。
 * 摘要・コメントが空ならnull(消去)にする。行のid・精算バッチのタグは入力のまま保つ(計画Issue #144・#132)
 */
export function buildEntryUpdateInput(value: JournalEditorValue): EntryUpdateBuildResult {
  const lines = value.lines.map((l) => l.line)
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

/** 入力欄の値を比べる文字列。行の通し番号(key)は含めず、入力値だけを見る(仕訳画面の詳細パネルと同じ) */
const serialize = (value: JournalEditorValue) => JSON.stringify({ ...value, lines: value.lines.map((l) => l.line) })

/** 入力欄の値が、保存済みの値と異なる(未保存の編集がある)か */
export function isEditorValueDirty(current: JournalEditorValue, saved: JournalEditorValue): boolean {
  return serialize(current) !== serialize(saved)
}

/** 編集の結果、割勘の対象でなくなった(選べなくなった・行が消えた)選択行 */
export interface DroppedSelection {
  lineId: number
  entryId: number
  memo: string | null
}

/**
 * 編集のあと、選んでいた行(checkedIds)のうち、編集後の候補(candidatesAfter)の中で選べなくなったものを返す。
 * 科目を資産・負債に変えた行、割勘済みになった行、削除された行が該当する。黙って落とさず利用者に知らせるための材料で、
 * 仕訳の摘要は編集前の仕訳(entriesBefore)から引く。選んでいない行は対象にしない。
 */
export function findDroppedSelections(
  checkedIds: ReadonlySet<number>,
  candidatesAfter: readonly SplittableLineEntry[],
  entriesBefore: readonly JournalEntry[],
): DroppedSelection[] {
  const selectableIds = new Set(candidatesAfter.flatMap((c) => c.lines.filter((l) => l.selectable).map((l) => l.line.id)))
  const dropped: DroppedSelection[] = []
  for (const entry of entriesBefore) {
    for (const line of entry.lines) {
      if (checkedIds.has(line.id) && !selectableIds.has(line.id)) {
        dropped.push({ lineId: line.id, entryId: entry.id, memo: entry.memo })
      }
    }
  }
  return dropped
}

/** 選択から外した行を知らせる文面。外した行がなければ空文字 */
export function describeDroppedSelections(dropped: readonly DroppedSelection[]): string {
  if (dropped.length === 0) return ''
  const byEntry = new Map<number, { memo: string | null; count: number }>()
  for (const d of dropped) {
    const found = byEntry.get(d.entryId)
    if (found === undefined) byEntry.set(d.entryId, { memo: d.memo, count: 1 })
    else found.count += 1
  }
  const parts = [...byEntry.values()].map(({ memo, count }) => `「${memo === null || memo === '' ? '(摘要なし)' : memo}」の${count}行`)
  return `${parts.join('、')}は、割勘の対象ではなくなったため、選択から外しました。`
}
