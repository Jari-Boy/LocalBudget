// @vitest-environment jsdom
/**
 * 予算領域の「予算設定」画面(BudgetSettingsScreen、計画Issue #339 フェーズC。旧分析画面の予算タブの入力部分)の
 * コンポーネントテスト。承認済みモックアップの構成に沿って次を検証する。
 * - 月を選び(◀▶・選択欄・今月。先の月も選べる)、その月の予算を費用の科目ごとに入力する。最初は今日の月
 * - 費用の科目をマスタのグループで階層表示し、グループの行は配下の合計。前月の予算・前月の実績の列と合計の行を出す
 * - 入力で作成・変更し、空にすると削除する(不正な入力は理由を出して入力を戻さない。全角数字・桁区切りは直して受け付ける)
 * - 「先月の内容をコピー」は、対象月にすでにある予算を上書きせず、まだ無い科目だけを作る
 * - 「この月の予実比較へ」で、表示中の月を渡して予実比較へ移る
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
import { BudgetSettingsScreen } from './BudgetSettingsScreen'

let repositories: AnalysisRepositories
let budgetRepository: SqlJsBudgetRepository
let foodId: number
let suppliesId: number
let transportId: number

beforeEach(async () => {
  const db = await createTestDatabase()
  runMigrations(db)
  const accountRepository = new SqlJsAccountRepository(db)
  const accountGroupRepository = new SqlJsAccountGroupRepository(db)
  const journalEntryRepository = new SqlJsJournalEntryRepository(db)
  const householdMemberRepository = new SqlJsHouseholdMemberRepository(db)
  budgetRepository = new SqlJsBudgetRepository(db)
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
    budgetRepository,
  }
  const memberId = householdMemberRepository.create({ name: '自分' }).id
  const living = accountGroupRepository.create({ name: '生活', category: 'expense' })
  const cash = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null, accountGroupId: living.id }).id
  suppliesId = accountRepository.create({ category: 'expense', name: '日用品', isReconcilable: null, accountGroupId: living.id }).id
  transportId = accountRepository.create({ category: 'expense', name: '交通費', isReconcilable: null }).id

  const entry = (entryDate: string, memo: string, accountId: number, amount: number) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate,
      memo,
      lines: [
        { householdMemberId: memberId, accountId, side: 'debit', amount },
        { householdMemberId: memberId, accountId: cash, side: 'credit', amount },
      ],
    })
  entry('2026-06-10', '食費(6月)', foodId, 20000)
  entry('2026-06-20', '電車(6月)', transportId, 6500)
  entry('2026-07-05', 'スーパー', foodId, 30000)

  budgetRepository.create({ accountId: foodId, yearMonth: '2026-07', amount: 25000 })
  budgetRepository.create({ accountId: suppliesId, yearMonth: '2026-07', amount: 5000 })
  budgetRepository.create({ accountId: foodId, yearMonth: '2026-06', amount: 28000 })
  budgetRepository.create({ accountId: transportId, yearMonth: '2026-06', amount: 7000 })
})

afterEach(cleanup)

async function openSettings(options: { onOpenComparison?: (month: string) => void; initialMonth?: string; today?: string } = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <BudgetSettingsScreen
        repositories={repositories}
        today={options.today ?? '2026-07-20'}
        initialMonth={options.initialMonth}
        onOpenComparison={options.onOpenComparison ?? (() => {})}
      />
    </I18nextProvider>,
  )
  await screen.findByRole('region', { name: '科目別の予算' })
}

const table = () => screen.getByRole('region', { name: '科目別の予算' })
const rowOf = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement
const monthTrigger = () => screen.getByRole('button', { name: /^対象の月:/ })

describe('BudgetSettingsScreen(表示)', () => {
  it('最初は今日の月を開き、その月の予算を入力欄に出す', async () => {
    await openSettings()
    expect(monthTrigger()).toHaveTextContent('2026年7月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('25000')
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveValue('')
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveAttribute('placeholder', '未設定')
  })

  it('URLなどで月(initialMonth)を渡すと、その月を開く', async () => {
    await openSettings({ initialMonth: '2026-06' })
    expect(monthTrigger()).toHaveTextContent('2026年6月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('28000')
  })

  it('費用の科目をグループで階層表示し、グループの行は配下の予算の合計を出す(入力欄は科目の行だけ)', async () => {
    await openSettings()
    const group = rowOf('生活')
    expect(within(group).getByText('30,000')).toBeInTheDocument()
    expect(within(group).queryByRole('textbox')).toBeNull()
  })

  it('前月の予算と前月の実績を、科目・グループの行に出す', async () => {
    await openSettings()
    const food = rowOf('食費')
    expect(within(food).getByText('28,000')).toBeInTheDocument()
    expect(within(food).getByText('20,000')).toBeInTheDocument()
    const group = rowOf('生活')
    expect(within(group).getByText('28,000')).toBeInTheDocument()
    expect(within(group).getByText('20,000')).toBeInTheDocument()
  })

  it('前月に予算も実績も無い科目は「-」と0を出し、予算の合計の行を最後に出す', async () => {
    await openSettings()
    expect(within(rowOf('日用品')).getByText('-')).toBeInTheDocument()
    const total = rowOf('合計')
    // 今月の予算 25,000 + 5,000 = 30,000、前月の予算 28,000 + 7,000 = 35,000、前月の実績 20,000 + 6,500 = 26,500
    expect(within(total).getByText('30,000')).toBeInTheDocument()
    expect(within(total).getByText('35,000')).toBeInTheDocument()
    expect(within(total).getByText('26,500')).toBeInTheDocument()
    const rows = within(table()).getAllByRole('row')
    expect(rows[rows.length - 1]).toBe(total)
  })

  it('科目の行は三角印と同じ幅の空きを入れ、グループの行と見分けられる', async () => {
    await openSettings()
    expect(rowOf('生活')).toHaveClass('analysis__row--group')
    expect(rowOf('食費')).not.toHaveClass('analysis__row--group')
    expect(rowOf('食費').querySelector('.analysis__toggle-spacer')).not.toBeNull()
  })

  it('グループの▾を押すと配下の科目を畳み、もう一度押すと開く', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '生活を開閉' }))
    expect(within(table()).queryByText('食費')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '生活を開閉' }))
    expect(within(table()).getByText('食費')).toBeInTheDocument()
  })
})

describe('BudgetSettingsScreen(月の移動)', () => {
  it('◀で前の月、▶で次の月へ動き、表の予算も入れ替わる', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(monthTrigger()).toHaveTextContent('2026年6月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('28000')
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(monthTrigger()).toHaveTextContent('2026年7月')
  })

  it('今日の月より先の月へも進める(先の月の予算を前もって入れられる)', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(monthTrigger()).toHaveTextContent('2026年8月')
    expect(screen.getByRole('button', { name: '次へ' })).toBeEnabled()
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('')
  })

  it('12月から▶を押すと、翌年の1月へ進む(年をまたぐ)', async () => {
    await openSettings({ initialMonth: '2026-12' })
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(monthTrigger()).toHaveTextContent('2027年1月')
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(monthTrigger()).toHaveTextContent('2026年12月')
  })

  it('「今月」で今日の月へ戻る', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    fireEvent.click(screen.getByRole('button', { name: '今月' }))
    expect(monthTrigger()).toHaveTextContent('2026年7月')
  })

  it('先の月に入れた予算は、その月に保存される', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: '31000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-08')?.amount).toBe(31000))
  })

  it('「この月の予実比較へ」で、表示中の月を渡して予実比較へ移る', async () => {
    const onOpenComparison = vi.fn()
    await openSettings({ onOpenComparison })
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    fireEvent.click(screen.getByRole('button', { name: /この月の予実比較へ/ }))
    expect(onOpenComparison).toHaveBeenCalledWith('2026-06')
  })
})

describe('BudgetSettingsScreen(予算の入力)', () => {
  it('金額を入力すると、予算を作成して保存する', async () => {
    await openSettings()
    const input = within(rowOf('交通費')).getByLabelText('交通費の予算')
    fireEvent.change(input, { target: { value: '6000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(6000))
    // 合計の行にも反映される(30,000 + 6,000)
    expect(await within(rowOf('合計')).findByText('36,000')).toBeInTheDocument()
  })

  it('予算のある科目の金額を変えると、その予算を更新する', async () => {
    await openSettings()
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: '40000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(40000))
  })

  it('入力を空にすると、その月のその科目の予算を削除する', async () => {
    await openSettings()
    const input = within(rowOf('日用品')).getByLabelText('日用品の予算')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-07')).toBeNull())
  })

  it('数字として読めない入力は保存せず、理由を表示し、入力は戻さず直せるようにする', async () => {
    await openSettings()
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(25000)
    expect(await screen.findByText('予算は0以上の整数で入力してください')).toBeInTheDocument()
    expect(input).toHaveValue('abc')
  })

  it('負の数も保存せず、理由を表示する', async () => {
    await openSettings()
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: '-5' } })
    fireEvent.blur(input)
    expect(await screen.findByText('予算は0以上の整数で入力してください')).toBeInTheDocument()
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(25000)
  })

  it('桁区切りのカンマや全角数字は、数字に直して保存する', async () => {
    await openSettings()
    const input = within(rowOf('交通費')).getByLabelText('交通費の予算')
    fireEvent.change(input, { target: { value: '１,２００' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(1200))
  })

  it('不正な入力のあとに正しい金額を入れて保存すると、エラーの表示を消す', async () => {
    await openSettings()
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    await screen.findByText('予算は0以上の整数で入力してください')
    fireEvent.change(input, { target: { value: '26000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(screen.queryByText('予算は0以上の整数で入力してください')).toBeNull())
  })

  it('保存したあとも、選んでいる月は変わらない', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    const input = within(rowOf('食費')).getByLabelText('食費の予算')
    fireEvent.change(input, { target: { value: '29000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-06')?.amount).toBe(29000))
    expect(monthTrigger()).toHaveTextContent('2026年6月')
  })
})

describe('BudgetSettingsScreen(先月の内容をコピー)', () => {
  it('先月の予算のうち、対象月にまだ無い科目だけをコピーし、すでにある予算は上書きしない', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '先月の内容をコピー' }))
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(7000))
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(25000)
    expect(screen.getByText('1件をコピーしました(設定済みの1件はそのままです)')).toBeInTheDocument()
  })

  it('連打しても、2回目は実行せず、エラーを出さずにコピーの結果を表示する', async () => {
    await openSettings()
    const button = screen.getByRole('button', { name: '先月の内容をコピー' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByText('1件をコピーしました(設定済みの1件はそのままです)')).toBeInTheDocument()
    expect(screen.queryByText('予算を保存できませんでした')).toBeNull()
  })

  it('先月の予算がないときは、その旨を表示して何も作らない', async () => {
    for (const b of budgetRepository.findByYearMonth('2026-06')) budgetRepository.delete(b.id)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '先月の内容をコピー' }))
    expect(await screen.findByText('先月の予算がありません')).toBeInTheDocument()
    expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')).toBeNull()
  })

  it('別の月を開いているときは、その月の前の月からコピーする', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    fireEvent.click(screen.getByRole('button', { name: '先月の内容をコピー' }))
    // 8月の先月(7月)の予算(食費25,000・日用品5,000)が、8月に作られる
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-08')?.amount).toBe(25000))
    expect(budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-08')?.amount).toBe(5000)
  })
})
