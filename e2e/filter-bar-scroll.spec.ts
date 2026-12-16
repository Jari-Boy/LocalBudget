/**
 * 仕訳の絞り込み欄の置き場所・スクロールでの出し入れ・起票者での絞り込み(計画Issue #355)のE2Eテスト。
 * 割勘タブで、絞り込み欄が候補の表のカードの外の直上(計画Issue #375。仕訳一覧と同じ枠線のパネル)にあること、スクロールした分だけ少しずつ隠れ(下)・出てくる(上)こと
 * (開閉ボタンの行は残る。アニメーションの遅れはない)、欄の見えている分に表の見出しの固定位置が追従し、重ならず隙間も空かないこと、
 * 欄の中にフォーカスがある間・選択欄の一覧が開いている間は隠れないこと、起票者で仕訳を絞り込めることを実ブラウザ(Chromium)で検証する。
 * CSS(position: sticky・transform)の効き方はjsdomで再現できないため、Playwrightで検証する。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし)。
 */
import { test, expect, type Page } from '@playwright/test'

/** 割勘の候補を、起票者の違う2人で20件ずつ(合計40件)作り、割勘タブを開いて絞り込み欄を開く */
async function openSplitTabWithFilter(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 })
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

/** スクロールして、scroll イベントの反映を待つ */
async function scrollTo(page: Page, y: number) {
  await page.evaluate((top) => window.scrollTo(0, top), y)
  await page.waitForTimeout(150)
}

/** 絞り込み欄の、いま見えている高さ(ScrollHideBar が固定の容器に入れる CSS 変数) */
const visibleHeight = (page: Page) =>
  page.locator('.split-settle__stack').evaluate((el) => Number.parseFloat((el as HTMLElement).style.getPropertyValue('--scroll-hide-visible-h')))

test.describe('絞り込み欄の置き場所とスクロールでの出し入れ(割勘タブ)', () => {
  test('絞り込み欄は、候補の表のカードの外の直上にあり、仕訳一覧と同じ枠線のパネルがそのまま見える(タブ直下ではない・計画Issue #375)', async ({ page }) => {
    await openSplitTabWithFilter(page)

    const card = page.getByRole('region', { name: '割勘する行' })
    // カードの中に欄はない(枠が入れ子にならない)
    await expect(card.getByRole('search', { name: '仕訳の絞り込み' })).toHaveCount(0)
    const panelLocator = page.getByRole('search', { name: '仕訳の絞り込み' })
    await expect(panelLocator).toBeVisible()
    // 枠線は、パネル本体だけが持つ(固定の枠・外側の容器は持たない)
    const border = (locator: ReturnType<Page['locator']>) => locator.evaluate((el) => getComputedStyle(el).borderTopWidth)
    expect(await border(panelLocator)).toBe('1px')
    expect(await border(filterBar(page))).toBe('0px')
    const panel = await boxOf(panelLocator)
    const cardBox = await boxOf(card)
    // 欄(パネルの枠)の下端とカードの上端の間は、画面の縦の間隔(16px)
    expect(Math.abs(cardBox.y - (panel.y + panel.height) - 16)).toBeLessThan(3)
    // タブの行と欄の間には、分担のバー・見出しの行がある(タブ直下ではない)
    const tabs = await boxOf(page.getByRole('tablist', { name: '割勘・下書き・精算・履歴' }))
    expect(panel.y).toBeGreaterThan(tabs.y + tabs.height + 100)
  })

  test('下へ大きくスクロールすると全部隠れ、上へ大きくスクロールすると全部出る。開閉ボタンの行は隠れた間も見える', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')

    await scrollTo(page, 700)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'true')
    expect(await visibleHeight(page)).toBe(0)
    await expect(page.getByRole('button', { name: /^絞り込みを閉じる/ })).toBeInViewport({ ratio: 1 })

    await scrollTo(page, 250)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
    await expect(page.getByRole('search', { name: '仕訳の絞り込み' })).toBeInViewport({ ratio: 1 })
  })

  test('スクロールした分だけ少しずつ出てくる(ほんの少し上へ動かしただけで、その分だけ出る)。下へ動かすとその分だけ隠れる', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 700)
    expect(await visibleHeight(page)).toBe(0)

    await scrollTo(page, 680)
    expect(Math.abs((await visibleHeight(page)) - 20)).toBeLessThan(2)

    await scrollTo(page, 600)
    expect(Math.abs((await visibleHeight(page)) - 100)).toBeLessThan(2)

    await scrollTo(page, 650)
    expect(Math.abs((await visibleHeight(page)) - 50)).toBeLessThan(2)
  })

  test('欄の見えている分に、表の見出しの固定位置が追従し、重ならず隙間も空かない(隠れたとき・途中・全部出たとき)', async ({ page }) => {
    await openSplitTabWithFilter(page)
    await scrollTo(page, 700)
    await expect(floatingHeader(page)).toHaveAttribute('data-stuck', 'true')
    const head = await boxOf(headLine(page))
    const headBottom = head.y + head.height

    // 全部隠れているとき: 見出しは見出しの行の直下
    expect(Math.abs((await boxOf(floatingHeader(page))).y - headBottom)).toBeLessThan(3)

    // 途中(100px見えている): 見出しは、見えている100pxの下
    await scrollTo(page, 600)
    expect(Math.abs((await boxOf(floatingHeader(page))).y - (headBottom + 100))).toBeLessThan(3)

    // 全部出たとき: 欄は見出しの行の直下に付き、見出しは欄の下
    await scrollTo(page, 250)
    await expect(filterBar(page)).toHaveAttribute('data-hidden', 'false')
    const filter = await boxOf(filterBar(page))
    const shownHeader = await boxOf(floatingHeader(page))
    expect(Math.abs(filter.y - headBottom)).toBeLessThan(3)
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
