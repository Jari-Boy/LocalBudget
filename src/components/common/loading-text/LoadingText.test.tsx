// @vitest-environment jsdom
/**
 * LoadingText(画面・タブの切り替え時に出す「読み込み中」の文、計画Issue #421)のコンポーネントテスト。
 * 画面ごとにクラスの無い <p role="status"> で出していたため、既定の大きさで浮いて見えた。
 * 共通部品にして、role="status" と文言を保ち、共通のクラスが付くことを検証する(見た目は CSS の責務)。
 * 外部依存: なし(DOM のみ)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { LoadingText } from './LoadingText'

afterEach(cleanup)

describe('LoadingText', () => {
  it('文言を role="status" で出す', () => {
    render(<LoadingText>読み込み中...</LoadingText>)

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中...')
  })

  it('共通のクラス loading-text が付く', () => {
    render(<LoadingText>読み込み中...</LoadingText>)

    expect(screen.getByRole('status')).toHaveClass('loading-text')
  })
})
