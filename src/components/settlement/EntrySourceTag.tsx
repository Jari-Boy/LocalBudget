import type { JournalEntry } from '../../domain/journal/JournalEntry'
import { resolveSourceTag } from '../common/journal-result/journalResultModel'
import '../journal-entry/JournalLineTable.css'

/**
 * 仕訳の出どころ(手入力・外部明細・割勘など)の印。割勘・精算の候補の表の「出どころ」列で、
 * 仕訳一覧の明細行の表と同じ色・文言で出す(計画Issue #342)。
 */
export function EntrySourceTag({ entry }: { entry: Pick<JournalEntry, 'sourceType' | 'financialInstitutionName'> }) {
  const tag = resolveSourceTag(entry.sourceType, entry.financialInstitutionName)
  return (
    <span className="journal-line-table__tag" style={{ background: tag.bg, color: tag.fg }}>
      {tag.label}
    </span>
  )
}
