// @vitest-environment jsdom
/**
 * StatementImportScreen の摘要のウェブ検索ボタン(計画Issue #283・#334 項目4)のコンポーネントテスト。
 * 各行の摘要の右に虫眼鏡のボタンが出て、初めて押すと「摘要をGoogleに送ります」の確認を経て、Googleの検索URLを
 * 新しいタブ(noopener,noreferrer)で開くこと(確認の詳細はWebSearchButton.test.tsx)、アイコンが全行(重複の行を含む)に出ること、
 * 支援技術から名前で取得できること、押しても行の選択が変わらないこと、画面が自動では検索(遷移・window.open)しないことを確認する。
 * 縦にそろった位置(摘要セルの右端)に置くことは、セルの構造(摘要の文字と同じ入れ物の中の、ボタンが最後の要素)で確認する
 * (見た目そのものは実機で確認する)。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { seedBalanceAdjustmentAccount } from '../../infrastructure/db/seedBalanceAdjustmentAccount'
import { seedInitialBalanceAccount } from '../../infrastructure/db/seedInitialBalanceAccount'
import { SqlJsAccountGroupRepository } from '../../infrastructure/db/SqlJsAccountGroupRepository'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsCounterpartyGroupRepository } from '../../infrastructure/db/SqlJsCounterpartyGroupRepository'
import { SqlJsCounterpartyRepository } from '../../infrastructure/db/SqlJsCounterpartyRepository'
import { SqlJsExternalTransactionRefRepository } from '../../infrastructure/db/SqlJsExternalTransactionRefRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsImportMappingDefinitionRepository } from '../../infrastructure/db/SqlJsImportMappingDefinitionRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsKeywordRuleRepository } from '../../infrastructure/db/SqlJsKeywordRuleRepository'
import { SqlJsProjectGroupRepository } from '../../infrastructure/db/SqlJsProjectGroupRepository'
import { SqlJsProjectRepository } from '../../infrastructure/db/SqlJsProjectRepository'
import { SqlJsSettlementBatchRepository } from '../../infrastructure/db/SqlJsSettlementBatchRepository'
import { SqlJsStatementImportBatchRepository } from '../../infrastructure/db/SqlJsStatementImportBatchRepository'
import { SqlJsStatementImportDraftRepository } from '../../infrastructure/db/SqlJsStatementImportDraftRepository'
import { UnsavedGuardHarness } from '../master/UnsavedGuardHarness'
import { chooseMember } from '../master/memberSelectTestHelpers'
import { StatementImportScreen } from './StatementImportScreen'

let db: Database
let accounts: SqlJsAccountRepository
let bank: ReturnType<SqlJsAccountRepository['create']>

beforeEach(async () => {
  localStorage.clear()
  db = await createTestDatabase()
  runMigrations(db)
  seedInitialBalanceAccount(db)
  seedBalanceAdjustmentAccount(db)
  accounts = new SqlJsAccountRepository(db)
  new SqlJsHouseholdMemberRepository(db).create({ name: '自分' })
  bank = accounts.create({ category: 'asset', name: '普通預金', isReconcilable: true })
  accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
  new SqlJsImportMappingDefinitionRepository(db).create({
    formatGroupId: 'my-bank',
    label: 'マイ銀行',
    dateColumn: '日付',
    dateFormat: 'YYYY/MM/DD',
    descriptionColumn: '摘要',
    amountMode: 'single_signed',
    amountColumn: '金額',
    balanceColumn: '残高',
    accountIds: [bank.id],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderScreen() {
  render(
    <I18nextProvider i18n={i18n}>
      <UnsavedGuardHarness>
        <StatementImportScreen
          accountRepository={accounts}
          accountGroupRepository={new SqlJsAccountGroupRepository(db)}
          importMappingDefinitionRepository={new SqlJsImportMappingDefinitionRepository(db)}
          externalTransactionRefRepository={new SqlJsExternalTransactionRefRepository(db)}
          statementImportBatchRepository={new SqlJsStatementImportBatchRepository(db)}
          journalEntryRepository={new SqlJsJournalEntryRepository(db)}
          counterpartyRepository={new SqlJsCounterpartyRepository(db)}
          keywordRuleRepository={new SqlJsKeywordRuleRepository(db)}
          counterpartyGroupRepository={new SqlJsCounterpartyGroupRepository(db)}
          projectRepository={new SqlJsProjectRepository(db)}
          projectGroupRepository={new SqlJsProjectGroupRepository(db)}
          householdMemberRepository={new SqlJsHouseholdMemberRepository(db)}
          settlementBatchRepository={new SqlJsSettlementBatchRepository(db)}
          statementImportDraftRepository={new SqlJsStatementImportDraftRepository(db)}
          onEditMappings={vi.fn()}
        />
      </UnsavedGuardHarness>
    </I18nextProvider>,
  )
}

const HEADER = '日付,摘要,金額,残高\n'

async function chooseCsv(content: string) {
  fireEvent.change(await screen.findByLabelText('CSVを選択'), {
    target: { files: [new File([content], 'statement.csv', { type: 'text/csv' })] },
  })
  await screen.findByText(/statement\.csv を読み込み済み/)
  if (screen.queryByRole('button', { name: /^誰の明細か\(必須\)/ })) chooseMember('誰の明細か(必須)', '自分')
}

/** 補助行にも同じ摘要が入るため、先頭の行(明細の行)を使う */
const rowOf = (text: string | RegExp) => within(screen.getAllByRole('row', { name: text })[0])
const searchLink = (desc: string) => screen.getByRole('button', { name: `「${desc}」をGoogleで検索(摘要を Google に送ります)` })

describe('StatementImportScreen 摘要のウェブ検索ボタン(計画Issue #283・#334)', () => {
  it('各行の摘要の右に、その摘要を検索するボタンが出て、確認に同意するとGoogleの検索を開く', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,FAMILY CLUB web,-3960,96040\n2026/10/06,フルーツパーラー フエルナ,-6754,89286\n`)
    fireEvent.click(searchLink('FAMILY CLUB web'))
    fireEvent.click(screen.getByRole('button', { name: 'Google で検索する' }))
    const [href, target] = open.mock.calls[0] as [string, string]
    const url = new URL(href)
    expect(url.origin + url.pathname).toBe('https://www.google.com/search')
    expect(url.searchParams.get('q')).toBe('FAMILY CLUB web')
    expect(target).toBe('_blank')
    // 同意済みなので、別の行は確認なしで、その摘要を検索する
    fireEvent.click(searchLink('フルーツパーラー フエルナ'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(new URL(open.mock.calls[1][0] as string).searchParams.get('q')).toBe('フルーツパーラー フエルナ')
  })

  it('記号や空白を含む摘要も、検索語が正しくエンコードされる', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    localStorage.setItem('localbudget:web-search-confirmed', 'yes')
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,"カ)マーチ & カンパニー=1",-4770,95230\n`)
    fireEvent.click(searchLink('カ)マーチ & カンパニー=1'))
    const href = open.mock.calls[0][0] as string
    expect(new URL(href).searchParams.get('q')).toBe('カ)マーチ & カンパニー=1')
    expect(href).not.toContain(' ')
  })

  it('摘要のボタンは摘要セルの中の最後の要素で、摘要の文字と同じ入れ物に入る(全行で右端にそろう)', async () => {
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n2026/10/06,ランチ,-800,96200\n`)
    for (const desc of ['スーパー', 'ランチ']) {
      const cell = searchLink(desc).closest('td') as HTMLElement
      expect(cell).toHaveClass('import-desc')
      const box = searchLink(desc).parentElement as HTMLElement
      expect(box).toHaveClass('import-desc-box')
      expect(box.lastElementChild).toBe(searchLink(desc))
      expect(within(box).getByText(desc)).toBeInTheDocument()
    }
  })

  it('重複の行にもボタンが出る', async () => {
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n`)
    fireEvent.click(rowOf(/スーパー/).getByRole('button', { name: /^相手科目/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '相手科目' })).getByRole('button', { name: '食費' }))
    fireEvent.click(screen.getByRole('button', { name: /^\d+ \/ 1 件を「普通預金」に確定$/ }))
    await screen.findByText(/確定しました/)
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n`)

    fireEvent.click(await screen.findByRole('tab', { name: /^重複/ }))
    expect(await rowOf(/スーパー/).findByRole('combobox', { name: '扱い' })).toBeInTheDocument()
    expect(rowOf(/スーパー/).getByRole('button', { name: '「スーパー」をGoogleで検索(摘要を Google に送ります)' })).toBeInTheDocument()
  })

  it('ボタンを押しても、その行のチェックは切り替わらない', async () => {
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n`)
    const box = screen.getByLabelText('スーパーを選択') as HTMLInputElement
    fireEvent.click(searchLink('スーパー'), { ctrlKey: true })
    expect(box.checked).toBe(false)
  })

  it('行を選んだ状態で、確認ダイアログをEscapeで閉じても、その行の選択は解除されない(Escapeは画面の「選択の全解除」に渡さない)', async () => {
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n`)
    const box = screen.getByLabelText('スーパーを選択') as HTMLInputElement
    fireEvent.click(box)
    expect(box.checked).toBe(true)

    fireEvent.click(searchLink('スーパー'))
    const dialog = screen.getByRole('dialog', { name: '摘要を Google に送ります' })
    // Escapeは、フォーカスのある要素(ダイアログの中)に届く
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '摘要を Google に送ります' })).toBeNull()
    expect(box.checked).toBe(true)
  })

  it('画面を表示しただけでは、検索も遷移もせず、確認も出さない(window.open を呼ばない)', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderScreen()
    await chooseCsv(`${HEADER}2026/10/05,スーパー,-3000,97000\n`)
    await waitFor(() => expect(searchLink('スーパー')).toBeInTheDocument())
    expect(open).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '摘要を Google に送ります' })).toBeNull()
    // 先読み(prefetch)を促すlinkタグも作らない
    expect(document.querySelector('link[rel~="prefetch"], link[rel~="preload"], link[rel~="prerender"]')).toBeNull()
  })
})
