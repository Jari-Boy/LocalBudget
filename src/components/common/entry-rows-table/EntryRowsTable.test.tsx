// @vitest-environment jsdom
/**
 * 仕訳の行の共通の表(EntryRowsTable、計画Issue #364)のコンポーネントテスト。
 * 「日付／でどころ／起票者／摘要／コメント／金額」の6列を、関連仕訳(仕訳画面)と分析画面のダイアログで共有する。
 * 列の並びと中身(でどころのタグ・起票者・コメントの「—」・年つきの日付)、見出しでの並び替え(昇順→降順→解除)、
 * 行を押したときの通知、末尾の操作列(渡したときだけ出る)、列幅の保存先、表の下の合計行(渡したときだけ出る、計画Issue #409)を検証する。
 * 表示用に整形済みの行(EntryRow)だけを受け取り、DB・Repositoryには依存しない。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../infrastructure/i18n/i18n'
import { EntryRowsTable, type EntryRow } from './EntryRowsTable'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const row = (id: number, overrides: Partial<EntryRow> = {}): EntryRow => ({
  id,
  date: '2026-07-05',
  sourceType: 'manual',
  financialInstitutionName: null,
  memberName: '太郎',
  memo: `仕訳${id}`,
  comment: null,
  amount: 1000 * id,
  amountText: `¥${1000 * id}`,
  ...overrides,
})

const newestFirst = (a: EntryRow, b: EntryRow) => b.date.localeCompare(a.date) || b.id.toString().localeCompare(a.id.toString())

function renderTable(rows: EntryRow[], extra: Partial<Parameters<typeof EntryRowsTable>[0]> = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <EntryRowsTable rows={rows} storageKey="test:entry-rows" defaultCompare={newestFirst} {...extra} />
    </I18nextProvider>,
  )
}

const memos = () => screen.getAllByTestId('entry-row-memo').map((n) => n.textContent)

describe('EntryRowsTable', () => {
  it('列は「日付・でどころ・起票者・摘要・コメント・金額」の順に並ぶ', () => {
    renderTable([row(1)])
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['日付', 'でどころ', '起票者', '摘要', 'コメント', '金額'])
  })

  it('日付は常に年つき(年/月/日)で、起票者の名前を出す', () => {
    renderTable([row(1, { date: '2026-01-05', memberName: '花子' })])
    expect(screen.getByText('2026/01/05')).toBeInTheDocument()
    expect(screen.getByText('花子')).toBeInTheDocument()
  })

  it('でどころは、仕訳一覧と同じ文言のタグで出し、取込済みで金融機関名が分かれば、その名前にする', () => {
    renderTable([row(1, { sourceType: 'expense_splitting' }), row(2, { sourceType: 'external_import', financialInstitutionName: '○○銀行' }), row(3)])
    expect(screen.getByText('割勘')).toBeInTheDocument()
    expect(screen.getByText('○○銀行')).toBeInTheDocument()
    expect(screen.getByText('手入力')).toBeInTheDocument()
  })

  it('コメントを出し、コメントが無い行は「—」にする', () => {
    renderTable([row(1, { comment: '会社の同僚と' }), row(2, { date: '2026-07-04' })])
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('会社の同僚と')).toBeInTheDocument()
    expect(within(rows[1]).getByText('—')).toBeInTheDocument()
  })

  it('footer を渡すと、表の下に合計行を出し、ラベルは左、金額は金額の列(右寄せ)に置く(計画Issue #409)', () => {
    renderTable([row(1), row(2)], { footer: { label: '合計', amountText: '¥3,000' } })
    const footerRow = screen.getByRole('row', { name: '合計 ¥3,000' })
    expect(footerRow.closest('tfoot')).not.toBeNull()
    expect(within(footerRow).getByRole('cell', { name: '¥3,000' })).toHaveClass('entry-rows-table__num')
  })

  it('footer を渡さなければ、合計行は出さない', () => {
    renderTable([row(1)])
    expect(document.querySelector('tfoot')).toBeNull()
  })

  it('金額は渡された表記のまま、右寄せの列に出す', () => {
    renderTable([row(1, { amountText: '¥9,000' })])
    expect(screen.getByRole('cell', { name: '¥9,000' })).toHaveClass('entry-rows-table__num')
  })

  it('既定は渡された並び(日付の新しい順など)で、見出しを押すたびに 昇順 → 降順 → 解除に切り替わる', () => {
    renderTable([row(1, { date: '2026-07-05' }), row(2, { date: '2026-07-20' }), row(3, { date: '2026-07-10' })])
    expect(memos()).toEqual(['仕訳2', '仕訳3', '仕訳1'])

    const header = screen.getByRole('button', { name: '金額' })
    const cell = () => screen.getAllByRole('columnheader').find((h) => h.textContent === '金額')
    fireEvent.click(header)
    expect(memos()).toEqual(['仕訳1', '仕訳2', '仕訳3'])
    expect(cell()).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.click(header)
    expect(memos()).toEqual(['仕訳3', '仕訳2', '仕訳1'])
    fireEvent.click(header)
    expect(memos()).toEqual(['仕訳2', '仕訳3', '仕訳1'])
    expect(cell()).toHaveAttribute('aria-sort', 'none')
  })

  it('起票者・でどころ・コメントでも並べ替えられ、値が無い行は昇順でも降順でも最後に置く', () => {
    renderTable([row(1), row(2, { comment: 'い', memberName: 'あ' }), row(3, { comment: 'あ', memberName: 'い' })])
    fireEvent.click(screen.getByRole('button', { name: 'コメント' }))
    expect(memos()).toEqual(['仕訳3', '仕訳2', '仕訳1'])
    fireEvent.click(screen.getByRole('button', { name: '起票者' }))
    expect(memos()).toEqual(['仕訳2', '仕訳3', '仕訳1'])
  })

  it('onOpenRow を渡すと、行を押しても摘要のボタンを押しても、その行を渡して呼ぶ。渡さなければ行は押せない', () => {
    const onOpenRow = vi.fn()
    const rows = [row(1), row(2, { date: '2026-07-01' })]
    renderTable(rows, { onOpenRow })
    fireEvent.click(screen.getByRole('cell', { name: '¥1000' }))
    expect(onOpenRow).toHaveBeenLastCalledWith(rows[0])
    fireEvent.click(screen.getByRole('button', { name: '仕訳2' }))
    expect(onOpenRow).toHaveBeenLastCalledWith(rows[1])
    cleanup()

    renderTable(rows)
    expect(screen.queryByRole('button', { name: '仕訳2' })).toBeNull()
  })

  it('操作列(actions)を渡したときだけ、末尾に出す。操作を押しても行を開かない', () => {
    const onOpenRow = vi.fn()
    renderTable([row(1)], {
      onOpenRow,
      actions: { label: 'グループの操作', render: (r) => <button type="button">操作{r.id}</button> },
    })
    expect(screen.getByRole('columnheader', { name: 'グループの操作' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '操作1' }))
    expect(onOpenRow).not.toHaveBeenCalled()
    cleanup()

    renderTable([row(1)])
    expect(screen.getAllByRole('columnheader')).toHaveLength(6)
  })

  it('操作列に見出しの表示(showLabel)と幅(width)を渡すと、見出しを画面に出し、列の幅を変える(「理由」の列に使う、計画Issue #410)', () => {
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <EntryRowsTable
          rows={[row(1)]}
          storageKey="test:entry-rows"
          defaultCompare={newestFirst}
          actions={{ label: '理由', showLabel: true, width: 96, render: () => <span>割勘済み</span> }}
        />
      </I18nextProvider>,
    )

    const head = screen.getByRole('columnheader', { name: '理由' })
    expect(head).toBeVisible()
    expect(head.querySelector('.entry-rows-table__sr-only')).toBeNull()
    expect(screen.getByText('割勘済み')).toBeInTheDocument()
    const cols = container.querySelectorAll('col')
    expect((cols[cols.length - 1] as HTMLElement).style.width).toBe('96px')
  })

  it('showLabel・widthを渡さない操作列は、これまでどおり見出しを読み上げ専用にし、幅は48px', () => {
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <EntryRowsTable rows={[row(1)]} storageKey="test:entry-rows" defaultCompare={newestFirst} actions={{ label: '操作', render: () => <span>…</span> }} />
      </I18nextProvider>,
    )

    expect(screen.getByRole('columnheader', { name: '操作' }).querySelector('.entry-rows-table__sr-only')).not.toBeNull()
    const cols = container.querySelectorAll('col')
    expect((cols[cols.length - 1] as HTMLElement).style.width).toBe('48px')
  })

  it('列幅を見出しのつまみで調整でき、調整した幅は渡した保存先のキーで保存する', () => {
    renderTable([row(1)])
    const handle = screen.getByRole('separator', { name: '摘要の列幅' })
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(JSON.parse(localStorage.getItem('test:entry-rows') ?? '{}').memo).toBeGreaterThan(220)
  })

  it('行が無いときは、渡した「なし」の文言を出す', () => {
    renderTable([], { emptyText: '該当する仕訳はありません' })
    expect(screen.getByText('該当する仕訳はありません')).toBeInTheDocument()
  })
})
