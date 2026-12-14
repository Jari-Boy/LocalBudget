import { useDeferredValue, useMemo, useState } from 'react'
import { buildRelatedEntryIdsByEntryId } from '../../domain/journal-link-group/buildRelatedEntryIdsByEntryId'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import { EntryEditHost } from '../common/entry-edit/EntryEditHost'
import type { SplitSettleData, SplitSettleRepositories } from './splitSettleData'
import { SPLIT_LIST_PAGE_SIZE } from './splitListPaging'
import { useSettlementBatchGroups } from '../master/SettlementBatchGroupsContext'
import { buildSplitHistoryRows } from './splitSettleModel'
import './SplitSettleScreen.css'

export interface SplitHistoryTabProps {
  data: SplitSettleData
  repositories: SplitSettleRepositories
  /** 書き込みのあとにデータを読み直す */
  onChanged: () => Promise<void>
  /** 詳細ダイアログの「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
}

/**
 * 履歴タブ(計画Issue #268)。割勘タブの最下部にあった「過去の割勘」を、画面最上位のタブに移したもの。
 * これまでの割勘を参加者・割勘の総額・状態つきで出し、「未精算」「精算済み」で分ける。精算が進んでいない割勘は
 * 2回押して取り消せる(取り消した結果、紐づく仕訳が0件になった精算バッチは残さずに削除する)。
 * 行のどこを押しても(取り消しの欄を除く)、仕訳画面へ移動せず詳細をダイアログで見られる。件数が多いときは150件ずつのページ送り(表の上下)で出す。
 * 取り消しの確認と詳細ダイアログの状態は、このタブが持つ(割勘タブと行き来すると、確認中の状態は戻る)。
 */
export function SplitHistoryTab(props: SplitHistoryTabProps) {
  // 履歴は全仕訳から割勘の行を組み立てるため、件数が多いと開くときに間がある。タブの切り替えをすぐ画面に出すため、
  // 最初の描画は「読み込み中」の枠だけにし、中身は直後の低優先の描画で出す
  const ready = useDeferredValue(true, false)
  if (!ready) {
    return (
      <section aria-label="割勘履歴" className="split-settle__card split-settle__card--table">
        <div className="split-settle__history-head">
          <h2 className="split-settle__h2">過去の割勘</h2>
        </div>
        <p className="split-settle__empty" role="status">
          読み込み中…
        </p>
      </section>
    )
  }
  return <SplitHistoryContent {...props} />
}

function SplitHistoryContent({ data, repositories, onChanged, onOpenJournalEntry }: SplitHistoryTabProps) {
  const [historyStatus, setHistoryStatus] = useState<'open' | 'settled'>('open')
  /** いまのページ(1始まり、計画Issue #318)。範囲外は pageRange が収める。未精算/精算済みを切り替えると先頭に戻す */
  const [page, setPage] = useState(1)
  const [confirmingCancelId, setConfirmingCancelId] = useState<number | null>(null)
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)
  /** 詳細ダイアログの「この仕訳を編集」で開く編集ダイアログの仕訳のid(計画Issue #382)。画面は変えず、この画面の作業を保ったまま直す */
  const [editEntryId, setEditEntryId] = useState<number | null>(null)

  const relatedIds = useMemo(() => buildRelatedEntryIdsByEntryId(data.memberships), [data.memberships])
  // 履歴の「案件」の列に出す、案件(精算バッチのグループ)の名前を引く(計画Issue #340)
  const batchGroups = useSettlementBatchGroups()
  const historyRows = useMemo(
    () => buildSplitHistoryRows(data.entries, data.accounts, relatedIds, data.members, data.counterparties, data.sourceLinks, data.batches, batchGroups),
    [data.entries, data.accounts, relatedIds, data.members, data.counterparties, data.sourceLinks, data.batches, batchGroups],
  )

  const openCount = historyRows.filter((r) => !r.isSettled).length
  const settledCount = historyRows.length - openCount
  const matchedHistory = historyRows.filter((r) => r.isSettled === (historyStatus === 'settled'))
  const listPage = pageRange({ total: matchedHistory.length, page, pageSize: SPLIT_LIST_PAGE_SIZE.history })
  const shownHistory = matchedHistory.slice(listPage.start, listPage.end)
  const detailEntry = data.entries.find((e) => e.id === detailEntryId)
  const editEntry = data.entries.find((e) => e.id === editEntryId)

  const cancelSplit = async (splitEntryId: number) => {
    setConfirmingCancelId(null)
    const splitEntry = data.entries.find((e) => e.id === splitEntryId)
    await repositories.journalEntryRepository.delete(splitEntryId)
    // 取り消した結果、紐づく仕訳が0件になった精算バッチは残さずに削除する
    const batchIds = new Set(
      (splitEntry?.lines ?? []).flatMap((l) => (l.settlementBatchId === null ? [] : [l.settlementBatchId])),
    )
    for (const batchId of batchIds) {
      const stillUsed = data.entries.some(
        (e) => e.id !== splitEntryId && e.lines.some((l) => l.settlementBatchId === batchId),
      )
      if (!stillUsed) await repositories.settlementBatchRepository.delete(batchId)
    }
    await onChanged()
  }

  return (
    <>
      <section aria-label="割勘履歴" className="split-settle__card split-settle__card--table">
        <div className="split-settle__history-head">
          <h2 className="split-settle__h2">過去の割勘</h2>
          <div role="group" aria-label="精算状況で絞り込む" className="split-settle__filters">
            {(
              [
                { key: 'open', label: '未精算', count: openCount },
                { key: 'settled', label: '精算済み', count: settledCount },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={historyStatus === item.key}
                className={`split-settle__btn split-settle__btn--small${historyStatus === item.key ? ' split-settle__btn--pressed' : ''}`}
                onClick={() => {
                  setHistoryStatus(item.key)
                  setPage(1)
                  setConfirmingCancelId(null)
                }}
              >
                {item.label} {item.count}
              </button>
            ))}
          </div>
        </div>
        {matchedHistory.length === 0 && (
          <p className="split-settle__empty">
            {historyStatus === 'open' ? '未精算の割勘はありません' : '精算済みの割勘はありません'}
          </p>
        )}
        <ListPager position="top" total={matchedHistory.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.history} onPage={setPage} />
        <StickyHeaderTable
          frameClassName="split-settle__scroll"
          tableClassName="split-settle__table"
          floatingClassName="floating-table-header--bare"
          head={
            <thead>
              <tr>
                <th>日付</th>
                <th>案件</th>
                <th>摘要</th>
                <th>参加者</th>
                <th className="split-settle__num">割勘の総額</th>
                <th>状態</th>
                <th>取り消し</th>
              </tr>
            </thead>
          }
        >
          <tbody>
            {shownHistory.map((row) => (
              <tr key={row.splitEntryId} className="split-settle__row-click" onClick={() => setDetailEntryId(row.splitEntryId)}>
                <td className="split-settle__nowrap">{row.date}</td>
                <td>{row.caseName === '' ? '-' : row.caseName}</td>
                <td>
                  <button type="button" className="split-settle__link" onClick={() => setDetailEntryId(row.splitEntryId)}>
                    {row.memo === '' ? '(摘要なし)' : row.memo}
                  </button>
                </td>
                <td>{row.participants}</td>
                <td className="split-settle__num">{formatCurrency(row.totalAmount, 'JPY')}</td>
                <td>{row.isSettled ? '精算済み' : '未精算'}</td>
                {/* 取り消しの操作は、行全体のクリック(詳細の表示)の対象から外す */}
                <td onClick={(e) => e.stopPropagation()}>
                  {!row.canCancel ? (
                    <span className="split-settle__note">精算が進んでいるため取り消せません</span>
                  ) : confirmingCancelId === row.splitEntryId ? (
                    <span className="split-settle__confirm">
                      <button
                        type="button"
                        className="split-settle__btn split-settle__btn--small"
                        onClick={() => setConfirmingCancelId(null)}
                      >
                        やめる
                      </button>
                      <button
                        type="button"
                        className="split-settle__btn split-settle__btn--small split-settle__btn--danger"
                        onClick={() => void cancelSplit(row.splitEntryId)}
                      >
                        本当に取り消す
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="split-settle__btn split-settle__btn--small"
                      onClick={() => setConfirmingCancelId(row.splitEntryId)}
                    >
                      この割勘を取り消す
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </StickyHeaderTable>
        <ListPager position="bottom" total={matchedHistory.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.history} onPage={setPage} />
      </section>

      {detailEntry !== undefined && (
        <EntryDetailDialog
          entry={detailEntry}
          accounts={data.accounts}
          members={data.members}
          counterparties={data.counterparties}
          batches={data.batches}
          projects={data.projects}
          onClose={() => setDetailEntryId(null)}
          onNavigate={onOpenJournalEntry}
          onEdit={(entryId) => {
            setDetailEntryId(null)
            setEditEntryId(entryId)
          }}
        />
      )}

      {editEntry !== undefined && (
        <EntryEditHost entry={editEntry} data={data} repositories={repositories} onChanged={onChanged} onClose={() => setEditEntryId(null)} />
      )}
    </>
  )
}
