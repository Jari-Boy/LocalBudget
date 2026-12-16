import type { KeyboardEvent } from 'react'

/** 入力部品(欄・選択欄・編集できる領域)のセレクタ。そこにフォーカスがあるときの Ctrl+Delete は、ブラウザ標準の「次の単語を削除」を優先する */
const FIELD_SELECTOR = 'input,textarea,select,[contenteditable="true"]'

export interface EditCommandKeysOptions {
  /** Ctrl(Cmd)+Enter。入力欄の中でも効く。保存が押せない状態かどうかの判断は、呼び出し側(保存の処理)が持つ */
  onSave?: () => void
  /** Esc。他の部品(選択欄・メニューなど)が処理済み(preventDefault)の Esc は無視する */
  onCancel?: () => void
  /** Ctrl(Cmd)+Delete。入力欄・選択欄の外にフォーカスがあるときだけ。呼び出し側は、削除の確認を開くだけにする */
  onDelete?: () => void
}

/**
 * 仕訳の編集画面の共通のキー操作(計画Issue #411)。保存は Ctrl+Enter、キャンセルは Esc、仕訳の削除は Ctrl+Delete。
 * 編集画面のルート要素の onKeyDown から呼ぶ。渡さなかった操作のキーは握りつぶさない。
 * 反応しない場合: 日本語入力の変換中、ルートの中の入れ子のダイアログ(確認など)の中、
 * 他の部品が処理済み(Esc・Ctrl+Delete。選択欄のポップアップを閉じる Esc などを奪わないため)。
 * フックではない普通の関数なので、早期 return の後ろなど、フックを置けない場所からも呼べる(画面が状態を持たずに使える)。
 */
export function handleEditCommandKey(event: KeyboardEvent<HTMLElement>, { onSave, onCancel, onDelete }: EditCommandKeysOptions): void {
  if (event.nativeEvent.isComposing || event.keyCode === 229) return
  const target = event.target as HTMLElement
  const root = event.currentTarget
  const dialog = target.closest('[role="dialog"],[aria-modal="true"]')
  if (dialog !== null && dialog !== root && root.contains(dialog)) return
  const mod = event.ctrlKey || event.metaKey

  if (mod && !event.shiftKey && !event.altKey && event.key === 'Enter') {
    if (onSave === undefined) return
    event.preventDefault()
    onSave()
  } else if (mod && !event.shiftKey && !event.altKey && event.key === 'Delete') {
    if (onDelete === undefined || event.defaultPrevented || target.closest(FIELD_SELECTOR) !== null) return
    event.preventDefault()
    onDelete()
  } else if (event.key === 'Escape' && !mod) {
    if (onCancel === undefined || event.defaultPrevented) return
    event.preventDefault()
    onCancel()
  }
}

/** handleEditCommandKey を、編集画面のルート要素の onKeyDown に渡す形にしたフック */
export function useEditCommandKeys(options: EditCommandKeysOptions): { onKeyDown: (event: KeyboardEvent<HTMLElement>) => void } {
  return { onKeyDown: (event) => handleEditCommandKey(event, options) }
}
