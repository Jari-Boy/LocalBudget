import { useState } from 'react'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { RelatedEntryGroup } from '../../domain/journal-link-group/groupRelatedEntriesByLinkGroup'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import type { JournalFilterOptions } from '../common/journal-filter/JournalFilterPanel'
import { EntryRowsTable, type EntryRow } from '../common/entry-rows-table/EntryRowsTable'
import { GroupActionMenu } from './GroupActionMenu'
import { RelatedEntryPickerDialog } from './RelatedEntryPickerDialog'
import './RelatedEntriesSection.css'

export interface RelatedEntriesSectionProps {
  groups: readonly RelatedEntryGroup[]
  /** 絞り込み条件に合う、まだ関連付けていない仕訳 */
  findCandidates: (filter: JournalEntryFilter) => JournalEntry[]
  filterOptions: JournalFilterOptions
  onOpenEntry: (entry: JournalEntry) => void
  onRename: (groupId: number, name: string | null) => void
  /** グループからまとめて外す(チェックした行の「⋯」からは、チェックした全件。計画Issue #371) */
  onRemove: (groupId: number, entryIds: number[]) => void
  /** 別のグループへまとめて移す。targetGroupId が null のときは、新しいグループを1つだけ作って全件を入れる */
  onMove: (sourceGroupId: number, targetGroupId: number | null, entryIds: number[]) => void
  /** 既存のグループへ(なければ新規に)合流させて、選んだ仕訳をまとめて追加する。追加できたら true */
  onAdd: (entryIds: number[]) => Promise<boolean>
  /**
   * 既存のグループには合流せず、この仕訳と選んだ仕訳で新しいグループを作る(groupId が null のとき)。
   * groupId があるときは、先に作ったそのグループへ追加する。作った(または合流した)グループのidを返し、失敗したら null
   */
  onAddToNewGroup: (entryIds: number[], groupId: number | null) => Promise<number | null>
  /** 表の「起票者」の名前を、世帯メンバーidから引く */
  memberNameOf: (householdMemberId: number) => string
  /** 追加の候補の「借方→貸方」の科目名を、科目idから引く */
  accountNameOf: (accountId: number) => string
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
 * ダイアログ(RelatedEntryPickerDialog、計画Issue #367)で条件を絞ってチェックで選ぶ。各グループの仕訳は、日付／でどころ／起票者／摘要／コメント／金額の共通の表(EntryRowsTable)で並べ、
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
  accountNameOf,
}: RelatedEntriesSectionProps) {
  const [pickerMode, setPickerMode] = useState<'join' | 'new' | null>(null)
  /** チェックした仕訳のid。グループごとに独立して持つ(計画Issue #371) */
  const [selectedByGroup, setSelectedByGroup] = useState<Record<number, (number | string)[]>>({})

  /** 今そのグループにある仕訳だけの選択(外れた・消えたグループの分は含めない) */
  const selectedIdsOf = (group: RelatedEntryGroup): number[] =>
    (selectedByGroup[group.groupId] ?? []).filter((id): id is number => group.entries.some((entry) => entry.id === id))
  const clearSelection = (groupId: number) => setSelectedByGroup((current) => ({ ...current, [groupId]: [] }))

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
            selection={{
              selectedIds: selectedIdsOf(group),
              onChange: (ids) => setSelectedByGroup((current) => ({ ...current, [group.groupId]: ids })),
              allLabel: `${group.name ?? `グループ${index + 1}`}の仕訳をすべて選択`,
              rowLabel: (row) => `${row.date} ${row.memo ?? '(摘要なし)'}を選択`,
            }}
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
                // チェックした行の「⋯」は、チェックした全件が対象。チェックしていない行は、その1行だけ
                const selectedIds = selectedIdsOf(group)
                const bulk = selectedIds.includes(entry.id)
                const targetIds = bulk ? selectedIds : [entry.id]
                return (
                  <GroupActionMenu
                    label={`${entry.entryDate} ${entry.memo ?? '(摘要なし)'}のグループ操作`}
                    destinations={groups
                      .map((g, i) => ({ groupId: g.groupId, name: g.name ?? `グループ${i + 1}` }))
                      .filter((destination) => destination.groupId !== group.groupId)}
                    selectedCount={bulk ? targetIds.length : undefined}
                    onMove={(targetGroupId) => {
                      onMove(group.groupId, targetGroupId, targetIds)
                      if (bulk) clearSelection(group.groupId)
                    }}
                    onRemove={() => {
                      onRemove(group.groupId, targetIds)
                      if (bulk) clearSelection(group.groupId)
                    }}
                  />
                )
              },
            }}
          />
        </div>
      ))}
      {groups.length === 0 && <p className="related-entries__empty">関連付けられた仕訳はありません</p>}

      <div className="related-entries__add">
        <button type="button" className="related-entries__add-button" onClick={() => setPickerMode('join')}>
          + 関連付ける仕訳を追加
        </button>
        <button type="button" className="related-entries__add-button" onClick={() => setPickerMode('new')}>
          + 新しいグループ
        </button>
      </div>
      {pickerMode !== null && (
        <RelatedEntryPickerDialog
          mode={pickerMode}
          findCandidates={findCandidates}
          filterOptions={filterOptions}
          accountNameOf={accountNameOf}
          onAdd={onAdd}
          onAddToNewGroup={onAddToNewGroup}
          onClose={() => setPickerMode(null)}
        />
      )}
    </section>
  )
}
