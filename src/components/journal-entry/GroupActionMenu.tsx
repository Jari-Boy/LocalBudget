import { useEffect, useRef, useState } from 'react'

export interface GroupActionDestination {
  groupId: number
  name: string
}

export interface GroupActionMenuProps {
  /** ボタンの名前(どの仕訳の操作か分かる文言) */
  label: string
  /** 移動先にできるグループ(自分のグループは含めない) */
  destinations: readonly GroupActionDestination[]
  /** 別のグループへ移す。groupId が null のときは新しいグループを作って移す */
  onMove: (targetGroupId: number | null) => void
  /** どのグループからも外す(仕訳そのものは消えない) */
  onRemove: () => void
  /**
   * チェックした行の「⋯」のとき、操作の対象になる件数(計画Issue #371)。渡すと、メニュー上部に「選択したN件が対象」と出し、
   * ボタンも一括操作できると分かる見た目にする。チェックしていない行(その1行だけが対象)では渡さない
   */
  selectedCount?: number
}

const MENU_WIDTH = 220

/**
 * 関連仕訳の行末の「⋯」メニュー(計画Issue #364)。「別のグループへ移動」(押すと移動先のグループの一覧に替わる)と
 * 「関連から外す」を、行ごとのボタンを並べずに1つのボタンにまとめる。表の枠(横スクロール)に切られないよう、
 * メニューはボタンの位置から position: fixed で出す。外を押す・Esc・スクロール・リサイズで閉じる。
 */
export function GroupActionMenu({ label, destinations, onMove, onRemove, selectedCount }: GroupActionMenuProps) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const [step, setStep] = useState<'root' | 'move'>('root')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = position !== null

  const close = () => {
    setPosition(null)
    setStep('root')
  }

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
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open, step])

  const toggle = () => {
    if (open) return close()
    const rect = buttonRef.current?.getBoundingClientRect()
    const left = rect ? Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)) : 8
    setPosition({ top: rect ? rect.bottom + 4 : 0, left })
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={selectedCount === undefined ? 'group-action-menu__button' : 'group-action-menu__button group-action-menu__button--selected'}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        ⋯
      </button>
      {position && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          className="group-action-menu"
          style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              close()
              buttonRef.current?.focus()
            }
          }}
        >
          {selectedCount !== undefined && <div className="group-action-menu__target">選択した{selectedCount}件が対象</div>}
          {step === 'root' ? (
            <>
              <button type="button" role="menuitem" className="group-action-menu__item" onClick={() => setStep('move')}>
                別のグループへ移動
              </button>
              <button
                type="button"
                role="menuitem"
                className="group-action-menu__item group-action-menu__item--danger"
                onClick={() => {
                  close()
                  onRemove()
                }}
              >
                関連から外す
              </button>
            </>
          ) : (
            <>
              <div className="group-action-menu__heading">移動先のグループ</div>
              {destinations.map((destination) => (
                <button
                  key={destination.groupId}
                  type="button"
                  role="menuitem"
                  className="group-action-menu__item"
                  onClick={() => {
                    close()
                    onMove(destination.groupId)
                  }}
                >
                  {destination.name}
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                className="group-action-menu__item group-action-menu__item--new"
                onClick={() => {
                  close()
                  onMove(null)
                }}
              >
                ＋ 新しいグループを作って移動
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
