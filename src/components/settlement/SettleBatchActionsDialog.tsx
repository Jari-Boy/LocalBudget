import { useState } from 'react'
import type { CreateJournalEntryInput } from '../../domain/journal/JournalEntry'
import type { SettlementBatchDeletionPlan } from '../../domain/settlement-batch/planSettlementBatchDeletion'
import type { SettlementBatchSummary } from '../../domain/settlement-batch/summarizeSettlementBatch'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import './SplitSettleScreen.css'

export interface SettleBatchActionsDialogProps {
  summary: SettlementBatchSummary
  /** クローズ時の自動仕訳の件数(再オープンで削除する) */
  closeEntryCount: number
  /** 残高があるままクローズするときに自動で作る振替仕訳(確認に内容を見せる) */
  closePreview: readonly Pick<CreateJournalEntryInput, 'lines'>[]
  accountName: (id: number) => string
  deletion: SettlementBatchDeletionPlan
  /** 振替仕訳の取引日(確認の表示用) */
  today: string
  submitting: boolean
  error: string
  onRename: (name: string) => void
  onClose: () => void
  onReopen: () => void
  onDelete: () => void
  /** ダイアログを閉じる */
  onDismiss: () => void
}

/**
 * 精算バッチの操作ダイアログ(計画Issue #342)。以前は選んだバッチの右のパネルにあった、バッチ名の変更・クローズ・再オープン・
 * 削除を、一覧の行のメニュー(「操作」)から開くダイアログに移した。作業画面は紐づける行を選ぶことに集中させるため。
 * クローズ(残高があるときは振替仕訳の確認つき)と削除は、これまでどおり2回押して確定する。精算済み(クローズ済み)のバッチは、
 * 再オープンとバッチ名の変更だけを出し、削除は出さない。
 */
export function SettleBatchActionsDialog({
  summary,
  closeEntryCount,
  closePreview,
  accountName,
  deletion,
  today,
  submitting,
  error,
  onRename,
  onClose,
  onReopen,
  onDelete,
  onDismiss,
}: SettleBatchActionsDialogProps) {
  const batch = summary.batch
  const [name, setName] = useState(batch.name)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const commitName = () => {
    const next = name.trim()
    if (next === '') setName(batch.name)
    else if (next !== batch.name) onRename(next)
  }

  return (
    <div className="split-settle__backdrop">
      <div role="dialog" aria-modal="true" aria-label="精算バッチの操作" className="split-settle__dialog split-settle__dialog--medium">
        <h2 className="split-settle__dialog-title">精算バッチの操作</h2>

        <div className="split-settle__field">
          <label className="split-settle__label" htmlFor="settle-batch-name">
            バッチ名
          </label>
          <input
            id="settle-batch-name"
            className="split-settle__control"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
          />
        </div>

        <div className="split-settle__section">
          <h3 className="split-settle__h3">バッチのクローズ</h3>
          {!batch.isActive ? (
            <>
              <p className="split-settle__note">
                {closeEntryCount > 0
                  ? `再オープンすると、クローズ時の自動仕訳(${closeEntryCount}件)を削除し、バッチの残高を元に戻して、未精算に戻します。`
                  : '再オープンすると未精算に戻り、また選択欄で選べるようになります。'}
              </p>
              <div>
                <button type="button" className="split-settle__btn split-settle__btn--small" disabled={submitting} onClick={onReopen}>
                  {closeEntryCount > 0 ? '再オープンして自動仕訳を削除' : '再オープンする'}
                </button>
              </div>
            </>
          ) : confirmingClose && closePreview.length > 0 ? (
            <div className="split-settle__close-confirm">
              <p className="split-settle__note split-settle__note--warn-text">
                <strong>残高があります。</strong>
                クローズすると、残りの残高を雑損失・雑収入へ振り替える仕訳を自動で作り、残高を0にして精算済みに移します。
              </p>
              <div className="split-settle__close-preview">
                <span className="split-settle__label">作成される仕訳(取引日 {today})</span>
                {closePreview.map((e, i) => {
                  const debit = e.lines.find((l) => l.side === 'debit')
                  const credit = e.lines.find((l) => l.side === 'credit')
                  return (
                    <div key={i} className="split-settle__close-preview-row">
                      <span>{`借方 ${accountName(debit?.accountId ?? 0)} / 貸方 ${accountName(credit?.accountId ?? 0)}`}</span>
                      <span className="split-settle__num">{formatCurrency(debit?.amount ?? 0, 'JPY')}</span>
                    </div>
                  )
                })}
              </div>
              <p className="split-settle__note">再オープンすると、この仕訳は削除されます。</p>
              <span className="split-settle__confirm">
                <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirmingClose(false)}>
                  やめる
                </button>
                <button
                  type="button"
                  className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
                  disabled={submitting}
                  onClick={onClose}
                >
                  仕訳を作ってクローズする
                </button>
              </span>
            </div>
          ) : (
            <>
              <p className="split-settle__note">
                クローズすると精算済みに移ります。
                {summary.isSettled ? '' : '残高があるときは、残りを雑損失・雑収入に振り替える仕訳を自動で作ります。'}
              </p>
              <div>
                <button
                  type="button"
                  className="split-settle__btn split-settle__btn--small"
                  disabled={submitting}
                  onClick={() => (summary.isSettled || closePreview.length === 0 ? onClose() : setConfirmingClose(true))}
                >
                  このバッチをクローズ
                </button>
              </div>
            </>
          )}
        </div>

        {batch.isActive && !summary.isSettled && (
          <div className="split-settle__section">
            <h3 className="split-settle__h3">バッチの削除</h3>
            {!deletion.deletable ? (
              <>
                <p className="split-settle__note">
                  {deletion.spansOtherBatches === true ? (
                    <>
                      この割勘の仕訳は、他の精算バッチ(別の相手)の行にもまたがる1件の仕訳のため、バッチ単位では削除できません。
                      <br />
                      履歴タブの「この割勘を取り消す」で、割勘ごと取り消してください。
                    </>
                  ) : (
                    <>
                      割勘仕訳以外の仕訳(精算で紐づけた仕訳や、手入力の仕訳)が紐づいているため、削除できません。
                      <br />
                      精算で紐づけた行は「このバッチの仕訳」の「紐づけを解除」で外せます。
                    </>
                  )}
                </p>
                <div>
                  <button type="button" className="split-settle__btn split-settle__btn--small split-settle__btn--danger" disabled>
                    このバッチを削除
                  </button>
                </div>
              </>
            ) : confirmingDelete ? (
              <>
                <p className="split-settle__note">
                  割勘仕訳{deletion.splitEntryIds.length}件とこのバッチを削除します。元の仕訳は削除しません。
                </p>
                <span className="split-settle__confirm">
                  <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirmingDelete(false)}>
                    やめる
                  </button>
                  <button
                    type="button"
                    className="split-settle__btn split-settle__btn--small split-settle__btn--danger-solid"
                    disabled={submitting}
                    onClick={onDelete}
                  >
                    本当に削除する
                  </button>
                </span>
              </>
            ) : (
              <div>
                <button
                  type="button"
                  className="split-settle__btn split-settle__btn--small split-settle__btn--danger-solid"
                  onClick={() => setConfirmingDelete(true)}
                >
                  このバッチを削除
                </button>
              </div>
            )}
          </div>
        )}

        {error !== '' && (
          <p role="alert" className="split-settle__error">
            {error}
          </p>
        )}
        <div className="split-settle__dialog-actions">
          <button type="button" className="split-settle__btn" onClick={onDismiss}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
