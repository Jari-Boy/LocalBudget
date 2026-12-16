// @vitest-environment jsdom
/**
 * 分析画面(AnalysisScreen、計画Issue #155)のうち、画面の枠・条件バー・「財務諸表」タブの
 * コンポーネントテスト。承認済みモックアップの構成(見出し「分析」・条件バー・3つのタブ・
 * PLとBSを並べた財務諸表)に沿って次を検証する。
 * - 期間は「月｜年」の単位と◀▶・期間の一覧で動かし、「期間を指定」を開いたときだけ開始・終了(月、または日付)を入力する(計画Issue #339)
 * - 比較は単位に連動する(月: 前月・前年同月、年: 前年、期間を指定: 前期・前年同期)
 * - 精算バッチ(グループの階層、「なし」=未割当)で絞り込むと、BSに反映される
 * - マスタの科目グループで階層表示し、グループを折りたためる(グループの合計は変わらない)
 * - 比較列と差額列、BSの基準日は期間の終了日、貸借が一致しないとき(行の絞り込みで起きる)だけの警告
 * - 純資産は初期残高(純資産科目)と損益の累計に分けて表示する
 * - グループ・合計の行の右クリック(Shift+F10)で、マスタと同じ「すべて展開・折りたたむ」ができる(計画Issue #339)
 * - 科目名を押すと、仕訳一覧へは移動せず、期間のその科目の仕訳行をダイアログに出し、行から仕訳の詳細を開く(計画Issue #339。BSの科目は、期間が短くても直近12か月の増減)
 * - 比較は開いた直後から「前期」(月は前月)で、「なし」を選べば外れる。比較が有効なとき、仕訳行ダイアログに「当期｜比較期」の切替を出す(計画Issue #409)
 * sql.jsのNode実装(createTestDatabase)を使う統合的なレンダリングテスト。外部依存: sql.js のみ。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
let accountRepository: SqlJsAccountRepository
let accountGroupRepository: SqlJsAccountGroupRepository
let journalEntryRepository: SqlJsJournalEntryRepository
let memberId: number
let cashId: number
let equityId: number
let salaryId: number
let foodId: number
let eatingOutId: number
let suppliesId: number
let advanceId: number
let batchGroupId: number
let batchAId: number
let batchBId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  accountRepository = new SqlJsAccountRepository(db)
  accountGroupRepository = new SqlJsAccountGroupRepository(db)
  journalEntryRepository = new SqlJsJournalEntryRepository(db)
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
  memberId = householdMemberRepository.create({ name: '自分' }).id

  const groupLiving = accountGroupRepository.create({ name: '生活', category: 'expense' })
  const groupFood = accountGroupRepository.create({ name: '食', category: 'expense', parentGroupId: groupLiving.id })
  cashId = accountRepository.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  equityId = accountRepository.create({ category: 'equity', name: '初期残高', isReconcilable: null, isSystemManaged: true }).id
  salaryId = accountRepository.create({ category: 'revenue', name: '給与', isReconcilable: null }).id
  foodId = accountRepository.create({ category: 'expense', name: '食費', isReconcilable: null, accountGroupId: groupFood.id }).id
  eatingOutId = accountRepository.create({ category: 'expense', name: '外食', isReconcilable: null, accountGroupId: groupFood.id }).id
  suppliesId = accountRepository.create({ category: 'expense', name: '日用品', isReconcilable: null, accountGroupId: groupLiving.id }).id

  const entry = (entryDate: string, memo: string, lines: [number, 'debit' | 'credit', number][]) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate,
      memo,
      lines: lines.map(([accountId, side, amount]) => ({ accountId, side, amount, householdMemberId: memberId })),
    })
  entry('2026-05-01', '初期残高', [[cashId, 'debit', 100000], [equityId, 'credit', 100000]])
  entry('2026-06-10', '食費(前月)', [[foodId, 'debit', 4000], [cashId, 'credit', 4000]])
  entry('2026-07-05', '給料', [[cashId, 'debit', 250000], [salaryId, 'credit', 250000]])
  entry('2026-07-10', 'スーパー', [[foodId, 'debit', 6000], [cashId, 'credit', 6000]])
  entry('2026-07-12', 'ランチ', [[eatingOutId, 'debit', 1500], [cashId, 'credit', 1500]])
  entry('2026-07-14', '洗剤', [[suppliesId, 'debit', 800], [cashId, 'credit', 800]])

  // 精算バッチ(タグを付けられるのは、システム管理の立替金だけ)。バッチAはグループの配下、Bはグループ外
  advanceId = accountRepository.create({ category: 'asset', name: '立替金', isReconcilable: false, isSystemManaged: true }).id
  const otherMemberId = householdMemberRepository.create({ name: '妻' }).id
  const batchGroup = repositories.settlementBatchGroupRepository as SqlJsSettlementBatchGroupRepository
  batchGroupId = batchGroup.create({ name: '2026年の精算' }).id
  const batches = repositories.settlementBatchRepository as SqlJsSettlementBatchRepository
  const newBatch = (name: string, settlementBatchGroupId: number | null) =>
    batches.create({
      name,
      type: 'expense_splitting',
      householdMemberId: memberId,
      partner: { kind: 'householdMember', id: otherMemberId },
      settlementBatchGroupId,
    }).id
  batchAId = newBatch('夏旅行', batchGroupId)
  batchBId = newBatch('忘年会', null)
  const taggedEntry = (memo: string, amount: number, batchId: number) =>
    journalEntryRepository.create({
      householdMemberId: memberId,
      entryDate: '2026-07-20',
      memo,
      lines: [
        { accountId: advanceId, side: 'debit', amount, householdMemberId: memberId, settlementBatchId: batchId },
        { accountId: cashId, side: 'credit', amount, householdMemberId: memberId },
      ],
    })
  taggedEntry('夏旅行の立替', 5000, batchAId)
  taggedEntry('忘年会の立替', 3000, batchBId)
})

afterEach(cleanup)

function renderScreen(today = '2026-07-15') {
  return render(
    <I18nextProvider i18n={i18n}>
      <AnalysisScreen repositories={repositories} today={today} />
    </I18nextProvider>,
  )
}

const plSection = () => screen.getByRole('region', { name: '損益計算書(PL)' })
const bsSection = () => screen.getByRole('region', { name: '貸借対照表(BS)' })
const rowOf = (section: HTMLElement, name: string) => within(section).getByText(name).closest('tr')!

const periodButton = (name: string) => screen.getByRole('button', { name })
/** 比較の選択欄を「なし」にする(開いた直後は「前月」なので、比較列の無い表を確かめるテストで使う、計画Issue #409) */
const selectNoComparison = () => fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'none' } })
/** 期間の選択欄(仕訳の絞り込みと同じ選択ツリー)。名前は「ラベル: 選択中の値」 */
const trigger = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}:`) })
/** 選択欄を開き、年のグループが閉じていれば開いて、項目を選ぶ */
const pickFrom = (label: string, year: string, option: string) => {
  fireEvent.click(trigger(label))
  const dialog = screen.getByRole('dialog', { name: label })
  const group = within(dialog).queryByRole('button', { name: `${year}年` })
  if (group !== null && group.getAttribute('aria-expanded') !== 'true') fireEvent.click(group)
  fireEvent.click(within(dialog).getByRole('button', { name: option }))
}

describe('AnalysisScreen(画面の枠と条件バー)', () => {
  it('見出し「分析」、条件バー、2つのタブ(財務諸表・グラフ分析)を表示し(予算は予算の領域に移した、計画Issue #339 フェーズC)、最初は財務諸表タブを開く', async () => {
    renderScreen()
    expect(await screen.findByRole('heading', { name: '分析' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '分析の条件' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('tablist', { name: '分析の種類' })).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['財務諸表', 'グラフ分析'])
    expect(screen.getByRole('tab', { name: '財務諸表' })).toHaveAttribute('aria-selected', 'true')
  })

  it('最初は単位「月」で、最も新しい仕訳の月を表示する。始点・終点の入力と、プリセットのボタンは出さない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    expect(periodButton('月')).toHaveAttribute('aria-pressed', 'true')
    expect(periodButton('年')).toHaveAttribute('aria-pressed', 'false')
    expect(trigger('期間')).toHaveTextContent('2026年7月')
    expect(screen.queryByLabelText('開始')).toBeNull()
    expect(screen.queryByRole('button', { name: '直近3か月' })).toBeNull()
  })

  it('今日と最も新しい仕訳の月が同じなら、▶と「今月」を押せない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    expect(periodButton('次へ')).toBeDisabled()
    expect(periodButton('今月')).toBeDisabled()
  })

  it('◀で前の月へ移ると、期間の表示と表の数字が変わり、「今月」で戻れる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    expect(within(rowOf(plSection(), '食費')).getByText('6,000')).toBeInTheDocument()
    fireEvent.click(periodButton('前へ'))
    expect(trigger('期間')).toHaveTextContent('2026年6月')
    expect(within(rowOf(plSection(), '食費')).getByText('4,000')).toBeInTheDocument()
    fireEvent.click(periodButton('次へ'))
    expect(trigger('期間')).toHaveTextContent('2026年7月')
    fireEvent.click(periodButton('前へ'))
    fireEvent.click(periodButton('今月'))
    expect(trigger('期間')).toHaveTextContent('2026年7月')
  })

  it('単位を「年」にすると、その年の1月から12月までを集計し、◀▶は年単位で動く', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('年'))
    expect(trigger('期間')).toHaveTextContent(/^2026年▾?/)
    // 6/10の4,000円と7/10の6,000円
    expect(within(rowOf(plSection(), '食費')).getByText('10,000')).toBeInTheDocument()
    expect(periodButton('今年')).toBeDisabled()
    fireEvent.click(periodButton('前へ'))
    expect(trigger('期間')).toHaveTextContent(/^2025年▾?/)
    expect(within(plSection()).queryByText('食費')).toBeNull()
  })

  it('期間の選択欄は、年のグループと検索窓を持つ(仕訳の絞り込みと同じ)。選んだ月へ移る', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(trigger('期間'))
    const dialog = screen.getByRole('dialog', { name: '期間' })
    expect(within(dialog).getByRole('searchbox', { name: '期間を検索' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '2026年' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '2026年6月' }))
    expect(trigger('期間')).toHaveTextContent('2026年6月')
    expect(within(rowOf(plSection(), '食費')).getByText('4,000')).toBeInTheDocument()
  })

  it('期間の選択欄は、今日より先の月を出さない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(trigger('期間'))
    const dialog = screen.getByRole('dialog', { name: '期間' })
    expect(within(dialog).queryByRole('button', { name: '2026年8月' })).toBeNull()
  })

  it('単位が年のときの期間の選択欄は、年を並べる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('年'))
    fireEvent.click(trigger('期間'))
    const dialog = screen.getByRole('dialog', { name: '期間' })
    expect(within(dialog).getByRole('button', { name: '2025年' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: '2026年7月' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: '2025年' }))
    expect(trigger('期間')).toHaveTextContent(/^2025年▾?/)
  })

  it('「期間を指定」を開くと、いまの期間が開始・終了に入り、◀▶と単位は使えなくなる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    expect(trigger('開始')).toHaveTextContent('2026年7月')
    expect(trigger('終了(BSの基準月)')).toHaveTextContent('2026年7月')
    expect(screen.queryByRole('button', { name: '前へ' })).toBeNull()
    expect(periodButton('月')).toBeDisabled()
    expect(periodButton('期間を指定 ▾')).toHaveAttribute('aria-expanded', 'true')
  })

  it('「期間を指定」で開始の月を変えると、複数月の期間で集計する', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    pickFrom('開始', '2026', '2026年6月')
    expect(within(rowOf(plSection(), '食費')).getByText('10,000')).toBeInTheDocument()
  })

  it('「期間を指定」を閉じると、単位と◀▶の期間に戻る', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    pickFrom('開始', '2026', '2026年6月')
    fireEvent.click(periodButton('期間を指定 ▾'))
    expect(screen.queryByRole('button', { name: /^開始:/ })).toBeNull()
    expect(trigger('期間')).toHaveTextContent('2026年7月')
    expect(within(rowOf(plSection(), '食費')).getByText('6,000')).toBeInTheDocument()
  })

  it('「日付で指定」にすると日付の入力に変わり、日単位の期間で集計できる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    selectNoComparison()
    fireEvent.click(periodButton('期間を指定 ▸'))
    fireEvent.click(screen.getByLabelText('日付で指定'))
    fireEvent.change(screen.getByLabelText('開始'), { target: { value: '2026-07-11' } })
    fireEvent.change(screen.getByLabelText('終了(BSの基準日)'), { target: { value: '2026-07-13' } })
    expect(within(plSection()).queryByText('食費')).toBeNull()
    expect(within(rowOf(plSection(), '外食')).getByText('1,500')).toBeInTheDocument()
  })

  it('期間を指定した比較(前期)の見出しは、月の範囲に収まるときは月で書く', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    pickFrom('開始', '2026', '2026年6月')
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousPeriod' } })
    // 6月〜7月(61日)の前期は4/1〜5/31
    expect(within(plSection()).getByRole('columnheader', { name: '2026年6月〜2026年7月' })).toBeInTheDocument()
    expect(within(plSection()).getByRole('columnheader', { name: '2026年4月〜2026年5月' })).toBeInTheDocument()
  })

  it('期間を指定した1か月の比較(前期)は、日数が違っても前の月(6/1〜6/30)になる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousPeriod' } })
    expect(within(plSection()).getByRole('columnheader', { name: '2026年6月' })).toBeInTheDocument()
    expect(within(rowOf(plSection(), '食費')).getByText('4,000')).toBeInTheDocument()
  })

  it('日付で指定した範囲の比較(前期)は、同じ日数の直前の期間になり、日付で書く', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('期間を指定 ▸'))
    fireEvent.click(screen.getByLabelText('日付で指定'))
    fireEvent.change(screen.getByLabelText('開始'), { target: { value: '2026-07-11' } })
    fireEvent.change(screen.getByLabelText('終了(BSの基準日)'), { target: { value: '2026-07-13' } })
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousPeriod' } })
    expect(within(plSection()).getByRole('columnheader', { name: '2026-07-08〜2026-07-10' })).toBeInTheDocument()
  })

  it('比較の選択肢は単位に連動する(月: 前月・前年同月、年: 前年、期間を指定: 前期・前年同期)', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    const options = () => within(screen.getByLabelText('比較')).getAllByRole('option').map((o) => o.textContent)
    expect(options()).toEqual(['なし', '前月', '前年同月'])
    fireEvent.click(periodButton('年'))
    expect(options()).toEqual(['なし', '前年'])
    fireEvent.click(periodButton('期間を指定 ▸'))
    expect(options()).toEqual(['なし', '前期', '前年同期'])
  })

  it('年単位に切り替えたとき、選べない「前年同月」を選んでいたら「なし」に戻す', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousYear' } })
    fireEvent.click(periodButton('年'))
    expect(screen.getByLabelText('比較')).toHaveValue('none')
    expect(within(plSection()).queryByRole('columnheader', { name: '差額' })).toBeNull()
  })
})

describe('AnalysisScreen(最初に開く期間)', () => {
  it('今日の月に仕訳が無くても、最も新しい仕訳の月を開く', async () => {
    renderScreen('2026-10-15')
    await screen.findByRole('heading', { name: '分析' })
    expect(trigger('期間')).toHaveTextContent('2026年7月')
    expect(within(rowOf(plSection(), '食費')).getByText('6,000')).toBeInTheDocument()
  })

  it('そこから▶と「今月」で、今日の月まで進める', async () => {
    renderScreen('2026-10-15')
    await screen.findByRole('heading', { name: '分析' })
    expect(periodButton('次へ')).toBeEnabled()
    fireEvent.click(periodButton('今月'))
    expect(trigger('期間')).toHaveTextContent('2026年10月')
    expect(periodButton('次へ')).toBeDisabled()
    expect(periodButton('今月')).toBeDisabled()
  })

  it('今日より先の日付の仕訳があるときは、その月を開き、「今月」で今日の月へ戻れる', async () => {
    renderScreen('2026-05-15')
    await screen.findByRole('heading', { name: '分析' })
    expect(trigger('期間')).toHaveTextContent('2026年7月')
    expect(periodButton('次へ')).toBeDisabled()
    fireEvent.click(periodButton('今月'))
    expect(trigger('期間')).toHaveTextContent('2026年5月')
    expect(periodButton('次へ')).toBeEnabled()
  })

  it('仕訳が1件も無ければ、今日の月を開く', async () => {
    db.run('DELETE FROM journal_lines')
    db.run('DELETE FROM journal_entries')
    renderScreen('2026-10-15')
    await screen.findByRole('heading', { name: '分析' })
    expect(trigger('期間')).toHaveTextContent('2026年10月')
  })
})

describe('AnalysisScreen(選んだ期間を保つ)', () => {
  it('日付が変わって描き直しても、選んだ期間は最初の月に戻らない', async () => {
    const ui = (today: string) => (
      <I18nextProvider i18n={i18n}>
        <AnalysisScreen repositories={repositories} today={today} />
      </I18nextProvider>
    )
    const { rerender } = render(ui('2026-07-15'))
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('前へ'))
    rerender(ui('2026-07-16'))
    // 読み直しが起きる場合は、終わるのを待ってから確かめる
    await act(async () => {})
    expect(trigger('期間')).toHaveTextContent('2026年6月')
  })

  it('年単位で先の年へ進んでから月に戻しても、上限より先の月にはならない', async () => {
    // 最も新しい仕訳は2026年7月、今日は2027年3月
    renderScreen('2027-03-15')
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(periodButton('年'))
    fireEvent.click(periodButton('次へ'))
    fireEvent.click(periodButton('月'))
    expect(trigger('期間')).toHaveTextContent('2027年3月')
    expect(periodButton('次へ')).toBeDisabled()
  })
})

describe('AnalysisScreen(精算バッチの絞り込み)', () => {
  const bsRow = (name: string) => within(rowOf(bsSection(), name))

  async function pickBatch(optionName: string) {
    fireEvent.click(await screen.findByRole('button', { name: /^精算バッチ/ }))
    const dialog = screen.getByRole('dialog', { name: '精算バッチ' })
    fireEvent.click(within(dialog).getByRole('button', { name: optionName }))
  }

  it('条件バーに精算バッチの欄があり、最初は指定なし', async () => {
    renderScreen()
    expect(await screen.findByRole('button', { name: /^精算バッチ/ })).toHaveTextContent('指定なし')
  })

  it('精算バッチの項目を選ぶと、そのバッチのタグが付いた明細行だけで集計する', async () => {
    renderScreen()
    await pickBatch('忘年会')
    expect(bsRow('立替金').getByText('3,000')).toBeInTheDocument()
  })

  it('精算バッチのグループを選ぶと、配下のバッチの明細行で集計する', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '分析' })
    fireEvent.click(screen.getByRole('button', { name: /^精算バッチ/ }))
    fireEvent.click(screen.getByRole('button', { name: '2026年の精算をすべて選ぶ' }))
    expect(bsRow('立替金').getByText('5,000')).toBeInTheDocument()
  })

  it('「なし(未割当)」を選ぶと、バッチのタグが無い明細行だけで集計し、立替金は出ない', async () => {
    renderScreen()
    await pickBatch('なし(未割当)')
    expect(within(bsSection()).queryByText('立替金')).toBeNull()
    expect(within(bsSection()).getByText('現金')).toBeInTheDocument()
  })

  it('明細行を絞り込んで貸借が合わなくなるときは、不一致の警告を出す(計画Issue #339)', async () => {
    renderScreen()
    // 忘年会のタグが付くのは立替金の行だけなので、資産だけが残る
    await pickBatch('忘年会')
    expect(within(bsSection()).getByRole('status')).toHaveTextContent('貸借が一致していません')
  })

  it('選んだ精算バッチは、科目名を押して出る仕訳行にも適用する', async () => {
    renderScreen()
    await pickBatch('忘年会')
    fireEvent.click(within(bsSection()).getByRole('button', { name: '立替金' }))
    const dialog = screen.getByRole('dialog', { name: '2025年8月〜2026年7月 立替金の増減(1行)' })
    expect(within(dialog).getByText('忘年会の立替')).toBeInTheDocument()
    expect(within(dialog).queryByText('夏旅行の立替')).toBeNull()
  })
})

describe('AnalysisScreen(財務諸表タブ)', () => {
  it('PLに収益・費用を科目グループの階層で表示し、合計と当期純利益を出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    expect(within(rowOf(pl, '生活')).getByText('8,300')).toBeInTheDocument()
    expect(within(rowOf(pl, '食')).getByText('7,500')).toBeInTheDocument()
    expect(within(rowOf(pl, '収益合計')).getByText('250,000')).toBeInTheDocument()
    expect(within(rowOf(pl, '費用合計')).getByText('8,300')).toBeInTheDocument()
    expect(within(rowOf(pl, '当期純利益')).getByText('+241,700')).toBeInTheDocument()
  })

  /** 表の行(tbody の tr)の上からの位置 */
  const rowIndexOf = (section: HTMLElement, name: string) =>
    Array.from(section.querySelectorAll('tbody tr')).indexOf(rowOf(section, name))

  it('PLの区分の合計は、その区分の科目より上に出し、当期純利益は末尾に置く(計画Issue #404)', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    const order = ['収益合計', '給与', '費用合計', '生活', '当期純利益'].map((name) => rowIndexOf(pl, name))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBe(0)
    expect(order[4]).toBe(pl.querySelectorAll('tbody tr').length - 1)
  })

  it('BSの区分の合計は、その区分の科目より上に出し、負債・純資産合計は末尾に置く。損益の累計は純資産合計の下(計画Issue #404)', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    const order = ['資産合計', '現金', '負債合計', '純資産合計', '初期残高', '損益の累計', '負債・純資産合計'].map((name) =>
      rowIndexOf(bs, name),
    )
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBe(0)
    expect(order[6]).toBe(bs.querySelectorAll('tbody tr').length - 1)
  })

  it('グループの開閉ボタンで配下の科目を隠せて、グループの合計は変わらない', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    expect(within(pl).getByText('外食')).toBeInTheDocument()
    fireEvent.click(within(pl).getByRole('button', { name: '食を開閉' }))
    expect(within(pl).queryByText('外食')).toBeNull()
    expect(within(rowOf(pl, '食')).getByText('7,500')).toBeInTheDocument()
  })

  it('BSの基準日は期間の終了日で、資産・負債・純資産を表示し、一致しているときの文は出さない', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    expect(within(bs).getByText('2026-07-31時点')).toBeInTheDocument()
    // 現金は、精算バッチの立替(5,000円・3,000円)を払った分だけ減り、その分が立替金(資産)になる
    expect(within(rowOf(bs, '現金')).getByText('329,700')).toBeInTheDocument()
    expect(within(rowOf(bs, '立替金')).getByText('8,000')).toBeInTheDocument()
    expect(within(rowOf(bs, '資産合計')).getByText('337,700')).toBeInTheDocument()
    expect(within(bs).queryByText(/貸借が一致/)).toBeNull()
  })

  it('BSには、資産と負債・純資産の棒グラフと凡例を出さない(表と同じ数字なので、計画Issue #339)', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    expect(bs.querySelector('.analysis__bs-bars')).toBeNull()
    expect(bs.querySelector('.analysis__legend')).toBeNull()
  })

  it('BSの純資産は、初期残高と損益の累計に分けて表示する', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    selectNoComparison()
    expect(within(rowOf(bs, '初期残高')).getByText('100,000')).toBeInTheDocument()
    expect(within(rowOf(bs, '損益の累計')).getByText('237,700')).toBeInTheDocument()
    expect(within(rowOf(bs, '純資産合計')).getByText('337,700')).toBeInTheDocument()
  })

  /** 行の名前欄(字下げと、三角印の幅の空きを持つ) */
  const nameCellOf = (section: HTMLElement, name: string) =>
    rowOf(section, name).querySelector('.analysis__name') as HTMLElement

  it('科目の行は、三角印と同じ幅の空きを持ち、子が親の名前より深く字下げされる(計画Issue #339)', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })

    // 生活(0段) > 食(1段) > 食費(2段)。科目は三角印の代わりに空きを持つ
    for (const [name, indent, hasSpacer] of [
      ['生活', '0px', false],
      ['食', '16px', false],
      ['食費', '32px', true],
      ['日用品', '16px', true],
      ['給与', '0px', true],
    ] as const) {
      const cell = nameCellOf(pl, name)
      expect(cell.style.paddingLeft).toBe(indent)
      expect(cell.querySelector('.analysis__toggle-spacer') !== null).toBe(hasSpacer)
    }
    // 合計の行には空きを入れない
    expect(nameCellOf(pl, '費用合計').querySelector('.analysis__toggle-spacer')).toBeNull()
  })

  it('損益の累計は、純資産の科目と同じ深さに並べる(計画Issue #339)', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    const cell = nameCellOf(bs, '損益の累計')
    expect(cell.style.paddingLeft).toBe(nameCellOf(bs, '初期残高').style.paddingLeft)
    expect(cell.querySelector('.analysis__toggle-spacer')).not.toBeNull()
  })

  it('グループの行は科目の行と区別し、入れ子のグループはさらに区別する(背景色、計画Issue #339)', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    expect(rowOf(pl, '生活')).toHaveClass('analysis__row--group')
    expect(rowOf(pl, '生活')).not.toHaveClass('analysis__row--nested')
    expect(rowOf(pl, '食')).toHaveClass('analysis__row--group', 'analysis__row--nested')
    expect(rowOf(pl, '食費')).not.toHaveClass('analysis__row--group')
  })

  it('合計の行は色で区別できるので、太い罫線は引かない(計画Issue #339)', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })
    expect(document.querySelectorAll('.analysis__row--strong')).toHaveLength(0)
  })

  it('合計の行(5分類の合計・当期純利益・負債・純資産合計)を、緑の背景と白い文字にする(計画Issue #339)', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })
    const names = Array.from(document.querySelectorAll('.analysis__row--total')).map(
      (row) => row.querySelector('.analysis__name')?.textContent,
    )
    expect(names).toEqual(['収益合計', '費用合計', '当期純利益', '資産合計', '負債合計', '純資産合計', '負債・純資産合計'])
  })

  it('期間を前の月へ動かすと、BSの基準日も変わる', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '貸借対照表(BS)' })
    fireEvent.click(periodButton('前へ'))
    const bs = bsSection()
    expect(within(bs).getByText('2026-06-30時点')).toBeInTheDocument()
    expect(within(rowOf(bs, '現金')).getByText('96,000')).toBeInTheDocument()
  })

  it('比較「前月」を選ぶと、比較列と差額列を出す', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.change(screen.getByLabelText('比較'), { target: { value: 'previousPeriod' } })
    const pl = plSection()
    expect(within(pl).getByRole('columnheader', { name: '差額' })).toBeInTheDocument()
    // 月単位の前期は前月(6月)。比較列の見出しも月で出す
    expect(within(pl).getByRole('columnheader', { name: '2026年6月' })).toBeInTheDocument()
    const food = rowOf(pl, '食費')
    // 食費は6/10の4,000円
    expect(within(food).getByText('6,000')).toBeInTheDocument()
    expect(within(food).getByText('4,000')).toBeInTheDocument()
    expect(within(food).getByText('+2,000')).toBeInTheDocument()
  })

  it('比較なしのときは、差額列を出さない', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })
    selectNoComparison()
    expect(within(plSection()).queryByRole('columnheader', { name: '差額' })).toBeNull()
  })

  it('PLの科目名を押すと、仕訳一覧へは移動せず、期間のその科目の仕訳行をダイアログに出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(1行)' })
    expect(within(dialog).getByRole('row', { name: '合計 6,000' })).toBeInTheDocument()
    expect(within(dialog).getByText('スーパー')).toBeInTheDocument()
  })

  it('ダイアログの仕訳行を押すと、仕訳の詳細を重ねて出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /スーパー/ }))
    const detail = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(within(detail).getByText('2026/07/10')).toBeInTheDocument()
  })

  it('BSの科目名を押すと、選んだ期間が1か月でも、直近12か月のその科目の仕訳行を年つきの日付で出す(計画Issue #339)', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    fireEvent.click(within(bs).getByRole('button', { name: '現金' }))
    const dialog = screen.getByRole('dialog', { name: '2025年8月〜2026年7月 現金の増減(8行)' })
    // 5月の初期残高100,000と6月の食費4,000も含む。7月は +233,700
    expect(within(dialog).getByRole('row', { name: '合計 +329,700' })).toBeInTheDocument()
    expect(within(dialog).getByText('2026/05/01')).toBeInTheDocument()
  })

  it('PLの科目名は、これまでどおり選んだ期間の仕訳行を出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(1行)' })
    expect(within(dialog).getByText('2026/07/10')).toBeInTheDocument()
  })
})

describe('AnalysisScreen(財務諸表の右クリックのメニュー、計画Issue #339)', () => {
  const openPl = async () => {
    renderScreen()
    return screen.findByRole('region', { name: '損益計算書(PL)' })
  }
  const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))
  const isOpen = (pl: HTMLElement, group: string) =>
    within(pl).getByRole('button', { name: `${group}を開閉` }).getAttribute('aria-expanded') === 'true'

  it('グループの行を右クリックして「すべて折りたたむ」を選ぶと、そのグループと子グループが閉じ、「すべて展開」で戻る', async () => {
    const pl = await openPl()
    fireEvent.contextMenu(rowOf(pl, '生活'))
    expect(screen.getByRole('menu', { name: '生活の展開・折りたたみ' })).toBeInTheDocument()
    choose('すべて折りたたむ')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(isOpen(pl, '生活')).toBe(false)

    // 子グループも閉じているので、親だけを開いても中は出ない
    fireEvent.click(within(pl).getByRole('button', { name: '生活を開閉' }))
    expect(isOpen(pl, '食')).toBe(false)

    fireEvent.contextMenu(rowOf(pl, '生活'))
    choose('すべて展開')
    expect(isOpen(pl, '食')).toBe(true)
    expect(within(pl).getByText('食費')).toBeInTheDocument()
  })

  it('合計の行を右クリックすると、表全体の展開・折りたたみだけを出す', async () => {
    const pl = await openPl()
    fireEvent.contextMenu(rowOf(pl, '費用合計'))
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'すべてのグループを展開',
      'すべてのグループを折りたたむ',
    ])
    choose('すべてのグループを折りたたむ')
    expect(isOpen(pl, '生活')).toBe(false)
    expect(within(pl).queryByText('食費')).toBeNull()

    fireEvent.contextMenu(rowOf(pl, '費用合計'))
    choose('すべてのグループを展開')
    expect(within(pl).getByText('食費')).toBeInTheDocument()
  })

  it('科目の行の右クリックは、ブラウザの標準のメニューのままにする', async () => {
    const pl = await openPl()
    expect(fireEvent.contextMenu(rowOf(pl, '食費'))).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('グループの行では、Shift+F10でもメニューを開ける', async () => {
    const pl = await openPl()
    fireEvent.keyDown(within(pl).getByRole('button', { name: '食を開閉' }), { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu', { name: '食の展開・折りたたみ' })).toBeInTheDocument()
  })
})

describe('AnalysisScreen(比較の既定と、仕訳行ダイアログの当期｜比較期の切替、計画Issue #409)', () => {
  /** ダイアログの当期｜比較期の切替(期間名のボタン2つ) */
  const lineSwitch = (dialog: HTMLElement) => within(dialog).queryByRole('group', { name: '表示する期間' })

  it('開いた直後から、比較は「前月」になり、比較列と差額列を出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    expect(screen.getByLabelText('比較')).toHaveValue('previousPeriod')
    expect(within(pl).getByRole('columnheader', { name: '差額' })).toBeInTheDocument()
    expect(within(pl).getByRole('columnheader', { name: '2026年6月' })).toBeInTheDocument()
  })

  it('比較で「なし」を選ぶと比較列が消え、期間を動かしても「なし」のまま保たれる', async () => {
    renderScreen()
    await screen.findByRole('region', { name: '損益計算書(PL)' })
    selectNoComparison()
    fireEvent.click(periodButton('前へ'))
    expect(screen.getByLabelText('比較')).toHaveValue('none')
    expect(within(plSection()).queryByRole('columnheader', { name: '差額' })).toBeNull()
  })

  it('PLの科目の仕訳行ダイアログは、最初は当期で、切替を押すと比較期(前月)の仕訳行とタイトルに替わる', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(1行)' })
    const group = lineSwitch(dialog)!
    expect(within(group).getByRole('button', { name: '2026年7月' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: '2026年6月' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(within(group).getByRole('button', { name: '2026年6月' }))
    const compare = screen.getByRole('dialog', { name: '2026年6月 食費(1行)' })
    expect(within(compare).getByText('食費(前月)')).toBeInTheDocument()
    expect(within(compare).queryByText('スーパー')).toBeNull()
    expect(within(lineSwitch(compare)!).getByRole('button', { name: '2026年6月' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('BSの科目の比較期は、比較期の終了日までの直近12か月の増減を出す', async () => {
    renderScreen()
    const bs = await screen.findByRole('region', { name: '貸借対照表(BS)' })
    fireEvent.click(within(bs).getByRole('button', { name: '現金' }))
    const dialog = screen.getByRole('dialog', { name: '2025年8月〜2026年7月 現金の増減(8行)' })
    fireEvent.click(within(lineSwitch(dialog)!).getByRole('button', { name: '2026年6月' }))
    // 6月末まで: 5月の初期残高100,000と6月の食費4,000だけ。7月の取引は含まない
    const compare = screen.getByRole('dialog', { name: '2025年7月〜2026年6月 現金の増減(2行)' })
    expect(within(compare).getByRole('row', { name: '合計 +96,000' })).toBeInTheDocument()
    expect(within(compare).queryByText('スーパー')).toBeNull()
  })

  it('比較が「なし」のときは、ダイアログに切替を出さず、当期の仕訳行だけを出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    selectNoComparison()
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    const dialog = screen.getByRole('dialog', { name: '2026年7月 食費(1行)' })
    expect(lineSwitch(dialog)).toBeNull()
  })

  it('ダイアログを閉じて開き直すと、比較期を見ていても当期に戻る', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    fireEvent.click(within(lineSwitch(screen.getByRole('dialog'))!).getByRole('button', { name: '2026年6月' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    fireEvent.click(within(pl).getByRole('button', { name: '食費' }))
    expect(screen.getByRole('dialog', { name: '2026年7月 食費(1行)' })).toBeInTheDocument()
  })

  it('比較期に仕訳が無いときは、切替先に「該当なし」の表示を出す', async () => {
    renderScreen()
    const pl = await screen.findByRole('region', { name: '損益計算書(PL)' })
    // 給与は6月に仕訳が無い
    fireEvent.click(within(pl).getByRole('button', { name: '給与' }))
    fireEvent.click(within(lineSwitch(screen.getByRole('dialog'))!).getByRole('button', { name: '2026年6月' }))
    const compare = screen.getByRole('dialog', { name: '2026年6月 給与(0行)' })
    expect(within(compare).getByText('該当する仕訳はありません')).toBeInTheDocument()
  })
})
