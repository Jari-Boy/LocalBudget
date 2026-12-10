// @vitest-environment jsdom
/**
 * 精算タブ(SettleTab、計画Issue #153・#342)のコンポーネントテスト。承認済みモックアップの構成で、
 * 最初にバッチの一覧(「残っている残高」に誰の未収金・未払金がいくら残っているか。「未精算」「精算済み」(=クローズ済み、計画Issue #249)の切り替え、
 * 案件ごとのまとめ)を出し、バッチを押すと作業画面(向きのカード、仕訳の全行を並べた候補の表、対象・変更して選べる行の選択、
 * 精算完了・差額の計上、精算の仕訳の起票、関連仕訳のダイアログと紐づけの解除)に切り替わること、行を選んだまま戻ると確認が出ること、
 * バッチ名の変更・クローズ・再オープン・削除が作業画面の「バッチの操作」ダイアログから行えること、残高0での「クローズしますか?」の案内を、
 * インメモリの偽Repository(vi.fn)で検証する。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import type { JournalEntry, JournalLine, UpdateJournalEntryInput } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { SettlementBatchGroupsContext } from '../master/SettlementBatchGroupsContext'
import { SettleTab } from './SettleTab'
import { deriveSplitSettle, type SplitSettleData, type SplitSettleRepositories } from './splitSettleData'

afterEach(cleanup)

const BANK = 2
const ADVANCE = 3
const PAYABLE = 4
const GAIN = 6
const LOSS = 7

function account(
  id: number,
  name: string,
  category: Account['category'],
  isSystemManaged = false,
  systemRole: Account['systemRole'] = null,
): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged,
    systemRole,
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
  account(BANK, '普通預金', 'asset'),
  account(ADVANCE, '立替金', 'asset', true),
  account(PAYABLE, '未払金', 'liability', true),
  account(5, '給与', 'revenue'),
  account(GAIN, '雑収入', 'revenue', true, 'settlement_gain'),
  account(LOSS, '雑損失', 'expense', true, 'settlement_loss'),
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

function entry(id: number, date: string, memo: string, lines: JournalLine[], sourceType: JournalEntry['sourceType'] = 'manual'): JournalEntry {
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

function batch(id: number, name: string, counterpartyId: number | null = null, isActive = true): SettlementBatch {
  return { id, name, type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: counterpartyId === null ? 2 : null, counterpartyId, isActive, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' }
}

/** 10月分(未精算: 夫の立替金6000・妻の未払金6000)、9月分(残高0でクローズ済み=精算済み)、空のバッチ */
function makeData(): SplitSettleData {
  return {
    entries: [
      entry(
        100,
        '2026-10-30',
        '10月分の割勘',
        [
          line(1001, 100, 'debit', 1, 6000, { householdMemberId: 2 }),
          line(1002, 100, 'debit', ADVANCE, 6000, { householdMemberId: 1, settlementBatchId: 1 }),
          line(1003, 100, 'credit', 1, 6000, { householdMemberId: 1 }),
          line(1004, 100, 'credit', PAYABLE, 6000, { householdMemberId: 2, settlementBatchId: 1 }),
        ],
        'expense_splitting',
      ),
      entry(101, '2026-11-02', '妻から振込', [
        line(1011, 101, 'debit', BANK, 6000),
        line(1012, 101, 'credit', ADVANCE, 6000, { householdMemberId: 1 }),
      ]),
      entry(102, '2026-11-03', '妻から振込(端数あり)', [
        line(1021, 102, 'debit', BANK, 6150),
        line(1022, 102, 'credit', ADVANCE, 6150, { householdMemberId: 1 }),
      ]),
      entry(103, '2026-11-04', '未払金の支払い候補', [
        line(1031, 103, 'debit', PAYABLE, 6000, { householdMemberId: 2 }),
        line(1032, 103, 'credit', BANK, 6000),
      ]),
      entry(
        200,
        '2026-09-30',
        '9月分の割勘',
        [
          line(2001, 200, 'debit', ADVANCE, 3000, { householdMemberId: 1, settlementBatchId: 4 }),
          line(2002, 200, 'credit', PAYABLE, 3000, { householdMemberId: 2, settlementBatchId: 4 }),
        ],
        'expense_splitting',
      ),
      entry(201, '2026-10-05', '9月分の精算', [
        line(2011, 201, 'debit', BANK, 3000),
        line(2012, 201, 'credit', ADVANCE, 3000, { householdMemberId: 1, settlementBatchId: 4 }),
        line(2013, 201, 'debit', PAYABLE, 3000, { householdMemberId: 2, settlementBatchId: 4 }),
        line(2014, 201, 'credit', BANK, 3000),
      ]),
    ],
    accounts,
    accountGroups: [],
    counterparties: [{ id: 9, name: '友人A', isActive: true, counterpartyGroupId: null, sortOrder: 1 } as never],
    counterpartyGroups: [],
    projects: [],
    projectGroups: [],
    members: [
      { id: 1, name: '夫' },
      { id: 2, name: '妻' },
    ] as never,
    batches: [batch(1, '10月分 割勘(妻)'), batch(4, '9月分 割勘(妻)', null, false), batch(5, '空のバッチ')],
    memberships: [],
    sourceLinks: [],
    closeEntries: [],
  }
}

function setup(
  data: SplitSettleData = makeData(),
  options: { groups?: readonly SettlementBatchGroup[]; initialBatchId?: number | null; filterOpen?: boolean } = {},
) {
  const { groups = [], initialBatchId = null, filterOpen = false } = options
  const updated: { id: number; input: UpdateJournalEntryInput }[] = []
  const repositories = {
    journalEntryRepository: {
      update: vi.fn(async (id: number, input: UpdateJournalEntryInput) => {
        updated.push({ id, input })
        return { id } as JournalEntry
      }),
      delete: vi.fn(async () => {}),
      create: vi.fn(async () => ({ id: 900 }) as JournalEntry),
    },
    journalEntryLinkGroupRepository: { joinOrCreateGroups: vi.fn(async () => {}) },
    settlementBatchRepository: {
      create: vi.fn(),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => {}),
      deactivate: vi.fn(async () => ({})),
      activate: vi.fn(async () => ({})),
      recordCloseEntries: vi.fn(async () => {}),
      findCloseEntryIds: vi.fn(async (): Promise<number[]> => []),
    },
    counterpartyRepository: { create: vi.fn(async () => ({ id: 20, name: '新しい人' })) },
  }
  const onChanged = vi.fn(async () => {})
  /** 親(SplitSettleScreen)の代わり。作業画面のバッチと絞り込み条件を持つ */
  function Harness({ next }: { next: SplitSettleData }) {
    const [selectedBatchId, setSelectedBatchId] = useState<number | null>(initialBatchId)
    const [filter, setFilter] = useState<JournalEntryFilter>({})
    return (
      <SettlementBatchGroupsContext.Provider value={groups}>
        <SettleTab
          data={next}
          derived={deriveSplitSettle(next)}
          repositories={repositories as unknown as SplitSettleRepositories}
          today="2026-11-09"
          onChanged={onChanged}
          selectedBatchId={selectedBatchId}
          onSelectBatch={setSelectedBatchId}
          filter={filter}
          onFilterChange={setFilter}
          filterOpen={filterOpen}
          onFilterOpenChange={() => {}}
        />
      </SettlementBatchGroupsContext.Provider>
    )
  }
  const view = render(<Harness next={data} />)
  /** 親が書き込み後にデータを読み直した状態を再現する */
  const rerender = (next: SplitSettleData) => view.rerender(<Harness next={next} />)
  return { repositories, onChanged, updated, rerender }
}

const batchList = () => screen.getByRole('region', { name: '精算バッチ一覧' })
const bar = () => screen.getByRole('region', { name: '精算の対象' })
const lineTable = () => screen.getByRole('region', { name: '精算する行' })
const yen = (n: number) => formatCurrency(n, 'JPY')
/** 候補の表の、摘要を持つ仕訳の先頭の行 */
const rowOf = (memo: string) => within(lineTable()).getByRole('button', { name: memo }).closest('tr') as HTMLElement
const checkOf = (memo: string, name: RegExp) => within(rowOf(memo)).getByRole('checkbox', { name }) as HTMLInputElement
const openBatch = (name: string) => fireEvent.click(within(batchList()).getByRole('button', { name }))

describe('SettleTab: 精算バッチの一覧', () => {
  it('既定では未精算のバッチだけを出し、「残っている残高」に誰の未収金・未払金がいくら残っているかを出す', () => {
    setup()

    const row = within(batchList()).getByRole('button', { name: '10月分 割勘(妻)' }).closest('tr')!
    expect(row).toHaveTextContent(`妻の未払金 ${yen(6000)}`)
    expect(row).toHaveTextContent(`夫の未収金 ${yen(6000)}`)
    expect(within(batchList()).queryByRole('button', { name: '9月分 割勘(妻)' })).not.toBeInTheDocument()
    const emptyRow = within(batchList()).getByRole('button', { name: '空のバッチ' }).closest('tr')!
    expect(emptyRow).toHaveTextContent('明細なし')
  })

  it('「精算済み」で切り替えると精算済みのバッチを出し、件数をボタンに表示する', () => {
    setup()

    expect(screen.getByRole('button', { name: '未精算 2' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))

    expect(within(batchList()).getByRole('button', { name: '9月分 割勘(妻)' })).toBeInTheDocument()
    expect(within(batchList()).queryByRole('button', { name: '10月分 割勘(妻)' })).not.toBeInTheDocument()
  })

  it('状態の絞り込みは「未精算」と「精算済み」の2つだけで、精算済みはクローズ済みのこと', () => {
    setup()

    const filters = within(screen.getByRole('group', { name: '精算状況で絞り込む' })).getAllByRole('button')
    expect(filters.map((b) => b.textContent)).toEqual(['未精算 2', '精算済み 1'])
  })

  it('バッチがひとつもないときは、その旨を出す', () => {
    setup({ ...makeData(), batches: [] })

    expect(screen.getByText('精算バッチはまだありません。割勘を記録すると作られます。')).toBeInTheDocument()
  })

  it('バッチを押すと同じタブの中で作業画面に切り替わり、「← バッチ一覧」で一覧に戻る', () => {
    setup()
    expect(screen.queryByRole('region', { name: '精算の対象' })).not.toBeInTheDocument()

    openBatch('10月分 割勘(妻)')
    expect(bar()).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '精算バッチ一覧' })).not.toBeInTheDocument()

    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))
    expect(batchList()).toBeInTheDocument()
  })

  it('クローズ済みのバッチを開くと、候補の表は出さず、クローズ済みの案内と「このバッチの仕訳」を出す', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))

    openBatch('9月分 割勘(妻)')

    expect(screen.queryByRole('region', { name: '精算する行' })).not.toBeInTheDocument()
    expect(within(bar()).getByText(/クローズ済みのバッチです/)).toBeInTheDocument()
    expect(within(bar()).getByRole('button', { name: /^このバッチの仕訳/ })).toBeInTheDocument()
  })

  it('クローズ済みなのに残高があるバッチは、精算済みの一覧で先頭に並び、残高ありの印と、作業画面の警告を出す', () => {
    const data = makeData()
    data.batches = [batch(1, '10月分 割勘(妻)'), batch(4, '9月分 割勘(妻)', null, false), batch(5, '空のバッチ', null, false)]
    data.entries = [
      ...data.entries,
      entry(300, '2026-11-10', 'クローズ後に直した仕訳', [
        line(3001, 300, 'debit', ADVANCE, 800, { householdMemberId: 1, settlementBatchId: 5 }),
        line(3002, 300, 'credit', BANK, 800),
      ]),
    ]
    setup(data)

    fireEvent.click(screen.getByRole('button', { name: '精算済み 2' }))

    const names = within(batchList())
      .getAllByRole('button', { name: /割勘|空の/ })
      .map((b) => b.textContent)
    expect(names).toEqual(['空のバッチ', '9月分 割勘(妻)'])
    expect(within(batchList()).getByText('残高あり')).toBeInTheDocument()
    openBatch('空のバッチ')
    expect(screen.getByText(/精算済みですが、残高が残っています/)).toBeInTheDocument()
  })

  it('作業画面で開いていたバッチが削除などで無くなったときは、一覧に戻る', () => {
    const view = setup(makeData(), { initialBatchId: 5 })
    expect(bar()).toBeInTheDocument()

    view.rerender({ ...makeData(), batches: makeData().batches.filter((b) => b.id !== 5) })

    expect(batchList()).toBeInTheDocument()
  })
})

describe('SettleTab: 作業画面の固定バー', () => {
  it('向きのカードは「○○の未収金を減らす」「○○の未払金を減らす」で、残高を出し、切り替えられる', () => {
    setup(makeData(), { initialBatchId: 1 })

    const cards = within(bar()).getByRole('group', { name: '精算の方向' })
    const advance = within(cards).getByRole('button', { name: /夫の未収金を減らす/ })
    const payable = within(cards).getByRole('button', { name: /妻の未払金を減らす/ })
    expect(advance).toHaveAttribute('aria-pressed', 'true')
    expect(advance).toHaveTextContent('夫が受け取った行を紐づける')
    expect(advance).toHaveTextContent(yen(6000))
    expect(payable).toHaveTextContent('妻が支払った行を紐づける')
    expect(payable).toHaveTextContent(yen(6000))

    fireEvent.click(payable)
    expect(payable).toHaveAttribute('aria-pressed', 'true')
    expect(advance).toHaveAttribute('aria-pressed', 'false')
  })

  it('組(世帯メンバー × 相手)は読み取り専用で出て、精算バッチの選択欄と「このバッチの仕訳 N件」が並ぶ', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(within(bar()).getByText('組(世帯メンバー × 相手)')).toBeInTheDocument()
    expect(within(bar()).getByText('夫 × 妻')).toBeInTheDocument()
    expect(within(bar()).getByRole('button', { name: /^精算バッチ/ })).toBeInTheDocument()
    // バッチ1に付いている行を持つ仕訳は、割勘仕訳の1件
    expect(within(bar()).getByRole('button', { name: 'このバッチの仕訳 1件' })).toBeInTheDocument()
  })

  it('明細が1行も無いバッチでも、作業画面を開ける。精算完了は押せない', () => {
    setup(makeData(), { initialBatchId: 5 })

    expect(within(bar()).getByRole('button', { name: '精算完了' })).toBeDisabled()
  })

  it('選んだ行がなければ「精算完了」は押せず、案内文は「行を選ぶと、バッチに紐づけます」', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(within(bar()).getByRole('button', { name: '精算完了' })).toBeDisabled()
    expect(within(bar()).getByRole('status')).toHaveTextContent('行を選ぶと、バッチに紐づけます')
  })
})

describe('SettleTab: 候補の表(仕訳の全行を並べ、対象の行を選ぶ)', () => {
  it('選んだ方向(夫の未収金を減らす=未収金の貸方)の行だけが選べ、同じ仕訳のほかの行は選べない', () => {
    setup(makeData(), { initialBatchId: 1 })

    const row = rowOf('妻から振込')
    const [debitBox, creditBox] = within(row).getAllByRole('checkbox') as HTMLInputElement[]
    // 借方の普通預金の行は参考(選べない)、貸方の立替金の行が対象
    expect(debitBox).toBeDisabled()
    expect(creditBox).not.toBeDisabled()
    expect(within(row).getByText('対象')).toBeInTheDocument()
    expect(within(lineTable()).queryByText('未払金の支払い候補')).not.toBeInTheDocument()
  })

  it('向きのカードを切り替えると、対象の行が入れ替わる(未払金の借方の行)', () => {
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(within(bar()).getByRole('button', { name: /妻の未払金を減らす/ }))

    expect(within(lineTable()).getByText('未払金の支払い候補')).toBeInTheDocument()
    expect(within(lineTable()).queryByText('妻から振込')).not.toBeInTheDocument()
  })

  it('摘要を押すと仕訳の詳細をダイアログで開く。行のチェックは変わらない', () => {
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(within(lineTable()).getByRole('button', { name: '妻から振込' }))

    const dialog = screen.getByRole('dialog', { name: '仕訳の詳細' })
    expect(dialog).toHaveTextContent('妻から振込')
    expect(checkOf('妻から振込', /貸方/)).not.toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
  })

  it('条件に合う候補が無いときは、その旨を出す', () => {
    setup(makeData(), { initialBatchId: 1, filterOpen: true })

    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: '存在しない摘要' } })

    expect(
      within(lineTable()).getByText('条件に合う未割当の仕訳はありません。条件を変えるか、仕訳を起票してください。'),
    ).toBeInTheDocument()
  })

  it('絞り込み欄は、開いているときだけ、候補の表のカードの中のページ送り(表の上)の直上に出る(計画Issue #321 D・計画Issue #355)', () => {
    setup(makeData(), { initialBatchId: 1, filterOpen: true })

    const panel = screen.getByRole('search', { name: '仕訳の絞り込み' })
    const card = screen.getByRole('region', { name: '精算する行' })
    expect(card).toContainElement(panel)
    expect(panel.closest('.split-settle__head')).toBeNull()
  })

  it('絞り込みを閉じているときは、欄は出ず、開閉ボタンだけが見出しの行に出る(計画Issue #355)', () => {
    setup(makeData(), { initialBatchId: 1, filterOpen: false })

    expect(screen.queryByRole('search', { name: '仕訳の絞り込み' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '絞り込みを開く' })).toBeInTheDocument()
  })

  it('候補が150件を超えると、表の上下にページ送りを出し、次のページへ移れる', () => {
    const data = makeData()
    const many = Array.from({ length: 160 }, (_, i) =>
      entry(1000 + i, `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, `振込${i}`, [
        line(10000 + i * 2, 1000 + i, 'debit', BANK, 10),
        line(10001 + i * 2, 1000 + i, 'credit', ADVANCE, 10, { householdMemberId: 1 }),
      ]),
    )
    data.entries = [...data.entries, ...many]
    setup(data, { initialBatchId: 1 })

    expect(screen.getByRole('navigation', { name: 'ページ送り(表の上)' })).toHaveTextContent('1–150 / 162件')
    fireEvent.click(within(screen.getByRole('navigation', { name: 'ページ送り(表の上)' })).getByRole('button', { name: '2ページ目' }))
    expect(screen.getByRole('navigation', { name: 'ページ送り(表の下)' })).toHaveTextContent('151–162 / 162件')
  })

  it('選んだ行はページをまたいで保たれ、ほかのページの行の数がバーに出る', () => {
    const data = makeData()
    const many = Array.from({ length: 160 }, (_, i) =>
      entry(1000 + i, '2026-11-20', `振込${i}`, [
        line(10000 + i * 2, 1000 + i, 'debit', BANK, 10),
        line(10001 + i * 2, 1000 + i, 'credit', ADVANCE, 10, { householdMemberId: 1 }),
      ]),
    )
    data.entries = [...data.entries, ...many]
    setup(data, { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    fireEvent.click(within(screen.getByRole('navigation', { name: 'ページ送り(表の上)' })).getByRole('button', { name: '2ページ目' }))

    expect(within(bar()).getByText(/うち他のページ1行/)).toBeInTheDocument()
  })

  it('Shift+クリックで範囲選択ができ、Esc で選択がすべて外れる(計画Issue #235 D)', () => {
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/), { shiftKey: true })
    expect(checkOf('妻から振込', /貸方/)).toBeChecked()
    expect(checkOf('妻から振込(端数あり)', /貸方/)).toBeChecked()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(checkOf('妻から振込', /貸方/)).not.toBeChecked()
    expect(within(bar()).getByText('選んだ行').parentElement).toHaveTextContent('0行')
  })
})

describe('SettleTab: 行を選んで精算する', () => {
  it('残高と一致する行を選ぶと「¥0(一致)」と出て、「精算完了」を押すと、その行にバッチのタグを付ける', async () => {
    const { updated, onChanged } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))

    expect(within(bar()).getByText('選んだ合計').parentElement).toHaveTextContent(yen(6000))
    expect(within(bar()).getByText('差額').parentElement).toHaveTextContent('¥0(一致)')
    expect(within(bar()).queryByRole('button', { name: '未精算として残す' })).not.toBeInTheDocument()
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(updated[0].id).toBe(101)
    expect(updated[0].input.lines?.find((l) => l.id === 1012)?.settlementBatchId).toBe(1)
  })

  it('残高と合わない行を選ぶと差額と、差額を雑収入に計上する旨を出し、「精算完了」で調整仕訳を作る', async () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/))

    expect(within(bar()).getByText('差額').parentElement).toHaveTextContent(`+${yen(150)}`)
    expect(within(bar()).getByRole('status')).toHaveTextContent('差額を雑収入に計上します')
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1))
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: JournalLine[] }][])[0][0]
    expect(created.lines.some((l) => l.accountId === GAIN && l.amount === 150)).toBe(true)
  })

  it('差額の計上先を改名していても、役割で見つけて、その名前の科目に計上する。同じ名前の通常科目は使わない', async () => {
    const decoy = account(99, '雑収入', 'revenue')
    const renamed = makeData().accounts.map((a) => (a.id === GAIN ? { ...a, name: 'その他の収入' } : a))
    const { repositories } = setup({ ...makeData(), accounts: [decoy, ...renamed] }, { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/))
    expect(within(bar()).getByRole('status')).toHaveTextContent('その他の収入に計上します')
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1))
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: JournalLine[] }][])[0][0]
    expect(created.lines.some((l) => l.accountId === GAIN)).toBe(true)
    expect(created.lines.some((l) => l.accountId === 99)).toBe(false)
  })

  it('精算が終わったら、選択を外し、画面を更新して、完了の文言を出す', async () => {
    const { onChanged } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(await within(bar()).findByText('精算が完了しました')).toBeInTheDocument()
    expect(checkOf('妻から振込', /貸方/)).not.toBeChecked()
  })
})

describe('SettleTab: 科目を変えて選べる行(計画Issue #342)', () => {
  /** 妻の未払金を減らす方向で、妻の借方の「食費」の行(取引先付き)が、科目を変えて選べる行になる */
  function dataWithConvertible() {
    const data = makeData()
    data.entries = [
      ...data.entries,
      entry(120, '2026-11-05', '妻の口座から振込(未分類)', [
        line(1201, 120, 'debit', 1, 6000, { householdMemberId: 2, counterpartyId: 9 }),
        line(1202, 120, 'credit', BANK, 6000, { householdMemberId: 2 }),
      ]),
    ]
    return data
  }
  const toPayable = () => fireEvent.click(within(bar()).getByRole('button', { name: /妻の未払金を減らす/ }))

  it('同じ貸借・世帯メンバーの費用の行は「変更して選べる」印が付き、選べる', () => {
    setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    const row = rowOf('妻の口座から振込(未分類)')
    expect(within(row).getByText('変更して選べる')).toBeInTheDocument()
    expect(within(row).getByRole('checkbox', { name: /借方の食費/ })).not.toBeDisabled()
  })

  it('選ぶと、科目を未払金に変える表示になり、取引先が外れる旨を出す', () => {
    setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    fireEvent.click(checkOf('妻の口座から振込(未分類)', /借方の食費/))

    const row = rowOf('妻の口座から振込(未分類)')
    expect(row).toHaveTextContent('食費 → 未払金')
    expect(row).toHaveTextContent('友人A')
    expect(row).toHaveTextContent('外れます')
    expect(within(row).getByText('科目を変更')).toBeInTheDocument()
    expect(within(bar()).getByRole('status')).toHaveTextContent('1行の科目を未払金に変えて')
  })

  it('費用の行の科目を変えると、元の支出が損益から外れる旨を、行と案内に出す(計画Issue #342)', () => {
    setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    expect(rowOf('妻の口座から振込(未分類)')).not.toHaveTextContent('損益')
    fireEvent.click(checkOf('妻の口座から振込(未分類)', /借方の食費/))

    expect(rowOf('妻の口座から振込(未分類)')).toHaveTextContent('損益から外れます')
    expect(within(bar()).getByRole('status')).toHaveTextContent('損益から外れます')
  })

  it('「精算完了」を押すと、行の科目を未払金に変え、取引先を外して、バッチのタグを付ける', async () => {
    const { updated, onChanged } = setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    fireEvent.click(checkOf('妻の口座から振込(未分類)', /借方の食費/))
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(updated).toHaveLength(1)
    expect(updated[0].id).toBe(120)
    expect(updated[0].input.lines?.find((l) => l.id === 1201)).toMatchObject({
      accountId: PAYABLE,
      counterpartyId: null,
      settlementBatchId: 1,
    })
    expect(updated[0].input.lines?.find((l) => l.id === 1202)).toMatchObject({ accountId: BANK, settlementBatchId: null })
  })

  it('預金などの口座の行は、変更して選べる行にならない', () => {
    setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    const row = rowOf('妻の口座から振込(未分類)')
    expect(within(row).getByRole('checkbox', { name: /貸方の普通預金/ })).toBeDisabled()
  })
})

describe('SettleTab: 精算の仕訳の起票(計画Issue #341)', () => {
  const openDialog = () => {
    fireEvent.click(screen.getByRole('button', { name: '+ 精算の仕訳を起票' }))
    return screen.getByRole('dialog', { name: '精算の仕訳を起票' })
  }
  /** ダイアログの、変更できる科目の欄(精算バッチの行の科目は固定で押せない)を開いて、名前の科目を選ぶ */
  const chooseCounterAccount = (dialog: HTMLElement, name: string) => {
    const trigger = within(dialog)
      .getAllByRole('button', { name: /^科目/ })
      .find((b) => !(b as HTMLButtonElement).disabled)!
    fireEvent.click(trigger)
    fireEvent.click(within(screen.getByRole('dialog', { name: '科目' })).getByRole('button', { name }))
  }
  const createdInput = (repositories: ReturnType<typeof setup>['repositories']) =>
    (repositories.journalEntryRepository.create.mock.calls as unknown as [{ memo: string | null; comment: string | null; householdMemberId: number; lines: JournalLine[] }][])[0][0]

  it('「+ 精算の仕訳を起票」で、仕訳画面の新規仕訳と同じ入力欄のダイアログが開き、バッチ名・方向・相手・残高が出る', () => {
    setup(makeData(), { initialBatchId: 1 })

    const dialog = openDialog()

    const context = within(dialog).getByLabelText('精算バッチ')
    expect(context).toHaveTextContent('10月分 割勘(妻)')
    expect(context).toHaveTextContent(yen(6000))
    expect(within(dialog).getByLabelText('摘要(任意)')).toHaveValue('10月分 割勘(妻) 精算')
    expect(within(dialog).getByRole('group', { name: '借方' })).toBeInTheDocument()
    expect(within(dialog).getByRole('group', { name: '貸方' })).toBeInTheDocument()
  })

  it('古い簡易フォーム(取引日・相手科目・金額の3欄)は出ない', () => {
    setup(makeData(), { initialBatchId: 1 })

    openDialog()

    expect(screen.queryByLabelText('相手科目')).not.toBeInTheDocument()
  })

  it('相手科目を選んで起票すると、残高の金額で、バッチのタグを付けた仕訳を作って関連仕訳へ合流させる', async () => {
    const { repositories, onChanged } = setup(makeData(), { initialBatchId: 1 })

    const dialog = openDialog()
    chooseCounterAccount(dialog, '普通預金')
    fireEvent.click(within(dialog).getByRole('button', { name: '起票してバッチに紐付け' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const created = createdInput(repositories)
    expect(created.memo).toBe('10月分 割勘(妻) 精算')
    expect(created.lines).toContainEqual(expect.objectContaining({ accountId: ADVANCE, side: 'credit', amount: 6000, settlementBatchId: 1 }))
    expect(created.lines).toContainEqual(expect.objectContaining({ accountId: BANK, side: 'debit', amount: 6000 }))
    expect(repositories.journalEntryLinkGroupRepository.joinOrCreateGroups).toHaveBeenCalled()
    expect(await screen.findByText('仕訳を起票してバッチに紐付けました')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '精算の仕訳を起票' })).not.toBeInTheDocument()
  })

  it('摘要・コメントを書き換え、金額も(精算バッチの行と相手科目の行の両方を)編集して起票できる', async () => {
    const { repositories, onChanged } = setup(makeData(), { initialBatchId: 1 })

    const dialog = openDialog()
    chooseCounterAccount(dialog, '普通預金')
    fireEvent.change(within(dialog).getByLabelText('摘要(任意)'), { target: { value: '現金で受け取った分' } })
    fireEvent.change(within(dialog).getByLabelText('コメント(任意)'), { target: { value: '旅行の一部' } })
    fireEvent.change(within(dialog).getByLabelText('立替金の金額'), { target: { value: '2500' } })
    fireEvent.change(within(dialog).getByLabelText('普通預金の金額'), { target: { value: '2500' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '起票してバッチに紐付け' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const created = createdInput(repositories)
    expect(created).toMatchObject({ memo: '現金で受け取った分', comment: '旅行の一部' })
    expect(created.lines).toContainEqual(expect.objectContaining({ accountId: ADVANCE, amount: 2500, settlementBatchId: 1 }))
  })

  it('相手科目を選ばずに起票しようとすると、書き込まずに理由を出し、ダイアログを開いたままにする', () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: '起票してバッチに紐付け' }))

    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('未選択の科目があります')
  })

  it('「キャンセル」で、起票せずにダイアログを閉じる', () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }))

    expect(screen.queryByRole('dialog', { name: '精算の仕訳を起票' })).not.toBeInTheDocument()
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
  })

  it('世帯外の相手のバッチでも、精算の仕訳の立替金の行に、バッチの行と同じ世帯メンバーを付ける', async () => {
    const data = makeData()
    data.batches = data.batches.map((b) => (b.id === 1 ? { ...b, counterpartyId: 9 } : b))
    const { repositories, onChanged } = setup(data, { initialBatchId: 1 })

    const dialog = openDialog()
    chooseCounterAccount(dialog, '普通預金')
    fireEvent.click(within(dialog).getByRole('button', { name: '起票してバッチに紐付け' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(createdInput(repositories).lines).toContainEqual(expect.objectContaining({ accountId: ADVANCE, settlementBatchId: 1, householdMemberId: 1 }))
  })

  it('未払金を減らす向きでは、精算バッチの行(未払金)が借方に、相手科目の行が貸方に出る', () => {
    setup(makeData(), { initialBatchId: 1 })
    fireEvent.click(within(bar()).getByRole('button', { name: /妻の未払金を減らす/ }))

    const dialog = openDialog()

    expect(within(within(dialog).getByRole('group', { name: '借方' })).getByLabelText('未払金の金額')).toBeInTheDocument()
    expect(within(within(dialog).getByRole('group', { name: '貸方' })).queryByLabelText('未払金の金額')).not.toBeInTheDocument()
  })
})

describe('SettleTab: 行を選んだままの移動の確認', () => {
  it('行を選んだまま「← バッチ一覧」を押すと確認が出て、「このまま続ける」で作業画面にとどまる', () => {
    setup(makeData(), { initialBatchId: 1 })
    fireEvent.click(checkOf('妻から振込', /貸方/))

    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))

    expect(within(bar()).getByRole('alert')).toHaveTextContent('選んだ行(1行)はまだ紐づけていません')
    fireEvent.click(within(bar()).getByRole('button', { name: 'このまま続ける' }))
    expect(within(bar()).queryByRole('alert')).not.toBeInTheDocument()
    expect(checkOf('妻から振込', /貸方/)).toBeChecked()
  })

  it('確認で「破棄して移る」を選ぶと、一覧に戻る', () => {
    setup(makeData(), { initialBatchId: 1 })
    fireEvent.click(checkOf('妻から振込', /貸方/))

    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))
    fireEvent.click(within(bar()).getByRole('button', { name: '破棄して移る' }))

    expect(batchList()).toBeInTheDocument()
  })

  it('選んだ行がなければ、確認なしで一覧に戻る', () => {
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))

    expect(batchList()).toBeInTheDocument()
  })
})

describe('SettleTab: 一覧の行のクリック', () => {
  it('行のバッチ名以外(残高の欄など)を押しても、そのバッチの作業画面を開く。一覧に「操作」のボタンは出さない', () => {
    setup()

    expect(within(batchList()).queryByRole('button', { name: /の操作$/ })).not.toBeInTheDocument()
    const row = within(batchList()).getByRole('button', { name: '10月分 割勘(妻)' }).closest('tr')!
    fireEvent.click(within(row).getAllByRole('cell')[1])

    expect(bar()).toBeInTheDocument()
  })
})

describe('SettleTab: このバッチの仕訳(ダイアログ)と紐づけの解除', () => {
  /** 10月分に、精算で紐づけた「妻から振込」(立替金の行1012)がある状態 */
  function dataWithLinkedEntry() {
    const data = makeData()
    data.entries = data.entries.map((e) =>
      e.id === 101 ? { ...e, lines: e.lines.map((l) => (l.id === 1012 ? { ...l, settlementBatchId: 1 } : l)) } : e,
    )
    return data
  }
  const openRelated = () => fireEvent.click(within(bar()).getByRole('button', { name: /^このバッチの仕訳/ }))
  const related = () => screen.getByRole('dialog', { name: 'このバッチの仕訳' })

  it('バッチに紐づく仕訳を、日付・出どころ・摘要・コメント・金額でダイアログに出す。科目・世帯メンバー・残高への効果は出さない', () => {
    setup(makeData(), { initialBatchId: 1 })

    openRelated()

    expect(related()).toHaveTextContent('10月分の割勘')
    expect(within(related()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      '日付',
      '出どころ',
      '摘要',
      'コメント',
      '金額',
      '',
    ])
    expect(related()).not.toHaveTextContent('残高への効果')
    expect(related()).not.toHaveTextContent('の未収金が増える')
    fireEvent.click(within(related()).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog', { name: 'このバッチの仕訳' })).not.toBeInTheDocument()
  })

  it('行を押すと、仕訳の詳細ダイアログを開く。解除のボタンを押しても開かない', () => {
    setup(dataWithLinkedEntry(), { initialBatchId: 1 })
    openRelated()

    fireEvent.click(within(related()).getByRole('button', { name: '妻から振込の紐づけを解除' }))
    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()

    const row = within(related()).getByText('妻から振込').closest('tr')!
    fireEvent.click(within(row).getAllByRole('cell')[1])
    expect(screen.getByRole('dialog', { name: '仕訳の詳細' })).toHaveTextContent('妻から振込')
  })

  it('精算で紐づけた行は、2回押して、その行のタグだけを外して解除できる', async () => {
    const { updated, onChanged } = setup(dataWithLinkedEntry(), { initialBatchId: 1 })
    openRelated()

    fireEvent.click(within(related()).getByRole('button', { name: '妻から振込の紐づけを解除' }))
    expect(within(related()).getByText(/候補に戻り、バッチの残高が増えます/)).toBeInTheDocument()
    expect(updated).toHaveLength(0)
    fireEvent.click(within(related()).getByRole('button', { name: '本当に解除する' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(updated).toHaveLength(1)
    expect(updated[0].id).toBe(101)
    expect(updated[0].input.lines?.find((l) => l.id === 1012)?.settlementBatchId).toBeNull()
    expect(updated[0].input.lines?.find((l) => l.id === 1011)?.settlementBatchId).toBeNull()
  })

  it('割勘仕訳の行(債権債務を生む側の行)には、紐づけの解除を出さない', () => {
    setup(dataWithLinkedEntry(), { initialBatchId: 1 })
    openRelated()

    expect(within(related()).queryByRole('button', { name: /10月分の割勘の紐づけを解除/ })).not.toBeInTheDocument()
  })

  it('精算済みのバッチでも、紐づけを解除できる', () => {
    setup(makeData(), { initialBatchId: 4 })
    openRelated()

    expect(within(related()).getAllByRole('button', { name: /9月分の精算の紐づけを解除/ }).length).toBeGreaterThan(0)
  })
})

describe('SettleTab: 作業画面の「バッチの操作」ダイアログ(バッチ名の変更・クローズ・再オープン・削除)', () => {
  it('作業画面からダイアログを開いても、Reactのkeyの重複の警告を出さない', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(screen.getByRole('button', { name: 'バッチの操作' }))

    expect(error.mock.calls.filter((call) => String(call[0]).includes('same key'))).toEqual([])
    error.mockRestore()
  })

  /** 一覧のバッチを開き、作業画面のバーの「バッチの操作」からダイアログを開く */
  const openActions = (name: string) => {
    openBatch(name)
    fireEvent.click(within(bar()).getByRole('button', { name: 'バッチの操作' }))
  }
  const actions = () => screen.getByRole('dialog', { name: '精算バッチの操作' })

  it('バッチ名を変えて確定すると、バッチ名を更新して画面を更新する', async () => {
    const { repositories, onChanged } = setup()
    openActions('10月分 割勘(妻)')

    const input = within(actions()).getByLabelText('バッチ名')
    fireEvent.change(input, { target: { value: '10月分 生活費' } })
    fireEvent.blur(input)

    await waitFor(() => expect(repositories.settlementBatchRepository.update).toHaveBeenCalledWith(1, { name: '10月分 生活費' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('「閉じる」でダイアログを閉じる', () => {
    setup()
    openActions('10月分 割勘(妻)')

    fireEvent.click(within(actions()).getByRole('button', { name: '閉じる' }))

    expect(screen.queryByRole('dialog', { name: '精算バッチの操作' })).not.toBeInTheDocument()
  })

  describe('クローズと再オープン(計画Issue #249)', () => {
    it('残高があるバッチは、クローズを押すと「残高があります」と振替仕訳の内容を確認に出し、やめれば何も書かない', () => {
      const view = setup()
      openActions('10月分 割勘(妻)')

      fireEvent.click(within(actions()).getByRole('button', { name: 'このバッチをクローズ' }))

      expect(within(actions()).getByText(/残高があります/)).toBeInTheDocument()
      expect(within(actions()).getByText('借方 雑損失 / 貸方 立替金')).toBeInTheDocument()
      expect(within(actions()).getByText('借方 未払金 / 貸方 雑収入')).toBeInTheDocument()
      fireEvent.click(within(actions()).getByRole('button', { name: 'やめる' }))
      expect(within(actions()).queryByText(/残高があります/)).not.toBeInTheDocument()
      expect(view.repositories.settlementBatchRepository.deactivate).not.toHaveBeenCalled()
      expect(view.repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    })

    it('確認で「仕訳を作ってクローズする」を押すと、振替仕訳を作って記録し、クローズ済みにして画面を更新する', async () => {
      const view = setup()
      openActions('10月分 割勘(妻)')
      fireEvent.click(within(actions()).getByRole('button', { name: 'このバッチをクローズ' }))

      fireEvent.click(within(actions()).getByRole('button', { name: '仕訳を作ってクローズする' }))

      await waitFor(() => expect(view.repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
      expect(view.repositories.journalEntryRepository.create).toHaveBeenCalledTimes(2)
      expect(view.repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(1, [900, 900])
      expect(view.onChanged).toHaveBeenCalled()
    })

    it('クローズ済みのバッチは、再オープンで振替仕訳を削除して未精算に戻し、画面を更新する', async () => {
      const data = makeData()
      data.closeEntries = [{ batchId: 4, entryIds: [301, 302] }]
      const view = setup(data)
      view.repositories.settlementBatchRepository.findCloseEntryIds.mockResolvedValue([301, 302])
      fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))
      openActions('9月分 割勘(妻)')

      expect(within(actions()).getByText(/クローズ時の自動仕訳\(2件\)を削除し/)).toBeInTheDocument()
      fireEvent.click(within(actions()).getByRole('button', { name: '再オープンして自動仕訳を削除' }))

      await waitFor(() => expect(view.repositories.settlementBatchRepository.activate).toHaveBeenCalledWith(4))
      expect(view.repositories.journalEntryRepository.delete).toHaveBeenCalledWith(301)
      expect(view.repositories.journalEntryRepository.delete).toHaveBeenCalledWith(302)
      expect(view.onChanged).toHaveBeenCalled()
    })

    it('振替仕訳が無いクローズ済みのバッチは、「再オープンする」で有効に戻すだけ', async () => {
      const view = setup()
      fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))
      openActions('9月分 割勘(妻)')

      fireEvent.click(within(actions()).getByRole('button', { name: '再オープンする' }))

      await waitFor(() => expect(view.repositories.settlementBatchRepository.activate).toHaveBeenCalledWith(4))
      expect(view.repositories.journalEntryRepository.delete).not.toHaveBeenCalled()
    })

    it('クローズ済みのバッチには、バッチの削除の節を出さない', () => {
      setup()
      fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))
      openActions('9月分 割勘(妻)')

      expect(within(actions()).queryByText('バッチの削除')).not.toBeInTheDocument()
    })
  })

  describe('精算バッチの削除', () => {
    const removeButton = () => within(actions()).getByRole('button', { name: 'このバッチを削除' })

    it('割勘仕訳だけで成り立つ未精算のバッチは、2回押して、割勘仕訳ごと削除できる', async () => {
      const data = makeData()
      data.entries = data.entries.filter((e) => e.id !== 101 && e.id !== 102 && e.id !== 103)
      const { repositories, onChanged } = setup(data)
      openActions('10月分 割勘(妻)')

      fireEvent.click(removeButton())
      expect(within(actions()).getByText(/割勘仕訳1件とこのバッチを削除します/)).toBeInTheDocument()
      expect(repositories.settlementBatchRepository.delete).not.toHaveBeenCalled()
      fireEvent.click(within(actions()).getByRole('button', { name: '本当に削除する' }))

      await waitFor(() => expect(repositories.settlementBatchRepository.delete).toHaveBeenCalledWith(1))
      expect(repositories.journalEntryRepository.delete).toHaveBeenCalledWith(100)
      expect(repositories.journalEntryRepository.delete).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
    })

    it('割勘仕訳を消したあとにバッチを消す順で、途中で失敗したらバッチは消さない', async () => {
      const data = makeData()
      data.entries = data.entries.filter((e) => e.id !== 101 && e.id !== 102 && e.id !== 103)
      const { repositories } = setup(data)
      repositories.journalEntryRepository.delete.mockRejectedValueOnce(new Error('失敗'))
      openActions('10月分 割勘(妻)')

      fireEvent.click(removeButton())
      fireEvent.click(within(actions()).getByRole('button', { name: '本当に削除する' }))

      expect(await within(actions()).findByRole('alert')).toHaveTextContent('削除できませんでした')
      expect(repositories.settlementBatchRepository.delete).not.toHaveBeenCalled()
    })

    it('明細の無い空のバッチも、仕訳を消さずに削除できる', async () => {
      const { repositories } = setup()
      openActions('空のバッチ')

      fireEvent.click(removeButton())
      expect(within(actions()).getByText(/割勘仕訳0件とこのバッチを削除します/)).toBeInTheDocument()
      fireEvent.click(within(actions()).getByRole('button', { name: '本当に削除する' }))

      await waitFor(() => expect(repositories.settlementBatchRepository.delete).toHaveBeenCalledWith(5))
      expect(repositories.journalEntryRepository.delete).not.toHaveBeenCalled()
    })

    it('割勘仕訳以外の仕訳(精算で紐づけた仕訳など)があるバッチは、削除ボタンを押せず、理由を出す', () => {
      const data = makeData()
      data.entries = data.entries.map((e) =>
        e.id === 101 ? { ...e, lines: e.lines.map((l) => (l.id === 1012 ? { ...l, settlementBatchId: 1 } : l)) } : e,
      )
      setup(data)
      openActions('10月分 割勘(妻)')

      expect(removeButton()).toBeDisabled()
      expect(within(actions()).getByText(/割勘仕訳以外の仕訳.*紐づいているため、削除できません/)).toBeInTheDocument()
    })

    it('割勘仕訳が他のバッチ(別の相手)にもまたがっているバッチは、削除ボタンを押せず、履歴から取り消す案内を出す(計画Issue #340)', () => {
      const data = makeData()
      data.entries = data.entries.filter((e) => e.id !== 101 && e.id !== 102 && e.id !== 103)
      data.entries = data.entries.map((e) =>
        e.id === 100 ? { ...e, lines: e.lines.map((l, i) => (i === e.lines.length - 1 ? { ...l, settlementBatchId: 4 } : l)) } : e,
      )
      setup(data)
      openActions('10月分 割勘(妻)')

      expect(removeButton()).toBeDisabled()
      expect(within(actions()).getByText(/他の精算バッチ.*にもまたがる/)).toBeInTheDocument()
      expect(within(actions()).getByText(/履歴.*この割勘を取り消す/)).toBeInTheDocument()
    })
  })
})

describe('SettleTab: 精算して残高が0になったとき(計画Issue #249)', () => {
  /** 10月分を、立替金の方向だけ6000が残る状態にしておき、立替金を精算し切ると全体が0になる */
  function dataSettledByTransfer() {
    const data = makeData()
    data.entries = data.entries.map((e) => (e.id === 100 ? { ...e, lines: e.lines.filter((l) => l.accountId !== PAYABLE) } : e))
    const reloaded = {
      ...data,
      entries: data.entries.map((e) =>
        e.id === 101 ? { ...e, lines: e.lines.map((l) => (l.id === 1012 ? { ...l, settlementBatchId: 1 } : l)) } : e,
      ),
    }
    return { data, reloaded }
  }

  /** 精算完了を押し、親が読み直したデータを渡し直して、残高が0になった状態にする */
  async function settleToZero() {
    const { data, reloaded } = dataSettledByTransfer()
    const view = setup(data, { initialBatchId: 1 })
    fireEvent.click(checkOf('妻から振込', /貸方/))
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))
    await waitFor(() => expect(view.onChanged).toHaveBeenCalled())
    view.rerender(reloaded)
    return view
  }

  it('精算して残高が0になったバッチは、未精算のまま「クローズしますか?」のダイアログを出す', async () => {
    await settleToZero()

    expect(screen.getByRole('dialog', { name: 'クローズの確認' })).toHaveTextContent('「10月分 割勘(妻)」の残高が0になりました。')
  })

  it('ダイアログで「あとで」を選ぶと閉じ、作業画面の案内と、一覧のクローズ待ちの印は残る', async () => {
    await settleToZero()

    fireEvent.click(within(screen.getByRole('dialog', { name: 'クローズの確認' })).getByRole('button', { name: 'あとで' }))

    expect(screen.queryByRole('dialog', { name: 'クローズの確認' })).not.toBeInTheDocument()
    expect(screen.getByText('残高が0になりました。クローズしますか?')).toBeInTheDocument()
    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))
    expect(within(batchList()).getByText('残高0 · クローズ待ち')).toBeInTheDocument()
  })

  it('ダイアログで「クローズする」を選ぶと、振替仕訳は作らずにクローズ済みにして、画面を更新する', async () => {
    const view = await settleToZero()

    fireEvent.click(within(screen.getByRole('dialog', { name: 'クローズの確認' })).getByRole('button', { name: 'クローズする' }))

    await waitFor(() => expect(view.repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    expect(view.repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(view.repositories.settlementBatchRepository.recordCloseEntries).not.toHaveBeenCalled()
  })
})

describe('SettleTab: 残高が負の精算(相手へ返す向きの割勘、計画Issue #271)', () => {
  /** 貸方の行(返金)を割った割勘: 夫の立替金は貸方に300、妻の未払金は借方に300(残高はどちらもマイナス300) */
  function negativeData(): SplitSettleData {
    const data = makeData()
    data.batches = [batch(1, '返品の割勘(妻)')]
    data.entries = [
      entry(
        100,
        '2026-10-30',
        '返品の割勘',
        [
          line(1001, 100, 'debit', 1, 300, { householdMemberId: 1 }),
          line(1002, 100, 'credit', 1, 300, { householdMemberId: 2 }),
          line(1003, 100, 'credit', ADVANCE, 300, { householdMemberId: 1, settlementBatchId: 1 }),
          line(1004, 100, 'debit', PAYABLE, 300, { householdMemberId: 2, settlementBatchId: 1 }),
        ],
        'expense_splitting',
      ),
      // 夫が妻へ返す: 立替金を借方に持つ未割当の仕訳
      entry(110, '2026-11-03', '妻へ返金', [
        line(1101, 110, 'debit', ADVANCE, 300, { householdMemberId: 1 }),
        line(1102, 110, 'credit', BANK, 300),
      ]),
    ]
    return data
  }

  it('残高をマイナスで出し、相手へ返す側の精算であることを案内する', () => {
    setup(negativeData(), { initialBatchId: 1 })

    expect(screen.getByText((text) => text.includes('残高がマイナス') && text.includes('相手へ返す側の精算'))).toBeInTheDocument()
  })

  it('残高がマイナスのときは、立替金を借方に持つ行を候補にし、残高の大きさと一致すれば精算完了にできる', async () => {
    const { updated } = setup(negativeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻へ返金', /借方の立替金/))

    expect(within(bar()).getByText('差額').parentElement).toHaveTextContent('¥0(一致)')
    fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))
    await waitFor(() => expect(updated.map((u) => u.id)).toContain(110))
  })
})

describe('SettleTab: バッチの一覧を案件(精算バッチのグループ)ごとにまとめる(計画Issue #340)', () => {
  const group = (id: number, name: string, parentGroupId: number | null = null): SettlementBatchGroup => ({
    id,
    name,
    parentGroupId,
    sortOrder: id,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  })
  /** 旅行 > 2026年 の中に10月分、旅行の直属に空のバッチを入れる(9月分はクローズ済みなので未精算の一覧には出ない) */
  function groupedData(): SplitSettleData {
    const data = makeData()
    data.batches = data.batches.map((b) => (b.id === 1 ? { ...b, settlementBatchGroupId: 11 } : b.id === 5 ? { ...b, settlementBatchGroupId: 10 } : b))
    return data
  }
  const groups = [group(10, '旅行'), group(11, '2026年', 10)]
  const headerRow = (name: string) => within(batchList()).getByRole('button', { name: new RegExp(`^${name}を(閉じる|開く)$`) }).closest('tr') as HTMLElement

  it('案件ごとに見出しの行を階層で出し、見出しには中のバッチの件数を出す', () => {
    setup(groupedData(), { groups })

    expect(headerRow('旅行')).toHaveTextContent('2件')
    expect(headerRow('2026年')).toHaveTextContent('1件')
    expect(within(batchList()).getByRole('button', { name: '10月分 割勘(妻)' })).toBeInTheDocument()
    expect(within(batchList()).getByRole('button', { name: '空のバッチ' })).toBeInTheDocument()
  })

  it('見出しを押すと、その中(子の案件を含む)をたたみ、もう一度押すと開く', () => {
    setup(groupedData(), { groups })

    fireEvent.click(within(batchList()).getByRole('button', { name: '旅行を閉じる' }))

    expect(within(batchList()).getByRole('button', { name: '旅行を開く' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(batchList()).queryByRole('button', { name: '10月分 割勘(妻)' })).not.toBeInTheDocument()
    expect(within(batchList()).queryByRole('button', { name: '空のバッチ' })).not.toBeInTheDocument()

    fireEvent.click(within(batchList()).getByRole('button', { name: '旅行を開く' }))
    expect(within(batchList()).getByRole('button', { name: '10月分 割勘(妻)' })).toBeInTheDocument()
  })

  it('案件に入っていないバッチは、末尾の「案件なし」の見出しにまとめる', () => {
    const data = groupedData()
    data.batches = data.batches.map((b) => (b.id === 5 ? { ...b, settlementBatchGroupId: null } : b))
    setup(data, { groups })

    expect(headerRow('案件なし')).toHaveTextContent('1件')
  })

  it('案件が1つも無いときは、見出しを出さず、平らに出す', () => {
    setup()

    expect(within(batchList()).queryByRole('button', { name: /を(閉じる|開く)$/ })).not.toBeInTheDocument()
  })
})
