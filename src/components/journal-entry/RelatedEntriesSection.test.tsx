// @vitest-environment jsdom
/**
 * 仕訳の詳細の最下部の関連仕訳(RelatedEntriesSection、計画Issue #152)のコンポーネントテスト。
 * グループ単位の表示(各グループは、日付／でどころ／起票者／摘要／コメント／金額の共通の表。計画Issue #364)、既存グループへの追加、
 * 新しいグループを作って追加、行末の「⋯」メニューからの別グループ・新しいグループへの移動と「関連から外す」、
 * グループ名の変更、摘要を押して仕訳を開く動きを検証する。
 * 外部依存なし(グループ・候補・絞り込みの選択肢は props で渡し、操作は props のコールバックで受ける)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { RelatedEntryGroup } from '../../domain/journal-link-group/groupRelatedEntriesByLinkGroup'
import { RelatedEntriesSection, type RelatedEntriesSectionProps } from './RelatedEntriesSection'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function entry(id: number, memo: string, amount: number, overrides: Partial<JournalEntry> = {}): JournalEntry {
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
    ...overrides,
    lines: [
      { id: id * 10, accountId: 1, side: 'debit', amount },
      { id: id * 10 + 1, accountId: 2, side: 'credit', amount },
    ],
  } as JournalEntry
}

const groups: RelatedEntryGroup[] = [
  { groupId: 7, name: '旅行', entries: [entry(2, '宿泊', 12000)] },
  { groupId: 8, name: null, entries: [entry(3, '交通費', 3000)] },
]

function renderSection(overrides: Partial<RelatedEntriesSectionProps> = {}) {
  const props: RelatedEntriesSectionProps = {
    groups,
    findCandidates: () => [entry(9, '候補の仕訳', 500)],
    filterOptions: {
      accountCategories: [],
      counterpartyCategories: [],
      projectCategories: [],
      members: [],
      batches: [],
      sourceTypes: [],
    },
    onOpenEntry: vi.fn(),
    onRename: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    onAdd: vi.fn(),
    onAddToNewGroup: vi.fn(),
    memberNameOf: (id) => (id === 2 ? '花子' : '太郎'),
    ...overrides,
  }
  render(
    <I18nextProvider i18n={i18n}>
      <RelatedEntriesSection {...props} />
    </I18nextProvider>,
  )
  return props
}

describe('RelatedEntriesSection', () => {
  it('「+ 関連付ける仕訳を追加」から候補を選ぶと onAdd が呼ばれ、ポップアップが閉じる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '+ 関連付ける仕訳を追加' }))
    const popup = screen.getByRole('dialog', { name: '関連付ける仕訳を選ぶ' })
    fireEvent.click(within(popup).getByRole('button', { name: /候補の仕訳/ }))

    expect(props.onAdd).toHaveBeenCalledWith(9)
    expect(props.onAddToNewGroup).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '関連付ける仕訳を選ぶ' })).not.toBeInTheDocument()
  })

  it('「+ 新しいグループ」から候補を選ぶと onAddToNewGroup が呼ばれ、既存グループへの追加(onAdd)は呼ばれない', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '+ 新しいグループ' }))
    const popup = screen.getByRole('dialog', { name: '新しいグループに関連付ける仕訳を選ぶ' })
    fireEvent.click(within(popup).getByRole('button', { name: /候補の仕訳/ }))

    expect(props.onAddToNewGroup).toHaveBeenCalledWith(9)
    expect(props.onAdd).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('グループが無い場合でも「+ 新しいグループ」が使える', () => {
    renderSection({ groups: [] })
    expect(screen.getByText('関連付けられた仕訳はありません')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ 新しいグループ' })).toBeInTheDocument()
  })

  it('各グループは「日付・でどころ・起票者・摘要・コメント・金額」の表で、金額は借方合計を出す', () => {
    renderSection({
      groups: [
        {
          groupId: 7,
          name: '旅行',
          entries: [entry(2, '宿泊', 12000, { comment: '2泊', householdMemberId: 2, sourceType: 'expense_splitting' })],
        },
      ],
    })
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['日付', 'でどころ', '起票者', '摘要', 'コメント', '金額', 'グループの操作'])
    const row = within(table).getAllByRole('row')[1]
    expect(within(row).getByText('2026/10/05')).toBeInTheDocument()
    expect(within(row).getByText('割勘')).toBeInTheDocument()
    expect(within(row).getByText('花子')).toBeInTheDocument()
    expect(within(row).getByText('2泊')).toBeInTheDocument()
    expect(within(row).getByText(/12,000/)).toBeInTheDocument()
  })

  it('摘要を押すと、その仕訳を渡して onOpenEntry が呼ばれる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '宿泊' }))

    expect(props.onOpenEntry).toHaveBeenCalledWith(groups[0].entries[0])
  })

  it('行末の「⋯」を押すまでメニューは出ない。押すと「別のグループへ移動」「関連から外す」が出て、Escで閉じる', () => {
    renderSection()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['別のグループへ移動', '関連から外す'])

    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('メニューの外を押すと閉じる', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()

    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('「別のグループへ移動」から別のグループを選ぶと、移動元・移動先のグループidと仕訳idで onMove が呼ばれ、メニューが閉じる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'グループ2' }))

    expect(props.onMove).toHaveBeenCalledWith(7, 8, 2)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('移動先に「新しいグループを作って移動」を選ぶと、移動先を null にして onMove が呼ばれる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 交通費のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '＋ 新しいグループを作って移動' }))

    expect(props.onMove).toHaveBeenCalledWith(8, null, 3)
  })

  it('移動先の候補には自分のグループが含まれない', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['グループ2', '＋ 新しいグループを作って移動'])
  })

  it('「関連から外す」を押すと onRemove がグループidと仕訳idで呼ばれ、メニューが閉じる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '関連から外す' }))

    expect(props.onRemove).toHaveBeenCalledWith(7, 2)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('グループ名を書き換えて離れると onRename が呼ばれ、空にすると null で呼ばれる', () => {
    const props = renderSection()
    const [first, second] = screen.getAllByLabelText('グループ名')
    fireEvent.change(first, { target: { value: '沖縄旅行' } })
    fireEvent.blur(first)
    expect(props.onRename).toHaveBeenCalledWith(7, '沖縄旅行')

    fireEvent.change(second, { target: { value: '   ' } })
    fireEvent.blur(second)
    expect(props.onRename).toHaveBeenCalledTimes(1)

    fireEvent.change(first, { target: { value: '' } })
    fireEvent.blur(first)
    expect(props.onRename).toHaveBeenLastCalledWith(7, null)
  })
})
