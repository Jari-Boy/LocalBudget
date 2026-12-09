import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import './ConfirmDialog.css'

export interface ConfirmDialogProps {
  /** ダイアログの名前(見出し) */
  title: string
  /** 説明文。文字列に改行コード(バックスラッシュn)があれば、その位置で行を分けて表示する */
  message: ReactNode
  /** 実行ボタンの文言(「破棄する」「上書きする」など、押すと何が起きるかが分かる動詞) */
  confirmLabel: string
  cancelLabel?: string
  /** 実行のほかの選択肢(例: 「すべて上書きする」「キャンセル」のほかに「未設定の科目だけ設定」)。渡すと、並びは「この選択肢・実行・キャンセル」になり、穏やかなこの選択肢が主のボタンになる */
  alternative?: { label: string; onClick: () => void }
  /** 実行の最中。二重に押せないようにする */
  busy?: boolean
  /** 開いた時点で実行ボタンにフォーカスを置く(Enterで実行できる。計画Issue #237 の「変更を破棄しますか?」) */
  focusConfirm?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * はい/いいえの確認ダイアログ(計画Issue #231 フェーズ3)。取り消せない操作(一時保存の破棄・上書き)の前に使う。
 * Escapeキーでキャンセルになる。見た目は未保存の警告(UnsavedChangesDialog)と同じ。alternativeを渡すと3択になり、
 * 実行(破壊的になりうる操作)ではなく、穏やかな選択肢を主のボタンにして先頭に置く(計画Issue #339 フェーズC: 一括設定の
 * 「未設定の科目だけ設定・すべて上書きする・キャンセル」)。
 */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'キャンセル', alternative, busy = false, focusConfirm = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focusConfirm) confirmRef.current?.focus()
  }, [focusConfirm])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  const cancelButton = (
    <button type="button" className="confirm-dialog__button" onClick={onCancel}>
      {cancelLabel}
    </button>
  )

  return (
    <div className="confirm-dialog__backdrop">
      <div role="dialog" aria-modal="true" aria-label={title} className={alternative ? 'confirm-dialog confirm-dialog--wide' : 'confirm-dialog'}>
        <h2 className="confirm-dialog__title">{title}</h2>
        <p className="confirm-dialog__message">
          {typeof message === 'string'
            ? message.split('\n').map((line, index) => (
                <Fragment key={index}>
                  {index > 0 && <br />}
                  {line}
                </Fragment>
              ))
            : message}
        </p>
        <div className="confirm-dialog__actions">
          {/* 2択は「キャンセル・実行」、3択(alternativeあり)は「alternative・実行・キャンセル」の順 */}
          {!alternative && cancelButton}
          {alternative && (
            <button type="button" className="confirm-dialog__button confirm-dialog__button--primary" disabled={busy} onClick={alternative.onClick}>
              {alternative.label}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            className={alternative ? 'confirm-dialog__button' : 'confirm-dialog__button confirm-dialog__button--primary'}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          {alternative && cancelButton}
        </div>
      </div>
    </div>
  )
}
