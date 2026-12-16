/**
 * 画面の中に出すエラー・注意・案内・完了の文の共通部品(計画Issue #421)。
 * 画面ごとに別のクラスで作っていた文(import-error など)を、見た目の定義を共通側に置いて1つにまとめる。
 * - variant: error(危険色)/ warning(黄)/ info(案内)/ success(完了)
 * - display: block は枠付きの帯、inline は行の中の文字色だけ
 * 色・文字サイズ・余白は design/tokens.css のトークンで決める(InlineMessage.css)。
 */
import type { ReactNode } from 'react'
import './InlineMessage.css'

export type InlineMessageVariant = 'error' | 'warning' | 'info' | 'success'
export type InlineMessageDisplay = 'block' | 'inline'

/** 部品を使えない複合のクラス(パネルの見出し・段落など)でも、同じ見た目にするためのクラス名 */
export function inlineMessageClassName(variant: InlineMessageVariant, display: InlineMessageDisplay = 'block'): string {
  return `inline-message inline-message--${variant} inline-message--${display}`
}

interface Props {
  variant: InlineMessageVariant
  /** 既定は block(枠付きの帯)。行の中の短い文は inline */
  display?: InlineMessageDisplay
  /** 要素の種類。既定は block が div、inline が span */
  as?: 'div' | 'p' | 'span' | 'ul'
  role?: 'alert' | 'status'
  className?: string
  'aria-label'?: string
  children: ReactNode
}

export function InlineMessage({ variant, display = 'block', as, role, className, children, ...rest }: Props) {
  const Tag = as ?? (display === 'block' ? 'div' : 'span')
  const classes = [inlineMessageClassName(variant, display), className].filter(Boolean).join(' ')
  return (
    <Tag className={classes} role={role} aria-label={rest['aria-label']}>
      {children}
    </Tag>
  )
}
