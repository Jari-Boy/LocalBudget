// @vitest-environment jsdom
/**
 * 予算画面(BudgetScreen、計画Issue #339 フェーズC)の枠のコンポーネントテスト。見出し「予算」、共通の期間バー、
 * その下の2つのタブ(予算設定・予実比較)を、分析画面と同じ構成で持つ。次を検証する。
 * - 期間バー(単位の月|年と期間)は両タブで共通で、選んだ期間は、タブを切り替えても保たれる(だから、月を渡すボタンは要らない)
 * - 最初は今日の月。上限は無く、先の月へも進める(先の月の予算を前もって入れられる)
 * - 予算設定タブは月ごとなので、単位は「月」に固定(押せない)。予実比較タブでは月・年を切り替えられ、
 *   年を選んだまま予算設定へ移っても、年の単位は予実比較に戻ると保たれる
 * - 予算設定で保存した予算は、予実比較にもすぐ反映され、保存しても期間とタブは変わらない
 * sql.jsのNode実装(createTestDatabase)を使う統合的なレンダリングテスト。外部依存: sql.js のみ。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import type { AnalysisRepositories } from '../analysis/analysisData'
import { BudgetScreen } from './BudgetScreen'

let repositories: AnalysisRepositories
let budgetRepository: SqlJsBudgetRepository
let foodId: number
let transportId: number

beforeEach(async () => {
  const db = await createTestDatabase()
  runMigrations(db)
  const accountRepository = new SqlJsAccountRepository(db)
  const journalEntryRepository = new SqlJsJournalEntryRepository(db)
  const householdMemberRepository = new SqlJsHouseholdMemberRepository(db)
  budgetRepository = new SqlJsBudgetRepository(db)
  repositories = {
    accountRepository,
    accountGroupRepository: new SqlJsAccountGroupRepository(db),
    journalEntryRepository,
    householdMemberRepository,
    projectRepository: new SqlJsProjectRepository(db),
    projectGroupRepository: new SqlJsProjectGroupRepository(db),
    counterpartyRepository: new SqlJsCounterpartyRepository(db),
    counterpartyGroupRepository: new SqlJsCounterpartyGroupRepository(db),
    settlementBatchRepository: new SqlJsSettlementBatchRepository(db),
    settlementBatchGroupRepository: new SqlJsSettlementBatchGroupRepository(db),
    budgetRepository,
  }
  const memberId = householdMemberRepository.create({ name: '自分' }).id
  const cash = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  transportId = accountRepository.create({ category: 'expense', name: '交通費', isReconcilable: null }).id
  journalEntryRepository.create({
    householdMemberId: memberId,
    entryDate: '2026-07-05',
    memo: 'スーパー',
    lines: [
      { householdMemberId: memberId, accountId: foodId, side: 'debit', amount: 30000 },
      { householdMemberId: memberId, accountId: cash, side: 'credit', amount: 30000 },
    ],
  })
  budgetRepository.create({ accountId: foodId, yearMonth: '2026-07', amount: 25000 })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openScreen(today = '2026-07-20') {
  render(
    <I18nextProvider i18n={i18n}>
      <BudgetScreen repositories={repositories} today={today} />
    </I18nextProvider>,
  )
  await screen.findByRole('heading', { name: '予算' })
}

const tab = (name: string) => screen.getByRole('tab', { name })
const periodTrigger = () => screen.getByRole('button', { name: /^期間:/ })
const unitButton = (name: string) => screen.getByRole('button', { name })

describe('BudgetScreen(枠・タブ・期間バー)', () => {
  it('見出し「予算」、期間バー、その下に予算設定・予実比較の2つのタブを出し、最初は予算設定を開く', async () => {
    await openScreen()
    const bar = screen.getByRole('group', { name: '分析の条件' })
    const tabs = screen.getByRole('tablist', { name: '予算の種類' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['予算設定', '予実比較'])
    expect(tab('予算設定')).toHaveAttribute('aria-selected', 'true')
    // 期間バーはタブより上にある
    expect(bar.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await screen.findByRole('region', { name: '科目別の予算' })).toBeInTheDocument()
  })

  it('最初は今日の月を開き、上限は無く、先の月へも進める', async () => {
    await openScreen()
    expect(periodTrigger()).toHaveTextContent('2026年7月')
    expect(screen.getByRole('button', { name: '次へ' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(periodTrigger()).toHaveTextContent('2026年8月')
  })

  it('「この月の予実比較へ」「この月の予算を設定する」のボタンは無い(期間が共通で、タブで切り替えるため)', async () => {
    await openScreen()
    expect(screen.queryByRole('button', { name: /この月の予実比較へ/ })).toBeNull()
    fireEvent.click(tab('予実比較'))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    expect(screen.queryByRole('button', { name: /この月の予算を設定する/ })).toBeNull()
  })

  it('選んだ期間は、タブを切り替えても保たれる', async () => {
    await openScreen()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(periodTrigger()).toHaveTextContent('2026年6月')
    fireEvent.click(tab('予実比較'))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    expect(periodTrigger()).toHaveTextContent('2026年6月')
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    fireEvent.click(tab('予算設定'))
    expect(periodTrigger()).toHaveTextContent('2026年8月')
  })

  it('予算設定のタブでは単位は「月」に固定で押せず、予実比較のタブでは月・年を切り替えられる', async () => {
    await openScreen()
    expect(unitButton('月')).toHaveAttribute('aria-pressed', 'true')
    expect(unitButton('月')).toBeDisabled()
    expect(unitButton('年')).toBeDisabled()
    fireEvent.click(tab('予実比較'))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    expect(unitButton('年')).toBeEnabled()
    fireEvent.click(unitButton('年'))
    expect(periodTrigger()).toHaveTextContent('2026年')
  })

  it('予実比較で年にしてから予算設定へ移ると、月(基準の月)で表示し、予実比較へ戻ると年のまま', async () => {
    await openScreen()
    fireEvent.click(tab('予実比較'))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    fireEvent.click(unitButton('年'))
    fireEvent.click(tab('予算設定'))
    expect(periodTrigger()).toHaveTextContent('2026年7月')
    expect(unitButton('月')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(tab('予実比較'))
    expect(unitButton('年')).toHaveAttribute('aria-pressed', 'true')
    expect(periodTrigger()).toHaveTextContent('2026年')
  })
})

describe('BudgetScreen(固定したタブの下に表の見出しを固定する)', () => {
  it('表の見出しを固定する高さ(--sticky-head-h)に、上部に固定したタブの行の高さを入れる', async () => {
    // jsdomにはレイアウトが無いので、タブの行の高さを41pxとして模す
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tablist' ? 41 : 0
    })
    await openScreen()
    const root = screen.getByRole('heading', { name: '予算' }).closest('.budget') as HTMLElement
    expect(root.style.getPropertyValue('--sticky-head-h')).toBe('calc(41px + var(--sticky-banner-h, 0px))')
  })
})

describe('BudgetScreen(データの共有)', () => {
  it('予算設定で保存しても期間とタブは変わらず、予実比較にもすぐ反映される', async () => {
    await openScreen()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    // 6月の予算を入れる
    const region = await screen.findByRole('region', { name: '科目別の予算' })
    const input = within(within(region).getByText('交通費').closest('tr') as HTMLElement).getByLabelText('交通費の予算')
    fireEvent.change(input, { target: { value: '7000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-06')?.amount).toBe(7000))
    expect(periodTrigger()).toHaveTextContent('2026年6月')
    expect(tab('予算設定')).toHaveAttribute('aria-selected', 'true')
    // 予実比較へ移ると、同じ6月の予算(7,000)が出ている
    fireEvent.click(tab('予実比較'))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    const kpi = screen.getByText('予算', { selector: '.analysis__kpi-label' }).closest('.analysis__kpi') as HTMLElement
    expect(within(kpi).getByText('7,000')).toBeInTheDocument()
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(25000)
  })
})
