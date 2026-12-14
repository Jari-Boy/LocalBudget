// @vitest-environment jsdom
/**
 * ResetColumnsButton(表の「列幅を初期値に戻す」ボタン、計画Issue #392)のコンポーネントテスト。
 * 仕訳一覧・割勘・精算で同じ部品を使い、見た目と表示条件(常に表示し、列幅が初期値のときは無効)をそろえることを検証する。
 * 外部依存: なし(DOM のみ)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResetColumnsButton } from './ResetColumnsButton'

afterEach(cleanup)

describe('ResetColumnsButton', () => {
  it('列幅が初期値のときも表示され、無効になる', () => {
    render(<ResetColumnsButton isDefault onReset={() => {}} />)

    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeDisabled()
  })

  it('列幅を変えているときは有効で、押すと onReset が呼ばれる', () => {
    const onReset = vi.fn()
    render(<ResetColumnsButton isDefault={false} onReset={onReset} />)

    const button = screen.getByRole('button', { name: '列幅を初期値に戻す' })
    expect(button).toBeEnabled()
    fireEvent.click(button)

    expect(onReset).toHaveBeenCalledTimes(1)
  })

  it('共通の見た目のクラス(reset-columns-button)を持つ', () => {
    render(<ResetColumnsButton isDefault onReset={() => {}} />)

    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toHaveClass('reset-columns-button')
  })
})
