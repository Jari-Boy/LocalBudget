import { useState } from 'react'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { EntrySourceTag } from './EntrySourceTag'
import './SplitSettleScreen.css'

interface RelatedRow {
  key: string
  entry: JournalEntry
  /** 行の金額。割勘仕訳など解除できない行は、バッチが付いた行の借方の合計 */
  amount: number
  /** 紐づけを解除できる行(精算で紐づけた行)。解除できない仕訳は null */
  settlingLine: JournalLine | null
}

/** 借方と貸方が同額で並ぶ行の合計は二重になるため、借方の合計(借方がなければ貸方の合計)を仕訳の金額とする */
function sideTotal(lines: readonly JournalLine[]): number {
  const total = (side: JournalLine['side']) => lines.filter((l) => l.side === side).reduce((sum, l) => sum + l.amount, 0)
  return total('debit') > 0 ? total('debit') : total('credit')
}

/** バッチのタグが付いた行を、仕訳ごとに1行へまとめる。解除できる行は、解除の対象が分かるよう1行ずつ分ける */
function buildRelatedRows(entries: readonly JournalEntry[], isSettlingLine: (line: JournalLine) => boolean): RelatedRow[] {
  return entries.flatMap((entry) => {
    const tagged = entry.lines.filter((l) => l.settlementBatchId !== null)
    const settling = tagged.filter(isSettlingLine)
    const others = tagged.filter((l) => !isSettlingLine(l))
    const rows: RelatedRow[] = settling.map((l) => ({ key: `${entry.id}:${l.id}`, entry, amount: l.amount, settlingLine: l }))
    if (others.length > 0) {
      rows.unshift({ key: `${entry.id}`, entry, amount: sideTotal(others), settlingLine: null })
    }
    return rows
  })
}

export interface SettleRelatedDialogProps {
  batchName: string
  /** バッチのタグが付いた仕訳 */
  entries: readonly JournalEntry[]
  /** クローズ時の自動仕訳の仕訳id */
  closeEntryIds: readonly number[]
  /** 精算で紐づけた行(残高を減らす側の行)か。解除できるのはこの行だけ */
  isSettlingLine: (line: JournalLine) => boolean
  /** 起票者(仕訳の世帯メンバー)の名前を、idから引く */
  memberNameOf: (householdMemberId: number) => string
  submitting: boolean
  onOpenEntry: (entryId: number) => void
  onUnlink: (entryId: number, lineId: number) => void
  onClose: () => void
}

/**
 * 「このバッチの仕訳」ダイアログ(計画Issue #342)。以前は右のパネルの最下部にあった、バッチに紐づく行の一覧を、
 * 固定バーの精算バッチの隣のボタンから開くダイアログに移した。残高を減らす側の行は「紐づけを解除」(2回押して確定)で
 * タグだけを外せる(仕訳は削除せず、行は候補に戻る)。何の仕訳か分かるよう、日付・出どころ・起票者・摘要・コメント・金額を出し、行のどこを押しても(解除の欄を除く)仕訳の詳細を開く。
 */
export function SettleRelatedDialog({
  batchName,
  entries,
  closeEntryIds,
  isSettlingLine,
  memberNameOf,
  submitting,
  onOpenEntry,
  onUnlink,
  onClose,
}: SettleRelatedDialogProps) {
  const [confirmingLineId, setConfirmingLineId] = useState<number | null>(null)
  const rows = buildRelatedRows(entries, isSettlingLine)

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
                  <th>出どころ</th>
                  <th>起票者</th>
                  <th>摘要</th>
                  <th>コメント</th>
                  <th className="split-settle__num">金額</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ key, entry, amount, settlingLine }) => (
                  <tr key={key} className="split-settle__row-click" onClick={() => onOpenEntry(entry.id)}>
                    <td className="split-settle__nowrap">{entry.entryDate}</td>
                    <td>
                      <EntrySourceTag entry={entry} />
                    </td>
                    <td className="split-settle__nowrap">{memberNameOf(entry.householdMemberId)}</td>
                    <td>
                      <button type="button" className="split-settle__link" onClick={() => onOpenEntry(entry.id)}>
                        {entry.memo === null || entry.memo === '' ? '(摘要なし)' : entry.memo}
                      </button>
                      {closeEntryIds.includes(entry.id) && <span className="split-settle__badge">自動仕訳</span>}
                    </td>
                    <td>{entry.comment ?? ''}</td>
                    <td className="split-settle__num">{formatCurrency(amount, 'JPY')}</td>
                    {/* 解除の操作は、行全体のクリック(詳細の表示)の対象から外す */}
                    <td onClick={(e) => e.stopPropagation()}>
                      {settlingLine !== null &&
                        (confirmingLineId === settlingLine.id ? (
                          <span className="split-settle__confirm">
                            <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirmingLineId(null)}>
                              やめる
                            </button>
                            <button
                              type="button"
                              className="split-settle__btn split-settle__btn--small split-settle__btn--danger"
                              disabled={submitting}
                              onClick={() => {
                                setConfirmingLineId(null)
                                onUnlink(entry.id, settlingLine.id)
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
                            onClick={() => setConfirmingLineId(settlingLine.id)}
                          >
                            紐づけを解除
                          </button>
                        ))}
                    </td>
                  </tr>
                ))}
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
