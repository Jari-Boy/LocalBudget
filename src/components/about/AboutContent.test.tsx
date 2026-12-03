// @vitest-environment jsdom
/**
 * AboutContent(「このアプリについて」の本文、計画Issue #334 項目4、承認済みモックアップB)のコンポーネントテスト。
 * プライバシー(家計データは端末内だけ・配信元のアクセス記録・Google検索で摘要が送られる条件)、
 * 免責(データが消える場合と責任の範囲)、バックアップの取り方、ライセンスと連絡先(GitHubのIssues)の4つのカードが
 * 出ること、設定を開く行は渡されたときだけ出る(初回の画面には設定が無いため)ことを確認する。
 * 外部依存: なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import { AboutContent } from './AboutContent'

afterEach(cleanup)

function renderContent(onOpenSettings?: () => void) {
  render(
    <I18nextProvider i18n={i18n}>
      <AboutContent onOpenSettings={onOpenSettings} />
    </I18nextProvider>,
  )
}

describe('AboutContent', () => {
  it('プライバシー・免責・バックアップ・ライセンスの4つの見出しが順に出る', () => {
    renderContent()
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['データの扱い(プライバシー)', '免責・データが消えたとき', 'バックアップの取り方', 'ライセンス・連絡先'])
  })

  it('家計データは端末の中だけに保存され、送らず、解析・広告・Cookieを使わないと書いてある', () => {
    renderContent()
    expect(screen.getByText(/家計データは、この端末の中にだけ保存されます/)).toBeInTheDocument()
    expect(screen.getByText(/開発者のサーバーにも第三者にも送りません/)).toBeInTheDocument()
    expect(screen.getByText(/アクセス解析・広告・Cookie は使いません/)).toBeInTheDocument()
  })

  it('配信元(Cloudflare Pages)にアクセス記録が残りうること、データは含まれないことを正直に書いてある', () => {
    renderContent()
    expect(screen.getByText(/Cloudflare Pages から配信しています/)).toBeInTheDocument()
    expect(screen.getByText(/通常のアクセス記録/)).toBeInTheDocument()
  })

  it('Googleで検索を押したときだけ摘要が送られ、個人名や番号を含みうること、検索履歴として扱われうることを書いてある', () => {
    renderContent()
    expect(screen.getByText(/虫眼鏡を押したときだけ、その摘要の文字が Google に送られます/)).toBeInTheDocument()
    expect(screen.getByText(/振込先の個人名や番号が含まれることがあり/)).toBeInTheDocument()
    expect(screen.getByText(/検索履歴として扱われることがあります/)).toBeInTheDocument()
  })

  it('データが消える場合と、開発者が復元できないこと、責任の範囲を書いてある', () => {
    renderContent()
    expect(screen.getByText(/開発者にも元に戻せません/)).toBeInTheDocument()
    expect(screen.getByText(/ブラウザのサイトデータの削除/)).toBeInTheDocument()
    expect(screen.getByText(/開発者は責任を負いません/)).toBeInTheDocument()
  })

  it('バックアップは自分で取る必要があること、端末の外にも置くことを書いてある', () => {
    renderContent()
    expect(screen.getByText(/バックアップは、自分で取る必要があります/)).toBeInTheDocument()
    expect(screen.getByText(/端末の外/)).toBeInTheDocument()
  })

  it('MITライセンスの著作権表記と、同梱フォントのライセンスが出る', () => {
    renderContent()
    expect(screen.getByText('MIT License')).toBeInTheDocument()
    expect(screen.getByText('Copyright (c) 2026 Jari-Boy')).toBeInTheDocument()
    expect(screen.getByText(/IBM Plex Sans JP/)).toBeInTheDocument()
    expect(screen.getByText(/SIL Open Font License 1\.1/)).toBeInTheDocument()
  })

  it('連絡先はGitHubのIssuesへのリンクで、新しいタブ・noopener・noreferrerで開く', () => {
    renderContent()
    const link = screen.getByRole('link', { name: /Issues/ })
    expect(link).toHaveAttribute('href', 'https://github.com/Jari-Boy/LocalBudget/issues')
    expect(link).toHaveAttribute('target', '_blank')
    const rel = (link.getAttribute('rel') ?? '').split(/\s+/)
    expect(rel).toContain('noopener')
    expect(rel).toContain('noreferrer')
  })

  it('設定を開く操作が渡されたときだけ「設定を開く」が出て、押すと呼ばれる', () => {
    const onOpenSettings = vi.fn()
    renderContent(onOpenSettings)
    fireEvent.click(screen.getByRole('button', { name: '設定を開く' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('設定を開く操作が無いとき(初回の画面)は「設定を開く」を出さない', () => {
    renderContent()
    expect(screen.queryByRole('button', { name: '設定を開く' })).toBeNull()
  })
})
