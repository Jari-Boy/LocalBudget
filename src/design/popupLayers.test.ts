/**
 * 選択欄(TreeSelect)のポップアップの重なり順(z-index)を、CSS の値で検査するテスト(計画Issue #425)。
 *
 * - 検証対象: TreeSelect.css・ModalDialog.css・UnsavedChangesDialog.css・EntryEditDialog.css・StatementImportScreen.css の z-index
 * - 外部依存: なし(CSS ファイルをテキストとして読むだけ。DOM・ブラウザは使わない)
 * - 背景: ModalDialog が body 直下に出る(計画Issue #403)ようになり、同じく body 直下に出る選択欄のポップアップが
 *   ダイアログの背面に隠れて、関連仕訳の追加ダイアログなどで科目・取引先が選べなくなった。
 *   取込画面のキーワード設定ポップアップは同じクラス(.tree-select__popup)を共有するので、そこから開く「N行を上書き」の確認(計画Issue #291)も、
 *   ポップアップより前面に出す必要がある。
 *   jsdom ではレイアウトも重なりも確かめられないため、CSS の数値の大小関係をここで固定する。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** CSS ファイルの中の、指定したセレクタのブロックから z-index の値を取り出す */
function zIndexOf(cssPath: string, selector: string): number {
  const css = readFileSync(resolve(__dirname, '..', cssPath), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.[\]]/g, '\\$&')
  const block = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css)
  if (block === null) throw new Error(`${cssPath} に ${selector} のブロックが見つからない`)
  const value = /z-index:\s*(\d+)/.exec(block[1])
  if (value === null) throw new Error(`${cssPath} の ${selector} に z-index が無い`)
  return Number(value[1])
}

describe('選択欄ポップアップの重なり順(計画Issue #425)', () => {
  const popup = zIndexOf('components/common/tree-select/TreeSelect.css', '.tree-select__popup')
  const modal = zIndexOf('components/common/modal-dialog/ModalDialog.css', '.modal-dialog__backdrop')
  const unsaved = zIndexOf('components/common/unsaved-changes/UnsavedChangesDialog.css', '.unsaved-dialog__backdrop')

  it('選択欄のポップアップは、読み物のダイアログ(ModalDialog)より前面に出る', () => {
    expect(popup).toBeGreaterThan(modal)
  })

  it('選択欄のポップアップは、未保存の確認(UnsavedChangesDialog)より背面にとどまる', () => {
    expect(popup).toBeLessThan(unsaved)
  })

  it('選択欄のポップアップは、編集ダイアログ(EntryEditDialog)より前面に出る', () => {
    expect(popup).toBeGreaterThan(zIndexOf('components/common/entry-edit/EntryEditDialog.css', '.entry-edit__backdrop'))
  })

  it('キーワード設定ポップアップから開く「N行を上書き」の確認は、選択欄のポップアップより前面に出る', () => {
    const overwrite = zIndexOf('components/statement-import/StatementImportScreen.css', '.import-overwrite-confirm .confirm-dialog__backdrop')
    expect(overwrite).toBeGreaterThan(popup)
  })

  it('「N行を上書き」の確認は、未保存の確認(UnsavedChangesDialog)より背面にとどまる', () => {
    const overwrite = zIndexOf('components/statement-import/StatementImportScreen.css', '.import-overwrite-confirm .confirm-dialog__backdrop')
    expect(overwrite).toBeLessThan(unsaved)
  })
})
