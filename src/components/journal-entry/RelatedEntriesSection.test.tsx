// @vitest-environment jsdom
/**
 * 仕訳の詳細の最下部の関連仕訳(RelatedEntriesSection、計画Issue #152)のコンポーネントテスト。
 * グループ単位の表示(各グループは、日付／でどころ／起票者／摘要／コメント／金額の共通の表。計画Issue #364)、既存グループへの追加、
 * 新しいグループを作って追加(追加の候補はModalDialogの中で、絞り込み・チェックでの複数選択・ページ送り・「追加(N件)」での確定。確定しても閉じない。計画Issue #367)、行末の「⋯」メニューからの別グループ・新しいグループへの移動と「関連から外す」、
 * グループ名の変更、摘要を押して仕訳を開く動きを検証する。
 * 外部依存なし(グループ・候補・絞り込みの選択肢は props で渡し、操作は props のコールバックで受ける)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const candidateEntries = [entry(9, '候補の仕訳', 500), entry(10, 'もう一つの候補', 700), entry(11, '三つ目の候補', 900)]

function renderSection(overrides: Partial<RelatedEntriesSectionProps> = {}) {
  const props: RelatedEntriesSectionProps = {
    groups,
    findCandidates: () => candidateEntries,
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
    onAdd: vi.fn().mockResolvedValue(true),
    onAddToNewGroup: vi.fn().mockResolvedValue(30),
    memberNameOf: (id) => (id === 2 ? '花子' : '太郎'),
    accountNameOf: (id) => (id === 1 ? '食費' : '現金'),
    ...overrides,
  }
  render(
    <I18nextProvider i18n={i18n}>
      <RelatedEntriesSection {...props} />
    </I18nextProvider>,
  )
  return props
}

const JOIN_TITLE = '関連付ける仕訳を選ぶ'
const NEW_TITLE = '新しいグループに関連付ける仕訳を選ぶ'
const openJoin = () => {
  fireEvent.click(screen.getByRole('button', { name: '+ 関連付ける仕訳を追加' }))
  return screen.getByRole('dialog', { name: JOIN_TITLE })
}
const openNew = () => {
  fireEvent.click(screen.getByRole('button', { name: '+ 新しいグループ' }))
  return screen.getByRole('dialog', { name: NEW_TITLE })
}
const check = (dialog: HTMLElement, name: RegExp) => fireEvent.click(within(dialog).getByRole('checkbox', { name }))
const nth = (dialog: HTMLElement, memo: string) => within(dialog).getByRole('checkbox', { name: new RegExp(`${memo}(?!\\d)`) })

describe('RelatedEntriesSection', () => {
  it('2つの入口は、それぞれ見出しの違うダイアログを開く。開く前は何も出ない', () => {
    renderSection()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(openJoin()).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    expect(openNew()).toBeInTheDocument()
  })

  it('ダイアログに共通の絞り込み欄と、共通の仕訳一覧(出どころタグ・借方→貸方の科目)が出る', () => {
    renderSection()
    const dialog = openJoin()
    expect(within(dialog).getByPlaceholderText('摘要で検索')).toBeInTheDocument()
    expect(within(dialog).getAllByText('手入力').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText(/食費 \/ 現金/).length).toBeGreaterThan(0)
  })

  it('行を選んだだけでは追加されず、未選択のあいだ「追加」は押せない', () => {
    const props = renderSection()
    const dialog = openJoin()
    expect(within(dialog).getByRole('button', { name: '追加' })).toBeDisabled()

    check(dialog, /候補の仕訳/)
    expect(within(dialog).getByRole('button', { name: '追加(1件)' })).toBeEnabled()
    expect(props.onAdd).not.toHaveBeenCalled()
  })

  it('チェックした複数の仕訳を「追加(N件)」でまとめて onAdd に渡し、ダイアログは閉じず、選択は空になる', async () => {
    const props = renderSection()
    const dialog = openJoin()
    check(dialog, /候補の仕訳/)
    check(dialog, /三つ目の候補/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(2件)' }))

    await waitFor(() => expect(props.onAdd).toHaveBeenCalledWith([9, 11]))
    expect(props.onAddToNewGroup).not.toHaveBeenCalled()
    expect(await within(dialog).findByText('2件を関連付けました')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: JOIN_TITLE })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '追加' })).toBeDisabled()
    expect(within(dialog).getByRole('checkbox', { name: /候補の仕訳/ })).not.toBeChecked()
  })

  it('追加に失敗した(onAdd が false)ときは、選択を残し、成功の通知を出さない', async () => {
    const props = renderSection({ onAdd: vi.fn().mockResolvedValue(false) })
    const dialog = openJoin()
    check(dialog, /候補の仕訳/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(1件)' }))

    await waitFor(() => expect(props.onAdd).toHaveBeenCalled())
    expect(within(dialog).queryByText(/関連付けました/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '追加(1件)' })).toBeEnabled()
  })

  it('「閉じる」を押すと、何も追加せずにダイアログが閉じる', () => {
    const props = renderSection()
    const dialog = openJoin()
    check(dialog, /候補の仕訳/)
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(props.onAdd).not.toHaveBeenCalled()
  })

  it('Escと背景のクリックでもダイアログが閉じ、閉じただけでは何も追加されない', () => {
    const props = renderSection()
    let dialog = openJoin()
    check(dialog, /候補の仕訳/)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    dialog = openJoin()
    check(dialog, /候補の仕訳/)
    fireEvent.click(screen.getByTestId('modal-backdrop'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(props.onAdd).not.toHaveBeenCalled()
    expect(props.onAddToNewGroup).not.toHaveBeenCalled()
  })

  it('チェックボックスにフォーカスして Shift+↓ を押すと、チェックが次の行へ広がる(共通フックの範囲の拡張)', () => {
    renderSection()
    const dialog = openJoin()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /候補の仕訳/ }))
    fireEvent.keyDown(within(dialog).getByRole('checkbox', { name: /候補の仕訳/ }), { key: 'ArrowDown', shiftKey: true })

    expect(within(dialog).getByRole('checkbox', { name: /もう一つの候補/ })).toBeChecked()
    expect(within(dialog).getByRole('button', { name: '追加(2件)' })).toBeEnabled()
  })

  it('「+ 新しいグループ」では、1回目の追加で新しいグループを作り(グループid null)、続けての追加はそのグループへ合流させる', async () => {
    const props = renderSection()
    const dialog = openNew()
    check(dialog, /候補の仕訳/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(1件)' }))
    await waitFor(() => expect(props.onAddToNewGroup).toHaveBeenCalledWith([9], null))
    await within(dialog).findByText('1件を関連付けました')

    check(dialog, /もう一つの候補/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(1件)' }))
    await waitFor(() => expect(props.onAddToNewGroup).toHaveBeenLastCalledWith([10], 30))
    expect(props.onAdd).not.toHaveBeenCalled()
  })

  it('新しいグループのダイアログを閉じて開き直すと、また新しいグループを作る', async () => {
    const props = renderSection()
    let dialog = openNew()
    check(dialog, /候補の仕訳/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(1件)' }))
    await within(dialog).findByText('1件を関連付けました')
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))

    dialog = openNew()
    check(dialog, /三つ目の候補/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(1件)' }))
    await waitFor(() => expect(props.onAddToNewGroup).toHaveBeenLastCalledWith([11], null))
  })

  it('Shift+クリックで、前にチェックした行からの範囲をまとめてチェックできる(マスタ・精算の表と同じ操作)', () => {
    const many = Array.from({ length: 10 }, (_, i) => entry(100 + i, `仕訳${i}`, 100 + i))
    renderSection({ findCandidates: () => many })
    const dialog = openJoin()
    fireEvent.click(nth(dialog, '仕訳2'))
    fireEvent.click(nth(dialog, '仕訳5'), { shiftKey: true })

    expect(['仕訳2', '仕訳3', '仕訳4', '仕訳5'].every((m) => (nth(dialog, m) as HTMLInputElement).checked)).toBe(true)
    expect(nth(dialog, '仕訳6')).not.toBeChecked()
    expect(within(dialog).getByRole('button', { name: '追加(4件)' })).toBeEnabled()
  })

  it('一覧の行は本物のチェックボックスで、行の本文を押してもチェックは変わらない', () => {
    renderSection()
    const dialog = openJoin()
    fireEvent.click(within(dialog).getByText('候補の仕訳'))
    expect(within(dialog).getByRole('button', { name: '追加' })).toBeDisabled()
    expect(within(dialog).getByRole('checkbox', { name: /候補の仕訳/ }).tagName).toBe('INPUT')
  })

  it('候補が150件を超えるときは150件ずつページ送りし、ページをまたいでも選択が残る', async () => {
    const many = Array.from({ length: 151 }, (_, i) => entry(100 + i, `仕訳${i}`, 100 + i))
    const props = renderSection({ findCandidates: () => many })
    const dialog = openJoin()
    expect(within(dialog).getAllByText('1–150 / 151件').length).toBeGreaterThan(0)
    check(dialog, /仕訳0(?!\d)/)

    fireEvent.click(within(dialog).getAllByRole('button', { name: '2ページ目' })[0])
    check(dialog, /仕訳150(?!\d)/)
    fireEvent.click(within(dialog).getByRole('button', { name: '追加(2件)' }))

    await waitFor(() => expect(props.onAdd).toHaveBeenCalledWith([100, 250]))
  })

  it('ページ送りは一覧の上と下の両方にあり、下のページ送りからも移動できる', () => {
    const many = Array.from({ length: 151 }, (_, i) => entry(100 + i, `仕訳${i}`, 100 + i))
    renderSection({ findCandidates: () => many })
    const dialog = openJoin()
    expect(within(dialog).getByRole('navigation', { name: 'ページ送り(表の上)' })).toBeInTheDocument()
    const bottom = within(dialog).getByRole('navigation', { name: 'ページ送り(表の下)' })

    fireEvent.click(within(bottom).getByRole('button', { name: '2ページ目' }))
    expect(within(bottom).getByText('151–151 / 151件')).toBeInTheDocument()
  })

  it('絞り込み条件を変えると、一覧は先頭ページへ戻る', () => {
    const many = Array.from({ length: 151 }, (_, i) => entry(100 + i, `仕訳${i}`, 100 + i))
    renderSection({ findCandidates: () => many })
    const dialog = openJoin()
    fireEvent.click(within(dialog).getAllByRole('button', { name: '2ページ目' })[0])
    expect(within(dialog).getAllByText('151–151 / 151件').length).toBeGreaterThan(0)

    fireEvent.change(within(dialog).getByPlaceholderText('摘要で検索'), { target: { value: '仕訳' } })
    expect(within(dialog).getAllByText('1–150 / 151件').length).toBeGreaterThan(0)
  })

  it('条件に合う候補が無いときは、その旨を出す', () => {
    renderSection({ findCandidates: () => [] })
    expect(within(openJoin()).getByText('該当する仕訳がありません')).toBeInTheDocument()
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
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', '日付', 'でどころ', '起票者', '摘要', 'コメント', '金額', 'グループの操作'])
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

  it('「別のグループへ移動」から別のグループを選ぶと、移動元・移動先のグループidと仕訳idの配列で onMove が呼ばれ、メニューが閉じる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'グループ2' }))

    expect(props.onMove).toHaveBeenCalledWith(7, 8, [2])
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('移動先に「新しいグループを作って移動」を選ぶと、移動先を null にして onMove が呼ばれる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 交通費のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '＋ 新しいグループを作って移動' }))

    expect(props.onMove).toHaveBeenCalledWith(8, null, [3])
  })

  it('移動先の候補には自分のグループが含まれない', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '別のグループへ移動' }))

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['グループ2', '＋ 新しいグループを作って移動'])
  })

  it('「関連から外す」を押すと onRemove がグループidと仕訳idの配列で呼ばれ、メニューが閉じる', () => {
    const props = renderSection()
    fireEvent.click(screen.getByRole('button', { name: '2026-10-05 宿泊のグループ操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '関連から外す' }))

    expect(props.onRemove).toHaveBeenCalledWith(7, [2])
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
