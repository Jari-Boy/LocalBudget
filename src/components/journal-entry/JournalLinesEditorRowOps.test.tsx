// @vitest-environment jsdom
/**
 * 行編集の共通部品(JournalLinesEditor)の行操作(計画Issue #397)のコンポーネントテスト。左端のハンドルで行を選び、選択中に
 * Ctrl+C / Ctrl+V(上書き)/ Ctrl+Shift+V(下に挿入)/ Delete で行を操作し、Ctrl+Z / Ctrl+Y(と画面のボタン)で行の編集を戻す・やり直すことを検証する:
 * (1)ハンドルで選択・解除でき、選択中だけ操作の帯が出る、(2)Delete は選択中の行だけを消し、入力欄にフォーカスがあるときは消さない、
 * (3)借方・貸方の最低1行と固定行は消えない、(4)コピーした行を、借方・貸方どちらからでも、選択した行へ上書きでき、下に挿入もできる、
 * (5)元に戻す・やり直すは、行の追加・削除・貼り付け・科目の変更に効き、金額の連続入力は1操作にまとまる、入力欄では行の履歴を奪わない、
 * (6)読み取り専用(readOnlyLines)・表示専用(displayOnly)ではハンドルを出さない、(7)親が行を外から置き換えたら履歴を捨てる、
 * (8)行の右端の削除アイコンは出さない。外部依存なし(マスタは props で渡す)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { Account } from '../../domain/account/Account'
import type { JournalEditorLine, JournalEditorMaster } from './JournalEntryEditor'
import { JournalLinesEditor } from './JournalLinesEditor'
import { clearCopiedRows } from './useJournalRowOps'

afterEach(() => {
  cleanup()
  clearCopiedRows()
})

function account(id: number, name: string, category: Account['category']): Account {
  return {
    id,
    category,
    name,
    isReconcilable: false,
    hasExternalStatement: false,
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

const master: JournalEditorMaster = {
  accounts: [account(1, '食費', 'expense'), account(2, '交通費', 'expense'), account(3, '現金', 'asset'), account(4, '預金', 'asset')],
  accountCategories: [],
  counterpartyCategories: [],
  projectCategories: [],
  members: [{ id: 1, name: '夫', isGroup: false, isActive: true, createdAt: '', updatedAt: '' }],
  batches: [],
}

const line = (key: number, side: 'debit' | 'credit', accountId: number, amount: string): JournalEditorLine => ({
  key,
  line: { accountId, side, amountInput: amount, projectId: null, householdMemberId: 1, counterpartyId: null },
})

/** 初期の行: 借方=食費1,000・交通費500、貸方=現金1,500 */
const initial = () => [line(1, 'debit', 1, '1000'), line(2, 'debit', 2, '500'), line(3, 'credit', 3, '1500')]

function Harness(props: { initial: JournalEditorLine[]; readOnlyLines?: boolean; displayOnly?: boolean; lockedLineKeys?: readonly number[] }) {
  const [lines, setLines] = useState(props.initial)
  return (
    <>
      <button type="button" onClick={() => setLines([line(1, 'debit', 1, '1'), line(2, 'credit', 3, '1')])}>
        外から置き換え
      </button>
      <JournalLinesEditor
        lines={lines}
        onChange={setLines}
        master={master}
        bookkeeperId={1}
        readOnlyLines={props.readOnlyLines}
        displayOnly={props.displayOnly}
        lockedLineKeys={props.lockedLineKeys}
      />
    </>
  )
}

const handle = (accountName: string) => screen.getByRole('button', { name: `${accountName}の行を選択` })
const amount = (accountName: string) => screen.getByLabelText(`${accountName}の金額`) as HTMLInputElement
const column = (name: '借方' | '貸方') => within(screen.getByRole('group', { name }))
const amountsIn = (name: '借方' | '貸方') => column(name).getAllByLabelText(/の金額|^金額$/).map((e) => (e as HTMLInputElement).value)
const undoButton = () => screen.getByRole('button', { name: '元に戻す' })
const redoButton = () => screen.getByRole('button', { name: 'やり直す' })

describe('行の選択', () => {
  it('左端のハンドルを押すと行を選び(aria-pressed)、選択中だけ操作の帯に「N行を選択中」が出る。もう一度押すと解除する', () => {
    render(<Harness initial={initial()} />)
    expect(screen.queryByText(/行を選択中/)).not.toBeInTheDocument()

    fireEvent.click(handle('食費'))
    expect(handle('食費')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1行を選択中')).toBeInTheDocument()

    fireEvent.click(handle('食費'))
    expect(handle('食費')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText(/行を選択中/)).not.toBeInTheDocument()
  })

  it('Ctrl+クリックで選択に足し、Shift+クリックで同じ側の列を範囲で選ぶ。Escで解除する', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.click(handle('現金'), { ctrlKey: true })
    expect(screen.getByText('2行を選択中')).toBeInTheDocument()

    fireEvent.keyDown(handle('現金'), { key: 'Escape' })
    expect(screen.queryByText(/行を選択中/)).not.toBeInTheDocument()

    fireEvent.click(handle('食費'))
    fireEvent.click(handle('交通費'), { shiftKey: true })
    expect(screen.getByText('2行を選択中')).toBeInTheDocument()
  })

  it('ハンドルにマウスを置くと「クリックで行を選択」と案内する', () => {
    render(<Harness initial={initial()} />)
    expect(handle('食費')).toHaveAttribute('title', 'クリックで行を選択')
  })

  it('readOnlyLines・displayOnly のときは、ハンドルを出さない', () => {
    const { unmount } = render(<Harness initial={initial()} readOnlyLines />)
    expect(screen.queryByRole('button', { name: /の行を選択/ })).not.toBeInTheDocument()
    unmount()
    render(<Harness initial={initial()} displayOnly />)
    expect(screen.queryByRole('button', { name: /の行を選択/ })).not.toBeInTheDocument()
  })

  it('行の右端の削除アイコンは出さない', () => {
    render(<Harness initial={initial()} />)
    expect(screen.queryByRole('button', { name: /の行を削除/ })).not.toBeInTheDocument()
  })
})

describe('Delete(行の削除)', () => {
  it('行を選んでいるときの Delete で、その行を消す', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    expect(amountsIn('借方')).toEqual(['500'])
  })

  it('帯の「削除」ボタンでも消せる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.click(screen.getByRole('button', { name: /^削除/ }))
    expect(amountsIn('借方')).toEqual(['500'])
  })

  it('入力欄にフォーカスがあるときの Delete は、行を消さない(文字の削除はブラウザに任せる)', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(amount('食費'), { key: 'Delete' })
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })

  it('借方・貸方の最後の1行は消さず、理由を知らせる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('現金'))
    fireEvent.keyDown(handle('現金'), { key: 'Delete' })
    expect(amountsIn('貸方')).toEqual(['1,500'])
    expect(screen.getByRole('alert')).toHaveTextContent('借方・貸方には最低1行が必要です')
  })

  it('固定行(lockedLineKeys)は消さない', () => {
    render(<Harness initial={initial()} lockedLineKeys={[1]} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })

  it('行を選んでいないときの Delete は、何もしない', () => {
    render(<Harness initial={initial()} />)
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })
})

describe('Ctrl+C / Ctrl+V / Ctrl+Shift+V(コピーと貼り付け)', () => {
  it('貸方の行をコピーして、借方の行へ上書きできる(貼り付け先の側のまま)', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('現金'))
    fireEvent.keyDown(handle('現金'), { key: 'c', ctrlKey: true })

    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'v', ctrlKey: true })

    expect(amountsIn('借方')).toEqual(['1,500', '500'])
    expect(amountsIn('貸方')).toEqual(['1,500'])
    // 科目も貼られる(借方の1行目は、現金になる)
    expect(within(screen.getByRole('group', { name: '借方' })).getAllByLabelText(/の金額/)[0]).toHaveAttribute('aria-label', '現金の金額')
  })

  it('Ctrl+Shift+V は上書きせず、最後の選択行の下に同じ側の行として挿入する', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('現金'))
    fireEvent.keyDown(handle('現金'), { key: 'c', ctrlKey: true })

    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'v', ctrlKey: true, shiftKey: true })

    expect(amountsIn('借方')).toEqual(['1,000', '1,500', '500'])
  })

  it('帯の「上書き貼り付け」「下に挿入」ボタンでも貼り付けられる。コピーが空のあいだは押せない', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    expect(screen.getByRole('button', { name: /^上書き貼り付け/ })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: /^コピー/ }))
    fireEvent.click(handle('現金'))
    fireEvent.click(screen.getByRole('button', { name: /^下に挿入/ }))
    expect(amountsIn('貸方')).toEqual(['1,500', '1,000'])
  })

  it('入力欄にフォーカスがあるときの Ctrl+V は、行の貼り付けをしない', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('現金'))
    fireEvent.keyDown(handle('現金'), { key: 'c', ctrlKey: true })
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(amount('食費'), { key: 'v', ctrlKey: true })
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })
})

describe('元に戻す・やり直す', () => {
  it('行を消したあと、Ctrl+Z で戻り、Ctrl+Y でやり直す(ボタンも同じ)', () => {
    render(<Harness initial={initial()} />)
    expect(undoButton()).toBeDisabled()
    expect(redoButton()).toBeDisabled()

    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    expect(amountsIn('借方')).toEqual(['500'])

    fireEvent.keyDown(undoButton(), { key: 'z', ctrlKey: true })
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
    expect(redoButton()).toBeEnabled()

    fireEvent.keyDown(redoButton(), { key: 'y', ctrlKey: true })
    expect(amountsIn('借方')).toEqual(['500'])

    fireEvent.click(undoButton())
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
    fireEvent.click(redoButton())
    expect(amountsIn('借方')).toEqual(['500'])
  })

  it('Ctrl+Shift+Z でもやり直せる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    fireEvent.keyDown(undoButton(), { key: 'z', ctrlKey: true })
    fireEvent.keyDown(undoButton(), { key: 'z', ctrlKey: true, shiftKey: true })
    expect(amountsIn('借方')).toEqual(['500'])
  })

  it('金額の連続入力は1操作にまとまり、別の欄へ移ると別の操作になる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.change(amount('食費'), { target: { value: '2' } })
    fireEvent.change(amount('食費'), { target: { value: '20' } })
    fireEvent.change(amount('食費'), { target: { value: '200' } })
    fireEvent.blur(amount('食費'))
    fireEvent.change(amount('交通費'), { target: { value: '9' } })

    fireEvent.click(undoButton())
    expect(amountsIn('借方')).toEqual(['200', '500'])
    fireEvent.click(undoButton())
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })

  it('入力欄にフォーカスがあるときの Ctrl+Z は、行の履歴を奪わない(ブラウザの取り消しに任せる)', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    fireEvent.keyDown(amount('交通費'), { key: 'z', ctrlKey: true })
    expect(amountsIn('借方')).toEqual(['500'])
  })

  it('行の追加・貼り付けも戻せる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(screen.getByRole('button', { name: '+ 借方の行を追加' }))
    expect(amountsIn('借方')).toHaveLength(3)
    fireEvent.click(undoButton())
    expect(amountsIn('借方')).toEqual(['1,000', '500'])
  })

  it('親が行を外から置き換えたときは、履歴を捨てる', () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(handle('食費'))
    fireEvent.keyDown(handle('食費'), { key: 'Delete' })
    expect(undoButton()).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: '外から置き換え' }))
    expect(undoButton()).toBeDisabled()
  })

  it('画面上のボタンの説明は、DBの操作履歴の取消と区別できる', () => {
    render(<Harness initial={initial()} />)
    expect(undoButton()).toHaveAttribute('title', expect.stringContaining('この入力画面の行の編集を戻します'))
  })
})
