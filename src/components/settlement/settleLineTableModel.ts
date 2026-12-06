import type { JournalEntry, JournalLineSide } from '../../domain/journal/JournalEntry'
import type { SettlementLine, SettlementLineEntry } from '../../domain/settlement/listSettlementLineEntries'
import { pairLinesBySide } from '../journal-entry/journalLineTableModel'

/**
 * 精算タブの候補表(明細行単位、計画Issue #342)の行の組み立て。割勘タブの候補表(splitLineTableModel)と同じく、
 * 借方の行を左・貸方の行を右に行番号で対応づける。DB・DOM非依存。
 */

export interface SettleLineTableRow {
  entry: JournalEntry
  /** 仕訳の先頭の行(日付・摘要を出す) */
  isFirst: boolean
  debit: SettlementLine | null
  credit: SettlementLine | null
}

export function buildSettleLineTableRows(items: readonly SettlementLineEntry[]): SettleLineTableRow[] {
  return items.flatMap(({ entry, lines }) =>
    pairLinesBySide(lines.map((l) => ({ side: l.line.side as JournalLineSide | null, item: l }))).map((pair, index) => ({
      entry,
      isFirst: index === 0,
      debit: pair.debit?.item ?? null,
      credit: pair.credit?.item ?? null,
    })),
  )
}

/** 選べる行(対象・変更して選べる)のid。sideを渡すと、その側の行だけ。表の見出しの全選択と範囲選択の順序に使う */
export function selectableSettleLineIds(items: readonly SettlementLineEntry[], side?: JournalLineSide): number[] {
  return items.flatMap(({ lines }) =>
    lines.filter((l) => l.kind !== 'reference' && (side === undefined || l.line.side === side)).map((l) => l.line.id),
  )
}
