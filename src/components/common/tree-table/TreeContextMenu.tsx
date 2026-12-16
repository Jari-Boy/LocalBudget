import { useEffect, useRef } from 'react'
import './TreeContextMenu.css'

export interface TreeContextMenuItem {
  label: string
  onSelect: () => void
  /** 項目名の右に併記するショートカットのキー(例: Ctrl+C)。表示だけで、キーの処理は呼び出し側が持つ(計画Issue #411) */
  shortcut?: string
  /** 選べない項目。薄く表示し、押しても操作せず、↑↓の移動からも外す(計画Issue #411) */
  disabled?: boolean
}

export interface TreeContextMenuSection {
  /** 項目のまとまりの見出し(例: グループの名前)。省略すると見出しは出さない */
  heading?: string
  items: readonly TreeContextMenuItem[]
}

export interface TreeContextMenuProps {
  /** 画面(ビューポート)の座標。右クリックした位置、またはキーボードで開いた行の位置 */
  x: number
  y: number
  ariaLabel: string
  sections: readonly TreeContextMenuSection[]
  onClose: () => void
}

/**
 * ツリー表の右クリックのメニュー(計画Issue #322)。開いたら最初の項目にフォーカスを移し、↑↓・Home・Endで項目を移動、
 * Escで閉じて元のフォーカスに戻す。メニューの外を押す・Tabを押すと閉じる。項目を選ぶと、操作を実行してから閉じる。
 * 表示用の汎用部品で、何を開閉するかは呼び出し側(TreeTable)が項目として渡す。
 */
export function TreeContextMenu({ x, y, ariaLabel, sections, onClose }: TreeContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      // メニューを閉じたら、開く前にフォーカスがあった場所へ戻す(消えた要素には戻さない)
      if (opener?.isConnected) opener.focus()
    }
    // 開いている間だけ登録する(onCloseは呼び出し側の再描画で変わるが、登録のやり直しは不要)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (next: number) => {
      event.preventDefault()
      items[(next + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') focusAt(index + 1)
    else if (event.key === 'ArrowUp') focusAt(index - 1)
    else if (event.key === 'Home') focusAt(0)
    else if (event.key === 'End') focusAt(items.length - 1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Tab') onClose()
  }

  return (
    <div
      ref={menuRef}
      className="tree-context-menu"
      role="menu"
      aria-label={ariaLabel}
      style={{ left: x, top: y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {sections.map((section, sectionIndex) => (
        <div key={sectionIndex} role="group" aria-label={section.heading} className="tree-context-menu__section">
          {section.heading !== undefined && (
            <div className="tree-context-menu__heading" aria-hidden="true">
              {section.heading}
            </div>
          )}
          {section.items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="tree-context-menu__item"
              disabled={item.disabled}
              onClick={() => {
                item.onSelect()
                onClose()
              }}
            >
              <span>{item.label}</span>
              {item.shortcut !== undefined && <span className="tree-context-menu__shortcut">{item.shortcut}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
