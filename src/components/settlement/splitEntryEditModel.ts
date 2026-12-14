import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { SplittableLineEntry } from '../../domain/expense-splitting/listSplittableLineEntries'

/**
 * 割勘タブの「仕訳を編集」(計画Issue #378)の、画面に依存しない部分。編集で選んだ行が割勘の対象でなくなったことの検出と、
 * その通知の文面を持つ。入力欄の値の組み立て・検証は共通の entryEditModel(common/entry-edit)にある。DB・DOM非依存。
 */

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
