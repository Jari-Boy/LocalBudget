import { commandTipProps } from '../common/command-keys/commandTip'
import { useDialogFocus } from '../common/modal-dialog/useDialogFocus'
import { useEditCommandKeys } from '../common/command-keys/useEditCommandKeys'
import '../common/command-keys/commandTip.css'
import { useState } from 'react'
import type { CreateJournalEntryInput } from '../../domain/journal/JournalEntry'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { JournalEntryEditor, type JournalEditorMaster, type JournalEditorValue, type JournalEntryEditorProps } from '../journal-entry/JournalEntryEditor'
import { buildSettleEntryInput, SETTLEMENT_LINE_KEY, type SettleEntryBuildParams } from './settleEntryForm'
import './SettleEntryDialog.css'
import './SplitSettleScreen.css'

export interface SettleEntryDialogProps {
  batchName: string
  /** 精算の向き(「未収金を減らす」など) */
  directionLabel: string
  /** 精算バッチの組(「夫 × 妻」)。精算バッチ一覧の「組」と同じ表記 */
  pairText: string
  /** 精算する残高(絶対値) */
  balance: number
  /** 入力欄の初期値(buildSettleEntryInitialValue) */
  initialValue: JournalEditorValue
  master: JournalEditorMaster
  /** 選択欄の「+ 〜を追加」(科目・取引先・プロジェクト・精算バッチ)。渡したものだけ出す。作るダイアログは呼び出し側が持つ */
  creation?: Pick<JournalEntryEditorProps, 'onRequestCreateAccount' | 'onRequestCreateCounterparty' | 'onRequestCreateProject' | 'onCreateBatch'>
  /** 起票時に精算バッチの行を固定値へ戻すための値 */
  buildParams: SettleEntryBuildParams
  submitting: boolean
  /** 起票の書き込みに失敗した理由。ダイアログの中に出す */
  error: string
  /** 入力が揃ったとき、組み立てた仕訳の入力を渡す。書き込みと閉じる操作は呼び出し側が行う */
  onSubmit: (input: CreateJournalEntryInput) => void
  onClose: () => void
}

/**
 * 精算タブの「+ 精算の仕訳を起票」で開くダイアログ(計画Issue #341、承認済みモックアップ)。仕訳画面の新規仕訳と同じ入力欄
 * (JournalEntryEditor)で、摘要・起票者・世帯メンバー・プロジェクト・取引先・複数行まで入力できる。精算バッチの行
 * (未収金・未払金の行)は、科目・精算バッチ・世帯メンバー(相手)を固定し、金額は編集できる。押すと、選んだ精算バッチに
 * 紐づいた仕訳を起票する。選択欄のポップアップを背面に隠さないよう、ModalDialog ではなく、定期仕訳の作成ダイアログと同じ作りにする。
 */
export function SettleEntryDialog({
  batchName,
  directionLabel,
  pairText,
  balance,
  initialValue,
  master,
  creation,
  buildParams,
  submitting,
  error,
  onSubmit,
  onClose,
}: SettleEntryDialogProps) {
  const [value, setValue] = useState(initialValue)
  const [validationError, setValidationError] = useState('')

  const submit = () => {
    const result = buildSettleEntryInput(value, buildParams)
    if (!result.ok) {
      setValidationError(result.error)
      return
    }
    setValidationError('')
    onSubmit(result.input)
  }
  const shownError = validationError || error
  // 起票は Ctrl+Enter(入力欄の中でも効く)。Esc は下のダイアログの onKeyDown が扱う(計画Issue #411)
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const commandKeys = useEditCommandKeys({ onSave: submitting ? undefined : submit })

  return (
    <div className="settle-entry__backdrop">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="精算の仕訳を起票"
        className="settle-entry"
        // 選択欄のポップアップのEscapeは、選択欄が止める(伝わらない)ので、ここに届くのはダイアログ自身のEscapeだけ
        onKeyDown={(event) => {
          commandKeys.onKeyDown(event)
          if (event.key === 'Escape' && !submitting) onClose()
        }}
      >
        <h2 className="settle-entry__title">精算の仕訳を起票</h2>
        <dl className="settle-entry__context" aria-label="精算バッチ">
          <div className="settle-entry__context-item">
            <dt>精算バッチ</dt>
            <dd>{batchName}</dd>
          </div>
          <div className="settle-entry__context-item">
            <dt>方向</dt>
            <dd>{directionLabel}</dd>
          </div>
          <div className="settle-entry__context-item">
            <dt>組</dt>
            <dd>{pairText}</dd>
          </div>
          <div className="settle-entry__context-item">
            <dt>精算する残高</dt>
            <dd>{formatCurrency(balance, 'JPY')}</dd>
          </div>
          <span className="settle-entry__lock-note">精算バッチの行は、科目・精算バッチ・世帯メンバーを固定しています(金額は変えられます)</span>
        </dl>

        <JournalEntryEditor value={value} onChange={setValue} master={master} lockedLineKeys={[SETTLEMENT_LINE_KEY]} {...creation} />

        <div className="settle-entry__actions">
          <button type="button" className="split-settle__btn split-settle__btn--primary" disabled={submitting} onClick={submit} {...commandTipProps('起票してバッチに紐付け', 'Ctrl+Enter', 'Control+Enter')}>
            起票してバッチに紐付け
          </button>
          <button type="button" className="split-settle__btn" disabled={submitting} onClick={onClose} {...commandTipProps('キャンセル', 'Esc', 'Escape')}>
            キャンセル
          </button>
          {shownError !== '' && (
            <p role="alert" className="settle-entry__error">
              {shownError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
