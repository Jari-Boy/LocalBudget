// @vitest-environment jsdom
/**
 * 関連仕訳(RelatedEntriesSection)の一括操作(計画Issue #371)のコンポーネントテスト。
 * 各グループの表の行をチェックし、チェックした行のどれかの行末「⋯」を押すと、チェックした全件が「別のグループへ移動」
 * 「関連から外す」の対象になる(メニュー上部に「選択した N件が対象」と出る)。チェックしていない行の「⋯」は、その1行だけが対象。
 * 見出しのチェックでグループ内の全選択・全解除ができ、選択はグループごとに独立し、操作が済むと選択は自動で解除される。
 * 外部依存なし(グループは props で渡し、操作は props のコールバックで受ける)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { RelatedEntryGroup } from '../../domain/journal-link-group/groupRelatedEntriesByLinkGroup'
import { RelatedEntriesSection, type RelatedEntriesSectionProps } from './RelatedEntriesSection'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function entry(id: number, memo: string): JournalEntry {
  return {
    id,
    entryDate: '2026-10-05',
    memo,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    createdAt: '',
    updatedAt: '',
    lines: [
      { id: id * 10, accountId: 1, side: 'debit', amount: 1000 },
      { id: id * 10 + 1, accountId: 2, side: 'credit', amount: 1000 },
    ],
  } as JournalEntry
}

const makeGroups = (): RelatedEntryGroup[] => [
  { groupId: 7, name: '旅行', entries: [entry(1, '宿泊'), entry(2, '交通費'), entry(3, '食事')] },
  { groupId: 8, name: '買い物', entries: [entry(4, '日用品'), entry(5, '衣類')] },
]

function renderSection(overrides: Partial<RelatedEntriesSectionProps> = {}) {
  const props: RelatedEntriesSectionProps = {
    groups: makeGroups(),
    findCandidates: () => [],
    filterOptions: { accountCategories: [], counterpartyCategories: [], projectCategories: [], members: [], batches: [], sourceTypes: [] },
    onOpenEntry: vi.fn(),
    onRename: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    onAdd: vi.fn().mockResolvedValue(true),
    onAddToNewGroup: vi.fn().mockResolvedValue(30),
    memberNameOf: () => '太郎',
    accountNameOf: () => '科目',
    ...overrides,
  }
  render(
    <I18nextProvider i18n={i18n}>
      <RelatedEntriesSection {...props} />
    </I18nextProvider>,
  )
  return props
}

const rowBox = (memo: string) => screen.getByRole('checkbox', { name: `2026-10-05 ${memo}を選択` }) as HTMLInputElement
const menuButton = (memo: string) => screen.getByRole('button', { name: `2026-10-05 ${memo}のグループ操作` })
const allBox = (groupName: string) => screen.getByRole('checkbox', { name: `${groupName}の仕訳をすべて選択` }) as HTMLInputElement

describe('RelatedEntriesSection の一括操作', () => {
  it('各行にチェックボックスがあり、各グループの見出しに全選択のチェックボックスがある', () => {
    renderSection()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2 + 5)
    expect(allBox('旅行')).toBeInTheDocument()
    expect(allBox('買い物')).toBeInTheDocument()
  })

  it('チェックした行のどれかの「⋯」を押すと、チェックした全件が対象で、メニュー上部に件数が出る', () => {
    renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('食事'))
    fireEvent.click(menuButton('食事'))

    expect(within(screen.getByRole('menu')).getByText('選択した2件が対象')).toBeInTheDocument()
  })

  it('チェックしていない行の「⋯」を押すと、その1行だけが対象で、件数は出ない', () => {
    const props = renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(menuButton('交通費'))

    expect(screen.queryByText(/選択した.*件が対象/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '関連から外す' }))
    expect(props.onRemove).toHaveBeenCalledWith(7, [2])
  })

  it('チェックした全件をまとめて「関連から外す」と、グループidと仕訳idの配列で onRemove が呼ばれ、選択が解除される', () => {
    const props = renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('食事'))
    fireEvent.click(menuButton('宿泊'))
    fireEvent.click(screen.getByRole('menuitem', { name: '関連から外す' }))

    expect(props.onRemove).toHaveBeenCalledWith(7, expect.arrayContaining([1, 3]))
    expect((props.onRemove as ReturnType<typeof vi.fn>).mock.calls[0][1]).toHaveLength(2)
    expect(rowBox('宿泊').checked).toBe(false)
    expect(rowBox('食事').checked).toBe(false)
  })

  it('チェックした全件をまとめて既存の別グループへ移すと、移動元・移動先・仕訳idの配列で onMove が呼ばれる', () => {
    const props = renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('交通費'))
    fireEvent.click(menuButton('交通費'))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '買い物' }))

    expect(props.onMove).toHaveBeenCalledTimes(1)
    const [source, target, ids] = (props.onMove as ReturnType<typeof vi.fn>).mock.calls[0]
    expect([source, target]).toEqual([7, 8])
    expect([...ids].sort()).toEqual([1, 2])
    expect(rowBox('宿泊').checked).toBe(false)
  })

  it('チェックした全件を新しいグループへ移すときは、移動先 null で1回だけ onMove が呼ばれる', () => {
    const props = renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('食事'))
    fireEvent.click(menuButton('食事'))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '＋ 新しいグループを作って移動' }))

    expect(props.onMove).toHaveBeenCalledTimes(1)
    expect((props.onMove as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBeNull()
  })

  it('選択はグループごとに独立し、あるグループのチェックは他のグループの選択や対象に影響しない', () => {
    const props = renderSection()
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('日用品'))
    expect(rowBox('衣類').checked).toBe(false)

    fireEvent.click(menuButton('日用品'))
    expect(within(screen.getByRole('menu')).getByText('選択した1件が対象')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '関連から外す' }))
    expect(props.onRemove).toHaveBeenCalledWith(8, [4])
    // 他のグループのチェックは残る
    expect(rowBox('宿泊').checked).toBe(true)
  })

  it('見出しのチェックで、そのグループだけ全選択・全解除できる', () => {
    renderSection()
    fireEvent.click(allBox('旅行'))
    expect(['宿泊', '交通費', '食事'].map((m) => rowBox(m).checked)).toEqual([true, true, true])
    expect(['日用品', '衣類'].map((m) => rowBox(m).checked)).toEqual([false, false])
    fireEvent.click(allBox('旅行'))
    expect(['宿泊', '交通費', '食事'].map((m) => rowBox(m).checked)).toEqual([false, false, false])
  })

  it('一部だけチェックしたとき、見出しのチェックは中間表示になる', () => {
    renderSection()
    fireEvent.click(rowBox('宿泊'))
    expect(allBox('旅行').indeterminate).toBe(true)
    expect(allBox('買い物').indeterminate).toBe(false)
  })

  it('チェックした行の「⋯」は、一括操作できると分かる見た目になる', () => {
    renderSection()
    expect(menuButton('宿泊')).not.toHaveClass('group-action-menu__button--selected')
    fireEvent.click(rowBox('宿泊'))
    expect(menuButton('宿泊')).toHaveClass('group-action-menu__button--selected')
  })

  it('グループの中身が変わって、チェックしていた仕訳がグループから無くなったら、その選択は捨てる', () => {
    const groups = makeGroups()
    const { rerender } = renderWithRerender(groups)
    fireEvent.click(rowBox('宿泊'))
    fireEvent.click(rowBox('食事'))

    rerender([{ ...groups[0], entries: [groups[0].entries[1], groups[0].entries[2]] }, groups[1]])

    // 食事は残っているのでチェックのまま、宿泊は無くなっている。「⋯」の件数は残った1件
    expect(rowBox('食事').checked).toBe(true)
    fireEvent.click(menuButton('食事'))
    expect(within(screen.getByRole('menu')).getByText('選択した1件が対象')).toBeInTheDocument()
  })
})

function renderWithRerender(initial: RelatedEntryGroup[]) {
  const base: RelatedEntriesSectionProps = {
    groups: initial,
    findCandidates: () => [],
    filterOptions: { accountCategories: [], counterpartyCategories: [], projectCategories: [], members: [], batches: [], sourceTypes: [] },
    onOpenEntry: vi.fn(),
    onRename: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    onAdd: vi.fn().mockResolvedValue(true),
    onAddToNewGroup: vi.fn().mockResolvedValue(30),
    memberNameOf: () => '太郎',
    accountNameOf: () => '科目',
  }
  const ui = (groups: RelatedEntryGroup[]) => (
    <I18nextProvider i18n={i18n}>
      <RelatedEntriesSection {...base} groups={groups} />
    </I18nextProvider>
  )
  const utils = render(ui(initial))
  return { rerender: (groups: RelatedEntryGroup[]) => utils.rerender(ui(groups)) }
}
