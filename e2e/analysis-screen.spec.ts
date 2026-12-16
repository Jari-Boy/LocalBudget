/**
 * 分析画面(計画Issue #155)のE2Eテスト。実ブラウザ(Chromium)で、サイドナビの「分析」から
 * 「財務諸表」「グラフ分析」の2タブを操作し、Web Worker + RPC層を経由して以下を検証する:
 * (1)財務諸表タブにPLとBSが並ぶ(貸借が合っていれば不一致の警告は出ない)、(2)グラフ分析タブの主要な数字と、グラフの内訳の
 * ダイアログの仕訳行から仕訳の詳細を開ける(仕訳一覧へは移動しない)。予算は予算の領域に移した(budget-screen.spec.ts)。
 * 個々の集計・表示の詳細はコンポーネントテスト(AnalysisScreen・ChartsTab)側で検証済みのため、ここでは実ブラウザでの
 * 重要フローに絞る。事前データは別Workerで作り、
 * flush()でIndexedDBへ永続化してからreloadして反映する(journal-entry.spec.tsと同じ方針)。
 * 日付は実行時の「今月」を基準に動的に決める(月の10日を使い、実行日に関わらず今月の範囲に収める)。
 * 仕訳行のダイアログは、行が多くてスクロールしても「当期｜比較期」の切替と表の列見出しが上に残ること(計画Issue #409)を、
 * 実ブラウザでレイアウトを測って検証する(CSSのstickyはコンポーネントテスト(jsdom)では確かめられないため)。
 */
import { test, expect, type Page } from '@playwright/test'

function currentMonthDate(day: number): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

async function setupData(page: Page, extraFoodEntries = 0) {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(
    async ({ entryDate, extraFoodEntries }) => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const [member] = await client.householdMember.findAll()
      const cash = await client.account.create({ category: 'asset', name: '分析用現金', isReconcilable: false })
      const salary = await client.account.create({ category: 'revenue', name: '分析用給与', isReconcilable: null })
      const food = await client.account.create({ category: 'expense', name: '分析用食費', isReconcilable: null })
      await client.journalEntry.create({
        entryDate,
        memo: '分析用の給料',
        householdMemberId: member.id,
        lines: [
          { householdMemberId: member.id, accountId: cash.id, side: 'debit', amount: 200000 },
          { householdMemberId: member.id, accountId: salary.id, side: 'credit', amount: 200000 },
        ],
      })
      await client.journalEntry.create({
        entryDate,
        memo: '分析用のスーパー',
        householdMemberId: member.id,
        lines: [
          { householdMemberId: member.id, accountId: food.id, side: 'debit', amount: 3000 },
          { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 3000 },
        ],
      })
      // 仕訳行のダイアログをスクロールさせるための、食費の仕訳(最初のスーパーと合わせて 1+N 行)
      for (let i = 1; i <= extraFoodEntries; i++) {
        await client.journalEntry.create({
          entryDate,
          memo: `分析用の食事${i}`,
          householdMemberId: member.id,
          lines: [
            { householdMemberId: member.id, accountId: food.id, side: 'debit', amount: 100 + i },
            { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 100 + i },
          ],
        })
      }
      await client.autoSave.flush()
    },
    { entryDate: currentMonthDate(10), extraFoodEntries },
  )
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
}

async function openAnalysis(page: Page) {
  await page.getByRole('link', { name: '分析', exact: true }).click()
  await expect(page.getByRole('heading', { name: '分析', level: 1 })).toBeVisible()
}

test.describe('分析画面', () => {
  test('仕訳行のダイアログは、スクロールしても「当期｜比較期」の切替と表の列見出しが上に残る(計画Issue #409)', async ({ page }) => {
    await setupData(page, 30)
    await openAnalysis(page)

    await page.getByRole('region', { name: '損益計算書(PL)' }).getByRole('button', { name: '分析用食費' }).click()
    const dialog = page.getByRole('dialog')
    const body = dialog.locator('.modal-dialog__body')
    const switchGroup = dialog.getByRole('group', { name: '表示する期間' })
    const head = dialog.getByRole('columnheader', { name: '日付' })
    await expect(switchGroup).toBeVisible()

    // スクロール前の切替と列見出しの位置(固定したあとと、ずれないこと)
    const switchBefore = (await switchGroup.boundingBox())!
    const headBefore = (await head.boundingBox())!

    // 本文を下までスクロールする(31行あり、本文より高い)
    const scrolled = await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    })
    expect(scrolled).toBeGreaterThan(200)

    const bodyBox = (await body.boundingBox())!
    const switchBox = (await switchGroup.boundingBox())!
    const headBox = (await head.boundingBox())!
    // 切替は本文の上端に残り、列見出しはその直下に残る
    expect(Math.abs(switchBox.y - bodyBox.y)).toBeLessThanOrEqual(1)
    expect(headBox.y).toBeGreaterThanOrEqual(switchBox.y + switchBox.height - 1)
    expect(headBox.y).toBeLessThan(switchBox.y + switchBox.height + 16)
    // スクロールの前後で、切替と列見出しの位置も、その間隔も変わらない
    expect(Math.abs(switchBox.y - switchBefore.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(headBox.y - headBefore.y)).toBeLessThanOrEqual(1)

    // 列見出しの行と合計の行は、同じ高さにそろえる
    const headRowBox = (await head.locator('xpath=..').boundingBox())!
    const footerRowBox = (await dialog.getByRole('row', { name: /^合計/ }).boundingBox())!
    expect(Math.abs(headRowBox.height - footerRowBox.height)).toBeLessThanOrEqual(1)

    // 最初の区画の上に区切り線は引かず、列見出しは本文(白)と区別できる背景色にする
    const sectionBorder = await dialog.locator('.analysis-lines__section').first().evaluate((el) => getComputedStyle(el).borderTopWidth)
    expect(sectionBorder).toBe('0px')
    const headBackground = await head.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(headBackground).not.toBe('rgb(255, 255, 255)')
  })

  test('財務諸表タブにPLとBSが並び、貸借の不一致の警告は出ない', async ({ page }) => {
    await setupData(page)
    await openAnalysis(page)

    const pl = page.getByRole('region', { name: '損益計算書(PL)' })
    await expect(pl.getByText('分析用食費')).toBeVisible()
    const bs = page.getByRole('region', { name: '貸借対照表(BS)' })
    await expect(bs.getByText('分析用現金')).toBeVisible()
    await expect(bs.getByText(/貸借が一致/)).toHaveCount(0)
  })

  test('グラフの月の点の内訳にも「当期｜比較期」の切替があり、スクロールしても上に残り、押すと比較月(前月)の内訳に替わる(計画Issue #409)', async ({ page }) => {
    await setupData(page, 30)
    await openAnalysis(page)
    await page.getByRole('tab', { name: 'グラフ分析' }).click()

    const now = new Date()
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const label = (d: Date) => `${d.getFullYear()}年${d.getMonth() + 1}月`
    await page.getByRole('region', { name: '月次の収益と費用' }).getByRole('button', { name: new RegExp(`^${now.getMonth() + 1}月`) }).click()
    const dialog = page.getByRole('dialog', { name: `${label(now)}の内訳` })
    const body = dialog.locator('.modal-dialog__body')
    const switchGroup = dialog.getByRole('group', { name: '表示する期間' })
    await expect(switchGroup).toBeVisible()

    // 費用の行が31行あり、本文より高い。スクロールしても切替は本文の上端に残る
    const scrolled = await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    })
    expect(scrolled).toBeGreaterThan(200)
    const bodyBox = (await body.boundingBox())!
    const switchBox = (await switchGroup.boundingBox())!
    expect(Math.abs(switchBox.y - bodyBox.y)).toBeLessThanOrEqual(1)

    // 比較月(前月)に切り替えると、タイトルが前月に替わる(前月には仕訳が無い)
    await switchGroup.getByRole('button', { name: label(prev) }).click()
    const compare = page.getByRole('dialog', { name: `${label(prev)}の内訳` })
    await expect(compare).toBeVisible()
    await expect(compare.getByText('該当する仕訳はありません').first()).toBeVisible()
  })

  test('グラフ分析タブでグラフを押すと内訳のダイアログが開き、行を押すと仕訳の詳細が出る', async ({ page }) => {
    await setupData(page)
    await openAnalysis(page)
    await page.getByRole('tab', { name: 'グラフ分析' }).click()

    await expect(page.getByText('収益', { exact: true }).first()).toBeVisible()
    const flow = page.getByRole('region', { name: '月次の収益と費用' })
    const thisMonth = new Date().getMonth() + 1
    await flow.getByRole('button', { name: new RegExp(`^${thisMonth}月`) }).click()
    const list = page.getByRole('dialog', { name: `${new Date().getFullYear()}年${thisMonth}月の内訳` })
    await list.getByRole('button', { name: /分析用のスーパー/ }).click()

    const detail = page.getByRole('dialog', { name: '仕訳の詳細' })
    await expect(detail.getByText('分析用のスーパー')).toBeVisible()
    await expect(page.getByRole('heading', { name: '分析', level: 1 })).toBeVisible()
    // 詳細を閉じると内訳のダイアログに戻り、もう一度閉じると画面に戻る
    await page.keyboard.press('Escape')
    await expect(detail).toBeHidden()
    await expect(list).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()

    // 詳細の「この仕訳を編集」は、仕訳画面へ移らず、分析画面のまま編集ダイアログを開く(計画Issue #382)。保存すると内訳に反映される
    await flow.getByRole('button', { name: new RegExp(`^${thisMonth}月`) }).click()
    await list.getByRole('button', { name: /分析用のスーパー/ }).click()
    await detail.getByRole('button', { name: 'この仕訳を編集' }).click()
    const editDialog = page.getByRole('dialog', { name: '仕訳を編集' })
    await expect(editDialog).toBeVisible()
    await expect(detail).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '分析', level: 1 })).toBeVisible()
    await expect(page).toHaveURL(/\/reports\/analysis/)
    await editDialog.getByLabel('摘要').fill('分析用のスーパー(訂正)')
    await editDialog.getByRole('button', { name: '保存' }).click()
    await expect(editDialog).toHaveCount(0)
    await expect(list.getByRole('button', { name: /分析用のスーパー\(訂正\)/ })).toBeVisible()
    await expect(page).toHaveURL(/\/reports\/analysis/)
  })
})
