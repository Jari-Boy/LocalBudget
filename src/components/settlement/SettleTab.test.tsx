// @vitest-environment jsdom
/**
 * 精算タブ(SettleTab、計画Issue #153・#342)のコンポーネントテスト。承認済みモックアップの構成で、
 * 最初にバッチの一覧(「残っている残高」に誰の未収金・未払金がいくら残っているか。「未精算」「精算済み」(=クローズ済み、計画Issue #249)の切り替え、
 * 案件ごとのまとめ)を出し、バッチを押すと作業画面(向きのカード、仕訳の全行を並べた候補の表、対象・変更して選べる行の選択、
 * 精算完了・差額の計上、精算の仕訳の起票、関連仕訳のダイアログと紐づけの解除)に切り替わること、行を選んだまま戻ると確認が出ること、
 * 「精算完了」が確認ダイアログのあとに、行の紐づけ・残高の雑損失/雑収入への振替・クローズまでを行うこと、精算済みの作業画面の
 * 「再オープン」、固定バーの折りたたみ(計画Issue #359)、残高0での「クローズしますか?」の案内を、
 * インメモリの偽Repository(vi.fn)で検証する(バッチ名の変更・削除はマスタタブにあり、ここでは扱わない)。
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
    drafts: [],
    recordedSnapshotEntryIds: [],
  }
}

function setup(
  data: SplitSettleData = makeData(),
  options: {
    groups?: readonly SettlementBatchGroup[]
    initialBatchId?: number | null
    filterOpen?: boolean
    /** 渡すと詳細ダイアログに「この仕訳に移動」が出る(計画Issue #391) */
    onOpenJournalEntry?: (entryId: number) => void
  } = {},
) {
  const { groups = [], initialBatchId = null, filterOpen = false, onOpenJournalEntry } = options
  const updated: { id: number; input: UpdateJournalEntryInput }[] = []
  let nextCreatedId = 900
  const repositories = {
    journalEntryRepository: {
      update: vi.fn(async (id: number, input: UpdateJournalEntryInput) => {
        updated.push({ id, input })
        return { id } as JournalEntry
      }),
      delete: vi.fn(async () => {}),
      create: vi.fn(async () => ({ id: nextCreatedId++ }) as JournalEntry),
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
          onOpenJournalEntry={onOpenJournalEntry}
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
const completeDialog = () => screen.getByRole('dialog', { name: '精算完了の確認' })
/** 「精算完了」を押して確認ダイアログを開く */
const pressComplete = () => fireEvent.click(within(bar()).getByRole('button', { name: '精算完了' }))
/** 確認ダイアログの決定ボタン(「仕訳を作って完了する」「完了する」) */
const confirmComplete = () => fireEvent.click(within(completeDialog()).getByRole('button', { name: /完了する$/ }))
/** 「精算完了」から確認まで通して押す */
const complete = () => {
  pressComplete()
  confirmComplete()
}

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

  it('クローズ済みのバッチを開くと、候補の表と選んだ行の合計は出さず、精算済みの案内と「このバッチの仕訳」「再オープン」を出す', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))

    openBatch('9月分 割勘(妻)')

    expect(screen.queryByRole('region', { name: '精算する行' })).not.toBeInTheDocument()
    expect(screen.getByText(/精算済みのバッチです/)).toBeInTheDocument()
    expect(within(bar()).queryByText('選んだ行')).not.toBeInTheDocument()
    expect(within(bar()).queryByText('差額')).not.toBeInTheDocument()
    expect(within(bar()).queryByRole('button', { name: '精算完了' })).not.toBeInTheDocument()
    expect(within(bar()).getByRole('button', { name: '再オープン' })).toBeInTheDocument()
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
    const advance = within(cards).getByRole('button', { name: /^夫の未収金/ })
    const payable = within(cards).getByRole('button', { name: /^妻の未払金/ })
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

  it('「バッチの操作」のボタンは出さない(バッチ名の変更・削除はマスタタブで行う、計画Issue #359)', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(screen.queryByRole('button', { name: 'バッチの操作' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '精算バッチの操作' })).not.toBeInTheDocument()
  })

  it('選んだ行がなくても「精算完了」は押せ、バーに案内文は出さない(警告は確認ダイアログで出す、計画Issue #359)', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(within(bar()).getByRole('button', { name: '精算完了' })).toBeEnabled()
    expect(within(bar()).queryByRole('status')).not.toBeInTheDocument()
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

    fireEvent.click(within(bar()).getByRole('button', { name: /^妻の未払金/ }))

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

  it('詳細の「この仕訳に移動」を押すと、その仕訳のidで移動先を呼ぶ。渡さないときはボタンを出さない(計画Issue #391)', () => {
    const onOpenJournalEntry = vi.fn()
    setup(makeData(), { initialBatchId: 1, onOpenJournalEntry })
    fireEvent.click(within(lineTable()).getByRole('button', { name: '妻から振込' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳に移動' }))
    expect(onOpenJournalEntry).toHaveBeenCalledWith(expect.any(Number))
    cleanup()

    setup(makeData(), { initialBatchId: 1 })
    fireEvent.click(within(lineTable()).getByRole('button', { name: '妻から振込' }))
    expect(screen.queryByRole('button', { name: 'この仕訳に移動' })).not.toBeInTheDocument()
  })

  it('詳細の「この仕訳を編集」で、作業画面のまま編集ダイアログを開き、保存してもチェックは保たれる(計画Issue #382)', async () => {
    const { updated, onChanged } = setup(makeData(), { initialBatchId: 1 })
    const box = checkOf('妻から振込', /貸方/)
    fireEvent.click(box)
    expect(box).toBeChecked()
    fireEvent.click(within(lineTable()).getByRole('button', { name: '妻から振込' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '仕訳の詳細' })).getByRole('button', { name: 'この仕訳を編集' }))

    expect(screen.queryByRole('dialog', { name: '仕訳の詳細' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByDisplayValue('妻から振込'), { target: { value: '妻から振込(訂正)' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '仕訳を編集' })).not.toBeInTheDocument())
    expect(updated.map((u) => u.input.memo)).toEqual(['妻から振込(訂正)'])
    expect(onChanged).toHaveBeenCalled()
    expect(checkOf('妻から振込', /貸方/)).toBeChecked()
  })

  it('条件に合う候補が無いときは、その旨を出す', () => {
    setup(makeData(), { initialBatchId: 1, filterOpen: true })

    fireEvent.change(screen.getByRole('searchbox', { name: '摘要で検索' }), { target: { value: '存在しない摘要' } })

    expect(
      within(lineTable()).getByText('条件に合う未割当の仕訳はありません。条件を変えるか、仕訳を起票してください。'),
    ).toBeInTheDocument()
  })

  it('絞り込み欄は、開いているときだけ、候補の表のカードの外の直上に出て、カードの中に枠が入れ子にならない(計画Issue #321 D・計画Issue #375)', () => {
    setup(makeData(), { initialBatchId: 1, filterOpen: true })

    const panel = screen.getByRole('search', { name: '仕訳の絞り込み' })
    const card = screen.getByRole('region', { name: '精算する行' })
    expect(card).not.toContainElement(panel)
    expect(card.previousElementSibling).toContainElement(panel)
    expect(panel.closest('.split-settle__head')).toBeNull()
  })

  it('「列幅を初期値に戻す」は、見出しの行の右端(絞り込みボタンの左)に常に出て、初期の幅のときは無効。表のカードの中に行を作らない(計画Issue #392)', () => {
    setup(makeData(), { initialBatchId: 1 })

    const button = screen.getByRole('button', { name: '列幅を初期値に戻す' })
    expect(button).toBeDisabled()
    expect(button).toHaveClass('reset-columns-button')
    const actions = button.closest('.split-settle__head-actions') as HTMLElement
    expect(actions).not.toBeNull()
    expect(button.compareDocumentPosition(within(actions).getByRole('button', { name: '絞り込みを開く' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('region', { name: '精算する行' })).not.toContainElement(button)

    fireEvent.keyDown(screen.getByRole('separator', { name: '摘要の列幅' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '列幅を初期値に戻す' }))
    expect(screen.getByRole('button', { name: '列幅を初期値に戻す' })).toBeDisabled()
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

  it('候補は日付の新しい順で並ぶ(並び替えの列見出しは未選択のまま)', () => {
    setup(makeData(), { initialBatchId: 1 })

    const older = rowOf('妻から振込')
    const newer = rowOf('妻から振込(端数あり)')

    expect(newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(lineTable()).getByRole('columnheader', { name: /日付/ })).toHaveAttribute('aria-sort', 'none')
  })

  it('選んだ行はページをまたいで保たれ、ほかのページの行の数がバーに出る', () => {
    const data = makeData()
    const many = Array.from({ length: 160 }, (_, i) =>
      // 新しい順で並ぶので、固定の仕訳(2026-11-02)が1ページ目に残るよう、それより古い日付にする
      entry(1000 + i, '2026-10-20', `振込${i}`, [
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
  it('残高と一致する行を選ぶと「¥0(一致)」と出て、「精算完了」を確認すると、その行にバッチのタグを付ける', async () => {
    const { updated, onChanged } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))

    expect(within(bar()).getByText('選んだ合計').parentElement).toHaveTextContent(yen(6000))
    expect(within(bar()).getByText('差額').parentElement).toHaveTextContent('¥0(一致)')
    expect(within(bar()).queryByRole('button', { name: '未精算として残す' })).not.toBeInTheDocument()
    complete()

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(updated[0].id).toBe(101)
    expect(updated[0].input.lines?.find((l) => l.id === 1012)?.settlementBatchId).toBe(1)
  })

  it('残高と合わない行を選ぶと差額を出し、確認ダイアログに「差額を雑収入へ」と出して、確認すると調整仕訳を作る', async () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/))

    expect(within(bar()).getByText('差額').parentElement).toHaveTextContent(`+${yen(150)}`)
    pressComplete()
    expect(completeDialog()).toHaveTextContent(`立替金 ${yen(150)} → 雑収入`)
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    confirmComplete()

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalled())
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: JournalLine[] }][])[0][0]
    expect(created.lines.some((l) => l.accountId === GAIN && l.amount === 150)).toBe(true)
  })

  it('差額の計上先を改名していても、役割で見つけて、その名前の科目に計上する。同じ名前の通常科目は使わない', async () => {
    const decoy = account(99, '雑収入', 'revenue')
    const renamed = makeData().accounts.map((a) => (a.id === GAIN ? { ...a, name: 'その他の収入' } : a))
    const { repositories } = setup({ ...makeData(), accounts: [decoy, ...renamed] }, { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/))
    pressComplete()
    expect(completeDialog()).toHaveTextContent('→ その他の収入')
    confirmComplete()

    await waitFor(() => expect(repositories.journalEntryRepository.create).toHaveBeenCalled())
    const created = (repositories.journalEntryRepository.create.mock.calls as unknown as [{ lines: JournalLine[] }][])[0][0]
    expect(created.lines.some((l) => l.accountId === GAIN)).toBe(true)
    expect(created.lines.some((l) => l.accountId === 99)).toBe(false)
  })

  it('精算が終わったら、選択を外し、画面を更新して、完了の文言を出す', async () => {
    const { onChanged } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    complete()

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(await within(bar()).findByText('精算が完了しました')).toBeInTheDocument()
    expect(checkOf('妻から振込', /貸方/)).not.toBeChecked()
  })
})

describe('SettleTab: 同じ世帯メンバーの未収金と未払金は純額で出し、精算する組を選べる(計画Issue #362)', () => {
  /**
   * 別々の割勘が同じバッチ1に入って、夫・妻とも未収金と未払金を持つ4通りのデータ。
   * 夫の未収金6000・夫の未払金2000・妻の未収金2000・妻の未払金6000。純額は、夫の未収金4000・妻の未払金4000
   * (makeDataのバッチ1は夫の未収金・妻の未払金が各6000)
   */
  function fourWayData() {
    const data = makeData()
    data.entries = [
      ...data.entries,
      entry(
        300,
        '2026-11-10',
        '妻の立替の割勘',
        [
          line(3001, 300, 'debit', ADVANCE, 2000, { householdMemberId: 2, settlementBatchId: 1 }),
          line(3002, 300, 'credit', PAYABLE, 2000, { householdMemberId: 1, settlementBatchId: 1 }),
        ],
        'expense_splitting',
      ),
      entry(302, '2026-11-13', '夫の未払金の支払い', [
        line(3021, 302, 'debit', PAYABLE, 2000, { householdMemberId: 1 }),
        line(3022, 302, 'credit', BANK, 2000),
      ]),
    ]
    return data
  }
  const cardsOf = () => within(bar()).getByRole('group', { name: '精算の方向' })
  const labelsOf = () =>
    within(cardsOf())
      .getAllByRole('button')
      .map((card) => card.querySelector('.split-settle__direction-label')?.textContent)

  it('夫・妻とも未収金と未払金を持っても、純額で「夫の未収金」「妻の未払金」の2枚になり、残高も純額で出る', () => {
    setup(fourWayData(), { initialBatchId: 1 })

    expect(labelsOf()).toEqual(['夫の未収金', '妻の未払金'])
    expect(within(cardsOf()).getByRole('button', { name: /^夫の未収金/ })).toHaveTextContent(yen(4000))
    expect(within(cardsOf()).getByRole('button', { name: /^妻の未払金/ })).toHaveTextContent(yen(4000))
  })

  it('「どの残高を減らしますか」の横に、純額で表示している旨の注記が出る', () => {
    setup(fourWayData(), { initialBatchId: 1 })

    expect(within(bar()).getByText('(未収金・未払金は、世帯メンバーごとの純額で表示)')).toBeInTheDocument()
  })

  it('夫の未収金と妻の未払金が各6000だけなら、カードは2枚で金額は従来どおり', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(labelsOf()).toEqual(['夫の未収金', '妻の未払金'])
    expect(within(cardsOf()).getByRole('button', { name: /^夫の未収金/ })).toHaveTextContent(yen(6000))
  })

  it('初期選択は夫の未収金(従来の挙動)。妻の未払金を選ぶと、対象の行が妻の未払金の借方の行に入れ替わる', () => {
    setup(fourWayData(), { initialBatchId: 1 })
    expect(within(cardsOf()).getByRole('button', { name: /^夫の未収金/ })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(cardsOf()).getByRole('button', { name: /^妻の未払金/ }))

    expect(within(cardsOf()).getByRole('button', { name: /^妻の未払金/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(lineTable()).getByText('未払金の支払い候補')).toBeInTheDocument()
    expect(within(lineTable()).queryByText('夫の未払金の支払い')).not.toBeInTheDocument()
    expect(within(lineTable()).queryByText('妻から振込')).not.toBeInTheDocument()
  })

  it('差額は純額と比べる(夫の未収金は純額4000なので、6000の行を選ぶと差額は+2000)', () => {
    setup(fourWayData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))

    expect(within(bar()).getByText(`+${yen(2000)}`)).toBeInTheDocument()
  })

  it('選んだ組の純額が0になって組が消えたら、既定の選択に戻る', () => {
    const data = fourWayData()
    const view = setup(data, { initialBatchId: 1 })
    fireEvent.click(within(cardsOf()).getByRole('button', { name: /^妻の未払金/ }))

    // 妻の未払金(バッチ1の行1004)が無くなった状態。妻は未収金2000だけが残る
    view.rerender({
      ...data,
      entries: data.entries.map((e) => (e.id === 100 ? { ...e, lines: e.lines.filter((l) => l.id !== 1004) } : e)),
    })

    expect(within(cardsOf()).queryByRole('button', { name: /^妻の未払金/ })).not.toBeInTheDocument()
    expect(within(cardsOf()).getByRole('button', { name: /^夫の未収金/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('行を選ばずに精算完了すると、同じ世帯メンバーの未収金と未払金の相殺(夫・妻)と純額の振替を、1本の仕訳にまとめて作る', async () => {
    const { repositories } = setup(fourWayData(), { initialBatchId: 1 })

    pressComplete()

    const dialog = completeDialog()
    expect(dialog).toHaveTextContent(`夫の立替金 ${yen(4000)} → 雑損失`)
    expect(dialog).toHaveTextContent(`妻の未払金 ${yen(4000)} → 雑収入`)
    expect(dialog).not.toHaveTextContent('相殺')
    confirmComplete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    const [[input]] = repositories.journalEntryRepository.create.mock.calls as unknown as [
      [{ sourceType: string; lines: { accountId: number; side: string; amount: number; householdMemberId: number }[] }],
    ]
    expect(input.sourceType).toBe('settlement_close')
    const summary = input.lines.map((l) => `${l.householdMemberId}:${l.accountId}:${l.side}:${l.amount}`)
    // 相殺: 夫・妻とも、未払金を借方・未収金を貸方に2000
    expect(summary).toEqual(
      expect.arrayContaining([
        `1:${PAYABLE}:debit:2000`,
        `1:${ADVANCE}:credit:2000`,
        `2:${PAYABLE}:debit:2000`,
        `2:${ADVANCE}:credit:2000`,
      ]),
    )
    // 相殺の4行 + 純額の振替(夫の未収金4000・妻の未払金4000)の4行
    expect(input.lines).toHaveLength(8)
  })

  it('選んだ組(夫の未収金)の行を精算完了すると、選んだ行だけを紐づけ、確認には選ばなかった残高(妻の未払金)を並べる', async () => {
    const { repositories } = setup(fourWayData(), { initialBatchId: 1 })
    fireEvent.click(checkOf('妻から振込', /貸方/))

    pressComplete()

    const dialog = completeDialog()
    // 6000を選ぶと純額4000との差額2000は雑収入(多く受け取った)。選ばなかった妻の未払金4000は雑収入へ
    expect(dialog).toHaveTextContent(`夫の立替金 ${yen(2000)} → 雑収入`)
    expect(dialog).toHaveTextContent(`妻の未払金 ${yen(4000)} → 雑収入`)
    confirmComplete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalled())
    expect(repositories.journalEntryRepository.update.mock.calls.some(([id]) => id === 101)).toBe(true)
  })
})

describe('SettleTab: 精算完了の確認とクローズ(計画Issue #359)', () => {
  /** 立替金の方向だけ6000が残るバッチ(未払金の明細は無い) */
  function advanceOnlyData() {
    const data = makeData()
    data.entries = data.entries.map((e) => (e.id === 100 ? { ...e, lines: e.lines.filter((l) => l.accountId !== PAYABLE) } : e))
    return data
  }

  it('行を選ばずに押すと確認ダイアログが開き、未収金・未払金の残高と、振り替え先(雑損失・雑収入)を出す', () => {
    setup(makeData(), { initialBatchId: 1 })

    pressComplete()

    const dialog = completeDialog()
    expect(dialog).toHaveTextContent('未精算の残高があります')
    expect(dialog).toHaveTextContent(`立替金 ${yen(6000)} → 雑損失`)
    expect(dialog).toHaveTextContent(`未払金 ${yen(6000)} → 雑収入`)
    expect(dialog).toHaveTextContent('上の残高を振り替えて、クローズします。')
    expect(dialog).toHaveTextContent('再オープンすると、振替の仕訳は削除されます。')
  })

  it('残高が1か所だけなら、「○○に残高が¥X あります。この残高を雑損失に振り替えて、クローズします。」と出す', () => {
    setup(advanceOnlyData(), { initialBatchId: 1 })

    pressComplete()

    expect(completeDialog()).toHaveTextContent(`立替金に残高が ${yen(6000)} あります。`)
    expect(completeDialog()).toHaveTextContent('この残高を雑損失に振り替えて、クローズします。')
    expect(completeDialog()).toHaveTextContent('再オープンすると、この仕訳は削除されます。')
  })

  it('「キャンセル」を押すと、何も起票せず、クローズもしない', () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })
    pressComplete()

    fireEvent.click(within(completeDialog()).getByRole('button', { name: 'キャンセル' }))

    expect(screen.queryByRole('dialog', { name: '精算完了の確認' })).not.toBeInTheDocument()
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(repositories.journalEntryRepository.update).not.toHaveBeenCalled()
    expect(repositories.settlementBatchRepository.deactivate).not.toHaveBeenCalled()
  })

  it('行を選ばずに確認すると、残高を0にする振替を1本の仕訳(出どころ settlement_close)にまとめて作って記録し、クローズ済みにして画面を更新し、完了の文言を出す', async () => {
    const { repositories, onChanged } = setup(makeData(), { initialBatchId: 1 })

    complete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'settlement_close' }))
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(1, [900])
    expect(onChanged).toHaveBeenCalled()
    expect(await within(bar()).findByText('精算が完了しました')).toBeInTheDocument()
  })

  it('残高が0のバッチは、行を選ばなくても完了でき、確認は「精算完了しますか?」の短いもので、振替仕訳は作らない', async () => {
    const data = makeData()
    data.batches = data.batches.map((b) => (b.id === 4 ? { ...b, isActive: true } : b))
    const { repositories } = setup(data, { initialBatchId: 4 })

    pressComplete()
    expect(completeDialog()).toHaveTextContent('精算を完了しますか?')
    expect(completeDialog()).toHaveTextContent('残高は0です。クローズして精算済みにします。')
    confirmComplete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(4))
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(repositories.settlementBatchRepository.recordCloseEntries).not.toHaveBeenCalled()
  })

  it('行を選んで精算すると、紐づけたあとに残る別の方向の残高も確認に出し、まとめて振り替えてクローズする', async () => {
    const { repositories, updated } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    pressComplete()
    // 立替金(夫)は選んだ行で一致するので、残るのは未払金(妻)の6000だけ
    expect(completeDialog()).toHaveTextContent(`未払金に残高が ${yen(6000)} あります。`)
    expect(completeDialog()).toHaveTextContent('この残高を雑収入に振り替えて、クローズします。')
    confirmComplete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    expect(updated[0].id).toBe(101)
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(1, [900])
  })

  it('行を選んで残高に合わない場合の差額の調整も、振替と同じ1本の仕訳にまとめて、再オープンで消せるようにバッチへ記録する', async () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込(端数あり)', /貸方/))
    complete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    // 差額の調整と、クローズで未払金の残高を振り替える行は、1本の仕訳(900)にまとめる
    expect(repositories.journalEntryRepository.create).toHaveBeenCalledTimes(1)
    expect(repositories.settlementBatchRepository.recordCloseEntries).toHaveBeenCalledWith(1, [900])
  })

  it('残高と一致する行を選び、ほかに残高も無ければ、振替仕訳は作らず「精算完了しますか?」の確認でクローズする', async () => {
    const data = advanceOnlyData()
    const { repositories, updated } = setup(data, { initialBatchId: 1 })

    fireEvent.click(checkOf('妻から振込', /貸方/))
    pressComplete()
    expect(completeDialog()).toHaveTextContent('精算を完了しますか?')
    expect(completeDialog()).toHaveTextContent('選んだ1行をバッチに紐づけ、クローズして精算済みにします。')
    confirmComplete()

    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    expect(updated[0].id).toBe(101)
    expect(repositories.journalEntryRepository.create).not.toHaveBeenCalled()
    expect(repositories.settlementBatchRepository.recordCloseEntries).not.toHaveBeenCalled()
  })

  it('完了してバッチ一覧へ戻ると、一覧は「精算済み」の絞り込みになる(クローズしたバッチをすぐ探せる)', async () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })

    complete()
    await waitFor(() => expect(repositories.settlementBatchRepository.deactivate).toHaveBeenCalledWith(1))
    await within(bar()).findByText('精算が完了しました')
    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))

    expect(screen.getByRole('button', { name: /^精算済み/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('書き込みに失敗したら、クローズせずにエラーを出す', async () => {
    const { repositories } = setup(makeData(), { initialBatchId: 1 })
    repositories.journalEntryRepository.create.mockRejectedValueOnce(new Error('失敗'))

    complete()

    expect(await within(bar()).findByRole('alert')).toHaveTextContent('精算を記録できませんでした')
    expect(repositories.settlementBatchRepository.deactivate).not.toHaveBeenCalled()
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
  const toPayable = () => fireEvent.click(within(bar()).getByRole('button', { name: /^妻の未払金/ }))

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
    pressComplete()
    expect(completeDialog()).toHaveTextContent('1行の科目を未払金に変えて紐づけます。')
  })

  it('費用の行の科目を変えると、元の支出が損益から外れる旨を、行と案内に出す(計画Issue #342)', () => {
    setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    expect(rowOf('妻の口座から振込(未分類)')).not.toHaveTextContent('損益')
    fireEvent.click(checkOf('妻の口座から振込(未分類)', /借方の食費/))

    expect(rowOf('妻の口座から振込(未分類)')).toHaveTextContent('損益から外れます')
    pressComplete()
    expect(completeDialog()).toHaveTextContent('費用・収益の行は、損益から外れます。')
  })

  it('「精算完了」を押すと、行の科目を未払金に変え、取引先を外して、バッチのタグを付ける', async () => {
    const { updated, onChanged } = setup(dataWithConvertible(), { initialBatchId: 1 })
    toPayable()

    fireEvent.click(checkOf('妻の口座から振込(未分類)', /借方の食費/))
    complete()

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
    fireEvent.click(within(bar()).getByRole('button', { name: /^妻の未払金/ }))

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

  it('バッチに紐づく仕訳を、日付・出どころ・起票者・摘要・コメント・金額でダイアログに出す。科目・世帯メンバー・残高への効果は出さない', () => {
    setup(makeData(), { initialBatchId: 1 })

    openRelated()

    expect(related()).toHaveTextContent('10月分の割勘')
    expect(within(related()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      '日付',
      '出どころ',
      '起票者',
      '摘要',
      'コメント',
      '金額',
      '',
    ])
    // 起票者は、仕訳の世帯メンバー(行の世帯メンバーではない)の名前で出す
    const firstRow = within(related()).getAllByRole('row')[1]
    expect(within(firstRow).getAllByRole('cell')[2]).toHaveTextContent('夫')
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

describe('SettleTab: 精算済みバッチの再オープン(計画Issue #249・#359)', () => {
  const openClosed = () => {
    fireEvent.click(screen.getByRole('button', { name: '精算済み 1' }))
    openBatch('9月分 割勘(妻)')
  }

  it('振替仕訳があるときは、その件数と「再オープンすると削除されます」を案内し、押すと振替仕訳を削除して未精算に戻し、画面を更新する', async () => {
    const data = makeData()
    data.closeEntries = [{ batchId: 4, entryIds: [301, 302] }]
    const view = setup(data)
    view.repositories.settlementBatchRepository.findCloseEntryIds.mockResolvedValue([301, 302])
    openClosed()

    expect(screen.getByText(/残高を0にする振替仕訳が2件あります。再オープンすると削除されます。/)).toBeInTheDocument()
    fireEvent.click(within(bar()).getByRole('button', { name: '再オープン' }))

    await waitFor(() => expect(view.repositories.settlementBatchRepository.activate).toHaveBeenCalledWith(4))
    expect(view.repositories.journalEntryRepository.delete).toHaveBeenCalledWith(301)
    expect(view.repositories.journalEntryRepository.delete).toHaveBeenCalledWith(302)
    expect(view.onChanged).toHaveBeenCalled()
  })

  it('振替仕訳が無いときは、削除せず、有効に戻すだけ', async () => {
    const view = setup()
    openClosed()

    expect(screen.getByText(/振替仕訳はありません。再オープンすると未精算に戻ります。/)).toBeInTheDocument()
    fireEvent.click(within(bar()).getByRole('button', { name: '再オープン' }))

    await waitFor(() => expect(view.repositories.settlementBatchRepository.activate).toHaveBeenCalledWith(4))
    expect(view.repositories.journalEntryRepository.delete).not.toHaveBeenCalled()
  })

  it('再オープンに失敗したら、エラーを出す', async () => {
    const view = setup()
    view.repositories.settlementBatchRepository.activate.mockRejectedValueOnce(new Error('失敗'))
    openClosed()

    fireEvent.click(within(bar()).getByRole('button', { name: '再オープン' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('再オープンできませんでした')
  })
})

describe('SettleTab: 作業画面の固定バーの折りたたみ(計画Issue #359)', () => {
  const fold = () => within(bar()).getByRole('button', { name: /精算の設定を(たたむ|開く)/ })

  it('矢印のボタンは、開いている間 aria-expanded が true で、押すと2段目(精算バッチ・組・向きのカード)が隠れ、もう一度押すと戻る', () => {
    setup(makeData(), { initialBatchId: 1 })

    expect(fold()).toHaveAttribute('aria-expanded', 'true')
    expect(within(bar()).getByRole('group', { name: '精算の方向' })).toBeInTheDocument()

    fireEvent.click(fold())
    expect(fold()).toHaveAttribute('aria-expanded', 'false')
    expect(within(bar()).queryByRole('group', { name: '精算の方向' })).not.toBeInTheDocument()
    expect(within(bar()).queryByText('精算バッチ')).not.toBeInTheDocument()
    expect(within(bar()).queryByText('組(世帯メンバー × 相手)')).not.toBeInTheDocument()

    fireEvent.click(fold())
    expect(fold()).toHaveAttribute('aria-expanded', 'true')
    expect(within(bar()).getByRole('group', { name: '精算の方向' })).toBeInTheDocument()
  })

  it('たたんでも、1段目(← バッチ一覧・選んだ行・差額・精算完了)は残る', () => {
    setup(makeData(), { initialBatchId: 1 })

    fireEvent.click(fold())

    expect(within(bar()).getByRole('button', { name: '← バッチ一覧' })).toBeInTheDocument()
    expect(within(bar()).getByText('選んだ行')).toBeInTheDocument()
    expect(within(bar()).getByText('差額')).toBeInTheDocument()
    expect(within(bar()).getByRole('button', { name: '精算完了' })).toBeInTheDocument()
  })

  it('たたんだ状態は、画面の中だけで覚える(割勘のバーと同じ方式)。バッチ一覧へ戻って開き直すと、開いた状態になる', () => {
    setup(makeData(), { initialBatchId: 1 })
    fireEvent.click(fold())

    fireEvent.click(within(bar()).getByRole('button', { name: '← バッチ一覧' }))
    openBatch('10月分 割勘(妻)')

    expect(fold()).toHaveAttribute('aria-expanded', 'true')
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

  /**
   * 精算の仕訳の起票など、「精算完了」を通さずに残高が0になる経路を再現する(「精算完了」は確認のあとにそのままクローズするため、
   * この案内は出ない、計画Issue #359)。親が読み直したデータを渡し直して、残高が0になった状態にする
   */
  async function settleToZero() {
    const { data, reloaded } = dataSettledByTransfer()
    const view = setup(data, { initialBatchId: 1 })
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
    // 見出しは本文を継承して大きく出ないよう、専用のクラスで大きさを決める(計画Issue #421)
    expect(screen.getByText('残高が0になりました。クローズしますか?')).toHaveClass('split-settle__suggest-title')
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
    complete()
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
