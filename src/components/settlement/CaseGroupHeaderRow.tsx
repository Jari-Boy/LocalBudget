import type { ReactNode } from 'react'
import type { CaseGroupRow } from './buildCaseGroupRows'

/** 案件の階層1段あたりの字下げ(px)。見出しも項目の行も、深さにこの幅を掛けて字下げする */
export const CASE_INDENT = 18

/** 項目の行の先頭の欄の左の余白(px)。深さに応じて字下げする */
export function caseIndent(depth: number): number {
  return 12 + depth * CASE_INDENT
}

export interface CaseGroupHeaderRowProps {
  row: Extract<CaseGroupRow<unknown, unknown>, { kind: 'group' }>
  /** 見出しの名前が占める列の数 */
  labelColSpan: number
  /** 名前の右に並べるセル(合計など)。表の残りの列の分 */
  children?: ReactNode
  onToggle: (key: string) => void
}

/**
 * 精算タブ・履歴タブの一覧の、案件(精算バッチのグループ)の見出しの行(計画Issue #340)。階層の深さに応じて字下げし、
 * 「▾/▸」で、その案件の中(子の案件を含む)を開閉する。名前の横に、中の項目の数を出す。
 */
export function CaseGroupHeaderRow({ row, labelColSpan, children, onToggle }: CaseGroupHeaderRowProps) {
  return (
    <tr className={`split-settle__group-row split-settle__group-row--depth${Math.min(row.depth, 2)}`}>
      <td colSpan={labelColSpan} style={{ paddingLeft: caseIndent(row.depth) }}>
        <button
          type="button"
          className="split-settle__group-toggle"
          aria-expanded={!row.collapsed}
          aria-label={`${row.name}を${row.collapsed ? '開く' : '閉じる'}`}
          onClick={() => onToggle(row.key)}
        >
          <span aria-hidden="true" className="split-settle__group-caret">
            {row.collapsed ? '▸' : '▾'}
          </span>
          <span className="split-settle__group-name">{row.name}</span>
          <span className="split-settle__group-count">{`${row.itemCount}件`}</span>
        </button>
      </td>
      {children}
    </tr>
  )
}
