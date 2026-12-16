/**
 * 割勘・精算画面(計画Issue #153)のE2Eテスト。実ブラウザ(Chromium)で、サイドナビの「割勘・精算」から
 * 「割勘」「精算」「履歴」の3タブを操作し、Web Worker + RPC層を経由して以下を検証する:
 * (1)割勘できる仕訳だけが候補になる(費用の行が無い仕訳・割勘仕訳自身は出ない)、(2)世帯メンバーとの
 * 割勘の記録と履歴タブへの表示、(3)世帯外の相手(取引先)との割勘、(4)複数の仕訳をまとめた割勘が
 * 1件の仕訳になる、(5)精算タブでの精算(方向ごとに精算の仕訳を起票して、バッチが精算済みになる)、
 * (6)精算前の割勘の取り消し(2回押し)。事前データは別Workerで作ってからreloadして反映する
 * (journal-entry.spec.tsと同じ方針)。旧「割勘対象選択」「割勘フォーム」「精算」「割勘履歴」の4画面の
 * E2E(expense-splitting.spec.ts)を、この1画面に合わせて書き直したもの。
 */
import { test, expect, type Page } from '@playwright/test'

interface BaseData {
  friendId: number
  expenseAccountId: number
  cashAccountId: number
  settlementBatchId: number
}

/**
 * 割勘/精算に共通して必要な世帯メンバー・取引先・科目・精算バッチ(計画Issue #133、
 * `settlement_batches`)を1つのWorker内でまとめて作成し、flush()で即座にIndexedDBへ
 * 永続化してからreloadする(journal-entry.spec.tsのsetupAccountsAndReloadと同じ、
 * 別Workerの後勝ち上書きを避ける方針)。既定の世帯メンバー(seedDefaultHouseholdMemberで
 * 1件自動作成済み)はfromMemberとして使う。未収金(精算バッチ)・未払金(精算バッチ)科目はWorker起動時に
 * seedAdvanceAccountsが自動投入するため、ここでは作成しない(手動で同名の科目を作成すると
 * 科目名の一意制約に反する)。
 */
async function setupBaseData(page: Page, settlementBatchName: string): Promise<BaseData> {
  const result = await page.evaluate(async (name) => {
    const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
    const client = await createDbClient()
    const [defaultMember] = await client.householdMember.findAll()
    const memberB = await client.householdMember.create({ name: '割勘相手Bさん' })
    const friend = await client.counterparty.create({ name: '割勘相手の友人Cさん' })
    const expenseAccount = await client.account.create({
      category: 'expense',
      name: '割勘用食費',
      isReconcilable: null,
    })
    const cashAccount = await client.account.create({
      category: 'asset',
      name: '割勘用現金',
      isReconcilable: false,
    })
    // 精算バッチは(世帯メンバー + 相手)の組を必ず持つ。既定の世帯メンバーと割勘相手Bさんの組にする(計画Issue #340)
    const settlementBatch = await client.settlementBatch.create({
      name,
      type: 'expense_splitting',
      householdMemberId: defaultMember.id,
      partner: { kind: 'householdMember', id: memberB.id },
    })
    await client.autoSave.flush()
    return {
      friendId: friend.id,
      expenseAccountId: expenseAccount.id,
      cashAccountId: cashAccount.id,
      settlementBatchId: settlementBatch.id,
    }
  }, settlementBatchName)
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  return result
}

/** 元の支出仕訳(食費)を作成し、flush+reloadする */
async function createOriginalExpenseEntry(
  page: Page,
  data: Pick<BaseData, 'expenseAccountId' | 'cashAccountId'>,
  memo: string,
  amount: number,
): Promise<number> {
  const entryId = await page.evaluate(
    async ({ expenseAccountId, cashAccountId, memo: entryMemo, amount: entryAmount }) => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const [defaultMember] = await client.householdMember.findAll()
      const entry = await client.journalEntry.create({
        entryDate: '2026-08-01',
        memo: entryMemo,
        householdMemberId: defaultMember.id,
        lines: [
          { householdMemberId: defaultMember.id, accountId: expenseAccountId, side: 'debit', amount: entryAmount },
          { householdMemberId: defaultMember.id, accountId: cashAccountId, side: 'credit', amount: entryAmount },
        ],
      })
      await client.autoSave.flush()
      return entry.id
    },
    { ...data, memo, amount },
  )
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  return entryId
}


async function waitForJournalEntryCount(page: Page, expectedCount: number) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
          const client = await createDbClient()
          return (await client.journalEntry.findAll()).length
        }),
      { timeout: 15000 },
    )
    .toBe(expectedCount)
}

const MONEY_500 = /[¥￥]500/
const MONEY_1000 = /[¥￥]1,000/

/** 起動時に自動作成される既定の世帯メンバーの名前(seedDefaultHouseholdMember) */
const DEFAULT_MEMBER_NAME = '自分'
/** 割勘で作られる精算バッチの名前(案件 | 世帯メンバー × 相手。世帯メンバー2人の組は小さいID順)。案件は addAndChooseCase の既定名 */
const SPLIT_BATCH_NAME = `e2eの案件 | ${DEFAULT_MEMBER_NAME} × 割勘相手Bさん`

/** サイドナビから割勘・精算画面を開く */
async function openSplitSettle(page: Page) {
  await page.getByRole('navigation', { name: 'メインメニュー' }).getByRole('link', { name: '割勘・精算' }).click()
  await expect(page.getByRole('heading', { name: '割勘・精算' })).toBeVisible()
}

/** 選択ツリー(TreeSelect)のボタンを開き、名前の項目を選ぶ。同じ名前のボタンが複数あるときは index 番目(0始まり) */
async function chooseFromTree(page: Page, triggerName: RegExp, optionName: string, index = 0) {
  await page.getByRole('button', { name: triggerName }).nth(index).click()
  await page.getByRole('dialog').getByRole('button', { name: optionName, exact: true }).click()
}

/** 精算の仕訳を起票するダイアログ(計画Issue #341)で、変更できる科目の欄(精算バッチの行の科目は固定)を開いて、名前の科目を選ぶ */
async function chooseSettleEntryAccount(page: Page, optionName: string) {
  const dialog = page.getByRole('dialog', { name: '精算の仕訳を起票' })
  await dialog.getByRole('button', { name: /^科目/, disabled: false }).click()
  await page.getByRole('dialog', { name: '科目' }).getByRole('button', { name: optionName, exact: true }).click()
  return dialog
}

/** 負担する人を、1行目に相手(割勘の相手)・2行目に立て替えた本人(既定の世帯メンバー)として選ぶ。割合は初期値の50%ずつ */
async function choosePayerAndPartner(page: Page, partnerName: string) {
  await chooseFromTree(page, /^分担相手/, partnerName, 0)
  await chooseFromTree(page, /^分担相手/, DEFAULT_MEMBER_NAME, 1)
}

/** 摘要の行(仕訳の先頭の行)の、借方側のチェックボックス(計画Issue #271で明細行単位の表になった) */
function debitCheckbox(page: Page, memo: string) {
  return page
    .getByRole('button', { name: memo, exact: true })
    .locator('xpath=ancestor::tr')
    .getByRole('checkbox', { name: /^借方の.*の行を選択$/ })
}

/** 案件(精算バッチのグループ)を、その場で追加して選ぶ。割勘は案件が必須(計画Issue #340) */
async function addAndChooseCase(page: Page, caseName = 'e2eの案件') {
  await page.getByRole('button', { name: /^案件/ }).click()
  await page.getByRole('dialog', { name: '案件' }).getByRole('button', { name: '+ 案件を追加' }).click()
  await page.getByLabel('案件名').fill(caseName)
  await page.getByRole('button', { name: '追加', exact: true }).click()
  await expect(page.getByRole('button', { name: `案件: ${caseName}` })).toBeVisible()
}

async function splitWithMember(page: Page, memo: string) {
  await debitCheckbox(page, memo).check()
  await choosePayerAndPartner(page, '割勘相手Bさん')
  await addAndChooseCase(page)
  await page.getByLabel('摘要', { exact: true }).fill(`${memo}の割勘`)
  await page.getByRole('button', { name: '割勘を記録' }).click()
  await expect(page.getByText('割勘を記録しました')).toBeVisible()
}

test.describe('割勘タブ', () => {
  test('割勘できる仕訳だけが候補に出る(費用・収益の行が無い仕訳・割勘仕訳自身は出ない)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '候補テスト')
    await createOriginalExpenseEntry(page, data, '候補になる食事代', 1000)
    await page.evaluate(async () => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const [member] = await client.householdMember.findAll()
      const accounts = await client.account.findAll()
      const cash = accounts.find((a) => a.name === '割勘用現金')!
      const savings = await client.account.create({ category: 'asset', name: '割勘用預金', isReconcilable: false })
      await client.journalEntry.create({
        entryDate: '2026-08-02',
        memo: '候補にならない預金移動',
        householdMemberId: member.id,
        lines: [
          { householdMemberId: member.id, accountId: cash.id, side: 'debit', amount: 300000 },
          { householdMemberId: member.id, accountId: savings.id, side: 'credit', amount: 300000 },
        ],
      })
      await client.autoSave.flush()
    })
    await page.reload()

    await openSplitSettle(page)
    const table = page.getByRole('region', { name: '割勘する行' })
    await expect(table.getByText('候補になる食事代')).toBeVisible()
    await expect(table.getByText('候補にならない預金移動')).toHaveCount(0)

    await splitWithMember(page, '候補になる食事代')
    await waitForJournalEntryCount(page, 3)
    // 割勘した元の仕訳と、割勘仕訳自身(割勘の割勘)は候補から外れる
    await expect(table.getByText('候補になる食事代')).toHaveCount(0)
    await expect(table.getByText('候補になる食事代の割勘')).toHaveCount(0)
  })

  test('摘要の列幅を狭くでき、長い摘要は省略表示になる(列幅の調整、計画Issue #271)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '列幅テスト')
    const longMemo = '列幅テストの長い長い長い長い長い長い長い長い長い長い長い長い長い長い摘要'
    await createOriginalExpenseEntry(page, data, longMemo, 1000)

    await openSplitSettle(page)
    const table = page.getByRole('region', { name: '割勘する行' })
    const memoCell = table.getByRole('button', { name: longMemo, exact: true }).locator('xpath=ancestor::td')
    const handle = table.getByRole('separator', { name: '摘要の列幅' })
    const before = (await memoCell.boundingBox())!.width

    // 初期の幅(220px)から、最小の幅(48px)まで ← キーで狭める。文字の長さに引きずられて広いままにならない
    await handle.focus()
    for (let i = 0; i < 25; i += 1) await handle.press('ArrowLeft')

    const after = (await memoCell.boundingBox())!.width
    expect(after).toBeLessThan(before - 100)
    expect(after).toBeLessThanOrEqual(60)
    // 摘要のボタンは、列からはみ出さない(省略表示)
    const button = table.getByRole('button', { name: longMemo, exact: true })
    expect((await button.boundingBox())!.width).toBeLessThanOrEqual(after)
  })

  test('世帯メンバーとの割勘を記録すると、履歴タブに参加者・割勘の総額・未精算で出る', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '履歴テスト')
    await createOriginalExpenseEntry(page, data, '履歴テストの食事代', 1000)

    await openSplitSettle(page)
    await splitWithMember(page, '履歴テストの食事代')
    await waitForJournalEntryCount(page, 2)

    // 過去の割勘は割勘タブには出ず、精算の右どなりの「履歴」タブに出る
    await expect(page.getByRole('region', { name: '割勘履歴' })).toHaveCount(0)
    await page.getByRole('tab', { name: '履歴' }).click()
    const history = page.getByRole('region', { name: '割勘履歴' })
    await expect(history.getByRole('heading', { name: '過去の割勘' })).toBeVisible()
    const row = history.getByRole('row').filter({ hasText: '履歴テストの食事代' })
    await expect(row).toContainText(`${DEFAULT_MEMBER_NAME}、割勘相手Bさん`)
    await expect(row).toContainText(MONEY_1000)
    await expect(row).toContainText('e2eの案件')
    await expect(row).toContainText('未精算')

    // 履歴の摘要を押すと、仕訳画面へ移動せずダイアログで仕訳の詳細を見られる
    await row.getByRole('button', { name: '履歴テストの食事代' }).click()
    const dialog = page.getByRole('dialog', { name: '仕訳の詳細' })
    await expect(dialog).toContainText('履歴テストの食事代の割勘')
    await expect(page).toHaveURL(/\/journal\/splitting/)
    await dialog.getByRole('button', { name: '閉じる' }).click()
    await expect(dialog).toHaveCount(0)

    // 詳細の「この仕訳を編集」は、仕訳画面へ移らず、履歴の画面のまま編集ダイアログを開く(計画Issue #382)
    await row.getByRole('button', { name: '履歴テストの食事代' }).click()
    await page.getByRole('dialog', { name: '仕訳の詳細' }).getByRole('button', { name: 'この仕訳を編集' }).click()
    const editDialog = page.getByRole('dialog', { name: '仕訳を編集' })
    await expect(editDialog).toBeVisible()
    await expect(page).toHaveURL(/\/journal\/splitting/)
    await expect(page.getByRole('dialog', { name: '仕訳の詳細' })).toHaveCount(0)
    await editDialog.getByRole('button', { name: 'キャンセル' }).click()
    await expect(editDialog).toHaveCount(0)
    await expect(history.getByRole('heading', { name: '過去の割勘' })).toBeVisible()
  })

  test('世帯外の相手(取引先)を分担相手に選んで割勘できる', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '世帯外テスト')
    await createOriginalExpenseEntry(page, data, '世帯外テストの食事代', 1000)

    await openSplitSettle(page)
    await debitCheckbox(page, '世帯外テストの食事代').check()
    await choosePayerAndPartner(page, '割勘相手の友人Cさん')
    await addAndChooseCase(page)
    await page.getByLabel('摘要', { exact: true }).fill('世帯外テストの食事代の割勘')
    await page.getByRole('button', { name: '割勘を記録' }).click()
    await expect(page.getByText('割勘を記録しました')).toBeVisible()

    await waitForJournalEntryCount(page, 2)
    await page.getByRole('tab', { name: '履歴' }).click()
    const row = page.getByRole('region', { name: '割勘履歴' }).getByRole('row').filter({ hasText: '世帯外テストの食事代' })
    await expect(row).toContainText('割勘相手の友人Cさん')
  })

  test('分担相手を選ばずに記録しようとするとエラーになり、仕訳は作られない', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '未選択テスト')
    await createOriginalExpenseEntry(page, data, '未選択テストの食事代', 1000)

    await openSplitSettle(page)
    await debitCheckbox(page, '未選択テストの食事代').check()
    await addAndChooseCase(page)
    await page.getByRole('button', { name: '割勘を記録' }).click()

    await expect(page.getByRole('alert')).toContainText('分担相手を選んでください')
    await waitForJournalEntryCount(page, 1)
  })

  test('複数の仕訳をまとめて割勘すると、同じ相手の分は1件の仕訳になる', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, 'まとめテスト')
    await createOriginalExpenseEntry(page, data, 'まとめ1', 1000)
    await createOriginalExpenseEntry(page, data, 'まとめ2', 600)

    await openSplitSettle(page)
    await debitCheckbox(page, 'まとめ1').check()
    await debitCheckbox(page, 'まとめ2').check()
    await choosePayerAndPartner(page, '割勘相手Bさん')
    await addAndChooseCase(page)
    await page.getByLabel('摘要', { exact: true }).fill('まとめの割勘')
    await page.getByRole('button', { name: '割勘を記録' }).click()
    await expect(page.getByText('割勘を記録しました')).toBeVisible()

    // 元の2件 + 割勘の複合仕訳1件
    await waitForJournalEntryCount(page, 3)
  })

  test('精算前の割勘は履歴タブから、確認ダイアログで「完全に削除する」を選んで取り消せる', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '取り消しテスト')
    await createOriginalExpenseEntry(page, data, '取り消しテストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '取り消しテストの食事代')
    await waitForJournalEntryCount(page, 2)

    await page.getByRole('tab', { name: '履歴' }).click()
    const row = page.getByRole('region', { name: '割勘履歴' }).getByRole('row').filter({ hasText: '取り消しテストの食事代' })
    await row.getByRole('button', { name: 'この割勘を取り消す' }).click()
    await page.getByRole('dialog', { name: '割勘を取り消しますか?' }).getByRole('button', { name: '完全に削除する' }).click()

    await waitForJournalEntryCount(page, 1)
    await page.getByRole('tab', { name: '割勘' }).click()
    await expect(page.getByRole('region', { name: '割勘する行' }).getByText('取り消しテストの食事代')).toBeVisible()
  })
})

test.describe('割勘の下書き(計画Issue #410)', () => {
  test('履歴タブで「下書きに戻す」を選ぶと割勘が下書きになり、再開して記録し直すと下書きは消える', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '下書きテスト')
    await createOriginalExpenseEntry(page, data, '下書きテストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '下書きテストの食事代')
    await waitForJournalEntryCount(page, 2)

    await page.getByRole('tab', { name: '履歴' }).click()
    await page.getByRole('button', { name: 'この割勘を取り消す' }).click()
    await page.getByRole('dialog', { name: '割勘を取り消しますか?' }).getByRole('button', { name: '下書きに戻す' }).click()
    await expect(page.getByText(/下書きに戻しました/)).toBeVisible()
    await waitForJournalEntryCount(page, 1)

    await page.getByRole('tab', { name: /^下書き/ }).click()
    const row = page.getByRole('region', { name: '割勘の下書き' }).getByRole('row').filter({ hasText: '下書きテストの食事代の割勘' })
    await expect(row.getByText('取り消し')).toBeVisible()
    await row.getByRole('button', { name: '再開' }).click()

    await expect(page.getByText(/^下書きを再開中/)).toBeVisible()
    await expect(page.getByLabel('摘要', { exact: true })).toHaveValue('下書きテストの食事代の割勘')
    await page.getByRole('button', { name: '割勘を記録' }).click()
    await expect(page.getByText('割勘を記録しました')).toBeVisible()
    await waitForJournalEntryCount(page, 2)

    await page.getByRole('tab', { name: /^下書き/ }).click()
    await expect(page.getByText('下書きはありません')).toBeVisible()
  })

  test('割勘タブの「一時保存」で下書きができ、下書きタブから破棄できる', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '一時保存テスト')
    await createOriginalExpenseEntry(page, data, '一時保存テストの食事代', 1000)
    await openSplitSettle(page)

    await debitCheckbox(page, '一時保存テストの食事代').check()
    await page.getByLabel('摘要', { exact: true }).fill('途中のメモ')
    await page.getByRole('button', { name: '一時保存', exact: true }).click()
    await expect(page.getByText('一時保存しました')).toBeVisible()

    await page.getByRole('tab', { name: /^下書き/ }).click()
    const row = page.getByRole('region', { name: '割勘の下書き' }).getByRole('row').filter({ hasText: '途中のメモ' })
    await expect(row.getByText('一時保存')).toBeVisible()
    await row.getByRole('button', { name: '破棄' }).click()
    await row.getByRole('button', { name: '本当に破棄する' }).click()
    await expect(page.getByText('下書きはありません')).toBeVisible()
  })
})

test.describe('精算タブ', () => {
  /** 割勘して、精算タブを開く。一覧の画面が出ている(計画Issue #342) */
  async function openSettleTab(page: Page) {
    await page.getByRole('tab', { name: '精算' }).click()
    return page.getByRole('region', { name: '精算バッチ一覧' })
  }

  test('方向ごとに精算の仕訳を起票すると、バッチが精算済みになる', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '精算テスト')
    await createOriginalExpenseEntry(page, data, '精算テストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '精算テストの食事代')
    await waitForJournalEntryCount(page, 2)

    const list = await openSettleTab(page)
    const row = list.getByRole('row').filter({ hasText: SPLIT_BATCH_NAME })
    // 一覧の「残っている残高」に、誰の未収金・未払金がいくら残っているかが出る
    await expect(row).toContainText(MONEY_500)
    await expect(row).toContainText('の未収金')
    await expect(row).toContainText('の未払金')
    await row.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()

    // バッチを押すと、同じタブの中で作業画面になる
    const bar = page.getByRole('region', { name: '精算の対象' })
    await expect(bar).toBeVisible()
    for (const direction of [/の未収金/, /の未払金/]) {
      await bar.getByRole('group', { name: '精算の方向' }).getByRole('button', { name: direction }).click()
      await page.getByRole('button', { name: '+ 精算の仕訳を起票' }).click()
      const dialog = await chooseSettleEntryAccount(page, '割勘用現金')
      await expect(dialog.getByLabel('割勘用現金の金額')).toHaveValue('500')
      await dialog.getByRole('button', { name: '起票してバッチに紐付け' }).click()
      // 残高が0になった2回目は、結果の表示が「クローズしますか?」の案内に変わる
      await expect(page.getByText('仕訳を起票してバッチに紐付けました').or(page.getByText('残高が0になりました。クローズしますか?')).first()).toBeVisible()
    }

    await waitForJournalEntryCount(page, 4)

    // 残高が0になっても、利用者がクローズするまでは未精算のまま。「クローズしますか?」と促される(計画Issue #249)
    await expect(page.getByRole('dialog', { name: 'クローズの確認' })).toBeVisible()
    await page.getByRole('dialog', { name: 'クローズの確認' }).getByRole('button', { name: 'クローズする' }).click()

    // クローズすると、作業画面はクローズ済みの表示になり、一覧に戻ると精算済みとして並ぶ
    await expect(page.getByText(/精算済みのバッチです/)).toBeVisible()
    await bar.getByRole('button', { name: '← バッチ一覧' }).click()
    await expect(page.getByRole('button', { name: /^精算済み 1/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true })).toBeVisible()
  })

  test('行を選ばずに「精算完了」を押すと、確認のあとに振替の仕訳が1本作られてクローズされ、「再オープン」で削除されて残高が元に戻る(計画Issue #359・#362)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, 'クローズテスト')
    await createOriginalExpenseEntry(page, data, 'クローズテストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, 'クローズテストの食事代')
    await waitForJournalEntryCount(page, 2)

    const list = await openSettleTab(page)
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    const bar = page.getByRole('region', { name: '精算の対象' })
    await expect(bar.getByRole('button', { name: 'バッチの操作' })).toHaveCount(0)

    // 残高(未収金500・未払金500)が残ったまま、行を選ばずに完了する。確認に、振り替える残高と振替先が出る
    await bar.getByRole('button', { name: '精算完了' }).click()
    const confirm = page.getByRole('dialog', { name: '精算完了の確認' })
    await expect(confirm).toContainText('未精算の残高があります')
    await expect(confirm).toContainText('→ 雑損失')
    await expect(confirm).toContainText('→ 雑収入')
    await confirm.getByRole('button', { name: '仕訳を作って完了する' }).click()

    // クローズ済みの作業画面になり、振替の仕訳が1本(未収金・未払金の振替を1本にまとめる。計画Issue #362)増える
    await expect(bar.getByRole('button', { name: '再オープン' })).toBeVisible()
    await waitForJournalEntryCount(page, 3)
    await bar.getByRole('button', { name: '← バッチ一覧' }).click()
    await expect(page.getByRole('button', { name: /^精算済み 1/ })).toHaveAttribute('aria-pressed', 'true')

    // 再オープンすると、振替の仕訳が削除されて残高が元に戻り、未精算に戻る
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    await bar.getByRole('button', { name: '再オープン' }).click()
    await expect(bar.getByRole('button', { name: '精算完了' })).toBeVisible()
    await waitForJournalEntryCount(page, 2)
    await bar.getByRole('button', { name: '← バッチ一覧' }).click()
    await expect(page.getByRole('button', { name: /^精算済み 0/ })).toBeVisible()
    await expect(list.getByRole('row').filter({ hasText: SPLIT_BATCH_NAME })).toContainText(MONEY_500)
  })

  test('固定バーの矢印で2段目をたたむと、1段目だけが残り、もう一度押すと戻る(計画Issue #359)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '折りたたみテスト')
    await createOriginalExpenseEntry(page, data, '折りたたみテストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '折りたたみテストの食事代')
    await waitForJournalEntryCount(page, 2)

    const list = await openSettleTab(page)
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    const bar = page.getByRole('region', { name: '精算の対象' })
    const fold = bar.getByRole('button', { name: '精算の設定をたたむ' })
    await expect(fold).toHaveAttribute('aria-expanded', 'true')
    await expect(bar.getByRole('group', { name: '精算の方向' })).toBeVisible()

    await fold.click()
    const unfold = bar.getByRole('button', { name: '精算の設定を開く' })
    await expect(unfold).toHaveAttribute('aria-expanded', 'false')
    await expect(bar.getByRole('group', { name: '精算の方向' })).toHaveCount(0)
    await expect(bar.getByRole('button', { name: '精算完了' })).toBeVisible()
    await expect(bar.getByRole('button', { name: '← バッチ一覧' })).toBeVisible()

    await unfold.click()
    await expect(bar.getByRole('group', { name: '精算の方向' })).toBeVisible()
  })

  test('精算で紐づけた行は、紐づけを解除でき、バッチの残高が元に戻る', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '解除テスト')
    await createOriginalExpenseEntry(page, data, '解除テストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '解除テストの食事代')
    await waitForJournalEntryCount(page, 2)

    const list = await openSettleTab(page)
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    const bar = page.getByRole('region', { name: '精算の対象' })
    await page.getByRole('button', { name: '+ 精算の仕訳を起票' }).click()
    const dialog = await chooseSettleEntryAccount(page, '割勘用現金')
    await dialog.getByRole('button', { name: '起票してバッチに紐付け' }).click()
    await expect(bar.getByText('仕訳を起票してバッチに紐付けました')).toBeVisible()

    // 「このバッチの仕訳」のダイアログで、精算で紐づけた行の紐づけを解除する
    await bar.getByRole('button', { name: /^このバッチの仕訳/ }).click()
    const related = page.getByRole('dialog', { name: 'このバッチの仕訳' })
    await related.getByRole('button', { name: /の紐づけを解除$/ }).click()
    await related.getByRole('button', { name: '本当に解除する' }).click()
    await expect(bar.getByText('紐づけを解除しました')).toBeVisible()
    await related.getByRole('button', { name: '閉じる' }).click()

    await bar.getByRole('button', { name: '← バッチ一覧' }).click()
    const row = list.getByRole('row').filter({ hasText: SPLIT_BATCH_NAME })
    await expect(row).toContainText(/の未収金 [¥￥]500/)
    await expect(row).toContainText(/の未払金 [¥￥]500/)
    // 仕訳は削除されず、割勘仕訳・元の仕訳・精算の仕訳の3件が残る
    await waitForJournalEntryCount(page, 3)
  })

  test('科目が未分類の入金の行は、科目を未収金(精算バッチ)に変えて紐づけられる(計画Issue #342)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, '科目変更テスト')
    await createOriginalExpenseEntry(page, data, '科目変更テストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, '科目変更テストの食事代')
    await waitForJournalEntryCount(page, 2)
    // 取込のように、相手科目が収益(未分類)のまま入金された仕訳を足す
    await page.evaluate(async (cashAccountId) => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const [defaultMember] = await client.householdMember.findAll()
      const income = await client.account.create({ category: 'revenue', name: '割勘用の未分類収入', isReconcilable: null })
      await client.journalEntry.create({
        entryDate: '2026-08-05',
        memo: '友人からの入金(未分類)',
        householdMemberId: defaultMember.id,
        lines: [
          { householdMemberId: defaultMember.id, accountId: cashAccountId, side: 'debit', amount: 500 },
          { householdMemberId: defaultMember.id, accountId: income.id, side: 'credit', amount: 500 },
        ],
      })
      await client.autoSave.flush()
    }, data.cashAccountId)
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()

    const list = await openSettleTab(page)
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    const bar = page.getByRole('region', { name: '精算の対象' })
    await expect(bar).toBeVisible()
    const table = page.getByRole('region', { name: '精算する行' })
    const row = table.getByRole('row').filter({ hasText: '友人からの入金(未分類)' })
    await expect(row).toContainText('変更して選べる')
    await row.getByRole('checkbox', { name: /貸方の割勘用の未分類収入/ }).check()
    await expect(row).toContainText('割勘用の未分類収入 → 未収金(精算バッチ)')
    await bar.getByRole('button', { name: '精算完了' }).click()
    await page.getByRole('dialog', { name: '精算完了の確認' }).getByRole('button', { name: /完了する$/ }).click()
    await expect(bar.getByText('精算が完了しました')).toBeVisible()

    // 入金の行の科目が未収金(精算バッチ)に変わり、バッチのタグが付いた
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
          const client = await createDbClient()
          const accounts = await client.account.findAll()
          const entries = await client.journalEntry.findAll()
          const entry = entries.find((e) => e.memo === '友人からの入金(未分類)')
          const line = entry?.lines.find((l) => l.side === 'credit')
          return { account: accounts.find((a) => a.id === line?.accountId)?.name, tagged: line?.settlementBatchId !== null }
        }),
      )
      .toEqual({ account: '未収金(精算バッチ)', tagged: true })
  })

  test('バッチを開いたURLを読み込み直すと、そのバッチの作業画面が開く(URLの batch)', async ({ page }) => {
    await page.goto('/')
    const data = await setupBaseData(page, 'URLテスト')
    await createOriginalExpenseEntry(page, data, 'URLテストの食事代', 1000)
    await openSplitSettle(page)
    await splitWithMember(page, 'URLテストの食事代')
    await waitForJournalEntryCount(page, 2)

    const list = await openSettleTab(page)
    await list.getByRole('button', { name: SPLIT_BATCH_NAME, exact: true }).click()
    await expect(page.getByRole('region', { name: '精算の対象' })).toBeVisible()
    await expect(page).toHaveURL(/tab=settle&batch=\d+/)

    await page.reload()

    await expect(page.getByRole('region', { name: '精算の対象' })).toBeVisible()
  })
})
