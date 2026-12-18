// @vitest-environment jsdom
/**
 * 分析画面の「財務諸表」タブの中のサブタブ「純資産変動」(純資産変動計算書、計画Issue #435)の
 * コンポーネントテスト。承認済みモックアップ(サブタブ「損益・貸借」「純資産変動」、縦型の表)に沿って次を検証する。
 * - サブタブの初期表示は今までどおりの「損益・貸借」(PL・BS)で、「純資産変動」を押すと純資産変動計算書に切り替わる
 * - 行は 期首の純資産 → 当期純利益 → 元手の増減 → (資本科目) → 期末の純資産 の順で、金額はBS・PLと一致する
 * - 比較(前月)の列と差額の列が出る。条件バー(期間の移動)は既存のタブと共通
 * - 元手の増減が無い期間は「元手の増減」の行ごと出さず、3行(期首・当期純利益・期末)になる
 * - 資本科目の名前を押すと、選んだ期間のその科目の仕訳行をダイアログに出し、比較があれば「当期｜比較期」の切替が付く
 * sql.jsのNode実装(createTestDatabase)を使う統合的なレンダリングテスト。外部依存: sql.js のみ。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountGroupRepository } from '../../infrastructure/db/SqlJsAccountGroupRepository'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsBudgetRepository } from '../../infrastructure/db/SqlJsBudgetRepository'
import { SqlJsCounterpartyGroupRepository } from '../../infrastructure/db/SqlJsCounterpartyGroupRepository'
import { SqlJsCounterpartyRepository } from '../../infrastructure/db/SqlJsCounterpartyRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsProjectGroupRepository } from '../../infrastructure/db/SqlJsProjectGroupRepository'
import { SqlJsProjectRepository } from '../../infrastructure/db/SqlJsProjectRepository'
import { SqlJsSettlementBatchGroupRepository } from '../../infrastructure/db/SqlJsSettlementBatchGroupRepository'
import { SqlJsSettlementBatchRepository } from '../../infrastructure/db/SqlJsSettlementBatchRepository'
import { AnalysisScreen } from './AnalysisScreen'
import type { AnalysisRepositories } from './analysisData'

let db: Database
let repositories: AnalysisRepositories

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  const accountRepository = new SqlJsAccountRepository(db)
  const accountGroupRepository = new SqlJsAccountGroupRepository(db)
  const journalEntryRepository = new SqlJsJournalEntryRepository(db)
  const householdMemberRepository = new SqlJsHouseholdMemberRepository(db)
  repositories = {
    accountRepository,
    accountGroupRepository,
    journalEntryRepository,
    householdMemberRepository,
    projectRepository: new SqlJsProjectRepository(db),
    projectGroupRepository: new SqlJsProjectGroupRepository(db),
    counterpartyRepository: new SqlJsCounterpartyRepository(db),
    counterpartyGroupRepository: new SqlJsCounterpartyGroupRepository(db),
    settlementBatchRepository: new SqlJsSettlementBatchRepository(db),
    settlementBatchGroupRepository: new SqlJsSettlementBatchGroupRepository(db),
    budgetRepository: new SqlJsBudgetRepository(db),
  }
  const memberId = householdMemberRepository.create({ name: '自分' }).id

  const cashId = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  const initialId = accountRepository.create({ category: 'equity', name: '初期残高', isReconcilable: null, isSystemManaged: true }).id
  const giftId = accountRepository.create({ category: 'equity', name: '贈与', isReconcilable: null }).id
  const salaryId = accountRepository.create({ category: 'revenue', name: '給与', isReconcilable: null }).id
  const foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null }).id

  const entry = (entryDate: string, memo: string, lines: [number, 'debit' | 'credit', number][]) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate,
      memo,
      lines: lines.map(([accountId, side, amount]) => ({ accountId, side, amount, householdMemberId: memberId })),
    })
  entry('2026-05-01', '初期残高', [[cashId, 'debit', 100000], [initialId, 'credit', 100000]])
  entry('2026-06-10', '食費(前月)', [[foodId, 'debit', 4000], [cashId, 'credit', 4000]])
  entry('2026-07-05', '給料', [[cashId, 'debit', 250000], [salaryId, 'credit', 250000]])
  entry('2026-07-08', '祖父から贈与', [[cashId, 'debit', 50000], [giftId, 'credit', 50000]])
  entry('2026-07-10', 'スーパー', [[foodId, 'debit', 6000], [cashId, 'credit', 6000]])
})

afterEach(cleanup)

function renderScreen(today = '2026-07-15') {
  return render(
    <I18nextProvider i18n={i18n}>
      <AnalysisScreen repositories={repositories} today={today} />
    </I18nextProvider>,
  )
}

const equitySection = () => screen.getByRole('region', { name: '純資産変動計算書' })
const bsSection = () => screen.getByRole('region', { name: '貸借対照表(BS)' })
const rowOf = (section: HTMLElement, name: string) => within(section).getByText(name).closest('tr')!
/** 表の行(tbody の tr)の名前を上から並べる */
const rowNames = (section: HTMLElement) =>
  Array.from(section.querySelectorAll('tbody tr')).map((tr) => tr.querySelector('.analysis__name')?.textContent ?? '')

const openEquity = async () => {
  await screen.findByRole('region', { name: '損益計算書(PL)' })
  fireEvent.click(screen.getByRole('button', { name: '純資産変動' }))
}

describe('AnalysisScreen(財務諸表タブのサブタブ「純資産変動」、計画Issue #435)', () => {
  it('財務諸表タブの中にサブタブ「損益・貸借」「純資産変動」を出し、最初は今までどおりPLとBSを開く', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })

    expect(screen.getByRole('button', { name: '損益・貸借' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '純資産変動' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region', { name: '純資産変動計算書' })).toBeNull()
    // 上のタブは財務諸表・グラフ分析の2つのまま
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['財務諸表', 'グラフ分析'])
  })

  it('「純資産変動」を押すと純資産変動計算書に切り替わり、PLとBSは出なくなる。「損益・貸借」で戻れる', async () => {
    renderScreen()
    await openEquity()

    expect(equitySection()).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '損益計算書(PL)' })).toBeNull()
    expect(screen.queryByRole('region', { name: '貸借対照表(BS)' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '損益・貸借' }))
    expect(screen.getByRole('region', { name: '損益計算書(PL)' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '純資産変動計算書' })).toBeNull()
  })

  it('行は 期首の純資産 → 当期純利益 → 元手の増減 → 資本科目 → 期末の純資産 の順に出る', async () => {
    renderScreen()
    await openEquity()

    expect(rowNames(equitySection())).toEqual(['期首の純資産', '当期純利益', '元手の増減', '贈与', '期末の純資産'])
  })

  it('金額は、期首が前月末の純資産、当期純利益がPL、期末がBSの純資産合計と一致し、増減は「+」で出す', async () => {
    renderScreen()
    await openEquity()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
    const section = equitySection()

    // 期首: 初期残高100,000 − 6月の食費4,000。当期純利益: 給与250,000 − 食費6,000
    expect(within(rowOf(section, '期首の純資産')).getByText('96,000')).toBeInTheDocument()
    expect(within(rowOf(section, '当期純利益')).getByText('+244,000')).toBeInTheDocument()
    expect(within(rowOf(section, '元手の増減')).getByText('+50,000')).toBeInTheDocument()
    expect(within(rowOf(section, '贈与')).getByText('+50,000')).toBeInTheDocument()
    expect(within(rowOf(section, '期末の純資産')).getByText('390,000')).toBeInTheDocument()

    // BSの純資産合計と一致する
    fireEvent.click(screen.getByRole('button', { name: '損益・貸借' }))
    expect(within(rowOf(bsSection(), '純資産合計')).getByText('390,000')).toBeInTheDocument()
  })

  it('比較(前月)があれば比較の列と差額の列を出し、比較の期首・期末も前月の値になる', async () => {
    renderScreen()
    await openEquity()
    const section = equitySection()

    expect(within(section).getByRole('columnheader', { name: '2026年6月' })).toBeInTheDocument()
    expect(within(section).getByRole('columnheader', { name: '差額' })).toBeInTheDocument()
    // 前月: 期首100,000、当期純利益△4,000、元手の増減なし、期末96,000
    const opening = rowOf(section, '期首の純資産')
    expect(within(opening).getByText('100,000')).toBeInTheDocument()
    expect(within(opening).getByText('△4,000')).toBeInTheDocument()
    const closing = rowOf(section, '期末の純資産')
    expect(within(closing).getByText('390,000')).toBeInTheDocument()
    expect(within(closing).getByText('96,000')).toBeInTheDocument()
    expect(within(closing).getByText('+294,000')).toBeInTheDocument()
  })

  it('元手の増減が無い期間(前月)は、「元手の増減」の行ごと出さず、期首・当期純利益・期末の3行になる', async () => {
    renderScreen()
    await openEquity()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))

    expect(rowNames(equitySection())).toEqual(['期首の純資産', '当期純利益', '期末の純資産'])
  })

  it('資本科目の名前を押すと、選んだ期間のその科目の仕訳行をダイアログに出し、比較があれば当期｜比較期の切替が付く', async () => {
    renderScreen()
    await openEquity()
    fireEvent.click(within(equitySection()).getByRole('button', { name: '贈与' }))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/2026年7月 贈与/)).toBeInTheDocument()
    expect(within(dialog).getByText('祖父から贈与')).toBeInTheDocument()
    // 期間外の仕訳(初期残高など)は出さない
    expect(within(dialog).queryByText('初期残高')).toBeNull()
    expect(within(dialog).getByRole('button', { name: '2026年6月' })).toBeInTheDocument()
  })

  it('比較が無いときは、仕訳行ダイアログに当期｜比較期の切替を出さない', async () => {
    renderScreen()
    await openEquity()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
    fireEvent.click(within(equitySection()).getByRole('button', { name: '贈与' }))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: '2026年6月' })).toBeNull()
  })

  it('条件バーで期間を動かすと、純資産変動の表も動く(条件は既存のタブと共通)', async () => {
    renderScreen()
    await openEquity()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(within(equitySection()).getByRole('columnheader', { name: '2026年6月' })).toBeInTheDocument()
  })
})
