// @vitest-environment jsdom
/**
 * 科目マスタの区分サブタブ(AccountMasterTab、計画Issue #322)のコンポーネントテスト。
 * 5区分(左から費用・収益・資産・負債・資本)が縦に並ぶのでなく、サブタブで1区分ずつ表示されること、タブに科目の数が出ること、
 * 区分を切り替えると編集パネルとチェックが閉じること、追加ボタンが選んでいる区分に作ること、検索の件数がタブに反映されること、
 * 開いた科目(initialAccountId)の区分のタブが最初から選ばれることを検証する。sql.js(メモリ上のDB)とRepositoryを使う。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountBalanceRecordRepository } from '../../infrastructure/db/SqlJsAccountBalanceRecordRepository'
import { SqlJsAccountGroupRepository } from '../../infrastructure/db/SqlJsAccountGroupRepository'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsBudgetRepository } from '../../infrastructure/db/SqlJsBudgetRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsImportMappingDefinitionRepository } from '../../infrastructure/db/SqlJsImportMappingDefinitionRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsKeywordRuleRepository } from '../../infrastructure/db/SqlJsKeywordRuleRepository'
import { SqlJsRecurringTransactionRuleRepository } from '../../infrastructure/db/SqlJsRecurringTransactionRuleRepository'
import { AccountMasterTab } from './AccountMasterTab'
import { UnsavedGuardHarness } from './UnsavedGuardHarness'

let db: Database
let accounts: SqlJsAccountRepository
let groups: SqlJsAccountGroupRepository

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  new SqlJsHouseholdMemberRepository(db).create({ name: '夫' })
  accounts = new SqlJsAccountRepository(db)
  groups = new SqlJsAccountGroupRepository(db)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function renderTab(options: { initialAccountId?: number } = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <UnsavedGuardHarness>
        <AccountMasterTab
          accountRepository={accounts}
          accountGroupRepository={groups}
          householdMemberRepository={new SqlJsHouseholdMemberRepository(db)}
          journalEntryRepository={new SqlJsJournalEntryRepository(db)}
          budgetRepository={new SqlJsBudgetRepository(db)}
          recurringTransactionRuleRepository={new SqlJsRecurringTransactionRuleRepository(db)}
          importMappingDefinitionRepository={new SqlJsImportMappingDefinitionRepository(db)}
          keywordRuleRepository={new SqlJsKeywordRuleRepository(db)}
          accountBalanceRecordRepository={new SqlJsAccountBalanceRecordRepository(db)}
          initialAccountId={options.initialAccountId}
          today="2026-11-07"
        />
      </UnsavedGuardHarness>
    </I18nextProvider>,
  )
}

const tab = (name: RegExp | string) => screen.findByRole('tab', { name })
const shown = (name: string) => screen.queryByRole('button', { name }) !== null

describe('AccountMasterTab: 区分のサブタブ', () => {
  it('区分が費用・収益・資産・負債・資本の順のタブで並び、初期は資産が選ばれて、資産の科目だけが表示される', async () => {
    accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
    accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
    renderTab()

    await tab(/^資産/)

    const tabs = within(screen.getByRole('tablist', { name: '科目の区分' })).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual(['費用', '収益', '資産', '負債', '資本'])
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true')
    expect(shown('現金')).toBe(true)
    expect(shown('食費')).toBe(false)
  })

  it('タブを押すと、その区分の科目だけが表示される', async () => {
    accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
    accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
    renderTab()

    fireEvent.click(await tab(/^費用/))

    expect(shown('食費')).toBe(true)
    expect(shown('現金')).toBe(false)
    expect(screen.getByRole('tab', { name: /^費用/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('タブには、その区分の科目の数が出る(グループは数えない)', async () => {
    const group = groups.create({ name: '預金', category: 'asset' })
    accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
    accounts.create({ category: 'asset', name: '楽天銀行', isReconcilable: true, accountGroupId: group.id })
    renderTab()

    expect(await tab('資産2')).toBeInTheDocument()
  })

  it('区分を切り替えると、開いていた編集パネルは閉じ、チェックは外れる', async () => {
    accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
    accounts.create({ category: 'asset', name: '預け金', isReconcilable: false })
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: '現金' }))
    expect(await screen.findByRole('region', { name: '科目の編集' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: '預け金を選択' }))

    fireEvent.click(screen.getByRole('tab', { name: /^費用/ }))
    fireEvent.click(screen.getByRole('tab', { name: /^資産/ }))

    expect(screen.queryByRole('region', { name: '科目の編集' })).not.toBeInTheDocument()
    expect((screen.getByRole('checkbox', { name: '預け金を選択' }) as HTMLInputElement).checked).toBe(false)
  })

  it('追加ボタンは、いま選んでいる区分に作る(「+ 科目」の登録フォームの区分が、その区分に固定される)', async () => {
    renderTab()

    fireEvent.click(await tab(/^費用/))
    fireEvent.click(screen.getByRole('button', { name: '費用に科目を追加' }))

    expect(await screen.findByRole('form', { name: '科目を登録' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '資産に科目を追加' })).not.toBeInTheDocument()
  })

  it('「+ グループ」は、いま選んでいる区分にグループを作る', async () => {
    renderTab()

    fireEvent.click(await tab(/^負債/))
    fireEvent.click(screen.getByRole('button', { name: '負債にグループを追加' }))

    await waitFor(() => expect(groups.findAll().filter((g) => g.category === 'liability')).toHaveLength(1))
  })

  it('検索すると、タブの数は一致した科目の数になり、別の区分のタブを押して一致した科目を見られる', async () => {
    accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
    accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
    accounts.create({ category: 'expense', name: '外食費', isReconcilable: null })
    renderTab()
    await tab(/^資産/)

    fireEvent.change(screen.getByRole('textbox', { name: '科目を検索' }), { target: { value: '食費' } })

    expect(screen.getByRole('tab', { name: '資産0' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '費用2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '費用2' }))
    expect(shown('食費')).toBe(true)
    expect(shown('外食費')).toBe(true)
  })

  it('initialAccountIdで開く科目の区分のタブが、最初から選ばれている', async () => {
    const food = accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
    renderTab({ initialAccountId: food.id })

    expect(await screen.findByRole('tab', { name: /^費用/ })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('region', { name: '科目の編集' })).toBeInTheDocument()
  })
})
