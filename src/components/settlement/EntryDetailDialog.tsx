import type { Account } from '../../domain/account/Account'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import './SplitSettleScreen.css'

export interface EntryDetailDialogProps {
  entry: JournalEntry
  accounts: readonly Pick<Account, 'id' | 'name'>[]
  members: readonly { id: number; name: string }[]
  counterparties: readonly { id: number; name: string }[]
  batches: readonly { id: number; name: string }[]
  onClose: () => void
}

/**
 * 仕訳の詳細ダイアログ(計画Issue #153)。割勘履歴・精算バッチの仕訳を、仕訳画面へ移動せずに
 * 読み取り専用で確認する。編集は仕訳画面で行う。借方と貸方は別の表だが、行の高さをそろえて同じ位置の行が横に並び、横スクロールは1つを共有する(CSS)。
 */
export function EntryDetailDialog({ entry, accounts, members, counterparties, batches, onClose }: EntryDetailDialogProps) {
  const nameOf = (list: readonly { id: number; name: string }[], id: number | null) =>
    list.find((item) => item.id === id)?.name ?? ''

  return (
    <div className="split-settle__backdrop">
      <div role="dialog" aria-modal="true" aria-label="仕訳の詳細" className="split-settle__dialog">
        <h2 className="split-settle__h2">仕訳の詳細</h2>
        <dl className="split-settle__detail">
          <dt>日付</dt>
          <dd>{entry.entryDate}</dd>
          <dt>摘要</dt>
          <dd>{entry.memo === null || entry.memo === '' ? '(摘要なし)' : entry.memo}</dd>
          <dt>起票者</dt>
          <dd>{nameOf(members, entry.householdMemberId) || '(なし)'}</dd>
          <dt>コメント</dt>
          <dd>{entry.comment === null || entry.comment === '' ? '(なし)' : entry.comment}</dd>
        </dl>
        <div className="split-settle__scroll">
          <div className="split-settle__sides split-settle__sides--detail">
            {(['debit', 'credit'] as const).map((side) => {
              const label = side === 'debit' ? '借方' : '貸方'
              const lines = entry.lines.filter((l) => l.side === side)
              return (
                <section key={side} aria-label={label} className="split-settle__side-pane">
                  <h3 className="split-settle__h3">{label}</h3>
                  <div>
                    <table className="split-settle__table split-settle__table--detail">
                      <thead>
                        <tr>
                          <th>科目</th>
                          <th>精算バッチ</th>
                          <th>取引先</th>
                          <th>世帯メンバー</th>
                          <th className="split-settle__num">金額</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.length === 0 && (
                          <tr>
                            <td colSpan={5} className="split-settle__note">
                              {label}の行はありません
                            </td>
                          </tr>
                        )}
                        {lines.map((l) => (
                          <tr key={l.id}>
                            <td>{nameOf(accounts, l.accountId)}</td>
                            <td>{nameOf(batches, l.settlementBatchId)}</td>
                            <td>{nameOf(counterparties, l.counterpartyId)}</td>
                            <td>{nameOf(members, l.householdMemberId)}</td>
                            <td className="split-settle__num">{formatCurrency(l.amount, 'JPY')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            })}
          </div>
        </div>
        <div className="split-settle__dialog-actions">
          <button type="button" className="split-settle__btn" autoFocus onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
