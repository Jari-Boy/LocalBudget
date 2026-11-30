/**
 * summarizeNames(計画Issue #315)の単体テスト。
 * 一括操作パネル・統合パネルで、選んだ行の名前を並べるとき、件数が多くても画面からあふれないよう
 * 「最初の数件 + 全体の件数」に切り詰める純粋関数の振る舞いを検証する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { summarizeNames } from './summarizeNames'

describe('summarizeNames', () => {
  it('上限以下の件数なら、全部を「、」でつなげて返す', () => {
    expect(summarizeNames(['A', 'B', 'C'])).toBe('A、B、C')
  })

  it('ちょうど上限の件数でも、切り詰めない', () => {
    expect(summarizeNames(['A', 'B', 'C', 'D', 'E'])).toBe('A、B、C、D、E')
  })

  it('上限を超えたら、最初の上限件数と全体の件数を返す', () => {
    const names = Array.from({ length: 95 }, (_, i) => `名${i + 1}`)
    expect(summarizeNames(names)).toBe('名1、名2、名3、名4、名5ほか(全95件)')
  })

  it('上限を引数で変えられる', () => {
    expect(summarizeNames(['A', 'B', 'C'], 2)).toBe('A、Bほか(全3件)')
  })

  it('空なら空文字を返す', () => {
    expect(summarizeNames([])).toBe('')
  })
})
