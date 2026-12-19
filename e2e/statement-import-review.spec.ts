/**
 * 明細取込画面(計画Issue #76・#77・#78の基盤を計画Issue #151で1画面に統合)のE2Eテスト。
 * 実ブラウザ(Chromium)で、仕訳画面の「明細(CSV)から」から明細取込画面を開いて取込先とCSVを選び、Web Worker + RPC層を
 * 経由して、候補定義への実パース試行による絞り込み、一致する定義が無い場合のエラー表示、
 * 完全一致重複の行(対象外)、確定版の候補の置き換えと残高照合、取引先推定・一括設定・確定の
 * 一連のフロー、マスタの「明細マッピング」タブでの編集を検証する。細かい入力規則は
 * コンポーネントテスト(StatementImportScreen.test.tsx)で確認している。
 * account-registration.spec.ts・journal-entry.spec.tsと同様、事前データ準備はpage.evaluate内で
 * 新規に作成したWorkerで行い、autoSave.flush()で即座に永続化してからreloadする。科目・
 * マッピング定義・既存仕訳・取引先は単一のWorker(page.evaluate呼び出し1回)内でまとめて作成し、
 * reloadも1回だけ行う(複数のWorkerを順に作ると、後発のWorkerが先発のflush()完了前にIndexedDBを
 * 読み込みうるタイミング競合でFOREIGN KEY constraint failedを起こすことが観測されたため)。
 * seedDefaultAccountsにより標準科目が既にあるため、費用科目名は標準と衝突しない名前
 * (テスト費目・エンタメ費)を使う。
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import { showAccountCategory } from './masterHelpers'

interface AccountInput {
  category: string
  name: string
  isReconcilable: boolean | null
  isSystemManaged?: boolean
}

interface MappingDefinitionInput {
  /** accountsのうち、このマッピング定義を紐づける対象科目のインデックス */
  accountIndex: number
  formatGroupId: string
  label: string
  dateColumn: string
  dateFormat: string
  descriptionColumn: string
  amountMode: string
  amountColumn?: string
  balanceColumn?: string
  externalIdColumn?: string
}

interface JournalEntryInput {
  entryDate: string
  memo?: string
  sourceType: string
  lines: Array<{ accountIndex: number; side: string; amount: number }>
  externalTransactionRef?: {
    accountIndex: number
    externalId: string
    entryDate: string
    description: string
    amount: number
    isSettled?: boolean
  }
}

interface CounterpartyInput {
  name: string
  /** accountsのうち、default_account_idに設定する科目のインデックス。省略時はnull */
  defaultAccountIndex?: number
  patterns?: string[]
}

/**
 * 科目・マッピング定義・既存仕訳・取引先をまとめて1つのWorkerで作成し、flush()で永続化してから
 * 1回だけreloadする。作成した科目のidを返す。
 */
async function setupAccountsAndMapping(
  page: Page,
  accounts: AccountInput[],
  mapping: MappingDefinitionInput | MappingDefinitionInput[],
  journalEntries: JournalEntryInput[] = [],
  counterparties: CounterpartyInput[] = [],
): Promise<number[]> {
  const mappings = Array.isArray(mapping) ? mapping : [mapping]
  const accountIds = await page.evaluate(
    async ({ accountInputs, mappings, journalEntries, counterparties }) => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const ids: number[] = []
      for (const input of accountInputs) {
        const created = await client.account.create(input)
        ids.push(created.id)
      }
      for (const mapping of mappings) {
        const { accountIndex, ...mappingFields } = mapping
        await client.importMappingDefinition.create({ ...mappingFields, accountIds: [ids[accountIndex]] })
      }
      const [defaultMember] = await client.householdMember.findAll()
      for (const entry of journalEntries) {
        const { lines, externalTransactionRef, ...entryFields } = entry
        await client.journalEntry.create({
          ...entryFields,
          householdMemberId: defaultMember.id,
          lines: lines.map((line) => ({
            householdMemberId: defaultMember.id,
            accountId: ids[line.accountIndex],
            side: line.side,
            amount: line.amount,
          })),
          externalTransactionRef: externalTransactionRef
            ? {
                accountId: ids[externalTransactionRef.accountIndex],
                externalId: externalTransactionRef.externalId,
                entryDate: externalTransactionRef.entryDate,
                description: externalTransactionRef.description,
                amount: externalTransactionRef.amount,
                isSettled: externalTransactionRef.isSettled,
              }
            : undefined,
        })
      }
      for (const counterpartyInput of counterparties) {
        const created = await client.counterparty.create({ name: counterpartyInput.name })
        for (const pattern of counterpartyInput.patterns ?? []) {
          await client.keywordRule.create({
            pattern,
            counterpartyId: created.id,
            accountId:
              counterpartyInput.defaultAccountIndex === undefined
                ? undefined
                : ids[counterpartyInput.defaultAccountIndex],
          })
        }
      }
      await client.autoSave.flush()
      return ids
    },
    { accountInputs: accounts, mappings, journalEntries, counterparties },
  )
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
  return accountIds
}

const BANK_MAPPING: MappingDefinitionInput = {
  accountIndex: 0,
  formatGroupId: 'test-bank',
  label: 'テスト銀行 普通預金',
  dateColumn: '日付',
  dateFormat: 'YYYY/MM/DD',
  descriptionColumn: '摘要',
  amountMode: 'single_signed',
  amountColumn: '金額',
  balanceColumn: '残高',
}

const BANK_AND_EXPENSE: AccountInput[] = [
  { category: 'asset', name: '普通預金', isReconcilable: true },
  { category: 'expense', name: 'テスト費目', isReconcilable: null },
]

function csvFile(content: string) {
  return { name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(content, 'utf-8') }
}

/** 仕訳画面の「明細(CSV)から」を押して、明細取込画面(開始状態)を開く(計画Issue #231。CSVは明細取込画面で選ぶ) */
async function openImportScreen(page: Page) {
  await page.getByRole('link', { name: /^仕訳/ }).click()
  await page.getByRole('button', { name: '明細(CSV)から', exact: true }).click()
  await expect(page.getByRole('region', { name: 'CSVの選択' })).toBeVisible()
}

/**
 * 明細取込画面を開いて、CSVを選ぶ(計画Issue #214・#231)。取込先は、マッピング定義に紐づく科目が初期値になる
 * (accountNameはその初期値の確認に使う)。紐づく科目が無い定義では取込先が未選択のまま。
 */
async function startImport(page: Page, accountName: string | null, csv: string) {
  await openImportScreen(page)
  await page.getByLabel('CSVを選択', { exact: true }).setInputFiles(csvFile(csv))
  if (accountName !== null) {
    await expect(page.getByRole('button', { name: `科目: ${accountName}`, exact: true })).toBeVisible()
    await chooseOwner(page)
  }
}

/** 科目に名義が無いときは「誰の明細か」を選ばないと確定できない(計画Issue #193)ので、先頭の世帯メンバーを選ぶ */
async function chooseOwner(page: Page) {
  const owner = page.getByRole('button', { name: /^誰の明細か\(必須\)/ })
  if ((await owner.count()) > 0) {
    // 共通の選択欄を開き、先頭の「選んでください」の次の項目(最初のメンバー)を選ぶ
    await owner.click()
    await page.getByRole('dialog', { name: '誰の明細か(必須)' }).getByRole('button').nth(1).click()
  }
}

/** 行の中の選択ツリーを開き、検索して項目を選ぶ */
async function pickTree(page: Page, scope: Locator, label: string, item: string) {
  await scope.getByRole('button', { name: new RegExp(`^${label}`) }).click()
  const dialog = page.getByRole('dialog', { name: label.replace(/:.*/, '') })
  await dialog.getByRole('searchbox').fill(item)
  await dialog.getByRole('button', { name: item, exact: true }).click()
}

const rowOf = (page: Page, text: string | RegExp) => page.getByRole('row', { name: text }).first()

test.describe('明細取込画面', () => {
  test('取込先とCSVを選ぶと同じ画面に1件1行で並び、相手科目を選んで確定すると仕訳が作られる', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')

    await expect(page.getByText(/statement\.csv を読み込み済み。新規 1 件/)).toBeVisible()
    const row = rowOf(page, /スーパー/)
    await expect(row).toContainText('2026/07/20')
    await expect(row).toContainText('-¥3,000')
    await pickTree(page, row, '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^1 \/ 1 件を「普通預金」に確定$/ }).click()

    await expect(page.getByText('確定しました。続けて明細を選択してください。')).toBeVisible()
    await expect(page.getByRole('row', { name: /スーパー/ })).toHaveCount(0)

    // 取込の証憑(計画Issue #417): サイドナビの「証憑」に取り込んだCSVが記録され、原本をZIPでダウンロードできる
    await page.getByRole('navigation', { name: 'メインメニュー' }).getByRole('link', { name: '証憑', exact: true }).click()
    await expect(page.getByRole('row', { name: /statement\.csv/ })).toBeVisible()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: /絞り込み中の1件をZIPでダウンロード/ }).click()
    expect((await download).suggestedFilename()).toMatch(/^証憑_\d{8}\.zip$/)
    await page.getByRole('button', { name: '開く' }).click()
    await expect(page.getByRole('heading', { name: 'statement.csv' })).toBeVisible()
    await expect(page.getByText('ハッシュ一致')).toBeVisible()
    await expect(page.getByRole('row', { name: /スーパー/ })).toContainText('取込時のまま')
  })

  test('摘要の虫眼鏡は、初めて押すと「摘要を Google に送ります」の確認を出し、同意するとその摘要の検索を新しいタブで開く。2回目からは確認なしで開く(計画Issue #334 項目4)', async ({ page }) => {
    // 実際にGoogleへは接続しない。window.openの呼び出しだけを記録する
    await page.addInitScript(() => {
      const calls: string[][] = []
      ;(window as unknown as { __opened: string[][] }).__opened = calls
      window.open = ((...args: string[]) => {
        calls.push(args)
        return null
      }) as typeof window.open
    })
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)
    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/21,ランチ,-800,96200\n')

    const opened = () => page.evaluate(() => (window as unknown as { __opened: string[][] }).__opened)
    const searchButton = (desc: string) => page.getByRole('button', { name: `「${desc}」をGoogleで検索(摘要を Google に送ります)` })

    await searchButton('スーパー').click()
    const dialog = page.getByRole('dialog', { name: '摘要を Google に送ります' })
    await expect(dialog).toContainText('「スーパー」を Google で検索します。')
    expect(await opened()).toHaveLength(0)

    await dialog.getByRole('button', { name: 'Google で検索する' }).click()
    await expect(dialog).toBeHidden()
    const calls = await opened()
    expect(calls).toHaveLength(1)
    expect(new URL(calls[0][0]).searchParams.get('q')).toBe('スーパー')
    expect(calls[0][1]).toBe('_blank')

    await searchButton('ランチ').click()
    await expect(page.getByRole('dialog', { name: '摘要を Google に送ります' })).toBeHidden()
    expect(new URL((await opened())[1][0]).searchParams.get('q')).toBe('ランチ')
  })

  test('虫眼鏡の確認ダイアログは、開くとフォーカスが中に移り、Escapeで閉じると虫眼鏡にフォーカスが戻り、選んでいた行の選択は解除されない(計画Issue #334 項目4)', async ({ page }) => {
    await page.addInitScript(() => {
      window.open = (() => null) as typeof window.open
    })
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)
    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/21,ランチ,-800,96200\n')

    const row = rowOf(page, /スーパー/)
    await page.getByLabel('スーパーを選択').check()
    const searchButton = row.getByRole('button', { name: '「スーパー」をGoogleで検索(摘要を Google に送ります)' })
    await searchButton.click()

    const dialog = page.getByRole('dialog', { name: '摘要を Google に送ります' })
    await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeFocused()
    // Tabは中を巡回し、背面へ出ない
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Google で検索する' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(searchButton).toBeFocused()
    await expect(page.getByLabel('スーパーを選択')).toBeChecked()
  })

  test('相手科目の選択ツリーは、表の枠で見切れず、画面の中に全体が表示される', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')
    await rowOf(page, /スーパー/).getByRole('button', { name: /^相手科目/ }).click()

    // 一覧が1行だけでも、ポップアップは表の枠(overflow)の外に出て、全体が画面内に収まる
    await expect(page.getByRole('dialog', { name: '相手科目' })).toBeInViewport({ ratio: 1 })
  })

  test('列構成がどの候補定義とも一致しないCSVでは、エラーメッセージが表示され一覧は出ない', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await startImport(page, null, '違う列1,違う列2\na,b\n')

    await expect(page.getByRole('alert')).toContainText('に一致するマッピングが見つかりませんでした')
    await expect(page.getByRole('table', { name: '明細の一覧' })).toHaveCount(0)
  })

  test('パースに成功する候補定義が複数あるときは、表示名の選択欄が出て、選ぶと取込先の確認に進む', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, [
      BANK_MAPPING,
      { ...BANK_MAPPING, formatGroupId: 'test-bank-2', label: 'テスト銀行 別形式' },
    ])

    await startImport(page, null, '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')

    // マッピング定義の選択欄(共通の選択欄)を開き、検索せずに候補から選ぶ
    await page.getByRole('button', { name: /^マッピング定義/ }).click()
    await page.getByRole('dialog', { name: 'マッピング定義' }).getByRole('button', { name: 'テスト銀行 別形式', exact: true }).click()
    await expect(page.getByRole('button', { name: '科目: 普通預金', exact: true })).toBeVisible()
    await expect(page.getByRole('table', { name: '明細の一覧' })).toBeVisible()
    await expect(rowOf(page, /スーパー/)).toBeVisible()
  })

  test('一致する定義が無いCSVは、画面内のダイアログでマッピングを作り、取込先を選んで続けて取り込める', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, { ...BANK_MAPPING, dateColumn: '存在しない列' })

    await startImport(page, null, '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')
    await page.getByRole('button', { name: 'このCSVでマッピングを新規作成' }).click()

    const dialog = page.getByRole('dialog', { name: 'マッピングを新規作成' })
    await expect(dialog.getByText('列を推測しました。内容を確認してください')).toBeVisible()
    await dialog.getByLabel('表示名').fill('新しい銀行')
    await dialog.getByLabel('金融機関名').selectOption('__new__')
    await dialog.getByLabel('新しい金融機関名').fill('new-bank')
    await expect(dialog.getByRole('table', { name: '元のCSV' })).toBeVisible()
    await dialog.getByRole('button', { name: '保存して取り込む' }).click()

    // 作った定義はどの科目にも紐づいていないので、取込先を選ぶと一覧が出る
    await page.getByRole('button', { name: /^科目: / }).click()
    const targetPicker = page.getByRole('dialog', { name: '科目' })
    await targetPicker.getByRole('searchbox').fill('普通預金')
    await targetPicker.getByRole('button', { name: '普通預金', exact: true }).click()
    await expect(page.getByText(/statement\.csv を読み込み済み/)).toBeVisible()
    await expect(rowOf(page, /スーパー/)).toBeVisible()
  })

  test('取込後に仕訳を編集・削除しても、証憑の取込時の内容は変わらず、状態が「取込後に仕訳を編集」「仕訳は削除済み」と出る(計画Issue #417)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/21,コンビニ,-500,96500\n')
    await pickTree(page, rowOf(page, /スーパー/), '相手科目', 'テスト費目')
    await pickTree(page, rowOf(page, /コンビニ/), '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^2 \/ 2 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText('確定しました。続けて明細を選択してください。')).toBeVisible()

    // 保存は少し遅れて反映されるので、2件の取込仕訳が見えるまで待つ
    await expect.poll(() => page.evaluate(async () => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const entries = await (await createDbClient()).journalEntry.findAll()
      return entries.filter((e) => e.memo === 'スーパー' || e.memo === 'コンビニ').length
    }), { timeout: 10000 }).toBe(2)
    // 取込でできた仕訳のうち、スーパーは金額と摘要を変え、コンビニは削除する(証憑は追記専用なので、どちらも証憑側は変わらない)
    await page.evaluate(async () => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const entries = await client.journalEntry.findAll()
      const supermarket = entries.find((e) => e.memo === 'スーパー')!
      const convenience = entries.find((e) => e.memo === 'コンビニ')!
      await client.journalEntry.update(supermarket.id, {
        entryDate: supermarket.entryDate,
        memo: 'スーパー(編集後)',
        lines: supermarket.lines.map((l) => ({
          id: l.id,
          householdMemberId: l.householdMemberId,
          accountId: l.accountId,
          side: l.side,
          amount: l.amount + 100,
        })),
      })
      await client.journalEntry.delete(convenience.id)
      await client.autoSave.flush()
    })
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()

    await page.getByRole('navigation', { name: 'メインメニュー' }).getByRole('link', { name: '証憑', exact: true }).click()
    await page.getByRole('button', { name: '開く' }).click()
    await expect(page.getByRole('heading', { name: 'statement.csv' })).toBeVisible()
    // 取込時の摘要・金額はそのまま、状態だけが変わる
    const edited = page.getByRole('row', { name: /スーパー/ })
    await expect(edited).toContainText('△3,000')
    await expect(edited).not.toContainText('編集後')
    await expect(edited).toContainText('取込後に仕訳を編集')
    const deleted = page.getByRole('row', { name: /コンビニ/ })
    await expect(deleted).toContainText('△500')
    await expect(deleted).toContainText('仕訳は削除済み')
    await expect(page.getByText('ハッシュ一致')).toBeVisible()
  })

  test('別の科目に取込済みの明細は重複タブに出て、「取り込む」で新規に戻して確定できる(計画Issue #417)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(
      page,
      [...BANK_AND_EXPENSE, { category: 'asset', name: '貯蓄預金', isReconcilable: true }],
      { ...BANK_MAPPING, balanceColumn: undefined, externalIdColumn: '取引ID' },
      [
        {
          entryDate: '2026-07-15',
          memo: 'ATM引出',
          sourceType: 'external_import',
          lines: [
            { accountIndex: 2, side: 'credit', amount: 5000 },
            { accountIndex: 1, side: 'debit', amount: 5000 },
          ],
          externalTransactionRef: {
            accountIndex: 2,
            externalId: 'TX-OTHER',
            entryDate: '2026-07-15',
            description: 'ATM引出',
            amount: -5000,
          },
        },
      ],
    )

    await startImport(page, '普通預金', '日付,摘要,金額,取引ID\n2026/07/15,ATM引出,-5000,TX-OTHER\n')

    // 取込先が違っても、同じ明細は重複タブに分かれ、既定では取り込まない
    await page.getByRole('tab', { name: /^重複/ }).click()
    const dup = rowOf(page, /ATM引出/)
    await expect(dup.getByRole('combobox', { name: '扱い' })).toHaveValue('exclude')
    await expect(dup.getByRole('checkbox')).toHaveCount(0)

    // 「取り込む」を選ぶと新規タブへ移り、状態に重複から取り込んだ旨が出て、相手科目を入れて確定できる
    await dup.getByRole('combobox', { name: '扱い' }).selectOption('include')
    await expect(page.getByRole('tab', { name: /^新規/ })).toHaveAttribute('aria-selected', 'true')
    const included = rowOf(page, /ATM引出/)
    await expect(included).toContainText('別の科目から')
    await pickTree(page, included, '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^1 \/ 1 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText('確定しました。続けて明細を選択してください。')).toBeVisible()
  })

  test('重複の「取込済みの仕訳」リンクから開いた仕訳の詳細の「取込元」で、未保存の編集があれば確認を出し、破棄して移ると証憑が開く(計画Issue #417)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')
    await pickTree(page, rowOf(page, /スーパー/), '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^1 \/ 1 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText('確定しました。続けて明細を選択してください。')).toBeVisible()

    // 同じ明細に新しい明細を足して取り込み直す。新しい行を編集して、未保存の変更がある状態にする
    await page.getByLabel('CSVを選択', { exact: true }).setInputFiles(
      csvFile('日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/22,書店,-1200,95800\n'),
    )
    await pickTree(page, rowOf(page, /書店/), '相手科目', 'テスト費目')
    await page.getByRole('tab', { name: /^重複/ }).click()
    await rowOf(page, /スーパー/).getByRole('button', { name: /^仕訳を見る/ }).click()
    const detail = page.getByRole('dialog', { name: '仕訳の詳細' })
    await detail.getByRole('button', { name: 'statement.csv' }).click()

    // 取り込み途中の入力を失うので、確認が出る。キャンセルすると画面に残る
    const guard = page.getByRole('dialog', { name: '未保存の変更があります' })
    await expect(guard).toBeVisible()
    await guard.getByRole('button', { name: 'キャンセル' }).click()
    await expect(page.getByRole('heading', { name: 'statement.csv' })).toHaveCount(0)

    await detail.getByRole('button', { name: 'statement.csv' }).click()
    await page.getByRole('dialog', { name: '未保存の変更があります' }).getByRole('button', { name: '破棄して移動' }).click()
    await expect(page.getByRole('heading', { name: 'statement.csv' })).toBeVisible()
    await expect(page.getByText('ハッシュ一致')).toBeVisible()
  })

  test('似た取引がある行で「同じ取引なので、登録済みを削除して置き換える」を選ぶと、旧仕訳を残高照合から除外して二重計上しない', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING, [
      {
        entryDate: '2026-07-20',
        memo: '速報',
        sourceType: 'external_import',
        lines: [
          { accountIndex: 0, side: 'credit', amount: 3000 },
          { accountIndex: 1, side: 'debit', amount: 3000 },
        ],
        externalTransactionRef: {
          accountIndex: 0,
          externalId: 'TX-PROVISIONAL',
          entryDate: '2026-07-20',
          description: 'スーパー(速報)',
          amount: -3000,
          isSettled: false,
        },
      },
    ])

    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,-3000\n')

    // 似た取引の行は、新規とは別の「似た取引」タブに出る(計画Issue #417)
    await expect(page.getByRole('tab', { name: /^似た取引/ })).toBeVisible()
    await page.getByRole('combobox', { name: '扱い' }).selectOption('replace')
    await expect(page.getByRole('status').filter({ hasText: '一致しています' })).toBeVisible()
  })

  test('CSVの基準点(取引後残高)と帳簿が合わない期間があるときは、その期間と自動調整が入る旨が表示される(取込はブロックしない、計画Issue #205)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    // 7/20=97000 と 7/25=90000 の間は残高が7000減るが、取り込む行は1000だけ → 7/21〜7/25 に6000のずれ
    await startImport(
      page,
      '普通預金',
      '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/25,コンビニ,-1000,90000\n',
    )

    const alert = page.getByRole('alert').filter({ hasText: '合わない期間があります' })
    await expect(alert).toBeVisible()
    await expect(alert).toContainText('2026-07-21〜2026-07-25')
    await expect(alert).toContainText('自動で調整')
    await expect(rowOf(page, /スーパー/)).toBeVisible()
  })

  test('取引先の追加ダイアログから科目の登録ダイアログを開くと、科目のダイアログが前面に出て操作でき、登録した科目がキーワードの科目に入る(計画Issue #287)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, { ...BANK_MAPPING, balanceColumn: undefined })
    await startImport(page, '普通預金', '日付,摘要,金額\n2026/07/20,ニチケイ 3月,-1000\n')

    await rowOf(page, /ニチケイ 3月/).getByRole('button', { name: /^取引先/ }).click()
    await page.getByRole('dialog', { name: '取引先' }).getByRole('button', { name: '+ 取引先を追加' }).click()
    const counterpartyDialog = page.getByRole('dialog', { name: '取引先を追加' })
    await counterpartyDialog.getByRole('button', { name: 'キーワードを追加' }).click()
    await counterpartyDialog.getByRole('button', { name: /^キーワード1の科目/ }).click()
    await page.getByRole('dialog', { name: 'キーワード1の科目' }).getByRole('button', { name: '+ 科目を追加' }).click()

    const accountDialog = page.getByRole('dialog', { name: '科目を登録' })
    await expect(accountDialog).toBeVisible()

    // DOM順に頼ると、たまたま前面に見えるだけでz-indexの実装漏れを検出できない。computed z-indexの数値そのもので、
    // 取引先の追加ダイアログ < 入れ子の科目の登録ダイアログ < 確認ダイアログ・選択のポップアップ(30)を確かめる
    const backdropZIndex = (dialog: Locator) =>
      dialog.evaluate((el) => Number(getComputedStyle(el.parentElement!).zIndex))
    const [counterpartyZ, accountZ] = await Promise.all([backdropZIndex(counterpartyDialog), backdropZIndex(accountDialog)])
    expect(accountZ).toBeGreaterThan(counterpartyZ)
    expect(accountZ).toBeLessThan(30)

    // 実際にクリック・入力できる(ほかの要素に覆われていると、Playwrightのクリックは失敗する)
    await accountDialog.getByLabel('名称').fill('新聞図書費')
    await accountDialog.getByRole('button', { name: '登録' }).click()

    await expect(accountDialog).toBeHidden()
    await expect(counterpartyDialog.getByRole('button', { name: /^キーワード1の科目: 新聞図書費/ })).toBeVisible()
  })

  test('似た取引の候補が複数あるとき、「置き換える」を選ぶと候補の選択ダイアログが開き、選ぶまで確定できず、選ぶと削除する仕訳が行に出る(計画Issue #417)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    const provisional = (memo: string, externalId: string) => ({
      entryDate: '2026-07-20',
      memo,
      sourceType: 'external_import',
      lines: [
        { accountIndex: 0, side: 'credit', amount: 3000 },
        { accountIndex: 1, side: 'debit', amount: 3000 },
      ],
      externalTransactionRef: {
        accountIndex: 0,
        externalId,
        entryDate: '2026-07-20',
        description: memo,
        amount: -3000,
        isSettled: false,
      },
    })
    await setupAccountsAndMapping(
      page,
      BANK_AND_EXPENSE,
      { ...BANK_MAPPING, balanceColumn: undefined },
      [provisional('スーパー速報A', 'TX-PROV-A'), provisional('スーパー速報B', 'TX-PROV-B')],
    )

    await startImport(page, '普通預金', '日付,摘要,金額\n2026/07/20,スーパー,-3000\n')

    // 候補が2件あるので、「置き換える」を選ぶと候補の選択ダイアログが開く。選ぶまで「この仕訳を置き換える」は押せない
    await page.getByRole('combobox', { name: '扱い' }).selectOption('replace')
    const pick = page.getByRole('dialog', { name: '置き換える登録済みの仕訳を選ぶ' })
    await expect(pick).toBeVisible()
    await expect(pick.getByRole('button', { name: 'この仕訳を置き換える' })).toBeDisabled()

    // 選ばずに閉じると、行は「未選択」で、「仕訳を選ぶ」から開き直せる
    await pick.getByRole('button', { name: '閉じる' }).click()
    await expect(pick).toHaveCount(0)
    const row = rowOf(page, /スーパー/)
    await expect(row).toContainText('未選択')
    await row.getByRole('button', { name: '仕訳を選ぶ' }).click()

    // 1件選ぶと押せるようになり、確定すると行に「削除する仕訳: …」と「変更」が出る
    await pick.getByRole('radio').nth(1).check()
    await expect(pick.getByRole('button', { name: 'この仕訳を置き換える' })).toBeEnabled()
    await pick.getByRole('button', { name: 'この仕訳を置き換える' }).click()
    await expect(pick).toHaveCount(0)
    await expect(row).toContainText('削除する仕訳:')
    await expect(row.getByRole('button', { name: '変更' })).toBeVisible()
  })

  test('同じCSVを別の取込先へ取り込もうとすると「このCSVは取込済みです」の帯が出て、「証憑を見る」で取込の証憑を開ける(計画Issue #417)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, [...BANK_AND_EXPENSE, { category: 'asset', name: '貯蓄預金', isReconcilable: true }], BANK_MAPPING)
    const csv = '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n'

    await startImport(page, '普通預金', csv)
    await pickTree(page, rowOf(page, /スーパー/), '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^1 \/ 1 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText('確定しました。続けて明細を選択してください。')).toBeVisible()

    await page.getByLabel('CSVを選択', { exact: true }).setInputFiles(csvFile(csv))
    // 取込先を別の科目(貯蓄預金)に変えると、同じ内容のCSVを別の科目へ取り込もうとしていることを帯で伝える
    await pickTree(page, page.locator('body'), '科目: 普通預金', '貯蓄預金')
    const banner = page.getByRole('status', { name: 'このCSVは取込済みです' })
    await expect(banner).toContainText('「普通預金」へ取り込んでいます')
    await banner.getByRole('button', { name: '証憑を見る' }).click()
    await expect(page.getByRole('heading', { name: 'statement.csv' })).toBeVisible()
    await expect(page.getByText('ハッシュ一致')).toBeVisible()
  })

  test('取引先の推定・重複の行・一括設定を経て確定するまでの一連のフローが完結する', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    const accountIds = await setupAccountsAndMapping(
      page,
      [...BANK_AND_EXPENSE, { category: 'expense', name: 'エンタメ費', isReconcilable: null }],
      { ...BANK_MAPPING, balanceColumn: undefined, externalIdColumn: '取引ID' },
      [
        {
          entryDate: '2026-07-15',
          memo: 'ATM引出',
          sourceType: 'external_import',
          lines: [
            { accountIndex: 0, side: 'credit', amount: 5000 },
            { accountIndex: 1, side: 'debit', amount: 5000 },
          ],
          externalTransactionRef: {
            accountIndex: 0,
            externalId: 'TX-DUP',
            entryDate: '2026-07-15',
            description: 'ATM引出',
            amount: -5000,
          },
        },
      ],
      [{ name: 'イオン', defaultAccountIndex: 1, patterns: ['イオン'] }],
    )

    await startImport(
      page,
      '普通預金',
      '日付,摘要,金額,取引ID\n' +
        '2026/07/15,ATM引出,-5000,TX-DUP\n' +
        '2026/07/20,イオン渋谷店,-3000,TX-NEW1\n' +
        '2026/07/21,謎の店舗,-1000,TX-NEW2\n' +
        '2026/07/22,謎の店舗,-1500,TX-NEW3\n',
    )

    // 1行目: 取り込み済みの行は「重複」タブに分かれ、入力欄も選択も出ず、取込済みの仕訳へのリンクだけが出る(計画Issue #263・#417)
    await page.getByRole('tab', { name: /^重複/ }).click()
    await expect(rowOf(page, /ATM引出/)).toContainText('ATM引出')
    await expect(rowOf(page, /ATM引出/).getByRole('checkbox')).toHaveCount(0)
    await page.getByRole('tab', { name: /^新規/ }).click()
    // 2行目: 取引先パターンに一致し、取引先の既定の科目が入る
    await expect(rowOf(page, /イオン渋谷店/).getByRole('button', { name: /^相手科目: テスト費目/ })).toBeVisible()
    await expect(rowOf(page, /イオン渋谷店/).getByRole('button', { name: /^取引先: イオン/ })).toBeVisible()

    // 3・4行目を選んで、相手科目を一括設定する
    await page.getByLabel('謎の店舗を選択').first().check()
    await page.getByLabel('謎の店舗を選択').nth(1).check()
    const bulk = page.getByRole('group', { name: '選択した明細への一括設定' })
    await expect(bulk).toContainText('2件に一括設定')
    await pickTree(page, bulk, '一括の相手科目', 'エンタメ費')
    // 選んだだけでは行に反映されず、「N行に適用」を押すと反映される(計画Issue #300)
    await bulk.getByRole('button', { name: '2行に適用' }).click()
    await expect(bulk).toContainText('2件に設定しました')

    await page.getByRole('button', { name: /^\d+ \/ 3 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText('確定しました。', { exact: false })).toBeVisible()

    // 仕訳が永続化され、普通預金の残高に反映されている。withAutoSaveのtrailing debounce(2秒)を
    // 挟むため、別Workerから見えるまでpollで待つ
    await expect
      .poll(
        () =>
          page.evaluate(async (accountId) => {
            const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
            const { calculateAccountBalance } = await import(
              '/src/domain/financial-statement/calculateAccountBalance.ts'
            )
            const client = await createDbClient()
            const entries = await client.journalEntry.findAll()
            const lines = entries.flatMap((entry) => entry.lines).filter((line) => line.accountId === accountId)
            return calculateAccountBalance('asset', lines)
          }, accountIds[0]),
        { timeout: 10000 },
      )
      .toBe(-10500)
  })

  test('一括設定のバナーが出入りしても行は動かない。ページをスクロールすると、タブの行・バナー・表の見出しが上から順に固定され、見出しの列は行とずれない(計画Issue #266)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 720 })
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)
    const rows = Array.from({ length: 45 }, (_, i) => {
      const n = String(i + 1).padStart(2, '0')
      return `2026/07/${String((i % 28) + 1).padStart(2, '0')},店${n},-${100 + i},${99000 - i * 100}`
    })
    await startImport(page, '普通預金', ['日付,摘要,金額,残高', ...rows, ''].join('\n'))
    await expect(page.getByText(/statement\.csv を読み込み済み。新規 45 件/)).toBeVisible()
    const floating = page.locator('.floating-table-header')

    // 最初のチェックでバナーが出ても、選んだ行の画面上の位置は動かない。解除しても動かない
    await expect(floating).toHaveAttribute('data-stuck', 'false')
    const target = page.getByLabel('店20を選択')
    await target.scrollIntoViewIfNeeded()
    const before = await target.boundingBox()
    expect(before).not.toBeNull()
    await target.check()
    const bulk = page.getByRole('group', { name: '選択した明細への一括設定' })
    await expect(bulk).toBeVisible()
    expect(Math.abs((await target.boundingBox())!.y - before!.y)).toBeLessThan(1.5)
    await bulk.getByRole('button', { name: '選択を解除' }).click()
    await expect(bulk).toHaveCount(0)
    expect(Math.abs((await target.boundingBox())!.y - before!.y)).toBeLessThan(1.5)

    // バナーを出してスクロールすると、タブの行・バナー・表の見出し(複製)が、上から順に重ならずに見え続ける
    await target.check()
    await expect(bulk).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 1500))
    await expect(floating).toHaveAttribute('data-stuck', 'true')
    const tabs = page.getByRole('tablist')
    const header = floating.getByRole('columnheader', { name: /^日付/ })
    await expect(tabs).toBeInViewport({ ratio: 1 })
    await expect(bulk).toBeInViewport({ ratio: 1 })
    await expect(header).toBeInViewport({ ratio: 1 })
    const tabsBox = (await tabs.boundingBox())!
    const bulkBox = (await bulk.boundingBox())!
    const headerBox = (await header.boundingBox())!
    expect(tabsBox.y).toBeLessThan(8)
    expect(bulkBox.y).toBeGreaterThanOrEqual(tabsBox.y + tabsBox.height - 1)
    expect(headerBox.y).toBeGreaterThanOrEqual(bulkBox.y + bulkBox.height - 1)
    // 見出しは他の要素に覆われず、一番手前に見えている
    expect(
      await header.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
      }),
    ).toBe(true)
    // バーと見出しの間の隙間にも背景が敷かれ、下の行が透けて見えない(隙間の中ほどの点が、バーの領域に属する)
    expect(
      await bulk.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom + 8)
        return hit !== null && hit.closest('.import-bulk-bar') !== null
      }),
    ).toBe(true)

    // 見出しの列は、本物の行の列とずれない(列幅を本物の見出しから写している)。日付・摘要・金額の3列で確かめる(行のセルは、チェック=0、日付=1、摘要=2、金額=3)
    const firstRow = page.getByRole('row', { name: /店01/ }).first()
    for (const [headerName, cellIndex] of [
      [/^日付/, 1],
      [/^摘要/, 2],
      [/^金額/, 3],
    ] as const) {
      const headerX = (await floating.getByRole('columnheader', { name: headerName }).boundingBox())!.x
      const cellX = (await firstRow.getByRole('cell').nth(cellIndex).boundingBox())!.x
      expect(Math.abs(headerX - cellX), String(headerName)).toBeLessThan(1.5)
    }

    // 表の先頭に戻ると、複製は消える
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(floating).toHaveAttribute('data-stuck', 'false')
  })
  test('一覧のヘッダーの並び替えは、キーボード(Tab・Enter・Space)で操作でき、タブは選択中の1つだけがTabキーで止まる(計画Issue #231・#263)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)
    await startImport(
      page,
      '普通預金',
      '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/21,ランチ,-800,96200\n2026/07/22,家賃,-50000,46200\n',
    )
    await expect(page.getByText(/statement\.csv を読み込み済み。新規 3 件/)).toBeVisible()

    // ヘッダーのボタンにフォーカスし、Enterで昇順、Spaceで降順に切り替わる
    const amountHeader = page.getByRole('columnheader', { name: '金額' })
    const amountSort = amountHeader.getByRole('button')
    await amountSort.focus()
    await expect(amountSort).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(amountHeader).toHaveAttribute('aria-sort', 'ascending')
    await page.keyboard.press('Space')
    await expect(amountHeader).toHaveAttribute('aria-sort', 'descending')
    // 切り替えてもフォーカスは残り、Tabで次の並び替えのボタン(相手科目)へ移る
    await expect(amountSort).toBeFocused()
    // 列幅のつまみ(キーボードで幅を変えられる)が間にあれば、その分だけ多くTabを押す
    await page.keyboard.press('Tab')
    if ((await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'separator') await page.keyboard.press('Tab')
    await expect(page.getByRole('columnheader', { name: /^相手科目/ }).getByRole('button')).toBeFocused()

    // タブ(計画Issue #263)は、選択中の1つだけがTabキーで止まり、押して選べる。行のあるタブは「新規」だけ
    const newTab = page.getByRole('tab', { name: /^新規/ })
    await expect(newTab).toHaveAttribute('aria-selected', 'true')
    await expect(newTab).toHaveAttribute('tabindex', '0')
    await expect(page.getByRole('row', { name: /スーパー/ })).toHaveCount(1)
  })

  test('一時保存したあとにページを読み込み直しても、開始状態の一覧から再開でき、確定すると一時保存が消える(CSVの生データをWorker越しに保存・復元、計画Issue #231)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)
    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n2026/07/21,ランチ,-800,96200\n')
    await expect(page.getByText(/statement\.csv を読み込み済み。新規 2 件/)).toBeVisible()
    await pickTree(page, rowOf(page, /スーパー/), '相手科目', 'テスト費目')

    await page.getByRole('button', { name: '一時保存' }).first().click()
    await expect(page.getByText(/一時保存しました/)).toBeVisible()

    // DBの永続化は遅延つき(withAutoSaveのデバウンス)なので、既存のE2Eと同じく既知の待機時間を置いてから読み込み直す
    await page.waitForTimeout(2500)
    // ページを読み込み直し(別の日に開いた場面)、仕訳画面の「明細(CSV)から」から明細取込画面を開くと、開始状態に一時保存の一覧が出る
    await page.reload()
    await openImportScreen(page)
    const list = page.getByRole('region', { name: '一時保存した取込' })
    await expect(list).toBeVisible()
    await expect(list).toContainText('普通預金')
    await expect(list).toContainText('statement.csv')
    await expect(list).toContainText('1 / 2 件')

    // 再開すると、CSVを選び直さずに一覧が開き、保存した入力が戻る
    await page.getByRole('button', { name: '普通預金の一時保存を再開' }).click()
    await expect(page.getByText(/から再開しました/)).toBeVisible()
    await expect(rowOf(page, /スーパー/).getByRole('button', { name: /^相手科目/ })).toContainText('テスト費目')
    await expect(page.getByRole('button', { name: /^1 \/ 2 件を「普通預金」に確定$/ })).toBeEnabled()

    // 残りの行も入力して全行を確定すると、一時保存は消える(読み込み直しても一覧に出ない)
    await pickTree(page, rowOf(page, /ランチ/), '相手科目', 'テスト費目')
    await page.getByRole('button', { name: /^2 \/ 2 件を「普通預金」に確定$/ }).click()
    await expect(page.getByText(/確定しました。続けて明細を選択してください。/)).toBeVisible()
    await page.waitForTimeout(2500)
    await page.reload()
    await expect(page.getByRole('region', { name: 'CSVの選択' })).toBeVisible()
    await expect(page.getByRole('region', { name: '一時保存した取込' })).toHaveCount(0)
  })

  test('マスタ画面で付けたお気に入り(★)が、読み込み直しても残り、選択欄の先頭に出る。選択欄でも付け外しできる(計画Issue #231 フェーズ4)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    // マスタ画面(科目)の★でお気に入りに付ける
    await page.goto('/#/master/accounts')
    // 科目は区分のサブタブで1つずつ表示する。テスト費目は費用のタブにある(計画Issue #322)
    await showAccountCategory(page, '費用')
    await page.getByRole('button', { name: 'テスト費目をお気に入りに追加' }).click()
    await expect(page.getByRole('button', { name: 'テスト費目をお気に入りから外す' })).toHaveAttribute('aria-pressed', 'true')
    // DBの永続化は遅延つき(withAutoSaveのデバウンス)なので、既存のE2Eと同じく既知の待機時間を置いてから読み込み直す
    await page.waitForTimeout(2500)
    await page.reload()
    await showAccountCategory(page, '費用')
    await expect(page.getByRole('button', { name: 'テスト費目をお気に入りから外す' })).toHaveAttribute('aria-pressed', 'true')

    // 明細取込画面の相手科目の選択欄の先頭に、「★ お気に入り」として出る
    await startImport(page, '普通預金', '日付,摘要,金額,残高\n2026/07/20,スーパー,-3000,97000\n')
    const row = rowOf(page, /スーパー/)
    await row.getByRole('button', { name: /^相手科目/ }).click()
    const popup = page.getByRole('dialog', { name: '相手科目' })
    await expect(popup.getByText('★ お気に入り')).toBeVisible()

    // 選択欄の★でも付け外しできる(外すと、セクションが消える)。★を押しても項目は選ばず、閉じない
    await popup.getByRole('button', { name: 'テスト費目をお気に入りから外す' }).first().click()
    await expect(popup.getByText('★ お気に入り')).toHaveCount(0)
    await expect(popup).toBeVisible()

    // 項目の選択は、従来どおり
    await popup.getByRole('button', { name: 'テスト費目', exact: true }).click()
    await expect(row.getByRole('button', { name: /^相手科目: テスト費目/ })).toBeVisible()
  })

  test('マスタの「明細マッピング」タブで定義の表示名を編集して保存できる(「マッピングを編集」からも移動できる)', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible()
    await setupAccountsAndMapping(page, BANK_AND_EXPENSE, BANK_MAPPING)

    await openImportScreen(page)
    await page.getByLabel('CSVを選択', { exact: true }).setInputFiles(csvFile(['x,y', '1,2', ''].join('\n')))
    await page.getByRole('button', { name: 'マッピングを編集' }).click()

    await expect(page).toHaveURL(/\/master\/mappings$/)
    await page.getByRole('button', { name: /テスト銀行 普通預金/ }).click()
    const panel = page.getByRole('region', { name: 'マッピングの編集' })
    await panel.getByLabel('表示名').fill('テスト銀行(改)')
    await panel.getByRole('button', { name: '保存' }).click()

    await expect(panel.getByText('保存しました')).toBeVisible()
    await expect(page.getByRole('button', { name: /テスト銀行\(改\)/ })).toBeVisible()
  })
})
