// @vitest-environment jsdom
/**
 * InlineMessage(画面の中に出すエラー・注意・案内・完了の文、計画Issue #421)のコンポーネントテスト。
 * 画面ごとに別々のクラスで作っていたメッセージを共通部品にまとめ、種類(variant)と表示(block/inline)が
 * クラス名で表れること、role・文言・追加のクラスが保たれることを検証する。
 * 見た目そのもの(文字サイズ・色)は CSS の責務で、ここでは検証しない。定義の有無は undefinedClasses.test.ts が見る。
 * 外部依存: なし(DOM のみ)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { InlineMessage, inlineMessageClassName } from './InlineMessage'

afterEach(cleanup)

describe('InlineMessage', () => {
  it('文言と role をそのまま出す', () => {
    render(<InlineMessage variant="error" role="alert">読み込めませんでした</InlineMessage>)

    expect(screen.getByRole('alert')).toHaveTextContent('読み込めませんでした')
  })

  it.each(['error', 'warning', 'info', 'success'] as const)('variant=%s は種類のクラスが付く', (variant) => {
    render(<InlineMessage variant={variant} role="status">本文</InlineMessage>)

    expect(screen.getByRole('status')).toHaveClass('inline-message', `inline-message--${variant}`)
  })

  it('表示の既定は block で、枠付きの div になる', () => {
    render(<InlineMessage variant="info" role="status">本文</InlineMessage>)

    const element = screen.getByRole('status')
    expect(element.tagName).toBe('DIV')
    expect(element).toHaveClass('inline-message--block')
  })

  it('display=inline は文字色だけの span になる', () => {
    render(<InlineMessage variant="error" display="inline" role="alert">未選択</InlineMessage>)

    const element = screen.getByRole('alert')
    expect(element.tagName).toBe('SPAN')
    expect(element).toHaveClass('inline-message--inline')
  })

  it('as で要素の種類を選べる', () => {
    render(<InlineMessage variant="error" as="p" role="alert">本文</InlineMessage>)

    expect(screen.getByRole('alert').tagName).toBe('P')
  })

  it('追加の className と aria-label を受け取る', () => {
    render(
      <InlineMessage variant="warning" role="status" className="extra" aria-label="取込済み">
        本文
      </InlineMessage>,
    )

    expect(screen.getByRole('status', { name: '取込済み' })).toHaveClass('inline-message', 'extra')
  })

  it('子に箇条書きを置ける(残高が合わない期間の案内)', () => {
    render(
      <InlineMessage variant="error" role="alert">
        <p>帳簿と明細の残高が合いません</p>
        <ul>
          <li>2025-05-28〜2025-06-03: ¥1,000</li>
        </ul>
      </InlineMessage>,
    )

    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent('¥1,000')
  })
})

describe('inlineMessageClassName', () => {
  it('部品を使えない複合のクラス(パネルの見出しなど)にも、同じクラス名を渡せる', () => {
    expect(inlineMessageClassName('error', 'inline')).toBe('inline-message inline-message--error inline-message--inline')
    expect(inlineMessageClassName('info', 'block')).toBe('inline-message inline-message--info inline-message--block')
  })
})
