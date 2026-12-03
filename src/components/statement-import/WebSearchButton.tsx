import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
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
 * ダイアログは、開くとフォーカスを「キャンセル」へ移し、Tabを中で巡回させ、Escapeを中で処理(画面の選択の全解除へ渡さない)し、
 * 閉じたら虫眼鏡へフォーカスを戻す(計画Issue #334の評価の指摘)。
 * リンクではなくボタンなので、確認を挟める。親(表の行)のクリックには伝えない。
 */
export function WebSearchButton({ description }: WebSearchButtonProps) {
  const { t } = useTranslation('statementImport')
  const [confirming, setConfirming] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const openSearch = () => {
    window.open(buildWebSearchUrl(description), '_blank', 'noopener,noreferrer')
  }

  // 開いたら安全側の「キャンセル」へフォーカスを移し、閉じたら虫眼鏡のボタンへ戻す(背面の操作を残さない)
  useEffect(() => {
    if (!confirming) return
    cancelRef.current?.focus()
    const trigger = triggerRef.current
    return () => trigger?.focus()
  }, [confirming])

  /**
   * ダイアログ内のキー操作。EscapeはここでキャンセルにしてpreventDefaultする(画面の「Escで選択を全解除」に渡さない。
   * フォーカスがダイアログの中にあるので、画面側もダイアログ内のEscapeとして何もしない)。Tabは中のボタンだけを巡回する。
   */
  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setConfirming(false)
      return
    }
    if (event.key !== 'Tab') return
    const buttons = Array.from(dialogRef.current?.querySelectorAll('button') ?? [])
    if (buttons.length === 0) return
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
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
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="web-search-confirm-title"
            className="unsaved-dialog web-search-confirm"
            onKeyDown={handleDialogKeyDown}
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
              <button ref={cancelRef} type="button" className="unsaved-dialog__button" onClick={() => setConfirming(false)}>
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
