import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildWebSearchUrl } from '../../domain/statement-import/buildWebSearchUrl'
import { SearchIcon } from '../icons/ActionIcons'
import { hasConfirmedWebSearch, markWebSearchConfirmed } from './webSearchConsent'
import '../common/unsaved-changes/UnsavedChangesDialog.css'
import './WebSearchButton.css'

export interface WebSearchButtonProps {
  /** 検索する摘要 */
  description: string
}

/**
 * 明細取込の摘要の右の虫眼鏡(計画Issue #283、確認は計画Issue #334 項目4)。押したときだけ、摘要をGoogleの検索として
 * 新しいタブ(noopener,noreferrer)で開く。摘要には振込先の個人名や番号が含まれうるため、初めて押したときは
 * 「摘要をGoogleに送ります」の確認ダイアログを出し、同意してから開く(同意はこのブラウザに記録し、以後は確認なしで開く)。
 * キャンセル(ボタン・Escape)では開かず、記録もしない。画面を表示しただけでは何も送らない。
 * リンクではなくボタンなので、確認を挟める。親(表の行)のクリックには伝えない。
 */
export function WebSearchButton({ description }: WebSearchButtonProps) {
  const { t } = useTranslation('statementImport')
  const [confirming, setConfirming] = useState(false)

  const openSearch = () => {
    window.open(buildWebSearchUrl(description), '_blank', 'noopener,noreferrer')
  }

  useEffect(() => {
    if (!confirming) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirming(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirming])

  return (
    <>
      <button
        type="button"
        className="import-icon-btn import-web-search"
        aria-label={t('webSearchLabel', { desc: description })}
        title={t('webSearchTitle')}
        onClick={(event) => {
          event.stopPropagation()
          if (hasConfirmedWebSearch()) openSearch()
          else setConfirming(true)
        }}
      >
        <SearchIcon />
      </button>
      {confirming && (
        <div className="unsaved-dialog__backdrop" onClick={(event) => event.stopPropagation()}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="web-search-confirm-title"
            className="unsaved-dialog web-search-confirm"
          >
            <h2 id="web-search-confirm-title" className="unsaved-dialog__title">
              {t('webSearchConfirm.title')}
            </h2>
            <div className="unsaved-dialog__message">
              <p>{t('webSearchConfirm.searching', { desc: description })}</p>
              <p>{t('webSearchConfirm.sent')}</p>
            </div>
            <div className="web-search-confirm__note">
              <div className="web-search-confirm__note-title">{t('webSearchConfirm.noteTitle')}</div>
              <ul>
                <li>{t('webSearchConfirm.notePersonal')}</li>
                <li>{t('webSearchConfirm.noteHistory')}</li>
                <li>{t('webSearchConfirm.noteOnlyThis')}</li>
              </ul>
            </div>
            <p className="web-search-confirm__once">{t('webSearchConfirm.once')}</p>
            <div className="unsaved-dialog__actions">
              <button type="button" className="unsaved-dialog__button" onClick={() => setConfirming(false)}>
                {t('webSearchConfirm.cancel')}
              </button>
              <button
                type="button"
                className="unsaved-dialog__button unsaved-dialog__button--primary"
                onClick={() => {
                  markWebSearchConfirmed()
                  setConfirming(false)
                  openSearch()
                }}
              >
                {t('webSearchConfirm.submit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
