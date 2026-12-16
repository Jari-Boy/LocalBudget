// @vitest-environment jsdom
/**
 * 履歴タブ(SplitHistoryTab、計画Issue #268)のコンポーネントテスト。割勘タブの最下部にあった「過去の割勘」を、
 * 画面最上位の「履歴」タブに移したもの。
 * これまでの割勘が参加者・割勘の総額・状態つきで出ること、「未精算」「精算済み」で分かれること、摘要から詳細ダイアログが開くこと、
 * 取り消しは確認ダイアログ(下書きに戻す・完全に削除する・キャンセル。計画Issue #410)で選び、仕訳を削除し、紐づく仕訳が0件になった精算バッチも削除すること、
 * 実行中は二重に押せず、完了を知らせること、入力のスナップショットが無い古い割勘は下書きに戻せない2択になること、
 * 件数が150件を超えるときは150件ずつのページ送り(表の上下に置く)で出すことを、インメモリの偽Repository(vi.fn)で検証する。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { SettlementBatchGroupsContext } from '../master/SettlementBatchGroupsContext'
import { SplitHistoryTab } from './SplitHistoryTab'
import type { SplitSettleData, SplitSettleRepositories } from './splitSettleData'

afterEach(cleanup)

function account(id: number, name: string, category: Account['category'], isSystemManaged = false): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  }
}

const accounts = [
  account(1, '食費', 'expense'),
  account(2, '普通預金', 'asset'),
  account(3, '立替金', 'asset', true),
  account(4, '未払金', 'liability', true),
  account(5, '給与', 'revenue'),
]

function line(
  id: number,
  entryId: number,
  side: 'debit' | 'credit',
  accountId: number,
  amount: number,
  overrides: Partial<JournalLine> = {},
): JournalLine {
  return {
    id,
    journalEntryId: entryId,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
    ...overrides,
  }
}

function entry(id: number, date: string, memo: string, sourceType: JournalEntry['sourceType'], lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate: date,
    memo,
    comment: null,
    currency: 'JPY',
    sourceType,
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines,
  }
}

function makeData(extraEntries: JournalEntry[] = []): SplitSettleData {
  return {
    entries: [
      entry(1, '2026-10-05', 'ランチ', 'manual', [line(11, 1, 'debit', 1, 1200), line(12, 1, 'credit', 2, 1200)]),
      entry(2, '2026-10-03', '10月の給与', 'manual', [line(21, 2, 'debit', 2, 300000), line(22, 2, 'credit', 5, 300000)]),
      ...extraEntries,
    ],
    accounts,
    accountGroups: [],
    counterparties: [{ id: 9, name: '友人A', isActive: true } as never],
    counterpartyGroups: [],
    projects: [],
    projectGroups: [],
    members: [
      { id: 1, name: '夫' },
      { id: 2, name: '妻' },
    ] as never,
    batches: [],
    memberships: [],
    sourceLinks: [],
    closeEntries: [],
    drafts: [],
    recordedSnapshotEntryIds: [],
  }
}

function setup(
  data: SplitSettleData,
  groups: readonly SettlementBatchGroup[] = [],
  onOpenJournalEntry?: (entryId: number) => void,
  withDraftRepository = true,
) {
  const repositories = {
    journalEntryRepository: { delete: vi.fn(async () => {}), update: vi.fn(async () => ({}) as JournalEntry) },
    settlementBatchRepository: { delete: vi.fn(async () => {}), create: vi.fn() },
    expenseSplitDraftRepository: { promoteRecordedToDraft: vi.fn(async () => ({ id: 1 })) },
  }
  const onChanged = vi.fn(async () => {})
  render(
    <SettlementBatchGroupsContext.Provider value={groups}>
      <SplitHistoryTab
        data={data}
        repositories={(withDraftRepository ? repositories : { ...repositories, expenseSplitDraftRepository: undefined }) as unknown as SplitSettleRepositories}
        onChanged={onChanged}
        onOpenJournalEntry={onOpenJournalEntry}
      />
    </SettlementBatchGroupsContext.Provider>,
  )
  return { repositories, onChanged }
}

const splitEntry = () =>
  entry(3, '2026-10-30', 'ランチの割勘', 'expense_splitting', [
    line(31, 3, 'debit', 1, 600, { householdMemberId: 2 }),
    line(32, 3, 'debit', 3, 600, { householdMemberId: 1, settlementBatchId: 7 }),
    line(33, 3, 'credit', 1, 600, { householdMemberId: 1 }),
    line(34, 3, 'credit', 4, 600, { householdMemberId: 2, settlementBatchId: 7 }),
  ])

/** 元の仕訳(id 1)と割勘(id 3)を関連づけ、必要なら割勘のバッチ7を精算し切った状態にする */
function historyData(settled: boolean): SplitSettleData {
  const data = makeData([
    splitEntry(),
    ...(settled
      ? [
          entry(4, '2026-11-02', '妻から振込', 'manual', [
            line(41, 4, 'debit', 2, 600),
            line(42, 4, 'credit', 3, 600, { householdMemberId: 1, settlementBatchId: 7 }),
            line(43, 4, 'debit', 4, 600, { householdMemberId: 2, settlementBatchId: 7 }),
            line(44, 4, 'credit', 2, 600),
          ]),
        ]
      : []),
  ])
  data.memberships = [
    { id: 1, linkGroupId: 1, journalEntryId: 1, createdAt: '' },
    { id: 2, linkGroupId: 1, journalEntryId: 3, createdAt: '' },
  ] as never
  return data
}

/** 未精算の割勘が count 件ある状態。割勘「割勘0」〜「割勘{count-1}」は同じ日付で、id の大きい(番号の大きい)ものが上に並ぶ */
function manySplitsData(count: number): SplitSettleData {
  const data = makeData()
  const memberships: { id: number; linkGroupId: number; journalEntryId: number; createdAt: string }[] = []
  for (let i = 0; i < count; i++) {
    const originalId = 100 + i
    const splitId = 1000 + i
    data.entries.push(
      entry(originalId, '2026-09-01', `支出${i}`, 'manual', [
        line(originalId * 10 + 1, originalId, 'debit', 1, 1000),
        line(originalId * 10 + 2, originalId, 'credit', 2, 1000),
      ]),
      entry(splitId, '2026-10-30', `割勘${i}`, 'expense_splitting', [
        line(splitId * 10 + 1, splitId, 'debit', 1, 500, { householdMemberId: 2 }),
        line(splitId * 10 + 2, splitId, 'debit', 3, 500, { householdMemberId: 1, settlementBatchId: 7 }),
        line(splitId * 10 + 3, splitId, 'credit', 1, 500, { householdMemberId: 1 }),
        line(splitId * 10 + 4, splitId, 'credit', 4, 500, { householdMemberId: 2, settlementBatchId: 7 }),
      ]),
    )
    memberships.push(
      { id: i * 2 + 1, linkGroupId: i + 1, journalEntryId: originalId, createdAt: '' },
      { id: i * 2 + 2, linkGroupId: i + 1, journalEntryId: splitId, createdAt: '' },
    )
  }
  data.memberships = memberships as never
  return data
}

describe('SplitHistoryTab: 表示', () => {
  it('履歴には「過去の割勘」の見出しをつけ、過去の記録であることを示す', () => {
    setup(historyData(false))

    const history = screen.getByRole('region', { name: '割勘履歴' })
    expect(within(history).getByRole('heading', { name: '過去の割勘' })).toBeInTheDocument()
  })

  it('これまでの割勘を、参加者・割勘の総額・状態つきで表示する', () => {
    setup(historyData(false))

    const history = screen.getByRole('region', { name: '割勘履歴' })
    const row = within(history).getByText('ランチの割勘').closest('tr')!
    expect(within(row).getByText('夫、妻')).toBeInTheDocument()
    expect(within(row).getByText(formatCurrency(1200, 'JPY'))).toBeInTheDocument()
    expect(within(row).getByText('未精算')).toBeInTheDocument()
  })

  it('「未精算」「精算済み」で分かれ、既定では未精算だけを出し、件数をボタンに表示する', () => {
    setup(historyData(false))

    const history = screen.getByRole('region', { name: '割勘履歴' })
    expect(within(history).getByRole('button', { name: '未精算 1' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(history).getByRole('button', { name: '精算済み 0' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(history).getByText('ランチの割勘')).toBeInTheDocument()

    fireEvent.click(within(history).getByRole('button', { name: '精算済み 0' }))
    expect(within(history).queryByText('ランチの割勘')).not.toBeInTheDocument()
    expect(within(history).getByText('精算済みの割勘はありません')).toBeInTheDocument()
  })

  it('精算し切った割勘は「精算済み」に分かれ、「未精算」には出ない', () => {
    setup(historyData(true))

    const history = screen.getByRole('region', { name: '割勘履歴' })
    expect(within(history).queryByText('ランチの割勘')).not.toBeInTheDocument()
    fireEvent.click(within(history).getByRole('button', { name: '精算済み 1' }))
    expect(within(history).getByText('ランチの割勘')).toBeInTheDocument()
  })

  it('摘要を押すと、仕訳画面へ移動せず、その割勘仕訳の詳細をダイアログで表示し、閉じられる', () => {
    setup(historyData(false))

    fireEvent.click(screen.getByRole('button', { name: 'ランチの割勘' }))

    const dialog = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(dialog).toHaveTextContent('2026/10/30')
    expect(dialog).toHaveTextContent('ランチの割勘')
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
  })
})

describe('SplitHistoryTab: 詳細から仕訳一覧へ移動(計画Issue #391)', () => {
  it('詳細の「この仕訳に移動」を押すと、その仕訳のidで移動先を呼ぶ。渡さないときはボタンを出さない', () => {
    const onOpenJournalEntry = vi.fn()
    setup(historyData(false), [], onOpenJournalEntry)
    fireEvent.click(screen.getByRole('button', { name: 'ランチの割勘' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳に移動' }))
    expect(onOpenJournalEntry).toHaveBeenCalledWith(3)
    cleanup()

    setup(historyData(false))
    fireEvent.click(screen.getByRole('button', { name: 'ランチの割勘' }))
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).not.toBeInTheDocument()
  })
})

describe('SplitHistoryTab: 詳細からの仕訳の編集(計画Issue #382)', () => {
  const openDetail = () => fireEvent.click(screen.getByRole('button', { name: 'ランチの割勘' }))

  it('詳細ダイアログに「この仕訳を編集」を出し、押すと、詳細を閉じて、画面は変えずに仕訳の編集ダイアログを開く', () => {
    setup(historyData(false))
    openDetail()

    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳を編集' }))

    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('ランチの割勘')).toBeInTheDocument()
    // 履歴の表(開いていたタブの中身)はそのまま
    expect(screen.getByRole('region', { name: '割勘履歴' })).toBeInTheDocument()
  })

  it('編集ダイアログで保存すると、仕訳のidで update を呼び、データを読み直して閉じる', async () => {
    const { repositories, onChanged } = setup(historyData(false))
    openDetail()
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳を編集' }))
    fireEvent.change(screen.getByDisplayValue('ランチの割勘'), { target: { value: 'ランチ代の割勘' } })

    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).not.toBeInTheDocument())
    expect(repositories.journalEntryRepository.update).toHaveBeenCalledWith(3, expect.objectContaining({ memo: 'ランチ代の割勘' }))
    expect(onChanged).toHaveBeenCalled()
  })
})

describe('SplitHistoryTab: 行全体のクリック', () => {
  it('行の摘要以外(参加者の欄など)を押しても詳細ダイアログが開く', () => {
    setup(historyData(false))

    fireEvent.click(screen.getByText('夫、妻'))

    expect(screen.getByRole('dialog', { name: '仕訳の詳細' })).toHaveTextContent('ランチの割勘')
  })

  it('取り消しのボタンを押しても、詳細ダイアログは開かない', () => {
    setup(historyData(false))

    fireEvent.click(screen.getByRole('button', { name: 'この割勘を取り消す' }))

    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
  })
})

describe('SplitHistoryTab: 割勘の取り消しと精算バッチ', () => {
  /** 入力のスナップショットを持たない(v20以前に記録した)割勘 */
  const openCancelDialog = () => fireEvent.click(screen.getByRole('button', { name: 'この割勘を取り消す' }))
  const dialog = () => screen.getByRole('dialog', { name: '割勘を取り消しますか?' })
  const withSnapshot = () => {
    const data = historyData(false)
    data.recordedSnapshotEntryIds = [3]
    return data
  }
  const batch7 = { id: 7, name: 'ランチの割勘', type: 'expense_splitting' as const, householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' }

  it('「この割勘を取り消す」を押しただけでは削除せず、確認ダイアログを出す', () => {
    const { repositories } = setup(withSnapshot())

    openCancelDialog()

    expect(dialog()).toBeInTheDocument()
    expect(repositories.journalEntryRepository.delete).not.toHaveBeenCalled()
  })

  it('スナップショットのある割勘は、「下書きに戻す」「完全に削除する」「キャンセル」の3択を出す', () => {
    setup(withSnapshot())

    openCancelDialog()

    const buttons = within(dialog()).getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['下書きに戻す', '完全に削除する', 'キャンセル'])
  })

  it('「下書きに戻す」は、スナップショットを下書きへ昇格してから仕訳を削除し、画面を更新して完了を知らせる', async () => {
    const { repositories, onChanged } = setup(withSnapshot())
    const order: string[] = []
    repositories.expenseSplitDraftRepository.promoteRecordedToDraft.mockImplementation(async () => {
      order.push('promote')
      return { id: 1 }
    })
    repositories.journalEntryRepository.delete.mockImplementation(async () => {
      order.push('delete')
    })

    openCancelDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: '下書きに戻す' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.expenseSplitDraftRepository.promoteRecordedToDraft).toHaveBeenCalledWith(3)
    expect(order).toEqual(['promote', 'delete'])
    expect(screen.queryByRole('dialog', { name: '割勘を取り消しますか?' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('下書きに戻しました')
  })

  it('「完全に削除する」は、下書きを作らずに仕訳を削除し、完了を知らせる', async () => {
    const { repositories, onChanged } = setup(withSnapshot())

    openCancelDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: '完全に削除する' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.delete).toHaveBeenCalledWith(3)
    expect(repositories.expenseSplitDraftRepository.promoteRecordedToDraft).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('取り消しました')
  })

  it('「キャンセル」とEscapeは、何も削除せずにダイアログを閉じる', () => {
    const { repositories } = setup(withSnapshot())

    openCancelDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('dialog', { name: '割勘を取り消しますか?' })).not.toBeInTheDocument()
    openCancelDialog()
    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '割勘を取り消しますか?' })).not.toBeInTheDocument()
    expect(repositories.journalEntryRepository.delete).not.toHaveBeenCalled()
  })

  it('実行中は、全部のボタンを押せず、ダイアログは完了まで閉じず、二度押しても削除は1回だけ', async () => {
    const { repositories, onChanged } = setup(withSnapshot())
    let finish: () => void = () => {}
    repositories.journalEntryRepository.delete.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)))

    openCancelDialog()
    const toDraft = within(dialog()).getByRole('button', { name: '下書きに戻す' })
    fireEvent.click(toDraft)
    fireEvent.click(toDraft)
    fireEvent.click(within(dialog()).getByRole('button', { name: '完全に削除する' }))
    fireEvent.keyDown(window, { key: 'Escape' })

    await waitFor(() => expect(repositories.journalEntryRepository.delete).toHaveBeenCalledTimes(1))
    expect(dialog()).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '下書きに戻す' })).toBeDisabled()
    expect(within(dialog()).getByRole('button', { name: '完全に削除する' })).toBeDisabled()
    expect(repositories.expenseSplitDraftRepository.promoteRecordedToDraft).toHaveBeenCalledTimes(1)

    finish()
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog', { name: '割勘を取り消しますか?' })).not.toBeInTheDocument()
  })

  it('スナップショットの無い割勘(v20以前)は、下書きに戻せない理由を示した「キャンセル」「完全に削除する」の2択になる', () => {
    setup(historyData(false))

    openCancelDialog()

    expect(within(dialog()).getByText(/下書きに戻せません/)).toBeInTheDocument()
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['キャンセル', '完全に削除する'])
  })

  it('下書きのRepositoryが渡されていないときも、下書きに戻せない2択で取り消せる', () => {
    setup(withSnapshot(), [], undefined, false)

    openCancelDialog()

    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['キャンセル', '完全に削除する'])
  })

  it('取り消した結果、精算バッチに紐づく仕訳が0件になるなら、精算バッチも削除する', async () => {
    const data = historyData(false)
    data.batches = [batch7]
    const { repositories, onChanged } = setup(data)

    openCancelDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: '完全に削除する' }))

    await waitFor(() => expect(repositories.settlementBatchRepository.delete).toHaveBeenCalledWith(7))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.delete).toHaveBeenCalledWith(3)
  })

  it('同じ精算バッチに別の仕訳が残っているなら、精算バッチは削除しない', async () => {
    const data = historyData(false)
    data.batches = [batch7]
    data.entries.push(
      entry(5, '2026-10-31', '別の割勘', 'expense_splitting', [
        line(51, 5, 'debit', 3, 300, { householdMemberId: 1, settlementBatchId: 7 }),
        line(52, 5, 'credit', 4, 300, { householdMemberId: 2, settlementBatchId: 7 }),
      ]),
    )
    const { repositories, onChanged } = setup(data)

    fireEvent.click(screen.getAllByRole('button', { name: 'この割勘を取り消す' })[0])
    fireEvent.click(within(dialog()).getByRole('button', { name: '完全に削除する' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.settlementBatchRepository.delete).not.toHaveBeenCalled()
  })

  it('取り消しに失敗したら、ダイアログを閉じて失敗を知らせる(完了の通知は出さない)', async () => {
    const { repositories } = setup(withSnapshot())
    repositories.journalEntryRepository.delete.mockRejectedValue(new Error('失敗'))

    openCancelDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: '完全に削除する' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('取り消せませんでした'))
    expect(screen.queryByRole('dialog', { name: '割勘を取り消しますか?' })).not.toBeInTheDocument()
  })
})

describe('SplitHistoryTab: 150件ずつのページ送り(計画Issue #268・#318)', () => {
  const rowCount = () => within(screen.getByRole('region', { name: '割勘履歴' })).getAllByRole('row').length - 1
  /** 表の上・下のページ送り(計画Issue #318) */
  const pager = (position: 'top' | 'bottom') =>
    within(screen.getByRole('navigation', { name: position === 'top' ? 'ページ送り(表の上)' : 'ページ送り(表の下)' }))

  it('150件以下のときは全件を出し、範囲だけのページ送りを出す(ページ番号は出さない)', () => {
    setup(manySplitsData(150))

    expect(rowCount()).toBe(150)
    expect(pager('bottom').getByText('1–150 / 150件')).toBeInTheDocument()
    expect(pager('bottom').queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^さらに/ })).not.toBeInTheDocument()
  })

  it('150件を超えるときは、新しい150件だけを出し、表の上下に「1–150 / 160件」のページ送りを出す(「さらにN件表示」は出さない)', () => {
    setup(manySplitsData(160))

    expect(rowCount()).toBe(150)
    expect(screen.getByText('割勘159')).toBeInTheDocument()
    expect(screen.getByText('割勘10')).toBeInTheDocument()
    expect(screen.queryByText('割勘9')).not.toBeInTheDocument()
    expect(pager('top').getByText('1–150 / 160件')).toBeInTheDocument()
    expect(pager('bottom').getByText('1–150 / 160件')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^さらに/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/件を表示中/)).not.toBeInTheDocument()
  })

  it('次のページへ移ると残りが出て、前のページへ戻ると1ページ目に戻れる', () => {
    setup(manySplitsData(160))

    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    expect(rowCount()).toBe(10)
    expect(screen.getByText('割勘0')).toBeInTheDocument()
    expect(screen.queryByText('割勘159')).not.toBeInTheDocument()

    fireEvent.click(pager('top').getByRole('button', { name: '前のページ' }))
    expect(rowCount()).toBe(150)
    expect(screen.getByText('割勘159')).toBeInTheDocument()
  })

  it('「未精算」「精算済み」を切り替えると、先頭のページに戻る', () => {
    setup(manySplitsData(160))
    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    expect(rowCount()).toBe(10)

    fireEvent.click(screen.getByRole('button', { name: '精算済み 0' }))
    fireEvent.click(screen.getByRole('button', { name: '未精算 160' }))

    expect(rowCount()).toBe(150)
    expect(pager('bottom').getByRole('button', { name: '1ページ目' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('SplitHistoryTab: 案件の列(計画Issue #340)', () => {
  const caseGroup: SettlementBatchGroup = { id: 10, name: '旅行', parentGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }
  /** 割勘のバッチ7を、案件「旅行」に入れる */
  function groupedHistory(): SplitSettleData {
    const data = historyData(false)
    data.batches = [
      { id: 7, name: '旅行 | 夫 × 妻', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: 10, sortOrder: 0, createdAt: '', updatedAt: '' },
    ]
    return data
  }

  it('割勘の仕訳1件が1行で、日付・案件・摘要の列が並び、案件の列に精算バッチの案件の名前が出る(見出しの行は出さない)', () => {
    setup(groupedHistory(), [caseGroup])

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.slice(0, 3)).toEqual(['日付', '案件', '摘要'])
    const row = screen.getByRole('button', { name: 'ランチの割勘' }).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('旅行')
    expect(screen.queryByRole('button', { name: /を(閉じる|開く)$/ })).not.toBeInTheDocument()
  })

  it('案件に入っていない割勘は、案件の列に「-」を出す', () => {
    setup(historyData(false), [caseGroup])

    const row = screen.getByRole('button', { name: 'ランチの割勘' }).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('-')
  })
})
