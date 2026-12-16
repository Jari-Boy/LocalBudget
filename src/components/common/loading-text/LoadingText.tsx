/**
 * 画面・タブの切り替え時に出す「読み込み中」の文の共通部品(計画Issue #421)。
 * 見た目(文字の大きさ・色・余白)は LoadingText.css が持ち、画面のCSSに依存しない。
 */
import type { ReactNode } from 'react'
import './LoadingText.css'

export function LoadingText({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="loading-text">
      {children}
    </p>
  )
}
