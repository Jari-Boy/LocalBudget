import { useLayoutEffect, useState, type ReactNode } from 'react'
import { useElementHeight } from '../common/sticky/useElementHeight'
import './StickyBanners.css'

/**
 * 画面の上部に固定する警告の置き場(計画Issue #413)。複数タブの警告・外部更新の警告のように、
 * 「変更が保存されない」ことを知らせる警告を、スクロールしても見え続けるようにまとめて固定する。
 * 2本が同時に出ても、1つのコンテナの中で縦に並ぶため重ならない(折り返しで高さが変わっても同じ)。
 *
 * コンテナの高さは CSS 変数 `--sticky-banner-h` として文書のルートに入れる。タブ・表の見出しなど、
 * 画面の上端(top: 0)に固定している他の要素は、この変数の分だけ下にずらしてバナーの下に潜り込まないようにする。
 */
export function StickyBanners({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const height = useElementHeight(element)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--sticky-banner-h', `${height}px`)
    return () => {
      root.style.removeProperty('--sticky-banner-h')
    }
  }, [height])

  return (
    <div className="sticky-banners" ref={setElement}>
      {children}
    </div>
  )
}
