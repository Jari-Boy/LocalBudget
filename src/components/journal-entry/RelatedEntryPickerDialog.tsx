import { useMemo, useState } from 'react'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import { JournalFilterPanel, type JournalFilterOptions } from '../common/journal-filter/JournalFilterPanel'
import { JournalResultList } from '../common/journal-result/JournalResultList'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import { JOURNAL_LIST_PAGE_SIZE } from './journalListPaging'
import { toMatchedResultItem } from './journalScreenModel'

export interface RelatedEntryPickerDialogProps {
  /** 'join': 既存のグループへ合流 / 'new': 新しいグループを作って追加 */
  mode: 'join' | 'new'
  /** 絞り込み条件に合う、まだ関連付けていない仕訳 */
  findCandidates: (filter: JournalEntryFilter) => JournalEntry[]
  filterOptions: JournalFilterOptions
  accountNameOf: (accountId: number) => string
  /** 追加できたら true */
  onAdd: (entryIds: number[]) => Promise<boolean>
  /** groupId が null のときは新しいグループを作る。作った(または合流した)グループのidを返し、失敗したら null */
  onAddToNewGroup: (entryIds: number[], groupId: number | null) => Promise<number | null>
  onClose: () => void
}

/**
 * 関連仕訳の追加ダイアログ(計画Issue #367)。以前は詳細パネルの中に絶対配置で出すポップアップで、下が見切れていた。
 * 共通のModalDialog(wide)の中に、共通の絞り込み欄(JournalFilterPanel)と仕訳一覧(JournalResultList、チェックボックスでの複数選択。Shift+クリックで範囲、Ctrl/Cmd+クリックで1件ずつ切り替え)、
 * ページ送り(ListPager、150件ずつ。長い一覧を下までスクロールしても送れるよう、上と下の両方)を置く。チェックした仕訳を「追加(N件)」でまとめて追加するが、追加しても閉じない
 * (追加した仕訳は候補から外れ、選択は空になって続けて選べる)。「新しいグループ」では、1回目の追加でグループを作り、
 * 閉じるまでの続けての追加は、そのグループへ合流させる。選択はページをまたいで保つ。絞り込みで外れている仕訳は、数えず・追加せず、
 * 条件を戻すと選択が戻る。
 */
export function RelatedEntryPickerDialog({
  mode,
  findCandidates,
  filterOptions,
  accountNameOf,
  onAdd,
  onAddToNewGroup,
  onClose,
}: RelatedEntryPickerDialogProps) {
  const [filter, setFilter] = useState<JournalEntryFilter>({})
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<readonly number[]>([])
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  /** 「新しいグループ」で最初の追加が作ったグループ(このダイアログを閉じるまで) */
  const [createdGroupId, setCreatedGroupId] = useState<number | null>(null)

  // チェックのたびに全件の絞り込み・並べ替えをやり直さないよう、絞り込み条件(と候補の元)が変わるときだけ求める
  const candidates = useMemo(() => findCandidates(filter), [findCandidates, filter])
  const pageSize = JOURNAL_LIST_PAGE_SIZE.entry
  const range = pageRange({ total: candidates.length, page, pageSize })
  const pageItems = candidates.slice(range.start, range.end).map((entry) => toMatchedResultItem(entry, accountNameOf, undefined))
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const targetIds = useMemo(() => candidates.filter((entry) => selectedSet.has(entry.id)).map((entry) => entry.id), [candidates, selectedSet])

  const add = async () => {
    if (targetIds.length === 0 || adding) return
    setAdding(true)
    try {
      let succeeded: boolean
      if (mode === 'new') {
        const groupId = await onAddToNewGroup(targetIds, createdGroupId)
        succeeded = groupId !== null
        if (groupId !== null) setCreatedGroupId(groupId)
      } else {
        succeeded = await onAdd(targetIds)
      }
      if (succeeded) {
        setSelectedIds((current) => current.filter((id) => !targetIds.includes(id)))
        setNotice(`${targetIds.length}件を関連付けました`)
      }
    } finally {
      setAdding(false)
    }
  }

  const status = notice !== '' ? notice : targetIds.length > 0 ? `${targetIds.length}件選択中` : '追加する仕訳にチェックを入れてください'

  return (
    <ModalDialog
      title={mode === 'new' ? '新しいグループに関連付ける仕訳を選ぶ' : '関連付ける仕訳を選ぶ'}
      width="wide"
      onClose={onClose}
      actions={
        <>
          <span className="related-entries__status" role="status">
            {status}
          </span>
          <button
            type="button"
            className="related-entries__submit"
            disabled={targetIds.length === 0 || adding}
            onClick={() => void add()}
          >
            {targetIds.length > 0 ? `追加(${targetIds.length}件)` : '追加'}
          </button>
        </>
      }
    >
      <JournalFilterPanel
        filter={filter}
        onChange={(next) => {
          setFilter(next)
          setPage(1)
        }}
        options={filterOptions}
        resultCount={candidates.length}
      />
      <div className="related-entries__result">
        <ListPager position="top" total={candidates.length} page={range.page} pageSize={pageSize} onPage={setPage} />
        <JournalResultList
          items={pageItems}
          selectionMode="none"
          selectedIds={[]}
          onSelectionChange={() => undefined}
          checkable={{
            checkedIds: selectedIds,
            onChange: (ids) => {
              setSelectedIds(ids)
              setNotice('')
            },
          }}
        />
        <ListPager position="bottom" total={candidates.length} page={range.page} pageSize={pageSize} onPage={setPage} />
      </div>
    </ModalDialog>
  )
}
