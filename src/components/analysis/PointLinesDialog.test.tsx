// @vitest-environment jsdom
/**
 * PointLinesDialog(グラフの月の点を押して開く内訳のダイアログ、計画Issue #409)のコンポーネントテスト。
 * 比較月があるときは「当期｜比較期」の切替を出し、押すとタイトルの月と本文(呼び出し側が側ごとに作る)が替わる。
 * 比較月が無い(比較なし)ときは切替を出さない。閉じると呼び出し側へ通知する。外部依存: i18next(日本語の文言)のみ。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { PointLinesDialog } from './PointLinesDialog'

afterEach(cleanup)

function renderDialog(compareHeading: string | null, onClose = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <PointLinesDialog
        heading="2026年7月"
        compareHeading={compareHeading}
        renderBody={(side) => <p>{side === 'current' ? '当期の本文' : '比較期の本文'}</p>}
        onClose={onClose}
      />
    </I18nextProvider>,
  )
  return onClose
}

describe('PointLinesDialog', () => {
  it('最初は当期の月のタイトルと本文を出し、比較月があれば期間名の切替を出す', () => {
    renderDialog('2026年6月')
    const dialog = screen.getByRole('dialog', { name: '2026年7月の内訳' })
    expect(within(dialog).getByText('当期の本文')).toBeInTheDocument()
    const group = within(dialog).getByRole('group', { name: '表示する期間' })
    expect(within(group).getByRole('button', { name: '2026年7月' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('比較期を押すと、タイトルの月と本文が比較期に替わる', () => {
    renderDialog('2026年6月')
    fireEvent.click(screen.getByRole('button', { name: '2026年6月' }))
    const dialog = screen.getByRole('dialog', { name: '2026年6月の内訳' })
    expect(within(dialog).getByText('比較期の本文')).toBeInTheDocument()
  })

  it('比較月が無い(null)ときは、切替を出さず当期だけを出す', () => {
    renderDialog(null)
    const dialog = screen.getByRole('dialog', { name: '2026年7月の内訳' })
    expect(within(dialog).queryByRole('group', { name: '表示する期間' })).toBeNull()
    expect(within(dialog).getByText('当期の本文')).toBeInTheDocument()
  })

  it('閉じるボタンで onClose を呼ぶ', () => {
    const onClose = renderDialog('2026年6月')
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onClose).toHaveBeenCalled()
  })
})
