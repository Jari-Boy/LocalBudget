import type { JournalEntry } from '../../domain/journal/JournalEntry'
import { signedLineAmount } from '../../domain/expense-splitting/listSplittableLineEntries'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { EntryRowsTable, type EntryRow } from '../common/entry-rows-table/EntryRowsTable'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import type { DroppedLine, DroppedLineReason } from '../expense-splitting/expenseSplitSnapshot'

export interface DroppedLinesDialogProps {
  dropped: readonly DroppedLine[]
  entries: readonly JournalEntry[]
  members: readonly { id: number; name: string }[]
  /** 摘要を押したとき。その行を持つ仕訳のidで、仕訳の詳細を開く */
  onOpenEntry: (entryId: number) => void
  onClose: () => void
}

/** 列幅の保存先。分析・関連仕訳の表とは別に持つ(計画Issue #410) */
const STORAGE_KEY = 'localbudget:split-dropped-lines-table-widths'

const REASON_TEXT: Record<Exclude<DroppedLineReason, 'deleted'>, string> = {
  alreadySplit: '割勘済み',
  notTarget: '対象外',
}

/**
 * 下書きの再開で戻せなかった行のダイアログ(計画Issue #410、承認済みモックアップ)。分析の仕訳行ダイアログと同じ共通部品
 * EntryRowsTable(日付・でどころ・起票者・摘要・コメント・金額。並び替え・列幅の調整と保存・摘要から仕訳の詳細)に、
 * 「理由」の列(割勘済み・対象外)を足して出す。削除済みの行は仕訳が無く日付・摘要・金額が引けないので、表には出さず、
 * 説明文に件数だけ書く(下書きは摘要などの控えを持たない)。
 */
export function DroppedLinesDialog({ dropped, entries, members, onOpenEntry, onClose }: DroppedLinesDialogProps) {
  const entryOfLine = new Map<number, JournalEntry>()
  for (const entry of entries) for (const line of entry.lines) entryOfLine.set(line.id, entry)
  const reasonOf = new Map(dropped.map((d) => [d.lineId, d.reason]))
  const shown = dropped.filter((d) => d.reason !== 'deleted' && entryOfLine.has(d.lineId))
  const deletedCount = dropped.length - shown.length

  const rows: EntryRow[] = shown.map(({ lineId }) => {
    const entry = entryOfLine.get(lineId) as JournalEntry
    const line = entry.lines.find((l) => l.id === lineId) as JournalEntry['lines'][number]
    return {
      id: lineId,
      date: entry.entryDate,
      sourceType: entry.sourceType,
      financialInstitutionName: entry.financialInstitutionName ?? null,
      memberName: members.find((m) => m.id === line.householdMemberId)?.name ?? '',
      memo: entry.memo,
      comment: entry.comment,
      amount: signedLineAmount(line),
      amountText: formatCurrency(line.amount, entry.currency),
    }
  })

  const lead =
    deletedCount === 0
      ? `${dropped.length}行を外しました。`
      : shown.length === 0
        ? `${dropped.length}行を外しました。すべて削除済みのため、表には出ません。`
        : `${dropped.length}行を外しました。うち${deletedCount}行は削除済みのため、下の表には出ません。`

  return (
    <ModalDialog title="外した行" width="wide" onClose={onClose}>
      <p className="split-settle__note">{lead}</p>
      {rows.length > 0 && (
        <EntryRowsTable
          rows={rows}
          storageKey={STORAGE_KEY}
          defaultCompare={(a, b) => b.date.localeCompare(a.date) || Number(a.id) - Number(b.id)}
          onOpenRow={(row) => onOpenEntry((entryOfLine.get(Number(row.id)) as JournalEntry).id)}
          actions={{
            label: '理由',
            showLabel: true,
            width: 96,
            render: (row) => REASON_TEXT[reasonOf.get(Number(row.id)) as Exclude<DroppedLineReason, 'deleted'>],
          }}
        />
      )}
    </ModalDialog>
  )
}
