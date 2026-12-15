/**
 * 分析系の仕訳行ダイアログの幅(計画Issue #407)のテスト。
 * 分析の財務諸表・月次の推移・内訳・グラフの内訳・予算の比較が開く仕訳行ダイアログは、
 * 「日付・でどころ・起票者・摘要・コメント・金額」の6列の表を出すため、
 * 既定の medium(880px)では右端の金額列が見切れる。5か所すべてが width="wide" を渡すことを、
 * ソースの ModalDialog の開始タグを読んで検証する。外部依存: ソースファイルの読み取りのみ。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const LINE_DIALOG_SOURCES = [
  'src/components/analysis/StatementsTab.tsx',
  'src/components/analysis/MonthlyTable.tsx',
  'src/components/analysis/ExpenseBreakdown.tsx',
  'src/components/common/chart/Chart.tsx',
  'src/components/budget/BudgetComparisonTab.tsx',
]

/** ソース中の <ModalDialog ...> の開始タグ(属性の中の > と => は読み飛ばす)を全て取り出す */
function modalDialogOpeningTags(source: string): string[] {
  return [...source.matchAll(/<ModalDialog\b(?:[^>=]|=(?!>)|=>)*>/g)].map((m) => m[0])
}

describe('分析系の仕訳行ダイアログの幅(計画Issue #407)', () => {
  it.each(LINE_DIALOG_SOURCES)('%s の仕訳行ダイアログは width="wide" を渡す', (path) => {
    const tags = modalDialogOpeningTags(readFileSync(resolve(process.cwd(), path), 'utf8'))
    expect(tags.length).toBeGreaterThan(0)
    for (const tag of tags) expect(tag).toContain('width="wide"')
  })

  it('ModalDialog の medium は 880px のまま変えない(他のダイアログに影響させない)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/common/modal-dialog/ModalDialog.css'), 'utf8')
    expect(css).toMatch(/\.modal-dialog--medium\s*\{\s*width:\s*880px;/)
  })
})
