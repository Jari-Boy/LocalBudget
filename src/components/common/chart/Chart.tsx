import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { colorForSeries } from './chartPalette'
import {
  barPath,
  layoutChart,
  PLOT,
  scaleY,
  selectionBand,
  tableRows,
  visibleLabelIndexes,
  yAxisOverflow,
  Y_LABEL_GAP,
  type ChartSeriesData,
  type ChartType,
} from './chartModel'
import { ModalDialog } from '../modal-dialog/ModalDialog'
import { useCursorTooltip } from './useCursorTooltip'
import './Chart.css'

export interface ChartProps {
  type: ChartType
  title: string
  categories: readonly string[]
  series: readonly ChartSeriesData[]
  /** 縦軸・ツールチップ・表に出す数値の整形(例: 金額) */
  formatValue: (value: number) => string
  /** SVGのaria-label。グラフの要点を文章で渡す */
  summary: string
  /** 渡すと、カテゴリを押したときに内訳をダイアログに出す */
  renderDetail?: (categoryIndex: number) => ReactNode
  /**
   * 渡すと、内訳のダイアログを呼び出し側が組み立てる(renderDetail の代わり。ダイアログ自体の部品・タイトル・切替などを持てる)。
   * 閉じる関数を受け取る。グラフの月の点で当期と比較期を切り替える分析のグラフが使う(計画Issue #409)
   */
  renderDetailDialog?: (categoryIndex: number, onClose: () => void) => ReactNode
  /** 縦軸の目盛りだけの整形(例: 「10万」)。省略時はformatValue */
  formatAxis?: (value: number) => string
  /** 選択した範囲(カテゴリの番号、両端を含む)。すべてを覆うときは帯を出さない */
  highlightRange?: readonly [number, number]
  /** ツールチップの下に足す内容(例: 対象の仕訳行の上位) */
  renderTooltipExtra?: (categoryIndex: number) => ReactNode
  /** falseで、グラフごとの「数値を表で見る」を出さない(画面側で1つの表にまとめるとき) */
  showTable?: boolean
  /** 見出しの下に置く操作(切り口の切り替えなど) */
  toolbar?: ReactNode
  /**
   * 横軸に出すラベル(categoriesと同じ長さ、空文字の列は出さない)。省略時はcategoriesを自動で間引いて出す。
   * ツールチップ・内訳の名前は、categoriesのまま
   */
  axisLabels?: readonly string[]
  /** ツールチップと内訳のダイアログの見出し(categoriesと同じ長さ)。省略時はcategories。年をまたぐグラフで年を添える */
  headings?: readonly string[]
}

/** 直接ラベル(線の端の系列名)を出す系列数の上限。これを超えると凡例だけにする。 */
const MAX_DIRECT_LABELS = 4

/**
 * SVGの自作グラフ(計画Issue #150)。縦棒・積み上げ・折れ線に対応し、縦軸は1本。
 * 2系列以上は凡例を出し、色だけに頼らないよう値は表(「数値を表で見る」)でも確認できる。
 * 各カテゴリの領域は、ホバー・フォーカスでツールチップ、クリック・Enterで内訳のダイアログ(計画Issue #339)、
 * ←→キーでカテゴリ間の移動ができる。グラフライブラリは使わない(ユーザー決定)。
 */
export function Chart({
  type,
  title,
  categories,
  series,
  formatValue,
  summary,
  renderDetail,
  renderDetailDialog,
  formatAxis = formatValue,
  highlightRange,
  renderTooltipExtra,
  showTable = true,
  toolbar,
  axisLabels,
  headings = categories,
}: ChartProps) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)
  const tooltip = useCursorTooltip(hovered)
  // ツールチップはカーソルを追って何度も描き直すので、内訳の中身は対象が変わったときだけ作る
  const tooltipExtra = useMemo(() => (hovered === null ? null : renderTooltipExtra?.(hovered)), [hovered, renderTooltipExtra])

  const layout = layoutChart(type, categories.length, series)
  const rows = tableRows(categories, series, formatValue)
  const labelPoints = series.length <= MAX_DIRECT_LABELS
  const axisOverflow = yAxisOverflow(layout.scale.ticks.map(formatAxis))
  const colorOf = (index: number) => series[index]?.color ?? colorForSeries(index)
  const band = highlightRange ? selectionBand(categories.length, highlightRange[0], highlightRange[1]) : null
  const labelIndexes = new Set(
    axisLabels ? axisLabels.flatMap((label, i) => (label === '' ? [] : [i])) : visibleLabelIndexes(categories.length),
  )

  const hitLabel = (categoryIndex: number) =>
    `${categories[categoryIndex]}: ${series
      .map((s) => {
        const value = s.values[categoryIndex] ?? null
        return `${s.name} ${value === null ? '-' : formatValue(value)}`
      })
      .join('、')}`

  const handleKeyDown = (event: KeyboardEvent<SVGRectElement>, categoryIndex: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const next = categoryIndex + (event.key === 'ArrowRight' ? 1 : -1)
      if (next < 0 || next >= categories.length) return
      event.currentTarget.parentElement?.querySelector<SVGRectElement>(`[data-hit="${next}"]`)?.focus()
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openDetail(categoryIndex)
    }
  }

  const openDetail = (categoryIndex: number) => {
    if (renderDetail || renderDetailDialog) setPinned(categoryIndex)
  }

  return (
    <section className="chart" aria-label={title}>
      <div className="chart__head">
        <h2 className="chart__title">{title}</h2>
        {series.length >= 2 && (
          <ul className="chart__legend" aria-label="凡例">
            {series.map((s, index) => (
              <li key={s.key} className="chart__legend-item">
                <span aria-hidden="true" className="chart__swatch" style={{ background: colorOf(index) }} />
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </div>

      {toolbar}

      <div className="chart__plot">
        <svg viewBox={`${-axisOverflow} 0 ${PLOT.width + axisOverflow} ${PLOT.height}`} role="img" aria-label={summary} className="chart__svg">
          {band && (
            <rect
              x={band.x}
              y={PLOT.top - 8}
              width={band.width}
              height={PLOT.bottom - PLOT.top + 8}
              className="chart__band"
            />
          )}
          {layout.scale.ticks.map((tick) => {
            const y = scaleY(tick, layout.scale)
            return (
              <g key={tick}>
                <line
                  x1={PLOT.left}
                  x2={PLOT.right}
                  y1={y}
                  y2={y}
                  className={tick === 0 ? 'chart__baseline' : 'chart__grid'}
                />
                <text x={PLOT.left - Y_LABEL_GAP} y={y + 4} data-axis="y" className="chart__axis-label chart__axis-label--y">
                  {formatAxis(tick)}
                </text>
              </g>
            )
          })}

          {layout.bars.map((bar) => (
            <path
              key={`${bar.seriesIndex}-${bar.categoryIndex}`}
              d={barPath(bar)}
              fill={colorOf(bar.seriesIndex)}
              data-series={bar.seriesIndex}
              data-category={bar.categoryIndex}
            />
          ))}

          {layout.lines.map((line) => (
            <g key={line.seriesIndex}>
              {line.segments.map((segment, i) => (
                <polyline
                  key={i}
                  points={segment.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={colorOf(line.seriesIndex)}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  data-series={line.seriesIndex}
                />
              ))}
              {line.points.map((p) => (
                <circle
                  key={p.categoryIndex}
                  cx={p.x}
                  cy={p.y}
                  r={hovered === p.categoryIndex ? 5 : 3}
                  fill={colorOf(line.seriesIndex)}
                  className="chart__dot"
                />
              ))}
              {labelPoints && line.points.length > 0 && (
                <text
                  x={line.points[line.points.length - 1].x}
                  y={line.points[line.points.length - 1].y - 10}
                  className="chart__end-label"
                >
                  {series[line.seriesIndex].name}
                </text>
              )}
            </g>
          ))}

          {categories.map((category, index) =>
            labelIndexes.has(index) ? (
            <text
              // 年の違う同じ月など、名前が重なるカテゴリがあるため、番号で識別する
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              x={layout.hits[index].x + layout.hits[index].width / 2}
              y={PLOT.labelY}
              className="chart__axis-label chart__axis-label--x"
            >
              {axisLabels ? axisLabels[index] : category}
            </text>
            ) : null,
          )}

          {layout.hits.map((hit) => (
            <rect
              key={hit.categoryIndex}
              x={hit.x}
              y={hit.y}
              width={hit.width}
              height={hit.height}
              fill={hovered === hit.categoryIndex ? 'var(--color-text)' : 'transparent'}
              fillOpacity={hovered === hit.categoryIndex ? 0.05 : 0}
              className="chart__hit"
              role="button"
              tabIndex={0}
              aria-label={hitLabel(hit.categoryIndex)}
              aria-pressed={renderDetail || renderDetailDialog ? pinned === hit.categoryIndex : undefined}
              data-hit={hit.categoryIndex}
              onMouseEnter={(event) => {
                tooltip.followMouse(event)
                setHovered(hit.categoryIndex)
              }}
              onMouseMove={tooltip.followMouse}
              onMouseLeave={() => setHovered(null)}
              onFocus={(event) => {
                if (tooltip.followFocus(event)) setHovered(hit.categoryIndex)
              }}
              onBlur={() => setHovered(null)}
              onClick={() => openDetail(hit.categoryIndex)}
              onKeyDown={(event) => handleKeyDown(event, hit.categoryIndex)}
            />
          ))}
        </svg>

        {hovered !== null && (
          <div role="tooltip" className="chart__tooltip" ref={tooltip.ref} style={tooltip.style}>
            <div className="chart__tooltip-title">{headings[hovered]}</div>
            {series.map((s, index) => {
              const value = s.values[hovered] ?? null
              return (
                <div key={s.key} className="chart__tooltip-row">
                  <span>
                    <span aria-hidden="true" className="chart__swatch" style={{ background: colorOf(index) }} />{' '}
                    {s.name}
                  </span>
                  <span className="chart__num">{value === null ? '-' : formatValue(value)}</span>
                </div>
              )
            })}
            {tooltipExtra}
          </div>
        )}
      </div>

      {renderDetailDialog && pinned !== null && renderDetailDialog(pinned, () => setPinned(null))}
      {!renderDetailDialog && renderDetail && pinned !== null && (
        <ModalDialog title={`${headings[pinned]}の内訳`} width="wide" onClose={() => setPinned(null)}>
          {renderDetail(pinned)}
        </ModalDialog>
      )}

      {showTable && (
      <details className="chart__table">
        <summary>数値を表で見る</summary>
        <div className="chart__table-scroll">
          <table>
            <thead>
              <tr>
                <th />
                {series.map((s) => (
                  <th key={s.key} className="chart__num">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                // oxlint-disable-next-line react/no-array-index-key
                <tr key={rowIndex}>
                  <th scope="row">{row.category}</th>
                  {row.cells.map((cell, i) => (
                    <td key={series[i].key} className="chart__num">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      )}
    </section>
  )
}
