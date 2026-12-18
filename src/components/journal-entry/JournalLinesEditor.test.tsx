// @vitest-environment jsdom
/**
 * 行編集の共通部品(JournalLinesEditor、計画Issue #180)のコンポーネントテスト。仕訳の起票・編集、定期仕訳の
 * ルールの作成・編集、承認待ちの定期仕訳の確認パネルが共有する、借方・貸方の2列の行編集を検証する:
 * 列ごとの合計と貸借一致/差額の表示、行の追加・削除、読み取り専用(readOnlyLines)のときは科目と行の
 * 追加・削除が編集できず金額だけ編集できること、起票者が未決定(null)でも行を追加できること(定期仕訳のルール)、
 * 科目の区分に応じて取引先・精算バッチの欄が出ること、固定する行(lockedLineKeys、計画Issue #341)は科目・精算バッチ・世帯メンバー・削除だけを固定し
 * 金額・プロジェクトは編集でき、ほかの行は通常どおり編集できること。表示専用(displayOnly、計画Issue #383)では、通常の行と同じ2段の格子(計画Issue #397)に、
 * 科目・金額・取引先(または精算バッチ)・プロジェクト・世帯メンバーを文字で出し(空は通常の行と同じ文言)、入力欄と行の追加・削除を出さず、列の合計と貸借一致は出すこと。外部依存なし(マスタは props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import type { JournalEditorLine, JournalEditorMaster } from './JournalEntryEditor'
import { chooseBatch, expectBatch, findBatchButton, queryBatchButton } from '../master/batchSelectTestHelpers'
import { SettlementBatchPartnersContext } from '../master/SettlementBatchPartnersContext'
import { JournalLinesEditor, type JournalLinesEditorProps } from './JournalLinesEditor'

afterEach(cleanup)

function account(id: number, name: string, category: Account['category'], extra: Partial<Account> = {}): Account {
  return {
    id,
    category,
    name,
    isReconcilable: category === 'expense' ? null : false,
    hasExternalStatement: category === 'expense' ? null : false,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
    ...extra,
  }
}

const master: JournalEditorMaster = {
  accounts: [
    account(1, '食費', 'expense'),
    account(2, '楽天カード', 'liability'),
    account(3, '立替金', 'asset', { isSystemManaged: true }),
  ],
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [{ id: 1, name: '夫', isGroup: false, isActive: true, createdAt: '', updatedAt: '' }],
  batches: [{ id: 1, name: '6月の割勘', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' }],
}

const line = (key: number, side: 'debit' | 'credit', accountId: number | null, amount: string): JournalEditorLine => ({
  key,
  line: { accountId, side, amountInput: amount, projectId: null, householdMemberId: 1, counterpartyId: null },
})

function Harness(props: {
  initial: JournalEditorLine[]
  readOnlyLines?: boolean
  lockedLineKeys?: readonly number[]
  bookkeeperId?: number | null
  allowBlankAmounts?: boolean
  onRequestCreateProject?: (apply: (id: number) => void) => void
  onRequestCreateAccount?: (apply: (id: number, created?: Account) => void) => void
  onRequestCreateCounterparty?: (apply: (id: number) => void) => void
  onCreateBatch?: JournalLinesEditorProps['onCreateBatch']
  onLinesChange?: (lines: JournalEditorLine[]) => void
}) {
  const [lines, setLines] = useState(props.initial)
  return (
    <JournalLinesEditor
      lines={lines}
      onChange={(next) => {
        setLines(next)
        props.onLinesChange?.(next)
      }}
      master={master}
      bookkeeperId={props.bookkeeperId === undefined ? 1 : props.bookkeeperId}
      readOnlyLines={props.readOnlyLines}
      lockedLineKeys={props.lockedLineKeys}
      allowBlankAmounts={props.allowBlankAmounts}
      onRequestCreateProject={props.onRequestCreateProject}
      onRequestCreateAccount={props.onRequestCreateAccount}
      onRequestCreateCounterparty={props.onRequestCreateCounterparty}
      onCreateBatch={props.onCreateBatch}
    />
  )
}

describe('JournalLinesEditor', () => {
  it('借方と貸方を2列で表示し、貸借が一致していれば「貸借一致」を出す', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('￥1,200')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('貸借一致')
  })

  it('貸借が一致しないときは差額を出す', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1000')]} />)

    expect(screen.getByRole('status')).toHaveTextContent('差額 ￥200')
  })

  it('行を追加でき、3行以上の複合仕訳も編集できる', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    fireEvent.click(screen.getByRole('button', { name: '+ 借方の行を追加' }))

    expect(within(screen.getByRole('group', { name: '借方' })).getAllByLabelText(/金額/)).toHaveLength(2)
  })

  it('金額欄は桁区切りで表示し、全角数字は半角にして保持する(計画Issue #397)', () => {
    const onLinesChange = vi.fn()
    render(<Harness initial={[line(1, 'debit', 1, '1234567'), line(2, 'credit', 2, '1234567')]} onLinesChange={onLinesChange} />)

    const amount = screen.getByLabelText('食費の金額')
    expect(amount).toHaveValue('1,234,567')

    fireEvent.change(amount, { target: { value: '９８７６' } })
    expect(onLinesChange.mock.lastCall?.[0][0].line.amountInput).toBe('9876')
    expect(screen.getByLabelText('食費の金額')).toHaveValue('9,876')
  })

  it('起票者が未決定(null)でも、行を追加できる(定期仕訳のルール)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} bookkeeperId={null} />)

    fireEvent.click(screen.getByRole('button', { name: '+ 貸方の行を追加' }))

    expect(within(screen.getByRole('group', { name: '貸方' })).getAllByLabelText(/金額/)).toHaveLength(2)
  })

  it('1行しかない列では、行を選んで削除しようとしても、消さずに理由を知らせる(計画Issue #397)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    fireEvent.click(screen.getByRole('button', { name: '食費の行を選択' }))
    fireEvent.click(screen.getByRole('button', { name: /^削除/ }))

    expect(screen.getByLabelText('食費の金額')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('借方・貸方には最低1行が必要です')
  })

  it('readOnlyLinesのときは、行の追加を押せず、金額だけ編集できる', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} readOnlyLines />)

    expect(screen.getByRole('button', { name: '+ 借方の行を追加' })).toBeDisabled()
    expect(screen.getByLabelText('食費の金額')).toBeEnabled()
  })

  it('システム管理の立替金の行には、精算バッチの欄が出る(費用の行には出ない)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]} />)

    expect(findBatchButton('精算バッチ', within(screen.getByRole('group', { name: '貸方' })))).toBeInTheDocument()
    expect(queryBatchButton('精算バッチ', within(screen.getByRole('group', { name: '借方' })))).toBeNull()
  })

  it('取引先の欄は、費用・収益ではない科目の行にも同じ位置に出て、押せない無効表示になる(計画Issue #321 B)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    const debitColumn = within(screen.getByRole('group', { name: '借方' }))
    const creditColumn = within(screen.getByRole('group', { name: '貸方' }))
    expect(debitColumn.getByRole('button', { name: /^取引先/ })).toBeEnabled()
    expect(creditColumn.getByRole('button', { name: /^取引先/ })).toBeDisabled()
    expect(creditColumn.getByRole('button', { name: /^取引先/ })).toHaveTextContent('対象外の科目')
  })

  it('精算バッチの行は、取引先の欄の位置に精算バッチを置き換えて出す(取引先の欄は重ねて出さない。計画Issue #321 B)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]} />)

    const creditColumn = within(screen.getByRole('group', { name: '貸方' }))
    expect(creditColumn.queryByRole('button', { name: /^取引先/ })).not.toBeInTheDocument()
    expect(findBatchButton('精算バッチ', creditColumn)).toBeInTheDocument()
  })

  it('行の削除は、左端のハンドルで行を選んでから行う。行の右端の削除アイコンは出さない(計画Issue #397。計画Issue #321 B を置き換える)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'debit', 1, '300'), line(3, 'credit', 2, '1500')]} />)

    expect(screen.queryByRole('button', { name: /の行を削除/ })).not.toBeInTheDocument()
    const handle = screen.getAllByRole('button', { name: '食費の行を選択' })[0]
    expect(handle.closest('.journal-editor__line')).not.toBeNull()
    expect(handle.closest('.journal-editor__line-body')).toBeNull()
  })

  it('行の追加ボタンは、プラスのアイコン付きで、名前は「+ 〇方の行を追加」のまま(計画Issue #321 B)', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    const add = screen.getByRole('button', { name: '+ 借方の行を追加' })
    expect(add.querySelector('svg')).not.toBeNull()
    expect(add).toHaveTextContent('借方の行を追加')
  })

  it('onRequestCreateProject を渡すと、プロジェクトの選択ツリーに「+ 新規追加」が出て、押すと呼ばれる(計画Issue #180)', () => {
    const onRequestCreateProject = vi.fn()
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} onRequestCreateProject={onRequestCreateProject} />)

    fireEvent.click(within(screen.getByRole('group', { name: '借方' })).getByRole('button', { name: /^プロジェクト/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'プロジェクト' })).getByRole('button', { name: /^\+ .*追加$/ }))

    expect(onRequestCreateProject).toHaveBeenCalledTimes(1)
  })

  it('onRequestCreateProject を渡さないときは、「+ 新規追加」は出ない', () => {
    render(<Harness initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')]} />)

    fireEvent.click(within(screen.getByRole('group', { name: '借方' })).getByRole('button', { name: /^プロジェクト/ }))

    expect(within(screen.getByRole('dialog', { name: 'プロジェクト' })).queryByRole('button', { name: /^\+ .*追加$/ })).toBeNull()
  })

  it('onCreateBatch を渡すと、精算バッチの選択肢に「+ 新しいバッチ」が出る', () => {
    render(
      <Harness
        initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]}
        onCreateBatch={async (input) => ({ id: 1, name: input.name, type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' })}
      />,
    )

    fireEvent.click(findBatchButton('精算バッチ'))
    expect(screen.getByRole('button', { name: '+ 新しいバッチ' })).toBeInTheDocument()
  })

  it('精算バッチを選ぶと、その行のバッチが更新され、「精算バッチなし」で外せる', () => {
    const onLinesChange = vi.fn()
    render(<Harness onLinesChange={onLinesChange} initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]} />)

    chooseBatch('精算バッチ', '6月の割勘')
    expect(onLinesChange.mock.calls.at(-1)![0][1].line.settlementBatchId).toBe(1)
    expectBatch('精算バッチ', '6月の割勘')

    chooseBatch('精算バッチ', '精算バッチなし')
    expect(onLinesChange.mock.calls.at(-1)![0][1].line.settlementBatchId).toBeNull()
  })

  it('「+ 新しいバッチ」を押すとダイアログが開き、世帯メンバーと相手を選んで追加すると、その行のバッチになる(計画Issue #340)', async () => {
    const onLinesChange = vi.fn()
    const member = (id: number, name: string) => ({ id, name, isGroup: false, isActive: true, createdAt: '', updatedAt: '' })
    render(
      <SettlementBatchPartnersContext.Provider
        value={{ members: [member(1, '自分'), member(2, '妻')], counterparties: [], counterpartyGroups: [] }}
      >
        <Harness
          onLinesChange={onLinesChange}
          initial={[line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]}
          onCreateBatch={async (input) => ({ id: 9, name: input.name, type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' })}
        />
      </SettlementBatchPartnersContext.Provider>,
    )

    fireEvent.click(findBatchButton('精算バッチ'))
    fireEvent.click(screen.getByRole('button', { name: '+ 新しいバッチ' }))
    fireEvent.change(screen.getByLabelText('バッチ名'), { target: { value: '旅行' } })
    const dialog = within(screen.getByRole('dialog', { name: '精算バッチを追加' }))
    fireEvent.click(dialog.getByRole('button', { name: /^世帯メンバー/ }))
    fireEvent.click(screen.getByRole('button', { name: '自分' }))
    fireEvent.click(dialog.getByRole('button', { name: /^相手/ }))
    fireEvent.click(screen.getByRole('button', { name: '妻' }))
    fireEvent.click(dialog.getByRole('button', { name: '追加' }))

    await waitFor(() => expect(onLinesChange.mock.calls.at(-1)![0][1].line.settlementBatchId).toBe(9))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('JournalLinesEditor: 金額の空欄を許すモード(allowBlankAmounts、仕訳テンプレート、計画Issue #201)', () => {
  it('全行が空欄のとき、列の見出しは「空欄(起票時に入力)」で、貸借の表示は出さない', () => {
    render(<Harness allowBlankAmounts initial={[line(1, 'debit', 1, ''), line(2, 'credit', 2, '')]} />)

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('空欄(起票時に入力)')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '貸方' })).getByText('空欄(起票時に入力)')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('金額が空欄の行は、起票時に入力します')
    expect(screen.getByRole('status')).not.toHaveClass('journal-editor__balance--off')
  })

  it('一部の行だけ空欄のとき、金額のある列は合計を出し、貸借の不一致は警告せず空欄の案内を出す', () => {
    render(<Harness allowBlankAmounts initial={[line(1, 'debit', 1, '500'), line(2, 'credit', 2, '')]} />)

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('￥500')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '貸方' })).getByText('空欄(起票時に入力)')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('金額が空欄の行は、起票時に入力します')
    expect(screen.getByRole('status')).not.toHaveClass('journal-editor__balance--off')
  })

  it('全行の金額が入っているときは、通常どおり貸借一致/差額を出す', () => {
    render(<Harness allowBlankAmounts initial={[line(1, 'debit', 1, '500'), line(2, 'credit', 2, '500')]} />)
    expect(screen.getByRole('status')).toHaveTextContent('貸借一致')
    cleanup()
    render(<Harness allowBlankAmounts initial={[line(1, 'debit', 1, '500'), line(2, 'credit', 2, '400')]} />)
    expect(screen.getByRole('status')).toHaveTextContent('差額 ￥100')
  })

  it('指定しない通常のモードでは、空欄でも従来どおり「差額」の表示になる', () => {
    render(<Harness initial={[line(1, 'debit', 1, ''), line(2, 'credit', 2, '')]} />)

    expect(within(screen.getByRole('group', { name: '借方' })).queryByText('空欄(起票時に入力)')).toBeNull()
  })
})

/**
 * 科目・プロジェクト・取引先をその場で新規追加したとき、行のほかの欄(取引先・プロジェクト・世帯メンバーなど)が外れない(計画Issue #325)。
 * 追加ダイアログは作成が終わったとき、作成した項目のidと(科目なら)科目そのものを apply に渡す。科目は作成した直後で、行編集が持つ
 * 科目の一覧にはまだなく、渡された科目で取引先を保てるか判定する。
 */
describe('JournalLinesEditor: 新規追加で作った項目を選んだとき、ほかの欄を保つ(計画Issue #325)', () => {
  const filled = (): JournalEditorLine[] => [
    { key: 1, line: { accountId: 1, side: 'debit', amountInput: '1200', projectId: 5, householdMemberId: 1, counterpartyId: 9 } },
    line(2, 'credit', 2, '1200'),
  ]
  const lastDebit = (onLinesChange: ReturnType<typeof vi.fn>) =>
    (onLinesChange.mock.calls.at(-1)![0] as JournalEditorLine[]).find((l) => l.line.side === 'debit')!.line
  const openCreate = (column: string, name: string) => {
    fireEvent.click(within(screen.getByRole('group', { name: column })).getByRole('button', { name: new RegExp(`^${name}`) }))
    fireEvent.click(within(screen.getByRole('dialog', { name })).getByRole('button', { name: /^\+ .*追加$/ }))
  }

  it('科目を新規追加したとき、取引先とプロジェクトと世帯メンバーが外れない(費用の科目)', () => {
    const onRequestCreateAccount = vi.fn()
    const onLinesChange = vi.fn()
    render(<Harness initial={filled()} onRequestCreateAccount={onRequestCreateAccount} onLinesChange={onLinesChange} />)

    openCreate('借方', '科目')
    onRequestCreateAccount.mock.calls[0][0](10, account(10, '外食費', 'expense'))

    expect(lastDebit(onLinesChange)).toMatchObject({ accountId: 10, counterpartyId: 9, projectId: 5, householdMemberId: 1 })
  })

  it('科目を新規追加したとき、作った科目が資産なら取引先は外れる(対象外の科目のため)', () => {
    const onRequestCreateAccount = vi.fn()
    const onLinesChange = vi.fn()
    render(<Harness initial={filled()} onRequestCreateAccount={onRequestCreateAccount} onLinesChange={onLinesChange} />)

    openCreate('借方', '科目')
    onRequestCreateAccount.mock.calls[0][0](11, account(11, '財布', 'asset'))

    expect(lastDebit(onLinesChange)).toMatchObject({ accountId: 11, counterpartyId: null, projectId: 5 })
  })

  it('プロジェクトを新規追加したとき、科目・取引先・世帯メンバーは変わらない', () => {
    const onRequestCreateProject = vi.fn()
    const onLinesChange = vi.fn()
    render(<Harness initial={filled()} onRequestCreateProject={onRequestCreateProject} onLinesChange={onLinesChange} />)

    openCreate('借方', 'プロジェクト')
    onRequestCreateProject.mock.calls[0][0](30)

    expect(lastDebit(onLinesChange)).toMatchObject({ accountId: 1, counterpartyId: 9, projectId: 30, householdMemberId: 1 })
  })

  it('取引先を新規追加したとき、科目・プロジェクト・世帯メンバーは変わらない', () => {
    const onRequestCreateCounterparty = vi.fn()
    const onLinesChange = vi.fn()
    render(<Harness initial={filled()} onRequestCreateCounterparty={onRequestCreateCounterparty} onLinesChange={onLinesChange} />)

    openCreate('借方', '取引先')
    onRequestCreateCounterparty.mock.calls[0][0](40)

    expect(lastDebit(onLinesChange)).toMatchObject({ accountId: 1, counterpartyId: 40, projectId: 5, householdMemberId: 1 })
  })
})


describe('JournalLinesEditor: 固定する行(計画Issue #341)', () => {
  const initial = [line(1, 'debit', 1, '1200'), line(2, 'credit', 3, '1200')]

  it('固定する行は、科目・精算バッチ・世帯メンバーを変えられず、選んで Delete を押しても削除できない', () => {
    render(<Harness initial={[...initial, line(3, 'credit', 3, '0')]} lockedLineKeys={[2]} />)
    const locked = within(screen.getByRole('group', { name: '貸方' })).getAllByLabelText(/金額/)[0].closest('.journal-editor__line') as HTMLElement

    expect(findBatchButton('科目', within(locked))).toBeDisabled()
    expect(findBatchButton('精算バッチ', within(locked))).toBeDisabled()
    expect(findBatchButton('世帯メンバー', within(locked))).toBeDisabled()
    const handle = within(locked).getByRole('button', { name: '立替金の行を選択' })
    fireEvent.click(handle)
    fireEvent.keyDown(handle, { key: 'Delete' })
    expect(within(screen.getByRole('group', { name: '貸方' })).getAllByLabelText(/金額/)).toHaveLength(2)
  })

  it('固定する行でも、金額とプロジェクトは編集できる', () => {
    render(<Harness initial={initial} lockedLineKeys={[2]} />)
    const locked = screen.getByLabelText('立替金の金額').closest('.journal-editor__line') as HTMLElement

    expect(screen.getByLabelText('立替金の金額')).toBeEnabled()
    expect(findBatchButton('プロジェクト', within(locked))).toBeEnabled()
  })

  it('固定していない行は、通常どおり科目を変えられ、選んで Delete で削除できる', () => {
    render(<Harness initial={[line(1, 'debit', 1, '600'), line(3, 'debit', 1, '600'), line(2, 'credit', 3, '1200')]} lockedLineKeys={[2]} />)
    const rows = within(screen.getByRole('group', { name: '借方' })).getAllByLabelText(/金額/)
    const free = rows[0].closest('.journal-editor__line') as HTMLElement

    expect(findBatchButton('科目', within(free))).toBeEnabled()
    const handle = within(free).getByRole('button', { name: '食費の行を選択' })
    fireEvent.click(handle)
    fireEvent.keyDown(handle, { key: 'Delete' })
    expect(within(screen.getByRole('group', { name: '借方' })).getAllByLabelText(/金額/)).toHaveLength(1)
  })

  it('固定する行がある列にも、行を追加できる', () => {
    render(<Harness initial={initial} lockedLineKeys={[2]} />)

    expect(screen.getByRole('button', { name: '+ 貸方の行を追加' })).toBeEnabled()
  })
})

describe('JournalLinesEditor: 表示専用(displayOnly、計画Issue #383)', () => {
  const displayMaster: JournalEditorMaster = {
    ...master,
    counterpartyCategories: [{ key: 'c', name: '取引先', nodes: [{ kind: 'item', value: '11', name: 'スーパーA', isActive: true }] }],
    projectCategories: [{ key: 'p', name: 'プロジェクト', nodes: [{ kind: 'item', value: '21', name: '旅行2026', isActive: true }] }],
  }
  const renderDisplayOnly = (lines: JournalEditorLine[]) =>
    render(<JournalLinesEditor lines={lines} onChange={vi.fn()} master={displayMaster} bookkeeperId={1} displayOnly />)

  it('通常の行と同じ2段の格子(科目|金額、取引先|プロジェクト|世帯メンバー)を、文字で出し、入力欄・選択欄は出さない(計画Issue #397)', () => {
    renderDisplayOnly([line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')])

    const debit = within(screen.getByRole('group', { name: '借方' }))
    expect(debit.getByText('食費')).toBeInTheDocument()
    expect(debit.getByText('1,200')).toBeInTheDocument()
    expect(debit.getByText('夫')).toBeInTheDocument()
    // 通常の行と同じ部品・同じ区切りの構造(1段目と2段目)
    const row = debit.getByText('食費').closest('.journal-editor__line') as HTMLElement
    expect(row.querySelector('.journal-editor__line-main')).not.toBeNull()
    expect(row.querySelectorAll('.journal-editor__line-sub > *')).toHaveLength(3)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByLabelText(/金額/)).toBeNull()
  })

  it('行の追加・削除のボタンを出さない', () => {
    renderDisplayOnly([line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')])

    expect(screen.queryByRole('button')).toBeNull()
  })

  it('列の合計と「貸借一致」は通常どおり出す', () => {
    renderDisplayOnly([line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')])

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('￥1,200')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('貸借一致')
  })

  it('取引先・プロジェクトは、入っていればその名前を、空なら通常の行と同じ文言(「取引先なし」「プロジェクトなし」)を出す。取引先を持てない科目は「対象外の科目」', () => {
    const withTags: JournalEditorLine = {
      key: 1,
      line: { accountId: 1, side: 'debit', amountInput: '1200', projectId: 21, householdMemberId: 1, counterpartyId: 11 },
    }
    renderDisplayOnly([withTags, line(2, 'credit', 2, '1200')])

    const debit = within(screen.getByRole('group', { name: '借方' }))
    expect(debit.getByText('スーパーA')).toBeInTheDocument()
    expect(debit.getByText('旅行2026')).toBeInTheDocument()
    const credit = within(screen.getByRole('group', { name: '貸方' }))
    expect(credit.getByText('対象外の科目')).toBeInTheDocument()
    expect(credit.getByText('プロジェクトなし')).toBeInTheDocument()
  })

  it('費用の行で取引先が空なら「取引先なし」を出す', () => {
    renderDisplayOnly([line(1, 'debit', 1, '1200'), line(2, 'credit', 2, '1200')])

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('取引先なし')).toBeInTheDocument()
  })

  it('精算バッチが付いた行は、取引先の位置にバッチの名前を出す(付いていなければ「精算バッチなし」)', () => {
    const batched: JournalEditorLine = {
      key: 1,
      line: { accountId: 3, side: 'debit', amountInput: '500', projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: 1 },
    }
    const unbatched: JournalEditorLine = {
      key: 3,
      line: { accountId: 3, side: 'credit', amountInput: '500', projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null },
    }
    renderDisplayOnly([batched, unbatched])

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('6月の割勘')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '貸方' })).getByText('精算バッチなし')).toBeInTheDocument()
  })
})
