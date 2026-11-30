// @vitest-environment jsdom
/**
 * ProjectMasterTab のプロジェクト統合(計画Issue #315で新設)のコンポーネントテスト。
 * マスタ画面の「プロジェクト」タブで2件以上チェックすると一括操作パネルに「プロジェクトの統合」の欄が出て、
 * 統合先を選び、画面内の2段階ボタンで確認してから実行すること、「統合元を削除する」チェックが既定でオンで
 * 統合元が削除されること(オフなら残ること)、確認文・完了メッセージに削除した旨が出ること、
 * 仕訳の明細が統合先へ付け替わることを、sql.jsのNode実装(createTestDatabase)で確認する。
 * ツリー表の共通部分は ProjectMasterTab.test.tsx 側で検証する。外部依存: sql.js(ネットワークアクセスなし)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expandAllGroups } from '../common/tree-table/treeTestHelpers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsProjectGroupRepository } from '../../infrastructure/db/SqlJsProjectGroupRepository'
import { SqlJsProjectRepository } from '../../infrastructure/db/SqlJsProjectRepository'
import { SqlJsRecurringTransactionRuleRepository } from '../../infrastructure/db/SqlJsRecurringTransactionRuleRepository'
import { ProjectMasterTab } from './ProjectMasterTab'

let db: Database
let projects: SqlJsProjectRepository
let entries: SqlJsJournalEntryRepository
let target: { id: number }
let source: { id: number }

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  projects = new SqlJsProjectRepository(db)
  entries = new SqlJsJournalEntryRepository(db)
  const accounts = new SqlJsAccountRepository(db)
  const expenseId = accounts.create({ category: 'expense', name: '交際費', isReconcilable: null }).id
  const cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  const memberId = new SqlJsHouseholdMemberRepository(db).create({ name: '夫' }).id
  target = projects.create({ name: '春の旅行' })
  source = projects.create({ name: '旅行(旧)' })
  entries.create({
    entryDate: '2026-11-01',
    householdMemberId: memberId,
    lines: [
      { householdMemberId: memberId, accountId: expenseId, side: 'debit', amount: 500, projectId: source.id },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 500 },
    ],
  })
})

afterEach(cleanup)

function renderTab() {
  render(
    <I18nextProvider i18n={i18n}>
      <ProjectMasterTab
        accountRepository={new SqlJsAccountRepository(db)}
        projectRepository={projects}
        projectGroupRepository={new SqlJsProjectGroupRepository(db)}
        journalEntryRepository={entries}
        recurringTransactionRuleRepository={new SqlJsRecurringTransactionRuleRepository(db)}
      />
    </I18nextProvider>,
  )
}

const mergePanel = () => within(screen.getByRole('region', { name: 'プロジェクトの統合' }))

/** 統合先の選択欄(共通の選択欄)を開き、検索で絞ってから選ぶ */
function chooseTarget(name: string) {
  fireEvent.click(mergePanel().getByRole('button', { name: /^統合先/ }))
  const dialog = within(screen.getByRole('dialog', { name: '統合先' }))
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: name } })
  fireEvent.click(dialog.getByRole('button', { name }))
}

async function selectBoth() {
  await screen.findByRole('button', { name: '春の旅行' })
  expect(screen.queryByRole('region', { name: 'プロジェクトの統合' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: '春の旅行を選択' }))
  fireEvent.click(screen.getByRole('checkbox', { name: '旅行(旧)を選択' }))
}

const projectIdsOfLines = () =>
  (db.exec('SELECT project_id FROM journal_lines WHERE project_id IS NOT NULL')[0]?.values ?? []).map((v) => v[0])

describe('プロジェクトの統合', () => {
  it('2件チェックして統合先を選び、削除の確認を経て実行すると、明細が付け替わり統合元が削除される', async () => {
    renderTab()
    await selectBoth()

    expect(mergePanel().getByRole('heading', { name: 'プロジェクトを1つに統合' })).toBeInTheDocument()
    expect(mergePanel().getByRole('checkbox', { name: '統合元を削除する' })).toBeChecked()
    chooseTarget('春の旅行')
    fireEvent.click(mergePanel().getByRole('button', { name: '統合する' }))
    expect(mergePanel().getByText(/統合元を削除します/)).toBeInTheDocument()
    expect(projects.findById(source.id)).not.toBeNull()
    fireEvent.click(mergePanel().getByRole('button', { name: '統合して削除を実行' }))

    expect(await screen.findByText(/「旅行\(旧\)」を「春の旅行」に統合し、統合元を削除しました/)).toBeInTheDocument()
    expect(projects.findById(source.id)).toBeNull()
    expect(projectIdsOfLines()).toEqual([target.id])
  })

  it('チェックをオフにして統合すると、明細は付け替わるが統合元は残る', async () => {
    renderTab()
    await selectBoth()

    fireEvent.click(mergePanel().getByRole('checkbox', { name: '統合元を削除する' }))
    chooseTarget('春の旅行')
    fireEvent.click(mergePanel().getByRole('button', { name: '統合する' }))
    expect(mergePanel().queryByText(/統合元を削除します/)).not.toBeInTheDocument()
    fireEvent.click(mergePanel().getByRole('button', { name: '統合を実行' }))

    expect(await screen.findByText(/「旅行\(旧\)」を「春の旅行」に統合しました/)).toBeInTheDocument()
    expect(projects.findById(source.id)).not.toBeNull()
    await waitFor(() => expect(projectIdsOfLines()).toEqual([target.id]))
  })

  it('確認で「やめる」を押すと、何も実行されず確認が閉じる', async () => {
    renderTab()
    await selectBoth()

    chooseTarget('春の旅行')
    fireEvent.click(mergePanel().getByRole('button', { name: '統合する' }))
    fireEvent.click(mergePanel().getByRole('button', { name: 'やめる' }))

    expect(mergePanel().getByRole('button', { name: '統合する' })).toBeInTheDocument()
    expect(projects.findById(source.id)).not.toBeNull()
  })

  it('グループを開いたあと、そのグループ配下の葉を2つともチェックしても(グループも自動でチェックされる)、統合の欄が出る', async () => {
    const group = new SqlJsProjectGroupRepository(db).create({ name: '旅行グループ' })
    const a = projects.create({ name: '沖縄', projectGroupId: group.id })
    const b = projects.create({ name: '北海道', projectGroupId: group.id })
    renderTab()
    await expandAllGroups()

    fireEvent.click(await screen.findByRole('button', { name: '旅行グループ' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '沖縄を選択' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '北海道を選択' }))

    expect(screen.getByRole('region', { name: 'プロジェクトの統合' })).toBeInTheDocument()
    expect([a.id, b.id]).toHaveLength(2)
  })
})
