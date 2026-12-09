import { useEffect, useId, useRef, type ReactNode } from 'react'
import './ModalDialog.css'

export interface ModalDialogProps {
  /** ダイアログの名前(見出し) */
  title: string
  children: ReactNode
  onClose: () => void
  /** 幅。省略時は読み物の幅(medium)。仕訳の詳細のような横に広い表は wide */
  width?: 'medium' | 'wide'
  /** 「閉じる」の左に置く操作(例: 「仕訳を編集」) */
  actions?: ReactNode
}

/** 開いているダイアログの順(末尾が一番上)。Escapeは一番上だけが受け取る */
const stack: string[] = []

/**
 * 読み物を出すダイアログの土台(計画Issue #339)。閉じるボタン・Escape・背景のクリックで閉じる。
 * 重ねて開いたときは一番上だけがEscapeで閉じる。開くと「閉じる」にフォーカスを置き、閉じると
 * 開く前の要素へ戻す。仕訳の詳細(割勘・精算・分析)と、分析の「対象の仕訳行」で共用する。
 */
export function ModalDialog({ title, children, onClose, width = 'medium', actions }: ModalDialogProps) {
  const id = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    stack.push(id)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || stack[stack.length - 1] !== id) return
      event.preventDefault()
      onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      stack.splice(stack.indexOf(id), 1)
      if (opener?.isConnected) opener.focus()
    }
  }, [id])

  return (
    <div
      className="modal-dialog__backdrop"
      data-testid="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className={`modal-dialog modal-dialog--${width}`}>
        <h2 className="modal-dialog__title">{title}</h2>
        <div className="modal-dialog__body">{children}</div>
        <div className="modal-dialog__actions">
          {actions}
          <button ref={closeRef} type="button" className="modal-dialog__button" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
