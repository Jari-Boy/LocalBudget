// @vitest-environment jsdom
/**
 * 割勘タブ(SplitTab、計画Issue #153。計画Issue #271で明細行単位にした)のコンポーネントテスト。承認済みモックアップの構成で、
 * 絞り込み・分担(相手と割合。表の上に固定するバー、計画Issue #301)・割勘する行の表(借方を左・貸方を右)・割勘仕訳のプレビューが縦に並ぶことを検証する。
 * 費用・収益の行(借方・貸方とも)だけ選べて、それ以外の行はチェックできないこと、割勘済みの行は表示しないこと、
 * 選んだ行の合計(借方と貸方は差し引き)と相手の負担額が出ること、「割勘を記録」で仕訳が作られて画面が更新されること、
 * 相手を選ばないと記録できないことを、インメモリの偽Repository(vi.fn)で検証する。
 * 割勘履歴は履歴タブ(SplitHistoryTab、計画Issue #268)にあり、そのテストは SplitHistoryTab.test.tsx にある。
 * 候補は仕訳150件ずつのページ送り(表の上下に置く)で出し、チェックはページをまたいで保つ。別のページのチェック済みの行も合計に含め、バーに「うち他のページ○行」を出す(計画Issue #268・#318)。
 */
import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import '../../infrastructure/i18n/i18n'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { formatDate } from '../../infrastructure/i18n/formatDate'
import type { ExpenseSplitDraft, ExpenseSplitSnapshot } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { SettlementBatchGroupsContext } from '../master/SettlementBatchGroupsContext'
import { SplitTab } from './SplitTab'
import { deriveSplitSettle, type SplitSettleData, type SplitSettleRepositories } from './splitSettleData'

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
  account(6, '現金', 'asset'),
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
      entry(2, '2026-10-03', '10月の振替', 'manual', [line(21, 2, 'debit', 2, 300000), line(22, 2, 'credit', 6, 300000)]),
      ...extraEntries,
    ],
    accounts,
    accountGroups: [],
    counterparties: [{ id: 9, name: '友人A', isActive: true } as never],
    counterpartyGroups: [],
    projects: [],
    projectGroups: [],
    members: [
      { id: 1, name: '夫', isActive: true },
      { id: 2, name: '妻', isActive: true },
    ] as never,
    batches: [],
    memberships: [],
    sourceLinks: [],
    closeEntries: [],
    drafts: [],
    recordedSnapshotEntryIds: [],
  }
}

/** 案件(精算バッチのグループ)。割勘は案件を選んで記録する(計画Issue #340) */
const CASE_GROUP: SettlementBatchGroup = { id: 300, name: '10月の飲み会', parentGroupId: null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }

function setup(
  data: SplitSettleData = makeData(),
  extraProps: {
    initialCheckedEntryIds?: readonly number[]
    onCaseCreated?: (group: SettlementBatchGroup) => void
    filterOpen?: boolean
    /** 渡すと詳細ダイアログに「この仕訳に移動」が出る(計画Issue #391) */
    onOpenJournalEntry?: (entryId: number) => void
    /** 下書きから再開した入力(計画Issue #410) */
    resumeDraft?: ExpenseSplitDraft | null
    onResumeEnd?: () => void
    /** trueなら、下書きのRepositoryを渡さない(一時保存を出さない) */
    withoutDrafts?: boolean
  } = {},
  groups: readonly SettlementBatchGroup[] = [CASE_GROUP],
) {
  const { withoutDrafts = false, ...tabProps } = extraProps
  const repositories = {
    journalEntryRepository: {
      create: vi.fn(async () => ({ id: 500 }) as JournalEntry),
      delete: vi.fn(async () => {}),
    },
    journalEntryLinkGroupRepository: { linkAllAnchors: vi.fn(async () => {}) },
    settlementBatchRepository: {
      create: vi.fn(async (input: { name: string }) => ({ id: 77, name: input.name })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => {}),
    },
    settlementBatchGroupRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 300, name: input.name })) },
    counterpartyRepository: { create: vi.fn(async () => ({ id: 20, name: '新しい人' })) },
    expenseSplitDraftRepository: {
      create: vi.fn(async (snapshot: ExpenseSplitSnapshot) => ({ id: 9, origin: 'manual', snapshot, createdAt: '', updatedAt: '2026-12-16 00:12:00' })),
      update: vi.fn(async (id: number, snapshot: ExpenseSplitSnapshot) => ({ id, origin: 'manual', snapshot, createdAt: '', updatedAt: '2026-12-16 00:30:00' })),
      delete: vi.fn(async () => {}),
    },
  }
  const onChanged = vi.fn(async () => {})
  render(
    <SettlementBatchGroupsContext.Provider value={groups}>
      <SplitTab
        data={data}
        derived={deriveSplitSettle(data)}
        repositories={(withoutDrafts ? { ...repositories, expenseSplitDraftRepository: undefined } : repositories) as unknown as SplitSettleRepositories}
        today="2026-10-31"
        onChanged={onChanged}
        filter={{}}
        onFilterChange={() => {}}
        filterOpen={false}
        onFilterOpenChange={() => {}}
        {...tabProps}
      />
    </SettlementBatchGroupsContext.Provider>,
  )
  return { repositories, onChanged }
}

const chooseOption = (triggerName: RegExp, optionName: string, index = 0) => {
  fireEvent.click(screen.getAllByRole('button', { name: triggerName })[index])
  fireEvent.click(within(screen.getByRole('dialog', { name: /分担相手/ })).getByRole('button', { name: optionName }))
}

/** 案件を選ぶ(割勘は案件が必須。計画Issue #340) */
const chooseCase = (name = CASE_GROUP.name) => {
  fireEvent.click(screen.getByRole('button', { name: /^案件/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: '案件' })).getByRole('button', { name }))
}

/** 負担する人を、1行目に妻・2行目に夫(立て替えた本人)として選ぶ(割合は初期値の50%ずつで、合計100%) */
const chooseBothPartners = () => {
  chooseOption(/^分担相手/, '妻', 0)
  chooseOption(/^分担相手/, '夫', 1)
}

/** 負担する人と案件を選ぶ。記録の手前までの、割勘の入力のひと通り */
const choosePartnersAndCase = () => {
  chooseBothPartners()
  chooseCase()
}

const splitEntry = () =>
  entry(3, '2026-10-30', 'ランチの割勘', 'expense_splitting', [
    line(31, 3, 'debit', 1, 600, { householdMemberId: 2 }),
    line(32, 3, 'debit', 3, 600, { householdMemberId: 1, settlementBatchId: 7 }),
    line(33, 3, 'credit', 1, 600, { householdMemberId: 1 }),
    line(34, 3, 'credit', 4, 600, { householdMemberId: 2, settlementBatchId: 7 }),
  ])

/** 摘要の行(仕訳の先頭の行)の、借方・貸方側のチェックボックス */
const rowOf = (memo: string) => screen.getByRole('button', { name: memo }).closest('tr') as HTMLElement
const debitBox = (memo: string) => within(rowOf(memo)).getByRole('checkbox', { name: /^借方の.*の行を選択$/ }) as HTMLInputElement
const creditBox = (memo: string) => within(rowOf(memo)).getByRole('checkbox', { name: /^貸方の.*の行を選択$/ }) as HTMLInputElement

/** 返品(貸方の費用の行): 食費 200 を貸方に持つ */
const refundEntry = () =>
  entry(4, '2026-10-04', '返品', 'manual', [line(41, 4, 'debit', 2, 200), line(42, 4, 'credit', 1, 200)])

describe('SplitTab', () => {
  it('候補の表の日付は、仕訳一覧の明細行単位の表と同じ表記(2026/10/5 のようなロケールの表記)で出す', () => {
    setup()
    const dateCell = rowOf('ランチ').querySelector('td') as HTMLElement
    expect(dateCell.textContent).toBe(formatDate(new Date(2026, 9, 5)))
    expect(dateCell.textContent).not.toContain('-')
  })

  it('これまでの割勘(履歴)は割勘タブには出さない(履歴タブに移した、計画Issue #268)', () => {
    const data = makeData([splitEntry()])
    data.memberships = [
      { id: 1, linkGroupId: 1, journalEntryId: 1, createdAt: '' },
      { id: 2, linkGroupId: 1, journalEntryId: 3, createdAt: '' },
    ] as never
    setup(data)

    expect(screen.queryByRole('region', { name: '割勘履歴' })).not.toBeInTheDocument()
    expect(screen.queryByText('過去の割勘')).not.toBeInTheDocument()
    expect(screen.queryByText('ランチの割勘')).not.toBeInTheDocument()
  })

  it('費用・収益の行がある仕訳だけを候補の表に出し、費用・収益でない行はチェックできない', () => {
    setup()

    const table = screen.getByRole('region', { name: '割勘する行' })
    expect(within(table).getByText('ランチ')).toBeInTheDocument()
    expect(within(table).queryByText('10月の振替')).not.toBeInTheDocument()
    expect(debitBox('ランチ')).toBeEnabled()
    expect(creditBox('ランチ')).toBeDisabled()
    expect(creditBox('ランチ')).toHaveAttribute('title', '費用・収益の行ではないため選べません')
  })

  it('収益の行(貸方)も選べる行として出す', () => {
    setup(makeData([entry(7, '2026-10-06', 'ポイント還元', 'manual', [line(71, 7, 'debit', 2, 500), line(72, 7, 'credit', 5, 500)])]))

    expect(creditBox('ポイント還元')).toBeEnabled()
    expect(debitBox('ポイント還元')).toBeDisabled()
  })

  it('割勘済みの行(割勘対象行の記録がある行)は表示せず、すべて割勘済みの仕訳は候補から消える', () => {
    const data = makeData([splitEntry()])
    data.memberships = [
      { id: 1, linkGroupId: 1, journalEntryId: 1, createdAt: '' },
      { id: 2, linkGroupId: 1, journalEntryId: 3, createdAt: '' },
    ] as never
    data.sourceLinks = [{ splitEntryId: 3, sourceLineId: 11 }]
    setup(data)

    expect(screen.queryByRole('button', { name: 'ランチ' })).not.toBeInTheDocument()
  })

  it('同じ仕訳の一部の行だけが割勘済みなら、残りの行は選べる', () => {
    const multi = entry(8, '2026-10-07', 'まとめ買い', 'manual', [
      line(81, 8, 'debit', 1, 700),
      line(82, 8, 'debit', 1, 300),
      line(83, 8, 'credit', 2, 1000),
    ])
    const data = makeData([multi, splitEntry()])
    data.memberships = [
      { id: 1, linkGroupId: 1, journalEntryId: 8, createdAt: '' },
      { id: 2, linkGroupId: 1, journalEntryId: 3, createdAt: '' },
    ] as never
    data.sourceLinks = [{ splitEntryId: 3, sourceLineId: 81 }]
    setup(data)

    const row = within(rowOf('まとめ買い'))
    expect(row.getByText(formatCurrency(300, 'JPY'))).toBeInTheDocument()
    expect(row.queryByText(formatCurrency(700, 'JPY'))).not.toBeInTheDocument()
  })

  it('仕訳のコメントを、摘要の右のコメントの列に出す(仕訳の先頭の行だけ)', () => {
    const data = makeData()
    data.entries = data.entries.map((e) => (e.id === 1 ? { ...e, comment: '割り勘にしたい分' } : e))
    setup(data)

    expect(screen.getByRole('columnheader', { name: /^コメント/ })).toBeInTheDocument()
    expect(within(rowOf('ランチ')).getByText('割り勘にしたい分')).toBeInTheDocument()
  })

  it('候補の摘要を押すと、仕訳画面へ移動せず、その仕訳の詳細をダイアログで表示し、選択状態は変えない', () => {
    setup()

    fireEvent.click(within(screen.getByRole('region', { name: '割勘する行' })).getByRole('button', { name: 'ランチ' }))

    const dialog = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(dialog).toHaveTextContent('2026/10/05')
    expect(within(dialog).getByRole('table')).toHaveTextContent('食費')
    expect(debitBox('ランチ')).not.toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
  })

  it('詳細の「この仕訳に移動」を押すと、その仕訳のidで移動先を呼ぶ。渡さないときはボタンを出さない(計画Issue #391)', () => {
    const onOpenJournalEntry = vi.fn()
    setup(makeData(), { onOpenJournalEntry })
    fireEvent.click(within(screen.getByRole('region', { name: '割勘する行' })).getByRole('button', { name: 'ランチ' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳に移動' }))
    expect(onOpenJournalEntry).toHaveBeenCalledWith(expect.any(Number))
    cleanup()

    setup()
    fireEvent.click(within(screen.getByRole('region', { name: '割勘する行' })).getByRole('button', { name: 'ランチ' }))
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).not.toBeInTheDocument()
  })

  it('行を選ぶと、選んだ合計を表示する(分担の右下に、負担の合計は二重に出さない)', () => {
    setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1200, 'JPY'))
    expect(within(panel).queryByText('負担額の合計')).not.toBeInTheDocument()
    expect(within(panel).queryByText('負担割合の合計')).not.toBeInTheDocument()
  })

  it('借方の行と貸方の行(返金)を一緒に選ぶと、貸方を差し引いた額を合計にして按分する', () => {
    setup(makeData([refundEntry()]))

    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(creditBox('返品'))
    choosePartnersAndCase()

    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1000, 'JPY'))
    expect(within(panel).getByText('貸方の合計(差し引き)').nextElementSibling).toHaveTextContent(formatCurrency(-200, 'JPY'))
    expect(within(panel).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1000, 'JPY'))
  })

  it('選んだ行から作られる割勘仕訳のプレビューを、分担を選んだあとに表示する', () => {
    setup(makeData([refundEntry()]))

    expect(screen.queryByRole('region', { name: '割勘仕訳のプレビュー' })).not.toBeInTheDocument()
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(creditBox('返品'))
    choosePartnersAndCase()

    const preview = screen.getByRole('region', { name: '割勘仕訳のプレビュー' })
    expect(within(preview).getByRole('table', { name: '割勘仕訳' })).toBeInTheDocument()
    expect(within(preview).queryByText('元の行')).not.toBeInTheDocument()
    // 借方600−貸方100の差し引き500が立替金・未払金になる(借方・貸方の合計は一致)
    expect(within(preview).getAllByText(formatCurrency(500, 'JPY')).length).toBeGreaterThan(0)
  })

  it('立て替えた本人も、負担する人の1行として選べる(誰がどのくらい負担するかを全員分入れる)', () => {
    setup()

    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(screen.getAllByRole('button', { name: /^分担相手/ })[0])

    const dialog = within(screen.getByRole('dialog', { name: /分担相手/ }))
    expect(dialog.getByRole('button', { name: '夫' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: '妻' })).toBeInTheDocument()
  })

  it('負担する人の欄は、最初から2行(割合は50%ずつ)ある', () => {
    setup()

    expect(screen.getAllByRole('button', { name: /^分担相手/ })).toHaveLength(2)
    expect(screen.getAllByLabelText(/の負担割合/).map((e) => (e as HTMLInputElement).value)).toEqual(['50', '50'])
  })

  it('1行目の負担する人は、選んだ行の立替者のうち、最も行数の多い世帯メンバーが自動で入る(行を選ぶまでは未選択)', () => {
    const wifePaid = (id: number, memo: string) => ({
      ...entry(id, '2026-10-04', memo, 'manual', [line(id * 10 + 1, id, 'debit', 1, 400), line(id * 10 + 2, id, 'credit', 2, 400)]),
      householdMemberId: 2,
    })
    setup(makeData([wifePaid(5, 'コーヒー'), wifePaid(6, '映画')]))
    const triggers = () => screen.getAllByRole('button', { name: /^分担相手/ })

    expect(triggers().map((t) => t.getAttribute('aria-label'))).toEqual(['分担相手: 相手を選ぶ', '分担相手: 相手を選ぶ'])
    // 夫の行1つ(ランチ)と、妻の行2つ(コーヒー・映画)を選ぶと、行数の多い妻が1行目に入る。2行目は未選択のまま
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('コーヒー'))
    fireEvent.click(debitBox('映画'))

    expect(triggers()[0]).toHaveAccessibleName('分担相手: 妻')
    expect(triggers()[1]).toHaveAccessibleName('分担相手: 相手を選ぶ')
  })

  it('1行目を自分で選び直したら、行の選択を変えても自動では上書きしない', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    expect(screen.getAllByRole('button', { name: /^分担相手/ })[0]).toHaveAccessibleName('分担相手: 夫')

    chooseOption(/^分担相手/, '妻', 0)
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('ランチ'))

    expect(screen.getAllByRole('button', { name: /^分担相手/ })[0]).toHaveAccessibleName('分担相手: 妻')
  })

  it('負担する人の見出しや注記に「立て替えた本人も入れる」の説明は出さない', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('妻の負担割合(%)'), { target: { value: '40' } })

    expect(screen.queryByText(/立て替えた本人/)).not.toBeInTheDocument()
  })

  it('割合の合計が100%でないときは、合計と足りない旨を出し、「割勘を記録」を押せない。100%に直すと押せる', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeEnabled()
    fireEvent.change(screen.getByLabelText('妻の負担割合(%)'), { target: { value: '40' } })

    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeDisabled()
    expect(screen.queryByText('負担割合の合計')).not.toBeInTheDocument()
    expect(screen.getByText(/合計を100%にしてください/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('妻の負担割合(%)'), { target: { value: '50' } })
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeEnabled()
  })

  it('他の行で選んだ人は、この行の分担相手の選択肢に出ない(同じ人を二重に選べない)。自分の行の選択は出る', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    chooseOption(/^分担相手/, '妻', 0)

    fireEvent.click(screen.getAllByRole('button', { name: /^分担相手/ })[1])
    const second = within(screen.getByRole('dialog', { name: /分担相手/ }))
    expect(second.queryByRole('button', { name: '妻' })).not.toBeInTheDocument()
    expect(second.getByRole('button', { name: '夫' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
  })

  it('負担する人の行数に応じて、割合は均等になる初期値が入る(2行は50%ずつ、3行は34・33・33%、1行は100%)。行を増減すると入れ直す', () => {
    setup()
    const ratios = () => screen.getAllByLabelText(/の負担割合/).map((e) => (e as HTMLInputElement).value)

    expect(ratios()).toEqual(['50', '50'])
    fireEvent.click(screen.getByRole('button', { name: '+ 分担相手を追加' }))
    expect(ratios()).toEqual(['34', '33', '33'])
    fireEvent.click(screen.getAllByRole('button', { name: /を分担相手から外す/ })[2])
    fireEvent.click(screen.getAllByRole('button', { name: /を分担相手から外す/ })[1])
    expect(ratios()).toEqual(['100'])
  })

  it('割合を自分で直したあとは、他の行の割合を自動で変えない。行を増減すると、また均等に入れ直す', () => {
    setup()
    const ratios = () => screen.getAllByLabelText(/の負担割合/).map((e) => (e as HTMLInputElement).value)
    fireEvent.change(screen.getAllByLabelText(/の負担割合/)[0], { target: { value: '70' } })

    expect(ratios()).toEqual(['70', '50'])
    fireEvent.click(screen.getByRole('button', { name: '+ 分担相手を追加' }))
    expect(ratios()).toEqual(['34', '33', '33'])
  })

  it('金額指定に切り替えると、選んだ行の合計を人数で均等に分けた金額が初期値で入る(端数は先の行へ)', () => {
    setup(makeData([refundEntry()]))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(creditBox('返品'))
    fireEvent.change(screen.getByLabelText('按分の方法'), { target: { value: 'amount' } })
    const amounts = () => screen.getAllByLabelText(/の負担額を入力/).map((e) => (e as HTMLInputElement).value)

    expect(amounts()).toEqual(['500', '500'])
    fireEvent.click(debitBox('ランチ'))
    // 返品(貸方200)だけの選択になると、差し引きの200を均等に分けた100ずつになる
    expect(amounts()).toEqual(['100', '100'])
  })

  it('金額指定では、負担額の合計が選んだ行の合計に合うまで「割勘を記録」を押せない', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('按分の方法'), { target: { value: 'amount' } })

    fireEvent.change(screen.getByLabelText('妻の負担額を入力'), { target: { value: '500' } })
    fireEvent.change(screen.getByLabelText('夫の負担額を入力'), { target: { value: '600' } })
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeDisabled()
    expect(screen.getByText(/合計を1,200円にしてください|合計を.*1,200.*にしてください/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('夫の負担額を入力'), { target: { value: '700' } })
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeEnabled()
  })

  it('各人の負担額を、その人の行の右に出す(立て替えた本人の分も)', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const wife = screen.getByLabelText('妻の負担割合(%)').closest('.split-settle__partner') as HTMLElement
    const husband = screen.getByLabelText('夫の負担割合(%)').closest('.split-settle__partner') as HTMLElement
    expect(within(wife).getByText(formatCurrency(600, 'JPY'))).toBeInTheDocument()
    expect(within(husband).getByText(formatCurrency(600, 'JPY'))).toBeInTheDocument()
  })

  it('選んだ行の数と合計は、ラベルを左・値を右にそろえた行で表示する', () => {
    setup()

    fireEvent.click(debitBox('ランチ'))

    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('選んだ行').nextElementSibling).toHaveTextContent('1行')
    expect(within(panel).getByText('選択した合計').parentElement).toHaveClass('split-settle__line')
    expect(within(panel).getByText('選択した合計').closest('.split-settle__totals')).not.toBeNull()
  })

  it('「割勘を記録」で選んだ行だけの割勘仕訳を作り、選んだ案件の中に精算バッチを作って、元の仕訳と同じ関連仕訳グループへ合流して画面を更新する', async () => {
    const { repositories, onChanged } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: 'ランチの割勘' } })
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.settlementBatchRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '10月の飲み会 | 夫 × 妻',
        householdMemberId: 1,
        partner: { kind: 'householdMember', id: 2 },
        settlementBatchGroupId: 300,
      }),
    )
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ expenseSplitSourceLineIds: number[]; memo: string }][])[0][0]
    expect(created.expenseSplitSourceLineIds).toEqual([11])
    expect(created.memo).toBe('ランチの割勘')
    expect(repositories.journalEntryLinkGroupRepository.linkAllAnchors).toHaveBeenCalledWith([1], [500], { originEntryId: 500 })
    expect(screen.getByText('割勘を記録しました')).toBeInTheDocument()
  })

  it('起票者の欄は、既定が先頭の立替者で、選ぶと割勘仕訳の起票者になる。行の世帯メンバーは変わらない(計画Issue #356)', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    expect(screen.getByRole('button', { name: /^起票者/ })).toHaveTextContent('夫')
    fireEvent.click(screen.getByRole('button', { name: /^起票者/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '起票者' })).getByRole('button', { name: '妻' }))
    expect(screen.getByRole('button', { name: /^起票者/ })).toHaveTextContent('妻')
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1))
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ householdMemberId: number; lines: { accountId: number; householdMemberId: number }[] }][])[0][0]
    expect(created.householdMemberId).toBe(2)
    // 食費の付け替えは立替者(夫)と相手(妻)の行のまま
    expect(created.lines.filter((l) => l.accountId === 1).map((l) => l.householdMemberId).sort()).toEqual([1, 2])
  })

  it('起票者を選ばなければ、先頭の立替者が仕訳の起票者になる(計画Issue #356)', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1))
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ householdMemberId: number }][])[0][0]
    expect(created.householdMemberId).toBe(1)
  })

  it('互いの立替が完全に打ち消し合うときは、プレビューにエラーを出し、記録しても何も作らずエラーを出す(計画Issue #356)', async () => {
    const byWife = { ...entry(5, '2026-10-06', 'ランチ妻', 'manual', [line(51, 5, 'debit', 1, 1200, { householdMemberId: 2 }), line(52, 5, 'credit', 6, 1200, { householdMemberId: 2 })]), householdMemberId: 2 }
    const { repositories, onChanged } = setup(makeData([byWife]))

    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('ランチ妻'))
    choosePartnersAndCase()

    const preview = screen.getByRole('region', { name: '割勘仕訳のプレビュー' })
    expect(within(preview).getByRole('alert')).toHaveTextContent('互いの立替が打ち消し合い、記録する仕訳がありません')
    expect(within(preview).queryByRole('table', { name: '割勘仕訳' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(1))
    expect(repositories.settlementBatchRepository.create).not.toHaveBeenCalled()
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('摘要は割勘仕訳の摘要になり、精算バッチの名前には使わない(名前は「案件 | 世帯メンバー × 相手」)', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '二次会' } })
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() =>
      expect(repositories.settlementBatchRepository.create).toHaveBeenCalledWith(expect.objectContaining({ name: '10月の飲み会 | 夫 × 妻' })),
    )
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ memo: string }][])[0][0]
    expect(created.memo).toBe('二次会')
  })

  it('摘要は任意。空のまま記録すると、割勘仕訳の摘要は案件名になる', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    expect(screen.getByLabelText('摘要')).not.toBeRequired()
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalled())
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ memo: string }][])[0][0]
    expect(created.memo).toBe('10月の飲み会')
  })

  it('摘要の入力欄には、入力の例(placeholder)の文字を出さない。1行だけ選んだときも、複数の仕訳の行を選んだときも', () => {
    setup(makeData([refundEntry()]))

    fireEvent.click(debitBox('ランチ'))
    expect(screen.getByLabelText('摘要')).not.toHaveAttribute('placeholder', expect.stringMatching(/.+/))

    fireEvent.click(creditBox('返品'))
    expect(screen.getByLabelText('摘要')).not.toHaveAttribute('placeholder', expect.stringMatching(/.+/))
  })

  it('精算バッチの欄には、相手・立替者の組ごとに、誰から誰へいくら支払うか(向きと金額)と、使う精算バッチの選択欄が出る(計画Issue #340)', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const list = screen.getByRole('list', { name: '精算バッチ' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    // 夫が立て替えた1,200円の半分を、妻が夫へ支払う
    expect(items[0]).toHaveTextContent('妻 → 夫')
    expect(items[0]).toHaveTextContent(formatCurrency(600, 'JPY'))
    expect(items[0]).toHaveTextContent('新規')
    // 既定は「新しく作る」。名前は「案件 | 世帯メンバー × 相手」で、金額は入れない
    expect(within(items[0]).getByRole('button', { name: /^精算バッチ\(妻と夫\)/ })).toHaveAccessibleName(
      '精算バッチ(妻と夫): 10月の飲み会 | 夫 × 妻 (新規)',
    )
    // 「記録すると作られる」という長い見出しや、摘要を元にした注記は無い
    expect(screen.queryByText(/記録すると作られる/)).toBeNull()
    expect(screen.queryByText('摘要がバッチの名前になります。')).toBeNull()
  })

  it('案件が未選択のあいだは、精算バッチの欄は案内の文だけを出し、「割勘を記録」は押せない', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    chooseBothPartners()

    expect(screen.getByText('案件と分担相手を決めると表示されます。')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '精算バッチ' })).toBeNull()
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeDisabled()
  })

  const batchOf = (id: number, name: string, groupId: number | null): SettlementBatch => ({
    id,
    name,
    type: 'expense_splitting',
    householdMemberId: 1,
    otherHouseholdMemberId: 2,
    counterpartyId: null,
    isActive: true,
    settlementBatchGroupId: groupId,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  })

  it('選んだ案件に同じ組のバッチが既にあるときは、既定でそのバッチが選ばれて「既存」と出て、記録しても新しく作らずそのバッチを使う', async () => {
    const data = makeData()
    data.batches = [batchOf(7, '10月の飲み会 | 夫 × 妻', 300)]
    const { repositories } = setup(data)
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const item = within(screen.getByRole('list', { name: '精算バッチ' })).getAllByRole('listitem')[0]
    expect(item).toHaveTextContent('既存')
    expect(within(item).getByRole('button', { name: /^精算バッチ\(妻と夫\)/ })).toHaveAccessibleName('精算バッチ(妻と夫): 10月の飲み会 | 夫 × 妻 (既存)')

    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalled())
    expect(repositories.settlementBatchRepository.create).not.toHaveBeenCalled()
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: { settlementBatchId?: number }[] }][])[0][0]
    expect(created.lines.some((l) => l.settlementBatchId === 7)).toBe(true)
  })

  it('組の選択欄で、同じ組の別の案件のバッチを選ぶと、そのバッチへ足される。「新しく作る」に戻すこともできる', async () => {
    const data = makeData()
    const otherCase: SettlementBatchGroup = { id: 301, name: '旅行', parentGroupId: null, sortOrder: 1, isActive: true, createdAt: '', updatedAt: '' }
    data.batches = [batchOf(7, '10月の飲み会 | 夫 × 妻', 300), batchOf(8, '旅行 | 夫 × 妻', 301)]
    const { repositories } = setup(data, {}, [CASE_GROUP, otherCase])
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    const batchButton = () => screen.getByRole('button', { name: /^精算バッチ\(妻と夫\)/ })

    // 案件(グループ)ごとに並ぶので、検索で絞ってから選ぶ
    fireEvent.click(batchButton())
    const popup = within(screen.getByRole('dialog', { name: /^精算バッチ\(妻と夫\)/ }))
    fireEvent.change(popup.getByRole('searchbox'), { target: { value: '旅行' } })
    fireEvent.click(popup.getByRole('button', { name: '旅行 | 夫 × 妻' }))
    expect(batchButton()).toHaveAccessibleName('精算バッチ(妻と夫): 旅行 | 夫 × 妻 (既存)')
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalled())
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: { settlementBatchId?: number }[] }][])[0][0]
    expect(created.lines.some((l) => l.settlementBatchId === 8)).toBe(true)
    expect(repositories.settlementBatchRepository.create).not.toHaveBeenCalled()
  })

  it('「+ 案件を追加」で名前を入れて追加すると、その案件が選ばれる', async () => {
    const { repositories } = setup(makeData(), {}, [])
    fireEvent.click(debitBox('ランチ'))
    chooseBothPartners()

    fireEvent.click(screen.getByRole('button', { name: /^案件/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '案件' })).getByRole('button', { name: '+ 案件を追加' }))
    fireEvent.change(screen.getByLabelText('案件名'), { target: { value: '11月の旅行' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    await waitFor(() => expect(repositories.settlementBatchGroupRepository.create).toHaveBeenCalledWith({ name: '11月の旅行', parentGroupId: null }))
    expect(await screen.findByRole('button', { name: '案件: 11月の旅行' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeEnabled()
  })

  it('「+ 案件を追加」で案件を作ったら、画面全体の案件の一覧に足せるよう、作った案件を親へ知らせる', async () => {
    const onCaseCreated = vi.fn()
    setup(makeData(), { onCaseCreated }, [])
    fireEvent.click(debitBox('ランチ'))
    chooseBothPartners()

    fireEvent.click(screen.getByRole('button', { name: /^案件/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '案件' })).getByRole('button', { name: '+ 案件を追加' }))
    fireEvent.change(screen.getByLabelText('案件名'), { target: { value: '11月の旅行' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    await waitFor(() => expect(onCaseCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 300, name: '11月の旅行' })))
  })

  it('割勘仕訳のプレビューの表は、列幅を固定した同じ列の構成にする(金額などの縦線がそろう)', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const table = screen.getByRole('table', { name: '割勘仕訳' })
    const cols = Array.from(table.querySelectorAll('colgroup col')) as HTMLElement[]
    expect(cols).toHaveLength(10)
    expect(cols.every((c) => c.style.width.endsWith('%'))).toBe(true)
    expect(cols.reduce((sum, c) => sum + Number.parseFloat(c.style.width), 0)).toBeCloseTo(100)
  })

  it('摘要が空のときは、プレビューの見出しに案件名を摘要として出す。入れたときはその摘要を出す', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const preview = screen.getByRole('region', { name: '割勘仕訳のプレビュー' })
    expect(within(preview).getByText(/摘要「10月の飲み会」/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '二次会' } })
    expect(within(preview).getByText(/摘要「二次会」/)).toBeInTheDocument()
  })

  it('initialCheckedEntryIds を渡したときは、その仕訳の選べる行を最初から選んだ状態にする', () => {
    setup(makeData(), { initialCheckedEntryIds: [1] })

    expect(debitBox('ランチ')).toBeChecked()
    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1200, 'JPY'))
  })

  it('行を選んでいないと「割勘を記録」は押せない', () => {
    setup()

    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeDisabled()
  })

  it('分担相手のエラーは、分担相手の欄(+ 分担相手を追加のボタンのある欄)の中に出す', async () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    chooseCase()
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('分担相手を選んでください')
    expect(screen.getByRole('button', { name: '+ 分担相手を追加' }).parentElement).toContainElement(alert)
  })

  it('負担の合計・相手の負担額が0円などの、特定の欄に属さない注記とエラーは、「割勘を記録」ボタンの隣に出す', async () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: 'ランチの割勘' } })
    const button = screen.getByRole('button', { name: '割勘を記録' })
    const commit = button.parentElement as HTMLElement

    // 負担割合の合計が100%でない注記
    fireEvent.change(screen.getByLabelText('妻の負担割合(%)'), { target: { value: '40' } })
    expect(within(commit).getByText(/合計を100%にしてください/)).toBeInTheDocument()

    // 負担が全部自分の分(相手の負担額が0円)のときの記録エラー
    fireEvent.change(screen.getByLabelText('妻の負担割合(%)'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('夫の負担割合(%)'), { target: { value: '100' } })
    fireEvent.click(button)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('相手の負担額が0円です')
    expect(commit).toContainElement(alert)
  })

  it('分担相手を選ばずに記録しようとすると、何も作らずエラーを表示する', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    chooseCase()
    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('分担相手を選んでください')
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('負担する人を追加でき、1行になるまで外せる(最後の1行は外せない)', () => {
    setup()
    const removeButtons = () => screen.getAllByRole('button', { name: /を分担相手から外す/ })

    expect(removeButtons()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: '+ 分担相手を追加' }))
    expect(removeButtons()).toHaveLength(3)
    fireEvent.click(removeButtons()[2])
    fireEvent.click(removeButtons()[1])

    expect(removeButtons()).toHaveLength(1)
    expect(removeButtons()[0]).toBeDisabled()
  })

  it('金額指定の按分に切り替えると、割合の代わりに相手ごとの金額を入力できる(複数の行を選んでいても使える)', () => {
    setup(makeData([refundEntry()]))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(creditBox('返品'))

    fireEvent.change(screen.getByLabelText('按分の方法'), { target: { value: 'amount' } })

    expect(screen.queryByLabelText(/の負担割合/)).not.toBeInTheDocument()
    expect(screen.getAllByLabelText(/の負担額を入力/)).toHaveLength(2)
  })

  it('選んだ行の借方と貸方が差し引きで0円なら、金額を指定する按分は選べない', () => {
    const same = entry(9, '2026-10-08', '相殺', 'manual', [line(91, 9, 'debit', 1, 300), line(92, 9, 'credit', 5, 300)])
    setup(makeData([same]))

    fireEvent.click(debitBox('相殺'))
    fireEvent.click(creditBox('相殺'))

    expect(screen.getByRole('option', { name: '金額を指定する' })).toBeDisabled()
  })
})

/**
 * 割勘する行のチェックの範囲選択・トグル選択・Esc での全解除(計画Issue #235 D)。範囲は借方側・貸方側のそれぞれの中だけ。
 * 表の並びは日付の新しい順(ランチ 10/5 → コーヒー 10/4 → 映画 10/2)。
 */
describe('SplitTab: 割勘する行の範囲選択・Esc(計画Issue #235 D)', () => {
  const extra = () => [
    entry(5, '2026-10-04', 'コーヒー', 'manual', [line(51, 5, 'debit', 1, 400), line(52, 5, 'credit', 2, 400)]),
    entry(6, '2026-10-02', '映画', 'manual', [line(61, 6, 'debit', 1, 1800), line(62, 6, 'credit', 2, 1800)]),
  ]
  const flags = () => ['ランチ', 'コーヒー', '映画'].map((memo) => debitBox(memo).checked)

  it('Shift+クリックで、直前に選んだ行から押した行までが選ばれる', () => {
    setup(makeData(extra()))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('映画'), { shiftKey: true })
    expect(flags()).toEqual([true, true, true])
  })

  it('Ctrl+クリックで離れた行を選べ、Cmd+クリックでその行だけ外せる', () => {
    setup(makeData(extra()))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('映画'), { ctrlKey: true })
    expect(flags()).toEqual([true, false, true])
    fireEvent.click(debitBox('ランチ'), { metaKey: true })
    expect(flags()).toEqual([false, false, true])
  })

  it('チェックにフォーカスして Shift+↓ を押すと、次の行までが選ばれ、フォーカスが次のチェックへ移る', () => {
    setup(makeData(extra()))
    debitBox('ランチ').focus()
    fireEvent.keyDown(debitBox('ランチ'), { key: 'ArrowDown', shiftKey: true })
    expect(flags()).toEqual([true, true, false])
    expect(debitBox('コーヒー')).toHaveFocus()
  })

  it('選んだあとに Esc を押すと、選択がすべて外れる', () => {
    setup(makeData(extra()))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('映画'), { shiftKey: true })
    fireEvent.keyDown(debitBox('映画'), { key: 'Escape' })
    expect(flags()).toEqual([false, false, false])
  })

  it('借方の見出しのチェックで、表示中の借方の選べる行がすべて選ばれ、もう一度押すと外れる', () => {
    setup(makeData(extra()))
    fireEvent.click(screen.getByRole('checkbox', { name: '借方の行をすべて選択' }))
    expect(flags()).toEqual([true, true, true])
    fireEvent.click(screen.getByRole('checkbox', { name: '借方の行をすべて選択' }))
    expect(flags()).toEqual([false, false, false])
  })
})

/**
 * 割勘する行の候補の150件(仕訳単位)ずつの表示(計画Issue #268)。候補は日付の新しい順で、
 * 先頭が「ランチ」(10/5)、続いて「支出{N-1}」…「支出0」(9/1、同じ日付なら id の大きい順)。
 */
describe('SplitTab: 割勘する行のページ送り(計画Issue #268・#318)', () => {
  /** 候補が total 件ある状態(ランチ+支出0〜支出{total-2}) */
  function manyCandidates(total: number): SplitSettleData {
    const extras = Array.from({ length: total - 1 }, (_, i) =>
      entry(100 + i, '2026-09-01', `支出${i}`, 'manual', [
        line(1000 + i * 2, 100 + i, 'debit', 1, 100),
        line(1001 + i * 2, 100 + i, 'credit', 2, 100),
      ]),
    )
    return makeData(extras)
  }
  /** 表に出ている、選べる行のチェックの数(見出しの全選択と、選べない行は数えない) */
  const checkboxCount = () =>
    screen.getAllByRole('checkbox', { name: /の行を選択$/ }).filter((c) => !(c as HTMLInputElement).disabled).length
  /** 表の上・下のページ送り(計画Issue #318) */
  const pager = (position: 'top' | 'bottom') =>
    within(screen.getByRole('navigation', { name: position === 'top' ? 'ページ送り(表の上)' : 'ページ送り(表の下)' }))
  const bar = () => screen.getByRole('region', { name: '分担' })

  it('150件以下のときは全件を出し、範囲だけのページ送りを出す(ページ番号は出さない)', () => {
    setup(manyCandidates(150))

    expect(checkboxCount()).toBe(150)
    expect(pager('bottom').getByText('1–150 / 150件')).toBeInTheDocument()
    expect(pager('bottom').queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^さらに/ })).not.toBeInTheDocument()
  })

  it('150件を超えるときは、新しい150件だけを出し、表の上下に「1–150 / 160件」のページ送りを出す(「さらにN件表示」は出さない)', () => {
    setup(manyCandidates(160))

    expect(checkboxCount()).toBe(150)
    expect(screen.getByText('ランチ')).toBeInTheDocument()
    expect(screen.queryByText('支出0')).not.toBeInTheDocument()
    expect(pager('top').getByText('1–150 / 160件')).toBeInTheDocument()
    expect(pager('bottom').getByText('1–150 / 160件')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^さらに/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/件を表示中/)).not.toBeInTheDocument()
  })

  it('次のページへ移ると残りが出て、前のページへ戻ると1ページ目に戻れる', () => {
    setup(manyCandidates(160))

    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    expect(checkboxCount()).toBe(10)
    expect(screen.getByText('支出0')).toBeInTheDocument()
    expect(screen.queryByText('ランチ')).not.toBeInTheDocument()
    expect(pager('top').getByText('151–160 / 160件')).toBeInTheDocument()

    fireEvent.click(pager('top').getByRole('button', { name: '1ページ目' }))
    expect(checkboxCount()).toBe(150)
    expect(screen.getByText('ランチ')).toBeInTheDocument()
  })

  it('チェック済みの行が別のページにあっても、表示するページは変わらず、バーに「うち他のページ」として数える', () => {
    // 支出0(id 100)は新しい順で160番目(2ページ目)。最初から選んだ状態にしても、1ページ目のまま
    setup(manyCandidates(160), { initialCheckedEntryIds: [100] })

    expect(checkboxCount()).toBe(150)
    expect(screen.queryByText('支出0')).not.toBeInTheDocument()
    expect(bar()).toHaveTextContent('選んだ行1行(うち他のページ1行)')
  })

  it('ページをめくっても、チェックは消えず、割勘の合計は別のページのチェック済みの行も含めた値になる', () => {
    setup(manyCandidates(160))

    fireEvent.click(debitBox('ランチ'))
    expect(bar()).toHaveTextContent('選んだ行1行')
    expect(bar()).not.toHaveTextContent('うち他のページ')

    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    fireEvent.click(debitBox('支出0'))
    // ランチ(1ページ目)の金額と、支出0(2ページ目)の100円が、どちらも合計に入る
    expect(bar()).toHaveTextContent('選んだ行2行(うち他のページ1行)')
    expect(bar()).toHaveTextContent(formatCurrency(1200 + 100, 'JPY'))

    fireEvent.click(pager('bottom').getByRole('button', { name: '前のページ' }))
    expect(debitBox('ランチ')).toBeChecked()
    expect(bar()).toHaveTextContent('選んだ行2行(うち他のページ1行)')
  })

  it('「選択をすべて解除」で、ほかのページの分も含めて選択が解除される', () => {
    setup(manyCandidates(160), { initialCheckedEntryIds: [100] })
    fireEvent.click(debitBox('ランチ'))
    expect(bar()).toHaveTextContent('選んだ行2行(うち他のページ1行)')

    fireEvent.click(screen.getByRole('button', { name: '選択をすべて解除' }))

    expect(bar()).toHaveTextContent('選んだ行0行')
    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    expect(debitBox('支出0')).not.toBeChecked()
  })

  it('Shift+クリックの範囲選択は同じページの中だけで、前のページの行を基点にしても範囲には広がらない', () => {
    setup(manyCandidates(160))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))

    fireEvent.click(debitBox('支出0'), { shiftKey: true })

    // 基点が表示中に無いので、押した行だけが選ばれる
    expect(bar()).toHaveTextContent('選んだ行2行(うち他のページ1行)')
  })

  it('絞り込み条件を変えると、先頭のページに戻る', () => {
    const data = manyCandidates(160)
    function Harness() {
      const [filter, setFilter] = useState<JournalEntryFilter>({})
      return (
        <SplitTab
          data={data}
          derived={deriveSplitSettle(data)}
          repositories={{} as unknown as SplitSettleRepositories}
          today="2026-10-31"
          onChanged={async () => {}}
          filter={filter}
          onFilterChange={setFilter}
          filterOpen
          onFilterOpenChange={() => {}}
        />
      )
    }
    render(<Harness />)
    fireEvent.click(pager('bottom').getByRole('button', { name: '次のページ' }))
    expect(checkboxCount()).toBe(10)

    // 「支出」を含む摘要は159件(ランチを除く)。先頭ページに戻らなければ、2ページ目の9件になる
    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: '支出' } })

    expect(checkboxCount()).toBe(150)
    expect(pager('bottom').getByText('1–150 / 159件')).toBeInTheDocument()
  })
})

/**
 * 候補の表の列幅の調整(仕訳一覧の明細行単位の表と同じつまみ・保存。ただし保存先は別、計画Issue #271)。
 * 摘要など見出しの右端のつまみをキーボードで動かすと幅が変わり、localStorageに保存されて次回も復元されること、
 * 借方と貸方の同じ種類の列が連動すること、「列幅を初期値に戻す」で戻ることを検証する。
 */
describe('SplitTab: 列幅の調整(計画Issue #271)', () => {
  const STORAGE_KEY = 'localbudget:split-line-table-column-widths'
  const handle = (name: string) => screen.getByRole('separator', { name })

  afterEach(() => localStorage.removeItem(STORAGE_KEY))

  it('見出しの右端に、日付・摘要・科目・取引先・世帯メンバー・金額の列幅のつまみがある', () => {
    setup()

    for (const name of ['日付', '摘要', 'コメント', '借方の科目', '貸方の科目', '借方の金額', '貸方の金額']) {
      expect(handle(`${name}の列幅`)).toBeInTheDocument()
    }
  })

  it('表は列幅の合計を最小幅にするだけで、幅は固定しない(画面が広いとき余った幅が各列に配られ、狭いと枠の中で横スクロールする)', () => {
    setup()

    const table = screen.getByRole('region', { name: '割勘する行' }).querySelector('table.split-settle__line-table') as HTMLElement
    expect(table.style.width).toBe('')
    expect(Number.parseFloat(table.style.minWidth)).toBeGreaterThan(0)
  })

  it('摘要のつまみを → キーで動かすと列幅が広がり、保存される。Home キーで初期の幅に戻る', () => {
    setup()
    const before = Number(handle('摘要の列幅').getAttribute('aria-valuenow'))

    fireEvent.keyDown(handle('摘要の列幅'), { key: 'ArrowRight' })

    expect(Number(handle('摘要の列幅').getAttribute('aria-valuenow'))).toBe(before + 8)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').memo).toBe(before + 8)
    fireEvent.keyDown(handle('摘要の列幅'), { key: 'Home' })
    expect(Number(handle('摘要の列幅').getAttribute('aria-valuenow'))).toBe(before)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('借方の科目の列幅を変えると、貸方の科目の列幅も同じ幅になる(借方・貸方で連動)', () => {
    setup()

    fireEvent.keyDown(handle('借方の科目の列幅'), { key: 'ArrowRight' })

    expect(handle('貸方の科目の列幅').getAttribute('aria-valuenow')).toBe(handle('借方の科目の列幅').getAttribute('aria-valuenow'))
  })

  it('保存した列幅は、次に開いたときに復元される', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ memo: 300 }))
    setup()

    expect(handle('摘要の列幅').getAttribute('aria-valuenow')).toBe('300')
  })

  it('「列幅を初期値に戻す」は常に出て、初期の幅のときは無効。列幅を変えると有効になり、押すとすべて初期の幅に戻る(計画Issue #392)', () => {
    setup()
    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeDisabled()

    fireEvent.keyDown(handle('摘要の列幅'), { key: 'ArrowLeft' })
    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '列幅を初期値に戻す' }))

    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeDisabled()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('「列幅を初期値に戻す」は見出しの行の右端(絞り込みボタンの左)にあり、表のカードの中に行を作らない(計画Issue #392)', () => {
    setup()

    const button = screen.getByRole('button', { name: '列幅を初期値に戻す' })
    const actions = button.closest('.split-settle__head-actions') as HTMLElement
    expect(actions).not.toBeNull()
    expect(button).toHaveClass('reset-columns-button')
    expect(button.compareDocumentPosition(within(actions).getByRole('button', { name: '絞り込みを開く' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('region', { name: '割勘する行' })).not.toContainElement(button)
    // 列幅を変えても、カードの先頭に行が増えない(表の位置が動かない)
    fireEvent.keyDown(handle('摘要の列幅'), { key: 'ArrowLeft' })
    expect(screen.getByRole('region', { name: '割勘する行' })).not.toContainElement(screen.getByRole('button', { name: '列幅を初期値に戻す' }))
  })
})

/**
 * 割勘タブの「割勘する行」表の、列見出しでの並び替え(計画Issue #302)。日付・摘要・コメントと、借方・貸方の科目・取引先/精算バッチ・
 * 世帯メンバー・金額の見出しに並び替えボタンがあり、押すごとに 昇順→降順→解除 で仕訳が並び替わること(借方・貸方の行は分断しない)、
 * 並べても選んだ行のチェックと合計は変わらないこと(選択は行のid基準)、絞り込み条件を変えると解除されること、
 * 割勘済みの行は並べても出ないことを検証する。並び替えの値の取り方は journalEntrySort のテストが持つ。
 */
describe('SplitTab: 列見出しでの並び替え(計画Issue #302)', () => {
  const convenience = () =>
    entry(5, '2026-10-01', 'コンビニ', 'manual', [line(51, 5, 'debit', 1, 300), line(52, 5, 'credit', 6, 300)])
  const candidates = () => makeData([refundEntry(), convenience()])
  /** 表の仕訳の並び(摘要) */
  const memos = () => Array.from(document.querySelectorAll('.journal-line-table__memo')).map((b) => b.textContent)
  const button = (name: string, index = 0) => screen.getAllByRole('button', { name: new RegExp(`^${name}$`) })[index]
  const header = (name: string, index = 0) => screen.getAllByRole('columnheader', { name: new RegExp(`^${name}`) })[index]

  it('初めは日付の新しい順で、「摘要」を押すごとに 昇順 → 降順 → 解除 になり、aria-sort が伝える', () => {
    setup(candidates())
    expect(memos()).toEqual(['ランチ', '返品', 'コンビニ'])
    expect(header('摘要')).toHaveAttribute('aria-sort', 'none')

    // 文字コード順: コンビニ < ランチ < 返品
    fireEvent.click(button('摘要'))
    expect(memos()).toEqual(['コンビニ', 'ランチ', '返品'])
    expect(header('摘要')).toHaveAttribute('aria-sort', 'ascending')

    fireEvent.click(button('摘要'))
    expect(memos()).toEqual(['返品', 'ランチ', 'コンビニ'])
    expect(header('摘要')).toHaveAttribute('aria-sort', 'descending')

    fireEvent.click(button('摘要'))
    expect(memos()).toEqual(['ランチ', '返品', 'コンビニ'])
    expect(header('摘要')).toHaveAttribute('aria-sort', 'none')
  })

  it('日付・コメント・借方の科目・借方の金額・貸方の科目の見出しにも並び替えボタンがある', () => {
    setup(candidates())
    for (const name of ['日付', '摘要', 'コメント', '借方の科目', '貸方の科目']) expect(button(name)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '金額' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: '取引先・精算バッチ' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: '世帯メンバー' })).toHaveLength(2)
  })

  it('借方の金額で並べると、仕訳ごとに並ぶ(借方の行が無い仕訳は最後)', () => {
    setup(candidates())
    fireEvent.click(screen.getAllByRole('button', { name: '金額' })[0])
    // 借方の先頭行の金額(費用でない行も含む): 返品200 < コンビニ300 < ランチ1200
    expect(memos()).toEqual(['返品', 'コンビニ', 'ランチ'])
    expect(screen.getAllByRole('columnheader', { name: /^金額/ })[0]).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('columnheader', { name: /^金額/ })[1]).toHaveAttribute('aria-sort', 'none')
  })

  it('並べても、選んだ行のチェックは保たれ、合計も変わらない', () => {
    setup(candidates())
    fireEvent.click(debitBox('ランチ'))
    const totalBefore = screen.getAllByText(formatCurrency(1200, 'JPY')).length
    fireEvent.click(button('摘要'))
    expect(memos()).toEqual(['コンビニ', 'ランチ', '返品'])
    expect(debitBox('ランチ')).toBeChecked()
    expect(debitBox('コンビニ')).not.toBeChecked()
    expect(screen.getAllByText(formatCurrency(1200, 'JPY')).length).toBe(totalBefore)
  })

  it('割勘済みの行は、並べても表に出ない', () => {
    const data = makeData([splitEntry(), convenience()])
    data.memberships = [
      { id: 1, linkGroupId: 1, journalEntryId: 1, createdAt: '' },
      { id: 2, linkGroupId: 1, journalEntryId: 3, createdAt: '' },
    ] as never
    setup(data)
    fireEvent.click(button('摘要'))
    expect(memos()).not.toContain('ランチの割勘')
    expect(memos()).not.toContain('ランチ')
  })

  it('絞り込み条件を変えると、並び替えは解除される', () => {
    function Harness() {
      const [filter, setFilter] = useState<JournalEntryFilter>({})
      const data = candidates()
      return (
        <SplitTab
          data={data}
          derived={deriveSplitSettle(data)}
          repositories={{} as unknown as SplitSettleRepositories}
          today="2026-10-31"
          onChanged={async () => {}}
          filter={filter}
          onFilterChange={setFilter}
          filterOpen
          onFilterOpenChange={() => {}}
        />
      )
    }
    render(<Harness />)
    fireEvent.click(button('摘要'))
    expect(header('摘要')).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: 'ラ' } })
    expect(header('摘要')).toHaveAttribute('aria-sort', 'none')
  })
})

/**
 * 分担バー(計画Issue #301)。分担の設定を候補の表の上に固定するバーにし、矢印のボタンで2段目をたためる。
 * 固定そのもの(position: sticky と表の見出しの位置)は jsdom では確かめられないため、実機で確認する。
 * ここでは、バーが表より前にあること、たたみ方・開き方、たたんだときの要約、たたんだまま記録して入力エラーが出たときに
 * 自動で開くこと、選択の解除を検証する。
 */
describe('SplitTab 分担バー', () => {
  const foldButton = () => screen.getByRole('button', { name: /^分担の設定を(たたむ|開く)$/ })

  it('分担のバーは、候補の表より前(上)に置く', () => {
    setup()

    const bar = screen.getByRole('region', { name: '分担' })
    const table = screen.getByRole('region', { name: '割勘する行' })
    expect(bar.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('割勘仕訳のプレビューは、表の下のままにする', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()

    const table = screen.getByRole('region', { name: '割勘する行' })
    const preview = screen.getByRole('region', { name: '割勘仕訳のプレビュー' })
    expect(table.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('最初は開いていて、按分の方法・分担相手・摘要・精算バッチの欄が見える', () => {
    setup()

    expect(foldButton()).toHaveAttribute('aria-expanded', 'true')
    expect(foldButton()).toHaveAccessibleName('分担の設定をたたむ')
    expect(screen.getByLabelText('按分の方法')).toBeInTheDocument()
    expect(screen.getByLabelText('摘要')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^分担相手/ })).toHaveLength(2)
  })

  it('矢印のボタンの aria-controls は、2段目の欄がある(開いている)間だけ付け、たたんでいる間は外す(参照先が無いため)', () => {
    setup()

    expect(foldButton()).toHaveAttribute('aria-controls', 'split-bar-fields')
    expect(document.getElementById('split-bar-fields')).not.toBeNull()

    fireEvent.click(foldButton())
    expect(document.getElementById('split-bar-fields')).toBeNull()
    expect(foldButton()).not.toHaveAttribute('aria-controls')
  })

  it('矢印のボタンでたたむと2段目の欄が消え、もう一度押すと元の入力のまま開く', () => {
    setup()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: 'ランチの割勘' } })

    fireEvent.click(foldButton())
    expect(foldButton()).toHaveAttribute('aria-expanded', 'false')
    expect(foldButton()).toHaveAccessibleName('分担の設定を開く')
    expect(screen.queryByLabelText('摘要')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('按分の方法')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ 分担相手を追加' })).not.toBeInTheDocument()

    fireEvent.click(foldButton())
    expect(screen.getByLabelText('摘要')).toHaveValue('ランチの割勘')
  })

  it('たたんでいる間も、選んだ行の数・合計と「割勘を記録」は見える', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    chooseCase()
    fireEvent.click(foldButton())

    const bar = screen.getByRole('region', { name: '分担' })
    expect(within(bar).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1200, 'JPY'))
    expect(within(bar).getByRole('button', { name: '割勘を記録' })).toBeEnabled()
  })

  it('たたんだときは、按分の方法・分担相手と割合・案件を1行の要約で出す(案件が未選択なら未選択と出す)', () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    chooseBothPartners()
    fireEvent.click(foldButton())

    const summary = screen.getByRole('region', { name: '分担' })
    expect(summary).toHaveTextContent('割合で分ける')
    expect(summary).toHaveTextContent('妻 50%')
    expect(summary).toHaveTextContent('夫 50%')
    expect(summary).toHaveTextContent('案件が未選択です')

    fireEvent.click(foldButton())
    chooseCase()
    fireEvent.click(foldButton())
    expect(screen.getByRole('region', { name: '分担' })).toHaveTextContent('案件「10月の飲み会」')
  })

  it('たたんだまま記録して、分担相手のエラーになったときも、自動で開く', async () => {
    setup()
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(foldButton())
    fireEvent.click(foldButton())
    chooseCase()
    fireEvent.click(foldButton())

    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('分担相手を選んでください')
    expect(foldButton()).toHaveAttribute('aria-expanded', 'true')
  })

  it('「選択をすべて解除」で選んだ行がすべて外れ、行を選んでいないときは押せない', () => {
    setup()
    const clear = () => screen.getByRole('button', { name: '選択をすべて解除' })
    expect(clear()).toBeDisabled()

    fireEvent.click(debitBox('ランチ'))
    expect(clear()).toBeEnabled()
    fireEvent.click(clear())

    expect(debitBox('ランチ')).not.toBeChecked()
    expect(clear()).toBeDisabled()
  })
})

/**
 * 割勘タブの表の列の並び(計画Issue #325)。仕訳一覧の明細行単位の表と同じ 科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額 の順で、
 * 候補の表にもプレビューの表にもプロジェクトの列があること、プロジェクトの列も並び替え・列幅の調整ができることを検証する。
 */
describe('SplitTab: 列の並びとプロジェクトの列(計画Issue #325)', () => {
  const STORAGE_KEY = 'localbudget:split-line-table-column-widths'
  afterEach(() => localStorage.removeItem(STORAGE_KEY))

  const dataWithProject = () => {
    const data = makeData([
      entry(5, '2026-10-20', '宿代', 'manual', [
        line(51, 5, 'debit', 1, 42000, { projectId: 5, counterpartyId: 9, householdMemberId: 2 }),
        line(52, 5, 'credit', 2, 42000),
      ]),
    ])
    data.projects = [{ id: 5, name: '夏の旅行', isActive: true } as never]
    return data
  }

  it('候補の表の見出しは、借方・貸方とも 科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額 の順に並ぶ', () => {
    setup(dataWithProject())

    const heads = within(screen.getByRole('region', { name: '割勘する行' }))
      .getAllByRole('columnheader')
      .map((h) => h.textContent ?? '')
    const names = ['科目', '取引先・精算バッチ', 'プロジェクト', '世帯メンバー', '金額']
    for (const side of [0, 1]) {
      const idx = names.map((name) => heads.map((h, i) => (h.startsWith(name) || (name === '科目' && h.endsWith('の科目')) ? i : -1)).filter((i) => i >= 0)[side])
      expect(idx.every((i) => i !== undefined)).toBe(true)
      expect(idx).toEqual([...idx].sort((a, b) => a - b))
    }
  })

  it('候補の行には、借方の側が 科目・取引先・プロジェクト・世帯メンバー・金額 の順でセルが並ぶ', () => {
    setup(dataWithProject())

    const cells = within(rowOf('宿代')).getAllByRole('cell').map((c) => c.textContent)
    const start = cells.indexOf('食費')
    expect(cells.slice(start, start + 5)).toEqual(['食費', '友人A', '夏の旅行', '妻', formatCurrency(42000, 'JPY')])
  })

  it('プロジェクトの見出しにも、並び替えボタンと列幅のつまみがある(借方・貸方とも)', () => {
    setup(dataWithProject())

    expect(screen.getAllByRole('button', { name: 'プロジェクト' })).toHaveLength(2)
    expect(screen.getByRole('separator', { name: '借方のプロジェクトの列幅' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: '貸方のプロジェクトの列幅' })).toBeInTheDocument()
  })

  it('プロジェクトの列幅を変えると保存され、貸方の列幅も連動する。保存のない列幅は初期値で補う', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ memo: 300 }))
    setup(dataWithProject())
    const handle = (name: string) => screen.getByRole('separator', { name })
    const before = Number(handle('借方のプロジェクトの列幅').getAttribute('aria-valuenow'))
    expect(before).toBeGreaterThan(0)

    fireEvent.keyDown(handle('借方のプロジェクトの列幅'), { key: 'ArrowRight' })

    expect(handle('貸方のプロジェクトの列幅').getAttribute('aria-valuenow')).toBe(String(before + 8))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').project).toBe(before + 8)
  })

  it('プロジェクトの見出しを押すと、プロジェクトの名前で並び替わる', () => {
    const data = dataWithProject()
    data.entries = [
      ...data.entries,
      entry(6, '2026-10-21', '別の旅行', 'manual', [line(61, 6, 'debit', 1, 100, { projectId: 6 }), line(62, 6, 'credit', 2, 100)]),
    ]
    data.projects = [{ id: 5, name: 'ぞう', isActive: true } as never, { id: 6, name: 'あひる', isActive: true } as never]
    setup(data)

    fireEvent.click(screen.getAllByRole('button', { name: 'プロジェクト' })[0])

    const memos = within(screen.getByRole('region', { name: '割勘する行' }))
      .getAllByRole('button', { name: /^(宿代|別の旅行|ランチ)$/ })
      .map((b) => b.textContent)
    expect(memos.indexOf('別の旅行')).toBeLessThan(memos.indexOf('宿代'))
  })

  it('割勘仕訳のプレビューは、借方・貸方とも 科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額 の10列で、元の行のプロジェクトを出す', () => {
    setup(dataWithProject())
    fireEvent.click(debitBox('宿代'))
    choosePartnersAndCase()

    const table = screen.getByRole('table', { name: '割勘仕訳' })
    const heads = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(heads).toEqual([
      '借方の科目',
      '取引先・精算バッチ',
      'プロジェクト',
      '世帯メンバー',
      '金額',
      '貸方の科目',
      '取引先・精算バッチ',
      'プロジェクト',
      '世帯メンバー',
      '金額',
    ])
    const first = Array.from(table.querySelectorAll('tbody tr')[0].querySelectorAll('td')).map((c) => c.textContent)
    expect(first[0]).toBe('食費')
    expect(first[2]).toBe('夏の旅行')
    expect(first[7]).toBe('夏の旅行')
  })
})

/**
 * 絞り込み欄の置き場所(計画Issue #355)。絞り込み欄は、タブ直下ではなく、候補の表のカードの中、ページ送り(表の上)の直上に置く。
 * 下スクロールで隠れ・上スクロールで出る枠(ScrollHideBar)に入っており、開閉ボタンの行(見出し)は欄が隠れても残る。
 */
describe('SplitTab: 絞り込み欄の置き場所(計画Issue #355)', () => {
  it('絞り込み欄は候補の表のカードの外の直上にあり、カードの中に枠が入れ子にならない(計画Issue #375)', () => {
    setup(makeData(), { filterOpen: true })

    const card = screen.getByRole('region', { name: '割勘する行' })
    const panel = screen.getByRole('search', { name: '仕訳の絞り込み' })

    expect(card).not.toContainElement(panel)
    expect(panel.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 見出しの行とカードの間(カードの直前の兄弟)に、欄の枠が1つだけ置かれる
    expect(card.previousElementSibling).toContainElement(panel)
  })

  it('絞り込みの開閉ボタンは欄の外(見出しの行)にあり、欄を閉じていても出ている', () => {
    setup(makeData(), { filterOpen: false })

    expect(screen.getByRole('button', { name: '絞り込みを開く' })).toBeInTheDocument()
    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()
  })
})

/**
 * 割勘タブの候補表からの仕訳の編集(計画Issue #378、承認済みモックアップ)。仕訳の先頭行のコメントの右に編集アイコンがあり、
 * 押すと仕訳画面と同じ入力欄の編集ダイアログが開く。保存しても割勘画面から移動せず、チェック・並び替えを保ち、
 * 編集で割勘の対象でなくなった選択行は通知して外し、金額が変わったら合計を再計算する。
 * 保存は偽Repositoryの update が「サーバー側のデータ」を書き換え、onChanged がそれを読み直して返す形で再現する。
 */
describe('SplitTab: 候補表からの仕訳の編集(計画Issue #378)', () => {
  const coffee = () =>
    entry(5, '2026-10-04', 'コーヒー', 'manual', [line(51, 5, 'debit', 1, 400), line(52, 5, 'credit', 2, 400)])

  /** 編集アイコン(仕訳の先頭行のコメントの右) */
  const editButton = (memo: string) => within(rowOf(memo)).getByRole('button', { name: `仕訳「${memo}」を編集` })

  /**
   * 編集つきの割勘タブ。applyEdit は、保存(update)が呼ばれたときの「サーバー側のデータの変化」。onChanged は変化後のデータを
   * 画面へ渡し、そのデータを返す(SplitSettleScreen の読み直しと同じ)
   */
  function setupEditable(initial: SplitSettleData, applyEdit: (data: SplitSettleData) => SplitSettleData = (d) => d, updateError?: Error) {
    let server = initial
    const update = vi.fn(async (_id: number, _input: unknown) => {
      if (updateError !== undefined) throw updateError
      server = applyEdit(server)
      return {} as JournalEntry
    })
    const repositories = {
      journalEntryRepository: { create: vi.fn(), update, delete: vi.fn() },
      journalEntryLinkGroupRepository: { linkAllAnchors: vi.fn() },
      settlementBatchRepository: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
      settlementBatchGroupRepository: { create: vi.fn() },
      counterpartyRepository: {
        create: vi.fn(async (input: { name: string; counterpartyGroupId?: number | null }) => {
          const created = { id: 50, name: input.name, counterpartyGroupId: input.counterpartyGroupId ?? null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }
          server = { ...server, counterparties: [...server.counterparties, created] }
          return created
        }),
      },
      counterpartyGroupRepository: { create: vi.fn() },
      projectRepository: {
        create: vi.fn(async (input: { name: string; projectGroupId?: number | null }) => {
          const created = { id: 60, name: input.name, projectGroupId: input.projectGroupId ?? null, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' }
          server = { ...server, projects: [...server.projects, created] }
          return created
        }),
      },
      projectGroupRepository: { create: vi.fn() },
      accountRepository: { create: vi.fn() },
      accountGroupRepository: { create: vi.fn() },
    }
    const onChanged = vi.fn(async () => server)
    function Harness() {
      const [data, setData] = useState(initial)
      return (
        <SettlementBatchGroupsContext.Provider value={[CASE_GROUP]}>
          <SplitTab
            data={data}
            derived={deriveSplitSettle(data)}
            repositories={repositories as unknown as SplitSettleRepositories}
            today="2026-10-31"
            onChanged={async () => {
              const next = await onChanged()
              setData(next)
              return next
            }}
            filter={{}}
            onFilterChange={() => {}}
            filterOpen={false}
            onFilterOpenChange={() => {}}
          />
        </SettlementBatchGroupsContext.Provider>
      )
    }
    render(<Harness />)
    return { update, onChanged, repositories }
  }

  /** 摘要を書き換えるサーバー側の編集 */
  const renameEntry = (id: number, memo: string) => (d: SplitSettleData) => ({
    ...d,
    entries: d.entries.map((e) => (e.id === id ? { ...e, memo } : e)),
  })

  it('編集アイコンは、仕訳の先頭行のコメントのセルの中にあり、コメントの文字は別の要素で出す', () => {
    setupEditable(makeData())
    const commentCell = editButton('ランチ').closest('td') as HTMLElement
    expect(commentCell).toBe(rowOf('ランチ').querySelectorAll('td')[3])
    expect(editButton('ランチ')).toHaveAttribute('title', '仕訳を編集')
  })

  it('複合仕訳でも、編集アイコンは仕訳の先頭行にだけ出す', () => {
    const multi = entry(8, '2026-10-07', 'まとめ買い', 'manual', [
      line(81, 8, 'debit', 1, 700),
      line(82, 8, 'debit', 1, 300),
      line(83, 8, 'credit', 2, 1000),
    ])
    setupEditable(makeData([multi]))
    expect(screen.getAllByRole('button', { name: '仕訳「まとめ買い」を編集' })).toHaveLength(1)
  })

  it('編集アイコンを押すと、割勘画面のまま編集ダイアログが開き、チェックの状態は変わらない', () => {
    setupEditable(makeData())
    fireEvent.click(debitBox('ランチ'))

    fireEvent.click(editButton('ランチ'))

    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('ランチ')).toBeInTheDocument()
    expect(debitBox('ランチ')).toBeChecked()
  })

  it('編集アイコンを押しても、その行のチェックは切り替わらない', () => {
    setupEditable(makeData())
    fireEvent.click(editButton('ランチ'))
    expect(debitBox('ランチ')).not.toBeChecked()
  })

  it('編集ダイアログに「仕訳を削除」はない', () => {
    setupEditable(makeData())
    fireEvent.click(editButton('ランチ'))
    expect(screen.queryByRole('button', { name: /仕訳を削除/ })).not.toBeInTheDocument()
  })

  it('保存すると、Repositoryの update を仕訳のidで呼び、ダイアログを閉じて、候補を読み直して表に反映する(チェックは保たれる)', async () => {
    const { update, onChanged } = setupEditable(makeData(), renameEntry(1, '夕食'))
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(editButton('ランチ'))
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })

    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).not.toBeInTheDocument())
    expect(update).toHaveBeenCalledWith(1, expect.objectContaining({ memo: '夕食', lines: [expect.objectContaining({ id: 11 }), expect.objectContaining({ id: 12 })] }))
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(debitBox('夕食')).toBeChecked()
  })

  it('保存したら、バーに「仕訳を保存しました」と出す', async () => {
    setupEditable(makeData(), renameEntry(1, '夕食'))
    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('仕訳を保存しました')).toBeInTheDocument()
  })

  it('保存に失敗したら、ダイアログを閉じずにエラーを出し、候補は読み直さない', async () => {
    const { onChanged } = setupEditable(makeData(), (d) => d, new Error('保存できませんでした'))
    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした')
    expect(screen.getByRole('dialog', { name: '仕訳を編集' })).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('編集で科目が資産に変わって割勘の対象でなくなった選択行は、通知して選択から外し、合計を再計算する', async () => {
    const toAsset = (d: SplitSettleData) => ({
      ...d,
      entries: d.entries.map((e) =>
        e.id === 1 ? { ...e, lines: e.lines.map((l) => (l.id === 11 ? { ...l, accountId: 6 } : l)) } : e,
      ),
    })
    setupEditable(makeData([coffee()]), toAsset)
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(debitBox('コーヒー'))
    expect(screen.getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1600, 'JPY'))

    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('「ランチ」の1行は、割勘の対象ではなくなったため、選択から外しました。')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(400, 'JPY')))
    expect(debitBox('コーヒー')).toBeChecked()
  })

  it('割勘の対象でなくなった行が選ばれていなかったら、通知を出さない', async () => {
    const toAsset = (d: SplitSettleData) => ({
      ...d,
      entries: d.entries.map((e) =>
        e.id === 1 ? { ...e, lines: e.lines.map((l) => (l.id === 11 ? { ...l, accountId: 6 } : l)) } : e,
      ),
    })
    setupEditable(makeData([coffee()]), toAsset)
    fireEvent.click(debitBox('コーヒー'))
    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await screen.findByText('仕訳を保存しました')
    expect(screen.queryByText(/割勘の対象ではなくなった/)).not.toBeInTheDocument()
  })

  it('編集で金額が変わったら、選んだ行の合計を再計算する', async () => {
    const raise = (d: SplitSettleData) => ({
      ...d,
      entries: d.entries.map((e) =>
        e.id === 1 ? { ...e, lines: e.lines.map((l) => (l.id === 11 || l.id === 12 ? { ...l, amount: 1500 } : l)) } : e,
      ),
    })
    setupEditable(makeData(), raise)
    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(screen.getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(1500, 'JPY')))
  })

  it('並び替えは押した時点の値で固定され、編集で並びの基準の値が変わっても、並びは保たれる', async () => {
    const lunchLate = (d: SplitSettleData) => ({
      ...d,
      entries: d.entries.map((e) => (e.id === 1 ? { ...e, memo: 'ん夕食' } : e)),
    })
    setupEditable(makeData([coffee()]), lunchLate)
    const memos = () => Array.from(document.querySelectorAll('.journal-line-table__memo')).map((b) => b.textContent)
    // 摘要の昇順: コーヒー < ランチ
    fireEvent.click(screen.getAllByRole('button', { name: /^摘要$/ })[0])
    expect(memos()).toEqual(['コーヒー', 'ランチ'])

    fireEvent.click(editButton('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await screen.findByText('仕訳を保存しました')
    // 摘要を変えて文字コード順では最後になっても、並びは固定のまま
    expect(memos()).toEqual(['コーヒー', 'ん夕食'])
    expect(screen.getAllByRole('columnheader', { name: /^摘要/ })[0]).toHaveAttribute('aria-sort', 'ascending')
  })

  describe('「+ 〜を追加」(仕訳画面と同じ扱い)', () => {
    const inEditor = () => within(screen.getByRole('dialog', { name: '仕訳を編集' }))
    const dialogNamed = (name: string) => within(screen.getByRole('dialog', { name }))

    it('科目の選択欄に「+ 〜を追加」が出る', () => {
      setupEditable(makeData())
      fireEvent.click(editButton('ランチ'))
      fireEvent.click(inEditor().getAllByRole('button', { name: /^科目/ })[0])
      expect(within(screen.getByRole('dialog', { name: '科目' })).getByRole('button', { name: /^\+ .*追加$/ })).toBeInTheDocument()
    })

    it('取引先の「+ 〜を追加」で作ると、Repositoryで作成して読み直し、作った取引先が行に選ばれる(編集中の内容は消えない)', async () => {
      const { repositories, onChanged } = setupEditable(makeData())
      fireEvent.click(editButton('ランチ'))
      fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })

      fireEvent.click(inEditor().getAllByRole('button', { name: /^取引先/ })[0])
      fireEvent.click(within(screen.getByRole('dialog', { name: '取引先' })).getByRole('button', { name: /^\+ .*追加$/ }))
      fireEvent.change(dialogNamed('取引先を追加').getByLabelText('取引先名'), { target: { value: '新しい店' } })
      fireEvent.click(dialogNamed('取引先を追加').getByRole('button', { name: '追加' }))

      await waitFor(() => expect(repositories.counterpartyRepository.create).toHaveBeenCalledWith({ name: '新しい店', counterpartyGroupId: null }))
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      await waitFor(() => expect(inEditor().getAllByRole('button', { name: /^取引先/ })[0]).toHaveTextContent('新しい店'))
      expect(screen.getByDisplayValue('夕食')).toBeInTheDocument()
    })

    it('プロジェクトの「+ 〜を追加」で作ると、Repositoryで作成して読み直し、作ったプロジェクトが行に選ばれる', async () => {
      const { repositories } = setupEditable(makeData())
      fireEvent.click(editButton('ランチ'))

      fireEvent.click(inEditor().getAllByRole('button', { name: /^プロジェクト/ })[0])
      fireEvent.click(within(screen.getByRole('dialog', { name: 'プロジェクト' })).getByRole('button', { name: /^\+ .*追加$/ }))
      fireEvent.change(dialogNamed('プロジェクトを追加').getByLabelText('プロジェクト名'), { target: { value: '夏の旅行' } })
      fireEvent.click(dialogNamed('プロジェクトを追加').getByRole('button', { name: '追加' }))

      await waitFor(() => expect(repositories.projectRepository.create).toHaveBeenCalledWith({ name: '夏の旅行', projectGroupId: null }))
      await waitFor(() => expect(inEditor().getAllByRole('button', { name: /^プロジェクト/ })[0]).toHaveTextContent('夏の旅行'))
    })

    it('追加ダイアログは、編集ダイアログより前面(入れ子用のz-index)に出る', () => {
      setupEditable(makeData())
      fireEvent.click(editButton('ランチ'))
      fireEvent.click(inEditor().getAllByRole('button', { name: /^取引先/ })[0])
      fireEvent.click(within(screen.getByRole('dialog', { name: '取引先' })).getByRole('button', { name: /^\+ .*追加$/ }))
      expect(screen.getByRole('dialog', { name: '取引先を追加' }).parentElement).toHaveClass('import-dialog__backdrop--nested')
    })

    it('科目の「+ 〜を追加」を押すと、編集ダイアログより前面に「科目を登録」のダイアログが開く', () => {
      setupEditable(makeData())
      fireEvent.click(editButton('ランチ'))
      fireEvent.click(inEditor().getAllByRole('button', { name: /^科目/ })[0])
      fireEvent.click(within(screen.getByRole('dialog', { name: '科目' })).getByRole('button', { name: /^\+ .*追加$/ }))
      expect(screen.getByRole('dialog', { name: '科目を登録' }).parentElement).toHaveClass('import-dialog__backdrop--nested')
    })

    it('精算バッチの欄(立替金の行)の選択欄に「+ 新しいバッチ」が出る', () => {
      const data = makeData([
        entry(9, '2026-10-08', '立替の入力', 'manual', [line(91, 9, 'debit', 1, 500), line(92, 9, 'credit', 3, 500, { settlementBatchId: 7 })]),
      ])
      data.batches = [
        { id: 7, name: '沖縄旅行', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' },
      ] as never
      setupEditable(data)
      fireEvent.click(editButton('立替の入力'))
      fireEvent.click(inEditor().getAllByRole('button', { name: /^精算バッチ/ })[0])
      expect(within(screen.getByRole('dialog', { name: '精算バッチ' })).getByRole('button', { name: /新しいバッチ/ })).toBeInTheDocument()
    })
  })

  it('変更があるままキャンセルすると、破棄の確認を挟み、保存(update)は呼ばない', () => {
    const { update } = setupEditable(makeData())
    fireEvent.click(editButton('ランチ'))
    fireEvent.change(screen.getByDisplayValue('ランチ'), { target: { value: '夕食' } })
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.getByRole('dialog', { name: '変更を破棄しますか?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '破棄する' }))
    expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).not.toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
  })
})

describe('SplitTab: 一時保存と下書きの再開(計画Issue #410)', () => {
  const snapshot = (overrides: Partial<ExpenseSplitSnapshot> = {}): ExpenseSplitSnapshot => ({
    version: 1,
    sourceLineIds: [11],
    allocationMode: 'ratio',
    participants: [
      { kind: 'householdMember', targetId: 2, ratioInput: '50', amountInput: '' },
      { kind: 'householdMember', targetId: 1, ratioInput: '50', amountInput: '' },
    ],
    caseGroupId: 300,
    batchPicks: {},
    memo: '焼肉',
    bookkeeperMemberId: null,
    summary: { caseName: '10月の飲み会', memo: '焼肉', partnerLabel: '妻 50% / 夫 50%', totalAmount: 1200 },
    ...overrides,
  })
  const draftOf = (overrides: Partial<ExpenseSplitSnapshot> = {}, id = 5): ExpenseSplitDraft => ({
    id,
    origin: 'cancelled',
    createdAt: '2026-12-16 00:00:00',
    updatedAt: '2026-12-16 00:12:00',
    snapshot: snapshot(overrides),
  })

  it('「一時保存」は、行を1つも選んでいなくても押せ、入力のスナップショットで下書きを作って、保存したことを知らせる', async () => {
    const { repositories } = setup()

    const button = screen.getByRole('button', { name: '一時保存' })
    expect(button).toBeEnabled()
    fireEvent.click(button)

    await waitFor(() => expect(screen.getByText('一時保存しました')).toBeInTheDocument())
    const [saved] = repositories.expenseSplitDraftRepository.create.mock.calls[0]
    expect(saved).toMatchObject({ version: 1, sourceLineIds: [], caseGroupId: null })
  })

  it('一時保存は、相手が未選択・案件が未選択・割合が合わないままでも、検証で止まらずに保存できる', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    fireEvent.click(screen.getByRole('button', { name: '一時保存' }))

    await waitFor(() => expect(repositories.expenseSplitDraftRepository.create).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(repositories.expenseSplitDraftRepository.create.mock.calls[0][0].participants).toHaveLength(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('一時保存は、選んだ行・分担・案件・摘要を保存し、割勘仕訳も精算バッチも作らない', async () => {
    const { repositories } = setup()

    fireEvent.click(debitBox('ランチ'))
    choosePartnersAndCase()
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '焼肉' } })
    fireEvent.click(screen.getByRole('button', { name: '一時保存' }))

    await waitFor(() => expect(repositories.expenseSplitDraftRepository.create).toHaveBeenCalled())
    expect(repositories.expenseSplitDraftRepository.create.mock.calls[0][0]).toMatchObject({
      sourceLineIds: [11],
      caseGroupId: 300,
      memo: '焼肉',
      participants: [
        { kind: 'householdMember', targetId: 2 },
        { kind: 'householdMember', targetId: 1 },
      ],
    })
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(repositories.settlementBatchRepository.create).not.toHaveBeenCalled()
  })

  it('一時保存のあと、もう一度押すと、同じ下書きを上書きする(下書きが増えない)', async () => {
    const { repositories } = setup()

    fireEvent.click(screen.getByRole('button', { name: '一時保存' }))
    await waitFor(() => expect(repositories.expenseSplitDraftRepository.create).toHaveBeenCalledTimes(1))
    await screen.findByText('一時保存しました')
    fireEvent.click(screen.getByRole('button', { name: '一時保存' }))

    await waitFor(() => expect(repositories.expenseSplitDraftRepository.update).toHaveBeenCalledWith(9, expect.anything()))
    expect(repositories.expenseSplitDraftRepository.create).toHaveBeenCalledTimes(1)
  })

  it('下書きのRepositoryが無いときは、「一時保存」を出さない', () => {
    setup(makeData(), { withoutDrafts: true })

    expect(screen.queryByRole('button', { name: '一時保存' })).not.toBeInTheDocument()
  })

  it('下書きを再開すると、選んだ行・分担・案件・摘要が戻り、「下書きを再開中」を1行で出す', () => {
    setup(makeData(), { resumeDraft: draftOf() })

    expect(debitBox('ランチ')).toBeChecked()
    expect(screen.getByLabelText('摘要')).toHaveValue('焼肉')
    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText(/^下書きを再開中/)).toBeInTheDocument()
    expect(within(panel).getByText('選んだ行').nextElementSibling).toHaveTextContent('1行')
    expect(within(panel).queryByRole('button', { name: '詳細' })).not.toBeInTheDocument()
  })

  it('再開は、保存したときの金額ではなく、いまの元の行の金額で合計を計算し直す', () => {
    const data = makeData()
    data.entries = data.entries.map((e) =>
      e.id === 1 ? { ...e, lines: e.lines.map((l) => (l.id === 11 || l.id === 12 ? { ...l, amount: 3000 } : l)) } : e,
    )
    setup(data, { resumeDraft: draftOf() })

    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('選択した合計').nextElementSibling).toHaveTextContent(formatCurrency(3000, 'JPY'))
  })

  it('戻せなかった行は外して、「N行を外しました: 内訳」と「詳細」を出す。内訳は理由ごとの件数', () => {
    const data = makeData()
    data.sourceLinks = [{ splitEntryId: 3, sourceLineId: 21 }]
    setup(data, { resumeDraft: draftOf({ sourceLineIds: [11, 21, 999] }) })

    expect(debitBox('ランチ')).toBeChecked()
    const panel = screen.getByRole('region', { name: '分担' })
    expect(within(panel).getByText('2行を外しました:')).toBeInTheDocument()
    expect(within(panel).getByText('割勘済み1・削除済み1')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '詳細' })).toBeInTheDocument()
  })

  it('「詳細」で、外した行のダイアログを開き、閉じられる', () => {
    const data = makeData()
    data.sourceLinks = [{ splitEntryId: 3, sourceLineId: 21 }]
    setup(data, { resumeDraft: draftOf({ sourceLineIds: [11, 21, 999] }) })

    fireEvent.click(screen.getByRole('button', { name: '詳細' }))
    const dialog = screen.getByRole('dialog', { name: '外した行' })
    expect(within(dialog).getByText('2行を外しました。うち1行は削除済みのため、下の表には出ません。')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))

    expect(screen.queryByRole('dialog', { name: '外した行' })).not.toBeInTheDocument()
  })

  it('案件・分担相手などが無いときは、外したことを通知し、画面は壊れない', () => {
    setup(makeData(), { resumeDraft: draftOf({ caseGroupId: 777, participants: [{ kind: 'householdMember', targetId: 55, ratioInput: '100', amountInput: '' }] }) })

    expect(screen.getByText(/案件「10月の飲み会」が見つからないため、未選択に戻しました/)).toBeInTheDocument()
    expect(screen.getByText(/分担相手1人が見つからないため、未選択に戻しました/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '割勘を記録' })).toBeDisabled()
  })

  it('再開した下書きに一時保存し直すと、その下書きを上書きする', async () => {
    const { repositories } = setup(makeData(), { resumeDraft: draftOf() })

    fireEvent.click(screen.getByRole('button', { name: '一時保存' }))

    await waitFor(() => expect(repositories.expenseSplitDraftRepository.update).toHaveBeenCalledWith(5, expect.anything()))
    expect(repositories.expenseSplitDraftRepository.create).not.toHaveBeenCalled()
  })

  it('再開した下書きから割勘を記録すると、その下書きを削除し、再開の終わりを知らせる', async () => {
    const onResumeEnd = vi.fn()
    const { repositories, onChanged } = setup(makeData(), { resumeDraft: draftOf(), onResumeEnd })

    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    expect(repositories.expenseSplitDraftRepository.delete).toHaveBeenCalledWith(5)
    expect(onResumeEnd).toHaveBeenCalled()
  })

  it('記録に失敗したときは、再開した下書きを消さない', async () => {
    const { repositories } = setup(makeData(), { resumeDraft: draftOf() })
    repositories.journalEntryRepository.create.mockRejectedValue(new Error('失敗'))

    fireEvent.click(screen.getByRole('button', { name: '割勘を記録' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('割勘を記録できませんでした'))
    expect(repositories.expenseSplitDraftRepository.delete).not.toHaveBeenCalled()
  })
})
