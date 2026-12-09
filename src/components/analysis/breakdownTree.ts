import { useState } from 'react'

/** 開閉できる木の行(費用の内訳・月次の推移で共通) */
interface TreeNode<T> {
  key: string
  children?: T[]
}

/** 木のうち、開いているグループの子まで含めて、上から順に並べた行にする */
export function flattenVisible<T extends TreeNode<T>>(
  nodes: readonly T[],
  expanded: ReadonlySet<string>,
  depth = 0,
): { node: T; depth: number }[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.children && expanded.has(node.key) ? flattenVisible(node.children, expanded, depth + 1) : []),
  ])
}

/** 開いている行の管理。最初はすべて閉じている */
export function useExpandedKeys() {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const collapseAll = () => setExpanded(new Set())
  return { expanded, toggle, collapseAll }
}
