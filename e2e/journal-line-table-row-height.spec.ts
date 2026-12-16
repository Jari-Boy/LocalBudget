/**
 * 仕訳一覧の「明細行単位」の表の行の高さ(計画Issue #411)のE2Eテスト。実ブラウザ(Chromium)で、
 * (1)閲覧の行と、インライン編集中の行の高さがそろうこと(行を押して編集に入っても、表が上下に動かない)、
 * (2)編集中の左側の入力欄(取引日・摘要・コメント)が、1行目の高さに収まり、下端が1行目の下端(次の行との境目)に合うこと、
 * (3)編集中の仕訳の保存の行が、横にスクロールしても見えている範囲の右端に留まることを検証する。
 * 行の高さ・位置・position: sticky は jsdom で再現できないため、Playwright で検証する。
 * 事前データは page.evaluate 内で作り、flush() してから reload する(他のE2Eと同じ)。外部依存: Playwright(実ブラウザ、ネットワークなし)。
 */
import { test, expect, type Page } from '@playwright/test'

const VIEW_KEY = 'localbudget:journal-view-mode'
/** 高さの比較で許す誤差(px)。罫線は隣り合う行で半分ずつ共有されるため、0.5px単位の差が出る */
const TOLERANCE = 1.5

/** 借方2行・貸方1行の仕訳と、1行ずつの仕訳を作り、明細行単位の表で仕訳一覧を開く */
async function openLineView(page: Page, width = 1500) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  await page.evaluate(async () => {
    const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
    const client = await createDbClient()
    const a = await client.account.create({ category: 'expense', name: '高さ確認の日用品', isReconcilable: null })
    const b = await client.account.create({ category: 'expense', name: '高さ確認の消耗品', isReconcilable: null })
    const cash = await client.account.create({ category: 'asset', name: '高さ確認の現金', isReconcilable: false })
    const [member] = await client.householdMember.findAll()
    await client.journalEntry.create({
      entryDate: '2026-11-30',
      memo: '複数行の仕訳',
      comment: 'まとめ買い',
      householdMemberId: member.id,
      lines: [
        { householdMemberId: member.id, accountId: a.id, side: 'debit', amount: 1080 },
        { householdMemberId: member.id, accountId: b.id, side: 'debit', amount: 500 },
        { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 1580 },
      ],
    })
    await client.journalEntry.create({
      entryDate: '2026-12-02',
      memo: '単純な仕訳',
      householdMemberId: member.id,
      lines: [
        { householdMemberId: member.id, accountId: a.id, side: 'debit', amount: 300 },
        { householdMemberId: member.id, accountId: cash.id, side: 'credit', amount: 300 },
      ],
    })
    await client.autoSave.flush()
  })
  await page.evaluate((key) => localStorage.setItem(key, 'line'), VIEW_KEY)
  await page.reload()
  await page.getByRole('link', { name: '仕訳', exact: true }).click()
  await expect(page.getByRole('table', { name: '仕訳の明細行' })).toBeVisible()
}

test.describe('明細行単位の表の行の高さ(閲覧と編集)', () => {
  test('キーのガイド(ふきだし)の文言は、ボタンの名前に混ざらない(保存ボタンの名前は「保存」のまま)', async ({ page }) => {
    await openLineView(page)
    await page.getByRole('button', { name: '複数行の仕訳' }).click()
    await expect(page.getByRole('button', { name: '保存', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'キャンセル', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '仕訳を削除', exact: true })).toBeVisible()
  })

  test('閲覧の行と編集中の行の高さがそろい、行を押して編集に入っても表が上下に動かない', async ({ page }) => {
    await openLineView(page)
    const second = page.locator('table[aria-label="仕訳の明細行"] tbody').filter({ hasText: '複数行の仕訳' })
    const viewRows = await second.locator('tr').evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().height))
    const topBefore = (await second.boundingBox())!.y

    await page.getByRole('button', { name: '複数行の仕訳' }).click()
    await expect(page.getByLabel('取引日')).toBeVisible()
    const editRows = await page
      .locator('tbody.journal-line-table__editing tr')
      .evaluateAll((trs) => trs.slice(0, 2).map((tr) => tr.getBoundingClientRect().height))

    // 明細の2行(借方2行)の高さが、閲覧と編集で同じ
    expect(viewRows).toHaveLength(2)
    for (let i = 0; i < 2; i += 1) expect(Math.abs(editRows[i] - viewRows[i])).toBeLessThan(TOLERANCE)
    // 編集に入っても、その仕訳の上端は動かない
    const topAfter = (await page.locator('tbody.journal-line-table__editing').boundingBox())!.y
    expect(Math.abs(topAfter - topBefore)).toBeLessThan(TOLERANCE)
  })

  test('編集中の左側の入力欄(取引日・摘要・コメント)は、1行目の高さに収まり、下端が1行目の下端に合う', async ({ page }) => {
    await openLineView(page)
    await page.getByRole('button', { name: '複数行の仕訳' }).click()
    await expect(page.getByLabel('取引日')).toBeVisible()
    const result = await page.evaluate(() => {
      const bottom = (el: Element | null) => el!.getBoundingClientRect().bottom
      const top = (el: Element | null) => el!.getBoundingClientRect().top
      const trs = document.querySelectorAll('tbody.journal-line-table__editing tr')
      return {
        date: [top(document.querySelector('input[aria-label="取引日"]')), bottom(document.querySelector('input[aria-label="取引日"]'))],
        memo: bottom(document.querySelector('input[aria-label="摘要"]')),
        comment: bottom(document.querySelector('input[aria-label="コメント"]')),
        firstRowBottom: bottom(trs[0]),
        secondRowTop: top(trs[1]),
        firstRowTop: top(trs[0]),
      }
    })
    // 取引日・摘要・コメントの下端がそろう(取引日の標準の高さではみ出さない)
    expect(Math.abs(result.memo - result.date[1])).toBeLessThan(0.5)
    expect(Math.abs(result.comment - result.date[1])).toBeLessThan(0.5)
    // 下端が、1行目と2行目の境目(罫線)に合う
    expect(Math.abs(result.date[1] - result.secondRowTop)).toBeLessThan(TOLERANCE)
    // 入力欄の上端は、1行目の上端のすぐ下(罫線の分)
    expect(result.date[0] - result.firstRowTop).toBeLessThan(TOLERANCE + 1)
  })

  test('保存の行(保存・キャンセル・仕訳を削除)は、表を横にスクロールしても、見えている範囲の右端に留まる', async ({ page }) => {
    await openLineView(page, 900)
    await page.getByRole('button', { name: '複数行の仕訳' }).click()
    const save = page.getByRole('button', { name: '保存' })
    const del = page.getByRole('button', { name: '仕訳を削除' })
    await expect(del).toBeVisible()
    const region = page.locator('.journal-line-table')
    const regionBox = (await region.boundingBox())!

    await region.evaluate((el) => {
      el.scrollLeft = el.scrollWidth
    })
    const scrolled = await region.evaluate((el) => el.scrollLeft)
    expect(scrolled).toBeGreaterThan(0)
    const delBox = (await del.boundingBox())!
    // 横にスクロールしても、仕訳を削除のボタンは枠の右端の内側に見え続ける
    expect(delBox.x + delBox.width).toBeLessThanOrEqual(regionBox.x + regionBox.width + 1)
    expect(delBox.x).toBeGreaterThanOrEqual(regionBox.x)
    await expect(save).toBeInViewport()

    await region.evaluate((el) => {
      el.scrollLeft = 0
    })
    // 左端へ戻しても、見えている範囲の中にある(固定の位置が、スクロールの位置によらず枠の右端の近くにある)
    const delBox0 = (await del.boundingBox())!
    expect(delBox0.x + delBox0.width).toBeLessThanOrEqual(regionBox.x + regionBox.width + 1)
    expect(Math.abs(delBox0.x - delBox.x)).toBeLessThan(8)
  })
})
