/**
 * サイドナビの配置(計画Issue #173)のE2Eテスト。サイドナビの一番下に置いた「設定」が、仕訳一覧のように
 * 縦に長い画面でも見切れず、ページをスクロールしても常に画面内に見えることを実ブラウザ(Chromium)で
 * 検証する。CSSによる配置(position: sticky)はjsdomで再現できないため、Playwrightで検証する。
 * ページの縦の長さはデータ量に依存しないよう、main内に高さのある要素を足して作る。
 * 後半は、サイドナビの折り畳み(アイコンレール、計画Issue #416)を検証する。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし)。
 */
import { test, expect } from '@playwright/test'

test.describe('サイドナビ', () => {
  test('幅の広い画面では、縦に長いページの上端でも下端でも「設定」が画面内に見える', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'メインメニュー' })
    await expect(nav).toBeVisible()

    await page.evaluate(() => {
      const filler = document.createElement('div')
      filler.style.height = '3000px'
      document.querySelector('main')?.appendChild(filler)
    })

    const settings = nav.getByRole('link', { name: '設定', exact: true })
    await expect(settings).toBeInViewport()

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(settings).toBeInViewport()
    await expect(nav.getByRole('link', { name: '仕訳', exact: true })).toBeInViewport()
  })
})

/**
 * サイドナビの折り畳み(アイコンレール、計画Issue #416)。幅の切り替え(768px以上だけ効く)・吹き出しの表示・
 * 再訪時の復元は、CSSとlocalStorageに依存するためjsdomでは再現できず、実ブラウザ(Chromium)で検証する。
 */
test.describe('サイドナビの折り畳み', () => {
  test('折り畳むと幅約56pxのアイコンレールになり、アイコンから移動でき、リロード後も折り畳みのまま', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'メインメニュー' })
    expect((await nav.boundingBox())?.width).toBeGreaterThan(150)

    const toggle = nav.getByRole('button', { name: 'サイドナビを折り畳む' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(nav.getByRole('button', { name: 'サイドナビを開く' })).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(async () => (await nav.boundingBox())?.width).toBeCloseTo(56, 0)
    // 領域名の文字は見えず、全領域のアイコンのリンクが画面内に残る
    expect((await nav.getByText('マスタ', { exact: true }).boundingBox())!.width).toBeLessThanOrEqual(1)
    await expect(nav.getByRole('link', { name: '設定', exact: true })).toBeInViewport()

    await nav.getByRole('link', { name: '分析', exact: true }).click()
    await expect(page).toHaveURL(/#\/reports\/analysis/)
    await expect(nav.getByRole('link', { name: '分析', exact: true })).toHaveAttribute('aria-current', 'page')

    await page.reload()
    const reloaded = page.getByRole('navigation', { name: 'メインメニュー' })
    await expect(reloaded.getByRole('button', { name: 'サイドナビを開く' })).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(async () => (await reloaded.boundingBox())?.width).toBeCloseTo(56, 0)

    await reloaded.getByRole('button', { name: 'サイドナビを開く' }).click()
    await expect.poll(async () => (await reloaded.boundingBox())?.width).toBeGreaterThan(150)
  })

  test('折り畳み中にアイコンへホバー・フォーカスすると、領域名の吹き出しがレールの外側に切れずに出る', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'メインメニュー' })
    await nav.getByRole('button', { name: 'サイドナビを折り畳む' }).click()
    const navBox = await nav.boundingBox()

    await nav.getByRole('link', { name: '分析', exact: true }).hover()
    const tip = page.getByRole('tooltip')
    await expect(tip).toBeVisible()
    await expect(tip).toHaveText('分析')
    expect((await tip.boundingBox())!.x).toBeGreaterThanOrEqual(navBox!.x + navBox!.width)

    await page.mouse.move(700, 400)
    await expect(tip).toBeHidden()
    await nav.getByRole('link', { name: '用語集', exact: true }).focus()
    await expect(tip).toHaveText('用語集')
  })

  test('幅768px未満では開閉ボタンが出ず、折り畳みの保存値があっても展開した積み表示のまま', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'メインメニュー' })
    await nav.getByRole('button', { name: 'サイドナビを折り畳む' }).click()
    await expect(nav.getByRole('button', { name: 'サイドナビを開く' })).toBeVisible()

    await page.setViewportSize({ width: 600, height: 800 })
    await expect(nav.getByRole('button')).toBeHidden()
    await expect(nav.getByText('マスタ', { exact: true })).toBeVisible()
    // アプリ名も消えない(幅による出し分けはCSSだけで行う。消えると、開閉ボタンも無く戻せない)
    await expect(nav.getByText('LocalBudget', { exact: true })).toBeVisible()
    expect((await nav.boundingBox())?.width).toBeGreaterThan(300)

    // 広い画面へ戻すと、折り畳み状態のレールに戻り、アプリ名は隠れる
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect.poll(async () => (await nav.boundingBox())?.width).toBeCloseTo(56, 0)
    await expect(nav.getByText('LocalBudget', { exact: true })).toBeHidden()
  })
})
