import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import './TreeSearchInput.css'

export interface TreeSearchInputProps {
  value: string
  onChange: (value: string) => void
  /** 検索対象の呼び名(例: 「科目」「取引先」)。aria-labelは「〜を検索」になる */
  leafLabel: string
}

/**
 * ツリー表の検索欄(計画Issue #219)。科目・取引先・世帯メンバー・プロジェクトのマスタ画面で共通に使い、
 * 入力した文字列で名称・表示列に一致する行だけに絞り込む(絞り込み自体は filterTreeNodes)。
 * 文字が入っているときは、右端に「検索を解除」の×ボタンを出す(計画Issue #322)。
 */
export function TreeSearchInput({ value, onChange, leafLabel }: TreeSearchInputProps) {
  const { t } = useTranslation('master')
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div className="tree-search">
      <input
        ref={inputRef}
        className="master-field__control tree-search__input"
        aria-label={t('treeSearch.label', { leaf: leafLabel })}
        placeholder={t('treeSearch.placeholder')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value !== '' && (
        <button
          type="button"
          className="tree-search__clear"
          aria-label={t('treeSearch.clear')}
          title={t('treeSearch.clear')}
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <line x1="6" y1="6" x2="18" y2="18" />
            <line x1="18" y1="6" x2="6" y2="18" />
          </svg>
        </button>
      )}
    </div>
  )
}
