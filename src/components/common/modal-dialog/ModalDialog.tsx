import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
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

/** ダイアログを閉じてフォーカスを戻している間だけ、戻し先の要素に付ける属性 */
export const RESTORING_FOCUS_ATTRIBUTE = 'data-restoring-focus'

/** 開いているダイアログの順(末尾が一番上)。Escapeは一番上だけが受け取る */
const stack: string[] = []

/**
 * 読み物を出すダイアログの土台(計画Issue #339)。閉じるボタン・Escape・背景のクリックで閉じる。
 * 重ねて開いたときは一番上だけがEscapeで閉じる。Escapeはキャプチャ段階で受けて処理済みにし、背後の画面の
 * 「Escで選択を全解除」に届かせない。Tabはダイアログの中を巡る。長い中身をキーボードでスクロールできるよう、
 * 本体もフォーカスできる。開くと「閉じる」にフォーカスを置き、閉じると
 * 開く前の要素へ戻す。仕訳の詳細(割勘・精算・分析)と、分析の「対象の仕訳行」で共用する。
 *
 * 画面の直下(body)に出す(計画Issue #403)。右の詳細パネルのような position: sticky の親は独立した重なりの層を作り、
 * その中のダイアログは、中の z-index を大きくしても、層の外にある固定のタブ行・絞り込み欄より手前に出せない(関連仕訳の追加の
 * ダイアログの上部が、仕訳一覧の絞り込み欄に隠れていた)。React のイベントは親へ届くままなので、呼び出し側の作りは変わらない。
 */
export function ModalDialog({ title, children, onClose, width = 'medium', actions }: ModalDialogProps) {
  const id = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    stack.push(id)
    const onKeyDown = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return
      // 別の部品のダイアログ(仕訳の編集ダイアログなど。この土台を使わない aria-modal の dialog)が上に重なっているときは、
      // その中のキーはそのダイアログに任せる。ここで受けると、下のこのダイアログが先に閉じてしまう
      const inOtherDialog = event.target instanceof Element ? event.target.closest('[aria-modal="true"]') : null
      if (inOtherDialog !== null && inOtherDialog !== dialogRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || dialogRef.current === null) return
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      )
      if (focusable.length === 0) return
      event.preventDefault()
      const current = focusable.indexOf(document.activeElement as HTMLElement)
      const next = event.shiftKey ? (current <= 0 ? focusable.length - 1 : current - 1) : (current + 1) % focusable.length
      focusable[next].focus()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      stack.splice(stack.indexOf(id), 1)
      if (opener?.isConnected) {
        // 閉じて戻すフォーカスであることを示す(受け取る側が、ツールチップを出し直さないようにするため)
        opener.setAttribute(RESTORING_FOCUS_ATTRIBUTE, '')
        opener.focus()
        opener.removeAttribute(RESTORING_FOCUS_ATTRIBUTE)
      }
    }
  }, [id])

  return createPortal(
    <div
      className="modal-dialog__backdrop"
      data-testid="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} className={`modal-dialog modal-dialog--${width}`}>
        <h2 className="modal-dialog__title">{title}</h2>
        <div className="modal-dialog__body" tabIndex={0}>
          {children}
        </div>
        <div className="modal-dialog__actions">
          {actions}
          <button ref={closeRef} type="button" className="modal-dialog__button" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
