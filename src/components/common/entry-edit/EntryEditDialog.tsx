import { commandTipProps } from '../command-keys/commandTip'
import { useEditCommandKeys } from '../command-keys/useEditCommandKeys'
import '../command-keys/commandTip.css'
import { useMemo, useState } from 'react'
import type { JournalEntry, UpdateJournalEntryInput } from '../../../domain/journal/JournalEntry'
import { useDialogFocus } from '../modal-dialog/useDialogFocus'
import { ConfirmDialog } from '../confirm-dialog/ConfirmDialog'
import { JournalEntryEditor, type JournalEditorMaster, type JournalEditorValue, type JournalEntryEditorProps } from '../../journal-entry/JournalEntryEditor'
import { buildEditorValueFromEntry, buildEntryUpdateInput, isEditorValueDirty } from './entryEditModel'
import './EntryEditDialog.css'
import '../../settlement/SplitSettleScreen.css'

/** 注記の末尾に必ず付ける、削除の案内(削除は含めない。決定 2026-12-12-02) */
const DELETE_NOTE = '仕訳の削除は仕訳画面で行います。'

/** 選択欄の「+ 〜を追加」(仕訳画面の詳細パネルと同じ。計画Issue #378)。渡したものだけ出す */
export type EntryEditCreation = Pick<
  JournalEntryEditorProps,
  'onCreateBatch' | 'onRequestCreateCounterparty' | 'onRequestCreateProject' | 'onRequestCreateAccount'
>

export interface EntryEditDialogProps {
  entry: JournalEntry
  master: JournalEditorMaster
  /** 科目・取引先・プロジェクト・精算バッチをその場で作る導線。作るダイアログは呼び出し側が持つ */
  creation?: EntryEditCreation
  /** ボタンの右に出す注記。呼び出し側の画面で保たれるもの(割勘の選択など)を伝えるのに使う。省略時は削除の案内だけ */
  note?: string
  /** 入力が揃ったとき、保存用の入力を渡す。書き込みは呼び出し側が行い、失敗は例外で知らせる(ダイアログの中にエラーを出して開いたままにする) */
  onSave: (input: UpdateJournalEntryInput) => Promise<void>
  /** 保存の成功後、またはキャンセル(破棄の確認を経たもの)で閉じる */
  onClose: () => void
}

/**
 * 「仕訳を編集」ダイアログ(計画Issue #378の割勘タブ・#382で分析・予算・割勘履歴・精算にも共用)。仕訳画面の詳細パネルと同じ入力欄
 * (JournalEntryEditor)で、取引日・摘要・コメント・起票者・科目・取引先・プロジェクト・世帯メンバー・精算バッチ・金額を編集して保存する。
 * 画面の作業(割勘の選択・分担、分析の期間など)を失わないよう、仕訳画面へは移らない。削除は仕訳画面で行うため、「仕訳を削除」は持たない。
 * 未保存の変更があるまま閉じる(キャンセル・Esc)ときは、「変更を破棄しますか?」の確認を出す(計画Issue #237)。
 * 選択欄のポップアップを背面に隠さないよう、ModalDialog ではなく、精算の仕訳の起票ダイアログ(SettleEntryDialog)と同じ作りにする。
 */
export function EntryEditDialog({ entry, master, creation, note, onSave, onClose }: EntryEditDialogProps) {
  const initial = useMemo(() => buildEditorValueFromEntry(entry), [entry])
  const [value, setValue] = useState<JournalEditorValue>(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const dirty = isEditorValueDirty(value, initial)
  const dialogRef = useDialogFocus<HTMLDivElement>()

  const requestClose = () => {
    if (saving) return
    if (dirty) setConfirming(true)
    else onClose()
  }

  const save = async () => {
    const result = buildEntryUpdateInput(value)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError('')
    setSaving(true)
    try {
      await onSave(result.input)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました')
      setSaving(false)
    }
  }

  // 保存は Ctrl+Enter(入力欄の中でも効く)。Esc は、下のダイアログの onKeyDown が破棄の確認つきで扱う(計画Issue #411)
  const commandKeys = useEditCommandKeys({ onSave: saving ? undefined : () => void save() })

  return (
    <div className="entry-edit__backdrop">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="仕訳を編集"
        className="entry-edit"
        // 選択欄のポップアップのEscapeは、選択欄が止める(preventDefault)ので、ここで扱うのはダイアログ自身のEscapeだけ。日本語入力の変換中は対象にしない
        onKeyDown={(event) => {
          commandKeys.onKeyDown(event)
          if (event.key !== 'Escape' || event.defaultPrevented || confirming) return
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          requestClose()
        }}
      >
        <h2 className="entry-edit__title">仕訳を編集</h2>
        <JournalEntryEditor value={value} onChange={setValue} master={master} {...creation} />
        <div className="entry-edit__actions">
          <button type="button" className="split-settle__btn split-settle__btn--primary" disabled={saving} onClick={() => void save()} {...commandTipProps('保存', 'Ctrl+Enter', 'Control+Enter')}>
            保存
          </button>
          <button type="button" className="split-settle__btn" disabled={saving} onClick={requestClose} {...commandTipProps('キャンセル', 'Esc', 'Escape')}>
            キャンセル
          </button>
          <span className="entry-edit__note">{note === undefined ? DELETE_NOTE : `${note}${DELETE_NOTE}`}</span>
          {error !== '' && (
            <p role="alert" className="entry-edit__error">
              {error}
            </p>
          )}
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title="変更を破棄しますか?"
          message="保存していない変更は、元に戻せません。"
          confirmLabel="破棄する"
          cancelLabel="編集を続ける"
          focusConfirm
          onConfirm={() => {
            setConfirming(false)
            onClose()
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
