// @vitest-environment jsdom
/**
 * 仕訳の絞り込みパネル(JournalFilterPanel)の「起票者」欄(計画Issue #355)のコンポーネントテスト。
 * 出どころと同じ段(仕訳単位の条件)に「起票者」の複数選択欄があり、選ぶと entryMemberIds で通知すること、
 * 世帯メンバー(明細行の軸)の欄とは別の欄であること、借方・貸方に分けても欄が残ること、
 * hide の対象にできることを検証する。外部依存なし(絞り込みの実行自体はドメイン層の責務のため、条件の生成だけを見る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { JournalEntryFilter } from '../../../domain/journal/JournalEntryFilter'
import { JournalFilterPanel, type JournalFilterFieldKey, type JournalFilterOptions } from './JournalFilterPanel'

afterEach(cleanup)

const empty = [{ key: 'flat', name: '', nodes: [] }]
const options: JournalFilterOptions = {
  accountCategories: empty,
  counterpartyCategories: empty,
  projectCategories: empty,
  members: [
    { value: '1', name: '太郎' },
    { value: '2', name: '花子' },
  ],
  batches: [],
  sourceTypes: [],
}

function Harness({
  initial = {},
  hide,
  onFilter,
}: {
  initial?: JournalEntryFilter
  hide?: readonly JournalFilterFieldKey[]
  onFilter?: (f: JournalEntryFilter) => void
}) {
  const [filter, setFilter] = useState<JournalEntryFilter>(initial)
  return (
    <JournalFilterPanel
      filter={filter}
      options={options}
      hide={hide}
      onChange={(next) => {
        setFilter(next)
        onFilter?.(next)
      }}
    />
  )
}

describe('JournalFilterPanel(起票者)', () => {
  it('「起票者」と「世帯メンバー」が別々の欄として並ぶ', () => {
    render(<Harness />)

    expect(screen.getByRole('button', { name: /^起票者:/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^世帯メンバー:/ })).toBeInTheDocument()
  })

  it('起票者を選ぶと entryMemberIds で通知し、世帯メンバーの条件は付けない', () => {
    let latest: JournalEntryFilter = {}
    render(<Harness onFilter={(f) => (latest = f)} />)

    fireEvent.click(screen.getByRole('button', { name: /^起票者:/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '起票者' })).getByRole('button', { name: '花子' }))

    expect(latest).toEqual({ entryMemberIds: [2] })
  })

  it('起票者を複数選べる', () => {
    let latest: JournalEntryFilter = {}
    render(<Harness onFilter={(f) => (latest = f)} />)

    fireEvent.click(screen.getByRole('button', { name: /^起票者:/ }))
    const dialog = screen.getByRole('dialog', { name: '起票者' })
    fireEvent.click(within(dialog).getByRole('button', { name: '太郎' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '花子' }))

    expect(latest.entryMemberIds).toEqual([1, 2])
  })

  it('借方・貸方を分けて検索に切り替えても、起票者の欄と条件は残る', () => {
    render(<Harness initial={{ entryMemberIds: [1] }} />)

    fireEvent.click(screen.getByRole('checkbox', { name: '借方・貸方を分けて検索' }))

    expect(screen.getAllByRole('button', { name: /^起票者:/ })).toHaveLength(1)
  })

  it('hide に member を指定しても、起票者の欄は隠れない', () => {
    render(<Harness hide={['member']} />)

    expect(screen.getByRole('button', { name: /^起票者:/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^世帯メンバー:/ })).not.toBeInTheDocument()
  })

  it('hide に entryMember を指定すると、起票者の欄だけが隠れる', () => {
    render(<Harness hide={['entryMember']} />)

    expect(screen.queryByRole('button', { name: /^起票者:/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^世帯メンバー:/ })).toBeInTheDocument()
  })
})
