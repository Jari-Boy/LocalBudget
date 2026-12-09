/**
 * 予算画面(計画Issue #339 フェーズC。旧分析画面の予算タブ)のE2Eテスト。実ブラウザ(Chromium)で、サイドナビの
 * 「予算」から、共通の期間バーの下の「予算設定」「予実比較」の2タブを操作し、Web Worker + RPC層を経由して以下を検証する:
 * (1)予算設定で入力した予算がリロードしても残る(永続化される)、(2)予実比較のタブへ切り替えると、同じ月の予算と
 * 実績の消化率が出る(期間はタブで共通)、(3)スクロールしても、表の見出しが固定したタブの行の直下に見え続ける、(4)分析画面に「予算」タブはもう無い。
 * 個々の集計・表示の詳細はコンポーネントテスト(BudgetScreen・BudgetSettingsTab・BudgetComparisonTab)側で検証済みのため、
 * ここでは実ブラウザでの重要フローに絞る。事前データは別Workerで作り、flush()でIndexedDBへ永続化してから
 * reloadして反映する(analysis-screen.spec.tsと同じ方針)。日付は実行時の「今月」を基準に動的に決める。
 */
import { test, expect, type Page } from '@playwright/test'

function currentMonthDate(day: number): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

async function setupData(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(
    async ({ entryDate }) => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const [member] = await client.householdMember.findAll()
      const cash = await client.account.create({ category: 'asset', name: '予算用現金', isReconcilable: false })
      const food = await client.account.create({ category: 'expense', name: '予算用食費', isReconcilable: null })
      await client.journalEntry.create({
        entryDate,
        memo: '予算用のスーパー',
        householdMemberId: member.id,
        lines: [
          { householdMemberId: member.id, accountId: food.id, side: 'debit', amount: 3000 },
          { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 3000 },
        ],
      })
      await client.autoSave.flush()
    },
    { entryDate: currentMonthDate(10) },
  )
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
}

async function openBudget(page: Page) {
  await page.getByRole('navigation', { name: 'メインメニュー' }).getByRole('link', { name: '予算', exact: true }).click()
  await expect(page.getByRole('heading', { name: '予算', level: 1 })).toBeVisible()
}

test.describe('予算の領域', () => {
  test('予算設定で入力した予算が、リロードしても残る', async ({ page }) => {
    await setupData(page)
    await openBudget(page)
    await expect(page).toHaveURL(/#\/budget$/)

    const input = page.getByLabel('予算用食費の予算')
    await input.fill('5000')
    await input.blur()

    // 画面側のWorkerの保存はデバウンス(2秒)されるため、別Workerで読み直して保存されるまで待つ。
    // 別Workerでflush()すると古い状態で上書きしてしまうため、ここでは呼ばない
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
            const client = await createDbClient()
            const budgets = await client.budget.findAll()
            return budgets.map((b) => b.amount)
          }),
        { timeout: 10000 },
      )
      .toEqual([5000])
    await page.reload()
    await expect(page.getByLabel('予算用食費の予算')).toHaveValue('5,000')
  })

  test('予実比較のタブへ切り替えると、同じ月の予算と実績の消化率が出る', async ({ page }) => {
    await setupData(page)
    await openBudget(page)
    const input = page.getByLabel('予算用食費の予算')
    await input.fill('5000')
    await input.blur()
    await expect(page.getByRole('region', { name: '科目別の予算' }).getByText('5,000').first()).toBeVisible()
    const period = await page.getByRole('button', { name: /^期間:/ }).textContent()

    await page.getByRole('tab', { name: '予実比較' }).click()
    await expect(page.getByRole('tab', { name: '予実比較' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('button', { name: /^期間:/ })).toHaveText(period ?? '')
    // 予算5,000円に対して実績3,000円で、60%を消化している
    await expect(page.getByRole('region', { name: '科目別の予算と実績' }).getByText('60%').first()).toBeVisible()
  })

  test('スクロールしても、表の見出しが、固定したタブの行の直下に見え続ける(予算設定・予実比較)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 520 })
    await setupData(page)
    await openBudget(page)
    for (const [tab, column] of [
      ['予算設定', '前月の実績'],
      ['予実比較', '予算−実績'],
    ] as const) {
      await page.getByRole('tab', { name: tab }).click()
      await page.evaluate(() => window.scrollTo(0, 500))
      // 固定される見出し本体は、高さ0の置き場(.floating-table-header)の中の枠(__clip)
      const floating = page.locator('.floating-table-header[data-stuck="true"] .floating-table-header__clip')
      await expect(floating).toBeVisible()
      await expect(floating.getByText(column)).toBeVisible()
      const tabs = await page.getByRole('tablist', { name: '予算の種類' }).boundingBox()
      const header = await floating.locator('th').first().boundingBox()
      expect(Math.abs(header!.y - (tabs!.y + tabs!.height))).toBeLessThan(2)
    }
  })

  test('分析画面に「予算」タブは無い(予算の領域に移した)', async ({ page }) => {
    await setupData(page)
    await page.getByRole('link', { name: '分析', exact: true }).click()
    await expect(page.getByRole('heading', { name: '分析', level: 1 })).toBeVisible()
    await expect(page.getByRole('tab', { name: '予算' })).toHaveCount(0)
  })
})
