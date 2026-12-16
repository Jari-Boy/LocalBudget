// @vitest-environment jsdom
/**
 * 分析画面の「グラフ分析」タブ(ChartsTab、計画Issue #155)のコンポーネントテスト。
 * 承認済みモックアップの構成(主要な数字、月次の収益と費用、純資産の推移、費用の内訳、
 * 費用の推移、月次の推移の表)に沿って次を検証する。
 * - 主要な数字(収益・費用・収支・貯蓄率・期末の純資産)と、比較があるときの前月比・前年同月比(期間を指定したときは前期比・前年同期比)
 * - 期間が12か月未満でも、推移のグラフは直近12か月を出す
 * - グラフにカーソルを合わせると、対象の仕訳行を金額順に上位5行出し、クリックで全行をダイアログに出す。
 *   ダイアログの行の合計は、グラフの金額と一致する
 * - 費用の内訳は、グループの行を押すとその場で下に開き、切り口(科目・取引先・プロジェクト・精算バッチ)を切り替えられる(計画Issue #339)
 * - 内訳の行を押すと、仕訳一覧へは移動せず、仕訳の詳細のダイアログを出す(計画Issue #339)
 * - グラフと同じ数値を、月次の表でも確認できる
 * - 費用の内訳と月次の推移の表は、グループの行(表は合計の行も)を右クリックして、マスタと同じ「すべて展開・折りたたむ」ができる(計画Issue #339)
 * - 費用の内訳と、月ごとの点(月次の収益と費用・純資産の推移・費用の推移)の内訳のダイアログは、比較が有効なら「当期｜比較期」の切替を出す(計画Issue #409)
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
import { AnalysisScreen } from './AnalysisScreen'
import type { AnalysisRepositories } from './analysisData'
import type { EntryEditRepositories } from '../common/entry-edit/EntryEditHost'

let repositories: AnalysisRepositories
let foodId: number

beforeEach(async () => {
  const db = await createTestDatabase()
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
  const living = accountGroupRepository.create({ name: '生活', category: 'expense' })
  const cash = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  const equity = accountRepository.create({ category: 'equity', name: '初期残高', isReconcilable: null, isSystemManaged: true }).id
  const salary = accountRepository.create({ category: 'revenue', name: '給与', isReconcilable: null }).id
  foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null, accountGroupId: living.id }).id
  const supplies = accountRepository.create({ category: 'expense', name: '日用品', isReconcilable: null, accountGroupId: living.id }).id
  const insurance = accountRepository.create({ category: 'expense', name: '社会保険料', isReconcilable: null }).id

  const entry = (entryDate: string, memo: string, lines: [number, 'debit' | 'credit', number][]) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate,
      memo,
      lines: lines.map(([accountId, side, amount]) => ({ accountId, side, amount, householdMemberId: memberId })),
    })
  entry('2026-05-01', '初期残高', [[cash, 'debit', 100000], [equity, 'credit', 100000]])
  entry('2026-06-10', '食費(前月)', [[foodId, 'debit', 4000], [cash, 'credit', 4000]])
  entry('2026-07-05', '給料', [[cash, 'debit', 250000], [salary, 'credit', 250000]])
  entry('2026-07-10', 'スーパー', [[foodId, 'debit', 6000], [cash, 'credit', 6000]])
  entry('2026-07-11', 'コンビニ', [[foodId, 'debit', 700], [cash, 'credit', 700]])
  entry('2026-07-12', '洗剤', [[supplies, 'debit', 800], [cash, 'credit', 800]])
  entry('2026-07-13', '国民年金', [[insurance, 'debit', 1000], [cash, 'credit', 1000]])
  entry('2026-07-14', 'ティッシュ', [[supplies, 'debit', 300], [cash, 'credit', 300]])
  entry('2026-07-15', '文具', [[supplies, 'debit', 200], [cash, 'credit', 200]])
  entry('2026-07-16', 'シャンプー', [[supplies, 'debit', 100], [cash, 'credit', 100]])
})

afterEach(cleanup)

/** 仕訳の編集に使うRepository(テストでは同じ実体が、読み取りも編集も兼ねる) */
const entryEditOf = () => repositories as unknown as EntryEditRepositories

async function openCharts(options: { withEdit?: boolean; onOpenJournalEntry?: (entryId: number) => void } = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <AnalysisScreen repositories={repositories} today="2026-07-20" entryEdit={options.withEdit ? entryEditOf() : undefined} onOpenJournalEntry={options.onOpenJournalEntry} />
    </I18nextProvider>,
  )
  fireEvent.click(await screen.findByRole('tab', { name: 'グラフ分析' }))
}

const kpi = (label: string) => screen.getByText(label, { selector: '.analysis__kpi-label' }).closest('.analysis__kpi') as HTMLElement
const chart = (name: string) => screen.getByRole('region', { name })

describe('ChartsTab(主要な数字と要約)', () => {
  it('主要な数字として、収益・費用・収支・貯蓄率・期末の純資産を出す', async () => {
    await openCharts()
    expect(within(kpi('収益')).getByText('250,000')).toBeInTheDocument()
    expect(within(kpi('費用')).getByText('9,100')).toBeInTheDocument()
    expect(within(kpi('収支')).getByText('+240,900')).toBeInTheDocument()
    expect(within(kpi('貯蓄率')).getByText('96%')).toBeInTheDocument()
    expect(within(kpi('純資産(期末)')).getByText('336,900')).toBeInTheDocument()
  })

  it('要約の一文は出さない(同じ内容は主要な数字と費用の内訳で分かる)', async () => {
    await openCharts()
    expect(screen.queryByText(/費用で最も大きいのは/)).toBeNull()
  })

  it('比較「前月」を選ぶと、主要な数字に前月比を出す', async () => {
    await openCharts()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousPeriod' } })
    expect(within(kpi('収益')).getByText('前月比 +250,000')).toBeInTheDocument()
  })
})

describe('ChartsTab(グラフ)', () => {
  it('月次の収益と費用・純資産の推移・費用の内訳・費用の推移の4つを出す', async () => {
    await openCharts()
    for (const name of ['月次の収益と費用', '純資産の推移', '費用の内訳', '費用の推移']) {
      expect(chart(name)).toBeInTheDocument()
    }
  })

  it('期間が1か月でも、推移のグラフは直近12か月を出す', async () => {
    await openCharts()
    const hits = within(chart('月次の収益と費用')).getAllByRole('button')
    expect(hits).toHaveLength(12)
  })

  it('グラフにカーソルを合わせると、費用の仕訳行を金額順に上位5行出す', async () => {
    await openCharts()
    const flow = chart('月次の収益と費用')
    fireEvent.mouseEnter(within(flow).getByRole('button', { name: /^7月/ }))
    const tip = within(flow).getByRole('tooltip')
    const memos = within(tip).getAllByTestId('analysis-line-memo').map((n) => n.textContent)
    expect(memos).toContain('給料')
    expect(memos).toContain('スーパー')
    // 費用の行は6行あるので、上位5行(金額順)だけが出て、最も小さい行は出ない
    expect(memos).not.toContain('シャンプー')
    expect(within(tip).getByText(/ほか2行/)).toBeInTheDocument()
  })

  /** グラフの月を押して、内訳のダイアログを開く */
  const openMonth = (chartName: string, month: RegExp, dialogName: string) => {
    fireEvent.click(within(chart(chartName)).getByRole('button', { name: month }))
    return screen.getByRole('dialog', { name: dialogName })
  }

  it('クリックすると全行をダイアログに出し、費用の行の合計がグラフの金額と一致する', async () => {
    await openCharts()
    const dialog = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    expect(within(dialog).getByText('費用 9,100(7行)')).toBeInTheDocument()
    expect(within(dialog).getByText('収益 250,000(1行)')).toBeInTheDocument()
    expect(within(dialog).getByText('シャンプー')).toBeInTheDocument()
  })

  it('ダイアログの行を押すと、仕訳一覧へは移動せず、仕訳の詳細のダイアログを重ねて出す', async () => {
    await openCharts()
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    const detail = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(within(detail).getByText('2026/07/10')).toBeInTheDocument()
    expect(within(detail).getByText('スーパー')).toBeInTheDocument()
    // 借方(左の5列)に食費、貸方(右の5列)に現金
    const cells = within(within(detail).getAllByRole('row')[2]).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent('食費')
    expect(cells[5]).toHaveTextContent('現金')
  })

  it('仕訳の詳細の「この仕訳を編集」を押すと、画面は変えずに、詳細を閉じて仕訳の編集ダイアログを開く(計画Issue #382)', async () => {
    await openCharts({ withEdit: true })
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    fireEvent.click(screen.getByRole('button', { name: 'この仕訳を編集' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('スーパー')).toBeInTheDocument()
    // 内訳のダイアログと、開いていたタブはそのまま
    expect(screen.getByRole('dialog', { name: '2026年7月の内訳' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'グラフ分析' })).toHaveAttribute('aria-selected', 'true')
  })

  it('編集ダイアログで保存すると、仕訳が更新され、期間・タブ・開いた内訳はそのままで、内訳に新しい摘要が出る(計画Issue #382)', async () => {
    await openCharts({ withEdit: true })
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    fireEvent.click(screen.getByRole('button', { name: 'この仕訳を編集' }))
    fireEvent.change(screen.getByDisplayValue('スーパー'), { target: { value: '八百屋' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).toBeNull())
    expect((await repositories.journalEntryRepository.findAll()).some((e) => e.memo === '八百屋')).toBe(true)
    const reopened = screen.getByRole('dialog', { name: '2026年7月の内訳' })
    expect(await within(reopened).findByText('八百屋')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'グラフ分析' })).toHaveAttribute('aria-selected', 'true')
  })

  it('仕訳の詳細の「この仕訳に移動」を押すと、その仕訳のidで移動先を呼ぶ。渡さないときはボタンを出さない(計画Issue #391)', async () => {
    const onOpenJournalEntry = vi.fn()
    await openCharts({ onOpenJournalEntry })
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳に移動' }))
    expect(onOpenJournalEntry).toHaveBeenCalledTimes(1)
    expect(onOpenJournalEntry).toHaveBeenCalledWith(expect.any(Number))
    cleanup()

    await openCharts()
    const again = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(again).getByRole('button', { name: /スーパー/ }))
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).toBeNull()
  })

  it('編集用のRepositoryを渡さないときは、「この仕訳を編集」ボタンを出さない', async () => {
    await openCharts()
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    expect(screen.queryByRole('button', { name: 'この仕訳を編集' })).toBeNull()
  })

  it('仕訳の詳細を閉じると、内訳のダイアログに戻る(Escapeは一番上だけを閉じる)', async () => {
    await openCharts()
    const list = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    fireEvent.click(within(list).getByRole('button', { name: /スーパー/ }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '2026年7月の内訳' })).toBeInTheDocument()
  })

  it('純資産の推移は、純資産の増減の内訳(収益・費用に加えて初期残高の仕訳)をダイアログに出せる', async () => {
    await openCharts()
    const dialog = openMonth('純資産の推移', /^5月/, '2026年5月の内訳')
    expect(within(dialog).getByText('初期残高', { selector: '[data-testid="entry-row-memo"]' })).toBeInTheDocument()
  })

  const breakdownNames = (breakdown: HTMLElement) =>
    within(breakdown).getAllByTestId('analysis-breakdown-name').map((n) => n.textContent)

  it('費用の内訳は、最初はグループを閉じたまま、金額の大きい順に並べ、全体に対する割合を出す', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    expect(breakdownNames(breakdown)).toEqual(['生活', '社会保険料'])
    // 生活(食費6,700+日用品1,400=8,100)は費用合計9,100の89%
    expect(within(breakdown).getByText('89%')).toBeInTheDocument()
    expect(within(breakdown).getByText('11%')).toBeInTheDocument()
  })

  it('グループの行を押すと、その場で下に子が開き、もう一度押すと閉じる(開いても棒と割合は全体が基準)', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    const group = within(breakdown).getByRole('button', { name: /^生活/ })
    expect(group).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(group)
    expect(group).toHaveAttribute('aria-expanded', 'true')
    expect(breakdownNames(breakdown)).toEqual(['生活', '食費', '日用品', '社会保険料'])
    // 食費は6,700で、費用合計9,100の74%
    expect(within(breakdown).getByText('74%')).toBeInTheDocument()
    fireEvent.click(group)
    expect(breakdownNames(breakdown)).toEqual(['生活', '社会保険料'])
  })

  it('費用の内訳の末端の行にカーソルを合わせると、その科目の仕訳行を出し、押すと全行をダイアログに出し、行から仕訳の詳細を開く', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^生活/ }))
    fireEvent.mouseEnter(within(breakdown).getByRole('button', { name: /^食費/ }))
    expect(within(breakdown).getByRole('tooltip')).toHaveTextContent('スーパー')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^食費/ }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })
    // 科目名と行数はタイトルにあるので、合計は表の下の合計行に出す(計画Issue #409)
    expect(within(dialog).getByRole('row', { name: '合計 6,700' })).toBeInTheDocument()
    expect(within(dialog).queryByText(/食費 6,700/)).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /コンビニ/ }))
    expect(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByText('2026/07/11')).toBeInTheDocument()
  })

  it('月ごとの点の内訳も、比較が有効なら「当期｜比較期」の切替を出し、押すと比較月(前月)の仕訳行に替わる(計画Issue #409)', async () => {
    await openCharts()
    const dialog = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    const group = within(dialog).getByRole('group', { name: '表示する期間' })
    expect(within(group).getByRole('button', { name: '2026年7月' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(group).getByRole('button', { name: '2026年6月' }))
    const compare = screen.getByRole('dialog', { name: '2026年6月の内訳' })
    expect(within(compare).getByText('食費(前月)')).toBeInTheDocument()
    expect(within(compare).queryByText('シャンプー')).toBeNull()
  })

  it('月ごとの点の内訳は、区画(収益・費用)ごとの表の下に小計の行を出す(計画Issue #409)', async () => {
    await openCharts()
    const dialog = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    expect(within(dialog).getByRole('row', { name: '小計 250,000' })).toBeInTheDocument()
    expect(within(dialog).getByRole('row', { name: '小計 9,100' })).toBeInTheDocument()
  })

  it('純資産の推移と費用の推移の点の内訳にも、同じ切替を出す(計画Issue #409)', async () => {
    await openCharts()
    for (const chartName of ['純資産の推移', '費用の推移']) {
      const dialog = openMonth(chartName, /^7月/, '2026年7月の内訳')
      expect(within(dialog).getByRole('group', { name: '表示する期間' })).toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole('button', { name: '2026年6月' }))
      expect(screen.getByRole('dialog', { name: '2026年6月の内訳' })).toBeInTheDocument()
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    }
  })

  it('比較を「前年同月」にすると、点の内訳の比較月は前年の同じ月になる(計画Issue #409)', async () => {
    await openCharts()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousYear' } })
    const dialog = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    expect(within(within(dialog).getByRole('group', { name: '表示する期間' })).getByRole('button', { name: '2025年7月' })).toBeInTheDocument()
  })

  it('比較が「なし」のときは、点の内訳に切替を出さない(計画Issue #409)', async () => {
    await openCharts()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
    const dialog = openMonth('月次の収益と費用', /^7月/, '2026年7月の内訳')
    expect(within(dialog).queryByRole('group', { name: '表示する期間' })).toBeNull()
  })

  it('費用の内訳のダイアログも、比較が有効なら「当期｜比較期」の切替を出し、押すと比較期(前月)の仕訳行に替わる(計画Issue #409)', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^生活/ }))
    fireEvent.click(within(breakdown).getByRole('button', { name: /^食費/ }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })
    fireEvent.click(within(within(dialog).getByRole('group', { name: '表示する期間' })).getByRole('button', { name: '2026年6月' }))
    const compare = screen.getByRole('dialog', { name: '2026年6月 食費(1行)' })
    expect(within(compare).getByText('食費(前月)')).toBeInTheDocument()
  })

  it('費用の内訳のダイアログは、比較が「なし」のときは切替を出さない(計画Issue #409)', async () => {
    await openCharts()
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^生活/ }))
    fireEvent.click(within(breakdown).getByRole('button', { name: /^食費/ }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })
    expect(within(dialog).queryByRole('group', { name: '表示する期間' })).toBeNull()
  })

  it('費用の内訳の切り口を、科目・取引先・プロジェクト・精算バッチに切り替えられる(最初は科目)', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    const dimensions = within(within(breakdown).getByRole('group', { name: '切り口' })).getAllByRole('button')
    expect(dimensions.map((b) => b.textContent)).toEqual(['科目', '取引先', 'プロジェクト', '精算バッチ'])
    expect(within(breakdown).getByRole('button', { name: '科目' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('切り口を取引先にすると、取引先が付いていない費用は「(取引先なし)」にまとまる', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: '取引先' }))
    expect(within(breakdown).getByRole('button', { name: '取引先' })).toHaveAttribute('aria-pressed', 'true')
    expect(breakdownNames(breakdown)).toEqual(['(取引先なし)'])
    expect(within(breakdown).getByText('100%')).toBeInTheDocument()
  })

  it('切り口を替えると、開いていたグループは閉じた状態に戻る', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^生活/ }))
    fireEvent.click(within(breakdown).getByRole('button', { name: '精算バッチ' }))
    fireEvent.click(within(breakdown).getByRole('button', { name: '科目' }))
    expect(breakdownNames(breakdown)).toEqual(['生活', '社会保険料'])
  })
})

describe('ChartsTab(費用の推移の切り口)', () => {
  const trend = () => chart('費用の推移')

  it('最初は科目の切り口で、最上位のグループと科目を金額の大きい順に積み上げる', async () => {
    await openCharts()
    expect(within(trend()).getByRole('button', { name: '科目' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(trend()).getByRole('button', { name: '7月: 生活 8,100、社会保険料 1,000' })).toBeInTheDocument()
  })

  it('切り口を取引先にすると、取引先ごと(付いていない費用は「(取引先なし)」)の積み上げになる', async () => {
    await openCharts()
    fireEvent.click(within(trend()).getByRole('button', { name: '取引先' }))
    expect(within(trend()).getByRole('button', { name: '7月: (取引先なし) 9,100' })).toBeInTheDocument()
  })

  it('月を押すと、系列ごとの仕訳行をダイアログに出す', async () => {
    await openCharts()
    fireEvent.click(within(trend()).getByRole('button', { name: /^7月/ }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月の内訳' })
    expect(within(dialog).getByText('生活 8,100(6行)')).toBeInTheDocument()
    expect(within(dialog).getByText('社会保険料 1,000(1行)')).toBeInTheDocument()
  })
})

describe('ChartsTab(月次の推移の表)', () => {
  const table = () => screen.getByRole('region', { name: '月次の推移' })
  /** 2段のヘッダー(上が年、下が月)から、表の列の並びを「2026年7月」の形で組み立てる(先頭は項目の列) */
  const columnLabels = () => {
    const [yearRow, monthRow] = Array.from(table().querySelectorAll('thead tr'))
    const [item, ...rest] = Array.from(yearRow.children) as HTMLTableCellElement[]
    const years = rest.filter((th) => th.rowSpan === 1)
    const trailing = rest.filter((th) => th.rowSpan === 2)
    const yearOfColumn = years.flatMap((th) => Array<string>(th.colSpan).fill(th.textContent ?? ''))
    const months = Array.from(monthRow.children).map((th, i) => `${yearOfColumn[i]}${th.textContent}`)
    return [item.textContent, ...months, ...trailing.map((th) => th.textContent)]
  }
  const monthIndex = (name: string) => columnLabels().indexOf(name)
  const cellOf = (rowName: string | RegExp, month: string) => {
    const row = within(table()).getByRole('rowheader', { name: rowName }).closest('tr') as HTMLElement
    return row.children[monthIndex(month)].textContent
  }
  const itemNames = () => within(table()).queryAllByTestId('analysis-monthly-name').map((n) => n.textContent)
  const pickCategory = (name: string) =>
    fireEvent.click(within(within(table()).getByRole('group', { name: '科目の区分' })).getByRole('button', { name }))

  it('ヘッダーは2段で、上の段に年(その年の月の列にまたがる)、下の段に月を出す', async () => {
    await openCharts()
    const [yearRow, monthRow] = Array.from(table().querySelectorAll('thead tr'))
    const cells = Array.from(yearRow.children) as HTMLTableCellElement[]
    expect(cells.map((th) => th.textContent)).toEqual(['項目', '2025年', '2026年', '合計', '平均'])
    // 表は2025年8月〜2026年7月
    expect(cells.map((th) => [th.colSpan, th.rowSpan])).toEqual([[1, 2], [5, 1], [7, 1], [1, 2], [1, 2]])
    expect(Array.from(monthRow.children).map((th) => th.textContent)).toEqual([
      '8月', '9月', '10月', '11月', '12月', '1月', '2月', '3月', '4月', '5月', '6月', '7月',
    ])
  })

  it('開閉の操作なしで常に表を出す', async () => {
    await openCharts()
    expect(within(table()).getByRole('table')).toBeInTheDocument()
    expect(table().querySelector('details')).toBeNull()
  })

  it('最初は費用の区分で、行が項目、列が月。区分の合計と内訳を出し、ほかの区分の行は出さない', async () => {
    await openCharts()
    expect(cellOf('費用合計', '2026年7月')).toBe('9,100')
    expect(cellOf('費用合計', '2026年6月')).toBe('4,000')
    expect(itemNames()).toEqual(['生活', '社会保険料'])
    for (const name of ['収益', '収支', '純資産']) {
      expect(within(table()).queryByRole('rowheader', { name })).toBeNull()
    }
  })

  it('科目の区分を、費用・収益・資産・負債・資本の順に切り替えられる', async () => {
    await openCharts()
    const buttons = within(within(table()).getByRole('group', { name: '科目の区分' })).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['費用', '収益', '資産', '負債', '資本'])
    pickCategory('収益')
    expect(cellOf('収益合計', '2026年7月')).toBe('250,000')
    expect(itemNames()).toEqual(['給与'])
  })

  it('資産は月末の残高を出す', async () => {
    await openCharts()
    pickCategory('資産')
    // 初期残高100,000 − 6月の食費4,000 = 96,000。7月は給料を受け取り費用9,100を払う
    expect(cellOf('資産合計', '2026年6月')).toBe('96,000')
    expect(cellOf('資産合計', '2026年7月')).toBe('336,900')
  })

  it('資本は、資本の科目と損益の累計を出し、合計は月末の純資産になる', async () => {
    await openCharts()
    pickCategory('資本')
    expect(cellOf('純資産合計', '2026年7月')).toBe('336,900')
    expect(cellOf(/初期残高$/, '2026年7月')).toBe('100,000')
    expect(cellOf('損益の累計', '2026年7月')).toBe('236,900')
  })

  it('右端に、表の月の合計と平均の列を出す(平均は表の月数で割って円未満を四捨五入)', async () => {
    await openCharts()
    expect(columnLabels().slice(-2)).toEqual(['合計', '平均'])
    // 表は直近12か月。費用は6月4,000+7月9,100
    expect(cellOf('費用合計', '合計')).toBe('13,100')
    expect(cellOf('費用合計', '平均')).toBe('1,092')
    expect(cellOf(/社会保険料$/, '合計')).toBe('1,000')
    expect(cellOf(/社会保険料$/, '平均')).toBe('83')
  })

  it('月末の残高の区分(資産・負債・資本)は、残高を足し合わせないので合計は「—」にし、平均は出す', async () => {
    await openCharts()
    pickCategory('資産')
    expect(cellOf('資産合計', '合計')).toBe('—')
    // (5月100,000+6月96,000+7月336,900)÷12
    expect(cellOf('資産合計', '平均')).toBe('44,408')
    pickCategory('資本')
    expect(cellOf('損益の累計', '合計')).toBe('—')
  })

  /** セルを押す(行の名前と列の名前で指定する) */
  const clickCell = (rowName: string | RegExp, column: string) => {
    const row = within(table()).getByRole('rowheader', { name: rowName }).closest('tr') as HTMLElement
    fireEvent.click(within(row.children[monthIndex(column)] as HTMLElement).getByRole('button'))
  }

  it('月のセルを押すと、その行・その月の仕訳一覧をダイアログに出し、行から仕訳の詳細を開く', async () => {
    await openCharts()
    clickCell(/生活$/, '2026年6月')
    const dialog = screen.getByRole('dialog', { name: '2026年6月 生活(1行)' })
    fireEvent.click(within(dialog).getByRole('button', { name: /食費\(前月\)/ }))
    expect(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByText('2026/06/10')).toBeInTheDocument()
  })

  it('合計の行の月のセルは、その区分の仕訳をすべて出す', async () => {
    await openCharts()
    clickCell('費用合計', '2026年7月')
    const dialog = screen.getByRole('dialog', { name: '2026年7月 費用合計(7行)' })
    expect(within(dialog).getByText('費用合計 9,100(7行)')).toBeInTheDocument()
  })

  it('合計の列のセルは、表の期間全体の仕訳を出す', async () => {
    await openCharts()
    clickCell(/社会保険料$/, '合計')
    expect(screen.getByRole('dialog', { name: '2025年8月〜2026年7月 社会保険料(1行)' })).toBeInTheDocument()
  })

  it('平均の列と、残高の区分の合計(「—」)のセルは押せない', async () => {
    await openCharts()
    const cellAt = (rowName: string, column: string) => {
      const row = within(table()).getByRole('rowheader', { name: rowName }).closest('tr') as HTMLElement
      return row.children[monthIndex(column)] as HTMLElement
    }
    expect(within(cellAt('費用合計', '平均')).queryByRole('button')).toBeNull()
    pickCategory('資産')
    expect(within(cellAt('資産合計', '合計')).queryByRole('button')).toBeNull()
  })

  it('残高の区分のセルは、その月の増減の仕訳を出す(動きが無い月は、仕訳が無いと表示する)', async () => {
    await openCharts()
    pickCategory('資産')
    clickCell('資産合計', '2026年6月')
    expect(screen.getByRole('dialog', { name: '2026年6月 資産合計の増減(1行)' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    clickCell('資産合計', '2025年8月')
    const empty = screen.getByRole('dialog', { name: '2025年8月 資産合計の増減(0行)' })
    expect(within(empty).getByText('該当する仕訳はありません')).toBeInTheDocument()
  })

  it('損益の累計のセルは、その月の収益と費用の仕訳を、純資産への影響額で出す', async () => {
    await openCharts()
    pickCategory('資本')
    clickCell('損益の累計', '2026年7月')
    const dialog = screen.getByRole('dialog', { name: '2026年7月 損益の累計の増減(8行)' })
    expect(within(dialog).getByText('損益の累計 +240,900(8行)')).toBeInTheDocument()
  })

  it('グループを開くと、その場で配下の科目の月ごとの金額が出る', async () => {
    await openCharts()
    fireEvent.click(within(table()).getByRole('button', { name: '生活を開閉' }))
    expect(itemNames()).toEqual(['生活', '食費', '日用品', '社会保険料'])
    expect(cellOf(/食費$/, '2026年7月')).toBe('6,700')
    expect(cellOf(/食費$/, '2026年6月')).toBe('4,000')
  })

  it('切り口を科目以外にすると、科目の区分の切り替えは出さず、費用を出す', async () => {
    await openCharts()
    fireEvent.click(within(table()).getByRole('button', { name: '精算バッチ' }))
    expect(within(table()).queryByRole('group', { name: '科目の区分' })).toBeNull()
    expect(itemNames()).toEqual(['(精算バッチなし)'])
    expect(cellOf('費用合計', '2026年7月')).toBe('9,100')
  })
})

describe('ChartsTab(右クリックの展開・折りたたみ、計画Issue #339)', () => {
  const menuItems = () => screen.getAllByRole('menuitem').map((i) => i.textContent)
  const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))
  const breakdownNames = (breakdown: HTMLElement) =>
    within(breakdown).getAllByTestId('analysis-breakdown-name').map((n) => n.textContent)
  const monthlyNames = (table: HTMLElement) => within(table).getAllByTestId('analysis-monthly-name').map((n) => n.textContent)

  it('費用の内訳のグループの行を右クリックすると、そのグループと全体の展開・折りたたみのメニューが出て、選ぶと開閉する', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.contextMenu(within(breakdown).getByRole('button', { name: /^生活/ }))
    expect(screen.getByRole('menu', { name: '生活の展開・折りたたみ' })).toBeInTheDocument()
    expect(menuItems()).toEqual(['すべて展開', 'すべて折りたたむ', 'すべてのグループを展開', 'すべてのグループを折りたたむ'])

    choose('すべて展開')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(breakdownNames(breakdown)).toEqual(['生活', '食費', '日用品', '社会保険料'])

    fireEvent.contextMenu(within(breakdown).getByRole('button', { name: /^生活/ }))
    choose('すべてのグループを折りたたむ')
    expect(breakdownNames(breakdown)).toEqual(['生活', '社会保険料'])
  })

  it('費用の内訳の末端の行の右クリックは、ブラウザの標準のメニューのままにする', async () => {
    await openCharts()
    const breakdown = chart('費用の内訳')
    fireEvent.click(within(breakdown).getByRole('button', { name: /^生活/ }))
    expect(fireEvent.contextMenu(within(breakdown).getByRole('button', { name: /^食費/ }))).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('費用の内訳のグループの行では、Shift+F10でもメニューを開ける', async () => {
    await openCharts()
    fireEvent.keyDown(within(chart('費用の内訳')).getByRole('button', { name: /^生活/ }), { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu', { name: '生活の展開・折りたたみ' })).toBeInTheDocument()
  })

  it('月次の推移の表は、グループの行を右クリックして開閉でき、合計の行では全体の項目だけが出る', async () => {
    await openCharts()
    const table = chart('月次の推移')
    fireEvent.contextMenu(within(table).getByText('生活').closest('tr')!)
    expect(screen.getByRole('menu', { name: '生活の展開・折りたたみ' })).toBeInTheDocument()
    choose('すべて展開')
    expect(monthlyNames(table)).toEqual(['生活', '食費', '日用品', '社会保険料'])

    fireEvent.contextMenu(within(table).getByText('費用合計').closest('tr')!)
    expect(menuItems()).toEqual(['すべてのグループを展開', 'すべてのグループを折りたたむ'])
    choose('すべてのグループを折りたたむ')
    expect(monthlyNames(table)).toEqual(['生活', '社会保険料'])
  })
})
