// @vitest-environment jsdom
/**
 * グラフ(Chart・HorizontalBarChart)のコンポーネントテスト(計画Issue #150)。
 * SVGの自作で、縦棒・積み上げ・折れ線・横棒を描く。縦軸は1本、2系列以上は凡例を出す。
 * ホバーとフォーカスでツールチップ、クリックで内訳のダイアログ、←→キーでカテゴリ間を移動でき、
 * 同じ数値を表でも確認できることを検証する(色の検証は chartPalette.test.ts)。
 * 外部依存なし(グラフライブラリは使わない)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chart, type ChartProps } from './Chart'
import { HorizontalBarChart } from './HorizontalBarChart'

afterEach(cleanup)

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`

const baseProps: ChartProps = {
  type: 'bar',
  title: '月別の収支',
  categories: ['10月', '11月', '12月'],
  series: [
    { key: 'rev', name: '収益', values: [300000, 320000, 310000] },
    { key: 'exp', name: '費用', values: [250000, 280000, 400000] },
  ],
  formatValue: yen,
  summary: '10月から12月の収益と費用の月別の推移',
}

const hitOf = (name: RegExp | string) => screen.getByRole('button', { name })

describe('Chart(表示)', () => {
  it('見出しと、要約をaria-labelに持つSVGを表示する', () => {
    render(<Chart {...baseProps} />)
    expect(screen.getByRole('heading', { name: '月別の収支' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: baseProps.summary })).toBeInTheDocument()
  })

  it('縦軸は1本で、0を含む目盛りの数値を整形して表示し、横軸にカテゴリを表示する', () => {
    render(<Chart {...baseProps} />)
    const svg = screen.getByRole('img', { name: baseProps.summary })
    expect(svg).toHaveTextContent('0円')
    expect(svg).toHaveTextContent('10月')
    expect(svg).toHaveTextContent('12月')
    // 縦軸の目盛りのテキストはすべて同じ列(同じx座標)に並ぶ
    const xs = new Set(
      Array.from(svg.querySelectorAll('text[data-axis="y"]')).map((t) => t.getAttribute('x')),
    )
    expect(xs.size).toBe(1)
  })

  it('2系列以上のときは凡例を出し、1系列のときは出さない', () => {
    render(<Chart {...baseProps} />)
    const legend = screen.getByRole('list', { name: '凡例' })
    expect(within(legend).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['収益', '費用'])
    cleanup()
    render(<Chart {...baseProps} series={[baseProps.series[0]]} />)
    expect(screen.queryByRole('list', { name: '凡例' })).toBeNull()
  })

  it('系列は固定の順序の色で塗り分ける', () => {
    const { container } = render(<Chart {...baseProps} />)
    expect(container.querySelector('path[data-series="0"]')).toHaveAttribute('fill', '#2A78D6')
    expect(container.querySelector('path[data-series="1"]')).toHaveAttribute('fill', '#EB6834')
  })

  it('折れ線は系列ごとに2pxの線を引き、線の端に系列名を直接ラベルで出す', () => {
    const { container } = render(<Chart {...baseProps} type="line" />)
    const lines = container.querySelectorAll('polyline')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveAttribute('stroke-width', '2')
    expect(screen.getByRole('img', { name: baseProps.summary })).toHaveTextContent('収益')
  })

  it('積み上げでは系列の棒が同じ位置に重なって並ぶ', () => {
    const { container } = render(<Chart {...baseProps} type="stacked" />)
    const first = container.querySelector('path[data-series="0"][data-category="0"]')!
    const second = container.querySelector('path[data-series="1"][data-category="0"]')!
    expect(first).toBeInTheDocument()
    expect(second).toBeInTheDocument()
    expect(first.getAttribute('d')).not.toBe(second.getAttribute('d'))
  })

  it('同じ数値を「表で見る」で確認できる', () => {
    render(<Chart {...baseProps} />)
    const details = screen.getByText('数値を表で見る').closest('details')!
    const table = within(details).getByRole('table')
    expect(within(table).getByRole('columnheader', { name: '収益' })).toBeInTheDocument()
    const row = within(table).getByRole('row', { name: /12月/ })
    expect(row).toHaveTextContent('310,000円')
    expect(row).toHaveTextContent('400,000円')
  })
})

describe('Chart(ホバー・フォーカス・内訳のダイアログ)', () => {
  it('ツールチップは、カーソルの右下(間隔16px)に出し、棒の真上には重ねない(計画Issue #339)', () => {
    render(<Chart {...baseProps} />)
    fireEvent.mouseEnter(hitOf(/11月/), { clientX: 120, clientY: 80 })
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveStyle({ position: 'fixed', left: '136px', top: '96px' })
    fireEvent.mouseMove(hitOf(/11月/), { clientX: 200, clientY: 150 })
    expect(screen.getByRole('tooltip')).toHaveStyle({ left: '216px', top: '166px' })
  })

  it('カテゴリの領域にホバーまたはフォーカスすると、系列ごとの値をツールチップで表示し、外れると消える', () => {
    render(<Chart {...baseProps} />)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(hitOf(/11月/))
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('11月')
    expect(tip).toHaveTextContent('収益')
    expect(tip).toHaveTextContent('320,000円')
    expect(tip).toHaveTextContent('280,000円')
    fireEvent.mouseLeave(hitOf(/11月/))
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.focus(hitOf(/12月/))
    expect(screen.getByRole('tooltip')).toHaveTextContent('400,000円')
    fireEvent.blur(hitOf(/12月/))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('各領域はキーボードで到達でき、読み上げ用に値を含むラベルを持つ', () => {
    render(<Chart {...baseProps} />)
    const hit = hitOf(/10月/)
    expect(hit).toHaveAttribute('tabindex', '0')
    expect(hit).toHaveAccessibleName(/収益 300,000円/)
  })

  it('←→キーで前後のカテゴリへフォーカスが移り、端では止まる', () => {
    render(<Chart {...baseProps} />)
    const first = hitOf(/10月/)
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(hitOf(/11月/)).toHaveFocus()
    fireEvent.keyDown(hitOf(/11月/), { key: 'ArrowRight' })
    expect(hitOf(/12月/)).toHaveFocus()
    fireEvent.keyDown(hitOf(/12月/), { key: 'ArrowRight' })
    expect(hitOf(/12月/)).toHaveFocus()
    fireEvent.keyDown(hitOf(/12月/), { key: 'ArrowLeft' })
    expect(hitOf(/11月/)).toHaveFocus()
  })

  it('内訳(renderDetail)があるときは、クリックまたはEnterでダイアログに出し、閉じるボタンとEscで閉じる', () => {
    render(<Chart {...baseProps} renderDetail={(i) => <p>{`内訳の本文${i}`}</p>} />)
    expect(screen.queryByRole('dialog', { name: '11月の内訳' })).toBeNull()
    fireEvent.click(hitOf(/11月/))
    const dialog = screen.getByRole('dialog', { name: '11月の内訳' })
    expect(dialog).toHaveTextContent('内訳の本文1')
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.keyDown(hitOf(/12月/), { key: 'Enter' })
    expect(screen.getByRole('dialog', { name: '12月の内訳' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('renderDetailDialog を渡すと、内訳のダイアログは呼び出し側が組み立て(renderDetail は使わない)、閉じる関数を受け取る(計画Issue #409)', () => {
    render(
      <Chart
        {...baseProps}
        renderDetail={() => <p>既定の内訳</p>}
        renderDetailDialog={(i, onClose) => (
          <div role="dialog" aria-label={`独自の内訳${i}`}>
            <button type="button" onClick={onClose}>
              独自に閉じる
            </button>
          </div>
        )}
      />,
    )
    fireEvent.click(hitOf(/11月/))
    expect(screen.queryByText('既定の内訳')).toBeNull()
    const dialog = screen.getByRole('dialog', { name: '独自の内訳1' })
    fireEvent.click(within(dialog).getByRole('button', { name: '独自に閉じる' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('内訳を出せるとき(renderDetail でも renderDetailDialog でも)、点は押下の状態(aria-pressed)を持ち、開いている点だけが真になる。出せないときは持たない(計画Issue #409)', () => {
    const dialog = (i: number, onClose: () => void) => (
      <div role="dialog" aria-label={`独自${i}`}>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </div>
    )
    for (const extra of [{ renderDetail: () => <p>内訳</p> }, { renderDetailDialog: dialog }]) {
      render(<Chart {...baseProps} {...extra} />)
      expect(hitOf(/11月/)).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(hitOf(/11月/))
      expect(hitOf(/11月/)).toHaveAttribute('aria-pressed', 'true')
      expect(hitOf(/12月/)).toHaveAttribute('aria-pressed', 'false')
      cleanup()
    }
    render(<Chart {...baseProps} />)
    expect(hitOf(/11月/)).not.toHaveAttribute('aria-pressed')
  })

  it('内訳のダイアログを閉じてフォーカスが戻っても、ツールチップは出さない', () => {
    render(<Chart {...baseProps} renderDetail={() => <p>内訳</p>} />)
    const hit = hitOf(/11月/)
    act(() => (hit as unknown as HTMLElement).focus())
    fireEvent.click(hit)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    expect(hit).toHaveFocus()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('閉じたあと、改めてフォーカスすればツールチップを出す', () => {
    render(<Chart {...baseProps} renderDetail={() => <p>内訳</p>} />)
    const hit = hitOf(/11月/)
    act(() => (hit as unknown as HTMLElement).focus())
    fireEvent.click(hit)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '閉じる' }))
    fireEvent.blur(hit)
    fireEvent.focus(hit)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })

  it('内訳を渡さないときはクリックしてもダイアログは出ない', () => {
    render(<Chart {...baseProps} />)
    fireEvent.click(hitOf(/10月/))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Chart(横軸のラベル)', () => {
  const axisTexts = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('.chart__axis-label--x')).map((el) => el.textContent)
  const props: ChartProps = {
    ...baseProps,
    categories: ['4月', '5月', '4月', '5月'],
    series: [{ key: 'a', name: 'A', values: [1, 2, 3, 4] }],
  }

  it('同じ名前のカテゴリ(年の違う同じ月)があっても、ラベルを1つずつ出し、描き直しても増えない', () => {
    const { container, rerender } = render(<Chart {...props} />)
    rerender(<Chart {...props} categories={['6月', '4月', '6月', '4月']} />)
    expect(axisTexts(container)).toEqual(['6月', '4月', '6月', '4月'])
  })

  it('axisLabelsを渡すと横軸にはそれを出し、空文字の列はラベルを出さない(ホバーの名前はカテゴリのまま)', () => {
    const { container } = render(<Chart {...props} axisLabels={['25年4月', '', '26年4月', '']} />)
    expect(axisTexts(container)).toEqual(['25年4月', '26年4月'])
    expect(screen.getAllByRole('button', { name: /^5月: A / })).toHaveLength(2)
  })
})

describe('Chart(縦軸のラベル)', () => {
  const viewBoxOf = (container: HTMLElement) => container.querySelector('.chart__svg')!.getAttribute('viewBox')!.split(' ').map(Number)

  it('長い縦軸のラベルがあるときは、描画範囲を左に広げて隠れないようにする', () => {
    const { container } = render(<Chart {...baseProps} formatAxis={(n) => `${n.toLocaleString('ja-JP')}万円`} />)
    const [minX, , width] = viewBoxOf(container)
    expect(minX).toBeLessThan(0)
    expect(width + minX).toBe(640)
  })

  it('短いラベルなら、描画範囲は広げない', () => {
    const { container } = render(<Chart {...baseProps} formatAxis={() => '0'} />)
    expect(viewBoxOf(container)).toEqual([0, 0, 640, 236])
  })
})

describe('Chart(見出し)', () => {
  it('headingsを渡すと、ツールチップと内訳のダイアログの見出しに使う(横軸と当たり判定の名前はcategoriesのまま)', () => {
    render(<Chart {...baseProps} headings={['2026年10月', '2026年11月', '2026年12月']} renderDetail={() => <p>内訳</p>} />)
    fireEvent.mouseEnter(hitOf(/^11月/))
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026年11月')
    fireEvent.click(hitOf(/^11月/))
    expect(screen.getByRole('dialog', { name: '2026年11月の内訳' })).toBeInTheDocument()
  })
})

describe('HorizontalBarChart', () => {
  const items = [
    { key: 'food', name: '食費', value: 60000 },
    { key: 'rent', name: '家賃', value: 120000 },
    { key: 'misc', name: '雑費', value: 20000 },
  ]

  it('名称・棒・金額・構成比を1項目1行で並べ、棒の長さは最大値に対する割合にする', () => {
    render(<HorizontalBarChart title="費用の内訳" items={items} formatValue={yen} />)
    expect(screen.getByRole('heading', { name: '費用の内訳' })).toBeInTheDocument()
    const rent = screen.getByRole('button', { name: /家賃/ })
    expect(rent).toHaveTextContent('120,000円')
    expect(rent).toHaveTextContent('60%')
    expect(screen.getByRole('button', { name: /食費/ })).toHaveTextContent('30%')
    const bar = (name: RegExp) => screen.getByRole('button', { name }).querySelector<HTMLElement>('[data-bar]')!
    expect(bar(/家賃/).style.width).toBe('100%')
    expect(bar(/食費/).style.width).toBe('50%')
    expect(parseFloat(bar(/雑費/).style.width)).toBeCloseTo(16.67, 1)
  })

  it('行を押すと選択を通知する', () => {
    const onSelect = vi.fn()
    render(<HorizontalBarChart title="費用の内訳" items={items} formatValue={yen} onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: /家賃/ }))
    expect(onSelect).toHaveBeenCalledWith('rent')
  })

  it('項目がないときは「データがありません」を表示する', () => {
    render(<HorizontalBarChart title="費用の内訳" items={[]} formatValue={yen} />)
    expect(screen.getByText('データがありません')).toBeInTheDocument()
  })
})

describe('Chart(分析画面向けの拡張、計画Issue #155)', () => {
  it('系列にcolorを渡すと、凡例の色がその色になる(「その他」を固定色にするため)', () => {
    render(
      <Chart
        {...baseProps}
        series={[
          { key: 'a', name: '食', values: [1, 2, 3] },
          { key: 'b', name: 'その他', values: [1, 2, 3], color: '#123456' },
        ]}
      />,
    )
    const legend = screen.getByRole('list', { name: '凡例' })
    const swatch = within(legend).getByText('その他').querySelector('.chart__swatch') as HTMLElement
    expect(swatch.style.background).toBe('rgb(18, 52, 86)')
  })

  it('formatAxisを渡すと、縦軸の目盛りだけをその整形にする(ツールチップは変えない)', () => {
    render(<Chart {...baseProps} formatAxis={(n) => `${n / 10000}万`} />)
    const svg = screen.getByRole('img', { name: baseProps.summary })
    expect(svg).toHaveTextContent('万')
    fireEvent.mouseEnter(hitOf(/10月/))
    expect(screen.getByRole('tooltip')).toHaveTextContent('300,000円')
  })

  it('highlightRangeを渡すと、選択した範囲の帯を描く', () => {
    const { container } = render(<Chart {...baseProps} highlightRange={[1, 2]} />)
    expect(container.querySelector('.chart__band')).not.toBeNull()
  })

  it('highlightRangeがすべてのカテゴリを覆うときは、帯を描かない', () => {
    const { container } = render(<Chart {...baseProps} highlightRange={[0, 2]} />)
    expect(container.querySelector('.chart__band')).toBeNull()
  })

  it('renderTooltipExtraを渡すと、ツールチップに追加の内容を出す', () => {
    render(<Chart {...baseProps} renderTooltipExtra={(i) => <p>上位の仕訳 {i}</p>} />)
    fireEvent.mouseEnter(hitOf(/11月/))
    expect(within(screen.getByRole('tooltip')).getByText('上位の仕訳 1')).toBeInTheDocument()
  })

  it('showTable={false}のときは、グラフごとの「数値を表で見る」を出さない', () => {
    render(<Chart {...baseProps} showTable={false} />)
    expect(screen.queryByText('数値を表で見る')).toBeNull()
  })
})
