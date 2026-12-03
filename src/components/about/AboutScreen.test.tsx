// @vitest-environment jsdom
/**
 * AboutScreen(アプリ内の「このアプリについて」画面、計画Issue #334 項目4、承認済みモックアップB)のコンポーネントテスト。
 * 見出し「このアプリについて」、設定へ戻る操作、本文(AboutContent)が出ることと、本文の「設定を開く」が
 * 設定への移動として配線されることを確認する。外部依存: なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import { AboutScreen } from './AboutScreen'

afterEach(cleanup)

function renderScreen(onOpenSettings = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <AboutScreen onOpenSettings={onOpenSettings} />
    </I18nextProvider>,
  )
  return { onOpenSettings }
}

describe('AboutScreen', () => {
  it('見出し「このアプリについて」と本文が出る', () => {
    renderScreen()
    expect(screen.getByRole('heading', { level: 1, name: 'このアプリについて' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'データの扱い(プライバシー)' })).toBeInTheDocument()
  })

  it('「設定へ戻る」を押すと設定へ移る', () => {
    const { onOpenSettings } = renderScreen()
    fireEvent.click(screen.getByRole('button', { name: '← 設定へ戻る' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('本文の「設定を開く」(バックアップの案内)も設定へ移る', () => {
    const { onOpenSettings } = renderScreen()
    fireEvent.click(screen.getByRole('button', { name: '設定を開く' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })
})
