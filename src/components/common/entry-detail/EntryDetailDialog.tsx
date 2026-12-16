import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '../../../domain/account/Account'
import type { JournalEntry, JournalLine, JournalLineSide } from '../../../domain/journal/JournalEntry'
import { formatAmount } from '../../../infrastructure/i18n/formatAmount'
import { JournalLineTableResizeHandle } from '../../journal-entry/JournalLineTableResizeHandle'
import { SIDE_COLUMNS } from '../../journal-entry/journalLineTableColumns'
import { useJournalLineTableColumns } from '../../journal-entry/useJournalLineTableColumns'
import '../../journal-entry/JournalLineTable.css'
import { pairLinesBySide } from '../../journal-entry/journalLineTableModel'
import { ImportSourceField } from './ImportSourceField'
import { ModalDialog } from '../modal-dialog/ModalDialog'
import './EntryDetailDialog.css'

export interface EntryDetailDialogProps {
  entry: JournalEntry
  accounts: readonly Pick<Account, 'id' | 'name'>[]
  members: readonly { id: number; name: string }[]
  counterparties: readonly { id: number; name: string }[]
  batches: readonly { id: number; name: string }[]
  projects: readonly { id: number; name: string }[]
  onClose: () => void
  /** 渡すと「この仕訳を編集」ボタンを出す。押すと、その仕訳を編集できる仕訳画面へ移る(計画Issue #339) */
  onEdit?: (entryId: number) => void
  /** 渡すと「この仕訳に移動」ボタンを出す。押すと、その仕訳を仕訳一覧の仕訳単位の表示で開く(計画Issue #391) */
  onNavigate?: (entryId: number) => void
}

const SIDES: readonly JournalLineSide[] = ['debit', 'credit']

/** 列幅の保存先(計画Issue #351)。仕訳一覧の明細行単位の表とは別に持つ */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:entry-detail-column-widths'

/**
 * 仕訳の詳細ダイアログ(計画Issue #153)。割勘履歴・精算バッチ・分析の内訳の仕訳を、仕訳画面へ移動せずに
 * 読み取り専用で確認する(計画Issue #339で共通部品にした)。編集は仕訳画面で行う(「仕訳を編集」で移る)。
 * 概要は日付・摘要・起票者の下の段に、長くなりうるコメントを幅いっぱいで出す。借方・貸方は、仕訳一覧の
 * 「明細行単位」の表と同じく1つの表にして、「借方 | 貸方」の2段見出しの下に、明細行を行番号で対応づけて並べる
 * (列は共通のSIDE_COLUMNS。取引先と精算バッチは1列。計画Issue #351)。横に長いときは枠が横スクロールする。
 * 列幅は見出しの右端のつまみで調整でき(借方と貸方の同じ種類の列は連動)、localStorageに保存して復元する。
 * 操作行は「この仕訳に移動(onNavigate)」「この仕訳を編集(onEdit)」「閉じる」の順で、渡されたものだけを出す。
 * 移動の先は呼び出し側が決める(この部品はルーターに依存しない。計画Issue #391)。
 */
export function EntryDetailDialog({ entry, accounts, members, counterparties, batches, projects, onClose, onEdit, onNavigate }: EntryDetailDialogProps) {
  const { t } = useTranslation('common')
  const nameOf = (list: readonly { id: number; name: string }[], id: number | null) =>
    list.find((item) => item.id === id)?.name ?? ''
  const none = t('entryDetail.none')
  const columns = useJournalLineTableColumns(COLUMN_WIDTHS_STORAGE_KEY)
  const { widths } = columns
  const tableRef = useRef<HTMLTableElement>(null)
  const tableWidth = 2 * SIDE_COLUMNS.reduce((sum, { key }) => sum + widths[key], 0)
  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = tableRef.current?.offsetWidth ?? 0
    return shown > 0 ? shown / tableWidth : 1
  }

  /** 明細行の列の値(SIDE_COLUMNSの並び)。取引先と精算バッチは同じ行に両方付かないので、付いている方を1列に出す */
  const cellsOf = (line: JournalLine | null): string[] =>
    line === null
      ? SIDE_COLUMNS.map(() => '')
      : [
          nameOf(accounts, line.accountId),
          line.counterpartyId !== null ? nameOf(counterparties, line.counterpartyId) : nameOf(batches, line.settlementBatchId),
          nameOf(projects, line.projectId),
          nameOf(members, line.householdMemberId),
          formatAmount(line.amount),
        ]

  const rows = pairLinesBySide(entry.lines)
  const memo = entry.memo === null || entry.memo === '' ? t('entryDetail.noMemo') : entry.memo
  const comment = entry.comment === null || entry.comment === '' ? none : entry.comment

  return (
    <ModalDialog
      title={t('entryDetail.title')}
      width="wide"
      onClose={onClose}
      actions={
        (onNavigate || onEdit) && (
          <>
            {onNavigate && (
              <button type="button" className="modal-dialog__button" onClick={() => onNavigate(entry.id)}>
                {t('entryDetail.navigate')}
              </button>
            )}
            {onEdit && (
              <button type="button" className="modal-dialog__button" onClick={() => onEdit(entry.id)}>
                {t('entryDetail.edit')}
              </button>
            )}
          </>
        )
      }
    >
      <dl className="entry-detail__summary">
        <div className="entry-detail__summary-item">
          <dt>{t('entryDetail.date')}</dt>
          <dd>{entry.entryDate.replaceAll('-', '/')}</dd>
        </div>
        <div className="entry-detail__summary-item">
          <dt>{t('entryDetail.memo')}</dt>
          <dd>{memo}</dd>
        </div>
        <div className="entry-detail__summary-item">
          <dt>{t('entryDetail.bookkeeper')}</dt>
          <dd>{nameOf(members, entry.householdMemberId) || none}</dd>
        </div>
        <div className="entry-detail__summary-item entry-detail__summary-item--full">
          <dt>{t('entryDetail.comment')}</dt>
          <dd className="entry-detail__comment">{comment}</dd>
        </div>
        <ImportSourceField entryId={entry.id} />
      </dl>
      {/* 横に長いので、キーボードでもスクロールできるようにする */}
      <div className="entry-detail__scroll" tabIndex={0}>
        <table ref={tableRef} className="entry-detail__table" style={{ minWidth: tableWidth }}>
          <colgroup>
            {SIDES.flatMap((side) => SIDE_COLUMNS.map(({ key }) => <col key={`${side}-${key}`} style={{ width: widths[key] }} />))}
          </colgroup>
          <thead>
            <tr className="entry-detail__group-head">
              {SIDES.map((side) => (
                <th key={side} colSpan={SIDE_COLUMNS.length} scope="colgroup" className={side === 'credit' ? 'entry-detail__credit-start' : undefined}>
                  {t(`entryDetail.side.${side}`)}
                </th>
              ))}
            </tr>
            <tr>
              {SIDES.flatMap((side) =>
                SIDE_COLUMNS.map(({ key }, i) => (
                  <th
                    key={`${side}-${key}`}
                    scope="col"
                    className={[key === 'amount' ? 'entry-detail__num' : '', side === 'credit' && i === 0 ? 'entry-detail__credit-start' : '']
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {t(`entryDetail.columns.${key}`)}
                    <JournalLineTableResizeHandle
                      label={t('entryDetail.columnWidth', { side: t(`entryDetail.side.${side}`), column: t(`entryDetail.columns.${key}`) })}
                      value={widths[key]}
                      getScale={getScale}
                      onResize={(width) => columns.resizeTo(key, width)}
                      onCommit={columns.commit}
                      onReset={() => columns.resetColumn(key)}
                    />
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((pair, rowIndex) => (
              <tr key={pair.debit?.id ?? pair.credit?.id ?? rowIndex}>
                {SIDES.flatMap((side) =>
                  cellsOf(pair[side]).map((value, i) => (
                    <td
                      key={`${side}-${SIDE_COLUMNS[i].key}`}
                      className={[
                        i === 0 ? 'entry-detail__account' : '',
                        SIDE_COLUMNS[i].key === 'amount' ? 'entry-detail__num' : '',
                        side === 'credit' && i === 0 ? 'entry-detail__credit-start' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {value}
                    </td>
                  )),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ModalDialog>
  )
}
