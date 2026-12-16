import { useState } from 'react'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { draftOriginLabel, draftRowOf } from './splitDraftModel'
import { SPLIT_LIST_PAGE_SIZE } from './splitListPaging'
import type { SplitSettleRepositories } from './splitSettleData'
import './SplitSettleScreen.css'
import '../journal-entry/JournalLineTable.css'

export interface SplitDraftsTabProps {
  /** 保存日時の新しい順の下書き */
  drafts: readonly ExpenseSplitDraft[]
  repositories: SplitSettleRepositories
  /** 書き込みのあとにデータを読み直す */
  onChanged: () => Promise<void>
  /** 「再開」。割勘タブへ移り、下書きの入力を戻す */
  onResume: (draft: ExpenseSplitDraft) => void
}

/** 種類のタグの色(出どころのタグと同じトークン)。一時保存は灰色、取り消しは橙色 */
const ORIGIN_TAG_STYLE = {
  manual: { background: 'var(--color-tag-neutral-bg)', color: 'var(--color-tag-neutral-text)' },
  cancelled: { background: 'var(--color-tag-orange-bg)', color: 'var(--color-tag-orange-text)' },
} as const

/**
 * 下書きタブ(計画Issue #410、承認済みモックアップ)。割勘タブの「一時保存」と、履歴タブの取り消しで「下書きに戻す」を選んだ
 * 割勘の入力を、保存した日時の新しい順に出す。案件・摘要・分担は1行で省略し(ホバーで全文)、操作の列は右端に固定する。
 * 「再開」は割勘タブへ移って入力を戻し、「破棄」は履歴タブの取り消しと同じ2回押し(やめる・本当に破棄する)。
 * 件数が多いときは、履歴と同じ150件ずつのページ送り(表の上下)。
 */
export function SplitDraftsTab({ drafts, repositories, onChanged, onResume }: SplitDraftsTabProps) {
  const [page, setPage] = useState(1)
  /** 「本当に破棄する」の確認中の下書きのid */
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  const listPage = pageRange({ total: drafts.length, page, pageSize: SPLIT_LIST_PAGE_SIZE.history })
  const shown = drafts.slice(listPage.start, listPage.end).map(draftRowOf)

  const discard = async (id: number) => {
    setConfirmingId(null)
    await repositories.expenseSplitDraftRepository?.delete(id)
    await onChanged()
  }

  return (
    <section aria-label="割勘の下書き" className="split-settle__card split-settle__card--table">
      <div className="split-settle__history-head">
        <h2 className="split-settle__h2">割勘の下書き</h2>
      </div>
      <p className="split-settle__note split-settle__note--pad">
        再開すると、保存したときの入力が割勘タブに戻ります。記録するまで、割勘や仕訳は作られません。再開した下書きは、割勘を記録すると消えます。
      </p>
      {drafts.length === 0 && <p className="split-settle__empty">下書きはありません</p>}
      <ListPager position="top" total={drafts.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.history} onPage={setPage} />
      {drafts.length > 0 && (
        <StickyHeaderTable
          frameClassName="split-settle__scroll"
          tableClassName="split-settle__table split-settle__table--drafts"
          floatingClassName="floating-table-header--bare"
          head={
            <thead>
              <tr>
                <th>保存した日時</th>
                <th>種類</th>
                <th>案件</th>
                <th>摘要</th>
                <th>選んだ行</th>
                <th>分担</th>
                <th className="split-settle__num">合計</th>
                <th>操作</th>
              </tr>
            </thead>
          }
        >
          <tbody>
            {shown.map((row) => (
              <tr key={row.id}>
                <td className="split-settle__nowrap">{row.savedAt}</td>
                <td>
                  <span className="journal-line-table__tag" style={ORIGIN_TAG_STYLE[row.origin]}>
                    {draftOriginLabel(row.origin)}
                  </span>
                </td>
                <td className="split-settle__draft-cell" title={row.caseName}>{row.caseName}</td>
                <td className="split-settle__draft-cell" title={row.memo}>{row.memo}</td>
                <td className="split-settle__nowrap">{`${row.lineCount}行`}</td>
                <td className="split-settle__draft-cell" title={row.partnerLabel}>{row.partnerLabel}</td>
                <td className="split-settle__num">{formatCurrency(row.totalAmount, 'JPY')}</td>
                <td>
                  {confirmingId === row.id ? (
                    <span className="split-settle__confirm">
                      <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirmingId(null)}>
                        やめる
                      </button>
                      <button
                        type="button"
                        className="split-settle__btn split-settle__btn--small split-settle__btn--danger"
                        onClick={() => void discard(row.id)}
                      >
                        本当に破棄する
                      </button>
                    </span>
                  ) : (
                    <span className="split-settle__confirm">
                      <button
                        type="button"
                        className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
                        onClick={() => onResume(drafts.find((d) => d.id === row.id) as ExpenseSplitDraft)}
                      >
                        再開
                      </button>
                      <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirmingId(row.id)}>
                        破棄
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </StickyHeaderTable>
      )}
      <ListPager position="bottom" total={drafts.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.history} onPage={setPage} />
    </section>
  )
}
