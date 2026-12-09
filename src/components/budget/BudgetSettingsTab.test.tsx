// @vitest-environment jsdom
/**
 * 予算領域の「予算設定」タブ(BudgetSettingsTab、計画Issue #339 フェーズC。旧分析画面の予算タブの入力部分)の
 * コンポーネントテスト。予算画面(BudgetScreen)ごと描画して、次を検証する。
 * - 共通の期間バーで月を選び(◀▶・選択欄・今月。先の月も選べる)、その月の予算を費用の科目ごとに入力する。最初は今日の月
 * - 費用の科目をマスタのグループで階層表示し、グループの行は配下の合計。前月の予算・前月の実績・直近3か月の平均・12か月の平均の列と合計の行を出す
 * - 入力で作成・変更し、空にすると削除する(不正な入力は理由を出して入力を戻さない。全角数字・桁区切りは直して受け付ける)
 * - 科目・グループの行の左にチェックボックス(列見出しに「すべて選択」)を置き、一括設定は**チェックした科目だけ**が対象。
 *   グループをチェックすると配下の科目(畳んでいる分も)がすべて選ばれ、一部だけ選ばれているグループは中間表示になる。
 *   何も選んでいないときは、一括設定のバーを出さない(1科目でもチェックすると出る)
 * - 一括設定のバーには、左に具体的な金額(0円も可)を指定して設定する入力欄、その右に元の値で設定する4つのボタン、
 *   さらに右にチェックした科目の予算を一括で削除するボタン(確認つき)を並べる
 * - 一括設定(前月の予算・前月の実績・直近3か月の平均・直近12か月の平均)のボタンは、ラベルが元の値だけを示す。押したとき、
 *   すでに入力済みの予算と中身が変わる科目が1つでもあれば、「未設定の科目だけ設定」「すべて上書きする」「キャンセル」の確認を出す
 *   (無ければ確認なしで設定する)。「未設定の科目だけ設定」は入力済みを残して未設定の科目だけに設定し、「すべて上書きする」は入力済みも元の値に置き換える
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
let suppliesId: number
let transportId: number
/** テストごとに仕訳(借方: 費用の科目、貸方: 現金)を足す */
let addEntry: (entryDate: string, memo: string, accountId: number, amount: number) => void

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
  addEntry = entry
  entry('2026-06-10', '食費(6月)', foodId, 20000)
  entry('2026-06-20', '電車(6月)', transportId, 6500)
  entry('2026-07-05', 'スーパー', foodId, 30000)

  budgetRepository.create({ accountId: foodId, yearMonth: '2026-07', amount: 25000 })
  budgetRepository.create({ accountId: suppliesId, yearMonth: '2026-07', amount: 5000 })
  budgetRepository.create({ accountId: foodId, yearMonth: '2026-06', amount: 28000 })
  budgetRepository.create({ accountId: transportId, yearMonth: '2026-06', amount: 7000 })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function openSettings(options: { today?: string } = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <BudgetScreen repositories={repositories} today={options.today ?? '2026-07-20'} />
    </I18nextProvider>,
  )
  await screen.findByRole('region', { name: '科目別の予算' })
}

const table = () => screen.getByRole('region', { name: '科目別の予算' })
const rowOf = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement
/** 行のセル(0:チェック 1:科目 2:予算 3:前月の予算 4:前月の実績 5:直近3か月の平均 6:直近12か月の平均) */
const cell = (row: HTMLElement, index: number) => within(row).getAllByRole('cell')[index]
const selectAllBox = () => within(table()).getByRole('checkbox', { name: 'すべての科目を選択' }) as HTMLInputElement
const rowBox = (name: string) => within(rowOf(name)).getByRole('checkbox', { name: `${name}を選択` }) as HTMLInputElement
/** すべての科目を選ぶ(すでに全部選ばれていれば何もしない) */
const selectAll = () => {
  if (!selectAllBox().checked || selectAllBox().indeterminate) fireEvent.click(selectAllBox())
}
const monthTrigger = () => screen.getByRole('button', { name: /^期間:/ })

describe('BudgetSettingsTab(表示)', () => {
  it('最初は今日の月を開き、その月の予算を入力欄に出す', async () => {
    await openSettings()
    expect(monthTrigger()).toHaveTextContent('2026年7月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('25,000')
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveValue('')
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveAttribute('placeholder', '未設定')
  })

  it('今日が別の月なら、その月を開く', async () => {
    await openSettings({ today: '2026-06-15' })
    expect(monthTrigger()).toHaveTextContent('2026年6月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('28,000')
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
    expect(cell(food, 3)).toHaveTextContent('28,000')
    expect(cell(food, 4)).toHaveTextContent('20,000')
    const group = rowOf('生活')
    expect(cell(group, 3)).toHaveTextContent('28,000')
    expect(cell(group, 4)).toHaveTextContent('20,000')
  })

  it('前月に予算も実績も無い科目は「-」と0を出し、予算の合計の行を最後に出す', async () => {
    await openSettings()
    expect(within(rowOf('日用品')).getByText('-')).toBeInTheDocument()
    const total = rowOf('合計')
    // 今月の予算 25,000 + 5,000 = 30,000、前月の予算 28,000 + 7,000 = 35,000、前月の実績 20,000 + 6,500 = 26,500
    expect(cell(total, 2)).toHaveTextContent('30,000')
    expect(cell(total, 3)).toHaveTextContent('35,000')
    expect(cell(total, 4)).toHaveTextContent('26,500')
    const rows = within(table()).getAllByRole('row')
    expect(rows[rows.length - 1]).toBe(total)
  })

  it('表の見出しを、スクロールで画面の上部に固定する複製(floating-table-header)としても持つ(固定していない間は支援技術に出さない)', async () => {
    await openSettings()
    const floating = table().querySelector('.floating-table-header')
    expect(floating).not.toBeNull()
    expect(floating).toHaveAttribute('data-stuck', 'false')
    expect(floating).toHaveAttribute('aria-hidden', 'true')
    // 複製の見出しには、本物と同じ列が並ぶ
    expect(floating?.querySelectorAll('th')).toHaveLength(7)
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

/** 平均を確かめるための仕訳: 食費は2025-10(9,000)・2026-04(6,000)・05(4,000)、交通費は変えない */
function addHistory() {
  addEntry('2025-10-05', '去年の食費', foodId, 9000)
  addEntry('2026-04-05', '4月の食費', foodId, 6000)
  addEntry('2026-05-05', '5月の食費', foodId, 4000)
}

describe('BudgetSettingsTab(前月・平均の列)', () => {
  it('前月の実績のほか、直近3か月の平均と直近12か月の平均の列を出す', async () => {
    await openSettings()
    for (const name of ['前月の予算', '前月の実績', '直近3か月の平均', '直近12か月の平均']) {
      expect(within(table()).getByRole('columnheader', { name })).toBeInTheDocument()
    }
  })

  it('平均は、対象月の直前の3か月・12か月の合計を、記録のある月数で割った金額(四捨五入)を科目の行に出す', async () => {
    addHistory()
    await openSettings()
    // 食費: 直近3か月(4〜6月)= 6,000+4,000+20,000 → 10,000。12か月(2025-10〜2026-06の9か月)= 39,000 → 4,333
    const food = rowOf('食費')
    expect(cell(food, 5)).toHaveTextContent('10,000')
    expect(cell(food, 6)).toHaveTextContent('4,333')
    // 交通費: 6月の6,500 → 3か月平均 2,167、12か月平均 722
    const transport = rowOf('交通費')
    expect(cell(transport, 5)).toHaveTextContent('2,167')
    expect(cell(transport, 6)).toHaveTextContent('722')
  })

  it('グループの行と合計の行にも、配下の平均の合計を出す', async () => {
    addHistory()
    await openSettings()
    // 生活 = 食費 + 日用品(日用品は実績なし)
    const group = rowOf('生活')
    expect(cell(group, 5)).toHaveTextContent('10,000')
    expect(cell(group, 6)).toHaveTextContent('4,333')
    // 合計: 3か月平均 10,000 + 2,167 = 12,167、12か月平均 4,333 + 722 = 5,055
    const total = rowOf('合計')
    expect(cell(total, 5)).toHaveTextContent('12,167')
    expect(cell(total, 6)).toHaveTextContent('5,055')
  })

  it('別の月を開くと、その月の直前から数え直す', async () => {
    addHistory()
    await openSettings({ today: '2026-06-15' })
    // 2026-06の直前は、3か月が3〜5月(3,333 = (0+6,000+4,000)/3)、12か月が2025-10〜2026-05の8か月(2,375 = 19,000/8)
    expect(cell(rowOf('食費'), 5)).toHaveTextContent('3,333')
    expect(cell(rowOf('食費'), 6)).toHaveTextContent('2,375')
  })
})

describe('BudgetSettingsTab(科目の選択)', () => {
  const bar = () => screen.getByRole('region', { name: '予算の一括設定' })
  const buttons = () => within(bar()).getAllByRole('button') as HTMLButtonElement[]
  const hint = () => within(bar())

  it('科目とグループの行に、チェックボックスを置く(列見出しに「すべての科目を選択」。合計の行には置かない)', async () => {
    await openSettings()
    expect(rowBox('食費')).toBeInTheDocument()
    expect(rowBox('生活')).toBeInTheDocument()
    expect(rowBox('交通費')).toBeInTheDocument()
    expect(selectAllBox()).toBeInTheDocument()
    expect(within(rowOf('合計')).queryByRole('checkbox')).toBeNull()
  })

  it('最初は何も選ばれておらず、一括設定のバーは出さない', async () => {
    await openSettings()
    expect(rowBox('食費').checked).toBe(false)
    expect(selectAllBox().checked).toBe(false)
    expect(screen.queryByRole('region', { name: '予算の一括設定' })).toBeNull()
  })

  it('科目を1つでもチェックすると、一括設定のバーが出て、選んだ件数を出す。チェックを外すとバーも消える', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    expect(rowBox('交通費').checked).toBe(true)
    expect(bar()).toBeInTheDocument()
    expect(within(bar()).getByText('1科目を選択中')).toBeInTheDocument()
    // 元の値で設定するボタンは押せる(金額を指定する「保存」は、金額を入れるまで押せない)
    expect(buttons().filter((b) => b.textContent !== '保存').every((b) => !b.disabled)).toBe(true)
    fireEvent.click(rowBox('交通費'))
    expect(screen.queryByRole('region', { name: '予算の一括設定' })).toBeNull()
  })

  it('バーの「選択を解除」で、チェックがすべて外れ、バーも消える', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(within(bar()).getByRole('button', { name: '選択を解除' }))
    expect(rowBox('食費').checked).toBe(false)
    expect(rowBox('交通費').checked).toBe(false)
    expect(selectAllBox().checked).toBe(false)
    expect(screen.queryByRole('region', { name: '予算の一括設定' })).toBeNull()
  })

  it('チェックで一括設定のバーが出入りして表が上下にずれても、スクロール位置を補正して、行が画面上で動かないようにする', async () => {
    await openSettings()
    // jsdomにはレイアウトが無いので、バーが出ている間だけ、表の枠の上端が160px下がるものとして模す
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const barShown = document.querySelector('[aria-label="予算の一括設定"]') !== null
      const top = this.getAttribute('aria-label') === '科目別の予算' && barShown ? 160 : 0
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }
    })
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    fireEvent.click(rowBox('食費'))
    expect(scrollBy).toHaveBeenLastCalledWith(0, 160)
    fireEvent.click(rowBox('食費'))
    expect(scrollBy).toHaveBeenLastCalledWith(0, -160)
  })

  it('チェックを足すだけ(バーが出たままで、出入りしない)なら、スクロール位置は動かさない', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    fireEvent.click(rowBox('交通費'))
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('グループを選ぶと、配下の科目がすべて選ばれ、もう一度押すとすべて外れる', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    expect(rowBox('生活').checked).toBe(true)
    expect(rowBox('食費').checked).toBe(true)
    expect(rowBox('日用品').checked).toBe(true)
    expect(rowBox('交通費').checked).toBe(false)
    expect(hint().getByText('2科目を選択中')).toBeInTheDocument()
    fireEvent.click(rowBox('生活'))
    expect(rowBox('食費').checked).toBe(false)
    expect(rowBox('日用品').checked).toBe(false)
  })

  it('配下の一部だけ選ばれているグループは中間表示で、押すと配下がすべて選ばれる', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    expect(rowBox('生活')).toBePartiallyChecked()
    fireEvent.click(rowBox('生活'))
    expect(rowBox('生活').checked).toBe(true)
    expect(rowBox('日用品').checked).toBe(true)
  })

  it('グループの子を1つ外すとグループは中間表示になり、すべて外すとグループも外れる', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    fireEvent.click(rowBox('日用品'))
    expect(rowBox('生活')).toBePartiallyChecked()
    fireEvent.click(rowBox('食費'))
    expect(rowBox('生活').checked).toBe(false)
    expect(rowBox('生活')).not.toBePartiallyChecked()
  })

  it('畳んだグループを選んでも、見えない配下の科目まで選ばれ、開くと選ばれている', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '生活を開閉' }))
    expect(within(table()).queryByText('食費')).toBeNull()
    fireEvent.click(rowBox('生活'))
    expect(hint().getByText('2科目を選択中')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '生活を開閉' }))
    expect(rowBox('食費').checked).toBe(true)
    expect(rowBox('日用品').checked).toBe(true)
  })

  it('列見出しのチェックで、すべての科目を選び、もう一度押すとすべて外す。一部だけのときは中間表示', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    expect(selectAllBox()).toBePartiallyChecked()
    fireEvent.click(selectAllBox())
    expect(selectAllBox().checked).toBe(true)
    expect(rowBox('食費').checked).toBe(true)
    expect(rowBox('生活').checked).toBe(true)
    fireEvent.click(selectAllBox())
    expect(selectAllBox().checked).toBe(false)
    expect(rowBox('食費').checked).toBe(false)
  })

  it('選んだ科目は、月を動かしても保たれる', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(rowBox('交通費').checked).toBe(true)
  })

  it('一括設定は、チェックした科目だけが対象(選んでいない科目は、入力済みでも未設定でも変えない)', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(within(screen.getByRole('region', { name: '予算の一括設定' })).getByRole('button', { name: '前月の実績' }))
    // 交通費は未設定で、前月の実績 6,500 が入る。確認は出ない(食費の入力済みは選んでいない)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(6500))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(25000)
    expect(await screen.findByText('1件を設定しました')).toBeInTheDocument()
  })

  it('確認を出すかどうかは、チェックした科目の入力済みだけで決まる', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(within(screen.getByRole('region', { name: '予算の一括設定' })).getByRole('button', { name: '前月の実績' }))
    expect(screen.getByRole('dialog', { name: 'すでに予算が入力されています' })).toBeInTheDocument()
    expect(screen.getByText(/1件の科目に、すでに予算が入力されています/)).toBeInTheDocument()
  })

  it('グループを選んで一括設定すると、配下の科目が対象になり、選んでいない科目は変わらない', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    fireEvent.click(within(screen.getByRole('region', { name: '予算の一括設定' })).getByRole('button', { name: '前月の実績' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'すべて上書きする' }))
    // 食費は前月の実績 20,000 に置き換わる。選んでいない交通費は未設定のまま
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount).toBe(20000))
    expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')).toBeNull()
  })
})

describe('BudgetSettingsTab(予算の一括設定)', () => {
  const bulk = () => screen.getByRole('region', { name: '予算の一括設定' })
  /** 全科目を選んでから押す(一括設定の対象はチェックした科目だけ) */
  const press = (name: string) => {
    selectAll()
    fireEvent.click(within(bulk()).getByRole('button', { name }))
  }
  const dialog = () => screen.getByRole('dialog', { name: 'すでに予算が入力されています' })
  const choose = (name: string) => fireEvent.click(within(dialog()).getByRole('button', { name }))
  const food = () => budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount
  const transport = () => budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount

  it('ボタンは4つで、ラベルは置き換える先の値だけを示す(「で設定」「コピー」は付けない)', async () => {
    await openSettings()
    selectAll()
    const labels = within(bulk())
      .getAllByRole('button')
      .map((b) => b.textContent)
    // 選択を解除・金額を指定して設定・元の値で設定する4つ・一括削除
    expect(labels).toEqual(['選択を解除', '保存', '前月の予算', '前月の実績', '直近3か月の平均', '直近12か月の平均', '予算を削除'])
  })

  it('すでに入力済みの予算と中身が変わる科目が無ければ、確認なしですぐ設定する', async () => {
    await openSettings()
    // 2026-08には予算が無い。前月(7月)の実績は食費 30,000
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    press('前月の実績')
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-08')?.amount).toBe(30000))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('1件を設定しました')).toBeInTheDocument()
  })

  it('すでに入力済みの科目に、違う金額を設定しようとすると、確認ダイアログを出す(まだ何も変えない)', async () => {
    await openSettings()
    press('前月の実績')
    // 食費は入力済み(25,000)で、前月の実績(20,000)と違う
    expect(dialog()).toBeInTheDocument()
    expect(within(dialog()).getByText(/1件の科目に、すでに予算が入力されています/)).toBeInTheDocument()
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['未設定の科目だけ設定', 'すべて上書きする', 'キャンセル'])
    expect(food()).toBe(25000)
    expect(transport()).toBeUndefined()
  })

  it('「キャンセル」は、何も変えずにダイアログを閉じる', async () => {
    await openSettings()
    press('前月の実績')
    choose('キャンセル')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(food()).toBe(25000)
    expect(transport()).toBeUndefined()
    expect(screen.queryByText(/件を設定しました/)).toBeNull()
  })

  it('Escapeでも、何も変えずにダイアログを閉じる(キャンセルと同じ)', async () => {
    await openSettings()
    press('前月の実績')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(transport()).toBeUndefined()
  })

  it('「未設定の科目だけ設定」は、入力済みの予算を変えず、未設定の科目だけに設定する', async () => {
    await openSettings()
    press('前月の実績')
    choose('未設定の科目だけ設定')
    await waitFor(() => expect(transport()).toBe(6500))
    expect(food()).toBe(25000)
    expect(await screen.findByText('1件を設定しました(設定済みの1件はそのままです)')).toBeInTheDocument()
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveValue('6,500')
  })

  it('「すべて上書きする」は、入力済みの予算も元の値に置き換え、未設定の科目にも設定する', async () => {
    await openSettings()
    press('前月の実績')
    choose('すべて上書きする')
    await waitFor(() => expect(food()).toBe(20000))
    expect(transport()).toBe(6500)
    expect(await screen.findByText('2件を設定しました')).toBeInTheDocument()
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('20,000')
    // 前月の実績が0の科目(日用品)の入力済みの予算は、そのまま残る
    expect(budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-07')?.amount).toBe(5000)
  })

  it('「前月の予算」は、前月の予算を元にする(上書きすると食費は28,000、未設定の科目だけだと交通費の7,000だけが入る)', async () => {
    await openSettings()
    press('前月の予算')
    choose('未設定の科目だけ設定')
    await waitFor(() => expect(transport()).toBe(7000))
    expect(food()).toBe(25000)
    cleanup()
    await openSettings()
    press('前月の予算')
    choose('すべて上書きする')
    await waitFor(() => expect(food()).toBe(28000))
  })

  it('「直近3か月の平均」「直近12か月の平均」は、その平均を元にする', async () => {
    addHistory()
    await openSettings()
    press('直近3か月の平均')
    choose('すべて上書きする')
    // 食費 (6,000+4,000+20,000)/3 = 10,000、交通費 6,500/3 = 2,167
    await waitFor(() => expect(food()).toBe(10000))
    expect(transport()).toBe(2167)
    press('直近12か月の平均')
    // 食費は入力済み(10,000)と違う → 確認。交通費も入力済み(2,167)と違う
    choose('すべて上書きする')
    // 食費 39,000/9 = 4,333、交通費 6,500/9 = 722
    await waitFor(() => expect(food()).toBe(4333))
    expect(transport()).toBe(722)
  })

  it('元の金額が0以下の科目(実績が無い)しか無く、作るものが無いときは、確認なしでその旨を表示する', async () => {
    // 2026-05は、最も古い仕訳(2026-06)より前なので、前月(4月)の実績が無く、すべて0
    await openSettings({ today: '2026-05-15' })
    press('前月の実績')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('設定する予算はありません(元の金額が無いか、すべて設定済みです)')).toBeInTheDocument()
    expect(budgetRepository.findByYearMonth('2026-05')).toEqual([])
  })

  it('前月の予算が1件も無いときは、確認なしで「先月の予算がありません」と表示し、何も変えない', async () => {
    for (const b of budgetRepository.findByYearMonth('2026-06')) budgetRepository.delete(b.id)
    await openSettings()
    press('前月の予算')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('先月の予算がありません')).toBeInTheDocument()
    expect(transport()).toBeUndefined()
  })

  it('別の月を開いているときは、その月の直前の月を元に、その月の予算を作る', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    press('前月の予算')
    // 8月の前月(7月)の予算(食費25,000・日用品5,000)が、8月に作られる
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-08')?.amount).toBe(25000))
    expect(budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-08')?.amount).toBe(5000)
  })

  it('連打しても、2回目は実行せず、エラーを出さずに結果を表示する', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    selectAll()
    const button = within(bulk()).getByRole('button', { name: '前月の実績' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByText('1件を設定しました')).toBeInTheDocument()
    expect(screen.queryByText('予算を保存できませんでした')).toBeNull()
  })
})

describe('BudgetSettingsTab(金額を指定した一括設定)', () => {
  const bar = () => screen.getByRole('region', { name: '予算の一括設定' })
  const amountInput = () => within(bar()).getByLabelText('一括で設定する金額')
  const applyAmount = () => fireEvent.click(within(bar()).getByRole('button', { name: '保存' }))
  const type = (value: string) => fireEvent.change(amountInput(), { target: { value } })
  const dialog = () => screen.getByRole('dialog', { name: 'すでに予算が入力されています' })
  const food = () => budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount
  const transport = () => budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount

  it('バーに、金額を指定する項目(入力欄と保存ボタン)を左に、元の値で設定する項目をその右に出す', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    const amount = within(bar()).getByText('金額を指定')
    const source = within(bar()).getByText('元の値で設定')
    expect(amountInput()).toHaveValue('')
    // 金額を指定する項目が先(左)に並ぶ
    expect(amount.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('金額が空のあいだは、「保存」を押せない', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    expect(within(bar()).getByRole('button', { name: '保存' })).toBeDisabled()
    expect(within(bar()).getByRole('button', { name: '保存' })).toHaveClass('budget__button--primary')
    type('3000')
    expect(within(bar()).getByRole('button', { name: '保存' })).toBeEnabled()
  })

  it('金額を指定する入力欄も、桁区切りのカンマを付けて表示する', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('1234567')
    expect(amountInput()).toHaveValue('1,234,567')
  })

  it('指定した金額を、チェックした科目の予算として設定する(確認は、入力済みと違う科目があるときだけ)', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('3000')
    applyAmount()
    await waitFor(() => expect(transport()).toBe(3000))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(food()).toBe(25000)
    expect(await screen.findByText('1件を設定しました')).toBeInTheDocument()
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveValue('3,000')
  })

  it('0円も設定できる', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('0')
    applyAmount()
    await waitFor(() => expect(transport()).toBe(0))
  })

  it('全角数字や桁区切りのカンマは、数字に直して設定する', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('１,２００')
    applyAmount()
    await waitFor(() => expect(transport()).toBe(1200))
  })

  it('入力欄でEnterを押しても設定できる', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('800')
    fireEvent.keyDown(amountInput(), { key: 'Enter' })
    await waitFor(() => expect(transport()).toBe(800))
  })

  it('数字として読めない金額・負の金額は、理由を表示して何も設定しない', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    type('abc')
    applyAmount()
    expect(await screen.findByText('予算は0以上の整数で入力してください')).toBeInTheDocument()
    type('-5')
    applyAmount()
    expect(transport()).toBeUndefined()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('チェックした科目に入力済みで違う金額があれば確認を出し、「未設定の科目だけ設定」は入力済みを残す', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(rowBox('交通費'))
    type('9000')
    applyAmount()
    expect(within(dialog()).getByText(/1件の科目に、すでに予算が入力されています/)).toBeInTheDocument()
    expect(food()).toBe(25000)
    fireEvent.click(within(dialog()).getByRole('button', { name: '未設定の科目だけ設定' }))
    await waitFor(() => expect(transport()).toBe(9000))
    expect(food()).toBe(25000)
    expect(await screen.findByText('1件を設定しました(設定済みの1件はそのままです)')).toBeInTheDocument()
  })

  it('「すべて上書きする」は、入力済みも指定した金額に置き換える', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(rowBox('交通費'))
    type('9000')
    applyAmount()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'すべて上書きする' }))
    await waitFor(() => expect(food()).toBe(9000))
    expect(transport()).toBe(9000)
    expect(await screen.findByText('2件を設定しました')).toBeInTheDocument()
  })

  it('「キャンセル」は、何も変えずに閉じる(入力した金額と選択は残る)', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    type('9000')
    applyAmount()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'キャンセル' }))
    expect(food()).toBe(25000)
    expect(amountInput()).toHaveValue('9,000')
    expect(rowBox('食費').checked).toBe(true)
  })

  it('グループを選んで金額を指定すると、配下のすべての科目に設定する', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    type('4000')
    applyAmount()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'すべて上書きする' }))
    await waitFor(() => expect(food()).toBe(4000))
    expect(budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-07')?.amount).toBe(4000)
    expect(transport()).toBeUndefined()
  })
})

describe('BudgetSettingsTab(予算の一括削除)', () => {
  const bar = () => screen.getByRole('region', { name: '予算の一括設定' })
  const deleteButton = () => within(bar()).getByRole('button', { name: '予算を削除' })
  const dialog = () => screen.getByRole('dialog', { name: '予算を削除します' })
  const food = () => budgetRepository.findByAccountAndYearMonth(foodId, '2026-07')?.amount
  const supplies = () => budgetRepository.findByAccountAndYearMonth(suppliesId, '2026-07')?.amount

  it('チェックした科目の、表示中の月の予算を一括で削除するボタンを、バーの右に出す', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    expect(deleteButton()).toBeInTheDocument()
  })

  it('押すと確認を出し(件数と月を伝える)、まだ何も削除しない。「キャンセル」で閉じる', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(deleteButton())
    // 交通費は予算が無いので、削除するのは食費の1件
    expect(within(dialog()).getByText('2026年7月の1件の予算を削除します。')).toBeInTheDocument()
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['キャンセル', '削除する'])
    expect(food()).toBe(25000)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(food()).toBe(25000)
  })

  it('「削除する」で、チェックした科目の、その月の予算だけを削除する(選んでいない科目と他の月は残る)', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(deleteButton())
    fireEvent.click(within(dialog()).getByRole('button', { name: '削除する' }))
    await waitFor(() => expect(food()).toBeUndefined())
    expect(supplies()).toBe(5000)
    expect(budgetRepository.findByAccountAndYearMonth(foodId, '2026-06')?.amount).toBe(28000)
    expect(await screen.findByText('1件の予算を削除しました')).toBeInTheDocument()
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('')
    // 選択は残る
    expect(rowBox('食費').checked).toBe(true)
  })

  it('グループを選んで削除すると、配下の科目の予算がすべて削除される', async () => {
    await openSettings()
    fireEvent.click(rowBox('生活'))
    fireEvent.click(deleteButton())
    expect(within(dialog()).getByText('2026年7月の2件の予算を削除します。')).toBeInTheDocument()
    fireEvent.click(within(dialog()).getByRole('button', { name: '削除する' }))
    await waitFor(() => expect(food()).toBeUndefined())
    expect(supplies()).toBeUndefined()
  })

  it('チェックした科目に、その月の予算が1つも無いときは、確認なしでその旨を表示し、何も削除しない', async () => {
    await openSettings()
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(deleteButton())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('削除する予算はありません(チェックした科目に、この月の予算がありません)')).toBeInTheDocument()
    expect(food()).toBe(25000)
  })

  it('Escapeでも、何も削除せずに閉じる(キャンセルと同じ)', async () => {
    await openSettings()
    fireEvent.click(rowBox('食費'))
    fireEvent.click(deleteButton())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(food()).toBe(25000)
  })
})

describe('BudgetSettingsTab(月の移動)', () => {
  it('◀で前の月、▶で次の月へ動き、表の予算も入れ替わる', async () => {
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(monthTrigger()).toHaveTextContent('2026年6月')
    expect(within(rowOf('食費')).getByLabelText('食費の予算')).toHaveValue('28,000')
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
    await openSettings({ today: '2026-12-15' })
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
})

describe('BudgetSettingsTab(予算の入力)', () => {
  it('金額を入力すると、予算を作成して保存する', async () => {
    await openSettings()
    const input = within(rowOf('交通費')).getByLabelText('交通費の予算')
    fireEvent.change(input, { target: { value: '6000' } })
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(6000))
    // 合計の行にも反映される(30,000 + 6,000)
    expect(await within(rowOf('合計')).findByText('36,000')).toBeInTheDocument()
  })

  it('予算の入力欄は、入力中も桁区切りのカンマを付けて表示し、保存する値はカンマなしの数字になる', async () => {
    await openSettings()
    const input = within(rowOf('交通費')).getByLabelText('交通費の予算')
    fireEvent.change(input, { target: { value: '138067' } })
    expect(input).toHaveValue('138,067')
    fireEvent.blur(input)
    await waitFor(() => expect(budgetRepository.findByAccountAndYearMonth(transportId, '2026-07')?.amount).toBe(138067))
    expect(within(rowOf('交通費')).getByLabelText('交通費の予算')).toHaveValue('138,067')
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
