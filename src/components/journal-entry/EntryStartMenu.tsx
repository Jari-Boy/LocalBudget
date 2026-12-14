import { useEffect, useRef, useState } from 'react'
import type { EntryStartMode } from './deriveEntryFromExisting'
import './EntryStartMenu.css'

export interface EntryStartMenuProps {
  /** 相殺できるか。できないときは、相殺の項目を無効にして理由を出す */
  reversible: { ok: true } | { ok: false; reason: string }
  /** 項目を選んだとき。メニューは閉じてから呼ぶ */
  onPick: (mode: EntryStartMode) => void
  /** 仕訳から定期仕訳を作れるか。できないときは、その項目を無効にして理由を出す */
  ruleCheck: { allowed: true } | { allowed: false; reason: string }
  /** 「定期仕訳にする」を選んだとき(定期仕訳の作成ダイアログを開く) */
  onCreateRule: () => void
  disabled?: boolean
}

const MENU_WIDTH = 260

const ITEMS: ReadonlyArray<{ mode: EntryStartMode; label: string }> = [
  { mode: 'copy', label: '同じ内容で起票(金額あり)' },
  { mode: 'copyWithoutAmount', label: '同じ内容で起票(金額なし)' },
  { mode: 'copyLinked', label: '関連仕訳として起票' },
  { mode: 'reverse', label: '打ち消す仕訳を起票(相殺)' },
]

/**
 * 確定済みの仕訳の詳細にある「この仕訳から起票」のメニュー(計画Issue #385)。同じ内容でのコピー(金額あり・なし)と、
 * 打ち消す仕訳(相殺)と、仕訳から定期仕訳のルールを作る「定期仕訳にする」(計画Issue #180)を、操作行のボタンを増やさずに1つのボタンにまとめる。選ぶと、下書きを作らず「新規仕訳」の
 * フォームへ展開する(展開は deriveEntryFromExisting)。メニューは操作行の枠に切られないよう、ボタンの位置から
 * position: fixed で出す。外を押す・Esc・スクロール・リサイズで閉じる。↑↓で項目を移れる。
 */
export function EntryStartMenu({ reversible, onPick, ruleCheck, onCreateRule, disabled = false }: EntryStartMenuProps) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = position !== null

  const close = () => setPosition(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      close()
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [open])

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
  }, [open])

  const toggle = () => {
    if (open) return close()
    const rect = buttonRef.current?.getBoundingClientRect()
    const left = rect ? Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8)) : 8
    setPosition({ top: rect ? rect.bottom + 4 : 0, left })
  }

  const moveFocus = (step: 1 | -1) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])]
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    items[(current + step + items.length) % items.length].focus()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="journal-screen__button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
      >
        この仕訳から起票
        <span aria-hidden="true">▾</span>
      </button>
      {position && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="この仕訳から起票"
          className="entry-start-menu"
          style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              close()
              buttonRef.current?.focus()
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              moveFocus(event.key === 'ArrowDown' ? 1 : -1)
            }
          }}
        >
          {ITEMS.map((item) => {
            const blocked = item.mode === 'reverse' && !reversible.ok
            return (
              <button
                key={item.mode}
                type="button"
                role="menuitem"
                className="entry-start-menu__item"
                disabled={blocked}
                onClick={() => {
                  close()
                  onPick(item.mode)
                }}
              >
                {item.label}
                {blocked && !reversible.ok && <span className="entry-start-menu__reason">{reversible.reason}</span>}
              </button>
            )
          })}
          <button
            type="button"
            role="menuitem"
            className="entry-start-menu__item entry-start-menu__item--separated"
            disabled={!ruleCheck.allowed}
            onClick={() => {
              close()
              onCreateRule()
            }}
          >
            定期仕訳にする
            {!ruleCheck.allowed && <span className="entry-start-menu__reason">{ruleCheck.reason}</span>}
          </button>
        </div>
      )}
    </>
  )
}
