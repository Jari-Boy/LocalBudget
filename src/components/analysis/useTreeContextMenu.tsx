import { useState, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { TreeContextMenu, type TreeContextMenuSection } from '../common/tree-table/TreeContextMenu'

/** 開閉できる木の行(費用の内訳・月次の推移で共通) */
interface MenuTreeNode<T> {
  key: string
  name: string
  children?: T[]
}

/** 行と、その配下にあるグループ(childrenを持つ行)すべてのkey */
function groupKeysOf<T extends MenuTreeNode<T>>(node: T): string[] {
  if (!node.children) return []
  return [node.key, ...node.children.flatMap(groupKeysOf)]
}

/**
 * 費用の内訳・月次の推移の表の、右クリックの展開・折りたたみのメニュー(計画Issue #339)。
 * マスタの一覧(TreeTable)と同じメニュー(TreeContextMenu)で、グループの行ではそのグループ内の「すべて展開・折りたたむ」と
 * 表全体の「すべてのグループを展開・折りたたむ」、合計の行(node=null)では表全体の項目だけを出す。
 * handlers(行)を行の要素に広げて使う(右クリック・Shift+F10・メニューキー)。menuElementを画面のどこかに置く。
 * 木の行(roots)と開閉の操作(setOpen)は呼び出し側のもの。
 */
export function useTreeContextMenu<T extends MenuTreeNode<T>>({
  roots,
  setOpen,
}: {
  roots: readonly T[]
  setOpen: (keys: readonly string[], open: boolean) => void
}) {
  const { t } = useTranslation('analysis')
  const [menu, setMenu] = useState<{ x: number; y: number; node: T | null } | null>(null)

  const handlers = (node: T | null) => {
    const open = (event: MouseEvent | KeyboardEvent, x: number, y: number) => {
      event.preventDefault()
      setMenu({ x, y, node })
    }
    return {
      onContextMenu: (event: MouseEvent) => open(event, event.clientX, event.clientY),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
        const rect = (event.target as HTMLElement).getBoundingClientRect()
        open(event, rect.left, rect.bottom)
      },
    }
  }

  let menuElement: ReactElement | null = null
  if (menu) {
    const node = menu.node
    const allKeys = roots.flatMap(groupKeysOf)
    const sections: TreeContextMenuSection[] = [
      ...(node === null
        ? []
        : [
            {
              heading: node.name,
              items: [
                { label: t('statements.menu.expand'), onSelect: () => setOpen(groupKeysOf(node), true) },
                { label: t('statements.menu.collapse'), onSelect: () => setOpen(groupKeysOf(node), false) },
              ],
            },
          ]),
      {
        items: [
          { label: t('statements.menu.expandAll'), onSelect: () => setOpen(allKeys, true) },
          { label: t('statements.menu.collapseAll'), onSelect: () => setOpen(allKeys, false) },
        ],
      },
    ]
    menuElement = (
      <TreeContextMenu
        x={menu.x}
        y={menu.y}
        ariaLabel={node === null ? t('statements.menu.label') : t('statements.menu.groupLabel', { name: node.name })}
        sections={sections}
        onClose={() => setMenu(null)}
      />
    )
  }

  return { handlers, menuElement }
}
