// @vitest-environment jsdom
/**
 * 割勘・精算画面(SplitSettleScreen、計画Issue #153)のコンポーネントテスト。
 * 「割勘」「下書き」「精算」「履歴」の4タブ(計画Issue #410で下書きを足した)が画面遷移なしで切り替わること、開くタブを指定できること、読み込み中の表示、
 * 書き込みのあとにデータを読み直すことを、インメモリの偽Repository(vi.fn)で検証する。
 * 割勘タブの絞り込み欄の開閉(計画Issue #266、初期は閉・タブの行のアイコンボタン・条件の保持と件数バッジ)も検証する。
 * 履歴タブ(計画Issue #268)は、タブの並び・精算の右どなりであること・絞り込みボタンを出さないことを検証する。
 * 精算タブには、クローズ済みなのに残高があるバッチの数を赤丸で出す(計画Issue #249)ことを検証する。
 * 各タブの中身は SplitTab・SettleTab・SplitHistoryTab のテストで検証する。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '../../infrastructure/i18n/i18n'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import { SplitSettleScreen } from './SplitSettleScreen'
import type { SplitSettleRepositories } from './splitSettleData'

afterEach(cleanup)

function makeRepositories(drafts: ExpenseSplitDraft[] = []) {
  const accounts = [
    { id: 1, name: '食費', category: 'expense', isActive: true, isSystemManaged: false, accountGroupId: null, sortOrder: 1 },
    { id: 2, name: '普通預金', category: 'asset', isActive: true, isSystemManaged: false, accountGroupId: null, sortOrder: 2 },
    { id: 3, name: '立替金', category: 'asset', isActive: true, isSystemManaged: true, accountGroupId: null, sortOrder: 3 },
    { id: 4, name: '未払金', category: 'liability', isActive: true, isSystemManaged: true, accountGroupId: null, sortOrder: 4 },
  ]
  const entry = {
    id: 1,
    entryDate: '2026-10-05',
    memo: 'ランチ',
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    createdAt: '',
    updatedAt: '',
    lines: [
      { id: 11, journalEntryId: 1, accountId: 1, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'debit', amount: 1200, createdAt: '' },
      { id: 12, journalEntryId: 1, accountId: 2, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'credit', amount: 1200, createdAt: '' },
    ],
  } as JournalEntry
  const repositories = {
    journalEntryRepository: {
      findAll: vi.fn(async () => [entry]),
      create: vi.fn(async () => ({ id: 500 }) as JournalEntry),
      update: vi.fn(),
      delete: vi.fn(),
    },
    journalEntryLinkGroupRepository: { findAllMemberships: vi.fn(async () => []), linkAllAnchors: vi.fn(async () => {}) },
    accountRepository: { findAll: vi.fn(async () => accounts) },
    accountGroupRepository: { findAll: vi.fn(async () => []) },
    counterpartyRepository: { findAll: vi.fn(async () => []), create: vi.fn() },
    counterpartyGroupRepository: { findAll: vi.fn(async () => []) },
    projectRepository: { findAll: vi.fn(async () => []) },
    projectGroupRepository: { findAll: vi.fn(async () => []) },
    householdMemberRepository: {
      findAll: vi.fn(async () => [
        { id: 1, name: '夫' },
        { id: 2, name: '妻' },
      ]),
    },
    settlementBatchGroupRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 300, name: input.name })) },
    settlementBatchRepository: {
      findAll: vi.fn(async () => []),
      create: vi.fn(async (input: { name: string }) => ({ id: 77, name: input.name })),
      update: vi.fn(),
      findCloseEntryIds: vi.fn(async (): Promise<number[]> => []),
    },
    expenseSplitDraftRepository: {
      findAll: vi.fn(async () => drafts),
      findRecordedEntryIds: vi.fn(async (): Promise<number[]> => []),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(async () => {}),
    },
  }
  return repositories
}

function renderScreen(
  props: {
    initialTab?: 'split' | 'drafts' | 'settle' | 'history'
    initialSettleBatchId?: number | null
    onSettleBatchChange?: (id: number | null) => void
    drafts?: ExpenseSplitDraft[]
  } = {},
) {
  const { drafts, ...screenProps } = props
  const repositories = makeRepositories(drafts)
  render(
    <SplitSettleScreen
      repositories={repositories as unknown as SplitSettleRepositories}
      today="2026-10-31"
      {...screenProps}
    />,
  )
  return { repositories }
}

describe('SplitSettleScreen: 絞り込み欄の開閉(計画Issue #266)', () => {
  it('割勘タブの絞り込み欄は初期状態で閉じていて、タブの行のアイコンのボタンで開閉できる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '絞り込みを開く' }))
    expect(screen.getByRole('search', { name: '仕訳の絞り込み' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '絞り込みを閉じる' }))
    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()
  })

  it('開閉ボタンは「割勘する仕訳を探す」の見出しの行にあり、タブ(tablist)の中にはない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    const tabs = screen.getByRole('tablist', { name: '割勘・下書き・精算・履歴' })
    const toggle = screen.getByRole('button', { name: '絞り込みを開く' })
    const heading = screen.getByRole('heading', { name: /割勘する仕訳を探す/ })
    expect(heading.parentElement).toContainElement(toggle)
    expect(tabs).not.toContainElement(toggle)
  })

  it('入力した条件は、閉じても、精算タブへ移って戻っても保たれ、ボタンの件数バッジで絞り込み中だと分かる', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    fireEvent.click(screen.getByRole('button', { name: '絞り込みを開く' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: 'ランチ' } })
    fireEvent.click(screen.getByRole('button', { name: /^絞り込みを閉じる/ }))
    expect(screen.getByRole('button', { name: '絞り込みを開く(1件適用中)' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: '精算' }))
    fireEvent.click(screen.getByRole('tab', { name: '割勘' }))

    fireEvent.click(screen.getByRole('button', { name: /^絞り込みを開く/ }))
    expect(screen.getByRole('searchbox', { name: '摘要で検索' })).toHaveValue('ランチ')
  })

  it('精算タブのバッチ一覧には、絞り込みボタンを出さない', async () => {
    renderScreen({ initialTab: 'settle' })
    await screen.findByRole('heading', { name: '割勘・精算' })
    expect(screen.queryByRole('button', { name: /^絞り込みを(開く|閉じる)/ })).not.toBeInTheDocument()
  })
})

describe('SplitSettleScreen: 精算タブの作業画面(計画Issue #342)', () => {
  /** 精算バッチが1つある状態。バッチの行(未収金・未払金)は無く、作業画面だけを確かめる */
  function renderWithBatch(props: Parameters<typeof renderScreen>[0] = {}) {
    const repositories = makeRepositories()
    repositories.settlementBatchRepository.findAll = vi.fn(async () => [
      { id: 7, name: '10月の飲み会', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' },
    ]) as never
    const onSettleBatchChange = vi.fn()
    render(
      <SplitSettleScreen
        repositories={repositories as unknown as SplitSettleRepositories}
        today="2026-10-31"
        onSettleBatchChange={onSettleBatchChange}
        {...props}
      />,
    )
    return { onSettleBatchChange }
  }

  it('精算タブはバッチの一覧から始まり、バッチを開くと、タブの行の右端に絞り込みボタンが出る。一覧へ戻ると消える', async () => {
    const { onSettleBatchChange } = renderWithBatch({ initialTab: 'settle' })
    await screen.findByRole('region', { name: '精算バッチ一覧' })
    expect(screen.queryByRole('button', { name: /^絞り込みを(開く|閉じる)/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '10月の飲み会' }))
    expect(screen.getByRole('region', { name: '精算の対象' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '絞り込みを開く' })).toBeInTheDocument()
    expect(onSettleBatchChange).toHaveBeenLastCalledWith(7)

    fireEvent.click(screen.getByRole('button', { name: '← バッチ一覧' }))
    expect(screen.queryByRole('button', { name: /^絞り込みを(開く|閉じる)/ })).not.toBeInTheDocument()
    expect(onSettleBatchChange).toHaveBeenLastCalledWith(null)
  })

  it('initialSettleBatchId を渡すと、最初から、そのバッチの作業画面を開く(URLの batch から来たとき)', async () => {
    renderWithBatch({ initialTab: 'settle', initialSettleBatchId: 7 })

    expect(await screen.findByRole('region', { name: '精算の対象' })).toBeInTheDocument()
  })

  it('絞り込みボタンで、「精算する仕訳を探す」の絞り込み欄を開閉できる', async () => {
    renderWithBatch({ initialTab: 'settle', initialSettleBatchId: 7 })
    await screen.findByRole('region', { name: '精算の対象' })
    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '絞り込みを開く' }))
    expect(screen.getByRole('search', { name: '仕訳の絞り込み' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '絞り込みを閉じる' }))
    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()
  })
})

describe('SplitSettleScreen', () => {
  it('読み込みが終わるまで読み込み中を表示し、終わると割勘タブを出す', async () => {
    renderScreen()

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中')
    // 共通の読み込み中の表示(LoadingText)で出す(計画Issue #421)
    expect(screen.getByRole('status')).toHaveClass('loading-text')
    expect(await screen.findByRole('heading', { name: '割勘・精算' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '割勘' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: '割勘する行' })).toBeInTheDocument()
  })

  it('「精算」タブに切り替えると精算バッチの一覧を出し、画面遷移はしない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })

    fireEvent.click(screen.getByRole('tab', { name: '精算' }))

    expect(screen.getByRole('tab', { name: '精算' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('region', { name: '割勘する行' })).not.toBeInTheDocument()
    expect(screen.getByText('精算バッチはまだありません。割勘を記録すると作られます。')).toBeInTheDocument()
  })

  it('initialTab に settle を渡すと、最初から精算タブを開く', async () => {
    renderScreen({ initialTab: 'settle' })

    expect(await screen.findByRole('tab', { name: '精算' })).toHaveAttribute('aria-selected', 'true')
  })

  it('割勘を記録したあとは、データを読み直して最新の状態にする', async () => {
    const { repositories } = renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    expect(repositories.journalEntryRepository.findAll).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('checkbox', { name: '借方の食費の行を選択' }))
    fireEvent.click(screen.getAllByRole('button', { name: /^分担相手/ })[0])
    fireEvent.click(screen.getByRole('button', { name: '妻' }))
    fireEvent.click(screen.getAllByRole('button', { name: /^分担相手/ })[1])
    fireEvent.click(within(screen.getByRole('dialog', { name: /分担相手/ })).getByRole('button', { name: '夫' }))
    // 案件は必須。まだ案件が無いので、その場で追加する(計画Issue #340)
    fireEvent.click(screen.getByRole('button', { name: /^案件/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '案件' })).getByRole('button', { name: '+ 案件を追加' }))
    fireEvent.change(screen.getByLabelText('案件名'), { target: { value: 'ランチ' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await screen.findByRole('button', { name: '案件: ランチ' })
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.findAll).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('割勘を記録しました')).toBeInTheDocument()
  })
})

describe('SplitSettleScreen: 履歴タブ(計画Issue #268)', () => {
  it('履歴は精算の右どなり(末尾)にある', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })

    const names = screen.getAllByRole('tab').map((tab) => tab.textContent)
    expect(names.slice(-2)).toEqual(['精算', '履歴'])
  })

  it('「履歴」タブに切り替えると過去の割勘を出し、割勘する行は出さない。画面遷移はしない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })

    fireEvent.click(screen.getByRole('tab', { name: '履歴' }))

    expect(screen.getByRole('tab', { name: '履歴' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: '割勘履歴' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '過去の割勘' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '割勘する行' })).not.toBeInTheDocument()
  })

  it('割勘タブには、過去の割勘を出さない', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })

    expect(screen.queryByRole('region', { name: '割勘履歴' })).not.toBeInTheDocument()
  })

  it('initialTab に history を渡すと、最初から履歴タブを開く', async () => {
    renderScreen({ initialTab: 'history' })

    expect(await screen.findByRole('tab', { name: '履歴' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: '割勘履歴' })).toBeInTheDocument()
  })

  it('履歴タブには、絞り込みボタンを出さない。割勘タブへ戻すと条件は保たれている', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    fireEvent.click(screen.getByRole('button', { name: '絞り込みを開く' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: 'ランチ' } })

    fireEvent.click(screen.getByRole('tab', { name: '履歴' }))
    expect(screen.queryByRole('button', { name: /^絞り込みを(開く|閉じる)/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: '割勘' }))
    expect(screen.getByRole('searchbox', { name: '摘要で検索' })).toHaveValue('ランチ')
  })
})

describe('SplitSettleScreen: 精算タブの赤丸(計画Issue #249)', () => {
  /** クローズ済みのバッチ(id 9)に、残高(立替金の借方500)が付いている状態の画面を開く */
  function renderWithClosedBatch(balance: number) {
    const repositories = makeRepositories()
    const batch = { id: 9, name: '旅行', type: 'expense_splitting', counterpartyId: null, isActive: false, createdAt: '', updatedAt: '' }
    repositories.settlementBatchRepository.findAll = vi.fn(async () => [batch]) as never
    const [entry] = [{ id: 40, entryDate: '2026-10-06', memo: '旅行の立替', comment: null, currency: 'JPY', sourceType: 'manual', householdMemberId: 1, createdAt: '', updatedAt: '',
      lines: [
        { id: 401, journalEntryId: 40, accountId: 3, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: 9, side: 'debit', amount: 500, createdAt: '' },
        { id: 402, journalEntryId: 40, accountId: 2, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side: 'credit', amount: 500, createdAt: '' },
        ...(balance === 0
          ? [{ id: 403, journalEntryId: 40, accountId: 3, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: 9, side: 'credit', amount: 500, createdAt: '' }]
          : []),
      ],
    }]
    repositories.journalEntryRepository.findAll = vi.fn(async () => [entry]) as never
    render(<SplitSettleScreen repositories={repositories as unknown as SplitSettleRepositories} today="2026-10-31" />)
  }

  it('クローズ済みなのに残高があるバッチの数を、精算タブに赤丸で出す', async () => {
    renderWithClosedBatch(500)

    const tab = await screen.findByRole('tab', { name: /^精算/ })
    expect(within(tab).getByText('1')).toBeInTheDocument()
    expect(tab).toHaveAccessibleName('精算、精算済みなのに残高があるバッチが1件')
  })

  it('クローズ済みで残高が0のバッチだけのときは、赤丸を出さない', async () => {
    renderWithClosedBatch(0)

    const tab = await screen.findByRole('tab', { name: '精算' })
    expect(within(tab).queryByText('1')).not.toBeInTheDocument()
  })

  it('割勘タブと履歴タブには、赤丸を出さない', async () => {
    renderWithClosedBatch(500)

    await screen.findByRole('tab', { name: /^精算/ })
    expect(screen.getByRole('tab', { name: '割勘' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '履歴' })).toBeInTheDocument()
  })
})

describe('SplitSettleScreen: 下書きタブ(計画Issue #410)', () => {
  const draft = (id: number, memo: string): ExpenseSplitDraft => ({
    id,
    origin: 'manual',
    createdAt: '2026-12-16 00:00:00',
    updatedAt: '2026-12-16 00:12:00',
    snapshot: {
      version: 1,
      sourceLineIds: [11],
      allocationMode: 'ratio',
      participants: [
        { kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
        { kind: 'householdMember', targetId: 2, ratioInput: '50', amountInput: '' },
      ],
      caseGroupId: null,
      batchPicks: {},
      memo,
      bookkeeperMemberId: null,
      summary: { caseName: '', memo, partnerLabel: '夫 50% / 妻 50%', totalAmount: 1200 },
    },
  })

  it('タブは「割勘・下書き・精算・履歴」の順に並ぶ', async () => {
    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })

    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['割勘', '下書き', '精算', '履歴'])
  })

  it('下書きがあるときだけ、下書きタブに件数を灰色の数で出す(精算タブの警告の赤丸とは別)', async () => {
    renderScreen({ drafts: [draft(1, 'a'), draft(2, 'b')] })
    await screen.findByRole('heading', { name: '割勘・精算' })

    expect(screen.getByRole('tab', { name: /^下書き/ })).toHaveTextContent('下書き2')
    expect(screen.getByLabelText('、下書きが2件')).toHaveClass('split-settle__count')
    cleanup()

    renderScreen()
    await screen.findByRole('heading', { name: '割勘・精算' })
    expect(screen.getByRole('tab', { name: '下書き' })).toHaveTextContent(/^下書き$/)
  })

  it('下書きタブを開くと、下書きの一覧が出る', async () => {
    renderScreen({ drafts: [draft(1, '焼肉')] })
    await screen.findByRole('heading', { name: '割勘・精算' })

    fireEvent.click(screen.getByRole('tab', { name: /^下書き/ }))

    expect(within(screen.getByRole('region', { name: '割勘の下書き' })).getByText('焼肉')).toBeInTheDocument()
  })

  it('「再開」を押すと割勘タブへ移り、下書きの入力が戻って「下書きを再開中」と出る', async () => {
    renderScreen({ drafts: [draft(1, '焼肉')] })
    await screen.findByRole('heading', { name: '割勘・精算' })
    fireEvent.click(screen.getByRole('tab', { name: /^下書き/ }))

    fireEvent.click(screen.getByRole('button', { name: '再開' }))

    expect(screen.getByRole('tab', { name: '割勘' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('摘要')).toHaveValue('焼肉')
    expect(screen.getByText(/^下書きを再開中/)).toBeInTheDocument()
  })

  it('再開したまま別のタブへ移って戻ると、再開は終わり、入力は空に戻る(下書きは残る)', async () => {
    const { repositories } = renderScreen({ drafts: [draft(1, '焼肉')] })
    await screen.findByRole('heading', { name: '割勘・精算' })
    fireEvent.click(screen.getByRole('tab', { name: /^下書き/ }))
    fireEvent.click(screen.getByRole('button', { name: '再開' }))

    fireEvent.click(screen.getByRole('tab', { name: '履歴' }))
    fireEvent.click(screen.getByRole('tab', { name: '割勘' }))

    expect(screen.getByLabelText('摘要')).toHaveValue('')
    expect(screen.queryByText(/^下書きを再開中/)).not.toBeInTheDocument()
    expect(repositories.expenseSplitDraftRepository.delete).not.toHaveBeenCalled()
  })

  it('下書きを破棄すると、データを読み直して一覧から消える', async () => {
    const { repositories } = renderScreen({ drafts: [draft(1, '焼肉')] })
    await screen.findByRole('heading', { name: '割勘・精算' })
    fireEvent.click(screen.getByRole('tab', { name: /^下書き/ }))
    repositories.expenseSplitDraftRepository.findAll.mockResolvedValue([])

    fireEvent.click(screen.getByRole('button', { name: '破棄' }))
    fireEvent.click(screen.getByRole('button', { name: '本当に破棄する' }))

    await waitFor(() => expect(screen.getByText('下書きはありません')).toBeInTheDocument())
  })

  it('下書きのRepositoryが無いときは、下書きタブを出さない', async () => {
    const repositories = makeRepositories()
    render(<SplitSettleScreen repositories={{ ...repositories, expenseSplitDraftRepository: undefined } as unknown as SplitSettleRepositories} today="2026-10-31" />)
    await screen.findByRole('heading', { name: '割勘・精算' })

    expect(screen.queryByRole('tab', { name: /^下書き/ })).not.toBeInTheDocument()
  })
})
