/**
 * 「列幅を初期値に戻す」ボタン(計画Issue #392)のE2Eテスト。
 * 割勘タブで、ボタンが見出しの行の右端(絞り込みボタンの左)に常に出て、初期の幅のときは無効であること、
 * 列幅を変えて有効になり、押して初期の幅に戻しても、見出しの行・表のカードの位置が動かない(出入りで高さが変わらない)ことを
 * 実ブラウザ(Chromium)で検証する。レイアウト(行の高さ・位置)はjsdomで再現できないため、Playwrightで検証する。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし)。
 */
import { test, expect, type Locator, type Page } from '@playwright/test'

async function openSplitTab(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(async () => {
    const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
    const client = await createDbClient()
    const expense = await client.account.create({ category: 'expense', name: '列幅用食費', isReconcilable: null })
    const cash = await client.account.create({ category: 'asset', name: '列幅用現金', isReconcilable: false })
    const [first] = await client.householdMember.findAll()
    for (let i = 1; i <= 5; i += 1) {
      await client.journalEntry.create({
        entryDate: `2026-10-${String(i).padStart(2, '0')}`,
        memo: `列幅候補${i}`,
        householdMemberId: first.id,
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
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

test.describe('「列幅を初期値に戻す」(割勘タブ)', () => {
  test('見出しの行の右端に常に出て、初期の幅のときは無効。列幅を変えると有効になり、押すと戻る', async ({ page }) => {
    await openSplitTab(page)
    const reset = page.getByRole('button', { name: '列幅を初期値に戻す' })
    const toggle = page.getByRole('button', { name: '絞り込みを開く' })

    await expect(reset).toBeVisible()
    await expect(reset).toBeDisabled()
    // 絞り込みボタンの左隣(同じ行)
    const resetBox = await boxOf(reset)
    const toggleBox = await boxOf(toggle)
    expect(resetBox.x + resetBox.width).toBeLessThanOrEqual(toggleBox.x)
    expect(Math.abs(resetBox.y + resetBox.height / 2 - (toggleBox.y + toggleBox.height / 2))).toBeLessThan(3)

    await page.getByRole('separator', { name: '摘要の列幅' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(reset).toBeEnabled()
    await reset.click()
    await expect(reset).toBeDisabled()
  })

  test('列幅を変えても戻しても、見出しの行・表のカードの位置と高さは動かない', async ({ page }) => {
    await openSplitTab(page)
    const head = page.locator('.split-settle__head-line--sticky')
    const card = page.getByRole('region', { name: '割勘する行' })
    const before = { head: await boxOf(head), card: await boxOf(card) }

    await page.getByRole('separator', { name: '摘要の列幅' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('button', { name: '列幅を初期値に戻す' })).toBeEnabled()
    const changed = { head: await boxOf(head), card: await boxOf(card) }
    await page.getByRole('button', { name: '列幅を初期値に戻す' }).click()
    const reset = { head: await boxOf(head), card: await boxOf(card) }

    for (const after of [changed, reset]) {
      expect(after.head.y).toBeCloseTo(before.head.y, 0)
      expect(after.head.height).toBeCloseTo(before.head.height, 0)
      expect(after.card.y).toBeCloseTo(before.card.y, 0)
    }
  })
})
