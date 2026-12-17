/**
 * 仕訳の絞り込み欄の枠線の持ち主(計画Issue #375)を守るテスト。
 * 枠線(border・角丸・余白・背景)は共通パネル JournalFilterPanel の `.journal-filter` だけが持ち、
 * 画面側(仕訳一覧・割勘・精算)や固定の枠 ScrollHideBar は持たない・打ち消さない、という CSS の書き方を検証する。
 * 画面ごとに枠を持たせると、一部の画面だけ枠が付かない漏れが起きるため、CSS のテキストを読んで再発を防ぐ。
 * 外部依存: なし(CSS ファイルを ?raw で文字列として読むだけ)。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** リポジトリ直下からの相対パスで CSS を文字列として読む(vitest は ?raw の CSS を空にするため fs で読む) */
const readCss = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const panelCss = readCss('src/components/common/journal-filter/JournalFilterPanel.css')
const scrollHideBarCss = readCss('src/components/common/sticky/ScrollHideBar.css')
const journalScreenCss = readCss('src/components/journal-entry/JournalScreen.css')
const splitSettleCss = readCss('src/components/settlement/SplitSettleScreen.css')

/** コメントを除いた CSS の中から、指定の選択子のルールの本文を返す(複数あれば連結する) */
function ruleBodies(css: string, selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matches = [...stripped.matchAll(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g'))]
  return matches.map((m) => m[1]).join('\n')
}

describe('絞り込み欄の枠線は共通パネルだけが持つ(計画Issue #375)', () => {
  it('共通パネル .journal-filter は、枠線・角丸・余白・背景を持つ', () => {
    const body = ruleBodies(panelCss, '.journal-filter')

    expect(body).toMatch(/border:\s*1px solid var\(--color-border\)/)
    expect(body).toMatch(/border-radius:\s*var\(--radius-lg\)/)
    expect(body).toMatch(/padding:\s*var\(--space-10\) var\(--space-12\)/)
    expect(body).toMatch(/background:\s*var\(--color-surface\)/)
  })

  it('仕訳一覧は、パネルの枠を打ち消す記述(.journal-screen__filter .journal-filter)も、内側の枠(.scroll-hide-bar__inner)も持たない', () => {
    expect(journalScreenCss).not.toMatch(/\.journal-screen__filter\s+\.journal-filter/)
    expect(journalScreenCss).not.toMatch(/\.scroll-hide-bar__inner/)
  })

  it('仕訳一覧の絞り込み欄の容器は、枠線を持たない', () => {
    expect(ruleBodies(journalScreenCss, '.journal-screen__filter')).not.toMatch(/border/)
  })

  it('割勘・精算の絞り込み欄の容器は、枠線も角丸も持たない(カードの中に入れ子の枠を作らない)', () => {
    const body = ruleBodies(splitSettleCss, '.split-settle__filter-bar')

    expect(body).not.toMatch(/border/)
  })

  it('固定の枠 ScrollHideBar は、枠線を持たず、パネルの背景の下に敷く画面の背景色と余白だけを持つ', () => {
    const body = ruleBodies(scrollHideBarCss, '.scroll-hide-bar')

    expect(body).not.toMatch(/border/)
    expect(body).toMatch(/background:\s*var\(--color-bg\)/)
    expect(body).toMatch(/padding-bottom:\s*var\(--space-8\)/)
  })
})
