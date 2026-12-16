// @vitest-environment jsdom
/**
 * 「費用の内訳」(ExpenseBreakdown、計画Issue #339)のコンポーネントテスト。分析画面を通さず、組み立てたデータを直接渡す。
 * - 最上位が7件を超えると「その他」の行にまとまり、押すと残りがその場で開く
 * - 棒の長さは、全行の最大の金額を基準にし、「その他」が1位より大きくても枠(100%)をはみ出さない
 * - 行にカーソルを合わせると、仕訳行のツールチップが、カーソルの右下に出る
 * - 取引先別・プロジェクト別・精算バッチ別の切り口で、マスタのグループ階層をその場で開ける
 * 外部依存なし(DBを使わない)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { StrictMode } from 'react'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import type { AnalysisData } from './analysisData'
import { ExpenseBreakdown } from './ExpenseBreakdown'

afterEach(cleanup)

function account(id: number, name: string, category: Account['category'] = 'expense'): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  }
}

let nextLineId = 1
function entry(id: number, memo: string, accountId: number, amount: number, extra: Partial<JournalLine> = {}): JournalEntry {
  const line = (accountIdOf: number, side: 'debit' | 'credit', extraOf: Partial<JournalLine> = {}): JournalLine => ({
    id: nextLineId++,
    journalEntryId: id,
    accountId: accountIdOf,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
    ...extraOf,
  })
  return {
    id,
    entryDate: '2026-10-05',
    memo,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines: [line(accountId, 'debit', extra), line(1, 'credit')],
  }
}

const emptyData: AnalysisData = {
  accounts: [account(1, '現金', 'asset')],
  accountGroups: [],
  entries: [],
  members: [],
  projects: [],
  projectGroups: [],
  counterparties: [],
  counterpartyGroups: [],
  settlementBatches: [],
  settlementBatchGroups: [],
  budgets: [],
}

const PERIOD = { from: '2026-10-01', to: '2026-10-31' }

function renderBreakdown(data: AnalysisData) {
  const total = data.entries.reduce((sum, e) => sum + e.lines[0].amount, 0)
  return render(
    <I18nextProvider i18n={i18n}>
      <ExpenseBreakdown data={data} period={PERIOD} filter={{}} periodLabel="2026年10月" comparisonPeriod={null} comparisonLabel="" total={total} onOpenLine={() => {}} />
    </I18nextProvider>,
  )
}

const names = () => screen.getAllByTestId('analysis-breakdown-name').map((n) => n.textContent)
const barWidth = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) }).querySelector<HTMLElement>('.analysis__breakdown-bar')!.style.width

/** 科目を12個作る。最上位は金額の大きい順に7件が並び、残り5件(合計10,500円)が「その他」にまとまる。「その他」は1位(3,000円)より大きい */
function manyAccountsData(): AnalysisData {
  const amounts = [3000, 2900, 2800, 2700, 2600, 2500, 2400, 2300, 2200, 2100, 2000, 1900]
  return {
    ...emptyData,
    accounts: [account(1, '現金', 'asset'), ...amounts.map((_, i) => account(i + 2, `科目${i + 1}`))],
    entries: amounts.map((amount, i) => entry(i + 1, `仕訳${i + 1}`, i + 2, amount)),
  }
}

describe('ExpenseBreakdown(その他)', () => {
  it('最上位が7件を超えると、上位7件の後ろに「その他」の行を置く', () => {
    renderBreakdown(manyAccountsData())
    expect(names()).toEqual(['科目1', '科目2', '科目3', '科目4', '科目5', '科目6', '科目7', 'その他'])
  })

  it('「その他」の行を押すと、残りの科目がその場で下に開く', () => {
    renderBreakdown(manyAccountsData())
    fireEvent.click(screen.getByRole('button', { name: /^その他/ }))
    expect(names().slice(7)).toEqual(['その他', '科目8', '科目9', '科目10', '科目11', '科目12'])
  })

  it('「その他」が1位より大きくても、棒は枠(100%)に収まる(はみ出さない)。ほかの棒は「その他」を基準にした長さになる', () => {
    renderBreakdown(manyAccountsData())
    // 「その他」は10,500円で、1位の科目1(3,000円)より大きい
    expect(barWidth('その他')).toBe('100%')
    expect(Number.parseFloat(barWidth('科目1'))).toBeCloseTo((3000 / 10500) * 100, 1)
    for (const name of ['科目1', '科目4', 'その他']) expect(Number.parseFloat(barWidth(name))).toBeLessThanOrEqual(100)
  })

  it('開いた子の棒も、最上位と同じ基準(全体の最大)の長さで、親の棒より長くならない', () => {
    renderBreakdown(manyAccountsData())
    fireEvent.click(screen.getByRole('button', { name: /^その他/ }))
    expect(Number.parseFloat(barWidth('科目8'))).toBeCloseTo((2300 / 10500) * 100, 1)
    expect(Number.parseFloat(barWidth('科目8'))).toBeLessThan(Number.parseFloat(barWidth('その他')))
  })
})

describe('ExpenseBreakdown(ツールチップ)', () => {
  it('行にカーソルを合わせると、仕訳行のツールチップを、カーソルの右下(間隔16px)に出す', () => {
    renderBreakdown(manyAccountsData())
    const row = screen.getByRole('button', { name: /^科目1 / })
    fireEvent.mouseEnter(row, { clientX: 300, clientY: 400 })
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('仕訳1')
    expect(tip).toHaveStyle({ position: 'fixed', left: '316px', top: '416px' })
    fireEvent.mouseLeave(row)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('ExpenseBreakdown(取引先・プロジェクト・精算バッチの切り口)', () => {
  const data: AnalysisData = {
    ...emptyData,
    accounts: [account(1, '現金', 'asset'), account(2, '食費')],
    counterparties: [
      { id: 7, name: '西友', counterpartyGroupId: 20, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' },
      { id: 8, name: 'ライフ', counterpartyGroupId: 20, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' },
    ],
    counterpartyGroups: [{ id: 20, name: 'スーパー', parentGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }],
    projects: [{ id: 3, name: '旅行', projectGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }],
    entries: [
      entry(1, '西友で買い物', 2, 3000, { counterpartyId: 7, projectId: 3 }),
      entry(2, 'ライフで買い物', 2, 2000, { counterpartyId: 8 }),
      entry(3, '現金払い', 2, 500),
    ],
  }

  it('取引先別: 取引先グループを閉じたまま出し、押すと配下の取引先がその場で開く。取引先なしは専用の行', () => {
    renderBreakdown(data)
    fireEvent.click(screen.getByRole('button', { name: '取引先' }))
    expect(names()).toEqual(['スーパー', '(取引先なし)'])
    fireEvent.click(screen.getByRole('button', { name: /^スーパー/ }))
    expect(names()).toEqual(['スーパー', '西友', 'ライフ', '(取引先なし)'])
  })

  it('プロジェクト別: プロジェクトで集計し、付いていない費用は「(プロジェクトなし)」にまとまる', () => {
    renderBreakdown(data)
    fireEvent.click(screen.getByRole('button', { name: 'プロジェクト' }))
    expect(names()).toEqual(['旅行', '(プロジェクトなし)'])
  })

  it('グループの行のツールチップは、配下の取引先の仕訳行を出す', () => {
    renderBreakdown(data)
    fireEvent.click(screen.getByRole('button', { name: '取引先' }))
    fireEvent.mouseEnter(screen.getByRole('button', { name: /^スーパー/ }), { clientX: 10, clientY: 10 })
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('西友で買い物')
    expect(tip).toHaveTextContent('ライフで買い物')
    expect(tip).not.toHaveTextContent('現金払い')
  })

  it('費用が無い期間は、その旨を出す', () => {
    renderBreakdown(emptyData)
    expect(screen.getByText('この期間の費用はありません')).toBeInTheDocument()
  })
})

describe('ExpenseBreakdown(返金・ダイアログ・注記)', () => {
  const refunded: AnalysisData = {
    ...emptyData,
    accounts: [account(1, '現金', 'asset'), account(2, '食費'), account(3, '日用品')],
    entries: [
      entry(1, '買い物', 2, 1000),
      { ...entry(2, '返品', 3, 300), lines: entry(2, '返品', 3, 300).lines.map((l) => ({ ...l, side: l.accountId === 3 ? 'credit' : 'debit' }) as JournalLine) },
    ],
  }

  it('返金でマイナスになった行も出し、棒は描かず、割合はマイナスで出す', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <ExpenseBreakdown data={refunded} period={PERIOD} filter={{}} periodLabel="2026年10月" comparisonPeriod={null} comparisonLabel="" total={700} onOpenLine={() => {}} />
      </I18nextProvider>,
    )
    expect(names()).toEqual(['食費', '日用品'])
    const row = screen.getByRole('button', { name: /^日用品/ })
    expect(row).toHaveTextContent('△300')
    expect(row).toHaveTextContent('△43%')
    expect(row.querySelector<HTMLElement>('.analysis__breakdown-bar')!.style.width).toBe('0%')
  })

  it('注記は、棒の基準が一番大きい行、割合の基準が費用の合計であることを伝える。開ける行が無ければ▸の説明は出さない', () => {
    renderBreakdown(manyAccountsData())
    expect(screen.getByText(/棒の長さは一番大きい行、割合は費用の合計/)).toBeInTheDocument()
    cleanup()
    renderBreakdown(refunded)
    expect(screen.queryByText(/▸の行は/)).toBeNull()
  })

  it('仕訳のダイアログを閉じてフォーカスが戻っても、ツールチップは出さない', () => {
    renderBreakdown(refunded)
    const row = screen.getByRole('button', { name: /^食費/ })
    act(() => row.focus())
    fireEvent.click(row)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    expect(row).toHaveFocus()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('ExpenseBreakdown(返金の端の場合とStrictMode)', () => {
  /** 食費1,000円と返金900円が同じグループで、グループは100円。住居費は200円 */
  const data: AnalysisData = {
    ...emptyData,
    accounts: [account(1, '現金', 'asset'), { ...account(2, '食費'), accountGroupId: 1 }, { ...account(3, '日用品'), accountGroupId: 1 }, account(4, '住居費')],
    accountGroups: [{ id: 1, name: '生活', category: 'expense', parentGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }],
    entries: [
      entry(1, '買い物', 2, 1000),
      { ...entry(2, '返品', 3, 900), lines: entry(2, '返品', 3, 900).lines.map((l) => ({ ...l, side: l.accountId === 3 ? 'credit' : 'debit' }) as JournalLine) },
      entry(3, '家賃', 4, 200),
    ],
  }
  const width = (name: string) =>
    Number.parseFloat(screen.getByRole('button', { name: new RegExp(`^${name}`) }).querySelector<HTMLElement>('.analysis__breakdown-bar')!.style.width)

  it('グループより大きい子があるときも、棒は同じ基準で長さが比べられる(開いても変わらない)', () => {
    renderBreakdown(data)
    const housing = width('住居費')
    expect(housing).toBeCloseTo(20, 1)
    fireEvent.click(screen.getByRole('button', { name: /^生活/ }))
    expect(width('住居費')).toBe(housing)
    expect(width('食費')).toBe(100)
    expect(width('生活')).toBeCloseTo(10, 1)
  })

  it('期間の費用の合計が0以下のときは、割合を「—」にする', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <ExpenseBreakdown data={data} period={PERIOD} filter={{}} periodLabel="2026年10月" comparisonPeriod={null} comparisonLabel="" total={-300} onOpenLine={() => {}} />
      </I18nextProvider>,
    )
    expect(screen.getByRole('button', { name: /^住居費/ })).toHaveTextContent('—')
    expect(screen.getByRole('button', { name: /^住居費/ })).not.toHaveTextContent('%')
  })

  it('StrictModeでも、仕訳のダイアログを閉じたあとにツールチップは出さない', () => {
    render(
      <StrictMode>
        <I18nextProvider i18n={i18n}>
          <ExpenseBreakdown data={data} period={PERIOD} filter={{}} periodLabel="2026年10月" comparisonPeriod={null} comparisonLabel="" total={300} onOpenLine={() => {}} />
        </I18nextProvider>
      </StrictMode>,
    )
    const row = screen.getByRole('button', { name: /^住居費/ })
    act(() => row.focus())
    fireEvent.click(row)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
