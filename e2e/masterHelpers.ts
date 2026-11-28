/**
 * 科目マスタのE2E用の操作(計画Issue #322)。科目は区分のサブタブで1区分ずつ表示され、グループは閉じて始まるため、
 * 一覧の中の科目を探す前に、区分のタブを選び、グループを開く。
 */
import { expect, type Page } from '@playwright/test'

/** 科目マスタの区分のタブ(資産・負債・資本・収益・費用)を選ぶ */
export async function showAccountCategory(page: Page, category: string) {
  await page.getByRole('tab', { name: new RegExp(`^${category}`) }).click()
}

/**
 * 表示中の区分のすべてのグループを開く。グループの行を右クリックして「すべてのグループを展開」を選ぶ、利用者と同じ操作で開く。
 * グループが1つも無い区分では何もしない
 */
export async function expandAllGroups(page: Page) {
  const toggles = page.getByRole('button', { name: /を開閉$/ })
  // 一覧の描画を待つ(グループの行が出るか、タブが選ばれて表の描画が済むまで)
  await expect(page.getByRole('tab', { selected: true })).toBeVisible()
  if ((await toggles.count()) === 0) return
  await toggles.first().locator('xpath=ancestor::tr').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'すべてのグループを展開' }).click()
}

/** 費用のタブを選び、グループを開く。標準の費用科目(食費・交通費など)を探す前に使う */
export async function showExpenseAccounts(page: Page) {
  await showAccountCategory(page, '費用')
  await expandAllGroups(page)
}
