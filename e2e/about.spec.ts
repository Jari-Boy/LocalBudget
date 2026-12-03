/**
 * 「このアプリについて」(計画Issue #334 項目4)のE2Eテスト。実ブラウザ(Chromium)で、設定画面の末尾のカードから
 * /about を開くと、サイドナビの「設定」が強調されたままプライバシー・免責・バックアップ・ライセンスの本文が出ること、
 * 「設定へ戻る」で設定画面に戻ることを検証する。連絡先のリンクが新しいタブで開く設定(noopener)であることも確かめる。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし。連絡先のリンクは押さない)。
 */
import { test, expect } from '@playwright/test'

test.describe('このアプリについて', () => {
  test('設定画面から開き、サイドナビの「設定」が強調されたまま本文が出て、「設定へ戻る」で戻れる', async ({ page }) => {
    await page.goto('/#/settings')
    const nav = page.getByRole('navigation', { name: 'メインメニュー' })
    await expect(nav).toBeVisible()

    await page.getByRole('region', { name: 'このアプリについて' }).getByRole('button', { name: '開く' }).click()
    await expect(page).toHaveURL(/#\/about$/)
    await expect(page.getByRole('heading', { level: 1, name: 'このアプリについて' })).toBeVisible()
    await expect(nav.getByRole('link', { name: '設定', exact: true })).toHaveAttribute('aria-current', 'page')
    for (const heading of ['データの扱い(プライバシー)', '免責・データが消えたとき', 'バックアップの取り方', 'ライセンス・連絡先']) {
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
    }
    const issues = page.getByRole('link', { name: 'Issues' })
    await expect(issues).toHaveAttribute('target', '_blank')
    await expect(issues).toHaveAttribute('rel', /noopener/)

    await page.getByRole('button', { name: '← 設定へ戻る' }).click()
    await expect(page).toHaveURL(/#\/settings$/)
    await expect(page.getByRole('heading', { level: 1, name: '設定' })).toBeVisible()
  })
})
