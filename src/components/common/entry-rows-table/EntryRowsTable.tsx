import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { JournalEntrySourceType } from '../../../domain/journal/JournalEntry'
import { JournalLineTableResizeHandle } from '../../journal-entry/JournalLineTableResizeHandle'
import { useJournalLineTableColumns } from '../../journal-entry/useJournalLineTableColumns'
import type { ColumnKey } from '../../journal-entry/journalLineTableColumns'
import { resolveSourceTag } from '../journal-result/journalResultModel'
import { createRangeSelection, useRangeAnchor } from '../range-selection/useRangeSelection'
import { SortableHeaderCell } from '../table-sort/SortableHeaderCell'
import { compareByTableSort, cycleTableSort, textSortValue, type SortValue, type TableSort } from '../table-sort/tableSort'
import './EntryRowsTable.css'

/** 表の1行(表示用に整形済み)。関連仕訳は仕訳、分析は仕訳の明細行が1行になる */
export interface EntryRow {
  /** 行を見分けるid(並び替えの値を覚えるために使う) */
  id: number | string
  /** YYYY-MM-DD */
  date: string
  sourceType: JournalEntrySourceType
  /** 取り込んだ金融機関名。取込済みで分かる仕訳だけ(出どころのタグの文言になる) */
  financialInstitutionName: string | null
  /** 起票者の名前 */
  memberName: string
  memo: string | null
  comment: string | null
  /** 並び替えに使う金額 */
  amount: number
  /** 画面に出す金額(通貨・符号の表記は呼び出し側が決める) */
  amountText: string
}

type SortKey = 'date' | 'source' | 'member' | 'memo' | 'comment' | 'amount'

const COLUMNS: readonly SortKey[] = ['date', 'source', 'member', 'memo', 'comment', 'amount']

function sortValueOf(key: SortKey, row: EntryRow): SortValue {
  switch (key) {
    case 'date':
      return row.date
    case 'source':
      return resolveSourceTag(row.sourceType, row.financialInstitutionName).label
    case 'member':
      return textSortValue(row.memberName)
    case 'memo':
      return textSortValue(row.memo ?? '')
    case 'comment':
      return textSortValue(row.comment ?? '')
    case 'amount':
      return row.amount
  }
}

export interface EntryRowsTableProps {
  rows: readonly EntryRow[]
  /** 列幅の保存先(localStorageのキー)。表ごとに別のキーを渡す */
  storageKey: string
  /** 並び替えをしていないときの順(同じ値のときの順にも使う) */
  defaultCompare: (a: EntryRow, b: EntryRow) => number
  /** 渡すと、行(摘要のボタン)を押せるようにする。押すとその行を渡して呼ぶ */
  onOpenRow?: (row: EntryRow) => void
  /** 渡すと、末尾に操作の列を足す(並び替え・列幅の対象にしない)。操作を押しても行は開かない */
  actions?: {
    label: string
    render: (row: EntryRow) => ReactNode
    /** trueなら、見出しの文言を画面に出す(「理由」など、中身が文言の列に使う。省略時は読み上げ専用。計画Issue #410) */
    showLabel?: boolean
    /** 列の幅(px)。省略時は48(「⋯」ボタン1つ分) */
    width?: number
  }
  /** 行が無いときの文言 */
  emptyText?: string
  /** 渡すと、表の下に合計行を足す(ラベルは左、金額は金額の列。計画Issue #409)。行が無いときは出さない */
  footer?: { label: string; amountText: string }
  /**
   * 渡すと、先頭にチェック列(行ごとのチェックボックスと、見出しの全選択・全解除)を足す(計画Issue #371)。
   * Shift+クリックの範囲(画面に見えている並びの順)・Ctrl/Cmd+クリックの個別切り替えは共通フック(useRangeSelection)が決める。
   * 選択の状態そのものは呼び出し側が持つ。渡さなければ、これまでと同じ表のまま
   */
  selection?: {
    selectedIds: readonly (number | string)[]
    onChange: (ids: (number | string)[]) => void
    /** 見出しのチェックボックスの名前(どの表の全選択か分かる文言) */
    allLabel: string
    /** 行のチェックボックスの名前(どの行か分かる文言) */
    rowLabel: (row: EntryRow) => string
  }
}

/**
 * 仕訳の行の共通の表(計画Issue #364)。「日付／でどころ／起票者／摘要／コメント／金額」の6列を、関連仕訳と分析画面の
 * ダイアログで揃える。日付は常に年つき。見出しを押すと 昇順→降順→解除 に並び替わり(共通部品 SortableHeaderCell・tableSort)、
 * 列幅は見出しの右端のつまみで調整してlocalStorageに保存・復元する(明細行単位の表と同じ共通部品。計画Issue #182・#351)。
 * 表示用に整形済みの行だけを受け取り、DB・Repositoryには依存しない。
 */
export function EntryRowsTable({ rows, storageKey, defaultCompare, onOpenRow, actions, emptyText, footer, selection }: EntryRowsTableProps) {
  const { t } = useTranslation('common')
  const [sort, setSort] = useState<TableSort<SortKey> | null>(null)
  const columns = useJournalLineTableColumns(storageKey)
  const { widths } = columns
  const rootRef = useRef<HTMLDivElement>(null)
  const rangeAnchor = useRangeAnchor<number | string>()
  const allBoxRef = useRef<HTMLInputElement>(null)
  const tableWidth =
    COLUMNS.reduce((sum, key) => sum + widths[key], 0) + (actions ? (actions.width ?? ACTION_WIDTH) : 0) + (selection ? CHECK_WIDTH : 0)
  const selectedCount = selection ? rows.filter((row) => selection.selectedIds.includes(row.id)).length : 0
  const allSelected = rows.length > 0 && selectedCount === rows.length
  const someSelected = selectedCount > 0 && !allSelected

  // 一部だけ選ばれているときは、見出しのチェックを中間表示にする(indeterminate は属性では指定できない)
  useEffect(() => {
    if (allBoxRef.current) allBoxRef.current.indeterminate = someSelected
  })

  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = rootRef.current?.querySelector('table')?.offsetWidth ?? 0
    return shown > 0 ? shown / tableWidth : 1
  }

  if (rows.length === 0) return emptyText ? <div className="entry-rows-table__none">{emptyText}</div> : null

  const sorted = [...rows].sort((a, b) => compareByTableSort(sort, a.id, b.id) || defaultCompare(a, b))
  const direction = (key: SortKey) => (sort?.key === key ? sort.direction : null)
  const label = (key: SortKey) => t(`entryRows.columns.${key}`)
  const range = selection
    ? createRangeSelection(rangeAnchor, {
        order: sorted.map((row) => row.id),
        selected: selection.selectedIds,
        onChange: selection.onChange,
      })
    : null

  return (
    <div className="entry-rows-table" ref={rootRef}>
      <table className="entry-rows-table__table" style={{ minWidth: tableWidth }}>
        <colgroup>
          {selection && <col style={{ width: CHECK_WIDTH }} />}
          {COLUMNS.map((key) => (
            <col key={key} style={{ width: widths[key] }} />
          ))}
          {actions && <col style={{ width: actions.width ?? ACTION_WIDTH }} />}
        </colgroup>
        <thead>
          <tr>
            {selection && (
              <th scope="col" className="entry-rows-table__check-head">
                <input
                  ref={allBoxRef}
                  type="checkbox"
                  className="entry-rows-table__check"
                  aria-label={selection.allLabel}
                  checked={allSelected}
                  onChange={() => selection.onChange(allSelected ? [] : sorted.map((row) => row.id))}
                />
              </th>
            )}
            {COLUMNS.map((key) => (
              <SortableHeaderCell
                key={key}
                label={label(key)}
                direction={direction(key)}
                onSort={() => setSort(cycleTableSort(sort, key, rows, sortValueOf, (row) => row.id))}
                className={key === 'amount' ? 'entry-rows-table__num' : undefined}
                scope="col"
              >
                <JournalLineTableResizeHandle
                  label={t('entryRows.columnWidth', { name: label(key) })}
                  value={widths[key]}
                  getScale={getScale}
                  onResize={(width) => columns.resizeTo(key satisfies ColumnKey, width)}
                  onCommit={columns.commit}
                  onReset={() => columns.resetColumn(key)}
                />
              </SortableHeaderCell>
            ))}
            {actions && (
              <th scope="col" className={`entry-rows-table__actions-head${actions.showLabel ? ' entry-rows-table__actions--text' : ''}`} aria-label={actions.label}>
                {actions.showLabel ? actions.label : <span className="entry-rows-table__sr-only">{actions.label}</span>}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const tag = resolveSourceTag(row.sourceType, row.financialInstitutionName)
            const selected = selection?.selectedIds.includes(row.id) ?? false
            const className = [
              'entry-rows-table__row',
              onOpenRow ? 'entry-rows-table__row--open' : '',
              selected ? 'entry-rows-table__row--selected' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <tr key={row.id} className={className} onClick={onOpenRow && (() => onOpenRow(row))}>
                {selection && range && (
                  <td className="entry-rows-table__check-cell" onClick={(event) => event.stopPropagation()}>
                    <input
                      type="checkbox"
                      className="entry-rows-table__check"
                      aria-label={selection.rowLabel(row)}
                      checked={selected}
                      {...range.checkboxProps(row.id)}
                    />
                  </td>
                )}
                <td className="entry-rows-table__date">{row.date.replaceAll('-', '/')}</td>
                <td>
                  <span className="journal-line-table__tag" style={{ background: tag.bg, color: tag.fg }}>
                    {tag.label}
                  </span>
                </td>
                <td>{row.memberName}</td>
                <td className="entry-rows-table__memo">
                  {onOpenRow ? (
                    <button type="button" className="entry-rows-table__memo-button">
                      <span data-testid="entry-row-memo">{row.memo ?? ''}</span>
                    </button>
                  ) : (
                    <span data-testid="entry-row-memo">{row.memo ?? ''}</span>
                  )}
                </td>
                <td className="entry-rows-table__comment">{row.comment === null || row.comment === '' ? '—' : row.comment}</td>
                <td className="entry-rows-table__num">{row.amountText}</td>
                {actions && (
                  <td className={`entry-rows-table__actions${actions.showLabel ? ' entry-rows-table__actions--text' : ''}`} onClick={(event) => event.stopPropagation()}>
                    {actions.render(row)}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
        {footer && (
          <tfoot>
            <tr className="entry-rows-table__footer">
              <td colSpan={COLUMNS.length - 1 + (selection ? 1 : 0)}>{footer.label}</td>
              <td className="entry-rows-table__num">{footer.amountText}</td>
              {actions && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

/** 操作列の幅(px)。並び替え・列幅の調整の対象にしない固定の幅 */
const ACTION_WIDTH = 48

/** チェック列の幅(px)。並び替え・列幅の調整の対象にしない固定の幅 */
const CHECK_WIDTH = 44
