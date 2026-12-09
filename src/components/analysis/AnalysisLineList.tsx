import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { JournalLineTableResizeHandle } from '../journal-entry/JournalLineTableResizeHandle'
import { useJournalLineTableColumns } from '../journal-entry/useJournalLineTableColumns'
import type { ColumnKey } from '../journal-entry/journalLineTableColumns'
import '../journal-entry/JournalLineTable.css'
import { SortableHeaderCell } from '../common/table-sort/SortableHeaderCell'
import { compareByTableSort, cycleTableSort, textSortValue, type SortValue, type TableSort } from '../common/table-sort/tableSort'
import { signedYen, yen } from './analysisFormat'

/** 内訳の1区画(例: 「費用」の仕訳行)。合計は、グラフの金額と一致する。 */
export interface AnalysisLineSection {
  key: string
  name: string
  lines: readonly AnalysisLine[]
  /** 符号つきで表示する(純資産の増減など) */
  signed?: boolean
  /** 日付に年も出す。省略時は、行が複数の年にまたがるときだけ年を出す */
  withYear?: boolean
}

/** ホバーで出す行の数(金額の大きい順) */
export const TOOLTIP_LINE_COUNT = 5

const byAmountDesc = (a: AnalysisLine, b: AnalysisLine) => Math.abs(b.amount) - Math.abs(a.amount) || a.date.localeCompare(b.date)

const byNewest = (a: AnalysisLine, b: AnalysisLine) => b.date.localeCompare(a.date) || b.entryId - a.entryId || a.lineId - b.lineId

const spansYears = (lines: readonly AnalysisLine[]) => new Set(lines.map((l) => l.date.slice(0, 4))).size > 1

const total = (lines: readonly AnalysisLine[]) => lines.reduce((sum, l) => sum + l.amount, 0)

const dateText = (line: AnalysisLine, withYear: boolean) => (withYear ? line.date : line.date.slice(5)).replaceAll('-', '/')

export interface AnalysisLineSectionsProps {
  sections: readonly AnalysisLineSection[]
  /** 渡すと、金額の大きい順にこの行数だけを出し、残りは「ほかN行」にする(ホバー用。表にしない)。省略時は全行を表で出す(ダイアログ用) */
  limit?: number
  /** 渡すと、ダイアログの表の行を押せるようにする(押すと仕訳の詳細を出す) */
  onOpenLine?: (line: AnalysisLine) => void
}

/** 区画の見出し(名前・合計・行数)。ホバーとダイアログで共通 */
function SectionTitle({ section, lines }: { section: AnalysisLineSection; lines: readonly AnalysisLine[] }) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis-lines__title">
      {t('charts.lines.sectionTitle', {
        name: section.name,
        amount: section.signed ? signedYen(total(lines)) : yen(total(lines)),
        count: lines.length,
      })}
    </div>
  )
}

/** ホバー用: 金額の大きい順の上位の行を、日付・摘要・科目・金額の1行ずつで出す(表にしない) */
function HoverSections({ sections, limit }: { sections: readonly AnalysisLineSection[]; limit: number }) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis-lines">
      {sections.map((section) => {
        const sorted = [...section.lines].sort(byAmountDesc)
        const withYear = section.withYear ?? spansYears(sorted)
        const shown = sorted.slice(0, limit)
        const rest = sorted.length - shown.length
        return (
          <div key={section.key} className="analysis-lines__section">
            <SectionTitle section={section} lines={sorted} />
            {shown.map((line) => (
              <div key={line.lineId} className="analysis-lines__hover-row">
                <span className="analysis-lines__date">{dateText(line, withYear)}</span>
                <span className="analysis-lines__memo-cell">
                  <span data-testid="analysis-line-memo">{line.memo ?? ''}</span>
                  <span className="analysis-lines__account"> ・{line.accountName}</span>
                </span>
                <span className="analysis__num">{section.signed ? signedYen(line.amount) : yen(line.amount)}</span>
              </div>
            ))}
            {sorted.length === 0 && <div className="analysis-lines__none">{t('charts.lines.none')}</div>}
            {sorted.length > 0 && (
              <div className="analysis-lines__more">
                {rest > 0 ? `${t('charts.lines.more', { count: rest })} ・ ` : ''}
                {t('charts.lines.pinHint')}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

type SortKey = 'date' | 'memo' | 'comment' | 'amount'

const COLUMNS: readonly SortKey[] = ['date', 'memo', 'comment', 'amount']

/** 列幅の保存先(計画Issue #351)。仕訳一覧の明細行単位の表とは別に持つ */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:analysis-lines-column-widths'

/** 見出しを押した時点の、列ごとの並び替えの値 */
function sortValueOf(key: SortKey, line: AnalysisLine): SortValue {
  switch (key) {
    case 'date':
      return line.date
    case 'memo':
      return textSortValue(line.memo ?? '')
    case 'comment':
      return textSortValue(line.comment ?? '')
    case 'amount':
      return line.amount
  }
}

/**
 * ダイアログ用: 区画ごとに「日付／摘要／コメント／金額」の表を出す。既定は日付の新しい順で、見出しを押すと
 * 昇順→降順→解除に切り替わる(並び替えは全区画で共通)。1行の科目・取引先だけでは相手側が分からないため列にせず、
 * 科目は区画の見出しが示す。行(onOpenLine があるとき)を押すと仕訳の詳細を開く。列幅は見出しの右端のつまみで調整でき、
 * 全区画で共通、localStorageに保存して復元する(仕訳一覧の明細行単位の表と同じ共通部品。計画Issue #351)。
 */
function TableSections({ sections, onOpenLine }: { sections: readonly AnalysisLineSection[]; onOpenLine?: (line: AnalysisLine) => void }) {
  const { t } = useTranslation('analysis')
  const [sort, setSort] = useState<TableSort<SortKey> | null>(null)
  const columns = useJournalLineTableColumns(COLUMN_WIDTHS_STORAGE_KEY)
  const { widths } = columns
  const rootRef = useRef<HTMLDivElement>(null)
  const tableWidth = COLUMNS.reduce((sum, key) => sum + widths[key], 0)
  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = rootRef.current?.querySelector('table')?.offsetWidth ?? 0
    return shown > 0 ? shown / tableWidth : 1
  }
  const allLines = sections.flatMap((section) => section.lines)
  const direction = (key: SortKey) => (sort?.key === key ? sort.direction : null)
  const order = (a: AnalysisLine, b: AnalysisLine) => compareByTableSort(sort, a.lineId, b.lineId) || byNewest(a, b)

  return (
    <div className="analysis-lines" ref={rootRef}>
      {sections.map((section) => {
        const sorted = [...section.lines].sort(order)
        const withYear = section.withYear ?? spansYears(sorted)
        return (
          <div key={section.key} className="analysis-lines__section">
            <SectionTitle section={section} lines={sorted} />
            {sorted.length === 0 ? (
              <div className="analysis-lines__none">{t('charts.lines.none')}</div>
            ) : (
              <table className="analysis-lines__table" style={{ minWidth: tableWidth }}>
                <colgroup>
                  {COLUMNS.map((key) => (
                    <col key={key} style={{ width: widths[key] }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {COLUMNS.map((key) => (
                      <SortableHeaderCell
                        key={key}
                        label={t(`charts.lines.columns.${key}`)}
                        direction={direction(key)}
                        onSort={() => setSort(cycleTableSort(sort, key, allLines, sortValueOf, (line) => line.lineId))}
                        className={key === 'amount' ? 'analysis-lines__num' : undefined}
                        scope="col"
                      >
                        <JournalLineTableResizeHandle
                          label={t('charts.lines.columnWidth', { name: t(`charts.lines.columns.${key}`) })}
                          value={widths[key]}
                          getScale={getScale}
                          onResize={(width) => columns.resizeTo(key satisfies ColumnKey, width)}
                          onCommit={columns.commit}
                          onReset={() => columns.resetColumn(key)}
                        />
                      </SortableHeaderCell>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((line) => (
                    <tr
                      key={line.lineId}
                      className={onOpenLine ? 'analysis-lines__row analysis-lines__row--open' : 'analysis-lines__row'}
                      onClick={onOpenLine && (() => onOpenLine(line))}
                    >
                      <td className="analysis-lines__date">{dateText(line, withYear)}</td>
                      <td className="analysis-lines__memo-cell">
                        {onOpenLine ? (
                          <button type="button" className="analysis-lines__memo-button">
                            <span data-testid="analysis-line-memo">{line.memo ?? ''}</span>
                          </button>
                        ) : (
                          <span data-testid="analysis-line-memo">{line.memo ?? ''}</span>
                        )}
                      </td>
                      <td className="analysis-lines__comment">{line.comment === null || line.comment === '' ? '—' : line.comment}</td>
                      <td className="analysis-lines__num">{section.signed ? signedYen(line.amount) : yen(line.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )
      })}
    </div>
  )
}

/**
 * グラフ・内訳の「対象の仕訳行」(計画Issue #155)。区画ごとに見出し(名前・合計・行数)と行を出す。
 * ホバー用はlimit行(金額順の上位)と「ほかN行・クリックで全行を表示」を行で出し、ダイアログ用は全行を表で出す
 * (日付の新しい順、列見出しで並び替え。行を押すと仕訳の詳細を出す。計画Issue #339・#351。仕訳一覧へは移動しない)。DB非依存。
 */
export function AnalysisLineSections({ sections, limit, onOpenLine }: AnalysisLineSectionsProps) {
  return limit === undefined ? <TableSections sections={sections} onOpenLine={onOpenLine} /> : <HoverSections sections={sections} limit={limit} />
}
