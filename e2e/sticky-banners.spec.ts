/**
 * 警告バナーの上部固定(計画Issue #413)のE2Eテスト。別のタブが書き込みの権利を持つときの警告(ReadOnlyBanner)が、
 * 縦に長い画面を下までスクロールしても画面の上端に見え続けること、固定したタブの行が警告の下に潜り込まず
 * 警告のすぐ下に固定されること、警告が2本に増えても重ならないことを実ブラウザ(Chromium)で検証する。
 * CSS(position: sticky)の効き方はjsdomで再現できないため、Playwrightで検証する。
 * 外部ダウンロード・ネットワークアクセスなし。2つ目のタブを同じ文脈(context)で開くと読み取り専用になる。
 */
import { test, expect, type Page } from '@playwright/test'

/** 最初のタブが書き込みの権利を持った状態で、2つ目のタブ(読み取り専用の警告が出る)を返す */
async function openReadOnlyTab(page: Page, context: import('@playwright/test').BrowserContext) {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  const second = await context.newPage()
  await second.setViewportSize({ width: 1400, height: 720 })
  await second.goto('/')
  await expect(second.getByRole('alert')).toContainText('別のタブでこのアプリを開いています')
  return second
}

/** メイン領域の末尾に高さのある要素を足し、いちばん下までスクロールする */
async function makeTallAndScroll(page: Page) {
  await page.evaluate(() => {
    const filler = document.createElement('div')
    filler.style.height = '3000px'
    filler.style.flex = 'none'
    document.querySelector('.app-shell__main')?.appendChild(filler)
    window.scrollTo(0, document.body.scrollHeight)
  })
}

test.describe('警告バナーの上部固定', () => {
  test('複数タブの警告は、下までスクロールしても画面の上端に見え続ける', async ({ page, context }) => {
    const second = await openReadOnlyTab(page, context)
    await second.getByRole('link', { name: 'マスタ', exact: true }).click()
    await expect(second.getByRole('heading', { name: 'マスタ', level: 1 })).toBeVisible()
    await makeTallAndScroll(second)

    const banner = second.getByRole('alert')
    await expect(banner).toBeInViewport({ ratio: 1 })
    expect((await banner.boundingBox())!.y).toBeLessThan(2)
  })

  test('固定したタブの行は、警告の下に潜り込まず、警告のすぐ下に固定される', async ({ page, context }) => {
    const second = await openReadOnlyTab(page, context)
    await second.getByRole('link', { name: 'マスタ', exact: true }).click()
    await expect(second.getByRole('heading', { name: 'マスタ', level: 1 })).toBeVisible()
    await makeTallAndScroll(second)

    const bannerBox = (await second.getByRole('alert').boundingBox())!
    const tabs = second.getByRole('navigation', { name: '領域内のタブ' })
    await expect(tabs).toBeInViewport({ ratio: 1 })
    const tabsBox = (await tabs.boundingBox())!
    expect(tabsBox.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height - 1)
    expect(tabsBox.y).toBeLessThan(bannerBox.y + bannerBox.height + 2)
  })

  test('警告が2本になっても、重ならず縦に並び、下のタブの行は2本の下に固定される', async ({ page, context }) => {
    const second = await openReadOnlyTab(page, context)
    await second.getByRole('link', { name: 'マスタ', exact: true }).click()
    await expect(second.getByRole('heading', { name: 'マスタ', level: 1 })).toBeVisible()
    // 外部更新の警告が同時に出た状態を、固定コンテナへ2本目を足して再現する(折り返しで高さが変わる長文にする)
    await second.evaluate(() => {
      const extra = document.createElement('div')
      extra.setAttribute('role', 'alert')
      extra.className = 'settings__external-change'
      extra.textContent = '外部更新の警告(テスト用)。'.repeat(20)
      document.querySelector('.sticky-banners')?.appendChild(extra)
    })
    await makeTallAndScroll(second)

    const alerts = second.getByRole('alert')
    await expect(alerts).toHaveCount(2)
    const first = (await alerts.nth(0).boundingBox())!
    const next = (await alerts.nth(1).boundingBox())!
    expect(first.y).toBeLessThan(2)
    expect(next.y).toBeGreaterThanOrEqual(first.y + first.height - 1)

    const tabsBox = (await second.getByRole('navigation', { name: '領域内のタブ' }).boundingBox())!
    expect(tabsBox.y).toBeGreaterThanOrEqual(next.y + next.height - 1)
    expect(tabsBox.y).toBeLessThan(next.y + next.height + 2)
  })
})

test.describe('警告バナーの狭い画面・ダイアログとの前後関係', () => {
  test('スマートフォン幅でも、警告は画面の高さの40%までに収まり、本文が隠れすぎない', async ({ page, context }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    const second = await context.newPage()
    await second.setViewportSize({ width: 375, height: 667 })
    await second.goto('/')
    await expect(second.getByRole('alert')).toContainText('別のタブでこのアプリを開いています')
    await makeTallAndScroll(second)

    const box = (await second.locator('.sticky-banners').boundingBox())!
    expect(box.y).toBeLessThan(2)
    expect(box.height).toBeLessThanOrEqual(667 * 0.4 + 1)
    await expect(second.getByRole('alert')).toBeInViewport({ ratio: 1 })
    // 警告の下に、本文が見える領域が十分に残る
    expect(667 - (box.y + box.height)).toBeGreaterThan(667 * 0.5)
  })

  test('警告が長文で2本あっても、スマートフォン幅では40%を超えず、警告の中でスクロールして読める', async ({ page, context }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    const second = await context.newPage()
    await second.setViewportSize({ width: 375, height: 667 })
    await second.goto('/')
    await expect(second.getByRole('alert')).toContainText('別のタブでこのアプリを開いています')
    // 実物のバナーと同じクラスの警告を足し、長文でも高さの上限が効くことを確かめる
    await second.evaluate(() => {
      const extra = document.createElement('div')
      extra.setAttribute('role', 'alert')
      extra.className = 'settings__external-change'
      extra.textContent = '外部更新の警告(テスト用)。'.repeat(60)
      document.querySelector('.sticky-banners')?.appendChild(extra)
    })
    const container = second.locator('.sticky-banners')
    const box = (await container.boundingBox())!
    expect(box.height).toBeLessThanOrEqual(667 * 0.4 + 1)
    expect(await container.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  })

  test('ダイアログは、警告より手前に出る(警告の位置を覆う)', async ({ page, context }) => {
    const second = await openReadOnlyTab(page, context)
    await second.getByRole('link', { name: '仕訳', exact: true }).click()
    await second.getByRole('button', { name: 'テンプレートから', exact: true }).click()
    await expect(second.getByRole('dialog', { name: 'テンプレートから起票' })).toBeVisible()

    // 警告の中央にあるいちばん手前の要素は、警告ではなくダイアログの背面(ダイアログ側)
    const topmostIsBanner = await second.evaluate(() => {
      const banner = document.querySelector('.sticky-banners [role="alert"]')!.getBoundingClientRect()
      const hit = document.elementFromPoint(banner.x + banner.width / 2, banner.y + banner.height / 2)
      return hit?.closest('.sticky-banners') !== null
    })
    expect(topmostIsBanner).toBe(false)
  })
})
