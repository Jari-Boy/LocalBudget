// @vitest-environment jsdom
/**
 * StatementImportScreen の取込の証憑(計画Issue #417)のコンポーネントテスト。
 * 確定すると、取込バッチ(ファイル名・取込先・件数・SHA-256・原本CSV)と取込した明細が証憑に記録されること、
 * 同じCSVを別の取込先へ取り込もうとすると「このCSVは取込済みです」の帯が出ること、
 * 別の科目に取込済みの明細が「別の科目で取込済み」の重複になり、既定では取り込まず、「取り込む」で取り込めることを確認する。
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
import { sha256Hex } from '../../domain/statement-import/sha256Hex'
import { UnsavedGuardHarness } from '../master/UnsavedGuardHarness'
import { chooseMember } from '../master/memberSelectTestHelpers'
import { StatementImportScreen } from './StatementImportScreen'
import { chooseTargetAccount } from './targetAccountTestHelpers'

let db: Database
let batches: SqlJsStatementImportBatchRepository
let bankId: number
let savingsId: number
const onOpenEvidence = vi.fn()

beforeEach(async () => {
  localStorage.clear()
  db = await createTestDatabase()
  runMigrations(db)
  seedInitialBalanceAccount(db)
  seedBalanceAdjustmentAccount(db)
  const accounts = new SqlJsAccountRepository(db)
  new SqlJsHouseholdMemberRepository(db).create({ name: '自分' })
  bankId = accounts.create({ category: 'asset', name: '普通預金', isReconcilable: true }).id
  savingsId = accounts.create({ category: 'asset', name: '貯蓄口座', isReconcilable: true }).id
  accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
  accounts.create({ category: 'asset', name: '立替金', isReconcilable: false, isSystemManaged: true })
  new SqlJsImportMappingDefinitionRepository(db).create({
    formatGroupId: 'my-bank',
    label: 'マイ銀行',
    dateColumn: '日付',
    dateFormat: 'YYYY/MM/DD',
    descriptionColumn: '摘要',
    amountMode: 'single_signed',
    amountColumn: '金額',
    accountIds: [bankId, savingsId],
  })
  batches = new SqlJsStatementImportBatchRepository(db)
  Element.prototype.scrollIntoView = vi.fn()
  onOpenEvidence.mockReset()
})

afterEach(cleanup)

function renderScreen() {
  render(
    <I18nextProvider i18n={i18n}>
      <UnsavedGuardHarness>
        <StatementImportScreen
          accountRepository={new SqlJsAccountRepository(db)}
          accountGroupRepository={new SqlJsAccountGroupRepository(db)}
          importMappingDefinitionRepository={new SqlJsImportMappingDefinitionRepository(db)}
          externalTransactionRefRepository={new SqlJsExternalTransactionRefRepository(db)}
          statementImportBatchRepository={batches}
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
          onOpenEvidence={onOpenEvidence}
        />
      </UnsavedGuardHarness>
    </I18nextProvider>,
  )
}

const CSV = '日付,摘要,金額\n2025/10/03,コンビニ,-420\n2025/10/26,Amazon,-2980\n'
const pick = (scope: ReturnType<typeof within>, label: string, item: string) => {
  fireEvent.click(scope.getByRole('button', { name: new RegExp(`^${label}`) }))
  fireEvent.click(within(screen.getByRole('dialog', { name: label })).getByRole('button', { name: item }))
}

/** CSVを選んで取込先を選び、一覧が出るまで待つ。名義の無い科目なので「誰の明細か」も選ぶ */
async function chooseCsv(accountName = '普通預金', body = CSV, name = 'bank.csv') {
  fireEvent.change(await screen.findByLabelText('CSVを選択'), { target: { files: [new File([body], name, { type: 'text/csv' })] } })
  // 定義に紐づく科目が複数あるので、取込先を選ぶ
  await chooseTargetAccount(accountName)
  await screen.findByText(new RegExp(`${name.replace('.', '\\.')} を読み込み済み`))
  if (screen.queryByRole('button', { name: /^誰の明細か\(必須\)/ })) chooseMember('誰の明細か(必須)', '自分')
}

/** 全行に相手科目(食費)を入れて確定する */
async function fillAndConfirm(accountName: string) {
  for (const desc of ['コンビニ', 'Amazon']) {
    const row = within(screen.getAllByRole('row', { name: new RegExp(desc) })[0])
    pick(row, '相手科目', '食費')
  }
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^\\d+ / 2 件を「${accountName}」に確定$`) }))
  await screen.findByText(/確定しました/)
}

describe('取込の証憑の記録', () => {
  it('確定すると、取込バッチ(ファイル名・取込先・件数・SHA-256・原本)と、取込した明細が証憑に記録される', async () => {
    renderScreen()
    await chooseCsv()

    await fillAndConfirm('普通預金')

    const [batch] = batches.findAll()
    expect(batch).toMatchObject({
      fileName: 'bank.csv',
      targetAccountId: bankId,
      targetAccountName: '普通預金',
      mappingLabel: 'マイ銀行',
      ownerMemberName: '自分',
      csvRowCount: 2,
      lineCount: 2,
      fileSha256: sha256Hex(new TextEncoder().encode(CSV)),
    })
    expect(new TextDecoder().decode(batches.findContent(batch.id)!)).toBe(CSV)
    expect(batches.findLines(batch.id).map((l) => [l.entryDate, l.description, l.amount])).toEqual([
      ['2025-10-03', 'コンビニ', -420],
      ['2025-10-26', 'Amazon', -2980],
    ])
    expect(batches.findLines(batch.id).every((l) => l.journalEntryId !== null)).toBe(true)
  })

  it('一部の行だけを確定した場合も、取込バッチは1つで、確定した行だけが取込した明細になる', async () => {
    renderScreen()
    await chooseCsv()
    pick(within(screen.getAllByRole('row', { name: /コンビニ/ })[0]), '相手科目', '食費')

    fireEvent.click(screen.getByRole('button', { name: /^\d+ \/ 2 件を「普通預金」に確定$/ }))
    await screen.findByText(/1件を確定しました/)

    expect(batches.findAll()).toHaveLength(1)
    expect(batches.findLines(batches.findAll()[0].id).map((l) => l.description)).toEqual(['コンビニ'])
  })
})

describe('同じCSV・別の科目への取込の検知', () => {
  it('同じCSVを別の取込先へ取り込もうとすると、取込済みの帯が出て、「証憑を見る」でその取込の証憑を開ける', async () => {
    renderScreen()
    await chooseCsv()
    await fillAndConfirm('普通預金')
    const imported = batches.findAll()[0]

    await chooseCsv('貯蓄口座')

    const banner = await screen.findByRole('status', { name: 'このCSVは取込済みです' })
    expect(banner).toHaveTextContent(/「普通預金」へ取り込んでいます\(bank\.csv\)/)
    fireEvent.click(within(banner).getByRole('button', { name: '証憑を見る' }))
    await waitFor(() => expect(onOpenEvidence).toHaveBeenCalledWith(imported.id))
  })

  it('取込先が同じCSVの再取込では、行ごとの取込済みで判定し、「別の科目で取込済み」の帯は出さない', async () => {
    renderScreen()
    await chooseCsv()
    await fillAndConfirm('普通預金')

    await chooseCsv()

    expect(screen.queryByRole('status', { name: 'このCSVは取込済みです' })).not.toBeInTheDocument()
  })

  it('別の科目に取込済みの明細は「別の科目で取込済み」の重複になり、既定では取り込まず、「取り込む」で新規に戻して確定できる', async () => {
    renderScreen()
    await chooseCsv()
    await fillAndConfirm('普通預金')

    await chooseCsv('貯蓄口座')

    expect(screen.getByRole('tab', { name: /^重複/ })).toHaveTextContent('別の科目で取込済み 2')
    fireEvent.click(screen.getByRole('tab', { name: /^重複/ }))
    const row = within(screen.getAllByRole('row', { name: /コンビニ/ })[0])
    // 別の科目の取込済みの仕訳は、日付・摘要・金額のリンクで示す
    expect(row.getByRole('button', { name: /^仕訳を見る.*コンビニ.*420/ })).toBeInTheDocument()
    // 取込済みの仕訳は、その場で詳細ダイアログを開いて確かめられる(画面を離れない)
    fireEvent.click(row.getByRole('button', { name: /^仕訳を見る/ }))
    expect(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByText('コンビニ')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: '閉じる' }))

    fireEvent.change(row.getByRole('combobox', { name: '扱い' }), { target: { value: 'include' } })
    fireEvent.click(screen.getByRole('tab', { name: /^新規/ }))
    pick(within(screen.getAllByRole('row', { name: /コンビニ/ })[0]), '相手科目', '食費')
    fireEvent.click(screen.getByRole('button', { name: /^\d+ \/ 1 件を「貯蓄口座」に確定$/ }))
    await screen.findByText(/確定しました/)

    expect(batches.findAll().map((b) => [b.targetAccountName, b.lineCount])).toEqual(
      expect.arrayContaining([['貯蓄口座', 1]]),
    )
  })

  it('別の科目に取込済みの明細と日付・金額が近い行は、「似た取引」の候補になる(別の科目でも二重取込を見逃さない)', async () => {
    renderScreen()
    await chooseCsv()
    await fillAndConfirm('普通預金')

    // 日付が1日ずれていて外部取引IDは一致しない(重複ではない)が、金額が同じ
    await chooseCsv('貯蓄口座', '日付,摘要,金額\n2025/10/04,コンビニ,-420\n', 'savings.csv')

    fireEvent.click(await screen.findByRole('tab', { name: /^似た取引/ }))
    const row = within(screen.getAllByRole('row', { name: /コンビニ/ })[0])
    fireEvent.click(row.getByRole('button', { name: /^仕訳を見る/ }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('2025/10/03')).toBeInTheDocument()
    expect(dialog.getByText('外部明細')).toBeInTheDocument()
  })
})
