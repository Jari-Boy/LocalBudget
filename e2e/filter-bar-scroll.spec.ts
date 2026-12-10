/**
 * 仕訳の絞り込み欄の置き場所・スクロールでの出し入れ・起票者での絞り込み(計画Issue #355)のE2Eテスト。
 * 割勘タブで、絞り込み欄が候補の表のカードの中・ページ送り(表の上)の直上にあること、下へスクロールすると隠れて上へスクロールすると出ること
 * (開閉ボタンの行は残る)、欄が隠れた・出たのに合わせて表の見出しの固定位置が動き、重ならず隙間も空かないこと、欄の中にフォーカスがある間は隠れないこと、
 * 動きを減らす設定ではアニメーションがないこと、起票者で仕訳を絞り込めることを実ブラウザ(Chromium)で検証する。
 * CSS(position: sticky・transform)の効き方はjsdomで再現できないため、Playwrightで検証する。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし)。
 */
import { test, expect, type Page } from '@playwright/test'

/** 割勘の候補を、起票者の違う2人で20件ずつ(合計40件)作り、割勘タブを開いて絞り込み欄を開く */
async function openSplitTabWithFilter(page: Page) {
  await page.setViewportSize({ width: 1400, height: 720 })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(async () => {
    const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
    const client = await createDbClient()
    const expense = await client.account.create({ category: 'expense', name: '割勘用食費', isReconcilable: null })
    const cash = await client.account.create({ category: 'asset', name: '割勘用現金', isReconcilable: false })
    const [first] = await client.householdMember.findAll()
    const second = await client.householdMember.create({ name: '起票者Bさん' })
    for (let i = 1; i <= 40; i += 1) {
      // 偶数番目は2人目が起票する。明細行の世帯メンバーは、どちらも1人目(起票者と明細行のメンバーが別でも絞れることを見る)
      const entryMember = i % 2 === 0 ? second : first
      await client.journalEntry.create({
        entryDate: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
        memo: `割勘候補${String(i).padStart(2, '0')}`,
        householdMemberId: entryMember.id,
        lines: [
          { householdMemberId: first.id, accountId: expense.id, side: 'debit', amount: 100 + i },
          { householdMemberId: first.id, accountId: cash.id, side: 'credit', amount: 100 + i },
        ],
      })
    }
    await client.autoSave.flush()
  })
  await page.reload()
  await page.getByRole('navigation', { name: 'メインメニュー' }).getByRole('link', { name: '割勘・精算' }).click()
  await expect(page.getByRole('region', { name: '割勘する行' })).toBeVisible()
  await page.getByRole('button', { name: '絞り込みを開く' }).click()
  await expect(page.getByRole('search', { name: '仕訳の絞り込み' })).toBeVisible()
}

const filterBar = (page: Page) => page.locator('.split-settle__filter-bar')
/** 絞り込みパネルの中の選択欄(分担のバーにも「起票者」の欄があるので、パネルの中に限る) */
const filterField = (page: Page, name: string) => page.getByRole('search', { name: '仕訳の絞り込み' }).getByRole('button', { name: new RegExp(`^${name}:`) })
const floatingHeader = (page: Page) => page.getByRole('region', { name: '割勘する行' }).locator('.floating-table-header')
const headLine = (page: Page) => page.locator('.split-settle__head-line--sticky')

async function boxOf(locator: ReturnType<Page['locator']>) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

/** スクロールのあと、欄の出入りのアニメーションが終わるのを待つ */
async function scrollTo(page: Page, y: number) {
  await page.evaluate((top) => window.scrollTo(0, top), y)
  await page.waitForTimeout(400)
}

test.describe('絞り込み欄の置き場所とスクロールでの出し入れ(割勘タブ)', () => {
  test('絞り込み欄は、候補の表のカードの中で、ページ送り(表の上)の直上にある(タブ直下ではない)', async ({ page }) => {
    await openSplitTabWithFilter(page)

    const card = page.getByRole('region', { name: '割勘する行' })
    await expect(card.getByRole('search', { name: '仕訳の絞り込み' })).toBeVisible()
    const filter = await boxOf(filterBar(page))
    const pager = await boxOf(card.getByRole('navigation', { name: 'ページ送り(表の上)' }))
    // 欄の下端がページ送りの上端に接している(間に何も挟まらない)
    expect(Math.abs(filter.y + filter.height - pager.y)).toBeLessThan(3)
    // タブの行と欄の間には、分担のバー・見出しの行がある(タブ直下ではない)
    const tabs = await boxOf(page.getByRole('tablist', { name: '割勘・精算・履歴' }))
    expect(filter.y).toBeGreaterThan(tabs.y + tabs.height + 100)
  })

  test('下へスクロールすると隠れ、上へスクロールすると出る。開閉ボタンの行は隠れた間も見える', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')

    await scrollTo(page, 700)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'true')
    await expect(page.getByRole('button', { name: /^絞り込みを閉じる/ })).toBeInViewport({ ratio: 1 })

    await scrollTo(page, 640)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
    await expect(page.getByRole('search', { name: '仕訳の絞り込み' })).toBeInViewport({ ratio: 1 })
  })

  test('小さなスクロール(しきい値未満)では、欄は隠れない', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 700)
    await scrollTo(page, 640)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')

    await scrollTo(page, 650)

    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
  })

  test('欄が隠れると表の見出しは見出しの行の直下へ、出ると欄の下へ固定され、重ならず隙間も空かない', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 700)
    await expect(floatingHeader(page)).toHaveAttribute('data-stuck', 'true')
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'true')

    const head = await boxOf(headLine(page))
    const hiddenHeader = await boxOf(floatingHeader(page))
    expect(Math.abs(hiddenHeader.y - (head.y + head.height))).toBeLessThan(3)

    await scrollTo(page, 640)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')

    const filter = await boxOf(filterBar(page))
    const shownHeader = await boxOf(floatingHeader(page))
    expect(Math.abs(filter.y - (head.y + head.height))).toBeLessThan(3)
    expect(Math.abs(shownHeader.y - (filter.y + filter.height))).toBeLessThan(3)
  })

  test('欄の中にフォーカスがある間は、下へスクロールしても隠れない', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 500)
    await page.getByRole('searchbox', { name: '摘要で検索' }).focus()

    await scrollTo(page, 900)

    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
  })

  test('選択欄の一覧を開いている間は、下へスクロールしても隠れない', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 500)
    await filterField(page, '起票者').click()
    await expect(page.getByRole('dialog', { name: '起票者' })).toBeVisible()

    await scrollTo(page, 900)

    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
  })

  test('動きを減らす設定のときは、欄の出入りにアニメーションがない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSplitTabWithFilter(page)

    const duration = await filterBar(page)
      .locator('.scroll-hide-bar__inner')
      .evaluate((element) => getComputedStyle(element).transitionDuration)

    expect(duration).toBe('0s')
  })

  test('通常の設定では、欄の出入りにアニメーションがある', async ({ page }) => {
    await openSplitTabWithFilter(page)

    const duration = await filterBar(page)
      .locator('.scroll-hide-bar__inner')
      .evaluate((element) => getComputedStyle(element).transitionDuration)

    expect(duration).not.toBe('0s')
  })
})

test.describe('起票者での絞り込み', () => {
  test('起票者を選ぶと、その人が起票した仕訳だけに絞り込まれる(明細行の世帯メンバーとは別)', async ({ page }) => {
    await openSplitTabWithFilter(page)
    const panel = page.getByRole('search', { name: '仕訳の絞り込み' })
    await expect(panel.getByRole('status')).toHaveText('40件')

    await filterField(page, '起票者').click()
    await page.getByRole('dialog', { name: '起票者' }).getByRole('button', { name: '起票者Bさん' }).click()

    // 偶数番目の20件を2人目が起票した(明細行の世帯メンバーは全件が1人目)
    await expect(panel.getByRole('status')).toHaveText('20件')
    await expect(page.getByRole('button', { name: '絞り込みを閉じる(1件適用中)' })).toBeVisible()
  })

  test('世帯メンバー(明細行)で絞り込んだ結果は、起票者の追加で変わらない', async ({ page }) => {
    await openSplitTabWithFilter(page)
    const panel = page.getByRole('search', { name: '仕訳の絞り込み' })

    await filterField(page, '世帯メンバー').click()
    await page.getByRole('dialog', { name: '世帯メンバー' }).getByRole('button', { name: '起票者Bさん' }).click()

    // 明細行の世帯メンバーは全件が1人目なので、2人目で絞ると0件になる
    await expect(panel.getByRole('status')).toHaveText('0件')
  })
})
