import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatAmount } from '../../infrastructure/i18n/formatAmount'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'

/** ダイアログに出す、登録済みの似た取引1件(表示用に整えた値) */
export interface SimilarCandidateRow {
  journalEntryId: number
  /** 'YYYY-MM-DD' */
  entryDate: string
  /** でどころ(手入力・外部明細・定期仕訳) */
  source: string
  bookkeeper: string
  memo: string
  comment: string
  amount: number
}

type Props =
  | { mode: 'view'; candidates: readonly SimilarCandidateRow[]; onClose: () => void }
  | {
      mode: 'pick'
      candidates: readonly SimilarCandidateRow[]
      /** 開いたときに選んでいる仕訳(未選択ならnull) */
      chosenId: number | null
      /** 「この仕訳を置き換える」を押したとき、選んだ仕訳のidを渡す */
      onChoose: (journalEntryId: number) => void
      onClose: () => void
    }

/**
 * 似た取引の候補ダイアログ(計画Issue #417、承認済みモックアップ)。登録済みの似た仕訳を、日付・でどころ・起票者・摘要・コメント・金額の表で出す。
 * 'view'は見るだけ。'pick'は「置き換える」で削除する1件を選ぶ(選ぶまで「この仕訳を置き換える」は押せない)。
 */
export function SimilarEntriesDialog(props: Props) {
  const { t } = useTranslation('statementImport')
  const pick = props.mode === 'pick'
  const [chosen, setChosen] = useState<number | null>(props.mode === 'pick' ? props.chosenId : null)

  return (
    <ModalDialog
      title={pick ? t('similarPickTitle') : t('similarViewTitle')}
      width="wide"
      onClose={props.onClose}
      actions={
        props.mode === 'pick' ? (
          <button
            type="button"
            className="modal-dialog__button"
            disabled={chosen === null}
            onClick={() => chosen !== null && props.onChoose(chosen)}
          >
            {t('similarPickConfirm')}
          </button>
        ) : undefined
      }
    >
      {pick && <p>{t('similarPickLead')}</p>}
      <table className="import-table">
        <thead>
          <tr>
            {pick && <th aria-label={t('similarPickColumn')} />}
            <th>{t('similarColDate')}</th>
            <th>{t('similarColSource')}</th>
            <th>{t('similarColBookkeeper')}</th>
            <th>{t('similarColMemo')}</th>
            <th>{t('similarColComment')}</th>
            <th className="import-num">{t('similarColAmount')}</th>
          </tr>
        </thead>
        <tbody>
          {props.candidates.map((c) => (
            <tr key={c.journalEntryId}>
              {pick && (
                <td>
                  <input
                    type="radio"
                    name="similar-pick"
                    aria-label={t('similarPickRow', { memo: c.memo })}
                    checked={chosen === c.journalEntryId}
                    onChange={() => setChosen(c.journalEntryId)}
                  />
                </td>
              )}
              <td className="import-nowrap">{c.entryDate.replaceAll('-', '/')}</td>
              <td>
                <span className="import-tag import-tag--registered">{c.source}</span>
              </td>
              <td>{c.bookkeeper}</td>
              <td>{c.memo}</td>
              <td>{c.comment}</td>
              <td className="import-num">{formatAmount(c.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ModalDialog>
  )
}
