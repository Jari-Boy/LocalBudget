// @vitest-environment jsdom
/**
 * 仕訳の行の共通の表(EntryRowsTable)の「選択」オプション(計画Issue #371)のコンポーネントテスト。
 * selection を渡したときだけ、先頭に行ごとのチェックボックスと、見出しの全選択・全解除のチェックボックスが出る。
 * 行のチェックは共通フック(useRangeSelection)で、Shift+クリックの範囲選択・Ctrl/Cmd+クリックの個別切り替えができる。
 * 範囲は画面に見えている並び(並び替え後)の順で決める。選択の状態そのものは呼び出し側が持つ(selectedIds と onChange)。
 * 渡さなければ、これまでと同じ表(分析画面など)のまま変わらないことも確認する。
 * 表示用に整形済みの行(EntryRow)だけを受け取り、DB・Repositoryには依存しない。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../../infrastructure/i18n/i18n'
import { EntryRowsTable, type EntryRow } from './EntryRowsTable'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const row = (id: number): EntryRow => ({
  id,
  date: '2026-07-05',
  sourceType: 'manual',
  financialInstitutionName: null,
  memberName: '太郎',
  memo: `仕訳${id}`,
  comment: null,
  amount: 1000 * id,
  amountText: `¥${1000 * id}`,
})

/** 画面に出る並びは id の大きい順(4,3,2,1) */
const newestFirst = (a: EntryRow, b: EntryRow) => Number(b.id) - Number(a.id)

const rows = [row(1), row(2), row(3), row(4)]

function Harness({ initial = [], withSelection = true }: { initial?: number[]; withSelection?: boolean }) {
  const [selectedIds, setSelectedIds] = useState<(number | string)[]>(initial)
  return (
    <I18nextProvider i18n={i18n}>
      <EntryRowsTable
        rows={rows}
        storageKey="test:entry-rows-selection"
        defaultCompare={newestFirst}
        selection={
          withSelection
            ? {
                selectedIds,
                onChange: setSelectedIds,
                allLabel: 'このグループの仕訳をすべて選択',
                rowLabel: (r) => `${r.memo}を選択`,
              }
            : undefined
        }
      />
    </I18nextProvider>
  )
}

const rowBox = (id: number) => screen.getByRole('checkbox', { name: `仕訳${id}を選択` }) as HTMLInputElement
const allBox = () => screen.getByRole('checkbox', { name: 'このグループの仕訳をすべて選択' }) as HTMLInputElement
const checkedIds = () => [4, 3, 2, 1].filter((id) => rowBox(id).checked)

describe('EntryRowsTable の選択オプション', () => {
  it('selection を渡さなければ、チェックボックスは出ない', () => {
    render(<Harness withSelection={false} />)
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('selection を渡すと、行ごとのチェックボックスと見出しの全選択チェックボックスが出る', () => {
    render(<Harness />)
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    expect(allBox()).toBeInTheDocument()
  })

  it('selectedIds に含まれる行だけチェックが付き、その行は選択中の見た目になる', () => {
    render(<Harness initial={[2, 3]} />)
    expect(checkedIds()).toEqual([3, 2])
    expect(rowBox(3).closest('tr')).toHaveClass('entry-rows-table__row--selected')
    expect(rowBox(4).closest('tr')).not.toHaveClass('entry-rows-table__row--selected')
  })

  it('チェックボックスを押すと、その行の選択が切り替わる', () => {
    render(<Harness />)
    fireEvent.click(rowBox(3))
    expect(checkedIds()).toEqual([3])
    fireEvent.click(rowBox(3))
    expect(checkedIds()).toEqual([])
  })

  it('Shift+クリックで、前に押した行から画面の並びの順で範囲を選ぶ', () => {
    render(<Harness />)
    fireEvent.click(rowBox(4))
    fireEvent.click(rowBox(2), { shiftKey: true })
    expect(checkedIds()).toEqual([4, 3, 2])
  })

  it('Ctrl+クリックで、他の選択を保ったまま個別に切り替える', () => {
    render(<Harness />)
    fireEvent.click(rowBox(4))
    fireEvent.click(rowBox(2), { ctrlKey: true })
    expect(checkedIds()).toEqual([4, 2])
    fireEvent.click(rowBox(4), { ctrlKey: true })
    expect(checkedIds()).toEqual([2])
  })

  it('見出しのチェックを押すと全行を選び、全行が選ばれているときに押すと全解除する', () => {
    render(<Harness />)
    fireEvent.click(allBox())
    expect(checkedIds()).toEqual([4, 3, 2, 1])
    expect(allBox().checked).toBe(true)
    fireEvent.click(allBox())
    expect(checkedIds()).toEqual([])
  })

  it('一部だけ選ばれているとき、見出しのチェックは中間表示で、押すと全選択になる', () => {
    render(<Harness initial={[1]} />)
    expect(allBox().indeterminate).toBe(true)
    expect(allBox().checked).toBe(false)
    fireEvent.click(allBox())
    expect(checkedIds()).toEqual([4, 3, 2, 1])
    expect(allBox().indeterminate).toBe(false)
  })

  it('何も選ばれていないとき、見出しのチェックは空で中間表示にならない', () => {
    render(<Harness />)
    expect(allBox().checked).toBe(false)
    expect(allBox().indeterminate).toBe(false)
  })
})
