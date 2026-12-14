// @vitest-environment jsdom
/**
 * 予算領域の「予実比較」タブ(BudgetComparisonTab、計画Issue #339 フェーズC。旧分析画面の予算タブの比較部分)の
 * コンポーネントテスト。予算画面(BudgetScreen)ごと描画して、次を検証する。
 * - 共通の期間バー(単位の月|年と期間の◀▶・選択欄・今月/今年)だけで、比較・世帯メンバー等の絞り込み・日付指定は無い
 * - 最初の期間は今日の月。上限は無く、先の月・年へも進める
 * - 主要な数字(予算・予算のある科目の実績・予算−実績・予算のない費用)と、科目をグループで階層表示した予算・実績・予算−実績・消化
 * - 超過は色だけでなく文字(「✕ 超過」)でも示し、未設定は「未設定」。表は読み取り専用で、入力欄は無い
 * - 年単位は、月ごとに「予算のある科目」の予算と実績を足し合わせ、科目ごとに「予算のある月」を出す
 * - 科目名・グラフの内訳の行から、仕訳行のダイアログ→仕訳の詳細を開く(仕訳一覧へは移動しない)
 * sql.jsのNode実装(createTestDatabase)を使う統合的なレンダリングテスト。外部依存: sql.js のみ。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
import type { EntryEditRepositories } from '../common/entry-edit/EntryEditHost'
import { BudgetScreen } from './BudgetScreen'

let repositories: AnalysisRepositories
let budgetRepository: SqlJsBudgetRepository
let journalEntryRepository: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let foodId: number
let suppliesId: number
let transportId: number

beforeEach(async () => {
  const db = await createTestDatabase()
  runMigrations(db)
  const accountRepository = new SqlJsAccountRepository(db)
  const accountGroupRepository = new SqlJsAccountGroupRepository(db)
  journalEntryRepository = new SqlJsJournalEntryRepository(db)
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
  memberId = householdMemberRepository.create({ name: '自分' }).id
  const otherMemberId = householdMemberRepository.create({ name: '家族' }).id
  const living = accountGroupRepository.create({ name: '生活', category: 'expense' })
  cashId = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null, accountGroupId: living.id }).id
  suppliesId = accountRepository.create({ category: 'expense', name: '日用品', isReconcilable: null, accountGroupId: living.id }).id
  transportId = accountRepository.create({ category: 'expense', name: '交通費', isReconcilable: null }).id

  entry('2026-06-10', '食費(6月)', foodId, 20000)
  entry('2026-07-05', 'スーパー', foodId, 30000)
  entry('2026-07-06', 'コンビニ', foodId, 1)
  entry('2026-07-10', '洗剤', suppliesId, 2000, otherMemberId)
  entry('2026-07-12', '電車', transportId, 5000)

  budgetRepository.create({ accountId: foodId, yearMonth: '2026-07', amount: 25000 })
  budgetRepository.create({ accountId: suppliesId, yearMonth: '2026-07', amount: 5000 })
  budgetRepository.create({ accountId: foodId, yearMonth: '2026-06', amount: 28000 })
  budgetRepository.create({ accountId: transportId, yearMonth: '2026-06', amount: 7000 })
})

function entry(entryDate: string, memo: string, accountId: number, amount: number, member = memberId) {
  return journalEntryRepository.create({
    householdMemberId: member,
    entryDate,
    memo,
    lines: [
      { householdMemberId: memberId, accountId, side: 'debit', amount },
      { householdMemberId: memberId, accountId: cashId, side: 'credit', amount },
    ],
  })
}

afterEach(cleanup)

interface OpenOptions {
  /** 仕訳の編集用のRepositoryを渡す(テストでは同じ実体が、読み取りも編集も兼ねる)。渡さないと「この仕訳を編集」は出ない */
  withEdit?: boolean
  today?: string
  /** 渡すと「この仕訳に移動」が出る(計画Issue #391) */
  onOpenJournalEntry?: (entryId: number) => void
}

async function openComparison(options: OpenOptions = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <BudgetScreen repositories={repositories} today={options.today ?? '2026-07-20'} entryEdit={options.withEdit ? (repositories as unknown as EntryEditRepositories) : undefined} onOpenJournalEntry={options.onOpenJournalEntry} />
    </I18nextProvider>,
  )
  fireEvent.click(await screen.findByRole('tab', { name: '予実比較' }))
  await screen.findByRole('region', { name: '科目別の予算と実績' })
}

const kpi = (label: string) => screen.getByText(label, { selector: '.analysis__kpi-label' }).closest('.analysis__kpi') as HTMLElement
const table = () => screen.getByRole('region', { name: '科目別の予算と実績' })
const rowOf = (name: string) => within(table()).getByRole('button', { name }).closest('tr') as HTMLElement
const periodTrigger = () => screen.getByRole('button', { name: /^期間:/ })

describe('BudgetComparisonTab(条件バー)', () => {
  it('単位(月|年)と期間だけを持ち、比較・世帯メンバー等の絞り込み・期間を指定は置かない', async () => {
    await openComparison()
    expect(screen.getByRole('button', { name: '月' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '年' })).toBeInTheDocument()
    expect(screen.queryByLabelText('比較')).toBeNull()
    for (const label of ['世帯メンバー', 'プロジェクト', '取引先', '精算バッチ']) {
      expect(screen.queryByText(label, { selector: '.analysis__label' })).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /期間を指定/ })).toBeNull()
  })

  it('最初は今日の月を開く', async () => {
    await openComparison()
    expect(periodTrigger()).toHaveTextContent('2026年7月')
  })

  it('最も新しい仕訳より先の月・年へも進める(上限は無い)', async () => {
    await openComparison()
    expect(screen.getByRole('button', { name: '次へ' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(periodTrigger()).toHaveTextContent('2026年8月')
    fireEvent.click(screen.getByRole('button', { name: '年' }))
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(periodTrigger()).toHaveTextContent('2027年')
    expect(screen.getByRole('button', { name: '次へ' })).toBeEnabled()
  })

  it('仕訳が1件も無いときも、今日の月を開く', async () => {
    for (const e of journalEntryRepository.findAll()) journalEntryRepository.delete(e.id)
    await openComparison({ today: '2026-11-15' })
    expect(periodTrigger()).toHaveTextContent('2026年11月')
  })

  it('日付が変わって描き直しても、選んだ期間は最初の月に戻らない', async () => {
    const ui = (today: string) => (
      <I18nextProvider i18n={i18n}>
        <BudgetScreen repositories={repositories} today={today} />
      </I18nextProvider>
    )
    const { rerender } = render(ui('2026-07-20'))
    fireEvent.click(await screen.findByRole('tab', { name: '予実比較' }))
    await screen.findByRole('region', { name: '科目別の予算と実績' })
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    rerender(ui('2026-07-21'))
    // 読み直しが起きる場合は、終わるのを待ってから確かめる
    await act(async () => {})
    expect(periodTrigger()).toHaveTextContent('2026年6月')
  })

  it('今日が別の月なら、その月を開く', async () => {
    await openComparison({ today: '2026-06-15' })
    expect(periodTrigger()).toHaveTextContent('2026年6月')
    expect(within(kpi('予算')).getByText('35,000')).toBeInTheDocument()
  })

  it('◀で前の月へ動き、表の数字も入れ替わる', async () => {
    await openComparison()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(periodTrigger()).toHaveTextContent('2026年6月')
    expect(within(kpi('予算')).getByText('35,000')).toBeInTheDocument()
  })
})

describe('BudgetComparisonTab(月単位の主要な数字と一覧)', () => {
  it('期間の月の予算と実績を、主要な数字(予算・実績・予算−実績・予算のない費用)で出す', async () => {
    await openComparison()
    // 食費(予算25,000・実績30,001)と日用品(予算5,000・実績2,000)に予算があり、交通費(5,000)は予算なし
    expect(within(kpi('予算')).getByText('30,000')).toBeInTheDocument()
    expect(within(kpi('実績(予算のある科目)')).getByText('32,001')).toBeInTheDocument()
    expect(within(kpi('予算−実績')).getByText('△2,001')).toBeInTheDocument()
    expect(within(kpi('予算−実績')).getByText('✕ 予算を超過しています')).toBeInTheDocument()
    expect(within(kpi('予算のない費用')).getByText('5,000')).toBeInTheDocument()
  })

  it('費用の科目をグループで階層表示し、グループの行は配下の合計を出す', async () => {
    await openComparison()
    const group = within(table()).getByText('生活').closest('tr') as HTMLElement
    expect(within(group).getByText('30,000')).toBeInTheDocument()
    expect(within(group).getByText('32,001')).toBeInTheDocument()
    expect(group).toHaveClass('analysis__row--group')
    expect(rowOf('食費')).not.toHaveClass('analysis__row--group')
    expect(rowOf('食費').querySelector('.analysis__toggle-spacer')).not.toBeNull()
  })

  it('予算を超えた科目は「✕ 超過」と文字でも示し、予算内の科目は消化率を出す', async () => {
    await openComparison()
    expect(within(rowOf('食費')).getByText('✕ 超過')).toBeInTheDocument()
    expect(within(rowOf('食費')).getByText('△5,001')).toBeInTheDocument()
    expect(within(rowOf('日用品')).getByText('40%')).toBeInTheDocument()
    expect(within(rowOf('日用品')).getByText('+3,000')).toBeInTheDocument()
  })

  it('予算が未設定の科目は「未設定」と表示する', async () => {
    await openComparison()
    expect(within(rowOf('交通費')).getByText('未設定')).toBeInTheDocument()
  })

  it('「残り」ではなく「予算−実績」と表記する(主要な数字と表の列)', async () => {
    await openComparison()
    expect(within(table()).getByRole('columnheader', { name: '予算−実績' })).toBeInTheDocument()
    expect(within(table()).queryByRole('columnheader', { name: '残り' })).toBeNull()
    expect(screen.queryByText('残り', { selector: '.analysis__kpi-label' })).toBeNull()
  })

  it('表の見出しを、スクロールで画面の上部に固定する複製(floating-table-header)としても持つ(固定していない間は支援技術に出さない)', async () => {
    await openComparison()
    const floating = table().querySelector('.floating-table-header')
    expect(floating).not.toBeNull()
    expect(floating).toHaveAttribute('data-stuck', 'false')
    expect(floating).toHaveAttribute('aria-hidden', 'true')
    expect(floating?.querySelectorAll('th')).toHaveLength(5)
  })

  it('読み取り専用で、予算の入力欄は無い', async () => {
    await openComparison()
    expect(within(table()).queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('group', { name: '予算の一括設定' })).toBeNull()
  })

  it('月単位のときは「予算のある月」の列を出さない', async () => {
    await openComparison()
    expect(within(table()).queryByRole('columnheader', { name: '予算のある月' })).toBeNull()
  })

  it('科目名を押すと、仕訳一覧へは移動せず、その月のその科目の仕訳行をダイアログに出し、行から仕訳の詳細を開く', async () => {
    await openComparison()
    fireEvent.click(within(table()).getByRole('button', { name: '食費' }))
    const lines = screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })
    expect(within(lines).queryByText('食費(6月)')).toBeNull()
    fireEvent.click(within(lines).getByRole('button', { name: /スーパー/ }))
    const detail = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(within(detail).getByText('2026/07/05')).toBeInTheDocument()
    // 編集用のRepositoryを渡していないので、編集ボタンは出ない
    expect(within(detail).queryByRole('button', { name: 'この仕訳を編集' })).toBeNull()
  })

  it('仕訳の詳細の「この仕訳に移動」を押すと、その仕訳のidで移動先を呼ぶ。渡さないときはボタンを出さない(計画Issue #391)', async () => {
    const onOpenJournalEntry = vi.fn()
    await openComparison({ onOpenJournalEntry })
    fireEvent.click(within(table()).getByRole('button', { name: '食費' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })).getByRole('button', { name: /スーパー/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳に移動' }))
    expect(onOpenJournalEntry).toHaveBeenCalledWith(expect.any(Number))
    cleanup()

    await openComparison()
    fireEvent.click(within(table()).getByRole('button', { name: '食費' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })).getByRole('button', { name: /スーパー/ }))
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).toBeNull()
  })

  it('仕訳の詳細の「この仕訳を編集」で、画面は変えずに編集ダイアログを開き、保存すると予実の表と内訳に反映する(計画Issue #382)', async () => {
    await openComparison({ withEdit: true })
    fireEvent.click(within(table()).getByRole('button', { name: '食費' }))
    const lines = screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })
    fireEvent.click(within(lines).getByRole('button', { name: /スーパー/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳を編集' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    fireEvent.change(screen.getByDisplayValue('スーパー'), { target: { value: '八百屋' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).toBeNull())
    // 予実比較のタブと開いていた内訳は保たれ、内訳に新しい摘要が出る
    expect(screen.getByRole('tab', { name: '予実比較' })).toHaveAttribute('aria-selected', 'true')
    expect(await within(screen.getByRole('dialog', { name: '2026年7月 食費(2行)' })).findByText('八百屋')).toBeInTheDocument()
  })
})

describe('BudgetComparisonTab(年単位)', () => {
  const toYear = async () => {
    await openComparison()
    fireEvent.click(screen.getByRole('button', { name: '年' }))
  }

  it('年に切り替えると、その年の月ごとの予算と実績を足し合わせて比べる(予算のある月の分だけ)', async () => {
    await toYear()
    expect(periodTrigger()).toHaveTextContent('2026年')
    // 予算: 食費 28,000(6月)+25,000(7月)+日用品 5,000+交通費 7,000(6月) = 65,000
    expect(within(kpi('予算')).getByText('65,000')).toBeInTheDocument()
    // 実績(予算のある月の分): 食費 20,000+30,001、日用品 2,000、交通費は6月に実績なし(7月は予算なし)= 52,001
    expect(within(kpi('実績(予算のある科目)')).getByText('52,001')).toBeInTheDocument()
    expect(within(kpi('予算−実績')).getByText('+12,999')).toBeInTheDocument()
    // 予算の無い月の実績(交通費の7月 5,000)は、予算のない費用
    expect(within(kpi('予算のない費用')).getByText('5,000')).toBeInTheDocument()
  })

  it('予算の主要な数字の注記に、予算のある月の数を出す', async () => {
    await toYear()
    expect(within(kpi('予算')).getByText('2026年(予算のある月 2/12)')).toBeInTheDocument()
  })

  it('科目ごとに「予算のある月」を出し、グループの行には出さない', async () => {
    await toYear()
    expect(within(table()).getByRole('columnheader', { name: '予算のある月' })).toBeInTheDocument()
    expect(within(rowOf('食費')).getByText('2/12')).toBeInTheDocument()
    expect(within(rowOf('日用品')).getByText('1/12')).toBeInTheDocument()
    expect(within(rowOf('交通費')).getByText('1/12')).toBeInTheDocument()
    const group = within(table()).getByText('生活').closest('tr') as HTMLElement
    expect(within(group).queryByText(/\/12/)).toBeNull()
  })

  it('年の注記で、予算の無い月の実績の扱いを伝える', async () => {
    await toYear()
    expect(screen.getByText(/予算を設定していない月の実績は「予算のない費用」に入ります/)).toBeInTheDocument()
  })

  it('年の期間の科目ダイアログは、予算のある月の仕訳行だけを出す(科目の行の実績と合わせる)', async () => {
    await toYear()
    // 交通費は6月にだけ予算がある。7月の電車(5,000)は予算の無い月なので、実績にも仕訳行にも含めない
    expect(within(rowOf('交通費')).getByText('0')).toBeInTheDocument()
    fireEvent.click(within(table()).getByRole('button', { name: '交通費' }))
    const dialog = screen.getByRole('dialog', { name: '2026年 交通費(0行)' })
    expect(within(dialog).queryByText('電車')).toBeNull()
  })

  it('年を前後に動かせ、仕訳の無い年は予算も0になる', async () => {
    await toYear()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(periodTrigger()).toHaveTextContent('2025年')
    expect(within(kpi('予算')).getByText('0')).toBeInTheDocument()
  })
})

describe('BudgetComparisonTab(予算と実績の推移)', () => {
  it('グラフと同じ数値を、表(数値を表で見る)でも確認できる', async () => {
    await openComparison()
    const chart = screen.getByRole('region', { name: '予算と実績の推移' })
    const details = within(chart).getByText('数値を表で見る').closest('details') as HTMLElement
    const july = within(details).getByText('7月').closest('tr') as HTMLElement
    expect(within(july).getByText('30,000')).toBeInTheDocument()
    expect(within(july).getByText('32,001')).toBeInTheDocument()
  })

  it('グラフの内訳の行を押すと、仕訳一覧へは移動せず、仕訳の詳細のダイアログを出す', async () => {
    await openComparison()
    const chart = screen.getByRole('region', { name: '予算と実績の推移' })
    fireEvent.click(within(chart).getByRole('button', { name: /^7月/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '2026年7月の内訳' })).getByRole('button', { name: /スーパー/ }))
    expect(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByText('2026/07/05')).toBeInTheDocument()
  })

  it('月にカーソルを合わせると、予算のある科目の仕訳行を出す', async () => {
    await openComparison()
    const chart = screen.getByRole('region', { name: '予算と実績の推移' })
    fireEvent.mouseEnter(within(chart).getByRole('button', { name: /^7月/ }))
    expect(within(chart).getByRole('tooltip')).toHaveTextContent('スーパー')
    expect(within(chart).getByRole('tooltip')).not.toHaveTextContent('電車')
  })
})

describe('BudgetComparisonTab(実績が負のとき)', () => {
  const refund = (amount: number) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate: '2026-07-15',
      memo: '大きな返金',
      lines: [
        { householdMemberId: memberId, accountId: cashId, side: 'debit', amount },
        { householdMemberId: memberId, accountId: transportId, side: 'credit', amount },
      ],
    })

  it('貸方の取消が借方より大きく実績が負でも、消化バーの幅は0%〜100%に収める', async () => {
    refund(9000)
    budgetRepository.create({ accountId: transportId, yearMonth: '2026-07', amount: 5000 })
    await openComparison()
    const fill = rowOf('交通費').querySelector('.budget__meter-fill') as HTMLElement
    expect(fill.style.width).toBe('0%')
  })

  it('予算のある科目の実績の合計が負のとき、主要な数字の「消化」の割合は「-」でなく「△」で出す', async () => {
    refund(90000)
    budgetRepository.create({ accountId: transportId, yearMonth: '2026-07', amount: 5000 })
    await openComparison()
    expect(kpi('実績(予算のある科目)')).toHaveTextContent(/△\d+%を消化/)
    expect(kpi('実績(予算のある科目)')).not.toHaveTextContent('-')
  })
})
