import { useState } from 'react'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import './SplitSettleScreen.css'

export interface SettleRelatedDialogProps {
  batchName: string
  /** バッチのタグが付いた仕訳 */
  entries: readonly JournalEntry[]
  accountName: (id: number) => string
  memberName: (id: number) => string
  /** クローズ時の自動仕訳の仕訳id */
  closeEntryIds: readonly number[]
  /** 精算で紐づけた行(残高を減らす側の行)か。解除できるのはこの行だけ */
  isSettlingLine: (line: JournalLine) => boolean
  /** 行の「残高への効果」の文(例: 夫の未払金が増える)。残高を増やす・減らす行を、人の名前つきで示す */
  effectText: (line: JournalLine) => string
  submitting: boolean
  onOpenEntry: (entryId: number) => void
  onUnlink: (entryId: number, lineId: number) => void
  onClose: () => void
}

/**
 * 「このバッチの仕訳」ダイアログ(計画Issue #342)。以前は右のパネルの最下部にあった、バッチに紐づく行の一覧を、
 * 固定バーの精算バッチの隣のボタンから開くダイアログに移した。残高を減らす側の行は「紐づけを解除」(2回押して確定)で
 * タグだけを外せる(仕訳は削除せず、行は候補に戻る)。摘要を押すと、仕訳の詳細を開く。
 */
export function SettleRelatedDialog({
  batchName,
  entries,
  accountName,
  memberName,
  closeEntryIds,
  isSettlingLine,
  effectText,
  submitting,
  onOpenEntry,
  onUnlink,
  onClose,
}: SettleRelatedDialogProps) {
  const [confirmingLineId, setConfirmingLineId] = useState<number | null>(null)

  return (
    <div className="split-settle__backdrop">
      <div role="dialog" aria-modal="true" aria-label="このバッチの仕訳" className="split-settle__dialog">
        <h2 className="split-settle__dialog-title">
          このバッチの仕訳 <span className="split-settle__note">{batchName}</span>
        </h2>
        {entries.length === 0 ? (
          <p className="split-settle__note">このバッチが付いた明細はまだありません。</p>
        ) : (
          <div className="split-settle__scroll">
            <table className="split-settle__table split-settle__table--detail">
              <thead>
                <tr>
                  <th>日付</th>
                  <th>摘要</th>
                  <th>科目</th>
                  <th>世帯メンバー</th>
                  <th>貸借</th>
                  <th>残高への効果</th>
                  <th className="split-settle__num">金額</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {entries.flatMap((entry) =>
                  entry.lines
                    .filter((l) => l.settlementBatchId !== null)
                    .map((l) => (
                      <tr key={l.id}>
                        <td className="split-settle__nowrap">{entry.entryDate}</td>
                        <td>
                          <button type="button" className="split-settle__link" onClick={() => onOpenEntry(entry.id)}>
                            {entry.memo === null || entry.memo === '' ? '(摘要なし)' : entry.memo}
                          </button>
                          {closeEntryIds.includes(entry.id) && <span className="split-settle__badge">自動仕訳</span>}
                        </td>
                        <td>{accountName(l.accountId)}</td>
                        <td>{memberName(l.householdMemberId)}</td>
                        <td>{l.side === 'debit' ? '借方' : '貸方'}</td>
                        <td>{effectText(l)}</td>
                        <td className="split-settle__num">{formatCurrency(l.amount, 'JPY')}</td>
                        <td>
                          {isSettlingLine(l) &&
                            (confirmingLineId === l.id ? (
                              <span className="split-settle__confirm">
                                <button
                                  type="button"
                                  className="split-settle__btn split-settle__btn--small"
                                  onClick={() => setConfirmingLineId(null)}
                                >
                                  やめる
                                </button>
                                <button
                                  type="button"
                                  className="split-settle__btn split-settle__btn--small split-settle__btn--danger"
                                  disabled={submitting}
                                  onClick={() => {
                                    setConfirmingLineId(null)
                                    onUnlink(entry.id, l.id)
                                  }}
                                >
                                  本当に解除する
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="split-settle__btn split-settle__btn--small"
                                aria-label={`${entry.memo ?? ''}の紐づけを解除`}
                                onClick={() => setConfirmingLineId(l.id)}
                              >
                                紐づけを解除
                              </button>
                            ))}
                        </td>
                      </tr>
                    )),
                )}
              </tbody>
            </table>
          </div>
        )}
        {confirmingLineId !== null && (
          <p className="split-settle__note">
            この行のバッチへの紐づけを外します。仕訳は削除せず、行は候補に戻り、バッチの残高が増えます。
            精算のために科目を変えた行は、科目が戻りません(仕訳画面で直せます)。精算の仕訳を間違えて作った場合は、仕訳画面で削除してください。
          </p>
        )}
        <div className="split-settle__dialog-actions">
          <button type="button" className="split-settle__btn" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
