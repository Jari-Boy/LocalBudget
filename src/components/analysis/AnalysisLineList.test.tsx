// @vitest-environment jsdom
/**
 * 分析画面の仕訳行の一覧(AnalysisLineSections、計画Issue #339・#351)のコンポーネントテスト。
 * ダイアログ(行数の上限なし)は「日付／でどころ／起票者／摘要／コメント／金額」の表(共通の EntryRowsTable、計画Issue #364)で、既定は日付の新しい順、列見出しで並び替えられ、
 * 行を押すと仕訳を開く。ホバー(上限あり)は表にせず、金額の大きい順に並べる。
 * ダイアログの日付は常に年つき(ホバーは複数の年にまたがるときだけ年を付ける)こと、列幅を見出しのつまみで調整でき、調整した幅を保存して復元することも検証する。外部依存なし。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import i18n from '../../infrastructure/i18n/i18n'
import { AnalysisLineSections } from './AnalysisLineList'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const line = (entryId: number, date: string, amount: number, comment: string | null = null, extra: Partial<AnalysisLine> = {}): AnalysisLine => ({
  entryId,
  lineId: entryId * 10,
  date,
  memo: `仕訳${entryId}`,
  comment,
  sourceType: 'manual',
  financialInstitutionName: null,
  householdMemberId: 1,
  accountId: 1,
  accountName: '食費',
  amount,
  ...extra,
})

function renderLines(lines: AnalysisLine[], limit?: number, onOpenLine?: (line: AnalysisLine) => void) {
  render(
    <I18nextProvider i18n={i18n}>
      <AnalysisLineSections
        sections={[{ key: 'a', name: '食費', lines }]}
        limit={limit}
        onOpenLine={onOpenLine}
        memberNameOf={(id) => (id === 2 ? '花子' : '太郎')}
      />
    </I18nextProvider>,
  )
}

/** ホバーの摘要とダイアログの表の摘要(どちらかだけが出る) */
const memos = () => [...document.querySelectorAll('[data-testid="analysis-line-memo"], [data-testid="entry-row-memo"]')].map((n) => n.textContent)

describe('AnalysisLineSections', () => {
  const lines = [line(1, '2026-07-05', 9000), line(2, '2026-07-20', 100), line(3, '2026-07-10', 500), line(4, '2026-07-20', 50)]

  it('ダイアログでは日付の新しい順に並べ、同じ日は後から登録した仕訳を上にする', () => {
    renderLines(lines)
    expect(memos()).toEqual(['仕訳4', '仕訳2', '仕訳3', '仕訳1'])
  })

  it('ホバー(上限あり)では、金額の大きい順に上限の行数だけ出す', () => {
    renderLines(lines, 2)
    expect(memos()).toEqual(['仕訳1', '仕訳3'])
  })

  it('ダイアログの日付は、同じ年の行だけでも複数の年にまたがるときでも、常に年つきで出す', () => {
    renderLines([line(1, '2026-07-05', 100)])
    expect(screen.getByText('2026/07/05')).toBeInTheDocument()
    cleanup()

    renderLines([line(1, '2026-01-05', 100), line(2, '2025-12-30', 100)])
    expect(screen.getByText('2026/01/05')).toBeInTheDocument()
    expect(screen.getByText('2025/12/30')).toBeInTheDocument()
  })

  it('ホバー(上限あり)の日付は、行が同じ年だけなら月/日、複数の年にまたがるなら年も付ける', () => {
    renderLines([line(1, '2026-07-05', 100)], 5)
    expect(screen.getByText('07/05')).toBeInTheDocument()
    cleanup()

    renderLines([line(1, '2026-01-05', 100), line(2, '2025-12-30', 100)], 5)
    expect(screen.getByText('2026/01/05')).toBeInTheDocument()
    expect(screen.getByText('2025/12/30')).toBeInTheDocument()
  })

  it('ダイアログは「日付・でどころ・起票者・摘要・コメント・金額」の列を持つ表で、科目や取引先の列は出さない', () => {
    renderLines(lines)
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['日付', 'でどころ', '起票者', '摘要', 'コメント', '金額'])
  })

  it('でどころのタグと起票者の名前を出す(取込済みで金融機関名が分かれば、その名前)', () => {
    renderLines([
      line(1, '2026-07-05', 100, null, { sourceType: 'external_import', financialInstitutionName: '○○銀行', householdMemberId: 2 }),
      line(2, '2026-07-04', 200),
    ])
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('○○銀行')).toBeInTheDocument()
    expect(within(rows[0]).getByText('花子')).toBeInTheDocument()
    expect(within(rows[1]).getByText('手入力')).toBeInTheDocument()
    expect(within(rows[1]).getByText('太郎')).toBeInTheDocument()
  })

  it('コメントを出し、コメントが無い行は「—」にする', () => {
    renderLines([line(1, '2026-07-05', 100, '会社の同僚と'), line(2, '2026-07-04', 200)])
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('会社の同僚と')).toBeInTheDocument()
    expect(within(rows[1]).getByText('—')).toBeInTheDocument()
  })

  it('金額は右寄せの列に、桁区切りで出す', () => {
    renderLines([line(1, '2026-07-05', 9000)])
    const cell = screen.getByRole('cell', { name: '9,000' })
    expect(cell).toHaveClass('entry-rows-table__num')
  })

  it('見出しを押すたびに 昇順 → 降順 → 解除(日付の新しい順)に切り替わる', () => {
    renderLines(lines)
    const amountHeader = screen.getByRole('button', { name: '金額' })
    /** 見出しのセル(つまみの名前を含まない、見出しの文字で探す) */
    const amountCell = () => screen.getAllByRole('columnheader').find((h) => h.textContent === '金額')

    fireEvent.click(amountHeader)
    expect(memos()).toEqual(['仕訳4', '仕訳2', '仕訳3', '仕訳1'])
    expect(amountCell()).toHaveAttribute('aria-sort', 'ascending')

    fireEvent.click(amountHeader)
    expect(memos()).toEqual(['仕訳1', '仕訳3', '仕訳2', '仕訳4'])
    expect(amountCell()).toHaveAttribute('aria-sort', 'descending')

    fireEvent.click(amountHeader)
    expect(memos()).toEqual(['仕訳4', '仕訳2', '仕訳3', '仕訳1'])
    expect(amountCell()).toHaveAttribute('aria-sort', 'none')
  })

  it('コメントで並べると、コメントが無い行は昇順でも降順でも最後に置く', () => {
    renderLines([line(1, '2026-07-05', 100), line(2, '2026-07-04', 100, 'い'), line(3, '2026-07-03', 100, 'あ')])
    const header = screen.getByRole('button', { name: 'コメント' })

    fireEvent.click(header)
    expect(memos()).toEqual(['仕訳3', '仕訳2', '仕訳1'])
    fireEvent.click(header)
    expect(memos()).toEqual(['仕訳2', '仕訳3', '仕訳1'])
  })

  it('行を押すと、その行を渡して onOpenLine を呼ぶ(摘要のボタンでも同じ)', () => {
    const onOpenLine = vi.fn()
    renderLines(lines, undefined, onOpenLine)

    fireEvent.click(screen.getByRole('cell', { name: '9,000' }))
    expect(onOpenLine).toHaveBeenLastCalledWith(lines[0])

    fireEvent.click(screen.getByRole('button', { name: '仕訳3' }))
    expect(onOpenLine).toHaveBeenLastCalledWith(lines[2])
    expect(onOpenLine).toHaveBeenCalledTimes(2)
  })

  it('onOpenLine を渡さなければ、行は押せない(摘要はボタンにならない)', () => {
    renderLines(lines)
    expect(screen.queryByRole('button', { name: '仕訳3' })).toBeNull()
  })

  it('ホバー(上限あり)は表にせず、見出しの並び替えも出さない', () => {
    renderLines(lines, 2)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('columnheader')).toBeNull()
  })

  it('該当する行が無い区画は、表を出さずに「該当する仕訳はありません」を出す', () => {
    renderLines([])
    expect(screen.getByText('該当する仕訳はありません')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('区画の見出しは、既定では「名前 合計(行数)」で出す', () => {
    renderLines(lines)
    expect(screen.getByText('食費 9,650(4行)')).toBeInTheDocument()
  })

  it('totalFooter を渡すと、区画の見出しを出さず、表の下の合計行に「合計」と金額を出す(ダイアログのタイトルが科目名と行数を持つとき、計画Issue #409)', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <AnalysisLineSections sections={[{ key: 'a', name: '食費', lines }]} totalFooter />
      </I18nextProvider>,
    )
    const footerRow = screen.getByRole('row', { name: '合計 9,650' })
    expect(footerRow.closest('tfoot')).not.toBeNull()
    expect(screen.queryByText(/食費 9,650/)).toBeNull()
  })

  it('subtotalFooter を渡すと、区画の見出しは残したまま、区画ごとの表の下に「小計」の行を出す(区画が1つだけなら「合計」。計画Issue #409)', () => {
    const render2 = (sections: { key: string; name: string; lines: AnalysisLine[] }[]) =>
      render(
        <I18nextProvider i18n={i18n}>
          <AnalysisLineSections sections={sections} subtotalFooter />
        </I18nextProvider>,
      )
    render2([
      { key: 'a', name: '収益', lines: [line(1, '2026-07-05', 9000)] },
      { key: 'b', name: '費用', lines: [line(2, '2026-07-06', 300), line(3, '2026-07-07', 200)] },
    ])
    expect(screen.getByText('収益 9,000(1行)')).toBeInTheDocument()
    expect(screen.getByText('費用 500(2行)')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: '小計 9,000' }).closest('tfoot')).not.toBeNull()
    expect(screen.getByRole('row', { name: '小計 500' }).closest('tfoot')).not.toBeNull()
    cleanup()
    render2([{ key: 'a', name: '食費', lines: [line(1, '2026-07-05', 700)] }])
    expect(screen.getByText('食費 700(1行)')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: '合計 700' })).toBeInTheDocument()
  })

  it('列見出しの右端に、列幅を変えるつまみ(日付・でどころ・起票者・摘要・コメント・金額)を出す', () => {
    renderLines(lines)
    expect(screen.getAllByRole('separator').map((h) => h.getAttribute('aria-label'))).toEqual([
      '日付の列幅',
      'でどころの列幅',
      '起票者の列幅',
      '摘要の列幅',
      'コメントの列幅',
      '金額の列幅',
    ])
  })

  it('つまみを右キーで操作すると、その列が広がる。Homeで初期の幅に戻る', () => {
    renderLines(lines)
    const handle = () => screen.getByRole('separator', { name: '摘要の列幅' })
    const initial = Number(handle().getAttribute('aria-valuenow'))

    fireEvent.keyDown(handle(), { key: 'ArrowRight' })
    expect(Number(handle().getAttribute('aria-valuenow'))).toBe(initial + 8)

    fireEvent.keyDown(handle(), { key: 'Home' })
    expect(Number(handle().getAttribute('aria-valuenow'))).toBe(initial)
  })

  it('調整した列幅は保存され、開き直しても復元される', () => {
    renderLines(lines)
    const initial = Number(screen.getByRole('separator', { name: '摘要の列幅' }).getAttribute('aria-valuenow'))
    fireEvent.keyDown(screen.getByRole('separator', { name: '摘要の列幅' }), { key: 'ArrowRight' })
    cleanup()

    renderLines(lines)
    expect(Number(screen.getByRole('separator', { name: '摘要の列幅' }).getAttribute('aria-valuenow'))).toBe(initial + 8)
  })

  it('ホバー(上限あり)には列幅のつまみを出さない', () => {
    renderLines(lines, 2)
    expect(screen.queryByRole('separator')).toBeNull()
  })
})
