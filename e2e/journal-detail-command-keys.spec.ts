/**
 * 仕訳の右パネルのキー操作とキーのガイド(ふきだし)を実ブラウザで検証する(計画Issue #411)。
 * 外部依存: 開発サーバー(Playwright の webServer)。
 */
import { test, expect, type Page } from '@playwright/test'

async function open(page: Page) {
  await page.setViewportSize({ width: 1500, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(async () => {
    const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
    const client = await createDbClient()
    const a = await client.account.create({ category: 'expense', name: '削除確認の費用', isReconcilable: null })
    const cash = await client.account.create({ category: 'asset', name: '削除確認の現金', isReconcilable: false })
    const [member] = await client.householdMember.findAll()
    await client.journalEntry.create({
      entryDate: '2026-12-02', memo: '削除する仕訳', householdMemberId: member.id,
      lines: [
        { householdMemberId: member.id, accountId: a.id, side: 'debit', amount: 300 },
        { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 300 },
      ],
    })
    await client.autoSave.flush()
  })
  await page.reload()
  await page.getByRole('link', { name: '仕訳', exact: true }).click()
}


test('一覧の行を押した直後でも Ctrl+Delete で削除の確認が開く', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /削除する仕訳/ }).first().click()
  const panel = page.getByRole('region', { name: '仕訳の詳細' })
  await expect(panel.getByRole('button', { name: 'この仕訳を削除', exact: true })).toBeVisible()
  await page.keyboard.press('Control+Delete')
  await expect(panel.getByText('この仕訳を削除します')).toHaveCount(1)
})

test('右パネルの保存・キャンセルのガイドが、パネルと画面の中に収まる', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /削除する仕訳/ }).first().click()
  const panel = page.getByRole('region', { name: '仕訳の詳細' })
  for (const name of ['保存', 'キャンセル']) {
    const button = panel.getByRole('button', { name, exact: true })
    await button.hover()
    await page.waitForTimeout(250)
    const box = await button.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const after = getComputedStyle(el, '::after')
      return { left: r.left, width: parseFloat(after.width), afterLeft: after.left, pos: after.position }
    })
    const panelBox = (await panel.boundingBox())!
    expect(box.left + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1)
    expect(box.left).toBeGreaterThanOrEqual(panelBox.x - 1)
  }
})
