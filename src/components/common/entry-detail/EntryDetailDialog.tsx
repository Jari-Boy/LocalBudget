import type { Account } from '../../../domain/account/Account'
import type { JournalEntry } from '../../../domain/journal/JournalEntry'
import { formatCurrency } from '../../../infrastructure/i18n/formatCurrency'
import { ModalDialog } from '../modal-dialog/ModalDialog'
import './EntryDetailDialog.css'

export interface EntryDetailDialogProps {
  entry: JournalEntry
  accounts: readonly Pick<Account, 'id' | 'name'>[]
  members: readonly { id: number; name: string }[]
  counterparties: readonly { id: number; name: string }[]
  batches: readonly { id: number; name: string }[]
  onClose: () => void
  /** 渡すと「仕訳を編集」ボタンを出す。押すと、その仕訳を編集できる仕訳画面へ移る(計画Issue #339) */
  onEdit?: (entryId: number) => void
}

/**
 * 仕訳の詳細ダイアログ(計画Issue #153)。割勘履歴・精算バッチ・分析の内訳の仕訳を、仕訳画面へ移動せずに
 * 読み取り専用で確認する(計画Issue #339で共通部品にした)。編集は仕訳画面で行う(「仕訳を編集」で移る)。借方と貸方は別の表だが、行の高さをそろえて同じ位置の行が横に並び、横スクロールは1つを共有する(CSS)。
 */
export function EntryDetailDialog({ entry, accounts, members, counterparties, batches, onClose, onEdit }: EntryDetailDialogProps) {
  const nameOf = (list: readonly { id: number; name: string }[], id: number | null) =>
    list.find((item) => item.id === id)?.name ?? ''

  return (
    <ModalDialog
      title="仕訳の詳細"
      width="wide"
      onClose={onClose}
      actions={
        onEdit && (
          <button type="button" className="modal-dialog__button" onClick={() => onEdit(entry.id)}>
            仕訳を編集
          </button>
        )
      }
    >
      <dl className="entry-detail__summary">
        <dt>日付</dt>
        <dd>{entry.entryDate}</dd>
        <dt>摘要</dt>
        <dd>{entry.memo === null || entry.memo === '' ? '(摘要なし)' : entry.memo}</dd>
        <dt>起票者</dt>
        <dd>{nameOf(members, entry.householdMemberId) || '(なし)'}</dd>
        <dt>コメント</dt>
        <dd>{entry.comment === null || entry.comment === '' ? '(なし)' : entry.comment}</dd>
      </dl>
      {/* 横に長いので、キーボードでもスクロールできるようにする */}
      <div className="entry-detail__scroll" tabIndex={0}>
        <div className="entry-detail__sides">
          {(['debit', 'credit'] as const).map((side) => {
            const label = side === 'debit' ? '借方' : '貸方'
            const lines = entry.lines.filter((l) => l.side === side)
            return (
              <section key={side} aria-label={label} className="entry-detail__side-pane">
                <h3 className="entry-detail__h3">{label}</h3>
                <div>
                  <table className="entry-detail__table">
                    <thead>
                      <tr>
                        <th>科目</th>
                        <th>精算バッチ</th>
                        <th>取引先</th>
                        <th>世帯メンバー</th>
                        <th className="entry-detail__num">金額</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.length === 0 && (
                        <tr>
                          <td colSpan={5} className="entry-detail__note">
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
                          <td className="entry-detail__num">{formatCurrency(l.amount, 'JPY')}</td>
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
    </ModalDialog>
  )
}
