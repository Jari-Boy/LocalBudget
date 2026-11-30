import { useEffect, useRef } from 'react'
import '../confirm-dialog/ConfirmDialog.css'
import './ErrorDialog.css'

export interface ErrorDialogProps {
  /** ダイアログの名前(見出し)。例: 並べ替えに失敗しました */
  title: string
  message: string
  /** 原因(DBが返したメッセージなど)。折りたたんで置く。空なら原因の欄を出さない */
  detail?: string
  closeLabel?: string
  detailLabel?: string
  onClose: () => void
}

/**
 * 操作の失敗を知らせるダイアログ(計画Issue #326)。画面の上に出すと、一覧の下の方で作業していて気づけないため、
 * 画面の中央に出す。見た目は確認ダイアログ(ConfirmDialog)と同じ。Escapeキーで閉じ、開いた時点で閉じるボタンにフォーカスを置く。
 */
export function ErrorDialog({ title, message, detail = '', closeLabel = '閉じる', detailLabel = '原因を表示', onClose }: ErrorDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="confirm-dialog__backdrop">
      <div role="alertdialog" aria-modal="true" aria-label={title} className="confirm-dialog">
        <h2 className="confirm-dialog__title error-dialog__title">{title}</h2>
        <p className="confirm-dialog__message">{message}</p>
        {detail !== '' && (
          <details className="error-dialog__detail">
            <summary>{detailLabel}</summary>
            <p className="error-dialog__detail-text">{detail}</p>
          </details>
        )}
        <div className="confirm-dialog__actions">
          <button ref={closeRef} type="button" className="confirm-dialog__button confirm-dialog__button--primary" onClick={onClose}>
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
