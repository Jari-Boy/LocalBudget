import { useState } from 'react'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { RelatedEntryGroup } from '../../domain/journal-link-group/groupRelatedEntriesByLinkGroup'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { JournalFilterPanel, type JournalFilterOptions } from '../common/journal-filter/JournalFilterPanel'
import { EntryRowsTable, type EntryRow } from '../common/entry-rows-table/EntryRowsTable'
import { GroupActionMenu } from './GroupActionMenu'
import './RelatedEntriesSection.css'

export interface RelatedEntriesSectionProps {
  groups: readonly RelatedEntryGroup[]
  /** 絞り込み条件に合う、まだ関連付けていない仕訳 */
  findCandidates: (filter: JournalEntryFilter) => JournalEntry[]
  filterOptions: JournalFilterOptions
  onOpenEntry: (entry: JournalEntry) => void
  onRename: (groupId: number, name: string | null) => void
  onRemove: (groupId: number, entryId: number) => void
  /** 別のグループへ移す。targetGroupId が null のときは新しいグループを作る */
  onMove: (sourceGroupId: number, targetGroupId: number | null, entryId: number) => void
  /** 既存のグループへ(なければ新規に)合流させて追加する */
  onAdd: (entryId: number) => void
  /** 既存のグループには合流せず、この仕訳と選んだ仕訳で新しいグループを作る */
  onAddToNewGroup: (entryId: number) => void
  /** 表の「起票者」の名前を、世帯メンバーidから引く */
  memberNameOf: (householdMemberId: number) => string
}

/** 列幅の保存先(計画Issue #364)。仕訳一覧・分析の表とは別に持つ */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:related-entries-column-widths'

const debitTotal = (entry: JournalEntry) =>
  entry.lines.filter((l) => l.side === 'debit').reduce((sum, l) => sum + l.amount, 0)

const toRow = (entry: JournalEntry, memberNameOf: (id: number) => string): EntryRow => ({
  id: entry.id,
  date: entry.entryDate,
  sourceType: entry.sourceType,
  financialInstitutionName: entry.financialInstitutionName ?? null,
  memberName: memberNameOf(entry.householdMemberId),
  memo: entry.memo,
  comment: entry.comment,
  amount: debitTotal(entry),
  amountText: formatCurrency(debitTotal(entry), entry.currency),
})

const byDateAsc = (a: EntryRow, b: EntryRow) => a.date.localeCompare(b.date) || Number(a.id) - Number(b.id)

/**
 * 仕訳の詳細の最下部に常に出す「関連仕訳」(計画Issue #152)。グループ単位で表示し、
 * グループ名の変更・解除・別グループへの移動・追加ができる。追加は、絞り込みパネルを開いた
 * ポップアップで条件を絞って選ぶ。各グループの仕訳は、日付／でどころ／起票者／摘要／コメント／金額の共通の表(EntryRowsTable)で並べ、
 * 移動・解除は行末の「⋯」メニューにまとめる(計画Issue #364)。「+ 新しいグループ」は既存グループに合流せず、新しいグループを作って追加する。ボタン起点のダイアログ(計画Issue #138)を置き換えた。
 */
export function RelatedEntriesSection({
  groups,
  findCandidates,
  filterOptions,
  onOpenEntry,
  onRename,
  onRemove,
  onMove,
  onAdd,
  onAddToNewGroup,
  memberNameOf,
}: RelatedEntriesSectionProps) {
  const [popupMode, setPopupMode] = useState<'join' | 'new' | null>(null)
  const [filter, setFilter] = useState<JournalEntryFilter>({})
  const candidates = popupMode !== null ? findCandidates(filter) : []
  const togglePopup = (mode: 'join' | 'new') => setPopupMode((current) => (current === mode ? null : mode))

  return (
    <section id="related-entries" aria-label="関連仕訳" className="related-entries">
      <h3 className="related-entries__title">関連仕訳</h3>
      {groups.map((group, index) => (
        <div key={group.groupId} className="related-entries__group">
          <div className="related-entries__group-head">
            <input
              key={group.name ?? ''}
              className="related-entries__name"
              aria-label="グループ名"
              placeholder={`グループ${index + 1}`}
              defaultValue={group.name ?? ''}
              onBlur={(e) => {
                const next = e.target.value.trim()
                if (next !== (group.name ?? '')) onRename(group.groupId, next === '' ? null : next)
              }}
            />
          </div>
          <EntryRowsTable
            rows={group.entries.map((entry) => toRow(entry, memberNameOf))}
            storageKey={COLUMN_WIDTHS_STORAGE_KEY}
            defaultCompare={byDateAsc}
            onOpenRow={(row) => {
              const entry = group.entries.find((candidate) => candidate.id === row.id)
              if (entry) onOpenEntry(entry)
            }}
            actions={{
              label: 'グループの操作',
              render: (row) => {
                const entry = group.entries.find((candidate) => candidate.id === row.id)
                if (!entry) return null
                return (
                  <GroupActionMenu
                    label={`${entry.entryDate} ${entry.memo ?? '(摘要なし)'}のグループ操作`}
                    destinations={groups
                      .map((g, i) => ({ groupId: g.groupId, name: g.name ?? `グループ${i + 1}` }))
                      .filter((destination) => destination.groupId !== group.groupId)}
                    onMove={(targetGroupId) => onMove(group.groupId, targetGroupId, entry.id)}
                    onRemove={() => onRemove(group.groupId, entry.id)}
                  />
                )
              },
            }}
          />
        </div>
      ))}
      {groups.length === 0 && <p className="related-entries__empty">関連付けられた仕訳はありません</p>}

      <div className="related-entries__add">
        <button
          type="button"
          className="related-entries__add-button"
          aria-expanded={popupMode === 'join'}
          onClick={() => togglePopup('join')}
        >
          + 関連付ける仕訳を追加
        </button>
        <button
          type="button"
          className="related-entries__add-button"
          aria-expanded={popupMode === 'new'}
          onClick={() => togglePopup('new')}
        >
          + 新しいグループ
        </button>
        {popupMode !== null && (
          <div
            role="dialog"
            aria-label={popupMode === 'new' ? '新しいグループに関連付ける仕訳を選ぶ' : '関連付ける仕訳を選ぶ'}
            className="related-entries__popup"
          >
            <JournalFilterPanel filter={filter} onChange={setFilter} options={filterOptions} resultCount={candidates.length} />
            <div className="related-entries__candidates">
              {candidates.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="related-entries__candidate"
                  onClick={() => {
                    if (popupMode === 'new') onAddToNewGroup(entry.id)
                    else onAdd(entry.id)
                    setPopupMode(null)
                  }}
                >
                  <span>
                    {entry.entryDate} {entry.memo ?? '(摘要なし)'}
                  </span>
                  <span className="related-entries__amount">{formatCurrency(debitTotal(entry), entry.currency)}</span>
                </button>
              ))}
              {candidates.length === 0 && <p className="related-entries__empty">条件に合う仕訳はありません</p>}
            </div>
            <div className="related-entries__popup-actions">
              <button type="button" className="related-entries__add-button" onClick={() => setPopupMode(null)}>
                閉じる
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
