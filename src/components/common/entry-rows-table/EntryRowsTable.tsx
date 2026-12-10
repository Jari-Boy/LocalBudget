import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { JournalEntrySourceType } from '../../../domain/journal/JournalEntry'
import { JournalLineTableResizeHandle } from '../../journal-entry/JournalLineTableResizeHandle'
import { useJournalLineTableColumns } from '../../journal-entry/useJournalLineTableColumns'
import type { ColumnKey } from '../../journal-entry/journalLineTableColumns'
import { resolveSourceTag } from '../journal-result/journalResultModel'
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
  actions?: { label: string; render: (row: EntryRow) => ReactNode }
  /** 行が無いときの文言 */
  emptyText?: string
}

/**
 * 仕訳の行の共通の表(計画Issue #364)。「日付／でどころ／起票者／摘要／コメント／金額」の6列を、関連仕訳と分析画面の
 * ダイアログで揃える。日付は常に年つき。見出しを押すと 昇順→降順→解除 に並び替わり(共通部品 SortableHeaderCell・tableSort)、
 * 列幅は見出しの右端のつまみで調整してlocalStorageに保存・復元する(明細行単位の表と同じ共通部品。計画Issue #182・#351)。
 * 表示用に整形済みの行だけを受け取り、DB・Repositoryには依存しない。
 */
export function EntryRowsTable({ rows, storageKey, defaultCompare, onOpenRow, actions, emptyText }: EntryRowsTableProps) {
  const { t } = useTranslation('common')
  const [sort, setSort] = useState<TableSort<SortKey> | null>(null)
  const columns = useJournalLineTableColumns(storageKey)
  const { widths } = columns
  const rootRef = useRef<HTMLDivElement>(null)
  const tableWidth = COLUMNS.reduce((sum, key) => sum + widths[key], 0) + (actions ? ACTION_WIDTH : 0)

  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = rootRef.current?.querySelector('table')?.offsetWidth ?? 0
    return shown > 0 ? shown / tableWidth : 1
  }

  if (rows.length === 0) return emptyText ? <div className="entry-rows-table__none">{emptyText}</div> : null

  const sorted = [...rows].sort((a, b) => compareByTableSort(sort, a.id, b.id) || defaultCompare(a, b))
  const direction = (key: SortKey) => (sort?.key === key ? sort.direction : null)
  const label = (key: SortKey) => t(`entryRows.columns.${key}`)

  return (
    <div className="entry-rows-table" ref={rootRef}>
      <table className="entry-rows-table__table" style={{ minWidth: tableWidth }}>
        <colgroup>
          {COLUMNS.map((key) => (
            <col key={key} style={{ width: widths[key] }} />
          ))}
          {actions && <col style={{ width: ACTION_WIDTH }} />}
        </colgroup>
        <thead>
          <tr>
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
              <th scope="col" className="entry-rows-table__actions-head" aria-label={actions.label}>
                <span className="entry-rows-table__sr-only">{actions.label}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const tag = resolveSourceTag(row.sourceType, row.financialInstitutionName)
            return (
              <tr
                key={row.id}
                className={onOpenRow ? 'entry-rows-table__row entry-rows-table__row--open' : 'entry-rows-table__row'}
                onClick={onOpenRow && (() => onOpenRow(row))}
              >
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
                  <td className="entry-rows-table__actions" onClick={(event) => event.stopPropagation()}>
                    {actions.render(row)}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** 操作列の幅(px)。並び替え・列幅の調整の対象にしない固定の幅 */
const ACTION_WIDTH = 48
