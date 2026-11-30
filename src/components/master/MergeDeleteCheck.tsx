import { useTranslation } from 'react-i18next'
import './master.css'

export interface MergeDeleteCheckProps {
  checked: boolean
  onChange: (checked: boolean) => void
  /** 統合元の名称(注記に出す) */
  sourceNames: string
  disabled?: boolean
}

/**
 * 統合パネルの「統合元を削除する」チェック(計画Issue #315)。科目・プロジェクト・取引先の統合パネルで共通に使う。
 * オンのときは、統合元がマスタから削除されることを注記で示す(既定はオン。値の状態は呼び出し側が持つ)。
 */
export function MergeDeleteCheck({ checked, onChange, sourceNames, disabled }: MergeDeleteCheckProps) {
  const { t } = useTranslation('master')
  return (
    <>
      <label className="master-check">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {t('bulk.mergeDeleteLabel')}
      </label>
      {checked && <p className="master-note">{t('bulk.mergeDeleteNote', { sources: sourceNames })}</p>}
    </>
  )
}
