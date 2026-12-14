// @vitest-environment jsdom
/**
 * 仕訳の詳細パネル(JournalEntryEditor)のコンポーネントテスト(計画Issue #152)。
 * 借方・貸方の2列、列ごとの合計、貸借一致/差額の表示、行の追加・削除、
 * 科目の区分に応じた取引先・精算バッチ・世帯メンバー欄の出し分け、
 * 提案用の「金額・摘要・コメントだけ編集できる」モード(計画Issue #164で、行の2段目の取引先・プロジェクト・
 * 世帯メンバーを読み取り専用で表示し、行の追加・削除ボタンを無効で表示するようにした)を検証する。計画Issue #169で、起票者を選べるようにし、
 * 明細行の世帯メンバーは常に1人を選ぶ(既定値は起票者、科目に既定メンバーがあれば固定)ことも検証する。
 * 計画Issue #383で、自動調整仕訳の詳細に使う表示専用モード(displayOnly)を足した: 取引日・摘要・起票者を文字で出し、入力欄・行の操作を出さず、
 * コメントは入っているときだけ出す。
 * 外部依存なし(マスタは props で渡す。科目の選択ツリーは開閉せず、トリガーの表示だけを見る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../../domain/account/Account'
import { chooseMember, expectMember, expectMembers, findMemberButton, findMemberButtons, listMemberOptions, listMemberOptionsOf } from '../master/memberSelectTestHelpers'
import { expectBatch, findBatchButton, queryBatchButton } from '../master/batchSelectTestHelpers'
import { JournalEntryEditor, type JournalEditorLine, type JournalEditorMaster, type JournalEditorValue } from './JournalEntryEditor'

afterEach(cleanup)

function account(id: number, name: string, category: Account['category'], extra: Partial<Account> = {}): Account {
  return {
    id,
    category,
    name,
    isReconcilable: category === 'expense' ? null : true,
    hasExternalStatement: category === 'expense' ? null : true,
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
    account(3, '立替金', 'asset', { isReconcilable: false, isSystemManaged: true }),
    account(4, '夫の口座', 'asset', { householdMemberId: 1 }),
    account(5, '未収金', 'asset', { isReconcilable: false }),
  ],
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [
    { id: 1, name: '夫', isGroup: false, isActive: true, createdAt: '', updatedAt: '' },
    { id: 2, name: '妻', isGroup: false, isActive: true, createdAt: '', updatedAt: '' },
  ],
  batches: [{ id: 7, name: '旅行', type: 'expense_splitting', householdMemberId: 1, otherHouseholdMemberId: 2, counterpartyId: null, isActive: true, settlementBatchGroupId: null, sortOrder: 0, createdAt: '', updatedAt: '' }],
}

function value(lines: JournalEditorValue['lines']): JournalEditorValue {
  return { entryDate: '2026-10-05', memo: 'ランチ', comment: '', householdMemberId: 1, lines }
}

const debit = (key: number, accountId: number | null, amount: string): JournalEditorLine => ({
  key,
  line: { accountId, side: 'debit' as const, amountInput: amount, projectId: null, householdMemberId: 1, counterpartyId: null },
})
const credit = (key: number, accountId: number | null, amount: string): JournalEditorLine => ({
  key,
  line: { accountId, side: 'credit' as const, amountInput: amount, projectId: null, householdMemberId: 1, counterpartyId: null },
})

function Harness({
  initial,
  readOnlyLines,
  lockEntryDate,
  template,
}: {
  initial: JournalEditorValue
  readOnlyLines?: boolean
  lockEntryDate?: boolean
  /** 仕訳テンプレートの編集として使う(計画Issue #201) */
  template?: boolean
}) {
  const [v, setV] = useState(initial)
  return (
    <JournalEntryEditor
      value={v}
      onChange={setV}
      master={master}
      readOnlyLines={readOnlyLines}
      lockEntryDate={lockEntryDate}
      hideEntryDate={template}
      hideComment={template}
      allowBlankAmounts={template}
      bookkeeperNoneLabel={template ? '起票時に選ぶ' : undefined}
      memberNoneLabel={template ? '起票者と同じ' : undefined}
    />
  )
}

describe('JournalEntryEditor', () => {
  it('借方と貸方を2列で表示し、列ごとの合計を出す', () => {
    render(<Harness initial={value([debit(1, 1, '1200'), credit(2, 2, '1200')])} />)
    const debitColumn = screen.getByRole('group', { name: '借方' })
    const creditColumn = screen.getByRole('group', { name: '貸方' })
    expect(within(debitColumn).getByText('￥1,200')).toBeInTheDocument()
    expect(within(creditColumn).getByText('￥1,200')).toBeInTheDocument()
  })

  it('貸借が一致していれば「貸借一致」を表示する', () => {
    render(<Harness initial={value([debit(1, 1, '1200'), credit(2, 2, '1200')])} />)
    expect(screen.getByText('貸借一致')).toBeInTheDocument()
  })

  it('貸借が一致していなければ差額を表示する', () => {
    render(<Harness initial={value([debit(1, 1, '1500'), credit(2, 2, '1000')])} />)
    expect(screen.getByText('差額 ￥500')).toBeInTheDocument()
  })

  it('金額を編集すると合計と差額が更新される', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    fireEvent.change(screen.getByLabelText('食費の金額'), { target: { value: '1800' } })
    expect(screen.getByText('差額 ￥800')).toBeInTheDocument()
  })

  it('「借方の行を追加」で借方に空の行が増える', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    fireEvent.click(screen.getByRole('button', { name: '+ 借方の行を追加' }))
    expect(within(screen.getByRole('group', { name: '借方' })).getAllByRole('button', { name: /^科目/ }).length).toBe(2)
  })

  it('その側の最後の1行は、選んで削除しようとしても消えない(計画Issue #397)', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    fireEvent.click(screen.getByRole('button', { name: '食費の行を選択' }))
    fireEvent.click(screen.getByRole('button', { name: /^削除/ }))
    expect(screen.getByLabelText('食費の金額')).toBeInTheDocument()
  })

  it('2行以上あれば、行を選んで削除できる(計画Issue #397)', () => {
    render(<Harness initial={value([debit(1, 1, '600'), debit(3, 1, '400'), credit(2, 2, '1000')])} />)
    fireEvent.click(screen.getAllByRole('button', { name: '食費の行を選択' })[0])
    fireEvent.click(screen.getByRole('button', { name: /^削除/ }))
    expect(screen.getAllByLabelText('食費の金額')).toHaveLength(1)
  })

  it('取引先欄は全行に同じ位置に出し、費用・収益の行だけ選べる(それ以外は無効表示。計画Issue #321 B)', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    const fields = screen.getAllByRole('button', { name: /^取引先/ })
    expect(fields).toHaveLength(2)
    expect(fields.filter((f) => !(f as HTMLButtonElement).disabled)).toHaveLength(1)
  })

  it('割勘の一時勘定(システム管理の立替金・未払金)の行にだけ精算バッチ欄を出す', () => {
    render(<Harness initial={value([debit(1, 3, '1000'), credit(2, 2, '1000')])} />)
    expect(findBatchButton('精算バッチ')).toBeInTheDocument()
  })

  it('利用者が作った一時勘定(未収金など)の行には精算バッチ欄を出さない', () => {
    render(<Harness initial={value([debit(1, 5, '1000'), credit(2, 2, '1000')])} />)
    expect(queryBatchButton('精算バッチ')).toBeNull()
  })

  it('精算バッチのタグを保持したまま表示する', () => {
    const lines = [debit(1, 3, '1000'), credit(2, 2, '1000')]
    lines[0].line = { ...lines[0].line, settlementBatchId: 7 }
    render(<Harness initial={value(lines)} />)
    expectBatch('精算バッチ', '旅行')
  })

  it('科目に既定の世帯メンバーがあれば、他の行と同じ位置の無効表示の欄にメンバー名を出して選ばせない(注記は付けない。計画Issue #321 B)', () => {
    render(<Harness initial={value([debit(1, 4, '1000'), credit(2, 2, '1000')])} />)
    const locked = within(screen.getByRole('group', { name: '借方' })).getByRole('button', { name: /^世帯メンバー/ })
    expect(locked).toBeDisabled()
    expect(locked).toHaveTextContent('夫')
    expect(screen.queryByText(/科目の既定/)).not.toBeInTheDocument()
  })

  it('起票者をセレクトで選べ、有効なメンバーが並ぶ(計画Issue #169)', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    expectMember('起票者', '夫')
    expect(listMemberOptions('起票者')).toEqual(['夫', '妻'])
  })

  it('明細行の世帯メンバー欄に「メンバーなし」の選択肢は無い', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)
    const memberButtons = findMemberButtons('世帯メンバー')
    expect(memberButtons.length).toBeGreaterThan(0)
    for (const button of memberButtons) {
      expect(listMemberOptionsOf(button)).not.toContain('メンバーなし')
    }
  })

  it('起票者を変えると、旧起票者のままで科目に既定メンバーがない行だけが追従する', () => {
    // 食費(夫のまま)→追従、夫の口座(科目の既定が夫)→固定、食費(妻に手で変更)→そのまま
    const manual = debit(3, 1, '500')
    manual.line = { ...manual.line, householdMemberId: 2 }
    const onChange = vi.fn()
    render(
      <JournalEntryEditor
        value={value([debit(1, 1, '1000'), credit(2, 4, '1500'), manual])}
        onChange={onChange}
        master={master}
      />,
    )

    chooseMember('起票者', '妻')

    const next = onChange.mock.calls[0][0] as JournalEditorValue
    expect(next.householdMemberId).toBe(2)
    expect(next.lines.map((l) => l.line.householdMemberId)).toEqual([2, 1, 2])
  })

  it('行を追加すると、その行の世帯メンバーは起票者になる', () => {
    const onChange = vi.fn()
    render(<JournalEntryEditor value={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} onChange={onChange} master={master} />)

    fireEvent.click(screen.getByRole('button', { name: '+ 借方の行を追加' }))

    const next = onChange.mock.calls[0][0] as JournalEditorValue
    expect(next.lines[next.lines.length - 1].line.householdMemberId).toBe(1)
  })

  it('提案(lockEntryDate)では起票者と取引日を変えられない', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} lockEntryDate />)
    expect(findMemberButton('起票者')).toBeDisabled()
    expect(screen.getByLabelText('取引日')).toBeDisabled()
  })

  it('摘要・コメントを編集すると onChange に反映される', () => {
    const onChange = vi.fn()
    render(<JournalEntryEditor value={value([debit(1, 1, '1'), credit(2, 2, '1')])} onChange={onChange} master={master} />)
    fireEvent.change(screen.getByLabelText('コメント(任意)'), { target: { value: 'メモ' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ comment: 'メモ' }))
  })

  it('readOnlyLines では行の追加ボタンが無効で、行の選択・削除はできず、金額・摘要・コメントだけ編集できる', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} readOnlyLines />)
    expect(screen.getByRole('button', { name: '+ 借方の行を追加' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '+ 貸方の行を追加' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /の行を選択/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('食費の金額')).not.toBeDisabled()
    expect(screen.getByLabelText('取引日')).not.toBeDisabled()
    expect(screen.getByLabelText('摘要(任意)')).not.toBeDisabled()
    expect(screen.getByLabelText('コメント(任意)')).not.toBeDisabled()
  })

  it('readOnlyLines では摘要を編集すると onChange に反映される(確認パネルで摘要を直して確定できる)', () => {
    const onChange = vi.fn()
    render(
      <JournalEntryEditor
        value={value([debit(1, 1, '1000'), credit(2, 2, '1000')])}
        onChange={onChange}
        master={master}
        readOnlyLines
      />,
    )

    fireEvent.change(screen.getByLabelText('摘要(任意)'), { target: { value: '家賃 10月分' } })

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ memo: '家賃 10月分' }))
  })

  it('readOnlyLines でも各行の2段目(取引先・プロジェクト・世帯メンバー)を、読み取り専用で表示する', () => {
    render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} readOnlyLines />)

    const debitColumn = within(screen.getByRole('group', { name: '借方' }))
    const creditColumn = within(screen.getByRole('group', { name: '貸方' }))
    expect(debitColumn.getByRole('button', { name: /^取引先/ })).toBeDisabled()
    expect(debitColumn.getByRole('button', { name: /^プロジェクト/ })).toBeDisabled()
    expect(findMemberButton('世帯メンバー', debitColumn)).toBeDisabled()
    expect(creditColumn.getByRole('button', { name: /^プロジェクト/ })).toBeDisabled()
    // 費用・収益ではない科目の行の取引先は、同じ位置に出して押せない無効表示にする(計画Issue #321 B)
    expect(creditColumn.getByRole('button', { name: /^取引先/ })).toBeDisabled()
  })

  describe('仕訳テンプレートの編集として使う(hideEntryDate・hideComment・allowBlankAmounts・bookkeeperNoneLabel、計画Issue #201)', () => {
    it('指定しない通常の使い方では、取引日・コメントが出て、起票者に「未選択」の項目は出ない', () => {
      render(<Harness initial={value([debit(1, 1, '1000'), credit(2, 2, '1000')])} />)

      expect(screen.getByLabelText('取引日')).toBeInTheDocument()
      expect(screen.getByLabelText('コメント(任意)')).toBeInTheDocument()
      expect(listMemberOptions('起票者')).not.toContain('起票時に選ぶ')
    })

    it('取引日とコメントを隠し、摘要・起票者と借方・貸方の行は仕訳の入力欄と同じ部品で出る', () => {
      render(<Harness template initial={value([debit(1, 1, ''), credit(2, 2, '')])} />)

      expect(screen.queryByLabelText('取引日')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('コメント(任意)')).not.toBeInTheDocument()
      expect(screen.getByLabelText('摘要(任意)')).toHaveValue('ランチ')
      expect(screen.getByRole('group', { name: '借方' })).toBeInTheDocument()
      expect(screen.getByRole('group', { name: '貸方' })).toBeInTheDocument()
    })

    it('起票者に指定した名前の項目が常に出て、選ぶと起票者を決めない(null)状態に戻せる', () => {
      render(<Harness template initial={value([debit(1, 1, ''), credit(2, 2, '')])} />)

      expect(listMemberOptions('起票者')).toContain('起票時に選ぶ')
      chooseMember('起票者', '起票時に選ぶ')

      expectMember('起票者', '起票時に選ぶ')
    })

    it('金額が空欄の行を許し、空欄の案内を出す', () => {
      render(<Harness template initial={value([debit(1, 1, ''), credit(2, 2, '')])} />)

      expect(screen.getByRole('status')).toHaveTextContent('金額が空欄の行は、起票時に入力します')
    })

    it('起票者を変えると、手で変えていない行の世帯メンバーが追従する(仕訳の入力欄と同じ動き)', () => {
      render(<Harness template initial={value([debit(1, 1, ''), credit(2, 2, '')])} />)

      chooseMember('起票者', '妻')

      expectMembers('世帯メンバー', ['妻', '妻'])
    })

    it('memberNoneLabelを渡すと、行の世帯メンバーの選択肢にその名前の「決めない」項目が出る(起票者を決めないテンプレートの行)', () => {
      render(<Harness template initial={{ ...value([debit(1, 1, ''), credit(2, 2, '')]), householdMemberId: null, lines: [
        { key: 1, line: { accountId: 1, side: 'debit', amountInput: '', projectId: null, householdMemberId: null, counterpartyId: null } },
        { key: 2, line: { accountId: 2, side: 'credit', amountInput: '', projectId: null, householdMemberId: null, counterpartyId: null } },
      ] }} />)

      expectMembers('世帯メンバー', ['起票者と同じ', '起票者と同じ'])
      expect(listMemberOptionsOf(findMemberButtons('世帯メンバー')[0])).toContain('起票者と同じ')
    })
  })
})

describe('JournalEntryEditor: 表示専用(displayOnly、計画Issue #383)', () => {
  const renderDisplayOnly = (v: JournalEditorValue) =>
    render(<JournalEntryEditor value={v} onChange={vi.fn()} master={master} displayOnly />)

  it('取引日・摘要・起票者を文字で出し、入力欄・選択欄・行の操作ボタンを出さない', () => {
    renderDisplayOnly(value([debit(1, 1, '1200'), credit(2, 2, '1200')]))

    expect(screen.getByText('2026/10/05')).toBeInTheDocument()
    expect(screen.getByText('ランチ')).toBeInTheDocument()
    expect(screen.getByText('夫', { selector: '.journal-editor__static-value' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('取引日・摘要・起票者・コメントは、見出し(dt)と値(dd)の組で出し、支援技術から対応が読み取れる', () => {
    renderDisplayOnly({ ...value([debit(1, 1, '1200'), credit(2, 2, '1200')]), comment: '補足です' })

    for (const [label, text] of [
      ['取引日', '2026/10/05'],
      ['摘要', 'ランチ'],
      ['起票者', '夫'],
      ['コメント', '補足です'],
    ] as const) {
      const term = screen.getByText(label, { selector: 'dt' })
      expect(term.nextElementSibling).toHaveTextContent(text)
      expect(term.nextElementSibling?.tagName).toBe('DD')
      expect(term.closest('dl')).not.toBeNull()
    }
  })

  it('借方・貸方の表と「貸借一致」は通常の詳細と同じ部品で出す', () => {
    renderDisplayOnly(value([debit(1, 1, '1200'), credit(2, 2, '1200')]))

    expect(within(screen.getByRole('group', { name: '借方' })).getByText('食費')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '貸方' })).getByText('楽天カード')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('貸借一致')
  })

  it('コメントが空なら出さず、入っているときだけ出す', () => {
    const { unmount } = renderDisplayOnly(value([debit(1, 1, '1200'), credit(2, 2, '1200')]))
    expect(screen.queryByText('コメント')).toBeNull()
    unmount()

    renderDisplayOnly({ ...value([debit(1, 1, '1200'), credit(2, 2, '1200')]), comment: '補足です' })
    expect(screen.getByText('補足です')).toBeInTheDocument()
  })
})
